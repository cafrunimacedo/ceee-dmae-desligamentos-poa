// Coleta as fontes e grava o retrato. Chamada pelo GitHub Actions a cada 30 min.
// Pública, mas limitada: no máximo uma coleta a cada 10 min (as outras chamadas só dizem "RECENTE").

import { coletar } from '../lib/coleta.js';
import { criarArmazemFirestore, explicarErro } from '../lib/armazem.js';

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
    const resultado = await coletar({ armazem: criarArmazemFirestore() });
    res.status(200).send(JSON.stringify({ ok: true, ...resultado, implantacao: implantacao() }, null, 2));
  } catch (e) {
    console.error('coletar falhou', e);
    res.status(500).send(JSON.stringify({ ok: false, erro: explicarErro(e), implantacao: implantacao() }, null, 2));
  }
}
