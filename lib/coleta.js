// Coleta: lê as fontes, monta os desligamentos normalizados e grava um retrato.
// Tudo que fala com o banco passa pelo "armazem" (Firestore de verdade, ou falso nos testes).

import {
  FONTES, baixar, lerDmae, lerAgencia, corpoAgencia, descobrirVersaoAgencia, pareceBloqueio, hojeEmPoa,
} from './fontes.js';
import { semAcento, consertarTextoQuebrado, normalizarEndereco, lerRegioes, paraDataHora, hashCurto } from './normalizar.js';
import { acharBairros, nomeParaMostrar, emTitulo } from './bairros.js';

// Regiões do DMAE → bairros oficiais afetados (sem repetir) e o que não é bairro oficial (vilas, loteamentos...).
export function bairrosDasRegioes(regioes, bairroDoCartao) {
  const afetados = new Map();
  const semBairro = [];
  const lista = regioes.length ? regioes : bairroDoCartao ? [{ nome: bairroDoCartao, parcial: false }] : [];
  for (const r of lista) {
    const { bairros, como } = acharBairros(r.nome);
    if (!bairros.length) {
      semBairro.push(emTitulo(r.nome));
      continue;
    }
    // "Loteamento X do bairro Y" afeta só parte do bairro Y.
    const parcial = r.parcial || como === 'contem';
    for (const b of bairros) {
      const antes = afetados.get(b.chave);
      afetados.set(b.chave, { chave: b.chave, nome: b.nome, parcial: antes ? antes.parcial && parcial : parcial });
    }
  }
  return { bairrosAfetados: [...afetados.values()], regioesSemBairro: [...new Set(semBairro)] };
}

export const INTERVALO_MINIMO_MS = 10 * 60 * 1000; // no máximo uma coleta a cada 10 min
export const RESERVA_MS = 2 * 60 * 1000; // uma coleta travada libera a vez depois de 2 min

const dia = (iso) => (iso ? iso.slice(0, 10) : null);

// Um desligamento continua na lista se termina (ou começa) hoje ou depois,
// ou se ainda consta "em execução" (mesmo com a previsão vencida).
export function aindaVale(d, hoje) {
  if (d.emExecucao) return true;
  const ref = dia(d.fim) ?? dia(d.inicio);
  return ref !== null && ref >= hoje;
}

function porData(a, b) {
  return (a.inicio ?? a.fim ?? '').localeCompare(b.inicio ?? b.fim ?? '');
}

// ---------- Luz: Agência Virtual da CEEE ----------

// As linhas vêm uma por endereço. Agrupa por horário e código de rede.
export function desligamentosDaAgencia(linhas, agora = new Date()) {
  const hoje = hojeEmPoa(agora);
  const grupos = new Map();
  for (const l of linhas) {
    const inicio = paraDataHora(l.inicio);
    const fim = paraDataHora(l.fim);
    const codigoRede = l.bairro || null;
    const chave = `${inicio}|${fim}|${codigoRede}`;
    if (!grupos.has(chave)) {
      grupos.set(chave, {
        id: `luz-${hashCurto(chave)}`,
        servico: 'luz',
        fonte: 'ceee',
        natureza: 'programado',
        inicio,
        fim,
        situacao: 'Previsto',
        emExecucao: false,
        bairro: null, // a CEEE manda códigos de rede, não nomes de bairro
        codigoRede,
        descricao: l.descricao || null,
        enderecos: [],
      });
    }
    const { chave: rua, numero } = normalizarEndereco(l.endereco);
    grupos.get(chave).enderecos.push({ texto: l.endereco, rua, numero });
  }
  return [...grupos.values()].filter((d) => aindaVale(d, hoje)).sort(porData);
}

// ---------- Água: DMAE ----------

export function desligamentosDoDmae(paradas, agora = new Date()) {
  const hoje = hojeEmPoa(agora);
  return paradas
    .map((p) => {
      const inicio = paraDataHora(p.inicio); // "-" vira null: início não informado
      const fim = paraDataHora(p.fim);
      const bairro = semAcento(p.bairro);
      const situacao = consertarTextoQuebrado(p.situacao).trim();
      const emExecucao = /EXECU/.test(semAcento(situacao));
      const natureza = /EMERGENC/.test(semAcento(p.tipo)) ? 'emergencial' : 'programado';
      const regioes = lerRegioes(p.regioes);
      const oficial = acharBairros(bairro);
      return {
        id: `agua-${hashCurto(`${bairro}|${semAcento(p.local)}|${semAcento(p.tipo)}|${inicio ?? ''}`)}`,
        servico: 'agua',
        fonte: 'dmae',
        natureza,
        inicio,
        fim,
        situacao,
        emExecucao,
        previsaoVencida: Boolean(emExecucao && fim && Date.parse(fim) < agora.getTime()),
        bairro,
        bairroNome: nomeParaMostrar(bairro),
        bairroChave: oficial.bairros.length === 1 && oficial.como !== 'contem' ? oficial.bairros[0].chave : null,
        tipo: consertarTextoQuebrado(p.tipo).trim(),
        local: consertarTextoQuebrado(p.local).trim(),
        regioesTexto: consertarTextoQuebrado(p.regioes).trim(),
        regioes,
        ...bairrosDasRegioes(regioes, bairro),
      };
    })
    .filter((d) => aindaVale(d, hoje))
    .sort(porData);
}

// ---------- Leitura de cada fonte ----------

async function lerFonteDmae({ fetchImpl, agora }) {
  const r = await baixar(FONTES.dmae.url, { fetchImpl, timeoutMs: 20000 });
  if (!r.ok) return { ok: false, erro: r.http && pareceBloqueio(r) ? `POSSIVEL_BLOQUEIO: ${r.erro}` : r.erro };
  let paradas;
  try {
    paradas = lerDmae(r.texto);
  } catch (e) {
    return { ok: false, erro: `EXTRACAO_FALHOU: ${e.message}` };
  }
  if (paradas.length === 0 && pareceBloqueio(r)) {
    return { ok: false, erro: 'POSSIVEL_BLOQUEIO: a página abriu, mas parece uma tela de bloqueio' };
  }
  const desligamentos = desligamentosDoDmae(paradas, agora);
  const datas = paradas.map((p) => dia(paraDataHora(p.inicio) ?? paraDataHora(p.fim))).filter(Boolean).sort();
  return {
    ok: true,
    desligamentos,
    info: { itensNaFonte: paradas.length, ultimaDataNaFonte: datas.at(-1) ?? null },
  };
}

async function pedirAgencia(versao, fetchImpl) {
  const r = await baixar(FONTES.agencia.url, {
    fetchImpl,
    metodo: 'POST',
    corpo: corpoAgencia('RS', 'Porto alegre', versao),
    cabecalhos: {
      'Content-Type': 'application/json; charset=UTF-8',
      Accept: 'application/json',
      Origin: 'https://agenciavirtual.equatorialenergia.com.br',
      Referer: FONTES.agencia.pagina,
    },
    timeoutMs: 30000,
  });
  if (!r.ok) {
    return { ok: false, erro: r.http && pareceBloqueio(r) ? `POSSIVEL_BLOQUEIO: ${r.erro}` : r.erro, rede: !r.http };
  }
  try {
    return { ok: true, ...lerAgencia(r.texto) };
  } catch (e) {
    return { ok: false, erro: pareceBloqueio(r) ? 'POSSIVEL_BLOQUEIO: tela de proteção em vez dos dados' : `EXTRACAO_FALHOU: ${e.message}` };
  }
}

async function lerFonteAgencia({ fetchImpl, agora, versaoSalva }) {
  const padrao = { moduleVersion: FONTES.agencia.moduleVersion, apiVersion: FONTES.agencia.apiVersion };
  let versao = versaoSalva?.moduleVersion && versaoSalva?.apiVersion ? versaoSalva : padrao;
  let versaoNova = null;

  let r = await pedirAgencia(versao, fetchImpl);
  // Se a Equatorial publicou uma versão nova do app, descobre os valores novos e tenta de novo.
  if ((!r.ok && !r.rede) || r.versaoMudou) {
    try {
      const descoberta = await descobrirVersaoAgencia({ fetchImpl });
      if (descoberta.moduleVersion !== versao.moduleVersion || descoberta.apiVersion !== versao.apiVersion) {
        versao = descoberta;
        versaoNova = descoberta;
        r = await pedirAgencia(versao, fetchImpl);
      }
    } catch (e) {
      if (!r.ok) r = { ...r, erro: `${r.erro} (e a versão nova não foi achada: ${e.message})` };
    }
  }
  if (!r.ok) return { ok: false, erro: r.erro, versaoNova };

  const datas = r.linhas.map((l) => dia(paraDataHora(l.inicio))).filter(Boolean).sort();
  return {
    ok: true,
    versaoNova,
    desligamentos: desligamentosDaAgencia(r.linhas, agora),
    info: { itensNaFonte: r.linhas.length, ultimaDataNaFonte: datas.at(-1) ?? null },
  };
}

// ---------- Retrato ----------

// Junta o resultado de uma fonte com o retrato anterior:
// se a fonte falhou, mantém os desligamentos antigos dela que ainda valem.
function parteDaFonte(nome, servico, resultado, anterior, agoraIso, hoje) {
  const statusAnterior = anterior?.fontes?.[nome] ?? null;
  if (resultado.ok) {
    return {
      desligamentos: resultado.desligamentos,
      status: { ok: true, erro: null, lidoEm: agoraIso, dadosDe: agoraIso, desligamentos: resultado.desligamentos.length, ...resultado.info },
    };
  }
  const antigos = (anterior?.desligamentos ?? []).filter((d) => d.servico === servico && aindaVale(d, hoje));
  return {
    desligamentos: antigos,
    status: {
      ok: false,
      erro: resultado.erro,
      lidoEm: agoraIso,
      dadosDe: statusAnterior?.dadosDe ?? null,
      desligamentos: antigos.length,
      itensNaFonte: statusAnterior?.itensNaFonte ?? null,
      ultimaDataNaFonte: statusAnterior?.ultimaDataNaFonte ?? null,
    },
  };
}

export function montarRetrato({ dmae, ceee, anterior, agora }) {
  const agoraIso = agora.toISOString();
  const hoje = hojeEmPoa(agora);
  const agua = parteDaFonte('dmae', 'agua', dmae, anterior, agoraIso, hoje);
  const luz = parteDaFonte('ceee', 'luz', ceee, anterior, agoraIso, hoje);
  return {
    versaoFormato: 1,
    geradoEm: agoraIso,
    fontes: { dmae: agua.status, ceee: luz.status },
    desligamentos: [...agua.desligamentos, ...luz.desligamentos].sort(porData),
  };
}

// ---------- Coleta completa ----------

export async function coletar({ armazem, fetchImpl = fetch, agora = () => new Date() }) {
  const inicio = agora();
  const vez = await armazem.reservarColeta(inicio, { intervaloMinimoMs: INTERVALO_MINIMO_MS, reservaMs: RESERVA_MS });
  if (!vez.ok) return { coletou: false, motivo: vez.motivo, ultimaColetaEm: vez.ultimaColetaEm ?? null };

  try {
    const [anterior, versaoSalva] = await Promise.all([armazem.lerAtual(), armazem.lerVersaoAgencia()]);
    const t = agora();
    const [dmae, ceee] = await Promise.all([
      lerFonteDmae({ fetchImpl, agora: t }),
      lerFonteAgencia({ fetchImpl, agora: t, versaoSalva }),
    ]);
    const retrato = montarRetrato({ dmae, ceee, anterior, agora: t });

    await armazem.salvarRetrato(retrato);
    if (ceee.versaoNova) await armazem.salvarVersaoAgencia({ ...ceee.versaoNova, achadaEm: t.toISOString() });
    await armazem.registrarHistorico(hojeEmPoa(t), {
      atualizadoEm: t.toISOString(),
      dmaeOk: retrato.fontes.dmae.ok,
      dmaeDesligamentos: retrato.fontes.dmae.desligamentos,
      ceeeOk: retrato.fontes.ceee.ok,
      ceeeItensNaFonte: retrato.fontes.ceee.itensNaFonte ?? null,
      ceeeUltimaDataNaFonte: retrato.fontes.ceee.ultimaDataNaFonte ?? null,
      ceeeDesligamentos: retrato.fontes.ceee.desligamentos,
    });
    await armazem.liberarColeta(agora(), { ok: true, erro: null });

    return {
      coletou: true,
      geradoEm: retrato.geradoEm,
      fontes: retrato.fontes,
      desligamentos: { agua: retrato.fontes.dmae.desligamentos, luz: retrato.fontes.ceee.desligamentos },
      versaoAgenciaNova: Boolean(ceee.versaoNova),
    };
  } catch (e) {
    await armazem.liberarColeta(agora(), { ok: false, erro: e.message }).catch(() => {});
    throw e;
  }
}
