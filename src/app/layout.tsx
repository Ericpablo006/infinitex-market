import type { Metadata, Viewport } from 'next';
import './globals.css';
import { Header } from '@/components/Header';
import { Footer } from '@/components/Footer';
import { siteUrl } from '@/lib/env';
import { headers } from 'next/headers';

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl()),
  title: { default: 'INFINITEX MARKET — Marketplace Nacional do Agronegócio', template: '%s | INFINITEX MARKET' },
  description: 'Agro conectado. Negócios inteligentes. Compre, venda e solicite orçamentos de máquinas, insumos e serviços do agronegócio em todo o Brasil.',
  openGraph: { type: 'website', locale: 'pt_BR', siteName: 'INFINITEX MARKET', title: 'INFINITEX MARKET', description: 'Marketplace nacional do agronegócio — INFINITEX RURAL.' },
  icons: { icon: [{ url: '/favicon.ico', sizes: '32x32' }, { url: '/icon.svg', type: 'image/svg+xml' }], apple: '/apple-icon.png' },
  manifest: '/manifest.webmanifest',
};
export const viewport: Viewport = { themeColor: '#174D38', width: 'device-width', initialScale: 1 };

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // Ler o cabeçalho da requisição torna TODAS as páginas dinâmicas: necessário para que o nonce da CSP
  // (gerado no middleware a cada requisição) seja aplicado aos scripts. HTML estático não teria nonce e a CSP bloquearia a hidratação.
  await headers();
  return (
    <html lang="pt-BR">
      <body className="flex min-h-screen flex-col">
        <a href="#conteudo" className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:rounded focus:bg-white focus:p-2">Ir para o conteúdo</a>
        <Header />
        <main id="conteudo" className="mx-auto w-full max-w-6xl flex-1 px-4 py-8">{children}</main>
        <Footer />
      </body>
    </html>
  );
}
