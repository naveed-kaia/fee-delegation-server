/**
 * TDD red — secure contracts for js/request-forgery.
 * Expected to FAIL until pingUrl blocks private/link-local hosts *before* fetch.
 * Run: npm run test:security:contracts
 */
'use strict';

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { readSource } = require('./helpers');

describe('js/request-forgery — secure contract (expect FAIL until fixed)', () => {
  let originalFetch;
  const fetchCalls = [];

  before(() => {
    originalFetch = global.fetch;
    global.fetch = async (url, init) => {
      fetchCalls.push(String(url));
      return {
        json: async () => ({ jsonrpc: '2.0', id: 1, result: '0x1' }),
      };
    };
    delete require.cache[require.resolve('../../backend/utils/rpcProvider')];
  });

  after(() => {
    global.fetch = originalFetch;
    delete require.cache[require.resolve('../../backend/utils/rpcProvider')];
  });

  it('pingUrl must refuse loopback and must not call fetch', async () => {
    fetchCalls.length = 0;
    const { pingUrl } = require('../../backend/utils/rpcProvider');
    const ok = await pingUrl('http://127.0.0.1/');
    assert.equal(ok, false, 'loopback must be rejected');
    assert.equal(
      fetchCalls.length,
      0,
      'SSRF guard must block before fetch — a failed TCP connect is not a fix'
    );
  });

  it('pingUrl must refuse cloud metadata IP and must not call fetch', async () => {
    fetchCalls.length = 0;
    delete require.cache[require.resolve('../../backend/utils/rpcProvider')];
    const { pingUrl } = require('../../backend/utils/rpcProvider');
    const ok = await pingUrl('http://169.254.169.254/latest/meta-data/');
    assert.equal(ok, false, 'link-local metadata must be rejected');
    assert.equal(
      fetchCalls.length,
      0,
      'SSRF guard must block before fetch — a failed TCP connect is not a fix'
    );
  });

  it('rpc stack must implement host allowlist or private-IP checks', () => {
    const src =
      readSource('backend/routes/rpcUrls.js') +
      readSource('backend/utils/rpcProvider.js');
    assert.match(
      src,
      /allowlist|isPrivate|privateIp|blockHost|ssrf|169\.254/i
    );
  });
});
