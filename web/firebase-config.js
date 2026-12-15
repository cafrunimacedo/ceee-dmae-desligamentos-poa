// Configuração pública do app web no Firebase (projeto ceee-dmae-desligamentos-poa).
// Não é segredo: o navegador de qualquer visitante recebe estes valores. Quem protege os dados são as regras (firestore.rules).
// Se for null, o site funciona sem login.
export const firebaseConfig = {
  apiKey: 'AIzaSyAJ2wFC5UR2UdpkiPcYODhrGSrowiW1a4s',
  authDomain: 'ceee-dmae-desligamentos-poa.firebaseapp.com',
  projectId: 'ceee-dmae-desligamentos-poa',
  storageBucket: 'ceee-dmae-desligamentos-poa.firebasestorage.app',
  messagingSenderId: '534155483789',
  appId: '1:534155483789:web:cba82725f008dcf8df60c4',
};

// Versão do Firebase JS (CDN do Google), a mesma do app de receitas.
export const FIREBASE_VERSAO = '11.6.1';
