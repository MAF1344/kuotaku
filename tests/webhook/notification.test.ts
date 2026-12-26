import {afterAll, beforeEach, describe, expect, it} from 'vitest';
import {eq} from 'drizzle-orm';
import {db, queryClient} from '@/db/client';
import {outboxEmails, paymentNotifications, payments, registrations, tickets} from '@/db/schema';
import {env} from '@/lib/env';
import {computeSignature} from '@/lib/midtrans/signature';
import {handleMidtransNotification} from '@/server/services/webhook';
import {expectAppError} from '../helpers/assert';
import {resetDb} from '../helpers/db';
import {createEvent, createOrg, createRegistration} from '../helpers/factories';

beforeEach(async () => {
  await resetDb();
});

afterAll(async () => {
  await queryClient.end();
});

const PRICE = 50000;

async function setup() {
  const org = await createOrg();
  const event = await createEvent(org.id, {price: PRICE});
  const reg = await createRegistration(event);
  const orderId = `KQ-${reg.code}`;
  await db.insert(payments).values({registrationId: reg.id, orderId, grossAmount: PRICE, snapToken: 'tok'});
  return {reg, orderId};
}

type Fields = {order_id: string; gross_amount: string; transaction_status: string; fraud_status?: string};

/** Notifikasi bertanda tangan benar, seperti yang Midtrans kirim. */
function signed(fields: Fields) {
  const body = {status_code: '200', payment_type: 'credit_card', ...fields};
  const signature_key = computeSignature({orderId: body.order_id, statusCode: body.status_code, grossAmount: body.gross_amount}, env.MIDTRANS_SIGNATURE_SECRET_KEY);
  return {...body, signature_key};
}

const settlement = (orderId: string): Fields => ({
  order_id: orderId,
  gross_amount: `${PRICE}.00`,
  transaction_status: 'settlement',
  fraud_status: 'accept',
});

const regOf = async (id: string) => (await db.select().from(registrations).where(eq(registrations.id, id)))[0];
const payOf = async (id: string) => (await db.select().from(payments).where(eq(payments.registrationId, id)))[0];

describe('webhook Midtrans: jalur sukses', () => {
  it('settlement valid → confirmed, 1 tiket, 1 email, notifikasi tercatat', async () => {
    const {reg, orderId} = await setup();

    const out = await handleMidtransNotification(signed(settlement(orderId)));

    expect(out.result).toBe('confirmed');
    const after = await regOf(reg.id);
    expect(after.status).toBe('confirmed');
    expect(after.paidAt).not.toBeNull();
    expect(after.reservedUntil).toBeNull();
    expect(await db.select().from(tickets)).toHaveLength(1);
    expect(await db.select().from(outboxEmails)).toHaveLength(1);
    expect((await payOf(reg.id)).lastTransactionStatus).toBe('settlement');
    const [log] = await db.select().from(paymentNotifications);
    expect(log).toMatchObject({orderId, signatureValid: true, result: 'confirmed', transactionStatus: 'settlement'});
  });

  it('capture + fraud accept (kartu) → confirmed', async () => {
    const {reg, orderId} = await setup();
    const out = await handleMidtransNotification(signed({...settlement(orderId), transaction_status: 'capture'}));
    expect(out.result).toBe('confirmed');
    expect((await regOf(reg.id)).status).toBe('confirmed');
  });

  it('capture + fraud challenge → tidak dikonfirmasi', async () => {
    const {reg, orderId} = await setup();
    const out = await handleMidtransNotification(signed({...settlement(orderId), transaction_status: 'capture', fraud_status: 'challenge'}));
    expect(out.result).toBe('ignored');
    expect((await regOf(reg.id)).status).toBe('pending_payment');
    expect(await db.select().from(tickets)).toHaveLength(0);
  });

  it('pending → dicatat, tidak mengubah status registrasi', async () => {
    const {reg, orderId} = await setup();
    const out = await handleMidtransNotification(signed({...settlement(orderId), transaction_status: 'pending', fraud_status: undefined}));
    expect(out.result).toBe('ignored');
    expect((await regOf(reg.id)).status).toBe('pending_payment');
    expect((await payOf(reg.id)).lastTransactionStatus).toBe('pending');
  });
});

describe('webhook Midtrans: penolakan dan pencatatan', () => {
  it('signature salah → UNAUTHENTICATED, tetap dicatat (signature_valid=false), tidak ada efek', async () => {
    const {reg, orderId} = await setup();
    const forged = {...signed(settlement(orderId)), gross_amount: '1.00'}; // diubah setelah ditandatangani

    await expectAppError(handleMidtransNotification(forged), 'UNAUTHENTICATED');

    expect((await regOf(reg.id)).status).toBe('pending_payment');
    const [log] = await db.select().from(paymentNotifications);
    expect(log).toMatchObject({signatureValid: false, result: 'invalid_signature'});
  });

  it('nominal beda dari tagihan (signature valid) → amount_mismatch, tidak dikonfirmasi', async () => {
    const {reg, orderId} = await setup();
    const out = await handleMidtransNotification(signed({...settlement(orderId), gross_amount: '1000.00'}));
    expect(out.result).toBe('amount_mismatch');
    expect((await regOf(reg.id)).status).toBe('pending_payment');
  });

  it('order tak dikenal → dicatat, tidak melempar error', async () => {
    await setup();
    const out = await handleMidtransNotification(signed(settlement('KQ-R-TIDAKADA00')));
    expect(out.result).toBe('unknown_order');
    const [log] = await db.select().from(paymentNotifications);
    expect(log.result).toBe('unknown_order');
  });

  it('body bukan notifikasi → VALIDATION', async () => {
    await expectAppError(handleMidtransNotification(null), 'VALIDATION');
    await expectAppError(handleMidtransNotification({order_id: 'x'}), 'VALIDATION');
  });
});

describe('webhook Midtrans: idempotensi', () => {
  it('settlement dikirim dua kali → kedua dicatat, efek hanya sekali', async () => {
    const {orderId} = await setup();
    const body = signed(settlement(orderId));

    const first = await handleMidtransNotification(body);
    const second = await handleMidtransNotification(body);

    expect([first.result, second.result]).toEqual(['confirmed', 'duplicate']);
    expect(await db.select().from(tickets)).toHaveLength(1);
    expect(await db.select().from(outboxEmails)).toHaveLength(1);
    expect(await db.select().from(paymentNotifications)).toHaveLength(2);
  });

  it('pending yang datang terlambat setelah settlement tidak memundurkan status', async () => {
    const {reg, orderId} = await setup();
    await handleMidtransNotification(signed(settlement(orderId)));

    const late = await handleMidtransNotification(signed({...settlement(orderId), transaction_status: 'pending', fraud_status: undefined}));

    expect(late.result).toBe('ignored');
    expect((await regOf(reg.id)).status).toBe('confirmed');
    expect((await payOf(reg.id)).lastTransactionStatus).toBe('settlement');
  });
});
