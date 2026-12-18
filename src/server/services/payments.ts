import {eq, sql} from 'drizzle-orm';
import {db} from '@/db/client';
import {events, payments, registrations} from '@/db/schema';
import {AppError} from '@/lib/errors';
import {REGISTRATION_CODE} from '@/lib/codes';
import {createSnapTransaction} from '@/lib/midtrans/snap';

export type StartPaymentResult = {token: string; redirectUrl: string};

const MIN_SECONDS_LEFT = 60;

export async function startPayment(code: string, createTransaction: typeof createSnapTransaction = createSnapTransaction): Promise<StartPaymentResult> {
  if (!REGISTRATION_CODE.test(code)) throw new AppError('NOT_FOUND');

  // Muat registrasi + event + sisa waktu hold (jam DB, bukan Date.now()).
  const [row] = await db
    .select({
      id: registrations.id,
      status: registrations.status,
      name: registrations.name,
      email: registrations.email,
      phone: registrations.phone,
      price: events.price,
      title: events.title,
      secondsLeft: sql<number>`extract(epoch from (${registrations.reservedUntil} - now()))::float`,
    })
    .from(registrations)
    .innerJoin(events, eq(events.id, registrations.eventId))
    .where(eq(registrations.code, code))
    .limit(1);

  if (!row) throw new AppError('NOT_FOUND');
  if (row.price <= 0) throw new AppError('CONFLICT', 'Event ini gratis, tidak perlu pembayaran.');
  if (row.status !== 'pending_payment') {
    throw new AppError('CONFLICT', 'Registrasi ini tidak menunggu pembayaran.');
  }
  if (row.secondsLeft < MIN_SECONDS_LEFT) {
    throw new AppError('CONFLICT', 'Waktu pembayaran hampir atau sudah habis.');
  }

  const orderId = `KQ-${code}`;

  // KLAIM: UNIQUE(registration_id) menentukan satu pemenang walau klik paralel.
  const claimed = await db.insert(payments).values({registrationId: row.id, orderId, grossAmount: row.price}).onConflictDoNothing({target: payments.registrationId}).returning({id: payments.id});

  if (claimed.length === 0) {
    // Yang kalah: pakai token yang sudah ada, atau tolak jika masih disiapkan.
    const [existing] = await db.select({token: payments.snapToken, redirectUrl: payments.redirectUrl}).from(payments).where(eq(payments.registrationId, row.id)).limit(1);

    if (existing?.token && existing.redirectUrl) {
      return {token: existing.token, redirectUrl: existing.redirectUrl};
    }
    throw new AppError('CONFLICT', 'Pembayaran sedang disiapkan, coba lagi sebentar.');
  }

  // Pemenang: panggil Midtrans. Expiry mengikuti sisa hold.
  const expiryMinutes = Math.max(1, Math.floor(row.secondsLeft / 60));
  try {
    const snap = await createTransaction({
      orderId,
      grossAmount: row.price,
      itemName: row.title,
      customer: {name: row.name, email: row.email, phone: row.phone},
      expiryMinutes,
    });

    await db
      .update(payments)
      .set({snapToken: snap.token, redirectUrl: snap.redirectUrl, updatedAt: sql`now()`})
      .where(eq(payments.id, claimed[0].id));

    return snap;
  } catch (err) {
    // Gagal sebelum ada token: hapus klaim agar bisa dicoba ulang.
    await db.delete(payments).where(eq(payments.id, claimed[0].id));
    throw err;
  }
}
