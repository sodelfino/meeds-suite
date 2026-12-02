/* Ponta a ponta no navegador: REMUME de Pará de Minas -> "Abrir formulário
 * do município" -> formulario de Amoxi + Clav, COM A FUNCAO DESLIGADA no
 * dock. O smoke e servido em /atendimento/<id> e as chamadas do Meeds
 * (atendimento, sinais vitais) sao respondidas aqui, para provar que
 * carimbo e peso entram sozinhos. Requer Chromium/Playwright
 * (CHROMIUM_PATH aceita o Chrome instalado). AMOXICLAV_SAIDA=<pasta>
 * grava o PDF baixado e uma captura da tela. */
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const http = require("http");
const { chromium } = require("playwright");
const raiz = path.join(__dirname, "..");
const ID = "1d4a82ac-8693-41c9-ab14-f15e0d55d117";
const ATENDIMENTO = { id: ID, gestaoHorario: { profissional: { nome: "GUILHERME HENRIQUE OLIVEIRA BORGES", numeroConselho: "30341", ufConselho: "GO", conselho: { sigla: "CRM" } } } };
const SINAIS = [{ peso: 70 }, { peso: 72 }];

async function main() {
  const servidor = http.createServer((req, res) => {
    const caminho = new URL(req.url, "http://localhost").pathname;
    const api = { ["/bff/api/v1/atendimento/" + ID]: ATENDIMENTO, ["/bff/api/v1/sinais-vitais/atendimento/" + ID]: SINAIS }[caminho];
    if (api) { res.setHeader("Content-Type", "application/json"); res.end(JSON.stringify(api)); return; }
    const destino = caminho === "/atendimento/" + ID ? path.join(raiz, "tests/smoke.html") : path.resolve(raiz, "." + caminho);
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
    navegador = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, headless: true });
    const pagina = await (await navegador.newContext({ acceptDownloads: true, viewport: { width: 1200, height: 900 } })).newPage();
    await pagina.route("**/*", (rota) => new URL(rota.request().url()).hostname === "127.0.0.1" ? rota.continue() : rota.abort());
    // o smoke nao carrega o pdf-lib (no userscript ele vem pelo @require)
    await pagina.addInitScript({ path: path.join(raiz, "node_modules/pdf-lib/dist/pdf-lib.min.js") });
    await pagina.goto("http://127.0.0.1:" + servidor.address().port + "/atendimento/" + ID);
    await pagina.locator("#btn-login").click();
    await pagina.getByRole("button", { name: "Agora não", exact: true }).click();
    // o que o Meeds chama ao abrir o atendimento
    await pagina.evaluate((id) => Promise.all([fetch("/bff/api/v1/atendimento/" + id), fetch("/bff/api/v1/sinais-vitais/atendimento/" + id)]).then((r) => Promise.all(r.map((x) => x.text()))), ID);

    assert.strictEqual(await pagina.locator(".ms-btn").filter({ hasText: "Amoxi" }).count(), 0, "a funcao entra desligada: sem botao no dock");

    await pagina.locator(".ms-btn").filter({ hasText: "REMUME" }).click();
    const pular = pagina.getByRole("button", { name: "Pular tutorial", exact: true });
    if (await pular.count()) await pular.click();
    await pagina.locator("#rm-select").selectOption("Pará de Minas");
    await pagina.locator("#rm-search").fill("clavulanato");
    const botoes = pagina.locator(".rm-formulario");
    await botoes.first().waitFor();
    assert.strictEqual(await botoes.count(), 1, "so a suspensao tem o botao (o comprimido nao)");
    await botoes.first().click();

    await pagina.locator("#ac-modal").waitFor({ state: "visible" });
    if (process.env.AMOXICLAV_SAIDA) await pagina.screenshot({ path: path.join(process.env.AMOXICLAV_SAIDA, "amoxiclav-abertura.png") });
    assert.strictEqual(await pagina.evaluate(() => { const s = document.querySelector("#meeds-suite-dock-host").shadowRoot; return s.activeElement && s.activeElement.id; }), "ac-unidade", "cursor no primeiro pendente");
    assert.strictEqual(await pagina.locator("#ac-nome").inputValue(), "JOSE CARLOS DA SILVA");
    assert.strictEqual(await pagina.locator("#ac-nasc").inputValue(), "1978-03-14");
    assert.strictEqual(await pagina.locator("#ac-medico").inputValue(), "GUILHERME HENRIQUE OLIVEIRA BORGES — CRM 30341/GO", "carimbo do /atendimento");
    assert.strictEqual(await pagina.locator("#ac-peso").inputValue(), "72", "peso do registro mais recente dos sinais vitais");
    // o smoke nao tem "Vinculos": sem unidade, a edicao do resumo abre sozinha
    assert(await pagina.locator("#ac-unidade").isVisible(), "falta unidade: campos do resumo abertos");
    assert(/falta/.test(await pagina.locator("#ac-resumo").innerText()));

    await pagina.locator("#ac-gerar").click();
    await pagina.locator("#ac-erro").waitFor({ state: "visible" });
    const erro = await pagina.locator("#ac-erro").innerText();
    assert(/unidade/i.test(erro) && /indicação/i.test(erro) && /alergia/i.test(erro), erro);

    await pagina.locator("#ac-unidade").fill("UBS WALTER MARTINS");
    await pagina.locator(".ac-op", { hasText: "Sinusite bacteriana" }).click();
    await pagina.locator(".ac-op", { hasText: "Não" }).click();
    assert(!(await pagina.locator("#ac-erro").isVisible()), "erro antigo some ao corrigir");
    if (process.env.AMOXICLAV_SAIDA) await pagina.screenshot({ path: path.join(process.env.AMOXICLAV_SAIDA, "amoxiclav-tela.png") });
    const [download] = await Promise.all([pagina.waitForEvent("download"), pagina.keyboard.press("Enter")]);
    assert(/^AMOXI_CLAV_PARA_DE_MINAS_JOSE_CARLOS_DA_SILVA\.pdf$/.test(download.suggestedFilename()), download.suggestedFilename());
    const arquivo = await download.path();
    const PDFLib = require("pdf-lib");
    assert.strictEqual((await PDFLib.PDFDocument.load(fs.readFileSync(arquivo))).getPageCount(), 2, "duas vias");
    if (process.env.AMOXICLAV_SAIDA) await download.saveAs(path.join(process.env.AMOXICLAV_SAIDA, "amoxiclav-navegador.pdf"));
    await pagina.locator("#ac-sucesso").waitFor({ state: "visible" });
    console.log("ok: REMUME abre o formulario com a funcao desligada; carimbo e peso automaticos; Enter gera as 2 vias");
  } finally {
    if (navegador) await navegador.close();
    servidor.close();
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
