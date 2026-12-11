export type OpeningFamily = '1.e4' | '1.d4' | 'flank';

export interface OpeningCatalogItem {
  id: string;
  namePt: string;
  nameEn: string;
  eco: string;
  family: OpeningFamily;
  moves: string[];
  recommendedSide: 'w' | 'b';
  tagline: string;
}

export const OPENINGS_CATALOG: OpeningCatalogItem[] = [
  {
    id: 'italian-game',
    namePt: 'Abertura Italiana',
    nameEn: 'Italian Game',
    eco: 'C50',
    family: '1.e4',
    moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5', 'c3', 'Nf6', 'd3'],
    recommendedSide: 'w',
    tagline: 'Ataque direto em f7 e controle central com c3 e d4.',
  },
  {
    id: 'two-knights',
    namePt: 'Defesa dos Dois Cavalos',
    nameEn: 'Two Knights Defence',
    eco: 'C55',
    family: '1.e4',
    moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Nf6', 'd3', 'Be7'],
    recommendedSide: 'b',
    tagline: 'Contra-ataque rápido contra e4 e jogo ativo de peças.',
  },
  {
    id: 'ruy-lopez',
    namePt: 'Abertura Espanhola (Ruy Lopez)',
    nameEn: 'Ruy Lopez',
    eco: 'C60',
    family: '1.e4',
    moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bb5', 'a6', 'Ba4', 'Nf6', 'O-O', 'Be7'],
    recommendedSide: 'w',
    tagline: 'Pressão duradoura sobre o centro e o cavalo de c6.',
  },
  {
    id: 'sicilian-najdorf',
    namePt: 'Defesa Siciliana',
    nameEn: 'Sicilian Defence',
    eco: 'B90',
    family: '1.e4',
    moves: ['e4', 'c5', 'Nf3', 'd6', 'd4', 'cxd4', 'Nxd4', 'Nf6', 'Nc3', 'a6'],
    recommendedSide: 'b',
    tagline: 'Luta assimétrica com maioria central e coluna c semiaberta.',
  },
  {
    id: 'french-defense',
    namePt: 'Defesa Francesa',
    nameEn: 'French Defence',
    eco: 'C00',
    family: '1.e4',
    moves: ['e4', 'e6', 'd4', 'd5', 'Nc3', 'Bb4', 'e5', 'c5'],
    recommendedSide: 'b',
    tagline: 'Estrutura sólida em e6-d5 com ruptura temática em c5.',
  },
  {
    id: 'caro-kann',
    namePt: 'Defesa Caro-Kann',
    nameEn: 'Caro-Kann Defence',
    eco: 'B10',
    family: '1.e4',
    moves: ['e4', 'c6', 'd4', 'd5', 'Nc3', 'dxe4', 'Nxe4', 'Bf5'],
    recommendedSide: 'b',
    tagline: 'Solidez estrutural e desenvolvimento livre do bispo de c8.',
  },
  {
    id: 'scandinavian',
    namePt: 'Defesa Escandinava',
    nameEn: 'Scandinavian Defence',
    eco: 'B01',
    family: '1.e4',
    moves: ['e4', 'd5', 'exd5', 'Qxd5', 'Nc3', 'Qa5', 'd4', 'Nf6'],
    recommendedSide: 'b',
    tagline: 'Desafio imediato ao peão de e4 para simplificar o centro.',
  },
  {
    id: 'petroff',
    namePt: 'Defesa Petroff',
    nameEn: 'Petroff Defence',
    eco: 'C42',
    family: '1.e4',
    moves: ['e4', 'e5', 'Nf3', 'Nf6', 'Nxe5', 'd6', 'Nf3', 'Nxe4', 'd4', 'd5'],
    recommendedSide: 'b',
    tagline: 'Simetria ativa e busca pela igualdade sólida no centro.',
  },
  {
    id: 'scotch-game',
    namePt: 'Abertura Escocesa',
    nameEn: 'Scotch Opening',
    eco: 'C45',
    family: '1.e4',
    moves: ['e4', 'e5', 'Nf3', 'Nc6', 'd4', 'exd4', 'Nxd4', 'Bc5', 'Be3', 'Qf6'],
    recommendedSide: 'w',
    tagline: 'Abertura imediata do centro no lance 3 para ganhar espaço.',
  },
  {
    id: 'pirc-modern',
    namePt: 'Defesa Pirc / Moderna',
    nameEn: 'Pirc Defence',
    eco: 'B07',
    family: '1.e4',
    moves: ['e4', 'd6', 'd4', 'Nf6', 'Nc3', 'g6', 'Nf3', 'Bg7'],
    recommendedSide: 'b',
    tagline: 'Fianqueto do rei e contra-ataque flexível ao centro branco.',
  },
  {
    id: 'queens-gambit',
    namePt: 'Gambito da Dama Recusado',
    nameEn: "Queen's Gambit Declined",
    eco: 'D30',
    family: '1.d4',
    moves: ['d4', 'd5', 'c4', 'e6', 'Nc3', 'Nf6', 'Bg5', 'Be7', 'e3'],
    recommendedSide: 'w',
    tagline: 'Pressão clássica sobre d5 e planos de ataque da minoria.',
  },
  {
    id: 'slav-defense',
    namePt: 'Defesa Eslava',
    nameEn: 'Slav Defence',
    eco: 'D10',
    family: '1.d4',
    moves: ['d4', 'd5', 'c4', 'c6', 'Nf3', 'Nf6', 'Nc3', 'dxc4'],
    recommendedSide: 'b',
    tagline: 'Sustentação de d5 mantendo a diagonal do bispo de c8 aberta.',
  },
  {
    id: 'london-system',
    namePt: 'Sistema Londres',
    nameEn: 'London System',
    eco: 'D02',
    family: '1.d4',
    moves: ['d4', 'd5', 'Bf4', 'Nf6', 'e3', 'c5', 'c3', 'Nc6', 'Nd2'],
    recommendedSide: 'w',
    tagline: 'Esquema sólido e universal com pirâmide de peões e Bf4.',
  },
  {
    id: 'kings-indian',
    namePt: 'Defesa Índia do Rei',
    nameEn: "King's Indian Defence",
    eco: 'E60',
    family: '1.d4',
    moves: ['d4', 'Nf6', 'c4', 'g6', 'Nc3', 'Bg7', 'e4', 'd6', 'Nf3', 'O-O'],
    recommendedSide: 'b',
    tagline: 'Contra-ataque dinâmico na ala do rei após ruptura com e5 ou c5.',
  },
  {
    id: 'english-opening',
    namePt: 'Abertura Inglesa',
    nameEn: 'English Opening',
    eco: 'A10',
    family: 'flank',
    moves: ['c4', 'e5', 'Nc3', 'Nf6', 'g3', 'd5', 'cxd5', 'Nxd5', 'Bg2'],
    recommendedSide: 'w',
    tagline: 'Controle flexível de d5 pelo flanco e pressão na grande diagonal.',
  },
  {
    id: 'reti-opening',
    namePt: 'Abertura Réti',
    nameEn: 'Réti Opening',
    eco: 'A06',
    family: 'flank',
    moves: ['Nf3', 'd5', 'c4', 'd4', 'b4', 'f6'],
    recommendedSide: 'w',
    tagline: 'Jogo hipermoderno atacando o centro à distância.',
  },
];

export function matchCatalogOpening(
  openingName?: string,
  eco?: string
): OpeningCatalogItem | null {
  const cleanName = (openingName ?? '').toLowerCase();
  const cleanEco = (eco ?? '').trim().toUpperCase();

  for (const item of OPENINGS_CATALOG) {
    if (
      cleanName &&
      (cleanName.includes(item.namePt.toLowerCase()) ||
        cleanName.includes(item.nameEn.toLowerCase()) ||
        (item.id === 'italian-game' && /italian|italiana|giuoco/i.test(cleanName)) ||
        (item.id === 'sicilian-najdorf' && /sicilian|siciliana/i.test(cleanName)) ||
        (item.id === 'queens-gambit' && /queen'?s gambit|gambito da dama/i.test(cleanName)) ||
        (item.id === 'ruy-lopez' && /ruy lopez|espanhola|spanish/i.test(cleanName)) ||
        (item.id === 'french-defense' && /french|francesa/i.test(cleanName)) ||
        (item.id === 'caro-kann' && /caro/i.test(cleanName)) ||
        (item.id === 'london-system' && /london|londres/i.test(cleanName)) ||
        (item.id === 'kings-indian' && /king'?s indian|[ií]ndia do rei/i.test(cleanName)) ||
        (item.id === 'english-opening' && /english|inglesa/i.test(cleanName)) ||
        (item.id === 'scandinavian' && /scandinavian|escandinava/i.test(cleanName)))
    ) {
      return item;
    }
  }

  if (cleanEco) {
    const exactEco = OPENINGS_CATALOG.find((item) => item.eco === cleanEco);
    if (exactEco) return exactEco;

    const letter = cleanEco[0];
    const num = Number.parseInt(cleanEco.slice(1), 10);
    if (letter === 'C' && num >= 50 && num <= 54) return OPENINGS_CATALOG[0];
    if (letter === 'C' && num >= 55 && num <= 59) return OPENINGS_CATALOG[1];
    if (letter === 'C' && num >= 60 && num <= 99) return OPENINGS_CATALOG[2];
    if (letter === 'B' && num >= 20 && num <= 99) return OPENINGS_CATALOG[3];
    if (letter === 'C' && num >= 0 && num <= 19) return OPENINGS_CATALOG[4];
    if (letter === 'B' && num >= 10 && num <= 19) return OPENINGS_CATALOG[5];
    if (letter === 'B' && num <= 1) return OPENINGS_CATALOG[6];
    if (letter === 'C' && num >= 42 && num <= 43) return OPENINGS_CATALOG[7];
    if (letter === 'C' && num >= 44 && num <= 45) return OPENINGS_CATALOG[8];
    if (letter === 'B' && num >= 6 && num <= 9) return OPENINGS_CATALOG[9];
    if (letter === 'D' && num >= 30 && num <= 69) return OPENINGS_CATALOG[10];
    if (letter === 'D' && num >= 10 && num <= 19) return OPENINGS_CATALOG[11];
    if (letter === 'D' && num >= 0 && num <= 5) return OPENINGS_CATALOG[12];
    if (letter === 'E' && num >= 60 && num <= 99) return OPENINGS_CATALOG[13];
    if (letter === 'A' && num >= 10 && num <= 39) return OPENINGS_CATALOG[14];
    if (letter === 'A' && num >= 4 && num <= 9) return OPENINGS_CATALOG[15];
  }

  return null;
}
