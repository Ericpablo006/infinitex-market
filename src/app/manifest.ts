import type { MetadataRoute } from 'next';
export default function manifest(): MetadataRoute.Manifest {
  return { name: 'INFINITEX MARKET', short_name: 'INFINITEX', description: 'Marketplace Nacional do Agronegócio', start_url: '/', display: 'standalone',
    background_color: '#F5F7F5', theme_color: '#174D38', lang: 'pt-BR', icons: [{ src: '/icon-192.png', sizes: '192x192', type: 'image/png' }, { src: '/icon-512.png', sizes: '512x512', type: 'image/png' }, { src: '/brand/app-icon.svg', sizes: 'any', type: 'image/svg+xml' }] };
}
