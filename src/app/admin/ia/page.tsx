import { requireAdmin } from '@/lib/admin';
import { createClient } from '@/lib/supabase/server';
import { StatefulForm } from '@/components/forms';
import { Alert } from '@/components/ui';
import { aiEnabled } from '@/lib/ai/client';
import { sugestoesAdminAction } from '@/app/ia/actions';
import { formatDateTime } from '@/lib/br';

export const metadata = { title: 'IA — administração', robots: { index: false } };
export default async function AdminIa() {
  const { roles } = await requireAdmin('dashboard');
  const { data } = roles.some((r) => ['superadmin', 'administrador'].includes(r)) ? await (await createClient()).from('ai_interactions').select('id, feature, created_at, data_scope').order('created_at', { ascending: false }).limit(30) : { data: [] };
  return (
    <div className="space-y-5"><h1 className="text-2xl font-bold">INFINITEX AGRO AI — administração</h1>
      <section className="card">{aiEnabled() ? <><p className="mb-3 text-sm text-marinho/70">Analisa somente indicadores agregados da plataforma e sugere ações para decisão humana. Exige a sua autorização de IA em Preferências.</p><StatefulForm action={sugestoesAdminAction} submit="Gerar sugestões" pending="Analisando…"><span /></StatefulForm></> : <Alert kind="info">IA desativada (ANTHROPIC_API_KEY ausente).</Alert>}</section>
      {(data ?? []).length > 0 && <section className="card"><h2 className="mb-2 font-semibold">Uso recente de IA (auditoria)</h2><ul className="text-xs">{((data ?? []) as any[]).map((i) => <li key={i.id}>{formatDateTime(i.created_at)} — {i.feature} — {JSON.stringify(i.data_scope)}</li>)}</ul></section>}</div>);
}
