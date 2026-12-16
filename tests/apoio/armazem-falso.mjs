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

    // ---------- Avisos (passo 5) ----------
    async obterOuCriarVapid(gerar) {
      if (!docs['controle/vapid']) docs['controle/vapid'] = { ...gerar(), criadaEm: 'agora' };
      return structuredClone(docs['controle/vapid']);
    },
    async reservarAvisos(agora, intervaloMs) {
      const u = docs['controle/avisos']?.ultimaEm;
      if (u && agora.getTime() - Date.parse(u) < intervaloMs) return false;
      docs['controle/avisos'] = { ultimaEm: agora.toISOString() };
      return true;
    },
    async lerLugaresDeTodos() {
      return Object.entries(docs)
        .filter(([k]) => /^users\/[^/]+\/lugares\/[^/]+$/.test(k))
        .map(([k, v]) => ({ uid: k.split('/')[1], id: k.split('/')[3], ...structuredClone(v) }));
    },
    async lerInscricoes() {
      return Object.entries(docs)
        .filter(([k]) => /^users\/[^/]+\/push\/[^/]+$/.test(k))
        .map(([k, v]) => ({ uid: k.split('/')[1], caminho: k, endpoint: v.endpoint, keys: { p256dh: v.p256dh, auth: v.auth } }));
    },
    async lerInscricoesDe(uid) {
      return (await this.lerInscricoes()).filter((i) => i.uid === uid);
    },
    async lerAvisosEnviados(desdeIso) {
      return new Map(
        Object.entries(docs)
          .filter(([k, v]) => k.startsWith('avisos/') && v.enviadoEm >= desdeIso)
          .map(([k, v]) => [k.slice('avisos/'.length), structuredClone(v)])
      );
    },
    async registrarAviso(chave, dados) {
      chamadas.push(`registrarAviso:${chave}`);
      if (docs[`avisos/${chave}`]) return false;
      docs[`avisos/${chave}`] = structuredClone(dados);
      return true;
    },
    async apagarInscricao(caminho) {
      chamadas.push(`apagarInscricao:${caminho}`);
      delete docs[caminho];
    },
    async apagarAvisosAntigos(antesDeIso) {
      const velhos = Object.keys(docs).filter((k) => k.startsWith('avisos/') && docs[k].enviadoEm < antesDeIso);
      velhos.forEach((k) => delete docs[k]);
      return velhos.length;
    },
    async apagarConta(uid) {
      chamadas.push(`apagarConta:${uid}`);
      const conta = { lugares: 0, aparelhos: 0, avisos: 0 };
      for (const k of Object.keys(docs)) {
        if (k.startsWith(`users/${uid}/lugares/`)) conta.lugares++;
        else if (k.startsWith(`users/${uid}/push/`)) conta.aparelhos++;
        else if (k.startsWith('avisos/') && docs[k].uid === uid) conta.avisos++;
        else if (k !== `users/${uid}`) continue;
        delete docs[k];
      }
      return conta;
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
