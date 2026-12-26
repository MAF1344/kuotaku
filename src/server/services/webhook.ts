import {and, eq, inArray, isNull, lt, or, sql} from 'drizzle-orm';
import {z} from 'zod';
import {db, type Tx} from '@/db/client';
import {isUniqueViolation} from '@/db/errors';
import {events, paymentNotifications, payments, registrations} from '@/db/schema';
import {env} from '@/lib/env';
import {AppError} from '@/lib/errors';
import {isValidSignature} from '@/lib/midtrans/signature';
import {releaseRegistration} from './release';
import {issueTicket} from './tickets';

export type NotificationResult =
  | 'confirmed' // pending_payment → confirmed, tiket + email diantrekan
  | 'late_confirmed' // settlement setelah expired/cancelled, kursi masih ada → confirmed
  | 'needs_refund' // settlement setelah expired/cancelled, kursi habis / email sudah dipakai → ditangani manual
  | 'released' // cancel/expire → kursi dilepas
  | 'duplicate' // sudah ditangani sebelumnya, tidak ada efek
  | 'ignored' // status non-terminal/non-sukses (pending, challenge, deny, failure) atau tidak berlaku
  | 'unknown_order'
  | 'amount_mismatch'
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

type RegistrationRef = {id: string; eventId: string; code: string; name: string; email: string};
type ReReserve = 'ok' | 'sold_out' | 'email_taken' | 'duplicate';

/**
 * Settlement terlambat: ambil kembali satu kursi dan konfirmasi registrasi, atomik di satu savepoint.
 * Bentrok email (orang yang sama sudah daftar ulang) membatalkan savepoint, termasuk kenaikan kursinya.
 */
async function tryReReserve(tx: Tx, reg: RegistrationRef): Promise<ReReserve> {
  try {
    return await tx.transaction(async (sp): Promise<ReReserve> => {
      const [seat] = await sp
        .update(events)
        .set({reservedCount: sql`${events.reservedCount} + 1`})
        .where(and(eq(events.id, reg.eventId), lt(events.reservedCount, events.quota)))
        .returning({id: events.id});
      if (!seat) return 'sold_out';

      const [row] = await sp
        .update(registrations)
        .set({status: 'confirmed', paidAt: sql`now()`, reservedUntil: null, releasedAt: null})
        .where(and(eq(registrations.id, reg.id), inArray(registrations.status, ['expired', 'cancelled'])))
        .returning({id: registrations.id});

      if (!row) {
        // Notifikasi lain menyelesaikannya lebih dulu: kembalikan kursi yang baru diambil.
        await sp
          .update(events)
          .set({reservedCount: sql`${events.reservedCount} - 1`})
          .where(eq(events.id, reg.eventId));
        return 'duplicate';
      }
      return 'ok';
    });
  } catch (err) {
    if (isUniqueViolation(err, 'registrations_event_email_active_uq')) return 'email_taken';
    throw err;
  }
}

async function applySuccess(tx: Tx, registrationId: string): Promise<NotificationResult> {
  // Transisi lewat conditional update: hanya satu notifikasi yang bisa mengubah pending_payment → confirmed.
  const [reg] = await tx
    .update(registrations)
    .set({status: 'confirmed', paidAt: sql`now()`, reservedUntil: null})
    .where(and(eq(registrations.id, registrationId), eq(registrations.status, 'pending_payment')))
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

  const [current] = await tx
    .select({
      id: registrations.id,
      eventId: registrations.eventId,
      code: registrations.code,
      name: registrations.name,
      email: registrations.email,
      status: registrations.status,
    })
    .from(registrations)
    .where(eq(registrations.id, registrationId));

  if (!current) return 'unknown_order';
  if (current.status !== 'expired' && current.status !== 'cancelled') return 'duplicate'; // confirmed / needs_refund

  // Pembayaran masuk setelah kursi dilepas.
  const outcome = await tryReReserve(tx, current);
  if (outcome === 'duplicate') return 'duplicate';
  if (outcome === 'ok') {
    await issueTicket(tx, current);
    return 'late_confirmed';
  }

  await tx
    .update(registrations)
    .set({status: 'needs_refund'})
    .where(and(eq(registrations.id, current.id), inArray(registrations.status, ['expired', 'cancelled'])));
  console.error(`[webhook] needs_refund: ${current.code} (${outcome})`);
  return 'needs_refund';
}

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

  if (isSuccess(n)) return applySuccess(tx, payment.registrationId);

  // Hanya cancel/expire yang final untuk order ini. deny/failure bisa dicoba ulang di sesi Snap yang sama.
  if (n.transaction_status === 'cancel' || n.transaction_status === 'expire') {
    const released = await releaseRegistration(tx, payment.registrationId, n.transaction_status === 'expire' ? 'expired' : 'cancelled');
    return released ? 'released' : 'ignored';
  }

  return 'ignored';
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
