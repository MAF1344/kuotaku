import {describe, it, expect, vi} from 'vitest';
import {createSnapTransaction} from '@/lib/midtrans/snap';
import {env} from '@/lib/env';
import {expectAppError} from '../helpers/assert';

const input = {
  orderId: 'KQ-R-ABCDEFGHJK',
  grossAmount: 50000,
  itemName: 'Workshop Next.js',
  customer: {name: 'Budi', email: 'budi@test.dev', phone: null},
  expiryMinutes: 10,
};

describe('createSnapTransaction', () => {
  it('mengirim request benar dan mengembalikan token + redirectUrl', async () => {
    const fake = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({token: 'tok-123', redirect_url: 'https://pay.example/tok-123'}), {status: 201}));

    const result = await createSnapTransaction(input, fake);

    expect(result).toEqual({token: 'tok-123', redirectUrl: 'https://pay.example/tok-123'});

    const [url, init] = fake.mock.calls[0];
    expect(String(url)).toBe(`${env.MIDTRANS_API_URL}/snap/v1/transactions`);
    const expectedAuth = 'Basic ' + Buffer.from(`${env.MIDTRANS_SERVER_KEY}:`).toString('base64');
    expect((init!.headers as Record<string, string>).Authorization).toBe(expectedAuth);
    const sent = JSON.parse(init!.body as string);
    expect(sent.transaction_details).toEqual({
      order_id: 'KQ-R-ABCDEFGHJK',
      gross_amount: 50000,
    });
    expect(sent.expiry).toEqual({unit: 'minutes', duration: 10});
  });

  it('HTTP non-2xx dari Midtrans -> UPSTREAM', async () => {
    const fake = vi.fn<typeof fetch>().mockResolvedValue(new Response('unauthorized', {status: 401}));
    await expectAppError(createSnapTransaction(input, fake), 'UPSTREAM');
  });

  it('kegagalan jaringan/timeout -> UPSTREAM', async () => {
    const fake = vi.fn<typeof fetch>().mockRejectedValue(new Error('network down'));
    await expectAppError(createSnapTransaction(input, fake), 'UPSTREAM');
  });
});
