// Armazém no Firestore (firebase-admin). Só o servidor escreve; as regras negam tudo aos navegadores.
//
// Documentos:
//   controle/coleta   { emAndamentoDesde, ultimaColetaEm, ultimaOk, ultimoErro }
//   controle/agencia  { moduleVersion, apiVersion, achadaEm }
//   retratos/atual    retrato mais recente (ver lib/coleta.js → montarRetrato)
//   retratos/anterior o retrato antes do atual
//   historico/{AAAA-MM-DD}  resumo do dia por fonte (para ver quando a CEEE volta a ficar em dia)

import { initializeApp, getApps, cert } from 'firebase-admin/app';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { verificarIdToken, buscarCertificadosGoogle } from './token.js';

// Passo 5 (avisos):
//   controle/vapid           { publicKey, privateKey } chaves do Web Push, criadas pelo próprio servidor
//   controle/avisos          { ultimaEm } trava para não rodar os avisos mais de uma vez a cada 5 min
//   users/{uid}/push/{id}    { endpoint, p256dh, auth, aparelho, criadoEm } (gravado pelo navegador)
//   avisos/{uid_evento_tipo} { uid, eventoId, tipo, enviadoEm, evento, apelidos } registro do que já foi enviado

export class ErroConfiguracao extends Error {
  constructor(codigo, mensagem) {
    super(`${codigo}: ${mensagem}`);
    this.codigo = codigo;
  }
}

let banco = null;

// Troca quebras de linha de verdade dentro de textos JSON por "\n" (acontece ao copiar e colar a chave).
function escaparQuebrasEmTextos(s) {
  let saida = '';
  let emTexto = false;
  let escapando = false;
  for (const ch of s) {
    if (emTexto) {
      if (escapando) escapando = false;
      else if (ch === '\\') escapando = true;
      else if (ch === '"') emTexto = false;
      else if (ch === '\n') {
        saida += '\\n';
        continue;
      } else if (ch === '\r') continue;
    } else if (ch === '"') emTexto = true;
    saida += ch;
  }
  return saida;
}

// Lê a chave da conta de serviço, tolerando o que costuma estragar ao colar na Vercel:
// espaços, aspas em volta, quebras de linha dentro do private_key, ou o arquivo em base64.
export function lerContaDeServico(bruto) {
  let s = String(bruto ?? '').replace(/^﻿/, '').trim();
  if ((s.startsWith("'") && s.endsWith("'")) || (s.startsWith('"') && s.endsWith('"') && !s.startsWith('"{'))) {
    s = s.slice(1, -1).trim();
  }
  if (s.startsWith('"{')) {
    try {
      s = JSON.parse(s); // JSON colado como texto entre aspas
    } catch {
      /* segue */
    }
  }
  const tentativas = [s, escaparQuebrasEmTextos(s)];
  if (!s.startsWith('{') && /^[A-Za-z0-9+/=\s]+$/.test(s)) {
    try {
      tentativas.push(Buffer.from(s, 'base64').toString('utf8').trim());
    } catch {
      /* segue */
    }
  }
  let ultimoErro = null;
  for (const t of tentativas) {
    try {
      return JSON.parse(t);
    } catch (e) {
      ultimoErro = e;
    }
  }
  // A mesma chave colada duas vezes, uma atrás da outra: usa uma. Duas chaves diferentes: erro claro.
  for (const t of tentativas) {
    const objetos = separarObjetos(t);
    if (!objetos || objetos.length < 2) continue;
    const iguais = objetos.every((o) => JSON.stringify(o) === JSON.stringify(objetos[0]));
    if (iguais) return objetos[0];
    throw new ErroConfiguracao(
      'CHAVES_DIFERENTES',
      `FIREBASE_SERVICE_ACCOUNT tem ${objetos.length} chaves diferentes coladas uma atrás da outra; deixe só uma`
    );
  }
  throw new ErroConfiguracao('CONFIGURACAO_INVALIDA', `FIREBASE_SERVICE_ACCOUNT não é um JSON válido (${diagnosticoChave(s, ultimoErro)})`);
}

// "{...}{...}" ou "{...}\n{...}" → [obj, obj]. Devolve null se não for uma sequência de objetos JSON válidos.
function separarObjetos(s) {
  const objetos = [];
  let nivel = 0;
  let inicio = -1;
  let emTexto = false;
  let escapando = false;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (emTexto) {
      if (escapando) escapando = false;
      else if (ch === '\\') escapando = true;
      else if (ch === '"') emTexto = false;
      continue;
    }
    if (ch === '"') emTexto = true;
    else if (ch === '{') {
      if (nivel === 0) inicio = i;
      nivel++;
    } else if (ch === '}') {
      nivel--;
      if (nivel < 0) return null;
      if (nivel === 0) {
        try {
          objetos.push(JSON.parse(s.slice(inicio, i + 1)));
        } catch {
          return null;
        }
      }
    } else if (nivel === 0 && !/[\s,]/.test(ch)) {
      return null; // texto solto entre os objetos
    }
  }
  return nivel === 0 ? objetos : null;
}

// Pistas para achar o problema sem mostrar nada do conteúdo da chave.
function diagnosticoChave(s, erro) {
  const primeiro = s.slice(0, 1);
  const ultimo = s.slice(-1);
  const mostrar = (c) => (c === '' ? 'nada' : /[{}"'[\]]/.test(c) ? `"${c}"` : 'outro caractere');
  const posicao = /position (\d+)/i.exec(String(erro?.message))?.[1];
  const pistas = [
    `${s.length} caracteres`,
    `${s.split('\n').length} linhas`,
    `começa com ${mostrar(primeiro)}`,
    `termina com ${mostrar(ultimo)}`,
    s.includes('"private_key"') ? 'tem private_key' : 'sem private_key',
    s.includes('"client_email"') ? 'tem client_email' : 'sem client_email',
  ];
  if (posicao) pistas.push(`o erro está no caractere ${posicao}`);
  if (primeiro === '{' && ultimo !== '}') pistas.push('parece cortada no fim: copie o arquivo inteiro');
  return pistas.join(', ');
}

export function abrirFirestore(env = process.env) {
  if (banco) return banco;
  const bruto = env.FIREBASE_SERVICE_ACCOUNT;
  if (!bruto) throw new ErroConfiguracao('FALTA_CONFIGURACAO', 'a variável FIREBASE_SERVICE_ACCOUNT não está na Vercel');
  const conta = lerContaDeServico(bruto);
  if (!conta.project_id || !conta.private_key || !conta.client_email) {
    throw new ErroConfiguracao('CONFIGURACAO_INVALIDA', 'FIREBASE_SERVICE_ACCOUNT não parece a chave de uma conta de serviço');
  }
  const app = getApps()[0] ?? initializeApp({ credential: cert(conta), projectId: conta.project_id });
  banco = getFirestore(app);
  banco.settings({ preferRest: true, ignoreUndefinedProperties: true });
  return banco;
}

// Traduz erros do Firestore para o motivo real, em português.
export function explicarErro(e) {
  if (e instanceof ErroConfiguracao) return e.message;
  const codigo = e?.code;
  const msg = String(e?.message ?? e);
  if (codigo === 5 || /NOT_FOUND/.test(msg)) {
    if (/database .* does not exist|does not exist for project/i.test(msg)) {
      return 'FIRESTORE_NAO_CRIADO: o banco Firestore ainda não existe neste projeto (console do Firebase → Firestore Database → Create database)';
    }
    return `NAO_ENCONTRADO: ${msg}`;
  }
  if (codigo === 7 || /PERMISSION_DENIED/.test(msg)) {
    if (/has not been used|is disabled/i.test(msg)) return `API_DESLIGADA: a API do Firestore está desligada no projeto (${msg})`;
    return `SEM_PERMISSAO: a conta de serviço não pode usar o Firestore (${msg})`;
  }
  if (codigo === 16 || /UNAUTHENTICATED|invalid_grant|Invalid JWT/i.test(msg)) {
    return `CHAVE_INVALIDA: a chave da conta de serviço foi recusada; gere uma nova (${msg})`;
  }
  return `ERRO_INTERNO: ${msg}`;
}

export function criarArmazemFirestore(db = abrirFirestore()) {
  const coleta = db.doc('controle/coleta');
  const agencia = db.doc('controle/agencia');
  const atual = db.doc('retratos/atual');
  const anterior = db.doc('retratos/anterior');

  return {
    async reservarColeta(agora, { intervaloMinimoMs, reservaMs }) {
      return db.runTransaction(async (tx) => {
        const snap = await tx.get(coleta);
        const c = snap.exists ? snap.data() : {};
        const t = agora.getTime();
        if (c.emAndamentoDesde && t - Date.parse(c.emAndamentoDesde) < reservaMs) {
          return { ok: false, motivo: 'EM_ANDAMENTO', ultimaColetaEm: c.ultimaColetaEm ?? null };
        }
        if (c.ultimaColetaEm && t - Date.parse(c.ultimaColetaEm) < intervaloMinimoMs) {
          return { ok: false, motivo: 'RECENTE', ultimaColetaEm: c.ultimaColetaEm };
        }
        tx.set(coleta, { emAndamentoDesde: agora.toISOString() }, { merge: true });
        return { ok: true };
      });
    },

    async liberarColeta(agora, { ok, erro }) {
      await coleta.set({ emAndamentoDesde: null, ultimaColetaEm: agora.toISOString(), ultimaOk: ok, ultimoErro: erro ?? null }, { merge: true });
    },

    async lerAtual() {
      const snap = await atual.get();
      return snap.exists ? snap.data() : null;
    },

    async salvarRetrato(retrato) {
      await db.runTransaction(async (tx) => {
        const snap = await tx.get(atual);
        if (snap.exists) tx.set(anterior, snap.data());
        tx.set(atual, retrato);
      });
    },

    async lerVersaoAgencia() {
      const snap = await agencia.get();
      return snap.exists ? snap.data() : null;
    },

    async salvarVersaoAgencia(versao) {
      await agencia.set(versao);
    },

    async registrarHistorico(dia, dados) {
      await db.doc(`historico/${dia}`).set({ ...dados, execucoes: FieldValue.increment(1) }, { merge: true });
    },

    // ---------- Avisos ----------

    async obterOuCriarVapid(gerar) {
      const ref = db.doc('controle/vapid');
      return db.runTransaction(async (tx) => {
        const snap = await tx.get(ref);
        if (snap.exists && snap.data().publicKey && snap.data().privateKey) return snap.data();
        const chaves = { ...gerar(), criadaEm: new Date().toISOString() };
        tx.set(ref, chaves);
        return chaves;
      });
    },

    async reservarAvisos(agora, intervaloMs) {
      const ref = db.doc('controle/avisos');
      return db.runTransaction(async (tx) => {
        const snap = await tx.get(ref);
        const ultima = snap.exists ? snap.data().ultimaEm : null;
        if (ultima && agora.getTime() - Date.parse(ultima) < intervaloMs) return false;
        tx.set(ref, { ultimaEm: agora.toISOString() }, { merge: true });
        return true;
      });
    },

    async lerLugaresDeTodos() {
      const snap = await db.collectionGroup('lugares').get();
      return snap.docs.filter((d) => d.ref.parent.parent?.parent?.id === 'users').map((d) => ({ uid: d.ref.parent.parent.id, id: d.id, ...d.data() }));
    },

    async lerInscricoes() {
      const snap = await db.collectionGroup('push').get();
      return snap.docs
        .filter((d) => d.ref.parent.parent?.parent?.id === 'users')
        .map((d) => ({ uid: d.ref.parent.parent.id, caminho: d.ref.path, endpoint: d.data().endpoint, keys: { p256dh: d.data().p256dh, auth: d.data().auth } }));
    },

    async lerInscricoesDe(uid) {
      const snap = await db.collection(`users/${uid}/push`).get();
      return snap.docs.map((d) => ({ uid, caminho: d.ref.path, endpoint: d.data().endpoint, keys: { p256dh: d.data().p256dh, auth: d.data().auth } }));
    },

    async lerAvisosEnviados(desdeIso) {
      const snap = await db.collection('avisos').where('enviadoEm', '>=', desdeIso).get();
      return new Map(snap.docs.map((d) => [d.id, d.data()]));
    },

    // Cria o registro; devolve false se já existia (outro envio chegou antes).
    async registrarAviso(chave, dados) {
      try {
        await db.doc(`avisos/${chave}`).create(dados);
        return true;
      } catch (e) {
        if (e?.code === 6 || /ALREADY_EXISTS/.test(String(e?.message))) return false;
        throw e;
      }
    },

    async apagarInscricao(caminho) {
      await db.doc(caminho).delete();
    },

    // Registros de avisos com mais de alguns dias: não servem mais para evitar repetição. Apaga em lotes.
    async apagarAvisosAntigos(antesDeIso, limite = 300) {
      const snap = await db.collection('avisos').where('enviadoEm', '<', antesDeIso).limit(limite).get();
      if (snap.empty) return 0;
      const lote = db.batch();
      for (const d of snap.docs) lote.delete(d.ref);
      await lote.commit();
      return snap.size;
    },

    // "Apagar minha conta": lugares, aparelhos, o documento da pessoa e os registros de avisos dela.
    async apagarConta(uid) {
      const refs = [];
      for (const sub of ['lugares', 'push']) {
        const snap = await db.collection(`users/${uid}/${sub}`).get();
        refs.push(...snap.docs.map((d) => d.ref));
      }
      const avisos = await db.collection('avisos').where('uid', '==', uid).get();
      refs.push(...avisos.docs.map((d) => d.ref), db.doc(`users/${uid}`));
      for (let i = 0; i < refs.length; i += 400) {
        const lote = db.batch();
        for (const r of refs.slice(i, i + 400)) lote.delete(r);
        await lote.commit();
      }
      return { lugares: refs.filter((r) => r.parent.id === 'lugares').length, aparelhos: refs.filter((r) => r.parent.id === 'push').length, avisos: avisos.size };
    },
  };
}

// Confere o token de login do Firebase mandado pelo navegador. Devolve { uid, email } ou lança erro com motivo.
// Feito à mão (lib/token.js), sem firebase-admin/auth: na Vercel ele não carrega (jwks-rsa → jose só-ESM).
export async function verificarToken(cabecalho, env = process.env, { buscar = buscarCertificadosGoogle, agora = Date.now() } = {}) {
  const token = /^Bearer\s+(.+)$/i.exec(cabecalho ?? '')?.[1];
  if (!token) throw new ErroConfiguracao('SEM_LOGIN', 'falta o token de login (entre de novo)');
  if (!env.FIREBASE_SERVICE_ACCOUNT) throw new ErroConfiguracao('FALTA_CONFIGURACAO', 'a variável FIREBASE_SERVICE_ACCOUNT não está na Vercel');
  const { project_id: projectId } = lerContaDeServico(env.FIREBASE_SERVICE_ACCOUNT);
  let certificados;
  try {
    certificados = await buscar(undefined, agora);
  } catch (e) {
    throw new ErroConfiguracao('CERTIFICADOS', `não foi possível buscar os certificados do Google (${e?.message ?? e})`);
  }
  try {
    return await verificarIdToken(token, { projectId, certificados, agora });
  } catch (e) {
    throw new ErroConfiguracao('LOGIN_INVALIDO', `o token de login foi recusado (${e?.message ?? e})`);
  }
}
