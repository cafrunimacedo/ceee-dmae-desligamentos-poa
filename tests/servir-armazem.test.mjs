import { test } from 'node:test';
import assert from 'node:assert/strict';
import { montarResposta } from '../lib/servir.js';
import { explicarErro, abrirFirestore, ErroConfiguracao } from '../lib/armazem.js';
import { criarArmazemFalso } from './apoio/armazem-falso.mjs';

const AGORA = new Date('2026-12-15T14:30:00Z');
const retrato = (geradoEm) => ({ geradoEm, fontes: { dmae: { ok: true }, ceee: { ok: true } }, desligamentos: [{ id: 'agua-1' }] });

test('montarResposta: retrato novo é servido sem coletar', async () => {
  const armazem = criarArmazemFalso({ 'retratos/atual': retrato(new Date(AGORA - 5 * 60 * 1000).toISOString()) });
  let coletou = false;
  const r = await montarResposta({ armazem, agora: () => AGORA, coletar: async () => ((coletou = true), { coletou: true }) });
  assert.equal(r.status, 200);
  assert.equal(coletou, false);
  assert.equal(r.corpo.desligamentos.length, 1);
});

test('montarResposta: retrato velho dispara coleta e serve o novo', async () => {
  const armazem = criarArmazemFalso({ 'retratos/atual': retrato(new Date(AGORA - 40 * 60 * 1000).toISOString()) });
  const coletar = async ({ armazem: a }) => {
    await a.salvarRetrato(retrato(AGORA.toISOString()));
    return { coletou: true };
  };
  const r = await montarResposta({ armazem, agora: () => AGORA, coletar });
  assert.equal(r.corpo.geradoEm, AGORA.toISOString());
});

test('montarResposta: coleta falhou, serve o velho com aviso; sem nada, 503 com motivo', async () => {
  const velho = criarArmazemFalso({ 'retratos/atual': retrato('2026-12-15T10:00:00Z') });
  const falha = async () => {
    throw new Error('boom');
  };
  const r1 = await montarResposta({ armazem: velho, agora: () => AGORA, coletar: falha, explicar: (e) => `X: ${e.message}` });
  assert.equal(r1.status, 200);
  assert.equal(r1.corpo.avisoColeta, 'X: boom');

  const vazio = criarArmazemFalso();
  const r2 = await montarResposta({ armazem: vazio, agora: () => AGORA, coletar: falha, explicar: (e) => `X: ${e.message}` });
  assert.equal(r2.status, 503);
  assert.equal(r2.corpo.erro, 'X: boom');

  const r3 = await montarResposta({ armazem: vazio, agora: () => AGORA, coletar: async () => ({ coletou: false, motivo: 'EM_ANDAMENTO' }) });
  assert.equal(r3.status, 503);
  assert.match(r3.corpo.erro, /^SEM_DADOS_AINDA/);
});

test('abrirFirestore: chave ausente ou inválida dá motivo claro', () => {
  assert.throws(() => abrirFirestore({}), (e) => e instanceof ErroConfiguracao && /^FALTA_CONFIGURACAO/.test(e.message));
  assert.throws(() => abrirFirestore({ FIREBASE_SERVICE_ACCOUNT: '{nao e json' }), (e) => /^CONFIGURACAO_INVALIDA: .*JSON/.test(e.message));
  assert.throws(() => abrirFirestore({ FIREBASE_SERVICE_ACCOUNT: '{"a":1}' }), (e) => /^CONFIGURACAO_INVALIDA: .*conta de serviço/.test(e.message));
});

test('explicarErro traduz os erros mais comuns do Firestore', () => {
  assert.match(explicarErro(Object.assign(new Error('5 NOT_FOUND: The database (default) does not exist for project p'), { code: 5 })), /^FIRESTORE_NAO_CRIADO/);
  assert.match(explicarErro(Object.assign(new Error('7 PERMISSION_DENIED: Cloud Firestore API has not been used in project p'), { code: 7 })), /^API_DESLIGADA/);
  assert.match(explicarErro(Object.assign(new Error('7 PERMISSION_DENIED: Missing or insufficient permissions.'), { code: 7 })), /^SEM_PERMISSAO/);
  assert.match(explicarErro(new Error('invalid_grant: Invalid JWT Signature.')), /^CHAVE_INVALIDA/);
  assert.match(explicarErro(new Error('qualquer')), /^ERRO_INTERNO: qualquer/);
  assert.match(explicarErro(new ErroConfiguracao('FALTA_CONFIGURACAO', 'x')), /^FALTA_CONFIGURACAO: x/);
});
