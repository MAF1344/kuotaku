import {describe, expect, it, vi} from 'vitest';

describe('POST /api/internal/outbox auth', () => {
  it('mengembalikan 401 tanpa header Authorization atau dengan secret salah', async () => {
    vi.resetModules();
    vi.doMock('next/server', async () => {
      const actual = await vi.importActual<typeof import('next/server')>('next/server');
      return {...actual, connection: vi.fn().mockResolvedValue(undefined)};
    });
    vi.doMock('@/lib/env', () => ({
      env: {
        CRON_SECRET: 'test-cron-secret-123',
        RESEND_API_KEY: 're_test_key',
        EMAIL_FROM: 'KuotaKu <onboarding@resend.dev>',
        APP_URL: 'http://localhost:3000',
      },
    }));

    const {POST} = await import('@/app/api/internal/outbox/route');

    const resMissing = await POST(new Request('http://localhost:3000/api/internal/outbox', {method: 'POST'}));
    expect(resMissing.status).toBe(401);

    const resWrong = await POST(
      new Request('http://localhost:3000/api/internal/outbox', {
        method: 'POST',
        headers: {authorization: 'Bearer wrong-secret'},
      }),
    );
    expect(resWrong.status).toBe(401);
  });

  it('mengembalikan 500 jika CRON_SECRET belum dikonfigurasi (fail closed)', async () => {
    vi.resetModules();
    vi.doMock('next/server', async () => {
      const actual = await vi.importActual<typeof import('next/server')>('next/server');
      return {...actual, connection: vi.fn().mockResolvedValue(undefined)};
    });
    vi.doMock('@/lib/env', () => ({
      env: {
        CRON_SECRET: undefined,
        RESEND_API_KEY: 're_test_key',
        EMAIL_FROM: 'KuotaKu <onboarding@resend.dev>',
        APP_URL: 'http://localhost:3000',
      },
    }));

    const {POST} = await import('@/app/api/internal/outbox/route');
    const res = await POST(
      new Request('http://localhost:3000/api/internal/outbox', {
        method: 'POST',
        headers: {authorization: 'Bearer anything'},
      }),
    );
    expect(res.status).toBe(500);
  });
});
