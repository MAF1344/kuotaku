'use client';

import {useRouter} from 'next/navigation';
import Script from 'next/script';
import {useEffect, useRef, useState} from 'react';
import {Button} from '@/components/ui/button';

declare global {
  interface Window {
    snap?: {
      pay: (
        token: string,
        options?: {
          onSuccess?: (result: unknown) => void;
          onPending?: (result: unknown) => void;
          onError?: (result: unknown) => void;
          onClose?: () => void;
        },
      ) => void;
    };
  }
}

type Props = {code: string; clientKey: string; snapUrl: string};

const POLL_MS = 3000;
const MAX_POLLS = 10;

export function PayButton({code, clientKey, snapUrl}: Props) {
  const router = useRouter();
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [polling, setPolling] = useState(false);
  const [pollEnded, setPollEnded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  const stopPolling = () => {
    if (timer.current) clearInterval(timer.current);
    timer.current = null;
  };

  // Saat status berubah, halaman merender ulang tanpa tombol ini → unmount → timer berhenti.
  useEffect(() => stopPolling, []);

  function startPolling() {
    stopPolling();
    setPolling(true);
    setPollEnded(false);
    let count = 0;
    timer.current = setInterval(() => {
      count += 1;
      router.refresh();
      if (count >= MAX_POLLS) {
        stopPolling();
        setPolling(false);
        setPollEnded(true);
      }
    }, POLL_MS);
  }

  async function handlePay() {
    setError(null);
    setBusy(true);
    try {
      const res = await fetch('/api/pay', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({code}),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setError(data?.error?.message ?? 'Gagal memulai pembayaran.');
        return;
      }
      if (!window.snap) {
        setError('Popup pembayaran belum siap. Muat ulang halaman.');
        return;
      }
      // Callback hanya untuk UX. Status resmi datang dari webhook (Fase 6).
      window.snap.pay(data.token, {
        onSuccess: startPolling,
        onPending: startPolling,
        onError: () => setError('Pembayaran gagal. Silakan coba lagi.'),
        onClose: () => {},
      });
    } catch {
      setError('Koneksi bermasalah. Silakan coba lagi.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-2">
      <Script src={snapUrl} data-client-key={clientKey} strategy="afterInteractive" onReady={() => setReady(true)} />
      <Button type="button" size="lg" onClick={handlePay} disabled={!ready || busy || polling}>
        {polling ? 'Memverifikasi pembayaran…' : busy ? 'Menyiapkan…' : 'Bayar sekarang'}
      </Button>
      {error && <p className="text-sm text-destructive">{error}</p>}
      {pollEnded && <p className="text-sm text-muted-foreground">Pembayaranmu sedang diproses. Muat ulang halaman ini beberapa saat lagi.</p>}
    </div>
  );
}
