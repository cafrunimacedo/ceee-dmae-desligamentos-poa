// Passo 1: confere se a Vercel consegue ler as fontes e se os dados estão em dia.
// Abre em: /api/teste-fontes  (resposta em cache por 5 min para não sobrecarregar os sites)

import {
  FONTES, baixar, lerCeee, lerDmae, lerAgencia, corpoAgencia,
  pareceBloqueio, paraIso, frescor, hojeEmPoa,
} from '../lib/fontes.js';

export default async function handler(req, res) {
  const t0 = Date.now();
  const hoje = hojeEmPoa();
  const [ceee, agencia, dmae] = await Promise.all([testarCeee(hoje), testarAgencia(hoje), testarDmae(hoje)]);

  const corpo = {
    quando: new Date().toISOString(),
    hojeEmPoa: hoje,
    regiaoVercel: process.env.VERCEL_REGION || null,
    ms: Date.now() - t0,
    resumo: {
      ceeePaginaAntiga: ceee.ok ? 'ok' : ceee.erro,
      ceeeAgenciaVirtual: agencia.ok ? (agencia.deHojeEmDiante > 0 ? 'ok' : 'abre, mas sem dados de hoje em diante') : agencia.erro,
      dmae: dmae.ok ? 'ok' : dmae.erro,
    },
    ceee,
    agencia,
    dmae,
  };

  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=300');
  res.status(200).send(JSON.stringify(corpo, null, 2));
}

function resumoDownload(r) {
  return { http: r.http, urlFinal: r.urlFinal, tipo: r.tipo, charset: r.charset, kb: Math.round(r.bytes / 1024), ms: r.ms };
}

const BLOQUEIO = 'POSSIVEL_BLOQUEIO: o site devolveu a tela de proteção contra robôs (Imperva), não os dados';

async function testarCeee(hoje) {
  const fonte = FONTES.ceee;
  const r = await baixar(fonte.url, { timeoutMs: 40000 });
  const saida = { fonte: fonte.nome, url: fonte.url, ok: false, ...resumoDownload(r), erro: r.erro, aviso: null };
  if (!r.ok) {
    if (r.http && pareceBloqueio(r)) saida.erro = BLOQUEIO;
    return saida;
  }
  try {
    const { municipios, achouMunicipio, linhas } = lerCeee(r.texto);
    if (!achouMunicipio) {
      saida.erro = pareceBloqueio(r)
        ? BLOQUEIO
        : `SEM_PORTO_ALEGRE: a página abriu (${municipios} municípios), mas não achei a tabela de Porto Alegre`;
      return saida;
    }
    Object.assign(saida, {
      ok: true,
      municipios,
      linhasPortoAlegre: linhas.length,
      bairrosPortoAlegre: new Set(linhas.map((l) => l.bairro)).size,
      ...frescor(linhas.map((l) => paraIso(l.data)), hoje),
      amostra: linhas.slice(0, 2),
    });
    if (linhas.length === 0) saida.aviso = 'Porto Alegre está na página, mas sem desligamentos listados agora';
  } catch (e) {
    saida.erro = `EXTRACAO_FALHOU: ${e.message}`;
  }
  return saida;
}

async function testarAgencia(hoje) {
  const fonte = FONTES.agencia;
  const r = await baixar(fonte.url, {
    metodo: 'POST',
    corpo: corpoAgencia('RS', 'Porto alegre'),
    cabecalhos: { 'Content-Type': 'application/json; charset=UTF-8', Accept: 'application/json', Origin: 'https://agenciavirtual.equatorialenergia.com.br', Referer: fonte.pagina },
    timeoutMs: 30000,
  });
  const saida = { fonte: fonte.nome, url: fonte.url, ok: false, ...resumoDownload(r), erro: r.erro, aviso: null };
  if (!r.ok) {
    if (r.http && pareceBloqueio(r)) saida.erro = BLOQUEIO;
    return saida;
  }
  try {
    const { versaoMudou, linhas } = lerAgencia(r.texto);
    Object.assign(saida, {
      ok: true,
      versaoMudou,
      linhas: linhas.length,
      codigosNoCampoBairro: [...new Set(linhas.map((l) => l.bairro))].slice(0, 12),
      ...frescor(linhas.map((l) => paraIso(l.inicio)), hoje),
      amostra: linhas.slice(0, 2),
    });
    if (versaoMudou) saida.aviso = 'A Equatorial publicou uma versão nova do app: atualizar moduleVersion/apiVersion';
  } catch (e) {
    saida.erro = pareceBloqueio(r) ? BLOQUEIO : `EXTRACAO_FALHOU: ${e.message}`;
  }
  return saida;
}

async function testarDmae(hoje) {
  const fonte = FONTES.dmae;
  const r = await baixar(fonte.url, { timeoutMs: 20000 });
  const saida = { fonte: fonte.nome, url: fonte.url, ok: false, ...resumoDownload(r), erro: r.erro, aviso: null };
  if (!r.ok) {
    if (r.http && pareceBloqueio(r)) saida.erro = BLOQUEIO;
    return saida;
  }
  try {
    const paradas = lerDmae(r.texto);
    Object.assign(saida, {
      ok: true,
      paradas: paradas.length,
      emergenciais: paradas.filter((p) => /emergencial/i.test(p.tipo)).length,
      ...frescor(paradas.map((p) => paraIso(p.inicio) ?? paraIso(p.fim)), hoje), // início "-" usa o fim
      amostra: paradas.slice(0, 2),
    });
    if (paradas.length === 0) {
      saida.aviso = pareceBloqueio(r) ? BLOQUEIO : 'Nenhuma parada listada agora (pode ser normal)';
    }
  } catch (e) {
    saida.erro = `EXTRACAO_FALHOU: ${e.message}`;
  }
  return saida;
}
