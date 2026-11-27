const clientRequests = new Map();

export function checkRateLimit(key, { maxRequests = 15, windowMs = 60000 } = {}) {
  const now = Date.now();
  const record = clientRequests.get(key) || { count: 0, resetTime: now + windowMs };
  if (now > record.resetTime) {
    record.count = 1;
    record.resetTime = now + windowMs;
  } else {
    record.count += 1;
  }
  clientRequests.set(key, record);
  if (clientRequests.size > 1500) {
    for (const [k, v] of clientRequests.entries()) {
      if (now > v.resetTime) clientRequests.delete(k);
    }
  }
  if (record.count > maxRequests) {
    return { limited: true, retryAfter: Math.ceil((record.resetTime - now) / 1000) };
  }
  return { limited: false, remaining: maxRequests - record.count };
}
