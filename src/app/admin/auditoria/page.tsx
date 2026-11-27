import { createClient } from '@/lib/supabase/server';
import { requireAdmin } from '@/lib/admin';
import { formatDateTime } from '@/lib/br';

const GROUPS: Record<string, string> = { all: 'Tudo', security: 'Acessos e segurança', financial: 'Financeiro', admin: 'Ações administrativas' };
export default async function Auditoria({ searchParams }: { searchParams: Promise<{ g?: string; table?: string }> }) {
  await requireAdmin('auditoria'); const sp = await searchParams;
  let q = (await createClient()).from('audit_logs').select('id, actor_id, actor_role, action, table_name, record_id, new_data, ip, created_at').order('created_at', { ascending: false }).limit(200);
  if (sp.g === 'security') q = q.eq('table_name', 'security');
  else if (sp.g === 'financial') q = q.in('table_name', ['payments', 'payouts', 'commission_rules', 'subscriptions', 'subscription_invoices', 'orders', 'seller_orders']);
  else if (sp.g === 'admin') q = q.not('actor_role', 'is', null);
  const { data } = await q;
  return (<div className="space-y-4"><h1 className="text-2xl font-bold">Auditoria</h1>
    <nav className="flex flex-wrap gap-2 text-sm" aria-label="Filtro">{Object.entries(GROUPS).map(([k, l]) => <a key={k} className="btn-outline" href={`/admin/auditoria?g=${k}`}>{l}</a>)}</nav>
    <p className="text-xs text-marinho/60">Registro imutável. E-mails de tentativas de login não são gravados em claro (apenas hash parcial).</p>
    <div className="overflow-x-auto"><table className="w-full min-w-[720px] text-left text-xs"><thead className="uppercase text-marinho/60"><tr><th className="py-2">Quando</th><th>Ação</th><th>Tabela/registro</th><th>Autor</th><th>IP</th><th>Detalhes</th></tr></thead>
      <tbody>{((data ?? []) as any[]).map((l) => <tr key={l.id} className="border-t border-prata/50 align-top"><td className="py-1.5">{formatDateTime(l.created_at)}</td><td>{l.action}</td><td>{l.table_name} {l.record_id?.slice(0, 8)}</td><td>{l.actor_role ?? l.actor_id?.slice(0, 8) ?? '—'}</td><td>{l.ip ?? '—'}</td><td className="max-w-[260px] truncate" title={JSON.stringify(l.new_data)}>{l.new_data ? JSON.stringify(l.new_data).slice(0, 120) : ''}</td></tr>)}</tbody></table></div></div>);
}
