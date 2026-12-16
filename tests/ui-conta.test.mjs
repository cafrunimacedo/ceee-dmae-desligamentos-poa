// Passo 7: página de privacidade e "Apagar minha conta" no Chrome (Firebase falso).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { respostaApi } from './apoio/amostras.mjs';
import {prepararNavegador, abrirPerfil } from './apoio/navegador.mjs';

let nav;
const pular = { skip: false };
before(async () => {
  nav = await prepararNavegador();
  if (nav.motivo) pular.skip = nav.motivo;
});
after(async () => nav?.fechar?.());

const KAUE = { email: 'kaue@exemplo.com', displayName: 'Kaue' };
const UID = 'uid_kaue_exemplo_com';
const t = Date.now();
const CASA = { [`users/${UID}/lugares/a1`]: { apelido: 'Casa', rua: 'Av Protasio Alves', numero: 100, bairroChave: 'ANCHIETA', luz: true, agua: true, criadoEm: t, atualizadoEm: t } };
const OK = { status: 200, corpo: { ok: true, apagados: { lugares: 1, aparelhos: 0, avisos: 0 } } };

const abrir = (o = {}) => {
  nav.definirApi({ status: 200, corpo: respostaApi() });
  nav.definirApagarConta(o.apagar ?? OK);
  return nav.abrir({ config: 'teste', usuarioInicial: KAUE, docs: CASA, ...o });
};
const toast = async (p, tipo) => {
  const l = p.locator(`[data-toast="${tipo}"]`).last();
  await l.waitFor();
  return l.textContent();
};
const apagado = (p) => p.evaluate(() => window.__fbAuth.apagado ?? null);

test('apagar conta: confirma, o servidor apaga os dados com o token e o login é apagado', pular, async () => {
  const { pagina: p, contexto, erros } = await abrir();
  await abrirPerfil(p);
  const botao = p.locator('[data-apagar-conta]');
  await botao.waitFor();
  assert.equal(await botao.textContent(), 'Apagar minha conta');

  // Cancelar não apaga nada.
  const antes = nav.pedidosApagarConta().length;
  await botao.click();
  assert.equal(await p.locator('[data-painel-perfil]').count(), 0); // o perfil fecha para a confirmação aparecer
  await p.getByRole('button', { name: 'Cancelar' }).click();
  assert.equal(nav.pedidosApagarConta().length, antes);
  assert.equal(await apagado(p), null);

  await abrirPerfil(p);
  await botao.click();
  assert.match(await p.locator('#modal').textContent(), /Apagar sua conta\?.*seus lugares, os aparelhos que recebem avisos e o registro dos avisos enviados.*Não dá para desfazer/s);
  await p.click('[data-confirmar-apagar-conta]');
  assert.equal(await toast(p, 'ok'), 'Sua conta foi apagada. Nada seu ficou guardado no app.');
  assert.deepEqual(nav.pedidosApagarConta().slice(antes), [{ metodo: 'POST', autorizacao: 'Bearer token-de-kaue@exemplo.com' }]);
  assert.equal(await apagado(p), 'kaue@exemplo.com');
  // Saiu da conta: a foto volta a ser o boneco vazio, e o perfil oferece Entrar.
  await p.locator('[data-perfil="vazio"]').waitFor();
  await abrirPerfil(p);
  await p.locator('[data-entrar]').waitFor();
  assert.equal(await p.locator('[data-apagar-conta]').count(), 0);
  assert.deepEqual(erros, []);
  await contexto.close();
});

test('apagar conta: se o Google pede para entrar de novo, pede e termina', pular, async () => {
  const { pagina: p, contexto, erros } = await abrir({ exigeLoginRecente: true, popupUsuario: KAUE });
  await abrirPerfil(p);
  await p.locator('[data-apagar-conta]').click();
  await p.click('[data-confirmar-apagar-conta]');
  assert.equal(await toast(p, 'ok'), 'Sua conta foi apagada. Nada seu ficou guardado no app.');
  assert.equal(await apagado(p), 'kaue@exemplo.com');
  assert.equal(await p.evaluate(() => window.__fbAuth.reautenticado), true);
  assert.deepEqual(erros, []);
  await contexto.close();
});

test('apagar conta: login não confirmado depois de apagar os dados diz o que ficou faltando', pular, async () => {
  const { pagina: p, contexto } = await abrir({ exigeLoginRecente: true, popupErro: 'auth/popup-closed-by-user' });
  await abrirPerfil(p);
  await p.locator('[data-apagar-conta]').click();
  await p.click('[data-confirmar-apagar-conta]');
  assert.match(await toast(p, 'erro'), /^Seus lugares e avisos foram apagados, mas o login não \(erro auth\/popup-closed-by-user: .*\)\. Toque em “Apagar minha conta” de novo para terminar\.$/);
  assert.equal(await apagado(p), null);
  await abrirPerfil(p);
  assert.equal(await p.locator('[data-apagar-conta]').textContent(), 'Apagar minha conta');
  await contexto.close();
});

test('apagar conta: servidor recusa mostra o motivo e não apaga o login', pular, async () => {
  const { pagina: p, contexto } = await abrir({ apagar: { status: 401, corpo: { ok: false, erro: 'LOGIN_INVALIDO: o token de login foi recusado (expirado)' } } });
  await abrirPerfil(p);
  await p.locator('[data-apagar-conta]').click();
  await p.click('[data-confirmar-apagar-conta]');
  assert.equal(await toast(p, 'erro'), 'Não foi possível apagar a conta (erro 401: LOGIN_INVALIDO: o token de login foi recusado (expirado))');
  assert.equal(await apagado(p), null);
  await abrirPerfil(p);
  assert.equal(await p.locator('[data-sair]').count(), 1);
  await contexto.close();
});

test('privacidade: link no rodapé; a página explica os dados, o prazo, o botão de apagar e o contato público', pular, async () => {
  nav.definirApi({ status: 200, corpo: respostaApi() });
  const { pagina: p, contexto, erros } = await nav.abrir({ largura: 390, altura: 844 });
  assert.equal(await p.locator('[data-apagar-conta]').count(), 0); // sem login, sem botão de apagar
  await p.click('[data-privacidade]');
  await p.waitForURL(/\/privacidade\.html$/);
  const texto = await p.locator('main').innerText();
  for (const trecho of [
    'Este app é feito por Kaue',
    'o app não guarda nada sobre você',
    'apelido (ex.: “Casa”), rua, número, bairro',
    'Avisos enviados: 30 dias',
    'toque na sua foto no canto de cima e em “Apagar minha conta”',
    'o que você escreve lá fica público',
  ]) assert.ok(texto.includes(trecho), `falta: ${trecho}`);
  assert.equal(await p.locator('[data-contato]').getAttribute('href'), 'https://github.com/cafrunimacedo/ceee-dmae-desligamentos-poa/issues');
  assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= 390));
  await p.click('[data-voltar]');
  await p.locator('#lista article').first().waitFor();
  assert.deepEqual(erros, []);
  await contexto.close();
});
