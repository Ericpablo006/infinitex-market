# Estratégia de testes e resultados

| Camada | Comando | O que cobre | Estado |
|---|---|---|---|
| Unitários | `npm test` | CPF/CNPJ/máscaras/BRL, RBAC (UI), schemas, rate limit, pagamentos (assinatura, replay, valor, idempotência), IA (redação, injeção, validação de saída), CSV | 96 testes |
| Banco (PostgreSQL 16 real) | `npm run test:db` | RLS e isolamento entre empresas, estoque, checkout multi-vendedor, cupom, pagamentos/webhook idempotentes, razão imutável, repasses, reembolso, orçamentos, convites, Storage, assinaturas, disputas, relatórios por plano, IA | 267 asserções |
| Navegador (Chromium) | `npm run build && npm run test:e2e` | Responsividade (celular/tablet/desktop), acessibilidade básica, hidratação sob CSP, cabeçalhos, proteção de rotas, APIs, máscaras e Server Actions | 190 verificações |
| Dependências | `npm audit` | Vulnerabilidades conhecidas | 0 |

| Jornada (modo demo) | `npm run demo` + `npm run test:demo` | App + PostgreSQL real + RLS, via mini-Supabase: login por perfil, painéis, compra com pagamento simulado, upload, aprovações, isolamento entre usuários, celular | 58 verificações |

## O que NÃO foi testado (leia antes de ir a produção)
O ambiente de desenvolvimento não tinha um projeto Supabase real, então **nunca rodamos o app ligado ao Supabase de verdade** (GoTrue/PostgREST/Storage). O modo demo cobre a integração app↔banco por um mini-Supabase próprio (isso já revelou e corrigiu bugs reais), mas ele é uma reimplementação parcial. As regras do banco foram validadas em PostgreSQL real com um shim de `auth.*` e Storage, e o app foi validado sem backend. O elo entre as duas partes (cliente Supabase, e-mails de confirmação, cookies de sessão, upload real) precisa de validação manual:

### Checklist de homologação (com projeto Supabase de staging)
1. Aplicar as 13 migrations em ordem; conferir que os buckets `product-media`, `org-documents`, `quote-files`, `delivery-proofs` existem.
2. Cadastro PF e PJ → e-mail de confirmação → login → perfil com CPF/CNPJ e consentimentos gravados.
3. Recuperar senha; trocar senha; “encerrar outras sessões”.
4. Criar empresa → ver pendente → aprovar como SUPERADMIN (`/admin/aprovacoes`).
5. Vendedor: produto com foto, estoque, entrega; categoria regulada exige documento; publicar → aprovar → aparece na vitrine.
6. Comprador: carrinho com 2 vendedores, cupom, checkout, pagamento sandbox, status “Pago”, vendedor vê pedido e avança até entregue; comprador confirma recebimento.
7. Expiração: não pagar e verificar liberação do estoque após rodar `/api/jobs/maintenance`.
8. Orçamento: solicitar com anexo, proposta, contraproposta, aceitar; mensagens e notificações.
9. Isolamento: com duas empresas, tentar abrir por URL pedidos/orçamentos/produtos da outra (deve dar 404/vazio).
10. Financeiro/admin: reembolso, repasse (com e sem disputa aberta), regra de comissão nova, plano e assinatura (fatura sandbox).
11. Relatórios CSV; consentimento de IA e funções de IA (com chave de teste).
12. Segurança: confirmar HTTPS/HSTS, CSP sem violações no console em produção, RLS ligado (`select tablename from pg_tables where schemaname='public' and not rowsecurity` deve retornar vazio).

### Asaas sandbox (obrigatório antes de produção)
Siga `docs/ASAAS.md`: `scripts/asaas-sandbox-check.mjs`, subconta de vendedor aprovada, Pix e cartão de teste de ponta a ponta, webhook recebido, reembolso e expiração (cobrança removida no Asaas).

### Antes de cobrar de verdade
Homologação em produção do Asaas, revisão jurídica de Termos/Privacidade/DPA de IA, SMTP próprio, backups (PITR), monitoramento e teste de carga.
