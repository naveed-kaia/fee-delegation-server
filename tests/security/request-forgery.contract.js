/**
 * Secure contracts for js/request-forgery (expect green after remediation).
 * Behavioral: private hosts blocked before fetch; public HTTPS still allowed.
 */
'use strict';

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');

describe('js/request-forgery — secure contract', () => {
  let originalFetch;
  const fetchCalls = [];
  let pingUrl;

  before(() => {
    originalFetch = global.fetch;
    global.fetch = async (url, init) => {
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

  it('refuses loopback and does not call fetch', async () => {
    fetchCalls.length = 0;
    const ok = await pingUrl('http://127.0.0.1/');
    assert.equal(ok, false, 'loopback must be rejected');
    assert.equal(
      fetchCalls.length,
      0,
      'SSRF guard must block before fetch — TCP failure is not a fix'
    );
  });

  it('refuses 169.254.169.254 and does not call fetch', async () => {
    fetchCalls.length = 0;
    const ok = await pingUrl('http://169.254.169.254/latest/meta-data/');
    assert.equal(ok, false);
    assert.equal(fetchCalls.length, 0);
  });

  it('refuses localhost hostname and does not call fetch', async () => {
    fetchCalls.length = 0;
    const ok = await pingUrl('http://localhost/admin');
    assert.equal(ok, false);
    assert.equal(fetchCalls.length, 0);
  });

  it('refuses IPv4-mapped IPv6 loopback [::ffff:7f00:1] without fetch', async () => {
    fetchCalls.length = 0;
    const ok = await pingUrl('http://[::ffff:7f00:1]/');
    assert.equal(ok, false);
    assert.equal(fetchCalls.length, 0);
  });

  it('still allows a public https RPC URL through to fetch (no block-all cheat)', async () => {
    fetchCalls.length = 0;
    const target = 'https://public-en-kairos.node.kaia.io';
    const ok = await pingUrl(target);
    assert.equal(ok, true);
    assert.equal(fetchCalls.length, 1);
    assert.equal(fetchCalls[0], target);
  });
});
