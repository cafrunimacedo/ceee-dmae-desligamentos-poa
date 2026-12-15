// Lógica do mapa de bairros, sem DOM: qual a situação de cada bairro, textos e busca.
// O mapa mostra só água: a CEEE não informa bairro (manda códigos de rede), então a luz não tem como entrar.
// Roda no navegador e no Node (testes).

import { BAIRROS, acharBairros } from '../lib/bairros.js';
import { acontecendoAgora, previsaoVencida, diaEmPoa, diaCurto, faixaDeHorario, hora, normalizarBusca } from './logica.js';

// Do mais para o menos urgente.
export const NIVEIS = ['agora', 'logo', 'depois'];

export const LEGENDA = {
  agora: { texto: 'Sem água agora', cor: '#dc2626' },
  logo: { texto: 'Hoje ou amanhã', cor: '#f59e0b' },
  depois: { texto: 'Mais adiante', cor: '#0ea5e9' },
};

const NOME = new Map(BAIRROS.map((b) => [b.chave, b.nome]));
export const nomeDoBairro = (chave) => NOME.get(chave) ?? chave;

function amanha(agora) {
  return diaEmPoa(new Date(agora.getTime() + 24 * 3600 * 1000));
}

// 'agora' | 'logo' | 'depois' | null (já acabou)
export function nivelDoEvento(ev, agora) {
  if (acontecendoAgora(ev, agora)) return 'agora';
  if (ev.fim && Date.parse(ev.fim) <= agora.getTime() && !ev.emExecucao) return null;
  const ref = ev.inicio ?? ev.fim;
  if (!ref) return 'logo';
  return diaEmPoa(ref) <= amanha(agora) ? 'logo' : 'depois';
}

// Bairros que um desligamento de água atinge: [{ chave, parcial }]
function bairrosDoEvento(ev) {
  if (ev.bairrosAfetados?.length) return ev.bairrosAfetados.map((b) => ({ chave: b.chave, parcial: Boolean(b.parcial) }));
  if (ev.bairroChave && NOME.has(ev.bairroChave)) return [{ chave: ev.bairroChave, parcial: false }];
  return [];
}

const ordemEvento = (a, b) =>
  NIVEIS.indexOf(a.nivel) - NIVEIS.indexOf(b.nivel) || (a.ev.inicio ?? a.ev.fim ?? '').localeCompare(b.ev.inicio ?? b.ev.fim ?? '');

// Situação de cada bairro com desligamento de água:
// Map chave → { chave, nome, nivel, parcial, eventos: [{ ev, nivel, parcial }] }
// nivel = o mais urgente; parcial = só "parte do bairro" em todos os desligamentos desse nível.
// semMapa = desligamentos que só citam vilas e áreas que não são bairros oficiais (não dá para pintar).
export function situacaoDosBairros(desligamentos, agora) {
  const porBairro = new Map();
  const semMapa = [];
  for (const ev of desligamentos ?? []) {
    if (ev.servico !== 'agua') continue;
    const nivel = nivelDoEvento(ev, agora);
    if (!nivel) continue;
    const bairros = bairrosDoEvento(ev);
    if (!bairros.length) {
      semMapa.push(ev);
      continue;
    }
    for (const { chave, parcial } of bairros) {
      if (!porBairro.has(chave)) porBairro.set(chave, { chave, nome: nomeDoBairro(chave), eventos: [] });
      porBairro.get(chave).eventos.push({ ev, nivel, parcial });
    }
  }
  for (const b of porBairro.values()) {
    b.eventos.sort(ordemEvento);
    b.nivel = b.eventos[0].nivel;
    b.parcial = b.eventos.filter((e) => e.nivel === b.nivel).every((e) => e.parcial);
  }
  return { bairros: porBairro, semMapa };
}

// { agora: n, logo: n, depois: n }
export function contarNiveis(bairros) {
  const c = { agora: 0, logo: 0, depois: 0 };
  for (const b of bairros.values()) c[b.nivel]++;
  return c;
}

const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;

// Uma frase sobre o mapa todo (também é o texto para leitores de tela).
export function resumoDoMapa(bairros) {
  const c = contarNiveis(bairros);
  if (!c.agora && !c.logo && !c.depois) return 'Nenhum bairro com desligamento de água previsto.';
  const partes = [];
  if (c.agora) partes.push(`${plural(c.agora, 'bairro', 'bairros')} sem água agora`);
  if (c.logo) partes.push(`${plural(c.logo, 'bairro', 'bairros')} com desligamento hoje ou amanhã`);
  if (c.depois) partes.push(`${plural(c.depois, 'bairro', 'bairros')} mais adiante`);
  return `${partes.join(' · ')}.`;
}

// Uma linha por desligamento, para o balão do bairro.
// "Sem água agora · volta prevista 18h" / "Hoje, 14h – 18h · parte do bairro" / "qui, 17/12, 6h – 8h"
export function linhaDoEventoNoBairro({ ev, nivel, parcial }, agora) {
  const partes = [];
  if (nivel === 'agora') {
    partes.push('Sem água agora');
    if (previsaoVencida(ev, agora)) partes.push(`previsão era ${hora(ev.fim)}`);
    else if (ev.fim) partes.push(`volta prevista ${hora(ev.fim)}`);
  } else {
    const dia = diaEmPoa(ev.inicio ?? ev.fim);
    const rotulo = dia === diaEmPoa(agora) ? 'Hoje' : dia === amanha(agora) ? 'Amanhã' : diaCurto(dia);
    partes.push(`${rotulo}, ${faixaDeHorario(ev)}`);
  }
  if (ev.natureza === 'emergencial') partes.push('emergência');
  if (parcial) partes.push('parte do bairro');
  return partes.join(' · ');
}

// Busca no mapa: o bairro que o texto digitado indica (nome inteiro, apelido ou começo do nome). Pelo menos 3 letras.
export function buscarBairro(consulta) {
  const q = normalizarBusca(consulta);
  if (q.length < 3) return null;
  const { bairros, como } = acharBairros(q);
  if (bairros.length && como !== 'contem') return bairros[0].chave;
  const comNome = BAIRROS.map((b) => ({ chave: b.chave, n: normalizarBusca(b.nome) }));
  const comeco = comNome.find((b) => b.n.startsWith(q)) ?? comNome.find((b) => b.n.split(' ').some((p) => p.startsWith(q)));
  return comeco?.chave ?? null;
}

// Classe CSS do contorno de um bairro (para achar no mapa): "PASSO DA AREIA" → "bairro-PASSO-DA-AREIA"
export const classeDoBairro = (chave) => `bairro-${chave.replace(/[^A-Z0-9]+/g, '-')}`;

// Lugares da pessoa que acompanham água, agrupados por bairro: Map chave → ['Casa', 'Trabalho']
export function lugaresPorBairro(lugares) {
  const m = new Map();
  for (const l of lugares ?? []) {
    if (l.agua === false || !l.bairroChave || !NOME.has(l.bairroChave)) continue;
    if (!m.has(l.bairroChave)) m.set(l.bairroChave, []);
    m.get(l.bairroChave).push(l.apelido);
  }
  return m;
}
