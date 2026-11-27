import { createClient } from '@/lib/supabase/server';
import { formatBRL, formatDateTime } from '@/lib/br';
import { statusLabel } from '@/components/QuoteThread';
import Link from 'next/link';

export const metadata = { title: 'Comparar propostas', robots: { index: false } };
export default async function Comparar({ searchParams }: { searchParams: Promise<{ ids?: string | string[] }> }) {
  const sp = await searchParams;
  const ids = [sp.ids ?? []].flat().filter((i) => /^[0-9a-f-]{36}$/i.test(i)).slice(0, 6);
  if (ids.length < 2) return <div className="card text-sm">Selecione ao menos 2 orçamentos na <Link href="/conta/orcamentos" className="text-verde-500 underline">lista</Link> para comparar.</div>;
  const supabase = await createClient();
  const { data } = await supabase.from('quotes').select('id, number, status, products(name), organizations!quotes_seller_org_id_fkey(trade_name), quote_proposals(total_cents, payment_terms, delivery_terms, availability, valid_until, status, version, author_side)').in('id', ids);
  const rows = ((data ?? []) as any[]).map((q) => {
    const p = [...q.quote_proposals].filter((x: any) => x.status !== 'expired' || true).sort((a: any, b: any) => b.version - a.version)[0];
    return { q, p };
  });
  const best = Math.min(...rows.filter((r) => r.p && !['rejected', 'cancelled', 'expired'].includes(r.q.status)).map((r) => r.p.total_cents));
  return (
    <div className="space-y-3"><h1 className="text-2xl font-bold">Comparar propostas</h1>
      <div className="overflow-x-auto"><table className="w-full min-w-[640px] text-left text-sm"><thead><tr className="text-xs uppercase text-marinho/60"><th className="py-2">Vendedor</th><th>Valor</th><th>Pagamento</th><th>Entrega</th><th>Disponibilidade</th><th>Validade</th><th>Status</th></tr></thead>
        <tbody>{rows.map(({ q, p }) => (
          <tr key={q.id} className="border-t border-prata/50 align-top"><td className="py-2"><Link className="text-verde-500 underline" href={`/conta/orcamentos/${q.id}`}>{q.organizations?.trade_name}</Link><span className="block text-xs text-marinho/60">#{q.number} {q.products?.name}</span></td>
            {p ? <><td className={`font-semibold ${p.total_cents === best ? 'text-verde' : ''}`}>{formatBRL(p.total_cents)}{p.total_cents === best && ' ★'}</td><td>{p.payment_terms ?? '—'}</td><td>{p.delivery_terms ?? '—'}</td><td>{p.availability ?? '—'}</td><td>{formatDateTime(p.valid_until)}</td></> : <td colSpan={5} className="text-marinho/60">Sem proposta ainda</td>}
            <td>{statusLabel(q.status)}</td></tr>))}</tbody></table></div>
      <p className="text-xs text-marinho/60">★ menor valor entre propostas ativas. Compare também prazo, condições e reputação antes de decidir.</p></div>);
}
