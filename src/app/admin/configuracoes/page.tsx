import { createClient } from '@/lib/supabase/server';
import { requireAdmin } from '@/lib/admin';
import { StatefulForm, FField } from '@/components/forms';
import { transportadoraAction } from '../actions';
import { getProvider } from '@/lib/payments';
import { isSupabaseConfigured } from '@/lib/env';

export default async function Config() {
  await requireAdmin('empresas');
  const { data: carriers } = await (await createClient()).from('carriers').select('*').order('name');
  const p = getProvider();
  const rows: [string, string][] = [['Backend (Supabase)', isSupabaseConfigured() ? 'configurado' : 'NÃO configurado'], ['Provedor de pagamento', `${p.name}${p.sandbox ? ' — AMBIENTE DE TESTES (nenhum valor real é movimentado)' : ''}`], ['Segredo do webhook', process.env.PAYMENTS_WEBHOOK_SECRET ? 'definido' : 'NÃO definido'], ['Chave de serviço (service_role)', process.env.SUPABASE_SERVICE_ROLE_KEY ? 'definida' : 'NÃO definida'], ['Segredo do job de manutenção (CRON_SECRET)', process.env.CRON_SECRET ? 'definido' : 'NÃO definido']];
  return (<div className="space-y-5"><h1 className="text-2xl font-bold">Configurações</h1>
    <section className="card"><h2 className="mb-2 font-semibold">Ambiente</h2><ul className="text-sm">{rows.map(([k, v]) => <li key={k}>{k}: <strong>{v}</strong></li>)}</ul><p className="mt-2 text-xs text-marinho/60">Comissões, planos e cupons têm páginas próprias (regras versionadas e auditadas). Variáveis de ambiente são gerenciadas na Vercel/Supabase, nunca aqui.</p></section>
    <section className="card"><h2 className="mb-2 font-semibold">Transportadoras</h2><ul className="mb-3 text-sm">{(carriers ?? []).map((c) => <li key={c.id}>{c.name}{c.tracking_url_template ? ` — ${c.tracking_url_template}` : ' — sem link de rastreio'}</li>)}</ul>
      <StatefulForm action={transportadoraAction} submit="Cadastrar"><div className="grid gap-3 sm:grid-cols-2"><FField label="Nome" name="name" required /><FField label="URL de rastreio (https://…{code})" name="tpl" /></div></StatefulForm>
      <p className="mt-2 text-xs text-marinho/60">Cotação automática de frete via API de transportadoras ainda não está integrada: o frete vem das opções cadastradas por cada vendedor.</p></section></div>);
}
