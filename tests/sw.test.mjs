// O service worker de verdade (sw.js) no Chrome: recebe um push e mostra o aviso com o texto certo.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { prepararNavegador } from './apoio/navegador.mjs';
import { aparelho } from './apoio/aparelho-unidade.mjs';

let nav;
const pular = { skip: false };
before(async () => {
  nav = await prepararNavegador();
  if (nav.motivo) pular.skip = nav.motivo;
});
after(async () => nav?.fechar?.());

test('sw.js: push vira notificação com título, texto, ícone e link', pular, async () => {
  const { pagina: p, contexto } = await nav.abrir({ config: 'nenhuma' });
  await contexto.grantPermissions(['notifications'], { origin: nav.base });
  await p.evaluate(() => navigator.serviceWorker.ready);
  const cdp = await contexto.newCDPSession(p);
  const registros = [];
  cdp.on('ServiceWorker.workerRegistrationUpdated', (e) => registros.push(...e.registrations));
  await cdp.send('ServiceWorker.enable');
  for (let i = 0; i < 50 && !registros.some((r) => !r.isDeleted); i++) await p.waitForTimeout(50);
  const reg = registros.find((r) => !r.isDeleted);
  assert.ok(reg, 'service worker registrado');

  const mensagem = { titulo: 'Casa: sem luz amanhã', corpo: '9h – 13h · seu número está na lista', url: '/?abrir=luz-abc', tag: 'luz-abc-novo' };
  await cdp.send('ServiceWorker.deliverPushMessage', { origin: nav.base + '/', registrationId: reg.registrationId, data: JSON.stringify(mensagem) });

  // waitForFunction não espera uma função async (a promessa já conta como "pronto"): repete aqui até aparecer.
  let n = null;
  for (let i = 0; i < 100 && !n; i++) {
    n = await p.evaluate(async () => {
      const r = await navigator.serviceWorker.ready;
      const lista = await r.getNotifications();
      return lista.length ? { titulo: lista[0].title, corpo: lista[0].body, tag: lista[0].tag, url: lista[0].data?.url, icone: lista[0].icon } : null;
    });
    if (!n) await p.waitForTimeout(50);
  }
  assert.deepEqual(n, {
    titulo: 'Casa: sem luz amanhã', corpo: '9h – 13h · seu número está na lista', tag: 'luz-abc-novo', url: '/?abrir=luz-abc', icone: `${nav.base}/icones/icone-192.png`,
  });
  await contexto.close();
});

test('aparelho.js: plataforma, nome, chave e id da inscrição', async () => {
  await aparelho();
});
