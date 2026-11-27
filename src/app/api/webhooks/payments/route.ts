import { NextResponse, type NextRequest } from 'next/server';
import { processWebhook } from '@/lib/payments/webhook';
import { rateLimit } from '@/lib/ratelimit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
const MAX_BYTES = 100_000;

export async function POST(req: NextRequest) {
  const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? 'unknown';
  if (!rateLimit(`webhook:${ip}`, 120, 60_000).ok) return NextResponse.json({ ok: false, detail: 'rate_limited' }, { status: 429 });
  const raw = await req.text();                                   // corpo BRUTO: a assinatura é calculada sobre ele
  if (raw.length > MAX_BYTES) return NextResponse.json({ ok: false, detail: 'too_large' }, { status: 413 });
  const r = await processWebhook(raw, req.headers);
  return NextResponse.json(r.body, { status: r.status });
}
