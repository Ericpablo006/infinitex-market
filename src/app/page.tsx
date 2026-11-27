import Link from 'next/link';
import { getCategories, searchProducts } from '@/lib/catalog';
import { ProductCardView } from '@/components/ProductCard';
import { isSupabaseConfigured } from '@/lib/env';
import { Alert } from '@/components/ui';
import { recommendFor } from '@/lib/recommend';
import { createClient } from '@/lib/supabase/server';

export default async function Home() {
  const [cats, featured] = await Promise.all([getCategories(), searchProducts({ pageSize: 8 })]);
  const user = isSupabaseConfigured() ? (await (await createClient()).auth.getUser()).data.user : null;
  const recs = user ? await recommendFor(user.id) : [];
  return (
    <div className="space-y-12">
      {!isSupabaseConfigured() && <Alert kind="info">Backend em configuração: defina as variáveis do Supabase para carregar o catálogo (veja o README).</Alert>}
      <section className="relative overflow-hidden rounded-xl bg-verde px-6 py-12 text-white sm:px-12">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/brand/symbol.svg" alt="" aria-hidden className="pointer-events-none absolute -right-10 top-1/2 hidden h-80 w-80 -translate-y-1/2 opacity-10 lg:block" />
        <p className="text-sm font-semibold uppercase tracking-widest text-prata">Marketplace nacional do agronegócio</p>
        <h1 className="mt-3 max-w-2xl text-3xl font-extrabold leading-tight sm:text-5xl">Agro conectado. Negócios inteligentes.</h1>
        <p className="mt-4 max-w-xl text-prata">Máquinas, insumos, sementes, serviços técnicos e logística de empresas de todo o Brasil — com orçamento direto ou compra online.</p>
        <form action="/produtos" role="search" className="mt-6 flex max-w-xl gap-2">
          <label htmlFor="home-q" className="sr-only">Buscar</label>
          <input id="home-q" name="q" type="search" placeholder="O que você precisa?" className="input" />
          <button className="btn bg-marinho text-white hover:bg-marinho/90" type="submit">Buscar</button>
        </form>
      </section>

      <section aria-labelledby="como" className="-mt-4">
        <h2 id="como" className="sr-only">Como funciona</h2>
        <ul className="grid gap-3 sm:grid-cols-3">
          {[['Peça orçamento', 'Descreva a necessidade, receba propostas de vários vendedores, compare e negocie pelo chat.'], ['Compre online', 'Carrinho com vários vendedores, frete e retirada informados por cada loja, pagamento seguro.'], ['Contrate serviços', 'Consultoria, assistência técnica, análise de solo, topografia, transporte e mais.']].map(([t, d]) => (
            <li key={t} className="card"><p className="font-semibold text-verde">{t}</p><p className="mt-1 text-sm text-marinho/70">{d}</p></li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="cats">
        <h2 id="cats" className="mb-4 text-xl font-bold">Categorias</h2>
        {cats.length === 0 ? <p className="text-sm text-marinho/60">Nenhuma categoria disponível no momento.</p> : (
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
            {cats.map((c) => (
              <li key={c.id}><Link href={`/produtos?categoria=${c.slug}`} className="card flex h-full items-center text-sm font-medium hover:border-verde-500">{c.name}</Link></li>
            ))}
          </ul>
        )}
      </section>

      {recs.length > 0 && <section aria-labelledby="rec"><h2 id="rec" className="mb-1 text-xl font-bold">Recomendados para você</h2><p className="mb-3 text-xs text-marinho/60">Com base nos seus favoritos e orçamentos. Calculado na plataforma, sem enviar seus dados a terceiros.</p><ul className="grid grid-cols-2 gap-4 lg:grid-cols-4">{recs.map((p) => <li key={p.id}><ProductCardView p={p} /></li>)}</ul></section>}

      <section aria-labelledby="dest">
        <div className="mb-4 flex items-end justify-between"><h2 id="dest" className="text-xl font-bold">Produtos em destaque</h2><Link href="/produtos" className="text-sm text-verde-500 underline">Ver todos</Link></div>
        {featured.items.length === 0 ? (
          <div className="card text-sm text-marinho/70">Ainda não há produtos publicados. Seja o primeiro a anunciar: <Link href="/cadastro" className="text-verde-500 underline">cadastre sua empresa</Link>.</div>
        ) : <ul className="grid grid-cols-2 gap-4 lg:grid-cols-4">{featured.items.map((p) => <li key={p.id}><ProductCardView p={p} /></li>)}</ul>}
      </section>
    </div>
  );
}
