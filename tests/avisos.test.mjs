import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decidirAvisos, emSilencio, momentoDaVespera, chaveDoAviso, textoDoAviso } from '../lib/avisos.js';
import { amostraDesligamentos, respostaApi, AGORA } from './apoio/amostras.mjs';

const evs = amostraDesligamentos();
const luz = evs.find((e) => e.servico === 'luz'); // qua 16/12 9h–13h, Av Protasio Alves 100/120
const saoJoao = evs.find((e) => e.bairro === 'SAO JOAO'); // emergência agora
const moinhos = evs.find((e) => e.bairro === 'MOINHOS VENTO'); // qui 17/12 6h–8h
const retrato = { ...respostaApi(), fontes: { dmae: { ok: true, itensNaFonte: 3 }, ceee: { ok: true, itensNaFonte: 3 } } };

const casa = { uid: 'u1', apelido: 'Casa', rua: 'Av. Protásio Alves', numero: 100, bairroChave: 'ANCHIETA', luz: true, agua: true };
const trabalho = { uid: 'u1', apelido: 'Trabalho', rua: 'Rua Fernando Gomes', numero: 183, bairroChave: 'PETROPOLIS', luz: true, agua: true };
const em = (iso) => new Date(iso);
const decidir = (o) =>
  decidirAvisos({ retrato, lugares: [casa], enviados: new Map(), comInscricao: new Set(['u1']), agora: AGORA, ...o });
const resumo = (avs) => avs.map((a) => `${a.tipo}:${a.eventoId === luz.id ? 'luz' : a.eventoId === saoJoao.id ? 'saoJoao' : a.eventoId === moinhos.id ? 'moinhos' : a.eventoId}`).sort();
const enviado = (uid, ev, tipo, extra = {}) => [chaveDoAviso(uid, ev.id, tipo), { uid, eventoId: ev.id, tipo, evento: ev, ...extra }];

test('silêncio das 22h às 7h e momento da véspera', () => {
  assert.equal(emSilencio(em('2026-12-15T14:30:00Z')), false); // 11h30
  assert.equal(emSilencio(em('2026-12-16T01:00:00Z')), true); // 22h
  assert.equal(emSilencio(em('2026-12-16T09:59:00Z')), true); // 6h59
  assert.equal(emSilencio(em('2026-12-16T10:00:00Z')), false); // 7h
  assert.equal(new Date(momentoDaVespera('2026-12-16T09:00:00-03:00')).toISOString(), '2026-12-15T23:00:00.000Z'); // 15/12 20h
});

test('novo: um aviso por desligamento que atinge o lugar, com texto claro', () => {
  const avs = decidir();
  assert.deepEqual(resumo(avs), ['novo:luz', 'novo:saoJoao']);
  const l = avs.find((a) => a.eventoId === luz.id);
  assert.equal(l.titulo, 'Casa: sem luz amanhã');
  assert.equal(l.corpo, '9h – 13h · seu número está na lista');
  assert.equal(l.url, `/?abrir=${encodeURIComponent(luz.id)}`);
  assert.equal(l.urgente, false);
  const a = avs.find((x) => x.eventoId === saoJoao.id);
  assert.equal(a.titulo, 'Casa: sem água agora');
  assert.equal(a.corpo, 'Emergência · previsão era 9h30 · seu bairro está na região afetada');
  assert.equal(a.urgente, true);
});

test('não repete, respeita quem não tem aparelho e os interruptores de luz/água', () => {
  const enviados = new Map([enviado('u1', luz, 'novo'), enviado('u1', saoJoao, 'novo')]);
  assert.deepEqual(decidir({ enviados }), []);
  assert.deepEqual(decidir({ comInscricao: new Set() }), []);
  assert.deepEqual(resumo(decidir({ lugares: [{ ...casa, agua: false }] })), ['novo:luz']);
});

test('vários lugares da mesma pessoa: um aviso só, com os nomes juntos e a maior certeza', () => {
  const casaNoBomFim = { ...casa, apelido: 'Casa', bairroChave: 'JARDIM BOTANICO', rua: 'R X' }; // parte do bairro
  const avs = decidir({ lugares: [casaNoBomFim, trabalho] });
  const m = avs.filter((a) => a.eventoId === moinhos.id);
  assert.equal(m.length, 1);
  assert.equal(m[0].titulo, 'Casa e Trabalho: sem água qui, 17/12');
  assert.equal(m[0].corpo, '6h – 8h · seu bairro está na região afetada');
});

test('silêncio: só vai o urgente; o resto fica para depois das 7h', () => {
  const noite = em('2026-12-16T01:30:00Z'); // 15/12 22h30
  const avs = decidir({ agora: noite });
  assert.deepEqual(resumo(avs), ['novo:saoJoao']); // emergência em andamento vai
  const manha = em('2026-12-16T10:10:00Z'); // 16/12 7h10 — a luz (9h) agora é urgente e está fora do silêncio
  assert.deepEqual(resumo(decidir({ agora: manha, enviados: new Map([enviado('u1', saoJoao, 'novo')]) })), ['novo:luz']);
});

test('véspera às 20h: lembrete se o novo já foi; se o novo é agora, vale pelos dois', () => {
  const enviados = new Map([enviado('u1', luz, 'novo'), enviado('u1', saoJoao, 'novo')]);
  assert.deepEqual(decidir({ enviados, agora: em('2026-12-15T22:55:00Z') }), []); // 19h55
  const v = decidir({ enviados, agora: em('2026-12-15T23:05:00Z') }); // 20h05
  assert.deepEqual(resumo(v), ['vespera:luz']);
  assert.equal(v[0].titulo, 'Amanhã: Casa sem luz');
  assert.equal(v[0].corpo, '9h – 13h · seu número está na lista');

  const primeiraVez = decidir({ enviados: new Map([enviado('u1', saoJoao, 'novo')]), agora: em('2026-12-15T23:30:00Z') }); // 20h30
  assert.deepEqual(resumo(primeiraVez), ['novo:luz']);
  assert.deepEqual(primeiraVez[0].tambem, [chaveDoAviso('u1', luz.id, 'vespera')]);
});

test('véspera que só sai de manhã (rodada da noite não aconteceu) diz "Hoje"', () => {
  const enviados = new Map([enviado('u1', luz, 'novo'), enviado('u1', saoJoao, 'novo')]);
  const madrugada = decidir({ enviados, agora: em('2026-12-16T04:00:00Z') }); // 16/12 1h: silêncio
  assert.deepEqual(madrugada, []);
  const manha = decidir({ enviados, agora: em('2026-12-16T10:10:00Z') }); // 16/12 7h10, a luz é às 9h
  assert.deepEqual(resumo(manha), ['vespera:luz']);
  assert.equal(manha[0].titulo, 'Hoje: Casa sem luz');
  assert.equal(manha[0].corpo, '9h – 13h · seu número está na lista');
});

test('saiu da lista: avisa uma vez, só com fonte confiável e se ainda ia começar', () => {
  const semLuz = { ...retrato, desligamentos: evs.filter((e) => e.servico !== 'luz') };
  const enviados = new Map([enviado('u1', luz, 'novo', { apelidos: ['Casa'] }), enviado('u1', saoJoao, 'novo')]);
  const r = decidir({ retrato: semLuz, enviados });
  assert.deepEqual(resumo(r), ['removido:luz']);
  assert.equal(r[0].titulo, 'Casa: desligamento saiu da lista');
  assert.equal(r[0].corpo, 'O de amanhã, 9h – 13h (luz) não aparece mais no site da CEEE. Pode ter sido cancelado ou adiado.');

  // Já avisado como removido: não repete.
  const ja = new Map([...enviados, enviado('u1', luz, 'removido')]);
  assert.deepEqual(decidir({ retrato: semLuz, enviados: ja }), []);
  // Fonte com erro ou vazia: não conclui nada.
  const ceeeVazia = { ...semLuz, fontes: { ...semLuz.fontes, ceee: { ok: true, itensNaFonte: 0 } } };
  assert.deepEqual(decidir({ retrato: ceeeVazia, enviados }), []);
  const ceeeErro = { ...semLuz, fontes: { ...semLuz.fontes, ceee: { ok: false, erro: 'HTTP_502' } } };
  assert.deepEqual(decidir({ retrato: ceeeErro, enviados }), []);
  // Já ia começar em menos de 1 h (16/12 8h10): não avisa.
  assert.deepEqual(decidir({ retrato: semLuz, enviados, agora: em('2026-12-16T11:10:00Z') }), []);
});

test('desligamento que já terminou não gera aviso', () => {
  const depois = em('2026-12-16T17:00:00Z'); // 16/12 14h, luz terminou às 13h
  const enviados = new Map([enviado('u1', saoJoao, 'novo')]);
  assert.ok(!resumo(decidir({ agora: depois, enviados })).includes('novo:luz'));
});

test('textoDoAviso: hoje e dia da semana', () => {
  const hoje = { ...moinhos, inicio: '2026-12-15T15:00:00-03:00', fim: '2026-12-15T17:00:00-03:00' };
  assert.equal(textoDoAviso('novo', hoje, { apelidos: ['Mãe'], nivel: 'parte' }, AGORA).titulo, 'Mãe: sem água hoje');
  assert.equal(textoDoAviso('novo', hoje, { apelidos: ['Mãe'], nivel: 'parte' }, AGORA).corpo, '15h – 17h · pode afetar (parte do bairro)');
  assert.equal(textoDoAviso('novo', moinhos, { apelidos: ['A', 'B', 'C'], nivel: 'bairro' }, AGORA).titulo, 'A, B e C: sem água qui, 17/12');
});
