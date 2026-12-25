import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { respostaApi, amostraDesligamentos, AGORA } from './apoio/amostras.mjs';
import { prepararNavegador } from './apoio/navegador.mjs';

// Testes da tela no Chrome de verdade (Playwright), com a API simulada e o relógio parado em 15/12/2026 11:30.
// Sem Chrome ou playwright, são pulados com aviso.
let nav;
const pular = { skip: false };
let api;

before(async () => {
  nav = await prepararNavegador();
  if (nav.motivo) pular.skip = nav.motivo;
});
after(async () => nav?.fechar?.());

const abrir = (o) => {
  nav.definirApi(api);
  return nav.abrir(o);
};
const base = () => nav.base;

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
  const { pagina: outra, contexto: c2 } = await abrir({ caminho: '/?q=sarandi&f=agua' });
  await outra.locator('article').first().waitFor();
  assert.equal(await outra.inputValue('#busca'), 'sarandi');
  assert.equal(await outra.locator('article').count(), 1);
  assert.equal(await outra.locator('[data-filtro="agua"]').getAttribute('aria-pressed'), 'true');
  await c2.close();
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
  assert.equal(await b.pagina.locator('[data-vazio]').textContent(), 'Nenhum desligamento de luz previsto.Faltas de luz agora: mapa da CEEE ↗');
  assert.equal(await b.pagina.locator('[data-vazio] a[data-mapa-ceee]').getAttribute('href'), 'https://ceee.equatorialenergia.com.br/monitoramento-de-interrupcoes/');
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
  assert.match(await ceee.textContent(), /não publica dados de luz que o app consiga ler \(o mais recente é de 03\/12\)/);
  assert.deepEqual(await ceee.locator('a[data-link-ceee]').evaluateAll((as) => as.map((a) => [a.textContent, a.href, a.target, a.rel])), [
    ['Desligamentos programados ↗', 'https://ceee.equatorialenergia.com.br/desligamento-programado/', '_blank', 'noopener'],
    ['Mapa de faltas de luz ↗', 'https://ceee.equatorialenergia.com.br/monitoramento-de-interrupcoes/', '_blank', 'noopener'],
  ]);
  assert.equal(await dmae.locator('a[data-link-ceee]').count(), 0);
  await contexto.close();
});

test('erro da API: mostra o motivo real e "Tentar de novo" funciona', pular, async () => {
  api = { status: 503, corpo: { ok: false, erro: 'SEM_DADOS_AINDA: a primeira coleta ainda não terminou' } };
  const { pagina, contexto } = await abrir();
  await pagina.locator('[data-erro]').waitFor();
  assert.match(await pagina.locator('[data-erro]').textContent(), /\(erro 503: SEM_DADOS_AINDA: a primeira coleta ainda não terminou\)/);

  nav.definirApi({ status: 200, corpo: respostaApi() });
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
  const antes = nav.pedidosApi();
  await pagina.click('#atualizar');
  await pagina.waitForFunction(() => !document.getElementById('atualizar').disabled);
  assert.equal(nav.pedidosApi(), antes + 1);
  await contexto.close();
});
