import { StatefulForm, FField, FCheck } from './forms';
import { salvarProdutoAction } from '@/app/vendedor/actions';
import { AiDescriptionButton } from './AiButtons';
import { aiEnabled } from '@/lib/ai/client';

export type Cat = { id: string; name: string; parent_id: string | null; is_service: boolean };
export type ProductDefaults = Partial<{ id: string; name: string; category_id: string; subcategory_id: string | null; description: string | null; brand: string | null; manufacturer: string | null; sku: string | null;
  price_cents: number; promo_price_cents: number | null; unit: string; weight_grams: number | null; length_mm: number | null; width_mm: number | null; height_mm: number | null;
  city: string | null; state: string | null; delivery_info: string | null; allows_direct_purchase: boolean; allows_quote: boolean }>;
const reais = (c?: number | null) => (c == null ? '' : (c / 100).toFixed(2).replace('.', ','));

export function ProductForm({ orgId, cats, d = {} }: { orgId: string; cats: Cat[]; d?: ProductDefaults }) {
  const roots = cats.filter((c) => !c.parent_id && !c.is_service), subs = cats.filter((c) => c.parent_id);
  return (
    <StatefulForm action={salvarProdutoAction} hidden={{ orgId, productId: d.id ?? '' }} submit={d.id ? 'Salvar alterações' : 'Criar produto'} className="space-y-4">
      <FField label="Nome do produto" name="name" required defaultValue={d.name} maxLength={200} />
      <div className="grid gap-3 sm:grid-cols-2">
        <FField as="select" label="Categoria" name="categoryId" required defaultValue={d.category_id ?? ''}><option value="">Selecione…</option>{roots.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</FField>
        <FField as="select" label="Subcategoria (opcional)" name="subcategoryId" defaultValue={d.subcategory_id ?? ''}><option value="">—</option>{subs.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</FField>
      </div>
      <FField as="textarea" label="Descrição" name="description" defaultValue={d.description ?? ''} />
      {aiEnabled() && <AiDescriptionButton orgId={orgId} />}
      <div className="grid gap-3 sm:grid-cols-3">
        <FField label="Marca" name="brand" defaultValue={d.brand ?? ''} /><FField label="Fabricante" name="manufacturer" defaultValue={d.manufacturer ?? ''} /><FField label="SKU" name="sku" defaultValue={d.sku ?? ''} />
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <FField label="Preço (R$)" name="price" required inputMode="decimal" placeholder="0,00" defaultValue={reais(d.price_cents)} />
        <FField label="Preço promocional (R$)" name="promo" inputMode="decimal" placeholder="opcional" defaultValue={reais(d.promo_price_cents)} />
        <FField label="Unidade de venda" name="unit" defaultValue={d.unit ?? 'un'} hint="un, kg, saca, L, m²…" />
      </div>
      <div className="grid gap-3 sm:grid-cols-4">
        <FField label="Peso (g)" name="weight" inputMode="numeric" defaultValue={d.weight_grams ?? ''} />
        <FField label="Comprimento (mm)" name="length" inputMode="numeric" defaultValue={d.length_mm ?? ''} />
        <FField label="Largura (mm)" name="width" inputMode="numeric" defaultValue={d.width_mm ?? ''} />
        <FField label="Altura (mm)" name="height" inputMode="numeric" defaultValue={d.height_mm ?? ''} />
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <FField label="Cidade de origem" name="city" defaultValue={d.city ?? ''} /><FField label="UF" name="state" maxLength={2} defaultValue={d.state ?? ''} />
        <FField label="Informações de entrega" name="deliveryInfo" defaultValue={d.delivery_info ?? ''} />
      </div>
      <div className="flex flex-wrap gap-6"><FCheck label="Permitir compra direta" name="allowsDirect" defaultChecked={d.allows_direct_purchase ?? true} /><FCheck label="Permitir solicitação de orçamento" name="allowsQuote" defaultChecked={d.allows_quote ?? true} /></div>
    </StatefulForm>
  );
}
