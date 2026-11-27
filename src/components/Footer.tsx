import Link from 'next/link';
export function Footer() {
  return (
    <footer className="mt-16 bg-marinho text-prata">
      <div className="mx-auto grid max-w-6xl gap-8 px-4 py-10 sm:grid-cols-3">
        <div>
          <p className="text-lg font-bold text-white">INFINITEX MARKET</p>
          <p className="mt-2 text-sm">Agro conectado. Negócios inteligentes.</p>
          <p className="mt-4 text-xs">Um produto INFINITEX RURAL — INFINITEX GROUP.</p>
        </div>
        <nav aria-label="Institucional" className="text-sm">
          <p className="mb-2 font-semibold text-white">Institucional</p>
          <ul className="space-y-1"><li><Link href="/termos" className="hover:text-white">Termos de Uso</Link></li>
            <li><Link href="/privacidade" className="hover:text-white">Política de Privacidade</Link></li>
            <li><Link href="/ajuda" className="hover:text-white">Central de ajuda</Link></li></ul>
        </nav>
        <nav aria-label="Marketplace" className="text-sm">
          <p className="mb-2 font-semibold text-white">Marketplace</p>
          <ul className="space-y-1"><li><Link href="/produtos" className="hover:text-white">Produtos</Link></li>
            <li><Link href="/cadastro" className="hover:text-white">Venda no INFINITEX MARKET</Link></li></ul>
        </nav>
      </div>
    </footer>
  );
}
