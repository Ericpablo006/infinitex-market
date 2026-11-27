import type { NextRequest } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { csvResponse, toCsv } from '@/lib/csv';
import { canAdmin, type PlatformRole } from '@/lib/rbac';
import { logSecurityEvent } from '@/lib/admin';

export const dynamic = 'force-dynamic';
const r2 = (c: number) => (c / 100).toFixed(2).replace('.', ',');
export async function GET(req: NextRequest) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return new Response('Não autenticado', { status: 401 });
  const { data: st } = await supabase.from('platform_staff').select('role').eq('user_id', user.id);
  if (!canAdmin((st ?? []).map((s) => s.role as PlatformRole), 'financeiro')) { await logSecurityEvent('admin_export_denied', { user_id: user.id }); return new Response('Sem permissão', { status: 403 }); }
  const tipo = req.nextUrl.searchParams.get('tipo'); const L = 5000;
  await logSecurityEvent('admin_export', { user_id: user.id, tipo });
  if (tipo === 'pedidos') { const { data } = await supabase.from('orders').select('number, status, subtotal_cents, discount_cents, shipping_cents, total_cents, created_at, paid_at').order('created_at', { ascending: false }).limit(L); return csvResponse('pedidos.csv', toCsv(['Número', 'Status', 'Subtotal', 'Desconto', 'Frete', 'Total', 'Criado em', 'Pago em'], (data ?? []).map((o) => [o.number, o.status, r2(o.subtotal_cents), r2(o.discount_cents), r2(o.shipping_cents), r2(o.total_cents), o.created_at, o.paid_at]))); }
  if (tipo === 'pagamentos') { const { data } = await supabase.from('payments').select('provider, method, status, amount_cents, refunded_cents, is_sandbox, created_at, paid_at').order('created_at', { ascending: false }).limit(L); return csvResponse('pagamentos.csv', toCsv(['Provedor', 'Meio', 'Status', 'Valor', 'Reembolsado', 'Teste', 'Criado em', 'Pago em'], (data ?? []).map((p) => [p.provider, p.method, p.status, r2(p.amount_cents), r2(p.refunded_cents), p.is_sandbox ? 'sim' : 'não', p.created_at, p.paid_at]))); }
  if (tipo === 'razao') { const { data } = await supabase.from('ledger_entries').select('id, organization_id, kind, amount_cents, description, created_at').order('id', { ascending: false }).limit(L); return csvResponse('razao.csv', toCsv(['ID', 'Empresa', 'Tipo', 'Valor', 'Descrição', 'Data'], (data ?? []).map((e) => [e.id, e.organization_id ?? 'PLATAFORMA', e.kind, r2(e.amount_cents), e.description, e.created_at]))); }
  if (tipo === 'repasses') { const { data } = await supabase.from('payouts').select('organization_id, amount_cents, status, release_at, paid_at, provider_payout_id').order('release_at', { ascending: false }).limit(L); return csvResponse('repasses.csv', toCsv(['Empresa', 'Valor', 'Status', 'Liberação', 'Pago em', 'Referência'], (data ?? []).map((p) => [p.organization_id, r2(p.amount_cents), p.status, p.release_at, p.paid_at, p.provider_payout_id]))); }
  if (tipo === 'comissoes') { const { data } = await supabase.from('commissions').select('organization_id, rate_bps, base_cents, amount_cents, created_at').order('created_at', { ascending: false }).limit(L); return csvResponse('comissoes.csv', toCsv(['Empresa', 'Taxa (%)', 'Base', 'Comissão', 'Data'], (data ?? []).map((c) => [c.organization_id, (c.rate_bps / 100).toFixed(2).replace('.', ','), r2(c.base_cents), r2(c.amount_cents), c.created_at]))); }
  return new Response('Tipo inválido', { status: 400 });
}
