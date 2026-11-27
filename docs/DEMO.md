# Modo de demonstração local

Sobe o sistema **inteiro** na sua máquina, com dados fictícios e sem nenhuma conta externa: PostgreSQL real (com as 15 migrations e o RLS reais) + um mini-Supabase local (Auth, REST, Storage) + o app Next.js em modo dev.

```bash
npm install
npm run demo          # primeira vez: cria o banco, aplica as migrations e popula os dados (~1 min)
# abra http://localhost:3000 — a lista de contas também aparece no terminal e em http://127.0.0.1:54321
npm run demo:reset    # apaga e recria tudo do zero
npm run test:demo     # (com o demo rodando) jornada completa no navegador: 58 verificações
```
Senha de **todas** as contas: `Demo@2026Infinitex`.

| Conta | Para ver |
|---|---|
| `superadmin@demo.infinitex.local` | `/admin`: indicadores, aprovações (Gama Sementes e o gerador a diesel estão pendentes), empresas, financeiro, auditoria, planos |
| `financeiro@…` / `suporte@…` | O que cada papel enxerga e o que é bloqueado |
| `vendedor.alfa@…` | Painel completo (plano Profissional): produtos, pedidos, relatórios, financeiro, equipe, negociação |
| `gerente.alfa@…` | Mesma empresa, permissões de gerente |
| `vendedor.beta@…` | Plano Básico: relatórios bloqueados, limite de 5 anúncios |
| `prestador@…` | Serviços da AgroSolo |
| `comprador@…` | Pedidos (pago/enviado/entregue), orçamento em negociação, chamado de devolução, favoritos |
| `comprador.pj@…` | Pedido aguardando pagamento, orçamento aceito/cancelado, chamado |
| `gama@…` | Empresa ainda não aprovada |

Fluxo para testar: logue como `comprador@…` → adicione um produto ao carrinho → cupom `AGRO10` → checkout → gerar Pix → **“Simular pagamento aprovado”** (passa pelo webhook assinado de verdade) → pedido “Pago”; depois entre como o vendedor e avance o pedido.

## O que é real e o que é simulado
- **Real:** PostgreSQL, todas as migrations, RLS, triggers e funções; o app Next.js; autenticação por sessão/JWT; regras de checkout, estoque, comissão, razão, orçamentos, disputas, assinaturas; o webhook de pagamento (HMAC) e o processamento dele; upload e leitura de arquivos com as políticas de bucket.
- **Simulado (mini-Supabase, `scripts/demo/`):** GoTrue, PostgREST e Storage. Implementam só o que o app usa. **Não** envia e-mails (confirmação e recuperação de senha não existem: cadastros são confirmados na hora), não tem OAuth, realtime, nem os limites de taxa do Supabase.
- **Pagamentos:** simulador local. Nenhum dinheiro, nenhuma chamada ao Asaas.
- **IA:** desligada (sem chave). `DEMO_KEEP_AI=1` com `ANTHROPIC_API_KEY` no ambiente liga a IA (envia dados fictícios ao provedor).
- **Dados:** 100% fictícios (empresas, pessoas, CPF/CNPJ com dígito válido, mas inexistentes). Imagens são ilustrações geradas.

## Segurança do modo demo
- Recusa-se a rodar com `NODE_ENV=production`, `VERCEL` ou `CI`.
- O servidor local escuta **somente em 127.0.0.1**; usa um segredo JWT fixo e público (neste repositório): **jamais exponha a porta 54321/54322 ou use este segredo em outro ambiente.**
- Com `DEMO_DATABASE_URL`, só aceita banco em localhost cujo nome contenha “demo”.
- Tudo fica em `.demo/` (ignorado pelo git): banco, arquivos enviados e a lista de contas.

## Requisitos e variáveis
PostgreSQL 14+ (binários `initdb`/`pg_ctl`; `PGBIN` se não estiverem em `/usr/lib/postgresql/*/bin`), ou um Postgres seu via `DEMO_DATABASE_URL=postgres://user@localhost:5432/infinitex_demo`. Portas: `DEMO_PG_PORT` (54322), `DEMO_API_PORT` (54321), `DEMO_APP_PORT` (3000).

## Para que serve (e para que não serve)
Serve para **ver e avaliar** telas e fluxos com dados realistas, reproduzir bugs e rodar o teste de jornada. **Não substitui** a homologação em um projeto Supabase real (`docs/TESTES.md`): o mini-Supabase é uma reimplementação parcial; e-mails, cookies em HTTPS, limites e o comportamento exato do PostgREST/GoTrue só se validam no Supabase de verdade.
