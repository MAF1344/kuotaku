-- Custom SQL migration file, put your code below! --

-- pg_cron: jalankan pelepasan reservasi kedaluwarsa tiap 30 detik (jadwal detik didukung pg_cron >= 1.5).
CREATE EXTENSION IF NOT EXISTS pg_cron WITH SCHEMA pg_catalog;
GRANT USAGE ON SCHEMA cron TO postgres;
GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA cron TO postgres;

-- cron.schedule dengan nama yang sama = upsert, jadi migrasi ini aman diulang.
SELECT cron.schedule(
  'release-expired-reservations',
  '30 seconds',
  'SELECT release_expired_reservations()'
);