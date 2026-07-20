/**
 * Extended SSRF + rate-limit bypass regression tests (adversarial follow-ups).
 */
'use strict';

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const dns = require('dns');
const { readSource, fetchJson, isServerUp, serverGate } = require('./helpers');

describe('adversarial residual bypasses — regression', () => {
  describe('rate-limit: X-Forwarded-For must not mint new buckets', async () => {
    const serverUp = await isServerUp();
    const gate = serverGate(serverUp);

    it(
      'rotating X-Forwarded-For still hits RATE_LIMITED on shared socket IP',
      { skip: gate.skip },
      async () => {
        if (gate.failClosed) assert.fail(gate.message);

        // Exhaust the signAsFeePayer bucket for this real client IP
        let saw429 = false;
        for (let i = 0; i < 25; i++) {
          const { status, json } = await fetchJson('POST', '/api/signAsFeePayer', {
            headers: { 'X-Forwarded-For': `203.0.113.${i}` },
            body: {},
          });
          if (status === 429) {
            assert.equal(json?.error, 'RATE_LIMITED');
            saw429 = true;
            break;
          }
        }
        assert.equal(
          saw429,
          true,
          'spoofed XFF must not bypass rate limit when TRUST_PROXY is off'
        );
      }
    );
  });

  describe('SSRF: IPv4-mapped IPv6 and DNS rebinding', () => {
    let pingUrl;
    let isBlockedSsrfUrl;
    let isBlockedSsrfUrlAsync;
    let ipv4MappedToDotted;
    let originalFetch;
    let originalLookup;
    const fetchCalls = [];

    before(() => {
      originalFetch = global.fetch;
      global.fetch = async (url) => {
        fetchCalls.push(String(url));
        return { json: async () => ({ result: '0x1' }) };
      };

      // Stub dns.lookup used by dns.promises
      originalLookup = dns.lookup;
      dns.lookup = (hostname, options, cb) => {
        if (typeof options === 'function') {
          cb = options;
          options = {};
        }
        // Simulate rebinding: special test host → 127.0.0.1 (must NOT end in .local)
        if (hostname === 'rebind.example.com' || hostname === '127.0.0.1.nip.io') {
          const all = options && options.all;
          if (all) {
            return cb(null, [{ address: '127.0.0.1', family: 4 }]);
          }
          return cb(null, '127.0.0.1', 4);
        }
        // Public host → public IP
        if (hostname === 'public-en-kairos.node.kaia.io') {
          const all = options && options.all;
          if (all) {
            return cb(null, [{ address: '1.2.3.4', family: 4 }]);
          }
          return cb(null, '1.2.3.4', 4);
        }
        return originalLookup(hostname, options, cb);
      };

      delete require.cache[require.resolve('../../backend/utils/rpcProvider')];
      ({
        pingUrl,
        isBlockedSsrfUrl,
        isBlockedSsrfUrlAsync,
        ipv4MappedToDotted,
      } = require('../../backend/utils/rpcProvider'));
    });

    after(() => {
      global.fetch = originalFetch;
      dns.lookup = originalLookup;
      delete require.cache[require.resolve('../../backend/utils/rpcProvider')];
    });

    it('ipv4MappedToDotted handles hex form ::ffff:7f00:1', () => {
      assert.equal(ipv4MappedToDotted('::ffff:7f00:1'), '127.0.0.1');
      assert.equal(ipv4MappedToDotted('::ffff:a9fe:a9fe'), '169.254.169.254');
      assert.equal(ipv4MappedToDotted('::ffff:127.0.0.1'), '127.0.0.1');
    });

    it('blocks http://[::ffff:127.0.0.1]/ before fetch', async () => {
      fetchCalls.length = 0;
      assert.equal(isBlockedSsrfUrl('http://[::ffff:127.0.0.1]/'), true);
      assert.equal(await pingUrl('http://[::ffff:127.0.0.1]/'), false);
      assert.equal(fetchCalls.length, 0);
    });

    it('blocks http://[::ffff:7f00:1]/ (WHATWG hex form) before fetch', async () => {
      fetchCalls.length = 0;
      assert.equal(isBlockedSsrfUrl('http://[::ffff:7f00:1]/'), true);
      assert.equal(await pingUrl('http://[::ffff:7f00:1]/'), false);
      assert.equal(fetchCalls.length, 0);
    });

    it('blocks http://[::ffff:a9fe:a9fe]/ metadata mapping before fetch', async () => {
      fetchCalls.length = 0;
      assert.equal(await pingUrl('http://[::ffff:a9fe:a9fe]/'), false);
      assert.equal(fetchCalls.length, 0);
    });

    it('DNS rebinding host resolving to 127.0.0.1 is blocked before fetch', async () => {
      fetchCalls.length = 0;
      assert.equal(isBlockedSsrfUrl('http://rebind.example.com/'), false, 'sync must not false-positive non-local hostname');
      assert.equal(await isBlockedSsrfUrlAsync('http://rebind.example.com/'), true);
      assert.equal(await pingUrl('http://rebind.example.com/'), false);
      assert.equal(fetchCalls.length, 0);
    });

    it('nip.io-style host resolving to loopback is blocked before fetch', async () => {
      fetchCalls.length = 0;
      assert.equal(await pingUrl('http://127.0.0.1.nip.io/'), false);
      assert.equal(fetchCalls.length, 0);
    });

    it('public host resolving to public IP still fetches', async () => {
      fetchCalls.length = 0;
      const ok = await pingUrl('https://public-en-kairos.node.kaia.io');
      assert.equal(ok, true);
      assert.equal(fetchCalls.length, 1);
    });
  });

  describe('static: express-rate-limit + decimal helper wired', () => {
    it('rateLimiting.js uses express-rate-limit and getClientIp (no raw XFF leftmost)', () => {
      const src = readSource('backend/middleware/rateLimiting.js');
      assert.match(src, /express-rate-limit/);
      assert.match(src, /function getClientIp/);
      assert.equal(
        /x-forwarded-for.*split\(.*,.*\)\[0\]/i.test(src),
        false,
        'must not take leftmost XFF hop'
      );
    });

    it('UI modals use isDecimalInput instead of poly decimal regex', () => {
      const needle = String.raw`/^\d*\.?\d*$/`;
      for (const file of [
        'app/components/AddDappModal.tsx',
        'app/components/EditDappModal.tsx',
      ]) {
        const src = readSource(file);
        assert.equal(src.includes(needle), false, file);
        assert.match(src, /isDecimalInput/);
      }
      assert.match(readSource('lib/decimalInput.ts'), /export function isDecimalInput/);
    });
  });
});
