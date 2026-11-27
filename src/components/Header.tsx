import Link from 'next/link';
import { isSupabaseConfigured } from '@/lib/env';
import { createClient } from '@/lib/supabase/server';

export async function Header() {
  let email: string | null = null;
  if (isSupabaseConfigured()) {
    const supabase = await createClient();
    const { data } = await supabase.auth.getUser();
    email = data.user?.email ?? null;
  }
  return (
    <header className="sticky top-0 z-30 border-b border-prata/60 bg-white/95 backdrop-blur">
      <div className="mx-auto flex max-w-6xl items-center gap-4 px-4 py-3">
        <Link href="/" aria-label="INFINITEX MARKET — início">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/brand/logo-horizontal.svg" alt="INFINITEX MARKET" width={170} height={30} />
        </Link>
        <form action="/produtos" className="ml-4 hidden flex-1 md:block" role="search">
          <label htmlFor="q" className="sr-only">Buscar produtos</label>
          <input id="q" name="q" type="search" placeholder="Buscar máquinas, insumos, sementes…" className="input" />
        </form>
        <nav className="ml-auto flex items-center gap-3 text-sm font-medium" aria-label="Principal">
          <Link href="/produtos" className="hidden hover:text-verde-500 sm:inline">Produtos</Link>
          <Link href="/servicos" className="hidden hover:text-verde-500 sm:inline">Serviços</Link>
          {email ? (
            <>
              <Link href="/conta" className="btn-outline">Minha conta</Link>
              <form action="/auth/signout" method="post"><button className="btn-outline" type="submit">Sair</button></form>
            </>
          ) : (
            <>
              <Link href="/login" className="hover:text-verde-500">Entrar</Link>
              <Link href="/cadastro" className="btn-primary">Cadastrar</Link>
            </>
          )}
        </nav>
      </div>
    </header>
  );
}
