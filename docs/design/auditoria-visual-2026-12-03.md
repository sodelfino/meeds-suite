# Auditoria Impeccable — Assistente Meeds 2.78.1 (03/12/2026)

`/impeccable audit` (skill 4.13.1, engine 0.1.35) sobre `core/` e `modules/`
(sem `assets/`), no `main` com as alterações locais de 2.78.1.

**Como foi medido.** O detector do Impeccable (`impeccable detect --json core
modules`) foi rodado, e cada achado foi conferido no código. O CSS do projeto
mora em strings JS, e o detector lê só parte delas. Por isso as contagens de
cor, tamanho e raio vêm de varredura própria, e os contrastes foram calculados
pela fórmula WCAG. **A checagem renderizada não rodou:** a abertura do
`tests/smoke.html` no navegador foi bloqueada nesta sessão. Contraste em pixel,
toque real e quebra de layout em tela estreita ficaram sem teste.

## Nota de saúde

| # | Dimensão | Nota | Achado principal |
|---|---|---|---|
| 1 | Acessibilidade | 3 | Texto auxiliar a 2,98:1 e anel de foco a 2,54:1 |
| 2 | Performance | 3 | Pacote de 3,2 MB interpretado em toda página do Meeds |
| 3 | Temas (tokens) | 1 | 198 hex distintos, 6 variáveis CSS |
| 4 | Responsivo | 3 | 44/48px na lateral; não verificado renderizado |
| 5 | Integridade | 2 | Duas marcas convivendo: azul antigo e petróleo novo |
| **Total** | | **12/20** | **Aceitável: trabalho significativo em sistema** |

## Veredito de integridade: **reprovado, com ressalva**

O produto tem uma ideia clara: um painel discreto, encaixado no Meeds e
pensado para o plantão (o alarme sobrevive à lateral recolhida, foco de
teclado acorda a lateral, alvos de 44px). Só que o **sistema não expressa essa
ideia de forma única**. O "visual novo" (2.74–2.77) trocou a marca para
petróleo `#0b7285`, mas o azul antigo `#1a4fa0`/`#123a7a` continua nos avisos
da lateral, no diálogo de confirmação, em Novidades, no CID-10 e no
**`modules/_template`**, que é copiado para criar módulo novo e espalha o azul
antigo em tudo que nasce dele. A direção aprovada
(`docs/design/direcao-visual-preview.html`, com `--papel`, `--tinta`,
`--carimbo`, `--jaleco`) nunca virou token no código.

## Resumo

- **Nota:** 12/20 (Aceitável)
- **Achados:** P0 0 · P1 3 · P2 4 · P3 3
- **Principais:**
  1. Contraste do texto auxiliar e do anel de foco abaixo do AA.
  2. Sem tokens: cada janela escolhe seus próprios cinzas, sombras e raios.
  3. Marca dividida entre azul antigo e petróleo, e o template perpetua o azul.
- **Próximo passo:** criar os tokens no `:host` da lateral. Todo overlay vive no
  mesmo shadow root, então um lugar só alcança todas as janelas.

## Achados por severidade

### [P1] Texto auxiliar abaixo de 4,5:1
- **Onde:** `core/manager.js:102,105,125,131`, `core/feedback.js:43` e mais 7 usos de `#8a97a4` / `#8a93a0`
- **Categoria:** Acessibilidade · **WCAG:** 1.4.3 (AA)
- **Impacto:** 2,98:1 no branco e 2,68:1 no cinza de hover, em texto de 10,5–12px (rodapé, estado vazio, ficha). Ilegível em notebook com brilho baixo.
- **Recomendação:** token `--ms-texto-3: #5f6a77` (5,51:1 no branco, ≥4,69:1 nos fundos tingidos).
- **Comando:** `/impeccable typeset`

### [P1] Anel de foco fraco e fora da paleta
- **Onde:** `core/dock.js` (`.ms-btn:focus-visible`… `outline: 2px solid #60a5fa`)
- **Categoria:** Acessibilidade · **WCAG:** 1.4.11 (3:1) e 2.4.7
- **Impacto:** quem navega por Tab mal vê onde está (2,54:1).
- **Recomendação:** `--ms-foco: #0b7285` (5,59:1).
- **Comando:** `/impeccable polish`

### [P1] Não há sistema de tokens
- **Onde:** todo `core/` e `modules/`: 198 hex distintos, 36 `rgba`, 32 `box-shadow`, 18 tamanhos de fonte, 15 raios
- **Categoria:** Temas
- **Impacto:** cada janela nova reinventa os valores, e as correções de contraste acima voltam na próxima feature.
- **Recomendação:** variáveis no `:host` de `core/dock.js` e um teste estático que trava regressão.
- **Comando:** `/impeccable extract`

### [P2] Duas marcas na mesma tela
- **Onde:** `core/dock.js:250,312,317-319` (avisos), `core/confirmar.js:31`, `core/novidades.js:110-111`, `core/manager.js:108`, `modules/cid10/index.js:91`, `modules/alarme-fila/index.js:312`, `modules/_template/index.js:32`
- **Categoria:** Integridade
- **Impacto:** o aviso do canto e o diálogo de confirmação parecem de outro produto. O template passa isso para cada módulo novo.
- **Comando:** `/impeccable colorize`

### [P2] Escala tipográfica com meios-pixels
- **Onde:** 9,5 · 10,5 · 11,5 · 12,5 · 13,5 · 14,5px (93 usos)
- **Impacto:** 0,5px não cria hierarquia, só ruído. A hierarquia deve vir de peso e cor.
- **Comando:** `/impeccable typeset`

### [P2] 15 raios de borda
- **Onde:** 2, 3, 4, 5, 6, 7, 8, 9, 10, 12, 14, 16, 20, 99 e 999px
- **Impacto:** cantos quase iguais lado a lado parecem descuido.
- **Comando:** `/impeccable polish`

### [P2] Pacote de 3,2 MB em toda página
- **Onde:** `dist/meeds-suite.user.js`, com REMUME, exames e PDFs embutidos
- **Categoria:** Performance
- **Impacto:** custo de interpretação a cada carregamento do Meeds, pior em iPad. É escolha de arquitetura (funciona offline) e precisa ser medida antes de mexer.
- **Comando:** `/impeccable optimize`

### [P3] Faixa lateral no aviso
- **Onde:** `core/dock.js:250` (`border-left: 4px solid #1a4fa0`, detector `side-tab`)
- **Recomendação:** fundo tingido ou ícone de tom, como o cabeçalho compartilhado já faz.

### [P3] Fonte Inter numa janela só
- **Onde:** `core/manager.js:38` (detector `overused-font`)
- **Impacto:** quem tem Inter instalada vê o painel de ajustes numa fonte e a lateral em outra. Basta usar a mesma pilha do sistema da lateral.

### [P3] Emoji no conteúdo dos painéis
- **Onde:** opções do alarme (`modules/alarme-fila/index.js:1202-1204`, 1609-1662), títulos de aviso ("🔔 Novo paciente"), itens do CID-10
- **Impacto:** a lateral é toda SVG (`core/icones.js`), e os painéis misturam emoji, que muda de desenho entre Windows, Mac e Android.

**Falsos positivos descartados:** `bounce-easing` em `core/dock.js:333` (pulo do contador quando entra paciente: chamar atenção é a função) e em `core/manager.js:89`. Inputs "sem rótulo" estão todos dentro de `<label>`.

## Padrões sistêmicos

- O CSS vive em 20+ arrays de strings, sem um vocabulário comum. A falta de tokens é a raiz de 4 dos 10 achados.
- O "visual novo" foi feito janela por janela. Faltou o passo final de varrer o resto.
- O manual (`docs/manual/telas/*.png`, 27/09) mostra a lateral antiga. `scripts/capturar-telas.sh` existe, mas não foi rodado depois de 2.74.

## O que está bom (manter)

- Um único Shadow DOM com `:host { all: initial }`: o Meeds não vaza para dentro, e o pacote não vaza para fora.
- 14 diálogos com `role="dialog"` e `aria-modal`, `role="alert"`/`status` nos avisos e 75 atributos `aria-`.
- `prefers-reduced-motion` em 9 blocos, nenhuma `transition: all` e nenhum `outline: none`.
- Lateral com alvo de 44px (48px recolhida) e `@media (hover:hover) and (pointer:fine)` para não abrir sozinha no iPad.
- Fonte do sistema na lateral: certo para algo que vive dentro de outro produto.

## Ações recomendadas

1. **[P1] `/impeccable extract`**: tokens no `:host` de `core/dock.js`, com teste que trava regressão.
2. **[P1] `/impeccable typeset`**: `--ms-texto-3` com contraste AA e a escala 11 · 12 · 13 · 14 · 16 · 20 · 24 · 34.
3. **[P2] `/impeccable colorize`**: aposentar o azul antigo (avisos, confirmar, novidades, CID-10, template).
4. **[P2] `/impeccable optimize`**: medir o custo do pacote de 3,2 MB antes de decidir.
5. **[P1/P2] `/impeccable polish`**: anel de foco, escala de raios, Inter e faixa lateral. Depois, refazer as telas do manual.

Plano de execução: `docs/superpowers/plans/2026-12-03-sistema-visual.md`.
