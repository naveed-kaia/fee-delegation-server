# Security tests (CodeQL remediations)

| CodeQL ID | Remediation |
|---|---|
| `js/missing-rate-limiting` | `express-rate-limit` on fee/public routes; IP from `req.ip` / socket (no raw XFF leftmost) |
| `js/polynomial-redos` | Linear `isValidEmail`; linear `isDecimalInput` in UI |
| `js/request-forgery` | `isBlockedSsrfUrl` + DNS resolve-then-recheck; IPv4-mapped IPv6 normalized |

```bash
npm run test:security            # regression + adversarial bypasses
npm run test:security:contracts  # secure contracts
SECURITY_TESTS_REQUIRE_SERVER=1 npm run test:security:integration
```

Set `TRUST_PROXY=1` (or hop count) only behind a real reverse proxy so Express derives `req.ip` from the proxy-added hop.
