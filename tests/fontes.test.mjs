// Testes do passo 1. Rodar: npm test  (ou: node --test tests/)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {
  baixar, lerCeee, lerDmae, lerAgencia, corpoAgencia, limparTexto, descobrirCharset,
  pareceBloqueio, paraIso, frescor, hojeEmPoa,
} from '../lib/fontes.js';

// ---------- Amostras com a mesma estrutura das páginas reais (vistas em 14/12/2026) ----------

const CEEE_HTML = `
<select id="eqt-municipio-select-1"><option value="">-- Escolha --</option><option value="ALVORADA">ALVORADA</option></select>
<div class="eqt-tabela-municipio" data-municipio="ALVORADA" style="display:none">
  <table><thead><tr><th>Data</th><th>Logradouro</th><th>Bairro</th><th>Início</th><th>Fim</th><th>Situação</th></tr></thead>
  <tbody><tr><td>15/12/2026</td><td>R. X, 1</td><td>CENTRO</td><td>15/12/2026 09:00</td><td>15/12/2026 12:00</td><td>Previsto</td></tr></tbody></table>
</div>
<div class="eqt-tabela-municipio" data-municipio="PORTO ALEGRE" style="display:none">
  <table><thead><tr><th>Data</th><th>Logradouro</th><th>Bairro</th><th>Início</th><th>Fim</th><th>Situação</th></tr></thead>
  <tbody>
    <tr><td>14/12/2026</td><td>R. DRA.LENITA PERONDI LUZ, 132</td><td>PONTA GROSSA</td><td>14/12/2026<br><strong>11:50</strong></td><td>14/12/2026 17:10</td><td>Previsto</td></tr>
    <tr><td>16/12/2026</td><td>AV&nbsp;BENTO GON&Ccedil;ALVES, 10</td><td>PARTENON</td><td>16/12/2026 09:00</td><td>16/12/2026 13:00</td><td>Reprogramado (a definir)</td></tr>
  </tbody></table>
</div>
<div class="eqt-tabela-municipio" data-municipio="RIO GRANDE" style="display:none">
  <table><tbody><tr><td>17/12/2026</td><td>R. Y, 2</td><td>CENTRO</td><td>17/12/2026 08:00</td><td>17/12/2026 10:00</td><td>Previsto</td></tr></tbody></table>
</div>`;

const DMAE_HTML = `
<input id="buscaBairro">
<div class="card-parada">  <div>      <h3 class="card-titulo">Bairro: MOINHOS VENTO</h3>
  <div class="card-previsoes"><div><div class="previsao-label">Previsão Início</div><div class="previsao-valor">17/12/26 às 06:00</div></div>
  <div><div class="previsao-label">Previsão de Normalização</div><div class="previsao-valor">17/12/26 às 08:00</div></div></div>
  <div class="card-detalhe"><strong>Tipo de parada:</strong> Manutenção Programada (PREV.DVM)</div>
  <div class="card-detalhe"><strong>Situação Atual:</strong> AUTORIZADA</div>
  <div class="card-detalhe"><strong>Local do Serviço:</strong> R FERNANDO GOMES, 183</div>  </div>
  <div class="bairros-afetados" style="margin-top: 15px;"><strong>Regiões Afetadas:</strong> <br><span class="coluna-bairro" style="font-size: 0.9em;">AUXILIADORA, BOM FIM, INDEPENDêNCIA, JARDIM BOTâNICO (PARTE)</span>  </div></div>
<div class='card-parada destaque'><h3 class='card-titulo'>Bairro: SARANDI</h3>
  <div class='previsao-valor'>14/12/26 às 00:00</div><div class='previsao-valor'>14/12/26 às 06:40</div>
  <div class="card-detalhe"><strong>Tipo de parada:</strong> Manutenção Emergencial (FTA)</div>
  <div class="card-detalhe"><strong>Situação Atual:</strong> EXECUÇÃO</div>
  <div class="card-detalhe"><strong>Local do Serviço:</strong> AV BALTAZAR DE OLIVEIRA GARCIA, 534</div>
  <span class='coluna-bairro'>JD.ITU-SABARÃ¡; PQ.DO ARVOREDO</span></div>
<div id="btnProximo">Próximo »</div>`;

// ---------- Texto ----------

test('limparTexto tira tags, troca <br> e decodifica entidades', () => {
  assert.equal(limparTexto('14/12/2026<br><strong>11:50</strong>'), '14/12/2026 11:50');
  assert.equal(limparTexto('AV&nbsp;BENTO GON&Ccedil;ALVES &amp; Cia &#233; &#x41;'), 'AV BENTO GONÇALVES & Cia é A');
  assert.equal(limparTexto(null), '');
});

// ---------- CEEE ----------

test('CEEE: pega só as linhas de Porto Alegre', () => {
  const r = lerCeee(CEEE_HTML);
  assert.equal(r.achouMunicipio, true);
  assert.equal(r.municipios, 3);
  assert.equal(r.linhas.length, 2);
  assert.deepEqual(r.linhas[0], {
    data: '14/12/2026',
    logradouro: 'R. DRA.LENITA PERONDI LUZ, 132',
    bairro: 'PONTA GROSSA',
    inicio: '14/12/2026 11:50',
    fim: '14/12/2026 17:10',
    situacao: 'Previsto',
  });
  assert.equal(r.linhas[1].logradouro, 'AV BENTO GONÇALVES, 10');
  assert.equal(r.linhas[1].situacao, 'Reprogramado (a definir)');
});

test('CEEE: Porto Alegre por último na página também funciona', () => {
  const html = CEEE_HTML.replace(/<div class="eqt-tabela-municipio" data-municipio="RIO GRANDE"[\s\S]*$/, '');
  assert.equal(lerCeee(html).linhas.length, 2);
});

test('CEEE: sem a tabela de Porto Alegre, avisa', () => {
  const r = lerCeee('<html><body>nada</body></html>');
  assert.equal(r.achouMunicipio, false);
  assert.equal(r.linhas.length, 0);
});

// ---------- DMAE ----------

test('DMAE: lê todos os cartões e os campos', () => {
  const p = lerDmae(DMAE_HTML);
  assert.equal(p.length, 2);
  assert.deepEqual(p[0], {
    bairro: 'MOINHOS VENTO',
    inicio: '17/12/26 às 06:00',
    fim: '17/12/26 às 08:00',
    tipo: 'Manutenção Programada (PREV.DVM)',
    situacao: 'AUTORIZADA',
    local: 'R FERNANDO GOMES, 183',
    regioes: 'AUXILIADORA, BOM FIM, INDEPENDêNCIA, JARDIM BOTâNICO (PARTE)',
  });
  assert.equal(p[1].bairro, 'SARANDI');
  assert.equal(p[1].tipo, 'Manutenção Emergencial (FTA)');
  assert.equal(p[1].situacao, 'EXECUÇÃO');
  assert.equal(p[1].fim, '14/12/26 às 06:40');
});

test('DMAE: página sem paradas dá lista vazia', () => {
  assert.deepEqual(lerDmae('<div>Nenhuma parada</div>'), []);
});

// ---------- Charset e bloqueio ----------

test('descobrirCharset usa o cabeçalho, depois a meta, depois utf-8', () => {
  const vazio = new Uint8Array();
  assert.equal(descobrirCharset('text/html; charset=ISO-8859-1', vazio), 'iso-8859-1');
  assert.equal(descobrirCharset('text/html', new TextEncoder().encode('<meta charset="windows-1252">')), 'windows-1252');
  assert.equal(descobrirCharset(null, vazio), 'utf-8');
});

test('pareceBloqueio: status 403 ou tela de desafio; reCAPTCHA comum não conta', () => {
  assert.equal(pareceBloqueio({ http: 403, texto: '' }), true);
  assert.equal(pareceBloqueio({ http: 200, texto: '<div id="cf-challenge-running">' }), true);
  assert.equal(pareceBloqueio({ http: 200, texto: '<script src="https://www.google.com/recaptcha/enterprise.js">' }), false);
});

test('pareceBloqueio: reconhece a tela da Imperva que a CEEE devolve (status 200)', () => {
  const imperva =
    '<!DOCTYPE html><html><head><noscript><title>Pardon Our Interruption</title></noscript>' +
    '<script>window.reeseSkipExpirationCheck = true;</script></head><body>' +
    '<div style="background:url(/_Incapsula_Resource?NWFURVBO=images/error_pages/bg.png)"></div></body></html>';
  assert.equal(pareceBloqueio({ http: 200, texto: imperva }), true);
  assert.equal(lerCeee(imperva).achouMunicipio, false);
});

// ---------- Agência Virtual ----------

test('corpoAgencia monta o pedido igual ao do site', () => {
  const c = JSON.parse(corpoAgencia('RS', 'Porto alegre'));
  assert.equal(c.viewName, 'MainFlow.Home');
  assert.equal(c.screenData.variables.Estado, 'RS');
  assert.equal(c.screenData.variables.Municipio, 'Porto alegre');
  assert.ok(c.versionInfo.moduleVersion && c.versionInfo.apiVersion);
});

test('lerAgencia: lê a lista e marca versão nova', () => {
  const resp = JSON.stringify({
    versionInfo: { hasModuleVersionChanged: false, hasApiVersionChanged: true },
    data: { Response: { List: [
      { DESCRICAO: ' ', INICIO_PREVISTO: '2026-12-02 13:20:00', TERMINO_PREVISTO: '2026-12-02 16:50:00', ENDERECO: 'AV FREDERICO DIHL, 307', BAIRRO: 'AV2', MUNICIPIO: '' },
    ] } },
  });
  const r = lerAgencia(resp);
  assert.equal(r.versaoMudou, true);
  assert.deepEqual(r.linhas[0], { endereco: 'AV FREDERICO DIHL, 307', bairro: 'AV2', inicio: '2026-12-02 13:20:00', fim: '2026-12-02 16:50:00', descricao: '' });
});

test('lerAgencia: erro do site e resposta estranha viram mensagens claras', () => {
  assert.throws(() => lerAgencia('{"exception":{"name":"ServerException","message":"Invalid API version"}}'), /ServerException: Invalid API version/);
  assert.throws(() => lerAgencia('<html>'), /não é JSON/);
  assert.throws(() => lerAgencia('{"data":{}}'), /data\.Response\.List/);
});

// ---------- Datas ----------

test('paraIso entende os três formatos das fontes', () => {
  assert.equal(paraIso('14/12/2026'), '2026-12-14');
  assert.equal(paraIso('14/12/2026 11:50'), '2026-12-14');
  assert.equal(paraIso('17/12/26 às 06:00'), '2026-12-17');
  assert.equal(paraIso('2026-12-02 13:20:00'), '2026-12-02');
  assert.equal(paraIso('sem data'), null);
});

test('frescor e hojeEmPoa', () => {
  assert.deepEqual(frescor(['2026-12-03', '2026-11-28', null, '2026-12-15'], '2026-12-14'), {
    primeiraData: '2026-11-28',
    ultimaData: '2026-12-15',
    deHojeEmDiante: 1,
  });
  assert.deepEqual(frescor([], '2026-12-14'), { primeiraData: null, ultimaData: null, deHojeEmDiante: 0 });
  // 02:30 UTC de 15/12 ainda é 14/12 em Porto Alegre (UTC-3)
  assert.equal(hojeEmPoa(new Date('2026-12-15T02:30:00Z')), '2026-12-14');
});

test('baixar: POST com corpo e cabeçalhos', async () => {
  let recebido = null;
  const s = await servidor((req, res) => {
    let b = '';
    req.on('data', (c) => (b += c));
    req.on('end', () => {
      recebido = { metodo: req.method, tipo: req.headers['content-type'], corpo: b };
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end('{"data":{"Response":{"List":[]}}}');
    });
  });
  try {
    const r = await baixar(`http://127.0.0.1:${s.address().port}/`, {
      metodo: 'POST', corpo: '{"a":1}', cabecalhos: { 'Content-Type': 'application/json' },
    });
    assert.equal(r.ok, true);
    assert.deepEqual(recebido, { metodo: 'POST', tipo: 'application/json', corpo: '{"a":1}' });
    assert.equal(lerAgencia(r.texto).linhas.length, 0);
  } finally {
    s.close();
  }
});

// ---------- Download (servidor local, sem internet) ----------

function servidor(handler) {
  return new Promise((resolve) => {
    const s = http.createServer(handler).listen(0, '127.0.0.1', () => resolve(s));
  });
}

test('baixar: decodifica ISO-8859-1 pelo cabeçalho', async () => {
  const s = await servidor((req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=ISO-8859-1' });
    res.end(Buffer.from('<p>Situação: EXECUÇÃO</p>', 'latin1'));
  });
  try {
    const r = await baixar(`http://127.0.0.1:${s.address().port}/`);
    assert.equal(r.ok, true);
    assert.equal(r.http, 200);
    assert.equal(r.charset, 'iso-8859-1');
    assert.equal(limparTexto(r.texto), 'Situação: EXECUÇÃO');
  } finally {
    s.close();
  }
});

test('baixar: HTTP 404 vira erro com código e causa', async () => {
  const s = await servidor((req, res) => {
    res.writeHead(404, { 'Content-Type': 'text/html' });
    res.end('nao achei');
  });
  try {
    const r = await baixar(`http://127.0.0.1:${s.address().port}/`);
    assert.equal(r.ok, false);
    assert.equal(r.http, 404);
    assert.match(r.erro, /^HTTP_404: o site respondeu 404/);
  } finally {
    s.close();
  }
});

test('baixar: tempo esgotado vira TEMPO_ESGOTADO', async () => {
  const s = await servidor(() => {}); // nunca responde
  try {
    const r = await baixar(`http://127.0.0.1:${s.address().port}/`, { timeoutMs: 300 });
    assert.equal(r.ok, false);
    assert.match(r.erro, /^TEMPO_ESGOTADO: sem resposta em 0 s/);
  } finally {
    s.closeAllConnections();
    s.close();
  }
});

test('baixar: página grande demais é cortada', async () => {
  const s = await servidor((req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html' });
    res.end('x'.repeat(5000));
  });
  try {
    const r = await baixar(`http://127.0.0.1:${s.address().port}/`, { maxBytes: 1000 });
    assert.equal(r.ok, false);
    assert.match(r.erro, /^PAGINA_GRANDE_DEMAIS/);
  } finally {
    s.close();
  }
});

test('baixar: servidor fora do ar vira erro de conexão', async () => {
  const s = await servidor(() => {});
  const porta = s.address().port;
  s.close();
  await new Promise((r) => s.once('close', r));
  const r = await baixar(`http://127.0.0.1:${porta}/`, { timeoutMs: 2000 });
  assert.equal(r.ok, false);
  assert.match(r.erro, /^ECONNREFUSED/);
});
