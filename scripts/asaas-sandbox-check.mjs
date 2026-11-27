// Verificação MANUAL contra o Asaas SANDBOX (precisa da sua chave de sandbox). Uso:
//   ASAAS_API_KEY=<chave sandbox> node scripts/asaas-sandbox-check.mjs
//   (opcional) ... --webhook https://SEU-DOMINIO/api/webhooks/payments  (cria o webhook da conta principal; usa ASAAS_WEBHOOK_TOKEN)
// Cria cliente fictício, cobrança Pix de R$ 5,00, lê o QR Code e remove a cobrança. NUNCA roda em produção.
const key = process.env.ASAAS_API_KEY; const BASE = 'https://api-sandbox.asaas.com/v3';
if (!key) { console.error('Defina ASAAS_API_KEY (chave do SANDBOX).'); process.exit(1); }
if (process.env.ASAAS_ENV === 'production') { console.error('Recusado: este script só roda no sandbox.'); process.exit(1); }
const call = async (method, path, body) => {
  const r = await fetch(BASE + path, { method, headers: { 'content-type': 'application/json', 'User-Agent': 'INFINITEX-MARKET-check', access_token: key }, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(`${method} ${path} → ${r.status} ${JSON.stringify(j.errors ?? j)}`); return j;
};
const step = (ok, msg) => console.log(`${ok ? 'ok  ' : 'FALHOU'} - ${msg}`);
try {
  const cus = await call('POST', '/customers', { name: 'Cliente Teste INFINITEX', cpfCnpj: '52998224725', email: 'teste@example.com', notificationDisabled: true, externalReference: 'check-' + Date.now() }); step(!!cus.id, `cliente criado (${cus.id})`);
  const due = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
  const pay = await call('POST', '/payments', { customer: cus.id, billingType: 'PIX', value: 5, dueDate: due, externalReference: 'check-pay-' + Date.now(), description: 'INFINITEX MARKET - verificação' }); step(pay.status === 'PENDING', `cobrança Pix criada (${pay.id}, status ${pay.status})`);
  const qr = await call('GET', `/payments/${pay.id}/pixQrCode`); step(typeof qr.payload === 'string' && qr.payload.length > 20, 'QR Code Pix (copia e cola) obtido');
  const got = await call('GET', `/payments/${pay.id}`); step(got.externalReference === pay.externalReference && got.value === 5, 'consulta confere valor e externalReference');
  const del = await call('DELETE', `/payments/${pay.id}`); step(del.deleted === true, 'cobrança removida');
  const i = process.argv.indexOf('--webhook');
  if (i > 0) {
    const tok = process.env.ASAAS_WEBHOOK_TOKEN; if (!tok || tok.length < 32) throw new Error('ASAAS_WEBHOOK_TOKEN (32–255 caracteres, sem espaços) é obrigatório com --webhook');
    const wh = await call('POST', '/webhooks', { name: 'INFINITEX MARKET', url: process.argv[i + 1], email: process.env.PAYMENTS_ALERT_EMAIL ?? 'ops@example.com', enabled: true, interrupted: false, apiVersion: 3, authToken: tok, sendType: 'SEQUENTIALLY', events: ['PAYMENT_CONFIRMED', 'PAYMENT_RECEIVED', 'PAYMENT_OVERDUE', 'PAYMENT_DELETED', 'PAYMENT_REFUNDED', 'PAYMENT_PARTIALLY_REFUNDED', 'PAYMENT_CREDIT_CARD_CAPTURE_REFUSED', 'PAYMENT_CHARGEBACK_REQUESTED', 'PAYMENT_SPLIT_DONE', 'PAYMENT_SPLIT_CANCELLED', 'PAYMENT_SPLIT_DIVERGENCE_BLOCK'] });
    step(!!wh.id, `webhook criado (${wh.id}) → ${process.argv[i + 1]}`);
  }
  console.log('\nVerificação concluída. Próximo: pague a cobrança de teste pelo painel do sandbox e confira o webhook (docs/ASAAS.md).');
} catch (e) { console.error('FALHOU:', e.message); process.exit(1); }
