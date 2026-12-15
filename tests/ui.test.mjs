// Testes da tela no Chrome de verdade (Playwright), com a API simulada e o relógio parado em 15/12/2026 11:30.
// Precisa do Chrome do sistema e do pacote playwright (local ou global). Sem eles, os testes são pulados com aviso.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { AGORA, respostaApi, amostraDesligamentos } from './apoio/amostras.mjs';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CHROME = ['/usr/bin/google-chrome', '/usr/bin/google-chrome-stable'].find(existsSync);

async function carregarPlaywright() {
  try {
    return await import('playwright');
  } catch {
    const global = '/opt/npm-tools/node_modules/playwright/index.mjs';
    return existsSync(global) ? import(global) : null;
  }
}

let pw, navegador, servidor, base;
let api = { status: 200, corpo: respostaApi() }; // o que /api/desligamentos devolve
let pedidosApi = 0;

const pular = { skip: false };

before(async () => {
  pw = await carregarPlaywright();
  if (!pw || !CHROME) {
    pular.skip = 'sem Chrome ou playwright neste ambiente';
    return;
  }
  servidor = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x');
    if (url.pathname === '/api/desligamentos') {
      pedidosApi++;
      res.writeHead(api.status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(api.corpo));
      return;
    }
    const arquivo = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
    if (!/^(index\.html|web\/[\w-]+\.js)$/.test(arquivo)) {
      res.writeHead(404).end();
      return;
    }
    res.writeHead(200, { 'Content-Type': arquivo.endsWith('.js') ? 'text/javascript' : 'text/html; charset=utf-8' });
    res.end(await readFile(path.join(RAIZ, arquivo)));
  });
  await new Promise((r) => servidor.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${servidor.address().port}`;
  navegador = await pw.chromium.launch({ executablePath: CHROME, headless: true });
});

after(async () => {
  await navegador?.close();
  servidor?.close();
});

async function abrir({ largura = 1024, altura = 900, caminho = '/' } = {}) {
  const contexto = await navegador.newContext({ viewport: { width: largura, height: altura }, locale: 'pt-BR', timezoneId: 'America/Sao_Paulo' });
  const pagina = await contexto.newPage();
  // Sem internet nos testes: o CSS do Tailwind (CDN) vira um script vazio.
  await pagina.route('https://cdn.jsdelivr.net/**', (r) => r.fulfill({ status: 200, contentType: 'text/javascript', body: '' }));
  const erros = [];
  pagina.on('pageerror', (e) => erros.push(e.message));
  await pagina.clock.setFixedTime(AGORA);
  await pagina.goto(base + caminho);
  return { pagina, contexto, erros };
}

test('lista: grupos Agora / Hoje / Amanhã / quinta, cartões e situação das fontes', pular, async () => {
  api = { status: 200, corpo: respostaApi() };
  const { pagina, contexto, erros } = await abrir();
  await pagina.locator('[data-grupo]').first().waitFor();

  const titulos = await pagina.locator('[data-grupo] > h2').evaluateAll((hs) => hs.map((h) => h.textContent));
  assert.deepEqual(titulos, ['Agora', 'Hoje · ter, 15/12', 'Amanhã · qua, 16/12', 'qui, 17/12']);

  const agora = pagina.locator('[data-grupo="agora"] article');
  assert.equal(await agora.count(), 1);
  assert.equal(await agora.locator('[data-titulo]').textContent(), 'São João');
  assert.match(await agora.textContent(), /Agora.*Emergência.*Previsão vencida/s);
  assert.equal(await agora.locator('[data-horario]').textContent(), 'Início não informado · volta prevista 9h30');

  const luz = pagina.locator('article[data-servico="luz"]');
  assert.equal(await luz.locator('[data-titulo]').textContent(), 'Av. Protasio Alves e mais 1 rua');
  assert.equal(await luz.locator('[data-horario]').textContent(), '9h – 13h');

  assert.equal(await pagina.locator('#atualizado').textContent(), 'Atualizado às 11h19');
  assert.deepEqual(await pagina.locator('#fontes [data-nivel]').evaluateAll((d) => d.map((x) => x.dataset.nivel)), ['ok', 'ok']);
  assert.deepEqual(erros, []);
  await contexto.close();
});

test('detalhe: abre e fecha, mostra bairros, previsão vencida e link oficial', pular, async () => {
  api = { status: 200, corpo: respostaApi() };
  const { pagina, contexto } = await abrir();
  const sj = pagina.locator('[data-grupo="agora"] article');
  const botao = sj.locator('button[aria-expanded]');
  assert.equal(await botao.getAttribute('aria-expanded'), 'false');
  await botao.click();
  const aberto = pagina.locator('[data-grupo="agora"] article');
  assert.equal(await aberto.locator('button[aria-expanded]').getAttribute('aria-expanded'), 'true');
  const det = await aberto.locator('[id^="det-"]').innerText();
  assert.match(det, /Previsão era 9h30\. Ainda consta em execução\./);
  assert.match(det, /São João/);
  assert.match(det, /Anchieta/);
  assert.match(det, /Av\. Severo Dullius, 521/);
  assert.equal(await aberto.locator('a').getAttribute('href'), 'https://prefeitura.poa.br/dmae/interrupcoes-no-abastecimento-de-agua');

  // Luz: lista de endereços em ordem.
  await pagina.locator('article[data-servico="luz"] button[aria-expanded]').click();
  const enderecos = await pagina.locator('article[data-servico="luz"] li').allTextContents();
  assert.deepEqual(enderecos, ['Av. Protasio Alves, 100', 'Av. Protasio Alves, 120', 'Rua Dra. Lenita Perondi Luz, 132']);

  await pagina.locator('[data-grupo="agora"] article button[aria-expanded]').click();
  assert.equal(await pagina.locator('[data-grupo="agora"] article [id^="det-"]').isHidden(), true);
  await contexto.close();
});

test('busca: bairro afetado, rua com número, nada encontrado, e fica na URL', pular, async () => {
  api = { status: 200, corpo: respostaApi() };
  const { pagina, contexto } = await abrir();
  await pagina.locator('[data-grupo]').first().waitFor();

  await pagina.fill('#busca', 'petrópolis');
  await pagina.waitForFunction(() => document.querySelectorAll('article').length === 1);
  assert.equal(await pagina.locator('article [data-titulo]').textContent(), 'Moinhos de Vento');
  assert.match(pagina.url(), /\?q=petr%C3%B3polis$/);
  // O campo de busca não perde o foco ao redesenhar.
  assert.equal(await pagina.evaluate(() => document.activeElement?.id), 'busca');

  await pagina.fill('#busca', 'avenida protasio 120');
  await pagina.waitForFunction(() => document.querySelector('article')?.dataset.servico === 'luz' && document.querySelectorAll('article').length === 1);
  assert.match(await pagina.locator('article').textContent(), /Inclui: Av\. Protasio Alves, 120/);
  assert.equal(await pagina.locator('#dica-luz').isVisible(), true);

  await pagina.fill('#busca', 'zzz');
  await pagina.locator('[data-vazio]').waitFor();
  assert.equal(await pagina.locator('[data-vazio]').textContent(), 'Nada encontrado para “zzz”.');

  // Abrir com ?q= já filtra.
  const outra = await contexto.newPage();
  await outra.route('https://cdn.jsdelivr.net/**', (r) => r.fulfill({ status: 200, contentType: 'text/javascript', body: '' }));
  await outra.clock.setFixedTime(AGORA);
  await outra.goto(base + '/?q=sarandi&f=agua');
  await outra.locator('article').first().waitFor();
  assert.equal(await outra.inputValue('#busca'), 'sarandi');
  assert.equal(await outra.locator('article').count(), 1);
  assert.equal(await outra.locator('[data-filtro="agua"]').getAttribute('aria-pressed'), 'true');
  await contexto.close();
});

test('filtros: Luz mostra só luz; Água só água; mensagem própria quando vazio', pular, async () => {
  api = { status: 200, corpo: respostaApi() };
  const { pagina, contexto } = await abrir();
  await pagina.locator('[data-grupo]').first().waitFor();
  await pagina.click('[data-filtro="luz"]');
  assert.deepEqual(await pagina.locator('article').evaluateAll((a) => a.map((x) => x.dataset.servico)), ['luz']);
  assert.equal(await pagina.locator('[data-filtro="luz"]').getAttribute('aria-pressed'), 'true');
  await pagina.click('[data-filtro="agua"]');
  assert.deepEqual(await pagina.locator('article').evaluateAll((a) => a.map((x) => x.dataset.servico)), ['agua', 'agua', 'agua']);
  await contexto.close();

  api = { status: 200, corpo: respostaApi({ desligamentos: amostraDesligamentos().filter((e) => e.servico === 'agua') }) };
  const b = await abrir({ caminho: '/?f=luz' });
  await b.pagina.locator('[data-vazio]').waitFor();
  assert.equal(await b.pagina.locator('[data-vazio]').textContent(), 'Nenhum desligamento de luz previsto.');
  await b.contexto.close();
});

test('fontes: CEEE parada no tempo vira aviso; DMAE com erro mostra o motivo', pular, async () => {
  const lido = '2026-12-15T14:19:00Z';
  api = {
    status: 200,
    corpo: respostaApi({
      desligamentos: amostraDesligamentos().filter((e) => e.servico === 'agua'),
      fontes: {
        dmae: { ok: false, erro: 'HTTP_502: o site respondeu 502 Bad Gateway', lidoEm: lido, dadosDe: '2026-12-15T13:49:00Z', desligamentos: 3 },
        ceee: { ok: true, erro: null, lidoEm: lido, dadosDe: lido, desligamentos: 0, itensNaFonte: 1764, ultimaDataNaFonte: '2026-12-03' },
      },
    }),
  };
  const { pagina, contexto } = await abrir();
  await pagina.locator('#fontes [data-fonte]').first().waitFor();
  const dmae = pagina.locator('#fontes [data-fonte="dmae"]');
  const ceee = pagina.locator('#fontes [data-fonte="ceee"]');
  assert.equal(await dmae.getAttribute('data-nivel'), 'erro');
  assert.match(await dmae.textContent(), /HTTP_502: o site respondeu 502 Bad Gateway.*Mostrando dados de 10h49/);
  assert.equal(await ceee.getAttribute('data-nivel'), 'aviso');
  assert.match(await ceee.textContent(), /não publica desligamentos novos desde 03\/12/);
  await contexto.close();
});

test('erro da API: mostra o motivo real e "Tentar de novo" funciona', pular, async () => {
  api = { status: 503, corpo: { ok: false, erro: 'SEM_DADOS_AINDA: a primeira coleta ainda não terminou' } };
  const { pagina, contexto } = await abrir();
  await pagina.locator('[data-erro]').waitFor();
  assert.match(await pagina.locator('[data-erro]').textContent(), /\(erro 503: SEM_DADOS_AINDA: a primeira coleta ainda não terminou\)/);

  api = { status: 200, corpo: respostaApi() };
  await pagina.getByRole('button', { name: 'Tentar de novo' }).click();
  await pagina.locator('article').first().waitFor();
  assert.equal(await pagina.locator('[data-erro]').count(), 0);
  assert.equal(await pagina.locator('article').count(), 4);
  await contexto.close();
});

test('segurança: texto das fontes nunca vira HTML', pular, async () => {
  const [ev] = amostraDesligamentos();
  const malicioso = {
    ...ev,
    bairroNome: '<img src=x onerror="window.__pwned=1">',
    regioesTexto: '<script>window.__pwned=2</script>',
    bairrosAfetados: [{ chave: 'X', nome: '<b>negrito</b>', parcial: false }],
  };
  api = {
    status: 200,
    corpo: respostaApi({
      desligamentos: [malicioso],
      fontes: {
        dmae: { ok: false, erro: '<img src=y onerror="window.__pwned=3">', lidoEm: '2026-12-15T14:19:00Z', dadosDe: null },
        ceee: { ok: true, desligamentos: 0, ultimaDataNaFonte: '2026-12-15' },
      },
    }),
  };
  const { pagina, contexto } = await abrir();
  await pagina.locator('article').first().waitFor();
  await pagina.locator('article button[aria-expanded]').click();
  assert.equal(await pagina.locator('article [data-titulo]').textContent(), '<img src=x onerror="window.__pwned=1">');
  assert.equal(await pagina.locator('article img, article script, article b, #fontes img').count(), 0);
  assert.equal(await pagina.evaluate(() => window.__pwned ?? null), null);
  await contexto.close();
});

test('celular (375 px): nada passa da largura da tela', pular, async () => {
  api = { status: 200, corpo: respostaApi() };
  const { pagina, contexto } = await abrir({ largura: 375, altura: 812 });
  await pagina.locator('article').first().waitFor();
  for (const b of await pagina.locator('article button[aria-expanded]').all()) await b.click();
  const largura = await pagina.evaluate(() => document.documentElement.scrollWidth);
  assert.ok(largura <= 375, `a página tem ${largura}px de largura`);
  await contexto.close();
});

test('atualizar: botão busca de novo na API', pular, async () => {
  api = { status: 200, corpo: respostaApi() };
  const { pagina, contexto } = await abrir();
  await pagina.locator('article').first().waitFor();
  const antes = pedidosApi;
  await pagina.click('#atualizar');
  await pagina.waitForFunction(() => !document.getElementById('atualizar').disabled);
  assert.equal(pedidosApi, antes + 1);
  await contexto.close();
});
