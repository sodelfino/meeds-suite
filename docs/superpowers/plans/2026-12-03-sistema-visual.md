# Sistema visual (tokens, contraste e marca única) — Plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** fechar os achados P1/P2 da auditoria Impeccable (12/20) com tokens CSS no shadow root da lateral, contraste AA, uma marca só e escalas fixas de fonte e raio, travados por um teste estático.

**Architecture:** todo CSS do pacote entra no **mesmo** shadow root (`core/dock.js`: `ESTILOS`, `adicionarEstilo`, `criarOverlay`). Variáveis declaradas em `:host` no topo de `ESTILOS` alcançam todas as janelas sem mudar nenhuma API. Um teste novo, `tests/design-sistema.test.js`, varre as strings CSS de `core/` e `modules/` e reprova valores fora do sistema. Cada task amplia o que o teste cobra.

**Tech Stack:** JS puro (userscript), Node 20 para testes no estilo de `tests/copy-ux.test.js` (função `ok()`, sem framework), `npm run verificar`, `npm run build`.

**Spec:** `docs/design/auditoria-visual-2026-12-03.md`

## Global Constraints

- **Antes de começar:** o `main` tem alterações locais da 2.78.1 sem commit (core, dados, dist). Commite-as antes e trabalhe numa branch nova (`feat/sistema-visual`) criada a partir delas.
- **Versão:** 2.79.0. Bloco novo no TOPO de `dados/changelog.json`, escrito para o médico. Rode `npm run build` e **commite o `dist/` junto** (regra do `CONTRIBUTING.md`).
- **Acento da marca:** petróleo `#0b7285`. **Não** voltar ao azul-marinho `#1d3557` da prévia de direção: o petróleo está em produção desde a 2.74.
- **Tokens (valores exatos):**
  `--ms-tinta:#0b7285` · `--ms-tinta-escura:#095c6b` · `--ms-tinta-fundo:#e6f4f5` ·
  `--ms-texto:#1f2a37` · `--ms-texto-2:#5b6573` · `--ms-texto-3:#5f6a77` ·
  `--ms-linha:#e3e7ec` · `--ms-fundo-2:#f1f3f5` · `--ms-fundo-3:#e9ecef` ·
  `--ms-carimbo:#a12626` · `--ms-carimbo-fundo:#fde8e8` ·
  `--ms-ambar:#8a5200` · `--ms-ambar-fundo:#fff4e2` · `--ms-foco:#0b7285` ·
  `--ms-r-s:6px` · `--ms-r-m:10px` · `--ms-r-l:14px` · `--ms-r-xl:20px` ·
  `--ms-ease:cubic-bezier(.23,1,.32,1)`
- **Escala de fonte permitida (px):** 11 · 12 · 13 · 14 · 16 · 20 · 24 · 34
- **Raios permitidos (px):** 6 · 8 · 10 · 12 · 14 · 20 · 999 (12 é o raio concêntrico do `.ms-btn` dentro da lateral: 20 − 8 de padding)
- **Cores proibidas em CSS:** `#8a97a4` `#8a93a0` `#60a5fa` `#1a4fa0` `#123a7a` `#1a56ad` `#24457f`
- **Escopo do teste:** `core/*.js` e `modules/**/*.js`, sem `assets/` nem `modules/apac/` (fora do pacote).
- Sem modo escuro, sem fonte nova, sem redesenho de janela.

## Review Focus

1. **Janela fora do shadow root:** se algum CSS vai para o documento e não para o shadow, `var(--ms-*)` fica sem valor e a cor some. O esperado é toda janela pintada como antes. Teste na Task 1: nenhum `var(--ms-` em arquivo que injeta `<style>` fora de `dock.js`.
2. **Módulo que pinta o próprio botão** (o "Aviso" amarelo, via `adicionarEstilo`) tem que continuar ganhando da regra de classe. O esperado é o botão Aviso seguir amarelo. Conferir no smoke (Task 6).
3. **Mapeamento de meio-pixel para cima ou para baixo** muda quebra de linha em janela estreita (iPad, 768px). O esperado é nenhum texto cortado nos cartões do alarme e no aviso do município. Conferir no smoke em 768px (Task 6).
4. **Texto auxiliar sobre fundo tingido** (`--ms-ambar-fundo`, `--ms-carimbo-fundo`): `--ms-texto-3` precisa de 4,5:1 também ali. Teste na Task 1 calcula o contraste dos pares texto/fundo dos tokens.
5. **Estilo inline em JS** (`el.style.color = ...` em `modules/lme-mg`) escapa da varredura de strings CSS. O esperado é que ele também não use cor proibida. Teste na Task 2 cobre `.style.<prop> = "#..."`.

---

### Task 1: Tokens no `:host`, contraste AA e anel de foco

**Files:**
- Create: `tests/design-sistema.test.js`
- Modify: `core/dock.js` (`ESTILOS`, início, logo após `":host { all: initial; }"`; regra `.ms-btn:focus-visible…`)
- Modify: `core/manager.js:102,105,125,131`, `core/feedback.js:43` e os demais usos de `#8a97a4`/`#8a93a0`
- Modify: `package.json` (incluir `node tests/design-sistema.test.js` em `verificar`, antes do `npx eslint`)

**Interfaces:**
- Produces: as variáveis `--ms-*` de Global Constraints, disponíveis em todo CSS do shadow root. Em `tests/design-sistema.test.js`: `arquivosDoEscopo(): Array<{arquivo:string, fonte:string}>` (caminho relativo e texto do arquivo), `lerCss(): Array<{arquivo:string, css:string}>` (concatena os literais de string de cada arquivo, sem a linha `:host { --ms-… }` e sem `data:image/svg+xml…`), `contraste(hexA:string, hexB:string): number` (razão WCAG) e `ok(nome, cond, obs)`. As Tasks 2–5 acrescentam checagens a esse arquivo.

- [ ] **Step 1: Escrever o teste que falha**

```js
// tests/design-sistema.test.js — sistema visual (auditoria 03/12/2026)
const dock = fs.readFileSync(path.join(RAIZ, "core/dock.js"), "utf8");
for (const [nome, valor] of Object.entries(TOKENS)) // TOKENS = objeto com os 19 tokens de Global Constraints
  ok("token " + nome, dock.includes(nome + ": " + valor) || dock.includes(nome + ":" + valor));
const PROIBIDAS_T1 = ["#8a97a4", "#8a93a0", "#60a5fa"];
for (const { arquivo, css } of lerCss())
  for (const c of PROIBIDAS_T1) ok(arquivo + " sem " + c, !css.toLowerCase().includes(c));
ok("foco usa token", /focus-visible[^}]*outline:\s*2px solid var\(--ms-foco\)/.test(dock));
// contraste (fórmula WCAG relativa) >= 4.5 para:
// texto-3 em #fff, fundo-2, ambar-fundo, carimbo-fundo; e foco em #fff >= 3
for (const f of ["#ffffff", "#f1f3f5", "#fff4e2", "#fde8e8"]) ok("texto-3 em " + f, contraste("#5f6a77", f) >= 4.5);
ok("foco >= 3:1", contraste("#0b7285", "#ffffff") >= 3);
// Review Focus 1: só dock.js cria <style>
for (const { arquivo, fonte } of arquivosDoEscopo())
  if (arquivo !== "core/dock.js") ok(arquivo + " não cria <style> próprio", !/createElement\(\s*["']style["']\s*\)/.test(fonte));
process.exit(falhas ? 1 : 0);
```

- [ ] **Step 2: Rodar e ver falhar**

Run: `node tests/design-sistema.test.js`
Expected: FALHA em `token --ms-tinta`… e em `sem #8a97a4`.

- [ ] **Step 3: Declarar os tokens e trocar os cinzas e o foco**

Em `ESTILOS`, a segunda linha passa a ser `":host { --ms-tinta: #0b7285; … }"`, com os 19 tokens. Troque cada `#8a97a4`/`#8a93a0` por `var(--ms-texto-3)` e o `outline` do foco por `2px solid var(--ms-foco)`. Se o Step 2 apontar outro arquivo criando `<style>`, mova esse CSS para `adicionarEstilo` em vez de afrouxar o teste.

- [ ] **Step 4: Rodar e ver passar**

Run: `node tests/design-sistema.test.js && npm run verificar`
Expected: tudo `ok`, exit 0.

- [ ] **Step 5: Commit** — `feat(visual): tokens no shadow root, texto auxiliar e foco com contraste AA`

---

### Task 2: Uma marca só (aposentar o azul antigo)

**Files:**
- Modify: `core/dock.js:250,312,317-319`, `core/confirmar.js:31`, `core/novidades.js:110-111`, `core/manager.js:108`, `modules/cid10/index.js:91`, `modules/alarme-fila/index.js:312`, `modules/_template/index.js:32`
- Test: `tests/design-sistema.test.js`

**Interfaces:**
- Consumes: tokens da Task 1, `lerCss()`.

- [ ] **Step 1: Ampliar o teste**

```js
const PROIBIDAS_T2 = ["#1a4fa0", "#123a7a", "#1a56ad", "#24457f"];
for (const { arquivo, css } of lerCss())
  for (const c of PROIBIDAS_T2) ok(arquivo + " sem " + c, !css.toLowerCase().includes(c));
// Review Focus 5: estilo inline também
for (const { arquivo, fonte } of arquivosDoEscopo())
  ok(arquivo + " inline sem cor proibida", ![...PROIBIDAS_T1, ...PROIBIDAS_T2].some(c => new RegExp("\\.style\\.\\w+\\s*=\\s*[\"']" + c, "i").test(fonte)));
ok("aviso sem faixa lateral", !/\.ms-aviso\s*\{[^}]*border-left:\s*4px/.test(dock));
```

- [ ] **Step 2: Rodar e ver falhar** — Run: `node tests/design-sistema.test.js` · Expected: FALHA em `core/dock.js sem #1a4fa0`, `aviso sem faixa lateral`.

- [ ] **Step 3: Trocar os valores**

Mapeamento: `#1a4fa0` → `var(--ms-tinta)` · `#123a7a` → `var(--ms-tinta-escura)` · bordas `#cbd5e1`/`#c9d6e8`/`#c3d4ee`/`#b9cbe4` desses mesmos seletores → `var(--ms-linha)` · `#eef4ff`/`#f4f7fb` → `var(--ms-tinta-fundo)`. O `.ms-aviso` perde o `border-left: 4px` e ganha `border: 1px solid var(--ms-linha)`. O gradiente do `_template` vira `background: var(--ms-tinta)`.

- [ ] **Step 4: Rodar e ver passar** — Run: `node tests/design-sistema.test.js && npm run verificar` · Expected: exit 0.

- [ ] **Step 5: Commit** — `feat(visual): avisos, confirmar, novidades, CID-10 e template na marca petróleo`

---

### Task 3: Escala tipográfica

**Files:**
- Modify: todos os `font-size` fora da escala em `core/` e `modules/`
- Modify: `core/manager.js:38` (pilha `Inter,…` → a mesma pilha do `*` de `core/dock.js`)
- Test: `tests/design-sistema.test.js`

- [ ] **Step 1: Ampliar o teste**

```js
const FONTES = [11, 12, 13, 14, 16, 20, 24, 34];
for (const { arquivo, css } of lerCss())
  for (const m of css.matchAll(/font-size:\s*([\d.]+)px/g))
    ok(arquivo + " font-size " + m[1], FONTES.includes(Number(m[1])));
for (const { arquivo, css } of lerCss()) ok(arquivo + " sem Inter", !/font-family:\s*Inter/i.test(css));
```

- [ ] **Step 2: Rodar e ver falhar** — Expected: FALHA em `font-size 12.5`, `sem Inter`.

- [ ] **Step 3: Mapear** — 9,5/10/10,5 → 11 · 11,5 → 12 · 12,5 → 13 · 13,5 → 14 · 14,5/15 → 16 · 18/19 → 20. Onde dois níveis colapsarem no mesmo tamanho, separe por peso (600 / 500 / 400) e cor (`--ms-texto` / `--ms-texto-2` / `--ms-texto-3`), não por tamanho.

- [ ] **Step 4: Rodar e ver passar** — Run: `node tests/design-sistema.test.js && npm run verificar && node tests/exames-rolagem.browser.test.js` · Expected: exit 0 (o teste de rolagem pega texto que passou a quebrar linha).

- [ ] **Step 5: Commit** — `feat(visual): escala de fonte sem meio-pixel e uma pilha de fontes só`

---

### Task 4: Escala de raios

**Files:** Modify: `border-radius` fora da escala em `core/` e `modules/` · Test: `tests/design-sistema.test.js`

- [ ] **Step 1: Ampliar o teste**

```js
const RAIOS = [6, 8, 10, 12, 14, 20, 999];
for (const { arquivo, css } of lerCss())
  for (const m of css.matchAll(/border-radius:\s*(\d+)px/g))
    ok(arquivo + " raio " + m[1], RAIOS.includes(Number(m[1])));
```

- [ ] **Step 2: Rodar e ver falhar** — Expected: FALHA em `raio 9`, `raio 16`, `raio 99`.
- [ ] **Step 3: Mapear** — 2/3/4/5 → 6 · 7 → 8 · 9 → 10 · 16 → 14 · 99 → 999.
- [ ] **Step 4: Rodar e ver passar** — Run: `node tests/design-sistema.test.js && npm run verificar` · Expected: exit 0.
- [ ] **Step 5: Commit** — `feat(visual): escala de raios`

---

### Task 5: Literais repetidos para tokens, com catraca

**Files:** Modify: CSS de `core/` e `modules/` · Test: `tests/design-sistema.test.js`

- [ ] **Step 1: Ampliar o teste com a catraca**

```js
const hex = new Set();
for (const { css } of lerCss()) for (const m of css.matchAll(/#[0-9a-f]{3,6}\b/gi)) hex.add(m[0].toLowerCase());
ok("hex distintos <= LIMITE_HEX", hex.size <= LIMITE_HEX, hex.size); // LIMITE_HEX = 198 por enquanto
```

- [ ] **Step 2: Trocar os literais que têm token** — `#1f2a37` → `var(--ms-texto)` · `#5b6573` → `var(--ms-texto-2)` · `#e3e7ec` → `var(--ms-linha)` · `#f1f3f5` → `var(--ms-fundo-2)` · `#e9ecef` → `var(--ms-fundo-3)` · `#0b7285` → `var(--ms-tinta)` · `#095c6b`/`#0b5a66` → `var(--ms-tinta-escura)` · `#e6f4f5` → `var(--ms-tinta-fundo)` · `#a12626` → `var(--ms-carimbo)` · `#fde8e8` → `var(--ms-carimbo-fundo)` · `#8a5200` → `var(--ms-ambar)` · `#fff4e2` → `var(--ms-ambar-fundo)`. Exceções: a própria linha `:host` e `data:image/svg+xml` (o SVG em URL não lê variável). O teste ignora as duas.
- [ ] **Step 3: Baixar a catraca** — rode o teste, anote o `hex.size` impresso e troque `LIMITE_HEX` por esse número.
- [ ] **Step 4: Rodar e ver passar** — Run: `node tests/design-sistema.test.js && npm run verificar` · Expected: exit 0, com `LIMITE_HEX` menor que 198.
- [ ] **Step 5: Commit** — `refactor(visual): cores repetidas viram tokens; catraca de hex distintos`

---

### Task 6: Versão, build, conferência visual e manual

**Files:** Modify: `package.json` (2.79.0), `dados/changelog.json`, `dist/*`, `docs/manual/telas/*.png`, `docs/manual/*.pdf`

- [ ] **Step 1: Changelog** — bloco 2.79.0 no topo de `dados/changelog.json`: "Textos de apoio mais legíveis, contorno de foco visível no teclado e todas as janelas na mesma cor do Assistente."
- [ ] **Step 2: Build** — Run: `npm run build && npm run verificar` · Expected: `OK — manifest coerente` e exit 0.
- [ ] **Step 3: Conferência no smoke** — Run: `python3 -m http.server 8731` e abra `http://localhost:8731/tests/smoke.html` em 1280px e 768px. Expected: lateral, painel, alarme (três intensidades), aviso do município, confirmar e Novidades na cor petróleo, botão "Aviso" ainda amarelo, nenhum texto cortado (Review Focus 2 e 3).
- [ ] **Step 4: Telas e manual** — Run: `scripts/capturar-telas.sh && scripts/gerar-manual.sh` · Expected: `docs/manual/telas/*.png` com data de hoje, mostrando a lateral nova.
- [ ] **Step 5: Reauditar** — `/impeccable audit` no mesmo escopo. Expected: Temas ≥ 3 e Integridade ≥ 3 (total ≥ 15/20).
- [ ] **Step 6: Commit** — `chore(release): 2.79.0 — sistema visual`, com `dist/` e manual.

---

**Fora deste plano, de propósito:** pacote de 3,2 MB (`/impeccable optimize`), que precisa de medição própria antes de virar tarefa, e emoji no conteúdo dos painéis (P3).
