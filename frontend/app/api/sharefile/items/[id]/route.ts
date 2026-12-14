import { ACCOUNT_FOLDER, tokenRowFor } from '@/lib/sharefile-accounts';
import { requireApiKey } from '@/lib/sharefile-api-key';
import { getItemInFolder, ID_PATTERN, openDownload } from '@/lib/sharefile-api';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const NO_STORE = { 'Cache-Control': 'no-store' };

function safeFileName(name: string): string {
  return name.replace(/[\\/\r\n"]/g, '_').replace(/[^\x20-\x7E]/g, '_').slice(0, 200) || 'download';
}

// GET /api/sharefile/items/<id>?account=laura   (header: X-Api-Key)
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const denied = requireApiKey(req);
  if (denied) return denied;

  const { id } = await ctx.params;
  const account = new URL(req.url).searchParams.get('account') ?? '';
  const folderId = ACCOUNT_FOLDER[account];
  const row = tokenRowFor(account);
  if (!account || !folderId || row === null) {
    return Response.json({ error: 'Unknown account' }, { status: 400, headers: NO_STORE });
  }
  if (!ID_PATTERN.test(id)) {
    return Response.json({ error: 'Invalid id' }, { status: 400, headers: NO_STORE });
  }

  try {
    const item = await getItemInFolder(row, id, folderId);
    if (!item) return Response.json({ error: 'Not found' }, { status: 404, headers: NO_STORE });
    if (item.type !== 'file') {
      return Response.json({ error: 'Only files can be downloaded' }, { status: 400, headers: NO_STORE });
    }

    const upstream = await openDownload(row, id);
    if (!upstream.ok || !upstream.body) {
      return Response.json({ error: 'ShareFile request failed' }, { status: 502, headers: NO_STORE });
    }

    const headers = new Headers(NO_STORE);
    headers.set('Content-Type', upstream.headers.get('content-type') ?? 'application/octet-stream');
    const len = upstream.headers.get('content-length');
    if (len) headers.set('Content-Length', len);
    const fname = safeFileName(item.name);
    headers.set('Content-Disposition', `attachment; filename="${fname}"; filename*=UTF-8''${encodeURIComponent(item.name)}`);
    return new Response(upstream.body, { headers });
  } catch (err) {
    console.error('sharefile item download error:', (err as Error).message);
    return Response.json({ error: 'ShareFile request failed' }, { status: 502, headers: NO_STORE });
  }
}
