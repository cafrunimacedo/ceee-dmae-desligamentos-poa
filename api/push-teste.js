// Manda um aviso de teste para os aparelhos da pessoa logada. POST com "Authorization: Bearer <token do Firebase>".
import { criarArmazemFirestore, explicarErro, verificarToken, ErroConfiguracao } from '../lib/armazem.js';
import { chavesVapid, mandarParaAparelhos } from '../lib/push.js';

export async function testar({ armazem, autorizacao, verificar = verificarToken, enviar }) {
  const { uid } = await verificar(autorizacao);
  const inscricoes = await armazem.lerInscricoesDe(uid);
  if (!inscricoes.length) throw new ErroConfiguracao('SEM_APARELHO', 'nenhum aparelho com avisos ligados nesta conta');
  const vapid = await chavesVapid(armazem);
  const r = await mandarParaAparelhos({
    armazem, vapid, inscricoes, urgente: true,
    mensagem: { titulo: 'Aviso de teste', corpo: 'Tudo certo: este aparelho vai receber os avisos de desligamento.', url: '/', tag: 'teste' },
    ...(enviar ? { enviar } : {}),
  });
  return { aparelhos: inscricoes.length, ...r };
}

export default async function handler(req, res) {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') {
    res.status(405).send(JSON.stringify({ ok: false, erro: 'METODO: use POST' }));
    return;
  }
  try {
    const r = await testar({ armazem: criarArmazemFirestore(), autorizacao: req.headers.authorization });
    res.status(200).send(JSON.stringify({ ok: true, ...r }));
  } catch (e) {
    const codigo = e instanceof ErroConfiguracao && /^(SEM_LOGIN|LOGIN_INVALIDO)/.test(e.message) ? 401 : e instanceof ErroConfiguracao ? 400 : 500;
    if (codigo === 500) console.error('push-teste falhou', e);
    res.status(codigo).send(JSON.stringify({ ok: false, erro: explicarErro(e) }));
  }
}
