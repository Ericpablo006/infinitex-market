import { createClient } from '@/lib/supabase/server';
import { StatefulForm, FField, ConfirmButton } from '@/components/forms';
import { operarEnderecoAction, salvarEnderecoAction } from '../actions2';
import { maskCep } from '@/lib/br';

export const metadata = { title: 'Endereços', robots: { index: false } };
export default async function Enderecos() {
  const { data } = await (await createClient()).from('addresses').select('*').is('deleted_at', null).not('owner_user_id', 'is', null).order('created_at');
  return (
    <div className="space-y-5"><h1 className="text-2xl font-bold">Endereços</h1>
      <ul className="space-y-2">{(data ?? []).length === 0 && <li className="card text-sm">Nenhum endereço cadastrado.</li>}{(data ?? []).map((a) => (
        <li key={a.id} className="card flex flex-wrap items-center justify-between gap-2 text-sm"><span><strong>{a.recipient}</strong>{a.is_default && ' · padrão'}<br />{a.street}, {a.number}{a.complement ? ` — ${a.complement}` : ''} · {a.district}<br />{a.city}/{a.state} · CEP {maskCep(a.cep)}</span>
          <span className="flex gap-2">{!a.is_default && <form action={operarEnderecoAction}><input type="hidden" name="id" value={a.id} /><input type="hidden" name="op" value="default" /><button className="btn-outline text-xs">Tornar padrão</button></form>}
            <form action={operarEnderecoAction}><input type="hidden" name="id" value={a.id} /><input type="hidden" name="op" value="delete" /><ConfirmButton message="Excluir este endereço?">Excluir</ConfirmButton></form></span></li>))}</ul>
      <section className="card"><h2 className="mb-3 font-semibold">Novo endereço</h2><StatefulForm action={salvarEnderecoAction} submit="Salvar endereço">
        <FField label="Destinatário" name="recipient" required /><div className="grid gap-3 sm:grid-cols-3"><FField label="CEP" name="cep" required inputMode="numeric" maxLength={9} placeholder="00000-000" /><div className="sm:col-span-2"><FField label="Rua / estrada" name="street" required /></div></div>
        <div className="grid gap-3 sm:grid-cols-3"><FField label="Número" name="number" required /><FField label="Complemento" name="complement" /><FField label="Bairro / localidade" name="district" required /></div>
        <div className="grid gap-3 sm:grid-cols-3"><div className="sm:col-span-2"><FField label="Cidade" name="city" required /></div><FField label="UF" name="state" required maxLength={2} /></div></StatefulForm></section></div>);
}
