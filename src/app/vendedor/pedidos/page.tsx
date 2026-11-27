import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { getSellerContext, dbMessage } from '@/lib/seller';
import { can } from '@/lib/rbac';
import { formatBRL, formatDateTime } from '@/lib/br';
import { Alert } from '@/components/ui';
import { z } from 'zod';

export const metadata = { title: 'Pedidos recebidos', robots: { index: false } };
const SS: Record<string, string> = { awaiting_payment: 'Aguardando pagamento', confirmed: 'Confirmado', preparing: 'Em preparação', shipped: 'Enviado', delivered: 'Entregue', cancelled: 'Cancelado', returned: 'Devolvido' };
const NEXT: Record<string, [string, string]> = { confirmed: ['preparing', 'Iniciar preparação'], preparing: ['shipped', 'Marcar como enviado'], shipped: ['delivered', 'Confirmar entrega'] };

async function avancar(fd: FormData) {
  'use server';
  const org = String(fd.get('orgId'));
  const { error } = await (await createClient()).rpc('seller_advance_order', { p_seller_order: String(fd.get('id')), p_status: String(fd.get('status')) });
  revalidatePath('/vendedor/pedidos');
  redirect(`/vendedor/pedidos?org=${org}${error ? '&erro=' + encodeURIComponent(dbMessage(error, 'Transição não permitida.')) : ''}`);
}
const MAG: number[][] = [[0x25, 0x50, 0x44, 0x46], [0xff, 0xd8, 0xff], [0x89, 0x50, 0x4e, 0x47]];
async function comprovante(fd: FormData) {
  'use server';
  const org = String(fd.get('orgId')), id = String(fd.get('id')), f = fd.get('file');
  const back = (e?: string) => redirect(`/vendedor/pedidos?org=${org}${e ? '&erro=' + encodeURIComponent(e) : ''}`);
  if (!(f instanceof File) || f.size === 0 || f.size > 8 * 1024 * 1024) back('Envie um PDF ou imagem de até 8 MB.');
  const file = f as File; const head = new Uint8Array(await file.slice(0, 4).arrayBuffer());
  if (!MAG.some((m) => m.every((b, i) => head[i] === b))) back('Formato inválido. Use PDF, JPG ou PNG.');
  const supabase = await createClient();
  const path = `${id}/${crypto.randomUUID()}.${head[0] === 0x25 ? 'pdf' : head[0] === 0x89 ? 'png' : 'jpg'}`;
  const up = await supabase.storage.from('delivery-proofs').upload(path, file, { contentType: head[0] === 0x25 ? 'application/pdf' : file.type });
  if (up.error) back('Falha ao enviar o comprovante.');
  await supabase.from('shipments').update({ proof_path: path }).eq('seller_order_id', id);
  revalidatePath('/vendedor/pedidos'); back();
}
async function rastreio(fd: FormData) {
  'use server';
  const org = String(fd.get('orgId'));
  const p = z.object({ carrier: z.string().trim().max(80), code: z.string().trim().max(60) }).safeParse({ carrier: fd.get('carrier'), code: fd.get('code') });
  if (p.success) await (await createClient()).from('shipments').update({ carrier: p.data.carrier || null, tracking_code: p.data.code || null }).eq('seller_order_id', String(fd.get('id')));
  revalidatePath('/vendedor/pedidos'); redirect(`/vendedor/pedidos?org=${org}`);
}

export default async function Pedidos({ searchParams }: { searchParams: Promise<{ org?: string; erro?: string }> }) {
  const sp = await searchParams; const ctx = await getSellerContext(sp.org);
  if (!can(ctx.role, 'orders.read') && !can(ctx.role, 'orders.manage')) return <Alert>Sem permissão para ver pedidos.</Alert>;
  const manage = can(ctx.role, 'orders.manage');
  const supabase = await createClient();
  const { data: carriers } = await supabase.from('carriers').select('name').eq('active', true).order('name');
  const { data } = await supabase.from('seller_orders').select('id, status, subtotal_cents, shipping_cents, total_cents, seller_net_cents, commission_cents, commission_bps, delivery_method, shipping_address, created_at, shipments(carrier, tracking_code, proof_path), order_items(product_name, quantity, unit_price_cents)').eq('organization_id', ctx.org.id).neq('status', 'cancelled').order('created_at', { ascending: false }).limit(100);
  const rows = (data ?? []) as any[];
  return (
    <div className="space-y-4"><h1 className="text-2xl font-bold">Pedidos recebidos</h1>{sp.erro && <Alert>{sp.erro}</Alert>}<datalist id="carriers">{(carriers ?? []).map((c) => <option key={c.name} value={c.name} />)}</datalist>
      <p className="text-sm text-marinho/70">Pedidos só aparecem aqui depois do pagamento confirmado pelo provedor. Pedidos aguardando pagamento ficam com o estoque reservado, mas ainda não devem ser preparados.</p>
      {rows.length === 0 ? <div className="card text-sm">Nenhum pedido ainda.</div> : rows.map((r) => {
        const a = r.shipping_address, nx = NEXT[r.status]; const hid = <><input type="hidden" name="orgId" value={ctx.org.id} /><input type="hidden" name="id" value={r.id} /></>;
        return (<section key={r.id} className="card space-y-2 text-sm"><div className="flex flex-wrap justify-between gap-2"><strong>{formatDateTime(r.created_at)}</strong><span className="font-medium">{SS[r.status]}</span></div>
          <ul className="list-disc pl-5">{r.order_items.map((it: any, i: number) => <li key={i}>{it.quantity} × {it.product_name} ({formatBRL(it.unit_price_cents)})</li>)}</ul>
          <p>Total do pedido {formatBRL(r.total_cents)} · Comissão ({(r.commission_bps / 100).toFixed(2)}%) {formatBRL(r.commission_cents)} · <strong>Líquido a receber {formatBRL(r.seller_net_cents)}</strong></p>
          <p className="text-marinho/70">Entrega: {a.recipient} — {a.street}, {a.number} · {a.district} · {a.city}/{a.state} · CEP {a.cep}</p>
          {manage && nx && <form action={avancar}>{hid}<input type="hidden" name="status" value={nx[0]} /><button className="btn-primary text-xs">{nx[1]}</button></form>}
          {manage && ['preparing', 'shipped', 'delivered'].includes(r.status) && <form action={rastreio} className="flex flex-wrap items-end gap-2">{hid}<div><label className="label" htmlFor={`c${r.id}`}>Transportadora</label><input id={`c${r.id}`} name="carrier" list="carriers" defaultValue={r.shipments?.carrier ?? ''} className="input" /></div><div><label className="label" htmlFor={`t${r.id}`}>Código de rastreio</label><input id={`t${r.id}`} name="code" defaultValue={r.shipments?.tracking_code ?? ''} className="input" /></div><button className="btn-outline text-xs">Salvar rastreio</button></form>}
          {manage && ['shipped', 'delivered'].includes(r.status) && <form action={comprovante} encType="multipart/form-data" className="flex flex-wrap items-end gap-2">{hid}<div><label className="label" htmlFor={`f${r.id}`}>Comprovante de entrega{r.shipments?.proof_path ? ' (já enviado — enviar outro substitui)' : ''}</label><input id={`f${r.id}`} name="file" type="file" accept="application/pdf,image/jpeg,image/png" className="input" /></div><button className="btn-outline text-xs">Enviar comprovante</button></form>}</section>);
      })}</div>);
}
