-- Custom SQL migration file, put your code below! --

-- Kode acak untuk bearer token (kode registrasi). Alfabet HARUS sama dengan src/lib/codes.ts (dijaga oleh tes).
-- Sumber acak: gen_random_uuid() (CSPRNG). Byte 6 dan 8 dilewati (bit versi/varian UUID tidak acak penuh).
-- Rejection sampling (byte >= 248 dibuang, 248 = 31 x 8) agar tidak ada bias modulo.
CREATE OR REPLACE FUNCTION generate_code(p_prefix text, p_len integer)
RETURNS text
LANGUAGE plpgsql
AS $$
DECLARE
  c_alphabet constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  v_out text := '';
  v_bytes bytea;
  v_byte integer;
  i integer;
BEGIN
  WHILE length(v_out) < p_len LOOP
    v_bytes := uuid_send(gen_random_uuid());
    FOR i IN 0..15 LOOP
      CONTINUE WHEN i IN (6, 8);
      v_byte := get_byte(v_bytes, i);
      CONTINUE WHEN v_byte >= 248;
      v_out := v_out || substr(c_alphabet, 1 + (v_byte % 31), 1);
      EXIT WHEN length(v_out) = p_len;
    END LOOP;
  END LOOP;
  RETURN p_prefix || v_out;
END;
$$;

-- Tawarkan kursi kosong ke antrean terdepan (FIFO menurut position). Mengembalikan jumlah yang dipromosikan.
CREATE OR REPLACE FUNCTION promote_waitlist(p_event_id uuid)
RETURNS integer
LANGUAGE plpgsql
AS $$
DECLARE
  v_event events%ROWTYPE;
  v_entry waitlist_entries%ROWTYPE;
  v_reg_id uuid;
  v_code text;
  v_reserved_until timestamptz;
  v_constraint text;
  v_promoted integer := 0;
BEGIN
  -- Kunci event dulu (urutan kunci sama dengan registerForEvent dan release_registration).
  SELECT * INTO v_event FROM events WHERE id = p_event_id FOR UPDATE;
  IF NOT FOUND OR v_event.status <> 'published' OR v_event.price = 0 THEN
    RETURN 0;
  END IF;

  WHILE v_event.reserved_count < v_event.quota LOOP
    SELECT * INTO v_entry
      FROM waitlist_entries
     WHERE event_id = p_event_id AND status = 'waiting'
     ORDER BY position
     LIMIT 1
     FOR UPDATE SKIP LOCKED;
    EXIT WHEN NOT FOUND;

    v_reserved_until := now() + make_interval(mins => v_event.hold_minutes);

    BEGIN
      INSERT INTO registrations (org_id, event_id, code, name, email, status, source, reserved_until)
      VALUES (v_event.org_id, v_event.id, generate_code('R-', 10), v_entry.name, v_entry.email,
              'pending_payment', 'waitlist', v_reserved_until)
      RETURNING id, code INTO v_reg_id, v_code;
    EXCEPTION WHEN unique_violation THEN
      GET STACKED DIAGNOSTICS v_constraint = CONSTRAINT_NAME;
      IF v_constraint IS DISTINCT FROM 'registrations_event_email_active_uq' THEN
        RAISE; -- bentrok lain (mis. kode ganda) bukan urusan kita: gagal keras
      END IF;
      -- Email ini sudah punya registrasi aktif: entri antrean tidak berlaku lagi, lanjut ke berikutnya.
      UPDATE waitlist_entries SET status = 'cancelled' WHERE id = v_entry.id;
      CONTINUE;
    END;

    UPDATE events SET reserved_count = reserved_count + 1 WHERE id = v_event.id;
    v_event.reserved_count := v_event.reserved_count + 1;

    UPDATE waitlist_entries
       SET status = 'promoted', promoted_at = now(), registration_id = v_reg_id
     WHERE id = v_entry.id;

    -- Email penawaran ditulis di transaksi yang sama (outbox); pengirimnya di Fase 8.
    INSERT INTO outbox_emails (dedupe_key, to_email, template, payload)
    VALUES (
      'waitlist_offer:' || v_reg_id,
      v_entry.email,
      'waitlist_offer',
      jsonb_build_object(
        'name', v_entry.name,
        'registrationCode', v_code,
        'eventTitle', v_event.title,
        'startsAt', v_event.starts_at,
        'venue', v_event.venue,
        'reservedUntil', v_reserved_until
      )
    );

    v_promoted := v_promoted + 1;
  END LOOP;

  RETURN v_promoted;
END;
$$;

-- release_registration versi baru: setelah kursi kembali, langsung tawarkan ke antrean (satu transaksi).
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
  PERFORM promote_waitlist(v_event_id);
  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION generate_code(text, integer) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION promote_waitlist(uuid) FROM PUBLIC, anon, authenticated, service_role;