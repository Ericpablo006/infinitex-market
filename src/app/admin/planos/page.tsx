import { createClient } from '@/lib/supabase/server';
import { requireAdmin } from '@/lib/admin';
import { planoAction } from '../actions';
import { formatBRL, formatDate } from '@/lib/br';
import { Alert } from '@/components/ui';
export default async function Planos({ searchParams }: { searchParams: Promise<{ erro?: string }> }) {
  await requireAdmin('empresas'); const sp = await searchParams; const supabase = await createClient();
  const [{ data: plans }, { data: subs }] = await Promise.all([
    supabase.from('plans').select('*').order('sort_order'),
    supabase.from('subscriptions').select('plan_code, status, price_cents_snapshot, current_period_end, cancel_at_period_end, organizations(trade_name)').in('status', ['active', 'past_due']).order('current_period_end').limit(200),
  ]);
  return (<div className="space-y-5"><h1 className="text-2xl font-bold">Planos e assinaturas</h1>{sp.erro && <Alert>{sp.erro}</Alert>}
    <p className="text-xs text-marinho/60">Alterações de preço e limite valem para NOVAS contratações; assinaturas vigentes mantêm as condições contratadas até o fim do período.</p>
    <ul className="grid gap-3 md:grid-cols-3">{(plans ?? []).map((p) => <li key={p.code} className="card"><h2 className="font-semibold">{p.name} <span className="text-xs text-marinho/60">({p.code})</span></h2>
      <form action={planoAction} className="mt-2 space-y-2 text-sm"><input type="hidden" name="code" value={p.code} /><label className="label" htmlFor={`pr${p.code}`}>Preço mensal (R$)</label><input id={`pr${p.code}`} name="price" defaultValue={(p.price_cents / 100).toFixed(2).replace('.', ',')} className="input" />
        <label className="label" htmlFor={`l${p.code}`}>Anúncios ativos</label><input id={`l${p.code}`} name="limit" defaultValue={p.max_active_listings} className="input" /><label className="flex gap-2"><input type="checkbox" name="active" defaultChecked={p.active} /> Disponível para contratação</label><button className="btn-primary w-full">Salvar</button></form></li>)}</ul>
    <section><h2 className="mb-2 font-semibold">Assinaturas ativas ({(subs ?? []).length})</h2><ul className="space-y-1 text-sm">{((subs ?? []) as any[]).map((s, i) => <li key={i}>{s.organizations?.trade_name} — {s.plan_code} · {formatBRL(s.price_cents_snapshot)} · {s.price_cents_snapshot > 0 ? `até ${formatDate(s.current_period_end)}` : 'sem vencimento'}{s.status === 'past_due' ? ' · INADIMPLENTE' : ''}{s.cancel_at_period_end ? ' · cancelamento agendado' : ''}</li>)}</ul></section></div>);
}
