import {z} from 'zod';

const schema = z.object({
  DATABASE_URL: z.string().startsWith('postgres'),
  NEXT_PUBLIC_SUPABASE_URL: z.url(),
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: z.string().min(1),
  SUPABASE_SECRET_KEY: z.string().min(1),
  MIDTRANS_SERVER_KEY: z.string().min(1),
  NEXT_PUBLIC_MIDTRANS_CLIENT_KEY: z.string().min(1),
  MIDTRANS_API_URL: z.url().default('https://app.sandbox.midtrans.com'),
  MIDTRANS_SIGNATURE_SECRET_KEY: z.string().min(1),
  RESEND_API_KEY: z.string().min(1).optional(),
  EMAIL_FROM: z.string().min(1).default('KuotaKu <onboarding@resend.dev>'),
  CRON_SECRET: z.string().min(1).optional(),
  APP_URL: z.url().default('http://localhost:3000'),
});

const parsed = schema.safeParse(process.env);

if (!parsed.success) {
  throw new Error(`❌ Environment variable tidak valid:\n${z.prettifyError(parsed.error)}`);
}

// Hanya untuk kode server. Jangan di-import dari Client Component.
export const env = parsed.data;
