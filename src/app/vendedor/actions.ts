'use server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { dbMessage, getSellerContext } from '@/lib/seller';
import { entregaSchema, produtoSchema, servicoSchema } from '@/lib/schemas';
import { can } from '@/lib/rbac';
import type { FormState } from '../auth/actions';

const fe = (issues: { path: PropertyKey[]; message: string }[]) => {
  const o: Record<string, string> = {}; for (const i of issues) { const k = String(i.path[0] ?? ''); if (k && !o[k]) o[k] = i.message; } return o;
};
const str = (fd: FormData, k: string) => String(fd.get(k) ?? '');
const NOPERM: FormState = { error: 'Você não tem permissão para esta ação.' };
const IMG_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MAGIC: Record<string, number[]> = { 'image/jpeg': [0xff, 0xd8, 0xff], 'image/png': [0x89, 0x50, 0x4e, 0x47], 'image/webp': [0x52, 0x49, 0x46, 0x46] };

// ---------- PRODUTOS ----------
export async function salvarProdutoAction(_: FormState, fd: FormData): Promise<FormState> {
  const ctx = await getSellerContext(str(fd, 'orgId'));
  if (!can(ctx.role, 'products.write')) return NOPERM;
  const parsed = produtoSchema.safeParse(Object.fromEntries(fd));
  if (!parsed.success) return { fieldErrors: fe(parsed.error.issues) };
  const v = parsed.data, id = str(fd, 'productId');
  const row = {
    category_id: v.categoryId, subcategory_id: v.subcategoryId, name: v.name, description: v.description, brand: v.brand, manufacturer: v.manufacturer,
    sku: v.sku, price_cents: v.price, promo_price_cents: v.promo, unit: v.unit, weight_grams: v.weight, length_mm: v.length, width_mm: v.width, height_mm: v.height,
    city: v.city, state: v.state, delivery_info: v.deliveryInfo, allows_direct_purchase: v.allowsDirect, allows_quote: v.allowsQuote,
  };
  const supabase = await createClient();
  if (id) {
    const { error } = await supabase.from('products').update(row).eq('id', id).eq('organization_id', ctx.org.id);
    if (error) return { error: dbMessage(error, 'Não foi possível salvar o produto.') };
    revalidatePath(`/vendedor/produtos/${id}`);
    return { ok: 'Produto salvo.' };
  }
  const { data, error } = await supabase.from('products').insert({ ...row, organization_id: ctx.org.id, store_id: ctx.store.id, status: 'draft' }).select('id').single();
  if (error) return { error: dbMessage(error, 'Não foi possível criar o produto.') };
  redirect(`/vendedor/produtos/${data.id}?org=${ctx.org.id}&novo=1`);
}

export async function operarProdutoAction(fd: FormData) {
  const ctx = await getSellerContext(str(fd, 'orgId'));
  const id = str(fd, 'id'), op = str(fd, 'op');
  if (!can(ctx.role, 'products.write')) return;
  const supabase = await createClient();
  let error: { code?: string; message: string } | null = null;
  if (op === 'pause') ({ error } = await supabase.from('products').update({ status: 'paused' }).eq('id', id).eq('organization_id', ctx.org.id));
  else if (op === 'publish') ({ error } = await supabase.from('products').update({ status: 'active' }).eq('id', id).eq('organization_id', ctx.org.id));
  else if (op === 'duplicate') { const r = await supabase.rpc('duplicate_product', { p_id: id }); error = r.error; if (!error) redirect(`/vendedor/produtos/${r.data}?org=${ctx.org.id}`); }
  else if (op === 'delete') ({ error } = await supabase.rpc('soft_delete_product', { p_id: id }));
  revalidatePath('/vendedor/produtos');
  if (error) redirect(`/vendedor/produtos?org=${ctx.org.id}&erro=${encodeURIComponent(dbMessage(error, 'Não foi possível concluir a ação.'))}`);
}

export async function ajustarEstoqueAction(_: FormState, fd: FormData): Promise<FormState> {
  const ctx = await getSellerContext(str(fd, 'orgId'));
  const delta = Number(str(fd, 'delta'));
  if (!Number.isInteger(delta) || delta === 0 || Math.abs(delta) > 1_000_000) return { fieldErrors: { delta: 'Informe um número inteiro diferente de zero' } };
  const reason = str(fd, 'reason') === 'correction' ? 'correction' : 'adjustment';
  const supabase = await createClient();
  const { error } = await supabase.rpc('adjust_inventory', { p_variant: str(fd, 'variantId'), p_delta: delta, p_reason: reason, p_note: str(fd, 'note').slice(0, 300) || null });
  if (error) return { error: error.message.includes('inv_reserved_lte_onhand') || error.message.includes('quantity_on_hand') ? 'O estoque não pode ficar abaixo do que já está reservado em pedidos.' : dbMessage(error, 'Não foi possível ajustar o estoque.') };
  revalidatePath(`/vendedor/produtos/${str(fd, 'productId')}`);
  return { ok: 'Estoque atualizado.' };
}

export async function enviarImagemAction(_: FormState, fd: FormData): Promise<FormState> {
  const ctx = await getSellerContext(str(fd, 'orgId'));
  if (!can(ctx.role, 'products.write')) return NOPERM;
  const file = fd.get('file'), productId = str(fd, 'productId');
  if (!(file instanceof File) || file.size === 0) return { error: 'Selecione uma imagem.' };
  if (!IMG_TYPES.has(file.type) || file.size > 5 * 1024 * 1024) return { error: 'Use JPG, PNG ou WebP de até 5 MB.' };
  const head = new Uint8Array(await file.slice(0, 4).arrayBuffer());
  if (!MAGIC[file.type].every((b, i) => head[i] === b)) return { error: 'O conteúdo do arquivo não corresponde a uma imagem válida.' };
  const ext = file.type === 'image/png' ? 'png' : file.type === 'image/webp' ? 'webp' : 'jpg';
  const path = `${ctx.org.id}/${productId}/${crypto.randomUUID()}.${ext}`;
  const supabase = await createClient();
  const up = await supabase.storage.from('product-media').upload(path, file, { contentType: file.type, upsert: false });
  if (up.error) return { error: 'Falha ao enviar a imagem.' };
  const { count } = await supabase.from('product_images').select('id', { count: 'exact', head: true }).eq('product_id', productId);
  const { error } = await supabase.from('product_images').insert({ product_id: productId, storage_path: path, alt: str(fd, 'alt').slice(0, 200) || null, sort_order: count ?? 0 });
  if (error) { await supabase.storage.from('product-media').remove([path]); return { error: dbMessage(error, 'Não foi possível registrar a imagem.') }; }
  revalidatePath(`/vendedor/produtos/${productId}`);
  return { ok: 'Imagem adicionada.' };
}

export async function removerImagemAction(fd: FormData) {
  const ctx = await getSellerContext(str(fd, 'orgId'));
  const supabase = await createClient();
  const { data } = await supabase.from('product_images').select('storage_path, product_id').eq('id', str(fd, 'id')).maybeSingle();
  if (!data || !data.storage_path.startsWith(ctx.org.id + '/')) return;
  await supabase.from('product_images').delete().eq('id', str(fd, 'id'));
  await supabase.storage.from('product-media').remove([data.storage_path]);
  revalidatePath(`/vendedor/produtos/${data.product_id}`);
}

export async function enviarDocumentoAction(_: FormState, fd: FormData): Promise<FormState> {
  const ctx = await getSellerContext(str(fd, 'orgId'));
  if (!can(ctx.role, 'products.write')) return NOPERM;
  const file = fd.get('file'), productId = str(fd, 'productId'), kind = str(fd, 'kind').trim().slice(0, 100);
  if (!kind) return { fieldErrors: { kind: 'Informe o tipo do documento' } };
  if (!(file instanceof File) || file.size === 0 || file.size > 10 * 1024 * 1024) return { error: 'Envie um PDF/imagem de até 10 MB.' };
  const head = new Uint8Array(await file.slice(0, 4).arrayBuffer());
  const isPdf = head[0] === 0x25 && head[1] === 0x50 && head[2] === 0x44 && head[3] === 0x46;
  const isImg = Object.values(MAGIC).some((m) => m.every((b, i) => head[i] === b));
  if (!isPdf && !isImg) return { error: 'Formato inválido. Envie PDF, JPG, PNG ou WebP.' };
  const path = `${ctx.org.id}/${productId}/${crypto.randomUUID()}${isPdf ? '.pdf' : '.img'}`;
  const supabase = await createClient();
  const up = await supabase.storage.from('org-documents').upload(path, file, { contentType: isPdf ? 'application/pdf' : file.type });
  if (up.error) return { error: 'Falha ao enviar o documento.' };
  const { error } = await supabase.from('product_documents').insert({ product_id: productId, kind, number: str(fd, 'number').slice(0, 100) || null, storage_path: path, status: 'pending' });
  if (error) return { error: dbMessage(error, 'Não foi possível registrar o documento.') };
  revalidatePath(`/vendedor/produtos/${productId}`);
  return { ok: 'Documento enviado para análise da plataforma.' };
}

// ---------- SERVIÇOS ----------
export async function salvarServicoAction(_: FormState, fd: FormData): Promise<FormState> {
  const ctx = await getSellerContext(str(fd, 'orgId'));
  if (!can(ctx.role, 'services.write')) return NOPERM;
  const parsed = servicoSchema.safeParse(Object.fromEntries(fd));
  if (!parsed.success) return { fieldErrors: fe(parsed.error.issues) };
  const v = parsed.data, id = str(fd, 'serviceId');
  const row = { category_id: v.categoryId, title: v.title, description: v.description, price_cents: v.price, price_unit: v.priceUnit, city: v.city, state: v.state, availability: v.availability, service_conditions: v.conditions };
  const supabase = await createClient();
  if (id) {
    const { error } = await supabase.from('service_listings').update(row).eq('id', id).eq('organization_id', ctx.org.id);
    if (error) return { error: dbMessage(error, 'Não foi possível salvar o serviço.') };
    revalidatePath('/vendedor/servicos');
    return { ok: 'Serviço salvo.' };
  }
  const { error } = await supabase.from('service_listings').insert({ ...row, organization_id: ctx.org.id, status: 'draft' });
  if (error) return { error: dbMessage(error, 'Não foi possível criar o serviço.') };
  redirect(`/vendedor/servicos?org=${ctx.org.id}`);
}

export async function operarServicoAction(fd: FormData) {
  const ctx = await getSellerContext(str(fd, 'orgId'));
  if (!can(ctx.role, 'services.write')) return;
  const id = str(fd, 'id'), op = str(fd, 'op');
  const supabase = await createClient();
  const patch = op === 'pause' ? { status: 'paused' } : op === 'publish' ? { status: 'active' } : op === 'delete' ? { status: 'archived', deleted_at: new Date().toISOString() } : null;
  if (!patch) return;
  const { error } = await supabase.from('service_listings').update(patch).eq('id', id).eq('organization_id', ctx.org.id);
  revalidatePath('/vendedor/servicos');
  if (error) redirect(`/vendedor/servicos?org=${ctx.org.id}&erro=${encodeURIComponent(dbMessage(error, 'Não foi possível concluir a ação.'))}`);
}

// ---------- ENTREGA ----------
export async function salvarEntregaAction(_: FormState, fd: FormData): Promise<FormState> {
  const ctx = await getSellerContext(str(fd, 'orgId'));
  if (!can(ctx.role, 'shipping.manage')) return NOPERM;
  const parsed = entregaSchema.safeParse(Object.fromEntries(fd));
  if (!parsed.success) return { fieldErrors: fe(parsed.error.issues) };
  const v = parsed.data;
  const supabase = await createClient();
  const { error } = await supabase.from('shipping_options').insert({ store_id: ctx.store.id, method: v.method, name: v.name, price_cents: v.price, estimated_days: v.days, service_states: v.states });
  if (error) return { error: dbMessage(error, 'Não foi possível salvar a opção.') };
  revalidatePath('/vendedor/entrega');
  return { ok: 'Opção cadastrada.' };
}
export async function operarEntregaAction(fd: FormData) {
  const ctx = await getSellerContext(str(fd, 'orgId'));
  if (!can(ctx.role, 'shipping.manage')) return;
  const supabase = await createClient();
  const active = str(fd, 'op') === 'activate';
  await supabase.from('shipping_options').update({ active }).eq('id', str(fd, 'id')).eq('store_id', ctx.store.id);
  revalidatePath('/vendedor/entrega');
}

// ---------- LOJA ----------
export async function salvarLojaAction(_: FormState, fd: FormData): Promise<FormState> {
  const ctx = await getSellerContext(str(fd, 'orgId'));
  if (!can(ctx.role, 'org.manage')) return NOPERM;
  const name = str(fd, 'name').trim();
  if (name.length < 2) return { fieldErrors: { name: 'Informe o nome da loja' } };
  const state = str(fd, 'state').trim().toUpperCase();
  if (state && !/^[A-Z]{2}$/.test(state)) return { fieldErrors: { state: 'UF inválida' } };
  const supabase = await createClient();
  const { error } = await supabase.from('stores').update({ name, tagline: str(fd, 'tagline').slice(0, 160) || null, about: str(fd, 'about').slice(0, 4000) || null, city: str(fd, 'city').slice(0, 100) || null, state: state || null }).eq('id', ctx.store.id);
  if (error) return { error: dbMessage(error, 'Não foi possível salvar.') };
  revalidatePath('/vendedor/loja');
  return { ok: 'Loja atualizada.' };
}
