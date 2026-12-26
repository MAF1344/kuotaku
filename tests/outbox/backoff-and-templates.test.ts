import {describe, expect, it} from 'vitest';
import {verifyCronAuth} from '@/app/api/internal/outbox/route';
import {renderEmailTemplate} from '@/lib/email/templates';
import {computeBackoffSeconds} from '@/server/services/outbox';

describe('computeBackoffSeconds', () => {
  it('menghitung backoff eksponensial dengan batas atas 1 jam', () => {
    expect(computeBackoffSeconds(1)).toBe(30);
    expect(computeBackoffSeconds(2)).toBe(60);
    expect(computeBackoffSeconds(3)).toBe(120);
    expect(computeBackoffSeconds(4)).toBe(240);
    expect(computeBackoffSeconds(5)).toBe(480);
    expect(computeBackoffSeconds(20)).toBe(3600);
  });
});

describe('renderEmailTemplate', () => {
  it('merender template ticket dengan tautan tiket dan escape HTML', () => {
    const rendered = renderEmailTemplate(
      'ticket',
      {
        name: 'Budi <Script>',
        registrationCode: 'R-ABCDEFGHJK',
        ticketCode: 'T-ABCDEFGHJK23',
        eventTitle: 'Workshop Next.js',
        startsAt: '2026-12-30T03:00:00.000Z',
        venue: 'Jakarta & Online',
      },
      'https://kuotaku.example/',
    );

    expect(rendered.subject).toContain('Workshop Next.js');
    expect(rendered.text).toContain('https://kuotaku.example/t/T-ABCDEFGHJK23');
    expect(rendered.html).toContain('Budi &lt;Script&gt;');
    expect(rendered.html).toContain('Jakarta &amp; Online');
    expect(rendered.html).not.toContain('<Script>');
  });

  it('merender template waitlist_offer dengan tautan status registrasi', () => {
    const rendered = renderEmailTemplate(
      'waitlist_offer',
      {
        name: 'Siti',
        registrationCode: 'R-ZYXWVUTSRQ',
        eventTitle: 'Meetup Postgres',
        startsAt: '2026-12-30T03:00:00.000Z',
        venue: null,
        reservedUntil: '2026-12-25T13:00:00.000Z',
      },
      'https://kuotaku.example',
    );

    expect(rendered.subject).toContain('Meetup Postgres');
    expect(rendered.text).toContain('https://kuotaku.example/r/R-ZYXWVUTSRQ');
    expect(rendered.text).toContain('TBA');
  });

  it('melempar error untuk template tidak dikenal', () => {
    expect(() => renderEmailTemplate('unknown', {}, 'https://kuotaku.example')).toThrow('Template email tidak dikenal');
  });
});

describe('verifyCronAuth', () => {
  it('menerima Bearer token yang cocok persis dan menolak sisanya', () => {
    expect(verifyCronAuth('Bearer rahasia-panjang', 'rahasia-panjang')).toBe(true);
    expect(verifyCronAuth('Bearer rahasia-salah', 'rahasia-panjang')).toBe(false);
    expect(verifyCronAuth('Bearer rahasia', 'rahasia-panjang')).toBe(false);
    expect(verifyCronAuth('rahasia-panjang', 'rahasia-panjang')).toBe(false);
    expect(verifyCronAuth(null, 'rahasia-panjang')).toBe(false);
    expect(verifyCronAuth('Bearer ', '')).toBe(false);
  });
});
