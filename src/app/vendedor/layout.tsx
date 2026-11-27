import Link from 'next/link';
import { getSellerContext } from '@/lib/seller';
import { can } from '@/lib/rbac';
import { Alert } from '@/components/ui';

export const metadata = { title: 'Painel do vendedor', robots: { index: false } };

export default async function VendedorLayout({ children }: { children: React.ReactNode }) {
  const ctx = await getSellerContext();
  const links: [string, string, boolean][] = [
    ['/vendedor', 'Visão geral', true], ['/vendedor/produtos', 'Produtos', can(ctx.role, 'products.write') || ctx.role === 'prestador' ? true : true],
    ['/vendedor/servicos', 'Serviços', can(ctx.role, 'services.write')], ['/vendedor/pedidos', 'Pedidos', can(ctx.role, 'orders.read') || can(ctx.role, 'orders.manage')], ['/vendedor/orcamentos', 'Orçamentos', can(ctx.role, 'quotes.manage')], ['/vendedor/clientes', 'Clientes', can(ctx.role, 'quotes.manage')], ['/vendedor/entrega', 'Entrega e retirada', can(ctx.role, 'shipping.manage')],
    ['/vendedor/relatorios', 'Relatórios', can(ctx.role, 'reports.read')], ['/vendedor/ia', 'IA (sugestões)', can(ctx.role, 'reports.read')], ['/vendedor/financeiro', 'Financeiro', can(ctx.role, 'finance.read')], ['/vendedor/recebimentos', 'Recebimentos', can(ctx.role, 'org.manage') || can(ctx.role, 'finance.read')], ['/vendedor/assinatura', 'Assinatura', can(ctx.role, 'subscription.manage')], ['/vendedor/suporte', 'Chamados', can(ctx.role, 'orders.read') || can(ctx.role, 'orders.manage')], ['/vendedor/loja', 'Minha loja', can(ctx.role, 'org.manage')], ['/vendedor/equipe', 'Equipe', can(ctx.role, 'members.manage')],
  ];
  return (
    <div className="grid gap-6 md:grid-cols-[200px_1fr]">
      <aside aria-label="Menu do vendedor" className="space-y-3">
        <p className="text-xs uppercase tracking-wider text-marinho/60">Empresa</p>
        <p className="font-semibold">{ctx.org.trade_name}</p>
        <nav className="flex flex-wrap gap-2 md:flex-col md:gap-1 text-sm">
          {links.filter(([, , ok]) => ok).map(([h, l]) => <Link key={h} href={h} className="rounded-lg px-3 py-2 hover:bg-verde-50">{l}</Link>)}
        </nav>
      </aside>
      <div className="min-w-0 space-y-4">
        {ctx.org.status !== 'active' && <Alert kind="info">Sua empresa está <strong>{ctx.org.status === 'pending' ? 'em análise' : ctx.org.status}</strong>. Você pode cadastrar e preparar anúncios, mas eles só ficam visíveis ao público após a aprovação da INFINITEX RURAL.</Alert>}
        {children}
      </div>
    </div>
  );
}
