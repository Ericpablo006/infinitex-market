import Link from 'next/link';
import { createClient } from '@/lib/supabase/server';
import { getSellerContext } from '@/lib/seller';
import { KIND, TSTATUS } from '@/components/TicketThread';
import { formatDateTime } from '@/lib/br';
export default async function Suporte({ searchParams }: { searchParams: Promise<{ org?: string }> }) {
  const ctx = await getSellerContext((await searchParams).org);
  const { data } = await (await createClient()).from('support_tickets').select('id, number, kind, status, subject, created_at').eq('organization_id', ctx.org.id).order('created_at', { ascending: false });
  return (<div className="space-y-4"><h1 className="text-2xl font-bold">Chamados, disputas e devoluções</h1><p className="text-sm text-marinho/70">Repasses de pedidos com disputa, devolução ou reembolso em aberto ficam retidos até a resolução.</p>
    {(data ?? []).length === 0 ? <div className="card text-sm">Nenhum chamado envolvendo sua empresa.</div> : <ul className="space-y-2">{(data ?? []).map((t) => <li key={t.id} className="card flex flex-wrap justify-between gap-2 text-sm"><Link className="text-verde-500 underline" href={`/vendedor/suporte/${t.id}?org=${ctx.org.id}`}>#{t.number} · {t.subject}</Link><span>{KIND[t.kind]} · {TSTATUS[t.status]} · {formatDateTime(t.created_at)}</span></li>)}</ul>}</div>);
}
