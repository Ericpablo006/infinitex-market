import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { Alert } from '@/components/ui';

export const metadata = { title: 'Convite', robots: { index: false } };
async function aceitar(fd: FormData) {
  'use server';
  const token = String(fd.get('token'));
  const supabase = await createClient();
  const { error } = await supabase.rpc('accept_invitation', { p_token: token });
  if (error) redirect(`/convite/${token}?erro=${encodeURIComponent(error.code === '42501' ? 'Este convite foi emitido para outro e-mail. Entre com o e-mail convidado.' : 'Convite inválido, usado ou expirado.')}`);
  redirect('/conta');
}
export default async function Convite({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ erro?: string }> }) {
  const [{ token }, sp] = await Promise.all([params, searchParams]);
  const { data: { user } } = await (await createClient()).auth.getUser();
  if (!user) redirect(`/login?next=${encodeURIComponent('/convite/' + token)}`);
  return (<section className="mx-auto max-w-md card space-y-3"><h1 className="text-2xl font-bold">Convite para equipe</h1>{sp.erro && <Alert>{sp.erro}</Alert>}
    <p className="text-sm">Você está conectado como <strong>{user.email}</strong>. Aceite para participar da empresa com o papel definido no convite.</p>
    <form action={aceitar}><input type="hidden" name="token" value={token} /><button className="btn-primary w-full">Aceitar convite</button></form></section>);
}
