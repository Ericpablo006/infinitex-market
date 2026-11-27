import { notFound } from 'next/navigation';
import { QuoteThread } from '@/components/QuoteThread';
import { Alert } from '@/components/ui';
import { createClient } from '@/lib/supabase/server';

export const metadata = { title: 'Orçamento', robots: { index: false } };
export default async function Page({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ novo?: string; aviso?: string; erro?: string }> }) {
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  const { data: ok } = await supabase.from('quotes').select('id, buyer_id, buyer_org_id').eq('id', id).maybeSingle();
  if (!ok || !user) notFound();
  if (ok.buyer_id !== user.id) {
    const { data: m } = ok.buyer_org_id ? await supabase.from('organization_members').select('user_id').eq('organization_id', ok.buyer_org_id).eq('user_id', user.id).eq('active', true).maybeSingle() : { data: null };
    if (!m) notFound(); // vendedores acessam pelo painel /vendedor
  }
  return (<div className="space-y-3">{sp.novo && <Alert kind="success">Solicitação enviada! O vendedor foi notificado.</Alert>}{sp.aviso && <Alert kind="info">{sp.aviso}</Alert>}{sp.erro && <Alert>{sp.erro}</Alert>}
    <QuoteThread quoteId={id} side="buyer" back={`/conta/orcamentos/${id}`} /></div>);
}
