import { test } from 'node:test';
import assert from 'node:assert/strict';
import { consertarTextoQuebrado, semAcento, normalizarEndereco, lerRegioes, paraDataHora, hashCurto } from '../lib/normalizar.js';

test('consertarTextoQuebrado e semAcento (texto real do DMAE)', () => {
  assert.equal(consertarTextoQuebrado('JD.ITU-SABARÃ¡'), 'JD.ITU-SABARá');
  assert.equal(semAcento('JD.ITU-SABARÃ¡'), 'JD.ITU-SABARA');
  assert.equal(semAcento('INDEPENDêNCIA'), 'INDEPENDENCIA');
  assert.equal(semAcento('  Ilha do  Pavão '), 'ILHA DO PAVAO');
  assert.equal(semAcento(null), '');
});

test('normalizarEndereco: formatos da CEEE e o que a pessoa digita dão a mesma chave', () => {
  const ceee = normalizarEndereco('R. DRA.LENITA PERONDI LUZ, 132');
  const pessoa = normalizarEndereco('Rua Doutora Lenita Perondi Luz 132');
  assert.deepEqual(ceee, { tipo: 'R', chave: 'DRA LENITA PERONDI LUZ', numero: 132 });
  assert.deepEqual(pessoa, ceee);

  assert.deepEqual(normalizarEndereco('AV BENTO GONCALVES, 4011'), { tipo: 'AV', chave: 'BENTO GONCALVES', numero: 4011 });
  assert.deepEqual(normalizarEndereco('Avenida Bento Gonçalves, nº 4011'), { tipo: 'AV', chave: 'BENTO GONCALVES', numero: 4011 });
  assert.deepEqual(normalizarEndereco('ET RETIRO DA PONTA GROSSA, 777'), { tipo: 'EST', chave: 'RETIRO PONTA GROSSA', numero: 777 });
  assert.deepEqual(normalizarEndereco('EST DAS QUIRINAS, 994'), { tipo: 'EST', chave: 'QUIRINAS', numero: 994 });
});

test('normalizarEndereco: rua com número no nome e sem número de casa', () => {
  assert.deepEqual(normalizarEndereco('AV 24 DE OUTUBRO, 1500'), { tipo: 'AV', chave: '24 OUTUBRO', numero: 1500 });
  assert.deepEqual(normalizarEndereco('R 7 DE SETEMBRO'), { tipo: 'R', chave: '7 SETEMBRO', numero: null });
  assert.deepEqual(normalizarEndereco('Rua General Sérgio de Oliveira 52A'), { tipo: 'R', chave: 'GEN SERGIO OLIVEIRA', numero: 52 });
});

test('lerRegioes: separadores, parte, parênteses e abreviações (textos reais do DMAE)', () => {
  assert.deepEqual(
    lerRegioes('AUXILIADORA, BOM FIM, RIO BRANCO, JARDIM BOTâNICO (PARTE), MOINHOS DE VENTO ; RIO BRANCO;    (JARDIM DO SALSO E BOM JESUS )'),
    [
      { nome: 'AUXILIADORA', parcial: false },
      { nome: 'BOM FIM', parcial: false },
      { nome: 'RIO BRANCO', parcial: false },
      { nome: 'JARDIM BOTANICO', parcial: true },
      { nome: 'MOINHOS DE VENTO', parcial: false },
      { nome: 'JARDIM DO SALSO', parcial: false },
      { nome: 'BOM JESUS', parcial: false },
    ]
  );
  assert.deepEqual(lerRegioes('ILHA DA PINTADA;ILHA DAS FLORES, ILHA DOS MARINHEIROS E ILHA DO PAVãO').map((r) => r.nome), [
    'ILHA DA PINTADA', 'ILHA DAS FLORES', 'ILHA DOS MARINHEIROS', 'ILHA DO PAVAO',
  ]);
  assert.deepEqual(lerRegioes('BOM JESUS(P) ; JD.ITU-SABARÃ¡; PQ.DO ARVOREDO'), [
    { nome: 'BOM JESUS', parcial: true },
    { nome: 'JARDIM ITU-SABARA', parcial: false },
    { nome: 'PARQUE DO ARVOREDO', parcial: false },
  ]);
  assert.deepEqual(lerRegioes('IPANEMA ; J ISABEL ; LOT ENCOSTA DO SUL J. ISABEL').map((r) => r.nome), [
    'IPANEMA', 'JARDIM ISABEL', 'LOTEAMENTO ENCOSTA DO SUL JARDIM ISABEL',
  ]);
  // Inteiro ganha de parcial quando aparecem os dois.
  assert.deepEqual(lerRegioes('AUXILIADORA (P), AUXILIADORA'), [{ nome: 'AUXILIADORA', parcial: false }]);
  assert.deepEqual(lerRegioes(''), []);
});

test('paraDataHora: os três formatos, e "-" vira null', () => {
  assert.equal(paraDataHora('17/12/26 às 06:00'), '2026-12-17T06:00:00-03:00');
  assert.equal(paraDataHora('17/12/26 &agrave;s 06:00'.replace('&agrave;', 'à')), '2026-12-17T06:00:00-03:00');
  assert.equal(paraDataHora('14/12/2026 11:50'), '2026-12-14T11:50:00-03:00');
  assert.equal(paraDataHora('2026-12-02 13:20:00'), '2026-12-02T13:20:00-03:00');
  assert.equal(paraDataHora('-'), null);
  assert.equal(paraDataHora(''), null);
});

test('hashCurto é estável e diferencia entradas', () => {
  assert.equal(hashCurto('a|b'), hashCurto('a|b'));
  assert.notEqual(hashCurto('a|b'), hashCurto('a|c'));
});
