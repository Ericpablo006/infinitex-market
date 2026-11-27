// Junta as migrations em supabase/schema.sql (para colar no SQL Editor do Supabase de uma só vez). Uso: npm run db:bundle
import fs from 'node:fs'; import path from 'node:path';
const dir = 'supabase/migrations'; const files = fs.readdirSync(dir).filter((f) => f.endsWith('.sql')).sort();
const out = ['-- INFINITEX MARKET — esquema completo (gerado por `npm run db:bundle` a partir de supabase/migrations). NÃO edite à mão.', `-- ${files.length} migrations, em ordem. Execute UMA vez em um projeto Supabase novo.`, ''];
for (const f of files) out.push(`-- ======================================================================\n-- ${f}\n-- ======================================================================`, fs.readFileSync(path.join(dir, f), 'utf8').trimEnd(), '');
fs.writeFileSync('supabase/schema.sql', out.join('\n')); console.log(`supabase/schema.sql: ${files.length} migrations, ${(out.join('\n').length / 1024).toFixed(0)} KB`);
