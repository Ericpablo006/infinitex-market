import { cache } from 'react';
import { redirect } from 'next/navigation';
import { createClient } from './supabase/server';
import { canAdmin, ADMIN_AREAS, type PlatformRole } from './rbac';

export type AdminCtx = { userId: string; roles: PlatformRole[] };
/** Exige papel de plataforma para a área. O banco aplica a regra real (RLS/RPC); isto só evita telas vazias e registra tentativa indevida. */
export const requireAdmin = cache(async (area: keyof typeof ADMIN_AREAS = 'dashboard'): Promise<AdminCtx> => {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect('/login?next=/admin');
  const { data } = await supabase.from('platform_staff').select('role').eq('user_id', user.id);
  const roles = (data ?? []).map((r) => r.role as PlatformRole);
  if (!canAdmin(roles, area)) {
    await logSecurityEvent('admin_access_denied', { area, user_id: user.id });
    redirect('/conta');
  }
  return { userId: user.id, roles };
});

/** Registra eventos de segurança (acesso indevido, login falho). Usa service_role se configurado; nunca quebra o fluxo. */
export async function logSecurityEvent(action: string, data: Record<string, unknown>, ip?: string) {
  try {
    if (!process.env.SUPABASE_SERVICE_ROLE_KEY) return;
    const { createAdminClient } = await import('./supabase/admin');
    await createAdminClient().from('audit_logs').insert({ actor_id: (data.user_id as string) ?? null, action, table_name: 'security', new_data: data as object, ip: ip && /^[0-9a-f:.]+$/i.test(ip) ? ip : null });
  } catch { /* melhor esforço */ }
}
