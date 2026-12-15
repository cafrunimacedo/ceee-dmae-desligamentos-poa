// Base dos testes de tela: servidor local com a página, API simulada, Firebase falso (tests/stubs) e Chrome.
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { AGORA, respostaApi } from './amostras.mjs';

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const RAIZ = path.resolve(AQUI, '..', '..');
const STUBS = path.resolve(AQUI, '..', 'stubs');
const CHROME = ['/usr/bin/google-chrome', '/usr/bin/google-chrome-stable'].find(existsSync);

const CONFIG = {
  nenhuma: 'export const firebaseConfig = null;\nexport const FIREBASE_VERSAO = "11.6.1";\n',
  teste: 'export const firebaseConfig = { apiKey: "teste", authDomain: "teste.firebaseapp.com", projectId: "teste" };\nexport const FIREBASE_VERSAO = "11.6.1";\n',
};

async function carregarPlaywright() {
  try {
    return await import('playwright');
  } catch {
    const global = '/opt/npm-tools/node_modules/playwright/index.mjs';
    return existsSync(global) ? import(global) : null;
  }
}

// Devolve null (com o motivo) se não houver Chrome ou playwright.
export async function prepararNavegador() {
  const pw = await carregarPlaywright();
  if (!pw || !CHROME) return { motivo: 'sem Chrome ou playwright neste ambiente' };

  const estado = { api: { status: 200, corpo: respostaApi() }, pedidosApi: 0 };
  const servidor = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x');
    if (url.pathname === '/api/desligamentos') {
      estado.pedidosApi++;
      res.writeHead(estado.api.status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(estado.api.corpo));
      return;
    }
    const arquivo = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
    if (!/^(index\.html|web\/[\w-]+\.js|lib\/(normalizar|bairros)\.js)$/.test(arquivo)) {
      res.writeHead(404).end();
      return;
    }
    res.writeHead(200, { 'Content-Type': arquivo.endsWith('.js') ? 'text/javascript' : 'text/html; charset=utf-8' });
    res.end(await readFile(path.join(RAIZ, arquivo)));
  });
  await new Promise((r) => servidor.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${servidor.address().port}`;
  const navegador = await pw.chromium.launch({ executablePath: CHROME, headless: true });

  // opcoes: largura, altura, caminho, config ('nenhuma' | 'teste'), usuarioInicial, popupUsuario, popupErro, docs
  async function abrir(opcoes = {}) {
    const { largura = 1024, altura = 900, caminho = '/', config = 'nenhuma' } = opcoes;
    const contexto = await navegador.newContext({ viewport: { width: largura, height: altura }, locale: 'pt-BR', timezoneId: 'America/Sao_Paulo' });
    await contexto.addInitScript((o) => {
      window.__testeUsuarioInicial = o.usuarioInicial ?? null;
      window.__testePopupUsuario = o.popupUsuario ?? null;
      window.__testePopupErro = o.popupErro ?? null;
      window.__testeDocs = o.docs ?? {};
    }, { usuarioInicial: opcoes.usuarioInicial, popupUsuario: opcoes.popupUsuario, popupErro: opcoes.popupErro, docs: opcoes.docs });
    // Sem internet: Tailwind vira script vazio; o Firebase do CDN vira o falso de tests/stubs.
    await contexto.route('https://cdn.jsdelivr.net/**', (r) => r.fulfill({ status: 200, contentType: 'text/javascript', body: '' }));
    await contexto.route('https://www.gstatic.com/firebasejs/**', (r) => {
      const nome = new URL(r.request().url()).pathname.split('/').pop();
      r.fulfill({ status: 200, contentType: 'text/javascript', headers: { 'access-control-allow-origin': '*' }, body: readFileSync(path.join(STUBS, nome), 'utf8') });
    });
    await contexto.route(`${base}/web/firebase-config.js`, (r) => r.fulfill({ status: 200, contentType: 'text/javascript', body: CONFIG[config] }));
    const pagina = await contexto.newPage();
    const erros = [];
    pagina.on('pageerror', (e) => erros.push(e.message));
    await pagina.clock.setFixedTime(AGORA);
    await pagina.goto(base + caminho);
    return { pagina, contexto, erros };
  }

  return {
    abrir,
    base,
    definirApi: (api) => (estado.api = api),
    pedidosApi: () => estado.pedidosApi,
    fechar: async () => {
      await navegador.close();
      servidor.close();
    },
  };
}
