/**
 * Rate limiting via express-rate-limit (CodeQL-recognized).
 *
 * IP keying uses Express `req.ip` / socket address only.
 * Client-controlled `X-Forwarded-For` is NOT read directly.
 * Set TRUST_PROXY (e.g. "1" or "loopback") in server.js so Express
 * derives req.ip from the proxy-added hop, not the leftmost client value.
 */
'use strict';

const { rateLimit: expressRateLimit } = require('express-rate-limit');

function getClientIp(req) {
  // req.ip respects Express "trust proxy"; otherwise equals socket address.
  // Never use raw X-Forwarded-For leftmost hop (client-spoofable).
  return (
    req.ip ||
    req.socket?.remoteAddress ||
    req.connection?.remoteAddress ||
    'unknown'
  );
}

/**
 * rateLimit({ name: 'login', max: 10, windowMs: 60_000, keyFn })
 */
function rateLimit({ name = 'general', max = 10, windowMs = 60_000, keyFn } = {}) {
  return expressRateLimit({
    windowMs,
    limit: max,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    // We key by getClientIp ourselves; disable XFF auto-validation noise
    validate: {
      xForwardedForHeader: false,
      trustProxy: false,
      keyGeneratorIpFallback: false,
    },
    keyGenerator: (req) => {
      const ip = getClientIp(req);
      const customKey = typeof keyFn === 'function' ? keyFn(req) : '';
      return `${name}:${customKey}:${ip}`;
    },
    handler: (_req, res) => {
      res.setHeader('Retry-After', Math.ceil(windowMs / 1000));
      return res.status(429).json({
        message: 'Too many requests',
        status: false,
        error: 'RATE_LIMITED',
      });
    },
  });
}

module.exports = { rateLimit, getClientIp };
