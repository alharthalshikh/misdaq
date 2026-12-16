const QR_BASE_ORIGIN_STORAGE_KEY = 'misdaq_qr_base_origin';

export function isLocalhostOrigin(urlOrHost) {
  const value = String(urlOrHost || '').trim();
  if (!value) return false;
  return /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/i.test(value);
}

export function normalizeBaseOrigin(rawOrigin) {
  const trimmed = String(rawOrigin || '').trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `http://${trimmed}`;
}

export function getStoredQrBaseOrigin() {
  if (typeof window === 'undefined') return '';
  try {
    return normalizeBaseOrigin(window.localStorage.getItem(QR_BASE_ORIGIN_STORAGE_KEY) || '');
  } catch {
    return '';
  }
}

export function setStoredQrBaseOrigin(value) {
  if (typeof window === 'undefined') return;
  try {
    const clean = normalizeBaseOrigin(value);
    if (clean) {
      window.localStorage.setItem(QR_BASE_ORIGIN_STORAGE_KEY, clean);
    } else {
      window.localStorage.removeItem(QR_BASE_ORIGIN_STORAGE_KEY);
    }
  } catch {
    // Ignore storage quota errors
  }
}

export function getDevLanFallbackOrigin() {
  return normalizeBaseOrigin(import.meta.env?.VITE_DEV_LAN_URL || '');
}

/**
 * Resolves the target URL encoded inside QR codes.
 * Rewrites localhost backend URLs to customBaseOrigin, the active browser origin,
 * or the dev LAN Wi-Fi URL so mobile phone cameras scanning never get sent to localhost.
 */
export function resolveQrVerifyUrl(verificationCode, backendUrl = '', customBaseOrigin = '') {
  const code = String(verificationCode || '').trim();
  const custom = normalizeBaseOrigin(customBaseOrigin);
  if (custom && code) {
    return `${custom}/verify/${encodeURIComponent(code)}`;
  }

  const backend = String(backendUrl || '').trim();
  const browserOrigin =
    typeof window !== 'undefined' && window.location?.origin ? window.location.origin : '';
  const devLanOrigin = getDevLanFallbackOrigin();

  if (code) {
    if (!backend || isLocalhostOrigin(backend)) {
      if (browserOrigin && !isLocalhostOrigin(browserOrigin)) {
        return `${browserOrigin}/verify/${encodeURIComponent(code)}`;
      }
      if (devLanOrigin) {
        return `${devLanOrigin}/verify/${encodeURIComponent(code)}`;
      }
    }
  }

  if (backend) return backend;
  return code && browserOrigin ? `${browserOrigin}/verify/${encodeURIComponent(code)}` : '';
}

/**
 * Extracts a verification code even when the consumer pastes or scans a full /verify/<code > URL.
 */
export function extractVerificationCode(rawInput) {
  const raw = String(rawInput || '').trim();
  if (!raw) return '';

  const matchPath = raw.match(/\/verify\/([^/?#\s]+)/i);
  if (matchPath?.[1]) {
    try {
      return decodeURIComponent(matchPath[1]).trim();
    } catch {
      return matchPath[1].trim();
    }
  }

  const matchQuery = raw.match(/[?&]code=([^&#\s]+)/i);
  if (matchQuery?.[1]) {
    try {
      return decodeURIComponent(matchQuery[1]).trim();
    } catch {
      return matchQuery[1].trim();
    }
  }

  return raw;
}
