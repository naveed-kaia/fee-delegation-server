'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '../..');

try {
  require('dotenv').config({ path: path.join(ROOT, '.env'), quiet: true });
} catch {
  // dotenv optional for pure static tests
}

const BASE_URL = process.env.TEST_BASE_URL || 'http://127.0.0.1:3000';
const REQUIRE_SERVER = process.env.SECURITY_TESTS_REQUIRE_SERVER === '1';

function readSource(relativePath) {
  return fs.readFileSync(path.join(ROOT, relativePath), 'utf8');
}

/**
 * Parse an Express `router.METHOD('path', ...)` registration and detect
 * rateLimit(...) in the middleware argument list (before the handler).
 * Supports ', ", `, arrow handlers, and named function handlers.
 */
function routeUsesRateLimit(source, method, routePath) {
  const escaped = routePath.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const startRe = new RegExp(
    `router\\.${method}\\(\\s*(['\`"])${escaped}\\1\\s*,`,
    'm'
  );
  const start = source.search(startRe);
  if (start === -1) {
    return { found: false, usesRateLimit: false, args: '' };
  }

  // Walk from opening paren of router.METHOD( to matching close paren
  const openIdx = source.indexOf('(', start);
  let depth = 0;
  let end = -1;
  for (let i = openIdx; i < source.length; i++) {
    const ch = source[i];
    if (ch === '(') depth++;
    else if (ch === ')') {
      depth--;
      if (depth === 0) {
        end = i;
        break;
      }
    }
  }
  if (end === -1) {
    return { found: false, usesRateLimit: false, args: '' };
  }

  const call = source.slice(openIdx + 1, end);
  // Drop the path literal; remainder is middleware + handler args
  const args = call.replace(/^\s*(['\`"]).*?\1\s*,?/, '');
  const usesRateLimit =
    /(?:^|,)\s*rateLimit\s*\(/.test(args) ||
    /(?:^|,)\s*[\w$]*[Rr]ate[Ll]imit[\w$]*\s*\(/.test(args);

  return { found: true, usesRateLimit, args };
}

function measureMs(fn) {
  const start = process.hrtime.bigint();
  const result = fn();
  const ms = Number(process.hrtime.bigint() - start) / 1e6;
  return { result, ms };
}

async function measureMsAsync(fn) {
  const start = process.hrtime.bigint();
  const result = await fn();
  const ms = Number(process.hrtime.bigint() - start) / 1e6;
  return { result, ms };
}

async function isServerUp() {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await fetch(`${BASE_URL}/api/health`, {
        signal: AbortSignal.timeout(2000),
      });
      if (!res.ok) {
        await new Promise((r) => setTimeout(r, 150));
        continue;
      }
      const body = await res.json().catch(() => null);
      if (body?.status === 'healthy') return true;
    } catch {
      await new Promise((r) => setTimeout(r, 150));
    }
  }
  return false;
}

/**
 * For integration evidence: skip when server is down unless
 * SECURITY_TESTS_REQUIRE_SERVER=1 (then fail closed).
 */
function serverGate(serverUp) {
  if (serverUp) return { skip: false };
  if (REQUIRE_SERVER) {
    return {
      skip: false,
      failClosed: true,
      message:
        'SECURITY_TESTS_REQUIRE_SERVER=1 but server is not reachable at ' +
        BASE_URL,
    };
  }
  return {
    skip: 'dev server not running (set SECURITY_TESTS_REQUIRE_SERVER=1 to fail-closed)',
  };
}

async function fetchJson(method, path, { headers = {}, body } = {}) {
  const opts = { method, headers: { ...headers } };
  if (body !== undefined) {
    opts.headers['Content-Type'] = 'application/json';
    opts.body = JSON.stringify(body);
  }
  const res = await fetch(`${BASE_URL}${path}`, opts);
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    // non-JSON
  }
  return { res, status: res.status, json, text, headers: res.headers };
}

function assertExpressEnvelope(json, message = 'expected Express createResponse JSON') {
  const assert = require('node:assert/strict');
  assert.ok(json && typeof json === 'object', message);
  assert.ok('status' in json, `${message}: missing status`);
  assert.ok('message' in json, `${message}: missing message`);
}

/** Drive validateEmail middleware against a synthetic req/res. */
function runValidateEmailMiddleware(email) {
  const { validateEmail } = require('../../backend/middleware/validation');
  return new Promise((resolve) => {
    const req = { body: { email } };
    const res = {
      statusCode: 200,
      status(code) {
        this.statusCode = code;
        return this;
      },
      json(body) {
        resolve({ passed: false, statusCode: this.statusCode, body });
      },
    };
    validateEmail(req, res, () => {
      resolve({ passed: true, statusCode: 200, body: null });
    });
  });
}

module.exports = {
  ROOT,
  BASE_URL,
  REQUIRE_SERVER,
  readSource,
  routeUsesRateLimit,
  measureMs,
  measureMsAsync,
  isServerUp,
  serverGate,
  fetchJson,
  assertExpressEnvelope,
  runValidateEmailMiddleware,
};
