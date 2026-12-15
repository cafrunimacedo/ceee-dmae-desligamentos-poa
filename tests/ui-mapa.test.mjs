// Passo 6: mapa da água por bairro, no Chrome. Leaflet vem do node_modules (com a mesma conferência de
// integridade da produção), os limites são o web/bairros-mapa.json de verdade e o mapa de fundo é um quadrado vazio.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { respostaApi } from './apoio/amostras.mjs';
import { prepararNavegador } from './apoio/navegador.mjs';

let nav;
const pular = { skip: false };
before(async () => {
  nav = await prepararNavegador();
  if (nav.motivo) pular.skip = nav.motivo;
});
after(async () => nav?.fechar?.());

const abrir = (o = {}) => {
  nav.definirApi({ status: 200, corpo: respostaApi() });
  return nav.abrir(o);
};
const contorno = (p, chave) => p.locator(`path.bairro-${chave.replace(/ /g, '-')}`);
// O balão anterior some com uma animação de 200 ms; pega o do bairro certo.
const balaoDe = (p, chave) => p.locator(`.leaflet-popup:has([data-balao="${chave}"])`);
const esperarMapa = (p) => p.locator('path.bairro').nth(93).waitFor({ state: 'attached' });

// Clica de verdade dentro do contorno (acha um ponto do bairro que está na frente de tudo).
async function clicarNoBairro(p, chave) {
  const ponto = await contorno(p, chave).evaluate((path) => {
    const r = path.getBoundingClientRect();
    for (let i = 1; i < 12; i++) {
      for (let j = 1; j < 12; j++) {
        const x = r.left + (r.width * i) / 12;
        const y = r.top + (r.height * j) / 12;
        if (document.elementFromPoint(x, y) === path) return { x, y };
      }
    }
    return null;
  });
  assert.ok(ponto, `não achei um ponto visível do bairro ${chave}`);
  await p.mouse.click(ponto.x, ponto.y);
}

test('mapa: abre pelo botão, pinta os bairros pela urgência, legenda e resumo; volta para a lista', pular, async () => {
  const { pagina: p, contexto, erros } = await abrir({ largura: 390, altura: 844 });
  await p.locator('article').first().waitFor();
  assert.equal(await p.locator('[data-vista="lista"]').getAttribute('aria-pressed'), 'true');
  assert.equal(await p.locator('#mapa').isHidden(), true);

  await p.click('[data-vista="mapa"]');
  await esperarMapa(p);
  assert.match(p.url(), /v=mapa/);
  assert.equal(await p.locator('[data-vista="mapa"]').getAttribute('aria-pressed'), 'true');
  assert.equal(await p.locator('#lista').isHidden(), true);
  assert.equal(await p.locator('#filtros').isHidden(), true);
  assert.equal(await p.locator('path.bairro').count(), 94);

  assert.equal(await p.locator('#mapa-resumo').textContent(),
    'Água: 2 bairros sem água agora · 2 bairros com desligamento hoje ou amanhã · 11 bairros mais adiante.');
  assert.deepEqual(await p.locator('[data-legenda]').allTextContents(), ['Sem água agora (2)', 'Hoje ou amanhã (2)', 'Mais adiante (11)']);

  assert.equal(await contorno(p, 'SAO JOAO').getAttribute('fill'), '#dc2626');
  assert.equal(await contorno(p, 'JARDIM ITU').getAttribute('fill'), '#f59e0b');
  assert.equal(await contorno(p, 'PETROPOLIS').getAttribute('fill'), '#0ea5e9');
  assert.equal(await contorno(p, 'JARDIM BOTANICO').getAttribute('fill-opacity'), '0.25');
  assert.equal(await contorno(p, 'JARDIM BOTANICO').getAttribute('stroke-dasharray'), '5 4');
  assert.equal(await contorno(p, 'CENTRO HISTORICO').getAttribute('fill-opacity'), '0.06');

  // Botões dos bairros afetados: os de agora primeiro.
  const nomes = await p.locator('#mapa-afetados button').allTextContents();
  assert.deepEqual(nomes.slice(0, 4), ['Anchieta', 'São João', 'Jardim Itu', 'Jardim Sabará']);
  assert.ok(nomes.includes('Jardim Botânico (parte)'));
  // "Parque do Arvoredo" não é bairro oficial: avisa que não aparece pintado.
  assert.match(await p.locator('#mapa-fora').textContent(), /Parque do Arvoredo/);

  // O mapa cabe no celular e não passa da largura.
  const caixa = await p.locator('#mapa-area').boundingBox();
  assert.ok(caixa.height >= 320 && caixa.width <= 390, JSON.stringify(caixa));
  assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= 390));

  // No celular, tocar num bairro lá embaixo traz o mapa de volta para a tela, abaixo da barra de busca.
  await p.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await p.click('[data-bairro="PETROPOLIS"]');
  await p.locator('.leaflet-popup [data-balao="PETROPOLIS"]').waitFor();
  await p.waitForFunction(() => {
    const topo = document.getElementById('mapa-area').getBoundingClientRect().top;
    const barra = document.getElementById('busca').getBoundingClientRect().bottom;
    return topo >= barra && topo < innerHeight / 2;
  });

  await p.click('[data-vista="lista"]');
  await p.locator('article').first().waitFor();
  assert.equal(await p.locator('#mapa').isHidden(), true);
  assert.doesNotMatch(p.url(), /v=mapa/);
  // Mapa de novo: não recarrega nada, continua pintado.
  await p.click('[data-vista="mapa"]');
  assert.equal(await contorno(p, 'SAO JOAO').getAttribute('fill'), '#dc2626');
  assert.deepEqual(erros, []);
  await contexto.close();
});

test('mapa: tocar num bairro abre o balão e mostra os desligamentos dele embaixo', pular, async () => {
  const { pagina: p, contexto, erros } = await abrir({ caminho: '/?v=mapa' });
  await esperarMapa(p);
  assert.match(await p.locator('#mapa-bairro').textContent(), /Toque num bairro/);

  await clicarNoBairro(p, 'SAO JOAO');
  const balao = p.locator('.leaflet-popup [data-balao="SAO JOAO"]');
  await balao.waitFor();
  assert.match(await balao.textContent(), /São João.*Sem água agora · previsão era 9h30 · emergência/s);
  assert.equal(await p.locator('[data-bairro-escolhido]').textContent(), 'São João');
  assert.equal(await p.locator('#mapa-bairro article').count(), 1);
  assert.equal(await p.locator('#mapa-bairro article [data-titulo]').textContent(), 'São João');
  assert.equal(await p.locator('[data-bairro="SAO JOAO"]').getAttribute('aria-pressed'), 'true');
  assert.equal(await contorno(p, 'SAO JOAO').getAttribute('stroke'), '#0f172a');

  // O cartão abre ali mesmo.
  await p.locator('#mapa-bairro article button[aria-expanded]').click();
  assert.match(await p.locator('#mapa-bairro article [id^="det-"]').innerText(), /Previsão era 9h30/);

  // Bairro sem desligamento.
  await clicarNoBairro(p, 'CENTRO HISTORICO');
  await p.locator('.leaflet-popup [data-balao="CENTRO HISTORICO"]').waitFor();
  assert.match(await balaoDe(p, 'CENTRO HISTORICO').textContent(), /Nenhum desligamento de água previsto/);
  assert.equal(await p.locator('#mapa-bairro [data-vazio]').textContent(), 'Nenhum desligamento de água previsto neste bairro.');
  assert.deepEqual(erros, []);
  await contexto.close();
});

test('mapa: a busca leva ao bairro; botão de bairro afetado; nada encontrado', pular, async () => {
  const { pagina: p, contexto, erros } = await abrir({ caminho: '/?v=mapa' });
  await esperarMapa(p);
  assert.equal(await p.locator('#busca').getAttribute('placeholder'), 'Buscar bairro (ex.: Petrópolis)');

  await p.fill('#busca', 'petro');
  await p.locator('.leaflet-popup [data-balao="PETROPOLIS"]').waitFor();
  assert.match(await balaoDe(p, 'PETROPOLIS').textContent(), /qui, 17\/12, 6h – 8h/);
  assert.equal(await p.locator('[data-bairro-escolhido]').textContent(), 'Petrópolis');
  assert.match(p.url(), /q=petro/);

  await p.click('[data-bairro="JARDIM BOTANICO"]');
  await p.locator('.leaflet-popup [data-balao="JARDIM BOTANICO"]').waitFor();
  assert.match(await balaoDe(p, 'JARDIM BOTANICO').textContent(), /parte do bairro/);

  await p.fill('#busca', 'xyz');
  await p.locator('[data-busca-sem-bairro]').waitFor();
  assert.equal(await p.locator('[data-busca-sem-bairro]').textContent(), 'Nenhum bairro encontrado para “xyz”.');
  assert.deepEqual(erros, []);
  await contexto.close();
});

test('mapa: abrir com busca na URL já mostra o bairro', pular, async () => {
  const { pagina: p, contexto, erros } = await abrir({ caminho: '/?v=mapa&q=anchieta' });
  await esperarMapa(p);
  await p.locator('[data-bairro-escolhido]').waitFor();
  assert.equal(await p.locator('[data-bairro-escolhido]').textContent(), 'Anchieta');
  assert.equal(await contorno(p, 'ANCHIETA').getAttribute('stroke'), '#0f172a');
  assert.deepEqual(erros, []);
  await contexto.close();
});

test('mapa: seus lugares aparecem no bairro de cada um (só os que acompanham água)', pular, async () => {
  const agora = Date.now();
  const UID = 'uid_kaue_exemplo_com';
  const lugar = (apelido, bairroChave, agua = true) => ({ apelido, rua: 'Rua X', numero: 1, bairroChave, luz: true, agua, criadoEm: agora, atualizadoEm: agora });
  const { pagina: p, contexto, erros } = await abrir({
    caminho: '/?v=mapa',
    config: 'teste',
    usuarioInicial: { email: 'kaue@exemplo.com', displayName: 'Kaue' },
    docs: {
      [`users/${UID}/lugares/a1`]: lugar('Casa', 'PETROPOLIS'),
      [`users/${UID}/lugares/a2`]: lugar('Mãe', 'PETROPOLIS'),
      [`users/${UID}/lugares/a3`]: lugar('Escritório', 'CENTRO HISTORICO', false),
    },
  });
  await esperarMapa(p);
  const marcador = p.locator('[data-lugar-mapa="PETROPOLIS"]');
  await marcador.waitFor();
  assert.equal(await marcador.textContent(), 'Casa, Mãe');
  assert.equal(await p.locator('[data-lugar-mapa]').count(), 1);
  await marcador.click();
  await p.locator('.leaflet-popup [data-balao="PETROPOLIS"]').waitFor();
  assert.deepEqual(erros, []);
  await contexto.close();
});

test('mapa: CDN fora do ar mostra o erro com "Tentar de novo"; arquivo alterado no CDN é recusado', pular, async () => {
  const { pagina: p, contexto, erros, leaflet } = await abrir({ caminho: '/?v=mapa', leaflet: 'fora' });
  await p.locator('[data-mapa-erro]').waitFor();
  assert.match(await p.locator('[data-mapa-erro]').textContent(), /Não foi possível carregar o mapa\..*LEAFLET: não carregou/s);
  // O resto da tela continua: os botões dos bairros afetados funcionam.
  assert.equal(await p.locator('#mapa-afetados button').count(), 15);

  leaflet.modo = 'normal';
  await p.click('[data-mapa-erro] button');
  await esperarMapa(p);
  assert.equal(await p.locator('[data-mapa-erro]').count(), 0);
  assert.deepEqual(erros, []);
  await contexto.close();

  const c2 = await abrir({ caminho: '/?v=mapa', leaflet: 'alterado' });
  await c2.pagina.locator('[data-mapa-erro]').waitFor();
  assert.equal(await c2.pagina.locator('path.bairro').count(), 0);
  assert.equal(await c2.pagina.evaluate(() => typeof window.L), 'undefined');
  await c2.contexto.close();
});

test('lista: Leaflet e limites dos bairros só carregam quando a pessoa abre o mapa', pular, async () => {
  const { pagina: p, contexto, leaflet } = await abrir();
  const pedidos = [];
  p.on('request', (r) => pedidos.push(r.url()));
  await p.locator('article').first().waitFor();
  await p.waitForTimeout(300);
  assert.equal(leaflet.pedidos, 0);
  assert.ok(!pedidos.some((u) => u.includes('bairros-mapa.json')));
  await contexto.close();
});

test('aviso de desligamento (?abrir=) com o mapa aberto volta para a lista', pular, async () => {
  const { pagina: p, contexto } = await abrir({ caminho: '/?v=mapa' });
  await esperarMapa(p);
  const id = await p.evaluate(async () => (await (await fetch('/api/desligamentos')).json()).desligamentos.find((d) => d.servico === 'agua').id);
  await p.goto(`${nav.base}/?v=mapa&abrir=${id}`);
  await p.locator(`#lista article[data-id="${id}"] [id^="det-"]`).waitFor();
  assert.equal(await p.locator('#mapa').isHidden(), true);
  await contexto.close();
});
