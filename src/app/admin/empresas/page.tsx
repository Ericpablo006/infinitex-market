import { createClient } from '@/lib/supabase/server';
import { requireAdmin } from '@/lib/admin';
import { empresaStatusAction } from '../actions';
import { formatDate } from '@/lib/br';
import { Alert } from '@/components/ui';

const ST: Record<string, string> = { pending: 'Em análise', active: 'Ativa', suspended: 'Suspensa', rejected: 'Recusada' };
export default async function Empresas({ searchParams }: { searchParams: Promise<{ q?: string; status?: string; erro?: string }> }) {
  await requireAdmin('empresas'); const sp = await searchParams;
  let q = (await createClient()).from('organizations').select('id, trade_name, legal_name, cnpj, cpf, status, kind, created_at').is('deleted_at', null).order('created_at', { ascending: false }).limit(200);
  if (sp.status && ST[sp.status]) q = q.eq('status', sp.status);
  if (sp.q) q = q.or(`trade_name.ilike.%${sp.q.replace(/[%,()*]/g, ' ')}%,legal_name.ilike.%${sp.q.replace(/[%,()*]/g, ' ')}%`);
  const { data } = await q;
  return (
    <div className="space-y-4"><h1 className="text-2xl font-bold">Empresas</h1>{sp.erro && <Alert>{sp.erro}</Alert>}
      <form className="flex flex-wrap gap-2" role="search"><input name="q" defaultValue={sp.q} placeholder="Nome" className="input max-w-xs" aria-label="Buscar" /><select name="status" defaultValue={sp.status ?? ''} className="input max-w-[180px]" aria-label="Status"><option value="">Todos</option>{Object.entries(ST).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select><button className="btn-outline">Filtrar</button></form>
      <div className="space-y-2">{(data ?? []).map((o) => (
        <section key={o.id} className="card text-sm"><div className="flex flex-wrap justify-between gap-2"><span><strong>{o.trade_name}</strong> — {o.legal_name} · {o.cnpj ?? o.cpf} · {formatDate(o.created_at)}</span><strong>{ST[o.status]}</strong></div>
          <form action={empresaStatusAction} className="mt-2 flex flex-wrap items-center gap-2"><input type="hidden" name="id" value={o.id} /><input name="reason" placeholder="Motivo (obrigatório p/ suspender/recusar)" className="input max-w-xs" aria-label="Motivo" />
            {o.status !== 'active' && <button name="status" value="active" className="btn-primary text-xs">Ativar</button>}{o.status !== 'suspended' && <button name="status" value="suspended" className="btn-outline text-xs">Suspender</button>}{o.status === 'pending' && <button name="status" value="rejected" className="btn-outline text-xs">Recusar</button>}</form></section>))}</div></div>);
}
