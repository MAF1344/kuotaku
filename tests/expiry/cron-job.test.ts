import {afterAll, describe, expect, it} from 'vitest';
import {sql} from 'drizzle-orm';
import {db, queryClient} from '@/db/client';

afterAll(async () => {
  await queryClient.end();
});

const JOB_NAME = 'release-expired-reservations';

describe('jadwal pg_cron', () => {
  it('job pelepasan reservasi terpasang tiap 30 detik', async () => {
    const rows = await db.execute<{schedule: string; command: string}>(sql`SELECT schedule, command FROM cron.job WHERE jobname = ${JOB_NAME}`);
    expect(rows).toHaveLength(1);
    expect(rows[0].schedule).toBe('30 seconds');
    expect(rows[0].command).toContain('release_expired_reservations()');
  });

  it('dijeda selama tes oleh globalSetup', async () => {
    const rows = await db.execute<{active: boolean}>(sql`SELECT active FROM cron.job WHERE jobname = ${JOB_NAME}`);
    expect(rows[0].active).toBe(false);
  });
});
