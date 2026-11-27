'use server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { dbMessage } from '@/lib/seller';
import type { FormState } from './auth/actions';

const str = (fd: FormData, k: string) => String(fd.get(k) ?? '');
const KINDS = ['support', 'dispute', 'return', 'refund', 'complaint'];

export async function abrirChamadoAction(_: FormState, fd: FormData): Promise<FormState> {
  const kind = str(fd, 'kind'); if (!KINDS.includes(kind)) return { fieldErrors: { kind: 'Selecione o tipo' } };
  const { data, error } = await (await createClient()).rpc('open_ticket', { p_seller_order: str(fd, 'sellerOrderId') || null, p_kind: kind, p_subject: str(fd, 'subject'), p_description: str(fd, 'description') });
  if (error) return { error: dbMessage(error, 'Não foi possível abrir o chamado.') };
  redirect(`/conta/suporte/${data}`);
}
export async function responderChamadoAction(_: FormState, fd: FormData): Promise<FormState> {
  const { error } = await (await createClient()).rpc('post_ticket_message', { p_ticket: str(fd, 'ticketId'), p_body: str(fd, 'body') });
  if (error) return { error: dbMessage(error, 'Não foi possível enviar.') };
  revalidatePath('/', 'layout'); return { ok: 'Mensagem enviada.' };
}
export async function atualizarChamadoAction(_: FormState, fd: FormData): Promise<FormState> {
  const { error } = await (await createClient()).rpc('staff_update_ticket', { p_ticket: str(fd, 'ticketId'), p_status: str(fd, 'status'), p_resolution: str(fd, 'resolution') || null });
  if (error) return { error: dbMessage(error, 'Não foi possível atualizar.') };
  revalidatePath('/', 'layout'); return { ok: 'Chamado atualizado.' };
}
