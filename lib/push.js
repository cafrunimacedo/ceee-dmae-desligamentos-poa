// Envio dos avisos por Web Push. As chaves VAPID são criadas e guardadas pelo próprio servidor (controle/vapid).

import { decidirAvisos } from './avisos.js';

// web-push é carregado só quando precisa: um problema nele não pode derrubar a coleta nem o site.
let modulo = null;
async function webpush() {
  if (!modulo) {
    try {
      modulo = await import('web-push');
    } catch (e) {
      throw Object.assign(new Error(`não foi possível carregar web-push (${e?.code ?? ''} ${e?.message ?? e})`), { code: 'MODULO_WEB_PUSH' });
    }
  }
  return modulo;
}

export const ASSUNTO_VAPID = 'https://ceee-dmae-desligamentos-poa.vercel.app';
export const INTERVALO_AVISOS_MS = 5 * 60 * 1000;
const JANELA_REGISTRO_MS = 14 * 24 * 3600 * 1000;
// Registros de avisos enviados ficam 30 dias (mais que a janela acima) e depois são apagados.
export const GUARDAR_AVISOS_DIAS = 30;
const MAX_AVISOS_POR_RODADA = 300;

export async function chavesVapid(armazem) {
  const w = await webpush();
  return armazem.obterOuCriarVapid(() => w.generateVAPIDKeys());
}

// Manda uma mensagem para todos os aparelhos de uma pessoa. Inscrição vencida (404/410) é apagada.
export async function mandarParaAparelhos({ armazem, inscricoes, mensagem, vapid, urgente = false, enviar }) {
  enviar ??= (await webpush()).sendNotification;
  const r = { entregues: 0, removidas: 0, erros: [], caminhosRemovidos: [] };
  const corpo = JSON.stringify(mensagem);
  for (const sub of inscricoes) {
    try {
      await enviar({ endpoint: sub.endpoint, keys: sub.keys }, corpo, {
        TTL: urgente ? 3600 : 6 * 3600,
        urgency: urgente ? 'high' : 'normal',
        vapidDetails: { subject: ASSUNTO_VAPID, publicKey: vapid.publicKey, privateKey: vapid.privateKey },
        timeout: 10000,
      });
      r.entregues++;
    } catch (e) {
      if (e?.statusCode === 404 || e?.statusCode === 410) {
        await armazem.apagarInscricao(sub.caminho).catch(() => {});
        r.removidas++;
        r.caminhosRemovidos.push(sub.caminho);
      } else {
        r.erros.push(`${e?.statusCode ? `HTTP_${e.statusCode}` : e?.code ?? 'ERRO'}: ${String(e?.body || e?.message || e).slice(0, 200)}`);
      }
    }
  }
  return r;
}

// Só o necessário do desligamento para, mais tarde, avisar que ele saiu da lista.
function eventoResumido(ev) {
  return { id: ev.id, servico: ev.servico, natureza: ev.natureza, inicio: ev.inicio ?? null, fim: ev.fim ?? null };
}

// Rodada de avisos: decide, registra (sem repetir) e manda. Chamada depois de cada coleta agendada.
export async function enviarAvisos({ armazem, retrato, agora = new Date(), enviar }) {
  const resumo = { rodou: false, decididos: 0, enviados: 0, entregues: 0, inscricoesRemovidas: 0, erros: [] };
  if (!retrato) return { ...resumo, motivo: 'SEM_RETRATO' };
  if (!(await armazem.reservarAvisos(agora, INTERVALO_AVISOS_MS))) return { ...resumo, motivo: 'RECENTE' };
  resumo.rodou = true;
  // Limpeza: registros antigos não servem mais e guardam apelidos de lugares. Nunca atrapalha os avisos.
  try {
    resumo.registrosApagados = await armazem.apagarAvisosAntigos(new Date(agora.getTime() - GUARDAR_AVISOS_DIAS * 24 * 3600 * 1000).toISOString());
  } catch (e) {
    resumo.erros.push(`LIMPEZA: ${e?.message ?? e}`);
  }

  const [lugares, inscricoes, enviados] = await Promise.all([
    armazem.lerLugaresDeTodos(),
    armazem.lerInscricoes(),
    armazem.lerAvisosEnviados(new Date(agora.getTime() - JANELA_REGISTRO_MS).toISOString()),
  ]);
  if (!inscricoes.length) return { ...resumo, motivo: 'NINGUEM_COM_AVISOS' };

  const comInscricao = new Set(inscricoes.map((i) => i.uid));
  const avisos = decidirAvisos({ retrato, lugares, enviados, comInscricao, agora }).slice(0, MAX_AVISOS_POR_RODADA);
  resumo.decididos = avisos.length;
  if (!avisos.length) return resumo;

  const vapid = await chavesVapid(armazem);
  const removidas = new Set(); // aparelhos apagados nesta rodada não recebem os próximos avisos

  for (const a of avisos) {
    const registro = {
      uid: a.uid, eventoId: a.eventoId, tipo: a.tipo, enviadoEm: agora.toISOString(),
      evento: eventoResumido(a.evento), apelidos: a.apelidos ?? [],
    };
    if (!(await armazem.registrarAviso(a.chave, registro))) continue; // outro envio chegou antes
    for (const k of a.tambem) await armazem.registrarAviso(k, { ...registro, tipo: 'vespera' }).catch(() => {});
    resumo.enviados++;
    const r = await mandarParaAparelhos({
      armazem, vapid, enviar, urgente: a.urgente,
      inscricoes: inscricoes.filter((i) => i.uid === a.uid && !removidas.has(i.caminho)),
      mensagem: { titulo: a.titulo, corpo: a.corpo, url: a.url, tag: a.tag },
    });
    resumo.entregues += r.entregues;
    resumo.inscricoesRemovidas += r.removidas;
    r.caminhosRemovidos.forEach((c) => removidas.add(c));
    resumo.erros.push(...r.erros);
  }
  resumo.erros = resumo.erros.slice(0, 10);
  return resumo;
}
