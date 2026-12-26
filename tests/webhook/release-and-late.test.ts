import {afterAll, beforeEach, describe, expect, it} from 'vitest';
import {eq} from 'drizzle-orm';
import {db, queryClient} from '@/db/client';
import {events, outboxEmails, payments, registrations, tickets} from '@/db/schema';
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

async function setup(opts: {quota?: number; reservedCount?: number} = {}) {
  const org = await createOrg();
  const event = await createEvent(org.id, {
    price: PRICE,
    quota: opts.quota ?? 10,
    reservedCount: opts.reservedCount ?? 1, // konsisten dengan 1 registrasi pending
  });
  const reg = await createRegistration(event);
  const orderId = `KQ-${reg.code}`;
  await db.insert(payments).values({registrationId: reg.id, orderId, grossAmount: PRICE, snapToken: 'tok'});
  return {event, reg, orderId};
}

/** Notifikasi bertanda tangan benar, seperti yang Midtrans kirim. */
function notify(orderId: string, status: string, fraud?: string) {
  const body = {
    order_id: orderId,
    status_code: '200',
    gross_amount: `${PRICE}.00`,
    transaction_status: status,
    fraud_status: fraud,
    payment_type: 'credit_card',
  };
  const signature_key = computeSignature({orderId, statusCode: body.status_code, grossAmount: body.gross_amount}, env.MIDTRANS_SIGNATURE_SECRET_KEY);
  return handleMidtransNotification({...body, signature_key});
}

const settle = (orderId: string) => notify(orderId, 'settlement', 'accept');
const regOf = async (id: string) => (await db.select().from(registrations).where(eq(registrations.id, id)))[0];
const countOf = async (id: string) => (await db.select({c: events.reservedCount}).from(events).where(eq(events.id, id)))[0].c;

describe('webhook Midtrans: pelepasan kursi', () => {
  it('cancel → registrasi cancelled, kursi kembali', async () => {
    const {event, reg, orderId} = await setup();
    expect((await notify(orderId, 'cancel')).result).toBe('released');
    const after = await regOf(reg.id);
    expect(after.status).toBe('cancelled');
    expect(after.releasedAt).not.toBeNull();
    expect(await countOf(event.id)).toBe(0);
  });

  it('expire → registrasi expired, kursi kembali', async () => {
    const {event, reg, orderId} = await setup();
    expect((await notify(orderId, 'expire')).result).toBe('released');
    expect((await regOf(reg.id)).status).toBe('expired');
    expect(await countOf(event.id)).toBe(0);
  });

  it('deny → dicatat saja: kursi tetap ditahan (pelanggan masih bisa mencoba kartu lain)', async () => {
    const {event, reg, orderId} = await setup();
    expect((await notify(orderId, 'deny')).result).toBe('ignored');
    expect((await regOf(reg.id)).status).toBe('pending_payment');
    expect(await countOf(event.id)).toBe(1);
  });

  it('cancel dikirim dua kali: kursi hanya dikembalikan sekali', async () => {
    const {event, orderId} = await setup();
    const first = await notify(orderId, 'cancel');
    const second = await notify(orderId, 'cancel');
    expect([first.result, second.result]).toEqual(['released', 'ignored']);
    expect(await countOf(event.id)).toBe(0);
  });

  it('cancel setelah settlement tidak melepas kursi (refund di luar lingkup)', async () => {
    const {event, reg, orderId} = await setup();
    expect((await settle(orderId)).result).toBe('confirmed');
    expect((await notify(orderId, 'cancel')).result).toBe('ignored');
    expect((await regOf(reg.id)).status).toBe('confirmed');
    expect(await countOf(event.id)).toBe(1);
  });
});

describe('webhook Midtrans: settlement terlambat', () => {
  it('kursi masih ada → late_confirmed, tiket + email terbit, kursi diambil lagi', async () => {
    const {event, reg, orderId} = await setup();
    await notify(orderId, 'expire'); // kursi dilepas → count 0

    expect((await settle(orderId)).result).toBe('late_confirmed');

    const after = await regOf(reg.id);
    expect(after.status).toBe('confirmed');
    expect(after.paidAt).not.toBeNull();
    expect(after.releasedAt).toBeNull();
    expect(await countOf(event.id)).toBe(1);
    expect(await db.select().from(tickets)).toHaveLength(1);
    expect(await db.select().from(outboxEmails)).toHaveLength(1);
  });

  it('kursi sudah habis → needs_refund, tanpa tiket', async () => {
    const {event, reg, orderId} = await setup({quota: 1, reservedCount: 1});
    await notify(orderId, 'expire'); // count 0
    await db.update(events).set({reservedCount: 1}).where(eq(events.id, event.id)); // orang lain mengambil kursinya

    expect((await settle(orderId)).result).toBe('needs_refund');

    expect((await regOf(reg.id)).status).toBe('needs_refund');
    expect(await countOf(event.id)).toBe(1);
    expect(await db.select().from(tickets)).toHaveLength(0);
  });

  it('email yang sama sudah daftar ulang → needs_refund, kursi tidak bocor', async () => {
    const {event, reg, orderId} = await setup();
    await notify(orderId, 'expire'); // count 0
    await createRegistration(event, {email: reg.email}); // pendaftaran aktif baru dengan email yang sama

    expect((await settle(orderId)).result).toBe('needs_refund');

    expect((await regOf(reg.id)).status).toBe('needs_refund');
    expect(await countOf(event.id)).toBe(0); // kenaikan kursi di savepoint ikut dibatalkan
    expect(await db.select().from(tickets)).toHaveLength(0);
  });

  it('settlement terlambat dikirim dua kali → hanya sekali berefek', async () => {
    const {event, orderId} = await setup();
    await notify(orderId, 'expire');

    const first = await settle(orderId);
    const second = await settle(orderId);

    expect([first.result, second.result]).toEqual(['late_confirmed', 'duplicate']);
    expect(await countOf(event.id)).toBe(1);
    expect(await db.select().from(tickets)).toHaveLength(1);
    expect(await db.select().from(outboxEmails)).toHaveLength(1);
  });
});
