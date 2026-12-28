import http from 'k6/http';
import {check, sleep} from 'k6';

const BASE_URL = (__ENV.BASE_URL || 'https://kuota-ku.vercel.app').replace(/\/+$/, '');
const ORG_SLUG = __ENV.ORG_SLUG || 'ini-komunitas';
const EVENT_SLUG = __ENV.EVENT_SLUG || 'ini-event-1';
const EVENT_ID = __ENV.EVENT_ID || '';

export const options = {
  stages: [
    {duration: '10s', target: 50},
    {duration: '30s', target: 50},
    {duration: '10s', target: 0},
  ],
  thresholds: {
    // Target internal NF-04 (< 800 ms); jika terlampaui, tetap laporkan angka nyata apa adanya.
    http_req_duration: ['p(95)<800'],
  },
};

export default function () {
  const roll = Math.random();

  if (roll < 0.8 || !EVENT_ID) {
    // 80%: halaman event publik
    const res = http.get(`${BASE_URL}/e/${ORG_SLUG}/${EVENT_SLUG}`, {
      tags: {endpoint: 'event_page'},
    });
    check(res, {'event page 200': (r) => r.status === 200});
  } else {
    // 20%: registrasi (diterima 201 atau SOLD_OUT 409 adalah hasil valid)
    const unique = `${__VU}-${__ITER}-${Date.now()}-${Math.floor(Math.random() * 1e6)}`;
    const payload = JSON.stringify({
      eventId: EVENT_ID,
      name: `Load Test ${unique}`,
      email: `loadtest-${unique}@example.invalid`,
    });
    const res = http.post(`${BASE_URL}/api/register`, payload, {
      headers: {'Content-Type': 'application/json'},
      tags: {endpoint: 'register'},
    });
    check(res, {
      'register 201 or 409': (r) => r.status === 201 || r.status === 409,
    });
  }

  sleep(0.5);
}

export function handleSummary(data) {
  const duration = data.metrics?.http_req_duration?.values || {};
  const reqs = data.metrics?.http_reqs?.values || {};
  const failed = data.metrics?.http_req_failed?.values || {};

  const summary = {
    claim: 'C7',
    baseUrl: BASE_URL,
    vus: 50,
    mix: {eventPage: '80%', register: EVENT_ID ? '20%' : '0% (EVENT_ID not set)'},
    totalRequests: reqs.count ?? 0,
    errorRate: failed.rate ?? null,
    httpReqDurationMs: {
      min: duration.min != null ? Number(duration.min.toFixed(2)) : null,
      avg: duration.avg != null ? Number(duration.avg.toFixed(2)) : null,
      med: duration.med != null ? Number(duration.med.toFixed(2)) : null,
      p90: duration['p(90)'] != null ? Number(duration['p(90)'].toFixed(2)) : null,
      p95: duration['p(95)'] != null ? Number(duration['p(95)'].toFixed(2)) : null,
      max: duration.max != null ? Number(duration.max.toFixed(2)) : null,
    },
    targetP95Ms: 800,
    withinTarget: duration['p(95)'] != null ? duration['p(95)'] < 800 : null,
    measuredAt: new Date().toISOString(),
  };

  return {
    'metrics/k6-summary.json': JSON.stringify(summary, null, 2),
    stdout: `\n=== k6 C7 Summary ===\n${JSON.stringify(summary, null, 2)}\n`,
  };
}
