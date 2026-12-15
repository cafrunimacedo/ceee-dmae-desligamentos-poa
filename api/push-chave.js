// Chave pública do Web Push (o navegador precisa dela para ligar os avisos). Cria as chaves na primeira vez.
import { criarArmazemFirestore, explicarErro } from '../lib/armazem.js';
import { chavesVapid } from '../lib/push.js';

export default async function handler(req, res) {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  try {
    const { publicKey } = await chavesVapid(criarArmazemFirestore());
    res.setHeader('Cache-Control', 'public, max-age=3600, s-maxage=3600');
    res.status(200).send(JSON.stringify({ ok: true, publicKey }));
  } catch (e) {
    console.error('push-chave falhou', e);
    res.setHeader('Cache-Control', 'no-store');
    res.status(500).send(JSON.stringify({ ok: false, erro: explicarErro(e) }));
  }
}
