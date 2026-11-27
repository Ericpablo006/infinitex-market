import { createClient } from '@/lib/supabase/server';
import { StatefulForm, FField, FCheck } from '@/components/forms';
import { salvarPreferenciasAction, solicitarDadosAction } from '../actions2';
import { formatDate } from '@/lib/br';

export const metadata = { title: 'Preferências e privacidade', robots: { index: false } };
const KIND: Record<string, string> = { access: 'Acesso aos dados', correction: 'Correção', deletion: 'Exclusão', portability: 'Portabilidade', revoke_consent: 'Revogação de consentimento' };
const ST: Record<string, string> = { open: 'Aberta', in_progress: 'Em andamento', completed: 'Concluída', rejected: 'Recusada' };
export default async function Prefs() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  const [{ data: p }, { data: reqs }, { data: cons }] = await Promise.all([
    supabase.from('profiles').select('preferences').eq('id', user!.id).maybeSingle(),
    supabase.from('data_requests').select('id, kind, status, created_at').order('created_at', { ascending: false }),
    supabase.from('consents').select('granted').eq('kind', 'marketing').order('created_at', { ascending: false }).limit(1),
  ]);
  const pr = (p?.preferences ?? {}) as Record<string, boolean>;
  return (
    <div className="space-y-5"><h1 className="text-2xl font-bold">Preferências e privacidade</h1>
      <section className="card"><h2 className="mb-3 font-semibold">Comunicações</h2><StatefulForm action={salvarPreferenciasAction} submit="Salvar preferências">
        <FCheck label="Receber e-mails sobre orçamentos" name="email_quotes" defaultChecked={pr.email_quotes ?? true} /><FCheck label="Receber e-mails sobre pedidos" name="email_orders" defaultChecked={pr.email_orders ?? true} />
        <FCheck label="Aceito receber novidades e ofertas (opcional)" name="marketing" defaultChecked={cons?.[0]?.granted ?? false} /></StatefulForm></section>
      <section className="card"><h2 className="mb-1 font-semibold">Seus direitos (LGPD)</h2><p className="mb-3 text-sm text-marinho/70">Solicite acesso, correção, portabilidade, exclusão ou revogação de consentimento.</p>
        <StatefulForm action={solicitarDadosAction} submit="Registrar solicitação"><FField as="select" label="Tipo" name="kind">{Object.entries(KIND).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</FField><FField as="textarea" label="Detalhes (opcional)" name="details" /></StatefulForm>
        {(reqs ?? []).length > 0 && <ul className="mt-3 text-sm">{(reqs ?? []).map((r) => <li key={r.id}>{formatDate(r.created_at)} — {KIND[r.kind]}: <strong>{ST[r.status]}</strong></li>)}</ul>}</section></div>);
}
