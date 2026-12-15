import { test } from 'node:test';
import assert from 'node:assert/strict';
import { enviarAvisos, mandarParaAparelhos, chavesVapid } from '../lib/push.js';
import { testar } from '../api/push-teste.js';
import { ErroConfiguracao } from '../lib/armazem.js';
import { criarArmazemFalso } from './apoio/armazem-falso.mjs';
import { respostaApi, amostraDesligamentos, AGORA } from './apoio/amostras.mjs';

const evs = amostraDesligamentos();
const retrato = { ...respostaApi(), fontes: { dmae: { ok: true, itensNaFonte: 3 }, ceee: { ok: true, itensNaFonte: 3 } } };
const lugar = { apelido: 'Casa', rua: 'Av. Protásio Alves', numero: 100, bairroChave: 'ANCHIETA', luz: true, agua: true, criadoEm: 1, atualizadoEm: 1 };
const sub = (n) => ({ endpoint: `https://push.exemplo/${n}`, p256dh: 'BP' + n, auth: 'au' + n, aparelho: 'Android', criadoEm: 1 });

function cenario(extra = {}) {
  return criarArmazemFalso({
    'users/u1/lugares/a': lugar,
    'users/u1/push/p1': sub(1),
    'users/u1/push/p2': sub(2),
    'users/u2/lugares/b': { ...lugar, apelido: 'Outro', bairroChave: 'CRISTAL', rua: 'R Z' }, // nada atinge
    ...extra,
  });
}
function enviarFalso(respostas = {}) {
  const chamadas = [];
  const f = async (s, corpo, opcoes) => {
    chamadas.push({ endpoint: s.endpoint, corpo: JSON.parse(corpo), opcoes });
    const r = respostas[s.endpoint];
    if (r) throw Object.assign(new Error(r.msg ?? 'falhou'), { statusCode: r.status, body: r.body ?? '' });
    return { statusCode: 201 };
  };
  f.chamadas = chamadas;
  return f;
}

test('chaves VAPID: criadas uma vez e reaproveitadas', async () => {
  const a = criarArmazemFalso();
  const k1 = await chavesVapid(a);
  const k2 = await chavesVapid(a);
  assert.equal(k1.publicKey, k2.publicKey);
  assert.equal(k1.publicKey.length, 87);
  assert.ok(k1.privateKey);
});

test('enviarAvisos: manda para todos os aparelhos, registra e não repete', async () => {
  const armazem = cenario();
  const enviar = enviarFalso();
  const r = await enviarAvisos({ armazem, retrato, agora: AGORA, enviar });
  assert.equal(r.rodou, true);
  assert.equal(r.decididos, 2); // luz amanhã + água agora (São João)
  assert.equal(r.enviados, 2);
  assert.equal(r.entregues, 4); // 2 avisos × 2 aparelhos
  const titulos = [...new Set(enviar.chamadas.map((c) => c.corpo.titulo))].sort();
  assert.deepEqual(titulos, ['Casa: sem luz amanhã', 'Casa: sem água agora']);
  const urgente = enviar.chamadas.find((c) => c.corpo.titulo === 'Casa: sem água agora');
  assert.equal(urgente.opcoes.urgency, 'high');
  assert.equal(urgente.opcoes.vapidDetails.subject, 'https://ceee-dmae-desligamentos-poa.vercel.app');
  assert.match(urgente.corpo.url, /^\/\?abrir=agua-/);

  const registros = Object.keys(armazem.docs).filter((k) => k.startsWith('avisos/'));
  assert.equal(registros.length, 2);
  const reg = armazem.docs[registros.find((k) => k.includes('luz-'))];
  assert.deepEqual(reg.apelidos, ['Casa']);
  assert.deepEqual(Object.keys(reg.evento).sort(), ['fim', 'id', 'inicio', 'natureza', 'servico']);

  // 5 min depois a trava libera, mas nada é repetido.
  const depois = new Date(AGORA.getTime() + 6 * 60 * 1000);
  const r2 = await enviarAvisos({ armazem, retrato, agora: depois, enviar });
  assert.equal(r2.decididos, 0);
  assert.equal(enviar.chamadas.length, 4);
});

test('enviarAvisos: trava de 5 min e ninguém com avisos ligados', async () => {
  const armazem = cenario();
  await enviarAvisos({ armazem, retrato, agora: AGORA, enviar: enviarFalso() });
  const r = await enviarAvisos({ armazem, retrato, agora: new Date(AGORA.getTime() + 60 * 1000), enviar: enviarFalso() });
  assert.deepEqual([r.rodou, r.motivo], [false, 'RECENTE']);

  const sem = criarArmazemFalso({ 'users/u1/lugares/a': lugar });
  const r2 = await enviarAvisos({ armazem: sem, retrato, agora: AGORA, enviar: enviarFalso() });
  assert.equal(r2.motivo, 'NINGUEM_COM_AVISOS');
  assert.equal(Object.keys(sem.docs).filter((k) => k.startsWith('avisos/')).length, 0);
});

test('aparelho que não existe mais (410) é apagado; outros erros vêm com o motivo', async () => {
  const armazem = cenario();
  const enviar = enviarFalso({
    'https://push.exemplo/1': { status: 410, msg: 'Gone' },
    'https://push.exemplo/2': { status: 429, body: 'Too many requests' },
  });
  const r = await enviarAvisos({ armazem, retrato, agora: AGORA, enviar });
  assert.equal(r.inscricoesRemovidas, 1); // apagada no primeiro aviso; o segundo não tenta mais
  assert.equal(armazem.docs['users/u1/push/p1'], undefined);
  assert.ok(armazem.docs['users/u1/push/p2']);
  assert.match(r.erros[0], /^HTTP_429: Too many requests/);
});

test('outro envio já registrou o aviso: este não manda de novo', async () => {
  const armazem = cenario();
  const original = armazem.registrarAviso.bind(armazem);
  armazem.registrarAviso = async (chave, dados) => (chave.includes('luz-') ? false : original(chave, dados));
  const enviar = enviarFalso();
  const r = await enviarAvisos({ armazem, retrato, agora: AGORA, enviar });
  assert.equal(r.enviados, 1);
  assert.deepEqual([...new Set(enviar.chamadas.map((c) => c.corpo.titulo))], ['Casa: sem água agora']);
});

test('mandarParaAparelhos: erro de rede sem status', async () => {
  const armazem = criarArmazemFalso();
  const r = await mandarParaAparelhos({
    armazem, vapid: { publicKey: 'x', privateKey: 'y' }, inscricoes: [{ endpoint: 'e', keys: {}, caminho: 'c' }],
    mensagem: { titulo: 't' }, enviar: async () => { throw Object.assign(new Error('getaddrinfo ENOTFOUND'), { code: 'ENOTFOUND' }); },
  });
  assert.deepEqual(r, { entregues: 0, removidas: 0, erros: ['ENOTFOUND: getaddrinfo ENOTFOUND'], caminhosRemovidos: [] });
});

test('push-teste: exige login, exige aparelho, manda para os aparelhos da pessoa', async () => {
  const armazem = cenario();
  const verificar = async (cab) => {
    if (cab !== 'Bearer bom') throw new ErroConfiguracao('LOGIN_INVALIDO', 'o token de login foi recusado');
    return { uid: 'u1' };
  };
  await assert.rejects(testar({ armazem, autorizacao: 'Bearer ruim', verificar }), /LOGIN_INVALIDO/);
  const enviar = enviarFalso();
  const r = await testar({ armazem, autorizacao: 'Bearer bom', verificar, enviar });
  assert.deepEqual({ aparelhos: r.aparelhos, entregues: r.entregues }, { aparelhos: 2, entregues: 2 });
  assert.equal(enviar.chamadas[0].corpo.titulo, 'Aviso de teste');

  const semAparelho = criarArmazemFalso({ 'users/u1/lugares/a': lugar });
  await assert.rejects(testar({ armazem: semAparelho, autorizacao: 'Bearer bom', verificar, enviar }), /SEM_APARELHO/);
});
