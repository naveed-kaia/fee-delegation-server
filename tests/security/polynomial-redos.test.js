/**
 * Regression guards for js/polynomial-redos remediations.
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

describe('js/polynomial-redos — regression', () => {
  describe('static: poly email pattern removed from validators', () => {
    it('validation.js does not ship /.+@.+\..+/', () => {
      const src = readSource('backend/middleware/validation.js');
      assert.equal(src.includes(EMAIL_REGEX_SOURCE_NEEDLE), false);
      assert.match(src, /function isValidEmail/);
    });

    it('emailAuth and users do not embed /.+@.+\..+/', () => {
      for (const file of [
        'backend/routes/emailAuth.js',
        'backend/routes/users.js',
        'app/components/UserModal.tsx',
      ]) {
        assert.equal(
          readSource(file).includes(EMAIL_REGEX_SOURCE_NEEDLE),
          false,
          file
        );
      }
    });
  });

  describe('practical: production isValidEmail is fast on crafted junk', () => {
    it('rejects 40k junk in <50ms and accepts a normal email', () => {
      const evil = `${'a'.repeat(40_000)}!`;
      const { result: evilOk, ms: evilMs } = measureMs(() => isValidEmail(evil));
      const { result: goodOk, ms: goodMs } = measureMs(() =>
        isValidEmail('admin@example.com')
      );
      assert.equal(evilOk, false);
      assert.equal(goodOk, true);
      assert.ok(evilMs < 50, `still slow: ${evilMs.toFixed(1)}ms`);
      assert.ok(goodMs < 5);
    });

    it('validateEmail middleware rejects 25k junk in <50ms', async () => {
      const evil = `${'a'.repeat(25_000)}!`;
      const started = process.hrtime.bigint();
      const out = await runValidateEmailMiddleware(evil);
      const ms = Number(process.hrtime.bigint() - started) / 1e6;
      assert.equal(out.passed, false);
      assert.equal(out.statusCode, 400);
      assert.ok(ms < 50, `middleware still slow: ${ms.toFixed(1)}ms`);
    });
  });

  describe('runtime: HTTP email validation stays responsive', () => {
    it('POST /api/email-auth/reset-password with long junk returns quickly', async (t) => {
      if (!(await isServerUp())) {
        if (REQUIRE_SERVER) assert.fail('server required');
        t.skip('dev server not running');
        return;
      }
      const evil = `${'a'.repeat(20_000)}!`;
      const { result, ms } = await measureMsAsync(() =>
        fetchJson('POST', '/api/email-auth/reset-password', {
          body: { email: evil },
        })
      );
      assert.ok(result.status === 400 || result.status === 429);
      assert.ok(ms < 200, `HTTP path still slow: ${ms.toFixed(1)}ms`);
    });
  });

  describe('client decimal input is linear', () => {
    it('Add/Edit Dapp modals do not ship poly decimal regex', () => {
      const needle = String.raw`/^\d*\.?\d*$/`;
      for (const file of [
        'app/components/AddDappModal.tsx',
        'app/components/EditDappModal.tsx',
      ]) {
        assert.equal(readSource(file).includes(needle), false, file);
        assert.match(readSource(file), /isDecimalInput/);
      }
    });
  });
});
