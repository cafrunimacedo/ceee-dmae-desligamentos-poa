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

export class ErroConfiguracao extends Error {
  constructor(codigo, mensagem) {
    super(`${codigo}: ${mensagem}`);
    this.codigo = codigo;
  }
}

let banco = null;

export function abrirFirestore(env = process.env) {
  if (banco) return banco;
  const bruto = env.FIREBASE_SERVICE_ACCOUNT;
  if (!bruto) throw new ErroConfiguracao('FALTA_CONFIGURACAO', 'a variável FIREBASE_SERVICE_ACCOUNT não está na Vercel');
  let conta;
  try {
    conta = JSON.parse(bruto);
  } catch {
    throw new ErroConfiguracao('CONFIGURACAO_INVALIDA', 'FIREBASE_SERVICE_ACCOUNT não é um JSON válido (copie o arquivo inteiro)');
  }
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
  };
}
