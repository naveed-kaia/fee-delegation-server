# Security TDD tests (CodeQL)

Evidence + red-phase contracts for:

| CodeQL ID | CWE | Evidence (green = vuln real) | Contract (red until fixed) |
|---|---|---|---|
| `js/missing-rate-limiting` | 770 / 307 / 400 | `missing-rate-limiting.test.js` | `missing-rate-limiting.contract.js` |
| `js/polynomial-redos` | 1333 / 730 / 400 | `polynomial-redos.test.js` | `polynomial-redos.contract.js` |
| `js/request-forgery` | 918 | `request-forgery.test.js` | `request-forgery.contract.js` |

## How to run

```bash
# Phase 1 — prove issues exist (must be green on vulnerable code)
npm run test:security

# With live server (enables burst / control cases):
npm run dev   # separate terminal
npm run test:security

# Phase 2 target — secure contracts (expected red until remediations land)
npm run test:security:contracts
```

## TDD workflow

1. **Evidence tests** assert *current insecure behavior*. Green ⇒ CodeQL alert is a true positive (practical + logical).
2. **Contract tests** assert *desired secure behavior*. Red today; green after the fix.
3. After fixing product code: evidence tests will start failing — delete or invert them; contracts should go green and become the lasting suite.
