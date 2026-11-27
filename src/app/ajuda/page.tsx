import type { Metadata } from 'next';
export const metadata: Metadata = { title: 'Central de ajuda' };
const FAQ: [string, string][] = [
  ['Como me cadastro como comprador?', 'Clique em Cadastrar, escolha pessoa física ou jurídica, informe CPF/CNPJ, telefone e confirme o e-mail enviado.'],
  ['Como vendo no INFINITEX MARKET?', 'Depois de criar sua conta, em Minha conta cadastre sua empresa. Após a aprovação pela INFINITEX RURAL você poderá anunciar. O plano Básico permite até 5 anúncios ativos.'],
  ['Por que meu anúncio não foi publicado?', 'Anúncios passam por aprovação. Produtos de categorias reguladas (defensivos, sementes, fertilizantes, nutrição animal) exigem documentação válida.'],
  ['Meus dados estão seguros?', 'Sim. Usamos controle de acesso por empresa no banco de dados, e não armazenamos dados completos de cartão. Veja a Política de Privacidade.'],
  ['Como exerço meus direitos da LGPD?', 'Pelo suporte ou pelo canal de solicitações de dados da sua conta: acesso, correção, portabilidade e exclusão.'],
];
export default function Ajuda() {
  return (
    <div className="mx-auto max-w-3xl"><h1 className="mb-4 text-3xl font-bold">Central de ajuda</h1>
      <div className="space-y-2">{FAQ.map(([q, a]) => <details key={q} className="card"><summary className="cursor-pointer font-semibold">{q}</summary><p className="mt-2 text-sm">{a}</p></details>)}</div></div>
  );
}
