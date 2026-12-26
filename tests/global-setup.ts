import postgres from 'postgres';

const JOB_NAME = 'release-expired-reservations';
const LOCAL_HOSTS = ['localhost', '127.0.0.1', '::1', '[::1]'];

async function setJobActive(url: string, active: boolean) {
  const client = postgres(url, {max: 1, prepare: false});
  try {
    const [{exists}] = await client<{exists: boolean}[]>`SELECT to_regclass('cron.job') IS NOT NULL AS exists`;
    if (!exists) {
      console.warn('[global-setup] pg_cron belum terpasang, penjeda dilewati');
      return;
    }
    await client`
      SELECT cron.alter_job(jobid, active := ${active}::boolean)
        FROM cron.job
       WHERE jobname = ${JOB_NAME}`;
  } finally {
    await client.end();
  }
}

/** Jeda job pg_cron selama seluruh `vitest run`; nyalakan lagi di akhir. */
export default async function setup() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL belum di-set');
  if (!LOCAL_HOSTS.includes(new URL(url).hostname)) {
    throw new Error('global-setup menolak database non-lokal');
  }

  await setJobActive(url, false);
  return async () => {
    await setJobActive(url, true);
  };
}
