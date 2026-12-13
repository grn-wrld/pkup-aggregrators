import assert from 'node:assert/strict';
import { test } from 'node:test';
import { computeEta } from './eta';

const now = new Date('2026-12-13T10:00:00Z');

test('empty queue: slowest item plus buffer, rounded up to 5', () => {
  const r = computeEta({ now, queueWorkMinutes: 0, parallelism: 3, bufferMinutes: 5, items: [{ prepMinutes: 12, qty: 1 }] });
  assert.equal(r.minutes, 20);
  assert.equal(r.etaAt.toISOString(), '2026-12-13T10:20:00.000Z');
});

test('queue adds wait divided by parallelism', () => {
  const r = computeEta({ now, queueWorkMinutes: 30, parallelism: 3, bufferMinutes: 0, items: [{ prepMinutes: 10, qty: 1 }] });
  assert.equal(r.minutes, 20); // 10 wait + 10 prep
});
