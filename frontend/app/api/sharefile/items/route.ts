import { ACCOUNT_FOLDER, tokenRowFor } from '@/lib/sharefile-accounts';
import { requireApiKey } from '@/lib/sharefile-api-key';
import { listFolder } from '@/lib/sharefile-api';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const NO_STORE = { 'Cache-Control': 'no-store' };

// GET /api/sharefile/items?account=laura   (header: X-Api-Key)
export async function GET(req: Request) {
  const denied = requireApiKey(req);
  if (denied) return denied;

  const account = new URL(req.url).searchParams.get('account') ?? '';
  const folderId = ACCOUNT_FOLDER[account];
  const row = tokenRowFor(account);
  if (!account || !folderId || row === null) {
    return Response.json({ error: 'Unknown account' }, { status: 400, headers: NO_STORE });
  }

  try {
    const items = await listFolder(row, folderId);
    return Response.json({ account, folderId, count: items.length, items }, { headers: NO_STORE });
  } catch (err) {
    console.error('sharefile items list error:', (err as Error).message);
    return Response.json({ error: 'ShareFile request failed' }, { status: 502, headers: NO_STORE });
  }
}
