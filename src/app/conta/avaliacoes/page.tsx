import { createClient } from '@/lib/supabase/server';
import { StatefulForm, FField } from '@/components/forms';
import { avaliarAction } from '../actions2';

export const metadata = { title: 'Avaliações', robots: { index: false } };
export default async function Avaliacoes() {
  const supabase = await createClient();
  const [{ data: mine }, { data: delivered }] = await Promise.all([
    supabase.from('reviews').select('id, rating, comment, status, products(name)').order('created_at', { ascending: false }),
    supabase.from('seller_orders').select('id, order_items(product_id, product_name)').eq('status', 'delivered'),
  ]);
  const reviewed = new Set(((mine ?? []) as any[]).map((r) => r.products?.name));
  const pending = ((delivered ?? []) as any[]).flatMap((so) => so.order_items.map((it: any) => ({ so: so.id, ...it }))).filter((it) => !reviewed.has(it.product_name));
  return (
    <div className="space-y-5"><h1 className="text-2xl font-bold">Avaliações</h1>
      <section><h2 className="mb-2 font-semibold">Aguardando sua avaliação</h2>{pending.length === 0 ? <p className="text-sm text-marinho/60">Você poderá avaliar produtos depois que os pedidos forem entregues.</p> : pending.map((p) => (
        <div key={p.product_id + p.so} className="card mb-2"><p className="mb-2 font-medium">{p.product_name}</p><StatefulForm action={avaliarAction} hidden={{ productId: p.product_id, sellerOrderId: p.so }} submit="Enviar avaliação">
          <FField as="select" label="Nota" name="rating"><option value="5">5 — Excelente</option><option value="4">4 — Bom</option><option value="3">3 — Regular</option><option value="2">2 — Ruim</option><option value="1">1 — Péssimo</option></FField><FField as="textarea" label="Comentário (opcional)" name="comment" /></StatefulForm></div>))}</section>
      <section><h2 className="mb-2 font-semibold">Minhas avaliações</h2>{(mine ?? []).length === 0 ? <p className="text-sm text-marinho/60">Nenhuma avaliação.</p> : <ul className="space-y-2 text-sm">{((mine ?? []) as any[]).map((r) => <li key={r.id} className="card">{r.products?.name} — {'★'.repeat(r.rating)} <span className="text-marinho/60">({r.status === 'approved' ? 'publicada' : 'em moderação'})</span>{r.comment && <p>{r.comment}</p>}</li>)}</ul>}</section></div>);
}
