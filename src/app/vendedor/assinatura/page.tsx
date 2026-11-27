import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { getSellerContext, dbMessage } from '@/lib/seller';
import { getProvider } from '@/lib/payments';
import { can } from '@/lib/rbac';
import { formatBRL, formatDate } from '@/lib/br';
import { Alert } from '@/components/ui';
import { ConfirmButton } from '@/components/forms';

export const metadata = { title: 'Assinatura', robots: { index: false } };
const enc = encodeURIComponent;
async function contratar(fd: FormData) {
  'use server';
  const org = String(fd.get('orgId'));
  const { error } = await (await createClient()).rpc('subscribe_plan', { p_org: org, p_plan: String(fd.get('plan')) });
  revalidatePath('/vendedor/assinatura'); redirect(`/vendedor/assinatura?org=${org}${error ? '&erro=' + enc(dbMessage(error, 'Não foi possível alterar o plano.')) : ''}`);
}
async function cancelar(fd: FormData) {
  'use server';
  const org = String(fd.get('orgId'));
  const { error } = await (await createClient()).rpc('cancel_subscription', { p_org: org, p_cancel: String(fd.get('cancel')) === 'true' });
  revalidatePath('/vendedor/assinatura'); redirect(`/vendedor/assinatura?org=${org}${error ? '&erro=' + enc(dbMessage(error, 'Operação não permitida.')) : ''}`);
}
/** SOMENTE sandbox: simula o pagamento da fatura. Cobrança real de assinatura exige o provedor (faturas/recorrência). */
async function simularFatura(fd: FormData) {
  'use server';
  const org = String(fd.get('orgId'));
  if (!getProvider().simulator) redirect(`/vendedor/assinatura?org=${org}&erro=${enc('Disponível apenas no simulador local de testes.')}`);
  const supabase = await createClient();
  const { data: inv } = await supabase.from('subscription_invoices').select('id').eq('id', String(fd.get('invoiceId'))).eq('organization_id', org).in('status', ['pending', 'overdue']).maybeSingle();   // RLS + dono
  if (!inv) redirect(`/vendedor/assinatura?org=${org}&erro=${enc('Fatura não encontrada.')}`);
  const { error } = await createAdminClient().rpc('pay_invoice', { p_invoice: inv.id, p_ref: `sandbox-${crypto.randomUUID()}` });
  revalidatePath('/vendedor/assinatura'); redirect(`/vendedor/assinatura?org=${org}${error ? '&erro=' + enc('Falha ao processar a fatura.') : ''}`);
}

export default async function Assinatura({ searchParams }: { searchParams: Promise<{ org?: string; erro?: string }> }) {
  const sp = await searchParams; const ctx = await getSellerContext(sp.org);
  if (!can(ctx.role, 'subscription.manage')) return <Alert>Apenas administradores da empresa gerenciam a assinatura.</Alert>;
  const supabase = await createClient();
  const [{ data: plans }, { data: sub }, { data: invoices }, { count }] = await Promise.all([
    supabase.from('plans').select('*').eq('active', true).order('sort_order'),
    supabase.from('subscriptions').select('*').eq('organization_id', ctx.org.id).in('status', ['active', 'past_due']).maybeSingle(),
    supabase.from('subscription_invoices').select('*').eq('organization_id', ctx.org.id).order('created_at', { ascending: false }).limit(12),
    supabase.from('products').select('id', { count: 'exact', head: true }).eq('organization_id', ctx.org.id).eq('status', 'active').is('deleted_at', null),
  ]);
  const open = (invoices ?? []).find((i) => i.status === 'pending' || i.status === 'overdue');
  const sandbox = getProvider().simulator; const hid = <input type="hidden" name="orgId" value={ctx.org.id} />;
  return (
    <div className="space-y-5"><h1 className="text-2xl font-bold">Assinatura</h1>{sp.erro && <Alert>{sp.erro}</Alert>}
      {sub && <section className="card text-sm"><p>Plano atual: <strong>{(plans ?? []).find((p) => p.code === sub.plan_code)?.name ?? sub.plan_code}</strong> · {formatBRL(sub.price_cents_snapshot)}/mês (preço contratado) · limite {sub.max_active_listings_snapshot} anúncios ({count ?? 0} produtos ativos)</p>
        <p className="mt-1">{sub.price_cents_snapshot > 0 ? `Vigente até ${formatDate(sub.current_period_end)}` : 'Sem vencimento'}{sub.status === 'past_due' && <strong className="text-red-700"> · INADIMPLENTE: regularize para evitar o rebaixamento ao plano Básico</strong>}{sub.cancel_at_period_end && ' · rebaixamento para o Básico agendado para o fim do período'}</p>
        {sub.price_cents_snapshot > 0 && <form action={cancelar} className="mt-2">{hid}<input type="hidden" name="cancel" value={String(!sub.cancel_at_period_end)} />{sub.cancel_at_period_end ? <button className="btn-outline text-xs">Manter assinatura</button> : <ConfirmButton message="Cancelar a renovação? Você volta ao plano Básico no fim do período e anúncios acima do limite serão pausados.">Cancelar renovação</ConfirmButton>}</form>}</section>}
      {open && <section className="card space-y-2 text-sm"><h2 className="font-semibold">Fatura em aberto</h2><p>{formatBRL(open.amount_cents)} · plano {open.plan_code} · vencimento {formatDate(open.due_at)} · {open.status === 'overdue' ? 'VENCIDA' : 'pendente'}</p>
        {sandbox ? <><Alert kind="info"><strong>AMBIENTE DE TESTES.</strong> Cobrança real de assinaturas depende do provedor de pagamentos (ainda não homologado).</Alert><form action={simularFatura}>{hid}<input type="hidden" name="invoiceId" value={open.id} /><button className="btn-outline">Simular pagamento da fatura (teste)</button></form></> : <p>A cobrança de assinaturas pelo provedor real ainda não está integrada: a fatura é quitada pela equipe financeira da INFINITEX RURAL (contato com o suporte).</p>}</section>}
      <ul className="grid gap-4 md:grid-cols-3">{(plans ?? []).map((p) => (
        <li key={p.code} className={`card space-y-2 text-sm ${sub?.plan_code === p.code ? 'border-verde' : ''}`}><h2 className="text-lg font-bold">{p.name}</h2><p className="text-2xl font-extrabold text-verde">{p.price_cents === 0 ? 'Grátis' : `${formatBRL(p.price_cents)}/mês`}</p>
          <ul className="list-disc pl-5"><li>Até {p.max_active_listings} anúncios ativos</li>{Object.keys(p.features ?? {}).filter((k) => k !== 'company_page' && k !== 'quote_requests').map((k) => <li key={k}>{({ reports: 'Relatórios', visibility_boost: 'Maior visibilidade', sales_management: 'Gestão comercial', team: 'Equipe', priority_support: 'Suporte prioritário', advanced: 'Recursos avançados' } as Record<string, string>)[k] ?? k}</li>)}</ul>
          {sub?.plan_code === p.code && !sub.cancel_at_period_end ? <p className="font-medium text-verde">Plano atual</p> : <form action={contratar}>{hid}<input type="hidden" name="plan" value={p.code} /><button className="btn-primary w-full">{p.price_cents === 0 ? 'Voltar ao Básico' : 'Contratar'}</button></form>}</li>))}</ul>
      {(invoices ?? []).length > 0 && <section><h2 className="mb-2 font-semibold">Faturas</h2><ul className="text-sm">{(invoices ?? []).map((i) => <li key={i.id}>{formatDate(i.created_at)} — {i.plan_code} {formatBRL(i.amount_cents)} ({{ pending: 'pendente', overdue: 'vencida', paid: 'paga', cancelled: 'cancelada' }[i.status as 'pending']})</li>)}</ul></section>}</div>);
}
