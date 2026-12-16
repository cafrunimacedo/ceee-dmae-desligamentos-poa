// Lógica das telas, sem DOM: agrupar por dia, formatar horários, buscar, explicar a situação das fontes.
// Roda no navegador e no Node (testes).

const FUSO = 'America/Sao_Paulo';

// ---------- Datas e horas ----------

export function diaEmPoa(dataOuIso) {
  const d = typeof dataOuIso === 'string' ? new Date(dataOuIso) : dataOuIso;
  return d.toLocaleDateString('sv-SE', { timeZone: FUSO }); // AAAA-MM-DD
}

function partesHora(iso) {
  const p = new Intl.DateTimeFormat('pt-BR', { timeZone: FUSO, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(iso));
  return { h: Number(p.find((x) => x.type === 'hour').value), m: Number(p.find((x) => x.type === 'minute').value) };
}

// "09:30" → "9h30"; "06:00" → "6h"
export function hora(iso) {
  const { h, m } = partesHora(iso);
  return m ? `${h}h${String(m).padStart(2, '0')}` : `${h}h`;
}

// "ter, 15/12"
export function diaCurto(diaIso) {
  const [a, m, d] = diaIso.split('-').map(Number);
  const data = new Date(Date.UTC(a, m - 1, d, 15));
  const semana = new Intl.DateTimeFormat('pt-BR', { timeZone: FUSO, weekday: 'short' }).format(data).replace('.', '');
  return `${semana}, ${String(d).padStart(2, '0')}/${String(m).padStart(2, '0')}`;
}

function somarDias(diaIso, n) {
  const [a, m, d] = diaIso.split('-').map(Number);
  return new Date(Date.UTC(a, m - 1, d + n, 15)).toISOString().slice(0, 10);
}

export function tituloDoDia(diaIso, agora) {
  const hoje = diaEmPoa(agora);
  if (diaIso === hoje) return `Hoje · ${diaCurto(diaIso)}`;
  if (diaIso === somarDias(hoje, 1)) return `Amanhã · ${diaCurto(diaIso)}`;
  if (diaIso < hoje) return `Desde ${diaCurto(diaIso)}`;
  return diaCurto(diaIso);
}

function ddmm(diaIso) {
  const [, m, d] = diaIso.split('-');
  return `${d}/${m}`;
}

// ---------- Situação de um desligamento ----------

export function acontecendoAgora(ev, agora) {
  if (ev.emExecucao) return true;
  const t = agora.getTime();
  return Boolean(ev.inicio && ev.fim && Date.parse(ev.inicio) <= t && t < Date.parse(ev.fim));
}

export function previsaoVencida(ev, agora) {
  return Boolean(ev.emExecucao && ev.fim && Date.parse(ev.fim) < agora.getTime());
}

// "6h – 8h", "16/12 22h – 17/12 4h", "Início não informado · volta prevista 14h20"
export function faixaDeHorario(ev) {
  if (!ev.inicio && !ev.fim) return 'Horário não informado';
  if (!ev.inicio) return `Início não informado · volta prevista ${hora(ev.fim)}`;
  if (!ev.fim) return `A partir de ${hora(ev.inicio)} · fim não informado`;
  const di = diaEmPoa(ev.inicio);
  const df = diaEmPoa(ev.fim);
  if (di === df) return `${hora(ev.inicio)} – ${hora(ev.fim)}`;
  return `${ddmm(di)} ${hora(ev.inicio)} – ${ddmm(df)} ${hora(ev.fim)}`;
}

// ---------- Agrupar ----------

// Em execução (ou entre início e fim) vai para "Agora"; o resto, pelo dia do início (ou do fim, se não há início).
export function agruparPorDia(eventos, agora) {
  const grupos = new Map();
  const ordem = (e) => e.inicio ?? e.fim ?? '';
  const ordenados = [...eventos].sort((a, b) => ordem(a).localeCompare(ordem(b)));
  for (const ev of ordenados) {
    const chave = acontecendoAgora(ev, agora) ? 'agora' : diaEmPoa(ev.inicio ?? ev.fim);
    if (!grupos.has(chave)) grupos.set(chave, []);
    grupos.get(chave).push(ev);
  }
  const chaves = [...grupos.keys()].sort((a, b) => (a === 'agora' ? -1 : b === 'agora' ? 1 : a.localeCompare(b)));
  return chaves.map((chave) => ({
    chave,
    titulo: chave === 'agora' ? 'Agora' : tituloDoDia(chave, agora),
    eventos: grupos.get(chave),
  }));
}

// ---------- Textos dos cartões ----------

const TIPOS_RUA = { R: 'Rua', AV: 'Av.', EST: 'Estrada', ET: 'Estrada', TV: 'Travessa', AL: 'Alameda', PC: 'Praça', BC: 'Beco', LG: 'Largo', ROD: 'Rodovia', ACS: 'Acesso', PSG: 'Passagem' };
const MINUSCULAS = new Set(['de', 'da', 'do', 'das', 'dos', 'e']);

export function emTitulo(texto) {
  return String(texto ?? '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
    .split(' ')
    .map((p, i) => (i > 0 && MINUSCULAS.has(p) ? p : p.replace(/^\p{L}/u, (c) => c.toUpperCase())))
    .join(' ');
}

// "AV PROTASIO ALVES, 100" → "Av. Protasio Alves, 100"
export function enderecoBonito(texto) {
  const s = String(texto ?? '').trim().replace(/\.(?=\p{L})/gu, '. ');
  const m = /^(R|AV|EST|ET|TV|AL|PC|BC|LG|ROD|ACS|PSG)\.?\s+(.*)$/i.exec(s);
  if (!m) return emTitulo(s);
  return `${TIPOS_RUA[m[1].toUpperCase()]} ${emTitulo(m[2])}`;
}

function semNumero(texto) {
  return String(texto ?? '').replace(/,?\s*\d+\s*[A-Z]?\s*$/i, '').trim();
}

export function ruasDoEvento(ev) {
  return [...new Set((ev.enderecos ?? []).map((e) => enderecoBonito(semNumero(e.texto))))];
}

export function tituloDoEvento(ev) {
  if (ev.servico === 'agua') return ev.bairroNome || emTitulo(ev.bairro) || 'Bairro não informado';
  const ruas = ruasDoEvento(ev);
  if (!ruas.length) return 'Endereços não informados';
  if (ruas.length === 1) return ruas[0];
  return `${ruas[0]} e mais ${ruas.length - 1} ${ruas.length - 1 === 1 ? 'rua' : 'ruas'}`;
}

export function resumoDoEvento(ev, max = 4) {
  if (ev.servico === 'agua') {
    const nomes = [...(ev.bairrosAfetados ?? []).map((b) => b.nome + (b.parcial ? ' (parte)' : '')), ...(ev.regioesSemBairro ?? [])];
    if (!nomes.length) return ev.regioesTexto || '';
    const lista = nomes.length > max ? `${nomes.slice(0, max).join(', ')} e mais ${nomes.length - max}` : nomes.join(', ');
    return `Afeta ${nomes.length === 1 ? '' : `${nomes.length} áreas: `}${lista}`;
  }
  const n = ev.enderecos?.length ?? 0;
  return `${n} ${n === 1 ? 'endereço' : 'endereços'} · bairro não informado pela CEEE`;
}

// ---------- Busca ----------

const EXPANSOES = {
  R: ['RUA'], RUA: ['R'], AV: ['AVENIDA'], AVENIDA: ['AV'], EST: ['ESTRADA', 'ET'], ET: ['ESTRADA', 'EST'], ESTRADA: ['EST', 'ET'],
  TV: ['TRAVESSA'], TRAVESSA: ['TV'], AL: ['ALAMEDA'], PC: ['PRACA'], PRACA: ['PC'],
  DR: ['DOUTOR'], DRA: ['DOUTORA'], PROF: ['PROFESSOR'], PROFA: ['PROFESSORA'], GEN: ['GENERAL'], CEL: ['CORONEL'],
  MAL: ['MARECHAL'], ENG: ['ENGENHEIRO'], PE: ['PADRE'], STA: ['SANTA'], STO: ['SANTO'], PRES: ['PRESIDENTE'],
  DES: ['DESEMBARGADOR'], CAP: ['CAPITAO'], TEN: ['TENENTE'], SEN: ['SENADOR'], DEP: ['DEPUTADO'], VER: ['VEREADOR'],
  JD: ['JARDIM'], PQ: ['PARQUE'], VL: ['VILA'],
};
const IGNORAR = new Set(['DE', 'DA', 'DO', 'DAS', 'DOS', 'E', 'N', 'NO', 'NA', 'NUM', 'NUMERO']);

export function normalizarBusca(s) {
  return String(s ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, ' ')
    .trim();
}

function palavras(s) {
  return normalizarBusca(s).split(' ').filter(Boolean);
}

export function textoDeBusca(ev) {
  const partes = [ev.bairroNome, ev.bairro, ev.local, ev.regioesTexto, ...(ev.regioesSemBairro ?? [])];
  for (const b of ev.bairrosAfetados ?? []) partes.push(b.nome);
  for (const e of ev.enderecos ?? []) partes.push(e.texto, e.rua);
  const conjunto = new Set();
  for (const p of partes) {
    for (const w of palavras(p)) {
      conjunto.add(w);
      for (const x of EXPANSOES[w] ?? []) conjunto.add(x);
    }
  }
  return conjunto;
}

// Cada palavra da busca precisa aparecer no desligamento (no começo de alguma palavra; números inteiros).
export function casaBusca(ev, consulta, cache = null) {
  const termos = palavras(consulta).filter((w) => !IGNORAR.has(w));
  if (!termos.length) return true;
  const conjunto = cache?.get(ev.id) ?? textoDeBusca(ev);
  if (cache && !cache.has(ev.id)) cache.set(ev.id, conjunto);
  const lista = [...conjunto];
  return termos.every((t) => (/^\d+$/.test(t) ? conjunto.has(t) : lista.some((w) => w.startsWith(t))));
}

// Endereços de um desligamento de luz que batem com a busca (para mostrar no cartão).
export function enderecosQueCasam(ev, consulta) {
  const termos = palavras(consulta).filter((w) => !IGNORAR.has(w));
  if (!termos.length || !ev.enderecos) return [];
  return ev.enderecos.filter((e) => casaBusca({ id: null, enderecos: [e] }, consulta)).map((e) => enderecoBonito(e.texto));
}

// ---------- Fontes ----------

const NOME_FONTE = { dmae: 'Água (DMAE)', ceee: 'Luz (CEEE)' };

// Páginas oficiais da CEEE para a luz. Ficam atrás de uma proteção contra robôs: o servidor do app não lê,
// mas a pessoa abre no próprio navegador.
export const CEEE_LINKS = [
  { chave: 'programados', texto: 'Desligamentos programados', url: 'https://ceee.equatorialenergia.com.br/desligamento-programado/' },
  { chave: 'faltas', texto: 'Mapa de faltas de luz', url: 'https://ceee.equatorialenergia.com.br/monitoramento-de-interrupcoes/' },
];

// A luz está sem dados em dia? (A fonte que o app lê não traz nada atual, ou caiu sem nada guardado.)
// Quando está, o app manda a pessoa para o site da CEEE e avisa que os avisos de luz estão parados.
export function luzSemDados(fontes, agora) {
  const f = fontes?.ceee;
  if (!f) return true;
  if (f.desligamentos) return false;
  if (!f.ok) return true;
  return Boolean(f.ultimaDataNaFonte && f.ultimaDataNaFonte < diaEmPoa(agora));
}

// Uma linha por fonte: { fonte, nivel: 'ok'|'aviso'|'erro', texto, links? } (links: páginas oficiais para conferir)
export function situacaoDasFontes(fontes, agora) {
  const hoje = diaEmPoa(agora);
  return ['dmae', 'ceee'].map((fonte) => {
    const f = fontes?.[fonte];
    const nome = NOME_FONTE[fonte];
    if (!f) return { fonte, nivel: 'erro', texto: `${nome}: ainda sem dados.`, ...(fonte === 'ceee' ? { links: CEEE_LINKS } : {}) };
    if (!f.ok) {
      const desde = f.dadosDe ? ` Mostrando dados de ${hora(f.dadosDe)}${diaEmPoa(f.dadosDe) !== hoje ? ` de ${ddmm(diaEmPoa(f.dadosDe))}` : ''}.` : '';
      const s = { fonte, nivel: 'erro', texto: `${nome}: não foi possível ler o site às ${hora(f.lidoEm)} (${f.erro}).${desde}` };
      return fonte === 'ceee' && luzSemDados(fontes, agora) ? { ...s, links: CEEE_LINKS } : s;
    }
    if (f.ultimaDataNaFonte && f.ultimaDataNaFonte < hoje && !f.desligamentos) {
      return {
        fonte,
        nivel: 'aviso',
        texto: `${nome}: a CEEE não publica dados de luz que o app consiga ler (o mais recente é de ${ddmm(f.ultimaDataNaFonte)}). Por isso, os avisos de luz estão parados. Veja no site da CEEE:`,
        links: CEEE_LINKS,
      };
    }
    const n = f.desligamentos ?? 0;
    return { fonte, nivel: 'ok', texto: `${nome}: ${n === 0 ? 'nenhum desligamento previsto' : `${n} ${n === 1 ? 'desligamento' : 'desligamentos'}`}.` };
  });
}
