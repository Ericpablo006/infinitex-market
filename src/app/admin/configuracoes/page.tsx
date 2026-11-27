import { createClient } from '@/lib/supabase/server';
import { requireAdmin } from '@/lib/admin';
import { StatefulForm, FField } from '@/components/forms';
import { transportadoraAction } from '../actions';
import { getProvider } from '@/lib/payments';
import { isSupabaseConfigured } from '@/lib/env';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';

async function exigirRecebimento(fd: FormData) {
  'use server';
  await requireAdmin('empresas');
  const on = String(fd.get('on')) === 'true';
  const { error } = await (await createClient()).rpc('set_platform_setting', { p_key: 'payments.seller_wallet_provider', p_value: on ? 'asaas' : null });
  revalidatePath('/admin/configuracoes'); redirect('/admin/configuracoes' + (error ? '?erro=' + encodeURIComponent('Operação não permitida.') : ''));
}

export default async function Config() {
  await requireAdmin('empresas');
  const p = (() => { try { return getProvider(); } catch { return null; } })();
  const supabase = await createClient();
  const { data: carriers } = await supabase.from('carriers').select('*').order('name');
  const { data: setting } = await supabase.from('platform_settings').select('value').eq('key', 'payments.seller_wallet_provider').maybeSingle();
  const { count: approved } = await supabase.from('seller_provider_accounts').select('organization_id', { count: 'exact', head: true }).eq('status', 'approved');
  const required = setting?.value === 'asaas';
  const rows: [string, string][] = [['Backend (Supabase)', isSupabaseConfigured() ? 'configurado' : 'NÃO configurado'], ['Provedor de pagamento', p ? `${p.name}${p.sandbox ? ' — AMBIENTE DE TESTES (nenhum valor real é movimentado)' : ' — PRODUÇÃO'}` : 'ERRO DE CONFIGURAÇÃO (variáveis do provedor)'], ['Token do webhook do Asaas (ASAAS_WEBHOOK_TOKEN)', process.env.ASAAS_WEBHOOK_TOKEN ? 'definido' : 'não definido'], ['Chave de API do Asaas (ASAAS_API_KEY)', process.env.ASAAS_API_KEY ? 'definida' : 'não definida'], ['Segredo do simulador local (PAYMENTS_WEBHOOK_SECRET)', process.env.PAYMENTS_WEBHOOK_SECRET ? 'definido' : 'não definido'], ['Chave de serviço (service_role)', process.env.SUPABASE_SERVICE_ROLE_KEY ? 'definida' : 'NÃO definida'], ['Segredo do job de manutenção (CRON_SECRET)', process.env.CRON_SECRET ? 'definido' : 'NÃO definido']];
  return (<div className="space-y-5"><h1 className="text-2xl font-bold">Configurações</h1>
    <section className="card"><h2 className="mb-2 font-semibold">Ambiente</h2><ul className="text-sm">{rows.map(([k, v]) => <li key={k}>{k}: <strong>{v}</strong></li>)}</ul><p className="mt-2 text-xs text-marinho/60">Comissões, planos e cupons têm páginas próprias (regras versionadas e auditadas). Variáveis de ambiente são gerenciadas na Vercel/Supabase, nunca aqui.</p></section>
    <section className="card"><h2 className="mb-2 font-semibold">Recebimentos dos vendedores (split)</h2><p className="mb-2 text-sm">Exigência de conta de recebimento aprovada para vender: <strong>{required ? 'LIGADA' : 'desligada'}</strong> · contas aprovadas: {approved ?? 0}</p>
      <form action={exigirRecebimento}><input type="hidden" name="on" value={String(!required)} /><button className="btn-outline">{required ? 'Desligar exigência' : 'Ligar exigência (Asaas)'}</button></form>
      <p className="mt-2 text-xs text-marinho/60">Ligue SOMENTE quando PAYMENTS_PROVIDER=asaas estiver configurado e os vendedores tiverem concluído o cadastro no Asaas. Com a exigência ligada, vendedores sem conta aprovada não conseguem concluir vendas.</p></section>
    <section className="card"><h2 className="mb-2 font-semibold">Transportadoras</h2><ul className="mb-3 text-sm">{(carriers ?? []).map((c) => <li key={c.id}>{c.name}{c.tracking_url_template ? ` — ${c.tracking_url_template}` : ' — sem link de rastreio'}</li>)}</ul>
      <StatefulForm action={transportadoraAction} submit="Cadastrar"><div className="grid gap-3 sm:grid-cols-2"><FField label="Nome" name="name" required /><FField label="URL de rastreio (https://…{code})" name="tpl" /></div></StatefulForm>
      <p className="mt-2 text-xs text-marinho/60">Cotação automática de frete via API de transportadoras ainda não está integrada: o frete vem das opções cadastradas por cada vendedor.</p></section></div>);
}
