import type { NextRequest } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { csvResponse, toCsv } from '@/lib/csv';

export const dynamic = 'force-dynamic';
const D = /^\d{4}-\d{2}-\d{2}$/;
export async function GET(req: NextRequest) {
  const u = req.nextUrl.searchParams; const org = u.get('org') ?? '', de = u.get('de') ?? '', ate = u.get('ate') ?? '', tipo = u.get('tipo');
  if (!/^[0-9a-f-]{36}$/i.test(org) || !D.test(de) || !D.test(ate)) return new Response('Parâmetros inválidos', { status: 400 });
  const supabase = await createClient();
  // O relatório vem da função do banco (permissão por empresa + recurso do plano). Sem sessão/permissão => erro.
  const { data, error } = await supabase.rpc('seller_report', { p_org: org, p_from: de, p_to: ate });
  if (error) return new Response(error.code === '42501' ? 'Sem permissão' : error.code === 'P0001' ? error.message : 'Erro', { status: error.code === '42501' ? 403 : 400 });
  const r = data as { by_day: { d: string; orders: number; net_cents: number }[]; top_products: { name: string; quantity: number; revenue_cents: number }[] };
  const reais = (c: number) => (c / 100).toFixed(2).replace('.', ',');
  if (tipo === 'produtos') return csvResponse(`produtos_${de}_${ate}.csv`, toCsv(['Produto', 'Quantidade', 'Receita (R$)'], r.top_products.map((p) => [p.name, p.quantity, reais(p.revenue_cents)])));
  return csvResponse(`vendas_${de}_${ate}.csv`, toCsv(['Data', 'Vendas', 'Receita líquida (R$)'], r.by_day.map((x) => [x.d, x.orders, reais(x.net_cents)])));
}
