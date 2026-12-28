// Hospital API security — scrypt password hashing + HMAC-signed session tokens.
// Zero dependencies (node:crypto only). Roles live INSIDE the signed token and
// every protected route re-verifies server-side; the client can never elevate.
import { createHmac, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

const SECRET =
  process.env.HOSPITAL_AUTH_SECRET || process.env.JWT_SECRET || 'dev-only-hospital-secret-change-me';
if (!process.env.HOSPITAL_AUTH_SECRET && !process.env.JWT_SECRET && process.env.NODE_ENV === 'production') {
  console.warn('[hospital-api] WARNING: HOSPITAL_AUTH_SECRET is not set in production — set a long random secret.');
}

export function hashPassword(password) {
  const salt = randomBytes(16).toString('hex');
  const hash = scryptSync(String(password), salt, 32).toString('hex');
  return `scrypt:${salt}:${hash}`;
}

export function verifyPassword(password, stored) {
  if (!stored || typeof stored !== 'string') return false;
  const [scheme, salt, hash] = stored.split(':');
  if (scheme !== 'scrypt' || !salt || !hash) return false;
  try {
    const candidate = scryptSync(String(password), salt, 32);
    const expected = Buffer.from(hash, 'hex');
    return candidate.length === expected.length && timingSafeEqual(candidate, expected);
  } catch {
    return false;
  }
}

const b64url = (buf) => Buffer.from(buf).toString('base64url');

export function signToken(payload, ttlSeconds = 60 * 60 * 12) {
  const body = { ...payload, iat: Math.floor(Date.now() / 1000), exp: Math.floor(Date.now() / 1000) + ttlSeconds };
  const head = b64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const data = b64url(JSON.stringify(body));
  const sig = createHmac('sha256', SECRET).update(`${head}.${data}`).digest('base64url');
  return `${head}.${data}.${sig}`;
}

export function verifyToken(token) {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [head, data, sig] = parts;
  try {
    const expected = createHmac('sha256', SECRET).update(`${head}.${data}`).digest('base64url');
    const a = Buffer.from(sig);
    const b = Buffer.from(expected);
    if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
    const payload = JSON.parse(Buffer.from(data, 'base64url').toString('utf8'));
    if (!payload.exp || payload.exp < Math.floor(Date.now() / 1000)) return null;
    return payload;
  } catch {
    return null;
  }
}

export function bearerToken(req) {
  const header = req?.headers?.authorization || req?.headers?.Authorization || '';
  const m = /^Bearer\s+(.+)$/i.exec(String(header));
  return m ? m[1].trim() : null;
}

/** Public user shape — never leaks password hashes. */
export function publicUser(u) {
  if (!u) return null;
  const { passwordHash, ...rest } = u;
  return rest;
}
