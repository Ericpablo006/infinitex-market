// Gera PNG/ICO a partir dos SVGs da marca usando o Chromium do Playwright. Uso: node scripts/make-icons.cjs
const { chromium } = require('playwright');
const fs = require('node:fs'); const path = require('node:path');
const pub = path.join(__dirname, '..', 'public');
(async () => {
  const b = await chromium.launch(); const ctx = await b.newContext({ deviceScaleFactor: 1 });
  const out = {};
  for (const [name, svg, size] of [['icon-192.png', 'brand/app-icon.svg', 192], ['icon-512.png', 'brand/app-icon.svg', 512], ['apple-icon.png', 'brand/app-icon.svg', 180], ['favicon-32.png', 'brand/symbol.svg', 32]]) {
    const p = await ctx.newPage(); await p.setViewportSize({ width: size, height: size });
    await p.setContent(`<body style="margin:0"><img src="data:image/svg+xml;base64,${fs.readFileSync(path.join(pub, svg)).toString('base64')}" width="${size}" height="${size}"></body>`);
    const buf = await p.screenshot({ omitBackground: true, clip: { x: 0, y: 0, width: size, height: size } }); await p.close(); out[name] = buf;
    if (name !== 'favicon-32.png') fs.writeFileSync(path.join(pub, name), buf);
  }
  // ICO com PNG embutido (formato válido desde o Windows Vista)
  const png = out['favicon-32.png']; const h = Buffer.alloc(22);
  h.writeUInt16LE(0, 0); h.writeUInt16LE(1, 2); h.writeUInt16LE(1, 4); h[6] = 32; h[7] = 32; h.writeUInt16LE(1, 10); h.writeUInt16LE(32, 12); h.writeUInt32LE(png.length, 14); h.writeUInt32LE(22, 18);
  fs.writeFileSync(path.join(pub, 'favicon.ico'), Buffer.concat([h, png]));
  await b.close(); console.log('ícones gerados');
})();
