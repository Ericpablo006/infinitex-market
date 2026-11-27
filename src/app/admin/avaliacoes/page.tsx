import { createClient } from '@/lib/supabase/server';
import { requireAdmin } from '@/lib/admin';
import { avaliacaoAction } from '../actions';
import { Alert } from '@/components/ui';
export default async function Avaliacoes({ searchParams }: { searchParams: Promise<{ erro?: string }> }) {
  await requireAdmin('suporte'); const sp = await searchParams;
  const { data } = await (await createClient()).from('reviews').select('id, rating, comment, created_at, products(name)').eq('status', 'pending').order('created_at').limit(100);
  return (<div className="space-y-4"><h1 className="text-2xl font-bold">Moderação de avaliações</h1>{sp.erro && <Alert>{sp.erro}</Alert>}
    {(data ?? []).length === 0 ? <div className="card text-sm">Nada pendente.</div> : <ul className="space-y-2">{((data ?? []) as any[]).map((r) => <li key={r.id} className="card text-sm"><p><strong>{r.products?.name}</strong> — {'★'.repeat(r.rating)}</p>{r.comment && <p className="my-1 whitespace-pre-line">{r.comment}</p>}
      <form action={avaliacaoAction} className="mt-2 flex gap-2"><input type="hidden" name="id" value={r.id} /><button name="decision" value="approve" className="btn-primary text-xs">Publicar</button><button name="decision" value="reject" className="btn-outline text-xs">Rejeitar</button></form></li>)}</ul>}</div>);
}
