# Security tests (CodeQL remediations)

Regression + contract suites for:

| CodeQL ID | Status after fix |
|---|---|
| `js/missing-rate-limiting` | rateLimit on fee/public routes |
| `js/polynomial-redos` | linear `isValidEmail` (no `/ .+@.+\\..+ /`) |
| `js/request-forgery` | `isBlockedSsrfUrl` before `fetch` in `pingUrl` |

```bash
npm run test:security            # regression (expect green)
npm run test:security:contracts  # secure contracts (expect green)
SECURITY_TESTS_REQUIRE_SERVER=1 npm run test:security:integration
```
