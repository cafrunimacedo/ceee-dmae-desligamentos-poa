// Perfil: foto no canto de cima (boneco vazio sem login, foto do Google com login); o painel tem Entrar,
// Sair, os avisos deste aparelho, Privacidade e "Apagar minha conta".
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { respostaApi } from './apoio/amostras.mjs';
import { prepararNavegador, abrirPerfil } from './apoio/navegador.mjs';

let nav;
const pular = { skip: false };
before(async () => {
  nav = await prepararNavegador();
  if (nav.motivo) pular.skip = nav.motivo;
});
after(async () => nav?.fechar?.());

const FOTO = 'https://lh3.googleusercontent.com/a/foto-do-kaue=s96-c';
const KAUE = { email: 'kaue@exemplo.com', displayName: 'Kaue', photoURL: FOTO };
const UID = 'uid_kaue_exemplo_com';
const t = Date.now();
const CASA = { [`users/${UID}/lugares/a1`]: { apelido: 'Casa', rua: 'Av Protasio Alves', numero: 100, bairroChave: 'ANCHIETA', luz: true, agua: true, criadoEm: t, atualizadoEm: t } };

const abrir = (o = {}) => {
  nav.definirApi({ status: 200, corpo: respostaApi() });
  return nav.abrir({ config: 'teste', ...o });
};
const fotoCarregada = (l) => l.evaluate((img) => img.complete && img.naturalWidth > 0);

test('sem login: boneco vazio no canto; o painel oferece Entrar; ao entrar, aparece a foto do Google', pular, async () => {
  const { pagina: p, contexto, erros } = await abrir({ popupUsuario: KAUE, largura: 390, altura: 844 });
  const botao = p.locator('#conta [data-perfil="vazio"]');
  await botao.waitFor();
  assert.equal(await p.locator('#conta button').count(), 1); // só a foto: nada de "Entrar" solto no topo
  assert.equal(await botao.locator('[data-avatar="vazio"]').count(), 1);
  assert.equal(await botao.getAttribute('aria-label'), 'Seu perfil: entrar');
  assert.equal(await botao.getAttribute('aria-expanded'), 'false');

  await abrirPerfil(p);
  assert.equal(await p.locator('[data-painel-perfil]').getAttribute('data-painel-perfil'), 'vazio');
  assert.equal(await p.locator('[data-perfil-nome]').textContent(), 'Você não entrou');
  assert.equal(await p.locator('[data-painel-perfil] [data-sair], [data-painel-perfil] [data-apagar-conta]').count(), 0);
  assert.equal(await p.locator('#conta [data-perfil]').getAttribute('aria-expanded'), 'true');
  // No celular, o painel ocupa a largura sem passar dela.
  const caixa = await p.locator('[data-painel-perfil]').boundingBox();
  assert.ok(caixa.x >= 0 && caixa.x + caixa.width <= 390, JSON.stringify(caixa));

  await p.click('[data-entrar]');
  await p.locator('[data-painel-perfil="logado"]').waitFor();
  assert.equal(await p.locator('[data-perfil-nome]').textContent(), 'Kaue');
  assert.equal(await p.locator('[data-perfil-email]').textContent(), 'kaue@exemplo.com');
  const fotoPainel = p.locator('[data-painel-perfil] img[data-avatar="foto"]');
  assert.equal(await fotoPainel.getAttribute('src'), FOTO);

  const fotoTopo = p.locator('#conta [data-perfil="logado"] img[data-avatar="foto"]');
  await fotoTopo.waitFor();
  assert.equal(await fotoTopo.getAttribute('referrerpolicy'), 'no-referrer');
  await p.waitForFunction(() => document.querySelector('#conta img')?.naturalWidth > 0);
  assert.equal(await fotoCarregada(fotoTopo), true);
  assert.equal(await p.locator('#conta [data-perfil]').getAttribute('aria-label'), 'Seu perfil (Kaue)');
  assert.deepEqual(erros, []);
  await contexto.close();
});

test('com login: avisos e Sair ficam no painel, não em "Seus lugares"; Sair fecha o painel', pular, async () => {
  const { pagina: p, contexto, erros } = await abrir({ usuarioInicial: KAUE, docs: CASA, push: { permissao: 'default', responder: 'granted' } });
  await p.locator('[data-lugar]').waitFor();
  assert.equal(await p.locator('#meus-lugares [data-avisos], #meus-lugares [data-sair]').count(), 0);

  await abrirPerfil(p);
  await p.locator('[data-painel-perfil] [data-avisos="desligado"]').waitFor();
  assert.match(await p.locator('[data-painel-perfil]').innerText(), /Avisos neste aparelho/i);
  assert.equal(await p.locator('[data-painel-perfil] a[href="/privacidade.html"]').count(), 1);
  assert.equal(await p.locator('[data-painel-perfil] [data-apagar-conta]').count(), 1);

  // Ligar os avisos dentro do painel: o painel continua aberto e mostra o novo estado.
  await p.click('[data-ligar-avisos]');
  await p.locator('[data-painel-perfil] [data-avisos="ativo"]').waitFor();

  await p.click('[data-sair]');
  await p.locator('[data-toast="ok"]', { hasText: 'Você saiu da conta.' }).waitFor();
  assert.equal(await p.locator('[data-painel-perfil]').count(), 0);
  await p.locator('#conta [data-perfil="vazio"]').waitFor();
  assert.deepEqual(erros, []);
  await contexto.close();
});

test('fechar: X, Esc e clique fora; o foco volta para a foto e a página volta a rolar', pular, async () => {
  const { pagina: p, contexto, erros } = await abrir({ usuarioInicial: KAUE, docs: CASA });
  await p.locator('#conta [data-perfil="logado"]').waitFor();
  const fechado = async () => {
    await p.locator('[data-painel-perfil]').waitFor({ state: 'detached' });
    assert.equal(await p.locator('#perfil').isHidden(), true);
    assert.equal(await p.evaluate(() => document.body.style.overflow), '');
    assert.equal(await p.evaluate(() => document.activeElement?.hasAttribute('data-perfil')), true);
  };

  await abrirPerfil(p);
  assert.equal(await p.evaluate(() => document.activeElement?.hasAttribute('data-fechar-perfil')), true);
  assert.equal(await p.evaluate(() => document.body.style.overflow), 'hidden');
  await p.click('[data-fechar-perfil]');
  await fechado();

  await abrirPerfil(p);
  await p.keyboard.press('Escape');
  await fechado();

  await abrirPerfil(p);
  const caixa = await p.locator('[data-painel-perfil]').boundingBox();
  await p.mouse.click(10, caixa.y + caixa.height + 40); // no fundo escuro, fora do painel
  await fechado();
  assert.deepEqual(erros, []);
  await contexto.close();
});

test('foto do Google que não carrega vira o boneco vazio', pular, async () => {
  const { pagina: p, contexto } = await abrir({ usuarioInicial: { ...KAUE, photoURL: 'https://lh3.googleusercontent.com/quebrada' }, docs: CASA });
  await p.locator('#conta [data-perfil="logado"] [data-avatar="vazio"]').waitFor();
  assert.equal(await p.locator('#conta img').count(), 0);
  await abrirPerfil(p);
  await p.locator('[data-painel-perfil] [data-avatar="vazio"]').waitFor();
  await contexto.close();
});

test('com login e sem foto no Google: boneco vazio também', pular, async () => {
  const { pagina: p, contexto } = await abrir({ usuarioInicial: { email: 'sem@foto.com', displayName: 'Sem Foto' } });
  await p.locator('#conta [data-perfil="logado"] [data-avatar="vazio"]').waitFor();
  await contexto.close();
});
