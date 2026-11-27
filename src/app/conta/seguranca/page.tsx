import { StatefulForm, FField } from '@/components/forms';
import { alterarSenhaAction, encerrarOutrasSessoesAction } from '../actions2';
export const metadata = { title: 'Segurança', robots: { index: false } };
export default function Seguranca() {
  return (
    <div className="space-y-5"><h1 className="text-2xl font-bold">Segurança</h1>
      <section className="card"><h2 className="mb-3 font-semibold">Alterar senha</h2><StatefulForm action={alterarSenhaAction} submit="Alterar senha"><FField label="Nova senha" name="password" type="password" autoComplete="new-password" required hint="Mínimo de 10 caracteres, com maiúscula, minúscula e número." /></StatefulForm></section>
      <section className="card"><h2 className="mb-1 font-semibold">Sessões</h2><p className="mb-3 text-sm text-marinho/70">Encerra o login em todos os outros dispositivos, mantendo este.</p><StatefulForm action={encerrarOutrasSessoesAction} submit="Encerrar outras sessões"><span /></StatefulForm></section></div>);
}
