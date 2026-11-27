import type { Metadata } from 'next';
import { LoginForm } from '@/components/AuthForms';
import { Alert } from '@/components/ui';
export const metadata: Metadata = { title: 'Entrar', robots: { index: false } };
export default async function Page({ searchParams }: { searchParams: Promise<{ next?: string; erro?: string }> }) {
  const sp = await searchParams;
  const next = sp.next && sp.next.startsWith('/') && !sp.next.startsWith('//') ? sp.next : undefined;
  return (
    <section className="mx-auto max-w-md card">
      <h1 className="mb-4 text-2xl font-bold">Entrar</h1>
      {sp.erro === 'config' && <div className="mb-4"><Alert>Backend não configurado. Defina as variáveis do Supabase (veja o README).</Alert></div>}
      {sp.erro === 'link' && <div className="mb-4"><Alert>Link inválido ou expirado. Tente novamente.</Alert></div>}
      <LoginForm next={next} />
    </section>
  );
}
