// Firestore falso em memória para os testes de tela. Aplica as mesmas regras de firestore.rules
// para users/{uid}/lugares/{id} e nega todo o resto. Estado em window.__fs:
//   docs: { 'users/uid/lugares/id': {...} }, negarTudo: true para simular erro de permissão.
const S = (window.__fs ||= { docs: structuredClone(window.__testeDocs || {}), listeners: [], negarTudo: false, seq: 0 });
const SENTINELA = { __tsServidor: true };

class FirebaseError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
    this.name = 'FirebaseError';
  }
}
const negado = () => new FirebaseError('permission-denied', 'Missing or insufficient permissions.');
const espera = () => new Promise((r) => setTimeout(r, 25));

class Timestamp {
  constructor(ms) { this.ms = ms; }
  toMillis() { return this.ms; }
  isEqual(o) { return o instanceof Timestamp && o.ms === this.ms; }
}

export function getFirestore(app) {
  return { app, __db: true };
}
export function serverTimestamp() {
  return SENTINELA;
}
const juntar = (...partes) => partes.flatMap((p) => String(p).split('/')).filter(Boolean).join('/');
export function collection(base, ...segmentos) {
  const caminho = base.__db ? juntar(...segmentos) : juntar(base.path, ...segmentos);
  return { tipo: 'colecao', path: caminho };
}
export function doc(base, ...segmentos) {
  const caminho = base.__db ? juntar(...segmentos) : juntar(base.path, ...segmentos);
  return { tipo: 'doc', path: caminho, id: caminho.split('/').pop() };
}

// ---------- Regras (iguais a firestore.rules) ----------
const uidLogado = () => window.__fbAuth?.user?.uid ?? null;
function lugarDoCaminho(caminho) {
  const m = /^users\/([^/]+)\/lugares(?:\/([^/]+))?$/.exec(caminho);
  return m ? { uid: m[1], id: m[2] ?? null } : null;
}
const CAMPOS = ['apelido', 'rua', 'numero', 'bairroChave', 'luz', 'agua', 'criadoEm', 'atualizadoEm'];
function lugarValido(d, agoraTs) {
  const chaves = Object.keys(d);
  return chaves.length === CAMPOS.length && CAMPOS.every((k) => chaves.includes(k))
    && typeof d.apelido === 'string' && d.apelido.length >= 1 && d.apelido.length <= 40
    && typeof d.rua === 'string' && d.rua.length >= 2 && d.rua.length <= 120
    && (d.numero === null || (Number.isInteger(d.numero) && d.numero >= 0 && d.numero <= 99999))
    && typeof d.bairroChave === 'string' && d.bairroChave.length >= 2 && d.bairroChave.length <= 40
    && typeof d.luz === 'boolean' && typeof d.agua === 'boolean'
    && d.atualizadoEm === agoraTs;
}
function permitido(op, caminho, existente, novo, agoraTs) {
  if (S.negarTudo) return false;
  const l = lugarDoCaminho(caminho);
  if (!l || !uidLogado() || uidLogado() !== l.uid) return false;
  if (op === 'ler' || op === 'apagar') return true;
  if (op === 'criar') return lugarValido(novo, agoraTs) && novo.criadoEm === agoraTs;
  if (op === 'atualizar') return lugarValido(novo, agoraTs) && novo.criadoEm === existente.criadoEm;
  return false;
}

// ---------- Escrita ----------
function aplicarTempo(dados, ts) {
  return Object.fromEntries(Object.entries(dados).map(([k, v]) => [k, v === SENTINELA ? ts : v]));
}
function avisarOuvintes() {
  for (const o of S.listeners) entregar(o);
}
export async function addDoc(col, dados) {
  await espera();
  const id = 'lugar' + ++S.seq;
  const caminho = juntar(col.path, id);
  const ts = new Timestamp(Date.now());
  const novo = aplicarTempo(dados, ts);
  if (!permitido('criar', caminho, null, novo, ts)) throw negado();
  S.docs[caminho] = novo;
  avisarOuvintes();
  return doc({ __db: true }, caminho);
}
export async function updateDoc(ref, dados) {
  await espera();
  const existente = S.docs[ref.path];
  if (!existente) throw new FirebaseError('not-found', `No document to update: ${ref.path}`);
  const ts = new Timestamp(Date.now());
  const novo = { ...existente, ...aplicarTempo(dados, ts) };
  if (!permitido('atualizar', ref.path, existente, novo, ts)) throw negado();
  S.docs[ref.path] = novo;
  avisarOuvintes();
}
export async function deleteDoc(ref) {
  await espera();
  if (!permitido('apagar', ref.path, S.docs[ref.path], null, null)) throw negado();
  delete S.docs[ref.path];
  avisarOuvintes();
}

// ---------- Leitura ao vivo ----------
function entregar(o) {
  if (!permitido('ler', o.path, null, null, null)) {
    o.erro?.(negado());
    return;
  }
  const prefixo = o.path + '/';
  const docs = Object.entries(S.docs)
    .filter(([p]) => p.startsWith(prefixo) && !p.slice(prefixo.length).includes('/'))
    .map(([p, d]) => ({ id: p.split('/').pop(), data: () => structuredClone(Object.fromEntries(Object.entries(d).map(([k, v]) => [k, v instanceof Timestamp ? v.ms : v]))) }))
    .map((d) => {
      const bruto = d.data();
      const comTempo = { ...bruto, criadoEm: new Timestamp(bruto.criadoEm), atualizadoEm: new Timestamp(bruto.atualizadoEm) };
      return { id: d.id, data: () => comTempo };
    });
  o.proximo({ docs });
}
export function onSnapshot(col, proximo, erro) {
  const o = { path: col.path, proximo, erro };
  S.listeners.push(o);
  setTimeout(() => entregar(o), 15);
  return () => { S.listeners = S.listeners.filter((x) => x !== o); };
}
