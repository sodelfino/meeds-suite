# Aviso de paciente online — Plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** mostrar ao médico, em qualquer tela e fora de atendimento, quais pacientes agendados de hoje estão online, com ou sem check-in.

**Architecture:** o módulo `sala-espera` é reescrito em três arquivos: regras puras (`regras.js`), cartão (`cartao.js`) e ciclo de consulta (`index.js`). A cada 30 s o ciclo pergunta se há atendimento aberto, lê a agenda do dia e a presença, passa pelas regras e atualiza o cartão no lugar.

**Tech Stack:** userscript em JS puro, sem dependências; testes em Node (`node tests/x.test.js`, sem framework).

**Spec:** `docs/superpowers/specs/2026-12-22-paciente-online-design.md`

## Global Constraints

- Trabalhar em `~/Projetos/meeds-suite-paciente-online`, branch `feat/paciente-online`. Rodar `npm ci` antes da Task 1.
- Só GET, `credentials: "include"`, caminho relativo `/bff/api/v1/…`, nunca sem `profissionalId`.
- Nenhum nome, CPF ou resposta crua em variável de módulo, log, disco ou tela. `normalizar` copia só os campos da Task 1.
- Intervalo 30 s; tolerância de queda 5 min; leitura velha 2 min; máximo de 4 linhas.
- CSS só por `dock.adicionarEstilo`, com tokens `--ms-*`; `tests/design-sistema.test.js` não pode subir o limite de 171 cores.
- Textos exatamente como na spec, em português.
- Versão do pacote 2.83.0; módulo 2.0.0. `dist/` vai junto no commit.
- Push, PR, merge e tag só com autorização de Marcelo.

## Review Focus

1. **Duas abas do Meeds abertas:** cada aba tem seu cartão; nenhuma pode quebrar a outra. Não há estado em disco. Task 3 testa que o módulo não usa `storage`.
2. **Resposta lenta que chega depois de o atendimento começar:** não pode abrir cartão em cima da consulta. Task 3.
3. **Módulo desligado no painel com consulta em voo:** a resposta não pode reabrir o cartão. Task 3.
4. **Sessão expirada (401) ou resposta fora do formato:** silêncio, sem erro na tela. Task 3.
5. **Item sem especialidade, sem horário ou com `agendamento: null`:** a linha aparece com o que houver, sem "undefined". Task 1.

---

### Task 1: Regras puras

**Files:**
- Create: `modules/sala-espera/regras.js`
- Create: `tests/paciente-online.test.js`

**Interfaces — Produces** (`raiz.MeedsSuiteOnlineRegras`):
- `normalizar(item) → {id: string, hora: string, especialidade: string, checkin: string}`. `hora` e `checkin` no formato `"10h30"`, `""` quando não há. `checkin` só quando `agendamento.checkinStatus === true`; sem `checkinAt`, vale `"—"`.
- `idsOnline(json) → string[]`: `atendimentoId` com `Date.parse(expiraEm) > Date.parse(serverTime)`. Lança `Error` se `presencas` não for lista ou `serverTime` for inválido.
- `avaliar(anterior: Map|null, itens, ids: string[], agoraMs) → {estado: Map<id,{online,vistoEm,ordem}>, online: item[], novos: item[]}`. `anterior === null` é a primeira leitura. Não altera `anterior`.
- `tocaSom(novos, primeira: boolean) → boolean`.

- [ ] **Step 1: Escrever os testes que falham**

Carregar o arquivo com `vm`, como em `tests/sala-espera.test.js`. Casos e valores:

```js
const T0 = Date.parse("2026-12-22T13:00:00Z"), MIN = 60000;
const it = (id, checkin = "") => ({ id, hora: "10h30", especialidade: "Clínico Geral", checkin });

// normalizar
igual(R.normalizar({ id: "a", gestaoHorario: { horarioInicial: "2026-12-22T10:30:00" }, especialidade: { descricao: "Clínico Geral" },
  agendamento: { checkinStatus: true, checkinAt: "2026-12-22T10:29:15.927863" }, cliente: { razaoSocialNome: "FULANO" } }),
  { id: "a", hora: "10h30", especialidade: "Clínico Geral", checkin: "10h29" }); // sem nome
igual(R.normalizar({ id: "a", agendamento: null }), { id: "a", hora: "", especialidade: "", checkin: "" });
igual(R.normalizar({ id: "a", agendamento: { checkinStatus: false, checkinAt: "2026-12-22T10:29:00" } }).checkin, "");
igual(R.normalizar({ id: "a", agendamento: { checkinStatus: true } }).checkin, "—");

// idsOnline
const st = "2026-12-22T13:28:48.278850257Z";
igual(R.idsOnline({ serverTime: st, presencas: [{ atendimentoId: "a", expiraEm: null }, { atendimentoId: "b", expiraEm: "2026-12-22T13:29:10Z" }, { atendimentoId: "c", expiraEm: "2026-12-22T13:28:00Z" }] }), ["b"]);
lanca(() => R.idsOnline({})); lanca(() => R.idsOnline({ serverTime: st }));

// avaliar
let r = R.avaliar(null, [it("a"), it("b")], ["a"], T0);
igual(r.novos.map(x => x.id), ["a"]);                                  // primeira leitura mostra quem já está
r = R.avaliar(r.estado, [it("a"), it("b")], ["a"], T0 + MIN);
igual(r.novos, []);                                                    // continuou online
let s = R.avaliar(r.estado, [it("a")], [], T0 + 2 * MIN);              // caiu (visto em T0+1)
igual(R.avaliar(s.estado, [it("a")], ["a"], T0 + 5 * MIN).novos, []);  // voltou em 4 min
igual(R.avaliar(s.estado, [it("a")], ["a"], T0 + 7 * MIN).novos.map(x => x.id), ["a"]); // 6 min depois
// pausa longa em atendimento: quem já estava online não vira novidade
igual(R.avaliar(r.estado, [it("a")], ["a"], T0 + 40 * MIN).novos, []);
// presença de quem não está na agenda pendente é ignorada
igual(R.avaliar(null, [it("a")], ["zzz"], T0).online, []);
// ordem: check-in por horário; depois quem entrou antes
r = R.avaliar(null, [it("a")], ["a"], T0);
r = R.avaliar(r.estado, [it("d"), it("a"), it("b", "10h29"), it("c", "10h05")], ["a", "b", "c", "d"], T0 + MIN);
igual(r.online.map(x => x.id), ["c", "b", "a", "d"]);

// tocaSom
igual(R.tocaSom([it("a")], false), true);
igual(R.tocaSom([it("a", "10h29")], false), false);
igual(R.tocaSom([it("a", "10h29"), it("b")], false), true);
igual(R.tocaSom([it("a")], true), false);
igual(R.tocaSom([], false), false);
```

- [ ] **Step 2:** `node tests/paciente-online.test.js` → falha: `regras.js` não existe.
- [ ] **Step 3: Implementar as quatro funções.** Hora por regex `/T(\d{2}):(\d{2})/`. Em `avaliar`, novo = online agora e (sem registro anterior, ou registro offline com `agoraMs - vistoEm > 5 min`). `vistoEm` só avança enquanto online; quem sai da agenda perde o registro.
- [ ] **Step 4:** `node tests/paciente-online.test.js` → tudo passa.
- [ ] **Step 5: Commit** — `feat(paciente-online): regras de chegada, ordem e som`

---

### Task 2: Cartão

**Files:**
- Create: `modules/sala-espera/cartao.js`
- Create: `tests/paciente-online.browser.test.js` (Playwright, no modelo de `tests/exames-rolagem.browser.test.js`)
- Modify: `package.json` (script `teste:online-ui`)

**Interfaces**
- Consumes: item de `normalizar` (Task 1); `dock.criarAviso`, `dock.adicionarEstilo`.
- Produces: `raiz.MeedsSuiteCartaoOnline.criar(dock, aoAbrir) → {mostrar(online: item[]), sumir(), visivel(): boolean, destruir()}`. `mostrar([])` equivale a `sumir()`. `destruir()` fecha na hora e remove o `<style>` devolvido por `adicionarEstilo`.

- [ ] **Step 1: Escrever o teste que falha.** Página vazia com `core/icones.js`, `core/dock.js` e `cartao.js`. Conferir:
  - 1 item → título "Paciente online", linha "10h30 · Clínico Geral", "Ainda sem check-in"; 2 → "2 pacientes online".
  - `checkin: "10h29"` → "Check-in às 10h29"; `checkin: "—"` → "Check-in feito".
  - item sem hora e sem especialidade → "Consulta de hoje"; nenhum texto contém "undefined".
  - 5 itens → 4 linhas e "e mais 1".
  - segunda chamada de `mostrar` com o mesmo id → o elemento do cartão e o `<li>` são os **mesmos nós**; muda só o texto.
  - "Ok" e X → `visivel() === false` na mesma volta; "Abrir consultas" → `aoAbrir` chamado uma vez.
  - `mostrar([])` → sem cartão após 300 ms; `sumir()` seguido de `mostrar` na mesma volta → exatamente 1 cartão após 300 ms.
  - largura 300 px em 1280 px; sem rolagem lateral em 375 px; com `reducedMotion: "reduce"`, `getAnimations({subtree:true})` do cartão vazio.
- [ ] **Step 2:** `node tests/paciente-online.browser.test.js` → falha.
- [ ] **Step 3: Implementar.** Portar o componente do protótipo aprovado (`docs/design/paciente-online-prototipo.html`, do comentário "O COMPONENTE" até "só o painel do protótipo"), mais as três diferenças dos testes: "—", item sem dados e `destruir()`.
- [ ] **Step 4:** o teste de navegador e `node tests/design-sistema.test.js` passam (até 171 cores).
- [ ] **Step 5: Commit** — `feat(paciente-online): cartão com lista que atualiza no lugar`

---

### Task 3: Ciclo de consulta e módulo

**Files:**
- Rewrite: `modules/sala-espera/index.js`
- Delete: `modules/sala-espera/diagnostico.js`, `tests/sala-espera.test.js`
- Modify: `tests/paciente-online.test.js`; `package.json` (`verificar` e `teste-sala-espera` passam a usar `tests/paciente-online.test.js`)

**Interfaces**
- Consumes: `MeedsSuiteOnlineRegras`, `MeedsSuiteCartaoOnline`; `deps.auth.estaLogado`, `deps.dock`.
- Produces: módulo `sala-espera`, `versao: "2.0.0"`, sem `temBotao`. `assinaturasRede: [{ regex: /\/bff\/api\/v1\/atendimento(?:[/?]|$)/i, metodos: ["GET"] }]`. `_teste: { rodada(): Promise, sonsTocados(): number }`.

- [ ] **Step 1: Escrever os testes que falham**, com `fetch`, relógio, `location` e cartão dublês. Cada um chama `aoCargaRede` com uma URL da tela e depois `_teste.rodada()`:

| Teste | Esperado |
|---|---|
| Sem `profissionalId` conhecido | nenhum `fetch` |
| `aoCargaRede` com `/api/v1/Atendimento?ProfissionalId=X` (Meeds antigo) | nenhum `fetch` |
| Rodada livre | exatamente as 3 URLs da spec, nesta ordem, com a data local de hoje |
| Agenda vazia | não consulta presença; cartão some |
| Rota `/atendimento/abc` | nenhum `fetch`; cartão some |
| `totalCount: 1` em 3/7 | para na primeira URL; cartão some |
| `totalCount` ausente, 401 ou erro de rede na primeira URL | cartão some; nada na tela |
| Entra sem check-in, depois da primeira leitura | cartão com 1; 1 som |
| Entra com check-in | cartão com 1; 0 som |
| Primeira leitura com 1 online | cartão com 1; 0 som |
| Fechado no "Ok", mesmo paciente online | cartão continua fechado |
| Fechado no "Ok", outro entra | cartão com 2 |
| Cartão aberto, atendimento começa e termina | volta, 0 som novo |
| Fechado no "Ok", atendimento começa e termina, ninguém novo | continua fechado |
| Outro entra durante o atendimento e ainda está online no fim | cartão com 2; 0 som |
| Presença falha por 90 s; por 150 s | mantém; some, e volta sem som na próxima leitura boa |
| Rota vira `/atendimento/abc` com a presença em voo | não abre cartão |
| `stop()` com consulta em voo | não abre cartão; nenhum timer pendente |
| Duas `rodada()` ao mesmo tempo | só uma sequência de `fetch` |
| `deps.storage` ausente | tudo acima funciona |
| `aoCargaRede` com a rota já em `/atendimento/abc` | cartão some na hora, sem esperar 30 s |

- [ ] **Step 2:** `node tests/paciente-online.test.js` → os novos falham.
- [ ] **Step 3: Implementar.**
  - `profissionalId`: regex `/[?&]profissionalId=([^&]+)/i`, só em URL com `/bff/api/v1/atendimento?`. Ao descobrir, roda a primeira rodada.
  - Estado do módulo: `estado` (Map ou null), `reabrir` (bool), `ultimaBoaEm`. Ao suspender por atendimento ou leitura velha: `reabrir = reabrir || cartao.visivel()`. `reabrir` volta a falso quando o cartão é mostrado.
  - Depois de cada `await`, conferir de novo a rota e um número de geração que `stop()` incrementa.
  - Mostrar quando `novos.length || reabrir || cartao.visivel()`. Som quando `tocaSom(...)` e a rodada anterior não estava suspensa.
  - `setTimeout` encadeado de 30 s; `stop()` limpa timer, cartão e estado.
  - Som: um tom de 660 Hz e um de 880 Hz, 0,12 s cada, ganho 0,15, com `AudioContext` próprio criado no primeiro uso; falha de áudio é silenciosa.
  - `aoAbrir`: `document.querySelector('a[href="/inicio"]')` → `.click()`; sem ele, `raiz.location.href = "/inicio"`.
- [ ] **Step 4:** `node tests/paciente-online.test.js` → tudo passa. `grep -rn "razaoSocialNome\|cpf" modules/sala-espera` → vazio.
- [ ] **Step 5: Commit** — `feat(paciente-online): consulta a presença fora de atendimento`

---

### Task 4: Entrar no pacote

**Files:**
- Modify: `manifest.json`, `package.json`, `dados/changelog.json`, `README.md` (nota "Em desenvolvimento"), `docs/DIAGNOSTICO-SALA-ESPERA.md` (respostas no topo), `docs/MIGRACAO-V2.md` (linhas de `sala-espera`), `dist/`

- [ ] **Step 1: Manifesto.** Tirar o bloco de `_modulosEmStandby` e pôr em `modulos`, depois de `alarme-fila`:

```json
{
  "id": "sala-espera",
  "nome": "Paciente online",
  "resumo": "Mostra quem já está na sala online.",
  "descricao": "Mostra, em qualquer tela, quais pacientes agendados de hoje já estão na sala online, com ou sem check-in. Não aparece durante um atendimento.",
  "versao": "2.0.0",
  "arquivo": "modules/sala-espera/index.js",
  "assets": ["modules/sala-espera/regras.js", "modules/sala-espera/cartao.js"],
  "semBotao": true,
  "apresentacao": { "formaBotao": "nenhum", "cabecalho": "Paciente online" }
}
```

Versão 2.83.0 em `manifest.json` e `package.json`.

- [ ] **Step 2: Changelog**, bloco no topo, data do dia da publicação:

```json
{ "versao": "2.83.0", "data": "2026-12-22", "novidades": ["Paciente online: um cartão no canto mostra quais pacientes agendados de hoje já estão na sala online, com ou sem check-in, em qualquer tela do Meeds. Quando alguém entra sem check-in, toca um som curto. Durante um atendimento, nada aparece."] }
```

- [ ] **Step 3: Documentos.** No diagnóstico, registrar com a data de 22/12/2026: o item continua em `statusAtendimentoId=2` depois do check-in, e a chegada é `agendamento.checkinStatus` + `checkinAt`. No README, trocar a nota pela descrição da função.
- [ ] **Step 4:** `npm run build && npm run verificar && npm run teste:online-ui` → tudo passa.
- [ ] **Step 5: Commit** com `dist/` — `feat: 2.83.0 — aviso de paciente online`

---

### Task 5: Validar em sessão real (com Marcelo)

- [ ] **Step 1:** Marcelo instala `dist/meeds-suite.user.js` desta branch no Tampermonkey dele e entra no Meeds como médico, com uma consulta de teste no dia. A senha é digitada por ele.
- [ ] **Step 2: Conferir e anotar no PR:**
  - Dashboard aberto, paciente entra sem check-in → cartão em até 30 s, com som.
  - Paciente faz check-in → a linha muda; só o Meeds notifica.
  - Paciente fecha a página → anotar em quantos segundos a linha some.
  - Paciente volta em menos de 5 min → sem som.
  - Médico inicia um atendimento → cartão some; outro paciente entra → nada; médico finaliza → cartão volta em até 30 s.
  - "Abrir consultas" → abre a tela sem recarregar a página.
  - Aba Rede: três GET a cada 30 s, todos 200.
- [ ] **Step 3:** Se `expiraEm` vier em outro formato, corrigir `idsOnline` com um caso de teste do formato visto.
- [ ] **Step 4:** Pedir autorização a Marcelo para push, PR, merge e tag `v2.83.0` (ver `docs/RELEASE.md`).
