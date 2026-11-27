import { createClient } from '@/lib/supabase/server';
import { getSellerContext } from '@/lib/seller';
import { StatefulForm, FField } from '@/components/forms';
import { operarEntregaAction, salvarEntregaAction } from '../actions';
import { formatBRL } from '@/lib/br';

const M: Record<string, string> = { shipping: 'Envio', pickup: 'Retirada', arranged: 'A combinar' };
export default async function Entrega({ searchParams }: { searchParams: Promise<{ org?: string }> }) {
  const ctx = await getSellerContext((await searchParams).org);
  const { data } = await (await createClient()).from('shipping_options').select('*').eq('store_id', ctx.store.id).order('created_at');
  return (
    <div className="space-y-6"><h1 className="text-2xl font-bold">Entrega e retirada</h1>
      <p className="text-sm text-marinho/70">O INFINITEX MARKET só oferece ao comprador as opções que você cadastrar aqui — valores e prazos são seus. Sem nenhuma opção ativa, seus produtos não podem ser comprados no carrinho (o orçamento continua disponível).</p>
      <ul className="space-y-2">{(data ?? []).map((o) => (
        <li key={o.id} className="card flex items-center justify-between text-sm"><span><strong>{o.name}</strong> · {M[o.method]} · {formatBRL(o.price_cents)}{o.estimated_days != null ? ` · ${o.estimated_days} dia(s)` : ''}{o.service_states ? ` · ${o.service_states.join(', ')}` : ' · todo o Brasil'}{!o.active && ' · (inativa)'}</span>
          <form action={operarEntregaAction}><input type="hidden" name="orgId" value={ctx.org.id} /><input type="hidden" name="id" value={o.id} /><input type="hidden" name="op" value={o.active ? 'deactivate' : 'activate'} /><button className="btn-outline text-xs">{o.active ? 'Desativar' : 'Ativar'}</button></form></li>))}
        {(data ?? []).length === 0 && <li className="card text-sm">Nenhuma opção cadastrada.</li>}</ul>
      <section className="card"><h2 className="mb-3 font-semibold">Nova opção</h2>
        <StatefulForm action={salvarEntregaAction} hidden={{ orgId: ctx.org.id }} submit="Adicionar opção">
          <div className="grid gap-3 sm:grid-cols-2"><FField as="select" label="Modalidade" name="method"><option value="shipping">Envio / frete</option><option value="pickup">Retirada no local</option><option value="arranged">A combinar</option></FField><FField label="Nome (ex.: Transportadora própria)" name="name" required /></div>
          <div className="grid gap-3 sm:grid-cols-3"><FField label="Valor (R$)" name="price" inputMode="decimal" required defaultValue="0,00" /><FField label="Prazo (dias)" name="days" inputMode="numeric" /><FField label="UFs atendidas" name="states" hint="Ex.: MG, SP, GO — vazio = todo o Brasil" /></div></StatefulForm></section>
    </div>);
}
