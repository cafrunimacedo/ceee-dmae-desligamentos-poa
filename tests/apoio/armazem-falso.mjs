// Armazém em memória com o mesmo comportamento do lib/armazem.js (Firestore).
export function criarArmazemFalso(inicial = {}) {
  const docs = structuredClone(inicial); // { 'controle/coleta': {...}, 'retratos/atual': {...}, ... }
  const chamadas = [];
  const ler = (k) => (docs[k] ? structuredClone(docs[k]) : null);

  return {
    docs,
    chamadas,
    async reservarColeta(agora, { intervaloMinimoMs, reservaMs }) {
      chamadas.push('reservarColeta');
      const c = docs['controle/coleta'] ?? {};
      const t = agora.getTime();
      if (c.emAndamentoDesde && t - Date.parse(c.emAndamentoDesde) < reservaMs) {
        return { ok: false, motivo: 'EM_ANDAMENTO', ultimaColetaEm: c.ultimaColetaEm ?? null };
      }
      if (c.ultimaColetaEm && t - Date.parse(c.ultimaColetaEm) < intervaloMinimoMs) {
        return { ok: false, motivo: 'RECENTE', ultimaColetaEm: c.ultimaColetaEm };
      }
      docs['controle/coleta'] = { ...c, emAndamentoDesde: agora.toISOString() };
      return { ok: true };
    },
    async liberarColeta(agora, { ok, erro }) {
      chamadas.push('liberarColeta');
      docs['controle/coleta'] = { ...(docs['controle/coleta'] ?? {}), emAndamentoDesde: null, ultimaColetaEm: agora.toISOString(), ultimaOk: ok, ultimoErro: erro ?? null };
    },
    async lerAtual() {
      return ler('retratos/atual');
    },
    async salvarRetrato(r) {
      chamadas.push('salvarRetrato');
      if (docs['retratos/atual']) docs['retratos/anterior'] = docs['retratos/atual'];
      docs['retratos/atual'] = structuredClone(r);
    },
    async lerVersaoAgencia() {
      return ler('controle/agencia');
    },
    async salvarVersaoAgencia(v) {
      chamadas.push('salvarVersaoAgencia');
      docs['controle/agencia'] = structuredClone(v);
    },
    async registrarHistorico(dia, dados) {
      chamadas.push('registrarHistorico');
      const k = `historico/${dia}`;
      const antes = docs[k] ?? {};
      docs[k] = { ...antes, ...structuredClone(dados), execucoes: (antes.execucoes ?? 0) + 1 };
    },
  };
}

// fetch falso: roteia por URL (string exata ou função de teste) para respostas prontas.
export function criarFetchFalso(rotas) {
  const pedidos = [];
  const f = async (url, init = {}) => {
    const u = String(url);
    pedidos.push({ url: u, metodo: init.method ?? 'GET', corpo: init.body ?? null });
    for (const [teste, resposta] of rotas) {
      const bate = typeof teste === 'function' ? teste(u, init) : u === teste;
      if (!bate) continue;
      const r = typeof resposta === 'function' ? await resposta(u, init) : resposta;
      if (r instanceof Error) throw r;
      return new Response(r.corpo ?? '', { status: r.status ?? 200, headers: { 'Content-Type': r.tipo ?? 'text/html; charset=utf-8' } });
    }
    const e = new TypeError('fetch failed');
    e.cause = { code: 'ENOTFOUND', message: `sem rota para ${u}` };
    throw e;
  };
  f.pedidos = pedidos;
  return f;
}
