// Passo 7: apagar a conta (servidor) e a limpeza dos registros de avisos com mais de 30 dias.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import handler, { apagar } from '../api/apagar-conta.js';
import { enviarAvisos, GUARDAR_AVISOS_DIAS } from '../lib/push.js';
import { ErroConfiguracao } from '../lib/armazem.js';
import { criarArmazemFalso } from './apoio/armazem-falso.mjs';
import { respostaApi, AGORA } from './apoio/amostras.mjs';

const lugar = { apelido: 'Casa', rua: 'Rua X', numero: 1, bairroChave: 'ANCHIETA', luz: true, agua: true };
const aparelho = { endpoint: 'https://push.exemplo/1', p256dh: 'BP', auth: 'au', aparelho: 'Android' };
const verificar = async (cab) => {
  if (!cab) throw new ErroConfiguracao('SEM_LOGIN', 'falta o token de login (entre de novo)');
  if (cab !== 'Bearer de-u1') throw new ErroConfiguracao('LOGIN_INVALIDO', 'o token de login foi recusado');
  return { uid: 'u1' };
};

function duasPessoas() {
  return criarArmazemFalso({
    'users/u1': { criadoEm: 1 },
    'users/u1/lugares/a': lugar,
    'users/u1/lugares/b': { ...lugar, apelido: 'Mãe' },
    'users/u1/push/p1': aparelho,
    'avisos/u1_agua-1_novo': { uid: 'u1', eventoId: 'agua-1', tipo: 'novo', enviadoEm: '2026-12-14T10:00:00Z', apelidos: ['Casa'] },
    'users/u2/lugares/a': lugar,
    'users/u2/push/p1': aparelho,
    'avisos/u2_agua-1_novo': { uid: 'u2', eventoId: 'agua-1', tipo: 'novo', enviadoEm: '2026-12-14T10:00:00Z', apelidos: ['Casa'] },
    'retratos/atual': { ok: true },
  });
}

test('apagar conta: exige login e apaga só os dados da própria pessoa', async () => {
  const armazem = duasPessoas();
  await assert.rejects(apagar({ armazem, autorizacao: undefined, verificar }), /SEM_LOGIN/);
  await assert.rejects(apagar({ armazem, autorizacao: 'Bearer de-outro', verificar }), /LOGIN_INVALIDO/);
  assert.equal(Object.keys(armazem.docs).length, 9);

  const r = await apagar({ armazem, autorizacao: 'Bearer de-u1', verificar });
  assert.deepEqual(r, { lugares: 2, aparelhos: 1, avisos: 1 });
  assert.deepEqual(Object.keys(armazem.docs).sort(), ['avisos/u2_agua-1_novo', 'retratos/atual', 'users/u2/lugares/a', 'users/u2/push/p1']);
  // De novo: nada para apagar, sem erro.
  assert.deepEqual(await apagar({ armazem, autorizacao: 'Bearer de-u1', verificar }), { lugares: 0, aparelhos: 0, avisos: 0 });
});

test('apagar conta (rota): só POST; sem login responde 401 com o motivo', async () => {
  const resposta = () => {
    const r = { codigo: null, corpo: null, cabecalhos: {} };
    return Object.assign(r, {
      setHeader: (k, v) => (r.cabecalhos[k] = v),
      status(c) { r.codigo = c; return r; },
      send(c) { r.corpo = JSON.parse(c); return r; },
    });
  };
  const get = resposta();
  await handler({ method: 'GET', headers: {} }, get);
  assert.equal(get.codigo, 405);
  assert.equal(get.cabecalhos['Cache-Control'], 'no-store');

  const semLogin = resposta();
  await handler({ method: 'POST', headers: {} }, semLogin);
  assert.equal(semLogin.codigo, 401);
  assert.match(semLogin.corpo.erro, /^SEM_LOGIN: falta o token de login/);
});

test('rodada de avisos apaga registros com mais de 30 dias e mantém os recentes', async () => {
  assert.equal(GUARDAR_AVISOS_DIAS, 30);
  const dia = 24 * 3600 * 1000;
  const iso = (diasAtras) => new Date(AGORA.getTime() - diasAtras * dia).toISOString();
  const armazem = criarArmazemFalso({
    'avisos/u1_a_novo': { uid: 'u1', enviadoEm: iso(45) },
    'avisos/u1_b_novo': { uid: 'u1', enviadoEm: iso(31) },
    'avisos/u1_c_novo': { uid: 'u1', enviadoEm: iso(29) },
    'avisos/u1_d_novo': { uid: 'u1', enviadoEm: iso(1) },
  });
  const r = await enviarAvisos({ armazem, retrato: respostaApi(), agora: AGORA });
  assert.equal(r.registrosApagados, 2);
  assert.deepEqual(Object.keys(armazem.docs).filter((k) => k.startsWith('avisos/')).sort(), ['avisos/u1_c_novo', 'avisos/u1_d_novo']);

  // Se a limpeza falhar, os avisos seguem e o erro aparece no resumo.
  const quebrado = criarArmazemFalso();
  quebrado.apagarAvisosAntigos = async () => { throw new Error('índice faltando'); };
  const r2 = await enviarAvisos({ armazem: quebrado, retrato: respostaApi(), agora: AGORA });
  assert.equal(r2.rodou, true);
  assert.deepEqual(r2.erros, ['LIMPEZA: índice faltando']);
});
