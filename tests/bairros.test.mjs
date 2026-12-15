import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BAIRROS, acharBairros, nomeParaMostrar, emTitulo } from '../lib/bairros.js';
import { bairrosDasRegioes } from '../lib/coleta.js';
import { lerRegioes } from '../lib/normalizar.js';

test('são 94 bairros oficiais, sem repetição', () => {
  assert.equal(BAIRROS.length, 94);
  assert.equal(new Set(BAIRROS.map((b) => b.chave)).size, 94);
  // Os nomes de região do Orçamento Participativo não entram.
  for (const r of ['CENTRO SUL', 'EIXO BALTAZAR', 'ILHAS', 'NORTE', 'CRUZEIRO', 'HUMAITA/NAVEGANTES']) {
    assert.ok(!BAIRROS.some((b) => b.chave === r), r);
  }
});

test('acharBairros: exato, apelidos das fontes e "contém"', () => {
  const chaves = (n) => acharBairros(n).bairros.map((b) => b.chave);
  assert.deepEqual(acharBairros('PETROPOLIS'), { bairros: [{ chave: 'PETROPOLIS', nome: 'Petrópolis' }], como: 'exato' });
  assert.deepEqual(chaves('Petrópolis'), ['PETROPOLIS']);
  assert.deepEqual(chaves('MOINHOS VENTO'), ['MOINHOS DE VENTO']); // cartão do DMAE
  assert.deepEqual(chaves('JARDIM ITU-SABARA'), ['JARDIM ITU', 'JARDIM SABARA']);
  assert.deepEqual(chaves('ILHA DOS MARINHEIROS'), ['ARQUIPELAGO']);
  assert.deepEqual(chaves('ILHA DE QUALQUER COISA'), ['ARQUIPELAGO']);
  assert.deepEqual(chaves('Centro'), ['CENTRO HISTORICO']);
  assert.deepEqual(chaves('CEL. APARICIO BORGES'), ['CORONEL APARICIO BORGES']);
  assert.deepEqual(acharBairros('LOTEAMENTO ENCOSTA DO SUL JARDIM ISABEL'), {
    bairros: [{ chave: 'JARDIM ISABEL', nome: 'Jardim Isabel' }],
    como: 'contem',
  });
  // O mais longo ganha: "Morro Santana" não traz "Santana" junto.
  assert.deepEqual(chaves('VILA DO MORRO SANTANA'), ['MORRO SANTANA']);
  assert.deepEqual(chaves('BOA VISTA DO SUL'), ['BOA VISTA DO SUL']);
  assert.deepEqual(acharBairros('PROTASIO ALVES'), { bairros: [], como: null });
  assert.deepEqual(acharBairros(''), { bairros: [], como: null });
});

test('nomeParaMostrar e emTitulo', () => {
  assert.equal(nomeParaMostrar('SAO JOAO'), 'São João');
  assert.equal(nomeParaMostrar('MOINHOS VENTO'), 'Moinhos de Vento');
  assert.equal(nomeParaMostrar('PROTASIO ALVES'), 'Protasio Alves');
  assert.equal(nomeParaMostrar('PARQUE DO ARVOREDO'), 'Parque do Arvoredo');
  assert.equal(emTitulo('COSTA E SILVA'), 'Costa e Silva');
});

test('bairrosDasRegioes: texto real do DMAE vira bairros oficiais', () => {
  const regioes = lerRegioes(
    'AUXILIADORA, BOM FIM, RIO BRANCO, BELA VISTA, INDEPENDêNCIA, JARDIM BOTâNICO (PARTE), MOINHOS DE VENTO, MONTSERRAT, PETRóPOLIS ; RIO BRANCO; (JARDIM DO SALSO E BOM JESUS )'
  );
  const r = bairrosDasRegioes(regioes, 'MOINHOS VENTO');
  assert.deepEqual(r.bairrosAfetados.map((b) => [b.nome, b.parcial]), [
    ['Auxiliadora', false], ['Bom Fim', false], ['Rio Branco', false], ['Bela Vista', false], ['Independência', false],
    ['Jardim Botânico', true], ['Moinhos de Vento', false], ['Montserrat', false], ['Petrópolis', false],
    ['Jardim do Salso', false], ['Bom Jesus', false],
  ]);
  assert.deepEqual(r.regioesSemBairro, []);

  const r2 = bairrosDasRegioes(lerRegioes('IPANEMA ; CONJ RES PEDRA REDONDA ; J ISABEL ; LOT ENCOSTA DO SUL JARDIM ISABEL'), 'IPANEMA');
  assert.deepEqual(r2.bairrosAfetados.map((b) => [b.nome, b.parcial]), [
    ['Ipanema', false], ['Pedra Redonda', true], ['Jardim Isabel', false],
  ]);

  const r3 = bairrosDasRegioes(lerRegioes('JD.ITU-SABARÃ¡; PQ.DO ARVOREDO'), 'SARANDI');
  assert.deepEqual(r3.bairrosAfetados.map((b) => b.nome), ['Jardim Itu', 'Jardim Sabará']);
  assert.deepEqual(r3.regioesSemBairro, ['Parque do Arvoredo']);

  // Sem regiões, usa o bairro do cartão.
  assert.deepEqual(bairrosDasRegioes([], 'PRAIA DE BELAS').bairrosAfetados.map((b) => b.nome), ['Praia de Belas']);
});
