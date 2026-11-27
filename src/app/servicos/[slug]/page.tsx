import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { isSupabaseConfigured } from '@/lib/env';
import { formatBRL } from '@/lib/br';
import Link from 'next/link';
import { favoritoAction } from '@/app/conta/actions2';

async function load(slug: string) {
  if (!isSupabaseConfigured()) return null;
  const { data } = await (await createClient()).from('service_listings').select('id,title,slug,description,price_cents,price_unit,city,state,availability,service_conditions,coverage_states,organizations(trade_name),categories(name)').eq('slug', slug).eq('status', 'active').eq('approval', 'approved').is('deleted_at', null).maybeSingle();
  return data as any;
}
export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const s = await load((await params).slug); return s ? { title: s.title, description: (s.description ?? s.title).slice(0, 155), alternates: { canonical: `/servicos/${s.slug}` } } : { title: 'Serviço não encontrado' };
}
export default async function Servico({ params }: { params: Promise<{ slug: string }> }) {
  const s = await load((await params).slug); if (!s) notFound();
  const ld = { '@context': 'https://schema.org', '@type': 'Service', name: s.title, description: s.description ?? undefined, provider: { '@type': 'Organization', name: s.organizations?.trade_name }, areaServed: s.city ? `${s.city}/${s.state}` : undefined, offers: s.price_cents != null ? { '@type': 'Offer', priceCurrency: 'BRL', price: (s.price_cents / 100).toFixed(2) } : undefined };
  return (
    <article className="mx-auto max-w-3xl space-y-3"><script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(ld).replace(/</g, '\\u003c') }} />
      <p className="text-sm text-marinho/60">{s.categories?.name}</p><h1 className="text-3xl font-bold">{s.title}</h1><p className="text-sm">Prestador: <strong>{s.organizations?.trade_name}</strong>{s.city ? ` · ${s.city}/${s.state}` : ''}</p>
      <p className="text-2xl font-extrabold text-verde">{s.price_cents != null ? `${formatBRL(s.price_cents)}${s.price_unit ? ' / ' + s.price_unit : ''}` : 'Sob orçamento'}</p>
      <p className="whitespace-pre-line text-sm">{s.description}</p>
      {s.availability && <p className="text-sm"><strong>Disponibilidade:</strong> {s.availability}</p>}{s.service_conditions && <p className="text-sm"><strong>Condições:</strong> {s.service_conditions}</p>}
      <div className="flex flex-wrap gap-3 pt-2"><Link href={`/orcamento/novo?servico=${s.id}`} className="btn-primary">Solicitar orçamento</Link>
        <form action={favoritoAction}><input type="hidden" name="kind" value="service" /><input type="hidden" name="id" value={s.id} /><input type="hidden" name="back" value={`/servicos/${s.slug}`} /><button className="btn-outline">♡ Favoritar / remover</button></form></div></article>);
}
