import { createServerClient } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';

const PROTECTED = ['/conta', '/vendedor', '/admin', '/checkout', '/carrinho', '/orcamento', '/convite'];
const AUTH_ONLY_GUEST = ['/login', '/cadastro', '/recuperar-senha'];

export async function middleware(request: NextRequest) {
  let response = NextResponse.next({ request });
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const path = request.nextUrl.pathname;
  const isProtected = PROTECTED.some((p) => path === p || path.startsWith(p + '/'));

  if (!url || !key) {
    // Sem backend configurado: nunca liberar área protegida
    if (isProtected) return NextResponse.redirect(new URL('/login?erro=config', request.url));
    return response;
  }

  const supabase = createServerClient(url, key, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll(list) {
        list.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        list.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
      },
    },
  });
  // getUser() valida o JWT no servidor do Supabase (getSession() não é confiável para autorização)
  const { data: { user } } = await supabase.auth.getUser();

  if (!user && isProtected) {
    const login = new URL('/login', request.url);
    login.searchParams.set('next', path);
    return NextResponse.redirect(login);
  }
  if (user && AUTH_ONLY_GUEST.includes(path)) return NextResponse.redirect(new URL('/conta', request.url));
  return response;
}

export const config = { matcher: ['/((?!_next/static|_next/image|favicon.ico|brand/|.*\\.(?:svg|png|jpg|jpeg|webp)$).*)'] };
