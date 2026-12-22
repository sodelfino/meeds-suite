#!/usr/bin/env node
/**
 * tests/paciente-online.test.js — aviso de paciente online (modulo sala-espera)
 *
 * Roda em Node, sem navegador. O cartao tem teste proprio, no navegador:
 * tests/paciente-online.browser.test.js.
 *
 * Uso:  node tests/paciente-online.test.js
 */
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const PASTA = path.join(__dirname, "../modules/sala-espera");
let falhas = 0;
function verificar(nome, condicao, obs) {
  if (!condicao) falhas++;
  console.log((condicao ? "  ok     " : "  FALHOU ") + nome + (condicao || obs === undefined ? "" : "  → " + JSON.stringify(obs)));
}
// JSON: os objetos vem de outro contexto do vm, e deepStrictEqual os recusaria
function igual(nome, obtido, esperado) {
  verificar(nome, JSON.stringify(obtido) === JSON.stringify(esperado), obtido);
}
function lanca(nome, fn) {
  let lancou = false;
  try { fn(); } catch (e) { lancou = true; }
  verificar(nome, lancou);
}
function carregar(contexto, arquivo) {
  vm.runInContext(fs.readFileSync(path.join(PASTA, arquivo), "utf8"), contexto, { filename: arquivo });
}

/* ---------- regras puras ---------- */
function testarRegras() {
  const raiz = {};
  carregar(vm.createContext({ window: raiz }), "regras.js");
  const R = raiz.MeedsSuiteOnlineRegras;
  const T0 = Date.parse("2026-12-22T13:00:00Z"), MIN = 60000;
  const it = (id, checkin = "") => ({ id, hora: "10h30", especialidade: "Clínico Geral", checkin });
  const ids = (l) => l.map((x) => x.id);

  console.log("\nnormalizar");
  igual("copia so horario, especialidade e check-in", R.normalizar({
    id: "a", gestaoHorario: { horarioInicial: "2026-12-22T10:30:00" }, especialidade: { descricao: "Clínico Geral" },
    agendamento: { checkinStatus: true, checkinAt: "2026-12-22T10:29:15.927863" }, cliente: { razaoSocialNome: "FULANO" },
  }), { id: "a", hora: "10h30", especialidade: "Clínico Geral", checkin: "10h29" });
  igual("agendamento null nao quebra", R.normalizar({ id: "a", agendamento: null }), { id: "a", hora: "", especialidade: "", checkin: "" });
  igual("checkinStatus false manda sobre checkinAt", R.normalizar({ id: "a", agendamento: { checkinStatus: false, checkinAt: "2026-12-22T10:29:00" } }).checkin, "");
  igual("check-in sem horario", R.normalizar({ id: "a", agendamento: { checkinStatus: true } }).checkin, "—");

  console.log("\nidsOnline");
  const st = "2026-12-22T13:28:48.278850257Z";
  igual("so quem expira depois da hora do servidor", R.idsOnline({ serverTime: st, presencas: [
    { atendimentoId: "a", expiraEm: null },
    { atendimentoId: "b", expiraEm: "2026-12-22T13:29:10Z" },
    { atendimentoId: "c", expiraEm: "2026-12-22T13:28:00Z" },
  ] }), ["b"]);
  lanca("resposta vazia lanca", () => R.idsOnline({}));
  lanca("sem lista de presencas lanca", () => R.idsOnline({ serverTime: st }));
  lanca("sem hora do servidor lanca", () => R.idsOnline({ presencas: [] }));

  console.log("\navaliar");
  const a1 = R.avaliar(null, [it("a"), it("b")], ["a"], T0);
  igual("primeira leitura: quem ja esta online e novo", ids(a1.novos), ["a"]);
  const a2 = R.avaliar(a1.estado, [it("a"), it("b")], ["a"], T0 + MIN);
  igual("continuou online: nada novo", ids(a2.novos), []);
  const caiu = R.avaliar(a2.estado, [it("a")], [], T0 + 2 * MIN);
  igual("caiu: ninguem online", ids(caiu.online), []);
  igual("voltou 4 min depois: nao e chegada", ids(R.avaliar(caiu.estado, [it("a")], ["a"], T0 + 5 * MIN).novos), []);
  igual("mas aparece na lista", ids(R.avaliar(caiu.estado, [it("a")], ["a"], T0 + 5 * MIN).online), ["a"]);
  igual("voltou 6 min depois: e chegada", ids(R.avaliar(caiu.estado, [it("a")], ["a"], T0 + 7 * MIN).novos), ["a"]);
  igual("40 min sem leitura e seguia online: nada novo", ids(R.avaliar(a2.estado, [it("a")], ["a"], T0 + 40 * MIN).novos), []);
  igual("presenca fora da agenda pendente e ignorada", ids(R.avaliar(null, [it("a")], ["zzz"], T0).online), []);
  const o1 = R.avaliar(null, [it("a")], ["a"], T0);
  const o2 = R.avaliar(o1.estado, [it("d"), it("a"), it("b", "10h29"), it("c", "10h05")], ["a", "b", "c", "d"], T0 + MIN);
  igual("ordem: check-in por horario, depois quem entrou antes", ids(o2.online), ["c", "b", "a", "d"]);
  igual("nao altera o estado anterior", o1.estado.size, 1);

  console.log("\ntocaSom");
  igual("sem check-in toca", R.tocaSom([it("a")], false), true);
  igual("com check-in nao toca", R.tocaSom([it("a", "10h29")], false), false);
  igual("um de cada toca", R.tocaSom([it("a", "10h29"), it("b")], false), true);
  igual("primeira leitura nao toca", R.tocaSom([it("a")], true), false);
  igual("ninguem novo nao toca", R.tocaSom([], false), false);
}

(async function () {
  testarRegras();
  console.log("\n" + (falhas ? falhas + " falha(s)" : "paciente-online: tudo ok"));
  process.exit(falhas ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
