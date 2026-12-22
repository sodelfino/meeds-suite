/* global cartao, it, S, avisos, texto, botao, espera, abriu, innerWidth */
/* Cartao de paciente online: npm run teste:online-ui. Requer Chromium/Playwright
 * (CHROMIUM_PATH aponta para outro navegador, ex.: o Chrome instalado). */
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const { chromium } = require("playwright");
const RAIZ = path.join(__dirname, "..");
const ARQUIVOS = ["core/icones.js", "core/dock.js", "modules/sala-espera/cartao.js"];

async function abrir(navegador, opcoes) {
  const contexto = await navegador.newContext(opcoes);
  const pagina = await contexto.newPage();
  await pagina.setContent("<!doctype html><html lang=pt-BR><body></body></html>");
  for (const a of ARQUIVOS) await pagina.addScriptTag({ content: fs.readFileSync(path.join(RAIZ, a), "utf8") });
  await pagina.evaluate(() => {
    window.abriu = 0;
    window.MeedsSuiteDock.registrarBotao({ id: "x", rotulo: "Exames" });
    window.cartao = window.MeedsSuiteCartaoOnline.criar(window.MeedsSuiteDock, () => window.abriu++);
    window.it = (id, checkin = "", extra = {}) => Object.assign({ id, hora: "10h30", especialidade: "Clínico Geral", checkin }, extra);
    window.S = () => document.getElementById("meeds-suite-dock-host").shadowRoot;
    window.avisos = () => [...window.S().querySelectorAll(".ms-aviso")];
    window.texto = () => window.avisos().map((e) => e.innerText).join("\n");
    window.botao = (t) => [...window.S().querySelectorAll(".ms-aviso button")].find((b) => b.textContent === t || b.getAttribute("aria-label") === t);
    window.espera = (ms) => new Promise((r) => setTimeout(r, ms));
  });
  return pagina;
}

async function main() {
  const executavel = process.env.CHROMIUM_PATH || (fs.existsSync("/usr/bin/chromium") ? "/usr/bin/chromium" : undefined);
  const navegador = await chromium.launch({ executablePath: executavel, headless: true });
  try {
    const p = await abrir(navegador, { viewport: { width: 1280, height: 800 } });

    // textos
    let t = await p.evaluate(() => { cartao.mostrar([it("a")]); return texto(); });
    for (const s of ["Paciente online", "10h30 · Clínico Geral", "Ainda sem check-in", "Abrir consultas", "Ok"]) assert(t.includes(s), s);
    t = await p.evaluate(() => { cartao.mostrar([it("a", "10h29"), it("b", "—")]); return texto(); });
    for (const s of ["2 pacientes online", "Check-in às 10h29", "Check-in feito"]) assert(t.includes(s), s);
    t = await p.evaluate(() => { cartao.mostrar([it("a", "", { hora: "", especialidade: "" })]); return texto(); });
    assert(t.includes("Consulta de hoje") && !t.includes("undefined"), t);

    // no maximo 4 linhas, titulo conta todos
    t = await p.evaluate(async () => { cartao.mostrar(["a", "b", "c", "d", "e"].map((x) => it(x))); await espera(300); return { t: texto(), n: S().querySelectorAll("li").length }; });
    assert.strictEqual(t.n, 4);
    assert(t.t.includes("5 pacientes online") && t.t.includes("e mais 1"));

    // atualiza no lugar e respeita a ordem
    const mesmo = await p.evaluate(async () => {
      cartao.mostrar([it("a"), it("b")]); await espera(300);
      const el = avisos()[0], li = S().querySelectorAll("li")[1];
      cartao.mostrar([it("b", "10h29"), it("a")]); await espera(300);
      const depois = S().querySelectorAll("li");
      return { cartao: el === avisos()[0], linha: li === depois[0], n: depois.length, texto: depois[0].innerText };
    });
    assert.deepStrictEqual({ ...mesmo, texto: mesmo.texto.includes("10h29") }, { cartao: true, linha: true, n: 2, texto: true });

    // paciente que sai e volta durante a saida da linha
    assert.strictEqual(await p.evaluate(async () => {
      cartao.mostrar([it("a"), it("b")]); cartao.mostrar([it("a")]); cartao.mostrar([it("a"), it("b")]);
      await espera(300); return S().querySelectorAll("li").length;
    }), 2);

    // fechar no clique e na hora; Abrir consultas chama uma vez
    for (const nome of ["Ok", "Fechar", "Abrir consultas"]) {
      const v = await p.evaluate((n) => { cartao.mostrar([it("a")]); const antes = cartao.visivel(); botao(n).click(); return [antes, cartao.visivel(), avisos().length]; }, nome);
      assert.deepStrictEqual(v, [true, false, 0], nome);
    }
    assert.strictEqual(await p.evaluate(() => abriu), 1);

    // some sozinho; sumir + mostrar nao duplica
    assert.strictEqual(await p.evaluate(async () => { cartao.mostrar([it("a")]); cartao.mostrar([]); const v = cartao.visivel(); await espera(300); return v + "/" + avisos().length; }), "false/0");
    assert.strictEqual(await p.evaluate(async () => { cartao.mostrar([it("a")]); cartao.sumir(); cartao.mostrar([it("a")]); await espera(300); return avisos().length; }), 1);

    // geometria
    assert.strictEqual(await p.evaluate(() => avisos()[0].offsetWidth), 300);

    // destruir limpa cartao e estilo
    assert.deepStrictEqual(await p.evaluate(() => { const n = S().querySelectorAll("style").length; cartao.destruir(); return [avisos().length, n - S().querySelectorAll("style").length]; }), [0, 1]);

    const cel = await abrir(navegador, { viewport: { width: 375, height: 700 }, hasTouch: true, isMobile: true });
    const m = await cel.evaluate(() => {
      cartao.mostrar([it("a"), it("b", "10h29")]);
      const r = avisos()[0].getBoundingClientRect();
      return { dentro: r.left >= 0 && r.right <= innerWidth, rola: document.documentElement.scrollWidth > innerWidth, alvo: Math.min(...["Ok", "Fechar"].map((n) => botao(n).offsetHeight)) };
    });
    assert.deepStrictEqual({ dentro: m.dentro, rola: m.rola }, { dentro: true, rola: false });
    assert(m.alvo >= 44, "alvo de toque " + m.alvo);

    const calmo = await abrir(navegador, { viewport: { width: 1280, height: 800 }, reducedMotion: "reduce" });
    assert.strictEqual(await calmo.evaluate(() => { cartao.mostrar([it("a")]); cartao.mostrar([it("b")]); return avisos()[0].getAnimations({ subtree: true }).length; }), 0);

    console.log("paciente-online (navegador): tudo ok");
  } finally {
    await navegador.close();
  }
}
main().catch((e) => { console.error(e); process.exit(1); });
