import Link from 'next/link';
import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { formatBRL, maskCep } from '@/lib/br';
import { Alert } from '@/components/ui';
import { AutoForm } from '@/components/AutoForm';
import { finalizarAction } from '../carrinho/actions';
import type { Preview } from '../carrinho/page';

export const metadata = { title: 'Finalizar compra', robots: { index: false } };
const M: Record<string, string> = { shipping: 'Envio', pickup: 'Retirada no local', arranged: 'A combinar com o vendedor' };

export default async function Checkout({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect('/login?next=/checkout');
  const { data: addrs } = await supabase.from('addresses').select('*').eq('owner_user_id', user.id).is('deleted_at', null).order('is_default', { ascending: false });
  const addr = (addrs ?? []).find((a) => a.id === sp.addr) ?? (addrs ?? [])[0];
  const ship: Record<string, string> = {}; for (const [k, v] of Object.entries(sp)) if (k.startsWith('ship_') && v) ship[k.slice(5)] = v;
  const { data } = await supabase.rpc('cart_preview', { p_state: addr?.state ?? null, p_shipping: ship });
  const pv = data as Preview | null;
  if (!pv || pv.empty) redirect('/carrinho');
  if (!addr) return <div className="space-y-3"><h1 className="text-2xl font-bold">Finalizar compra</h1><div className="card text-sm">Cadastre um endereço de entrega para continuar. <Link href="/conta/enderecos" className="text-verde-500 underline">Cadastrar endereço</Link></div></div>;
  return (
    <div className="space-y-4"><h1 className="text-2xl font-bold">Finalizar compra</h1>{sp.erro && <Alert>{sp.erro}</Alert>}
      <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
        <AutoForm><div className="space-y-4">
          <section className="card"><h2 className="mb-2 font-semibold">Endereço de entrega</h2><label htmlFor="addr" className="sr-only">Endereço</label>
            <select id="addr" name="addr" defaultValue={addr.id} className="input">{(addrs ?? []).map((a) => <option key={a.id} value={a.id}>{a.recipient} — {a.street}, {a.number} · {a.city}/{a.state} · {maskCep(a.cep)}</option>)}</select>
            <p className="mt-1 text-xs"><Link href="/conta/enderecos" className="text-verde-500 underline">Gerenciar endereços</Link></p></section>
          {pv.sellers.map((s: any) => (
            <fieldset key={s.org_id} className="card"><legend className="px-1 text-sm font-semibold">Entrega — {s.name} ({formatBRL(s.subtotal)})</legend>
              {!s.has_options ? <Alert>Este vendedor ainda não configurou entrega/retirada. Remova os itens dele ou solicite orçamento.</Alert> : (
                <ul className="space-y-2 text-sm">{s.options.map((o: any) => (
                  <li key={o.id}><label className={`flex items-start gap-2 ${o.applicable ? '' : 'opacity-50'}`}><input type="radio" name={`ship_${s.org_id}`} value={o.id} defaultChecked={s.selected === o.id} disabled={!o.applicable} className="mt-1" />
                    <span><strong>{o.name}</strong> · {M[o.method]} · {formatBRL(o.price_cents)}{o.days != null ? ` · prazo ${o.days} dia(s)` : ''}{!o.applicable && ' · não atende o seu estado'}</span></label></li>))}</ul>)}</fieldset>))}
          <noscript><button className="btn-outline">Atualizar resumo</button></noscript></div></AutoForm>
        <aside><form action={finalizarAction} className="card space-y-2 text-sm"><h2 className="font-semibold">Resumo do pedido</h2>
          <input type="hidden" name="addr" value={addr.id} />{Object.entries(ship).map(([k, v]) => <input key={k} type="hidden" name={`ship_${k}`} value={v} />)}
          <div className="flex justify-between"><span>Subtotal</span><span>{formatBRL(pv.subtotal)}</span></div>
          {pv.discount > 0 && <div className="flex justify-between text-verde"><span>Desconto</span><span>− {formatBRL(pv.discount)}</span></div>}
          <div className="flex justify-between"><span>Frete</span><span>{formatBRL(pv.shipping)}</span></div><div className="flex justify-between text-marinho/70"><span>Taxas ao comprador</span><span>{formatBRL(0)}</span></div>
          <div className="flex justify-between border-t border-prata/60 pt-2 text-base font-bold"><span>Total</span><span>{formatBRL(pv.total)}</span></div>
          {pv.coupon && !pv.coupon.valid && <Alert>{pv.coupon.message}. Remova o cupom no carrinho.</Alert>}
          {pv.lines.some((l: any) => !l.ok) && <Alert>Há itens indisponíveis ou sem estoque. Volte ao carrinho.</Alert>}
          <button className="btn-primary w-full" disabled={!pv.can_checkout}>Finalizar e ir para o pagamento</button>
          <p className="text-xs text-marinho/60">O estoque fica reservado por 30 minutos. O pedido só é confirmado após a confirmação do pagamento.</p></form></aside></div></div>);
}
