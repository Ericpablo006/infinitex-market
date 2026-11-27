'use server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { dbMessage } from '@/lib/seller';

const str = (fd: FormData, k: string) => String(fd.get(k) ?? '');
const enc = encodeURIComponent;
const qty = (v: string) => { const n = Number(v); return Number.isInteger(n) && n >= 0 && n <= 100000 ? n : null; };
const safe = (p: string, d: string) => (p.startsWith('/') && !p.startsWith('//') ? p : d);

export async function adicionarAoCarrinhoAction(fd: FormData) {
  const supabase = await createClient();
  const back = safe(str(fd, 'back'), '/produtos');
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect('/login?next=' + enc(back));
  const add = qty(str(fd, 'quantity')); const variant = str(fd, 'variantId');
  if (!add || add < 1) redirect(`${back}?erro=${enc('Informe uma quantidade válida.')}`);
  const { data: cart } = await supabase.from('carts').select('id').eq('user_id', user.id).eq('status', 'open').maybeSingle();
  const { data: cur } = cart ? await supabase.from('cart_items').select('quantity').eq('cart_id', cart.id).eq('variant_id', variant).maybeSingle() : { data: null };
  const { error } = await supabase.rpc('cart_set_item', { p_variant: variant, p_quantity: Math.min((cur?.quantity ?? 0) + add, 100000) });
  if (error) redirect(`${back}?erro=${enc(dbMessage(error, 'Não foi possível adicionar ao carrinho.'))}`);
  revalidatePath('/', 'layout'); redirect('/carrinho');
}

export async function atualizarItemAction(fd: FormData) {
  const supabase = await createClient(); const q = qty(str(fd, 'quantity'));
  if (q === null) redirect('/carrinho?erro=' + enc('Quantidade inválida.'));
  const { error } = await supabase.rpc('cart_set_item', { p_variant: str(fd, 'variantId'), p_quantity: q });
  revalidatePath('/', 'layout'); if (error) redirect('/carrinho?erro=' + enc(dbMessage(error, 'Não foi possível atualizar.'))); redirect('/carrinho');
}

export async function cupomAction(fd: FormData) {
  const supabase = await createClient();
  const back = safe(str(fd, 'back'), '/carrinho');
  const { error } = str(fd, 'op') === 'remove' ? await supabase.rpc('cart_remove_coupon') : await supabase.rpc('cart_apply_coupon', { p_code: str(fd, 'code').slice(0, 40) });
  revalidatePath('/', 'layout'); redirect(back + (error ? `${back.includes('?') ? '&' : '?'}erro=${enc(dbMessage(error, 'Cupom inválido.'))}` : ''));
}

export async function finalizarAction(fd: FormData) {
  const supabase = await createClient();
  const addr = str(fd, 'addr'); const shipping: Record<string, string> = {};
  for (const [k, v] of fd.entries()) if (k.startsWith('ship_') && typeof v === 'string' && v) shipping[k.slice(5)] = v;
  const { data, error } = await supabase.rpc('checkout_create_order', { p_address_id: addr, p_shipping: shipping, p_hold_minutes: 30 });
  if (error) redirect(`/checkout?addr=${enc(addr)}&erro=${enc(dbMessage(error, 'Não foi possível finalizar o pedido.'))}`);
  revalidatePath('/', 'layout'); redirect(`/conta/pedidos/${data}?novo=1`);
}
