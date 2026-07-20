/**
 * TDD red — secure contracts for js/missing-rate-limiting.
 * Expected to FAIL until fee/public routes gain rateLimit middleware.
 * Run: npm run test:security:contracts
 */
'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { readSource, routeUsesRateLimit, BASE_URL, isServerUp } = require('./helpers');

describe('js/missing-rate-limiting — secure contract (expect FAIL until fixed)', () => {
  it('signAsFeePayer POST must register rateLimit middleware', () => {
    const src = readSource('backend/routes/signAsFeePayer.js');
    const check = routeUsesRateLimit(src, 'post', '/');
    assert.equal(check.usesRateLimit, true);
  });

  it('gasFreeSwapKaia POST must register rateLimit middleware', () => {
    const src = readSource('backend/routes/gasFreeSwapKaia.js');
    assert.match(src, /rateLimit\s*\(/);
  });

  it('public GET /api/dapps must register rateLimit middleware', () => {
    const src = readSource('backend/routes/dapps.js');
    const check = routeUsesRateLimit(src, 'get', '/');
    assert.equal(check.usesRateLimit, true);
  });

  it(
    'burst GET /api/dapps must eventually return 429',
    async () => {
      const serverUp = await isServerUp();
      if (!serverUp) {
        assert.fail('dev server required for this contract');
      }
      let saw429 = false;
      for (let i = 0; i < 80; i++) {
        const res = await fetch(`${BASE_URL}/api/dapps`);
        if (res.status === 429) {
          saw429 = true;
          break;
        }
      }
      assert.equal(saw429, true);
    }
  );
});
