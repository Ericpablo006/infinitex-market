import Link from 'next/link';
const LINKS: [string, string][] = [['/conta', 'Visão geral'], ['/conta/enderecos', 'Endereços'], ['/conta/pedidos', 'Pedidos'], ['/conta/suporte', 'Suporte e devoluções'], ['/conta/favoritos', 'Favoritos'], ['/conta/orcamentos', 'Orçamentos'], ['/conta/mensagens', 'Mensagens'], ['/conta/avaliacoes', 'Avaliações'], ['/conta/notificacoes', 'Notificações'], ['/conta/seguranca', 'Segurança'], ['/conta/preferencias', 'Preferências e privacidade']];
export default function ContaLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="grid gap-6 md:grid-cols-[210px_1fr]">
      <nav aria-label="Minha conta" className="flex flex-wrap gap-1 text-sm md:flex-col">{LINKS.map(([h, l]) => <Link key={h} href={h} className="rounded-lg px-3 py-2 hover:bg-verde-50">{l}</Link>)}</nav>
      <div className="min-w-0">{children}</div>
    </div>);
}
