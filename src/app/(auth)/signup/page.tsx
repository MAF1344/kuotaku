import Link from 'next/link';
import {signUpAction} from '../actions';
import {AuthForm} from '../auth-form';

export default function SignupPage() {
  return (
    <main className="mx-auto max-w-sm space-y-6 p-6 pt-24">
      <h1 className="text-2xl font-semibold">Buat akun penyelenggara</h1>
      <AuthForm action={signUpAction} submitLabel="Daftar" />
      <p className="text-sm text-muted-foreground">
        Sudah punya akun?{' '}
        <Link href="/login" className="underline">
          Masuk
        </Link>
      </p>
    </main>
  );
}
