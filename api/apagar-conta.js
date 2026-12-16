// "Apagar minha conta": apaga tudo o que o app guarda da pessoa logada (lugares, aparelhos com avisos e
// registros de avisos). POST com "Authorization: Bearer <token do Firebase>". O login do Google em si
// (Firebase Authentication) é apagado depois pelo navegador, com deleteUser.
import { criarArmazemFirestore, explicarErro, verificarToken, ErroConfiguracao } from '../lib/armazem.js';

export async function apagar({ armazem, autorizacao, verificar = verificarToken }) {
  const { uid } = await verificar(autorizacao);
  return armazem.apagarConta(uid);
}

export default async function handler(req, res) {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') {
    res.status(405).send(JSON.stringify({ ok: false, erro: 'METODO: use POST' }));
    return;
  }
  try {
    // Primeiro o login (sem login, nem abre o banco), depois apaga.
    const usuario = await verificarToken(req.headers.authorization);
    const apagados = await apagar({ armazem: criarArmazemFirestore(), autorizacao: req.headers.authorization, verificar: async () => usuario });
    res.status(200).send(JSON.stringify({ ok: true, apagados }));
  } catch (e) {
    const codigo = e instanceof ErroConfiguracao && /^(SEM_LOGIN|LOGIN_INVALIDO)/.test(e.message) ? 401 : e instanceof ErroConfiguracao ? 400 : 500;
    if (codigo === 500) console.error('apagar-conta falhou', e);
    res.status(codigo).send(JSON.stringify({ ok: false, erro: explicarErro(e) }));
  }
}
