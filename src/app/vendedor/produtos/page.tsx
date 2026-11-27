import Link from 'next/link';
import { createClient } from '@/lib/supabase/server';
import { getSellerContext } from '@/lib/seller';
import { formatBRL } from '@/lib/br';
import { operarProdutoAction } from '../actions';
import { ConfirmButton } from '@/components/forms';
import { Alert } from '@/components/ui';

const ST: Record<string, string> = { draft: 'Rascunho', active: 'Ativo', paused: 'Pausado', archived: 'Arquivado' };
const AP: Record<string, string> = { draft: '—', pending: 'Em análise', approved: 'Aprovado', rejected: 'Rejeitado' };

export default async function Produtos({ searchParams }: { searchParams: Promise<{ org?: string; erro?: string; q?: string }> }) {
  const sp = await searchParams; const ctx = await getSellerContext(sp.org);
  const supabase = await createClient();
  let q = supabase.from('products').select('id, name, sku, price_cents, status, approval, rejection_reason, featured, product_variants(inventory(quantity_on_hand, quantity_reserved))')
    .eq('organization_id', ctx.org.id).is('deleted_at', null).order('created_at', { ascending: false }).limit(200);
  if (sp.q) q = q.ilike('name', `%${sp.q.replace(/[%,()*]/g, ' ')}%`);
  const { data } = await q;
  const rows = (data ?? []) as unknown as { id: string; name: string; sku: string | null; price_cents: number; status: string; approval: string; rejection_reason: string | null; featured: boolean; product_variants: { inventory: { quantity_on_hand: number; quantity_reserved: number } | null }[] }[];
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2"><h1 className="text-2xl font-bold">Produtos</h1><Link className="btn-primary" href={`/vendedor/produtos/novo?org=${ctx.org.id}`}>Novo produto</Link></div>
      {sp.erro && <Alert>{sp.erro}</Alert>}
      <form className="flex max-w-sm gap-2" role="search"><input type="hidden" name="org" value={ctx.org.id} /><label className="sr-only" htmlFor="qq">Buscar</label><input id="qq" name="q" defaultValue={sp.q} placeholder="Buscar por nome" className="input" /><button className="btn-outline">Buscar</button></form>
      {rows.length === 0 ? <div className="card text-sm">Nenhum produto cadastrado ainda. Clique em <strong>Novo produto</strong> para começar.</div> : (
        <div className="overflow-x-auto"><table className="w-full min-w-[640px] text-left text-sm">
          <thead className="text-xs uppercase text-marinho/60"><tr><th className="py-2">Produto</th><th>Preço</th><th>Estoque</th><th>Status</th><th>Revisão</th><th /></tr></thead>
          <tbody>{rows.map((p) => {
            const stock = p.product_variants.reduce((s, v) => s + (v.inventory ? v.inventory.quantity_on_hand - v.inventory.quantity_reserved : 0), 0);
            const hidden = (op: string) => <><input type="hidden" name="orgId" value={ctx.org.id} /><input type="hidden" name="id" value={p.id} /><input type="hidden" name="op" value={op} /></>;
            return (
              <tr key={p.id} className="border-t border-prata/50 align-top">
                <td className="py-2"><Link className="font-medium text-verde-500 underline" href={`/vendedor/produtos/${p.id}?org=${ctx.org.id}`}>{p.name}</Link>{p.sku && <span className="block text-xs text-marinho/60">SKU {p.sku}</span>}</td>
                <td>{formatBRL(p.price_cents)}</td><td className={stock <= 0 ? 'font-semibold text-red-700' : ''}>{stock}</td><td>{ST[p.status]}</td>
                <td>{AP[p.approval]}{p.rejection_reason && <span className="block max-w-[200px] text-xs text-red-700">{p.rejection_reason}</span>}</td>
                <td><div className="flex flex-wrap gap-1">
                  {p.status === 'active' ? <form action={operarProdutoAction}>{hidden('pause')}<button className="btn-outline text-xs">Pausar</button></form>
                    : <form action={operarProdutoAction}>{hidden('publish')}<button className="btn-outline text-xs">Publicar</button></form>}
                  <form action={operarProdutoAction}>{hidden('duplicate')}<button className="btn-outline text-xs">Duplicar</button></form>
                  <form action={operarProdutoAction}>{hidden('delete')}<ConfirmButton message="Excluir este produto? Ele deixará de aparecer no marketplace.">Excluir</ConfirmButton></form>
                </div></td></tr>);
          })}</tbody></table></div>)}
    </div>
  );
}
