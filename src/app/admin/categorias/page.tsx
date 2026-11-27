import { createClient } from '@/lib/supabase/server';
import { requireAdmin } from '@/lib/admin';
import { StatefulForm, FField, FCheck } from '@/components/forms';
import { categoriaAction, categoriaToggleAction } from '../actions';
import { Alert } from '@/components/ui';

export default async function Categorias({ searchParams }: { searchParams: Promise<{ erro?: string }> }) {
  await requireAdmin('empresas'); const sp = await searchParams;
  const { data } = await (await createClient()).from('categories').select('*').order('sort_order').order('name');
  const roots = (data ?? []).filter((c) => !c.parent_id);
  return (
    <div className="space-y-4"><h1 className="text-2xl font-bold">Categorias e subcategorias</h1>{sp.erro && <Alert>{sp.erro}</Alert>}
      <ul className="space-y-2">{roots.map((c) => (
        <li key={c.id} className="card text-sm"><div className="flex flex-wrap items-center justify-between gap-2"><span><strong>{c.name}</strong>{c.is_service && ' · serviços'}{c.requires_documentation && ' · REGULADA (exige documentação)'}{!c.active && ' · inativa'}</span>
          <form action={categoriaToggleAction}><input type="hidden" name="id" value={c.id} /><input type="hidden" name="active" value={String(!c.active)} /><button className="btn-outline text-xs">{c.active ? 'Desativar' : 'Ativar'}</button></form></div>
          {(data ?? []).filter((s) => s.parent_id === c.id).map((s) => <p key={s.id} className="ml-4 mt-1 text-marinho/70">↳ {s.name}{!s.active && ' (inativa)'}</p>)}</li>))}</ul>
      <section className="card"><h2 className="mb-3 font-semibold">Nova categoria / subcategoria</h2><StatefulForm action={categoriaAction} submit="Criar">
        <FField label="Nome" name="name" required /><FField as="select" label="Categoria-mãe (vazio = categoria principal)" name="parent"><option value="">—</option>{roots.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</FField>
        <FCheck label="Categoria de serviços" name="is_service" /><FCheck label="Produto regulado (exige documentação aprovada para publicar)" name="requires_documentation" /><FField label="Orientação sobre a documentação" name="hint" /></StatefulForm></section></div>);
}
