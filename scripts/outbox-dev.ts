import {queryClient} from '@/db/client';
import {createResendSender} from '@/lib/email/resend';
import {processBatch} from '@/server/services/outbox';

const INTERVAL_MS = 5_000;

async function main() {
  const sender = createResendSender();
  console.log(`Worker outbox lokal aktif (interval ${INTERVAL_MS / 1000} detik). Tekan Ctrl+C untuk berhenti.`);

  let stopping = false;
  const stop = () => {
    stopping = true;
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);

  while (!stopping) {
    try {
      const result = await processBatch(sender);
      if (result.recovered > 0 || result.claimed > 0) {
        console.log('[outbox]', JSON.stringify(result));
      }
    } catch (err) {
      console.error('[outbox] error memproses batch:', err);
    }

    if (!stopping) {
      await new Promise((resolve) => setTimeout(resolve, INTERVAL_MS));
    }
  }

  await queryClient.end();
}

main().catch(async (err) => {
  console.error(err);
  await queryClient.end();
  process.exit(1);
});
