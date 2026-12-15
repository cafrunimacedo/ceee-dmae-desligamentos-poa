// Coleta as fontes, grava o retrato e manda os avisos. Chamada pelo GitHub Actions a cada 30 min.
// Pública, mas limitada: no máximo uma coleta a cada 10 min e uma rodada de avisos a cada 5 min.

import { coletar } from '../lib/coleta.js';
import { criarArmazemFirestore, explicarErro } from '../lib/armazem.js';
import { enviarAvisos } from '../lib/push.js';

// Qual deploy respondeu (para saber se uma variável nova da Vercel já está valendo).
function implantacao() {
  return {
    commit: (process.env.VERCEL_GIT_COMMIT_SHA || '').slice(0, 7) || null,
    deploy: process.env.VERCEL_URL || null,
  };
}

export default async function handler(req, res) {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  try {
    const armazem = criarArmazemFirestore();
    const resultado = await coletar({ armazem });
    // Avisos rodam mesmo quando a coleta foi pulada (outra acabou de coletar): o retrato atual é o que vale.
    let avisos;
    try {
      avisos = await enviarAvisos({ armazem, retrato: await armazem.lerAtual() });
    } catch (e) {
      console.error('avisos falharam', e);
      avisos = { rodou: false, erro: explicarErro(e) };
    }
    res.status(200).send(JSON.stringify({ ok: true, ...resultado, avisos, implantacao: implantacao() }, null, 2));
  } catch (e) {
    console.error('coletar falhou', e);
    res.status(500).send(JSON.stringify({ ok: false, erro: explicarErro(e), implantacao: implantacao() }, null, 2));
  }
}
