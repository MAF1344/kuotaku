'use client';

import {useRouter} from 'next/navigation';
import {useState} from 'react';
import {Button} from '@/components/ui/button';
import {Input} from '@/components/ui/input';
import {Label} from '@/components/ui/label';

type Mode = 'register' | 'waitlist';

export function RegisterForm({eventId, initiallyFull}: {eventId: string; initiallyFull: boolean}) {
  const router = useRouter();
  const [mode, setMode] = useState<Mode>(initiallyFull ? 'waitlist' : 'register');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [rank, setRank] = useState<number | null>(null);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    setPending(true);
    setError(null);

    try {
      const res = await fetch(mode === 'register' ? '/api/register' : '/api/waitlist', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          eventId,
          name: form.get('name'),
          email: form.get('email'),
          phone: form.get('phone') || null,
        }),
      });
      const json = await res.json();

      if (res.ok) {
        if (mode === 'register') router.push(`/r/${json.code}`);
        else setRank(json.rank);
        return;
      }
      if (json.error?.code === 'SOLD_OUT') {
        setMode('waitlist');
        setError('Kuota baru saja penuh. Kamu bisa masuk waiting list.');
        return;
      }
      setError(json.error?.message ?? 'Terjadi kesalahan');
    } catch {
      setError('Tidak bisa terhubung ke server');
    } finally {
      setPending(false);
    }
  }

  if (rank !== null) {
    return (
      <p className="rounded-lg border p-4">
        Kamu masuk waiting list di urutan <strong>ke-{rank}</strong>. Jika ada kursi yang lepas, kursi akan ditawarkan sesuai urutan antrean.
      </p>
    );
  }

  return (
    <form onSubmit={onSubmit} className="space-y-4 rounded-lg border p-4">
      <h2 className="font-semibold">{mode === 'register' ? 'Daftar' : 'Kuota penuh: masuk waiting list'}</h2>
      <div className="space-y-2">
        <Label htmlFor="name">Nama</Label>
        <Input id="name" name="name" required minLength={2} />
      </div>
      <div className="space-y-2">
        <Label htmlFor="email">Email</Label>
        <Input id="email" name="email" type="email" required />
      </div>
      {mode === 'register' && (
        <div className="space-y-2">
          <Label htmlFor="phone">Nomor telepon (opsional)</Label>
          <Input id="phone" name="phone" type="tel" />
        </div>
      )}
      {error && <p className="text-sm text-red-600">{error}</p>}
      <Button type="submit" className="w-full" disabled={pending}>
        {pending ? 'Memproses…' : mode === 'register' ? 'Daftar' : 'Masuk waiting list'}
      </Button>
    </form>
  );
}
