import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { verificarIdToken, buscarCertificadosGoogle, _limparCache } from '../lib/token.js';
import { verificarToken } from '../lib/armazem.js';

const PROJETO = 'ceee-dmae-desligamentos-poa';
const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const outra = generateKeyPairSync('rsa', { modulusLength: 2048 });
const CERTS = { k1: publicKey.export({ type: 'spki', format: 'pem' }) };
const AGORA = Date.parse('2026-12-15T17:00:00Z');
const s = Math.floor(AGORA / 1000);

function token(dados = {}, { kid = 'k1', alg = 'RS256', chave = privateKey } = {}) {
  const h = Buffer.from(JSON.stringify({ alg, kid, typ: 'JWT' })).toString('base64url');
  const p = Buffer.from(JSON.stringify({
    aud: PROJETO, iss: `https://securetoken.google.com/${PROJETO}`, sub: 'uid123', email: 'kaue@exemplo.com',
    iat: s - 100, exp: s + 3000, auth_time: s - 100, ...dados,
  })).toString('base64url');
  const a = sign('RSA-SHA256', Buffer.from(`${h}.${p}`), chave).toString('base64url');
  return `${h}.${p}.${a}`;
}
const verificar = (t) => verificarIdToken(t, { projectId: PROJETO, certificados: CERTS, agora: AGORA });

test('token válido devolve o usuário', async () => {
  assert.deepEqual(await verificar(token()), { uid: 'uid123', email: 'kaue@exemplo.com' });
});

test('token recusado, com o motivo', async () => {
  const casos = [
    [token({ aud: 'outro' }), /outro projeto/],
    [token({ iss: 'https://securetoken.google.com/outro' }), /emissor/],
    [token({ exp: s - 3600 }), /vencido/],
    [token({ iat: s + 3600 }), /futuro/],
    [token({ sub: '' }), /sem usuário/],
    [token({}, { kid: 'k9' }), /desconhecida/],
    [token({}, { chave: outra.privateKey }), /assinatura não confere/],
    [token({}, { alg: 'HS256' }), /HS256 não aceito/],
    ['a.b', /formato/],
    ['@@@.@@@.@@@', /ilegível/],
  ];
  for (const [t, motivo] of casos) await assert.rejects(verificar(t), motivo);
  // Mudar os dados depois de assinado.
  const [h, , a] = token().split('.');
  const p = Buffer.from(JSON.stringify({ aud: PROJETO, iss: `https://securetoken.google.com/${PROJETO}`, sub: 'admin', iat: s, exp: s + 100 })).toString('base64url');
  await assert.rejects(verificar(`${h}.${p}.${a}`), /assinatura/);
  // alg "none" sem assinatura
  const none = `${Buffer.from('{"alg":"none","kid":"k1"}').toString('base64url')}.${p}.`;
  await assert.rejects(verificar(none), /none não aceito/);
});

test('certificados do Google: cache pelo max-age e erro claro', async () => {
  _limparCache();
  let chamadas = 0;
  const f = async () => {
    chamadas++;
    return new Response(JSON.stringify(CERTS), { headers: { 'cache-control': 'public, max-age=600' } });
  };
  await buscarCertificadosGoogle(f, AGORA);
  await buscarCertificadosGoogle(f, AGORA + 500 * 1000);
  assert.equal(chamadas, 1);
  await buscarCertificadosGoogle(f, AGORA + 700 * 1000);
  assert.equal(chamadas, 2);
  _limparCache();
  await assert.rejects(buscarCertificadosGoogle(async () => new Response('', { status: 503 }), AGORA), /responderam 503/);
  _limparCache();
});

test('verificarToken (servidor): sem login, chave da conta de serviço, certificados, token', async () => {
  const env = { FIREBASE_SERVICE_ACCOUNT: JSON.stringify({ project_id: PROJETO, client_email: 'x@y', private_key: 'k' }) };
  const buscar = async () => CERTS;
  await assert.rejects(verificarToken(undefined, env, { buscar, agora: AGORA }), /^Error: SEM_LOGIN|SEM_LOGIN/);
  assert.deepEqual(await verificarToken(`Bearer ${token()}`, env, { buscar, agora: AGORA }), { uid: 'uid123', email: 'kaue@exemplo.com' });
  await assert.rejects(verificarToken(`Bearer ${token({ exp: s - 9999 })}`, env, { buscar, agora: AGORA }), (e) => /^LOGIN_INVALIDO: .*vencido/.test(e.message));
  await assert.rejects(verificarToken('Bearer x', env, { buscar: async () => { throw new Error('rede'); }, agora: AGORA }), (e) => /^CERTIFICADOS/.test(e.message));
  await assert.rejects(verificarToken('Bearer x', {}, { buscar, agora: AGORA }), (e) => /^FALTA_CONFIGURACAO/.test(e.message));
});

test('guarda: nada importa firebase-admin/auth (na Vercel ele derruba o site)', () => {
  for (const pasta of ['lib', 'api']) {
    for (const arq of readdirSync(new URL(`../${pasta}/`, import.meta.url))) {
      if (!arq.endsWith('.js')) continue;
      const codigo = readFileSync(new URL(`../${pasta}/${arq}`, import.meta.url), 'utf8');
      const semComentarios = codigo.replace(/\/\/.*$/gm, '');
      assert.ok(!/['"]firebase-admin\/auth['"]/.test(semComentarios), `${pasta}/${arq} importa firebase-admin/auth`);
    }
  }
});
