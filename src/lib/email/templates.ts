import {z} from 'zod';
import {formatWib} from '@/lib/datetime';

export type RenderedEmail = {
  subject: string;
  html: string;
  text: string;
};

const ticketPayloadSchema = z.object({
  name: z.string().min(1),
  registrationCode: z.string().min(1),
  ticketCode: z.string().min(1),
  eventTitle: z.string().min(1),
  startsAt: z.string().min(1),
  venue: z.string().nullable().optional(),
});

const waitlistOfferPayloadSchema = z.object({
  name: z.string().min(1),
  registrationCode: z.string().min(1),
  eventTitle: z.string().min(1),
  startsAt: z.string().min(1),
  venue: z.string().nullable().optional(),
  reservedUntil: z.string().min(1),
});

function escapeHtml(raw: string): string {
  return raw
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function safeBaseUrl(appUrl: string): string {
  return appUrl.replace(/\/+$/, '');
}

function formatDateSafely(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? iso : formatWib(date);
}

/** Render template email outbox menjadi subject, HTML sederhana, dan versi teks polos. */
export function renderEmailTemplate(template: string, payload: unknown, appUrl: string): RenderedEmail {
  const baseUrl = safeBaseUrl(appUrl);

  if (template === 'ticket') {
    const p = ticketPayloadSchema.parse(payload);
    const ticketUrl = `${baseUrl}/t/${encodeURIComponent(p.ticketCode)}`;
    const startsAtWib = formatDateSafely(p.startsAt);
    const venueText = p.venue ? p.venue : 'TBA';

    const subject = `Tiketmu untuk ${p.eventTitle}`;
    const text = [
      `Halo ${p.name},`,
      '',
      `Pendaftaranmu untuk ${p.eventTitle} sudah terkonfirmasi.`,
      `Kode tiket: ${p.ticketCode}`,
      `Kode registrasi: ${p.registrationCode}`,
      `Waktu: ${startsAtWib}`,
      `Lokasi: ${venueText}`,
      '',
      `Lihat tiket dan QR code: ${ticketUrl}`,
    ].join('\n');

    const html = [
      `<p>Halo <strong>${escapeHtml(p.name)}</strong>,</p>`,
      `<p>Pendaftaranmu untuk <strong>${escapeHtml(p.eventTitle)}</strong> sudah terkonfirmasi.</p>`,
      '<ul>',
      `<li>Kode tiket: <code>${escapeHtml(p.ticketCode)}</code></li>`,
      `<li>Kode registrasi: <code>${escapeHtml(p.registrationCode)}</code></li>`,
      `<li>Waktu: ${escapeHtml(startsAtWib)}</li>`,
      `<li>Lokasi: ${escapeHtml(venueText)}</li>`,
      '</ul>',
      `<p><a href="${escapeHtml(ticketUrl)}">Buka tiket &amp; QR code</a></p>`,
    ].join('\n');

    return {subject, html, text};
  }

  if (template === 'waitlist_offer') {
    const p = waitlistOfferPayloadSchema.parse(payload);
    const statusUrl = `${baseUrl}/r/${encodeURIComponent(p.registrationCode)}`;
    const startsAtWib = formatDateSafely(p.startsAt);
    const reservedUntilWib = formatDateSafely(p.reservedUntil);
    const venueText = p.venue ? p.venue : 'TBA';

    const subject = `Kursi tersedia untuk ${p.eventTitle}`;
    const text = [
      `Halo ${p.name},`,
      '',
      `Ada kursi kosong dari waiting list untuk ${p.eventTitle}.`,
      `Kursi ditahan untukmu sampai: ${reservedUntilWib}`,
      `Kode registrasi: ${p.registrationCode}`,
      `Waktu event: ${startsAtWib}`,
      `Lokasi: ${venueText}`,
      '',
      `Selesaikan pembayaran sebelum batas waktu: ${statusUrl}`,
    ].join('\n');

    const html = [
      `<p>Halo <strong>${escapeHtml(p.name)}</strong>,</p>`,
      `<p>Ada kursi kosong dari waiting list untuk <strong>${escapeHtml(p.eventTitle)}</strong>.</p>`,
      '<ul>',
      `<li>Ditahan sampai: <strong>${escapeHtml(reservedUntilWib)}</strong></li>`,
      `<li>Kode registrasi: <code>${escapeHtml(p.registrationCode)}</code></li>`,
      `<li>Waktu event: ${escapeHtml(startsAtWib)}</li>`,
      `<li>Lokasi: ${escapeHtml(venueText)}</li>`,
      '</ul>',
      `<p><a href="${escapeHtml(statusUrl)}">Lanjutkan pembayaran</a></p>`,
    ].join('\n');

    return {subject, html, text};
  }

  throw new Error(`Template email tidak dikenal: ${template}`);
}
