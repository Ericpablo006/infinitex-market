# Manual administrativo (INFINITEX RURAL)

**Papéis.** SUPERADMIN (tudo, concede papéis), ADMINISTRADOR (operação), FINANCEIRO (pagamentos, repasses, comissões), SUPORTE (chamados, avaliações, LGPD), DIRETOR (leitura de indicadores/financeiro/auditoria). Primeiro SUPERADMIN: SQL no README. Cada tela confere o papel no servidor e o banco confere de novo.

**Aprovações** (`/admin/aprovacoes`): empresas, anúncios, serviços e documentos de produtos regulados; rejeitar exige motivo.

**Empresas / Usuários / Anúncios / Categorias.** Ativar, suspender (some da vitrine) ou recusar com motivo; destacar ou pausar anúncios; criar categorias e subcategorias e marcar “regulada”. Papéis da plataforma: apenas SUPERADMIN.

**Financeiro.** Registrar repasse pago (após a transferência feita fora do sistema; bloqueado se houver disputa), marcar falha/reagendar/cancelar, reembolso integral com motivo, conciliação de webhooks e regras de comissão versionadas (global, categoria ou empresa; novas versões não alteram pedidos antigos). Todas as ações vão para a auditoria.

**Planos e assinaturas, cupons.** Preço e limites de planos (valem para novas contratações); cupons da plataforma (custeados pela plataforma).

**Suporte e disputas.** Responder, mudar status e resolver (descrição obrigatória). **LGPD:** acompanhar solicitações (prazo legal 15 dias); exportação/anonimização ainda é manual. **Avaliações:** moderar antes de publicar.

**Auditoria.** Logins (e-mail só como hash), falhas, acessos indevidos ao painel, ações financeiras e administrativas; registro imutável.

**Relatórios e IA.** Exportações CSV (financeiro) e sugestões administrativas com IA (dados agregados, auditadas).

**Rotinas.** `/api/jobs/maintenance` (a cada 5 min): libera reservas, expira orçamentos, processa assinaturas e gera resumos semanais. Defina `CRON_SECRET`.
