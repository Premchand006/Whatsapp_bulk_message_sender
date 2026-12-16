/**
 * Local-only access control.
 *
 * The backend has no login: it is meant to be used only from this computer.
 * Binding to 127.0.0.1 stops other machines, but a malicious *website* open in
 * your own browser can still reach http://localhost. These checks stop that:
 *
 *  - Host check:   rejects requests whose Host header is not a loopback name
 *                  (blocks DNS-rebinding attacks).
 *  - Origin check: rejects browser requests / WebSocket connections that come
 *                  from pages not served by this app (blocks cross-site
 *                  requests and live-data snooping over Socket.IO).
 *
 * Extra hosts/origins can be allowed with ALLOWED_HOSTS / FRONTEND_URL.
 */

const LOOPBACK = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);

function list(value) {
  return String(value || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
}

function hostnameOf(hostHeader) {
  if (!hostHeader) return '';
  const h = String(hostHeader).toLowerCase();
  if (h.startsWith('[')) return h.slice(0, h.indexOf(']') + 1); // [::1]:3001
  return h.split(':')[0];
}

function isAllowedHost(hostHeader) {
  const name = hostnameOf(hostHeader);
  if (!name) return false;
  return LOOPBACK.has(name) || name.endsWith('.localhost') || list(process.env.ALLOWED_HOSTS).includes(name);
}

function isAllowedOrigin(origin) {
  // Non-browser clients (curl, scripts on this machine) send no Origin
  if (origin === undefined || origin === null || origin === '') return true;
  if (origin === 'null') return false; // sandboxed iframes, file:// pages
  let url;
  try {
    url = new URL(origin);
  } catch {
    return false;
  }
  if (!['http:', 'https:'].includes(url.protocol)) return false;
  const name = url.hostname.toLowerCase();
  if (LOOPBACK.has(name) || LOOPBACK.has(`[${name}]`) || name.endsWith('.localhost')) return true;
  return list(process.env.FRONTEND_URL).some((allowed) => {
    try {
      return new URL(allowed).origin === url.origin;
    } catch {
      return false;
    }
  });
}

/** Express middleware */
function localOnly(req, res, next) {
  if (!isAllowedHost(req.headers.host)) {
    return res.status(403).json({ error: 'forbidden', message: 'Host not allowed' });
  }
  if (!isAllowedOrigin(req.headers.origin)) {
    return res.status(403).json({ error: 'forbidden', message: 'Cross-origin request blocked' });
  }
  // The UI must not be embedded in other sites (clickjacking)
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Content-Security-Policy', "frame-ancestors 'none'");
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  next();
}

/** Socket.IO allowRequest hook */
function allowSocketRequest(req, callback) {
  callback(null, isAllowedHost(req.headers.host) && isAllowedOrigin(req.headers.origin));
}

/** CORS origin callback (only allowed origins get CORS headers) */
function corsOrigin(origin, callback) {
  callback(null, isAllowedOrigin(origin));
}

module.exports = { isAllowedHost, isAllowedOrigin, localOnly, allowSocketRequest, corsOrigin };
