import { NextResponse, type NextRequest } from 'next/server';
import { timingSafeEqual } from 'node:crypto';
import { createAdminClient } from '@/lib/supabase/admin';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// Executado pelo Vercel Cron (vercel.json). Autenticado por CRON_SECRET (Authorization: Bearer ...).
export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  const got = req.headers.get('authorization') ?? '';
  const want = `Bearer ${secret ?? ''}`;
  const ok = !!secret && got.length === want.length && timingSafeEqual(Buffer.from(got), Buffer.from(want));
  if (!ok) return NextResponse.json({ ok: false }, { status: 401 });
  const db = createAdminClient();
  const [a, b, c] = await Promise.all([db.rpc('release_expired_reservations'), db.rpc('expire_quotes'), db.rpc('process_subscriptions')]);
  return NextResponse.json({ ok: !a.error && !b.error && !c.error, reservationsReleased: a.data ?? 0, quotesExpired: b.data ?? 0, subscriptions: c.data ?? null, errors: [a.error?.message, b.error?.message, c.error?.message].filter(Boolean) });
}
