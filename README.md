# BlunderLab

Aplicação web de análise pós-jogo e bancada diária de estudo de xadrez com estética minimalista editorial (dark mode). Importa partidas do **Chess.com**, **Lichess**, **PGN** ou **Partidas Demo**, executa análise lance a lance e Multi-PV (Top 3) no navegador com **Stockfish 19 WASM**, persiste análises em **IndexedDB**, explica erros em português via **Groq** com citações locais do livro *Fundamental Chess Openings* (FCO), transforma *blunders* e *mistakes* em puzzles multi-partida e treina aberturas em modo **Drill Ativo**.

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
  - Utiliza o build **lite single-threaded** (`stockfish-19-lite-single.js` + `.wasm`) em **um único Web Worker serializado**, sem depender de `SharedArrayBuffer` ou headers COOP/COEP.
  - **Multi-PV Top 3 (`analyzePositionMultiPV`):** emite atualizações progressivas em tempo real das 3 melhores linhas candidatas normalizadas para a perspectiva das Brancas (`setoption name MultiPV value 3`), restaurando automaticamente `MultiPV = 1` antes de análises de partida completa ou em lote.
  - Avalia $N+1$ posições (`fenBefore` + `fenAfter` final), reutilizando a avaliação $i+1$ como `evalAfter` do lance $i$ e `evalBefore` do lance $i+1$.
  - **Análise em Lote (`src/lib/engine/batchAnalyzer.ts`):** analisa sequencialmente as `5` ou `10` partidas mais recentes em `D10` ou `D12`, pulando partidas já cacheadas e alimentando automaticamente o **Meu Raio-X** e o **Banco Global de Puzzles**.
- **Cache Persistente em IndexedDB (`src/lib/storage/analysisCache.ts`):**
  - Armazena até `50` partidas (política LRU) por hash determinístico do PGN normalizado + profundidade (`${pgnHash}:d${depth}`), com indicadores discretos na sidebar e carregamento instantâneo sem reprocessar o motor.
- **Modo Exploração Livre ("E se?") & Exportação PGN (`src/components/review/` + `src/lib/chess/exportPgn.ts`):**
  - Jogar qualquer lance alternativo na Revisão ativa o **Modo Exploração Livre** com trilha de lances, botão **Desfazer lance**, atalho **`Esc`** para retornar, painel **Linhas do Motor (Top 3)** clicável e setas diferenciadas no tabuleiro.
  - Botão **Exportar PGN** gera arquivo `.pgn` anotado com NAGs (`??`, `?`, `?!`, `!`), avaliações (`[%eval ...]`) e melhores linhas nos comentários, pronto para Lichess e ChessBase.
- **Tabuleiro Interativo em React + SVG (`src/components/board/`):**
  - Peças Staunton vetoriais nítidas, clique-para-mover e arrastar-e-soltar via Pointer Events, destaque de lances legais, promoção inline, Eval Bar vertical animada e setas SVG (erro, melhor lance e candidatas Multi-PV).
  - Navegação completa por teclado: `←`, `→`, `Home`, `End`, `F` (inverter tabuleiro) e `Esc` (sair da exploração livre).
- **Treinar Meus Erros & Banco Global (`src/components/puzzles/`):**
  - Alterna entre **Partida Atual** e **Banco Global** (agregando `blunder` e `mistake` de todas as partidas analisadas no IndexedDB).
  - Filtros dinâmicos por tema tático (`Peça pendurada`, `Garfo`, `Mate perdido`, `Erro de abertura`, etc.), filtro **Apenas não resolvidos** e dica opcional do tema.
  - Valida tanto o lance exato do Stockfish quanto alternativas equivalentes rapidamente em `depth: 10`.
  - Dicas progressivas em 3 níveis (casa da peça → seta do melhor lance → reprodução da linha principal) e persistência em `localStorage` (`blunderlab:puzzles:v1`).
- **Aberturas, FCO & Drill Ativo (`src/components/openings/` + `src/lib/openings/drillEngine.ts`):**
  - Catálogo interativo com as principais aberturas (`1.e4`, `1.d4` e Flanco) + busca livre no índice local do *Fundamental Chess Openings* (BM25 + mapeamento de códigos ECO + sinônimos PT→EN).
  - **Treinar Linha (Drill):** escolha jogar de **Brancas** ou **Pretas** com resposta automática do adversário (~350ms), contador de sequência, maestria `%` persistida em `localStorage` (`blunderlab:opening-drill:v1`) e explicação contextual do **FCO** sempre que houver desvio da teoria.
  - Gera guias estruturados em português (resumo, planos das Brancas e Pretas, estrutura de peões, erros típicos) e responde perguntas livres ("Pergunte ao FCO") com citações de seção e página.
  - Na revisão da partida ou no Raio-X, clicar em `Estudar no FCO →` abre diretamente a abertura correspondente.
- **Meu Raio-X (`src/components/insights/` + `src/lib/insights/historyStore.ts`):**
  - Persiste localmente (`blunderlab:history:v1`) o histórico das partidas analisadas.
  - Exibe radar/barras de precisão por fase (**Abertura**, **Meio-jogo**, **Final**), ranking dos temas táticos que mais custam pontos e desempenho por abertura com links diretos para treino ou estudo no FCO.
- **Coach Tático em Português (`/api/explain` + `src/lib/coach/heuristic.ts`):**
  - Quando `GROQ_API_KEY` está configurada, consulta o modelo `llama-3.3-70b-versatile` para explicar o que foi cedido e a ideia do melhor lance; em erros de abertura, injeta automaticamente trechos relevantes do FCO com página citada.
  - Sem chave ou em falhas de rede, ativa automaticamente o analisador heurístico determinístico sobre `chess.js` e sinaliza o modo na interface.

---

## Fórmulas de Precisão e Classificação

- **Probabilidade de Vitória (estilo Lichess):**
  $$W(cp) = 50 + 50 \cdot \left(\frac{2}{1 + e^{-0.00368208 \cdot cp}} - 1\right)$$
- **Classificação por queda de probabilidade (`winDrop`):**
  - `best` (`★`): lance igual ao `bestMove` da engine ou `winDrop < 1.5` e `cpLoss <= 15` fora de posições já decididas/forçadas
  - `good`: `winDrop <= 5` (ou neutro em posições decididas)
  - `inaccuracy`: `winDrop <= 10`
  - `mistake`: `winDrop <= 20`
  - `blunder`: `winDrop > 20`
- **Precisão da partida (`0–100%`):**
  $$\text{MoveAccuracy} = \text{clamp}\left(0, 100,\ 103.1668 \cdot e^{-0.04354 \cdot \text{winDrop}} - 3.1669\right)$$
  Combinada via média ponderada por volatilidade (janela deslizante em `[0.5, 12]`) e média harmônica, excluindo lances forçados e *garbage time*.

---

## Setup Local e RAG do FCO

```bash
npm install
cp .env.example .env.local
```

### Variável de Ambiente (Opcional)

Edite `.env.local` caso queira habilitar as explicações e guias via Groq (sem ela, o app opera com fallback heurístico/local):

```env
GROQ_API_KEY=gsk_...
```

### Indexação Local do *Fundamental Chess Openings* (Opcional)

O app funciona mesmo sem o livro, mas para habilitar citações e planos reais do FCO localmente, gere o índice BM25 a partir do PDF:

```bash
# Usa FCO_PDF_PATH ou o caminho padrão em Downloads
npm run ingest:fco
```

> **Privacidade & Copyright:** `data/`, `*.pdf` e `.env.local` estão explicitamente listados no `.gitignore`. Nem o PDF original nem `data/fco-index.json` são versionados no Git.

### Executar Testes, Desenvolvimento ou Produção

```bash
# Testes unitários
npm test

# Desenvolvimento
npm run dev

# Build e servidor de produção
npm run build
npm run start
```

Abra [http://localhost:3000](http://localhost:3000) no navegador.
