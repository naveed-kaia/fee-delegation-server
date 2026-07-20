/**
 * CodeQL: js/missing-rate-limiting (CWE-770 / CWE-307 / CWE-400)
 *
 * Vulnerability evidence — must PASS on current vulnerable code.
 * Runtime cases hit real Express mounts; fee POSTs assert BAD_REQUEST
 * envelopes (handler reached) + never 429 (no middleware throttle).
 */
'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
  readSource,
  routeUsesRateLimit,
  isServerUp,
  serverGate,
  fetchJson,
  assertExpressEnvelope,
} = require('./helpers');

describe('js/missing-rate-limiting — vulnerability evidence', () => {
  describe('static: unauthenticated expensive routes lack rateLimit on the stack', () => {
    it('POST /api/signAsFeePayer has no rateLimit in router.post args', () => {
      const src = readSource('backend/routes/signAsFeePayer.js');
      const check = routeUsesRateLimit(src, 'post', '/');
      assert.equal(check.found, true, 'expected router.post("/")');
      assert.equal(check.usesRateLimit, false);
    });

    it('POST /api/gasFreeSwapKaia has no rateLimit in router.post args', () => {
      const src = readSource('backend/routes/gasFreeSwapKaia.js');
      const check = routeUsesRateLimit(src, 'post', '/');
      assert.equal(check.found, true, 'expected router.post("/")');
      assert.equal(check.usesRateLimit, false);
    });

    it('GET /api/dapps has no rateLimit in router.get args', () => {
      const src = readSource('backend/routes/dapps.js');
      const check = routeUsesRateLimit(src, 'get', '/');
      assert.equal(check.found, true);
      assert.equal(check.usesRateLimit, false);
    });

    it('GET /api/balance has no rateLimit in router.get args', () => {
      const src = readSource('backend/routes/balance.js');
      const check = routeUsesRateLimit(src, 'get', '/');
      assert.equal(check.found, true);
      assert.equal(check.usesRateLimit, false);
    });

    it('control: email-auth login DOES place rateLimit before the handler', () => {
      const src = readSource('backend/routes/emailAuth.js');
      const check = routeUsesRateLimit(src, 'post', '/login');
      assert.equal(check.found, true);
      assert.equal(check.usesRateLimit, true);
    });

    it('public fee/DB routes do not import rateLimiting middleware', () => {
      for (const file of [
        'backend/routes/signAsFeePayer.js',
        'backend/routes/gasFreeSwapKaia.js',
        'backend/routes/dapps.js',
        'backend/routes/balance.js',
      ]) {
        const src = readSource(file);
        assert.equal(
          /rateLimiting/.test(src) || /rateLimit\s*\(/.test(src),
          false,
          `${file} unexpectedly references rateLimit`
        );
      }
    });
  });

  describe('runtime: Express handlers never return RATE_LIMITED under burst', async () => {
    const serverUp = await isServerUp();
    const gate = serverGate(serverUp);

    async function maybeFailClosed() {
      if (gate.failClosed) assert.fail(gate.message);
    }

    it(
      'burst GET /api/dapps hits Express DB handler and never 429',
      { skip: gate.skip },
      async () => {
        await maybeFailClosed();
        const statuses = [];
        const bodies = [];
        for (let i = 0; i < 40; i++) {
          const { status, json } = await fetchJson('GET', '/api/dapps');
          statuses.push(status);
          bodies.push(json);
        }
        assertExpressEnvelope(bodies[0], 'GET /api/dapps must return Express JSON');
        assert.equal(bodies[0].status, true);
        assert.equal(statuses.includes(429), false);
        assert.ok(statuses.every((s) => s === 200));
        assert.ok(
          bodies.every((b) => b?.error !== 'RATE_LIMITED'),
          'must not emit RATE_LIMITED'
        );
      }
    );

    it(
      'burst POST /api/signAsFeePayer reaches handler (400) and never RATE_LIMITED',
      { skip: gate.skip },
      async () => {
        await maybeFailClosed();
        const statuses = [];
        const errors = [];
        for (let i = 0; i < 25; i++) {
          const { status, json } = await fetchJson('POST', '/api/signAsFeePayer', {
            body: {},
          });
          statuses.push(status);
          errors.push(json?.error);
          if (i === 0) {
            assertExpressEnvelope(json);
            assert.equal(status, 400);
            assert.equal(json.error, 'BAD_REQUEST');
          }
        }
        assert.equal(statuses.includes(429), false);
        assert.ok(errors.every((e) => e !== 'RATE_LIMITED'));
        assert.ok(
          errors.every((e) => e === 'BAD_REQUEST'),
          'empty body must keep hitting validation — proves Express route, not silent drop'
        );
      }
    );

    it(
      'burst POST /api/gasFreeSwapKaia reaches handler (400) and never RATE_LIMITED',
      { skip: gate.skip },
      async () => {
        await maybeFailClosed();
        const statuses = [];
        const errors = [];
        for (let i = 0; i < 25; i++) {
          const { status, json } = await fetchJson('POST', '/api/gasFreeSwapKaia', {
            body: {},
          });
          statuses.push(status);
          errors.push(json?.error);
          if (i === 0) {
            assertExpressEnvelope(json);
            assert.equal(status, 400);
            assert.equal(json.error, 'BAD_REQUEST');
          }
        }
        assert.equal(statuses.includes(429), false);
        assert.ok(errors.every((e) => e !== 'RATE_LIMITED'));
      }
    );

    it(
      'control: email-auth login returns RATE_LIMITED after threshold',
      { skip: gate.skip },
      async () => {
        await maybeFailClosed();
        const statuses = [];
        const errors = [];
        for (let i = 0; i < 12; i++) {
          const { status, json, headers } = await fetchJson(
            'POST',
            '/api/email-auth/login',
            {
              body: {
                email: 'ratelimit-probe@test.local',
                password: 'Password1!',
              },
            }
          );
          statuses.push(status);
          errors.push(json?.error);
          if (status === 429) {
            assert.equal(json?.error, 'RATE_LIMITED');
            assert.ok(headers.get('retry-after'), 'expected Retry-After header');
          }
        }
        assert.ok(
          statuses.slice(0, 10).every((s) => s !== 429),
          `first 10 must not be 429; got ${statuses.slice(0, 10)}`
        );
        assert.ok(statuses.includes(429), `expected 429; got ${statuses}`);
        assert.ok(errors.includes('RATE_LIMITED'));
      }
    );
  });
});
