// Coleta as fontes e grava o retrato. Chamada pelo GitHub Actions a cada 30 min.
// Pública, mas limitada: no máximo uma coleta a cada 10 min (as outras chamadas só dizem "RECENTE").

import { coletar } from '../lib/coleta.js';
import { criarArmazemFirestore, explicarErro } from '../lib/armazem.js';

export default async function handler(req, res) {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  try {
    const resultado = await coletar({ armazem: criarArmazemFirestore() });
    res.status(200).send(JSON.stringify({ ok: true, ...resultado }, null, 2));
  } catch (e) {
    console.error('coletar falhou', e);
    res.status(500).send(JSON.stringify({ ok: false, erro: explicarErro(e) }, null, 2));
  }
}
