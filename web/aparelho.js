// Ajudantes do aparelho (navegador) para os avisos: plataforma, nome curto e conversões. Sem DOM, testável no Node.

export function ehIOS(ua, plataforma = '', toques = 0) {
  return /iPad|iPhone|iPod/.test(ua) || (plataforma === 'MacIntel' && toques > 1);
}

// Nome curto para a pessoa reconhecer o aparelho: "iPhone · Safari", "Android · Chrome"...
export function descricaoAparelho(ua) {
  const so = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? 'Android' : /Windows/.test(ua) ? 'Windows' : /Mac OS X|Macintosh/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux' : 'Aparelho';
  const nav = /SamsungBrowser/.test(ua) ? 'Samsung Internet' : /Edg\//.test(ua) ? 'Edge' : /Firefox\/|FxiOS/.test(ua) ? 'Firefox' : /CriOS|Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'navegador';
  return `${so} · ${nav}`.slice(0, 80);
}

// Chave pública VAPID (base64url) → bytes, como o pushManager.subscribe pede.
export function base64UrlParaBytes(texto) {
  const b64 = texto.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (texto.length % 4)) % 4);
  const bin = atob(b64);
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

// Id do documento da inscrição: os primeiros 32 caracteres do SHA-256 do endpoint (o mesmo aparelho, o mesmo id).
export async function idDaInscricao(endpoint) {
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(endpoint)));
  return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 32);
}

// Situação dos avisos neste aparelho, para escolher o que mostrar.
// 'instalar' (iPhone fora do app instalado), 'sem-suporte', 'bloqueado', 'ativo', 'desligado'
export function situacaoDosAvisos({ ios, instalado, suporte, permissao, inscrito }) {
  if (ios && !instalado) return 'instalar';
  if (!suporte) return 'sem-suporte';
  if (permissao === 'denied') return 'bloqueado';
  if (inscrito && permissao === 'granted') return 'ativo';
  return 'desligado';
}
