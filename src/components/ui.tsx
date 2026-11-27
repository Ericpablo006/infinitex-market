'use client';
import { useFormStatus } from 'react-dom';
import { useState, type ReactNode } from 'react';

export function SubmitButton({ children, pending: label = 'Aguarde…' }: { children: ReactNode; pending?: string }) {
  const { pending } = useFormStatus();
  return <button type="submit" className="btn-primary w-full" disabled={pending} aria-busy={pending}>{pending ? label : children}</button>;
}

export function Alert({ kind = 'error', children }: { kind?: 'error' | 'success' | 'info'; children: ReactNode }) {
  const cls = { error: 'border-red-300 bg-red-50 text-red-900', success: 'border-verde-500/40 bg-verde-50 text-verde', info: 'border-prata bg-white text-marinho' }[kind];
  return <div role={kind === 'error' ? 'alert' : 'status'} className={`whitespace-pre-line rounded-lg border px-4 py-3 text-sm ${cls}`}>{children}</div>;
}

export function Field({ label, name, type = 'text', mask, error, defaultValue, ...rest }:
  { label: string; name: string; type?: string; mask?: (v: string) => string; error?: string } & Omit<React.InputHTMLAttributes<HTMLInputElement>, 'name' | 'type'>) {
  // Com máscara o campo é controlado: o defaultValue só inicializa o estado (evita o aviso "value e defaultValue").
  const [value, setValue] = useState(mask && defaultValue != null ? mask(String(defaultValue)) : '');
  return (
    <div>
      <label htmlFor={name} className="label">{label}</label>
      <input id={name} name={name} type={type} className="input" aria-invalid={!!error} aria-describedby={error ? `${name}-err` : undefined}
        value={mask ? value : undefined} defaultValue={mask ? undefined : defaultValue} onChange={mask ? (e) => setValue(mask(e.target.value)) : undefined} {...rest} />
      {error && <p id={`${name}-err`} className="mt-1 text-sm text-red-700">{error}</p>}
    </div>
  );
}
