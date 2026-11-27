import { NextResponse, type NextRequest } from 'next/server';
import { timingSafeEqual } from 'node:crypto';
import { createAdminClient } from '@/lib/supabase/admin';
import { cancelProviderCharges } from '@/lib/payments/charges';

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
  const [a, b, c, d] = await Promise.all([db.rpc('release_expired_reservations'), db.rpc('expire_quotes'), db.rpc('process_subscriptions'), db.rpc('generate_weekly_summaries')]);
  const cancelled = await cancelProviderCharges().catch(() => -1);   // depois de expirar reservas: invalida cobranças no provedor
  return NextResponse.json({ providerChargesCancelled: cancelled, ok: !a.error && !b.error && !c.error && !d.error, reservationsReleased: a.data ?? 0, quotesExpired: b.data ?? 0, subscriptions: c.data ?? null, weeklySummaries: d.data ?? 0, errors: [a.error?.message, b.error?.message, c.error?.message, d.error?.message].filter(Boolean) });
}
