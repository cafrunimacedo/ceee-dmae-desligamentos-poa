// Confere o token de login do Firebase (ID token) sem firebase-admin/auth: RS256 com os certificados públicos do Google.
// (firebase-admin/auth puxa jwks-rsa → jose só-ESM, que a Vercel não carregou: o site caiu em 15/12/2026.)
// Regras: https://firebase.google.com/docs/auth/admin/verify-id-tokens#verify_id_tokens_using_a_third-party_jwt_library

import { createPublicKey, verify } from 'node:crypto';

const URL_CERTIFICADOS = 'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';
let cache = { ate: 0, certificados: null };

export async function buscarCertificadosGoogle(fetchImpl = fetch, agora = Date.now()) {
  if (cache.certificados && agora < cache.ate) return cache.certificados;
  const r = await fetchImpl(URL_CERTIFICADOS, { signal: AbortSignal.timeout(8000) });
  if (!r.ok) throw Object.assign(new Error(`certificados do Google responderam ${r.status}`), { code: 'CERTIFICADOS' });
  const certificados = await r.json();
  const maxAge = Number(/max-age=(\d+)/.exec(r.headers.get('cache-control') ?? '')?.[1] ?? 3600);
  cache = { ate: agora + maxAge * 1000, certificados };
  return certificados;
}

export function _limparCache() {
  cache = { ate: 0, certificados: null };
}

const b64url = (s) => Buffer.from(s, 'base64url');
function json(parte) {
  try {
    return JSON.parse(b64url(parte).toString('utf8'));
  } catch {
    return null;
  }
}

class TokenInvalido extends Error {
  constructor(motivo) {
    super(motivo);
    this.code = 'TOKEN_INVALIDO';
  }
}

// Devolve { uid, email } ou lança TokenInvalido com o motivo.
export async function verificarIdToken(token, { projectId, certificados, agora = Date.now() }) {
  const partes = String(token ?? '').split('.');
  if (partes.length !== 3) throw new TokenInvalido('formato de token inválido');
  const [h, p, assinatura] = partes;
  const cabecalho = json(h);
  const dados = json(p);
  if (!cabecalho || !dados) throw new TokenInvalido('token ilegível');
  if (cabecalho.alg !== 'RS256') throw new TokenInvalido(`algoritmo ${cabecalho.alg} não aceito`);
  const cert = certificados[cabecalho.kid];
  if (!cert) throw new TokenInvalido('chave do token desconhecida (kid)');

  const ok = verify('RSA-SHA256', Buffer.from(`${h}.${p}`), createPublicKey(cert), b64url(assinatura));
  if (!ok) throw new TokenInvalido('assinatura não confere');

  const s = Math.floor(agora / 1000);
  const folga = 60; // relógios diferentes
  if (dados.aud !== projectId) throw new TokenInvalido('token de outro projeto (aud)');
  if (dados.iss !== `https://securetoken.google.com/${projectId}`) throw new TokenInvalido('emissor errado (iss)');
  if (typeof dados.exp !== 'number' || dados.exp + folga < s) throw new TokenInvalido('token vencido (entre de novo)');
  if (typeof dados.iat !== 'number' || dados.iat - folga > s) throw new TokenInvalido('token emitido no futuro (iat)');
  if (typeof dados.auth_time === 'number' && dados.auth_time - folga > s) throw new TokenInvalido('auth_time no futuro');
  if (typeof dados.sub !== 'string' || !dados.sub || dados.sub.length > 128) throw new TokenInvalido('sem usuário (sub)');
  return { uid: dados.sub, email: dados.email ?? null };
}
