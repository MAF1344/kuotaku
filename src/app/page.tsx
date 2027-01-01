import Link from 'next/link';

export default function Home() {
  return (
    <main className="mx-auto flex max-w-xl flex-col gap-6 p-6 pt-24">
      <h1 className="text-3xl font-semibold">KuotaKu</h1>
      <p className="text-muted-foreground">Registrasi event berkuota: kursi tidak terjual melebihi kuota, dan kursi yang tidak dibayar ditawarkan ke waiting list.</p>
      <div className="flex gap-4 text-sm font-medium">
        <Link href="/signup" className="underline">
          Buat akun penyelenggara
        </Link>
        <Link href="/login" className="underline">
          Masuk
        </Link>
      </div>
    </main>
  );
}
