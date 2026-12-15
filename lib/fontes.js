// Leitura das duas fontes: CEEE Equatorial (luz) e DMAE (água).
// Sem dependências: fetch do Node 22 e expressões regulares.

export const FONTES = {
  ceee: {
    nome: 'CEEE Equatorial (luz)',
    url: 'https://ceee.equatorialenergia.com.br/desligamento-programado/',
  },
  dmae: {
    nome: 'DMAE (água)',
    url: 'https://prefeitura.poa.br/external-tools/dmae.php',
  },
  // Página nova para onde o site novo da CEEE manda. Os dados vêm de uma chamada JSON pública (app OutSystems).
  agencia: {
    nome: 'CEEE Equatorial – Agência Virtual (luz)',
    pagina: 'https://agenciavirtual.equatorialenergia.com.br/DesligamentoProgramado/',
    url: 'https://agenciavirtual.equatorialenergia.com.br/DesligamentoProgramado/screenservices/DesligamentoProgramado/MainFlow/FiltrarDesligamentos/DataActionObterDesligamentos',
    // Valores vistos em 14/12/2026. Mudam quando a Equatorial publica uma versão nova do app.
    moduleVersion: 'eaTpdgkTNMf9QlVgMK9ghQ',
    apiVersion: 'uMUbOJkNkC5mNTcbpOTjYQ',
  },
};

const CABECALHOS = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36',
  Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  'Accept-Language': 'pt-BR,pt;q=0.9,en;q=0.5',
};

// ---------- Download ----------

// Baixa uma página com tempo e tamanho limitados.
// Nunca lança erro: devolve { ok, erro } com o motivo real (código e causa).
export async function baixar(
  url,
  { timeoutMs = 25000, maxBytes = 20 * 1024 * 1024, metodo = 'GET', corpo, cabecalhos = {}, fetchImpl = fetch } = {}
) {
  const inicio = Date.now();
  const base = { url, ok: false, http: null, urlFinal: null, tipo: null, charset: null, bytes: 0, ms: 0, texto: '', erro: null };

  let resp;
  try {
    resp = await fetchImpl(url, {
      method: metodo,
      body: corpo,
      headers: { ...CABECALHOS, ...cabecalhos },
      redirect: 'follow',
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (e) {
    return { ...base, ms: Date.now() - inicio, erro: descreverErroDeRede(e, timeoutMs) };
  }

  base.http = resp.status;
  base.urlFinal = resp.url || url;
  base.tipo = resp.headers.get('content-type');

  let bytes;
  try {
    bytes = await lerCorpo(resp, maxBytes);
  } catch (e) {
    return { ...base, ms: Date.now() - inicio, erro: descreverErroDeRede(e, timeoutMs) };
  }

  base.bytes = bytes.length;
  base.charset = descobrirCharset(base.tipo, bytes);
  base.texto = decodificar(bytes, base.charset);
  base.ms = Date.now() - inicio;

  if (!resp.ok) {
    return { ...base, erro: `HTTP_${resp.status}: o site respondeu ${resp.status} ${resp.statusText || ''}`.trim() };
  }
  return { ...base, ok: true };
}

async function lerCorpo(resp, maxBytes) {
  if (!resp.body) return new Uint8Array(0);
  const partes = [];
  let total = 0;
  for await (const parte of resp.body) {
    total += parte.length;
    if (total > maxBytes) {
      const err = new Error(`a página passou de ${Math.round(maxBytes / 1024 / 1024)} MB`);
      err.code = 'PAGINA_GRANDE_DEMAIS';
      throw err;
    }
    partes.push(parte);
  }
  const tudo = new Uint8Array(total);
  let pos = 0;
  for (const p of partes) {
    tudo.set(p, pos);
    pos += p.length;
  }
  return tudo;
}

export function descreverErroDeRede(e, timeoutMs) {
  if (e?.code === 'PAGINA_GRANDE_DEMAIS') return `PAGINA_GRANDE_DEMAIS: ${e.message}`;
  if (e?.name === 'TimeoutError' || e?.name === 'AbortError') {
    return `TEMPO_ESGOTADO: sem resposta em ${Math.round(timeoutMs / 1000)} s`;
  }
  const causa = e?.cause;
  if (causa?.code) return `${causa.code}: ${causa.message || e.message}`;
  if (e?.code) return `${e.code}: ${e.message}`;
  return `ERRO_DE_REDE: ${e?.message || String(e)}`;
}

export function descobrirCharset(contentType, bytes) {
  const doCabecalho = /charset=\s*["']?([\w-]+)/i.exec(contentType || '')?.[1];
  if (doCabecalho) return doCabecalho.toLowerCase();
  const inicio = new TextDecoder('latin1').decode(bytes.subarray(0, 4096));
  const daMeta = /<meta[^>]+charset=\s*["']?([\w-]+)/i.exec(inicio)?.[1];
  return (daMeta || 'utf-8').toLowerCase();
}

function decodificar(bytes, charset) {
  try {
    return new TextDecoder(charset).decode(bytes);
  } catch {
    return new TextDecoder('utf-8').decode(bytes);
  }
}

// ---------- Texto ----------

const ENTIDADES = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ',
  aacute: 'á', Aacute: 'Á', agrave: 'à', Agrave: 'À', acirc: 'â', Acirc: 'Â', atilde: 'ã', Atilde: 'Ã',
  eacute: 'é', Eacute: 'É', ecirc: 'ê', Ecirc: 'Ê', iacute: 'í', Iacute: 'Í',
  oacute: 'ó', Oacute: 'Ó', ocirc: 'ô', Ocirc: 'Ô', otilde: 'õ', Otilde: 'Õ',
  uacute: 'ú', Uacute: 'Ú', uuml: 'ü', Uuml: 'Ü', ccedil: 'ç', Ccedil: 'Ç', ordm: 'º', ordf: 'ª',
};

export function decodificarEntidades(s) {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (inteiro, nome) => {
    if (nome[0] === '#') {
      const n = nome[1] === 'x' || nome[1] === 'X' ? parseInt(nome.slice(2), 16) : parseInt(nome.slice(1), 10);
      return Number.isFinite(n) ? String.fromCodePoint(n) : inteiro;
    }
    return ENTIDADES[nome] ?? inteiro;
  });
}

// Tira as tags, troca <br> por espaço, decodifica entidades e junta espaços.
export function limparTexto(html) {
  return decodificarEntidades(
    String(html ?? '')
      .replace(/<br\s*\/?>/gi, ' ')
      .replace(/<[^>]*>/g, ' ')
  )
    .replace(/\s+/g, ' ')
    .trim();
}

function temClasse(nome) {
  return new RegExp(`<([a-z0-9]+)[^>]*\\bclass\\s*=\\s*["'][^"']*\\b${nome}\\b[^"']*["'][^>]*>`, 'gi');
}

// ---------- CEEE ----------

// A página traz uma div por município: <div class="eqt-tabela-municipio" data-municipio="PORTO ALEGRE">.
// Colunas: Data, Logradouro, Bairro, Início, Fim, Situação.
export function lerCeee(html, municipio = 'PORTO ALEGRE') {
  const nomes = new Set([...html.matchAll(/data-municipio\s*=\s*["']([^"']*)["']/gi)].map((m) => m[1].trim()));
  const marca = new RegExp(`data-municipio\\s*=\\s*["']${municipio}["']`, 'i').exec(html);
  if (!marca) return { municipios: nomes.size, achouMunicipio: false, linhas: [] };

  const resto = html.slice(marca.index);
  const proxima = resto.slice(20).search(/eqt-tabela-municipio/i);
  const bloco = proxima < 0 ? resto : resto.slice(0, proxima + 20);
  const corpo = /<tbody[^>]*>([\s\S]*?)<\/tbody>/i.exec(bloco)?.[1] ?? bloco;

  const linhas = [];
  for (const tr of corpo.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)) {
    const c = [...tr[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map((m) => limparTexto(m[1]));
    if (c.length < 6) continue;
    linhas.push({ data: c[0], logradouro: c[1], bairro: c[2], inicio: c[3], fim: c[4], situacao: c[5] });
  }
  return { municipios: nomes.size, achouMunicipio: true, linhas };
}

// ---------- DMAE ----------

// Um <div class="card-parada"> por parada.
export function lerDmae(html) {
  const re = temClasse('card-parada');
  const inicios = [...html.matchAll(re)].map((m) => m.index);
  const cartoes = inicios.map((ini, i) => html.slice(ini, inicios[i + 1] ?? html.length));

  return cartoes.map((c) => {
    const titulo = limparTexto(/class\s*=\s*["'][^"']*\bcard-titulo\b[^"']*["'][^>]*>([\s\S]*?)<\/h\d>/i.exec(c)?.[1]);
    const previsoes = [...c.matchAll(/class\s*=\s*["'][^"']*\bprevisao-valor\b[^"']*["'][^>]*>([\s\S]*?)<\/div>/gi)].map((m) =>
      limparTexto(m[1])
    );
    const detalhes = {};
    for (const m of c.matchAll(/<strong>([^<]+?)<\/strong>([\s\S]*?)<\/div>/gi)) {
      detalhes[limparTexto(m[1]).replace(/:$/, '').toLowerCase()] = limparTexto(m[2]);
    }
    const regioes = limparTexto(/class\s*=\s*["'][^"']*\bcoluna-bairro\b[^"']*["'][^>]*>([\s\S]*?)<\/span>/i.exec(c)?.[1]);
    return {
      bairro: titulo.replace(/^bairro:\s*/i, ''),
      inicio: previsoes[0] ?? '',
      fim: previsoes[1] ?? '',
      tipo: detalhes['tipo de parada'] ?? '',
      situacao: detalhes['situação atual'] ?? detalhes['situacao atual'] ?? '',
      local: detalhes['local do serviço'] ?? detalhes['local do servico'] ?? '',
      regioes,
    };
  });
}

// ---------- CEEE – Agência Virtual ----------

export function corpoAgencia(estado = 'RS', municipio = 'Porto alegre', versao = FONTES.agencia) {
  return JSON.stringify({
    versionInfo: { moduleVersion: versao.moduleVersion, apiVersion: versao.apiVersion },
    viewName: 'MainFlow.Home',
    screenData: {
      variables: { Estado: estado, Municipio: municipio, IsLoading: true, EO_Credenciado: '', _eO_CredenciadoInDataFetchStatus: 1 },
    },
  });
}

// Descobre moduleVersion e apiVersion atuais do app da Agência Virtual (OutSystems):
// moduleservices/moduleversioninfo → moduleVersion; página → _osbundle → _oschunk-*.js → apiVersion.
// Devolve { moduleVersion, apiVersion } ou lança Error com o passo que falhou.
export async function descobrirVersaoAgencia({ fetchImpl = fetch, maxChunks = 30 } = {}) {
  const base = FONTES.agencia.pagina;
  const opcoes = { fetchImpl, timeoutMs: 15000, maxBytes: 5 * 1024 * 1024 };

  const info = await baixar(base + 'moduleservices/moduleversioninfo', opcoes);
  if (!info.ok) throw new Error(`VERSAO_MODULO: ${info.erro}`);
  let moduleVersion;
  try {
    moduleVersion = JSON.parse(info.texto).versionToken;
  } catch {
    /* tratado abaixo */
  }
  if (!moduleVersion) throw new Error('VERSAO_MODULO: resposta sem versionToken');

  const pagina = await baixar(base, opcoes);
  if (!pagina.ok) throw new Error(`VERSAO_PAGINA: ${pagina.erro}`);
  const bundle = /src\s*=\s*["']([^"']*_osbundle-[^"']+)["']/i.exec(pagina.texto)?.[1];
  if (!bundle) throw new Error('VERSAO_PAGINA: não achei o _osbundle na página');

  const fila = [new URL(bundle, base).href];
  const vistos = new Set();
  while (fila.length && vistos.size < maxChunks) {
    const url = fila.shift();
    if (vistos.has(url)) continue;
    vistos.add(url);
    const r = await baixar(url, opcoes);
    if (!r.ok) continue;
    const m = /"DataActionObterDesligamentos"\s*,\s*"screenservices\/[^"]+"\s*,\s*"([^"]+)"/.exec(r.texto);
    if (m) return { moduleVersion, apiVersion: m[1] };
    for (const c of r.texto.matchAll(/_oschunk-[A-Za-z0-9]+\.js/g)) {
      fila.push(new URL(c[0], new URL('scripts/', base)).href);
    }
  }
  throw new Error(`VERSAO_API: não achei DataActionObterDesligamentos em ${vistos.size} arquivos`);
}

// Resposta: { versionInfo, data: { Response: { List: [ {ENDERECO, BAIRRO, INICIO_PREVISTO, TERMINO_PREVISTO, DESCRICAO, MUNICIPIO} ] } } }
export function lerAgencia(texto) {
  let j;
  try {
    j = JSON.parse(texto);
  } catch {
    throw new Error('a resposta não é JSON');
  }
  if (j.exception) throw new Error(`${j.exception.name || 'EXCECAO_DO_SITE'}: ${j.exception.message || 'sem mensagem'}`);
  const lista = j?.data?.Response?.List;
  if (!Array.isArray(lista)) throw new Error('a resposta não tem data.Response.List');
  return {
    versaoMudou: Boolean(j.versionInfo?.hasModuleVersionChanged || j.versionInfo?.hasApiVersionChanged),
    linhas: lista.map((x) => ({
      endereco: String(x.ENDERECO ?? '').trim(),
      bairro: String(x.BAIRRO ?? '').trim(),
      inicio: String(x.INICIO_PREVISTO ?? '').trim(),
      fim: String(x.TERMINO_PREVISTO ?? '').trim(),
      descricao: String(x.DESCRICAO ?? '').trim(),
    })),
  };
}

// ---------- Datas ----------

// Data de hoje em Porto Alegre, no formato AAAA-MM-DD.
export function hojeEmPoa(agora = new Date()) {
  return agora.toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' });
}

// "14/12/2026", "14/12/2026 11:50", "17/12/26 às 06:00" ou "2026-12-14 11:50:00" → "2026-12-14"
export function paraIso(texto) {
  const s = String(texto ?? '');
  let m = /(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = /(\d{2})\/(\d{2})\/(\d{2,4})/.exec(s);
  if (!m) return null;
  const ano = m[3].length === 2 ? `20${m[3]}` : m[3];
  return `${ano}-${m[2]}-${m[1]}`;
}

// Resumo de frescor: primeira e última data, e quantas linhas são de hoje em diante.
export function frescor(datasIso, hoje = hojeEmPoa()) {
  const ds = datasIso.filter(Boolean).sort();
  return {
    primeiraData: ds[0] ?? null,
    ultimaData: ds[ds.length - 1] ?? null,
    deHojeEmDiante: ds.filter((d) => d >= hoje).length,
  };
}

// ---------- Bloqueio ----------

// Sinais de página de bloqueio (proteção contra robôs, ex.: Imperva "Pardon Our Interruption").
// Só use quando a extração não achou nada: a página normal da CEEE já carrega o reCAPTCHA.
export function pareceBloqueio(resultado) {
  if ([401, 403, 429, 503].includes(resultado.http)) return true;
  return /pardon our interruption|_incapsula_resource|reese84|cf-challenge|challenge-platform|access denied|attention required|are you a robot|request blocked/i.test(
    resultado.texto.slice(0, 20000)
  );
}
