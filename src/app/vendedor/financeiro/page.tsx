import { createClient } from '@/lib/supabase/server';
import { getSellerContext } from '@/lib/seller';
import { can } from '@/lib/rbac';
import { formatBRL, formatDate, formatDateTime } from '@/lib/br';
import { Alert } from '@/components/ui';

export const metadata = { title: 'Financeiro', robots: { index: false } };
const PS: Record<string, string> = { scheduled: 'Agendado', processing: 'Processando', paid: 'Pago', failed: 'Falhou', cancelled: 'Cancelado' };
const LK: Record<string, string> = { sale: 'Venda', commission: 'Comissão', refund: 'Estorno', payout: 'Repasse', adjustment: 'Ajuste', subscription_fee: 'Assinatura' };

export default async function Financeiro({ searchParams }: { searchParams: Promise<{ org?: string }> }) {
  const ctx = await getSellerContext((await searchParams).org);
  if (!can(ctx.role, 'finance.read')) return <Alert>Apenas administradores e gerentes acessam o financeiro.</Alert>;
  const supabase = await createClient();
  const [{ data: ledger }, { data: payouts }, { data: comms }] = await Promise.all([
    supabase.from('ledger_entries').select('id, kind, amount_cents, description, created_at').eq('organization_id', ctx.org.id).order('created_at', { ascending: false }).limit(200),
    supabase.from('payouts').select('id, amount_cents, status, release_at, paid_at, provider_payout_id, failure_reason, seller_order_id').eq('organization_id', ctx.org.id).order('release_at', { ascending: false }).limit(100),
    supabase.from('commissions').select('rate_bps, base_cents, amount_cents').eq('organization_id', ctx.org.id),
  ]);
  const balance = (ledger ?? []).reduce((a, e) => a + e.amount_cents, 0);
  const scheduled = (payouts ?? []).filter((p) => p.status === 'scheduled' || p.status === 'processing').reduce((a, p) => a + p.amount_cents, 0);
  const sales = (ledger ?? []).filter((e) => e.kind === 'sale').reduce((a, e) => a + e.amount_cents, 0);
  const fees = (comms ?? []).reduce((a, c) => a + c.amount_cents, 0);
  const cards: [string, string][] = [['Saldo a receber', formatBRL(balance)], ['Repasses agendados', formatBRL(scheduled)], ['Vendas (bruto)', formatBRL(sales)], ['Comissões pagas', formatBRL(fees)]];
  return (
    <div className="space-y-5"><h1 className="text-2xl font-bold">Financeiro</h1>
      <ul className="grid grid-cols-2 gap-3 lg:grid-cols-4">{cards.map(([l, v]) => <li key={l} className="card"><p className="text-sm text-marinho/60">{l}</p><p className="text-2xl font-extrabold text-verde">{v}</p></li>)}</ul>
      <p className="text-xs text-marinho/60">O saldo é a soma dos lançamentos do razão (somente leitura). Repasses são liberados após o prazo da regra de comissão vigente na data da venda e pagos pela equipe financeira da INFINITEX RURAL.</p>
      <section><h2 className="mb-2 font-semibold">Repasses</h2>{(payouts ?? []).length === 0 ? <div className="card text-sm">Nenhum repasse.</div> : <div className="overflow-x-auto"><table className="w-full min-w-[520px] text-left text-sm"><thead className="text-xs uppercase text-marinho/60"><tr><th className="py-2">Valor</th><th>Status</th><th>Liberação</th><th>Pago em</th><th>Referência</th></tr></thead><tbody>{(payouts ?? []).map((p) => <tr key={p.id} className="border-t border-prata/50"><td className="py-2">{formatBRL(p.amount_cents)}</td><td>{PS[p.status]}{p.failure_reason ? ` — ${p.failure_reason}` : ''}</td><td>{formatDate(p.release_at)}</td><td>{p.paid_at ? formatDateTime(p.paid_at) : '—'}</td><td>{p.provider_payout_id ?? '—'}</td></tr>)}</tbody></table></div>}</section>
      <section><h2 className="mb-2 font-semibold">Extrato</h2>{(ledger ?? []).length === 0 ? <div className="card text-sm">Sem lançamentos.</div> : <div className="overflow-x-auto"><table className="w-full min-w-[520px] text-left text-sm"><thead className="text-xs uppercase text-marinho/60"><tr><th className="py-2">Data</th><th>Tipo</th><th>Descrição</th><th className="text-right">Valor</th></tr></thead><tbody>{(ledger ?? []).map((e) => <tr key={e.id} className="border-t border-prata/50"><td className="py-2">{formatDateTime(e.created_at)}</td><td>{LK[e.kind]}</td><td>{e.description}</td><td className={`text-right font-medium ${e.amount_cents < 0 ? 'text-red-700' : ''}`}>{formatBRL(e.amount_cents)}</td></tr>)}</tbody></table></div>}</section></div>);
}
