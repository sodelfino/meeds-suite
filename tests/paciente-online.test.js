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

/* ---------- ciclo de consulta ---------- */
const PROF = "prof-1";
const DIA = "2026-12-22";
const TELA = "/bff/api/v1/atendimento?profissionalId=" + PROF + "&statusAtendimentoId=3&statusAtendimentoId=7&skip=1&take=1";
const U_ABERTO = TELA;
const U_AGENDA = "/bff/api/v1/atendimento?agendado=true&profissionalId=" + PROF +
  "&dataInicialAgendada=" + DIA + "T00:00:00&dataFinalAgendada=" + DIA + "T23:59:59&skip=1&take=100&statusAtendimentoId=1&statusAtendimentoId=2";
const uPresenca = (ids) => "/bff/api/v1/presencas/pacientes?" + ids.map((i) => "atendimentoIds=" + i).join("&");

function montar() {
  const m = {
    agora: new Date(2026, 11, 22, 10, 0, 0).getTime(),
    urls: [], timers: new Map(), rota: "/dashboard", logado: true,
    abertos: 0, agenda: {}, online: [], // agenda: id -> check-in ("" = sem)
    falhar: null, // (url) => status | "rede" | objeto
    antesDeResponder: null,
    cartao: { aberto: false, lista: [], vezes: 0, destruido: false, clicouAbrir: null },
  };
  class Relogio extends Date {
    constructor(...a) { if (a.length) super(...a); else super(m.agora); }
    static now() { return m.agora; }
  }
  const raiz = {
    location: { get pathname() { return m.rota; }, set href(v) { m.navegou = v; } },
    MeedsSuite: { registerModule: (def) => (m.def = def) },
    AbortSignal: { timeout: (ms) => { const c = new AbortController(); m.estourar = () => c.abort(); m.limite = ms; return c.signal; } },
    AudioContext: class {
      constructor() { this.state = "suspended"; this.currentTime = 0; this.destination = {}; }
      resume() { return new Promise((ok) => (m.liberarSom = () => { this.state = "running"; ok(); })); }
      createOscillator() { return { frequency: {}, connect() {}, start: () => m.tons++, stop() {} }; }
      createGain() { return { gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect() {} }; }
    },
    MeedsSuiteLog: { debug: (...a) => m.logs.push(a.join(" ")), warn: (...a) => { m.logs.push(a.join(" ")); m.avisos.push(a.join(" ")); } },
  };
  m.logs = [];
  m.avisos = [];
  m.tons = 0;
  let proximo = 1;
  const contexto = vm.createContext({
    window: raiz, Date: Relogio, console,
    document: { querySelector: (s) => (m.menu && s === 'a[href="/inicio"]' ? m.menu : null) },
    setTimeout: (fn, ms) => { m.timers.set(proximo, { fn, ms }); return proximo++; },
    clearTimeout: (id) => m.timers.delete(id),
    fetch: async (pedida, opcoes) => {
      const url = pedida.split("#")[0]; // o fragmento nao vai para o servidor
      m.urls.push(url);
      m.opcoes = opcoes;
      await null;
      if (m.travar && m.travar(url)) await new Promise((ok, erro) => opcoes.signal && opcoes.signal.addEventListener("abort", () => erro(new Error("tempo esgotado"))));
      /* No Safari o fetch do modulo passa pelo hub, que devolve a URL como foi pedida. */
      setImmediate(() => m.def.aoCargaRede({ url: pedida, status: 200 }));
      if (m.antesDeResponder) m.antesDeResponder(url);
      const f = m.falhar && m.falhar(url);
      if (f === "rede") throw new Error("rede");
      if (typeof f === "number") return { ok: false, status: f, json: async () => ({}) };
      const corpo = f || (url.includes("/presencas/")
        ? { serverTime: "2026-12-22T13:00:00Z", presencas: Object.keys(m.agenda).map((id) => ({ atendimentoId: id, expiraEm: m.online.includes(id) ? "2026-12-22T13:00:30Z" : null })) }
        : url.includes("agendado=true")
          ? { totalCount: 1, items: Object.keys(m.agenda).map((id) => ({
              id, gestaoHorario: { horarioInicial: DIA + "T10:30:00" }, especialidade: { descricao: "Clínico Geral" },
              agendamento: { checkinStatus: !!m.agenda[id], checkinAt: m.agenda[id] || null }, cliente: { razaoSocialNome: "FULANO SIGILOSO", cpf: "11122233344" } })) }
          : { totalCount: m.abertos, items: [] });
      return { ok: true, status: 200, json: async () => corpo };
    },
  });
  carregar(contexto, "regras.js");
  raiz.MeedsSuiteCartaoOnline = { criar: (dock, aoAbrir) => {
    const c = m.cartao;
    c.clicouAbrir = aoAbrir;
    return {
      mostrar: (l) => { c.aberto = l.length > 0; c.lista = l; if (l.length) c.vezes++; },
      sumir: () => { c.aberto = false; },
      visivel: () => c.aberto,
      destruir: () => { c.aberto = false; c.destruido = true; },
    };
  } };
  carregar(contexto, "index.js");
  m.def.start({ auth: { estaLogado: () => m.logado }, dock: {} });
  m.tela = (url = TELA) => m.def.aoCargaRede({ url, status: 200 });
  m.rodada = () => m.def._teste.rodada();
  m.sons = () => m.def._teste.sonsTocados();
  /* Descobrir o medico ja dispara a primeira rodada; espera ela acabar. */
  m.entrar = async () => { m.tela(); await m.rodada(); m.urls.length = 0; };
  m.passar = (s) => { m.agora += s * 1000; };
  return m;
}

async function caso(nome, fn) {
  const m = montar();
  try { await fn(m, (o, e, extra) => igual(nome + (extra ? ": " + extra : ""), o, e)); }
  catch (e) { verificar(nome + " (erro: " + e.message + ")", false); }
}
const lista = (m) => (m.cartao.aberto ? m.cartao.lista.map((p) => p.id) : null);

async function testarCiclo() {
  console.log("\nciclo de consulta");
  await caso("sem medico conhecido nao consulta", async (m, eq) => { await m.rodada(); eq(m.urls, []); });
  await caso("Meeds antigo nao ativa", async (m, eq) => { m.tela("/api/v1/Atendimento?ProfissionalId=X"); await m.rodada(); eq(m.urls, []); });
  await caso("tela de login nao consulta e fecha o cartao", async (m, eq) => {
    m.agenda = { a: "" }; m.online = ["a"]; await m.entrar(); m.logado = false; await m.rodada(); eq([m.urls, lista(m)], [[], null]);
  });
  await caso("rodada livre: as 3 consultas, na ordem", async (m, eq) => {
    m.agenda = { a: "", b: "" }; await m.entrar(); await m.rodada();
    eq(m.urls, [U_ABERTO, U_AGENDA, uPresenca(["a", "b"])]);
    eq(m.opcoes.credentials, "include", "credenciais");
  });
  await caso("agenda vazia nao consulta presenca", async (m, eq) => { await m.entrar(); await m.rodada(); eq([m.urls.length, lista(m)], [2, null]); });
  await caso("tela de atendimento: nenhuma consulta", async (m, eq) => {
    m.agenda = { a: "" }; m.online = ["a"]; await m.entrar(); eq(lista(m), ["a"], "antes");
    m.rota = "/atendimento/abc"; await m.rodada(); eq([m.urls, lista(m)], [[], null]);
  });
  await caso("atendimento aberto noutra tela: para na primeira", async (m, eq) => {
    m.agenda = { a: "" }; m.online = ["a"]; await m.entrar(); m.abertos = 1; await m.rodada(); eq([m.urls, lista(m)], [[U_ABERTO], null]);
  });
  for (const [n, f] of [["sem totalCount", {}], ["401", 401], ["erro de rede", "rede"]])
    await caso("duvida sobre atendimento (" + n + ") = silencio", async (m, eq) => {
      m.agenda = { a: "" }; m.online = ["a"]; await m.entrar();
      m.falhar = (u) => (u === U_ABERTO ? f : null); await m.rodada(); eq([m.urls.length, lista(m)], [1, null]);
      m.falhar = null; await m.rodada(); eq([lista(m), m.sons()], [["a"], 0], "volta sem som");
    });
  await caso("entra sem check-in: cartao e um som", async (m, eq) => {
    m.agenda = { a: "" }; await m.entrar(); m.online = ["a"]; await m.rodada(); eq([lista(m), m.sons()], [["a"], 1]);
    await m.rodada(); eq(m.sons(), 1, "nao repete");
  });
  await caso("entra com check-in: cartao sem som", async (m, eq) => {
    m.agenda = { a: "" }; await m.entrar(); m.agenda.a = DIA + "T10:29:00"; m.online = ["a"]; await m.rodada(); eq([lista(m), m.sons()], [["a"], 0]);
  });
  await caso("primeira leitura com alguem online: sem som", async (m, eq) => { m.agenda = { a: "" }; m.online = ["a"]; await m.entrar(); eq([lista(m), m.sons()], [["a"], 0]); });
  await caso("depois do Ok, so volta com outro paciente", async (m, eq) => {
    m.agenda = { a: "", b: "" }; m.online = ["a"]; await m.entrar(); m.cartao.aberto = false; await m.rodada(); eq(lista(m), null);
    m.agenda.a = DIA + "T10:29:00"; await m.rodada(); eq(lista(m), null, "check-in nao reabre");
    m.online = ["a", "b"]; await m.rodada(); eq(lista(m), ["a", "b"], "outro entrou");
  });
  await caso("cartao aberto volta depois do atendimento, sem som", async (m, eq) => {
    m.agenda = { a: "" }; m.online = ["a"]; await m.entrar(); m.abertos = 1; await m.rodada(); m.passar(1200); m.abertos = 0; await m.rodada(); eq([lista(m), m.sons()], [["a"], 0]);
  });
  await caso("Ok antes do atendimento: continua fechado depois", async (m, eq) => {
    m.agenda = { a: "" }; m.online = ["a"]; await m.entrar(); m.cartao.aberto = false; m.abertos = 1; await m.rodada(); m.passar(1200); m.abertos = 0; await m.rodada(); eq(lista(m), null);
  });
  await caso("quem entra durante o atendimento aparece no fim, sem som", async (m, eq) => {
    m.agenda = { a: "", b: "" }; m.online = ["a"]; await m.entrar(); m.cartao.aberto = false; m.abertos = 1; await m.rodada();
    m.online = ["a", "b"]; await m.rodada(); eq(lista(m), null, "durante"); m.abertos = 0; await m.rodada(); eq([lista(m), m.sons()], [["a", "b"], 0]);
  });
  await caso("paciente caiu com o cartao aberto e voltou: reabre sem som", async (m, eq) => {
    m.agenda = { a: "" }; m.online = ["a"]; await m.entrar(); m.online = []; m.passar(30); await m.rodada(); eq(lista(m), null, "caiu");
    m.online = ["a"]; m.passar(30); await m.rodada(); eq([lista(m), m.sons()], [["a"], 0]);
  });
  await caso("presenca falha: mantem 90 s, some aos 150 s, volta sem som", async (m, eq) => {
    m.agenda = { a: "" }; m.online = ["a"]; await m.entrar(); m.falhar = (u) => (u.includes("/presencas/") ? 500 : null);
    m.passar(90); await m.rodada(); eq(lista(m), ["a"], "90 s"); m.passar(60); await m.rodada(); eq(lista(m), null, "150 s");
    m.falhar = null; await m.rodada(); eq([lista(m), m.sons()], [["a"], 0], "voltou");
  });
  await caso("presenca em formato estranho nao vira 'ninguem online'", async (m, eq) => {
    m.agenda = { a: "" }; m.online = ["a"]; await m.entrar(); m.falhar = (u) => (u.includes("/presencas/") ? { ok: 1 } : null); await m.rodada(); eq(lista(m), ["a"]);
  });
  await caso("atendimento abre com a presenca em voo", async (m, eq) => {
    m.agenda = { a: "" }; await m.entrar(); m.online = ["a"]; m.antesDeResponder = (u) => { if (u.includes("/presencas/")) m.rota = "/atendimento/abc"; };
    await m.rodada(); eq([lista(m), m.sons()], [null, 0]);
    m.antesDeResponder = null; m.rota = "/dashboard"; await m.rodada(); eq(lista(m), ["a"], "e aparece no fim");
  });
  await caso("desligar com consulta em voo", async (m, eq) => {
    m.agenda = { a: "" }; await m.entrar(); m.online = ["a"]; m.antesDeResponder = (u) => { if (u.includes("/presencas/")) m.def.stop(); };
    await m.rodada(); eq([m.cartao.aberto, m.cartao.destruido, m.timers.size], [false, true, 0]);
  });
  await caso("duas rodadas juntas: uma sequencia so", async (m, eq) => { m.agenda = { a: "" }; await m.entrar(); await Promise.all([m.rodada(), m.rodada()]); eq(m.urls.length, 3); });
  await caso("abrir atendimento fecha o cartao na hora", async (m, eq) => {
    m.agenda = { a: "" }; m.online = ["a"]; await m.entrar(); m.rota = "/atendimento/abc"; m.tela("/bff/api/v1/atendimento/abc"); eq(lista(m), null);
  });
  await caso("troca de medico na mesma aba recomeca do zero", async (m, eq) => {
    m.agenda = { a: "" }; m.online = ["a"]; await m.entrar(); m.agenda = {}; m.online = [];
    m.tela(TELA.replace(PROF, "prof-2")); eq(lista(m), null, "fecha o do anterior"); await m.rodada();
    eq(m.urls.every((u) => !u.includes(PROF)), true, "nao consulta o anterior");
  });
  await caso("medico muda com consulta em voo: sem laco de pedidos", async (m, eq) => {
    m.agenda = { a: "" }; await m.entrar(); const voo = m.rodada(); m.tela(TELA.replace(PROF, "prof-2")); await voo;
    for (let i = 0; i < 50; i++) await new Promise(setImmediate);
    eq(m.urls.length <= 6, true); eq(m.urls[m.urls.length - 1].includes("presencas"), true, "termina a rodada do novo");
  });
  await caso("agenda de outro profissional na tela nao troca o medico", async (m, eq) => {
    m.agenda = { a: "" }; await m.entrar(); m.tela(U_AGENDA.replace(PROF, "colega")); await m.rodada();
    eq(m.urls.some((u) => u.includes("colega")), false);
  });
  await caso("conexao travada: desiste em 15 s, fecha o cartao velho e segue", async (m, eq) => {
    m.agenda = { a: "" }; m.online = ["a"]; await m.entrar(); m.travar = (u) => u.includes("/presencas/");
    const presa = m.rodada(); for (let i = 0; i < 5; i++) await new Promise(setImmediate);
    m.passar(150); if (m.estourar) m.estourar();
    await Promise.race([presa, new Promise((ok) => setTimeout(ok, 50))]);
    eq([m.limite, lista(m), m.timers.size], [15000, null, 1]);
  });
  await caso("som barrado pelo navegador nao se acumula", async (m, eq) => {
    m.agenda = { a: "", b: "" }; await m.entrar(); m.online = ["a"]; await m.rodada(); eq(m.tons, 0, "ainda barrado");
    m.passar(60); m.liberarSom(); await new Promise(setImmediate); eq(m.tons, 0, "liberado tarde: nao toca atrasado");
    m.online = ["a", "b"]; await m.rodada(); eq(m.tons, 2, "o proximo toca uma vez");
  });
  await caso("som liberado na hora toca", async (m, eq) => {
    m.agenda = { a: "" }; await m.entrar(); m.online = ["a"]; await m.rodada(); m.liberarSom(); await new Promise(setImmediate); eq(m.tons, 2);
  });
  await caso("falha rapida de rede nao cala a proxima chegada", async (m, eq) => {
    m.agenda = { a: "" }; await m.entrar(); m.falhar = (u) => (u === U_ABERTO ? "rede" : null); await m.rodada();
    m.falhar = null; m.online = ["a"]; await m.rodada(); eq([lista(m), m.sons()], [["a"], 1]);
  });
  await caso("falha no meio de um atendimento nao libera o som", async (m, eq) => {
    m.agenda = { a: "" }; await m.entrar(); m.abertos = 1; await m.rodada(); m.falhar = (u) => (u === U_ABERTO ? "rede" : null); await m.rodada();
    m.falhar = null; m.abertos = 0; m.online = ["a"]; await m.rodada(); eq([lista(m), m.sons()], [["a"], 0]);
  });
  await caso("desligar esquece o medico", async (m, eq) => {
    m.agenda = { a: "" }; await m.entrar(); m.def.stop(); m.def.start({ auth: { estaLogado: () => true }, dock: {} }); await m.rodada(); eq(m.urls, []);
    m.tela(); await m.rodada(); eq(m.urls.length, 3, "volta quando a tela informa de novo");
  });
  await caso("sair do Meeds esquece o medico", async (m, eq) => {
    m.agenda = { a: "" }; await m.entrar(); m.logado = false; await m.rodada(); m.logado = true; await m.rodada(); eq(m.urls, []);
    m.tela(); await m.rodada(); eq(m.urls.length, 3, "volta no proximo login");
  });
  await caso("falha aparece no console sem ligar o modo detalhado", async (m, eq) => {
    m.agenda = { a: "" }; await m.entrar(); m.falhar = (u) => (u.includes("/presencas/") ? { ok: 1 } : null); await m.rodada(); eq(m.avisos.length, 1);
    m.falhar = () => 500; await m.rodada(); eq(m.avisos.length, 2);
  });
  await caso("consulta de novo a cada 30 s", async (m, eq) => {
    await m.entrar(); eq([...m.timers.values()].map((t) => t.ms), [30000]);
    const [id, t] = [...m.timers][0]; m.timers.delete(id); await t.fn(); eq([m.urls.length, m.timers.size], [2, 1]);
  });
  await caso("Abrir consultas usa o menu do Meeds", async (m, eq) => {
    let cliques = 0; m.menu = { click: () => cliques++ }; m.cartao.clicouAbrir(); eq([cliques, m.navegou || null], [1, null]);
    m.menu = null; m.cartao.clicouAbrir(); eq(m.navegou, "/inicio", "sem o menu, navega");
  });
  await caso("nome e CPF nao chegam ao cartao nem ao log", async (m, eq) => {
    m.agenda = { a: "" }; m.online = ["a"]; await m.entrar(); m.falhar = () => 500; await m.rodada();
    eq(/FULANO|11122233344/.test(JSON.stringify(m.cartao.lista) + m.logs.join()), false);
  });
}

(async function () {
  testarRegras();
  await testarCiclo();
  console.log("\n" + (falhas ? falhas + " falha(s)" : "paciente-online: tudo ok"));
  process.exit(falhas ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
