# BlunderLab

Aplicação web de análise pós-jogo de xadrez com estética minimalista editorial (dark mode). Importa partidas do **Chess.com**, **Lichess**, **PGN** ou **Partidas Demo**, executa análise lance a lance no navegador com **Stockfish 19 WASM**, explica os erros em português via **Groq** (com fallback heurístico offline) e transforma os próprios *blunders* e *mistakes* do jogador em puzzles interativos.

---

## Screenshots

### Workspace de Revisão & Gráfico SVG de Avaliação
![Revisão Pós-Jogo no BlunderLab](docs/review-desktop.png)

### Modo "Treinar Meus Erros" (Blunder-to-Puzzle)
![Modo Puzzle no BlunderLab](docs/puzzle-mode.png)

---

## Funcionalidades

- **Importação Unificada (`/api/games`):**
  - **Chess.com:** busca os arquivos mensais de trás para frente até completar as 15 partidas padrão mais recentes.
  - **Lichess:** consome NDJSON com PGN e abertura embutidos, normalizando até 15 partidas no mesmo contrato.
  - **PGN & Partidas Demo:** parser sobre `chess.js` + 3 partidas demonstrativas embutidas para uso imediato e offline.
- **Análise Local via Stockfish WASM (`public/stockfish/` + `src/lib/engine/`):**
  - Utiliza o build **lite single-threaded** (`stockfish-19-lite-single.js` + `.wasm`) em Web Worker, sem depender de `SharedArrayBuffer` ou headers COOP/COEP.
  - Avalia $N+1$ posições (`fenBefore` + `fenAfter` final), reutilizando a avaliação $i+1$ como `evalAfter` do lance $i$ e `evalBefore` do lance $i+1$.
  - Normaliza todas as avaliações (`cp` e `mate`) para a perspectiva das Brancas e suporta cancelamento seguro via `AbortSignal`.
- **Tabuleiro Interativo em React + SVG (`src/components/board/`):**
  - Peças Staunton vetoriais nítidas, clique-para-mover e arrastar-e-soltar via Pointer Events, destaque de lances legais, promoção inline, Eval Bar vertical animada e setas SVG (vermelho para o erro, verde esmeralda para o melhor lance).
  - Navegação completa por teclado: `←`, `→`, `Home`, `End` e `F` (inverter tabuleiro).
- **Treinar Meus Erros (`src/components/puzzles/`):**
  - Extrai `blunder` e `mistake` do jogador, posiciona o tabuleiro antes do erro e oculta a solução.
  - Valida tanto o lance exato do Stockfish quanto alternativas equivalentes rapidamente em `depth: 10`.
  - Dicas progressivas em 3 níveis (casa da peça → seta do melhor lance → reprodução da linha principal) e persistência em `localStorage` (`blunderlab:puzzles:v1`).
- **Coach Tático em Português (`/api/explain` + `src/lib/coach/heuristic.ts`):**
  - Quando `GROQ_API_KEY` está configurada, consulta o modelo `llama-3.3-70b-versatile` para explicar em até 4 linhas o que foi cedido e a ideia do melhor lance.
  - Sem chave ou em falhas de rede, ativa automaticamente o analisador heurístico determinístico sobre `chess.js` e sinaliza o modo na interface.

---

## Fórmulas de Precisão e Classificação

- **Probabilidade de Vitória (estilo Lichess):**
  $$W(cp) = 50 + 50 \cdot \left(\frac{2}{1 + e^{-0.00368208 \cdot cp}} - 1\right)$$
- **Classificação por queda de probabilidade (`winDrop`):**
  - `best`: lance igual ao `bestMove` da engine ou `winDrop <= 1.5`
  - `good`: `winDrop <= 5`
  - `inaccuracy`: `winDrop <= 10`
  - `mistake`: `winDrop <= 20`
  - `blunder`: `winDrop > 20`
- **Precisão por lance (`0–100%`):**
  $$\text{Accuracy} = \text{clamp}\left(0, 100,\ 103.1668 \cdot e^{-0.04354 \cdot \text{winDrop}} - 3.1669\right)$$

---

## Setup Local

```bash
npm install
cp .env.example .env.local
```

### Variável de Ambiente (Opcional)

Edite `.env.local` caso queira habilitar as explicações via Groq (sem ela, o Coach usa automaticamente o analisador heurístico determinístico):

```env
GROQ_API_KEY=gsk_...
```

### Executar em Desenvolvimento ou Produção

```bash
# Desenvolvimento
npm run dev

# Build e servidor de produção
npm run build
npm run start
```

Abra [http://localhost:3000](http://localhost:3000) no navegador.
