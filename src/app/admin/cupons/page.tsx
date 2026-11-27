import { createClient } from '@/lib/supabase/server';
import { requireAdmin } from '@/lib/admin';
import { StatefulForm, FField } from '@/components/forms';
import { cupomAction, cupomToggleAction } from '../actions';
import { formatBRL, formatDate } from '@/lib/br';
export default async function Cupons() {
  await requireAdmin('empresas');
  const { data } = await (await createClient()).from('coupons').select('*, organizations(trade_name)').order('created_at', { ascending: false }).limit(100);
  return (<div className="space-y-5"><h1 className="text-2xl font-bold">Cupons e promoções</h1>
    <section className="card"><h2 className="mb-3 font-semibold">Novo cupom da plataforma</h2><StatefulForm action={cupomAction} submit="Criar cupom">
      <div className="grid gap-3 sm:grid-cols-3"><FField label="Código" name="code" required placeholder="AGRO10" /><FField as="select" label="Tipo" name="type"><option value="percent">Percentual (%)</option><option value="fixed">Valor fixo (R$)</option></FField><FField label="Valor" name="value" required /></div>
      <div className="grid gap-3 sm:grid-cols-3"><FField label="Pedido mínimo (R$)" name="min" /><FField label="Usos máximos" name="max" /><FField label="Válido até" name="until" type="date" /></div></StatefulForm><p className="mt-2 text-xs text-marinho/60">Cupons da plataforma são custeados pela plataforma: o vendedor recebe o valor integral e a diferença é lançada na conta da plataforma.</p></section>
    <ul className="space-y-2">{((data ?? []) as any[]).map((c) => <li key={c.id} className="card flex flex-wrap items-center justify-between gap-2 text-sm"><span><strong>{c.code}</strong> · {c.discount_type === 'percent' ? `${c.discount_value}%` : formatBRL(c.discount_value)} · {c.organization_id ? `loja ${c.organizations?.trade_name}` : 'plataforma'} · usos {c.uses}{c.max_uses ? `/${c.max_uses}` : ''}{c.valid_until ? ` · até ${formatDate(c.valid_until)}` : ''}{!c.active && ' · INATIVO'}</span>
      <form action={cupomToggleAction}><input type="hidden" name="id" value={c.id} /><input type="hidden" name="active" value={String(!c.active)} /><button className="btn-outline text-xs">{c.active ? 'Desativar' : 'Ativar'}</button></form></li>)}</ul></div>);
}
