import { test } from 'node:test';
import assert from 'node:assert/strict';
import { coletar, desligamentosDaAgencia, desligamentosDoDmae, montarRetrato, aindaVale } from '../lib/coleta.js';
import { FONTES } from '../lib/fontes.js';
import { criarArmazemFalso, criarFetchFalso } from './apoio/armazem-falso.mjs';

// "Agora" dos testes: terça 15/12/2026 11:30 em Porto Alegre.
const AGORA = new Date('2026-12-15T14:30:00Z');
const relogio = (d = AGORA) => () => new Date(d);

// ---------- Amostras ----------

function cartaoDmae({ bairro, inicio, fim, tipo, situacao, local, regioes }) {
  return `<div class="card-parada">  <div>      <h3 class="card-titulo">Bairro: ${bairro}</h3>
    <div class="card-previsoes"><div><div class="previsao-label">Previs&atilde;o In&iacute;cio</div><div class="previsao-valor">${inicio}</div></div>
    <div><div class="previsao-label">Previs&atilde;o de Normaliza&ccedil;&atilde;o</div><div class="previsao-valor">${fim}</div></div></div>
    <div class="card-detalhe"><strong>Tipo de parada:</strong> ${tipo}</div>
    <div class="card-detalhe"><strong>Situa&ccedil;&atilde;o Atual:</strong> ${situacao}</div>
    <div class="card-detalhe"><strong>Local do Servi&ccedil;o:</strong> ${local}</div>  </div>
    <div class="bairros-afetados"><strong>Regi&otilde;es Afetadas:</strong> <br><span class="coluna-bairro">${regioes}</span></div></div>`;
}

const DMAE_HTML = [
  cartaoDmae({ bairro: 'MOINHOS VENTO', inicio: '17/12/26 &agrave;s 06:00', fim: '17/12/26 &agrave;s 08:00', tipo: 'Manuten&ccedil;&atilde;o Programada (PREV.DVM)', situacao: 'AUTORIZADA', local: 'R FERNANDO GOMES, 183', regioes: 'AUXILIADORA, BOM FIM, JARDIM BOTâNICO (PARTE)' }),
  cartaoDmae({ bairro: 'PRAIA DE BELAS', inicio: '-', fim: '15/12/26 &agrave;s 14:20', tipo: 'Manuten&ccedil;&atilde;o Emergencial (FGA)', situacao: 'EXECUÇÃO', local: 'R GEN SERGIO OLIVEIRA, 52', regioes: 'PRAIA DE BELAS' }),
  cartaoDmae({ bairro: 'SARANDI', inicio: '14/12/26 &agrave;s 00:00', fim: '14/12/26 &agrave;s 06:40', tipo: 'Manuten&ccedil;&atilde;o Emergencial (FTA)', situacao: 'EXECUÇÃO', local: 'AV BALTAZAR DE OLIVEIRA GARCIA, 534', regioes: 'JD.ITU-SABARÃ¡; PQ.DO ARVOREDO' }),
  cartaoDmae({ bairro: 'IPANEMA', inicio: '13/12/26 &agrave;s 08:00', fim: '13/12/26 &agrave;s 10:00', tipo: 'Manuten&ccedil;&atilde;o Programada (PREV.DVM)', situacao: 'AUTORIZADA', local: 'R X, 1', regioes: 'IPANEMA' }),
].join('\n');

function agenciaJson(lista, versionInfo = {}) {
  return JSON.stringify({ versionInfo, data: { Response: { List: lista } } });
}
const linha = (ENDERECO, BAIRRO, INICIO_PREVISTO, TERMINO_PREVISTO) => ({ ENDERECO, BAIRRO, INICIO_PREVISTO, TERMINO_PREVISTO, DESCRICAO: ' ', MUNICIPIO: '' });

const AGENCIA_EM_DIA = agenciaJson([
  linha('AV PROTASIO ALVES, 100', 'P12', '2026-12-16 09:00:00', '2026-12-16 13:00:00'),
  linha('AV PROTASIO ALVES, 120', 'P12', '2026-12-16 09:00:00', '2026-12-16 13:00:00'),
  linha('R. DRA.LENITA PERONDI LUZ, 132', 'P14', '2026-12-17 11:50:00', '2026-12-17 17:10:00'),
  linha('AV FARRAPOS, 3779', 'P02', '2026-12-03 12:10:00', '2026-12-03 17:20:00'), // passado: sai
]);
const AGENCIA_VELHA = agenciaJson([linha('AV FARRAPOS, 3779', 'P02', '2026-12-03 12:10:00', '2026-12-03 17:20:00')]);

const ehAgencia = (u) => u === FONTES.agencia.url;

// ---------- Funções puras ----------

test('aindaVale: hoje em diante, ou em execução', () => {
  assert.equal(aindaVale({ fim: '2026-12-15T08:00:00-03:00' }, '2026-12-15'), true);
  assert.equal(aindaVale({ fim: '2026-12-14T23:00:00-03:00' }, '2026-12-15'), false);
  assert.equal(aindaVale({ inicio: null, fim: null }, '2026-12-15'), false);
  assert.equal(aindaVale({ fim: '2026-12-14T06:40:00-03:00', emExecucao: true }, '2026-12-15'), true);
});

test('desligamentosDaAgencia: agrupa por horário e rede, normaliza endereços, tira o passado', () => {
  const lista = JSON.parse(AGENCIA_EM_DIA).data.Response.List.map((x) => ({
    endereco: x.ENDERECO, bairro: x.BAIRRO, inicio: x.INICIO_PREVISTO, fim: x.TERMINO_PREVISTO, descricao: '',
  }));
  const d = desligamentosDaAgencia(lista, AGORA);
  assert.equal(d.length, 2);
  assert.equal(d[0].servico, 'luz');
  assert.equal(d[0].inicio, '2026-12-16T09:00:00-03:00');
  assert.equal(d[0].fim, '2026-12-16T13:00:00-03:00');
  assert.equal(d[0].codigoRede, 'P12');
  assert.equal(d[0].bairro, null);
  assert.deepEqual(d[0].enderecos, [
    { texto: 'AV PROTASIO ALVES, 100', rua: 'PROTASIO ALVES', numero: 100 },
    { texto: 'AV PROTASIO ALVES, 120', rua: 'PROTASIO ALVES', numero: 120 },
  ]);
  assert.equal(d[1].enderecos[0].rua, 'DRA LENITA PERONDI LUZ');
  assert.match(d[0].id, /^luz-[0-9a-z]+$/);
  assert.notEqual(d[0].id, d[1].id);
  // O mesmo dado gera o mesmo id (para não repetir avisos no passo 5).
  assert.equal(desligamentosDaAgencia(lista, AGORA)[0].id, d[0].id);
});

test('desligamentosDoDmae: início "-", emergência, previsão vencida, passado fora', () => {
  const paradas = [
    { bairro: 'PRAIA DE BELAS', inicio: '-', fim: '15/12/26 às 14:20', tipo: 'Manutenção Emergencial (FGA)', situacao: 'EXECUÇÃO', local: 'R GEN SERGIO OLIVEIRA, 52', regioes: 'PRAIA DE BELAS' },
    { bairro: 'SARANDI', inicio: '14/12/26 às 00:00', fim: '14/12/26 às 06:40', tipo: 'Manutenção Emergencial (FTA)', situacao: 'EXECUÇÃO', local: 'AV BALTAZAR, 534', regioes: 'JD.ITU-SABARÃ¡' },
    { bairro: 'IPANEMA', inicio: '13/12/26 às 08:00', fim: '13/12/26 às 10:00', tipo: 'Manutenção Programada (PREV.DVM)', situacao: 'AUTORIZADA', local: 'R X, 1', regioes: 'IPANEMA' },
  ];
  const d = desligamentosDoDmae(paradas, AGORA);
  assert.equal(d.length, 2); // Ipanema (13/12, autorizada) sai

  const sarandi = d.find((x) => x.bairro === 'SARANDI');
  assert.equal(sarandi.natureza, 'emergencial');
  assert.equal(sarandi.emExecucao, true);
  assert.equal(sarandi.previsaoVencida, true);
  assert.deepEqual(sarandi.regioes, [{ nome: 'JARDIM ITU-SABARA', parcial: false }]);
  assert.equal(sarandi.regioesTexto, 'JD.ITU-SABARá');

  const praia = d.find((x) => x.bairro === 'PRAIA DE BELAS');
  assert.equal(praia.inicio, null);
  assert.equal(praia.fim, '2026-12-15T14:20:00-03:00');
  assert.equal(praia.previsaoVencida, false); // 14:20 ainda não chegou às 11:30
});

// ---------- Coleta completa ----------

test('coletar: tudo certo grava retrato, histórico e libera a vez', async () => {
  const armazem = criarArmazemFalso();
  const fetchImpl = criarFetchFalso([
    [FONTES.dmae.url, { corpo: DMAE_HTML }],
    [ehAgencia, { corpo: AGENCIA_EM_DIA, tipo: 'application/json' }],
  ]);
  const r = await coletar({ armazem, fetchImpl, agora: relogio() });

  assert.equal(r.coletou, true);
  assert.deepEqual(r.desligamentos, { agua: 3, luz: 2 }); // DMAE: Moinhos, Praia de Belas, Sarandi (em execução)
  const atual = armazem.docs['retratos/atual'];
  assert.equal(atual.fontes.dmae.ok, true);
  assert.equal(atual.fontes.dmae.itensNaFonte, 4);
  assert.equal(atual.fontes.ceee.ok, true);
  assert.equal(atual.fontes.ceee.itensNaFonte, 4);
  assert.equal(atual.fontes.ceee.ultimaDataNaFonte, '2026-12-17');
  assert.equal(atual.desligamentos.length, 5);
  // Em ordem de data (sem início usa o fim).
  const ordem = atual.desligamentos.map((d) => (d.inicio ?? d.fim).slice(0, 10));
  assert.deepEqual(ordem, [...ordem].sort());

  assert.equal(armazem.docs['historico/2026-12-15'].execucoes, 1);
  assert.equal(armazem.docs['historico/2026-12-15'].ceeeUltimaDataNaFonte, '2026-12-17');
  assert.equal(armazem.docs['controle/coleta'].emAndamentoDesde, null);
  assert.equal(armazem.docs['controle/coleta'].ultimaOk, true);

  // O pedido à Agência leva Porto Alegre e a versão padrão.
  const p = fetchImpl.pedidos.find((x) => ehAgencia(x.url));
  assert.equal(p.metodo, 'POST');
  const corpo = JSON.parse(p.corpo);
  assert.equal(corpo.screenData.variables.Municipio, 'Porto alegre');
  assert.equal(corpo.versionInfo.apiVersion, FONTES.agencia.apiVersion);
});

test('coletar: CEEE desatualizada fica com 0 desligamentos, mas guarda a última data da fonte', async () => {
  const armazem = criarArmazemFalso();
  const fetchImpl = criarFetchFalso([
    [FONTES.dmae.url, { corpo: DMAE_HTML }],
    [ehAgencia, { corpo: AGENCIA_VELHA, tipo: 'application/json' }],
  ]);
  const r = await coletar({ armazem, fetchImpl, agora: relogio() });
  assert.equal(r.fontes.ceee.ok, true);
  assert.equal(r.fontes.ceee.desligamentos, 0);
  assert.equal(r.fontes.ceee.ultimaDataNaFonte, '2026-12-03');
});

test('coletar: fonte que falha mantém os desligamentos antigos dela e diz o motivo', async () => {
  const armazem = criarArmazemFalso();
  const bom = criarFetchFalso([
    [FONTES.dmae.url, { corpo: DMAE_HTML }],
    [ehAgencia, { corpo: AGENCIA_EM_DIA, tipo: 'application/json' }],
  ]);
  await coletar({ armazem, fetchImpl: bom, agora: relogio() });

  // 15 min depois o DMAE cai.
  const depois = new Date(AGORA.getTime() + 15 * 60 * 1000);
  const ruim = criarFetchFalso([
    [FONTES.dmae.url, { status: 502, corpo: 'Bad Gateway' }],
    [ehAgencia, { corpo: AGENCIA_EM_DIA, tipo: 'application/json' }],
  ]);
  const r = await coletar({ armazem, fetchImpl: ruim, agora: relogio(depois) });
  assert.equal(r.coletou, true);
  const atual = armazem.docs['retratos/atual'];
  assert.equal(atual.fontes.dmae.ok, false);
  assert.match(atual.fontes.dmae.erro, /^HTTP_502/);
  assert.equal(atual.fontes.dmae.dadosDe, AGORA.toISOString()); // dados da coleta anterior
  assert.equal(atual.desligamentos.filter((d) => d.servico === 'agua').length, 3);
  assert.equal(armazem.docs['retratos/anterior'].geradoEm, AGORA.toISOString());
});

test('coletar: respeita o intervalo de 10 min e a trava de outra coleta', async () => {
  const armazem = criarArmazemFalso({ 'controle/coleta': { ultimaColetaEm: new Date(AGORA.getTime() - 5 * 60 * 1000).toISOString() } });
  const fetchImpl = criarFetchFalso([]);
  const r1 = await coletar({ armazem, fetchImpl, agora: relogio() });
  assert.deepEqual([r1.coletou, r1.motivo], [false, 'RECENTE']);
  assert.equal(fetchImpl.pedidos.length, 0);

  const travado = criarArmazemFalso({ 'controle/coleta': { emAndamentoDesde: new Date(AGORA.getTime() - 30 * 1000).toISOString() } });
  const r2 = await coletar({ armazem: travado, fetchImpl, agora: relogio() });
  assert.deepEqual([r2.coletou, r2.motivo], [false, 'EM_ANDAMENTO']);

  // Trava esquecida há mais de 2 min é ignorada.
  const esquecido = criarArmazemFalso({ 'controle/coleta': { emAndamentoDesde: new Date(AGORA.getTime() - 3 * 60 * 1000).toISOString() } });
  const ok = criarFetchFalso([
    [FONTES.dmae.url, { corpo: DMAE_HTML }],
    [ehAgencia, { corpo: AGENCIA_EM_DIA, tipo: 'application/json' }],
  ]);
  const r3 = await coletar({ armazem: esquecido, fetchImpl: ok, agora: relogio() });
  assert.equal(r3.coletou, true);
});

test('coletar: erro do banco libera a vez com o motivo e repassa o erro', async () => {
  const armazem = criarArmazemFalso();
  armazem.salvarRetrato = async () => {
    throw new Error('5 NOT_FOUND: The database (default) does not exist for project x');
  };
  const fetchImpl = criarFetchFalso([
    [FONTES.dmae.url, { corpo: DMAE_HTML }],
    [ehAgencia, { corpo: AGENCIA_EM_DIA, tipo: 'application/json' }],
  ]);
  await assert.rejects(coletar({ armazem, fetchImpl, agora: relogio() }), /does not exist/);
  assert.equal(armazem.docs['controle/coleta'].emAndamentoDesde, null);
  assert.equal(armazem.docs['controle/coleta'].ultimaOk, false);
});

// ---------- Versão nova da Agência Virtual ----------

function rotasDescoberta() {
  const base = FONTES.agencia.pagina;
  return [
    [base + 'moduleservices/moduleversioninfo', { corpo: '{"versionToken":"MODULO_NOVO"}', tipo: 'application/json' }],
    [base, { corpo: '<html><script async type="module" src="scripts/_osbundle-DesligamentoProgramado.index__X.js?X"></script></html>' }],
    [(u) => u.includes('_osbundle-'), { corpo: 'import{a}from"./_oschunk-AAAA1111.js";import"./_oschunk-BBBB2222.js";' }],
    [(u) => u.endsWith('_oschunk-AAAA1111.js'), { corpo: 'nada aqui; import"./_oschunk-CCCC3333.js"' }],
    [(u) => u.endsWith('_oschunk-BBBB2222.js'), { corpo: 'outra coisa' }],
    [(u) => u.endsWith('_oschunk-CCCC3333.js'), {
      corpo: 'c.callDataAction("DataActionObterDesligamentos","screenservices/DesligamentoProgramado/MainFlow/FiltrarDesligamentos/DataActionObterDesligamentos","API_NOVA",function(u){})',
    }],
  ];
}

test('coletar: versão nova do app da Agência é descoberta, usada e guardada', async () => {
  const armazem = criarArmazemFalso();
  const fetchImpl = criarFetchFalso([
    [FONTES.dmae.url, { corpo: DMAE_HTML }],
    [ehAgencia, (u, init) => {
      const v = JSON.parse(init.body).versionInfo;
      return v.apiVersion === 'API_NOVA'
        ? { corpo: AGENCIA_EM_DIA, tipo: 'application/json' }
        : { status: 200, corpo: '{"exception":{"name":"VersionMismatchException","message":"API version changed"}}', tipo: 'application/json' };
    }],
    ...rotasDescoberta(),
  ]);
  const r = await coletar({ armazem, fetchImpl, agora: relogio() });
  assert.equal(r.fontes.ceee.ok, true);
  assert.equal(r.versaoAgenciaNova, true);
  assert.deepEqual(
    { m: armazem.docs['controle/agencia'].moduleVersion, a: armazem.docs['controle/agencia'].apiVersion },
    { m: 'MODULO_NOVO', a: 'API_NOVA' }
  );
});

test('coletar: usa a versão guardada no banco nas próximas vezes', async () => {
  const armazem = criarArmazemFalso({ 'controle/agencia': { moduleVersion: 'MOD_SALVO', apiVersion: 'API_SALVA' } });
  const fetchImpl = criarFetchFalso([
    [FONTES.dmae.url, { corpo: DMAE_HTML }],
    [ehAgencia, { corpo: AGENCIA_EM_DIA, tipo: 'application/json' }],
  ]);
  await coletar({ armazem, fetchImpl, agora: relogio() });
  const corpo = JSON.parse(fetchImpl.pedidos.find((x) => ehAgencia(x.url)).corpo);
  assert.deepEqual(corpo.versionInfo, { moduleVersion: 'MOD_SALVO', apiVersion: 'API_SALVA' });
});

test('coletar: se nem a versão nova resolve, o erro diz os dois motivos', async () => {
  const armazem = criarArmazemFalso();
  const fetchImpl = criarFetchFalso([
    [FONTES.dmae.url, { corpo: DMAE_HTML }],
    [ehAgencia, { status: 500, corpo: 'erro', tipo: 'text/plain' }],
    [FONTES.agencia.pagina + 'moduleservices/moduleversioninfo', { status: 404, corpo: '' }],
  ]);
  const r = await coletar({ armazem, fetchImpl, agora: relogio() });
  assert.equal(r.fontes.ceee.ok, false);
  assert.match(r.fontes.ceee.erro, /^HTTP_500.*versão nova não foi achada: VERSAO_MODULO: HTTP_404/);
  assert.equal(r.fontes.dmae.ok, true);
});

test('montarRetrato sem retrato anterior e com as duas fontes falhando', () => {
  const r = montarRetrato({ dmae: { ok: false, erro: 'X' }, ceee: { ok: false, erro: 'Y' }, anterior: null, agora: AGORA });
  assert.deepEqual(r.desligamentos, []);
  assert.equal(r.fontes.dmae.dadosDe, null);
  assert.equal(r.fontes.ceee.erro, 'Y');
});
