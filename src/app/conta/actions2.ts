'use server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { dbMessage } from '@/lib/seller';
import { enderecoSchema, redefinirSchema } from '@/lib/schemas';
import { onlyDigits } from '@/lib/br';
import type { FormState } from '../auth/actions';

const fe = (issues: { path: PropertyKey[]; message: string }[]) => { const o: Record<string, string> = {}; for (const i of issues) { const k = String(i.path[0] ?? ''); if (k && !o[k]) o[k] = i.message; } return o; };
const str = (fd: FormData, k: string) => String(fd.get(k) ?? '');
async function me() { const s = await createClient(); const { data: { user } } = await s.auth.getUser(); return { s, user }; }

export async function salvarEnderecoAction(_: FormState, fd: FormData): Promise<FormState> {
  const { s, user } = await me(); if (!user) return { error: 'Sessão expirada.' };
  const p = enderecoSchema.safeParse(Object.fromEntries(fd)); if (!p.success) return { fieldErrors: fe(p.error.issues) };
  const v = p.data;
  const { count } = await s.from('addresses').select('id', { count: 'exact', head: true }).eq('owner_user_id', user.id).is('deleted_at', null);
  const { error } = await s.from('addresses').insert({ owner_user_id: user.id, recipient: v.recipient, cep: onlyDigits(v.cep), street: v.street, number: v.number, complement: v.complement, district: v.district, city: v.city, state: v.state, is_default: (count ?? 0) === 0 });
  if (error) return { error: dbMessage(error, 'Não foi possível salvar o endereço.') };
  revalidatePath('/conta/enderecos'); return { ok: 'Endereço salvo.' };
}
export async function operarEnderecoAction(fd: FormData) {
  const { s, user } = await me(); if (!user) return;
  const id = str(fd, 'id');
  if (str(fd, 'op') === 'delete') await s.from('addresses').update({ deleted_at: new Date().toISOString(), is_default: false }).eq('id', id).eq('owner_user_id', user.id);
  else { await s.from('addresses').update({ is_default: false }).eq('owner_user_id', user.id); await s.from('addresses').update({ is_default: true }).eq('id', id).eq('owner_user_id', user.id); }
  revalidatePath('/conta/enderecos');
}

export async function favoritoAction(fd: FormData) {
  const { s, user } = await me();
  const back = str(fd, 'back'); const safe = back.startsWith('/') && !back.startsWith('//') ? back : '/conta/favoritos';
  if (!user) redirect('/login?next=' + encodeURIComponent(safe));
  const kind = str(fd, 'kind'), id = str(fd, 'id'); const col = kind === 'service' ? 'service_id' : 'product_id';
  const { data } = await s.from('favorites').select('user_id').eq('user_id', user.id).eq(col, id).maybeSingle();
  if (data) await s.from('favorites').delete().eq('user_id', user.id).eq(col, id); else await s.from('favorites').insert({ user_id: user.id, [col]: id });
  revalidatePath(safe); redirect(safe);
}

export async function avaliarAction(_: FormState, fd: FormData): Promise<FormState> {
  const { s, user } = await me(); if (!user) return { error: 'Sessão expirada.' };
  const rating = Number(str(fd, 'rating')); const comment = str(fd, 'comment').trim().slice(0, 2000);
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) return { fieldErrors: { rating: 'Escolha de 1 a 5' } };
  const { error } = await s.from('reviews').insert({ user_id: user.id, product_id: str(fd, 'productId'), seller_order_id: str(fd, 'sellerOrderId') || null, rating, comment: comment || null });
  if (error) return { error: error.message.includes('entregue') ? error.message : error.code === '23505' ? 'Você já avaliou este produto.' : 'Não foi possível enviar a avaliação.' };
  revalidatePath('/conta/avaliacoes'); return { ok: 'Avaliação enviada para moderação.' };
}

export async function lerNotificacoesAction() { const { s, user } = await me(); if (!user) return; await s.from('notifications').update({ read_at: new Date().toISOString() }).eq('user_id', user.id).is('read_at', null); revalidatePath('/', 'layout'); }

export async function alterarSenhaAction(_: FormState, fd: FormData): Promise<FormState> {
  const { s, user } = await me(); if (!user) return { error: 'Sessão expirada.' };
  const p = redefinirSchema.safeParse({ password: str(fd, 'password') }); if (!p.success) return { fieldErrors: fe(p.error.issues) };
  const { error } = await s.auth.updateUser({ password: p.data.password });
  return error ? { error: 'Não foi possível alterar a senha. Tente novamente.' } : { ok: 'Senha alterada.' };
}
export async function encerrarOutrasSessoesAction(_: FormState): Promise<FormState> {
  const { s } = await me(); const { error } = await s.auth.signOut({ scope: 'others' });
  return error ? { error: 'Não foi possível encerrar as outras sessões.' } : { ok: 'Todas as outras sessões foram encerradas.' };
}

export async function salvarPreferenciasAction(_: FormState, fd: FormData): Promise<FormState> {
  const { s, user } = await me(); if (!user) return { error: 'Sessão expirada.' };
  const prefs = { email_quotes: fd.get('email_quotes') === 'on', email_orders: fd.get('email_orders') === 'on' };
  const marketing = fd.get('marketing') === 'on'; const ai = fd.get('ai_processing') === 'on';
  const [a, b, c] = await Promise.all([s.from('profiles').update({ preferences: prefs }).eq('id', user.id), s.from('consents').insert({ user_id: user.id, kind: 'marketing', version: '2026-01', granted: marketing }), s.from('consents').insert({ user_id: user.id, kind: 'ai_processing', version: '2026-01', granted: ai })]);
  return a.error || b.error || c.error ? { error: 'Não foi possível salvar.' } : { ok: 'Preferências salvas.' };
}
export async function solicitarDadosAction(_: FormState, fd: FormData): Promise<FormState> {
  const { s, user } = await me(); if (!user) return { error: 'Sessão expirada.' };
  const kind = str(fd, 'kind'); if (!['access', 'correction', 'deletion', 'portability', 'revoke_consent'].includes(kind)) return { fieldErrors: { kind: 'Selecione o tipo' } };
  const { error } = await s.from('data_requests').insert({ user_id: user.id, kind, details: str(fd, 'details').slice(0, 2000) || null, status: 'open' });
  if (error) return { error: 'Não foi possível registrar a solicitação.' };
  revalidatePath('/conta/preferencias'); return { ok: 'Solicitação registrada. Responderemos no prazo legal.' };
}
