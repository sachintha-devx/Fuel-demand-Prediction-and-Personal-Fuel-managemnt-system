const buckets = [];

function rateLimit({ windowMs, max }) {
  const hits = new Map();
  buckets.push(hits);

  return function limitRequests(req, res, next) {
    const now = Date.now();
    const key = req.ip || req.socket?.remoteAddress || 'unknown';
    const recent = (hits.get(key) || []).filter((stamp) => now - stamp < windowMs);
    if (recent.length >= max) {
      return res.status(429).json({ error: 'Too many requests. Please wait and try again.' });
    }
    recent.push(now);
    hits.set(key, recent);
    next();
  };
}

function resetRateLimits() {
  buckets.forEach((hits) => hits.clear());
}

module.exports = { rateLimit, resetRateLimits };
