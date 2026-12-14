import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { tokenRowFor } from '@/lib/sharefile-accounts';

function getSupabase() {
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);
}

export async function GET(req: Request) {
  const row = tokenRowFor(new URL(req.url).searchParams.get('account'));
  if (row === null) return NextResponse.json({ error: 'Unknown account' }, { status: 400 });

  const supabase = getSupabase();
  const { data } = await supabase
    .from('sharefile_tokens')
    .select('expires_at, subdomain')
    .eq('id', row)
    .single();

  if (!data) return NextResponse.json({ connected: false });

  return NextResponse.json({
    connected: true,
    expiresAt: data.expires_at,
    subdomain: data.subdomain,
  });
}
