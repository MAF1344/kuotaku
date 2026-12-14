import Link from 'next/link';
import {signInAction} from '../actions';
import {AuthForm} from '../auth-form';

export default function LoginPage() {
  return (
    <main className="mx-auto max-w-sm space-y-6 p-6 pt-24">
      <h1 className="text-2xl font-semibold">Masuk ke KuotaKu</h1>
      <AuthForm action={signInAction} submitLabel="Masuk" />
      <p className="text-sm text-muted-foreground">
        Belum punya akun?{' '}
        <Link href="/signup" className="underline">
          Daftar
        </Link>
      </p>
    </main>
  );
}
