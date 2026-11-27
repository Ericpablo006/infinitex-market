import { createClient } from '@/lib/supabase/server';
import { requireAdmin } from '@/lib/admin';
import { statusLabel } from '@/components/QuoteThread';
import { formatDateTime } from '@/lib/br';
export default async function Orcamentos() {
  await requireAdmin('suporte');
  const { data } = await (await createClient()).from('quotes').select('id, number, status, buyer_name, created_at, organizations!quotes_seller_org_id_fkey(trade_name)').order('created_at', { ascending: false }).limit(100);
  return (<div className="space-y-4"><h1 className="text-2xl font-bold">Orçamentos</h1><p className="text-sm text-marinho/70">Visão de acompanhamento para suporte e mediação.</p>
    {(data ?? []).length === 0 ? <div className="card text-sm">Nenhum orçamento.</div> : <ul className="space-y-2">{((data ?? []) as any[]).map((q) => <li key={q.id} className="card flex flex-wrap justify-between gap-2 text-sm"><span>#{q.number} · {q.buyer_name} → {q.organizations?.trade_name}</span><span>{statusLabel(q.status)} · {formatDateTime(q.created_at)}</span></li>)}</ul>}</div>);
}
