import Link from 'next/link';
import { createClient } from '@/lib/supabase/server';
import { requireAdmin } from '@/lib/admin';
import { KIND, TSTATUS } from '@/components/TicketThread';
import { formatDateTime } from '@/lib/br';
export default async function Suporte({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  await requireAdmin('suporte'); const sp = await searchParams;
  let q = (await createClient()).from('support_tickets').select('id, number, kind, status, subject, created_at, organizations(trade_name)').order('created_at', { ascending: false }).limit(100);
  if (sp.status && TSTATUS[sp.status]) q = q.eq('status', sp.status);
  const { data } = await q;
  return (<div className="space-y-4"><h1 className="text-2xl font-bold">Suporte, disputas e devoluções</h1>
    <nav className="flex flex-wrap gap-2 text-sm"><Link className="btn-outline" href="/admin/suporte">Todos</Link>{Object.entries(TSTATUS).map(([k, l]) => <Link key={k} className="btn-outline" href={`/admin/suporte?status=${k}`}>{l}</Link>)}</nav>
    {(data ?? []).length === 0 ? <div className="card text-sm">Nenhum chamado.</div> : <ul className="space-y-2">{((data ?? []) as any[]).map((t) => <li key={t.id} className="card flex flex-wrap justify-between gap-2 text-sm"><Link className="text-verde-500 underline" href={`/admin/suporte/${t.id}`}>#{t.number} · {t.subject}</Link><span>{KIND[t.kind]} · {TSTATUS[t.status]} · {t.organizations?.trade_name ?? 'sem pedido'} · {formatDateTime(t.created_at)}</span></li>)}</ul>}</div>);
}
