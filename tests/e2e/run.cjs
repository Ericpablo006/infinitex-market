// Testes de navegador (Playwright/Chromium) contra o build de produção, SEM backend Supabase:
// responsividade, acessibilidade básica, hidratação sob CSP, cabeçalhos de segurança, proteção de rotas e APIs.
// Pré-requisitos: `npm run build` e Playwright instalado (Chromium). Uso: npm run test:e2e
const { chromium } = require('playwright');
const { spawn } = require('node:child_process');
const PORT = process.env.E2E_PORT || 3120; const BASE = `http://localhost:${PORT}`;
const results = []; const fails = [];
const check = (ok, msg) => { results.push(msg); if (!ok) fails.push(msg); console.log(`${ok ? 'ok  ' : 'FALHOU'} - ${msg}`); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const env = { ...process.env, PORT: String(PORT) }; for (const k of ['NEXT_PUBLIC_SUPABASE_URL', 'NEXT_PUBLIC_SUPABASE_ANON_KEY', 'PAYMENTS_WEBHOOK_SECRET', 'CRON_SECRET', 'ANTHROPIC_API_KEY']) delete env[k];
  const srv = spawn('npx', ['next', 'start', '-p', String(PORT)], { env, stdio: 'ignore', detached: true });
  try {
    for (let i = 0; i < 40; i++) { try { if ((await fetch(BASE + '/ajuda')).ok) break; } catch {} await sleep(500); }
    const browser = await chromium.launch();
    const PAGES = ['/', '/login', '/cadastro', '/recuperar-senha', '/termos', '/privacidade', '/ajuda', '/produtos', '/servicos'];
    const VIEWPORTS = [['celular', 375, 667], ['tablet', 768, 1024], ['desktop', 1366, 768]];

    for (const [vn, w, h] of VIEWPORTS) {
      const ctx = await browser.newContext({ viewport: { width: w, height: h } });
      for (const path of PAGES) {
        const page = await ctx.newPage(); const errors = [];
        page.on('console', (m) => { if (['error', 'warning'].includes(m.type()) && !/favicon/i.test(m.text())) errors.push(m.text()); });
        page.on('pageerror', (e) => errors.push(String(e)));
        const res = await page.goto(BASE + path, { waitUntil: 'networkidle' });
        const tag = `${vn} ${path}`;
        check(res.status() === 200, `${tag}: HTTP 200`);
        const m = await page.evaluate(() => ({
          overflow: document.documentElement.scrollWidth - window.innerWidth, h1: document.querySelectorAll('h1').length, main: !!document.querySelector('main'), lang: document.documentElement.lang,
          noAlt: [...document.images].filter((i) => !i.hasAttribute('alt')).length,
          unlabeled: [...document.querySelectorAll('input:not([type=hidden]),select,textarea')].filter((el) => !(el.labels && el.labels.length) && !el.getAttribute('aria-label') && !el.getAttribute('aria-labelledby')).length,
          emptyButtons: [...document.querySelectorAll('button,a')].filter((el) => !(el.textContent || '').trim() && !el.getAttribute('aria-label')).length,
        }));
        check(m.overflow <= 1, `${tag}: sem rolagem horizontal (excesso ${m.overflow}px)`);
        check(m.h1 === 1, `${tag}: exatamente um <h1> (${m.h1})`);
        check(m.main && m.lang === 'pt-BR', `${tag}: landmark <main> e lang=pt-BR`);
        check(m.noAlt === 0 && m.unlabeled === 0 && m.emptyButtons === 0, `${tag}: imagens com alt, campos rotulados, botões/links com nome`);
        check(errors.length === 0, `${tag}: sem erros de console/CSP${errors.length ? ' → ' + errors[0].slice(0, 120) : ''}`);
        await page.close();
      }
      await ctx.close();
    }

    // Cabeçalhos de segurança e nonce da CSP
    const r = await fetch(BASE + '/'); const csp = r.headers.get('content-security-policy') || ''; const html = await r.text();
    const nonce = /'nonce-([^']+)'/.exec(csp)?.[1];
    check(!!nonce && /script-src[^;]*'strict-dynamic'/.test(csp) && !/script-src[^;]*unsafe-inline/.test(csp), 'CSP com nonce e strict-dynamic, sem unsafe-inline em scripts');
    check(/frame-ancestors 'none'/.test(csp) && /object-src 'none'/.test(csp) && /base-uri 'self'/.test(csp), 'CSP bloqueia frames, objetos e base externa');
    check(!!nonce && html.includes(`nonce="${nonce}"`), 'scripts da página recebem o nonce da CSP');
    check(r.headers.get('x-frame-options') === 'DENY' && /max-age=\d+/.test(r.headers.get('strict-transport-security') || '') && r.headers.get('x-content-type-options') === 'nosniff', 'X-Frame-Options, HSTS e nosniff presentes');
    const r2 = await fetch(BASE + '/'); check((/'nonce-([^']+)'/.exec(r2.headers.get('content-security-policy') || '') || [])[1] !== nonce, 'nonce muda a cada requisição');
    check(!(r.headers.get('x-powered-by')), 'cabeçalho X-Powered-By removido');

    // Rotas protegidas
    for (const p of ['/conta', '/vendedor', '/admin', '/carrinho', '/checkout', '/orcamento/novo', '/conta/pedidos', '/admin/financeiro']) {
      const x = await fetch(BASE + p, { redirect: 'manual' }); check(x.status === 307 && (x.headers.get('location') || '').includes('/login'), `rota protegida ${p} redireciona ao login`);
    }
    // APIs
    const wh = await fetch(BASE + '/api/webhooks/payments', { method: 'POST', body: '{}' }); check(wh.status === 503, 'webhook sem segredo configurado falha fechado (503)');
    const wh2 = await fetch(BASE + '/api/webhooks/payments', { method: 'POST', body: 'x'.repeat(200_000) }); check(wh2.status === 413, 'webhook rejeita corpo grande (413)');
    check((await fetch(BASE + '/api/jobs/maintenance')).status === 401, 'job de manutenção exige segredo (401)');
    check((await fetch(BASE + '/vendedor/relatorios/exportar?org=x&de=a&ate=b', { redirect: 'manual' })).status === 307, 'exportação de relatório exige login');
    check((await fetch(BASE + '/robots.txt')).ok && (await (await fetch(BASE + '/robots.txt')).text()).includes('Disallow: /admin'), 'robots.txt bloqueia áreas privadas');
    check((await fetch(BASE + '/sitemap.xml')).ok && (await fetch(BASE + '/manifest.webmanifest')).ok && (await fetch(BASE + '/favicon.ico')).ok && (await fetch(BASE + '/icon-512.png')).ok, 'sitemap, manifest e ícones servidos');
    check((await fetch(BASE + '/produtos/loja/inexistente')).status === 404, 'produto inexistente retorna 404');

    // Interação: hidratação sob CSP, máscaras e Server Actions
    const ctx = await browser.newContext({ viewport: { width: 375, height: 667 } }); const pg = await ctx.newPage(); const errs = []; pg.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
    await pg.goto(BASE + '/cadastro', { waitUntil: 'networkidle' });
    await pg.getByLabel('CPF').fill('52998224725'); check((await pg.getByLabel('CPF').inputValue()) === '529.982.247-25', 'cadastro: máscara de CPF aplicada ao digitar');
    await pg.getByLabel('Pessoa jurídica').check(); check(await pg.getByLabel('CNPJ').isVisible(), 'cadastro: alternar para pessoa jurídica troca o campo para CNPJ');
    await pg.getByLabel('CNPJ').fill('11222333000181'); check((await pg.getByLabel('CNPJ').inputValue()) === '11.222.333/0001-81', 'cadastro: máscara de CNPJ');
    await pg.getByLabel('Telefone / WhatsApp').fill('34999990000'); check((await pg.getByLabel('Telefone / WhatsApp').inputValue()) === '(34) 99999-0000', 'cadastro: máscara de telefone');
    await pg.getByRole('button', { name: 'Criar conta' }).click(); await pg.waitForSelector('[role=alert]', { timeout: 8000 });
    check(/backend/i.test(await pg.locator('[role=alert]').first().innerText()), 'cadastro: Server Action responde sob CSP (erro de backend não configurado exibido, sem vazar detalhes)');
    await pg.goto(BASE + '/login', { waitUntil: 'networkidle' }); await pg.keyboard.press('Tab');
    check(/conteúdo/i.test(await pg.evaluate(() => document.activeElement?.textContent || '')), 'teclado: primeiro Tab foca o link “Ir para o conteúdo”');
    check(errs.length === 0, 'interação sem erros de console/CSP');
    await browser.close();
  } finally { try { process.kill(-srv.pid, 'SIGTERM'); } catch {} }
  console.log(`\n${results.length - fails.length}/${results.length} verificações passaram`);
  if (fails.length) { console.log('FALHAS:\n - ' + fails.join('\n - ')); process.exit(1); }
})().catch((e) => { console.error(e); process.exit(1); });
