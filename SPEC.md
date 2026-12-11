# BlunderLab — Especificação Técnica

## Visão Geral
**BlunderLab** é uma aplicação web minimalista editorial para análise pós-jogo de xadrez, detecção de erros e treinamento ativo com base nas próprias partidas do jogador.

- **Stack:** Next.js (App Router, TypeScript, Tailwind CSS v4), `chess.js`, `stockfish` WASM (`lite-single`), `lucide-react` e Groq API (`llama-3.3-70b-versatile`) com fallback heurístico determinístico.
- **Estética:** Dark mode editorial (`#09090b`), divisórias hairline `1px` (`#27272a`), tipografia monospace tabular (`tabular-nums`) para avaliações, precisão e lances.

---

## Arquitetura

### 1. Camada de Domínio (`src/lib/chess/`)
- **Parser de PGN (`pgn.ts`):** Sobre `chess.js`, extrai cabeçalhos (`White`, `Black`, `WhiteElo`, `BlackElo`, `Result`, `TimeControl`, `Opening`, `ECO`, `Date`) e gera a lista sequencial de meios-lances (`fenBefore`, `fenAfter`, `san`, `uci`, `from`, `to`, `promotion`, flags de captura/xeque/mate).
- **Probabilidade de Vitória & Precisão (`accuracy.ts`):**
  - Todas as avaliações UCI são normalizadas para a perspectiva das **Brancas** (`turn === 'b' ? -cp : cp`).
  - Fórmula Lichess de Win Probability:
    `W(cp) = 50 + 50 * (2 / (1 + exp(-0.00368208 * cp)) - 1)`
    (`mate > 0 => 100`, `mate < 0 => 0`).
  - Queda de probabilidade do jogador que moveu: `winDrop = max(0, winBefore - winAfter)`.
  - Classificação por queda: `best` (lance igual ao melhor ou `<= 1.5`), `good` (`<= 5`), `inaccuracy` (`<= 10`), `mistake` (`<= 20`), `blunder` (`> 20`).
  - Precisão por lance: `clamp(0, 100, 103.1668 * exp(-0.04354 * winDrop) - 3.1669)` e média por lado.
- **Partidas Demo (`sampleGames.ts`):** 3 partidas PGN validadas em `chess.js` com erros táticos claros para uso offline imediato.

### 2. Camada de Ingestão (`src/app/api/games/route.ts`)
- `GET /api/games?platform=chesscom|lichess&username=<user>`
- **Chess.com:** Consulta `/pub/player/{username}/games/archives` com `User-Agent` válido e puxa os meses mais recentes de trás para frente até completar 15 partidas com PGN.
- **Lichess:** Consulta `/api/games/user/{username}?max=15&pgnInJson=true&opening=true` (`Accept: application/x-ndjson`).
- Normaliza ambas as fontes no contrato `NormalizedGame[]` com tratamento limpo de `400`, `404`, `429`, `504` e `502`.

### 3. Motor Stockfish WASM em Web Worker (`public/stockfish/` + `src/lib/engine/`)
- Build `stockfish-19-lite-single.js` + `.wasm` servido estaticamente em `/stockfish/` (sem dependência de `SharedArrayBuffer` / COOP-COEP).
- Protocolo UCI (`uci`, `isready`, `position fen`, `go depth N`) com cancelamento via `AbortSignal` e progresso `currentPly / totalPlies`.
- Avalia `N + 1` posições (`fenBefore` de cada lance + `fenAfter` final) reutilizando a avaliação `i + 1` como `evalAfter` do lance `i` e `evalBefore` do lance `i + 1`.

### 4. Tabuleiro SVG, Revisão e Modo Puzzle (`src/components/`)
- **Tabuleiro (`board/`):** React + SVG puro (peças Staunton vetoriais, clique e drag-and-drop, setas de erro/melhor lance, Eval Bar vertical animada, inversão `F`, promoção).
- **Revisão (`review/`):** Gráfico de avaliação SVG clicável, lista de lances compacta, atalhos (`←`, `→`, `Home`, `End`, `F`).
- **Treinar Meus Erros (`puzzles/`):** Extrai `blunder` e `mistake` do jogador, posiciona em `fenBefore`, aceita melhor lance ou alternativa equivalente (verificada rapidamente via `depth: 10`), oferece dicas em 3 níveis e persiste progresso em `localStorage`.

### 5. Coach Tático (`/api/explain` + `src/lib/coach/`)
- `POST /api/explain` consulta Groq (`llama-3.3-70b-versatile`) quando `GROQ_API_KEY` está configurada, retornando explicação objetiva em português (máx. 4 linhas).
- Fallback determinístico em `src/lib/coach/heuristic.ts` via `chess.js` quando sem chave ou em erro da API.
