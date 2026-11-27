import { notFound } from 'next/navigation';
import Image from 'next/image';
import { createClient } from '@/lib/supabase/server';
import { getSellerContext } from '@/lib/seller';
import { ProductForm } from '@/components/ProductForm';
import { StatefulForm, FField } from '@/components/forms';
import { ajustarEstoqueAction, enviarImagemAction, enviarDocumentoAction, removerImagemAction } from '../../actions';
import { formatBRL, formatDateTime } from '@/lib/br';
import { Alert } from '@/components/ui';

const AP: Record<string, string> = { draft: 'Rascunho', pending: 'Em análise', approved: 'Aprovado', rejected: 'Rejeitado' };

export default async function Editar({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ org?: string; novo?: string }> }) {
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const ctx = await getSellerContext(sp.org);
  const supabase = await createClient();
  const { data: p } = await supabase.from('products').select('*, categories!products_category_id_fkey(name, requires_documentation, documentation_hint)').eq('id', id).eq('organization_id', ctx.org.id).is('deleted_at', null).maybeSingle();
  if (!p) notFound();
  const [{ data: cats }, { data: variants }, { data: images }, { data: docs }, { data: prices }, { data: moves }] = await Promise.all([
    supabase.from('categories').select('id, name, parent_id, is_service').eq('active', true).order('sort_order'),
    supabase.from('product_variants').select('id, name, inventory(quantity_on_hand, quantity_reserved)').eq('product_id', id),
    supabase.from('product_images').select('id, storage_path, alt').eq('product_id', id).order('sort_order'),
    supabase.from('product_documents').select('id, kind, number, status, created_at').eq('product_id', id).order('created_at', { ascending: false }),
    supabase.from('price_history').select('old_price_cents, new_price_cents, created_at').eq('product_id', id).order('created_at', { ascending: false }).limit(10),
    supabase.from('inventory_movements').select('delta, reason, note, created_at, variant_id').in('variant_id', (await supabase.from('product_variants').select('id').eq('product_id', id)).data?.map((v) => v.id) ?? []).order('created_at', { ascending: false }).limit(15),
  ]);
  const v = (variants ?? [])[0] as unknown as { id: string; inventory: { quantity_on_hand: number; quantity_reserved: number } | null } | undefined;
  const cat = p.categories as { name: string; requires_documentation: boolean; documentation_hint: string | null };
  const pub = (path: string) => supabase.storage.from('product-media').getPublicUrl(path).data.publicUrl;
  return (
    <div className="space-y-6">
      <div><h1 className="text-2xl font-bold">{p.name}</h1><p className="text-sm text-marinho/70">Revisão: <strong>{AP[p.approval]}</strong>{p.rejection_reason && <> — <span className="text-red-700">{p.rejection_reason}</span></>}</p></div>
      {sp.novo && <Alert kind="success">Produto criado como rascunho. Adicione fotos e estoque e depois publique na lista de produtos.</Alert>}
      <section className="card"><h2 className="mb-3 font-semibold">Dados do produto</h2><ProductForm orgId={ctx.org.id} cats={cats ?? []} d={p} /></section>

      <section className="card"><h2 className="mb-3 font-semibold">Fotos</h2>
        <ul className="mb-3 flex flex-wrap gap-3">{(images ?? []).map((im) => (
          <li key={im.id} className="w-28"><Image src={pub(im.storage_path)} alt={im.alt ?? p.name} width={112} height={112} className="h-28 w-28 rounded-lg object-cover" unoptimized />
            <form action={removerImagemAction}><input type="hidden" name="orgId" value={ctx.org.id} /><input type="hidden" name="id" value={im.id} /><button className="mt-1 text-xs text-red-700 underline">Remover</button></form></li>))}
          {(images ?? []).length === 0 && <li className="text-sm text-marinho/60">Nenhuma foto ainda.</li>}</ul>
        <StatefulForm action={enviarImagemAction} hidden={{ orgId: ctx.org.id, productId: id }} submit="Enviar foto" pending="Enviando…">
          <FField label="Imagem (JPG, PNG ou WebP, até 5 MB)" name="file" type="file" accept="image/jpeg,image/png,image/webp" required /><FField label="Texto alternativo" name="alt" /></StatefulForm></section>

      <section className="card"><h2 className="mb-1 font-semibold">Estoque</h2>
        <p className="mb-3 text-sm">Em estoque: <strong>{v?.inventory?.quantity_on_hand ?? 0}</strong> · Reservado em pedidos: <strong>{v?.inventory?.quantity_reserved ?? 0}</strong> · Disponível: <strong>{(v?.inventory?.quantity_on_hand ?? 0) - (v?.inventory?.quantity_reserved ?? 0)}</strong></p>
        {v && <StatefulForm action={ajustarEstoqueAction} hidden={{ orgId: ctx.org.id, productId: id, variantId: v.id }} submit="Aplicar ajuste">
          <div className="grid gap-3 sm:grid-cols-3"><FField label="Quantidade (+ entrada / − saída)" name="delta" inputMode="numeric" required /><FField as="select" label="Motivo" name="reason"><option value="adjustment">Ajuste</option><option value="correction">Correção de inventário</option></FField><FField label="Observação" name="note" /></div></StatefulForm>}</section>

      {cat.requires_documentation && <section className="card"><h2 className="mb-1 font-semibold">Documentação obrigatória</h2>
        <p className="mb-3 text-sm text-marinho/70">Categoria regulada ({cat.name}). {cat.documentation_hint} O anúncio só pode ser publicado após aprovação de ao menos um documento.</p>
        <ul className="mb-3 text-sm">{(docs ?? []).map((d) => <li key={d.id}>{d.kind}{d.number ? ` nº ${d.number}` : ''} — <strong>{AP[d.status]}</strong> ({formatDateTime(d.created_at)})</li>)}</ul>
        <StatefulForm action={enviarDocumentoAction} hidden={{ orgId: ctx.org.id, productId: id }} submit="Enviar documento" pending="Enviando…">
          <div className="grid gap-3 sm:grid-cols-2"><FField label="Tipo (ex.: Registro MAPA)" name="kind" required /><FField label="Número" name="number" /></div>
          <FField label="Arquivo (PDF ou imagem, até 10 MB)" name="file" type="file" accept="application/pdf,image/*" required /></StatefulForm></section>}

      <section className="card text-sm"><h2 className="mb-2 font-semibold">Histórico</h2>
        <h3 className="font-medium">Preços</h3>{(prices ?? []).length === 0 ? <p className="text-marinho/60">Sem alterações de preço.</p> : <ul>{(prices ?? []).map((h, i) => <li key={i}>{formatDateTime(h.created_at)}: {h.old_price_cents != null ? formatBRL(h.old_price_cents) : '—'} → {formatBRL(h.new_price_cents)}</li>)}</ul>}
        <h3 className="mt-3 font-medium">Movimentações de estoque</h3>{(moves ?? []).length === 0 ? <p className="text-marinho/60">Sem movimentações.</p> : <ul>{(moves ?? []).map((m, i) => <li key={i}>{formatDateTime(m.created_at)}: {m.delta > 0 ? '+' : ''}{m.delta} ({m.reason}){m.note ? ` — ${m.note}` : ''}</li>)}</ul>}</section>
    </div>
  );
}
