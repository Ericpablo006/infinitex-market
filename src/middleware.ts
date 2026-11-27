import { createServerClient } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';

const PROTECTED = ['/conta', '/vendedor', '/admin', '/checkout', '/carrinho', '/orcamento', '/convite'];
const AUTH_ONLY_GUEST = ['/login', '/cadastro', '/recuperar-senha'];

/** Content-Security-Policy com nonce por requisição (o Next aplica o nonce aos próprios scripts). */
function buildCsp(nonce: string) {
  const dev = process.env.NODE_ENV !== 'production';
  let sbOrigin = ''; try { sbOrigin = process.env.NEXT_PUBLIC_SUPABASE_URL ? new URL(process.env.NEXT_PUBLIC_SUPABASE_URL).origin : ''; } catch { /* URL inválida: ignora */ }
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ''}`,
    "style-src 'self' 'unsafe-inline'",
    `img-src 'self' blob: data: https://*.supabase.co ${sbOrigin}`.trim(),
    "font-src 'self' data:",
    `connect-src 'self' https://*.supabase.co wss://*.supabase.co ${sbOrigin}`.trim(),
    "object-src 'none'", "base-uri 'self'", "form-action 'self'", "frame-ancestors 'none'",
    ...(dev ? [] : ['upgrade-insecure-requests']),
  ].join('; ');
}

export async function middleware(request: NextRequest) {
  const nonce = btoa(crypto.randomUUID());
  const csp = buildCsp(nonce);
  const next = () => {
    const h = new Headers(request.headers);          // recriado a cada uso: reflete cookies atualizados
    h.set('x-nonce', nonce); h.set('Content-Security-Policy', csp);
    const res = NextResponse.next({ request: { headers: h } });
    res.headers.set('Content-Security-Policy', csp);
    return res;
  };
  const redirect = (url: URL) => { const r = NextResponse.redirect(url); r.headers.set('Content-Security-Policy', csp); return r; };

  let response = next();
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const path = request.nextUrl.pathname;
  const isProtected = PROTECTED.some((p) => path === p || path.startsWith(p + '/'));

  if (!url || !key) {
    // Sem backend configurado: nunca liberar área protegida
    if (isProtected) return redirect(new URL('/login?erro=config', request.url));
    return response;
  }

  const supabase = createServerClient(url, key, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll(list) {
        list.forEach(({ name, value }) => request.cookies.set(name, value));
        response = next();
        list.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
      },
    },
  });
  // getUser() valida o JWT no servidor do Supabase (getSession() não é confiável para autorização)
  const { data: { user } } = await supabase.auth.getUser();

  if (!user && isProtected) {
    const login = new URL('/login', request.url);
    login.searchParams.set('next', path);
    return redirect(login);
  }
  if (user && AUTH_ONLY_GUEST.includes(path)) return redirect(new URL('/conta', request.url));
  return response;
}

export const config = {
  matcher: [{ source: '/((?!_next/static|_next/image|favicon.ico|brand/|.*\\.(?:svg|png|jpg|jpeg|webp|ico)$).*)', missing: [{ type: 'header', key: 'next-router-prefetch' }, { type: 'header', key: 'purpose', value: 'prefetch' }] }],
};
