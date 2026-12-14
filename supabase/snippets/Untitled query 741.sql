INSERT INTO registrations (org_id, event_id, code, name, email, status, paid_at)
SELECT org_id, id, 'R-DEMO1', 'Budi Santoso', 'budi@contoh.com', 'confirmed', now()
FROM events WHERE slug = 'event-tes-1';

INSERT INTO registrations (org_id, event_id, code, name, email, status)
SELECT org_id, id, 'R-DEMO2', '=1+1 Tes Formula', 'ani@contoh.com', 'pending_payment'
FROM events WHERE slug = 'event-tes-1';