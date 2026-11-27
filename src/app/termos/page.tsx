import type { Metadata } from 'next';
export const metadata: Metadata = { title: 'Termos de Uso' };
export default function Termos() {
  return (
    <article className="prose mx-auto max-w-3xl space-y-4 text-sm leading-relaxed">
      <h1 className="text-3xl font-bold">Termos de Uso — INFINITEX MARKET</h1>
      <p className="rounded-lg border border-prata bg-white p-3"><strong>Versão preliminar 2026-01.</strong> Este texto é um modelo técnico e deve ser revisado por assessoria jurídica da INFINITEX RURAL antes da operação comercial.</p>
      <h2 className="text-xl font-semibold">1. Sobre a plataforma</h2>
      <p>O INFINITEX MARKET é um marketplace multivendedor operado pela INFINITEX RURAL (INFINITEX GROUP). A plataforma conecta compradores e vendedores/prestadores independentes; cada venda é um contrato entre comprador e vendedor.</p>
      <h2 className="text-xl font-semibold">2. Cadastro</h2>
      <p>O usuário declara que os dados informados (incluindo CPF/CNPJ) são verdadeiros e responde por sua atualização e pela guarda de sua senha.</p>
      <h2 className="text-xl font-semibold">3. Anúncios e produtos regulados</h2>
      <p>Vendedores respondem pela legalidade e veracidade dos anúncios. Produtos regulados (por exemplo defensivos, sementes, fertilizantes e nutrição animal) exigem a documentação legal aplicável, que será verificada antes da publicação. É proibido anunciar produtos ilegais ou sem registro.</p>
      <h2 className="text-xl font-semibold">4. Pagamentos, comissões e repasses</h2>
      <p>Os pagamentos são processados por provedor de pagamentos autorizado, com divisão entre vendedor e plataforma. As taxas e comissões aplicáveis são informadas ao vendedor e ficam vinculadas às condições vigentes na data da contratação.</p>
      <h2 className="text-xl font-semibold">5. Entrega, trocas e devoluções</h2>
      <p>Prazos e custos de entrega são informados pelo vendedor. Direitos de arrependimento e devolução seguem o Código de Defesa do Consumidor quando aplicável.</p>
      <h2 className="text-xl font-semibold">6. Privacidade</h2>
      <p>O tratamento de dados pessoais segue a <a className="underline" href="/privacidade">Política de Privacidade</a> e a Lei 13.709/2018 (LGPD).</p>
    </article>
  );
}
