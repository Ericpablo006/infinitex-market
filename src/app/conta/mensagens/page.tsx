import Link from 'next/link';
import { createClient } from '@/lib/supabase/server';
import { formatDateTime } from '@/lib/br';

export const metadata = { title: 'Mensagens', robots: { index: false } };
export default async function Mensagens() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  const { data } = await supabase.from('conversations').select('id, quote_id, organizations(trade_name), quotes(number, products(name)), messages(sender_id, body, created_at, read_at)').eq('buyer_id', user!.id);
  const rows = ((data ?? []) as any[]).map((c) => { const m = [...c.messages].sort((a: any, b: any) => +new Date(b.created_at) - +new Date(a.created_at)); return { ...c, last: m[0], unread: m.filter((x: any) => !x.read_at && x.sender_id !== user!.id).length }; }).sort((a, b) => +new Date(b.last?.created_at ?? 0) - +new Date(a.last?.created_at ?? 0));
  return (
    <div className="space-y-4"><h1 className="text-2xl font-bold">Mensagens</h1>
      {rows.length === 0 ? <div className="card text-sm">Suas conversas com vendedores aparecem aqui quando você solicita um orçamento.</div> : <ul className="space-y-2">{rows.map((c) => (
        <li key={c.id}><Link href={`/conta/orcamentos/${c.quote_id}`} className="card flex items-center justify-between gap-3 text-sm hover:border-verde-500"><span className="min-w-0"><strong>{c.organizations?.trade_name}</strong> · orçamento #{c.quotes?.number}<span className="block truncate text-marinho/60">{c.last ? c.last.body : 'Sem mensagens'}</span></span>
          <span className="shrink-0 text-right text-xs text-marinho/60">{c.last && formatDateTime(c.last.created_at)}{c.unread > 0 && <span className="ml-2 rounded-full bg-verde px-2 py-0.5 text-white">{c.unread}</span>}</span></Link></li>))}</ul>}</div>);
}
