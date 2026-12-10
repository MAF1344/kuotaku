-- Custom SQL migration file, put your code below! --
-- Aktifkan RLS tanpa policy = tidak ada baris yang bisa dibaca/ditulis
-- oleh role anon & authenticated lewat Data API (REST/GraphQL) Supabase.
ALTER TABLE organizations         ENABLE ROW LEVEL SECURITY;
ALTER TABLE memberships           ENABLE ROW LEVEL SECURITY;
ALTER TABLE events                ENABLE ROW LEVEL SECURITY;
ALTER TABLE registrations         ENABLE ROW LEVEL SECURITY;
ALTER TABLE payments              ENABLE ROW LEVEL SECURITY;
ALTER TABLE payment_notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE tickets               ENABLE ROW LEVEL SECURITY;
ALTER TABLE waitlist_entries      ENABLE ROW LEVEL SECURITY;
ALTER TABLE outbox_emails         ENABLE ROW LEVEL SECURITY;

-- Lapisan kedua: cabut juga hak akses tabel untuk kedua role tersebut.
REVOKE ALL ON ALL TABLES    IN SCHEMA public FROM anon, authenticated;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM anon, authenticated;