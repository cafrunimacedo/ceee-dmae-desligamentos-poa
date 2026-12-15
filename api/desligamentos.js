// Lista pública dos desligamentos de Porto Alegre (luz e água), com a situação de cada fonte.
// Em cache na CDN por 2 min, para os visitantes não lerem o Firestore a cada acesso.

import { montarResposta } from '../lib/servir.js';
import { criarArmazemFirestore, explicarErro } from '../lib/armazem.js';

export default async function handler(req, res) {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  try {
    const { status, corpo } = await montarResposta({ armazem: criarArmazemFirestore(), explicar: explicarErro });
    res.setHeader('Cache-Control', status === 200 ? 'public, max-age=0, s-maxage=120, stale-while-revalidate=600' : 'no-store');
    res.status(status).send(JSON.stringify(corpo));
  } catch (e) {
    console.error('desligamentos falhou', e);
    res.setHeader('Cache-Control', 'no-store');
    res.status(500).send(JSON.stringify({ ok: false, erro: explicarErro(e) }));
  }
}
