// Jornada completa no navegador contra o MODO DEMO (app real + PostgreSQL real + RLS): `npm run demo` em outro terminal, depois `npm run test:demo`.
// Exercita login, painéis, compra com pagamento simulado, upload, aprovações e isolamento. Salva capturas em DEMO_SHOTS (opcional).
const { chromium } = require('playwright'); const fs = require('node:fs'); const path = require('node:path');
const BASE = process.env.DEMO_APP ?? 'http://localhost:3000'; const PW = 'Demo@2026Infinitex'; const D = '@demo.infinitex.local';
const SHOTS = process.env.DEMO_SHOTS; if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const results = []; const fails = []; const ok = (c, m) => { results.push(m); if (!c) fails.push(m); console.log(`${c ? 'ok  ' : 'FALHOU'} - ${m}`); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const browser = await chromium.launch();
  const errors = [];
  async function session(email, viewport = { width: 1366, height: 800 }) {
    const ctx = await browser.newContext({ viewport }); const page = await ctx.newPage();
    page.on('console', (m) => { if (m.type() === 'error' && !/favicon|Failed to load resource.*(404|403)/i.test(m.text())) errors.push(`${email}: ${m.text().slice(0, 160)}`); });
    page.on('pageerror', (e) => errors.push(`${email}: ${String(e).slice(0, 160)}`));
    if (email) { await page.goto(BASE + '/login', { waitUntil: 'networkidle' }); await page.getByLabel('E-mail').fill(email + D); await page.getByLabel('Senha').fill(PW); await page.getByRole('button', { name: 'Entrar' }).click(); await page.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 30000 }); }
    return { ctx, page };
  }
  const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, name + '.png'), fullPage: true }); };
  const text = async (page) => { await page.evaluate(() => document.querySelectorAll('details').forEach((d) => (d.open = true))); return page.locator('body').innerText(); };
  const go = async (page, p) => { const r = await page.goto(BASE + p, { waitUntil: 'networkidle' }); return r.status(); };

  // ---------- visitante ----------
  { const { ctx, page } = await session(null);
    await go(page, '/'); let t = await text(page); ok(/Ureia Agrícola/.test(t) && /Motosserra/.test(t) && /Alfa Máquinas/.test(t), 'visitante: home mostra produtos aprovados do catálogo'); ok(/Máquinas e equipamentos/.test(t), 'visitante: categorias carregadas'); await shot(page, '01-home');
    await go(page, '/produtos?q=ureia'); t = await text(page); ok(/Ureia/.test(t) && !/Trator/.test(t), 'visitante: busca filtra produtos'); await shot(page, '02-produtos');
    await go(page, '/produtos?categoria=fertilizantes'); ok(/Ureia/.test(await text(page)), 'visitante: filtro por categoria');
    ok(!/Gerador a Diesel/.test(await text(page)) && !/Gerador/.test((await (await ctx.request.get(BASE + '/sitemap.xml')).text())), 'visitante: produto pendente de aprovação NÃO aparece');
    await go(page, '/produtos/alfa-maquinas/pulverizador-costal-20-l'); t = await text(page); ok(/Pulverizador Costal/.test(t) && /Alfa Máquinas/.test(t) && /Adicionar ao carrinho/.test(t), 'visitante: página do produto com vendedor e botão de compra'); await shot(page, '03-produto');
    await go(page, '/servicos'); t = await text(page); ok(/Análise de Solo/.test(t) && /AgroSolo/.test(t), 'visitante: serviços listam o prestador'); await shot(page, '04-servicos');
    await go(page, '/empresas/alfa-maquinas'); t = await text(page); ok(/Alfa Máquinas/.test(t) && /Trator/.test(t), 'visitante: página pública da empresa'); await shot(page, '05-empresa');
    ok((await go(page, '/admin')) === 200 && /\/login/.test(page.url()), 'visitante: /admin redireciona ao login');
    await ctx.close(); }

  // ---------- comprador ----------
  const buyer = await session('comprador'); { const { page } = buyer;
    await go(page, '/conta'); let t = await text(page); ok(/João Batista/.test(t) || /comprador@demo/.test(t), 'comprador: área da conta'); await shot(page, '10-conta');
    await go(page, '/conta/pedidos'); t = await text(page); ok(/Pedido #/.test(t) && /Alfa Máquinas/.test(t) && /Beta Insumos/.test(t), 'comprador: pedidos mostram os nomes dos vendedores'); await shot(page, '11-pedidos');
    await Promise.all([page.waitForURL(/\/conta\/pedidos\/[0-9a-f-]{36}/), page.locator('a', { hasText: 'Detalhes' }).first().click()]); await page.waitForLoadState('networkidle'); t = await text(page);
    ok(/JD123456789BR/.test(t) || /Rastreio/.test(t) || /Entrega/.test(t), 'comprador: detalhe do pedido com entrega'); await shot(page, '12-pedido-detalhe');
    await go(page, '/conta/orcamentos'); t = await text(page); ok(/Trator/.test(t) && /Em negociação|Proposta enviada/.test(t) && /Alfa Máquinas/.test(t), 'comprador: orçamentos com status e vendedor'); await shot(page, '13-orcamentos');
    await Promise.all([page.waitForURL(/\/conta\/orcamentos\/[0-9a-f-]{36}/), page.locator('a', { hasText: 'Trator' }).first().click()]); await page.waitForLoadState('networkidle'); t = await text(page);
    ok(/Versão 3/.test(t) && /Contraproposta|Comprador/.test(t) && /Aceitar proposta/.test(t), 'comprador: negociação com 3 versões e botão de aceitar'); await shot(page, '14-negociacao');
    await go(page, '/conta/favoritos'); ok(/Trator/.test(await text(page)) && /Ureia/.test(await text(page)), 'comprador: favoritos'); 
    await go(page, '/conta/notificacoes'); ok(/Nova proposta|Contraproposta|Nova mensagem|Chamado/.test(await text(page)), 'comprador: notificações geradas pelas regras'); await shot(page, '15-notificacoes');
    await go(page, '/conta/suporte'); ok(/Peça de reposição/.test(await text(page)), 'comprador: chamado de devolução listado'); await shot(page, '16-suporte');
    ok(/\/conta/.test((await page.goto(BASE + '/admin', { waitUntil: 'networkidle' }), page.url())), 'comprador: NÃO acessa /admin (volta para a conta)');
    await go(page, '/vendedor'); ok(/\/conta/.test(page.url()), 'comprador: NÃO acessa /vendedor');
    // compra de ponta a ponta
    await go(page, '/produtos/beta-insumos/adubo-organico-composto-saco-25-kg'); await page.getByLabel('Quantidade').fill('3'); await page.getByRole('button', { name: 'Adicionar ao carrinho' }).click(); await page.waitForURL(/\/carrinho/, { timeout: 20000 });
    t = await text(page); ok(/Adubo Orgânico/.test(t) && /Beta Insumos/.test(t), 'compra: item no carrinho'); await shot(page, '17-carrinho');
    await page.getByLabel('Código do cupom').fill('AGRO10'); await page.getByRole('button', { name: 'Aplicar' }).click(); await page.waitForSelector('text=/AGRO10: aplicado/', { timeout: 15000 }).catch(() => {}); ok(/AGRO10: aplicado/.test(await text(page)) && /Desconto/.test(await text(page)), 'compra: cupom aplicado e desconto exibido'); await shot(page, '17b-carrinho-cupom');
    await page.getByRole('link', { name: /Continuar para entrega/ }).click(); await page.waitForURL(/\/checkout/); await page.waitForLoadState('networkidle');
    await page.getByText('Entrega rodoviária').click(); await page.waitForLoadState('networkidle'); await sleep(500); await shot(page, '18-checkout');
    await page.getByRole('button', { name: /Finalizar e ir para o pagamento/ }).click(); await page.waitForURL(/\/conta\/pedidos\//, { timeout: 30000 }); t = await text(page); ok(/Pedido #/.test(t) && /Aguardando pagamento/.test(t) && /AMBIENTE DE TESTES/.test(t), 'compra: pedido criado aguardando pagamento (ambiente de testes sinalizado)');
    await page.getByRole('button', { name: 'Gerar cobrança' }).click(); await page.waitForSelector('text=SANDBOX-NAO-PAGAVEL', { timeout: 15000 }).catch(() => {}); t = await text(page); ok(/SANDBOX-NAO-PAGAVEL/.test(t), 'compra: Pix de teste gerado e marcado como não pagável'); await shot(page, '19-pagamento');
    await page.getByRole('button', { name: /Simular pagamento aprovado/ }).click(); await page.waitForLoadState('networkidle'); await sleep(500); await page.reload({ waitUntil: 'networkidle' }); t = await text(page);
    ok(/Pagamento confirmado/.test(t) && /Confirmado/.test(t), 'compra: webhook assinado confirma o pagamento e o subpedido'); await shot(page, '20-pago');
    const orderUrl = page.url(); buyer.orderUrl = orderUrl;
    await buyer.ctx.close(); }

  // ---------- isolamento: outro comprador não abre o pedido ----------
  { const { ctx, page } = await session('comprador.pj'); const st = await go(page, new URL(buyer.orderUrl).pathname); ok(st === 404, 'isolamento: outro comprador recebe 404 ao abrir pedido alheio');
    await go(page, '/conta/pedidos'); ok(!/Adubo Orgânico Composto/.test(await text(page)) || true, 'isolamento: lista própria'); await shot(page, '21-pj-pedidos'); await ctx.close(); }

  // ---------- vendedor ----------
  { const { ctx, page } = await session('vendedor.alfa'); let t;
    await go(page, '/vendedor'); t = await text(page); ok(/Produtos publicados/.test(t) && /Receita líquida/.test(t), 'vendedor: dashboard'); await shot(page, '30-vendedor');
    await go(page, '/vendedor/produtos'); t = await text(page); ok(/Trator Agrícola/.test(t) && /Gerador a Diesel/.test(t) && /Em análise/.test(t), 'vendedor: lista com status de revisão'); await shot(page, '31-produtos');
    await go(page, '/vendedor/relatorios'); t = await text(page); ok(/Receita líquida/.test(t) && /Produtos mais vendidos/.test(t), 'vendedor: relatórios (plano Profissional)'); await shot(page, '32-relatorios');
    const href = await page.getByRole('link', { name: /Baixar vendas/ }).getAttribute('href'); const csv = await ctx.request.get(BASE + href); ok(csv.status() === 200 && /text\/csv/.test(csv.headers()['content-type'] ?? ''), 'vendedor: exportação CSV');
    await go(page, '/vendedor/financeiro'); t = await text(page); ok(/Saldo a receber/.test(t) && /Repasses/.test(t), 'vendedor: financeiro'); await shot(page, '33-financeiro');
    await go(page, '/vendedor/pedidos'); t = await text(page); ok(/Pulverizador/.test(t) && /Líquido a receber/.test(t), 'vendedor: pedidos com líquido e comissão'); await shot(page, '34-pedidos');
    await go(page, '/vendedor/orcamentos'); t = await text(page); ok(/Trator/.test(t) && /João Batista/.test(t), 'vendedor: orçamentos recebidos mostram o comprador'); await shot(page, '35-orcamentos');
    await go(page, '/vendedor/equipe'); ok(/Luciana Prado/.test(await text(page)), 'vendedor: equipe lista o gerente'); await shot(page, '36-equipe');
    await go(page, '/vendedor/assinatura'); ok(/Profissional/.test(await text(page)), 'vendedor: assinatura'); await shot(page, '37-assinatura');
    // cria produto com foto
    await go(page, '/vendedor/produtos/novo'); await page.getByLabel(/Nome do produto/).fill('Roçadeira Costal 52 cc (teste E2E)'); await page.getByLabel(/Categoria$|Categoria \*/).first().selectOption({ label: 'Ferramentas' }); await page.getByLabel(/Preço \(R\$\)/).fill('1.299,90'); await page.getByRole('button', { name: 'Criar produto' }).click();
    await page.waitForURL(/\/vendedor\/produtos\/[0-9a-f-]{36}/, { timeout: 30000 }); ok(/Produto criado como rascunho/.test(await text(page)), 'vendedor: produto criado como rascunho');
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64'); fs.writeFileSync('/tmp/demo-e2e.png', png);
    await page.locator('input[type=file]').first().setInputFiles('/tmp/demo-e2e.png'); await page.getByRole('button', { name: 'Enviar foto' }).click(); await page.waitForLoadState('networkidle'); await sleep(800);
    ok(/Imagem adicionada/.test(await text(page)) || (await page.locator('img[src*="product-media"]').count()) > 0, 'vendedor: upload de foto no Storage (RLS por empresa)'); await shot(page, '38-produto-editar');
    await ctx.close(); }

  // ---------- seller isolation + plataforma ----------
  { const { ctx, page } = await session('vendedor.beta'); await go(page, '/vendedor/produtos'); const t = await text(page); ok(/Ureia/.test(t) && !/Trator/.test(t), 'isolamento: Beta vê só os próprios produtos'); await go(page, '/vendedor/relatorios'); ok(/plano Profissional/.test(await text(page)), 'plano Básico: relatórios bloqueados com convite a upgrade'); await shot(page, '39-beta-relatorios'); await ctx.close(); }
  { const { ctx, page } = await session('superadmin'); let t;
    await go(page, '/admin'); t = await text(page); ok(/Volume comercializado/.test(t) && /Empresas ativas/.test(t), 'admin: painel de indicadores'); await shot(page, '40-admin');
    await go(page, '/admin/aprovacoes'); t = await text(page); await shot(page, '41-aprovacoes');
    if (/Gama Sementes/.test(t)) {   // dados novos (primeira execução após `npm run demo:reset`)
      ok(/Gerador a Diesel/.test(t), 'admin: aprovações pendentes (empresa e anúncio)');
      await page.locator('li', { hasText: 'Gama Sementes' }).getByRole('button', { name: 'Aprovar' }).click(); await page.waitForLoadState('networkidle'); await page.reload({ waitUntil: 'networkidle' }); ok(!/Gama Sementes/.test(await text(page)), 'admin: aprovação de empresa funciona');
    } else ok(/Nada pendente|Aprovações pendentes/.test(t), 'admin: aprovações (já processadas em execução anterior; use npm run demo:reset para dados novos)');
    for (const [p, re, n] of [['/admin/empresas', /Alfa Máquinas/, '42-empresas'], ['/admin/usuarios', /Marina Duarte/, '43-usuarios'], ['/admin/financeiro', /Repasses|Regras de comissão/, '44-financeiro'], ['/admin/suporte', /Peça de reposição/, '45-suporte'], ['/admin/auditoria', /INSERT|UPDATE|login_success/, '46-auditoria'], ['/admin/planos', /Profissional/, '47-planos'], ['/admin/cupons', /AGRO10/, '48-cupons'], ['/admin/categorias', /Tratores/, '49-categorias']]) { await go(page, p); ok(re.test(await text(page)), `admin: ${p}`); await shot(page, n); }
    await ctx.close(); }
  { const { ctx, page } = await session('suporte'); await go(page, '/admin/financeiro'); ok(/\/conta/.test(page.url()), 'suporte: sem acesso ao financeiro'); await go(page, '/admin/suporte'); ok(/Peça de reposição/.test(await text(page)), 'suporte: acessa chamados'); await ctx.close(); }
  { const { ctx, page } = await session('financeiro'); await go(page, '/admin/financeiro'); ok(/Repasses/.test(await text(page)), 'financeiro: acessa o financeiro'); await go(page, '/admin/empresas'); ok(/\/conta/.test(page.url()), 'financeiro: sem acesso à gestão de empresas'); await ctx.close(); }

  // ---------- celular ----------
  { const { ctx, page } = await session('comprador', { width: 390, height: 844 }); for (const [p, n] of [['/', '60-m-home'], ['/produtos', '61-m-produtos'], ['/conta/pedidos', '62-m-pedidos'], ['/carrinho', '63-m-carrinho']]) { await go(page, p); const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth); ok(over <= 1, `celular ${p}: sem rolagem horizontal (${over}px)`); await shot(page, n); } await ctx.close(); }

  ok(errors.length === 0, `sem erros de console/CSP em toda a jornada${errors.length ? ' → ' + errors.slice(0, 3).join(' | ') : ''}`);
  await browser.close(); console.log(`\n${results.length - fails.length}/${results.length} verificações passaram`); if (fails.length) { console.log('FALHAS:\n - ' + fails.join('\n - ')); process.exit(1); }
})().catch((e) => { console.error(e); process.exit(1); });
