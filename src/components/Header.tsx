import Link from 'next/link';
import { isSupabaseConfigured } from '@/lib/env';
import { createClient } from '@/lib/supabase/server';

export async function Header() {
  let email: string | null = null; let unread = 0; let cartCount = 0;
  if (isSupabaseConfigured()) {
    const supabase = await createClient();
    const { data } = await supabase.auth.getUser();
    email = data.user?.email ?? null;
    if (data.user) cartCount = ((await supabase.from('carts').select('cart_items(quantity)').eq('status', 'open').maybeSingle()).data?.cart_items as { quantity: number }[] | undefined)?.length ?? 0;
    if (data.user) unread = (await supabase.from('notifications').select('id', { count: 'exact', head: true }).is('read_at', null)).count ?? 0;
  }
  return (
    <header className="sticky top-0 z-30 border-b border-prata/60 bg-white/95 backdrop-blur">
      <div className="mx-auto flex max-w-6xl items-center gap-4 px-4 py-3">
        <Link href="/" aria-label="INFINITEX MARKET — início">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/brand/logo-horizontal.svg" alt="INFINITEX MARKET" width={170} height={30} />
        </Link>
        <form action="/produtos" className="ml-4 hidden flex-1 md:block" role="search" aria-label="Buscar produtos">
          <label htmlFor="q" className="sr-only">Buscar produtos</label>
          <input id="q" name="q" type="search" placeholder="Buscar máquinas, insumos, sementes…" className="input" />
          {process.env.ANTHROPIC_API_KEY && <label className="mt-1 flex items-center gap-1 text-xs text-marinho/70"><input type="checkbox" name="ia" value="1" /> Busca inteligente (IA)</label>}
        </form>
        <nav className="ml-auto flex items-center gap-3 text-sm font-medium" aria-label="Principal">
          <Link href="/produtos" className="hidden hover:text-verde-500 sm:inline">Produtos</Link>
          <Link href="/servicos" className="hidden hover:text-verde-500 sm:inline">Serviços</Link>
          {email ? (
            <>
              <Link href="/carrinho" className="relative px-1" aria-label={`Carrinho${cartCount ? `: ${cartCount} itens` : ''}`}>🛒{cartCount > 0 && <span className="absolute -right-1 -top-2 rounded-full bg-marinho px-1.5 text-[10px] text-white">{cartCount}</span>}</Link>
              <Link href="/conta/notificacoes" className="relative px-1" aria-label={`Notificações${unread ? `: ${unread} não lidas` : ''}`}>🔔{unread > 0 && <span className="absolute -right-1 -top-2 rounded-full bg-verde px-1.5 text-[10px] text-white">{unread > 99 ? '99+' : unread}</span>}</Link>
              <Link href="/conta" className="btn-outline whitespace-nowrap px-3"><span className="sm:hidden">Conta</span><span className="hidden sm:inline">Minha conta</span></Link>
              <form action="/auth/signout" method="post"><button className="btn-outline px-3" type="submit">Sair</button></form>
            </>
          ) : (
            <>
              <Link href="/login" className="hover:text-verde-500">Entrar</Link>
              <Link href="/cadastro" className="btn-primary">Cadastrar</Link>
            </>
          )}
        </nav>
      </div>
      <div className="border-t border-prata/40 md:hidden">
        <form action="/produtos" role="search" aria-label="Buscar produtos" className="mx-auto max-w-6xl px-4 pt-2">
          <label htmlFor="q-m" className="sr-only">Buscar produtos</label>
          <input id="q-m" name="q" type="search" placeholder="Buscar máquinas, insumos, sementes…" className="input py-2" />
        </form>
        <nav aria-label="Seções" className="mx-auto flex max-w-6xl gap-5 overflow-x-auto px-4 py-2 text-sm font-medium">
          <Link href="/produtos" className="whitespace-nowrap py-1 hover:text-verde-500">Produtos</Link>
          <Link href="/servicos" className="whitespace-nowrap py-1 hover:text-verde-500">Serviços</Link>
          <Link href="/ajuda" className="whitespace-nowrap py-1 hover:text-verde-500">Ajuda</Link>
        </nav>
      </div>
    </header>
  );
}
