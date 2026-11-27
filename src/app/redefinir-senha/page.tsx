import type { Metadata } from 'next';
import { RedefinirForm } from '@/components/AuthForms';
export const metadata: Metadata = { title: 'Definir nova senha', robots: { index: false } };
export default function Page() {
  return (
    <section className="mx-auto max-w-md card">
      <h1 className="mb-4 text-2xl font-bold">Definir nova senha</h1>
      <RedefinirForm />
    </section>
  );
}
