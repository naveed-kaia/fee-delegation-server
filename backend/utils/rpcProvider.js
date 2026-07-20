const { JsonRpcProvider } =  require("@kaiachain/ethers-ext/v6");
const { prisma } = require('./prisma');
const net = require('net');
const dns = require('dns').promises;

// Mutable state: loaded from DB on init and refreshed on add/remove
let rpcUrls = [];
let providerPool = [];

const getOrCreateProvider = (idx) => {
  if (!providerPool[idx]) {
    providerPool[idx] = new JsonRpcProvider(rpcUrls[idx]);
  }
  return providerPool[idx];
};

const EVICT_DELAY_MS = 3000;
const evictProvider = (provider) => {
  if (!provider) return;
  for (let i = 0; i < providerPool.length; i++) {
    if (providerPool[i] === provider) {
      providerPool[i] = null;
      break;
    }
  }
  setTimeout(() => {
    const stillInPool = providerPool.some(p => p === provider);
    if (!stillInPool) {
      try { provider.destroy?.(); } catch {}
    }
  }, EVICT_DELAY_MS);
};

const HEALTH_CHECK_TIMEOUT_MS = 3000;
const DNS_LOOKUP_TIMEOUT_MS = 3000;

/**
 * Load active RPC URLs from the database.
 * Preserves providers for URLs that still exist.
 *
 * Safety for in-flight requests:
 * 1. Pool swap is immediate — new requests never pick the removed provider.
 * 2. Removed providers are destroyed after EVICT_DELAY_MS (3s).
 * 3. If an in-flight request hits "provider destroyed" during the receipt
 *    loop, isRpcRelatedError() catches it and pickDifferentProvider()
 *    switches to another healthy provider seamlessly.
 */
const loadRpcUrls = async () => {
  try {
    const rows = await prisma.rpcUrl.findMany({ where: { active: true }, orderBy: { createdAt: 'asc' } });
    const newUrls = rows.map(r => r.url);

    const oldUrls = rpcUrls;
    const oldPool = providerPool;

    // Rebuild pool: preserve existing providers for URLs that still exist
    const newPool = new Array(newUrls.length).fill(null);
    for (let i = 0; i < newUrls.length; i++) {
      const oldIdx = oldUrls.indexOf(newUrls[i]);
      if (oldIdx !== -1 && oldPool[oldIdx]) {
        newPool[i] = oldPool[oldIdx];
      }
    }

    // Swap arrays — new requests use the new pool immediately.
    rpcUrls = newUrls;
    providerPool = newPool;

    // Destroy removed providers after EVICT_DELAY_MS.
    // If an in-flight request is still using it, the "provider destroyed"
    // error is caught by isRpcRelatedError → pickDifferentProvider.
    for (let i = 0; i < oldUrls.length; i++) {
      if (!newUrls.includes(oldUrls[i]) && oldPool[i]) {
        const provider = oldPool[i];
        setTimeout(() => {
          try { provider.destroy?.(); } catch {}
        }, EVICT_DELAY_MS);
      }
    }

    console.log(`RPC provider pool loaded: ${rpcUrls.length} URL(s)`);
  } catch (error) {
    console.error('Failed to load RPC URLs from database:', error.message);
    if (rpcUrls.length === 0) {
      const envUrls = (process.env.RPC_URL || "").split(",").map(u => u.trim()).filter(Boolean);
      if (envUrls.length > 0) {
        console.warn('Falling back to RPC_URL env variable');
        rpcUrls = envUrls;
        providerPool = new Array(envUrls.length).fill(null);
      }
    }
  }
};

// Load on module init
loadRpcUrls();

const getProviderUrl = (provider) => {
  try {
    const url = provider?._getConnection?.()?.url
      || provider?.provider?._getConnection?.()?.url
      || 'unknown';
    return url;
  } catch {
    return 'unknown';
  }
};

const isRpcRelatedError = (error) => {
  if (!error) return false;
  const code = error.code || error?.error?.code || '';
  const message = (error.message || error?.error?.message || '').toLowerCase();
  return (
    code === 'TIMEOUT' ||
    code === 'SERVER_ERROR' ||
    code === 'NETWORK_ERROR' ||
    code === 'ECONNREFUSED' ||
    code === 'ECONNRESET' ||
    code === 'ENOTFOUND' ||
    message.includes('timeout') ||
    message.includes('econnrefused') ||
    message.includes('econnreset') ||
    message.includes('network error') ||
    message.includes('failed to fetch') ||
    message.includes('provider destroyed') ||
    message.includes('502') ||
    message.includes('503') ||
    message.includes('504')
  );
};

const normalizeHostname = (hostname) => {
  let host = String(hostname || '').toLowerCase();
  if (host.startsWith('[') && host.endsWith(']')) {
    host = host.slice(1, -1);
  }
  return host;
};

/**
 * Convert IPv4-mapped IPv6 forms to dotted IPv4:
 *   ::ffff:127.0.0.1  → 127.0.0.1
 *   ::ffff:7f00:1     → 127.0.0.1
 */
const ipv4MappedToDotted = (ipv6) => {
  const normalized = String(ipv6 || '').toLowerCase();
  const dotted = normalized.match(/^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/);
  if (dotted) return dotted[1];

  const hex = normalized.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
  if (hex) {
    const hi = parseInt(hex[1], 16);
    const lo = parseInt(hex[2], 16);
    if (Number.isNaN(hi) || Number.isNaN(lo)) return null;
    return `${(hi >> 8) & 255}.${hi & 255}.${(lo >> 8) & 255}.${lo & 255}`;
  }
  return null;
};

const isPrivateOrReservedIpv4 = (ip) => {
  const parts = ip.split('.').map((p) => Number(p));
  if (parts.length !== 4 || parts.some((p) => !Number.isInteger(p) || p < 0 || p > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true; // link-local / cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
  if (a >= 224) return true; // multicast / reserved
  return false;
};

const isPrivateOrReservedIpv6 = (ip) => {
  const normalized = String(ip || '').toLowerCase();
  if (normalized === '::' || normalized === '::1') return true;

  const mapped = ipv4MappedToDotted(normalized);
  if (mapped) return isPrivateOrReservedIpv4(mapped);

  // Expand leading hextet checks for link-local / ULA / multicast
  if (normalized.startsWith('fe80:') || normalized.startsWith('fe8') || normalized.startsWith('fe9') ||
      normalized.startsWith('fea') || normalized.startsWith('feb')) {
    return true;
  }
  // Unique local fc00::/7
  if (normalized.startsWith('fc') || normalized.startsWith('fd')) return true;
  if (normalized.startsWith('ff')) return true; // multicast
  return false;
};

const isBlockedIpAddress = (address) => {
  const version = net.isIP(address);
  if (version === 4) return isPrivateOrReservedIpv4(address);
  if (version === 6) return isPrivateOrReservedIpv6(address);
  return true;
};

/**
 * Synchronous SSRF host checks (literals + local names).
 * Non-IP hostnames that are not denylisted return false — callers that
 * perform outbound fetches MUST also run isBlockedSsrfUrlAsync for DNS.
 */
const isBlockedSsrfUrl = (urlString) => {
  let parsed;
  try {
    parsed = new URL(urlString);
  } catch {
    return true;
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return true;
  }

  const hostname = normalizeHostname(parsed.hostname);

  if (
    hostname === 'localhost' ||
    hostname.endsWith('.localhost') ||
    hostname === '0.0.0.0' ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal') ||
    hostname === 'metadata.google.internal'
  ) {
    return true;
  }

  if (net.isIP(hostname)) {
    return isBlockedIpAddress(hostname);
  }

  return false;
};

/**
 * Resolve hostname and block if any A/AAAA is private/reserved (DNS rebinding guard).
 * Fails closed on DNS errors / timeout.
 */
const isBlockedSsrfUrlAsync = async (urlString) => {
  if (isBlockedSsrfUrl(urlString)) {
    return true;
  }

  let parsed;
  try {
    parsed = new URL(urlString);
  } catch {
    return true;
  }

  const hostname = normalizeHostname(parsed.hostname);
  if (net.isIP(hostname)) {
    return isBlockedIpAddress(hostname);
  }

  try {
    const lookup = dns.lookup(hostname, { all: true, verbatim: true });
    const timeout = new Promise((_, reject) =>
      setTimeout(() => reject(new Error('dns timeout')), DNS_LOOKUP_TIMEOUT_MS)
    );
    const results = await Promise.race([lookup, timeout]);
    if (!Array.isArray(results) || results.length === 0) {
      return true;
    }
    for (const { address } of results) {
      if (isBlockedIpAddress(address)) {
        return true;
      }
    }
    return false;
  } catch {
    return true; // fail closed
  }
};

/**
 * Ping a URL directly with klay_blockNumber (lowest latency RPC call)
 * without creating a persistent JsonRpcProvider instance.
 */
const pingUrl = async (url) => {
  if (await isBlockedSsrfUrlAsync(url)) {
    return false;
  }

  try {
    const result = await Promise.race([
      fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', method: 'klay_blockNumber', params: [], id: 1 }),
        redirect: 'error',
      }).then(r => r.json()),
      new Promise((_, reject) =>
        setTimeout(() => reject(new Error('health check timeout')), HEALTH_CHECK_TIMEOUT_MS)
      ),
    ]);
    return !!result?.result;
  } catch {
    return false;
  }
};

/**
 * Pick a healthy provider from the pool.
 * Pings each URL with a raw fetch before creating a JsonRpcProvider.
 * Returns null if no providers are healthy.
 */
const pickHealthyProvider = async (requestId = null) => {
  const pCount = rpcUrls.length;
  if (pCount === 0) throw Error("No available provider");

  const startIdx = Math.floor(Math.random() * pCount);

  for (let i = 0; i < pCount; i++) {
    const idx = (startIdx + i) % pCount;
    const url = rpcUrls[idx];

    const healthy = await pingUrl(url);
    if (healthy) {
      return getOrCreateProvider(idx);
    }

    if (requestId) {
      console.warn(`Request ID:${requestId} - Provider health check failed: ${url}, trying next...`);
    }
  }

  if (requestId) {
    console.error(`Request ID:${requestId} - All providers failed health check`);
  }
  return null;
};

/**
 * Pick a different healthy provider from the pool, excluding the current one.
 * Pings candidate URLs before returning a provider.
 * When a healthy replacement is found, the old provider is evicted and
 * destroyed after a delay.
 * Returns null if no other healthy provider is available.
 */
const pickDifferentProvider = async (currentProvider, requestId = null) => {
  const pCount = rpcUrls.length;
  if (pCount <= 1) return null;

  const currentUrl = getProviderUrl(currentProvider);
  const candidates = [];
  for (let i = 0; i < pCount; i++) {
    if (rpcUrls[i] !== currentUrl) {
      candidates.push({ idx: i, url: rpcUrls[i] });
    }
  }

  if (candidates.length === 0) return null;

  for (let i = candidates.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [candidates[i], candidates[j]] = [candidates[j], candidates[i]];
  }

  for (const candidate of candidates) {
    const healthy = await pingUrl(candidate.url);
    if (healthy) {
      if (requestId) {
        console.log(`Request ID:${requestId} - Switching RPC provider: ${currentUrl} -> ${candidate.url}`);
      }
      evictProvider(currentProvider);
      return getOrCreateProvider(candidate.idx);
    }
    if (requestId) {
      console.warn(`Request ID:${requestId} - Candidate provider health check failed: ${candidate.url}`);
    }
  }

  if (requestId) {
    console.warn(`Request ID:${requestId} - No healthy alternative provider found, staying with current`);
  }
  return null;
};

/**
 * TEST ONLY: Create a provider and track it in the pool for proper eviction.
 */
const injectTestProvider = (url) => {
  const provider = new JsonRpcProvider(url);
  providerPool.push(provider);
  return provider;
};

/**
 * TEST ONLY: Re-insert an existing provider back into the pool.
 */
const reinjectTestProvider = (provider) => {
  const alreadyInPool = providerPool.some(p => p === provider);
  if (!alreadyInPool) {
    providerPool.push(provider);
  }
};

const getRpcHostnames = () => {
  return rpcUrls
    .map(u => { try { return new URL(u).hostname; } catch { return null; } })
    .filter(Boolean);
};

module.exports = {
  loadRpcUrls,
  pickHealthyProvider,
  pickDifferentProvider,
  isRpcRelatedError,
  getProviderUrl,
  getRpcHostnames,
  pingUrl,
  isBlockedSsrfUrl,
  isBlockedSsrfUrlAsync,
  isBlockedIpAddress,
  ipv4MappedToDotted,
  injectTestProvider,
  reinjectTestProvider,
};
