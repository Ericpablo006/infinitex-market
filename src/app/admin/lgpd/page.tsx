import { createClient } from '@/lib/supabase/server';
import { requireAdmin } from '@/lib/admin';
import { lgpdAction } from '../actions';
import { formatDate } from '@/lib/br';
import { Alert } from '@/components/ui';
const KIND: Record<string, string> = { access: 'Acesso', correction: 'Correção', deletion: 'Exclusão', portability: 'Portabilidade', revoke_consent: 'Revogação de consentimento' };
const ST: Record<string, string> = { open: 'Aberta', in_progress: 'Em andamento', completed: 'Concluída', rejected: 'Recusada' };
export default async function Lgpd({ searchParams }: { searchParams: Promise<{ erro?: string }> }) {
  await requireAdmin('suporte'); const sp = await searchParams;
  const { data } = await (await createClient()).from('data_requests').select('id, kind, status, details, created_at, profiles(full_name)').order('created_at', { ascending: false }).limit(100);
  return (<div className="space-y-4"><h1 className="text-2xl font-bold">Solicitações LGPD</h1>{sp.erro && <Alert>{sp.erro}</Alert>}
    <p className="text-xs text-marinho/60">Prazo legal de resposta: 15 dias (art. 19, II, LGPD). A execução da exportação/anonimização é manual nesta versão; este painel controla o andamento e registra a conclusão.</p>
    {(data ?? []).length === 0 ? <div className="card text-sm">Nenhuma solicitação.</div> : <ul className="space-y-2">{((data ?? []) as any[]).map((r) => <li key={r.id} className="card text-sm"><p><strong>{KIND[r.kind]}</strong> · {r.profiles?.full_name} · {formatDate(r.created_at)} · {ST[r.status]}</p>{r.details && <p className="whitespace-pre-line text-marinho/70">{r.details}</p>}
      {['open', 'in_progress'].includes(r.status) && <form action={lgpdAction} className="mt-2 flex gap-2"><input type="hidden" name="id" value={r.id} /><button name="status" value="in_progress" className="btn-outline text-xs">Em andamento</button><button name="status" value="completed" className="btn-primary text-xs">Concluir</button><button name="status" value="rejected" className="btn-outline text-xs">Recusar</button></form>}</li>)}</ul>}</div>);
}
