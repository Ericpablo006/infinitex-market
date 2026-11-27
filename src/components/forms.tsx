'use client';
import { createContext, useActionState, useContext, useState, type ReactNode } from 'react';
import { Alert, SubmitButton } from './ui';
import type { FormState } from '@/app/auth/actions';

const Ctx = createContext<FormState>({});

/** Formulário com estado de Server Action: mostra erro geral, sucesso e erros por campo (via FField). */
export function StatefulForm({ action, children, submit = 'Salvar', pending, hidden, className = 'space-y-3' }:
  { action: (s: FormState, fd: FormData) => Promise<FormState>; children: ReactNode; submit?: string; pending?: string; hidden?: Record<string, string>; className?: string }) {
  const [s, formAction] = useActionState(action, {} as FormState);
  return (
    <Ctx.Provider value={s}>
      <form action={formAction} className={className} noValidate>
        {Object.entries(hidden ?? {}).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
        {s.error && <Alert>{s.error}</Alert>}
        {s.ok && <Alert kind="success">{s.ok}</Alert>}
        {children}
        <div className="max-w-xs"><SubmitButton pending={pending}>{submit}</SubmitButton></div>
      </form>
    </Ctx.Provider>
  );
}

type Common = { label: string; name: string; hint?: string; required?: boolean };
export function FField({ label, name, hint, required, as = 'input', children, ...rest }:
  Common & { as?: 'input' | 'textarea' | 'select'; children?: ReactNode } & Record<string, unknown>) {
  const err = useContext(Ctx).fieldErrors?.[name];
  const props = { id: name, name, className: 'input', required, 'aria-invalid': !!err, 'aria-describedby': err ? `${name}-e` : undefined, ...rest } as Record<string, unknown>;
  return (
    <div>
      <label htmlFor={name} className="label">{label}{required && <span aria-hidden> *</span>}</label>
      {as === 'textarea' ? <textarea rows={4} {...props} /> : as === 'select' ? <select {...props}>{children}</select> : <input {...props} />}
      {hint && <p className="mt-1 text-xs text-marinho/60">{hint}</p>}
      {err && <p id={`${name}-e`} className="mt-1 text-sm text-red-700">{err}</p>}
    </div>
  );
}
export function FCheck({ label, name, defaultChecked }: { label: string; name: string; defaultChecked?: boolean }) {
  return <label className="flex items-center gap-2 text-sm"><input type="checkbox" name={name} defaultChecked={defaultChecked} /> {label}</label>;
}

export function ConfirmButton({ children, message, className = 'btn-outline text-xs', name, value }: { children: ReactNode; message: string; className?: string; name?: string; value?: string }) {
  const [, force] = useState(0);
  return <button type="submit" name={name} value={value} className={className} onClick={(e) => { if (!confirm(message)) { e.preventDefault(); force((n) => n + 1); } }}>{children}</button>;
}
