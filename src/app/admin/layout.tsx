import Link from 'next/link';
import { requireAdmin } from '@/lib/admin';
import { canAdmin, ROLE_LABELS } from '@/lib/rbac';

export const metadata = { title: 'Administração', robots: { index: false } };
export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const { roles } = await requireAdmin('dashboard');
  const links: [string, string, boolean][] = [
    ['/admin', 'Painel', true], ['/admin/aprovacoes', 'Aprovações', canAdmin(roles, 'empresas')], ['/admin/empresas', 'Empresas', canAdmin(roles, 'empresas')],
    ['/admin/usuarios', 'Usuários e papéis', canAdmin(roles, 'empresas') || canAdmin(roles, 'papeis')], ['/admin/anuncios', 'Anúncios', canAdmin(roles, 'empresas')], ['/admin/categorias', 'Categorias', canAdmin(roles, 'empresas')],
    ['/admin/pedidos', 'Pedidos', true], ['/admin/orcamentos', 'Orçamentos', canAdmin(roles, 'suporte')], ['/admin/financeiro', 'Financeiro', canAdmin(roles, 'financeiro')], ['/admin/relatorios', 'Relatórios (CSV)', canAdmin(roles, 'financeiro')], ['/admin/ia', 'IA', true],
    ['/admin/planos', 'Planos e assinaturas', canAdmin(roles, 'empresas')], ['/admin/cupons', 'Cupons', canAdmin(roles, 'empresas')], ['/admin/avaliacoes', 'Avaliações', canAdmin(roles, 'suporte')],
    ['/admin/suporte', 'Suporte e disputas', canAdmin(roles, 'suporte')], ['/admin/lgpd', 'Solicitações LGPD', canAdmin(roles, 'suporte')], ['/admin/auditoria', 'Auditoria', canAdmin(roles, 'auditoria')], ['/admin/configuracoes', 'Configurações', canAdmin(roles, 'empresas')],
  ];
  return (
    <div className="grid gap-6 md:grid-cols-[210px_1fr]"><aside aria-label="Menu administrativo"><p className="mb-2 text-xs uppercase tracking-wider text-marinho/60">INFINITEX RURAL · {roles.map((r) => ROLE_LABELS[r]).join(', ')}</p>
      <nav className="flex flex-wrap gap-1 text-sm md:flex-col">{links.filter(([, , ok]) => ok).map(([h, l]) => <Link key={h} href={h} className="rounded-lg px-3 py-2 hover:bg-verde-50">{l}</Link>)}</nav></aside><div className="min-w-0 space-y-4">{children}</div></div>);
}
