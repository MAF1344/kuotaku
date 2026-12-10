import {sql} from 'drizzle-orm';
import {afterAll, describe, expect, it} from 'vitest';
import {db, queryClient} from '@/db/client';

describe('database', () => {
  afterAll(async () => {
    await queryClient.end();
  });

  it('bisa terhubung ke Postgres', async () => {
    const rows = await db.execute<{ok: number}>(sql`select 1 as ok`);
    expect(rows[0].ok).toBe(1);
  });
});
