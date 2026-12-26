-- Custom SQL migration file, put your code below! --

-- Lepas satu reservasi pending_payment dan kembalikan kursinya.
-- Dipakai bersama oleh webhook Midtrans (cancel/expire) dan pg_cron (Fase 7).
-- Mengembalikan true hanya bila pemanggilan INI yang benar-benar melepas.
CREATE OR REPLACE FUNCTION release_registration(p_registration_id uuid, p_new_status registration_status)
RETURNS boolean
LANGUAGE plpgsql
AS $$
DECLARE
  v_event_id uuid;
  v_released uuid;
BEGIN
  IF p_new_status NOT IN ('expired', 'cancelled') THEN
    RAISE EXCEPTION 'release_registration: status tujuan harus expired atau cancelled, bukan %', p_new_status;
  END IF;

  SELECT event_id INTO v_event_id FROM registrations WHERE id = p_registration_id;
  IF v_event_id IS NULL THEN
    RETURN false;
  END IF;

  -- Urutan kunci: event dulu, baru registrasi (sama dengan registerForEvent) agar tidak deadlock.
  PERFORM 1 FROM events WHERE id = v_event_id FOR UPDATE;

  UPDATE registrations
     SET status = p_new_status, released_at = now()
   WHERE id = p_registration_id AND status = 'pending_payment'
  RETURNING id INTO v_released;

  IF v_released IS NULL THEN
    RETURN false; -- sudah dikonfirmasi/dilepas oleh proses lain
  END IF;

  UPDATE events SET reserved_count = reserved_count - 1 WHERE id = v_event_id;
  RETURN true;
END;
$$;

-- Fungsi di schema public otomatis bisa dipanggil lewat Data API (RPC). Tutup, sama seperti deny-all pada tabel.
REVOKE ALL ON FUNCTION release_registration(uuid, registration_status) FROM PUBLIC, anon, authenticated, service_role;