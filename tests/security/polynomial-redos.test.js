/**
 * CodeQL: js/polynomial-redos (CWE-1333 / CWE-730 / CWE-400)
 *
 * TDD phase 1 — vulnerability evidence (must PASS on current code).
 */
'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { readSource, measureMs } = require('./helpers');

/** Same pattern as backend/middleware/validation.js and emailAuth/users. */
const EMAIL_REGEX = /.+@.+\..+/;

/** Same pattern as AddDappModal / EditDappModal numeric inputs. */
const DECIMAL_REGEX = /^\d*\.?\d*$/;

/** Source form of the email regex as it appears in .js files: /.+@.+\..+/ */
const EMAIL_REGEX_SOURCE_NEEDLE = String.raw`/.+@.+\..+/`;

describe('js/polynomial-redos — vulnerability evidence', () => {
  describe('static: vulnerable patterns are wired to request input', () => {
    it('validation middleware uses /.+@.+\..+/ on email', () => {
      const src = readSource('backend/middleware/validation.js');
      assert.ok(
        src.includes(EMAIL_REGEX_SOURCE_NEEDLE),
        `expected ${EMAIL_REGEX_SOURCE_NEEDLE} in validation.js`
      );
    });

    it('emailAuth route duplicates /.+@.+\..+/', () => {
      const src = readSource('backend/routes/emailAuth.js');
      assert.ok(src.includes(EMAIL_REGEX_SOURCE_NEEDLE));
    });

    it('users route duplicates /.+@.+\..+/', () => {
      const src = readSource('backend/routes/users.js');
      assert.ok(src.includes(EMAIL_REGEX_SOURCE_NEEDLE));
    });

    it('frontend balance inputs use /^\\d*\\.?\\d*$/', () => {
      const needle = String.raw`/^\d*\.?\d*$/`;
      const add = readSource('app/components/AddDappModal.tsx');
      const edit = readSource('app/components/EditDappModal.tsx');
      assert.ok(add.includes(needle), 'AddDappModal missing decimal regex');
      assert.ok(edit.includes(needle), 'EditDappModal missing decimal regex');
    });
  });

  describe('practical: email regex is super-linear on crafted input', () => {
    it('rejects a long non-email string but takes hundreds of ms (ReDoS)', () => {
      const evil = `${'a'.repeat(40_000)}!`;
      const { result, ms } = measureMs(() => EMAIL_REGEX.test(evil));

      assert.equal(result, false, 'crafted input must not match as email');
      assert.ok(
        ms > 200,
        `expected ReDoS slowdown >200ms for /.+@.+\..+/ on ${evil.length} chars; got ${ms.toFixed(1)}ms`
      );
    });

    it('also slow when "@" present but domain shape never completes', () => {
      const evil = `${'a'.repeat(15_000)}@${'b'.repeat(15_000)}!`;
      const { result, ms } = measureMs(() => EMAIL_REGEX.test(evil));

      assert.equal(result, false);
      assert.ok(
        ms > 100,
        `expected noticeable backtracking with @ but no TLD; got ${ms.toFixed(1)}ms`
      );
    });

    it('short valid emails stay fast (control — not every input is slow)', () => {
      const { result, ms } = measureMs(() => EMAIL_REGEX.test('admin@example.com'));
      assert.equal(result, true);
      assert.ok(ms < 5, `valid email should be cheap; took ${ms.toFixed(2)}ms`);
    });
  });

  describe('practical: decimal regex also backtracks on long junk', () => {
    it('/^\\d*\\.?\\d*$/ is slow on long digit-then-junk input', () => {
      const evil = `${'1'.repeat(25_000)}x`;
      const { result, ms } = measureMs(() => DECIMAL_REGEX.test(evil));

      assert.equal(result, false);
      assert.ok(
        ms > 50,
        `expected poly slowdown on decimal regex; got ${ms.toFixed(1)}ms`
      );
    });
  });

  describe('logical: why this is CodeQL js/polynomial-redos', () => {
    it('pattern has ambiguous adjacent .+ quantifiers', () => {
      const source = EMAIL_REGEX.source;
      assert.equal(source, '.+@.+\\..+');
      const plusCount = (source.match(/\.\+/g) || []).length;
      assert.ok(
        plusCount >= 3,
        'email regex must contain multiple ambiguous .+ repetitions'
      );
    });
  });
});
