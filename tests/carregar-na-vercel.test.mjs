// Carrega todas as rotas como a Vercel carregou em 15/12/2026: sem require() de módulos só-ESM
// (--no-experimental-require-module). Foi isso que derrubou o site quando firebase-admin/auth entrou no topo de lib/armazem.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const RAIZ = fileURLToPath(new URL('..', import.meta.url));

test('todas as rotas (e os módulos carregados sob demanda) carregam sem require() de ESM', () => {
  const rotas = readdirSync(new URL('../api/', import.meta.url)).filter((a) => a.endsWith('.js')).map((a) => `./api/${a}`);
  const modulos = [...rotas, 'web-push', 'firebase-admin/app', 'firebase-admin/firestore', './lib/token.js'];
  const script = `
    const r = await Promise.all(${JSON.stringify(modulos)}.map((m) => import(m).then(() => null, (e) => m + ': ' + (e.code ?? '') + ' ' + e.message.split('\\n')[0])));
    const erros = r.filter(Boolean);
    if (erros.length) { console.error(erros.join('\\n')); process.exit(1); }
  `;
  const r = spawnSync(process.execPath, ['--no-experimental-require-module', '--input-type=module', '-e', script], { cwd: RAIZ, encoding: 'utf8', timeout: 60000 });
  assert.equal(r.status, 0, r.stderr);
});
