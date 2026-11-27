'use server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { dbMessage } from '@/lib/seller';
import { orcamentoSchema, propostaSchema } from '@/lib/schemas';
import type { FormState } from '../auth/actions';

const fe = (issues: { path: PropertyKey[]; message: string }[]) => { const o: Record<string, string> = {}; for (const i of issues) { const k = String(i.path[0] ?? ''); if (k && !o[k]) o[k] = i.message; } return o; };
const str = (fd: FormData, k: string) => String(fd.get(k) ?? '');
const ATT_OK = new Set(['application/pdf', 'image/jpeg', 'image/png', 'image/webp']);
const MAGIC: [string, number[]][] = [['application/pdf', [0x25, 0x50, 0x44, 0x46]], ['image/jpeg', [0xff, 0xd8, 0xff]], ['image/png', [0x89, 0x50, 0x4e, 0x47]], ['image/webp', [0x52, 0x49, 0x46, 0x46]]];

async function attach(quoteId: string, files: File[]): Promise<string | null> {
  const supabase = await createClient();
  for (const f of files.slice(0, 5)) {
    if (f.size === 0) continue;
    if (!ATT_OK.has(f.type) || f.size > 10 * 1024 * 1024) return 'Anexos: use PDF, JPG, PNG ou WebP de até 10 MB.';
    const head = new Uint8Array(await f.slice(0, 4).arrayBuffer());
    const m = MAGIC.find(([t]) => t === f.type);
    if (!m || !m[1].every((b, i) => head[i] === b)) return `O arquivo “${f.name}” não é um ${f.type} válido.`;
    const ext = f.type === 'application/pdf' ? 'pdf' : f.type === 'image/png' ? 'png' : f.type === 'image/webp' ? 'webp' : 'jpg';
    const path = `${quoteId}/${crypto.randomUUID()}.${ext}`;
    const up = await supabase.storage.from('quote-files').upload(path, f, { contentType: f.type });
    if (up.error) return 'Falha ao enviar um anexo.';
    const r = await supabase.rpc('add_quote_attachment', { p_quote: quoteId, p_path: path, p_name: f.name.replace(/[^\w.\- ]/g, '_') });
    if (r.error) return dbMessage(r.error, 'Falha ao registrar anexo.');
  }
  return null;
}

export async function solicitarOrcamentoAction(_: FormState, fd: FormData): Promise<FormState> {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: 'Entre na sua conta para solicitar orçamento.' };
  const parsed = orcamentoSchema.safeParse(Object.fromEntries(fd));
  if (!parsed.success) return { fieldErrors: fe(parsed.error.issues) };
  const v = parsed.data;
  const { data, error } = await supabase.rpc('request_quote', {
    p_seller_org: v.sellerOrgId, p_product: v.productId, p_service: v.serviceId, p_description: v.description, p_city: v.city ?? null, p_state: v.state ?? null,
    p_needed_by: v.neededBy, p_items: [{ description: v.itemDescription, quantity: v.quantity, unit: v.unit, product_id: v.productId }], p_buyer_org: v.buyerOrgId,
  });
  if (error) return { error: dbMessage(error, 'Não foi possível enviar a solicitação.') };
  const files = fd.getAll('files').filter((f): f is File => f instanceof File && f.size > 0);
  const attErr = files.length ? await attach(data as string, files) : null;
  redirect(`/conta/orcamentos/${data}${attErr ? '?aviso=' + encodeURIComponent('Solicitação enviada, mas: ' + attErr) : '?novo=1'}`);
}

export async function enviarPropostaAction(_: FormState, fd: FormData): Promise<FormState> {
  const parsed = propostaSchema.safeParse(Object.fromEntries(fd));
  if (!parsed.success) return { fieldErrors: fe(parsed.error.issues) };
  const v = parsed.data;
  const supabase = await createClient();
  const { error } = await supabase.rpc('submit_proposal', { p_quote: v.quoteId, p_total_cents: v.total, p_payment_terms: v.paymentTerms, p_delivery_terms: v.deliveryTerms, p_availability: v.availability, p_valid_until: new Date(Date.now() + v.validDays * 86_400_000).toISOString(), p_notes: v.notes });
  if (error) return { error: dbMessage(error, 'Não foi possível enviar a proposta.') };
  revalidatePath('/', 'layout');
  return { ok: 'Proposta enviada.' };
}

export async function responderPropostaAction(fd: FormData) {
  const supabase = await createClient();
  const back = str(fd, 'back');
  const { error } = await supabase.rpc('respond_proposal', { p_proposal: str(fd, 'proposalId'), p_accept: str(fd, 'decision') === 'accept' });
  revalidatePath('/', 'layout');
  redirect(safe(back) + (error ? `${back.includes('?') ? '&' : '?'}erro=${encodeURIComponent(dbMessage(error, 'Não foi possível registrar a resposta.'))}` : ''));
}

export async function statusOrcamentoAction(fd: FormData) {
  const supabase = await createClient();
  const status = str(fd, 'status'); const back = str(fd, 'back');
  const { error } = await supabase.rpc('set_quote_status', { p_quote: str(fd, 'quoteId'), p_status: status });
  revalidatePath('/', 'layout');
  redirect(safe(back) + (error ? `${back.includes('?') ? '&' : '?'}erro=${encodeURIComponent(dbMessage(error, 'Operação não permitida.'))}` : ''));
}

export async function enviarMensagemAction(_: FormState, fd: FormData): Promise<FormState> {
  const body = str(fd, 'body').trim();
  if (!body) return { fieldErrors: { body: 'Digite uma mensagem' } };
  if (body.length > 4000) return { fieldErrors: { body: 'Máximo de 4000 caracteres' } };
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: 'Sessão expirada.' };
  const { error } = await supabase.from('messages').insert({ conversation_id: str(fd, 'conversationId'), sender_id: user.id, body });
  if (error) return { error: dbMessage(error, 'Não foi possível enviar a mensagem.') };
  revalidatePath('/', 'layout');
  return { ok: 'Enviada.' };
}

export async function anexarAction(_: FormState, fd: FormData): Promise<FormState> {
  const files = fd.getAll('files').filter((f): f is File => f instanceof File && f.size > 0);
  if (!files.length) return { error: 'Selecione um arquivo.' };
  const err = await attach(str(fd, 'quoteId'), files);
  revalidatePath('/', 'layout');
  return err ? { error: err } : { ok: 'Anexo enviado.' };
}

function safe(p: string) { return p.startsWith('/') && !p.startsWith('//') ? p : '/conta/orcamentos'; }
