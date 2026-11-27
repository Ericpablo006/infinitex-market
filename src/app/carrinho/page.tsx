import Link from 'next/link';
import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { formatBRL } from '@/lib/br';
import { Alert } from '@/components/ui';
import { atualizarItemAction, cupomAction } from './actions';

export const metadata = { title: 'Carrinho', robots: { index: false } };
export type Preview = { empty: boolean; lines: any[]; sellers: any[]; subtotal: number; discount: number; shipping: number; total: number; coupon: any; can_checkout: boolean };

export default async function Carrinho({ searchParams }: { searchParams: Promise<{ erro?: string }> }) {
  const sp = await searchParams;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect('/login?next=/carrinho');
  const { data } = await supabase.rpc('cart_preview', {});
  const pv = data as Preview | null;
  const img = (path?: string | null) => (path ? supabase.storage.from('product-media').getPublicUrl(path).data.publicUrl : null);
  if (!pv || pv.empty || pv.lines.length === 0) return <div className="space-y-3"><h1 className="text-2xl font-bold">Carrinho</h1><div className="card text-sm">Seu carrinho está vazio. <Link href="/produtos" className="text-verde-500 underline">Explorar produtos</Link></div></div>;
  const names = new Map(pv.sellers.map((s: any) => [s.org_id, s.name]));
  const blocked = pv.lines.some((l) => !l.ok);
  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
      <div className="space-y-4"><h1 className="text-2xl font-bold">Carrinho</h1>{sp.erro && <Alert>{sp.erro}</Alert>}
        {pv.sellers.map((s: any) => (
          <section key={s.org_id} className="card"><h2 className="mb-2 text-sm font-semibold text-marinho/70">Vendido por {names.get(s.org_id)}</h2>
            <ul className="divide-y divide-prata/50">{pv.lines.filter((l) => l.org_id === s.org_id).map((l) => (
              <li key={l.item_id} className="flex flex-wrap items-center gap-3 py-3 text-sm">
                {img(l.image) ? /* eslint-disable-next-line @next/next/no-img-element */ <img src={img(l.image)!} alt="" className="h-16 w-16 rounded-lg object-cover" /> : <div className="h-16 w-16 rounded-lg bg-verde-50" aria-hidden />}
                <div className="min-w-0 flex-1"><Link href={`/produtos/${l.store_slug}/${l.slug}`} className="font-medium hover:underline">{l.name}</Link><p className="text-marinho/60">{formatBRL(l.unit_cents)} / {l.unit_label}</p>{l.issue && <p className="text-red-700" role="alert">{l.issue}</p>}</div>
                <form action={atualizarItemAction} className="flex items-center gap-1"><input type="hidden" name="variantId" value={l.variant_id} /><label className="sr-only" htmlFor={`q-${l.item_id}`}>Quantidade</label>
                  <input id={`q-${l.item_id}`} name="quantity" type="number" min={0} max={100000} defaultValue={l.quantity} className="input w-20 py-1" /><button className="btn-outline text-xs">Atualizar</button></form>
                <p className="w-24 text-right font-semibold">{formatBRL(l.total_cents)}</p>
                <form action={atualizarItemAction}><input type="hidden" name="variantId" value={l.variant_id} /><input type="hidden" name="quantity" value="0" /><button className="text-xs text-red-700 underline">Remover</button></form></li>))}</ul></section>))}</div>
      <aside className="space-y-3"><section className="card space-y-2 text-sm"><h2 className="font-semibold">Resumo</h2>
        <div className="flex justify-between"><span>Subtotal</span><span>{formatBRL(pv.subtotal)}</span></div>
        {pv.discount > 0 && <div className="flex justify-between text-verde"><span>Desconto ({pv.coupon?.code})</span><span>− {formatBRL(pv.discount)}</span></div>}
        <div className="flex justify-between text-marinho/70"><span>Frete</span><span>calculado no checkout</span></div>
        <div className="flex justify-between text-marinho/70"><span>Taxas ao comprador</span><span>{formatBRL(0)}</span></div>
        <div className="flex justify-between border-t border-prata/60 pt-2 text-base font-bold"><span>Total parcial</span><span>{formatBRL(pv.subtotal - pv.discount)}</span></div>
        {blocked ? <Alert>Ajuste os itens indisponíveis ou sem estoque para continuar.</Alert> : <Link href="/checkout" className="btn-primary w-full">Continuar para entrega e pagamento</Link>}</section>
        <section className="card text-sm"><h2 className="mb-2 font-semibold">Cupom</h2>
          {pv.coupon && <p className={`mb-2 ${pv.coupon.valid ? 'text-verde' : 'text-red-700'}`}>{pv.coupon.code}: {pv.coupon.valid ? 'aplicado' : pv.coupon.message}</p>}
          <form action={cupomAction} className="flex gap-2"><input type="hidden" name="back" value="/carrinho" /><label className="sr-only" htmlFor="cupom">Código do cupom</label><input id="cupom" name="code" className="input uppercase" placeholder="CÓDIGO" /><button className="btn-outline">Aplicar</button></form>
          {pv.coupon && <form action={cupomAction} className="mt-2"><input type="hidden" name="back" value="/carrinho" /><input type="hidden" name="op" value="remove" /><button className="text-xs underline">Remover cupom</button></form>}</section></aside>
    </div>);
}
