import type { Metadata } from 'next';
import { CadastroForm } from '@/components/AuthForms';
export const metadata: Metadata = { title: 'Criar conta', robots: { index: false } };
export default function Page() {
  return (
    <section className="mx-auto max-w-md card">
      <h1 className="mb-4 text-2xl font-bold">Criar conta</h1>
      <CadastroForm />
    </section>
  );
}
