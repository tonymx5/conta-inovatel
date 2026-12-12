const NETWORK_ERROR_PATTERNS = [
  'failed to fetch',
  'networkerror',
  'network request failed',
  'load failed',
  'fetch failed',
  'timeout',
  'err_network'
];

/**
 * Classifies browser/Supabase fetch failures as network errors without masking credential errors.
 */
export function isNetworkAuthError(err) {
  if (!err) return false;
  if (err.name === 'AuthRetryableFetchError' || err.status === 0) return true;
  const msg = String(err.message || err).toLowerCase();
  if (!msg) return false;
  return NETWORK_ERROR_PATTERNS.some((pattern) => msg.includes(pattern));
}

/**
 * Detects Supabase Auth HTTP 429 / rate-limit responses.
 */
export function isRateLimitAuthError(err) {
  if (!err) return false;
  const msg = String(err.message || '').toLowerCase();
  return err.status === 429 || msg.includes('rate limit') || msg.includes('too many requests');
}
