'use server';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { isSupabaseConfigured, siteUrl } from '@/lib/env';
import { cadastroSchema, loginSchema, recuperarSchema, redefinirSchema } from '@/lib/schemas';
import { onlyDigits } from '@/lib/br';
import { rateLimit } from '@/lib/ratelimit';
import { createHash } from 'node:crypto';
import { logSecurityEvent } from '@/lib/admin';

export type FormState = { error?: string; fieldErrors?: Record<string, string>; ok?: string };
const TERMS_VERSION = '2026-01';
const NOT_CONFIGURED: FormState = { error: 'O backend ainda não foi configurado (variáveis do Supabase ausentes). Veja o README.' };

function fieldErrors(issues: { path: PropertyKey[]; message: string }[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const i of issues) { const k = String(i.path[0] ?? ''); if (k && !out[k]) out[k] = i.message; }
  return out;
}
async function clientIp() { const h = await headers(); return h.get('x-forwarded-for')?.split(',')[0]?.trim() ?? 'local'; }
function safeNext(n: FormDataEntryValue | null) { const s = typeof n === 'string' ? n : ''; return s.startsWith('/') && !s.startsWith('//') ? s : '/conta'; }

export async function loginAction(_: FormState, fd: FormData): Promise<FormState> {
  if (!isSupabaseConfigured()) return NOT_CONFIGURED;
  const parsed = loginSchema.safeParse(Object.fromEntries(fd));
  if (!parsed.success) return { fieldErrors: fieldErrors(parsed.error.issues) };
  const rl = rateLimit(`login:${await clientIp()}:${parsed.data.email}`, 5, 60_000);
  if (!rl.ok) { await logSecurityEvent('login_rate_limited', {}, await clientIp()); return { error: `Muitas tentativas. Aguarde ${Math.ceil(rl.retryAfterMs / 1000)}s e tente novamente.` }; }
  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword(parsed.data);
  const ip = await clientIp();
  const emailHash = createHash('sha256').update(parsed.data.email).digest('hex').slice(0, 16);   // não grava o e-mail em claro
  if (error) await logSecurityEvent('login_failed', { email_hash: emailHash }, ip); else await logSecurityEvent('login_success', { email_hash: emailHash }, ip);
  if (error) return { error: error.message.toLowerCase().includes('confirm') ? 'Confirme seu e-mail antes de entrar. Verifique sua caixa de entrada.' : 'E-mail ou senha incorretos.' };
  redirect(safeNext(fd.get('next')));
}

export async function cadastroAction(_: FormState, fd: FormData): Promise<FormState> {
  if (!isSupabaseConfigured()) return NOT_CONFIGURED;
  const parsed = cadastroSchema.safeParse(Object.fromEntries(fd));
  if (!parsed.success) return { fieldErrors: fieldErrors(parsed.error.issues) };
  const rl = rateLimit(`signup:${await clientIp()}`, 5, 10 * 60_000);
  if (!rl.ok) return { error: 'Muitas tentativas de cadastro. Tente novamente em alguns minutos.' };
  const v = parsed.data;
  const supabase = await createClient();
  const { error } = await supabase.auth.signUp({
    email: v.email, password: v.password,
    options: {
      emailRedirectTo: `${siteUrl()}/auth/callback?next=/conta`,
      data: { full_name: v.fullName, person_type: v.personType, document: onlyDigits(v.document), phone: onlyDigits(v.phone), terms_version: TERMS_VERSION },
    },
  });
  if (error) return { error: 'Não foi possível concluir o cadastro. Verifique os dados ou tente recuperar a senha se já possui conta.' };
  // Mensagem idêntica para e-mail novo ou existente (evita enumeração de contas)
  return { ok: 'Cadastro recebido! Enviamos um link de confirmação para o seu e-mail. Confirme para ativar a conta.' };
}

export async function recuperarAction(_: FormState, fd: FormData): Promise<FormState> {
  if (!isSupabaseConfigured()) return NOT_CONFIGURED;
  const parsed = recuperarSchema.safeParse(Object.fromEntries(fd));
  if (!parsed.success) return { fieldErrors: fieldErrors(parsed.error.issues) };
  const rl = rateLimit(`recover:${await clientIp()}`, 3, 10 * 60_000);
  if (!rl.ok) return { error: 'Muitas solicitações. Tente novamente em alguns minutos.' };
  const supabase = await createClient();
  await supabase.auth.resetPasswordForEmail(parsed.data.email, { redirectTo: `${siteUrl()}/auth/callback?next=/redefinir-senha` });
  return { ok: 'Se o e-mail estiver cadastrado, você receberá as instruções para redefinir a senha.' };
}

export async function redefinirAction(_: FormState, fd: FormData): Promise<FormState> {
  if (!isSupabaseConfigured()) return NOT_CONFIGURED;
  const parsed = redefinirSchema.safeParse(Object.fromEntries(fd));
  if (!parsed.success) return { fieldErrors: fieldErrors(parsed.error.issues) };
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) return { error: 'Link expirado ou inválido. Solicite uma nova recuperação de senha.' };
  const { error } = await supabase.auth.updateUser({ password: parsed.data.password });
  if (error) return { error: 'Não foi possível redefinir a senha. Tente novamente.' };
  redirect('/conta?senha=ok');
}
