import { createClient } from '@/lib/supabase/server';
import { rateLimit } from '@/lib/ratelimit';
import { aiEnabled } from './client';

export class AiDenied extends Error { constructor(public code: 'disabled' | 'auth' | 'consent' | 'limit', msg: string) { super(msg); } }
const DAILY_CAP = 100;

/** Porta de entrada de toda função de IA: IA ligada, usuário autenticado, consentimento LGPD vigente e limites de uso. */
export async function authorizeAi(feature: string) {
  if (!aiEnabled()) throw new AiDenied('disabled', 'O assistente de IA ainda não está ativado neste ambiente.');
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new AiDenied('auth', 'Entre na sua conta para usar o assistente de IA.');
  const { data: c } = await supabase.from('consents').select('granted').eq('kind', 'ai_processing').order('created_at', { ascending: false }).limit(1).maybeSingle();
  if (!c?.granted) throw new AiDenied('consent', 'Para usar a IA, autorize o tratamento por IA em Minha conta → Preferências e privacidade.');
  if (!rateLimit(`ai:${user.id}`, 15, 3_600_000).ok) throw new AiDenied('limit', 'Limite de uso por hora atingido. Tente novamente mais tarde.');
  const since = new Date(Date.now() - 86_400_000).toISOString();
  const { count } = await supabase.from('ai_interactions').select('id', { count: 'exact', head: true }).eq('user_id', user.id).gte('created_at', since);
  if ((count ?? 0) >= DAILY_CAP) throw new AiDenied('limit', 'Limite diário de uso da IA atingido.');
  return { supabase, user, feature };
}

export async function logAi(supabase: Awaited<ReturnType<typeof createClient>>, row: { userId: string; orgId?: string | null; feature: string; prompt: string; response: string; scope: Record<string, unknown> }) {
  // prompt/response guardados apenas como resumo curto (já sem identificadores pessoais)
  await supabase.from('ai_interactions').insert({ user_id: row.userId, organization_id: row.orgId ?? null, feature: row.feature, prompt_summary: row.prompt.slice(0, 300), response_summary: row.response.slice(0, 500), data_scope: row.scope });
}
