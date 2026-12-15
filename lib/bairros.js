// Os 94 bairros oficiais de Porto Alegre (Lei 12.112/2016), como no mapa "Bairros Oficiais" do ObservaPOA
// (camada "Bairros vigentes", lida em 15/12/2026). A chave é o nome sem acento, em maiúsculas.

import { semAcento } from './normalizar.js';

const NOMES = [
  'Aberta dos Morros', 'Agronomia', 'Anchieta', 'Arquipélago', 'Auxiliadora', 'Azenha', 'Bela Vista', 'Belém Novo',
  'Belém Velho', 'Boa Vista', 'Boa Vista do Sul', 'Bom Fim', 'Bom Jesus', 'Camaquã', 'Campo Novo', 'Cascata',
  'Cavalhada', 'Coronel Aparício Borges', 'Centro Histórico', 'Chácara das Pedras', 'Chapéu do Sol', 'Cidade Baixa',
  'Costa e Silva', 'Cristal', 'Cristo Redentor', 'Espírito Santo', 'Extrema', 'Farrapos', 'Farroupilha', 'Floresta',
  'Glória', 'Guarujá', 'Higienópolis', 'Hípica', 'Humaitá', 'Independência', 'Ipanema', 'Jardim Botânico',
  'Jardim Carvalho', 'Jardim do Salso', 'Jardim Europa', 'Jardim Floresta', 'Jardim Isabel', 'Jardim Itu',
  'Jardim Leopoldina', 'Jardim Lindóia', 'Jardim Sabará', 'Jardim São Pedro', 'Lageado', 'Lami', 'Lomba do Pinheiro',
  'Mário Quintana', 'Medianeira', 'Menino Deus', 'Moinhos de Vento', 'Montserrat', 'Morro Santana', 'Navegantes',
  'Nonoai', 'Parque Santa Fé', 'Partenon', 'Passo da Areia', 'Passo das Pedras', 'Pedra Redonda', 'Petrópolis',
  'Pitinga', 'Ponta Grossa', 'Praia de Belas', 'Restinga', 'Rio Branco', 'Rubem Berta', 'Santa Cecília',
  'Santa Maria Goretti', 'Santa Rosa de Lima', 'Santa Tereza', 'Santana', 'Santo Antônio', 'São Caetano',
  'São Geraldo', 'São João', 'São Sebastião', 'Sarandi', 'Serraria', 'Sétimo Céu', 'Teresópolis', 'Três Figueiras',
  'Tristeza', 'Vila Assunção', 'Vila Conceição', 'Vila Ipiranga', 'Vila Jardim', 'Vila João Pessoa', 'Vila Nova',
  'Vila São José',
];

export const BAIRROS = NOMES.map((nome) => ({ chave: semAcento(nome), nome }));
const POR_CHAVE = new Map(BAIRROS.map((b) => [b.chave, b]));

// Outros nomes que aparecem nas fontes ou que as pessoas usam. Um apelido pode valer por mais de um bairro.
const APELIDOS = {
  'MOINHOS VENTO': ['MOINHOS DE VENTO'],
  'JARDIM ITU-SABARA': ['JARDIM ITU', 'JARDIM SABARA'],
  'ITU-SABARA': ['JARDIM ITU', 'JARDIM SABARA'],
  'JARDIM ITU SABARA': ['JARDIM ITU', 'JARDIM SABARA'],
  'ITU SABARA': ['JARDIM ITU', 'JARDIM SABARA'],
  CENTRO: ['CENTRO HISTORICO'],
  'CEL APARICIO BORGES': ['CORONEL APARICIO BORGES'],
  'APARICIO BORGES': ['CORONEL APARICIO BORGES'],
  ILHAS: ['ARQUIPELAGO'],
  'ILHA DA PINTADA': ['ARQUIPELAGO'],
  'ILHA DAS FLORES': ['ARQUIPELAGO'],
  'ILHA DOS MARINHEIROS': ['ARQUIPELAGO'],
  'ILHA DO PAVAO': ['ARQUIPELAGO'],
  'ILHA GRANDE DOS MARINHEIROS': ['ARQUIPELAGO'],
  'SANTA TERESA': ['SANTA TEREZA'],
  TEREZOPOLIS: ['TERESOPOLIS'],
  'MONT SERRAT': ['MONTSERRAT'],
  'RUBENS BERTA': ['RUBEM BERTA'],
  LAJEADO: ['LAGEADO'],
  'PASSO D AREIA': ['PASSO DA AREIA'],
  'PASSO DAREIA': ['PASSO DA AREIA'],
  'JARDIM LINDOYA': ['JARDIM LINDOIA'],
  'PARQUE SANTA FE': ['PARQUE SANTA FE'],
  'STA TEREZA': ['SANTA TEREZA'],
  'STA CECILIA': ['SANTA CECILIA'],
  'STO ANTONIO': ['SANTO ANTONIO'],
  'JARDIM SAO PEDRO': ['JARDIM SAO PEDRO'],
};

function limpar(nome) {
  return semAcento(nome)
    .replace(/\./g, ' ')
    .replace(/\s*\/\s*/g, '/')
    .replace(/\s+/g, ' ')
    .trim();
}

// Contém um bairro como palavras inteiras? Ex.: "LOTEAMENTO ENCOSTA DO SUL JARDIM ISABEL" → JARDIM ISABEL.
function bairrosContidos(nome) {
  const achados = BAIRROS.filter((b) => new RegExp(`(^|[\\s/-])${b.chave.replace(/[-/]/g, '\\$&')}($|[\\s/-])`).test(nome));
  // Fica só com os mais longos: "VILA JARDIM" não deve trazer também "JARDIM ..." curtos dentro dele.
  return achados.filter((b) => !achados.some((o) => o !== b && o.chave.length > b.chave.length && o.chave.includes(b.chave)));
}

// Nome de bairro ou região, como vier → { bairros: [{chave, nome}], como: 'exato'|'apelido'|'contem'|null }
export function acharBairros(nome) {
  const s = limpar(nome);
  if (!s) return { bairros: [], como: null };
  if (POR_CHAVE.has(s)) return { bairros: [POR_CHAVE.get(s)], como: 'exato' };
  if (APELIDOS[s]) return { bairros: APELIDOS[s].map((k) => POR_CHAVE.get(k)).filter(Boolean), como: 'apelido' };
  if (/^ILHA\s/.test(s)) return { bairros: [POR_CHAVE.get('ARQUIPELAGO')], como: 'apelido' };
  const contidos = bairrosContidos(s);
  if (contidos.length) return { bairros: contidos, como: 'contem' };
  return { bairros: [], como: null };
}

const MINUSCULAS = new Set(['de', 'da', 'do', 'das', 'dos', 'e']);

// "PARQUE DO ARVOREDO" → "Parque do Arvoredo" (para nomes que não são bairros oficiais)
export function emTitulo(texto) {
  return String(texto ?? '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
    .split(' ')
    .map((p, i) => (i > 0 && MINUSCULAS.has(p) ? p : p.replace(/^\p{L}/u, (c) => c.toUpperCase())))
    .join(' ');
}

// Nome para mostrar: o oficial se for um bairro só, senão o texto em formato de título.
export function nomeParaMostrar(nome) {
  const { bairros, como } = acharBairros(nome);
  if (bairros.length === 1 && como !== 'contem') return bairros[0].nome;
  return emTitulo(nome);
}
