// Luz sem dados em dia (a CEEE não publica nada que o app consiga ler): o app manda para o site da CEEE
// e diz que os avisos de luz estão parados. Com dados em dia, nada disso aparece.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { respostaApi, amostraDesligamentos } from './apoio/amostras.mjs';
import {prepararNavegador, abrirPerfil } from './apoio/navegador.mjs';

let nav;
const pular = { skip: false };
before(async () => {
  nav = await prepararNavegador();
  if (nav.motivo) pular.skip = nav.motivo;
});
after(async () => nav?.fechar?.());

const lido = '2026-12-15T14:19:49.375Z';
const SEM_LUZ = respostaApi({
  desligamentos: amostraDesligamentos().filter((e) => e.servico === 'agua'),
  fontes: {
    dmae: { ok: true, erro: null, lidoEm: lido, dadosDe: lido, desligamentos: 3, itensNaFonte: 3, ultimaDataNaFonte: '2026-12-17' },
    ceee: { ok: true, erro: null, lidoEm: lido, dadosDe: lido, desligamentos: 0, itensNaFonte: 1764, ultimaDataNaFonte: '2026-12-03' },
  },
});
const KAUE = { email: 'kaue@exemplo.com', displayName: 'Kaue' };
const UID = 'uid_kaue_exemplo_com';
const t = Date.now();
const CASA = { [`users/${UID}/lugares/a1`]: { apelido: 'Casa', rua: 'Av Protasio Alves', numero: 100, bairroChave: 'ANCHIETA', luz: true, agua: true, criadoEm: t, atualizadoEm: t } };
const PROGRAMADOS = 'https://ceee.equatorialenergia.com.br/desligamento-programado/';

const abrir = (corpo, o = {}) => {
  nav.definirApi({ status: 200, corpo });
  return nav.abrir(o);
};
const links = (l) => l.locator('a[data-link-ceee]').evaluateAll((as) => as.map((a) => a.href));

test('luz sem dados: filtro Luz e busca sem resultado levam ao site da CEEE; a dica da rua some', pular, async () => {
  const { pagina: p, contexto, erros } = await abrir(SEM_LUZ, { largura: 390, altura: 844 });
  await p.locator('#fontes [data-fonte="ceee"] a[data-link-ceee]').first().waitFor();

  await p.click('[data-filtro="luz"]');
  const vazio = p.locator('[data-vazio]');
  await vazio.waitFor();
  assert.match(await vazio.textContent(), /A CEEE não publica dados de luz que o app consiga ler\..*Veja os desligamentos de luz direto no site da CEEE:/s);
  assert.equal((await links(vazio)).length, 2);

  await p.click('[data-filtro="tudo"]');
  await p.fill('#busca', 'rua que nao existe');
  await p.locator('[data-vazio]', { hasText: 'Nada encontrado' }).waitFor();
  assert.match(await p.locator('[data-vazio]').textContent(), /Nada encontrado para “rua que nao existe”\..*A luz não aparece aqui agora/s);
  assert.equal(await p.locator('#dica-luz').isHidden(), true);

  // Só água: some o aviso da luz.
  await p.click('[data-filtro="agua"]');
  await p.locator('[data-vazio]', { hasText: 'Nada encontrado' }).waitFor();
  assert.equal(await p.locator('[data-vazio] a[data-link-ceee]').count(), 0);
  assert.deepEqual(erros, []);
  await contexto.close();
});

test('luz sem dados: no lugar, a linha da luz é um link para a CEEE; avisos dizem que só chega água', pular, async () => {
  const { pagina: p, contexto, erros } = await abrir(SEM_LUZ, {
    config: 'teste', usuarioInicial: KAUE, docs: CASA, push: { permissao: 'default', responder: 'granted' },
  });
  const luz = p.locator('a[data-situacao="luz"]');
  await luz.waitFor();
  assert.equal(await luz.textContent(), 'Luz: sem dados em dia da CEEE · confira no site');
  assert.equal(await luz.getAttribute('href'), PROGRAMADOS);
  assert.equal(await luz.getAttribute('target'), '_blank');
  assert.equal(await luz.getAttribute('data-estado'), 'sem-dados');
  // A água continua normal (São João / Anchieta: sem água agora na amostra).
  assert.match(await p.locator('[data-situacao="agua"]').textContent(), /Sem água agora/);

  await abrirPerfil(p);
  await p.locator('[data-avisos="desligado"]').waitFor();
  assert.equal(await p.locator('[data-avisos-so-agua]').textContent(),
    'Por enquanto, só chegam avisos de água: a CEEE não publica dados de luz que o app consiga ler.');
  assert.deepEqual(erros, []);
  await contexto.close();
});

test('luz com dados em dia: nenhum link nem aviso de "só água"; a dica da rua aparece na busca', pular, async () => {
  const { pagina: p, contexto, erros } = await abrir(respostaApi(), {
    config: 'teste', usuarioInicial: KAUE, docs: CASA, push: { permissao: 'default', responder: 'granted' },
  });
  await p.locator('[data-situacao="luz"]').waitFor();
  await abrirPerfil(p);
  await p.locator('[data-avisos="desligado"]').waitFor();
  assert.equal(await p.locator('a[data-link-ceee]').count(), 0);
  assert.equal(await p.locator('a[data-situacao="luz"]').count(), 0);
  assert.equal(await p.locator('[data-avisos-so-agua]').count(), 0);
  await p.keyboard.press('Escape');
  await p.fill('#busca', 'protasio');
  await p.locator('#dica-luz').waitFor();
  assert.equal(await p.locator('#dica-luz').isVisible(), true);
  assert.deepEqual(erros, []);
  await contexto.close();
});
