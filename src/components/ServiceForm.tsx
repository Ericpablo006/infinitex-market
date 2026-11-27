import { StatefulForm, FField } from './forms';
import { salvarServicoAction } from '@/app/vendedor/actions';
import type { Cat } from './ProductForm';
const reais = (c?: number | null) => (c == null ? '' : (c / 100).toFixed(2).replace('.', ','));
export function ServiceForm({ orgId, cats, d }: { orgId: string; cats: Cat[]; d?: Record<string, any> }) {
  return (
    <StatefulForm action={salvarServicoAction} hidden={{ orgId, serviceId: d?.id ?? '' }} submit={d ? 'Salvar alterações' : 'Criar serviço'} className="space-y-4">
      <FField label="Título do serviço" name="title" required defaultValue={d?.title} />
      <FField as="select" label="Categoria" name="categoryId" required defaultValue={d?.category_id ?? ''}><option value="">Selecione…</option>{cats.filter((c) => c.is_service).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</FField>
      <FField as="textarea" label="Descrição" name="description" defaultValue={d?.description ?? ''} />
      <div className="grid gap-3 sm:grid-cols-2"><FField label="Preço (R$) — deixe vazio para “sob orçamento”" name="price" inputMode="decimal" defaultValue={reais(d?.price_cents)} /><FField label="Unidade do preço (ex.: hora, hectare, km)" name="priceUnit" defaultValue={d?.price_unit ?? ''} /></div>
      <div className="grid gap-3 sm:grid-cols-3"><FField label="Cidade" name="city" defaultValue={d?.city ?? ''} /><FField label="UF" name="state" maxLength={2} defaultValue={d?.state ?? ''} /><FField label="Disponibilidade" name="availability" defaultValue={d?.availability ?? ''} /></div>
      <FField as="textarea" label="Condições de atendimento" name="conditions" defaultValue={d?.service_conditions ?? ''} />
    </StatefulForm>);
}
