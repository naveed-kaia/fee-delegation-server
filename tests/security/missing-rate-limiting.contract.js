/**
 * TDD red — secure contracts for js/missing-rate-limiting.
 * Expected FAIL until fee/public routes place rateLimit on the stack
 * (and empty-body fee POSTs 429 before expensive work).
 */
'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
  readSource,
  routeUsesRateLimit,
  isServerUp,
  fetchJson,
  assertExpressEnvelope,
} = require('./helpers');

describe('js/missing-rate-limiting — secure contract (expect FAIL until fixed)', () => {
  it('signAsFeePayer POST must register rateLimit in router args', () => {
    const src = readSource('backend/routes/signAsFeePayer.js');
    const check = routeUsesRateLimit(src, 'post', '/');
    assert.equal(check.found, true);
    assert.equal(check.usesRateLimit, true);
  });

  it('gasFreeSwapKaia POST must register rateLimit in router args', () => {
    const src = readSource('backend/routes/gasFreeSwapKaia.js');
    const check = routeUsesRateLimit(src, 'post', '/');
    assert.equal(check.found, true);
    assert.equal(check.usesRateLimit, true);
  });

  it('public GET /api/dapps must register rateLimit in router args', () => {
    const src = readSource('backend/routes/dapps.js');
    const check = routeUsesRateLimit(src, 'get', '/');
    assert.equal(check.found, true);
    assert.equal(check.usesRateLimit, true);
  });

  it('GET /api/balance must register rateLimit in router args', () => {
    const src = readSource('backend/routes/balance.js');
    const check = routeUsesRateLimit(src, 'get', '/');
    assert.equal(check.found, true);
    assert.equal(check.usesRateLimit, true);
  });

  it('burst GET /api/dapps must return RATE_LIMITED', async () => {
    assert.equal(await isServerUp(), true, 'dev server required for this contract');
    let limited = null;
    for (let i = 0; i < 80; i++) {
      const { status, json } = await fetchJson('GET', '/api/dapps');
      if (status === 429) {
        limited = json;
        break;
      }
    }
    assert.ok(limited, 'expected HTTP 429');
    assertExpressEnvelope(limited);
    assert.equal(limited.error, 'RATE_LIMITED');
  });

  it('empty-body POST /api/signAsFeePayer must 429 at middleware (before validation)', async () => {
    assert.equal(await isServerUp(), true, 'dev server required for this contract');
    let limited = null;
    for (let i = 0; i < 40; i++) {
      const { status, json } = await fetchJson('POST', '/api/signAsFeePayer', {
        body: {},
      });
      if (status === 429) {
        limited = json;
        break;
      }
    }
    assert.ok(limited, 'expected HTTP 429 on fee route');
    assert.equal(limited.error, 'RATE_LIMITED');
  });
});
