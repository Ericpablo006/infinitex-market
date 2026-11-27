// Dados FICTÍCIOS de demonstração. Passa pelas RPCs e regras reais (RLS, triggers), como um usuário faria.
// Nomes, empresas, documentos (gerados com dígitos verificadores válidos, mas inexistentes) e valores são inventados.
import fs from 'node:fs';
import path from 'node:path';
import { hashPassword } from './server.mjs';

export const DEMO_PASSWORD = 'Demo@2026Infinitex';
const digitsCpf = (seed) => { const n = String(seed).padStart(9, '0').slice(0, 9).split('').map(Number); const d = (len) => { let s = 0; for (let i = 0; i < len; i++) s += (len === 9 ? n[i] : (i < 9 ? n[i] : r1)) * (len + 1 - i); const r = (s * 10) % 11; return r === 10 ? 0 : r; }; var r1 = d(9); const r2 = d(10); return n.join('') + r1 + r2; };
const digitsCnpj = (seed) => { const n = String(seed).padStart(8, '0').slice(0, 8).split('').map(Number).concat([0, 0, 0, 1]); const calc = (arr, w) => { const s = arr.reduce((a, v, i) => a + v * w[i], 0) % 11; return s < 2 ? 0 : 11 - s; }; const a = calc(n, [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]); const b = calc([...n, a], [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]); return n.join('') + a + b; };

const COLORS = { 'maquinas-e-equipamentos': '#174D38', 'implementos-agricolas': '#347B56', 'fertilizantes': '#8a6d1d', 'defensivos-agricolas': '#7a2e2e', 'sementes-e-mudas': '#4a7a1f', 'ferramentas': '#14283B', 'irrigacao': '#1f6f8b', 'pecuaria': '#6b4a2b', 'nutricao-animal': '#8b5a2b', 'insumos-agricolas': '#3d5a3d' };
const esc = (s) => s.replace(/[<>&"']/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' }[c]));
const svg = (name, color) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 600"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${color}"/><stop offset="1" stop-color="#14283B"/></linearGradient></defs><rect width="800" height="600" fill="url(#g)"/><g opacity=".18"><path d="M400 300 L250 150 L100 300 L250 450Z" fill="#fff"/><path d="M400 300 L550 150 L700 300 L550 450Z" fill="#B9C2C5"/></g><text x="400" y="320" font-family="Inter,Arial,sans-serif" font-weight="700" font-size="44" fill="#fff" text-anchor="middle">${esc(name.length > 28 ? name.slice(0, 27) + '…' : name)}</text><text x="400" y="560" font-family="Inter,Arial,sans-serif" font-size="22" fill="#B9C2C5" text-anchor="middle">imagem ilustrativa — demonstração</text></svg>`;

export async function seed(pool, { storageDir, accountsFile, log = console.log }) {
  const asUser = async (id, fn, role = 'authenticated') => { const c = await pool.connect(); try { await c.query('begin'); await c.query(`set local role ${role}`); await c.query(`select set_config('request.jwt.claim.sub', $1, true), set_config('request.jwt.claim.role', $2, true)`, [id ?? '', role]); const r = await fn(c); await c.query('commit'); return r; } catch (e) { await c.query('rollback').catch(() => {}); throw e; } finally { c.release(); } };
  const one = async (c, sql, p = []) => (await c.query(sql, p)).rows[0];
  const admin = (sql, p = []) => pool.query(sql, p);
  const U = {}; const accounts = [];
  const pw = await hashPassword(DEMO_PASSWORD);

  async function user(key, label, email, name, type, doc, phone, roles) {
    const r = await one(pool, `insert into auth.users (email, encrypted_password, raw_user_meta_data) values ($1,$2,$3) returning id`, [email, pw, { full_name: name, person_type: type, document: doc, phone, terms_version: '2026-01' }]);
    U[key] = r.id; accounts.push({ label, email, roles, password: DEMO_PASSWORD });
    await admin(`insert into consents (user_id, kind, version, granted) values ($1,'ai_processing','2026-01',true)`, [r.id]);
  }
  log('  usuários…');
  const D = '@demo.infinitex.local';
  await user('root', 'Superadmin da plataforma', 'superadmin' + D, 'Marina Duarte', 'pf', digitsCpf(111000001), '34991110001', 'SUPERADMIN');
  await user('fin', 'Financeiro da plataforma', 'financeiro' + D, 'Ricardo Faria', 'pf', digitsCpf(111000002), '34991110002', 'FINANCEIRO');
  await user('sup', 'Suporte da plataforma', 'suporte' + D, 'Camila Torres', 'pf', digitsCpf(111000003), '34991110003', 'SUPORTE');
  await user('alfa', 'Vendedor — Alfa Máquinas (admin, plano Profissional)', 'vendedor.alfa' + D, 'Paulo Henrique Alves', 'pf', digitsCpf(222000001), '34992220001', 'ADMIN_EMPRESA');
  await user('alfaG', 'Gerente — Alfa Máquinas', 'gerente.alfa' + D, 'Luciana Prado', 'pf', digitsCpf(222000002), '34992220002', 'GERENTE');
  await user('beta', 'Vendedor — Beta Insumos (admin, plano Básico)', 'vendedor.beta' + D, 'Marcos Vinícius Reis', 'pf', digitsCpf(333000001), '34993330001', 'ADMIN_EMPRESA');
  await user('agro', 'Prestador de serviços — AgroSolo', 'prestador' + D, 'Eng. Helena Barros', 'pf', digitsCpf(444000001), '34994440001', 'PRESTADOR / ADMIN_EMPRESA');
  await user('gama', 'Empresa aguardando aprovação — Gama Sementes', 'gama' + D, 'Rodrigo Nunes', 'pf', digitsCpf(555000001), '34995550001', 'ADMIN_EMPRESA (empresa pendente)');
  await user('joao', 'Comprador pessoa física', 'comprador' + D, 'João Batista Almeida', 'pf', digitsCpf(666000001), '34996660001', 'COMPRADOR');
  await user('pj', 'Comprador empresarial — Fazenda Santa Luzia', 'comprador.pj' + D, 'Fernanda Costa Lima', 'pf', digitsCpf(666000002), '34996660002', 'ADMIN_EMPRESA (empresa compradora)');
  await admin(`insert into platform_staff (user_id, role) values ($1,'superadmin'),($2,'financeiro'),($3,'suporte')`, [U.root, U.fin, U.sup]);

  log('  empresas…');
  const org = {}; const store = {};
  const mkOrg = (key, uid, legal, trade, doc, kind = 'empresa', seller = true, provider = false) => asUser(uid, async (c) => { org[key] = (await one(c, `select public.create_organization($1,$2,$3,null,$4,$5,$6,$7,null) as id`, [legal, trade, doc, kind, seller, provider, trade.toLowerCase().replace(/\W+/g, '') + '@empresa.demo'])).id; });
  await mkOrg('alfa', U.alfa, 'Alfa Máquinas e Implementos Agrícolas Ltda', 'Alfa Máquinas', digitsCnpj(10000001));
  await mkOrg('beta', U.beta, 'Beta Insumos Agrícolas Comércio Ltda', 'Beta Insumos', digitsCnpj(20000002));
  await mkOrg('agro', U.agro, 'AgroSolo Consultoria e Análises Ltda', 'AgroSolo Consultoria', digitsCnpj(30000003), 'empresa', false, true);
  await mkOrg('gama', U.gama, 'Gama Sementes e Mudas Ltda', 'Gama Sementes', digitsCnpj(40000004));
  await mkOrg('luzia', U.pj, 'Fazenda Santa Luzia Agropecuária Ltda', 'Fazenda Santa Luzia', digitsCnpj(50000005), 'empresa', false, false);
  await admin(`insert into organization_members (organization_id, user_id, role) values ($1,$2,'gerente')`, [org.alfa, U.alfaG]);
  for (const k of ['alfa', 'beta', 'agro', 'luzia']) await asUser(U.root, (c) => c.query('select public.review_organization($1, true)', [org[k]]));
  for (const k of Object.keys(org)) store[k] = (await one(pool, 'select id from stores where organization_id = $1', [org[k]])).id;
  const sd = async (k, uid, tagline, about, city, st) => asUser(uid, (c) => c.query('update stores set tagline=$2, about=$3, city=$4, state=$5 where id = $1', [store[k], tagline, about, city, st]));
  await sd('alfa', U.alfa, 'Tratores, implementos e peças com assistência', 'Há 22 anos atendendo produtores do Triângulo Mineiro e Alto Paranaíba com máquinas novas e seminovas, implementos e pós-venda.', 'Uberlândia', 'MG');
  await sd('beta', U.beta, 'Fertilizantes, sementes e nutrição animal', 'Revenda de insumos com consultoria técnica e entrega em todo o Centro-Oeste.', 'Rio Verde', 'GO');
  await sd('agro', U.agro, 'Análise de solo e projetos rurais', 'Consultoria agronômica, georreferenciamento e projetos de irrigação.', 'Uberaba', 'MG');

  log('  assinaturas e entrega…');
  const inv = await asUser(U.alfa, async (c) => (await one(c, `select public.subscribe_plan($1,'profissional') as id`, [org.alfa])).id);
  await admin(`select public.pay_invoice($1,'demo-inv-1')`, [inv]);
  await asUser(U.alfa, (c) => c.query(`insert into shipping_options (store_id, method, name, price_cents, estimated_days, service_states) values ($1,'shipping','Transportadora parceira',18000,6,array['MG','SP','GO','DF']),($1,'pickup','Retirada no pátio (Uberlândia)',0,0,null),($1,'arranged','Frete a combinar (máquinas pesadas)',0,null,null)`, [store.alfa]));
  await asUser(U.beta, (c) => c.query(`insert into shipping_options (store_id, method, name, price_cents, estimated_days, service_states) values ($1,'shipping','Entrega rodoviária',9500,4,array['GO','MG','MT','MS','DF']),($1,'pickup','Retirada no depósito',0,0,null)`, [store.beta]));

  log('  categorias, produtos e estoque…');
  const cat = {}; for (const r of (await admin('select id, slug from categories')).rows) cat[r.slug] = r.id;
  const sub = {};
  for (const [parent, name] of [['maquinas-e-equipamentos', 'Tratores'], ['maquinas-e-equipamentos', 'Colheitadeiras'], ['implementos-agricolas', 'Pulverizadores'], ['implementos-agricolas', 'Plantadeiras'], ['irrigacao', 'Pivô central'], ['fertilizantes', 'NPK']]) {
    const slug = name.toLowerCase().replace(/\W+/g, '-'); sub[name] = (await one(pool, 'insert into categories (parent_id, name, slug, sort_order) values ($1,$2,$3,1) returning id', [cat[parent], name, slug])).id;
  }
  const prod = {};
  async function addProduct(key, ownerKey, catSlug, name, price, o = {}) {
    const uid = U[ownerKey]; const regulated = ['fertilizantes', 'defensivos-agricolas', 'sementes-e-mudas', 'nutricao-animal'].includes(catSlug);
    const id = await asUser(uid, async (c) => (await one(c, `insert into products (organization_id, store_id, category_id, subcategory_id, name, description, brand, manufacturer, sku, price_cents, promo_price_cents, unit, weight_grams, city, state, delivery_info, allows_direct_purchase, allows_quote, status)
      values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,'draft') returning id`, [org[ownerKey], store[ownerKey], cat[catSlug], o.sub ? sub[o.sub] : null, name, o.desc ?? null, o.brand ?? null, o.maker ?? null, o.sku ?? null, price, o.promo ?? null, o.unit ?? 'un', o.weight ?? null, o.city ?? null, o.uf ?? null, o.delivery ?? 'Entrega ou retirada conforme opções da loja.', o.direct ?? true, o.quote ?? true])).id);
    prod[key] = { id, owner: ownerKey, cat: catSlug };
    if (regulated) { await admin(`insert into product_documents (product_id, kind, number, storage_path, status) values ($1,'Registro no MAPA',$2,$3,'approved')`, [id, 'REG-' + key.toUpperCase(), `${org[ownerKey]}/${id}/registro.pdf`]); }
    await asUser(uid, (c) => c.query(`update products set status = 'active' where id = $1`, [id]));
    if (o.approve !== false) await asUser(U.root, (c) => c.query(`select public.review_listing('product', $1, true)`, [id]));
    const v = (await one(pool, 'select id from product_variants where product_id = $1', [id])).id;
    await asUser(uid, (c) => c.query(`select public.adjust_inventory($1, $2, 'initial', 'Estoque inicial (demo)')`, [v, o.stock ?? 20]));
    prod[key].variant = v;
    if (o.approve !== false) { const dir = path.join(storageDir, 'product-media', org[ownerKey], id); fs.mkdirSync(dir, { recursive: true }); const file = `${key}.svg`; fs.writeFileSync(path.join(dir, file), svg(name, COLORS[catSlug] ?? '#174D38'));
      await admin(`insert into storage.objects (bucket_id, name, owner) values ('product-media',$1,$2) on conflict do nothing`, [`${org[ownerKey]}/${id}/${file}`, U[ownerKey]]);
      await admin(`insert into product_images (product_id, storage_path, alt) values ($1,$2,$3)`, [id, `${org[ownerKey]}/${id}/${file}`, name]); }
  }
  await addProduct('trator', 'alfa', 'maquinas-e-equipamentos', 'Trator Agrícola 4x4 110 cv Cabine Climatizada', 38900000, { sub: 'Tratores', brand: 'AgroForte', maker: 'AgroForte Máquinas S.A.', sku: 'TR-110-4X4', desc: 'Trator 4x4 de 110 cv, cabine climatizada com ar-condicionado, transmissão 12x12 e engate de 3 pontos. Ideal para preparo de solo, plantio e transporte.', stock: 3, city: 'Uberlândia', uf: 'MG', direct: false, weight: 4800000 });
  await addProduct('colheitadeira', 'alfa', 'maquinas-e-equipamentos', 'Colheitadeira de Grãos 9 m — seminova', 112000000, { sub: 'Colheitadeiras', brand: 'Campo Verde', sku: 'CH-9M-SEMI', desc: 'Colheitadeira seminova, 1.850 horas, plataforma de 9 metros, revisada e com garantia de 90 dias.', stock: 1, city: 'Uberlândia', uf: 'MG', direct: false });
  await addProduct('pulverizador', 'alfa', 'implementos-agricolas', 'Pulverizador Costal 20 L', 24900, { sub: 'Pulverizadores', brand: 'Jardimax', sku: 'PUL-20', promo: 21900, desc: 'Pulverizador costal manual de 20 litros, bomba de pistão e lança em inox.', stock: 80, city: 'Uberlândia', uf: 'MG', weight: 3200 });
  await addProduct('plantadeira', 'alfa', 'implementos-agricolas', 'Plantadeira Adubadora 4 Linhas', 4590000, { sub: 'Plantadeiras', brand: 'AgroForte', sku: 'PL-4L', desc: 'Plantadeira de precisão para soja e milho, 4 linhas, discos duplos e sistema de adubação.', stock: 6, city: 'Uberlândia', uf: 'MG' });
  await addProduct('pivo', 'alfa', 'irrigacao', 'Kit Irrigação por Gotejamento 1 ha', 689000, { sub: 'Pivô central', brand: 'HidroCampo', sku: 'GOT-1HA', desc: 'Kit completo para 1 hectare: mangueira gotejadora, filtro de disco, conexões e válvulas.', stock: 15, city: 'Uberlândia', uf: 'MG' });
  await addProduct('motosserra', 'alfa', 'ferramentas', 'Motosserra 62 cc Profissional', 189900, { brand: 'Forte', sku: 'MS-62', desc: 'Motosserra a gasolina 62 cc, sabre de 20 polegadas, partida facilitada.', stock: 24, city: 'Uberlândia', uf: 'MG' });
  await addProduct('bebedouro', 'alfa', 'pecuaria', 'Bebedouro Automático para Bovinos 500 L', 129900, { brand: 'PecuariaPlus', sku: 'BEB-500', desc: 'Bebedouro de nível constante em polietileno, 500 litros.', stock: 18, city: 'Uberlândia', uf: 'MG' });
  await addProduct('ureia', 'beta', 'fertilizantes', 'Ureia Agrícola 46% N — saco 50 kg', 21900, { sub: 'NPK', unit: 'saca 50 kg', brand: 'NutriSolo', maker: 'NutriSolo Fertilizantes', sku: 'UREIA-50', desc: 'Fertilizante nitrogenado granulado, 46% de N, para cobertura em milho, cana e pastagens.', stock: 400, city: 'Rio Verde', uf: 'GO', weight: 50000 });
  await addProduct('milho', 'beta', 'sementes-e-mudas', 'Semente de Milho Híbrido — saco 20 kg', 78900, { unit: 'saco 20 kg', brand: 'GeneCampo', sku: 'MILHO-HIB', desc: 'Híbrido simples de alto potencial produtivo, tratado, para safra e safrinha.', stock: 150, city: 'Rio Verde', uf: 'GO' });
  await addProduct('sal', 'beta', 'nutricao-animal', 'Sal Mineral para Bovinos — saco 25 kg', 15900, { unit: 'saco 25 kg', brand: 'BoiForte', sku: 'SAL-25', desc: 'Suplemento mineral completo para bovinos de corte e leite.', stock: 300, city: 'Rio Verde', uf: 'GO' });
  await addProduct('ferramenta', 'beta', 'ferramentas', 'Kit Ferramentas para Manutenção de Campo', 34900, { brand: 'Forte', sku: 'KIT-MC', desc: 'Maleta com 86 peças para manutenção de máquinas e cercas.', stock: 35, city: 'Rio Verde', uf: 'GO' });
  await addProduct('adubo', 'beta', 'insumos-agricolas', 'Adubo Orgânico Composto — saco 25 kg', 8900, { unit: 'saco 25 kg', brand: 'TerraViva', sku: 'ORG-25', desc: 'Composto orgânico curado, ideal para hortas e fruticultura.', stock: 200, city: 'Rio Verde', uf: 'GO' });
  await addProduct('pendente', 'alfa', 'ferramentas', 'Gerador a Diesel 10 kVA (aguardando aprovação)', 1890000, { brand: 'Forte', sku: 'GER-10', desc: 'Gerador estacionário a diesel, partida elétrica.', stock: 4, approve: false });

  log('  serviços…');
  const svcCat = (await admin(`select id, slug from categories where is_service`)).rows; const sc = Object.fromEntries(svcCat.map((r) => [r.slug, r.id]));
  async function addService(ownerKey, catSlug, title, price, unit, o) {
    const id = await asUser(U[ownerKey], async (c) => (await one(c, `insert into service_listings (organization_id, category_id, title, description, price_cents, price_unit, city, state, availability, service_conditions, status) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'draft') returning id`, [org[ownerKey], sc[catSlug], title, o.desc, price, unit, o.city, o.uf, o.avail, o.cond])).id);
    await asUser(U[ownerKey], (c) => c.query(`update service_listings set status = 'active' where id = $1`, [id])); await asUser(U.root, (c) => c.query(`select public.review_listing('service', $1, true)`, [id])); return id;
  }
  await addService('agro', 'servicos-tecnicos', 'Análise de Solo Completa (fertilidade e micronutrientes)', 18000, 'amostra', { desc: 'Coleta orientada e análise laboratorial com laudo e recomendação de adubação e calagem.', city: 'Uberaba', uf: 'MG', avail: 'Segunda a sexta, resultado em até 7 dias úteis', cond: 'Atendimento em MG, GO e SP. Mínimo de 5 amostras.' });
  await addService('agro', 'consultoria-rural', 'Consultoria Agronômica para Soja e Milho', null, null, { desc: 'Acompanhamento técnico da safra: planejamento, manejo, monitoramento de pragas e recomendações.', city: 'Uberaba', uf: 'MG', avail: 'Agenda mensal', cond: 'Valor sob orçamento conforme área.' });
  await addService('agro', 'servicos-tecnicos', 'Georreferenciamento de Imóveis Rurais', 450000, 'imóvel', { desc: 'Levantamento georreferenciado, memorial descritivo e certificação conforme normas do INCRA.', city: 'Uberaba', uf: 'MG', avail: 'Prazo de 30 a 60 dias', cond: 'Valor varia conforme a área e a topografia.' });
  await addService('alfa', 'servicos-tecnicos', 'Manutenção Preventiva de Tratores e Implementos', 35000, 'hora técnica', { desc: 'Revisões programadas, troca de fluidos e filtros, diagnóstico eletrônico.', city: 'Uberlândia', uf: 'MG', avail: 'Atendimento em campo mediante agendamento', cond: 'Deslocamento cobrado por km.' });

  log('  compradores, favoritos e cupons…');
  const addr = {};
  addr.joao = await asUser(U.joao, async (c) => (await one(c, `insert into addresses (owner_user_id, recipient, cep, street, number, complement, district, city, state, is_default) values ($1,'João Batista Almeida','38400100','Estrada Municipal do Sobradinho','km 12','Sítio Boa Vista','Zona Rural','Uberlândia','MG',true) returning id`, [U.joao])).id);
  addr.pj = await asUser(U.pj, async (c) => (await one(c, `insert into addresses (owner_user_id, recipient, cep, street, number, district, city, state, is_default) values ($1,'Fazenda Santa Luzia','75900000','Rodovia GO-174','km 30','Zona Rural','Rio Verde','GO',true) returning id`, [U.pj])).id);
  await asUser(U.joao, (c) => c.query(`insert into favorites (user_id, product_id) values ($1,$2),($1,$3),($1,$4)`, [U.joao, prod.trator.id, prod.pivo.id, prod.ureia.id]));
  await asUser(U.root, (c) => c.query(`insert into coupons (code, discount_type, discount_value, funded_by, min_subtotal_cents, max_uses, valid_until) values ('AGRO10','percent',10,'platform',10000,500, now() + interval '90 days'),('BEMVINDO50','fixed',5000,'platform',30000,null, now() + interval '30 days')`));
  await asUser(U.root, (c) => c.query(`insert into commission_rules (scope, category_id, rate_bps, payout_delay_days, note) values ('category',$1,800,14,'Sementes: comissão reduzida (demo)')`, [cat['sementes-e-mudas']]));

  log('  pedidos…');
  async function order(buyer, uid, items, shipPick, { coupon = null, addrId } = {}) {
    return asUser(uid, async (c) => {
      for (const [k, qty] of items) await c.query('select public.cart_set_item($1,$2)', [prod[k].variant, qty]);
      if (coupon) await c.query('select public.cart_apply_coupon($1)', [coupon]);
      const opts = {}; for (const ok of new Set(items.map(([k]) => prod[k].owner))) { const o = await one(c, `select id from shipping_options where store_id = $1 and method = $2 and active limit 1`, [store[ok], shipPick[ok] ?? 'shipping']); opts[org[ok]] = o.id; }
      return (await one(c, 'select public.checkout_create_order($1,$2::jsonb) as id', [addrId, JSON.stringify(opts)])).id;
    });
  }
  async function pay(orderId, method = 'pix') {
    const o = await one(pool, 'select total_cents from orders where id = $1', [orderId]);
    const p = await one(pool, `insert into payments (order_id, provider, provider_payment_id, method, amount_cents, idempotency_key) values ($1,'sandbox',$2,$3,$4,$5) returning id`, [orderId, 'sbx_demo_' + orderId.slice(0, 8), method, o.total_cents, 'demo-' + orderId]);
    await admin('select public.confirm_payment($1)', [p.id]); return p.id;
  }
  const soOf = async (orderId, ownerKey) => (await one(pool, 'select id from seller_orders where order_id = $1 and organization_id = $2', [orderId, org[ownerKey]])).id;
  const advance = (ownerKey, so, status) => asUser(U[ownerKey], (c) => c.query('select public.seller_advance_order($1,$2)', [so, status]));

  // A: multi-vendedor, cupom, enviado/em preparação
  const oA = await order('joao', U.joao, [['pulverizador', 2], ['ureia', 5]], { alfa: 'shipping', beta: 'shipping' }, { coupon: 'AGRO10', addrId: addr.joao }); await pay(oA);
  const soAa = await soOf(oA, 'alfa'), soAb = await soOf(oA, 'beta');
  await advance('alfa', soAa, 'preparing'); await advance('alfa', soAa, 'shipped'); await asUser(U.alfa, (c) => c.query(`update shipments set carrier='Jadlog', tracking_code='JD123456789BR', estimated_delivery = current_date + 5 where seller_order_id = $1`, [soAa]));
  await advance('beta', soAb, 'preparing');
  // B: entregue + disputa + avaliação
  const oB = await order('joao', U.joao, [['motosserra', 1]], { alfa: 'shipping' }, { addrId: addr.joao }); await pay(oB);
  const soB = await soOf(oB, 'alfa'); await advance('alfa', soB, 'preparing'); await advance('alfa', soB, 'shipped');
  await asUser(U.joao, (c) => c.query('select public.buyer_confirm_delivery($1)', [soB]));
  await asUser(U.joao, (c) => c.query(`insert into reviews (user_id, product_id, seller_order_id, rating, comment) values ($1,$2,$3,5,'Chegou no prazo e funciona muito bem. Recomendo a loja.')`, [U.joao, prod.motosserra.id, soB]));
  const tk = await asUser(U.joao, async (c) => (await one(c, `select public.open_ticket($1,'return','Peça de reposição faltando na caixa','A motosserra veio sem a corrente reserva que constava no anúncio. Gostaria de receber a peça ou um desconto.') as id`, [soB])).id);
  await asUser(U.alfa, (c) => c.query('select public.post_ticket_message($1,$2)', [tk, 'Olá, João! Vamos enviar a corrente reserva sem custo. Pode nos passar uma foto do conteúdo da caixa?']));
  await asUser(U.sup, (c) => c.query('select public.post_ticket_message($1,$2)', [tk, 'Equipe INFINITEX acompanhando o caso. Assim que o vendedor confirmar o envio, atualizamos este chamado.']));
  // C: pendente de pagamento (empresa compradora)
  const oC = await order('pj', U.pj, [['sal', 20], ['milho', 10]], { beta: 'shipping' }, { addrId: addr.pj });
  // D: pedidos antigos pagos (gráficos) + repasse pago
  for (const [days, k, qty, owner] of [[2, 'pulverizador', 3, 'alfa'], [5, 'bebedouro', 2, 'alfa'], [9, 'ureia', 12, 'beta'], [14, 'pivo', 1, 'alfa'], [21, 'ferramenta', 4, 'beta'], [27, 'plantadeira', 1, 'alfa']]) {
    const o = await order('pj', U.pj, [[k, qty]], { [owner]: 'shipping' }, { addrId: addr.pj }); await pay(o);
    await admin(`update orders set created_at = now() - make_interval(days => $2), paid_at = now() - make_interval(days => $2) where id = $1`, [o, days]);
    await admin(`update seller_orders set created_at = now() - make_interval(days => $2) where order_id = $1`, [o, days]);
    if (days >= 14) { const so = await soOf(o, owner); await advance(owner, so, 'preparing'); await advance(owner, so, 'shipped'); await asUser(U.pj, (c) => c.query('select public.buyer_confirm_delivery($1)', [so])); await admin(`update payouts set release_at = now() - interval '1 day' where seller_order_id = $1`, [so]); await asUser(U.fin, (c) => c.query(`select public.staff_process_payout((select id from payouts where seller_order_id = $1), $2)`, [so, 'TED-DEMO-' + days])); }
  }
  await admin(`update reviews set status = 'approved' where product_id = $1`, [prod.motosserra.id]);

  log('  orçamentos e suporte…');
  const rq = (uid, orgId, product, service, desc, city, uf, items, buyerOrg = null) => asUser(uid, async (c) => (await one(c, `select public.request_quote($1,$2,$3,$4,$5,$6,current_date + 30,$7::jsonb,$8) as id`, [orgId, product, service, desc, city, uf, JSON.stringify(items), buyerOrg])).id);
  const prop = (uid, qid, total, pay, del, days, notes) => asUser(uid, async (c) => (await one(c, `select public.submit_proposal($1,$2,$3,$4,$5, now() + make_interval(days => $6), $7) as id`, [qid, total, pay, del, 'Pronta entrega', days, notes])).id);
  const msg = (uid, qid, text) => asUser(uid, (c) => c.query(`insert into messages (conversation_id, sender_id, body) select id, $2, $3 from conversations where quote_id = $1`, [qid, uid, text]));
  const q1 = await rq(U.joao, org.alfa, prod.trator.id, null, 'Preciso de um trator 4x4 para a propriedade de 120 ha (soja e milho). Gostaria de saber prazo de entrega, garantia e condições de financiamento.', 'Uberlândia', 'MG', [{ description: 'Trator Agrícola 4x4 110 cv Cabine Climatizada', quantity: 1, unit: 'un', product_id: prod.trator.id }]);
  await asUser(U.alfa, (c) => c.query(`select public.set_quote_status($1,'in_analysis')`, [q1]));
  await prop(U.alfa, q1, 38900000, 'Entrada de 30% + saldo em 36x (consórcio/CDC)', 'Entrega em 15 dias na propriedade', 5, 'Inclui revisão das 50 horas e treinamento de operação.');
  await msg(U.joao, q1, 'Obrigado pela proposta! Conseguem melhorar o valor para pagamento à vista?');
  await prop(U.joao, q1, 36500000, 'À vista na entrega', 'Retirada na loja', 5, 'Pagamento à vista com desconto.');
  await prop(U.alfa, q1, 37400000, 'À vista, 5% de desconto', 'Entrega em 15 dias na propriedade', 3, 'Melhor condição que conseguimos para pagamento à vista.');
  await msg(U.alfaG, q1, 'João, essa é a melhor condição à vista. Posso reservar a máquina até sexta.');
  const q2 = await rq(U.pj, org.beta, prod.ureia.id, null, 'Cotação para 600 sacas de ureia para a cobertura do milho safrinha, com entrega na fazenda.', 'Rio Verde', 'GO', [{ description: 'Ureia Agrícola 46% N — saco 50 kg', quantity: 600, unit: 'saca', product_id: prod.ureia.id }], org.luzia);
  const p2 = await prop(U.beta, q2, 12600000, '30 dias após a entrega', 'Frete CIF incluso, entrega em 5 dias', 7, 'Preço válido para 600 sacas.');
  await asUser(U.pj, (c) => c.query('select public.respond_proposal($1, true)', [p2])); await msg(U.pj, q2, 'Proposta aceita. Podem programar a entrega para a próxima semana.');
  await rq(U.joao, org.agro, null, null, 'Gostaria de orçamento para análise de solo de 8 talhões e recomendação de calagem.', 'Uberlândia', 'MG', [{ description: 'Análise de solo completa', quantity: 8, unit: 'amostra' }]);
  const q4 = await rq(U.pj, org.alfa, prod.plantadeira.id, null, 'Orçamento da plantadeira de 4 linhas com entrega em Rio Verde.', 'Rio Verde', 'GO', [{ description: 'Plantadeira Adubadora 4 Linhas', quantity: 1, unit: 'un' }], org.luzia);
  await asUser(U.pj, (c) => c.query(`select public.set_quote_status($1,'cancelled')`, [q4]));
  const q5 = await rq(U.joao, org.beta, prod.milho.id, null, 'Quero cotar 40 sacas de milho híbrido.', 'Uberlândia', 'MG', [{ description: 'Semente de Milho Híbrido', quantity: 40, unit: 'saco' }]);
  await prop(U.beta, q5, 3100000, 'À vista', 'Retirada no depósito', 1, null);
  await admin(`update quote_proposals set valid_until = now() - interval '1 hour' where quote_id = $1`, [q5]); await admin('select public.expire_quotes()');
  await asUser(U.pj, (c) => c.query(`select public.open_ticket(null,'support','Dúvida sobre emissão de nota fiscal','Preciso saber como obter a nota fiscal eletrônica dos pedidos para a contabilidade da fazenda.')`));
  await asUser(U.joao, (c) => c.query(`insert into data_requests (user_id, kind, details) values ($1,'access','Gostaria de receber uma cópia dos meus dados pessoais.')`, [U.joao]));

  await admin('select public.generate_weekly_summaries()');
  fs.writeFileSync(accountsFile, JSON.stringify(accounts, null, 2));
  return { accounts, pendingOrder: oC };
}
