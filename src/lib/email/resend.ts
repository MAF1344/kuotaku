import {Resend} from 'resend';
import {env} from '@/lib/env';
import type {EmailSender} from '@/server/services/outbox';
import {renderEmailTemplate} from './templates';

type ResendSenderOptions = {
  apiKey?: string;
  from?: string;
  appUrl?: string;
};

/**
 * Buat pengirim email berbasis Resend untuk worker outbox.
 * Catatan: tanpa domain terverifikasi, pengirim default `onboarding@resend.dev`
 * hanya dapat mengirim ke email pemilik akun Resend.
 */
export function createResendSender(options: ResendSenderOptions = {}): EmailSender {
  const apiKey = options.apiKey ?? env.RESEND_API_KEY;
  const from = options.from ?? env.EMAIL_FROM;
  const appUrl = options.appUrl ?? env.APP_URL;

  if (!apiKey) {
    throw new Error('RESEND_API_KEY belum dikonfigurasi');
  }

  const resend = new Resend(apiKey);

  return async (email) => {
    const rendered = renderEmailTemplate(email.template, email.payload, appUrl);
    const {error} = await resend.emails.send({
      from,
      to: email.toEmail,
      subject: rendered.subject,
      html: rendered.html,
      text: rendered.text,
    });

    if (error) {
      throw new Error(`Resend gagal mengirim email: ${error.message}`);
    }
  };
}
