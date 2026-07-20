/**
 * TDD red — secure contracts for js/polynomial-redos.
 * Drive PRODUCTION validators only (no test-local vulnerable regex).
 * Expected FAIL until isValidEmail is replaced with a linear-time check.
 */
'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { readSource, measureMs, runValidateEmailMiddleware } = require('./helpers');
const { isValidEmail } = require('../../backend/middleware/validation');

const EMAIL_REGEX_SOURCE_NEEDLE = String.raw`/.+@.+\..+/`;

describe('js/polynomial-redos — secure contract (expect FAIL until fixed)', () => {
  it('production isValidEmail finishes in <50ms on 40k-char junk', () => {
    const evil = `${'a'.repeat(40_000)}!`;
    const { result, ms } = measureMs(() => isValidEmail(evil));
    assert.equal(result, false);
    assert.ok(ms < 50, `still pathological: ${ms.toFixed(1)}ms`);
  });

  it('validateEmail middleware finishes in <50ms on 25k-char junk', async () => {
    const evil = `${'a'.repeat(25_000)}!`;
    const started = process.hrtime.bigint();
    const out = await runValidateEmailMiddleware(evil);
    const ms = Number(process.hrtime.bigint() - started) / 1e6;
    assert.equal(out.passed, false);
    assert.ok(ms < 50, `middleware still pathological: ${ms.toFixed(1)}ms`);
  });

  it('validation.js must not ship /.+@.+\..+/', () => {
    const src = readSource('backend/middleware/validation.js');
    assert.equal(src.includes(EMAIL_REGEX_SOURCE_NEEDLE), false);
  });

  it('emailAuth.js and users.js must not embed /.+@.+\..+/ inline', () => {
    for (const file of [
      'backend/routes/emailAuth.js',
      'backend/routes/users.js',
    ]) {
      const src = readSource(file);
      assert.equal(
        src.includes(EMAIL_REGEX_SOURCE_NEEDLE),
        false,
        `${file} still embeds poly email regex`
      );
    }
  });
});
