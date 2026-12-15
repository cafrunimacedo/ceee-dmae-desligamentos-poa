// O que /api/desligamentos devolve. Se o retrato estiver velho, tenta coletar antes (respeitando a trava).

import { coletar as coletarPadrao } from './coleta.js';

export const RETRATO_VELHO_MS = 15 * 60 * 1000;

export async function montarResposta({ armazem, coletar = coletarPadrao, agora = () => new Date(), explicar = (e) => e.message }) {
  let atual = await armazem.lerAtual();
  let avisoColeta = null;

  const idade = atual ? agora().getTime() - Date.parse(atual.geradoEm) : Infinity;
  if (idade > RETRATO_VELHO_MS) {
    try {
      const r = await coletar({ armazem });
      if (r.coletou) atual = await armazem.lerAtual();
    } catch (e) {
      avisoColeta = explicar(e);
    }
  }

  if (!atual) {
    return { status: 503, corpo: { ok: false, erro: avisoColeta ?? 'SEM_DADOS_AINDA: a primeira coleta ainda não terminou' } };
  }
  return {
    status: 200,
    corpo: {
      ok: true,
      geradoEm: atual.geradoEm,
      fontes: atual.fontes,
      desligamentos: atual.desligamentos,
      ...(avisoColeta ? { avisoColeta } : {}),
    },
  };
}
