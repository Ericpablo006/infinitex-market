import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { StatefulForm, FField } from '@/components/forms';
import { solicitarOrcamentoAction } from '../actions';
import { Alert } from '@/components/ui';

export const metadata: Metadata = { title: 'Solicitar orçamento', robots: { index: false } };

export default async function Novo({ searchParams }: { searchParams: Promise<{ produto?: string; servico?: string }> }) {
  const sp = await searchParams;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect('/login?next=' + encodeURIComponent('/orcamento/novo?' + new URLSearchParams(sp as Record<string, string>)));
  let sellerOrgId = '', title = '', unit = 'un', productId = '', serviceId = '';
  if (sp.produto) {
    const { data } = await supabase.from('products').select('id, name, unit, organization_id, allows_quote').eq('id', sp.produto).eq('status', 'active').eq('approval', 'approved').maybeSingle();
    if (data?.allows_quote) { sellerOrgId = data.organization_id; title = data.name; unit = data.unit; productId = data.id; }
  } else if (sp.servico) {
    const { data } = await supabase.from('service_listings').select('id, title, organization_id').eq('id', sp.servico).eq('status', 'active').eq('approval', 'approved').maybeSingle();
    if (data) { sellerOrgId = data.organization_id; title = data.title; serviceId = data.id; }
  }
  if (!sellerOrgId) return <Alert>Este item não aceita solicitação de orçamento ou não está disponível.</Alert>;
  const { data: mem } = await supabase.from('organization_members').select('role, organizations(id, trade_name)').eq('user_id', user.id).eq('active', true).in('role', ['admin_empresa', 'gerente', 'comprador_empresarial']);
  const orgs = ((mem ?? []) as unknown as { organizations: { id: string; trade_name: string } }[]).map((m) => m.organizations).filter((o) => o.id !== sellerOrgId);
  return (
    <div className="mx-auto max-w-2xl card"><h1 className="text-2xl font-bold">Solicitar orçamento</h1><p className="mb-4 text-sm text-marinho/70">{title}</p>
      <StatefulForm action={solicitarOrcamentoAction} hidden={{ sellerOrgId, productId, serviceId }} submit="Enviar solicitação" pending="Enviando…" className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-3"><FField label="Quantidade" name="quantity" required inputMode="decimal" defaultValue="1" /><FField label="Unidade" name="unit" defaultValue={unit} /><div className="sm:col-span-3"><FField label="Item" name="itemDescription" required defaultValue={title} /></div></div>
        <FField as="textarea" label="Descreva sua necessidade" name="description" required hint="Inclua detalhes técnicos, finalidade e condições desejadas." />
        <div className="grid gap-3 sm:grid-cols-3"><FField label="Cidade de entrega" name="city" /><FField label="UF" name="state" maxLength={2} /><FField label="Necessário até" name="neededBy" type="date" /></div>
        {orgs.length > 0 && <FField as="select" label="Comprar em nome de" name="buyerOrgId"><option value="">Pessoa física (minha conta)</option>{orgs.map((o) => <option key={o.id} value={o.id}>{o.trade_name}</option>)}</FField>}
        <FField label="Anexos (PDF/imagens, até 5 arquivos de 10 MB)" name="files" type="file" multiple accept="application/pdf,image/*" />
      </StatefulForm></div>);
}
