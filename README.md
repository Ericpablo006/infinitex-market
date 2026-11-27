# INFINITEX MARKET

Marketplace nacional do agronegócio — produto da **INFINITEX RURAL** (INFINITEX GROUP).
*Agro conectado. Negócios inteligentes.*

Stack: Next.js 15 · React 19 · TypeScript · Tailwind 3 · Supabase (PostgreSQL, Auth, Storage) · Vercel.

> **Estado do projeto: Etapas 1 a 6 implementadas (pagamentos SOMENTE em modo de testes) (a validar contra um projeto Supabase real).** Veja [Status](#status-por-etapa). Nada aqui é declarado pronto sem teste; as pendências estão listadas abertamente.

## Estrutura
```
src/app/            Páginas (App Router): início, produtos, login, cadastro, recuperação, conta, termos, privacidade, ajuda
src/components/     UI reutilizável e formulários
src/lib/            br.ts (CPF/CNPJ/CEP/telefone/BRL), rbac.ts, schemas.ts (zod), ratelimit.ts, supabase/{client,server,admin}.ts
src/middleware.ts   Renova sessão (getUser valida o JWT) e protege rotas
supabase/migrations 8 migrations SQL (schema, RLS, regras transacionais)
supabase/tests      Testes de banco em PostgreSQL real (isolamento, estoque, checkout, pagamentos, razão)
tests/              Testes unitários (Vitest)
public/brand        Logotipo, símbolo, ícones — manual em docs/IDENTIDADE-VISUAL.md
docs/               Segurança, integrações, identidade visual
```

## Publicar
Passo a passo (Supabase + Vercel, ~30 min): **`docs/DEPLOY.md`**. O esquema completo em um único arquivo: `supabase/schema.sql` (regenere com `npm run db:bundle`).

## Modo de demonstração (ver o sistema funcionando em 1 comando)
`npm run demo` sobe PostgreSQL + mini-Supabase + app com dados fictícios e 10 contas de todos os perfis. Detalhes, contas e limites em `docs/DEMO.md`.

## Instalação local
```bash
npm install
cp .env.example .env.local      # preencha com os dados do seu projeto Supabase
npm run dev                     # http://localhost:3000
```
Sem variáveis do Supabase o site abre (modo informativo), mas login/catálogo ficam indisponíveis e rotas protegidas redirecionam para o login.

## Configuração do Supabase
1. Crie um projeto em supabase.com.
2. Em **SQL Editor**, cole e rode `supabase/schema.sql` uma vez (ou `supabase db push` com a CLI, que usa `supabase/migrations/`).
3. **Authentication → URL Configuration:** Site URL = seu domínio; adicione `https://SEU-DOMINIO/auth/callback` em Redirect URLs.
4. **Authentication → Providers → Email:** mantenha *Confirm email* ligado (verificação de e-mail). Configure SMTP próprio para produção.
5. Copie `Project URL` e `anon key` para `NEXT_PUBLIC_SUPABASE_*`; a `service_role` vai **somente** em `SUPABASE_SERVICE_ROLE_KEY` (servidor).
6. Crie o primeiro SUPERADMIN (SQL Editor, uma única vez, após o usuário se cadastrar):
   ```sql
   insert into public.platform_staff (user_id, role)
   select id, 'superadmin' from auth.users where email = 'seu-email@dominio.com.br';
   ```
7. Agende a liberação de reservas expiradas (Database → Cron / pg_cron), a cada minuto:
   `select public.release_expired_reservations();`
8. Manutenção (libera reservas expiradas e expira orçamentos): na Vercel, `vercel.json` já agenda `/api/jobs/maintenance` a cada 5 min (reservas, orçamentos e assinaturas) — defina `CRON_SECRET`. Fora da Vercel, agende `select public.release_expired_reservations(); select public.expire_quotes(); select public.process_subscriptions();` (este último ao menos de hora em hora).
9. Habilite backups (PITR em planos pagos) — veja `docs/SEGURANCA.md`.

## Publicação na Vercel
1. Importe o repositório do GitHub na Vercel (framework: Next.js, detectado automaticamente).
2. Cadastre as variáveis de `.env.example` em *Settings → Environment Variables* (Production/Preview).
3. Deploy. Depois aponte o domínio próprio e atualize `NEXT_PUBLIC_SITE_URL` e as URLs do Supabase Auth.

## Testes
```bash
npm test          # unitários (validadores, máscaras, RBAC, schemas, rate limit)
npm run typecheck
npm run test:demo # jornada completa no navegador contra o modo demo (com `npm run demo` rodando)
npm run test:e2e  # navegador (Chromium) contra o build: exige `npm run build` e Playwright
npm run test:db   # (inclui políticas de Storage simuladas) sobe PostgreSQL temporário, aplica as migrations e roda os testes de banco
```
`test:db` exige binários do PostgreSQL 14+ (`PGBIN` para customizar) e simula o ambiente Supabase (`auth.users`, `auth.uid()`, papéis `anon`/`authenticated`/`service_role`).

## Modelo de dados e segurança (resumo)
- **Multi-tenant:** toda tabela de negócio é filtrada por RLS via `organization_members`; funções `app.org_can(org, permissão)` e `app.is_platform_staff(...)` (SECURITY DEFINER, sem recursão).
- **RBAC:** papéis globais (`superadmin, diretor, administrador, financeiro, suporte`) em `platform_staff`; papéis por empresa (`admin_empresa, gerente, vendedor, comprador_empresarial, prestador`) com permissões em `role_permissions`. Comprador PF = qualquer usuário autenticado.
- **Dinheiro em centavos (bigint)**; pedidos, pagamentos, razão, repasses e estoque **não aceitam escrita direta do cliente** — só funções SQL transacionais e `service_role`.
- **Estoque:** `CHECK` impede negativo; checkout trava linhas em ordem fixa, reserva com expiração e libera automaticamente.
- **Razão financeiro append-only** (`ledger_entries`); saldo = soma dos lançamentos. Webhooks idempotentes (`payment_events` único por provedor+evento).
- **Regras comerciais versionadas** (`commission_rules` imutável) e congeladas em cada subpedido.
- **Auditoria** por trigger em tabelas críticas (`audit_logs`, imutável).
- **Produtos regulados:** categorias com `requires_documentation` só publicam com documento aprovado.

Detalhes: `docs/SEGURANCA.md`. Integrações: `docs/INTEGRACOES.md`.

## Status por etapa
| Etapa | Item | Situação |
|---|---|---|
| 1 | Estrutura, identidade visual (logo, símbolo, ícone, manual) | ✅ SVG; ⚠️ PNG/ICO a exportar |
| 1 | Banco: 8 migrations, RLS, funções transacionais | ✅ validado com 90+ asserções em PostgreSQL 16 |
| 1 | Autenticação: cadastro PF/PJ, login, logout, recuperação, verificação de e-mail, termos/consentimentos | ✅ implementado e compilando; ⚠️ fluxo ponta a ponta depende de um projeto Supabase real (não testado aqui) |
| 1 | Permissões (RBAC no banco + espelho na UI) | ✅ testado no banco |
| 2 | Marketplace público: home, busca, listagem, página de produto, SEO (sitemap, robots, JSON-LD, OG) | ✅ implementado; ⚠️ sem imagens de produto ainda |
| 2 | Cadastro de empresa (cria loja, plano Básico) | ✅ |
| 2 | Painel do vendedor: produtos (criar, editar, duplicar, pausar/publicar, excluir logicamente, histórico de preço/estoque), fotos, ajuste de estoque, documentos de produtos regulados, serviços, opções de entrega/retirada, dados da loja | ✅ implementado e compilando; banco/RLS/Storage testados; ⚠️ telas não exercitadas contra Supabase real |
| 2 | Páginas públicas de empresa e serviços (listagem com filtros, detalhe, JSON-LD, sitemap) | ✅ |
| 2 | Aprovação pela plataforma (empresas, produtos, serviços, documentos) em `/admin/aprovacoes` | ✅ versão mínima; painel administrativo completo é Etapa 5 |
| 2 | Favoritos e avaliações (UI) | ❌ pendente (banco pronto; avaliação só após pedido entregue) |
| 2 | Gestão de equipe/convites no painel da empresa | ❌ pendente (funções SQL prontas) |
| 3 | Orçamentos: solicitação (itens, localização, descrição, anexos), propostas versionadas, contrapropostas, aceitar/recusar, validade, expiração, cancelamento, histórico, comparação de propostas | ✅ regras no banco com 60+ asserções (RPCs `request_quote`, `submit_proposal`, `respond_proposal`, `set_quote_status`, `expire_quotes`); telas compilando, ⚠️ não exercitadas contra Supabase real |
| 3 | Mensagens por negociação, notificações internas (sino no cabeçalho) | ✅ |
| 3 | Painel do comprador: visão geral/dados/empresas, endereços, pedidos (leitura), favoritos, orçamentos, mensagens, avaliações, notificações, segurança (senha, encerrar outras sessões), preferências e solicitações LGPD | ✅ |
| 3 | Painel do vendedor: orçamentos recebidos, clientes, equipe e convites | ✅ (convite gera link; ⚠️ envio por e-mail depende de SMTP) |
| 3 | E-mails transacionais, telefone verificado, CEP automático | ❌ pendente |
| 4 | Carrinho (adicionar/atualizar/remover, cupom, subtotal, frete das opções do vendedor, total), checkout multi-vendedor com reserva de estoque de 30 min, pedido + subpedidos | ✅ regras no banco com 168 asserções (prévia = checkout centavo a centavo) |
| 4 | Camada de abstração de provedor (`src/lib/payments`), provedor **sandbox**, webhook com assinatura HMAC, anti-replay, idempotência, validação de valor, conciliação por eventos | ✅ 50 testes unitários; ⚠️ **nenhum provedor real integrado nem homologado** |
| 4 | Pagamento: Pix e cartão (sandbox), troca de forma, cancelamento, expiração automática, reembolso integral (função SQL), tela do pedido, pedidos do vendedor com status e rastreio | ✅ telas compilando; ⚠️ não exercitadas contra Supabase real |
| 4 | **Asaas**: Pix e cartão (Fatura hospedada, sem dados de cartão), split por vendedor, subcontas/onboarding, webhook autenticado com reconsulta, cancelamento e reembolso no provedor, chargeback, repasse via `PAYMENT_SPLIT_DONE` | ✅ implementado; 85 testes com API simulada; ⚠️ **não exercitado contra o Asaas real** — ver `docs/ASAAS.md` |
| 4 | Conciliação com extrato do Asaas, Conta Escrow (retenção por disputa), reembolso parcial, boleto, parcelamento | ❌ pendente |
| 5 | Logística: transportadoras, rastreio (link por transportadora), status, comprovante de entrega (arquivo privado), confirmação de recebimento pelo comprador | ✅ banco testado; ⚠️ cotação automática de frete por API NÃO integrada (frete = opções do vendedor) |
| 5 | Financeiro do vendedor: saldo (razão), extrato, repasses, comissões. Financeiro admin: pagamentos, reembolso integral, repasses (registrar/falha/reagendar), regras de comissão versionadas, conciliação de webhooks | ✅ banco testado com trilha de auditoria; ⚠️ transferência automática e devolução no provedor dependem do provedor real; reembolso parcial pendente |
| 5 | Disputas/devoluções/reembolsos: chamados com conversa, vínculo ao pedido, repasse RETIDO enquanto houver disputa aberta | ✅ |
| 5 | Assinaturas: planos configuráveis, contratação, faturas, renovação 5 dias antes, inadimplência com carência de 7 dias, rebaixamento ao Básico com pausa de anúncios excedentes, preço contratado preservado | ✅ lógica testada; ⚠️ cobrança real de fatura/recorrência depende do provedor (hoje: simulação sandbox) |
| 5 | Painel administrativo: indicadores e gráfico, empresas (ativar/suspender/recusar), usuários e papéis (só SUPERADMIN concede), anúncios (destacar/pausar), categorias/subcategorias, pedidos, orçamentos, planos, cupons, avaliações (moderação), suporte, LGPD, auditoria (acessos, logins falhos, ações financeiras/administrativas), configurações | ✅ telas compilando; permissões validadas no banco |
| 5 | Aplicação do RBAC em cada tela admin por papel (diretor: leitura; financeiro: financeiro; suporte: chamados/avaliações/LGPD) | ✅ servidor + banco; ⚠️ não exercitado com sessões reais |
| 6 | INFINITEX AGRO AI (busca inteligente, descrição, análise de vendas, resumo de negociação, rascunho de resposta, sugestões administrativas) + recomendações locais | ✅ implementado e testado com respostas simuladas; ⚠️ **não testado contra a API real** (sem chave); desativado sem `ANTHROPIC_API_KEY`. Ver `docs/IA.md` |
| 6 | Governança de IA: consentimento LGPD, minimização de dados, sem ferramentas/ações, limites, auditoria | ✅ |
| 6 | Relatórios do vendedor (por plano, aplicado no banco), CSV, resumo semanal automático; exportações CSV administrativas | ✅ banco testado |
| 6 | CSP com nonce, ícones PNG/ICO, 0 vulnerabilidades em `npm audit` | ✅ |
| 6 | Testes de navegador (responsividade, acessibilidade, CSP, rotas, APIs) | ✅ 190 verificações sem backend; ⚠️ fluxo ponta a ponta com Supabase real: checklist em `docs/TESTES.md` |
| — | Provedor de pagamento real, SMTP, revisão jurídica, teste de carga | ❌ fora do escopo técnico atual — ver pendências |

## Pagamentos
**Provedor escolhido: Asaas** (`PAYMENTS_PROVIDER=asaas`). Configuração, fluxo, limitações e checklist de homologação em `docs/ASAAS.md`; verificação manual com `node scripts/asaas-sandbox-check.mjs`.

**Modo de testes (sandbox):** com `PAYMENTS_PROVIDER=sandbox` e `PAYMENTS_WEBHOOK_SECRET` definido, a tela do pedido oferece “Simular pagamento”, que envia um webhook assinado pelo MESMO caminho de produção (`/api/webhooks/payments`). O Pix gerado é marcado como não pagável. Trocar para um provedor real exige implementar `PaymentProvider` (ver `docs/INTEGRACOES.md`).

Nenhum provedor foi integrado nem homologado. O banco já exige que a cobrança bata com o total do pedido e que a confirmação só ocorra via `service_role` (webhook validado). Enquanto não houver credenciais e homologação, o checkout deve operar apenas em modo `sandbox` (`PAYMENTS_PROVIDER=sandbox`).

## Manuais e documentação
`docs/MANUAL-COMPRADOR.md`, `docs/MANUAL-VENDEDOR.md`, `docs/MANUAL-ADMIN.md`, `docs/IA.md`, `docs/TESTES.md` (inclui checklist de homologação), `docs/SEGURANCA.md`, `docs/INTEGRACOES.md`, `docs/CREDITO-RURAL.md`, `docs/IDENTIDADE-VISUAL.md`.

## Antes de ir a produção (resumo honesto)
1. Rodar o checklist de homologação em um projeto Supabase de staging (`docs/TESTES.md`).
2. Integrar e homologar um provedor de pagamento real; até lá `PAYMENTS_PROVIDER=sandbox` e nenhum valor real é cobrado.
3. Revisão jurídica dos Termos, da Política de Privacidade e do contrato de IA; SMTP próprio; backups/PITR; monitoramento; teste de carga.
4. Observação de desempenho: com CSP por nonce todas as páginas são renderizadas por requisição (sem cache estático de HTML); use CDN/cache de dados se o tráfego exigir.
