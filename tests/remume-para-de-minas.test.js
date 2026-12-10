/* Fonte transcrita do Excel municipal, com linhas e SHA-256 na fixture;
 * o item com "fonte" veio do PDF de orientações à telemedicina (só nele).
 * Alterar, omitir ou acrescentar um item deve reprovar esta conferência.
 * As duas linhas de doxiciclina representam programas diferentes, não doses diferentes.
 * Itens com "upa" vêm da padronização da UPA 24h (PDF de 17/11/2026): os que já
 * existiam ganham o local da UPA; os novos têm componente "UPA 24h".
 */
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const fonte = require("./fixtures/remume-para-de-minas.json");
const remumes = require("../modules/remume/remumes.json");
const cidade = "Pará de Minas";
const itens = remumes[cidade];
const compactar = (texto) => texto.replace(/\s+/g, " ").trim();

assert(Array.isArray(itens), "Pará de Minas precisa estar na REMUME");
assert.strictEqual(fonte.itens.length, 302);
assert.strictEqual(fonte.itens.filter((i) => i.componente === "básico").length, 131);
assert.strictEqual(fonte.itens.filter((i) => i.componente === "UPA 24h").length, 104);
assert.strictEqual(fonte.itens.filter((i) => i.upa === "básico").length, 64, "Seção 2.1 do PDF da UPA");
assert.strictEqual(fonte.itens.filter((i) => i.upa === "hospitalar").length, 101, "Seção 2.2 do PDF da UPA");
assert.strictEqual(itens.length, 301, "Doxiciclina deve aparecer uma vez, com os dois programas");
assert.deepStrictEqual(itens.map((i) => i.nome), [...new Set(fonte.itens.map((i) => i.nome))]);
const LOCAL_UPA = { básico: "UPA 24h", hospitalar: "UPA 24h (uso interno)" };
const RECEITA = { amarela: /^(Fentanila|Morfina)\b/, azul: /^(Clonazepam|Diazepam|Midazolam)\b/ };
for (const item of itens) {
  const original = fonte.itens.find((i) => i.nome === item.nome);
  const locais = [original.componente === "básico" ? "Farmácia Central" : null, LOCAL_UPA[original.upa]];
  assert.strictEqual(item.local, locais.filter(Boolean).join(", ") || null, item.nome);
  const receita = Object.keys(RECEITA).find((r) => RECEITA[r].test(item.nome)) || null;
  assert.strictEqual(item.receituario || null, receita, item.nome);
}
console.log("ok: 301 itens conferidos com as 302 linhas das fontes, sem completar nomes ou locais");

let modulo;
const ctx = {
  console, setTimeout: () => 0, setInterval: () => 0, clearInterval: () => {},
  document: { createElement: () => ({}) },
  MeedsSuite: { registerModule: (def) => { modulo = def; } },
};
ctx.window = ctx;
ctx.globalThis = ctx;
vm.createContext(ctx);
const raiz = path.join(__dirname, "..");
for (const arquivo of ["core/dom-reader.js", "core/busca.js", "modules/remume/index.js"]) {
  vm.runInContext(fs.readFileSync(path.join(raiz, arquivo), "utf8"), ctx);
}
modulo._definirRemumesParaTeste(remumes);
for (const original of fonte.itens) {
  const avisos = modulo._avisosDoItem(cidade, original.nome).map(compactar);
  /* Pedido de 02/12/2026: "ANTIMICROBIANO (RDC 471/2021)" sozinho nao vira
   * aviso por item — a validade dos antimicrobianos (10 dias) ja esta na
   * faixa do topo, e repetir em cada antibiotico tirava a atencao do que
   * importa. Qualquer outra observacao continua obrigatoria. */
  if (original.observacao && original.observacao !== "ANTIMICROBIANO (RDC 471/2021)") {
    assert(avisos.length > 0, "Observação ausente na linha " + original.linha);
    if (original.observacao.startsWith("Fornecido")) {
      assert(avisos.includes(compactar(original.observacao)), "Restrição clínica ausente na linha " + original.linha);
    }
  }
  if (original.programa) {
    assert(avisos.some((a) => a.includes(compactar(original.programa))),
      "Programa/documentos ausentes na linha " + original.linha);
  }
}
const sertralina = modulo._avisosDoItem(cidade, "Sertralina 25mg").join(" ");
assert(sertralina.includes("gestantes"));
assert(!modulo._avisosDoItem("Betim", "Sertralina 25mg").some((a) => a.includes("gestantes")));
assert(!modulo._avisosDoItem(cidade, "Sinvastatina 20 mg - Comprimido").some((a) => a.includes("gestantes")));
assert.strictEqual(modulo._avisosDoItem(cidade, "Doxiciclina 100 mg - Comprimido").length, 2);
assert(sertralina.includes("Uso durante a gestação"));
assert(modulo._avisosDoItem(cidade, "Amoxicilina 50 mg/mL + Clavulanato 12,5 mg/mL - Pó para suspensão oral").join(" ").includes("Anexo II"));
assert(!modulo._avisosDoItem(cidade, "Amoxicilina 50 mg/ml - Suspensão").join(" ").includes("Anexo II"));
assert(modulo._avisosDoItem(cidade, "Etonogestrel 68mg - Implante contracpetivo").join(" ").includes("Anexo III"));
assert(modulo._avisosDoItem(cidade, "Tiras Reagentes para medicação de glicemia").join(" ").includes("30 dias"));
assert(modulo._avisosDoItem(cidade, "Insulina Humana NPH 100 UI/mL - Frasco 10 mL").join(" ").includes("Anexo IV"));
assert(!modulo._avisosDoItem("Betim", "Insulina Humana NPH 100 UI/mL - Frasco 10 mL").join(" ").includes("Anexo IV"));
const avisoMunicipio = remumes._meta.avisos[cidade];
assert(avisoMunicipio.length < 230, "Aviso geral deve ser curto");
for (const trecho of ["antimicrobianos: 10 dias", "uso imediato: 15 dias", "controle especial: 30 dias", "demais: até 1 ano"]) {
  assert(avisoMunicipio.includes(trecho), "Validade ausente: " + trecho);
}
const avisosClinicos = remumes._meta.avisosItens[cidade].map((r) => r.aviso).join(" ");
assert(!/documentos pessoais|comprovante|caixa de isopor|bolsa térmica|Fonte:|SES/.test(avisoMunicipio + avisosClinicos));
assert(avisosClinicos.includes("justificativa e/ou CID"));
assert(avisosClinicos.includes("termo de responsabilidade"));
assert(avisosClinicos.includes("Formulário de Solicitação de ANTIRRETROVIRAL"));
assert(avisosClinicos.includes("exames que comprovem diagnóstico"));
assert(avisosClinicos.includes("Prescrição médica com CID"));
assert(avisosClinicos.includes("ficha de identificação"));
console.log("ok: observações, documentos, programas e orientações preservados e restritos ao município");

vm.runInContext(fs.readFileSync(path.join(raiz, "modules/remume/assets/fallback.js"), "utf8"), ctx);
assert.strictEqual(JSON.stringify(ctx.MEEDS_REMUMES_FALLBACK._meta), JSON.stringify(remumes._meta));
assert.deepStrictEqual(Array.from(ctx.MEEDS_REMUMES_FALLBACK[cidade], (item) => {
  const n = modulo._normalizarItemRemume(item);
  return { nome: n.nome, local: n.local, receituario: n.receituario };
}), itens.map((i) => ({ nome: i.nome, local: i.local, receituario: i.receituario || null })));
const busca = ctx.MeedsSuiteBusca;
const indice = busca.criarIndice(itens, (i) => i.nome);
for (const termo of ["dipirona", "sertralina", "doxiciclina", "insulina", "nirmatrelvir"]) {
  const resultado = busca.buscar(termo, indice);
  assert(resultado.itens.length > 0, "Busca não encontrou: " + termo);
  assert(resultado.itens.every((r) => itens.includes(r.item || r)), "Busca retornou item de fora do município");
}
assert.strictEqual(busca.buscar("xyzabcmedicamento", indice).total, 0);
console.log("ok: cópia offline idêntica e busca limitada à lista municipal");
