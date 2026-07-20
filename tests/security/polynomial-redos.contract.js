/**
 * TDD red — secure contracts for js/polynomial-redos.
 * Expected to FAIL until regexes are replaced with linear-time validators.
 * Run: npm run test:security:contracts
 */
'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { readSource, measureMs } = require('./helpers');

const EMAIL_REGEX = /.+@.+\..+/;
const DECIMAL_REGEX = /^\d*\.?\d*$/;
const EMAIL_REGEX_SOURCE_NEEDLE = String.raw`/.+@.+\..+/`;

describe('js/polynomial-redos — secure contract (expect FAIL until fixed)', () => {
  it('email validation must finish in <50ms on 40k-char junk', () => {
    const evil = `${'a'.repeat(40_000)}!`;
    const { ms } = measureMs(() => EMAIL_REGEX.test(evil));
    assert.ok(ms < 50, `still pathological: ${ms.toFixed(1)}ms`);
  });

  it('validation.js must not ship /.+@.+\..+/', () => {
    const src = readSource('backend/middleware/validation.js');
    assert.equal(src.includes(EMAIL_REGEX_SOURCE_NEEDLE), false);
  });

  it('decimal input regex must finish in <50ms on 25k-char junk', () => {
    const evil = `${'1'.repeat(25_000)}x`;
    const { ms } = measureMs(() => DECIMAL_REGEX.test(evil));
    assert.ok(ms < 50, `still pathological: ${ms.toFixed(1)}ms`);
  });
});
