// Topo mais limpo (sem subtítulo; fontes no fim da página, no topo só se houver problema) e links para o mapa
// de faltas de luz da CEEE (no mapa da água, em Seus lugares e no filtro Luz).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { respostaApi, amostraDesligamentos } from './apoio/amostras.mjs';
import { prepararNavegador } from './apoio/navegador.mjs';

let nav;
const pular = { skip: false };
before(async () => {
  nav = await prepararNavegador();
  if (nav.motivo) pular.skip = nav.motivo;
});
after(async () => nav?.fechar?.());

const MAPA_CEEE = 'https://ceee.equatorialenergia.com.br/monitoramento-de-interrupcoes/';
const KAUE = { email: 'kaue@exemplo.com', displayName: 'Kaue' };
const t = Date.now();
const CASA = { 'users/uid_kaue_exemplo_com/lugares/a1': { apelido: 'Casa', rua: 'Av Protasio Alves', numero: 100, bairroChave: 'ANCHIETA', luz: true, agua: true, criadoEm: t, atualizadoEm: t } };
const lido = '2026-12-15T14:19:49.375Z';
const CEEE_PARADA = respostaApi({
  desligamentos: amostraDesligamentos().filter((e) => e.servico === 'agua'),
  fontes: {
    dmae: { ok: true, erro: null, lidoEm: lido, dadosDe: lido, desligamentos: 3, itensNaFonte: 3, ultimaDataNaFonte: '2026-12-17' },
    ceee: { ok: true, erro: null, lidoEm: lido, dadosDe: lido, desligamentos: 0, itensNaFonte: 1764, ultimaDataNaFonte: '2026-12-03' },
  },
});

const abrir = (corpo, o = {}) => {
  nav.definirApi({ status: 200, corpo });
  return nav.abrir(o);
};
const depoisDe = (p, a, b) => p.evaluate(([a, b]) => Boolean(document.querySelector(a).compareDocumentPosition(document.querySelector(b)) & Node.DOCUMENT_POSITION_PRECEDING), [a, b]);

test('topo: sem subtítulo; com as fontes em dia, nada no topo e a situação completa no fim da página', pular, async () => {
  const { pagina: p, contexto, erros } = await abrir(respostaApi(), { config: 'teste', usuarioInicial: KAUE, docs: CASA, largura: 390, altura: 844 });
  await p.locator('#fontes [data-fonte]').first().waitFor();
  assert.doesNotMatch(await p.locator('header').innerText(), /num só lugar/);
  assert.equal(await p.locator('#fontes-alerta > *').count(), 0);
  assert.deepEqual(await p.locator('#fontes [data-nivel]').evaluateAll((d) => d.map((x) => x.dataset.nivel)), ['ok', 'ok']);
  assert.equal(await p.locator('#fontes-titulo').textContent(), 'Fontes');
  assert.equal(await depoisDe(p, '#fontes-caixa', '#lista'), true);
  assert.equal(await depoisDe(p, '#fontes-caixa', '#mapa'), true);

  // Seus lugares: uma linha com o mapa da CEEE embaixo dos cartões.
  const link = p.locator('#meus-lugares a[data-mapa-ceee]');
  await link.waitFor();
  assert.equal(await link.getAttribute('href'), MAPA_CEEE);
  assert.equal(await link.getAttribute('target'), '_blank');
  assert.match(await p.locator('#meus-lugares').innerText(), /Faltou luz agora\? .*Veja as faltas e a previsão de volta no mapa da CEEE/s);
  assert.deepEqual(erros, []);
  await contexto.close();
});

test('topo: fonte com problema aparece no topo também (só ela), com os links da CEEE', pular, async () => {
  const { pagina: p, contexto, erros } = await abrir(CEEE_PARADA);
  const alerta = p.locator('#fontes-alerta [data-fonte="ceee"]');
  await alerta.waitFor();
  assert.equal(await alerta.getAttribute('data-nivel'), 'aviso');
  assert.equal(await p.locator('#fontes-alerta [data-fonte]').count(), 1);
  assert.equal(await alerta.locator('a[data-link-ceee]').count(), 2);
  assert.equal(await p.locator('#fontes [data-fonte]').count(), 2);
  assert.deepEqual(erros, []);
  await contexto.close();
});

test('mapa da água e filtro Luz: link para as faltas de luz no mapa da CEEE', pular, async () => {
  const { pagina: p, contexto, erros } = await abrir(respostaApi());
  await p.locator('article').first().waitFor();

  await p.click('[data-filtro="luz"]');
  const dica = p.locator('#lista [data-dica-faltas]');
  await dica.waitFor();
  assert.match(await dica.innerText(), /Aqui estão os desligamentos programados\. Faltas de luz agora:/);
  assert.equal(await dica.locator('a[data-mapa-ceee]').getAttribute('href'), MAPA_CEEE);
  await p.click('[data-filtro="agua"]');
  await p.locator('article[data-servico="agua"]').first().waitFor();
  assert.equal(await p.locator('[data-dica-faltas]').count(), 0);

  await p.click('[data-vista="mapa"]');
  const cartao = p.locator('[data-luz-no-mapa]');
  await cartao.waitFor();
  assert.match(await cartao.innerText(), /Faltas de luz agora:.*Este mapa aqui mostra só a água/s);
  assert.equal(await cartao.locator('a[data-mapa-ceee]').getAttribute('href'), MAPA_CEEE);
  assert.equal(await cartao.locator('a[data-mapa-ceee]').getAttribute('rel'), 'noopener');
  assert.deepEqual(erros, []);
  await contexto.close();
});
