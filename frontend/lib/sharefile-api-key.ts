import { createHash, timingSafeEqual } from 'crypto';

const HEADER = 'x-api-key';

function digest(s: string): Buffer {
  return createHash('sha256').update(s).digest();
}

/** Returns an error Response when the request is not authorized, otherwise null. Fails closed. */
export function requireApiKey(req: Request): Response | null {
  const secret = process.env.SHAREFILE_API_SECRET;
  if (!secret) {
    return Response.json({ error: 'API not configured' }, { status: 503, headers: { 'Cache-Control': 'no-store' } });
  }
  const provided = req.headers.get(HEADER) ?? '';
  const ok = timingSafeEqual(digest(provided), digest(secret));
  if (!ok) {
    return Response.json({ error: 'Unauthorized' }, { status: 401, headers: { 'Cache-Control': 'no-store' } });
  }
  return null;
}
