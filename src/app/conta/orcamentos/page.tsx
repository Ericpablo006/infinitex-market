import Link from 'next/link';
import { createClient } from '@/lib/supabase/server';
import { statusLabel } from '@/components/QuoteThread';
import { formatDateTime } from '@/lib/br';

export const metadata = { title: 'Meus orçamentos', robots: { index: false } };
export default async function Orcamentos() {
  const supabase = await createClient();
  const { data } = await supabase.from('quotes').select('id, number, status, created_at, description, products(name), service_listings(title), organizations!quotes_seller_org_id_fkey(trade_name), quote_proposals(total_cents, status, version)').order('created_at', { ascending: false }).limit(100);
  const rows = (data ?? []) as any[];
  return (
    <div className="space-y-4"><h1 className="text-2xl font-bold">Meus orçamentos</h1>
      {rows.length === 0 ? <div className="card text-sm">Você ainda não solicitou orçamentos. Abra um produto ou serviço e use “Solicitar orçamento”.</div> : (
        <form action="/conta/orcamentos/comparar" className="space-y-3"><ul className="space-y-2">{rows.map((q) => (
          <li key={q.id} className="card flex items-start gap-3 text-sm"><input type="checkbox" name="ids" value={q.id} aria-label={`Selecionar orçamento ${q.number} para comparar`} className="mt-1" />
            <div className="min-w-0 flex-1"><Link className="font-medium text-verde-500 underline" href={`/conta/orcamentos/${q.id}`}>#{q.number} · {q.products?.name ?? q.service_listings?.title ?? 'Solicitação geral'}</Link>
              <p className="text-marinho/60">{q.organizations?.trade_name} · {formatDateTime(q.created_at)}</p></div><span className="font-medium">{statusLabel(q.status)}</span></li>))}</ul>
          <button className="btn-outline">Comparar propostas dos selecionados</button></form>)}
    </div>);
}
