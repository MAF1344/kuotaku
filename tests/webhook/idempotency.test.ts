import {mkdirSync, writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {afterAll, beforeEach, describe, expect, it} from 'vitest';
import {eq} from 'drizzle-orm';
import {db, queryClient} from '@/db/client';
import {events, outboxEmails, paymentNotifications, payments, registrations, tickets} from '@/db/schema';
import {env} from '@/lib/env';
import {computeSignature} from '@/lib/midtrans/signature';
import {handleMidtransNotification} from '@/server/services/webhook';
import {resetDb} from '../helpers/db';
import {createEvent, createOrg, createRegistration} from '../helpers/factories';

beforeEach(async () => {
  await resetDb();
});

afterAll(async () => {
  await queryClient.end();
});

const PRICE = 50000;
const ROUNDS = 20;

// 10 notifikasi untuk satu order: 6 settlement, 2 capture, 2 pending, dengan urutan sengaja diacak.
const SEQUENCE = ['pending', 'settlement', 'capture', 'settlement', 'settlement', 'pending', 'settlement', 'capture', 'settlement', 'settlement'] as const;

function signedNotification(orderId: string, status: string) {
  const body = {
    order_id: orderId,
    status_code: '200',
    gross_amount: `${PRICE}.00`,
    transaction_status: status,
    fraud_status: status === 'pending' ? undefined : 'accept',
    payment_type: 'credit_card',
  };
  const signature_key = computeSignature({orderId, statusCode: body.status_code, grossAmount: body.gross_amount}, env.MIDTRANS_SIGNATURE_SECRET_KEY);
  return {...body, signature_key};
}

async function runRound() {
  const org = await createOrg();
  const event = await createEvent(org.id, {price: PRICE, quota: 10, reservedCount: 1});
  const reg = await createRegistration(event);
  const orderId = `KQ-${reg.code}`;
  await db.insert(payments).values({registrationId: reg.id, orderId, grossAmount: PRICE, snapToken: 'tok'});

  // Semua notifikasi dikirim serentak.
  const outcomes = await Promise.all(SEQUENCE.map((s) => handleMidtransNotification(signedNotification(orderId, s))));

  const tally = {confirmed: 0, duplicate: 0, ignored: 0, other: 0};
  for (const {result} of outcomes) {
    if (result === 'confirmed' || result === 'duplicate' || result === 'ignored') tally[result] += 1;
    else tally.other += 1;
  }

  const [after] = await db.select().from(registrations).where(eq(registrations.id, reg.id));
  const [pay] = await db.select().from(payments).where(eq(payments.registrationId, reg.id));
  const [ev] = await db.select().from(events).where(eq(events.id, event.id));

  return {
    tally,
    status: after.status,
    lastTransactionStatus: pay.lastTransactionStatus,
    reservedCount: ev.reservedCount,
    tickets: (await db.select().from(tickets).where(eq(tickets.registrationId, reg.id))).length,
    emails: (
      await db
        .select()
        .from(outboxEmails)
        .where(eq(outboxEmails.dedupeKey, `ticket:${reg.id}`))
    ).length,
    logged: await db.select().from(paymentNotifications).where(eq(paymentNotifications.orderId, orderId)),
  };
}

const range = (xs: number[]) => ({min: Math.min(...xs), max: Math.max(...xs)});

describe('idempotensi webhook (klaim C2)', () => {
  it('10 notifikasi paralel campuran (settlement/capture/pending) → 1 tiket, 1 email', {timeout: 60_000}, async () => {
    const started = performance.now();
    const rounds: Awaited<ReturnType<typeof runRound>>[] = [];

    for (let i = 0; i < ROUNDS; i++) {
      const r = await runRound();

      expect(r.tally, `putaran ${i + 1}`).toEqual({confirmed: 1, duplicate: 7, ignored: 2, other: 0});
      expect(r.status).toBe('confirmed');
      expect(r.tickets).toBe(1);
      expect(r.emails).toBe(1);
      expect(r.reservedCount).toBe(1); // konfirmasi tidak mengubah jumlah kursi
      expect(['settlement', 'capture']).toContain(r.lastTransactionStatus); // 'pending' terlambat tidak memundurkan
      expect(r.logged).toHaveLength(10); // semua notifikasi tercatat
      expect(r.logged.every((l) => l.signatureValid)).toBe(true);

      rounds.push(r);
    }

    const durationMs = Math.round(performance.now() - started);

    // Ditulis hanya jika semua asersi di atas lolos.
    const metrics = {
      claim: 'C2',
      description: 'Notifikasi Midtrans paralel (campuran settlement, capture, pending) untuk satu order',
      notificationsPerRound: SEQUENCE.length,
      mix: {settlement: 6, capture: 2, pending: 2},
      rounds: ROUNDS,
      totalNotifications: ROUNDS * SEQUENCE.length,
      resultsPerRound: {confirmed: 1, duplicate: 7, ignored: 2},
      ticketsPerOrder: range(rounds.map((r) => r.tickets)),
      emailsPerOrder: range(rounds.map((r) => r.emails)),
      notificationsLoggedPerOrder: range(rounds.map((r) => r.logged.length)),
      allOrdersConfirmed: rounds.every((r) => r.status === 'confirmed'),
      durationMs,
    };

    const dir = resolve(process.cwd(), 'metrics');
    mkdirSync(dir, {recursive: true});
    writeFileSync(resolve(dir, 'webhook.json'), JSON.stringify(metrics, null, 2) + '\n');
  });
});
