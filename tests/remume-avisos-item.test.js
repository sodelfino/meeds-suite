/* ------------------------------------------------------------------
 * tests/remume-avisos-item.test.js — aviso por termo no nome do item
 * ------------------------------------------------------------------
 * Franco da Rocha: item com "ampola" no nome mostra o aviso de
 * encaminhar ao presencial se houver necessidade de administracao. A
 * regra mora em REMUMES._meta.avisosItens[cidade] e vale para todo item
 * cujo nome contenha o termo — incluindo "frasco-ampola".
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
let capturado = null;
const ctx = {
  console, JSON, String, Object, Array, RegExp, Promise,
  setInterval: () => 0, clearInterval: () => {}, setTimeout: () => 0,
  document: { createElement: () => ({}) },
  MeedsSuite: { registerModule: (def) => { capturado = def; } },
};
ctx.window = ctx;
ctx.globalThis = ctx;
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(RAIZ, "core/dom-reader.js"), "utf8"), ctx);
vm.runInContext(fs.readFileSync(path.join(RAIZ, "modules/remume/index.js"), "utf8"), ctx);

const REMUMES = JSON.parse(fs.readFileSync(path.join(RAIZ, "modules/remume/remumes.json"), "utf8"));
capturado._definirRemumesParaTeste(REMUMES);
const A = capturado._avisosDoItem;
const TEXTO = "Se houver necessidade de administração, encaminhe o paciente para o presencial.";

ok("ampola em Franco da Rocha tem o aviso", A("Franco da Rocha", "Adenosina ampola 6 mg/2 ml").join() === TEXTO);
ok("frasco-ampola tambem", A("Franco da Rocha", "Ceftriaxona IV frasco-ampola 1 g").join() === TEXTO);
ok("ampolas (plural, lista simples) tambem", A("Franco da Rocha", "Haloperidol decanoato 70,62 mg, ampola").join() === TEXTO);
ok("comprimido nao tem", A("Franco da Rocha", "Dipirona 500 mg, comprimidos").length === 0);
ok("frasco simples (soro) nao tem", A("Franco da Rocha", "Água Destilada frasco 250 ml").length === 0);
ok("outro municipio com ampola NAO tem (a regra e so de Franco)", A("Betim", "Dipirona ampola 500 mg/ml").length === 0);

const itens = REMUMES["Franco da Rocha"];
const comAmpola = itens.filter((i) => /ampola/i.test(i.nome));
ok("todo item com ampola de Franco da Rocha recebe o aviso", comAmpola.every((i) => A("Franco da Rocha", i.nome).indexOf(TEXTO) !== -1), comAmpola.length + " itens");
/* Nao "length === 0": a regra UNIVERSAL (insulina/anticoagulante) pode
 * acrescentar aviso a um item sem "ampola" no nome — o que nao pode
 * acontecer e ele ganhar o aviso DE AMPOLA (TEXTO), que e so de Franco. */
ok("nenhum item sem ampola recebe o aviso DE AMPOLA (a regra é só do termo)",
   itens.filter((i) => !/ampola/i.test(i.nome)).every((i) => A("Franco da Rocha", i.nome).indexOf(TEXTO) === -1));

/* Barbacena (pedido de 25/09/2026): a UPA aceita VO e IM, nao EV. Item
 * injetavel avisa que pela teleconsulta so vale IM; bolsa e sistema
 * fechado (soro) sao EV e vao ao presencial. */
const IM = "Na UPA de Barbacena, pela teleconsulta só a aplicação IM. Se a via for EV, encaminhe o paciente ao presencial.";
const EV = "Uso EV: na UPA de Barbacena, encaminhe o paciente ao presencial.";
const nomeDe = (i) => (typeof i === "string" ? i : i.nome);
const barb = REMUMES["Barbacena"].map(nomeDe);
ok("Barbacena: ampola recebe o aviso de IM", A("Barbacena", "Adrenalina 1 mg - 1 mL - ampola").join() === IM);
ok("Barbacena: 'solução injetável ampola' mostra o aviso UMA vez", A("Barbacena", "Água para injeção - solução injetável ampola 10 mL").length === 1);
ok("Barbacena: fr-amp. também", A("Barbacena", "Anfotericina B - pó para solução injetável 50 mg fr-amp.").join() === IM);
ok("Barbacena: bolsa de soro é EV → presencial", A("Barbacena", "Cloreto de Sódio 0,9% - 500 mL - bolsa").join() === EV);
ok("Barbacena: soro em sistema fechado é SÓ EV (sem o aviso de IM, que contradiria)", A("Barbacena", "Glicose - solução injetável 50 mg/mL (5%) sistema fechado 500 mL").join() === EV);
ok("Barbacena: comprimido não tem aviso", A("Barbacena", "Ácido fólico - comprimido 5 mg").length === 0);
const injetaveis = barb.filter((n) => /ampola|injet|fr-amp|bolsa|sistema fechado/i.test(n.normalize("NFD").replace(/[\u0300-\u036f]/g, "")));
ok("Barbacena: todo item injetável/soro tem aviso", injetaveis.every((n) => A("Barbacena", n).length >= 1), injetaveis.length + " itens");
/* Nao "length === 0": a regra UNIVERSAL (insulina/anticoagulante, ver
 * abaixo) pode acrescentar aviso a um item VO/topico legitimamente — ex.:
 * Varfarina e Rivaroxabana sao anticoagulantes orais. O que nao pode
 * acontecer e um item VO ganhar o aviso DE CIDADE (IM/EV), que so vale
 * para via de administracao na unidade. */
ok("Barbacena: nenhum item VO/tópico recebe o aviso de via (IM/EV) da cidade",
   barb.filter((n) => injetaveis.indexOf(n) === -1).every((n) => A("Barbacena", n).indexOf(IM) === -1 && A("Barbacena", n).indexOf(EV) === -1));
ok("Barbacena tem a faixa de aviso da UPA", /UPA Barbacena/.test((REMUMES._meta.avisos || {})["Barbacena"] || ""));
ok("Franco da Rocha continua com a regra dele, sem mudança", A("Franco da Rocha", "Adenosina ampola 6 mg/2 ml").join() === TEXTO);

/* Pedido de 30/09/2026: a farmácia municipal de Macaé e a de Congonhas
 * não dispensam medicamento quando a receita traz só "uso contínuo" —
 * precisa da quantidade e da duração exatas. É aviso de MUNICÍPIO (vale
 * para toda a REMUME, não é termo de item), então mora em
 * REMUMES._meta.avisos, igual Barbacena/Franco da Rocha. */
ok("Macaé tem o aviso de uso contínuo", /uso cont[ií]nuo/i.test((REMUMES._meta.avisos || {})["Macaé"] || ""));
ok("Congonhas tem o aviso de uso contínuo", /uso cont[ií]nuo/i.test((REMUMES._meta.avisos || {})["Congonhas"] || ""));

/* Pedido de 01/10/2026: "prescricao ponte" (Protocolo 1, Callmed) —
 * insulina e anticoagulante sao de uso continuo e a falta e perigosa; se
 * o paciente estiver sem, a UPA nao pode so encaminhar, tem que prescrever
 * uma quantidade-ponte ate a UBS. Diferente de avisosItens (por
 * municipio), essa regra vale em QUALQUER municipio — avisosItensUniversais. */
const PONTE = /n[aã]o interrompa/i;
ok("insulina (Betim): tem o aviso de prescrição ponte", PONTE.test(A("Betim", "Insulina Glargina 100ui/ml - Solução Injetável").join()));
ok("insulina (Barbacena): mesmo aviso, outro município", PONTE.test(A("Barbacena", "Insulina humana NPH - caneta injetável 100 UI/mL").join()));
ok("varfarina: tem o aviso de prescrição ponte", PONTE.test(A("Betim", "Varfarina Sódica 5mg - Comprimido").join()));
ok("heparina: tem o aviso de prescrição ponte", PONTE.test(A("Betim", "Heparina Sódica 5.000ui/ml - Solução Injetável").join()));
ok("rivaroxabana: tem o aviso de prescrição ponte", PONTE.test(A("Betim", "Rivaroxabana 20mg - Comprimido").join()));
ok("dipirona (controle): NÃO tem o aviso de prescrição ponte", A("Betim", "Dipirona 500 mg, comprimidos").every((a) => !PONTE.test(a)));
{
  const avisosInsulinaAmpola = A("Franco da Rocha", "Insulina Humana NPH ampola 100ui/ml");
  ok("insulina+ampola em Franco da Rocha: os dois avisos convivem (não um substitui o outro)",
     avisosInsulinaAmpola.length === 2 && avisosInsulinaAmpola.indexOf(TEXTO) !== -1 &&
     avisosInsulinaAmpola.some((a) => PONTE.test(a)));
}

{
  const quebrado = JSON.parse(JSON.stringify(REMUMES));
  quebrado._meta.avisosItens.Betim = { termo: "x", aviso: "y" };
  ok("avisosItens fora de lista: arquivo remoto recusado", !capturado._validarFormatoRemumes(quebrado));
  ok("arquivo atual: aceito", capturado._validarFormatoRemumes(REMUMES));
  capturado._definirRemumesParaTeste(quebrado);
  let semErro = true;
  try { A("Betim", "Insulina Glargina 100ui/ml"); } catch (e) { semErro = false; }
  ok("avisosItens fora de lista: a busca não quebra", semErro);
  capturado._definirRemumesParaTeste(REMUMES);
}
{
  const D = capturado._destacarTrecho;
  ok("destaque com espaço duplo no nome cai na palavra certa",
     D("Fenitoína 100 mg -  Comprimido", "comprimido") === "Fenitoína 100 mg - <mark>Comprimido</mark>",
     D("Fenitoína 100 mg -  Comprimido", "comprimido"));
  ok("destaque com acento no termo", D("Ácido Fólico 0,2 mg/mL", "folico") === "Ácido <mark>Fólico</mark> 0,2 mg/mL");
}

/* Macae: orientacao de dose (1g = 2 x 500mg etc.) so no comprimido
 * certo — nao na ampola, na solucao oral nem na associacao com escopolamina. */
{
  const esperado = {
    "Dipirona sódica 500mg comprimido": "Se for fazer 1g, prescrever 2 comprimidos de 500mg.",
    "Ondansetrona, cloridrato di-hidratado 4mg comprimido ou comprimido dispersível": "Se for fazer 8mg, prescrever 2 comprimidos de 4mg.",
    "Ibuprofeno 300mg comprimido": "Se for fazer 600mg, prescrever 2 comprimidos de 300mg.",
  };
  Object.keys(esperado).forEach((nome) => {
    ok("Macaé: " + nome.slice(0, 30) + "… tem a orientação de dose", A("Macaé", nome).indexOf(esperado[nome]) !== -1);
  });
  const textos = Object.values(esperado);
  const comAviso = REMUMES["Macaé"].filter((i) => A("Macaé", i.nome).some((a) => textos.indexOf(a) !== -1));
  ok("Macaé: só esses 3 itens recebem orientação de dose", comAviso.length === 3, comAviso.map((i) => i.nome).join(" | "));
  ok("outro município não recebe a orientação de Macaé", A("Betim", "Dipirona sódica 500mg comprimido").every((a) => textos.indexOf(a) === -1));
}

/* Pedido de 02/12/2026: em Pará de Minas, a suspensão de Amoxicilina +
 * Clavulanato ganha o botão do formulário do município; o comprimido não. */
{
  const FM = capturado._formulariosDoItem;
  const SUSP = "Amoxicilina 50 mg/mL + Clavulanato 12,5 mg/mL - Pó para suspensão oral";
  ok("Pará de Minas: suspensão abre o formulário amoxiclav", FM("Pará de Minas", SUSP).join() === "amoxiclav-para-de-minas");
  ok("Pará de Minas: comprimido NÃO tem formulário", FM("Pará de Minas", "Amoxicilina 500mg + Clavulanato 125 mg - Comprimido").length === 0);
  ok("Pará de Minas: amoxicilina simples NÃO tem formulário", FM("Pará de Minas", "Amoxicilina 50 mg/ml - Suspensão").length === 0);
  ok("outro município com a mesma suspensão NÃO tem formulário", FM("Betim", "Amoxicilina + Clavulanato de Potássio 50mg/ml + 12,5mg/ml - Pó para suspensão oral").length === 0);
  ok("o item da suspensão existe na REMUME de Pará de Minas", REMUMES["Pará de Minas"].some((i) => i.nome === SUSP));
}

console.log(falhas ? `\n${falhas} FALHA(S)` : "\ntodos passaram");
process.exit(falhas ? 1 : 0);
