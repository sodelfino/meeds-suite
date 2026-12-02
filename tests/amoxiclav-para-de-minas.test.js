#!/usr/bin/env node
/**
 * tests/amoxiclav-para-de-minas.test.js — formulario de Amoxicilina +
 * Clavulanato (suspensao) de Para de Minas
 *
 * Valida as regras de obrigatorio e gera o PDF de verdade (pdf-lib real +
 * PDF oficial embutido): as duas vias continuam la, nada explode com
 * texto longo ou caractere fora do WinAnsi. A conferencia de que cada
 * valor cai no proprio campo e visual; para ver o PDF:
 *   AMOXICLAV_SAIDA=/tmp node tests/amoxiclav-para-de-minas.test.js
 */
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const PDFLib = require("pdf-lib");

const RAIZ = path.join(__dirname, "..");
let falhas = 0;
function ok(nome, cond, obs) {
  console.log((cond ? "  ok   " : "  FALHA ") + nome + (obs !== undefined ? "  (" + obs + ")" : ""));
  if (!cond) falhas++;
}

const ctx = {};
ctx.window = ctx;
ctx.globalThis = ctx;
vm.createContext(ctx);
["assets/base-pdf.js", "ficha.js"].forEach((arq) => {
  vm.runInContext(fs.readFileSync(path.join(RAIZ, "modules/amoxiclav-para-de-minas", arq), "utf8"), ctx);
});
const F = ctx.MeedsAmoxiclavPdm;
const HOJE = "2026-12-02";

const COMPLETO = {
  nome: "Maria Eduarda Gonçalves da Silva", nascimento: "2019-03-07", peso: "18,5",
  indicacoes: ["otite", "outros"], outros: "Impetigo extenso com falha de cefalexina",
  antibioticoAnterior: "Amoxicilina 50 mg/mL por 7 dias, sem melhora clínica após 72 horas, mantendo otalgia e febre persistente",
  cultura: "", alergia: "sim", alergiaQual: "Azitromicina (urticária) — “leve”",
  unidade: "UBS NOSSA SENHORA DA PIEDADE", data: HOJE,
  medico: "GUILHERME HENRIQUE OLIVEIRA BORGES — CRM 30341/GO",
};

/* --- validacao --- */
ok("completo passa", F.validar(COMPLETO, HOJE).length === 0, JSON.stringify(F.validar(COMPLETO, HOJE)));
const vazio = F.validar({}, HOJE).map((e) => e.campo);
["nome", "nascimento", "peso", "indicacoes", "alergia", "unidade", "data"].forEach((c) =>
  ok("vazio exige " + c, vazio.indexOf(c) !== -1));
ok("Outros marcado exige o texto", F.validar(Object.assign({}, COMPLETO, { outros: "" }), HOJE).some((e) => e.campo === "outros"));
ok("alergia Sim exige qual", F.validar(Object.assign({}, COMPLETO, { alergiaQual: " " }), HOJE).some((e) => e.campo === "alergiaQual"));
ok("alergia Não dispensa o qual", F.validar(Object.assign({}, COMPLETO, { alergia: "nao", alergiaQual: "" }), HOJE).length === 0);
ok("peso absurdo recusado", F.validar(Object.assign({}, COMPLETO, { peso: "1850" }), HOJE).some((e) => e.campo === "peso"));
ok("data futura recusada", F.validar(Object.assign({}, COMPLETO, { data: "2027-01-01" }), HOJE).some((e) => e.campo === "data"));
ok("informações complementares são opcionais", F.validar(Object.assign({}, COMPLETO, { antibioticoAnterior: "", cultura: "" }), HOJE).length === 0);
ok("12 indicações do formulário oficial", F.INDICACOES.length === 12);

/* --- o que vem da rede --- */
const AT = { gestaoHorario: { profissional: { nome: "GUILHERME HENRIQUE OLIVEIRA BORGES", numeroConselho: "30341", ufConselho: "GO", conselho: { sigla: "CRM" } } } };
ok("carimbo do atendimento (formato do Jam)", F.carimboDoAtendimento(AT) === "GUILHERME HENRIQUE OLIVEIRA BORGES — CRM 30341/GO", F.carimboDoAtendimento(AT));
ok("sem profissional: sem carimbo", F.carimboDoAtendimento({}) === "" && F.carimboDoAtendimento(null) === "");
ok("sinais vitais vazios ([] no Jam): sem peso", F.pesoDosSinaisVitais([]) === "");
ok("peso do registro mais recente", F.pesoDosSinaisVitais([{ peso: 17 }, { pesoKg: "18.5" }]) === "18,5");
ok("peso implausível ignorado", F.pesoDosSinaisVitais([{ peso: 0 }, { peso: 999 }]) === "");
ok("carimbo é opcional", F.validar(Object.assign({}, COMPLETO, { medico: "" }), HOJE).length === 0);

/* --- unidade de origem a partir do "Vinculos" --- */
ok("cidade sem espaço no hífen (Jam) não vira unidade", F.unidadeDasLinhas(["PARÁ DE MINAS-MG", "UBS NOSSA SENHORA DA PIEDADE"]) === "UBS NOSSA SENHORA DA PIEDADE");
ok("cidade com espaços no hífen", F.unidadeDasLinhas(["MACAÉ - RJ", "ESF AROEIRA"]) === "ESF AROEIRA");
ok("formato antigo 'PREFEITURA MUNICIPAL DE'", F.unidadeDasLinhas(["PREFEITURA MUNICIPAL DE PARÁ DE MINAS", "UBS WALTER MARTINS"]) === "UBS WALTER MARTINS");
ok("só a cidade: sem unidade", F.unidadeDasLinhas(["PARÁ DE MINAS-MG"]) === "" && F.unidadeDasLinhas(null) === "");

/* --- PDF --- */
(async function () {
  const base = Buffer.from(ctx.MEEDS_AMOXICLAV_PDM_BASE_PDF_B64, "base64");
  async function gerar(dados) {
    const doc = await PDFLib.PDFDocument.load(base);
    const fonte = await doc.embedFont(PDFLib.StandardFonts.Helvetica);
    const negrito = await doc.embedFont(PDFLib.StandardFonts.HelveticaBold);
    const medir = (t, s) => fonte.widthOfTextAtSize(t, s);
    ok("sem erro de espaço (" + dados.nome + ")", F.validar(dados, HOJE, medir).length === 0, JSON.stringify(F.validar(dados, HOJE, medir)));
    F.preencherPdf(PDFLib, doc, dados, fonte, negrito);
    return doc.save();
  }
  try {
    const bytes = await gerar(COMPLETO);
    const reaberto = await PDFLib.PDFDocument.load(bytes);
    ok("PDF gerado mantém as 2 vias", reaberto.getPageCount() === 2);
    const minimo = Object.assign({}, COMPLETO, { indicacoes: ["itu"], outros: "", antibioticoAnterior: "", alergia: "nao", alergiaQual: "" });
    ok("caso mínimo gera", (await gerar(minimo)).length > 1000);
    if (process.env.AMOXICLAV_SAIDA) {
      fs.writeFileSync(path.join(process.env.AMOXICLAV_SAIDA, "amoxiclav-completo.pdf"), bytes);
      console.log("  gravado em " + process.env.AMOXICLAV_SAIDA);
    }
    const doc = await PDFLib.PDFDocument.load(base);
    const fonte = await doc.embedFont(PDFLib.StandardFonts.Helvetica);
    const longo = Object.assign({}, COMPLETO, { cultura: "palavra ".repeat(80) });
    ok("texto que não cabe é recusado na validação", F.validar(longo, HOJE, (t, s) => fonte.widthOfTextAtSize(t, s)).some((e) => e.campo === "cultura"));
    const msg = F.validar(Object.assign({}, COMPLETO, { antibioticoAnterior: "AMOXICILINA ".repeat(30) }), HOJE, (t, s) => fonte.widthOfTextAtSize(t, s)).map((e) => e.mensagem).join();
    ok("aviso de texto longo usa o nome que o médico vê", /Antibiótico utilizado anteriormente/.test(msg) && !/antibioticoAnterior/.test(msg), msg);
  } catch (e) {
    ok("geração não explode", false, e && e.message);
  }
  console.log(falhas ? "\n" + falhas + " falha(s)" : "\ntodos passaram");
  process.exit(falhas ? 1 : 0);
})();
