import type { NormalizedGame } from './types';

export const SAMPLE_GAMES: NormalizedGame[] = [
  {
    id: 'demo-italian-fork',
    source: 'demo',
    white: 'Rafael_SP (Demo)',
    black: 'StockUser99',
    whiteElo: 1340,
    blackElo: 1365,
    result: '0-1',
    timeControl: '600',
    opening: 'Abertura Italiana — Garfo Perdido',
    eco: 'C50',
    date: '2026.11.14',
    summaryHint: 'Contém peça desprotegida em f7/e4 e garfo tático de Dama.',
    pgn: `[Event "BlunderLab Demo — Italiana"]
[Site "BlunderLab"]
[Date "2026.11.14"]
[White "Rafael_SP (Demo)"]
[Black "StockUser99"]
[Result "0-1"]
[WhiteElo "1340"]
[BlackElo "1365"]
[TimeControl "600"]
[ECO "C50"]
[Opening "Abertura Italiana"]

1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 4. c3 Nf6 5. d4 exd4 6. cxd4 Bb4+ 7. Bd2 Bxd2+ 8. Nbxd2 d5 9. exd5 Nxd5 10. Qb3 Nce7 11. O-O O-O 12. Rfe1 c6 13. Ne4 Qb6 14. Qa3 Be6 15. Nc5 Nf5 16. Nxe6 fxe6 17. Rxe6 Nxd4 18. Bxd5 Nxf3+ 19. Bxf3 Rxf3 20. Qxf3 Rf8 21. Qe3 Qxb2 22. Rf1 Qxa2 23. Re7 Qd5 24. Qg3 Qd4 25. Rxb7 a5 26. Qc7 a4 27. Qxc6 a3 28. Qa6 Rxf2 29. Rxf2 Qxf2+ 30. Kxf2 a2 31. Qa8# 0-1`,
  },
  {
    id: 'demo-sicilian-hanging',
    source: 'demo',
    white: 'MestreLocal',
    black: 'Marina_RJ (Demo)',
    whiteElo: 1480,
    blackElo: 1455,
    result: '0-1',
    timeControl: '300+3',
    opening: 'Defesa Siciliana — Peça Pendurada',
    eco: 'B20',
    date: '2026.11.20',
    summaryHint: 'Trocas no centro seguidas de peça menor pendurada e ataque no rei.',
    pgn: `[Event "BlunderLab Demo — Siciliana"]
[Site "BlunderLab"]
[Date "2026.11.20"]
[White "MestreLocal"]
[Black "Marina_RJ (Demo)"]
[Result "0-1"]
[WhiteElo "1480"]
[BlackElo "1455"]
[TimeControl "300+3"]
[ECO "B20"]
[Opening "Defesa Siciliana"]

1. e4 c5 2. Nf3 d6 3. d4 cxd4 4. Nxd4 Nf6 5. Nc3 a6 6. Bc4 e6 7. Bb3 b5 8. O-O Be7 9. Qf3 Qc7 10. Qg3 O-O 11. Bh6 Nh5 12. Qg4 Qc5 13. Be3 Nf6 14. Qg3 Qc7 15. f4 b4 16. e5 bxc3 17. exf6 Bxf6 18. bxc3 Qxc3 19. Rad1 Nc6 20. Rd3 Qc5 21. Nxe6 Qb4 22. Nxf8 Kxf8 23. f5 Ne5 24. Rd4 Qb6 25. Rh4 Qc6 26. Rxh7 Bb7 27. Rh8+ Ke7 28. Rxa8 Bxa8 29. Bd4 Bh4 30. Qh3 Bf6 31. Re1 Kf8 32. c3 Kg8 33. Bxe5 Bxe5 34. Qh5 Qxg2# 0-1`,
  },
  {
    id: 'demo-mate-in-two',
    source: 'demo',
    white: 'LucasChess (Demo)',
    black: 'TaticoBR',
    whiteElo: 1210,
    blackElo: 1245,
    result: '0-1',
    timeControl: '600+5',
    opening: 'Gambito da Dama — Mate em 2',
    eco: 'D06',
    date: '2026.12.01',
    summaryHint: 'Ruptura prematura na ala do rei levando a sacrifício e mate rápido.',
    pgn: `[Event "BlunderLab Demo — Mate em 2"]
[Site "BlunderLab"]
[Date "2026.12.01"]
[White "LucasChess (Demo)"]
[Black "TaticoBR"]
[Result "0-1"]
[WhiteElo "1210"]
[BlackElo "1245"]
[TimeControl "600+5"]
[ECO "D06"]
[Opening "Gambito da Dama"]

1. d4 d5 2. c4 e6 3. Nc3 Nf6 4. Bg5 Be7 5. e3 O-O 6. Nf3 Nbd7 7. Bd3 c6 8. O-O dxc4 9. Bxc4 Nd5 10. Bxe7 Qxe7 11. Rc1 Nxc3 12. Rxc3 e5 13. dxe5 Nxe5 14. Nxe5 Qxe5 15. f4 Qe7 16. Bd3 Qxe3+ 17. Kh1 Qe7 18. Qh5 g6 19. Qh6 Re8 20. f5 Bxf5 21. Bxf5 Qe2 22. Rcf3 gxf5 23. Rg3+ Qg4 24. Rxg4+ fxg4 25. Qg5+ Kh8 26. Qf6+ Kg8 27. Qxf7+ Kh8 28. Qf6+ Kg8 29. Qg5+ Kh8 30. Rf7 Re1+ 31. Rf1 Rxf1# 0-1`,
  },
];
