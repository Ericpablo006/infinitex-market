'use client';
import type { ReactNode } from 'react';
/** Formulário GET que reenvia ao mudar um campo (recalcula o resumo do checkout). Funciona sem JS pelo botão "Atualizar". */
export function AutoForm({ children, action = '/checkout' }: { children: ReactNode; action?: string }) {
  return <form method="get" action={action} onChange={(e) => e.currentTarget.requestSubmit()}>{children}</form>;
}
