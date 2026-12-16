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
// Um pixel transparente: os pedaços do mapa do OpenStreetMap, sem internet.
const PNG_VAZIO = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');

// Chave pública VAPID qualquer, no formato certo (65 bytes em base64url).
const CHAVE_PUBLICA_TESTE = Buffer.from([4, ...Array.from({ length: 64 }, (_, i) => i + 1)]).toString('base64url');

// Avisos falsos no navegador: Notification, PushManager e service worker controlados pelo teste.
// window.__testePush = { permissao: 'default'|'granted'|'denied', responder: 'granted'|'denied', inscrito: bool }
function pushFalso() {
  const cfg = window.__testePush;
  if (!cfg) return;
  let permissao = cfg.permissao ?? 'default';
  window.Notification = class {
    static get permission() { return permissao; }
    static async requestPermission() { permissao = cfg.responder ?? 'granted'; return permissao; }
  };
  window.PushManager = function PushManager() {};
  const novaInscricao = () => ({
    endpoint: 'https://push.teste/aparelho-1',
    toJSON() { return { endpoint: this.endpoint, keys: { p256dh: 'BPchaveDeTeste123', auth: 'authTeste123' } }; },
    async unsubscribe() { inscricao = null; cfg.cancelada = true; return true; },
  });
  let inscricao = cfg.inscrito ? novaInscricao() : null;
  const pushManager = {
    async getSubscription() { return inscricao; },
    async subscribe(op) { cfg.chaveRecebida = op?.applicationServerKey?.length ?? null; inscricao = novaInscricao(); return inscricao; },
  };
  const reg = { pushManager, scope: '/' };
  Object.defineProperty(navigator, 'serviceWorker', {
    configurable: true,
    value: { register: async () => reg, getRegistration: async () => reg, ready: Promise.resolve(reg) },
  });
}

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
// Abre o painel do perfil (foto no canto de cima) e espera ele aparecer.
export async function abrirPerfil(p) {
  await p.click('[data-perfil]');
  await p.locator('[data-painel-perfil]').waitFor();
}

export async function prepararNavegador() {
  const pw = await carregarPlaywright();
  if (!pw || !CHROME) return { motivo: 'sem Chrome ou playwright neste ambiente' };

  const estado = {
    api: { status: 200, corpo: respostaApi() },
    pedidosApi: 0,
    pushTeste: { status: 200, corpo: { ok: true, aparelhos: 1, entregues: 1, removidas: 0, erros: [] } },
    pedidosPushTeste: [],
    apagarConta: { status: 200, corpo: { ok: true, apagados: { lugares: 1, aparelhos: 0, avisos: 0 } } },
    pedidosApagarConta: [],
  };
  const servidor = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x');
    if (url.pathname === '/api/desligamentos') {
      estado.pedidosApi++;
      res.writeHead(estado.api.status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(estado.api.corpo));
      return;
    }
    if (url.pathname === '/api/push-chave') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true, publicKey: CHAVE_PUBLICA_TESTE }));
      return;
    }
    if (url.pathname === '/api/push-teste') {
      estado.pedidosPushTeste.push({ metodo: req.method, autorizacao: req.headers.authorization ?? null });
      res.writeHead(estado.pushTeste.status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(estado.pushTeste.corpo));
      return;
    }
    if (url.pathname === '/api/apagar-conta') {
      estado.pedidosApagarConta.push({ metodo: req.method, autorizacao: req.headers.authorization ?? null });
      res.writeHead(estado.apagarConta.status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(estado.apagarConta.corpo));
      return;
    }
    const arquivo = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
    if (!/^(index\.html|privacidade\.html|manifest\.json|sw\.js|icones\/[\w-]+\.png|web\/[\w-]+\.js|web\/bairros-mapa\.json|lib\/(normalizar|bairros)\.js)$/.test(arquivo)) {
      res.writeHead(404).end();
      return;
    }
    const tipo = arquivo.endsWith('.js') ? 'text/javascript' : arquivo.endsWith('.json') ? 'application/json' : arquivo.endsWith('.png') ? 'image/png' : 'text/html; charset=utf-8';
    res.writeHead(200, { 'Content-Type': tipo });
    res.end(await readFile(path.join(RAIZ, arquivo)));
  });
  await new Promise((r) => servidor.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${servidor.address().port}`;
  const navegador = await pw.chromium.launch({ executablePath: CHROME, headless: true });

  // opcoes: largura, altura, caminho, config ('nenhuma' | 'teste'), usuarioInicial, popupUsuario, popupErro, docs,
  //         exigeLoginRecente (apagar a conta pede para entrar de novo), tailwind (caminho do Tailwind de verdade, para prints),
  //         push (ver pushFalso), userAgent, leaflet ('normal' | 'fora' | 'alterado': o CDN cai ou entrega outro arquivo)
  async function abrir(opcoes = {}) {
    const { largura = 1024, altura = 900, caminho = '/', config = 'nenhuma' } = opcoes;
    const contexto = await navegador.newContext({
      viewport: { width: largura, height: altura }, locale: 'pt-BR', timezoneId: 'America/Sao_Paulo',
      ...(opcoes.userAgent ? { userAgent: opcoes.userAgent } : {}),
    });
    await contexto.addInitScript((p) => { window.__testePush = p ?? null; }, opcoes.push ?? null);
    await contexto.addInitScript(pushFalso);
    await contexto.addInitScript((o) => {
      window.__testeUsuarioInicial = o.usuarioInicial ?? null;
      window.__testePopupUsuario = o.popupUsuario ?? null;
      window.__testePopupErro = o.popupErro ?? null;
      window.__testeDocs = o.docs ?? {};
      window.__testeExigeLoginRecente = Boolean(o.exigeLoginRecente);
    }, { usuarioInicial: opcoes.usuarioInicial, popupUsuario: opcoes.popupUsuario, popupErro: opcoes.popupErro, docs: opcoes.docs, exigeLoginRecente: opcoes.exigeLoginRecente });
    // Sem internet: Tailwind vira script vazio; o Leaflet vem do node_modules; os pedaços do mapa viram um quadrado
    // vazio; o Firebase do CDN vira o falso de tests/stubs.
    const leaflet = { modo: opcoes.leaflet ?? 'normal', pedidos: 0 };
    await contexto.route('https://cdn.jsdelivr.net/**', (r) => {
      const url = r.request().url();
      const arq = url.match(/\/npm\/leaflet@1\.9\.4\/dist\/(leaflet\.(?:js|css))$/)?.[1];
      if (!arq) return r.fulfill({ status: 200, contentType: 'text/javascript', body: opcoes.tailwind ? readFileSync(opcoes.tailwind) : '' });
      leaflet.pedidos++;
      if (leaflet.modo === 'fora') return r.fulfill({ status: 503, body: '' });
      let corpo = readFileSync(path.join(RAIZ, 'node_modules/leaflet/dist', arq), 'utf8');
      if (leaflet.modo === 'alterado') corpo += '\n/* mudado */';
      r.fulfill({ status: 200, contentType: arq.endsWith('.css') ? 'text/css' : 'text/javascript', headers: { 'access-control-allow-origin': '*' }, body: corpo });
    });
    await contexto.route('https://tile.openstreetmap.org/**', (r) => r.fulfill({ status: 200, contentType: 'image/png', body: PNG_VAZIO }));
    // Fotos do Google: /quebrada responde 404 (testa o boneco vazio no lugar).
    await contexto.route('https://lh3.googleusercontent.com/**', (r) =>
      r.request().url().includes('/quebrada') ? r.fulfill({ status: 404, body: '' }) : r.fulfill({ status: 200, contentType: 'image/png', body: PNG_VAZIO }));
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
    return { pagina, contexto, erros, leaflet };
  }

  return {
    abrir,
    base,
    definirApi: (api) => (estado.api = api),
    definirPushTeste: (r) => (estado.pushTeste = r),
    pedidosPushTeste: () => estado.pedidosPushTeste,
    definirApagarConta: (r) => (estado.apagarConta = r),
    pedidosApagarConta: () => estado.pedidosApagarConta,
    pedidosApi: () => estado.pedidosApi,
    fechar: async () => {
      await navegador.close();
      servidor.close();
    },
  };
}
