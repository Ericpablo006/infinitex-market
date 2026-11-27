'use server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { dbMessage } from '@/lib/seller';
import { parseBRLToCents } from '@/lib/br';
import { requireAdmin } from '@/lib/admin';
import { getProvider } from '@/lib/payments';
import type { FormState } from '../auth/actions';

const str = (fd: FormData, k: string) => String(fd.get(k) ?? '').trim();
const back = (path: string, erro?: string) => redirect(path + (erro ? `?erro=${encodeURIComponent(erro)}` : ''));
const int = (v: string, min: number, max: number) => { const n = Number(v); return Number.isInteger(n) && n >= min && n <= max ? n : null; };

// Cada ação confere o papel no servidor E o banco confere de novo (RLS/RPC). Nunca depender só da interface.
export async function empresaStatusAction(fd: FormData) {
  await requireAdmin('empresas');
  const { error } = await (await createClient()).rpc('set_organization_status', { p_org: str(fd, 'id'), p_status: str(fd, 'status'), p_reason: str(fd, 'reason') || null });
  revalidatePath('/admin/empresas'); back('/admin/empresas', error ? dbMessage(error, 'Operação não permitida.') : undefined);
}
export async function papelAction(fd: FormData) {
  await requireAdmin('papeis');
  const op = str(fd, 'op'); const supabase = await createClient();
  const { error } = await supabase.rpc(op === 'revoke' ? 'revoke_platform_role' : 'grant_platform_role', { p_user: str(fd, 'userId'), p_role: str(fd, 'role') });
  revalidatePath('/admin/usuarios'); back('/admin/usuarios', error ? dbMessage(error, 'Operação não permitida.') : undefined);
}
export async function anuncioAction(fd: FormData) {
  await requireAdmin('empresas');
  const supabase = await createClient(); const table = str(fd, 'kind') === 'service' ? 'service_listings' : 'products'; const id = str(fd, 'id'); const op = str(fd, 'op');
  const patch = op === 'feature' ? { featured: true } : op === 'unfeature' ? { featured: false } : op === 'pause' ? { status: 'paused' } : null;
  const { error } = patch && !(table === 'service_listings' && 'featured' in patch) ? await supabase.from(table).update(patch).eq('id', id) : { error: { message: 'Operação inválida', code: 'P0001' } };
  revalidatePath('/admin/anuncios'); back('/admin/anuncios', error ? dbMessage(error, 'Operação não permitida.') : undefined);
}
export async function categoriaAction(_: FormState, fd: FormData): Promise<FormState> {
  await requireAdmin('empresas');
  const name = str(fd, 'name'); if (name.length < 2) return { fieldErrors: { name: 'Informe o nome' } };
  const slug = name.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const { error } = await (await createClient()).from('categories').insert({ name, slug, parent_id: str(fd, 'parent') || null, is_service: fd.get('is_service') === 'on', requires_documentation: fd.get('requires_documentation') === 'on', documentation_hint: str(fd, 'hint') || null });
  if (error) return { error: error.code === '23505' ? 'Já existe categoria com este nome.' : dbMessage(error, 'Não foi possível salvar.') };
  revalidatePath('/admin/categorias'); return { ok: 'Categoria criada.' };
}
export async function categoriaToggleAction(fd: FormData) {
  await requireAdmin('empresas');
  const { error } = await (await createClient()).from('categories').update({ active: str(fd, 'active') === 'true' }).eq('id', str(fd, 'id'));
  revalidatePath('/admin/categorias'); back('/admin/categorias', error ? 'Operação não permitida.' : undefined);
}
export async function reembolsoAction(fd: FormData) {
  await requireAdmin('financeiro');
  const supabase = await createClient(); const id = str(fd, 'id'); const reason = str(fd, 'reason');
  if (reason.length < 5) back('/admin/financeiro', 'Informe o motivo do reembolso.');
  // 1) devolve o dinheiro no provedor (quando houver); 2) só então ajusta o razão/pedido. O webhook PAYMENT_REFUNDED é idempotente com este passo.
  const { data: pay } = await supabase.from('payments').select('provider, provider_payment_id, amount_cents, status').eq('id', id).maybeSingle();
  if (!pay || pay.status !== 'paid') back('/admin/financeiro', 'Pagamento não está pago.');
  const provider = getProvider();
  if (provider.refund && pay!.provider === provider.name && pay!.provider_payment_id) {
    try { await provider.refund(pay!.provider_payment_id, pay!.amount_cents, reason); }
    catch (e) { back('/admin/financeiro', `O provedor recusou o reembolso: ${(e as Error).message}`); }
  }
  const { error } = await supabase.rpc('staff_refund', { p_payment: id, p_reason: reason });
  revalidatePath('/admin/financeiro'); back('/admin/financeiro', error ? dbMessage(error, 'Reembolso não permitido.') : undefined);
}
export async function repasseAction(fd: FormData) {
  await requireAdmin('financeiro');
  const supabase = await createClient(); const op = str(fd, 'op');
  const { error } = op === 'pay' ? await supabase.rpc('staff_process_payout', { p_payout: str(fd, 'id'), p_reference: str(fd, 'reason') })
    : await supabase.rpc('staff_set_payout_status', { p_payout: str(fd, 'id'), p_status: op, p_reason: str(fd, 'reason') });
  revalidatePath('/admin/financeiro'); back('/admin/financeiro', error ? dbMessage(error, 'Operação não permitida.') : undefined);
}
export async function regraComissaoAction(_: FormState, fd: FormData): Promise<FormState> {
  await requireAdmin('financeiro');
  const scope = str(fd, 'scope'); const pct = Number(str(fd, 'pct').replace(',', '.')); const delay = int(str(fd, 'delay'), 0, 180);
  if (!['global', 'category', 'organization'].includes(scope)) return { error: 'Escopo inválido.' };
  if (!isFinite(pct) || pct < 0 || pct > 100) return { fieldErrors: { pct: 'Informe de 0 a 100' } };
  if (delay === null) return { fieldErrors: { delay: 'Informe de 0 a 180 dias' } };
  const row = { scope, rate_bps: Math.round(pct * 100), payout_delay_days: delay, category_id: scope === 'category' ? str(fd, 'target') || null : null, organization_id: scope === 'organization' ? str(fd, 'target') || null : null, note: str(fd, 'note') || null };
  if ((scope === 'category' && !row.category_id) || (scope === 'organization' && !row.organization_id)) return { fieldErrors: { target: 'Selecione o alvo da regra' } };
  const { error } = await (await createClient()).from('commission_rules').insert(row);
  if (error) return { error: dbMessage(error, 'Não foi possível criar a regra.') };
  revalidatePath('/admin/financeiro'); return { ok: 'Nova versão da regra criada. A anterior foi encerrada; pedidos existentes mantêm as condições contratadas.' };
}
export async function planoAction(fd: FormData) {
  await requireAdmin('empresas');
  const price = parseBRLToCents(str(fd, 'price')); const lim = int(str(fd, 'limit'), 1, 100000);
  if (price === null || price < 0 || lim === null) back('/admin/planos', 'Valores inválidos.');
  const { error } = await (await createClient()).from('plans').update({ price_cents: price!, max_active_listings: lim!, active: fd.get('active') === 'on' }).eq('code', str(fd, 'code'));
  revalidatePath('/admin/planos'); back('/admin/planos', error ? dbMessage(error, 'Operação não permitida.') : undefined);
}
export async function cupomAction(_: FormState, fd: FormData): Promise<FormState> {
  await requireAdmin('empresas');
  const code = str(fd, 'code').toUpperCase(); const type = str(fd, 'type');
  if (!/^[A-Z0-9_-]{3,30}$/.test(code)) return { fieldErrors: { code: 'Use 3 a 30 letras/números' } };
  const value = type === 'percent' ? int(str(fd, 'value'), 1, 100) : (parseBRLToCents(str(fd, 'value')) ?? null);
  if (!value || value <= 0) return { fieldErrors: { value: 'Valor inválido' } };
  const until = str(fd, 'until');
  const { error } = await (await createClient()).from('coupons').insert({ code, discount_type: type === 'percent' ? 'percent' : 'fixed', discount_value: value, funded_by: 'platform', min_subtotal_cents: parseBRLToCents(str(fd, 'min') || '0') ?? 0, max_uses: int(str(fd, 'max'), 1, 1_000_000), valid_until: until ? new Date(until + 'T23:59:59-03:00').toISOString() : null });
  if (error) return { error: error.code === '23505' ? 'Já existe um cupom com este código.' : dbMessage(error, 'Não foi possível criar.') };
  revalidatePath('/admin/cupons'); return { ok: 'Cupom criado.' };
}
export async function cupomToggleAction(fd: FormData) {
  await requireAdmin('empresas');
  await (await createClient()).from('coupons').update({ active: str(fd, 'active') === 'true' }).eq('id', str(fd, 'id')); revalidatePath('/admin/cupons'); redirect('/admin/cupons');
}
export async function avaliacaoAction(fd: FormData) {
  await requireAdmin('suporte');
  const { error } = await (await createClient()).from('reviews').update({ status: str(fd, 'decision') === 'approve' ? 'approved' : 'rejected' }).eq('id', str(fd, 'id'));
  revalidatePath('/admin/avaliacoes'); back('/admin/avaliacoes', error ? 'Operação não permitida.' : undefined);
}
export async function lgpdAction(fd: FormData) {
  await requireAdmin('suporte');
  const status = str(fd, 'status'); if (!['in_progress', 'completed', 'rejected'].includes(status)) back('/admin/lgpd', 'Status inválido.');
  const { error } = await (await createClient()).from('data_requests').update({ status, resolved_at: status === 'in_progress' ? null : new Date().toISOString(), resolved_by: (await requireAdmin('suporte')).userId }).eq('id', str(fd, 'id'));
  revalidatePath('/admin/lgpd'); back('/admin/lgpd', error ? 'Operação não permitida.' : undefined);
}
export async function transportadoraAction(_: FormState, fd: FormData): Promise<FormState> {
  await requireAdmin('empresas');
  const name = str(fd, 'name'); const tpl = str(fd, 'tpl') || null;
  if (name.length < 2) return { fieldErrors: { name: 'Informe o nome' } };
  if (tpl && !(tpl.startsWith('https://') && tpl.includes('{code}'))) return { fieldErrors: { tpl: 'Use uma URL https:// contendo {code}' } };
  const { error } = await (await createClient()).from('carriers').insert({ name, tracking_url_template: tpl });
  if (error) return { error: error.code === '23505' ? 'Transportadora já cadastrada.' : dbMessage(error, 'Não foi possível salvar.') };
  revalidatePath('/admin/configuracoes'); return { ok: 'Transportadora cadastrada.' };
}
