import { createClient } from '@supabase/supabase-js';

type Tok = { accessToken: string; refreshToken: string; expiresAt: number; subdomain: string; apicp: string };

const REFRESH_BUFFER_MS = 30 * 60 * 1000;
const cache = new Map<number, Tok>();

function db() {
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);
}

async function loadRow(row: number): Promise<Tok | null> {
  const { data } = await db().from('sharefile_tokens').select('*').eq('id', row).single();
  if (!data) return null;
  return {
    accessToken: data.access_token as string,
    refreshToken: data.refresh_token as string,
    expiresAt: new Date(data.expires_at as string).getTime(),
    subdomain: (data.subdomain as string) ?? process.env.SHAREFILE_SUBDOMAIN ?? 'forus-all',
    apicp: (data.apicp as string) ?? 'sharefile.com',
  };
}

async function saveRow(row: number, t: Tok) {
  await db().from('sharefile_tokens').upsert({
    id: row,
    access_token: t.accessToken,
    refresh_token: t.refreshToken,
    expires_at: new Date(t.expiresAt).toISOString(),
    subdomain: t.subdomain,
    apicp: t.apicp,
  });
}

async function refresh(row: number, cur: Tok): Promise<Tok> {
  const clientId = process.env.SHAREFILE_CLIENT_ID;
  const clientSecret = process.env.SHAREFILE_CLIENT_SECRET;
  if (!clientId || !clientSecret) throw new Error('ShareFile credentials not configured');
  const res = await fetch(`https://${cur.subdomain}.${cur.apicp}/oauth/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: cur.refreshToken,
      client_id: clientId,
      client_secret: clientSecret,
    }),
  });
  if (!res.ok) throw new Error(`ShareFile refresh failed: ${res.status}`);
  const json = (await res.json()) as Record<string, unknown>;
  const next: Tok = {
    accessToken: json.access_token as string,
    refreshToken: (json.refresh_token as string) ?? cur.refreshToken,
    expiresAt: Date.now() + Number(json.expires_in ?? 28800) * 1000,
    subdomain: cur.subdomain,
    apicp: cur.apicp,
  };
  await saveRow(row, next);
  return next;
}

async function getToken(row: number, force = false): Promise<Tok> {
  let t = cache.get(row) ?? null;
  if (!t || force) t = await loadRow(row);
  if (!t) throw new Error('ShareFile not connected for this account');
  if (force || t.expiresAt - Date.now() < REFRESH_BUFFER_MS) t = await refresh(row, t);
  cache.set(row, t);
  return t;
}

/** Authenticated call to the ShareFile REST API with one retry after a forced token refresh on 401. */
async function sf(row: number, path: string): Promise<Response> {
  let t = await getToken(row);
  const call = (tok: Tok) =>
    fetch(`https://${tok.subdomain}.sf-api.com/sf/v3/${path}`, {
      headers: { Authorization: `Bearer ${tok.accessToken}`, Accept: 'application/json' },
      cache: 'no-store',
    });
  let res = await call(t);
  if (res.status === 401) {
    t = await getToken(row, true);
    res = await call(t);
  }
  return res;
}

export const ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

export type ItemSummary = {
  id: string;
  name: string;
  type: 'file' | 'folder' | 'other';
  sizeBytes: number | null;
  createdAt: string | null;
  creatorEmail: string | null;
};

type RawItem = {
  Id?: string;
  Name?: string;
  FileSizeBytes?: number;
  CreationDate?: string;
  Creator?: { Email?: string } | null;
  'odata.type'?: string;
};

function toSummary(r: RawItem): ItemSummary {
  const t = (r['odata.type'] ?? '').toLowerCase();
  return {
    id: r.Id ?? '',
    name: r.Name ?? '',
    type: t.endsWith('.file') ? 'file' : t.endsWith('.folder') ? 'folder' : 'other',
    sizeBytes: typeof r.FileSizeBytes === 'number' ? r.FileSizeBytes : null,
    createdAt: r.CreationDate ?? null,
    creatorEmail: r.Creator?.Email ?? null,
  };
}

export async function listFolder(row: number, folderId: string): Promise<ItemSummary[]> {
  const PAGE = 100;
  const MAX = 2000;
  const out: ItemSummary[] = [];
  for (let skip = 0; skip < MAX; skip += PAGE) {
    const res = await sf(row, `Items(${folderId})/Children?$expand=Creator&$top=${PAGE}&$skip=${skip}`);
    if (!res.ok) throw new Error(`ShareFile list failed: ${res.status}`);
    const json = (await res.json()) as { value?: RawItem[] };
    const page = json.value ?? [];
    out.push(...page.map(toSummary));
    if (page.length < PAGE) break;
  }
  return out;
}

/** Item metadata only if the item sits directly inside `folderId`; otherwise null. Fails closed. */
export async function getItemInFolder(row: number, id: string, folderId: string): Promise<ItemSummary | null> {
  const [itemRes, parentRes] = await Promise.all([
    sf(row, `Items(${id})?$expand=Creator`),
    sf(row, `Items(${id})/Parent`),
  ]);
  if (!itemRes.ok || !parentRes.ok) return null;
  const item = (await itemRes.json()) as RawItem;
  const parent = (await parentRes.json()) as RawItem;
  if ((parent.Id ?? '').toLowerCase() !== folderId.toLowerCase()) return null;
  return toSummary(item);
}

/** Opens the file content stream (the caller must already have verified the item is allowed). */
export async function openDownload(row: number, id: string): Promise<Response> {
  const res = await sf(row, `Items(${id})/Download?redirect=false`);
  if (!res.ok) throw new Error(`ShareFile download link failed: ${res.status}`);
  const { DownloadUrl } = (await res.json()) as { DownloadUrl?: string };
  if (!DownloadUrl) throw new Error('ShareFile returned no download URL');
  const url = new URL(DownloadUrl);
  if (url.protocol !== 'https:') throw new Error('Unexpected download URL');
  return fetch(url, { cache: 'no-store' });
}
