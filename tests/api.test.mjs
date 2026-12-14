// Teste de ponta a ponta de api/teste-fontes.js, com os três sites simulados.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import handler from '../api/teste-fontes.js';
import { FONTES } from '../lib/fontes.js';

const IMPERVA = '<html><head><title>Pardon Our Interruption</title></head><body>_Incapsula_Resource</body></html>';
const DMAE = `<div class="card-parada"><h3 class="card-titulo">Bairro: SARANDI</h3>
  <div class="previsao-valor">14/12/26 às 00:00</div><div class="previsao-valor">14/12/26 às 06:40</div>
  <div class="card-detalhe"><strong>Tipo de parada:</strong> Manutenção Emergencial (FTA)</div>
  <div class="card-detalhe"><strong>Situação Atual:</strong> EXECUÇÃO</div>
  <div class="card-detalhe"><strong>Local do Serviço:</strong> AV BALTAZAR DE OLIVEIRA GARCIA, 534</div>
  <span class="coluna-bairro">SARANDI</span></div>`;
const AGENCIA = JSON.stringify({
  versionInfo: {},
  data: { Response: { List: [
    { ENDERECO: 'AV FARRAPOS, 3779', BAIRRO: 'P02', INICIO_PREVISTO: '2026-12-03 12:10:00', TERMINO_PREVISTO: '2026-12-03 17:20:00', DESCRICAO: ' ' },
  ] } },
});

function resposta(corpo, tipo = 'text/html; charset=UTF-8', status = 200) {
  return new Response(corpo, { status, headers: { 'Content-Type': tipo } });
}

function resFalso() {
  const r = { statusCode: null, cabecalhos: {}, corpo: null };
  r.setHeader = (k, v) => (r.cabecalhos[k.toLowerCase()] = v);
  r.status = (c) => ((r.statusCode = c), r);
  r.send = (b) => ((r.corpo = b), r);
  return r;
}

test('teste-fontes: CEEE bloqueada, Agência desatualizada, DMAE ok', async () => {
  const original = globalThis.fetch;
  const pedidos = [];
  globalThis.fetch = async (url, init) => {
    pedidos.push({ url: String(url), metodo: init?.method });
    if (String(url) === FONTES.ceee.url) return resposta(IMPERVA);
    if (String(url) === FONTES.agencia.url) return resposta(AGENCIA, 'application/json');
    if (String(url) === FONTES.dmae.url) return resposta(DMAE);
    throw new Error('url inesperada ' + url);
  };
  try {
    const res = resFalso();
    await handler({}, res);
    assert.equal(res.statusCode, 200);
    assert.match(res.cabecalhos['cache-control'], /s-maxage=300/);
    const j = JSON.parse(res.corpo);

    assert.equal(j.ceee.ok, false);
    assert.match(j.ceee.erro, /^POSSIVEL_BLOQUEIO/);

    assert.equal(j.agencia.ok, true);
    assert.equal(j.agencia.linhas, 1);
    assert.equal(j.agencia.ultimaData, '2026-12-03');
    assert.deepEqual(j.agencia.codigosNoCampoBairro, ['P02']);

    assert.equal(j.dmae.ok, true);
    assert.equal(j.dmae.paradas, 1);
    assert.equal(j.dmae.emergenciais, 1);

    assert.equal(j.resumo.dmae, 'ok');
    assert.match(j.resumo.ceeePaginaAntiga, /^POSSIVEL_BLOQUEIO/);

    const pAgencia = pedidos.find((p) => p.url === FONTES.agencia.url);
    assert.equal(pAgencia.metodo, 'POST');
  } finally {
    globalThis.fetch = original;
  }
});

test('teste-fontes: site fora do ar não derruba a função', async () => {
  const original = globalThis.fetch;
  globalThis.fetch = async () => {
    const e = new TypeError('fetch failed');
    e.cause = { code: 'ENOTFOUND', message: 'getaddrinfo ENOTFOUND exemplo' };
    throw e;
  };
  try {
    const res = resFalso();
    await handler({}, res);
    const j = JSON.parse(res.corpo);
    assert.equal(res.statusCode, 200);
    for (const k of ['ceee', 'agencia', 'dmae']) {
      assert.equal(j[k].ok, false);
      assert.match(j[k].erro, /^ENOTFOUND/);
    }
  } finally {
    globalThis.fetch = original;
  }
});
