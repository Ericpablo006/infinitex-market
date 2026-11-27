import { requireAdmin } from '@/lib/admin';
export const metadata = { title: 'Relatórios — administração', robots: { index: false } };
const T: [string, string][] = [['pedidos', 'Pedidos'], ['pagamentos', 'Pagamentos'], ['razao', 'Razão financeiro'], ['repasses', 'Repasses'], ['comissoes', 'Comissões']];
export default async function Rel() {
  await requireAdmin('financeiro');
  return (<div className="space-y-4"><h1 className="text-2xl font-bold">Relatórios e exportações</h1><p className="text-sm text-marinho/70">Exportações em CSV (últimos 5.000 registros), respeitando as permissões do seu papel. Valores em R$. Células são protegidas contra injeção de fórmulas em planilhas.</p>
    <ul className="flex flex-wrap gap-2">{T.map(([k, l]) => <li key={k}><a className="btn-outline" href={`/admin/relatorios/exportar?tipo=${k}`}>{l} (CSV)</a></li>)}</ul></div>);
}
