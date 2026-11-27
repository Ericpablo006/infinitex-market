import { createClient } from '@/lib/supabase/server';
import { requireAdmin } from '@/lib/admin';
import { StatefulForm, FField, ConfirmButton } from '@/components/forms';
import { regraComissaoAction, reembolsoAction, repasseAction } from '../actions';
import { canAdmin } from '@/lib/rbac';
import { formatBRL, formatDate, formatDateTime } from '@/lib/br';
import { Alert } from '@/components/ui';

const PS: Record<string, string> = { pending: 'Pendente', paid: 'Pago', failed: 'Falhou', cancelled: 'Cancelado', refunded: 'Reembolsado', expired: 'Expirado' };
const POS: Record<string, string> = { scheduled: 'Agendado', processing: 'Processando', paid: 'Pago', failed: 'Falhou', cancelled: 'Cancelado' };
export default async function Financeiro({ searchParams }: { searchParams: Promise<{ erro?: string }> }) {
  const { roles } = await requireAdmin('financeiro'); const sp = await searchParams;
  const canAct = roles.some((r) => ['superadmin', 'administrador', 'financeiro'].includes(r));
  const supabase = await createClient();
  const [{ data: pays }, { data: payouts }, { data: rules }, { data: cats }, { data: events }] = await Promise.all([
    supabase.from('payments').select('id, method, status, amount_cents, is_sandbox, provider, created_at, orders(number)').order('created_at', { ascending: false }).limit(50),
    supabase.from('payouts').select('id, amount_cents, status, release_at, seller_order_id, failure_reason, organizations(trade_name)').order('release_at').limit(100),
    supabase.from('commission_rules').select('*, categories(name), organizations(trade_name)').order('created_at', { ascending: false }).limit(30),
    supabase.from('categories').select('id, name').is('parent_id', null).order('name'),
    supabase.from('payment_events').select('id, event_type, process_error, processed_at, received_at').order('received_at', { ascending: false }).limit(15),
  ]);
  const { data: tickets } = await supabase.from('support_tickets').select('seller_order_id').in('kind', ['dispute', 'return', 'refund']).not('status', 'in', '(resolved,closed)');
  const held = new Set((tickets ?? []).map((t) => t.seller_order_id));
  const failedEvents = (events ?? []).filter((e) => e.process_error);
  return (
    <div className="space-y-6"><h1 className="text-2xl font-bold">Financeiro</h1>{sp.erro && <Alert>{sp.erro}</Alert>}
      {!canAct && <Alert kind="info">Seu papel tem acesso somente leitura ao financeiro.</Alert>}
      {failedEvents.length > 0 && <Alert>{failedEvents.length} evento(s) de webhook com erro de processamento — verifique a conciliação abaixo.</Alert>}

      <section><h2 className="mb-2 font-semibold">Repasses</h2>
        {(payouts ?? []).length === 0 ? <div className="card text-sm">Nenhum repasse.</div> : <ul className="space-y-2">{((payouts ?? []) as any[]).map((p) => {
          const due = new Date(p.release_at) <= new Date(); const blocked = held.has(p.seller_order_id);
          return (<li key={p.id} className="card text-sm"><div className="flex flex-wrap justify-between gap-2"><span><strong>{p.organizations?.trade_name}</strong> · {formatBRL(p.amount_cents)} · libera em {formatDate(p.release_at)}</span><span>{POS[p.status]}{blocked && ' · RETIDO (disputa em aberto)'}{p.failure_reason ? ` — ${p.failure_reason}` : ''}</span></div>
            {canAct && ['scheduled', 'processing', 'failed'].includes(p.status) && (
              <form action={repasseAction} className="mt-2 flex flex-wrap items-center gap-2"><input type="hidden" name="id" value={p.id} /><input name="reason" className="input max-w-xs" placeholder="Referência da transferência / motivo" aria-label="Referência ou motivo" />
                {p.status !== 'failed' && due && !blocked && <button name="op" value="pay" className="btn-primary text-xs">Registrar repasse pago</button>}{p.status !== 'failed' && <button name="op" value="failed" className="btn-outline text-xs">Marcar falha</button>}{p.status === 'failed' && <button name="op" value="scheduled" className="btn-outline text-xs">Reagendar</button>}<button name="op" value="cancelled" className="btn-outline text-xs">Cancelar</button></form>)}</li>);
        })}</ul>}
        <p className="mt-1 text-xs text-marinho/60">“Registrar repasse pago” apenas lança o pagamento no razão após a transferência feita fora do sistema. A transferência automática depende do provedor de pagamentos (não integrado).</p></section>

      <section><h2 className="mb-2 font-semibold">Pagamentos</h2>
        <ul className="space-y-2">{((pays ?? []) as any[]).map((p) => <li key={p.id} className="card text-sm"><div className="flex flex-wrap justify-between gap-2"><span>Pedido #{p.orders?.number} · {p.method} · {formatBRL(p.amount_cents)} · {p.provider}{p.is_sandbox ? ' (TESTE)' : ''} · {formatDateTime(p.created_at)}</span><strong>{PS[p.status]}</strong></div>
          {canAct && p.status === 'paid' && <form action={reembolsoAction} className="mt-2 flex flex-wrap items-center gap-2"><input type="hidden" name="id" value={p.id} /><input name="reason" required minLength={5} className="input max-w-xs" placeholder="Motivo do reembolso integral" aria-label="Motivo" /><ConfirmButton message="Reembolsar INTEGRALMENTE este pagamento? Estorna comissões, cancela repasses e devolve estoque.">Reembolsar</ConfirmButton></form>}</li>)}</ul>
        <p className="mt-1 text-xs text-marinho/60">O reembolso aqui ajusta o razão e o pedido. A devolução do dinheiro ao comprador no provedor real ainda não é automática.</p></section>

      <section><h2 className="mb-2 font-semibold">Conciliação: eventos de webhook</h2>
        {(events ?? []).length === 0 ? <div className="card text-sm">Nenhum evento.</div> : <ul className="text-sm">{(events ?? []).map((e) => <li key={e.id}>{formatDateTime(e.received_at)} — {e.event_type}: {e.process_error ? <strong className="text-red-700">erro: {e.process_error}</strong> : e.processed_at ? 'processado' : 'recebido'}</li>)}</ul>}</section>

      <section><h2 className="mb-2 font-semibold">Regras de comissão (versionadas)</h2>
        <ul className="mb-3 space-y-1 text-sm">{((rules ?? []) as any[]).map((r) => <li key={r.id} className={r.superseded_at ? 'text-marinho/50' : ''}>{r.scope === 'global' ? 'Global' : r.scope === 'category' ? `Categoria ${r.categories?.name}` : `Empresa ${r.organizations?.trade_name}`}: <strong>{(r.rate_bps / 100).toFixed(2)}%</strong> · repasse em {r.payout_delay_days} dias · vigente desde {formatDate(r.valid_from)}{r.superseded_at ? ` até ${formatDate(r.superseded_at)}` : ' (ATUAL)'}</li>)}</ul>
        {canAct && <div className="card"><h3 className="mb-2 font-medium">Nova versão</h3><StatefulForm action={regraComissaoAction} submit="Criar nova versão">
          <div className="grid gap-3 sm:grid-cols-4"><FField as="select" label="Escopo" name="scope"><option value="global">Global</option><option value="category">Por categoria</option><option value="organization">Por empresa (ID)</option></FField><FField label="Comissão (%)" name="pct" required inputMode="decimal" /><FField label="Prazo de repasse (dias)" name="delay" required defaultValue="14" /><FField label="Categoria (ou ID da empresa)" name="target" list="catlist" /></div>
          <datalist id="catlist">{(cats ?? []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</datalist><FField label="Observação" name="note" /></StatefulForm><p className="mt-2 text-xs text-marinho/60">Para “por categoria”, informe o ID da categoria (lista acima). Pedidos já criados mantêm a comissão contratada.</p></div>}</section></div>);
}
