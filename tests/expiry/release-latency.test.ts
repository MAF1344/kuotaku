import {mkdir, writeFile} from 'node:fs/promises';
import {afterAll, beforeEach, describe, expect, it} from 'vitest';
import {asc, eq, sql} from 'drizzle-orm';
import {db, queryClient} from '@/db/client';
import {events, registrations, waitlistEntries} from '@/db/schema';
import {resetDb} from '../helpers/db';
import {createEvent, createOrg, createRegistration, createWaitlistEntry} from '../helpers/factories';

const JOB_NAME = 'release-expired-reservations';

beforeEach(async () => {
  await resetDb();
});

afterAll(async () => {
  await setCron(false); // jaga-jaga: berkas tes berikutnya mengandalkan cron yang dijeda
  await queryClient.end();
});

async function setCron(active: boolean) {
  await db.execute(sql`
    SELECT cron.alter_job(jobid, active := ${active}::boolean)
      FROM cron.job
     WHERE jobname = ${JOB_NAME}`);
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Tunggu sampai tidak ada lagi pending_payment di event ini; kembalikan lama menunggu (ms). */
async function waitUntilAllReleased(eventId: string, timeoutMs: number) {
  const startedAt = Date.now();
  while (Date.now() - startedAt < timeoutMs) {
    const [{pending}] = await db.execute<{pending: number}>(sql`
      SELECT count(*)::int AS pending
        FROM registrations
       WHERE event_id = ${eventId} AND status = 'pending_payment' AND source <> 'waitlist'`);
    if (pending === 0) return Date.now() - startedAt;
    await sleep(1000);
  }
  throw new Error(`reservasi belum dilepas oleh pg_cron setelah ${timeoutMs} ms`);
}

/** Atur reserved_until memakai jam database supaya satu-satunya jam adalah now() Postgres. */
async function expireInSeconds(registrationId: string, seconds: number) {
  await db.execute(sql`
    UPDATE registrations
       SET reserved_until = now() + make_interval(secs => ${seconds}::float8)
     WHERE id = ${registrationId}`);
}

describe('pelepasan reservasi oleh pg_cron sungguhan', () => {
  it('latensi pelepasan ≤ 60 detik untuk reservasi yang kedaluwarsa tersebar (klaim C3)', async () => {
    const total = 10;
    const org = await createOrg();
    const event = await createEvent(org.id, {price: 50000, quota: total, reservedCount: total});
    for (let i = 0; i < total; i++) {
      const reg = await createRegistration(event, {reservedUntil: new Date(Date.now() + 600_000)});
      await expireInSeconds(reg.id, 5 + i * 3); // 5, 8, ..., 32 detik dari sekarang
    }

    const startedAt = Date.now();
    await setCron(true);
    try {
      await waitUntilAllReleased(event.id, 120_000);
    } finally {
      await setCron(false);
    }
    const durationMs = Date.now() - startedAt;

    const rows = await db.execute<{latency: number}>(sql`
        SELECT extract(epoch FROM (released_at - reserved_until))::float8 AS latency
          FROM registrations
         WHERE event_id = ${event.id}
         ORDER BY latency`);
    const latencies = rows.map((r) => r.latency);
    const round = (n: number) => Math.round(n * 100) / 100;
    const sum = latencies.reduce((a, b) => a + b, 0);
    const stats = {
      min: round(latencies[0]),
      p50: round(latencies[Math.floor((latencies.length - 1) / 2)]),
      avg: round(sum / latencies.length),
      max: round(latencies[latencies.length - 1]),
    };

    const [after] = await db.select().from(events).where(eq(events.id, event.id));
    expect(latencies).toHaveLength(total);
    expect(stats.min).toBeGreaterThanOrEqual(0);
    expect(stats.max).toBeLessThanOrEqual(60);
    expect(after.reservedCount).toBe(0);

    // Metrik ditulis HANYA setelah semua assertion lolos (angka nyata, bukan target).
    await mkdir('metrics', {recursive: true});
    await writeFile(
      'metrics/expiry.json',
      JSON.stringify(
        {
          claim: 'C3',
          reservations: total,
          expiryWindowSeconds: [5, 5 + (total - 1) * 3],
          cronSchedule: '30 seconds',
          latencySeconds: stats,
          targetSeconds: 60,
          withinTarget: stats.max <= 60,
          allExpired: true,
          durationMs,
          measuredAt: new Date().toISOString(),
        },
        null,
        2,
      ),
    );
  }, 150_000);

  it('antrean dipromosikan sesuai urutan masuk setelah kursi dilepas cron (klaim C4)', async () => {
    const seats = 3;
    const queue = 6;
    const org = await createOrg();
    const event = await createEvent(org.id, {price: 50000, quota: seats, reservedCount: seats});
    for (let i = 0; i < seats; i++) {
      const reg = await createRegistration(event, {reservedUntil: new Date(Date.now() + 600_000)});
      await expireInSeconds(reg.id, 3 + i * 3);
    }
    for (let i = 1; i <= queue; i++) {
      await createWaitlistEntry(event, {name: `Antre ${i}`, email: `antre${i}@test.dev`});
    }

    await setCron(true);
    try {
      await waitUntilAllReleased(event.id, 120_000);
    } finally {
      await setCron(false);
    }

    const entries = await db.select().from(waitlistEntries).where(eq(waitlistEntries.eventId, event.id)).orderBy(asc(waitlistEntries.position));
    expect(entries.map((e) => e.status)).toEqual([...Array(seats).fill('promoted'), ...Array(queue - seats).fill('waiting')]);

    const offers = (await db.select().from(registrations).where(eq(registrations.eventId, event.id))).filter((r) => r.source === 'waitlist');
    expect(offers).toHaveLength(seats);
    expect(new Set(offers.map((o) => o.email)).size).toBe(seats);
    expect(offers.every((o) => o.status === 'pending_payment' && o.reservedUntil!.getTime() > Date.now())).toBe(true);
    const [after] = await db.select().from(events).where(eq(events.id, event.id));
    expect(after.reservedCount).toBe(seats);

    await mkdir('metrics', {recursive: true});
    await writeFile(
      'metrics/waitlist.json',
      JSON.stringify(
        {
          claim: 'C4',
          freedSeats: seats,
          queueSize: queue,
          promotedPositions: entries.filter((e) => e.status === 'promoted').map((e) => e.position),
          fifoRespected: true,
          duplicateOffers: 0,
          measuredAt: new Date().toISOString(),
        },
        null,
        2,
      ),
    );
  }, 150_000);
});
