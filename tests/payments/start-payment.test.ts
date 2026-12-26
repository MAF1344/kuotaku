import {beforeEach, describe, expect, it, vi} from 'vitest';
import {eq} from 'drizzle-orm';
import {db} from '@/db/client';
import {payments} from '@/db/schema';
import {AppError, isAppError} from '@/lib/errors';
import type {createSnapTransaction} from '@/lib/midtrans/snap';
import {startPayment} from '@/server/services/payments';
import {resetDb} from '../helpers/db';
import {createEvent, createOrg, createRegistration} from '../helpers/factories';
import {expectAppError} from '../helpers/assert';

type CreateTx = typeof createSnapTransaction;
const SNAP = {token: 'tok-1', redirectUrl: 'https://pay.example/tok-1'};

const okMock = () => vi.fn<CreateTx>().mockResolvedValue(SNAP);

async function setup(opts: {price?: number; regOverrides?: Parameters<typeof createRegistration>[1]} = {}) {
  const org = await createOrg();
  const event = await createEvent(org.id, {price: opts.price ?? 50000});
  const reg = await createRegistration(event, opts.regOverrides);
  return {event, reg};
}

const paymentRows = (registrationId: string) => db.select().from(payments).where(eq(payments.registrationId, registrationId));

describe('startPayment', () => {
  beforeEach(async () => {
    await resetDb();
  });

  it('format kode salah atau kode tidak dikenal -> NOT_FOUND', async () => {
    const create = okMock();
    await expectAppError(startPayment('sembarang', create), 'NOT_FOUND');
    await expectAppError(startPayment('R-ABCDEFGHJK', create), 'NOT_FOUND');
    expect(create).not.toHaveBeenCalled();
  });

  it('event gratis -> CONFLICT, Midtrans tidak dipanggil', async () => {
    const {reg} = await setup({price: 0});
    const create = okMock();
    await expectAppError(startPayment(reg.code, create), 'CONFLICT');
    expect(create).not.toHaveBeenCalled();
  });

  it('status bukan pending_payment -> CONFLICT', async () => {
    const {reg} = await setup({regOverrides: {status: 'expired'}});
    const create = okMock();
    await expectAppError(startPayment(reg.code, create), 'CONFLICT');
    expect(create).not.toHaveBeenCalled();
  });

  it('sisa waktu hold < 60 detik -> CONFLICT', async () => {
    const {reg} = await setup({regOverrides: {reservedUntil: new Date(Date.now() + 30_000)}});
    const create = okMock();
    await expectAppError(startPayment(reg.code, create), 'CONFLICT');
    expect(create).not.toHaveBeenCalled();
  });

  it('sukses: simpan 1 baris payments; panggilan kedua memakai token yang sama', async () => {
    const {reg} = await setup();
    const create = okMock();

    const first = await startPayment(reg.code, create);
    expect(first).toEqual(SNAP);

    const rows = await paymentRows(reg.id);
    expect(rows).toHaveLength(1);
    expect(rows[0].orderId).toBe(`KQ-${reg.code}`);
    expect(rows[0].snapToken).toBe('tok-1');
    expect(rows[0].grossAmount).toBe(50000);

    const args = create.mock.calls[0][0];
    expect(args.orderId).toBe(`KQ-${reg.code}`);
    expect(args.grossAmount).toBe(50000);
    expect(args.expiryMinutes).toBeGreaterThanOrEqual(13); // hold 15 menit, sisa ~14,9
    expect(args.expiryMinutes).toBeLessThanOrEqual(15);

    const second = await startPayment(reg.code, create);
    expect(second).toEqual(SNAP);
    expect(create).toHaveBeenCalledTimes(1);
    expect(await paymentRows(reg.id)).toHaveLength(1);
  });

  it('5 klik paralel -> Midtrans dipanggil sekali, 1 baris payments', async () => {
    const {reg} = await setup();
    const create = vi.fn<CreateTx>().mockImplementation(async () => {
      await new Promise((r) => setTimeout(r, 100)); // beri waktu klik lain menabrak klaim
      return SNAP;
    });

    const results = await Promise.allSettled(Array.from({length: 5}, () => startPayment(reg.code, create)));

    expect(create).toHaveBeenCalledTimes(1);
    let fulfilled = 0;
    for (const r of results) {
      if (r.status === 'fulfilled') {
        fulfilled++;
        expect(r.value.token).toBe('tok-1');
      } else {
        expect(isAppError(r.reason, 'CONFLICT')).toBe(true);
      }
    }
    expect(fulfilled).toBeGreaterThanOrEqual(1);
    expect(await paymentRows(reg.id)).toHaveLength(1);
  });

  it('Midtrans gagal -> UPSTREAM, klaim dihapus, percobaan ulang berhasil', async () => {
    const {reg} = await setup();
    const create = vi.fn<CreateTx>().mockRejectedValueOnce(new AppError('UPSTREAM')).mockResolvedValueOnce(SNAP);

    await expectAppError(startPayment(reg.code, create), 'UPSTREAM');
    expect(await paymentRows(reg.id)).toHaveLength(0);

    const retry = await startPayment(reg.code, create);
    expect(retry).toEqual(SNAP);
    expect(await paymentRows(reg.id)).toHaveLength(1);
  });
});
