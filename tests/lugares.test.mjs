import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validarLugar, mesmaRua, alcance, situacaoDoLugar, eventosDosLugares, nomeDoBairro } from '../web/lugares.js';
import { AGORA, respostaApi, amostraDesligamentos } from './apoio/amostras.mjs';

const evs = amostraDesligamentos();
const luz = evs.find((e) => e.servico === 'luz');
const moinhos = evs.find((e) => e.bairro === 'MOINHOS VENTO');
const saoJoao = evs.find((e) => e.bairro === 'SAO JOAO');
const lugar = (x) => ({ apelido: 'Casa', rua: 'R X', numero: null, bairroChave: 'CENTRO HISTORICO', luz: true, agua: true, ...x });

test('validarLugar: campos certos, número junto da rua, erros claros', () => {
  const ok = validarLugar({ apelido: '  Casa ', rua: 'Av. Protásio  Alves', numero: '120', bairroChave: 'PETROPOLIS', luz: true, agua: true });
  assert.deepEqual(ok, { ok: true, erros: {}, dados: { apelido: 'Casa', rua: 'Av. Protásio Alves', numero: 120, bairroChave: 'PETROPOLIS', luz: true, agua: true } });

  const junto = validarLugar({ apelido: 'Trabalho', rua: 'Rua Doutora Lenita Perondi Luz, 132', numero: '', bairroChave: 'PONTA GROSSA', luz: true, agua: false });
  assert.equal(junto.dados.rua, 'Rua Doutora Lenita Perondi Luz');
  assert.equal(junto.dados.numero, 132);

  assert.equal(validarLugar({ apelido: 'A', rua: 'Rua 7 de Setembro', numero: '', bairroChave: 'CENTRO HISTORICO', luz: true }).dados.numero, null);
  assert.equal(validarLugar({ apelido: 'A', rua: 'R X', numero: '52A', bairroChave: 'CENTRO HISTORICO', luz: true }).dados.numero, 52);

  const ruim = validarLugar({ apelido: '', rua: 'x', numero: 'casa 3', bairroChave: 'NARNIA', luz: false, agua: false });
  assert.equal(ruim.ok, false);
  assert.deepEqual(Object.keys(ruim.erros).sort(), ['apelido', 'bairroChave', 'numero', 'rua', 'servicos']);
  assert.equal(ruim.dados, null);
  assert.equal(validarLugar({ apelido: 'x'.repeat(41), rua: 'R X', bairroChave: 'CENTRO HISTORICO', luz: true }).erros.apelido, 'Use até 40 letras.');
});

test('mesmaRua: igual, ou igual sem título', () => {
  assert.equal(mesmaRua('PROTASIO ALVES', 'PROTASIO ALVES'), true);
  assert.equal(mesmaRua('NILO PECANHA', 'DR NILO PECANHA'), true);
  assert.equal(mesmaRua('LENITA PERONDI LUZ', 'DRA LENITA PERONDI LUZ'), true);
  assert.equal(mesmaRua('PROTASIO ALVES', 'BENTO GONCALVES'), false);
  assert.equal(mesmaRua('', 'X'), false);
});

test('alcance: luz por rua e número; água por bairro, parte do bairro ou não', () => {
  assert.equal(alcance(lugar({ rua: 'Avenida Protásio Alves', numero: 120 }), luz), 'numero');
  assert.equal(alcance(lugar({ rua: 'Av Protasio Alves 120', numero: null }), luz), 'numero'); // número escrito na rua
  assert.equal(alcance(lugar({ rua: 'Av. Protásio Alves', numero: 999 }), luz), 'rua');
  assert.equal(alcance(lugar({ rua: 'Rua Lenita Perondi Luz', numero: 132 }), luz), 'numero'); // sem o "Dra."
  assert.equal(alcance(lugar({ rua: 'Rua Bento Gonçalves', numero: 120 }), luz), null);

  assert.equal(alcance(lugar({ bairroChave: 'PETROPOLIS' }), moinhos), 'bairro');
  assert.equal(alcance(lugar({ bairroChave: 'JARDIM BOTANICO' }), moinhos), 'parte');
  assert.equal(alcance(lugar({ bairroChave: 'SARANDI' }), moinhos), null);
});

test('situacaoDoLugar: agora, previsto, nada, fonte parada, serviço desligado', () => {
  const dados = respostaApi();
  const s1 = situacaoDoLugar(lugar({ rua: 'Av. Protásio Alves', numero: 100, bairroChave: 'ANCHIETA' }), dados, AGORA);
  assert.equal(s1.luz.estado, 'previsto');
  assert.equal(s1.luz.certeza, 'numero');
  assert.equal(s1.luz.texto, 'Sem luz amanhã, 9h – 13h · seu número está na lista');
  assert.equal(s1.luz.eventoId, luz.id);
  assert.equal(s1.agua.estado, 'agora');
  assert.equal(s1.agua.texto, 'Sem água agora · emergência · previsão era 9h30 · seu bairro está na região afetada');
  assert.equal(s1.agua.eventoId, saoJoao.id);

  const s2 = situacaoDoLugar(lugar({ bairroChave: 'JARDIM BOTANICO', luz: false }), dados, AGORA);
  assert.equal(s2.luz, null);
  assert.equal(s2.agua.texto, 'Sem água qui, 17/12, 6h – 8h · pode afetar (parte do bairro)');

  const s3 = situacaoDoLugar(lugar({ bairroChave: 'CRISTAL' }), dados, AGORA);
  assert.deepEqual(s3.agua, { estado: 'normal', texto: 'Água: nenhum desligamento previsto' });
  assert.deepEqual(s3.luz, { estado: 'normal', texto: 'Luz: nenhum desligamento previsto' });

  // CEEE parada no tempo: não dá para dizer "normal".
  const parada = respostaApi({
    desligamentos: evs.filter((e) => e.servico === 'agua'),
    fontes: {
      dmae: { ok: false, erro: 'HTTP_502', lidoEm: '2026-12-15T14:00:00Z', dadosDe: null },
      ceee: { ok: true, desligamentos: 0, ultimaDataNaFonte: '2026-12-03' },
    },
  });
  const s4 = situacaoDoLugar(lugar({ bairroChave: 'CRISTAL' }), parada, AGORA);
  assert.deepEqual(s4.luz, { estado: 'sem-dados', texto: 'Luz: sem dados em dia da CEEE · confira no site', link: 'https://ceee.equatorialenergia.com.br/desligamento-programado/' });
  assert.deepEqual(s4.agua, { estado: 'sem-dados', texto: 'Água: não foi possível checar agora (DMAE fora do ar)' });
});

test('eventosDosLugares: junta os desligamentos de todos os lugares, respeitando luz/água desligados', () => {
  const ids = eventosDosLugares([lugar({ bairroChave: 'PETROPOLIS', luz: false, rua: 'Av Protasio Alves', numero: 100 }), lugar({ bairroChave: 'ANCHIETA', agua: false })], evs);
  assert.deepEqual([...ids], [moinhos.id]);
  assert.deepEqual([...eventosDosLugares([], evs)], []);
  assert.equal(nomeDoBairro('JARDIM BOTANICO'), 'Jardim Botânico');
});
