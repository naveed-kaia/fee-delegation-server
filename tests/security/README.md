# Security TDD tests (CodeQL)

| CodeQL ID | Evidence (green = vuln real) | Contract (red until fixed*) |
|---|---|---|
| `js/missing-rate-limiting` | `missing-rate-limiting.test.js` | `missing-rate-limiting.contract.js` |
| `js/polynomial-redos` | `polynomial-redos.test.js` | `polynomial-redos.contract.js` |
| `js/request-forgery` | `request-forgery.test.js` | `request-forgery.contract.js` |

\* SSRF contracts include a **positive** control (public HTTPS still fetched) that is green on vulnerable code; private-host cases stay red until fixed.

## How to run

```bash
# Evidence — static always; runtime skips without server
npm run test:security

# Evidence with fail-closed runtime (requires npm run dev)
SECURITY_TESTS_REQUIRE_SERVER=1 npm run test:security

# Optional privileged SSRF ping path
SECURITY_TEST_SUPERADMIN_JWT=<jwt> SECURITY_TEST_RPC_ID=<id> npm run test:security

# Secure contracts (mostly red until remediations)
npm run test:security:contracts
```

## Honesty notes (post adversarial review)

- Rate-limit bursts assert Express JSON envelopes and `BAD_REQUEST` on empty fee bodies (proves the route was hit), plus never `RATE_LIMITED`.
- ReDoS evidence calls production `isValidEmail` / `validateEmail` (not a local regex twin); timing uses ratios.
- SSRF evidence stub-proves unguarded `fetch(url)` in `pingUrl`, reframed as privileged sink; contracts require `fetchCalls.length === 0` for private hosts.
