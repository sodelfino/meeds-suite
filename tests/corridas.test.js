/* ------------------------------------------------------------------
 * tests/corridas.test.js — duas abas do Meeds gravando ao mesmo tempo
 * ------------------------------------------------------------------
 * As abas dividem o mesmo armazenamento. Tudo que faz "ler, alterar,
 * gravar" tem que sobreviver a outra aba no meio. Aqui: a logica, nos
 * dois armazenamentos (GM e IndexedDB de mentira). A prova com IndexedDB
 * de verdade esta em tests/corridas.browser.test.js.
 *
 * LIMITE CONHECIDO: o GM nao tem transacao. Duas gravacoes dentro da
 * janela de propagacao entre abas ainda se sobrepoem; o teste 5 cobre o
 * GM ja propagado.
 * ------------------------------------------------------------------ */
const fs = require("fs");
const path = require("path");
const vm = require("vm");

let falhas = 0;
function ok(nome, cond, obs) {
  console.log((cond ? "  ok   " : "  FALHA ") + nome + (obs !== undefined ? "  (" + obs + ")" : ""));
  if (!cond) falhas++;
}

const RAIZ = path.join(__dirname, "..");
const copia = (v) => (v === undefined ? v : JSON.parse(JSON.stringify(v)));
const pausa = () => new Promise((r) => setTimeout(r, 30));
const nomes = (lista) => lista.map((x) => x.nome || x.titulo).sort().join(",");

function fakeIndexedDB(disco) {
  const pedido = (valor) => {
    const req = {};
    setImmediate(() => { req.result = valor(); if (req.onsuccess) req.onsuccess(); });
    return req;
  };
  const deposito = {
    get: (k) => pedido(() => copia(disco.get(k))),
    put: (v, k) => { disco.set(k, copia(v)); },
    delete: (k) => { disco.delete(k); },
    openCursor: () => {
      const req = {};
      const chaves = [...disco.keys()];
      let i = 0;
      setImmediate(function passo() {
        const k = chaves[i++];
        req.result = k === undefined ? null : { key: k, value: copia(disco.get(k)), continue: () => setImmediate(passo) };
        req.onsuccess();
      });
      return req;
    },
  };
  const db = { objectStoreNames: { contains: () => true }, transaction: () => ({ objectStore: () => deposito }) };
  return { open: () => pedido(() => db) };
}

/* Uma aba. `disco` = iPad (IndexedDB); `gm` = Tampermonkey. */
function abrirAba(mundo) {
  const ls = mundo.ls || (mundo.ls = new Map());
  const ouvintes = {};
  const ctx = {
    setTimeout, setImmediate, clearTimeout, Promise,
    console: { log() {}, warn() {}, debug() {} },
    document: {
      visibilityState: "visible",
      addEventListener: (ev, fn) => { ouvintes[ev] = fn; },
      createElement: () => ({}),
    },
    localStorage: {
      getItem: (k) => (ls.has(k) ? ls.get(k) : null),
      setItem: (k, v) => ls.set(k, String(v)),
      removeItem: (k) => ls.delete(k),
      get length() { return ls.size; },
      key: (i) => [...ls.keys()][i],
    },
    voltarParaAba: () => ouvintes.visibilitychange && ouvintes.visibilitychange(),
  };
  if (mundo.disco) ctx.indexedDB = fakeIndexedDB(mundo.disco);
  if (mundo.gm) {
    ctx.GM_getValue = (k, d) => (mundo.gm.has(k) ? copia(mundo.gm.get(k)) : d);
    ctx.GM_setValue = (k, v) => mundo.gm.set(k, copia(v));
    ctx.GM_deleteValue = (k) => mundo.gm.delete(k);
  }
  ctx.window = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  ["storage", "cadastro", "historico", "modelos"].forEach((f) =>
    vm.runInContext(fs.readFileSync(path.join(RAIZ, "core", f + ".js"), "utf8"), ctx));
  return ctx;
}

async function duasAbas(mundo) {
  const a = abrirAba(mundo);
  const b = abrirAba(mundo);
  await Promise.all([a.MeedsSuiteStorage.carregar(), b.MeedsSuiteStorage.carregar()]);
  return [a, b];
}

async function reaberta(mundo) {
  await pausa();
  const c = abrirAba(mundo);
  await c.MeedsSuiteStorage.carregar();
  return c;
}

/* <select> minimo: innerHTML limpa, appendChild empilha. */
function selectFalso() {
  const ouvintes = {};
  return {
    value: "", opcoes: [],
    set innerHTML(v) { this.opcoes = []; this.value = ""; },
    appendChild(o) { this.opcoes.push(o); },
    addEventListener(ev, fn) { ouvintes[ev] = fn; },
    escolher(nome) { this.value = this.opcoes.find((o) => o.textContent === nome).value; ouvintes.change(); },
    texto() { const o = this.opcoes.find((x) => x.value === this.value); return o ? o.textContent : ""; },
  };
}

(async () => {
  for (const tipo of ["iPad", "Tampermonkey"]) {
    const novo = () => (tipo === "iPad" ? { disco: new Map() } : { gm: new Map() });

    /* 1. duas gravacoes em abas diferentes: as duas ficam */
    {
      const mundo = novo();
      const [a, b] = await duasAbas(mundo);
      [[a, "A"], [b, "B"]].forEach(([aba, x]) => {
        aba.MeedsSuiteCadastro.adicionar({ nome: "Medico " + x });
        aba.MeedsSuiteCadastro.adicionarEstabelecimento({ nome: "Unidade " + x });
        aba.MeedsSuiteHistorico.registrar("apac", { titulo: "Doc " + x });
        aba.MeedsSuiteModelos.salvar("apac", "Modelo " + x, { c: "1" });
        aba.MeedsSuiteStorage.storageDoNucleo().atualizar("modulos", {}, (m) => { m[x] = false; return m; });
      });
      const c = await reaberta(mundo);
      ok(tipo + ": os dois medicos ficam", nomes(c.MeedsSuiteCadastro.listar()) === "Medico A,Medico B");
      ok(tipo + ": as duas unidades ficam", nomes(c.MeedsSuiteCadastro.listarEstabelecimentos()) === "Unidade A,Unidade B");
      ok(tipo + ": os dois documentos ficam", nomes(c.MeedsSuiteHistorico.listar("apac")) === "Doc A,Doc B");
      ok(tipo + ": os dois modelos ficam", nomes(c.MeedsSuiteModelos.listar("apac")) === "Modelo A,Modelo B");
      ok(tipo + ": as duas preferencias ficam",
         Object.keys(c.MeedsSuiteStorage.storageDoNucleo().ler("modulos", {})).sort().join() === "A,B");
    }

    /* 2. mesma acao nas duas abas: so uma tem efeito */
    {
      const mundo = novo();
      const c0 = await reaberta(mundo);
      ["Ana", "Bruno", "Carla"].forEach((n) => {
        c0.MeedsSuiteCadastro.adicionar({ nome: n });
        c0.MeedsSuiteCadastro.adicionarEstabelecimento({ nome: "UPA " + n });
      });
      await pausa();
      const [a, b] = await duasAbas(mundo);
      [a, b].forEach((aba) => {
        aba.MeedsSuiteCadastro.remover("Ana");
        aba.MeedsSuiteCadastro.removerEstabelecimento("UPA Ana");
        aba.MeedsSuiteCadastro.adicionar({ nome: "Diego" });
      });
      const c = await reaberta(mundo);
      ok(tipo + ": remover 2 vezes tira so um medico; cadastrar 2 vezes cria so um",
         nomes(c.MeedsSuiteCadastro.listar()) === "Bruno,Carla,Diego", nomes(c.MeedsSuiteCadastro.listar()));
      ok(tipo + ": remover a unidade 2 vezes tira so uma",
         nomes(c.MeedsSuiteCadastro.listarEstabelecimentos()) === "UPA Bruno,UPA Carla");
      ok(tipo + ": remover quem ja saiu devolve false", c.MeedsSuiteCadastro.remover("Ana") === false);
    }

    /* 3. ajustes: cada aba grava so o que mudou */
    {
      const mundo = novo();
      const [a, b] = await duasAbas(mundo);
      const padrao = { intensidade: "completo", volume: 80 };
      const sa = a.MeedsSuiteStorage.criarStorage("alarme-fila");
      const sb = b.MeedsSuiteStorage.criarStorage("alarme-fila");
      const ca = sa.lerConfig(padrao);
      const cb = sb.lerConfig(padrao);
      ca.intensidade = "discreto"; sa.gravarConfig(ca);
      await pausa();
      cb.volume = 30; sb.gravarConfig(cb);
      await pausa();
      cb.volume = 40; sb.gravarConfig(cb);
      const c = await reaberta(mundo);
      const final = c.MeedsSuiteStorage.criarStorage("alarme-fila").lerConfig(padrao);
      ok(tipo + ": volume de uma aba nao desfaz a intensidade da outra",
         final.intensidade === "discreto" && final.volume === 40, JSON.stringify(final));
    }

    /* 4. escolha do medico: vale o nome na tela, nao a posicao */
    {
      const mundo = novo();
      const [a, b] = await duasAbas(mundo);
      ["Ana", "Bruno", "Carla"].forEach((n) => a.MeedsSuiteCadastro.adicionar({ nome: n }));
      await pausa();
      b.voltarParaAba();
      await pausa();
      const sel = selectFalso();
      let ficha = null;
      const seletor = b.MeedsSuiteCadastro.montarSelect(sel, { aoEscolher: (f) => { ficha = f; } });
      a.MeedsSuiteCadastro.remover("Ana");
      await pausa();
      b.voltarParaAba();
      await pausa();
      sel.escolher("Bruno");
      ok(tipo + ": clicar em Bruno traz Bruno", ficha && ficha.nome === "Bruno", ficha && ficha.nome);
      ok(tipo + ": escolhido() tambem", seletor.escolhido() && seletor.escolhido().nome === "Bruno");
      seletor.atualizar();
      ok(tipo + ": redesenhar mantem Bruno", sel.texto() === "Bruno", sel.texto());
    }
  }

  /* 5. iPad: a aba que volta para a frente enxerga o que a outra gravou */
  {
    const mundo = { disco: new Map() };
    const [a, b] = await duasAbas(mundo);
    a.MeedsSuiteCadastro.adicionar({ nome: "Ana" });
    await pausa();
    b.voltarParaAba();
    await pausa();
    ok("iPad: a aba atualiza ao voltar para a frente", nomes(b.MeedsSuiteCadastro.listar()) === "Ana");
  }

  /* 6. iPad: gravacoes seguidas na mesma aba nunca somem da tela */
  {
    const [a] = await duasAbas({ disco: new Map() });
    let sumiu = false;
    ["1", "2", "3"].forEach((n) => a.MeedsSuiteCadastro.adicionar({ nome: n }));
    a.voltarParaAba();
    for (let i = 0; i < 20; i++) {
      if (a.MeedsSuiteCadastro.listar().length !== 3) sumiu = true;
      await new Promise((r) => setImmediate(r));
    }
    ok("iPad: a leitura nunca volta atras enquanto o banco grava", !sumiu);
  }

  /* 7. migracao rodando nas duas abas: o historico nao duplica. A segunda
   *    aba leu o antigo antes de a primeira limpa-lo. */
  {
    const mundo = { gm: new Map() };
    const antigo = [{ titulo: "antigo 1" }, { titulo: "antigo 2" }];
    mundo.gm.set("historico:apac-itauna", antigo);
    const [a, b] = await duasAbas(mundo);
    a.MeedsSuiteHistorico.migrarHistoricoApacGlobal();
    mundo.gm.set("historico:apac-itauna", antigo);
    b.MeedsSuiteHistorico.migrarHistoricoApacGlobal();
    ok("migracao global em 2 abas nao duplica", nomes(b.MeedsSuiteHistorico.listar("apac")) === "antigo 1,antigo 2",
       nomes(b.MeedsSuiteHistorico.listar("apac")));

    const v1 = [{ quando: "x", paciente: "Maria Silva", procedimento: "ECO" }];
    mundo.gm.set("apac_historico_v1", v1);
    a.MeedsSuiteHistorico.migrarHistoricoApac();
    mundo.gm.set("apac_historico_v1", v1);
    b.MeedsSuiteHistorico.migrarHistoricoApac();
    ok("migracao do formato v1 em 2 abas nao duplica", b.MeedsSuiteHistorico.listar("apac-itauna").length === 1);
  }

  console.log(falhas ? "\n" + falhas + " falha(s)" : "\ncorridas: tudo ok");
  process.exit(falhas ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
