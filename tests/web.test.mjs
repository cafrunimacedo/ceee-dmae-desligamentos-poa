import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  hora, diaCurto, tituloDoDia, faixaDeHorario, agruparPorDia, acontecendoAgora, previsaoVencida,
  tituloDoEvento, resumoDoEvento, casaBusca, enderecosQueCasam, situacaoDasFontes, enderecoBonito, normalizarBusca, luzSemDados } from '../web/logica.js';
import { AGORA, amostraDesligamentos } from './apoio/amostras.mjs';

const evs = amostraDesligamentos();
const porBairro = (b) => evs.find((e) => e.bairro === b);
const luz = () => evs.find((e) => e.servico === 'luz');

test('hora e dias em português, no fuso de Porto Alegre', () => {
  assert.equal(hora('2026-12-17T06:00:00-03:00'), '6h');
  assert.equal(hora('2026-12-15T09:30:00-03:00'), '9h30');
  assert.equal(hora('2026-12-15T02:30:00Z'), '23h30'); // ainda 14/12 em POA
  assert.equal(diaCurto('2026-12-15'), 'ter, 15/12');
  assert.equal(tituloDoDia('2026-12-15', AGORA), 'Hoje · ter, 15/12');
  assert.equal(tituloDoDia('2026-12-16', AGORA), 'Amanhã · qua, 16/12');
  assert.equal(tituloDoDia('2026-12-17', AGORA), 'qui, 17/12');
  assert.equal(tituloDoDia('2026-12-14', AGORA), 'Desde seg, 14/12');
});

test('faixaDeHorario: mesmo dia, dias diferentes, sem início, sem nada', () => {
  assert.equal(faixaDeHorario(porBairro('MOINHOS VENTO')), '6h – 8h');
  assert.equal(faixaDeHorario(porBairro('SAO JOAO')), 'Início não informado · volta prevista 9h30');
  assert.equal(faixaDeHorario({ inicio: '2026-12-16T22:00:00-03:00', fim: '2026-12-17T04:00:00-03:00' }), '16/12 22h – 17/12 4h');
  assert.equal(faixaDeHorario({ inicio: null, fim: null }), 'Horário não informado');
});

test('agora, previsão vencida e agrupamento por dia', () => {
  const sj = porBairro('SAO JOAO');
  assert.equal(acontecendoAgora(sj, AGORA), true);
  assert.equal(previsaoVencida(sj, AGORA), true);
  assert.equal(acontecendoAgora(porBairro('SARANDI'), AGORA), false); // começa 14h
  assert.equal(acontecendoAgora(porBairro('SARANDI'), new Date('2026-12-15T18:00:00Z')), true); // 15h em POA

  const grupos = agruparPorDia(evs, AGORA);
  assert.deepEqual(grupos.map((g) => g.titulo), ['Agora', 'Hoje · ter, 15/12', 'Amanhã · qua, 16/12', 'qui, 17/12']);
  assert.deepEqual(grupos.map((g) => g.eventos.map((e) => e.servico + ':' + (e.bairro ?? e.codigoRede))), [
    ['agua:SAO JOAO'], ['agua:SARANDI'], ['luz:P12'], ['agua:MOINHOS VENTO'],
  ]);
});

test('títulos e resumos dos cartões', () => {
  assert.equal(tituloDoEvento(porBairro('MOINHOS VENTO')), 'Moinhos de Vento');
  assert.equal(tituloDoEvento(porBairro('SAO JOAO')), 'São João');
  assert.equal(tituloDoEvento(luz()), 'Av. Protasio Alves e mais 1 rua');
  assert.equal(resumoDoEvento(porBairro('MOINHOS VENTO')), 'Afeta 11 áreas: Auxiliadora, Bom Fim, Rio Branco, Bela Vista e mais 7');
  assert.equal(resumoDoEvento(porBairro('SARANDI')), 'Afeta 3 áreas: Jardim Itu, Jardim Sabará, Parque do Arvoredo');
  assert.equal(resumoDoEvento(luz()), '3 endereços · bairro não informado pela CEEE');
  assert.equal(enderecoBonito('R. DRA.LENITA PERONDI LUZ, 132'), 'Rua Dra. Lenita Perondi Luz, 132');
  assert.equal(enderecoBonito('ET RETIRO DA PONTA GROSSA, 777'), 'Estrada Retiro da Ponta Grossa, 777');
});

test('busca: sem acento, abreviações, prefixos e números', () => {
  assert.equal(normalizarBusca('  Petrópolis! '), 'PETROPOLIS');
  const moinhos = porBairro('MOINHOS VENTO');
  assert.equal(casaBusca(moinhos, 'petropolis'), true); // bairro afetado
  assert.equal(casaBusca(moinhos, 'Petró'), true); // começo da palavra
  assert.equal(casaBusca(moinhos, 'moinhos de vento'), true);
  assert.equal(casaBusca(moinhos, 'fernando gomes'), true); // local do serviço
  assert.equal(casaBusca(moinhos, 'sarandi'), false);
  assert.equal(casaBusca(porBairro('SARANDI'), 'jardim sabara'), true);

  const l = luz();
  assert.equal(casaBusca(l, 'Avenida Protásio Alves'), true);
  assert.equal(casaBusca(l, 'av protasio 120'), true);
  assert.equal(casaBusca(l, 'protasio 999'), false); // número tem que bater inteiro
  assert.equal(casaBusca(l, 'Rua Doutora Lenita'), true);
  assert.equal(casaBusca(l, ''), true);
  assert.deepEqual(enderecosQueCasam(l, 'protasio 120'), ['Av. Protasio Alves, 120']);
  assert.deepEqual(enderecosQueCasam(l, 'protasio'), ['Av. Protasio Alves, 100', 'Av. Protasio Alves, 120']);
});

test('luzSemDados: só quando a fonte da CEEE não tem nada atual', () => {
  assert.equal(luzSemDados(null, AGORA), true);
  assert.equal(luzSemDados({ ceee: { ok: true, desligamentos: 0, ultimaDataNaFonte: '2026-12-03' } }, AGORA), true);
  assert.equal(luzSemDados({ ceee: { ok: false, desligamentos: 0 } }, AGORA), true);
  assert.equal(luzSemDados({ ceee: { ok: false, desligamentos: 2 } }, AGORA), false); // caiu, mas guardou desligamentos que valem
  assert.equal(luzSemDados({ ceee: { ok: true, desligamentos: 0, ultimaDataNaFonte: '2026-12-15' } }, AGORA), false);
  assert.equal(luzSemDados({ ceee: { ok: true, desligamentos: 4, ultimaDataNaFonte: '2026-12-19' } }, AGORA), false);
});

test('situacaoDasFontes: ok, fonte parada no tempo e erro com o motivo', () => {
  const lido = '2026-12-15T14:19:00Z';
  const s = situacaoDasFontes({
    dmae: { ok: false, erro: 'HTTP_502: o site respondeu 502', lidoEm: lido, dadosDe: '2026-12-15T13:49:00Z', desligamentos: 3 },
    ceee: { ok: true, lidoEm: lido, dadosDe: lido, desligamentos: 0, ultimaDataNaFonte: '2026-12-03' },
  }, AGORA);
  assert.deepEqual(s.map((x) => x.nivel), ['erro', 'aviso']);
  assert.equal(s[0].texto, 'Água (DMAE): não foi possível ler o site às 11h19 (HTTP_502: o site respondeu 502). Mostrando dados de 10h49.');
  assert.equal(s[1].texto, 'Luz (CEEE): a CEEE não publica dados de luz que o app consiga ler (o mais recente é de 03/12). Por isso, os avisos de luz estão parados. Veja no site da CEEE:');
  assert.deepEqual(s[1].links.map((l) => l.url), [
    'https://ceee.equatorialenergia.com.br/desligamento-programado/',
    'https://ceee.equatorialenergia.com.br/monitoramento-de-interrupcoes/',
  ]);
  assert.equal(s[0].links, undefined); // água fora do ar: só o motivo, sem links da CEEE

  const ok = situacaoDasFontes({
    dmae: { ok: true, desligamentos: 1, ultimaDataNaFonte: '2026-12-17' },
    ceee: { ok: true, desligamentos: 0, ultimaDataNaFonte: '2026-12-15' },
  }, AGORA);
  assert.deepEqual(ok.map((x) => x.texto), ['Água (DMAE): 1 desligamento.', 'Luz (CEEE): nenhum desligamento previsto.']);
  assert.ok(ok.every((x) => !x.links));
  // CEEE fora do ar sem nada guardado: o motivo e os links.
  const caiu = situacaoDasFontes({ ceee: { ok: false, erro: 'HTTP_503', lidoEm: lido, dadosDe: null, desligamentos: 0 } }, AGORA);
  assert.equal(caiu[1].nivel, 'erro');
  assert.equal(caiu[1].links.length, 2);
  assert.equal(situacaoDasFontes(null, AGORA)[0].nivel, 'erro');
});
