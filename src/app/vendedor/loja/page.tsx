import { getSellerContext } from '@/lib/seller';
import { StatefulForm, FField } from '@/components/forms';
import { salvarLojaAction } from '../actions';
import Link from 'next/link';
export default async function Loja({ searchParams }: { searchParams: Promise<{ org?: string }> }) {
  const { org, store } = await getSellerContext((await searchParams).org);
  return (
    <div className="card"><h1 className="mb-1 text-2xl font-bold">Minha loja</h1>
      <p className="mb-4 text-sm">Página pública: <Link href={`/empresas/${store.slug}`} className="text-verde-500 underline">/empresas/{store.slug}</Link></p>
      <StatefulForm action={salvarLojaAction} hidden={{ orgId: org.id }}>
        <FField label="Nome da loja" name="name" required defaultValue={store.name} /><FField label="Slogan" name="tagline" defaultValue={store.tagline ?? ''} maxLength={160} />
        <FField as="textarea" label="Sobre a empresa" name="about" defaultValue={store.about ?? ''} />
        <div className="grid gap-3 sm:grid-cols-2"><FField label="Cidade" name="city" defaultValue={store.city ?? ''} /><FField label="UF" name="state" maxLength={2} defaultValue={store.state ?? ''} /></div></StatefulForm></div>);
}
