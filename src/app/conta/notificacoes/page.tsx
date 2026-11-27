import Link from 'next/link';
import { createClient } from '@/lib/supabase/server';
import { formatDateTime } from '@/lib/br';
import { lerNotificacoesAction } from '../actions2';

export const metadata = { title: 'Notificações', robots: { index: false } };
export default async function Notificacoes() {
  const { data } = await (await createClient()).from('notifications').select('*').order('created_at', { ascending: false }).limit(50);
  const unread = (data ?? []).filter((n) => !n.read_at).length;
  return (
    <div className="space-y-4"><div className="flex items-center justify-between"><h1 className="text-2xl font-bold">Notificações</h1>{unread > 0 && <form action={lerNotificacoesAction}><button className="btn-outline text-xs">Marcar todas como lidas ({unread})</button></form>}</div>
      {(data ?? []).length === 0 ? <div className="card text-sm">Sem notificações.</div> : <ul className="space-y-2">{(data ?? []).map((n) => <li key={n.id} className={`card text-sm ${n.read_at ? '' : 'border-verde-500'}`}>{n.link ? <Link href={n.link} className="font-medium text-verde-500 underline">{n.title}</Link> : <strong>{n.title}</strong>}{n.body && <p>{n.body}</p>}<p className="text-xs text-marinho/60">{formatDateTime(n.created_at)}</p></li>)}</ul>}</div>);
}
