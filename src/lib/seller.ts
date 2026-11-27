import { cache } from 'react';
import { redirect } from 'next/navigation';
import { createClient } from './supabase/server';
import type { OrgRole } from './rbac';

export type SellerCtx = {
  userId: string; org: { id: string; trade_name: string; status: string; slug: string }; role: OrgRole;
  store: { id: string; slug: string; name: string; about: string | null; tagline: string | null; city: string | null; state: string | null };
  orgs: { id: string; trade_name: string }[];
};

/** Resolve usuário, empresa ativa (?org=) e loja. Toda leitura/escrita subsequente continua protegida por RLS. */
export const getSellerContext = cache(async (orgParam?: string): Promise<SellerCtx> => {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect('/login?next=/vendedor');
  const { data } = await supabase.from('organization_members')
    .select('role, organizations(id, trade_name, status, slug, stores(id, slug, name, about, tagline, city, state))')
    .eq('user_id', user.id).eq('active', true);
  const rows = ((data ?? []) as unknown as { role: OrgRole; organizations: SellerCtx['org'] & { stores: SellerCtx['store'] | SellerCtx['store'][] | null } }[])
    .filter((r) => r.role !== 'comprador_empresarial');
  if (rows.length === 0) redirect('/conta');
  const cur = rows.find((r) => r.organizations.id === orgParam) ?? rows[0];
  const st = Array.isArray(cur.organizations.stores) ? cur.organizations.stores[0] : cur.organizations.stores;
  if (!st) redirect('/conta');
  const { stores: _s, ...org } = cur.organizations;
  return { userId: user.id, org, role: cur.role, store: st, orgs: rows.map((r) => ({ id: r.organizations.id, trade_name: r.organizations.trade_name })) };
});

export function dbMessage(error: { code?: string; message: string }, fallback: string) {
  // Exceções levantadas pelas regras do banco (P0001) já são mensagens em português para o usuário.
  if (error.code === 'P0001') return error.message;
  if (error.code === '42501') return 'Você não tem permissão para esta ação.';
  if (error.code === '23505') return 'Já existe um registro com estes dados (SKU ou nome duplicado).';
  return fallback;
}
