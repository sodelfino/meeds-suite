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

    // como no Jam de 02/12/2026: vinculo "PARÁ DE MINAS-MG" + UBS, e o peso
    // digitado na Ficha (Sinais Vitais), ainda sem "Registrar" — a API diz 72
    await pagina.evaluate(() => {
      document.getElementById("cartao").insertAdjacentHTML("beforeend",
        '<div><div class="rot">Vínculos</div><div class="val"><div>PARÁ DE MINAS-MG</div><div>UBS NOSSA SENHORA DA PIEDADE</div></div></div>');
      document.body.insertAdjacentHTML("beforeend",
        '<section><div><label>Altura (m)</label><input placeholder="1,8"></div><div><label>Peso (kg)</label><input value="90"></div></section>');
    });

    assert.strictEqual(await pagina.locator(".ms-btn").filter({ hasText: "Amoxi" }).count(), 0, "a funcao entra desligada: sem botao no dock");

    await pagina.locator(".ms-btn").filter({ hasText: "REMUME" }).click();
    const pular = pagina.getByRole("button", { name: "Pular tutorial", exact: true });
    if (await pular.count()) await pular.click();
    await pagina.locator("#rm-select").selectOption("Pará de Minas");
    await pagina.locator("#rm-search").fill("amoxicilina");
    await pagina.locator("#rm-count", { hasText: /^\d+ de \d+ medicamento/ }).waitFor(); // filtro aplicado
    const botoes = pagina.locator(".rm-formulario");
    await botoes.first().waitFor();
    assert.strictEqual(await botoes.count(), 1, "so a suspensao com clavulanato tem o botao");
    const lista = await pagina.locator("#rm-results").innerText();
    assert(!/RDC/.test(lista), "sem o 'Antimicrobiano (RDC 471/2021)' repetido nos itens");
    assert(/Só é dispensado com o formulário do município \(Anexo II\), entregue junto com a receita\./.test(lista), "aviso curto da suspensao");
    if (process.env.AMOXICLAV_SAIDA) await pagina.screenshot({ path: path.join(process.env.AMOXICLAV_SAIDA, "amoxiclav-remume.png") });
    await botoes.first().click();

    await pagina.locator("#ac-modal").waitFor({ state: "visible" });
    if (process.env.AMOXICLAV_SAIDA) await pagina.screenshot({ path: path.join(process.env.AMOXICLAV_SAIDA, "amoxiclav-abertura.png") });
    assert.strictEqual(await pagina.locator("#ac-nome").inputValue(), "JOSE CARLOS DA SILVA");
    assert.strictEqual(await pagina.locator("#ac-nasc").inputValue(), "1978-03-14");
    assert.strictEqual(await pagina.locator("#ac-unidade").inputValue(), "UBS NOSSA SENHORA DA PIEDADE", "a UBS, nao a cidade 'PARÁ DE MINAS-MG'");
    assert.strictEqual(await pagina.locator("#ac-medico").inputValue(), "GUILHERME HENRIQUE OLIVEIRA BORGES — CRM 30341/GO", "carimbo do /atendimento");
    assert.strictEqual(await pagina.locator("#ac-peso").inputValue(), "90", "peso digitado na Ficha vence o da API");
    assert(!(await pagina.locator("#ac-unidade").isVisible()), "nada falta no resumo: edicao recolhida");
    assert.strictEqual(await pagina.evaluate(() => { const s = document.querySelector("#meeds-suite-dock-host").shadowRoot; return s.activeElement && s.activeElement.name; }), "ac-ind", "cursor na indicacao");

    // reabrir: valor que veio sozinho acompanha a Ficha; o digitado fica
    const ficha = pagina.locator("section input").nth(1);
    const reabrir = async () => {
      await pagina.locator("#ac-fechar").click(); // a REMUME continua aberta por baixo
      await pagina.locator(".rm-formulario").first().click();
      await pagina.locator("#ac-modal").waitFor({ state: "visible" });
    };
    await ficha.fill("81");
    await reabrir();
    assert.strictEqual(await pagina.locator("#ac-peso").inputValue(), "81", "peso automático segue a Ficha corrigida");
    await pagina.locator("#ac-peso").fill("75");
    await ficha.fill("60");
    await reabrir();
    assert.strictEqual(await pagina.locator("#ac-peso").inputValue(), "75", "peso digitado pelo médico não é sobrescrito");

    await pagina.locator("#ac-gerar").click();
    await pagina.locator("#ac-erro").waitFor({ state: "visible" });
    const erro = await pagina.locator("#ac-erro").innerText();
    assert(/indicação/i.test(erro) && /alergia/i.test(erro) && !/unidade|peso/i.test(erro), erro);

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
    console.log("ok: REMUME abre o formulario com a funcao desligada; unidade, carimbo e peso automaticos; Enter gera as 2 vias");
  } finally {
    if (navegador) await navegador.close();
    servidor.close();
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
