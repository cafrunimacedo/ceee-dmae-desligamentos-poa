// Passo 6: lógica do mapa da água (situação dos bairros, textos, busca) e o arquivo com os limites dos bairros.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { amostraDesligamentos, AGORA } from './apoio/amostras.mjs';
import {
  nivelDoEvento, situacaoDosBairros, contarNiveis, resumoDoMapa, linhaDoEventoNoBairro, buscarBairro, classeDoBairro,
  lugaresPorBairro, LEGENDA, NIVEIS,
} from '../web/mapa.js';
import { lerKml, paraGeoJson, conferir } from '../scripts/kml-para-geojson.mjs';
import { BAIRROS } from '../lib/bairros.js';

const agua = (o) => ({ servico: 'agua', natureza: 'programado', inicio: null, fim: null, bairrosAfetados: [], regioesSemBairro: [], ...o });

test('nível de cada desligamento: agora, hoje ou amanhã, mais adiante, ou já acabou', () => {
  assert.equal(nivelDoEvento(agua({ emExecucao: true, fim: '2026-12-15T09:30:00-03:00' }), AGORA), 'agora');
  assert.equal(nivelDoEvento(agua({ inicio: '2026-12-15T10:00:00-03:00', fim: '2026-12-15T12:00:00-03:00' }), AGORA), 'agora');
  assert.equal(nivelDoEvento(agua({ inicio: '2026-12-15T14:00:00-03:00', fim: '2026-12-15T18:00:00-03:00' }), AGORA), 'logo');
  assert.equal(nivelDoEvento(agua({ inicio: '2026-12-16T23:00:00-03:00', fim: '2026-12-17T04:00:00-03:00' }), AGORA), 'logo');
  assert.equal(nivelDoEvento(agua({ inicio: '2026-12-17T06:00:00-03:00', fim: '2026-12-17T08:00:00-03:00' }), AGORA), 'depois');
  assert.equal(nivelDoEvento(agua({ inicio: '2026-12-15T06:00:00-03:00', fim: '2026-12-15T08:00:00-03:00' }), AGORA), null);
  assert.equal(nivelDoEvento(agua({}), AGORA), 'logo'); // sem horário: melhor avisar cedo
});

test('situação dos bairros com a amostra: cores por urgência, parte do bairro e resumo', () => {
  const { bairros, semMapa } = situacaoDosBairros(amostraDesligamentos(), AGORA);
  const nivel = (c) => bairros.get(c)?.nivel ?? null;
  assert.equal(nivel('SAO JOAO'), 'agora');
  assert.equal(nivel('ANCHIETA'), 'agora');
  assert.equal(nivel('JARDIM ITU'), 'logo');
  assert.equal(nivel('JARDIM SABARA'), 'logo');
  assert.equal(nivel('PETROPOLIS'), 'depois');
  assert.equal(nivel('CENTRO HISTORICO'), null);
  assert.equal(bairros.get('JARDIM BOTANICO').parcial, true);
  assert.equal(bairros.get('PETROPOLIS').parcial, false);
  assert.equal(bairros.get('PETROPOLIS').nome, 'Petrópolis');
  assert.equal(semMapa.length, 0);
  // Luz não entra no mapa.
  assert.ok([...bairros.values()].every((b) => b.eventos.every((x) => x.ev.servico === 'agua')));
  assert.deepEqual(contarNiveis(bairros), { agora: 2, logo: 2, depois: 11 });
  assert.equal(resumoDoMapa(bairros), '2 bairros sem água agora · 2 bairros com desligamento hoje ou amanhã · 11 bairros mais adiante.');
  assert.equal(resumoDoMapa(new Map()), 'Nenhum bairro com desligamento de água previsto.');
});

test('o mais urgente manda na cor; "parte" só se todos daquele nível forem parte', () => {
  const ev1 = agua({ id: 'a', inicio: '2026-12-17T06:00:00-03:00', fim: '2026-12-17T08:00:00-03:00', bairrosAfetados: [{ chave: 'BOM FIM', nome: 'Bom Fim', parcial: false }] });
  const ev2 = agua({ id: 'b', inicio: '2026-12-15T15:00:00-03:00', fim: '2026-12-15T17:00:00-03:00', bairrosAfetados: [{ chave: 'BOM FIM', nome: 'Bom Fim', parcial: true }] });
  const ev3 = agua({ id: 'c', bairroChave: 'AZENHA', emExecucao: true, fim: '2026-12-15T13:00:00-03:00' }); // sem lista de bairros: usa o do cartão
  const ev4 = agua({ id: 'd', inicio: '2026-12-16T08:00:00-03:00', fim: '2026-12-16T10:00:00-03:00', regioesSemBairro: ['Vila Tal'] });
  const { bairros, semMapa } = situacaoDosBairros([ev1, ev2, ev3, ev4, { ...ev1, id: 'luz', servico: 'luz' }], AGORA);
  const bomFim = bairros.get('BOM FIM');
  assert.equal(bomFim.nivel, 'logo');
  assert.equal(bomFim.parcial, true);
  assert.deepEqual(bomFim.eventos.map((x) => x.ev.id), ['b', 'a']);
  assert.equal(bairros.get('AZENHA').nivel, 'agora');
  assert.deepEqual(semMapa.map((e) => e.id), ['d']);
});

test('linhas do balão do bairro', () => {
  const linha = (ev, nivel, parcial = false) => linhaDoEventoNoBairro({ ev: agua(ev), nivel, parcial }, AGORA);
  assert.equal(linha({ emExecucao: true, fim: '2026-12-15T09:30:00-03:00', natureza: 'emergencial' }, 'agora'), 'Sem água agora · previsão era 9h30 · emergência');
  assert.equal(linha({ inicio: '2026-12-15T10:00:00-03:00', fim: '2026-12-15T18:00:00-03:00' }, 'agora'), 'Sem água agora · volta prevista 18h');
  assert.equal(linha({ inicio: '2026-12-15T14:00:00-03:00', fim: '2026-12-15T18:00:00-03:00' }, 'logo', true), 'Hoje, 14h – 18h · parte do bairro');
  assert.equal(linha({ inicio: '2026-12-16T09:00:00-03:00', fim: '2026-12-16T13:30:00-03:00' }, 'logo'), 'Amanhã, 9h – 13h30');
  assert.equal(linha({ inicio: '2026-12-17T06:00:00-03:00', fim: '2026-12-17T08:00:00-03:00' }, 'depois'), 'qui, 17/12, 6h – 8h');
});

test('busca de bairro no mapa: nome, apelido, começo do nome; 3 letras no mínimo', () => {
  assert.equal(buscarBairro('Petrópolis'), 'PETROPOLIS');
  assert.equal(buscarBairro('petro'), 'PETROPOLIS');
  assert.equal(buscarBairro('moinhos vento'), 'MOINHOS DE VENTO');
  assert.equal(buscarBairro('centro'), 'CENTRO HISTORICO');
  assert.equal(buscarBairro('sabará'), 'JARDIM SABARA'); // começo de uma palavra do nome
  assert.equal(buscarBairro('pe'), null);
  assert.equal(buscarBairro('rua dos andradas'), null);
  assert.equal(buscarBairro(''), null);
});

test('classe do contorno, legenda e lugares por bairro', () => {
  assert.equal(classeDoBairro('PASSO DA AREIA'), 'bairro-PASSO-DA-AREIA');
  assert.deepEqual(NIVEIS, Object.keys(LEGENDA));
  const lugares = [
    { apelido: 'Casa', bairroChave: 'PETROPOLIS', agua: true },
    { apelido: 'Mãe', bairroChave: 'PETROPOLIS', agua: true },
    { apelido: 'Só luz', bairroChave: 'AZENHA', agua: false },
    { apelido: 'Sem bairro', bairroChave: '' },
  ];
  assert.deepEqual([...lugaresPorBairro(lugares)], [['PETROPOLIS', ['Casa', 'Mãe']]]);
  assert.deepEqual([...lugaresPorBairro(null)], []);
});

test('conversor KML: lê nomes do ObservaPOA, junta ilhas no mesmo bairro e recusa nome desconhecido', () => {
  const anel = (x) => `${x},-30 ${x + 0.01},-30 ${x + 0.01},-30.01 ${x},-30.01 ${x},-30`;
  const pm = (nome, ...aneis) =>
    `<Placemark><ExtendedData><SchemaData><SimpleData name="NOME">${nome}</SimpleData></SchemaData></ExtendedData><MultiGeometry>${aneis
      .map((a) => `<Polygon><outerBoundaryIs><LinearRing><coordinates>${a}</coordinates></LinearRing></outerBoundaryIs></Polygon>`)
      .join('')}</MultiGeometry></Placemark>`;
  const kml = `<kml><Document>${pm('VILA  ASSUNÇÃO', anel(-51.2))}${pm('ARQUIPÉLAGO', anel(-51.3))}${pm('ARQUIPÉLAGO', anel(-51.31))}${pm('CEL. APARICIO BORGES', anel(-51.1))}</Document></kml>`;
  const { bairros, problemas } = lerKml(kml);
  assert.deepEqual(problemas, []);
  assert.deepEqual([...bairros.keys()], ['VILA ASSUNCAO', 'ARQUIPELAGO', 'CORONEL APARICIO BORGES']);
  const geo = paraGeoJson(bairros);
  assert.equal(geo.features[0].geometry.type, 'Polygon');
  assert.deepEqual(geo.features[0].geometry.coordinates[0][0], [-51.2, -30]);
  assert.equal(geo.features[1].geometry.type, 'MultiPolygon');
  assert.equal(geo.features[1].geometry.coordinates.length, 2);
  assert.ok(conferir(geo).some((e) => /faltou o bairro/.test(e)));
  assert.match(lerKml(pm('BAIRRO INVENTADO', anel(0))).problemas[0], /não reconhecido/);
});

test('web/bairros-mapa.json: os 94 bairros oficiais, um contorno cada, dentro de Porto Alegre e leve', () => {
  const texto = readFileSync(new URL('../web/bairros-mapa.json', import.meta.url), 'utf8');
  const geo = JSON.parse(texto);
  assert.deepEqual(conferir(geo), []);
  assert.equal(geo.features.length, BAIRROS.length);
  for (const f of geo.features) assert.equal(f.properties.nome, BAIRROS.find((b) => b.chave === f.properties.chave).nome);
  const pontos = [];
  const juntar = (c) => (typeof c[0] === 'number' ? pontos.push(c) : c.forEach(juntar));
  geo.features.forEach((f) => juntar(f.geometry.coordinates));
  const lon = pontos.map((p) => p[0]);
  const lat = pontos.map((p) => p[1]);
  assert.ok(Math.min(...lon) > -51.33 && Math.max(...lon) < -50.99, 'longitude fora de Porto Alegre');
  assert.ok(Math.min(...lat) > -30.28 && Math.max(...lat) < -29.92, 'latitude fora de Porto Alegre');
  assert.ok(texto.length < 250_000, `arquivo pesado: ${texto.length} bytes`);
});
