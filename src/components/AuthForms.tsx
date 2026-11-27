'use client';
import { useActionState, useState } from 'react';
import Link from 'next/link';
import { Alert, Field, SubmitButton } from './ui';
import { cadastroAction, loginAction, recuperarAction, redefinirAction, type FormState } from '@/app/auth/actions';
import { maskCnpj, maskCpf, maskPhone } from '@/lib/br';

const init: FormState = {};

export function LoginForm({ next }: { next?: string }) {
  const [s, action] = useActionState(loginAction, init);
  return (
    <form action={action} className="space-y-4" noValidate>
      {s.error && <Alert>{s.error}</Alert>}
      <input type="hidden" name="next" value={next ?? '/conta'} />
      <Field label="E-mail" name="email" type="email" autoComplete="email" required error={s.fieldErrors?.email} />
      <Field label="Senha" name="password" type="password" autoComplete="current-password" required error={s.fieldErrors?.password} />
      <SubmitButton pending="Entrando…">Entrar</SubmitButton>
      <p className="text-sm"><Link href="/recuperar-senha" className="text-verde-500 underline">Esqueci minha senha</Link> · <Link href="/cadastro" className="text-verde-500 underline">Criar conta</Link></p>
    </form>
  );
}

export function CadastroForm() {
  const [s, action] = useActionState(cadastroAction, init);
  const [type, setType] = useState<'pf' | 'pj'>('pf');
  if (s.ok) return <Alert kind="success">{s.ok}</Alert>;
  return (
    <form action={action} className="space-y-4" noValidate>
      {s.error && <Alert>{s.error}</Alert>}
      <fieldset>
        <legend className="label">Tipo de cadastro</legend>
        <div className="flex gap-4 text-sm">
          <label className="flex items-center gap-2"><input type="radio" name="personType" value="pf" checked={type === 'pf'} onChange={() => setType('pf')} /> Pessoa física</label>
          <label className="flex items-center gap-2"><input type="radio" name="personType" value="pj" checked={type === 'pj'} onChange={() => setType('pj')} /> Pessoa jurídica</label>
        </div>
      </fieldset>
      <Field label={type === 'pf' ? 'Nome completo' : 'Nome do responsável'} name="fullName" autoComplete="name" required error={s.fieldErrors?.fullName} />
      <Field key={type} label={type === 'pf' ? 'CPF' : 'CNPJ'} name="document" inputMode="numeric" mask={type === 'pf' ? maskCpf : maskCnpj}
        placeholder={type === 'pf' ? '000.000.000-00' : '00.000.000/0000-00'} required error={s.fieldErrors?.document} />
      <Field label="Telefone / WhatsApp" name="phone" type="tel" inputMode="tel" mask={maskPhone} placeholder="(00) 00000-0000" autoComplete="tel" required error={s.fieldErrors?.phone} />
      <Field label="E-mail" name="email" type="email" autoComplete="email" required error={s.fieldErrors?.email} />
      <Field label="Senha (mín. 10 caracteres, com maiúscula, minúscula e número)" name="password" type="password" autoComplete="new-password" required error={s.fieldErrors?.password} />
      <div>
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" name="acceptTerms" className="mt-1" required />
          <span>Li e aceito os <Link href="/termos" className="underline" target="_blank">Termos de Uso</Link> e a <Link href="/privacidade" className="underline" target="_blank">Política de Privacidade</Link>.</span>
        </label>
        {s.fieldErrors?.acceptTerms && <p className="mt-1 text-sm text-red-700">{s.fieldErrors.acceptTerms}</p>}
      </div>
      <SubmitButton pending="Cadastrando…">Criar conta</SubmitButton>
      <p className="text-sm">Já tem conta? <Link href="/login" className="text-verde-500 underline">Entrar</Link></p>
    </form>
  );
}

export function RecuperarForm() {
  const [s, action] = useActionState(recuperarAction, init);
  return (
    <form action={action} className="space-y-4" noValidate>
      {s.error && <Alert>{s.error}</Alert>}
      {s.ok && <Alert kind="success">{s.ok}</Alert>}
      <Field label="E-mail" name="email" type="email" autoComplete="email" required error={s.fieldErrors?.email} />
      <SubmitButton pending="Enviando…">Enviar instruções</SubmitButton>
    </form>
  );
}

export function RedefinirForm() {
  const [s, action] = useActionState(redefinirAction, init);
  return (
    <form action={action} className="space-y-4" noValidate>
      {s.error && <Alert>{s.error}</Alert>}
      <Field label="Nova senha" name="password" type="password" autoComplete="new-password" required error={s.fieldErrors?.password} />
      <SubmitButton pending="Salvando…">Redefinir senha</SubmitButton>
    </form>
  );
}
