// Login falso com Google (adaptado do app de receitas). Controlado por:
//   window.__testeUsuarioInicial  usuário já logado ao abrir ({ email, displayName, photoURL })
//   window.__testePopupUsuario    quem "entra" quando o popup abre
//   window.__testePopupErro       código de erro do popup (ex.: 'auth/unauthorized-domain')
//   window.__testeExigeLoginRecente  deleteUser pede para entrar de novo até reauthenticateWithPopup
function criarUsuario(u) {
  if (!u) return null;
  return {
    uid: 'uid_' + u.email.replace(/[^a-z0-9]/gi, '_'), email: u.email, displayName: u.displayName ?? null, photoURL: u.photoURL ?? null, emailVerified: true,
    getIdToken: async () => `token-de-${u.email}`,
  };
}
const A = (window.__fbAuth ||= { user: criarUsuario(window.__testeUsuarioInicial), listeners: [] });

export function getAuth(app) {
  return { app, get currentUser() { return A.user; } };
}
export class GoogleAuthProvider {
  constructor() { this.providerId = 'google.com'; }
}
export async function signInWithPopup() {
  await new Promise((r) => setTimeout(r, 30));
  if (window.__testePopupErro) {
    const e = new Error(`Firebase: Error (${window.__testePopupErro}).`);
    e.code = window.__testePopupErro;
    throw e;
  }
  if (!window.__testePopupUsuario) {
    const e = new Error('Popup closed');
    e.code = 'auth/popup-closed-by-user';
    throw e;
  }
  A.user = criarUsuario(window.__testePopupUsuario);
  A.listeners.slice().forEach((cb) => cb(A.user));
  return { user: A.user };
}
export async function signOut() {
  A.user = null;
  A.listeners.slice().forEach((cb) => cb(null));
}
export function onAuthStateChanged(auth, cb) {
  A.listeners.push(cb);
  setTimeout(() => cb(A.user), 20);
  return () => { A.listeners = A.listeners.filter((x) => x !== cb); };
}
export async function reauthenticateWithPopup(user) {
  await new Promise((r) => setTimeout(r, 30));
  if (window.__testePopupErro) {
    const e = new Error(`Firebase: Error (${window.__testePopupErro}).`);
    e.code = window.__testePopupErro;
    throw e;
  }
  A.reautenticado = true;
  return { user };
}
export async function deleteUser(user) {
  await new Promise((r) => setTimeout(r, 20));
  if (window.__testeExigeLoginRecente && !A.reautenticado) {
    const e = new Error('Firebase: Error (auth/requires-recent-login).');
    e.code = 'auth/requires-recent-login';
    throw e;
  }
  A.apagado = user.email;
  A.user = null;
  A.listeners.slice().forEach((cb) => cb(null));
}
