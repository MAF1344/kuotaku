import {env} from '@/lib/env';
import {AppError} from '@/lib/errors';

export type SnapInput = {
  orderId: string;
  grossAmount: number;
  itemName: string;
  customer: {name: string; email: string; phone?: string | null};
  expiryMinutes: number;
};

export type SnapResult = {token: string; redirectUrl: string};

const TIMEOUT_MS = 10_000;

function upstream(message = 'Layanan pembayaran sedang bermasalah. Coba lagi sebentar.'): AppError {
  return new AppError('UPSTREAM', message);
}

export async function createSnapTransaction(input: SnapInput, fetchImpl: typeof fetch = fetch): Promise<SnapResult> {
  // Basic auth: Server Key sebagai username, password kosong.
  const auth = Buffer.from(`${env.MIDTRANS_SERVER_KEY}:`).toString('base64');

  const body = {
    transaction_details: {
      order_id: input.orderId,
      gross_amount: input.grossAmount,
    },
    item_details: [
      {
        id: 'ticket',
        price: input.grossAmount,
        quantity: 1,
        name: input.itemName.slice(0, 50), // batas Midtrans
      },
    ],
    customer_details: {
      first_name: input.customer.name,
      email: input.customer.email,
      ...(input.customer.phone ? {phone: input.customer.phone} : {}),
    },
    expiry: {unit: 'minutes', duration: input.expiryMinutes},
  };

  let res: Response;
  try {
    res = await fetchImpl(`${env.MIDTRANS_API_URL}/snap/v1/transactions`, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        Authorization: `Basic ${auth}`,
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (err) {
    console.error('[midtrans] gagal menghubungi Midtrans', err);
    throw upstream();
  }

  if (!res.ok) {
    const text = await res.text().catch(() => '');
    console.error(`[midtrans] HTTP ${res.status}`, text.slice(0, 500));
    throw upstream();
  }

  const data = (await res.json().catch(() => null)) as {
    token?: string;
    redirect_url?: string;
  } | null;

  if (!data?.token || !data.redirect_url) {
    console.error('[midtrans] respons tidak memuat token/redirect_url');
    throw upstream();
  }

  return {token: data.token, redirectUrl: data.redirect_url};
}
