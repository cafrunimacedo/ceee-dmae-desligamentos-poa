// Passo 5: avisos no aparelho (ligar, testar, desligar, iPhone, bloqueado) e abrir pelo aviso. Chrome + Firebase e push falsos.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { respostaApi, amostraDesligamentos } from './apoio/amostras.mjs';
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
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1';

// Os avisos ficam no painel do perfil: abre o painel logo depois de carregar (perfil: false para não abrir).
const abrir = async ({ perfil = true, ...o } = {}) => {
  nav.definirApi({ status: 200, corpo: respostaApi() });
  nav.definirPushTeste({ status: 200, corpo: { ok: true, aparelhos: 1, entregues: 1, removidas: 0, erros: [] } });
  const r = await nav.abrir({ config: 'teste', usuarioInicial: KAUE, docs: CASA, ...o });
  if (perfil) await abrirPerfil(r.pagina);
  return r;
};
const toast = async (p, tipo, texto) => {
  const l = texto ? p.locator(`[data-toast="${tipo}"]`, { hasText: texto }).last() : p.locator(`[data-toast="${tipo}"]`).last();
  await l.waitFor();
  return l.textContent();
};
const inscricoes = (p) => p.evaluate((uid) => Object.entries(window.__fs.docs).filter(([k]) => k.startsWith(`users/${uid}/push/`)), UID);
const situacao = (p) => p.locator('[data-avisos]').getAttribute('data-avisos');

test('ligar avisos: pede permissão, inscreve com a chave do servidor e grava o aparelho', pular, async () => {
  const { pagina: p, contexto, erros } = await abrir({ push: { permissao: 'default', responder: 'granted' } });
  await p.locator('[data-avisos="desligado"]').waitFor();
  await p.click('[data-ligar-avisos]');
  assert.equal(await toast(p, 'ok', 'Avisos ligados'), 'Avisos ligados neste aparelho.');
  await p.locator('[data-avisos="ativo"]').waitFor();

  const [[caminho, doc]] = await inscricoes(p);
  assert.match(caminho, new RegExp(`^users/${UID}/push/[0-9a-f]{32}$`));
  assert.equal(doc.endpoint, 'https://push.teste/aparelho-1');
  assert.equal(doc.p256dh, 'BPchaveDeTeste123');
  assert.equal(doc.auth, 'authTeste123');
  assert.match(doc.aparelho, / · Chrome$/);
  assert.equal(await p.evaluate(() => window.__testePush.chaveRecebida), 65); // chave VAPID convertida em bytes
  assert.deepEqual(erros, []);
  await contexto.close();
});

test('mandar teste: chama a API com o token de login; erro vem com o motivo', pular, async () => {
  const { pagina: p, contexto } = await abrir({ push: { permissao: 'granted', inscrito: true } });
  await p.locator('[data-avisos="ativo"]').waitFor();
  const antes = nav.pedidosPushTeste().length;
  await p.click('[data-testar-avisos]');
  assert.equal(await toast(p, 'ok', 'teste'), 'Aviso de teste enviado para 1 aparelho. Deve chegar em alguns segundos.');
  const pedido = nav.pedidosPushTeste()[antes];
  assert.deepEqual(pedido, { metodo: 'POST', autorizacao: 'Bearer token-de-kaue@exemplo.com' });

  nav.definirPushTeste({ status: 400, corpo: { ok: false, erro: 'SEM_APARELHO: nenhum aparelho com avisos ligados nesta conta' } });
  await p.click('[data-testar-avisos]');
  assert.equal(await toast(p, 'erro'), 'Não foi possível mandar o teste (erro 400: SEM_APARELHO: nenhum aparelho com avisos ligados nesta conta)');
  await contexto.close();
});

test('aparelho já inscrito: ao entrar, regrava a inscrição (o servidor pode ter apagado)', pular, async () => {
  const { pagina: p, contexto } = await abrir({ push: { permissao: 'granted', inscrito: true } });
  await p.locator('[data-avisos="ativo"]').waitFor();
  await p.waitForFunction((uid) => Object.keys(window.__fs.docs).some((k) => k.startsWith(`users/${uid}/push/`)), UID);
  assert.equal((await inscricoes(p)).length, 1);
  await contexto.close();
});

test('desligar e sair: apaga a inscrição e cancela no navegador', pular, async () => {
  const a = await abrir({ push: { permissao: 'granted', inscrito: true } });
  await a.pagina.locator('[data-avisos="ativo"]').waitFor();
  await a.pagina.waitForFunction((uid) => Object.keys(window.__fs.docs).some((k) => k.startsWith(`users/${uid}/push/`)), UID);
  await a.pagina.click('[data-desligar-avisos]');
  assert.equal(await toast(a.pagina, 'ok', 'desligados'), 'Avisos desligados neste aparelho.');
  await a.pagina.locator('[data-avisos="desligado"]').waitFor();
  assert.deepEqual(await inscricoes(a.pagina), []);
  assert.equal(await a.pagina.evaluate(() => window.__testePush.cancelada), true);
  await a.contexto.close();

  const b = await abrir({ push: { permissao: 'granted', inscrito: true } });
  await b.pagina.locator('[data-avisos="ativo"]').waitFor();
  await b.pagina.waitForFunction((uid) => Object.keys(window.__fs.docs).some((k) => k.startsWith(`users/${uid}/push/`)), UID);
  await b.pagina.click('[data-sair]');
  await b.pagina.locator('[data-convite]').waitFor();
  assert.deepEqual(await inscricoes(b.pagina), []);
  assert.equal(await b.pagina.evaluate(() => window.__testePush.cancelada), true);
  await b.contexto.close();
});

test('permissão negada, bloqueado, iPhone fora da Tela de Início, sem lugares', pular, async () => {
  const a = await abrir({ push: { permissao: 'default', responder: 'denied' } });
  await a.pagina.locator('[data-avisos="desligado"]').waitFor();
  await a.pagina.click('[data-ligar-avisos]');
  assert.match(await toast(a.pagina, 'erro'), /^Os avisos ficaram bloqueados/);
  await a.pagina.locator('[data-avisos="bloqueado"]').waitFor();
  assert.deepEqual(await inscricoes(a.pagina), []);
  await a.contexto.close();

  const b = await abrir({ push: { permissao: 'granted' }, userAgent: IPHONE, largura: 390, altura: 844 });
  await b.pagina.locator('[data-avisos]').waitFor();
  assert.equal(await situacao(b.pagina), 'instalar');
  assert.match(await b.pagina.locator('[data-avisos]').textContent(), /Adicionar à Tela de Início/);
  assert.equal(await b.pagina.locator('[data-ligar-avisos]').count(), 0);
  await b.contexto.close();

  const c = await abrir({ push: { permissao: 'default' }, docs: {} });
  await c.pagina.locator('[data-sem-lugares]').waitFor();
  await c.pagina.locator('[data-avisos-sem-lugares]').waitFor(); // sem lugares, nada para avisar
  assert.equal(await c.pagina.locator('[data-avisos]').count(), 0);
  await c.contexto.close();
});

test('abrir pelo aviso (?abrir=id): abre o desligamento e limpa a URL; id velho avisa', pular, async () => {
  const luz = amostraDesligamentos().find((e) => e.servico === 'luz');
  const { pagina: p, contexto } = await abrir({ perfil: false, caminho: `/?abrir=${encodeURIComponent(luz.id)}` });
  await p.waitForFunction((id) => document.querySelector(`article[data-id="${id}"] button[aria-expanded="true"]`), luz.id);
  assert.ok(!p.url().includes('abrir='));
  await contexto.close();

  const b = await abrir({ perfil: false, caminho: '/?abrir=luz-naoexiste' });
  assert.equal(await toast(b.pagina, 'ok'), 'Esse desligamento não está mais na lista.');
  await b.contexto.close();
});
