/**
 * Regression guards for js/request-forgery remediations.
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

describe('js/request-forgery — regression', () => {
  describe('static: SSRF guard is wired', () => {
    it('rpcProvider exports/uses isBlockedSsrfUrl before fetch', () => {
      const src = readSource('backend/utils/rpcProvider.js');
      assert.match(src, /isBlockedSsrfUrlAsync/);
      assert.match(src, /ipv4MappedToDotted/);
      assert.match(src, /pingUrl[\s\S]*isBlockedSsrfUrlAsync[\s\S]*fetch\(/);
    });

    it('rpcUrls POST rejects blocked hosts before persist', () => {
      const src = readSource('backend/routes/rpcUrls.js');
      assert.match(src, /isBlockedSsrfUrlAsync/);
      assert.match(src, /RPC URL host is not allowed/);
    });
  });

  describe('practical: pingUrl blocks private targets before fetch', () => {
    let pingUrl;
    let originalFetch;
    const fetchCalls = [];

    before(() => {
      originalFetch = global.fetch;
      global.fetch = async (url) => {
        fetchCalls.push(String(url));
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

    it('refuses loopback without calling fetch', async () => {
      fetchCalls.length = 0;
      assert.equal(await pingUrl('http://127.0.0.1:9/internal'), false);
      assert.equal(fetchCalls.length, 0);
    });

    it('refuses cloud metadata IP without calling fetch', async () => {
      fetchCalls.length = 0;
      assert.equal(
        await pingUrl('http://169.254.169.254/latest/meta-data/'),
        false
      );
      assert.equal(fetchCalls.length, 0);
    });

    it('refuses [::1] without calling fetch', async () => {
      fetchCalls.length = 0;
      assert.equal(await pingUrl('http://[::1]/'), false);
      assert.equal(fetchCalls.length, 0);
    });

    it('still fetches public https RPC URLs', async () => {
      fetchCalls.length = 0;
      const target = 'https://public-en-kairos.node.kaia.io';
      assert.equal(await pingUrl(target), true);
      assert.equal(fetchCalls.length, 1);
      assert.equal(fetchCalls[0], target);
    });
  });

  describe('runtime: rpc-urls auth gate still enforced', async () => {
    const serverUp = await isServerUp();
    const gate = serverGate(serverUp);

    it(
      'unauthenticated ping is UNAUTHORIZED',
      { skip: gate.skip },
      async () => {
        if (gate.failClosed) assert.fail(gate.message);
        const unauth = await fetchJson('POST', '/api/rpc-urls/nonexistent/ping', {
          body: {},
        });
        assertExpressEnvelope(unauth.json);
        assert.equal(unauth.status, 401);
        assert.equal(unauth.json.error, 'UNAUTHORIZED');
      }
    );
  });
});
