/**
 * CodeQL: js/request-forgery (CWE-918)
 *
 * Evidence proves unguarded fetch(userUrl) in production pingUrl (privileged
 * SSRF sink). HTTP integration hits POST /api/rpc-urls/:id/ping when server
 * + super_admin JWT are available.
 */
'use strict';

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const {
  readSource,
  isServerUp,
  serverGate,
  fetchJson,
  assertExpressEnvelope,
} = require('./helpers');

describe('js/request-forgery — vulnerability evidence', () => {
  describe('static: user-controlled URL reaches fetch sink', () => {
    it('rpcUrls POST reads req.body.url and may call pingUrl', () => {
      const src = readSource('backend/routes/rpcUrls.js');
      assert.match(src, /const\s*\{\s*url\s*\}\s*=\s*req\.body/);
      assert.match(src, /pingUrl\(\s*trimmed\s*\)/);
      assert.match(src, /startsWith\('http:\/\/'\)|startsWith\("http:\/\/"\)/);
      assert.match(src, /requireSuperAdmin/);
    });

    it('rpcUrls POST /:id/ping always calls pingUrl(rpcUrl.url)', () => {
      const src = readSource('backend/routes/rpcUrls.js');
      assert.match(src, /pingUrl\(\s*rpcUrl\.url\s*\)/);
    });

    it('pingUrl passes its url argument straight to fetch (no host guard in function)', () => {
      const src = readSource('backend/utils/rpcProvider.js');
      assert.match(src, /const pingUrl = async \(url\) =>/);
      assert.match(src, /fetch\(\s*url\s*,/);
      // Behavioral guard absence is proven in practical tests; avoid brittle keyword bans.
    });
  });

  describe('practical: production pingUrl calls fetch with private-target URLs (no pre-fetch block)', () => {
    let pingUrl;
    let originalFetch;
    const fetchCalls = [];

    before(() => {
      originalFetch = global.fetch;
      global.fetch = async (url, init) => {
        fetchCalls.push({ url: String(url), init });
        return {
          json: async () => ({ jsonrpc: '2.0', id: 1, result: '0x1' }),
        };
      };
      delete require.cache[require.resolve('../../backend/utils/rpcProvider')];
      ({ pingUrl } = require('../../backend/utils/rpcProvider'));
    });

    after(() => {
      global.fetch = originalFetch;
      delete require.cache[require.resolve('../../backend/utils/rpcProvider')];
    });

    it('calls fetch with http://127.0.0.1/… (unguarded sink — not full exploit)', async () => {
      fetchCalls.length = 0;
      const ok = await pingUrl('http://127.0.0.1:9/internal-health');
      assert.equal(ok, true, 'mock JSON-RPC success');
      assert.equal(fetchCalls.length, 1);
      assert.equal(fetchCalls[0].url, 'http://127.0.0.1:9/internal-health');
    });

    it('calls fetch with cloud-metadata URL 169.254.169.254', async () => {
      fetchCalls.length = 0;
      const ok = await pingUrl('http://169.254.169.254/latest/meta-data/');
      assert.equal(ok, true);
      assert.equal(fetchCalls.length, 1);
      assert.match(fetchCalls[0].url, /169\.254\.169\.254/);
    });

    it('calls fetch with http://[::1]/', async () => {
      fetchCalls.length = 0;
      const ok = await pingUrl('http://[::1]/');
      assert.equal(ok, true);
      assert.equal(fetchCalls[0].url, 'http://[::1]/');
    });

    it('still fetches allowlisted-looking public https URLs (control — not block-all)', async () => {
      fetchCalls.length = 0;
      const target = 'https://public-en-kairos.node.kaia.io';
      const ok = await pingUrl(target);
      assert.equal(ok, true);
      assert.equal(fetchCalls[0].url, target);
    });
  });

  describe('logical: CodeQL source→sink with auth gate (privileged SSRF)', () => {
    it('source req.body.url → scheme check only → pingUrl → fetch', () => {
      const route = readSource('backend/routes/rpcUrls.js');
      const provider = readSource('backend/utils/rpcProvider.js');
      assert.ok(route.includes('req.body'));
      assert.ok(
        route.includes("startsWith('http://')") ||
          route.includes('startsWith("http://")')
      );
      assert.ok(/fetch\(\s*url\s*,/.test(provider));
    });

    it('routes are requireSuperAdmin — exploitability is privileged, CodeQL still flags', () => {
      const route = readSource('backend/routes/rpcUrls.js');
      assert.match(route, /requireSuperAdmin/);
    });
  });

  describe('runtime: POST /api/rpc-urls/:id/ping (privileged HTTP path)', async () => {
    const serverUp = await isServerUp();
    const gate = serverGate(serverUp);

    it(
      'authenticated ping of stored loopback URL reaches handler (or auth gate)',
      { skip: gate.skip },
      async () => {
        if (gate.failClosed) assert.fail(gate.message);

        // Without a token → must be UNAUTHORIZED (proves we hit Express rpc-urls, not Next)
        const unauth = await fetchJson('POST', '/api/rpc-urls/nonexistent/ping', {
          body: {},
        });
        assertExpressEnvelope(unauth.json);
        assert.equal(unauth.status, 401);
        assert.equal(unauth.json.error, 'UNAUTHORIZED');

        // With forged-looking token still unauthorized/invalid — route is mounted
        const badAuth = await fetchJson('POST', '/api/rpc-urls/nonexistent/ping', {
          headers: { Authorization: 'Bearer not-a-real-token' },
          body: {},
        });
        assert.equal(badAuth.status, 401);

        // If we have a seeded super_admin JWT in env, exercise real ping path
        const token = process.env.SECURITY_TEST_SUPERADMIN_JWT;
        const rpcId = process.env.SECURITY_TEST_RPC_ID;
        if (token && rpcId) {
          const ping = await fetchJson('POST', `/api/rpc-urls/${rpcId}/ping`, {
            headers: { Authorization: `Bearer ${token}` },
            body: {},
          });
          assertExpressEnvelope(ping.json);
          // Today: succeeds (healthy true/false) — proves privileged path works.
          // After SSRF fix targeting stored private URLs, private RPC ids should 400.
          assert.ok(
            ping.status === 200 || ping.status === 400 || ping.status === 404,
            `unexpected status ${ping.status}`
          );
        }
      }
    );
  });
});
