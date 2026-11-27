import Link from 'next/link';
import { createClient } from '@/lib/supabase/server';
import { getSellerContext } from '@/lib/seller';
import { operarServicoAction } from '../actions';
import { ConfirmButton } from '@/components/forms';
import { Alert } from '@/components/ui';
import { formatBRL } from '@/lib/br';

const ST: Record<string, string> = { draft: 'Rascunho', active: 'Ativo', paused: 'Pausado', archived: 'Arquivado' };
const AP: Record<string, string> = { draft: '—', pending: 'Em análise', approved: 'Aprovado', rejected: 'Rejeitado' };
export default async function Servicos({ searchParams }: { searchParams: Promise<{ org?: string; erro?: string }> }) {
  const sp = await searchParams; const ctx = await getSellerContext(sp.org);
  const supabase = await createClient();
  const { data } = await supabase.from('service_listings').select('id, title, price_cents, price_unit, status, approval, rejection_reason').eq('organization_id', ctx.org.id).is('deleted_at', null).order('created_at', { ascending: false });
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between"><h1 className="text-2xl font-bold">Serviços</h1><Link className="btn-primary" href={`/vendedor/servicos/novo?org=${ctx.org.id}`}>Novo serviço</Link></div>
      {sp.erro && <Alert>{sp.erro}</Alert>}
      {(data ?? []).length === 0 ? <div className="card text-sm">Nenhum serviço cadastrado.</div> : (
        <ul className="space-y-2">{(data ?? []).map((s) => {
          const h = (op: string) => <><input type="hidden" name="orgId" value={ctx.org.id} /><input type="hidden" name="id" value={s.id} /><input type="hidden" name="op" value={op} /></>;
          return (<li key={s.id} className="card flex flex-wrap items-center justify-between gap-2">
            <div><Link className="font-medium text-verde-500 underline" href={`/vendedor/servicos/${s.id}?org=${ctx.org.id}`}>{s.title}</Link>
              <p className="text-xs text-marinho/60">{s.price_cents != null ? `${formatBRL(s.price_cents)}${s.price_unit ? ' / ' + s.price_unit : ''}` : 'Sob orçamento'} · {ST[s.status]} · Revisão: {AP[s.approval]}</p>
              {s.rejection_reason && <p className="text-xs text-red-700">{s.rejection_reason}</p>}</div>
            <div className="flex gap-1">{s.status === 'active' ? <form action={operarServicoAction}>{h('pause')}<button className="btn-outline text-xs">Pausar</button></form> : <form action={operarServicoAction}>{h('publish')}<button className="btn-outline text-xs">Publicar</button></form>}
              <form action={operarServicoAction}>{h('delete')}<ConfirmButton message="Excluir este serviço?">Excluir</ConfirmButton></form></div></li>);
        })}</ul>)}
    </div>);
}
