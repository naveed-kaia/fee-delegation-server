/**
 * Regression guards for js/missing-rate-limiting remediations.
 * (Former "vulnerability evidence" suite — inverted after the fix.)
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

describe('js/missing-rate-limiting — regression', () => {
  describe('static: expensive public routes register rateLimit', () => {
    it('POST /api/signAsFeePayer has rateLimit in router.post args', () => {
      const check = routeUsesRateLimit(
        readSource('backend/routes/signAsFeePayer.js'),
        'post',
        '/'
      );
      assert.equal(check.found, true);
      assert.equal(check.usesRateLimit, true);
    });

    it('POST /api/gasFreeSwapKaia has rateLimit in router.post args', () => {
      const check = routeUsesRateLimit(
        readSource('backend/routes/gasFreeSwapKaia.js'),
        'post',
        '/'
      );
      assert.equal(check.found, true);
      assert.equal(check.usesRateLimit, true);
    });

    it('GET /api/dapps has rateLimit in router.get args', () => {
      const check = routeUsesRateLimit(
        readSource('backend/routes/dapps.js'),
        'get',
        '/'
      );
      assert.equal(check.found, true);
      assert.equal(check.usesRateLimit, true);
    });

    it('GET /api/balance has rateLimit in router.get args', () => {
      const check = routeUsesRateLimit(
        readSource('backend/routes/balance.js'),
        'get',
        '/'
      );
      assert.equal(check.found, true);
      assert.equal(check.usesRateLimit, true);
    });

    it('control: email-auth login still rate-limits', () => {
      const check = routeUsesRateLimit(
        readSource('backend/routes/emailAuth.js'),
        'post',
        '/login'
      );
      assert.equal(check.found, true);
      assert.equal(check.usesRateLimit, true);
    });
  });

  describe('runtime: bursts return RATE_LIMITED', async () => {
    const serverUp = await isServerUp();
    const gate = serverGate(serverUp);

    it(
      'burst GET /api/dapps eventually returns RATE_LIMITED',
      { skip: gate.skip },
      async () => {
        if (gate.failClosed) assert.fail(gate.message);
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
      }
    );

    it(
      'empty-body POST /api/signAsFeePayer eventually RATE_LIMITED',
      { skip: gate.skip },
      async () => {
        if (gate.failClosed) assert.fail(gate.message);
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
        assert.ok(limited, 'expected HTTP 429');
        assert.equal(limited.error, 'RATE_LIMITED');
      }
    );
  });
});
