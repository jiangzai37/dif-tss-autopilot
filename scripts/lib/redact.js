'use strict';

const SENSITIVE_KEYS = new Set([
  'access_token',
  'accesstoken',
  'authorization',
  'cookie',
  'cookies',
  'password',
  'refresh_token',
  'set-cookie',
  'token',
]);

function redactString(value) {
  return String(value)
    .replace(/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, '[REDACTED_JWT]')
    .replace(/(Bearer\s+)[A-Za-z0-9._~+/-]+=*/gi, '$1[REDACTED]')
    .replace(/([?&](?:access_token|token|authorization|cookie|password)=)[^&#\s]*/gi, '$1[REDACTED]')
    .replace(/\b((?:JSESSIONID|SESSIONID|SESSION)=)[^;\s,]+/gi, '$1[REDACTED]')
    .replace(/((?:Cookie|Authorization|Set-Cookie)\s*:\s*)[^\r\n]+/gi, '$1[REDACTED]');
}

function redact(value) {
  if (typeof value === 'string') return redactString(value);
  if (Array.isArray(value)) return value.map(redact);
  if (!value || typeof value !== 'object') return value;
  const result = {};
  for (const [key, item] of Object.entries(value)) {
    const normalized = key.toLowerCase().replace(/[-_]/g, '');
    result[key] = SENSITIVE_KEYS.has(normalized) ? '[REDACTED]' : redact(item);
  }
  return result;
}

function safeUrl(value) {
  try {
    const url = new URL(value);
    url.username = '';
    url.password = '';
    for (const key of [...url.searchParams.keys()]) {
      if (SENSITIVE_KEYS.has(key.toLowerCase().replace(/[-_]/g, ''))) {
        url.searchParams.set(key, '[REDACTED]');
      }
    }
    return redactString(url.toString());
  } catch {
    return redactString(value);
  }
}

module.exports = { redact, redactString, safeUrl };
