import {and, desc, eq, lte, sql} from 'drizzle-orm';
import {z} from 'zod';
import {db} from '@/db/client';
import {isUniqueViolation} from '@/db/errors';
import {events, organizations} from '@/db/schema';
import {AppError} from '@/lib/errors';
import {parseInput} from '@/lib/validation';
import {authorize, requireUser, type Permission} from '../authz';
import type {Ctx} from '../context';

const slugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(3)
  .max(60)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Slug hanya boleh huruf kecil, angka, dan tanda hubung');

/** Teks opsional: string kosong / null → null. */
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => v || null);

// Input datang dari FormData (semua string), jadi angka & tanggal di-coerce.
const eventInputSchema = z.object({
  title: z.string().trim().min(3).max(120),
  slug: slugSchema,
  description: optionalText(5000),
  venue: optionalText(200),
  startsAt: z.coerce.date(),
  price: z.coerce.number().int().min(0).max(100_000_000),
  quota: z.coerce.number().int().min(1).max(100_000),
  holdMinutes: z.coerce.number().int().min(5).max(180).default(15),
});

/**
 * Pola anti-IDOR: ambil resource DULU, lalu otorisasi memakai org_id MILIK resource itu
 * (bukan org_id dari input user). Non-anggota → NOT_FOUND dari authorize().
 */
async function loadAuthorized(ctx: Ctx, eventId: string, permission: Permission) {
  requireUser(ctx);
  if (!z.uuid().safeParse(eventId).success) throw new AppError('NOT_FOUND');

  const [event] = await db.select().from(events).where(eq(events.id, eventId)).limit(1);
  if (!event) throw new AppError('NOT_FOUND');

  await authorize(ctx, event.orgId, permission);
  return event;
}

export async function createEvent(ctx: Ctx, orgId: string, input: unknown) {
  await authorize(ctx, orgId, 'event:create');
  const data = parseInput(eventInputSchema, input);
  if (data.startsAt <= new Date()) {
    throw new AppError('VALIDATION', 'Waktu mulai harus di masa depan');
  }

  try {
    const [event] = await db
      .insert(events)
      .values({...data, orgId})
      .returning();
    return event;
  } catch (err) {
    if (isUniqueViolation(err, 'events_org_slug_uq')) {
      throw new AppError('CONFLICT', 'Slug event sudah dipakai di organisasi ini');
    }
    throw err;
  }
}

export async function updateEvent(ctx: Ctx, eventId: string, input: unknown) {
  const event = await loadAuthorized(ctx, eventId, 'event:update');
  const data = parseInput(eventInputSchema, input);

  if (data.slug !== event.slug && event.status !== 'draft') {
    throw new AppError('CONFLICT', 'Slug hanya bisa diubah selama event masih draft');
  }
  if (data.price !== event.price && event.reservedCount > 0) {
    throw new AppError('CONFLICT', 'Harga tidak bisa diubah setelah ada pendaftar');
  }
  if (data.quota < event.reservedCount) {
    throw new AppError('CONFLICT', `Kuota tidak boleh di bawah jumlah reservasi (${event.reservedCount})`);
  }

  // Syarat yang sama dicek ulang di WHERE supaya tetap benar saat ada pendaftar
  // yang masuk di antara SELECT di atas dan UPDATE ini.
  const conditions = [eq(events.id, eventId), lte(events.reservedCount, data.quota)];
  if (data.price !== event.price) conditions.push(eq(events.reservedCount, 0));

  try {
    return await db.transaction(async (tx) => {
      const [updated] = await tx
        .update(events)
        .set(data)
        .where(and(...conditions))
        .returning();
      if (!updated) throw new AppError('CONFLICT', 'Event berubah saat disimpan, coba lagi');

      // Kursi tambahan ditawarkan ke antrean sebelum transaksi selesai (baris event masih terkunci).
      await tx.execute(sql`SELECT promote_waitlist(${eventId}::uuid)`);

      // Baca ulang: promosi bisa menaikkan reserved_count.
      const [fresh] = await tx.select().from(events).where(eq(events.id, eventId));
      return fresh;
    });
  } catch (err) {
    if (isUniqueViolation(err, 'events_org_slug_uq')) {
      throw new AppError('CONFLICT', 'Slug event sudah dipakai di organisasi ini');
    }
    throw err;
  }
}

export async function publishEvent(ctx: Ctx, eventId: string) {
  const event = await loadAuthorized(ctx, eventId, 'event:publish');
  if (event.status !== 'draft') throw new AppError('CONFLICT', 'Hanya event draft yang bisa dipublikasikan');
  if (event.startsAt <= new Date()) throw new AppError('CONFLICT', 'Waktu mulai event sudah lewat');

  // Conditional update: hanya berhasil jika status MASIH draft
  const [updated] = await db
    .update(events)
    .set({status: 'published'})
    .where(and(eq(events.id, eventId), eq(events.status, 'draft')))
    .returning();
  if (!updated) throw new AppError('CONFLICT', 'Status event berubah, coba lagi');
  return updated;
}

export async function closeEvent(ctx: Ctx, eventId: string) {
  const event = await loadAuthorized(ctx, eventId, 'event:publish');
  if (event.status !== 'published') throw new AppError('CONFLICT', 'Hanya event published yang bisa ditutup');

  const [updated] = await db
    .update(events)
    .set({status: 'closed'})
    .where(and(eq(events.id, eventId), eq(events.status, 'published')))
    .returning();
  if (!updated) throw new AppError('CONFLICT', 'Status event berubah, coba lagi');
  return updated;
}

// Matriks tidak punya "event:read". Semua peran (termasuk staff, yang perlu event
// untuk check-in) boleh melihat event, jadi memakai registration:read.
export async function listEvents(ctx: Ctx, orgId: string) {
  await authorize(ctx, orgId, 'registration:read');
  return db.select().from(events).where(eq(events.orgId, orgId)).orderBy(desc(events.startsAt));
}

export async function getEvent(ctx: Ctx, eventId: string) {
  return loadAuthorized(ctx, eventId, 'registration:read');
}

/** Data event untuk halaman publik. Draft dianggap tidak ada. Tanpa data sensitif. */
export async function getPublicEvent(orgSlug: string, eventSlug: string) {
  const [row] = await db
    .select({
      id: events.id,
      slug: events.slug,
      title: events.title,
      description: events.description,
      venue: events.venue,
      startsAt: events.startsAt,
      price: events.price,
      quota: events.quota,
      reservedCount: events.reservedCount,
      status: events.status,
      orgName: organizations.name,
      orgSlug: organizations.slug,
    })
    .from(events)
    .innerJoin(organizations, eq(organizations.id, events.orgId))
    .where(and(eq(organizations.slug, orgSlug), eq(events.slug, eventSlug)))
    .limit(1);

  if (!row || row.status === 'draft') throw new AppError('NOT_FOUND');
  return row;
}
