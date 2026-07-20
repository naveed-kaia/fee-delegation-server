/**
 * CodeQL: js/polynomial-redos (CWE-1333 / CWE-730 / CWE-400)
 *
 * Evidence uses the real production `isValidEmail` / `validateEmail` middleware
 * (not a local regex twin). Timing uses relative ratios to reduce CI flake.
 */
'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
  readSource,
  measureMs,
  measureMsAsync,
  isServerUp,
  fetchJson,
  runValidateEmailMiddleware,
  REQUIRE_SERVER,
} = require('./helpers');
const { isValidEmail } = require('../../backend/middleware/validation');

const EMAIL_REGEX_SOURCE_NEEDLE = String.raw`/.+@.+\..+/`;

describe('js/polynomial-redos — vulnerability evidence', () => {
  describe('static: production validators still ship the poly email pattern', () => {
    it('validation.js isValidEmail uses /.+@.+\..+/', () => {
      const src = readSource('backend/middleware/validation.js');
      assert.ok(src.includes(EMAIL_REGEX_SOURCE_NEEDLE));
      assert.match(src, /function isValidEmail/);
      assert.match(src, /module\.exports[\s\S]*isValidEmail/);
    });

    it('emailAuth and users import shared isValidEmail (tainted request path)', () => {
      const emailAuth = readSource('backend/routes/emailAuth.js');
      const users = readSource('backend/routes/users.js');
      assert.match(emailAuth, /isValidEmail/);
      assert.match(users, /isValidEmail/);
      assert.match(emailAuth, /validateEmail/);
    });
  });

  describe('practical: production isValidEmail is super-linear on crafted input', () => {
    it('isValidEmail rejects long junk with large slowdown vs short valid email', () => {
      const evil = `${'a'.repeat(40_000)}!`;
      const { result: evilOk, ms: evilMs } = measureMs(() => isValidEmail(evil));
      const { result: goodOk, ms: goodMs } = measureMs(() =>
        isValidEmail('admin@example.com')
      );

      assert.equal(evilOk, false);
      assert.equal(goodOk, true);
      assert.ok(goodMs < 5, `control email too slow: ${goodMs.toFixed(2)}ms`);

      const ratio = evilMs / Math.max(goodMs, 0.001);
      assert.ok(
        ratio > 100 || evilMs > 200,
        `expected poly slowdown on production isValidEmail; evil=${evilMs.toFixed(1)}ms good=${goodMs.toFixed(3)}ms ratio=${ratio.toFixed(0)}`
      );
    });

    it('validateEmail middleware rejects the same junk (real Express middleware)', async () => {
      const evil = `${'a'.repeat(25_000)}!`;
      const { result, ms } = await measureMsAsync(() =>
        runValidateEmailMiddleware(evil)
      );
      assert.equal(result.passed, false);
      assert.equal(result.statusCode, 400);
      assert.equal(result.body?.error, 'BAD_REQUEST');
      assert.ok(
        ms > 30,
        `expected middleware ReDoS cost on 25k junk; got ${ms.toFixed(1)}ms`
      );
    });

    it('also slow when "@" present but domain shape never completes', () => {
      const evil = `${'a'.repeat(15_000)}@${'b'.repeat(15_000)}!`;
      const { result, ms } = measureMs(() => isValidEmail(evil));
      assert.equal(result, false);
      const { ms: goodMs } = measureMs(() => isValidEmail('a@b.co'));
      const ratio = ms / Math.max(goodMs, 0.001);
      assert.ok(ratio > 50 || ms > 80, `ratio=${ratio.toFixed(0)} ms=${ms.toFixed(1)}`);
    });
  });

  describe('runtime: crafted email reaches /api/email-auth (server)', () => {
    it('POST /api/email-auth/reset-password with long junk is slow then 400', async (t) => {
      const serverUp = await isServerUp();
      if (!serverUp) {
        if (REQUIRE_SERVER) {
          assert.fail(
            'SECURITY_TESTS_REQUIRE_SERVER=1 but server is not reachable'
          );
        }
        t.skip(
          'dev server not running (set SECURITY_TESTS_REQUIRE_SERVER=1 to fail-closed)'
        );
        return;
      }

      const evil = `${'a'.repeat(20_000)}!`;
      const { result, ms } = await measureMsAsync(() =>
        fetchJson('POST', '/api/email-auth/reset-password', {
          body: { email: evil },
        })
      );
      // 429 if reset bucket exhausted by earlier suite runs — still proves route hit
      assert.ok(
        result.status === 400 || result.status === 429,
        `expected 400/429, got ${result.status}`
      );
      if (result.status === 400) {
        assert.ok(
          result.json?.error === 'BAD_REQUEST' || result.json?.status === false
        );
        assert.ok(
          ms > 20,
          `HTTP path should pay ReDoS cost before reject; took ${ms.toFixed(1)}ms`
        );
      }
    });
  });

  describe('logical: pattern shape matches CodeQL js/polynomial-redos', () => {
    it('shared isValidEmail source contains three ambiguous .+ repetitions', () => {
      const src = readSource('backend/middleware/validation.js');
      assert.ok(src.includes(EMAIL_REGEX_SOURCE_NEEDLE));
      const source = '.+@.+\\..+';
      assert.equal((source.match(/\.\+/g) || []).length, 3);
    });
  });

  describe('note: client decimal regex is out of scope for server DoS', () => {
    it('documents AddDappModal decimal pattern exists but is not a server sink', () => {
      const needle = String.raw`/^\d*\.?\d*$/`;
      const add = readSource('app/components/AddDappModal.tsx');
      assert.ok(
        add.includes(needle),
        'UI still has poly decimal regex — tracked as client-only, not API DoS'
      );
    });
  });
});
