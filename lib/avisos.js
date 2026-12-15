// Que avisos mandar agora. Lógica pura: recebe o retrato, os lugares, o registro do que já foi enviado e a hora.
//
// Tipos:
//   novo      um desligamento atinge um lugar da pessoa (inclusive emergência que começou agora)
//   vespera   lembrete a partir das 20h do dia anterior ao início (na primeira rodada depois disso)
//   removido  um desligamento já avisado saiu da lista antes de começar (cancelado ou adiado)
// Silêncio das 22h às 7h, menos para o que é urgente (acontecendo agora ou começa em até 3 h):
// o aviso não enviado fica para a próxima coleta depois das 7h.

import { alcance } from '../web/lugares.js';
import { acontecendoAgora, previsaoVencida, faixaDeHorario, hora, diaEmPoa, diaCurto } from '../web/logica.js';

export const SILENCIO_INICIO = 22;
export const SILENCIO_FIM = 7;
export const HORA_VESPERA = 20;
const URGENTE_MS = 3 * 3600 * 1000;

const FRASE = {
  numero: 'seu número está na lista',
  rua: 'sua rua está na lista',
  bairro: 'seu bairro está na região afetada',
  parte: 'pode afetar (parte do bairro)',
};
const FORCA = { numero: 4, bairro: 3, rua: 2, parte: 1 };

export function horaEmPoa(agora) {
  const p = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', hourCycle: 'h23' }).formatToParts(agora);
  return Number(p.find((x) => x.type === 'hour').value);
}

export function emSilencio(agora) {
  const h = horaEmPoa(agora);
  return h >= SILENCIO_INICIO || h < SILENCIO_FIM;
}

function urgente(ev, agora) {
  if (acontecendoAgora(ev, agora)) return true;
  return Boolean(ev.inicio && Date.parse(ev.inicio) - agora.getTime() <= URGENTE_MS);
}

function terminou(ev, agora) {
  if (ev.emExecucao) return false;
  const fim = ev.fim ?? ev.inicio;
  return fim ? Date.parse(fim) < agora.getTime() : true;
}

// 20h (Porto Alegre) do dia anterior ao início, em ms.
export function momentoDaVespera(inicioIso) {
  const dia = diaEmPoa(inicioIso);
  const [a, m, d] = dia.split('-').map(Number);
  return Date.UTC(a, m - 1, d - 1, HORA_VESPERA + 3, 0, 0); // UTC-3
}

function juntarNomes(nomes) {
  return nomes.length <= 1 ? nomes.join('') : `${nomes.slice(0, -1).join(', ')} e ${nomes.at(-1)}`;
}

function quandoCurto(ev, agora) {
  const ref = ev.inicio ?? ev.fim;
  const dia = diaEmPoa(ref);
  if (dia === diaEmPoa(agora)) return 'hoje';
  if (dia === diaEmPoa(new Date(agora.getTime() + 24 * 3600 * 1000))) return 'amanhã';
  return diaCurto(dia);
}

export const chaveDoAviso = (uid, eventoId, tipo) => `${uid}_${eventoId}_${tipo}`;

// Texto de um aviso. alvo = { apelidos: [...], nivel }
export function textoDoAviso(tipo, ev, alvo, agora) {
  const falta = ev.servico === 'luz' ? 'sem luz' : 'sem água';
  const quem = juntarNomes(alvo.apelidos);
  const frase = FRASE[alvo.nivel] ?? '';
  if (tipo === 'removido') {
    return {
      titulo: `${quem}: desligamento saiu da lista`,
      corpo: `O de ${quandoCurto(ev, agora)}, ${faixaDeHorario(ev)} (${ev.servico === 'luz' ? 'luz' : 'água'}) não aparece mais no site ${ev.servico === 'luz' ? 'da CEEE' : 'do DMAE'}. Pode ter sido cancelado ou adiado.`,
    };
  }
  if (tipo === 'vespera') {
    // Normalmente sai à noite ("Amanhã"); se a rodada da noite não aconteceu, sai depois das 7h do próprio dia ("Hoje").
    const dia = quandoCurto(ev, agora) === 'hoje' ? 'Hoje' : 'Amanhã';
    return { titulo: `${dia}: ${quem} ${falta}`, corpo: `${faixaDeHorario(ev)} · ${frase}` };
  }
  if (acontecendoAgora(ev, agora)) {
    const partes = [];
    if (ev.natureza === 'emergencial') partes.push('Emergência');
    if (previsaoVencida(ev, agora)) partes.push(`previsão era ${hora(ev.fim)}`);
    else if (ev.fim) partes.push(`volta prevista ${hora(ev.fim)}`);
    partes.push(frase);
    return { titulo: `${quem}: ${falta} agora`, corpo: partes.join(' · ') };
  }
  return { titulo: `${quem}: ${falta} ${quandoCurto(ev, agora)}`, corpo: `${faixaDeHorario(ev)} · ${frase}` };
}

// Quais lugares da pessoa um desligamento atinge, e com que certeza (a maior entre eles).
function alvoDoEvento(ev, lugaresDaPessoa) {
  const apelidos = [];
  let nivel = null;
  for (const l of lugaresDaPessoa) {
    if ((ev.servico === 'luz' && l.luz === false) || (ev.servico === 'agua' && l.agua === false)) continue;
    const n = alcance(l, ev);
    if (!n) continue;
    apelidos.push(l.apelido);
    if (!nivel || FORCA[n] > FORCA[nivel]) nivel = n;
  }
  return apelidos.length ? { apelidos, nivel } : null;
}

// Pode avisar que saiu da lista? Só se a fonte daquele serviço respondeu bem e trouxe dados.
function fonteConfiavel(retrato, servico) {
  const f = retrato?.fontes?.[servico === 'luz' ? 'ceee' : 'dmae'];
  return Boolean(f?.ok && (f.itensNaFonte ?? 0) > 0);
}

/**
 * @param retrato   retrato atual (lib/coleta.js)
 * @param lugares   [{ uid, apelido, rua, numero, bairroChave, luz, agua }]
 * @param enviados  Map(chave → { uid, eventoId, tipo, evento }) dos avisos já enviados (evento = cópia do desligamento no envio)
 * @param comInscricao  Set(uid) de quem tem pelo menos um aparelho com avisos ligados
 * @returns [{ chave, uid, eventoId, tipo, titulo, corpo, url, tag, urgente, evento, apelidos, tambem: [chaves] }]
 */
export function decidirAvisos({ retrato, lugares, enviados, comInscricao, agora }) {
  const silencio = emSilencio(agora);
  const avisos = [];
  const porPessoa = new Map();
  for (const l of lugares) {
    if (!comInscricao.has(l.uid)) continue;
    if (!porPessoa.has(l.uid)) porPessoa.set(l.uid, []);
    porPessoa.get(l.uid).push(l);
  }
  const atuais = new Map((retrato?.desligamentos ?? []).map((ev) => [ev.id, ev]));

  for (const [uid, seus] of porPessoa) {
    for (const ev of atuais.values()) {
      if (terminou(ev, agora)) continue;
      const alvo = alvoDoEvento(ev, seus);
      if (!alvo) continue;
      const kNovo = chaveDoAviso(uid, ev.id, 'novo');
      const kVespera = chaveDoAviso(uid, ev.id, 'vespera');
      const eUrgente = urgente(ev, agora);
      const vesperaJa = ev.inicio && agora.getTime() >= momentoDaVespera(ev.inicio) && !acontecendoAgora(ev, agora);

      if (!enviados.has(kNovo)) {
        if (silencio && !eUrgente) continue;
        avisos.push({
          chave: kNovo, uid, eventoId: ev.id, tipo: 'novo', urgente: eUrgente, evento: ev, apelidos: alvo.apelidos,
          // Se já é véspera, o aviso de novo vale pelo lembrete: não manda os dois.
          tambem: vesperaJa ? [kVespera] : [],
          ...textoDoAviso('novo', ev, alvo, agora),
        });
        continue;
      }
      if (vesperaJa && !enviados.has(kVespera) && !silencio) {
        avisos.push({ chave: kVespera, uid, eventoId: ev.id, tipo: 'vespera', urgente: false, evento: ev, apelidos: alvo.apelidos, tambem: [], ...textoDoAviso('vespera', ev, alvo, agora) });
      }
    }
  }

  // Saiu da lista: avisado como novo, não está mais no retrato, ainda ia começar (mais de 1 h), e a fonte é confiável.
  if (!silencio) {
    for (const reg of enviados.values()) {
      if (reg.tipo !== 'novo' || !porPessoa.has(reg.uid) || atuais.has(reg.eventoId)) continue;
      const ev = reg.evento;
      if (!ev?.inicio || Date.parse(ev.inicio) - agora.getTime() < 3600 * 1000) continue;
      if (!fonteConfiavel(retrato, ev.servico)) continue;
      const kRem = chaveDoAviso(reg.uid, reg.eventoId, 'removido');
      if (enviados.has(kRem)) continue;
      const alvo = { apelidos: reg.apelidos?.length ? reg.apelidos : ['Seu lugar'], nivel: null };
      avisos.push({ chave: kRem, uid: reg.uid, eventoId: reg.eventoId, tipo: 'removido', urgente: false, evento: ev, apelidos: alvo.apelidos, tambem: [], ...textoDoAviso('removido', ev, alvo, agora) });
    }
  }

  for (const a of avisos) {
    a.url = a.tipo === 'removido' ? '/' : `/?abrir=${encodeURIComponent(a.eventoId)}`;
    a.tag = `${a.eventoId}-${a.tipo}`;
  }
  return avisos;
}
