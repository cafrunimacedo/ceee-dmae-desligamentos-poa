// Firebase falso para os testes de tela (sem rede).
export function initializeApp(config) {
  return { name: '[DEFAULT]', options: config };
}
