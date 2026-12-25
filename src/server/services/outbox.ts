import {and, eq, lt, sql} from 'drizzle-orm';
import {db} from '@/db/client';
import {outboxEmails} from '@/db/schema';

export const MAX_OUTBOX_ATTEMPTS = 5;
export const STALE_LOCK_MINUTES = 5;
const BASE_BACKOFF_SECONDS = 30;
const MAX_BACKOFF_SECONDS = 3600;
const MAX_ERROR_LENGTH = 500;

export type OutboxEmailRow = {
  id: string;
  dedupeKey: string;
  toEmail: string;
  template: string;
  payload: unknown;
  attempts: number;
};

export type EmailSender = (email: OutboxEmailRow) => Promise<void>;

export type ProcessBatchResult = {
  recovered: number;
  claimed: number;
  sent: number;
  retried: number;
  dead: number;
};

/**
 * Fungsi murni backoff eksponensial (detik) setelah percobaan gagal ke-`attempt`.
 * 1→30s, 2→60s, 3→120s, 4→240s, dst. (maks 1 jam).
 */
export function computeBackoffSeconds(attempt: number): number {
  const exponent = Math.max(0, attempt - 1);
  return Math.min(BASE_BACKOFF_SECONDS * 2 ** exponent, MAX_BACKOFF_SECONDS);
}

function formatErrorMessage(err: unknown): string {
  const message = err instanceof Error ? err.message : String(err);
  return message.slice(0, MAX_ERROR_LENGTH);
}

/** Kembalikan baris `sending` yang lock-nya sudah basi agar bisa dicoba ulang. */
export async function recoverStaleLocks(olderThanMinutes = STALE_LOCK_MINUTES): Promise<number> {
  const recovered = await db
    .update(outboxEmails)
    .set({status: 'pending', lockedAt: null})
    .where(and(eq(outboxEmails.status, 'sending'), lt(outboxEmails.lockedAt, sql`now() - make_interval(mins => ${olderThanMinutes})`)))
    .returning({id: outboxEmails.id});

  return recovered.length;
}

/**
 * Klaim satu batch email yang sudah jatuh tempo secara atomik.
 * `FOR UPDATE SKIP LOCKED` mencegah dua worker paralel mengklaim baris yang sama.
 */
export async function claimBatch(limit = 20): Promise<OutboxEmailRow[]> {
  return db.transaction(async (tx) => {
    const rows = await tx.execute<{
      id: string;
      dedupe_key: string;
      to_email: string;
      template: string;
      payload: unknown;
      attempts: number;
    }>(sql`
      WITH due AS (
        SELECT id
          FROM outbox_emails
         WHERE status = 'pending'
           AND next_attempt_at <= now()
         ORDER BY next_attempt_at, created_at
         LIMIT ${limit}
         FOR UPDATE SKIP LOCKED
      )
      UPDATE outbox_emails o
         SET status = 'sending',
             locked_at = now()
        FROM due
       WHERE o.id = due.id
      RETURNING o.id, o.dedupe_key, o.to_email, o.template, o.payload, o.attempts
    `);

    return rows.map((r) => ({
      id: r.id,
      dedupeKey: r.dedupe_key,
      toEmail: r.to_email,
      template: r.template,
      payload: r.payload,
      attempts: r.attempts,
    }));
  });
}

/**
 * Proses satu batch outbox: pulihkan lock basi, klaim batch, kirim via `sender`.
 * Pengirim disuntikkan (DI) supaya tes bisa memakai pengirim palsu tanpa memanggil Resend.
 */
export async function processBatch(
  sender: EmailSender,
  options: {limit?: number; staleLockMinutes?: number} = {},
): Promise<ProcessBatchResult> {
  const recovered = await recoverStaleLocks(options.staleLockMinutes ?? STALE_LOCK_MINUTES);
  const claimed = await claimBatch(options.limit ?? 20);

  let sent = 0;
  let retried = 0;
  let dead = 0;

  for (const email of claimed) {
    try {
      await sender(email);
      await db
        .update(outboxEmails)
        .set({status: 'sent', sentAt: sql`now()`, lockedAt: null, lastError: null})
        .where(and(eq(outboxEmails.id, email.id), eq(outboxEmails.status, 'sending')));
      sent++;
    } catch (err) {
      const nextAttempts = email.attempts + 1;
      const isDead = nextAttempts >= MAX_OUTBOX_ATTEMPTS;
      const errorMessage = formatErrorMessage(err);

      if (isDead) {
        await db
          .update(outboxEmails)
          .set({
            status: 'dead',
            attempts: nextAttempts,
            lockedAt: null,
            lastError: errorMessage,
          })
          .where(and(eq(outboxEmails.id, email.id), eq(outboxEmails.status, 'sending')));
        dead++;
      } else {
        const backoffSeconds = computeBackoffSeconds(nextAttempts);
        await db
          .update(outboxEmails)
          .set({
            status: 'pending',
            attempts: nextAttempts,
            lockedAt: null,
            lastError: errorMessage,
            nextAttemptAt: sql`now() + make_interval(secs => ${backoffSeconds})`,
          })
          .where(and(eq(outboxEmails.id, email.id), eq(outboxEmails.status, 'sending')));
        retried++;
      }
    }
  }

  return {recovered, claimed: claimed.length, sent, retried, dead};
}
