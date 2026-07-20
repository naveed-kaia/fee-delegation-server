'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '../..');

// Load local .env for integration + modules that read process.env at import time
try {
  require('dotenv').config({ path: path.join(ROOT, '.env'), quiet: true });
} catch {
  // dotenv optional for pure static tests
}

function readSource(relativePath) {
  return fs.readFileSync(path.join(ROOT, relativePath), 'utf8');
}

/** Extract stack layers from an Express router.post/get/... registration line region. */
function routeUsesRateLimit(source, method, routePath) {
  // Match e.g. router.post('/login', rateLimit(...), ...) or router.post("/", something, rateLimit)
  const escaped = routePath.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(
    `router\\.${method}\\(\\s*['\`]${escaped}['\`]([\\s\\S]*?)=>`,
    'm'
  );
  const match = source.match(re);
  if (!match) return { found: false, usesRateLimit: false };
  return { found: true, usesRateLimit: /rateLimit\s*\(/.test(match[1]) };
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

const BASE_URL = process.env.TEST_BASE_URL || 'http://127.0.0.1:3000';

async function isServerUp() {
  try {
    const res = await fetch(`${BASE_URL}/api/health`, { signal: AbortSignal.timeout(1500) });
    return res.ok;
  } catch {
    return false;
  }
}

module.exports = {
  ROOT,
  BASE_URL,
  readSource,
  routeUsesRateLimit,
  measureMs,
  measureMsAsync,
  isServerUp,
};
