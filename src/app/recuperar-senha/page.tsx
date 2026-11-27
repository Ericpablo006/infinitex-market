import type { Metadata } from 'next';
import { RecuperarForm } from '@/components/AuthForms';
export const metadata: Metadata = { title: 'Recuperar senha', robots: { index: false } };
export default function Page() {
  return (
    <section className="mx-auto max-w-md card">
      <h1 className="mb-4 text-2xl font-bold">Recuperar senha</h1>
      <RecuperarForm />
    </section>
  );
}
