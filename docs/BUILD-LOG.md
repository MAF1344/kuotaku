# Build Log — KuotaKu

## Fase 8 — Outbox Email, Halaman Tiket (`/t/[code]`), & Check-in (2026-12-25)

### Yang dibangun
- **Outbox worker** (`src/server/services/outbox.ts`):
  - `computeBackoffSeconds`: backoff eksponensial murni (30s, 60s, 120s, 240s, dst., batas atas 3600s).
  - `recoverStaleLocks`: mengembalikan baris `sending` dengan `locked_at` > 5 menit ke `pending`.
  - `claimBatch`: klaim atomik menggunakan `FOR UPDATE SKIP LOCKED` dalam transaksi agar dua worker paralel tidak pernah mengirim baris yang sama.
  - `processBatch`: menyuntikkan `EmailSender` (DI) agar mudah dites tanpa memanggil Resend; sukses → `sent`, gagal → `pending` + backoff, setelah 5 percobaan gagal → `dead`.
- **Pengirim email Resend & template** (`src/lib/email/templates.ts`, `src/lib/email/resend.ts`):
  - Template `ticket` dan `waitlist_offer` (HTML ter-escape + versi teks polos) dengan tautan `APP_URL/t/<kode>` dan `APP_URL/r/<kode>`.
  - Tanpa domain terverifikasi, pengirim default `onboarding@resend.dev` hanya bisa mengirim ke email pemilik akun Resend (dicatat sebagai keterbatasan demo).
- **Endpoint internal & skrip lokal**:
  - `POST /api/internal/outbox` (`src/app/api/internal/outbox/route.ts`): `await connection()`, verifikasi `Authorization: Bearer <CRON_SECRET>` waktu-konstan (`sha256` + `timingSafeEqual`), fail-closed (500) bila `CRON_SECRET` belum disetel.
  - `scripts/outbox-dev.ts`: loop lokal interval 5 detik untuk pengembangan.
- **Halaman tiket publik & check-in idempoten**:
  - `src/app/t/[code]/page.tsx`: validasi `TICKET_CODE`, QR code dibuat di server (`qrcode` data-URL, tanpa PII), tidak membocorkan email.
  - `getTicketByCode` & `checkinTicket` (`src/server/services/tickets.ts`): muat resource dulu lalu `authorize(ctx, row.orgId, 'ticket:checkin')` (anti-IDOR); update atomik `WHERE checked_in_at IS NULL`.
  - `src/app/dashboard/[orgSlug]/checkin/*` + tautan navigasi `Check-in` di layout org.

### Keputusan & alternatif yang ditolak
- **Optionality `RESEND_API_KEY` & `CRON_SECRET` di `src/lib/env.ts`**: divalidasi opsional saat boot modul lalu dicek keras saat runtime (`createResendSender()` dan `/api/internal/outbox` fail-closed). Menolak memaksa wajib saat boot sekarang agar `npm test`/dev tidak langsung gagal sebelum `.env.local` diisi.
- **QR sebagai PNG data-URL (`<img>`)**: lebih aman daripada menyuntikkan raw SVG lewat `dangerouslySetInnerHTML`, dan tidak memerlukan request eksternal.
- **Hashing SHA-256 sebelum `timingSafeEqual`**: mencegah kebocoran panjang token dan menghindari `RangeError` saat panjang header berbeda.

### Bukti verifikasi
- `npm run typecheck`: ✅ 0 error
- `npm run lint`: ✅ 0 error
- `npm test`: ✅ **28 file, 166 tes lulus** (18 tes baru di Fase 8)

## Fase 9 — Suite Tes RBAC Lengkap & Coverage v8 (2026-12-26)

### Yang dibangun
- **Matriks RBAC & IDOR lintas tenant** (`tests/authz/rbac-matrix.test.ts`):
  - 8 permission × 5 aktor (`owner`, `admin`, `staff`, `other_org_owner`, `non_member`) = **40 tes** menggunakan `it.each`.
  - 3 tes isolasi lintas tenant (IDOR): `admin` org A tidak bisa `getEvent`, `updateEvent`, `publishEvent`, `closeEvent`, `listRegistrations`, `exportRegistrationsCsv` milik org B; `owner` org A tidak bisa `checkinTicket` milik org B (semua → `NOT_FOUND`).
- **Konfigurasi coverage v8** (`vitest.config.mts`, `package.json`):
  - Mencakup `src/server/**` dan `src/lib/**` tanpa mengecualikan berkas.
  - Reporter `text` + `json-summary` (tersedia via `npm run test:coverage` dan `npm run test:metrics`).

### Bukti verifikasi
- Jalankan `npm run test:metrics` dan salin `coverage/coverage-summary.json` ke `metrics/coverage-summary.json` untuk mencatat angka nyata C5 & C6.

## Fase 10 — Docker & CI GitHub Actions (2026-12-26)

### Yang dibangun
- `next.config.ts`: menambahkan `output: "standalone"`.
- `Dockerfile`: multi-stage build (`deps` → `builder` → `runner`), `node:24-alpine`, user non-root `nextjs`.
- `.dockerignore`: mengecualikan `.env*`, `node_modules`, `.next`, `coverage`, `metrics`, `tests`, `docs`, `supabase`.
- `docker-compose.yml`: menjalankan app terhadap Supabase lokal via `host.docker.internal`.
- `.github/workflows/ci.yml`: pipeline 3 job berurutan (`quality` → `test` dengan `supabase/setup-cli` + `pg_cron` + upload artifact `metrics/` → `build` Docker).

## Fase 12 — Load Test k6 & Pengumpulan Metrik (2026-12-26)

### Yang dibangun
- `load/k6-mixed.js`: beban campuran 50 VU (80% GET `/e/[orgSlug]/[eventSlug]`, 20% POST `/api/register`), menyimpan ringkasan ke `metrics/k6-summary.json`.
- `scripts/collect-metrics.ts`: menggabungkan semua metrik `metrics/*.json` menjadi `METRICS.md`.
