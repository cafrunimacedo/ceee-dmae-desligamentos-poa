// Converte os limites oficiais dos bairros (KML do ObservaPOA, camada "Bairros vigentes") no arquivo leve
// que o mapa do app usa: web/bairros-mapa.json (GeoJSON simplificado, um contorno por bairro).
//
// Uso (uma vez, ou quando a Prefeitura mudar os limites):
//   node scripts/kml-para-geojson.mjs caminho/bairros_vigentes.kml [web/bairros-mapa.json]
//
// A simplificação usa o mapshaper (baixado na hora pelo npx, fora do app), que mantém as divisas que dois
// bairros compartilham alinhadas: sem frestas nem sobreposições entre vizinhos.

import { readFile, writeFile, mkdtemp, rm } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { acharBairros, BAIRROS } from '../lib/bairros.js';

const MAPSHAPER = 'mapshaper@0.8.23';
const SIMPLIFICAR = process.env.SIMPLIFICAR ?? '1.5%'; // fração dos pontos que fica: na tela do celular fica igual ao original, com 42 KB comprimido
const PRECISAO = '0.00001'; // ~1 m

// "-51.17,-30.13 -51.18,-30.14" → [[-51.17, -30.13], ...]
function lerCoordenadas(texto) {
  return texto
    .trim()
    .split(/\s+/)
    .map((p) => p.split(',').slice(0, 2).map(Number))
    .filter((c) => c.length === 2 && c.every(Number.isFinite));
}

function lerPoligono(xml) {
  const aneis = [];
  for (const parte of ['outerBoundaryIs', 'innerBoundaryIs']) {
    for (const m of xml.matchAll(new RegExp(`<${parte}>[\\s\\S]*?<coordinates>([\\s\\S]*?)</coordinates>[\\s\\S]*?</${parte}>`, 'g'))) {
      aneis.push(lerCoordenadas(m[1]));
    }
  }
  return aneis;
}

// KML → { chave → { chave, nome, poligonos: [[anel externo, ...buracos]] } }
export function lerKml(kml) {
  const bairros = new Map();
  const problemas = [];
  for (const [placemark] of kml.matchAll(/<Placemark>[\s\S]*?<\/Placemark>/g)) {
    const nomeKml = placemark.match(/<SimpleData name="NOME">([^<]*)<\/SimpleData>/)?.[1] ?? placemark.match(/<name>([^<]*)<\/name>/)?.[1];
    const { bairros: achados, como } = acharBairros(nomeKml ?? '');
    if (achados.length !== 1 || como === 'contem') {
      problemas.push(`nome não reconhecido: "${nomeKml}"`);
      continue;
    }
    const { chave, nome } = achados[0];
    if (!bairros.has(chave)) bairros.set(chave, { chave, nome, poligonos: [] });
    for (const [poligono] of placemark.matchAll(/<Polygon>[\s\S]*?<\/Polygon>/g)) {
      const aneis = lerPoligono(poligono);
      if (aneis.length && aneis[0].length >= 4) bairros.get(chave).poligonos.push(aneis);
    }
  }
  return { bairros, problemas };
}

export function paraGeoJson(bairros) {
  return {
    type: 'FeatureCollection',
    features: [...bairros.values()].map((b) => ({
      type: 'Feature',
      properties: { chave: b.chave, nome: b.nome },
      geometry: b.poligonos.length === 1 ? { type: 'Polygon', coordinates: b.poligonos[0] } : { type: 'MultiPolygon', coordinates: b.poligonos },
    })),
  };
}

// Confere o resultado: os 94 bairros, cada um uma vez, todos com contorno.
export function conferir(geo) {
  const erros = [];
  const chaves = geo.features.map((f) => f.properties.chave);
  const oficiais = new Set(BAIRROS.map((b) => b.chave));
  for (const c of oficiais) if (!chaves.includes(c)) erros.push(`faltou o bairro ${c}`);
  for (const c of chaves) if (!oficiais.has(c)) erros.push(`bairro desconhecido ${c}`);
  if (new Set(chaves).size !== chaves.length) erros.push('bairro repetido');
  for (const f of geo.features) {
    if (!f.geometry || !['Polygon', 'MultiPolygon'].includes(f.geometry.type)) erros.push(`${f.properties.chave} sem contorno`);
  }
  return erros;
}

async function principal() {
  const [entrada, saida = 'web/bairros-mapa.json'] = process.argv.slice(2);
  if (!entrada) {
    console.error('Uso: node scripts/kml-para-geojson.mjs bairros_vigentes.kml [web/bairros-mapa.json]');
    process.exit(2);
  }
  const { bairros, problemas } = lerKml(await readFile(entrada, 'utf8'));
  if (problemas.length) throw new Error(problemas.join('\n'));
  const bruto = paraGeoJson(bairros);
  const erros = conferir(bruto);
  if (erros.length) throw new Error(erros.join('\n'));

  const pasta = await mkdtemp(path.join(tmpdir(), 'bairros-'));
  try {
    const arqBruto = path.join(pasta, 'bruto.json');
    const arqSimples = path.join(pasta, 'simples.json');
    await writeFile(arqBruto, JSON.stringify(bruto));
    execFileSync('npx', ['--yes', MAPSHAPER, arqBruto, '-simplify', SIMPLIFICAR, 'keep-shapes', '-o', 'format=geojson', `precision=${PRECISAO}`, arqSimples], { stdio: 'inherit' });
    const simples = JSON.parse(await readFile(arqSimples, 'utf8'));
    const erros2 = conferir(simples);
    if (erros2.length) throw new Error(erros2.join('\n'));
    simples.features.sort((a, b) => a.properties.chave.localeCompare(b.properties.chave));
    const texto = JSON.stringify(simples);
    await writeFile(saida, texto);
    console.log(`${saida}: ${simples.features.length} bairros, ${(texto.length / 1024).toFixed(0)} KB`);
  } finally {
    await rm(pasta, { recursive: true, force: true });
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  principal().catch((e) => {
    console.error(e.message);
    process.exit(1);
  });
}
