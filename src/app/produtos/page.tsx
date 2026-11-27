import type { Metadata } from 'next';
import Link from 'next/link';
import { getCategories, searchProducts } from '@/lib/catalog';
import { ProductCardView } from '@/components/ProductCard';
import { headers } from 'next/headers';
import { aiEnabled } from '@/lib/ai/client';
import { interpretSearch, type SearchFilters } from '@/lib/ai/search';
import { rateLimit } from '@/lib/ratelimit';
import { Alert } from '@/components/ui';

export const metadata: Metadata = { title: 'Produtos do agronegócio', description: 'Encontre máquinas, insumos, sementes e mais de vendedores de todo o Brasil.' };

export default async function Produtos({ searchParams }: { searchParams: Promise<{ q?: string; categoria?: string; pagina?: string; ia?: string }> }) {
  const sp = await searchParams;
  const page = Math.max(1, Number(sp.pagina) || 1);
  const cats = await getCategories();
  let ai: SearchFilters | null = null; let aiNote: string | null = null;
  if (sp.ia && sp.q && aiEnabled()) {
    const ip = (await headers()).get('x-forwarded-for')?.split(',')[0]?.trim() ?? 'local';
    if (!rateLimit(`ai-search:${ip}`, 20, 3_600_000).ok) aiNote = 'Limite de buscas inteligentes atingido; mostrando a busca comum.';
    else { try { ai = await interpretSearch(sp.q, cats); if (!ai) aiNote = 'Não foi possível interpretar a busca; mostrando a busca comum.'; } catch { aiNote = 'Busca inteligente indisponível; mostrando a busca comum.'; } }
  }
  const { items, total } = await searchProducts(ai ? { q: ai.q, category: ai.category ?? sp.categoria, state: ai.state, maxPriceCents: ai.maxPriceCents, page } : { q: sp.q, category: sp.categoria, page });
  const pages = Math.max(1, Math.ceil(total / 24));
  const href = (p: number) => `/produtos?${new URLSearchParams({ ...(sp.q ? { q: sp.q } : {}), ...(sp.categoria ? { categoria: sp.categoria } : {}), pagina: String(p) })}`;
  return (
    <div className="grid gap-8 md:grid-cols-[220px_1fr]">
      <aside aria-label="Filtros" className="min-w-0">
        <h2 className="mb-2 font-semibold">Categorias</h2>
        {/* celular: chips em linha com rolagem horizontal; desktop: lista vertical */}
        <ul className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-2 text-sm md:mx-0 md:block md:space-y-1 md:overflow-visible md:px-0 md:pb-0">
          {[{ id: 'all', name: 'Todas', slug: '' }, ...cats.filter((c) => !c.is_service)].map((c) => {
            const on = (sp.categoria ?? '') === c.slug;
            return <li key={c.id} className="shrink-0"><Link href={c.slug ? `/produtos?categoria=${c.slug}` : '/produtos'} aria-current={on ? 'page' : undefined}
              className={`block rounded-full border px-3 py-1.5 md:rounded-none md:border-0 md:p-0 ${on ? 'border-verde bg-verde font-semibold text-white md:bg-transparent md:font-bold md:text-verde' : 'border-prata bg-white hover:border-verde-500 md:bg-transparent md:hover:text-verde-500'}`}>{c.name}</Link></li>;
          })}
        </ul>
      </aside>
      <section className="min-w-0">
        <h1 className="mb-1 text-2xl font-bold">{sp.q ? `Resultados para “${sp.q}”` : 'Produtos'}</h1>
        {aiNote && <div className="mb-2"><Alert kind="info">{aiNote}</Alert></div>}
        {ai && <p className="mb-2 rounded-lg bg-verde-50 p-2 text-sm">✨ Busca inteligente interpretou como: <strong>{[ai.q && `“${ai.q}”`, ai.category && `categoria ${ai.category}`, ai.state && `estado ${ai.state}`, ai.maxPriceCents && `até R$ ${(ai.maxPriceCents / 100).toLocaleString('pt-BR')}`].filter(Boolean).join(' · ') || 'sem filtros'}</strong>. <Link className="underline" href={`/produtos?q=${encodeURIComponent(sp.q ?? '')}`}>Usar busca comum</Link></p>}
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
