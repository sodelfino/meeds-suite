/* Duas abas de verdade, com o IndexedDB do navegador, gravando juntas:
 * npm run teste:corridas-ui. Requer Chromium/Playwright.
 * A logica esta em tests/corridas.test.js; aqui se prova a transacao. */
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const http = require("http");
const { chromium } = require("playwright");
const raiz = path.join(__dirname, "..");
const VEZES = 25;

async function main() {
  const servidor = http.createServer((req, res) => {
    const destino = path.resolve(raiz, "." + new URL(req.url, "http://localhost").pathname);
    if (!destino.startsWith(raiz + path.sep)) { res.writeHead(403).end(); return; }
    fs.readFile(destino, (erro, bytes) => {
      if (erro) { res.writeHead(404).end(); return; }
      res.setHeader("Content-Type", destino.endsWith(".js") ? "text/javascript" : destino.endsWith(".json") ? "application/json" : "text/html");
      res.end(bytes);
    });
  });
  await new Promise((resolve) => servidor.listen(0, "127.0.0.1", resolve));
  let navegador;
  try {
    const executavel = process.env.CHROMIUM_PATH || (fs.existsSync("/usr/bin/chromium") ? "/usr/bin/chromium" : undefined);
    navegador = await chromium.launch({ executablePath: executavel, headless: true });
    const contexto = await navegador.newContext();
    contexto.setDefaultTimeout(8000);
    await contexto.route("**/*", (rota) => new URL(rota.request().url()).hostname === "127.0.0.1" ? rota.continue() : rota.abort());
    const abrir = async () => {
      const p = await contexto.newPage();
      await p.goto("http://127.0.0.1:" + servidor.address().port + "/tests/smoke.html");
      await p.waitForFunction(() => window.MeedsSuite && window.MeedsSuiteStorage.ondeEstaGuardado() === "banco");
      return p;
    };
    const ler = async () => {
      const p = await abrir();
      const r = await p.evaluate(() => ({
        medicos: window.MeedsSuiteCadastro.listar().map((m) => m.nome),
        docs: window.MeedsSuiteHistorico.listar("teste").length,
      }));
      await p.close();
      return r;
    };
    const [a, b] = [await abrir(), await abrir()];

    // 1. rajada simultanea: nenhuma gravacao se perde
    const rajada = (pagina, aba) => pagina.evaluate(async ([aba, vezes]) => {
      for (let i = 0; i < vezes; i++) {
        window.MeedsSuiteCadastro.adicionar({ nome: aba + i });
        window.MeedsSuiteCadastro.adicionar({ nome: "Repetido" });
        if (i < 10) window.MeedsSuiteHistorico.registrar("teste", { titulo: aba + i });
        await new Promise((r) => setTimeout(r, Math.random() * 4));
      }
      await new Promise((r) => setTimeout(r, 300));
    }, [aba, VEZES]);
    await Promise.all([rajada(a, "A"), rajada(b, "B")]);
    let r = await ler();
    assert.strictEqual(r.medicos.length, 2 * VEZES + 1, "cadastros perdidos ou duplicados: " + r.medicos.length);
    assert.strictEqual(r.medicos.filter((n) => n === "Repetido").length, 1);
    assert.strictEqual(r.docs, 20);

    // 2. a mesma remocao nas duas abas tira um so
    await Promise.all([a, b].map((p) => p.evaluate(async () => {
      window.MeedsSuiteCadastro.remover("A0");
      await new Promise((ok) => setTimeout(ok, 300));
    })));
    r = await ler();
    assert.strictEqual(r.medicos.length, 2 * VEZES);
    assert(!r.medicos.includes("A0"));

    // 3. APAC (em standby: fora do pacote, carregada aqui a parte): outra aba remove uma unidade; a escolha feita na tela nao muda
    await a.evaluate(async () => {
      window.MeedsSuiteCadastro.adicionarEstabelecimento({ nome: "U1", cnes: "1111111", municipio: "Betim" });
      window.MeedsSuiteCadastro.adicionarEstabelecimento({ nome: "U2", cnes: "2222222", municipio: "Betim" });
      window.MeedsSuiteCadastro.adicionarEstabelecimento({ nome: "U3", cnes: "3333333", municipio: "Betim" });
      await new Promise((ok) => setTimeout(ok, 300));
    });
    const c = await abrir();
    if (!(await c.evaluate(() => !!window.MEEDS_DADOS_APAC))) {
      const dados = JSON.parse(fs.readFileSync(path.join(raiz, "dados/apac.json"), "utf8"));
      await c.evaluate((d) => { window.MEEDS_DADOS_APAC = d; }, dados);
    }
    await c.addScriptTag({ path: path.join(raiz, "modules/apac/assets/cabecalho-oficial.js") });
    await c.addScriptTag({ path: path.join(raiz, "modules/apac/index.js") });
    // sem botao na dock (standby), o formulario existe mas fica fechado: escolher direto no <select>
    const escolher = (seletor, rotulo) => c.locator(seletor).evaluate((el, r) => {
      el.value = [...el.options].find((o) => o.textContent === r).value;
      el.dispatchEvent(new Event("change", { bubbles: true }));
    }, rotulo);
    await escolher("#apac-municipio-sel", "Betim");
    // o <select> de medico, o mesmo de todos os laudos em uso
    await c.evaluate(() => {
      const sel = document.createElement("select");
      sel.id = "medico-teste";
      document.body.appendChild(sel);
      window.MeedsSuiteCadastro.montarSelect(sel, { aoEscolher: (f) => { window.__ficha = f && f.nome; } });
    });
    await a.evaluate(async () => {
      window.MeedsSuiteCadastro.removerEstabelecimento("U1");
      window.MeedsSuiteCadastro.remover(window.MeedsSuiteCadastro.listar()[0].nome);
      await new Promise((ok) => setTimeout(ok, 300));
    });
    await c.evaluate(async () => {
      document.dispatchEvent(new Event("visibilitychange")); // voltou para a aba: cadastro relido
      await new Promise((ok) => setTimeout(ok, 300));
    });
    assert(!(await c.evaluate(() => window.MeedsSuiteCadastro.listarEstabelecimentos().some((e) => e.nome === "U1"))));
    await escolher("#apac-estab-sel", "U2");
    assert.strictEqual(await c.locator("#apac-estab-cnes").inputValue(), "2222222");
    await escolher("#medico-teste", "Repetido");
    assert.strictEqual(await c.evaluate(() => window.__ficha), "Repetido");
    console.log("corridas no navegador: tudo ok");
  } finally {
    if (navegador) await navegador.close();
    servidor.close();
  }
}
main().catch((e) => { console.error(e); process.exit(1); });
