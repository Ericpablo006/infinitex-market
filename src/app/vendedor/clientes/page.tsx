import { createClient } from '@/lib/supabase/server';
import { getSellerContext } from '@/lib/seller';
import { formatDate } from '@/lib/br';

export default async function Clientes({ searchParams }: { searchParams: Promise<{ org?: string }> }) {
  const ctx = await getSellerContext((await searchParams).org);
  const { data } = await (await createClient()).from('quotes').select('buyer_id, buyer_name, status, created_at').eq('seller_org_id', ctx.org.id).order('created_at', { ascending: false }).limit(1000);
  const map = new Map<string, { name: string; total: number; accepted: number; last: string }>();
  for (const q of data ?? []) { const c = map.get(q.buyer_id) ?? { name: q.buyer_name ?? '—', total: 0, accepted: 0, last: q.created_at }; c.total++; if (q.status === 'accepted') c.accepted++; map.set(q.buyer_id, c); }
  const rows = [...map.values()];
  return (
    <div className="space-y-4"><h1 className="text-2xl font-bold">Clientes</h1><p className="text-sm text-marinho/70">Compradores que solicitaram orçamento à sua empresa. Dados de compras entram aqui na Etapa 4.</p>
      {rows.length === 0 ? <div className="card text-sm">Nenhum cliente ainda.</div> : (
        <table className="w-full text-left text-sm"><thead className="text-xs uppercase text-marinho/60"><tr><th className="py-2">Cliente</th><th>Orçamentos</th><th>Aceitos</th><th>Último contato</th></tr></thead>
          <tbody>{rows.map((c, i) => <tr key={i} className="border-t border-prata/50"><td className="py-2">{c.name}</td><td>{c.total}</td><td>{c.accepted}</td><td>{formatDate(c.last)}</td></tr>)}</tbody></table>)}
    </div>);
}
