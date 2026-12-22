-- Custom SQL migration file, put your code below! --

-- Lepas reservasi pending_payment yang sudah lewat reserved_until. Mengembalikan jumlah yang benar-benar dilepas.
-- Idempoten dan aman dipanggil paralel: penguncian + pengecekan status ulang ada di release_registration().
CREATE OR REPLACE FUNCTION release_expired_reservations(p_limit integer DEFAULT 500)
RETURNS integer
LANGUAGE plpgsql
AS $$
DECLARE
  v_id uuid;
  v_released integer := 0;
BEGIN
  FOR v_id IN
    SELECT id
      FROM registrations
     WHERE status = 'pending_payment' AND reserved_until <= now()
     ORDER BY reserved_until
     LIMIT p_limit
  LOOP
    BEGIN
      IF release_registration(v_id, 'expired') THEN
        v_released := v_released + 1;
      END IF;
    EXCEPTION WHEN OTHERS THEN
      -- Satu item bermasalah tidak boleh menghentikan batch; putaran cron berikutnya mencoba lagi.
      RAISE WARNING 'release_expired_reservations: gagal melepas % (%)', v_id, SQLERRM;
    END;
  END LOOP;

  RETURN v_released;
END;
$$;

REVOKE ALL ON FUNCTION release_expired_reservations(integer) FROM PUBLIC, anon, authenticated, service_role;