// Lugares da pessoa: validação do formulário e cruzamento com os desligamentos.
// Roda no navegador e no Node (testes). Usa a mesma normalização de ruas da coleta.

import { normalizarEndereco } from '../lib/normalizar.js';
import { BAIRROS } from '../lib/bairros.js';
import { acontecendoAgora, previsaoVencida, faixaDeHorario, hora, diaEmPoa, diaCurto, CEEE_LINKS } from './logica.js';

export const MAX_LUGARES = 10;
const BAIRRO_POR_CHAVE = new Map(BAIRROS.map((b) => [b.chave, b]));

export function nomeDoBairro(chave) {
  return BAIRRO_POR_CHAVE.get(chave)?.nome ?? chave ?? '';
}

// ---------- Formulário ----------

// Entrada do formulário → { ok, erros: {campo: texto}, dados } (dados no formato gravado no Firestore, sem as datas)
export function validarLugar(entrada) {
  const erros = {};
  const apelido = String(entrada.apelido ?? '').trim().replace(/\s+/g, ' ');
  let rua = String(entrada.rua ?? '').trim().replace(/\s+/g, ' ');
  let numeroTexto = String(entrada.numero ?? '').trim();
  const bairroChave = String(entrada.bairroChave ?? '');
  const luz = Boolean(entrada.luz);
  const agua = Boolean(entrada.agua);

  // "Av. Protásio Alves, 100" no campo da rua, com o número vazio: separa.
  if (!numeroTexto) {
    const m = /^(.*\D)[,\s]+(\d{1,5})\s*[A-Za-z]?$/.exec(rua);
    if (m && m[1].trim().length >= 2) {
      rua = m[1].replace(/[,\s]+$/, '').trim();
      numeroTexto = m[2];
    }
  }

  if (!apelido) erros.apelido = 'Dê um nome ao lugar (ex.: Casa).';
  else if (apelido.length > 40) erros.apelido = 'Use até 40 letras.';

  if (rua.length < 2) erros.rua = 'Escreva o nome da rua.';
  else if (rua.length > 120) erros.rua = 'Use até 120 letras.';

  let numero = null;
  if (numeroTexto) {
    const m = /^(\d{1,5})\s*[A-Za-z]?$/.exec(numeroTexto);
    if (!m) erros.numero = 'Só o número da casa ou prédio (ex.: 132).';
    else numero = Number(m[1]);
  }

  if (!BAIRRO_POR_CHAVE.has(bairroChave)) erros.bairroChave = 'Escolha o bairro na lista.';
  if (!luz && !agua) erros.servicos = 'Escolha luz, água ou os dois.';

  const ok = Object.keys(erros).length === 0;
  return { ok, erros, dados: ok ? { apelido, rua, numero, bairroChave, luz, agua } : null };
}

// ---------- Cruzamento ----------

const TITULOS = new Set(['DR', 'DRA', 'PROF', 'PROFA', 'GEN', 'CEL', 'MAL', 'ENG', 'PE', 'PRES', 'DES', 'MIN', 'CAP', 'TEN', 'SEN', 'DEP', 'VER', 'GOV', 'BRIG', 'ALM', 'COM']);
const semTitulos = (chave) => chave.split(' ').filter((p) => !TITULOS.has(p)).join(' ');

// A mesma rua? Aceita a diferença de um título ("Nilo Peçanha" e "Dr. Nilo Peçanha").
export function mesmaRua(a, b) {
  if (!a || !b) return false;
  if (a === b) return true;
  const sa = semTitulos(a);
  const sb = semTitulos(b);
  return sa.length >= 4 && sa === sb;
}

// Quanto um desligamento atinge o lugar: 'numero' | 'rua' (luz); 'bairro' | 'parte' (água); null se não atinge.
export function alcance(lugar, ev) {
  if (ev.servico === 'luz') {
    const { chave, numero } = normalizarEndereco(lugar.rua);
    const n = lugar.numero ?? numero;
    let melhor = null;
    for (const e of ev.enderecos ?? []) {
      if (!mesmaRua(chave, e.rua)) continue;
      if (n != null && e.numero === n) return 'numero';
      melhor = 'rua';
    }
    return melhor;
  }
  const b = (ev.bairrosAfetados ?? []).find((x) => x.chave === lugar.bairroChave);
  if (b) return b.parcial ? 'parte' : 'bairro';
  if (!(ev.bairrosAfetados ?? []).length && ev.bairroChave === lugar.bairroChave) return 'bairro';
  return null;
}

const FRASE_ALCANCE = {
  numero: 'seu número está na lista',
  rua: 'sua rua está na lista (seu número, não)',
  bairro: 'seu bairro está na região afetada',
  parte: 'pode afetar (parte do bairro)',
};

function quando(ev, agora) {
  const ref = ev.inicio ?? ev.fim;
  const dia = diaEmPoa(ref);
  const hoje = diaEmPoa(agora);
  const amanha = diaEmPoa(new Date(agora.getTime() + 24 * 3600 * 1000));
  const rotulo = dia === hoje ? 'hoje' : dia === amanha ? 'amanhã' : diaCurto(dia);
  return `${rotulo}, ${faixaDeHorario(ev)}`;
}

function linhaDoEvento(servico, ev, nivel, agora) {
  const falta = servico === 'luz' ? 'Sem luz' : 'Sem água';
  const partes = [];
  if (acontecendoAgora(ev, agora)) {
    partes.push(`${falta} agora`);
    if (ev.natureza === 'emergencial') partes.push('emergência');
    if (previsaoVencida(ev, agora)) partes.push(`previsão era ${hora(ev.fim)}`);
    else if (ev.fim) partes.push(`volta prevista ${hora(ev.fim)}`);
  } else {
    partes.push(`${falta} ${quando(ev, agora)}`);
  }
  partes.push(FRASE_ALCANCE[nivel]);
  return partes.join(' · ');
}

// Luz sem dados em dia: a linha do lugar leva ao site da CEEE (desligamentos programados).
const CONFIRA_NA_CEEE = { link: CEEE_LINKS[0].url, texto: 'Luz: sem dados em dia da CEEE · confira no site' };

function semDesligamento(servico, fonte, agora) {
  const nome = servico === 'luz' ? 'Luz' : 'Água';
  const sigla = servico === 'luz' ? 'CEEE' : 'DMAE';
  if (!fonte) return servico === 'luz' ? { estado: 'sem-dados', ...CONFIRA_NA_CEEE } : { estado: 'sem-dados', texto: `${nome}: ainda sem dados do ${sigla}` };
  if (!fonte.ok) {
    if (servico === 'luz') return { estado: 'sem-dados', ...CONFIRA_NA_CEEE };
    return { estado: 'sem-dados', texto: `${nome}: não foi possível checar agora (${sigla} fora do ar)` };
  }
  const hoje = diaEmPoa(agora);
  if (fonte.ultimaDataNaFonte && fonte.ultimaDataNaFonte < hoje && !fonte.desligamentos) {
    if (servico === 'luz') return { estado: 'sem-dados', ...CONFIRA_NA_CEEE };
    const [, m, d] = fonte.ultimaDataNaFonte.split('-');
    return { estado: 'sem-dados', texto: `${nome}: o ${sigla} não publica nada novo desde ${d}/${m}` };
  }
  return { estado: 'normal', texto: `${nome}: nenhum desligamento previsto` };
}

// Situação de um serviço num lugar: o desligamento mais urgente que o atinge (agora, senão o próximo).
function situacaoDoServico(servico, lugar, desligamentos, fonte, agora) {
  const atingem = desligamentos
    .filter((ev) => ev.servico === servico)
    .map((ev) => ({ ev, nivel: alcance(lugar, ev) }))
    .filter((x) => x.nivel)
    .sort((a, b) => {
      const ag = Number(acontecendoAgora(b.ev, agora)) - Number(acontecendoAgora(a.ev, agora));
      if (ag) return ag;
      return (a.ev.inicio ?? a.ev.fim ?? '').localeCompare(b.ev.inicio ?? b.ev.fim ?? '');
    });
  if (!atingem.length) return semDesligamento(servico, fonte, agora);
  const [primeiro] = atingem;
  const mais = atingem.length - 1;
  return {
    estado: acontecendoAgora(primeiro.ev, agora) ? 'agora' : 'previsto',
    certeza: primeiro.nivel,
    eventoId: primeiro.ev.id,
    texto: linhaDoEvento(servico, primeiro.ev, primeiro.nivel, agora) + (mais ? ` · e mais ${mais}` : ''),
    eventos: atingem.map((x) => x.ev.id),
  };
}

// { luz: situação | null, agua: situação | null } (null quando o lugar não acompanha aquele serviço)
export function situacaoDoLugar(lugar, dados, agora) {
  const deslig = dados?.desligamentos ?? [];
  return {
    luz: lugar.luz === false ? null : situacaoDoServico('luz', lugar, deslig, dados?.fontes?.ceee, agora),
    agua: lugar.agua === false ? null : situacaoDoServico('agua', lugar, deslig, dados?.fontes?.dmae, agora),
  };
}

// Ids dos desligamentos que atingem algum dos lugares (para o filtro "Seus lugares").
export function eventosDosLugares(lugares, desligamentos) {
  const ids = new Set();
  for (const ev of desligamentos) {
    for (const l of lugares) {
      if ((ev.servico === 'luz' && l.luz === false) || (ev.servico === 'agua' && l.agua === false)) continue;
      if (alcance(l, ev)) {
        ids.add(ev.id);
        break;
      }
    }
  }
  return ids;
}
