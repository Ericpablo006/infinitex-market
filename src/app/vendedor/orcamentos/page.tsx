import Link from 'next/link';
import { createClient } from '@/lib/supabase/server';
import { getSellerContext } from '@/lib/seller';
import { statusLabel } from '@/components/QuoteThread';
import { formatDateTime } from '@/lib/br';

const FILTERS = ['requested', 'in_analysis', 'proposal_sent', 'negotiating', 'accepted', 'rejected', 'expired', 'cancelled'];
export default async function Orcamentos({ searchParams }: { searchParams: Promise<{ org?: string; status?: string }> }) {
  const sp = await searchParams; const ctx = await getSellerContext(sp.org);
  const supabase = await createClient();
  let q = supabase.from('quotes').select('id, number, status, created_at, buyer_name, products(name), service_listings(title)').eq('seller_org_id', ctx.org.id).order('created_at', { ascending: false }).limit(200);
  if (sp.status && FILTERS.includes(sp.status)) q = q.eq('status', sp.status);
  const rows = ((await q).data ?? []) as any[];
  return (
    <div className="space-y-4"><h1 className="text-2xl font-bold">Orçamentos recebidos</h1>
      <nav className="flex flex-wrap gap-2 text-sm" aria-label="Filtrar por status"><Link href={`/vendedor/orcamentos?org=${ctx.org.id}`} className={`btn-outline ${!sp.status ? 'border-verde' : ''}`}>Todos</Link>
        {FILTERS.map((s) => <Link key={s} href={`/vendedor/orcamentos?org=${ctx.org.id}&status=${s}`} className={`btn-outline ${sp.status === s ? 'border-verde' : ''}`}>{statusLabel(s)}</Link>)}</nav>
      {rows.length === 0 ? <div className="card text-sm">Nenhum orçamento {sp.status ? 'neste status' : 'recebido ainda'}.</div> : (
        <ul className="space-y-2">{rows.map((r) => (
          <li key={r.id} className="card flex flex-wrap items-center justify-between gap-2 text-sm"><div><Link className="font-medium text-verde-500 underline" href={`/vendedor/orcamentos/${r.id}?org=${ctx.org.id}`}>#{r.number} · {r.products?.name ?? r.service_listings?.title ?? 'Solicitação geral'}</Link><p className="text-marinho/60">{r.buyer_name} · {formatDateTime(r.created_at)}</p></div><span className="font-medium">{statusLabel(r.status)}</span></li>))}</ul>)}
    </div>);
}
