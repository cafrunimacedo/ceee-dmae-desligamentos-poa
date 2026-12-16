// Passo 4: login com Google e "Seus lugares", no Chrome, com o Firebase falso de tests/stubs
// (que aplica as mesmas regras de firestore.rules).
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
const abrir = (o = {}) => {
  nav.definirApi({ status: 200, corpo: respostaApi() });
  return nav.abrir({ config: 'teste', ...o });
};
const docs = (p) => p.evaluate(() => window.__fs.docs);
// Espera um aviso do tipo dado; com texto, espera aquele aviso (os anteriores podem ainda estar na tela).
const toast = async (p, tipo, texto) => {
  const t = texto ? p.locator(`[data-toast="${tipo}"]`, { hasText: texto }).last() : p.locator(`[data-toast="${tipo}"]`).last();
  await t.waitFor();
  return t.textContent();
};

async function preencher(p, { apelido, rua, numero, bairro, luz = true, agua = true }) {
  if (apelido !== undefined) await p.fill('#f-apelido', apelido);
  if (rua !== undefined) await p.fill('#f-rua', rua);
  if (numero !== undefined) await p.fill('#f-numero', numero);
  if (bairro !== undefined) await p.selectOption('#f-bairroChave', bairro);
  await p.setChecked('input[name="luz"]', luz);
  await p.setChecked('input[name="agua"]', agua);
}

test('sem login configurado: nada de login na tela, o resto funciona', pular, async () => {
  nav.definirApi({ status: 200, corpo: respostaApi() });
  const { pagina, contexto, erros } = await nav.abrir({ config: 'nenhuma' });
  await pagina.locator('article').first().waitFor();
  assert.equal(await pagina.locator('#conta button, [data-convite]').count(), 0);
  assert.equal(await pagina.locator('[data-filtro="meus"]').isHidden(), true);
  assert.deepEqual(erros, []);
  await contexto.close();
});

test('entrar, adicionar lugar (com erros do formulário), ver a situação e ir ao desligamento', pular, async () => {
  const { pagina: p, contexto, erros } = await abrir({ popupUsuario: KAUE });
  await p.locator('[data-convite]').waitFor();
  assert.match(await p.locator('[data-convite]').textContent(), /Salve sua casa/);

  await p.locator('[data-convite] button').click();
  await p.locator('[data-sem-lugares]').waitFor();
  await p.locator('[data-perfil="logado"]').waitFor();
  await abrirPerfil(p);
  assert.equal(await p.locator('[data-perfil-nome]').textContent(), 'Kaue');
  assert.equal(await p.locator('[data-sair]').textContent(), 'Sair');
  await p.keyboard.press('Escape');
  await p.locator('[data-painel-perfil]').waitFor({ state: 'detached' });

  // Formulário vazio: erros em cada campo, foco no primeiro.
  await p.click('[data-adicionar]');
  await p.locator('[role="dialog"]').waitFor();
  await preencher(p, { luz: false, agua: false });
  await p.click('[role="dialog"] button[type="submit"]');
  const erroDe = (c) => p.locator(`[data-erro-campo="${c}"]`).textContent();
  assert.equal(await erroDe('apelido'), 'Dê um nome ao lugar (ex.: Casa).');
  assert.equal(await erroDe('rua'), 'Escreva o nome da rua.');
  assert.equal(await erroDe('bairroChave'), 'Escolha o bairro na lista.');
  assert.equal(await erroDe('servicos'), 'Escolha luz, água ou os dois.');
  assert.equal(await p.evaluate(() => document.activeElement?.id), 'f-apelido');

  // Certo: rua com o número junto, bairro Anchieta.
  await preencher(p, { apelido: 'Casa', rua: 'Avenida Protásio Alves, 100', numero: '', bairro: 'ANCHIETA' });
  await p.click('[role="dialog"] button[type="submit"]');
  assert.equal(await toast(p, 'ok', '“Casa” salvo.'), '“Casa” salvo.');
  await p.locator('[data-lugar]').waitFor();
  assert.equal(await p.locator('[role="dialog"]').count(), 0);

  const banco = await docs(p);
  const [caminho] = Object.keys(banco);
  assert.match(caminho, new RegExp(`^users/${UID}/lugares/`));
  const { criadoEm, atualizadoEm, ...dados } = banco[caminho];
  assert.deepEqual(dados, { apelido: 'Casa', rua: 'Avenida Protásio Alves', numero: 100, bairroChave: 'ANCHIETA', luz: true, agua: true });

  const card = p.locator('[data-lugar]');
  assert.match(await card.innerText(), /Anchieta · Avenida Protásio Alves, 100/);
  assert.equal(await card.locator('[data-situacao="luz"]').innerText(), 'Sem luz amanhã, 9h – 13h · seu número está na lista');
  assert.equal(await card.locator('[data-situacao="luz"]').getAttribute('data-estado'), 'previsto');
  assert.equal(await card.locator('[data-situacao="agua"]').innerText(), 'Sem água agora · emergência · previsão era 9h30 · seu bairro está na região afetada');
  assert.equal(await card.locator('[data-situacao="agua"]').getAttribute('data-estado'), 'agora');

  // Tocar na linha da luz abre o desligamento na lista.
  await card.locator('[data-situacao="luz"]').click();
  const luz = p.locator('article[data-servico="luz"]');
  assert.equal(await luz.locator('button[aria-expanded]').getAttribute('aria-expanded'), 'true');

  // Filtro "Seus lugares": só o que atinge a Casa.
  await p.click('[data-filtro="meus"]');
  const servicos = await p.locator('#lista article').evaluateAll((a) => a.map((x) => x.dataset.servico).sort());
  assert.deepEqual(servicos, ['agua', 'luz']);
  assert.match(p.url(), /f=meus/);
  assert.deepEqual(erros, []);
  await contexto.close();
});

test('editar e apagar (com confirmação dentro do app)', pular, async () => {
  const agora = Date.now();
  const { pagina: p, contexto } = await abrir({
    usuarioInicial: KAUE,
    docs: { [`users/${UID}/lugares/a1`]: { apelido: 'Trabalho', rua: 'Rua Fernando Gomes', numero: 183, bairroChave: 'PETROPOLIS', luz: true, agua: true, criadoEm: agora, atualizadoEm: agora } },
  });
  // O falso guarda as datas como objetos; os docs iniciais vêm em ms e o falso converte ao ler.
  await p.locator('[data-lugar]').waitFor();
  assert.match(await p.locator('[data-situacao="agua"]').innerText(), /^Sem água qui, 17\/12, 6h – 8h · seu bairro está na região afetada$/);

  await p.click('[data-editar]');
  assert.equal(await p.inputValue('#f-apelido'), 'Trabalho');
  assert.equal(await p.inputValue('#f-bairroChave'), 'PETROPOLIS');
  await preencher(p, { bairro: 'CRISTAL', luz: false });
  await p.click('[role="dialog"] button[type="submit"]');
  assert.equal(await toast(p, 'ok', '“Trabalho” salvo.'), '“Trabalho” salvo.');
  await p.waitForFunction(() => document.querySelector('[data-situacao="agua"]')?.textContent === 'Água: nenhum desligamento previsto');
  assert.equal(await p.locator('[data-situacao="luz"]').count(), 0); // luz desligada para este lugar

  // Apagar: Cancelar não apaga; Apagar apaga.
  await p.click('[data-apagar]');
  assert.equal(await p.locator('#janela-titulo').textContent(), 'Apagar “Trabalho”?');
  await p.getByRole('button', { name: 'Cancelar' }).click();
  assert.equal(Object.keys(await docs(p)).length, 1);
  await p.click('[data-apagar]');
  await p.click('[data-confirmar]');
  assert.equal(await toast(p, 'ok', '“Trabalho” apagado.'), '“Trabalho” apagado.');
  await p.locator('[data-sem-lugares]').waitFor();
  assert.deepEqual(await docs(p), {});
  await contexto.close();
});

test('erros com o motivo real: login recusado, gravação negada', pular, async () => {
  const a = await abrir({ popupErro: 'auth/unauthorized-domain' });
  await a.pagina.locator('[data-convite]').waitFor();
  await a.pagina.locator('[data-convite] button').click();
  const msg = await toast(a.pagina, 'erro');
  assert.match(msg, /^Não foi possível entrar \(erro auth\/unauthorized-domain: .*\)\. Este endereço ainda não está autorizado no Firebase/);
  await a.contexto.close();

  // Popup fechado pela pessoa: sem mensagem.
  const b = await abrir({});
  await b.pagina.locator('[data-convite]').waitFor();
  await b.pagina.locator('[data-convite] button').click();
  await b.pagina.waitForTimeout(200);
  assert.equal(await b.pagina.locator('[data-toast]').count(), 0);
  await b.contexto.close();

  const c = await abrir({ usuarioInicial: KAUE });
  await c.pagina.locator('[data-sem-lugares]').waitFor();
  await c.pagina.evaluate(() => (window.__fs.negarTudo = true));
  await c.pagina.click('[data-adicionar]');
  await preencher(c.pagina, { apelido: 'Casa', rua: 'Rua X', numero: '1', bairro: 'CENTRO HISTORICO' });
  await c.pagina.click('[role="dialog"] button[type="submit"]');
  assert.equal(await toast(c.pagina, 'erro'), 'Não foi possível salvar (erro permission-denied: Missing or insufficient permissions.)');
  // A janela continua aberta, com o que foi digitado.
  assert.equal(await c.pagina.inputValue('#f-apelido'), 'Casa');
  await c.contexto.close();
});

test('regras: ninguém lê nem grava lugares de outra pessoa', pular, async () => {
  const { pagina: p, contexto } = await abrir({ usuarioInicial: KAUE });
  await p.locator('[data-sem-lugares]').waitFor();
  const r = await p.evaluate(async () => {
    const f = await import('https://www.gstatic.com/firebasejs/11.6.1/firebase-firestore.js');
    const db = f.getFirestore({});
    const out = {};
    try {
      await f.addDoc(f.collection(db, 'users', 'uid_outra', 'lugares'), { apelido: 'x', rua: 'R X', numero: null, bairroChave: 'CRISTAL', luz: true, agua: true, criadoEm: f.serverTimestamp(), atualizadoEm: f.serverTimestamp() });
    } catch (e) {
      out.outra = e.code;
    }
    try {
      await f.addDoc(f.collection(db, 'users', 'uid_kaue_exemplo_com', 'lugares'), { apelido: 'x', rua: 'R X', numero: '12', bairroChave: 'CRISTAL', luz: true, agua: true, criadoEm: f.serverTimestamp(), atualizadoEm: f.serverTimestamp() });
    } catch (e) {
      out.numeroTexto = e.code;
    }
    try {
      await f.addDoc(f.collection(db, 'users', 'uid_kaue_exemplo_com', 'lugares'), { apelido: 'x', rua: 'R X', numero: null, bairroChave: 'CRISTAL', luz: true, agua: true, extra: 1, criadoEm: f.serverTimestamp(), atualizadoEm: f.serverTimestamp() });
    } catch (e) {
      out.campoExtra = e.code;
    }
    out.lerOutra = await new Promise((res) => f.onSnapshot(f.collection(db, 'users', 'uid_outra', 'lugares'), () => res('leu'), (e) => res(e.code)));
    return out;
  });
  assert.deepEqual(r, { outra: 'permission-denied', numeroTexto: 'permission-denied', campoExtra: 'permission-denied', lerOutra: 'permission-denied' });
  await contexto.close();
});

test('sair: volta ao convite e o filtro "Seus lugares" vira "Tudo"', pular, async () => {
  const agora = Date.now();
  const { pagina: p, contexto } = await abrir({
    usuarioInicial: KAUE,
    caminho: '/?f=meus',
    docs: { [`users/${UID}/lugares/a1`]: { apelido: 'Casa', rua: 'Av Protasio Alves', numero: 100, bairroChave: 'ANCHIETA', luz: true, agua: true, criadoEm: agora, atualizadoEm: agora } },
  });
  await p.locator('[data-lugar]').waitFor();
  assert.equal(await p.locator('[data-filtro="meus"]').getAttribute('aria-pressed'), 'true');
  await abrirPerfil(p);
  await p.click('[data-sair]');
  await p.locator('[data-convite]').waitFor();
  assert.equal(await p.locator('[data-filtro="tudo"]').getAttribute('aria-pressed'), 'true');
  assert.equal(await p.locator('[data-filtro="meus"]').isHidden(), true);
  assert.equal(await p.locator('#lista article').count(), 4);
  await contexto.close();
});

test('celular (375 px): lugares e formulário cabem na tela', pular, async () => {
  const agora = Date.now();
  const { pagina: p, contexto } = await abrir({
    largura: 375,
    altura: 812,
    usuarioInicial: KAUE,
    docs: { [`users/${UID}/lugares/a1`]: { apelido: 'Casa da mãe, no bairro', rua: 'Avenida Doutor Nilo Peçanha muito comprida', numero: 12345, bairroChave: 'SANTA MARIA GORETTI', luz: true, agua: true, criadoEm: agora, atualizadoEm: agora } },
  });
  await p.locator('[data-lugar]').waitFor();
  assert.ok((await p.evaluate(() => document.documentElement.scrollWidth)) <= 375);
  await p.click('[data-adicionar]');
  await p.locator('[role="dialog"]').waitFor();
  const caixa = await p.locator('[role="dialog"]').boundingBox();
  assert.ok(caixa.x >= 0 && caixa.x + caixa.width <= 375, JSON.stringify(caixa));
  await p.keyboard.press('Escape');
  assert.equal(await p.locator('[role="dialog"]').count(), 0);
  await contexto.close();
});
