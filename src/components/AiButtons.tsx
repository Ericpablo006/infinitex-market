'use client';
import { useState, useTransition } from 'react';
import { sugerirDescricaoAction } from '@/app/ia/actions';

/** Preenche o campo de descrição com um RASCUNHO para revisão. Não salva nada. */
export function AiDescriptionButton({ orgId }: { orgId: string }) {
  const [pending, start] = useTransition(); const [msg, setMsg] = useState<string | null>(null);
  return (
    <div className="text-sm">
      <button type="button" className="btn-outline text-xs" disabled={pending} onClick={(e) => {
        const form = e.currentTarget.closest('form')!; const fd = new FormData(); const get = (n: string) => (form.elements.namedItem(n) as HTMLInputElement | null)?.value ?? '';
        for (const k of ['name', 'categoryId', 'brand', 'manufacturer', 'unit']) fd.set(k, get(k)); fd.set('current', get('description')); fd.set('orgId', orgId);
        start(async () => { const r = await sugerirDescricaoAction(fd); if (r.ok) { (form.elements.namedItem('description') as HTMLTextAreaElement).value = r.ok.replace(/\n\n— Sugestão gerada por IA\. Revise antes de usar\.$/, ''); setMsg('Rascunho gerado por IA inserido. Revise e corrija antes de salvar.'); } else setMsg(r.error ?? 'Não foi possível gerar.'); });
      }}>{pending ? 'Gerando…' : '✨ Sugerir descrição com IA'}</button>
      {msg && <p role="status" className="mt-1 text-marinho/70">{msg}</p>}
    </div>);
}
