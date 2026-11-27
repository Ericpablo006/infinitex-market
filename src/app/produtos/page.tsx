import type { Metadata } from 'next';
import Link from 'next/link';
import { getCategories, searchProducts } from '@/lib/catalog';
import { ProductCardView } from '@/components/ProductCard';

export const metadata: Metadata = { title: 'Produtos do agronegócio', description: 'Encontre máquinas, insumos, sementes e mais de vendedores de todo o Brasil.' };

export default async function Produtos({ searchParams }: { searchParams: Promise<{ q?: string; categoria?: string; pagina?: string }> }) {
  const sp = await searchParams;
  const page = Math.max(1, Number(sp.pagina) || 1);
  const [cats, { items, total }] = await Promise.all([getCategories(), searchProducts({ q: sp.q, category: sp.categoria, page })]);
  const pages = Math.max(1, Math.ceil(total / 24));
  const href = (p: number) => `/produtos?${new URLSearchParams({ ...(sp.q ? { q: sp.q } : {}), ...(sp.categoria ? { categoria: sp.categoria } : {}), pagina: String(p) })}`;
  return (
    <div className="grid gap-8 md:grid-cols-[220px_1fr]">
      <aside aria-label="Filtros">
        <h2 className="mb-2 font-semibold">Categorias</h2>
        <ul className="space-y-1 text-sm">
          <li><Link href="/produtos" className={!sp.categoria ? 'font-bold text-verde' : 'hover:text-verde-500'}>Todas</Link></li>
          {cats.filter((c) => !c.is_service).map((c) => (
            <li key={c.id}><Link href={`/produtos?categoria=${c.slug}`} className={sp.categoria === c.slug ? 'font-bold text-verde' : 'hover:text-verde-500'}>{c.name}</Link></li>
          ))}
        </ul>
      </aside>
      <section>
        <h1 className="mb-1 text-2xl font-bold">{sp.q ? `Resultados para “${sp.q}”` : 'Produtos'}</h1>
        <p className="mb-4 text-sm text-marinho/60">{total} {total === 1 ? 'produto encontrado' : 'produtos encontrados'}</p>
        {items.length === 0 ? <div className="card text-sm">Nenhum produto encontrado. Tente outros termos ou remova filtros.</div> : (
          <ul className="grid grid-cols-2 gap-4 lg:grid-cols-3">{items.map((p) => <li key={p.id}><ProductCardView p={p} /></li>)}</ul>
        )}
        {pages > 1 && (
          <nav className="mt-6 flex items-center gap-3 text-sm" aria-label="Paginação">
            {page > 1 && <Link className="btn-outline" href={href(page - 1)}>Anterior</Link>}
            <span>Página {page} de {pages}</span>
            {page < pages && <Link className="btn-outline" href={href(page + 1)}>Próxima</Link>}
          </nav>
        )}
      </section>
    </div>
  );
}
