import { createClient } from '@/lib/supabase/server';
import { getSellerContext } from '@/lib/seller';
import { can } from '@/lib/rbac';
import { StatefulForm } from '@/components/forms';
import { Alert } from '@/components/ui';
import { aiEnabled } from '@/lib/ai/client';
import { ruleBasedSuggestions, type Report } from '@/lib/ai/insights';
import { analisarVendasAction } from '@/app/ia/actions';
import Link from 'next/link';

export const metadata = { title: 'INFINITEX AGRO AI', robots: { index: false } };
const iso = (d: Date) => d.toISOString().slice(0, 10);
export default async function Ia({ searchParams }: { searchParams: Promise<{ org?: string }> }) {
  const ctx = await getSellerContext((await searchParams).org);
  if (!can(ctx.role, 'reports.read')) return <Alert>Seu papel não tem acesso a análises.</Alert>;
  const { data, error } = await (await createClient()).rpc('seller_report', { p_org: ctx.org.id, p_from: iso(new Date(Date.now() - 29 * 86_400_000)), p_to: iso(new Date()) });
  if (error) return <div className="space-y-3"><h1 className="text-2xl font-bold">INFINITEX AGRO AI</h1><Alert>{error.code === 'P0001' ? error.message : 'Não foi possível carregar os indicadores.'}</Alert><Link href={`/vendedor/assinatura?org=${ctx.org.id}`} className="btn-primary">Ver planos</Link></div>;
  const tips = ruleBasedSuggestions(data as Report);
  return (
    <div className="space-y-5"><h1 className="text-2xl font-bold">INFINITEX AGRO AI — sugestões para a sua empresa</h1>
      <section className="card"><h2 className="mb-2 font-semibold">Sugestões automáticas (últimos 30 dias)</h2><p className="mb-2 text-xs text-marinho/60">Regras fixas aplicadas aos seus indicadores — não usam IA externa.</p>{tips.length === 0 ? <p className="text-sm">Sem alertas no período.</p> : <ul className="list-disc space-y-1 pl-5 text-sm">{tips.map((t) => <li key={t}>{t}</li>)}</ul>}</section>
      <section className="card"><h2 className="mb-2 font-semibold">Análise com IA</h2>
        {aiEnabled() ? <><p className="mb-3 text-sm text-marinho/70">Envia ao provedor de IA apenas <strong>indicadores agregados da sua empresa</strong> (sem dados de clientes). Exige sua autorização em Minha conta → Preferências e privacidade. A IA só sugere; nenhuma ação é executada.</p><StatefulForm action={analisarVendasAction} hidden={{ orgId: ctx.org.id }} submit="Gerar análise" pending="Analisando…"><span /></StatefulForm></> : <Alert kind="info">O assistente de IA está <strong>desativado</strong> neste ambiente (falta configurar ANTHROPIC_API_KEY). As sugestões automáticas acima continuam disponíveis.</Alert>}</section></div>);
}
