'use server';
import { authorizeAi, logAi, AiDenied } from '@/lib/ai/guard';
import { askModel, AiError } from '@/lib/ai/client';
import { ADMIN_SYSTEM, DESCRIPTION_SYSTEM, INSIGHTS_SYSTEM, REPLY_SYSTEM, SUMMARY_SYSTEM, wrap } from '@/lib/ai/prompts';
import { reportForModel, type Report } from '@/lib/ai/insights';
import { getSellerContext } from '@/lib/seller';
import { can, canAdmin, type PlatformRole } from '@/lib/rbac';
import { formatBRL } from '@/lib/br';
import type { FormState } from '../auth/actions';

const str = (fd: FormData, k: string) => String(fd.get(k) ?? '').trim();
const fail = (e: unknown): FormState => {
  if (e instanceof AiDenied || (e instanceof AiError && e.code === 'disabled')) return { error: e.message };
  if (e instanceof AiError) return { error: 'O assistente de IA está indisponível no momento. Tente novamente em instantes.' };
  throw e;     // erros inesperados (incl. redirects do Next) não são mascarados
};
const NOTE = '\n\n— Sugestão gerada por IA. Revise antes de usar.';

/** Rascunho de descrição: NUNCA grava; o texto volta para o vendedor revisar e salvar. */
export async function sugerirDescricaoAction(fd: FormData): Promise<FormState> {
  try {
    const ctx = await getSellerContext(str(fd, 'orgId'));
    if (!can(ctx.role, 'products.write')) return { error: 'Sem permissão.' };
    const name = str(fd, 'name'); if (name.length < 3) return { error: 'Informe o nome do produto antes de gerar a descrição.' };
    const { supabase, user } = await authorizeAi('product_description');
    const { data: cat } = str(fd, 'categoryId') ? await supabase.from('categories').select('name').eq('id', str(fd, 'categoryId')).maybeSingle() : { data: null };
    const facts = [`Nome: ${name}`, cat?.name && `Categoria: ${cat.name}`, str(fd, 'brand') && `Marca: ${str(fd, 'brand')}`, str(fd, 'manufacturer') && `Fabricante: ${str(fd, 'manufacturer')}`, str(fd, 'unit') && `Unidade de venda: ${str(fd, 'unit')}`, str(fd, 'current') && `Texto atual (melhorar): ${str(fd, 'current')}`].filter(Boolean).join('\n');
    const out = await askModel({ system: DESCRIPTION_SYSTEM, user: wrap('produto', facts, 2000), maxTokens: 600 });
    await logAi(supabase, { userId: user.id, orgId: ctx.org.id, feature: 'product_description', prompt: `descrição de "${name.slice(0, 80)}"`, response: out, scope: { org_id: ctx.org.id, fields: ['name', 'category', 'brand', 'manufacturer'] } });
    return { ok: out };
  } catch (e) { return fail(e); }
}

export async function analisarVendasAction(_: FormState, fd: FormData): Promise<FormState> {
  try {
    const ctx = await getSellerContext(str(fd, 'orgId'));
    if (!can(ctx.role, 'reports.read')) return { error: 'Sem permissão.' };
    const { supabase, user } = await authorizeAi('seller_insights');
    const to = new Date(), from = new Date(Date.now() - 30 * 86_400_000);
    const { data, error } = await supabase.rpc('seller_report', { p_org: ctx.org.id, p_from: from.toISOString().slice(0, 10), p_to: to.toISOString().slice(0, 10) });
    if (error) return { error: error.code === 'P0001' ? error.message : 'Não foi possível carregar os indicadores.' };
    const out = await askModel({ system: INSIGHTS_SYSTEM, user: wrap('indicadores_30_dias', reportForModel(data as Report), 5000), maxTokens: 900 });
    await logAi(supabase, { userId: user.id, orgId: ctx.org.id, feature: 'seller_insights', prompt: 'análise de 30 dias', response: out, scope: { org_id: ctx.org.id, period_days: 30, kind: 'aggregates_only' } });
    return { ok: out + NOTE };
  } catch (e) { return fail(e); }
}

async function negotiation(quoteId: string, side: 'buyer' | 'seller') {
  const { supabase, user } = await authorizeAi(side === 'seller' ? 'quote_reply' : 'quote_summary');
  const { data: q } = await supabase.from('quotes').select('id, status, description, seller_org_id, delivery_city, delivery_state, needed_by, quote_items(description, quantity, unit)').eq('id', quoteId).maybeSingle();   // RLS: só as partes
  if (!q) throw new AiDenied('auth', 'Orçamento não encontrado.');
  const [{ data: props }, { data: conv }] = await Promise.all([
    supabase.from('quote_proposals').select('version, author_side, total_cents, payment_terms, delivery_terms, availability, valid_until, status, notes').eq('quote_id', quoteId).order('version'),
    supabase.from('conversations').select('id').eq('quote_id', quoteId).maybeSingle(),
  ]);
  const { data: msgs } = conv ? await supabase.from('messages').select('sender_id, body, created_at').eq('conversation_id', conv.id).order('created_at', { ascending: false }).limit(30) : { data: [] };
  const text = [
    `Status: ${q.status}`, `Pedido: ${q.description}`, `Itens: ${(q.quote_items as any[]).map((i) => `${i.quantity} ${i.unit} ${i.description}`).join('; ')}`,
    q.delivery_city ? `Entrega: ${q.delivery_city}/${q.delivery_state}` : '', q.needed_by ? `Necessário até: ${q.needed_by}` : '',
    'Propostas:', ...(props ?? []).map((p) => `v${p.version} (${p.author_side === 'seller' ? 'vendedor' : 'comprador'}) ${formatBRL(p.total_cents)}; pagamento: ${p.payment_terms ?? '-'}; entrega: ${p.delivery_terms ?? '-'}; disponibilidade: ${p.availability ?? '-'}; validade ${p.valid_until}; ${p.status}; obs: ${p.notes ?? '-'}`),
    'Mensagens (da mais antiga para a mais nova):', ...[...(msgs ?? [])].reverse().map((m) => `${m.sender_id === user.id ? 'Eu' : 'Outra parte'}: ${m.body}`),
  ].filter(Boolean).join('\n');
  return { supabase, user, text, orgId: q.seller_org_id, n: (msgs ?? []).length };
}
export async function resumirNegociacaoAction(_: FormState, fd: FormData): Promise<FormState> {
  try {
    const r = await negotiation(str(fd, 'quoteId'), 'buyer');
    const out = await askModel({ system: SUMMARY_SYSTEM, user: wrap('negociacao', r.text, 7000), maxTokens: 500 });
    await logAi(r.supabase, { userId: r.user.id, feature: 'quote_summary', prompt: 'resumo de negociação', response: out, scope: { quote_id: str(fd, 'quoteId'), messages: r.n } });
    return { ok: out + NOTE };
  } catch (e) { return fail(e); }
}
export async function sugerirRespostaAction(_: FormState, fd: FormData): Promise<FormState> {
  try {
    const r = await negotiation(str(fd, 'quoteId'), 'seller');
    const out = await askModel({ system: REPLY_SYSTEM, user: wrap('negociacao', r.text, 7000), maxTokens: 400 });
    await logAi(r.supabase, { userId: r.user.id, feature: 'quote_reply', prompt: 'rascunho de resposta', response: out, scope: { quote_id: str(fd, 'quoteId'), messages: r.n, sent_automatically: false } });
    return { ok: out + NOTE + '\n(Copie, edite e envie você mesmo na conversa.)' };
  } catch (e) { return fail(e); }
}

export async function sugestoesAdminAction(): Promise<FormState> {
  try {
    const { supabase, user } = await authorizeAi('admin_suggestions');
    const { data: roles } = await supabase.from('platform_staff').select('role').eq('user_id', user.id);
    if (!canAdmin((roles ?? []).map((r) => r.role as PlatformRole), 'dashboard')) return { error: 'Sem permissão.' };
    const { data, error } = await supabase.rpc('admin_dashboard');
    if (error || !data) return { error: 'Não foi possível carregar os indicadores.' };
    const { orders_by_day: _o, ...agg } = data as Record<string, unknown>;
    const out = await askModel({ system: ADMIN_SYSTEM, user: wrap('indicadores_plataforma', JSON.stringify(agg), 4000), maxTokens: 800 });
    await logAi(supabase, { userId: user.id, feature: 'admin_suggestions', prompt: 'sugestões administrativas', response: out, scope: { kind: 'platform_aggregates_only' } });
    return { ok: out + NOTE };
  } catch (e) { return fail(e); }
}
