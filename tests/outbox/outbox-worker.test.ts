import {afterAll, beforeEach, describe, expect, it} from 'vitest';
import {eq, sql} from 'drizzle-orm';
import {db, queryClient} from '@/db/client';
import {outboxEmails} from '@/db/schema';
import {MAX_OUTBOX_ATTEMPTS, processBatch, recoverStaleLocks} from '@/server/services/outbox';
import {resetDb} from '../helpers/db';

beforeEach(async () => {
  await resetDb();
});

afterAll(async () => {
  await queryClient.end();
});

async function insertOutbox(overrides: Partial<typeof outboxEmails.$inferInsert> = {}) {
  const [row] = await db
    .insert(outboxEmails)
    .values({
      dedupeKey: `test:${crypto.randomUUID()}`,
      toEmail: 'peserta@test.dev',
      template: 'ticket',
      payload: {
        name: 'Budi',
        registrationCode: 'R-ABCDEFGHJK',
        ticketCode: 'T-ABCDEFGHJK23',
        eventTitle: 'Event Tes',
        startsAt: '2026-12-30T03:00:00.000Z',
        venue: 'Bandung',
      },
      ...overrides,
    })
    .returning();
  return row;
}

describe('outbox worker', () => {
  it('sukses mengirim: status menjadi sent, sent_at terisi, locked_at kosong', async () => {
    const mail = await insertOutbox();
    const sentKeys: string[] = [];

    const result = await processBatch(async (email) => {
      sentKeys.push(email.dedupeKey);
    });

    expect(result).toEqual({recovered: 0, claimed: 1, sent: 1, retried: 0, dead: 0});
    expect(sentKeys).toEqual([mail.dedupeKey]);

    const [updated] = await db.select().from(outboxEmails).where(eq(outboxEmails.id, mail.id));
    expect(updated.status).toBe('sent');
    expect(updated.sentAt).not.toBeNull();
    expect(updated.lockedAt).toBeNull();
    expect(updated.lastError).toBeNull();
  });

  it('gagal sementara: attempts naik, backoff dijadwalkan, status kembali pending', async () => {
    const mail = await insertOutbox();

    const result = await processBatch(async () => {
      throw new Error('SMTP timeout');
    });

    expect(result).toEqual({recovered: 0, claimed: 1, sent: 0, retried: 1, dead: 0});

    const [updated] = await db.select().from(outboxEmails).where(eq(outboxEmails.id, mail.id));
    expect(updated.status).toBe('pending');
    expect(updated.attempts).toBe(1);
    expect(updated.lockedAt).toBeNull();
    expect(updated.lastError).toContain('SMTP timeout');

    // next_attempt_at harus dijadwalkan ±30 detik ke depan menurut jam DB
    const [timing] = await db.execute<{diff_sec: number}>(
      sql`SELECT extract(epoch FROM (next_attempt_at - now()))::float AS diff_sec FROM outbox_emails WHERE id = ${mail.id}`,
    );
    expect(timing.diff_sec).toBeGreaterThan(20);
    expect(timing.diff_sec).toBeLessThanOrEqual(35);

    // Panggilan kedua langsung tidak boleh mengklaim baris yang belum jatuh tempo
    const secondRun = await processBatch(async () => {});
    expect(secondRun.claimed).toBe(0);
  });

  it('menjadi dead setelah 5 kali gagal berturut-turut', async () => {
    const mail = await insertOutbox();

    for (let i = 1; i <= MAX_OUTBOX_ATTEMPTS; i++) {
      await db.execute(sql`UPDATE outbox_emails SET next_attempt_at = now() - interval '1 second' WHERE id = ${mail.id}`);
      const res = await processBatch(async () => {
        throw new Error(`Gagal #${i}`);
      });
      if (i < MAX_OUTBOX_ATTEMPTS) {
        expect(res.retried).toBe(1);
        expect(res.dead).toBe(0);
      } else {
        expect(res.retried).toBe(0);
        expect(res.dead).toBe(1);
      }
    }

    const [updated] = await db.select().from(outboxEmails).where(eq(outboxEmails.id, mail.id));
    expect(updated.status).toBe('dead');
    expect(updated.attempts).toBe(MAX_OUTBOX_ATTEMPTS);
    expect(updated.lastError).toContain('Gagal #5');
    expect(updated.lockedAt).toBeNull();
  });

  it('dua worker paralel tidak pernah mengirim baris yang sama', async () => {
    const count = 8;
    const ids: string[] = [];
    for (let i = 0; i < count; i++) {
      const m = await insertOutbox();
      ids.push(m.id);
    }

    const calls = new Map<string, number>();
    const sender = async (email: {id: string}) => {
      calls.set(email.id, (calls.get(email.id) ?? 0) + 1);
      await new Promise((resolve) => setTimeout(resolve, 25));
    };

    const [w1, w2] = await Promise.all([processBatch(sender, {limit: 20}), processBatch(sender, {limit: 20})]);

    expect(w1.sent + w2.sent).toBe(count);
    expect(w1.claimed + w2.claimed).toBe(count);
    for (const id of ids) {
      expect(calls.get(id)).toBe(1);
    }
  });

  it('memulihkan lock basi (sending > 5 menit) tanpa menyentuh lock baru', async () => {
    const stale = await insertOutbox({status: 'sending'});
    const fresh = await insertOutbox({status: 'sending'});

    await db.execute(sql`UPDATE outbox_emails SET locked_at = now() - interval '6 minutes' WHERE id = ${stale.id}`);
    await db.execute(sql`UPDATE outbox_emails SET locked_at = now() - interval '1 minute' WHERE id = ${fresh.id}`);

    const recovered = await recoverStaleLocks(5);
    expect(recovered).toBe(1);

    const [staleRow] = await db.select().from(outboxEmails).where(eq(outboxEmails.id, stale.id));
    const [freshRow] = await db.select().from(outboxEmails).where(eq(outboxEmails.id, fresh.id));
    expect(staleRow.status).toBe('pending');
    expect(staleRow.lockedAt).toBeNull();
    expect(freshRow.status).toBe('sending');
    expect(freshRow.lockedAt).not.toBeNull();
  });
});
