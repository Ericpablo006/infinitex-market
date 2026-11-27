import { createClient } from '@/lib/supabase/server';
import { requireAdmin } from '@/lib/admin';
import { papelAction } from '../actions';
import { PLATFORM_ROLES, ROLE_LABELS, canAdmin } from '@/lib/rbac';
import { formatDate } from '@/lib/br';
import { Alert } from '@/components/ui';

export default async function Usuarios({ searchParams }: { searchParams: Promise<{ q?: string; erro?: string }> }) {
  const { roles } = await requireAdmin('empresas'); const sp = await searchParams; const isSuper = canAdmin(roles, 'papeis');
  const supabase = await createClient();
  let q = supabase.from('profiles').select('id, full_name, person_type, phone, created_at, platform_staff(role), organization_members(role, active, organizations(trade_name))').is('deleted_at', null).order('created_at', { ascending: false }).limit(100);
  if (sp.q) q = q.ilike('full_name', `%${sp.q.replace(/[%,()*]/g, ' ')}%`);
  const { data } = await q;
  return (
    <div className="space-y-4"><h1 className="text-2xl font-bold">Usuários e papéis</h1>{sp.erro && <Alert>{sp.erro}</Alert>}
      <p className="text-xs text-marinho/60">Dados pessoais são exibidos só à equipe autorizada, para suporte e segurança (LGPD). Somente SUPERADMIN concede ou revoga papéis da plataforma.</p>
      <form className="flex gap-2" role="search"><input name="q" defaultValue={sp.q} placeholder="Nome" className="input max-w-xs" aria-label="Buscar" /><button className="btn-outline">Buscar</button></form>
      <ul className="space-y-2">{((data ?? []) as any[]).map((u) => (
        <li key={u.id} className="card text-sm"><p><strong>{u.full_name || '(sem nome)'}</strong> · {u.person_type.toUpperCase()} · {formatDate(u.created_at)}</p>
          <p className="text-marinho/70">Empresas: {u.organization_members.filter((m: any) => m.active).map((m: any) => `${m.organizations?.trade_name} (${ROLE_LABELS[m.role as 'gerente']})`).join('; ') || '—'}</p>
          <p>Papéis da plataforma: {u.platform_staff.length ? u.platform_staff.map((r: any) => ROLE_LABELS[r.role as 'superadmin']).join(', ') : '—'}</p>
          {isSuper && <form action={papelAction} className="mt-2 flex flex-wrap gap-2"><input type="hidden" name="userId" value={u.id} /><select name="role" className="input max-w-[200px] py-1" aria-label="Papel">{PLATFORM_ROLES.map((r) => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}</select><button name="op" value="grant" className="btn-outline text-xs">Conceder</button><button name="op" value="revoke" className="btn-outline text-xs">Revogar</button></form>}</li>))}</ul></div>);
}
