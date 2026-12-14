import {mkdirSync, writeFileSync} from 'node:fs';
import path from 'node:path';
import {count, eq} from 'drizzle-orm';
import {afterAll, beforeEach, describe, expect, it} from 'vitest';
import {db, queryClient} from '@/db/client';
import {events, registrations} from '@/db/schema';
import {isAppError} from '@/lib/errors';
import {registerForEvent} from '@/server/services/registrations';
import {resetDb} from '../helpers/db';
import {createEvent, createOrg} from '../helpers/factories';

const REQUESTS = 200;
const QUOTA = 50;

beforeEach(async () => {
  await resetDb();
});

afterAll(async () => {
  await queryClient.end();
});

async function snapshot(eventId: string) {
  const [ev] = await db.select({n: events.reservedCount}).from(events).where(eq(events.id, eventId));
  const [rows] = await db.select({n: count()}).from(registrations).where(eq(registrations.eventId, eventId));
  return {reservedCount: ev.n, registrationRows: rows.n};
}

describe('anti-overselling (klaim C1)', () => {
  it(`${REQUESTS} pendaftar paralel ke kuota ${QUOTA} → tepat ${QUOTA} berhasil`, async () => {
    const org = await createOrg();
    const ev = await createEvent(org.id, {quota: QUOTA, price: 50_000, status: 'published'});

    const started = performance.now();
    const results = await Promise.allSettled(Array.from({length: REQUESTS}, (_, i) => registerForEvent({eventId: ev.id, name: `Peserta ${i}`, email: `peserta${i}@test.dev`})));
    const durationMs = Math.round(performance.now() - started);

    const accepted = results.filter((r) => r.status === 'fulfilled').length;
    const soldOut = results.filter((r) => r.status === 'rejected' && isAppError(r.reason, 'SOLD_OUT')).length;
    const {reservedCount, registrationRows} = await snapshot(ev.id);

    // Bukti untuk CV: di-commit ke repo.
    const dir = path.resolve(process.cwd(), 'metrics');
    mkdirSync(dir, {recursive: true});
    writeFileSync(
      path.join(dir, 'concurrency.json'),
      JSON.stringify(
        {
          claim: 'C1',
          requests: REQUESTS,
          quota: QUOTA,
          accepted,
          rejectedSoldOut: soldOut,
          otherErrors: REQUESTS - accepted - soldOut,
          finalReservedCount: reservedCount,
          registrationRows,
          oversold: registrationRows > QUOTA,
          durationMs,
          ranAt: new Date().toISOString(),
        },
        null,
        2,
      ) + '\n',
    );

    expect(accepted).toBe(QUOTA);
    expect(soldOut).toBe(REQUESTS - QUOTA);
    expect(reservedCount).toBe(QUOTA);
    expect(registrationRows).toBe(QUOTA);
  }, 60_000);

  it('20 request paralel dengan email sama → 1 registrasi, counter tidak bocor', async () => {
    const org = await createOrg();
    const ev = await createEvent(org.id, {quota: 10, price: 50_000});

    const results = await Promise.allSettled(Array.from({length: 20}, () => registerForEvent({eventId: ev.id, name: 'Budi', email: 'budi@test.dev'})));

    const accepted = results.filter((r) => r.status === 'fulfilled').length;
    const conflicts = results.filter((r) => r.status === 'rejected' && isAppError(r.reason, 'CONFLICT')).length;
    const {reservedCount, registrationRows} = await snapshot(ev.id);

    expect(accepted).toBe(1);
    expect(conflicts).toBe(19);
    expect(reservedCount).toBe(1);
    expect(registrationRows).toBe(1);
  }, 60_000);
});
