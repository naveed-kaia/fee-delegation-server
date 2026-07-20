/**
 * CodeQL: js/missing-rate-limiting (CWE-770 / CWE-307 / CWE-400)
 *
 * TDD phase 1 — vulnerability evidence (must PASS on current code).
 * A green run proves the CodeQL finding is a true positive.
 *
 * After remediation, invert these assertions and/or promote
 * missing-rate-limiting.contract.test.js into the default suite.
 */
'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
  readSource,
  routeUsesRateLimit,
  BASE_URL,
  isServerUp,
} = require('./helpers');

describe('js/missing-rate-limiting — vulnerability evidence', () => {
  describe('static: expensive fee routes lack rateLimit middleware', () => {
    it('POST /api/signAsFeePayer has no rateLimit (burns FEE_PAYER_PRIVATE_KEY gas)', () => {
      const src = readSource('backend/routes/signAsFeePayer.js');
      assert.equal(
        src.includes("require('../middleware/rateLimiting')") ||
          src.includes('require("../middleware/rateLimiting")'),
        false,
        'signAsFeePayer should not import rateLimiting today (vuln evidence)'
      );
      const check = routeUsesRateLimit(src, 'post', '/');
      assert.equal(check.found, true, 'expected router.post("/") in signAsFeePayer');
      assert.equal(
        check.usesRateLimit,
        false,
        'POST / signAsFeePayer must currently lack rateLimit — CodeQL js/missing-rate-limiting'
      );
    });

    it('POST /api/gasFreeSwapKaia has no rateLimit (public fee-payer sponsorship)', () => {
      const src = readSource('backend/routes/gasFreeSwapKaia.js');
      assert.equal(
        /rateLimit\s*\(/.test(src),
        false,
        'gasFreeSwapKaia must currently lack rateLimit — CodeQL js/missing-rate-limiting'
      );
    });

    it('GET /api/dapps (public DB read) has no rateLimit', () => {
      const src = readSource('backend/routes/dapps.js');
      const check = routeUsesRateLimit(src, 'get', '/');
      assert.equal(check.found, true);
      assert.equal(
        check.usesRateLimit,
        false,
        'public GET /api/dapps must currently lack rateLimit'
      );
    });

    it('GET /api/balance has no rateLimit', () => {
      const src = readSource('backend/routes/balance.js');
      assert.equal(
        /rateLimit\s*\(/.test(src),
        false,
        'balance routes must currently lack rateLimit'
      );
    });

    it('only email-auth routes wire rateLimit today (coverage gap)', () => {
      const emailAuth = readSource('backend/routes/emailAuth.js');
      assert.match(emailAuth, /rateLimit\s*\(/, 'email-auth does rate-limit (control)');

      const feeRoutes = [
        'backend/routes/signAsFeePayer.js',
        'backend/routes/gasFreeSwapKaia.js',
        'backend/routes/dapps.js',
        'backend/routes/balance.js',
        'backend/routes/users.js',
        'backend/routes/pool.js',
      ];
      for (const file of feeRoutes) {
        const src = readSource(file);
        assert.equal(
          /rateLimit\s*\(/.test(src),
          false,
          `${file} unexpectedly rate-limits — update this evidence test if fixed`
        );
      }
    });
  });

  describe('runtime: public endpoints never return 429 under burst', async () => {
    const serverUp = await isServerUp();

    it(
      'burst GET /api/dapps never hits rate limit (40 requests)',
      { skip: !serverUp && 'dev server not running at TEST_BASE_URL' },
      async () => {
        const statuses = [];
        for (let i = 0; i < 40; i++) {
          const res = await fetch(`${BASE_URL}/api/dapps`);
          statuses.push(res.status);
        }
        assert.equal(
          statuses.includes(429),
          false,
          `expected no 429 under burst (vuln evidence); got statuses=${[...new Set(statuses)]}`
        );
        assert.ok(
          statuses.every((s) => s === 200),
          `all /api/dapps responses should succeed without throttling; got ${[...new Set(statuses)]}`
        );
      }
    );

    it(
      'burst POST /api/signAsFeePayer never hits rate limit (25 requests)',
      { skip: !serverUp && 'dev server not running at TEST_BASE_URL' },
      async () => {
        const statuses = [];
        for (let i = 0; i < 25; i++) {
          const res = await fetch(`${BASE_URL}/api/signAsFeePayer`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({}),
          });
          statuses.push(res.status);
        }
        assert.equal(
          statuses.includes(429),
          false,
          `signAsFeePayer must currently never 429 — js/missing-rate-limiting; got ${[...new Set(statuses)]}`
        );
      }
    );

    it(
      'burst POST /api/gasFreeSwapKaia never hits rate limit (25 requests)',
      { skip: !serverUp && 'dev server not running at TEST_BASE_URL' },
      async () => {
        const statuses = [];
        for (let i = 0; i < 25; i++) {
          const res = await fetch(`${BASE_URL}/api/gasFreeSwapKaia`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({}),
          });
          statuses.push(res.status);
        }
        assert.equal(
          statuses.includes(429),
          false,
          `gasFreeSwapKaia must currently never 429 — js/missing-rate-limiting; got ${[...new Set(statuses)]}`
        );
      }
    );

    it(
      'control: email-auth login DOES rate-limit after threshold',
      { skip: !serverUp && 'dev server not running at TEST_BASE_URL' },
      async () => {
        const statuses = [];
        for (let i = 0; i < 12; i++) {
          const res = await fetch(`${BASE_URL}/api/email-auth/login`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              email: 'ratelimit-probe@test.local',
              password: 'Password1!',
            }),
          });
          statuses.push(res.status);
        }
        assert.ok(
          statuses.includes(429),
          `control failed: login should 429 after 10 attempts; got ${statuses.join(',')}`
        );
      }
    );
  });
});
