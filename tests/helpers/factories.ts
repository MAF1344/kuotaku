import {sql} from 'drizzle-orm';
import type {Role} from '@/server/authz';
import type {Ctx, SessionUser} from '@/server/context';
import {db} from '@/db/client';
import {events, organizations, registrations, waitlistEntries, memberships} from '@/db/schema';
import {generateRegistrationCode} from '@/lib/codes';

let seq = 0;
const uniq = () => `${Date.now().toString(36)}${(seq++).toString(36)}`;
const minutesFromNow = (m: number) => new Date(Date.now() + m * 60_000);

type EventRef = {id: string; orgId: string};

export async function createOrg(overrides: Partial<typeof organizations.$inferInsert> = {}) {
  const [org] = await db
    .insert(organizations)
    .values({name: 'Org Tes', slug: `org-${uniq()}`, ...overrides})
    .returning();
  return org;
}

export async function createEvent(orgId: string, overrides: Partial<typeof events.$inferInsert> = {}) {
  const [event] = await db
    .insert(events)
    .values({
      orgId,
      title: 'Event Tes',
      slug: `event-${uniq()}`,
      startsAt: minutesFromNow(7 * 24 * 60),
      quota: 10,
      status: 'published',
      ...overrides,
    })
    .returning();
  return event;
}

export async function createRegistration(event: EventRef, overrides: Partial<typeof registrations.$inferInsert> = {}) {
  const [reg] = await db
    .insert(registrations)
    .values({
      orgId: event.orgId,
      eventId: event.id,
      code: generateRegistrationCode(),
      name: 'Peserta Tes',
      email: `peserta-${uniq()}@test.dev`,
      status: 'pending_payment',
      reservedUntil: minutesFromNow(15),
      ...overrides,
    })
    .returning();
  return reg;
}

export async function createWaitlistEntry(event: EventRef, overrides: Partial<typeof waitlistEntries.$inferInsert> = {}) {
  const [entry] = await db
    .insert(waitlistEntries)
    .values({
      orgId: event.orgId,
      eventId: event.id,
      name: 'Antre Tes',
      email: `antre-${uniq()}@test.dev`,
      ...overrides,
    })
    .returning();
  return entry;
}

export async function createUser(email = `user-${uniq()}@test.dev`): Promise<SessionUser> {
  const id = crypto.randomUUID();
  await db.execute(
    sql`INSERT INTO auth.users (id, email, aud, role)
        VALUES (${id}, ${email}, 'authenticated', 'authenticated')`,
  );
  return {id, email};
}

export async function addMembership(orgId: string, user: SessionUser, role: Role) {
  await db.insert(memberships).values({orgId, userId: user.id, email: user.email, role});
}

export const ctxFor = (user: SessionUser | null): Ctx => ({user});
