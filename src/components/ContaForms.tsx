'use client';
import { useActionState } from 'react';
import { Alert, Field, SubmitButton } from './ui';
import { atualizarPerfilAction, criarEmpresaAction } from '@/app/conta/actions';
import { maskCnpj, maskCpf, maskPhone, onlyDigits } from '@/lib/br';
import type { FormState } from '@/app/auth/actions';
import { useState } from 'react';

const init: FormState = {};
export function PerfilForm({ fullName, phone }: { fullName: string; phone: string }) {
  const [s, action] = useActionState(atualizarPerfilAction, init);
  return (
    <form action={action} className="space-y-3" noValidate>
      {s.error && <Alert>{s.error}</Alert>}{s.ok && <Alert kind="success">{s.ok}</Alert>}
      <Field label="Nome completo" name="fullName" defaultValue={fullName} required error={s.fieldErrors?.fullName} />
      <Field label="Telefone / WhatsApp" name="phone" mask={maskPhone} defaultValue={maskPhone(phone)} required error={s.fieldErrors?.phone} />
      <SubmitButton pending="Salvando…">Salvar dados</SubmitButton>
    </form>
  );
}
export function EmpresaForm() {
  const [s, action] = useActionState(criarEmpresaAction, init);
  const [doc, setDoc] = useState('');
  const mask = (v: string) => (onlyDigits(v).length > 11 ? maskCnpj(v) : maskCpf(v));
  return (
    <form action={action} className="space-y-3" noValidate>
      {s.error && <Alert>{s.error}</Alert>}{s.ok && <Alert kind="success">{s.ok}</Alert>}
      <Field label="Razão social / nome completo" name="legalName" required error={s.fieldErrors?.legalName} />
      <Field label="Nome fantasia (aparece na loja)" name="tradeName" required error={s.fieldErrors?.tradeName} />
      <Field label="CNPJ ou CPF" name="document" mask={(v) => { const m = mask(v); setDoc(m); return m; }} inputMode="numeric" required error={s.fieldErrors?.document} />
      <input type="hidden" name="_doc" value={doc} />
      <div>
        <label htmlFor="kind" className="label">Tipo</label>
        <select id="kind" name="kind" className="input"><option value="empresa">Empresa / revenda / cooperativa</option><option value="prestador_autonomo">Prestador de serviços autônomo</option></select>
      </div>
      <SubmitButton pending="Cadastrando…">Cadastrar empresa</SubmitButton>
    </form>
  );
}
