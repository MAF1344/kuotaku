import {and, eq, isNull, or, sql} from 'drizzle-orm';
import {z} from 'zod';
import {db, type Tx} from '@/db/client';
import {paymentNotifications, payments, registrations} from '@/db/schema';
import {env} from '@/lib/env';
import {AppError} from '@/lib/errors';
import {isValidSignature} from '@/lib/midtrans/signature';
import {issueTicket} from './tickets';

export type NotificationResult =
  | 'confirmed' // pending_payment → confirmed, tiket + email diantrekan
  | 'duplicate' // registrasi sudah confirmed, tidak ada efek
  | 'ignored' // status bukan sukses (pending, challenge, dst.), atau belum ditangani (sampai 6.2b)
  | 'unknown_order'
  | 'amount_mismatch'
  | 'late_settlement' // sukses tetapi registrasi sudah expired/cancelled (ditangani di 6.2b)
  | 'invalid_signature';

const notificationSchema = z.object({
  order_id: z.string().min(1),
  status_code: z.string().min(1),
  gross_amount: z.string().min(1), // string persis seperti diterima, mis. "50000.00"
  signature_key: z.string().min(1),
  transaction_status: z.string().min(1),
  fraud_status: z.string().optional(),
});

type Notification = z.infer<typeof notificationSchema>;

const isSuccess = (n: Notification) => (n.transaction_status === 'settlement' || n.transaction_status === 'capture') && (n.fraud_status === undefined || n.fraud_status === 'accept');

async function applyNotification(tx: Tx, n: Notification): Promise<NotificationResult> {
  const [payment] = await tx.select({id: payments.id, registrationId: payments.registrationId, grossAmount: payments.grossAmount}).from(payments).where(eq(payments.orderId, n.order_id)).limit(1);
  if (!payment) return 'unknown_order';

  // Signature valid tetapi nominal beda dari yang kita buat: jangan dikonfirmasi.
  if (Number(n.gross_amount) !== payment.grossAmount) {
    console.error(`[webhook] nominal tidak cocok untuk ${n.order_id}: ${n.gross_amount} vs ${payment.grossAmount}`);
    return 'amount_mismatch';
  }

  // Status terakhir tidak boleh mundur: 'pending' yang terlambat tidak menimpa status akhir.
  await tx
    .update(payments)
    .set({lastTransactionStatus: n.transaction_status, updatedAt: sql`now()`})
    .where(and(eq(payments.id, payment.id), n.transaction_status === 'pending' ? or(isNull(payments.lastTransactionStatus), eq(payments.lastTransactionStatus, 'pending')) : undefined));

  if (!isSuccess(n)) return 'ignored';

  // Transisi lewat conditional update: hanya satu notifikasi yang bisa mengubah pending_payment → confirmed.
  const [reg] = await tx
    .update(registrations)
    .set({status: 'confirmed', paidAt: sql`now()`, reservedUntil: null})
    .where(and(eq(registrations.id, payment.registrationId), eq(registrations.status, 'pending_payment')))
    .returning({
      id: registrations.id,
      eventId: registrations.eventId,
      code: registrations.code,
      name: registrations.name,
      email: registrations.email,
    });

  if (reg) {
    await issueTicket(tx, reg);
    return 'confirmed';
  }

  const [current] = await tx.select({status: registrations.status}).from(registrations).where(eq(registrations.id, payment.registrationId));
  return current?.status === 'confirmed' ? 'duplicate' : 'late_settlement';
}

/**
 * Proses satu notifikasi HTTP dari Midtrans (klaim C2: idempoten).
 * Lempar UNAUTHENTICATED bila signature salah dan VALIDATION bila bentuk body salah.
 * Error lain (mis. DB) dibiarkan naik jadi 500 supaya Midtrans mengulang kirim.
 */
export async function handleMidtransNotification(body: unknown): Promise<{result: NotificationResult}> {
  const parsed = notificationSchema.safeParse(body);
  if (!parsed.success) throw new AppError('VALIDATION', 'Notifikasi tidak valid');
  const n = parsed.data;

  const valid = isValidSignature({orderId: n.order_id, statusCode: n.status_code, grossAmount: n.gross_amount, signatureKey: n.signature_key}, env.MIDTRANS_SIGNATURE_SECRET_KEY);

  const base = {
    orderId: n.order_id,
    transactionStatus: n.transaction_status,
    statusCode: n.status_code,
    payload: body,
  };

  if (!valid) {
    await db.insert(paymentNotifications).values({...base, signatureValid: false, result: 'invalid_signature'});
    throw new AppError('UNAUTHENTICATED', 'Signature tidak valid');
  }

  const result = await db.transaction(async (tx) => {
    const outcome = await applyNotification(tx, n);
    await tx.insert(paymentNotifications).values({...base, signatureValid: true, result: outcome});
    return outcome;
  });

  return {result};
}
