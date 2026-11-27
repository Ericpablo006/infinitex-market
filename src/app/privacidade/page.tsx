import type { Metadata } from 'next';
export const metadata: Metadata = { title: 'Política de Privacidade' };
export default function Privacidade() {
  return (
    <article className="mx-auto max-w-3xl space-y-4 text-sm leading-relaxed">
      <h1 className="text-3xl font-bold">Política de Privacidade — INFINITEX MARKET</h1>
      <p className="rounded-lg border border-prata bg-white p-3"><strong>Versão preliminar 2026-01.</strong> Modelo técnico a ser revisado pela assessoria jurídica e pelo encarregado (DPO) da INFINITEX RURAL.</p>
      <h2 className="text-xl font-semibold">Controlador</h2><p>INFINITEX RURAL (INFINITEX GROUP).</p>
      <h2 className="text-xl font-semibold">Dados tratados e finalidades</h2>
      <ul className="list-disc pl-5"><li>Cadastro (nome, CPF/CNPJ, e-mail, telefone, endereço): identificação, segurança e execução de contratos.</li>
        <li>Pedidos, orçamentos e mensagens: execução das negociações e suporte.</li>
        <li>Dados financeiros: processados pelo provedor de pagamento; a plataforma <strong>não armazena dados completos de cartão</strong>.</li>
        <li>Logs de acesso e auditoria: segurança e prevenção a fraudes.</li></ul>
      <h2 className="text-xl font-semibold">Seus direitos (LGPD, art. 18)</h2>
      <p>Você pode solicitar confirmação, acesso, correção, portabilidade, anonimização/exclusão e revogação de consentimento pelo canal de solicitações de dados da sua conta ou pelo suporte.</p>
      <h2 className="text-xl font-semibold">Retenção</h2>
      <p>Dados são mantidos pelo tempo necessário às finalidades e às obrigações legais (por exemplo, fiscais e de defesa em processos). Após esse prazo, são eliminados ou anonimizados.</p>
      <h2 className="text-xl font-semibold">Compartilhamento</h2>
      <p>Compartilhamos apenas o necessário com vendedores (para entrega e atendimento), provedor de pagamento, transportadoras e provedores de infraestrutura, sob contrato.</p>
      <h2 className="text-xl font-semibold">Inteligência artificial</h2>
      <p>Recursos de IA usam somente dados que você ou sua empresa autorizaram, não acessam dados de outras empresas e não executam ações críticas (pagamentos, saldos, permissões) sem confirmação humana.</p>
    </article>
  );
}
