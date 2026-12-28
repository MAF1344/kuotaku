import {existsSync, readFileSync, writeFileSync} from 'node:fs';
import {resolve} from 'node:path';

function readJson<T>(relativePath: string): T | null {
  const fullPath = resolve(process.cwd(), relativePath);
  if (!existsSync(fullPath)) return null;
  return JSON.parse(readFileSync(fullPath, 'utf8')) as T;
}

type ConcurrencyMetrics = {
  requests: number;
  quota: number;
  accepted: number;
  rejectedSoldOut: number;
  oversold: boolean;
};

type WebhookMetrics = {
  rounds: number;
  notificationsPerRound: number;
  totalNotifications: number;
  ticketsPerOrder: {min: number; max: number};
  emailsPerOrder: {min: number; max: number};
  allOrdersConfirmed: boolean;
};

type ExpiryMetrics = {
  reservations: number;
  latencySeconds: {min: number; p50: number; avg: number; max: number};
  targetSeconds: number;
  withinTarget: boolean;
};

type WaitlistMetrics = {
  freedSeats: number;
  queueSize: number;
  promotedPositions: number[];
  fifoRespected: boolean;
  duplicateOffers: number;
};

type VitestJson = {
  numTotalTests: number;
  numPassedTests: number;
  numTotalTestSuites: number;
  testResults: Array<{name: string; assertionResults: Array<{status: string}>}>;
};

type CoverageSummary = {
  total: {
    lines: {pct: number};
    statements: {pct: number};
    functions: {pct: number};
    branches: {pct: number};
  };
};

type K6Summary = {
  baseUrl: string;
  vus: number;
  totalRequests: number;
  errorRate: number | null;
  httpReqDurationMs: {
    min: number | null;
    avg: number | null;
    med: number | null;
    p90: number | null;
    p95: number | null;
    max: number | null;
  };
  targetP95Ms: number;
  withinTarget: boolean | null;
  measuredAt: string;
};

const c1 = readJson<ConcurrencyMetrics>('metrics/concurrency.json');
const c2 = readJson<WebhookMetrics>('metrics/webhook.json');
const c3 = readJson<ExpiryMetrics>('metrics/expiry.json');
const c4 = readJson<WaitlistMetrics>('metrics/waitlist.json');
const vitest = readJson<VitestJson>('metrics/vitest.json');
const coverage = readJson<CoverageSummary>('metrics/coverage-summary.json');
const k6 = readJson<K6Summary>('metrics/k6-summary.json');

const authzTests = vitest
  ? vitest.testResults
      .filter((r) => r.name.replaceAll('\\', '/').includes('/tests/authz/'))
      .reduce((sum, r) => sum + r.assertionResults.filter((a) => a.status === 'passed').length, 0)
  : null;

const lines: string[] = [
  '# METRICS — KuotaKu',
  '',
  'Dokumen ini dibuat otomatis oleh `scripts/collect-metrics.ts` dari berkas di `metrics/*.json`. Semua angka berasal dari eksekusi nyata.',
  '',
  '| Klaim | Deskripsi | Hasil Nyata | Sumber |',
  '|---|---|---|---|',
  c1
    ? `| **C1** | Anti-overselling (update atomik + CHECK) | ${c1.requests} request paralel, kuota ${c1.quota} → ${c1.accepted} diterima, ${c1.rejectedSoldOut} \`SOLD_OUT\`, \`oversold: ${c1.oversold}\` | \`metrics/concurrency.json\` |`
    : '| **C1** | Anti-overselling | *belum dijalankan* | `metrics/concurrency.json` |',
  c2
    ? `| **C2** | Webhook Midtrans idempoten | ${c2.rounds} putaran × ${c2.notificationsPerRound} notifikasi (${c2.totalNotifications} total) → ${c2.ticketsPerOrder.max} tiket & ${c2.emailsPerOrder.max} email/order | \`metrics/webhook.json\` |`
    : '| **C2** | Webhook Midtrans idempoten | *belum dijalankan* | `metrics/webhook.json` |',
  c3
    ? `| **C3** | Pelepasan reservasi via pg_cron | ${c3.reservations} reservasi: min ${c3.latencySeconds.min}s · p50 ${c3.latencySeconds.p50}s · avg ${c3.latencySeconds.avg}s · max ${c3.latencySeconds.max}s (target ≤ ${c3.targetSeconds}s) | \`metrics/expiry.json\` |`
    : '| **C3** | Pelepasan reservasi via pg_cron | *belum dijalankan* | `metrics/expiry.json` |',
  c4
    ? `| **C4** | Waiting list FIFO | ${c4.freedSeats} kursi lepas, ${c4.queueSize} antrean → posisi [${c4.promotedPositions.join(', ')}] dipromosikan, \`duplicateOffers: ${c4.duplicateOffers}\` | \`metrics/waitlist.json\` |`
    : '| **C4** | Waiting list FIFO | *belum dijalankan* | `metrics/waitlist.json` |',
  vitest
    ? `| **C5** | Isolasi multi-tenant + RBAC | ${authzTests} tes otorisasi lulus (dalam \`tests/authz/**\`) | \`metrics/vitest.json\` |`
    : '| **C5** | Isolasi multi-tenant + RBAC | *belum dijalankan* | `metrics/vitest.json` |',
  vitest && coverage
    ? `| **C6** | Suite tes & coverage v8 | ${vitest.numPassedTests}/${vitest.numTotalTests} tes lulus; lines ${coverage.total.lines.pct}% · stmts ${coverage.total.statements.pct}% · funcs ${coverage.total.functions.pct}% · branches ${coverage.total.branches.pct}% | \`metrics/coverage-summary.json\` |`
    : '| **C6** | Suite tes & coverage v8 | *belum dijalankan* | `metrics/coverage-summary.json` |',
  k6
    ? `| **C7** | Load test k6 (${k6.vus} VU) | ${k6.totalRequests} req, p95 **${k6.httpReqDurationMs.p95} ms** (med ${k6.httpReqDurationMs.med} ms, avg ${k6.httpReqDurationMs.avg} ms, target < ${k6.targetP95Ms} ms) | \`metrics/k6-summary.json\` |`
    : '| **C7** | Load test k6 (50 VU) | *belum dijalankan* | `metrics/k6-summary.json` |',
  '| **C8** | Demo produksi & repo | https://kuota-ku.vercel.app · https://github.com/MAF1344/kuotaku | Vercel & GitHub |',
  '',
  '## Catatan kejujuran',
  '- `durationMs` di `concurrency.json` dan `webhook.json` bervariasi per run dan **bukan** klaim latensi.',
  '- Coverage dihitung untuk `src/server/**` dan `src/lib/**` tanpa mengecualikan berkas.',
  '- Jika k6 p95 melebihi target internal 800 ms, angka nyata tetap ditulis apa adanya.',
  '',
];

writeFileSync(resolve(process.cwd(), 'METRICS.md'), `${lines.join('\n')}`, 'utf8');
console.log('✅ METRICS.md berhasil dibuat.');
