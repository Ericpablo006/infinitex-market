import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { PerfilForm, EmpresaForm } from '@/components/ContaForms';
import Link from 'next/link';
import { Alert } from '@/components/ui';
import { ROLE_LABELS, type OrgRole, type PlatformRole } from '@/lib/rbac';

export const metadata: Metadata = { title: 'Minha conta', robots: { index: false } };
const STATUS: Record<string, string> = { pending: 'Em análise', active: 'Ativa', suspended: 'Suspensa', rejected: 'Recusada' };

export default async function Conta({ searchParams }: { searchParams: Promise<{ senha?: string }> }) {
  const sp = await searchParams;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect('/login?next=/conta');
  const [{ data: profile }, { data: members }, { data: staff }] = await Promise.all([
    supabase.from('profiles').select('full_name, phone, person_type').eq('id', user.id).maybeSingle(),
    supabase.from('organization_members').select('role, organizations(id, trade_name, status)').eq('user_id', user.id).eq('active', true),
    supabase.from('platform_staff').select('role').eq('user_id', user.id),
  ]);
  const orgs = (members ?? []) as unknown as { role: OrgRole; organizations: { id: string; trade_name: string; status: string } }[];
  return (
    <div className="grid gap-6 md:grid-cols-2">
      <h1 className="text-2xl font-bold md:col-span-2">Minha conta</h1>
      {sp.senha === 'ok' && <div className="md:col-span-2"><Alert kind="success">Senha redefinida com sucesso.</Alert></div>}
      <section className="card" aria-labelledby="dados"><h2 id="dados" className="mb-1 font-semibold">Dados pessoais</h2>
        <p className="mb-3 text-sm text-marinho/60">{user.email} {user.email_confirmed_at ? '· e-mail verificado' : '· e-mail NÃO verificado'}</p>
        <PerfilForm fullName={profile?.full_name ?? ''} phone={profile?.phone ?? ''} /></section>
      <section className="card" aria-labelledby="emp"><h2 id="emp" className="mb-3 font-semibold">Minhas empresas</h2>
        {orgs.length === 0 ? <p className="mb-4 text-sm text-marinho/70">Você ainda não participa de nenhuma empresa. Cadastre a sua para vender ou prestar serviços.</p> : (
          <ul className="mb-4 space-y-2 text-sm">{orgs.map((m) => (
            <li key={m.organizations.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-prata/60 px-3 py-2"><span>{m.organizations.trade_name} <span className="text-marinho/60">· {ROLE_LABELS[m.role]}</span></span><span className="flex items-center gap-3"><span className="font-medium">{STATUS[m.organizations.status]}</span>{m.role !== 'comprador_empresarial' && <Link href={`/vendedor?org=${m.organizations.id}`} className="btn-outline text-xs">Painel</Link>}</span></li>
          ))}</ul>)}
        <details><summary className="cursor-pointer text-sm font-medium text-verde-500">Cadastrar nova empresa</summary><div className="mt-3"><EmpresaForm /></div></details>
        {(staff ?? []).some((s) => ['superadmin', 'administrador'].includes(s.role)) && <p className="mt-3 text-sm"><Link href="/admin/aprovacoes" className="text-verde-500 underline">Aprovações pendentes</Link></p>}
        {(staff ?? []).length > 0 && <p className="mt-4 text-xs text-marinho/60">Papéis na plataforma: {(staff ?? []).map((s) => ROLE_LABELS[s.role as PlatformRole]).join(', ')}</p>}
      </section>
    </div>
  );
}
