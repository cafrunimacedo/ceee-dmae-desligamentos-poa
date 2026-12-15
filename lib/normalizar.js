// Normalização de nomes de rua, bairro e região, e de datas.
// Tudo em maiúsculas e sem acento, para comparar textos de fontes diferentes.

// Também roda no navegador (o site usa para comparar ruas): sem Buffer, só TextDecoder.
const utf8 = new TextDecoder('utf-8', { fatal: true });

// "SABARÃ¡" (UTF-8 lido como Latin-1) → "SABARá"
export function consertarTextoQuebrado(s) {
  return String(s ?? '').replace(/[ÃÂ][\u0080-¿]/g, (par) => {
    try {
      return utf8.decode(Uint8Array.from(par, (c) => c.charCodeAt(0)));
    } catch {
      return par;
    }
  });
}

export function semAcento(s) {
  return consertarTextoQuebrado(s)
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toUpperCase()
    .replace(/\s+/g, ' ')
    .trim();
}

// ---------- Ruas ----------

const TIPOS = {
  R: 'R', RUA: 'R',
  AV: 'AV', AVE: 'AV', AVENIDA: 'AV',
  EST: 'EST', ET: 'EST', ESTR: 'EST', ESTRADA: 'EST',
  TV: 'TV', TRAV: 'TV', TRAVESSA: 'TV',
  AL: 'AL', ALAMEDA: 'AL',
  PC: 'PC', PCA: 'PC', PRACA: 'PC',
  BC: 'BC', BECO: 'BC',
  LG: 'LG', LGO: 'LG', LARGO: 'LG',
  ROD: 'ROD', RODOVIA: 'ROD',
  PSG: 'PSG', PASSAGEM: 'PSG',
  ACS: 'ACS', ACESSO: 'ACS',
};

const TITULOS = {
  DOUTOR: 'DR', DR: 'DR', DOUTORA: 'DRA', DRA: 'DRA',
  PROFESSOR: 'PROF', PROFESSORA: 'PROFA', PROF: 'PROF', PROFA: 'PROFA',
  GENERAL: 'GEN', GEN: 'GEN', CORONEL: 'CEL', CEL: 'CEL', MARECHAL: 'MAL', MAL: 'MAL',
  ENGENHEIRO: 'ENG', ENG: 'ENG', PADRE: 'PE', PE: 'PE',
  SANTA: 'STA', STA: 'STA', SANTO: 'STO', STO: 'STO',
  PRESIDENTE: 'PRES', PRES: 'PRES', DESEMBARGADOR: 'DES', DES: 'DES',
  MINISTRO: 'MIN', MIN: 'MIN', CAPITAO: 'CAP', CAP: 'CAP', TENENTE: 'TEN', TEN: 'TEN',
  SENADOR: 'SEN', SEN: 'SEN', DEPUTADO: 'DEP', DEP: 'DEP', VEREADOR: 'VER', VER: 'VER',
  GOVERNADOR: 'GOV', GOV: 'GOV', BRIGADEIRO: 'BRIG', BRIG: 'BRIG', ALMIRANTE: 'ALM', ALM: 'ALM',
  COMENDADOR: 'COM', COM: 'COM', NOSSA: 'NSA', NSA: 'NSA', SENHORA: 'SRA', SRA: 'SRA',
};

const LIGACOES = new Set(['DE', 'DA', 'DO', 'DAS', 'DOS', 'E']);

// "R. DRA.LENITA PERONDI LUZ, 132" → { tipo: 'R', chave: 'DRA LENITA PERONDI LUZ', numero: 132 }
// "Rua Doutora Lenita Perondi Luz 132" → a mesma chave.
export function normalizarEndereco(texto) {
  const s = semAcento(texto);
  const mNum = /,?\s*(?:N[º°O]?\.?\s*)?(\d{1,6})\s*[A-Z]?\s*$/.exec(s);
  const numero = mNum ? Number(mNum[1]) : null;
  const semNumero = mNum ? s.slice(0, mNum.index) : s;

  const palavras = semNumero
    .replace(/[.,;:/()\-]/g, ' ')
    .split(' ')
    .filter(Boolean);

  let tipo = null;
  if (palavras.length > 1 && TIPOS[palavras[0]]) tipo = TIPOS[palavras.shift()];

  const chave = palavras
    .map((p) => TITULOS[p] ?? p)
    .filter((p) => !LIGACOES.has(p))
    .join(' ');

  return { tipo, chave, numero };
}

// ---------- Regiões do DMAE ----------

const ABREV_BAIRRO = { JD: 'JARDIM', J: 'JARDIM', PQ: 'PARQUE', VL: 'VILA', V: 'VILA', LOT: 'LOTEAMENTO', CONJ: 'CONJUNTO', RES: 'RESIDENCIAL', STA: 'SANTA', STO: 'SANTO', N: 'NOSSA', SRA: 'SENHORA' };

function normalizarNomeRegiao(nome) {
  return semAcento(nome)
    .replace(/\./g, '. ')
    .split(/\s+/)
    .filter(Boolean)
    .map((p) => {
      const limpo = p.replace(/\.$/, '');
      return ABREV_BAIRRO[limpo] ?? limpo;
    })
    .join(' ')
    .trim();
}

// "AUXILIADORA (P), BOM FIM ; JARDIM BOTâNICO (PARTE); (JARDIM DO SALSO E BOM JESUS )"
// → [{nome:'AUXILIADORA', parcial:true}, {nome:'BOM FIM', parcial:false}, ...]
export function lerRegioes(texto) {
  let s = semAcento(texto);
  // Marca de parte: "(P)", "(PARTE)", "(PARCIAL)" vira um sinal antes de tirar os parênteses.
  s = s.replace(/\(\s*(P|PARTE|PARCIAL)\s*\)/g, ' §PARCIAL§ ');
  s = s.replace(/[()]/g, ' ');

  const vistos = new Map();
  for (const pedaco of s.split(/[;,]|\sE\s/)) {
    const parcial = pedaco.includes('§PARCIAL§');
    const nome = normalizarNomeRegiao(pedaco.replace(/§PARCIAL§/g, ' '));
    if (!nome || nome.length < 2) continue;
    // Se aparece inteiro e em parte, fica como inteiro.
    const anterior = vistos.get(nome);
    vistos.set(nome, anterior === undefined ? parcial : anterior && parcial);
  }
  return [...vistos].map(([nome, parcial]) => ({ nome, parcial }));
}

// ---------- Datas (Porto Alegre, UTC-3, sem horário de verão desde 2019) ----------

// "17/12/26 às 06:00", "14/12/2026 11:50", "2026-12-02 13:20:00" → "2026-12-17T06:00:00-03:00"; "-" → null
export function paraDataHora(texto) {
  const s = String(texto ?? '').trim();
  let m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/.exec(s);
  if (m) return `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:00-03:00`;
  m = /(\d{2})\/(\d{2})\/(\d{2,4})\D+(\d{1,2}):(\d{2})/.exec(s);
  if (m) {
    const ano = m[3].length === 2 ? `20${m[3]}` : m[3];
    return `${ano}-${m[2]}-${m[1]}T${m[4].padStart(2, '0')}:${m[5]}:00-03:00`;
  }
  return null;
}

// Hash curto e estável (FNV-1a 32 bits, em base 36) para ids de desligamentos.
export function hashCurto(texto) {
  let h = 0x811c9dc5;
  for (const ch of String(texto)) {
    h ^= ch.codePointAt(0);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(36);
}
