#!/usr/bin/env node
/**
 * tests/design-sistema.test.js — sistema visual (auditoria Impeccable 03/12/2026)
 *
 * Todo CSS do pacote entra no shadow root da lateral (core/dock.js). Os
 * tokens --ms-* ficam no :host dela e este teste trava o que a auditoria
 * apontou: contraste AA, uma marca so, escalas de fonte e raio.
 *
 * Uso:  node tests/design-sistema.test.js
 */
const fs = require("fs");
const path = require("path");

const RAIZ = path.join(__dirname, "..");
let falhas = 0;
function ok(nome, cond, obs) {
  if (!cond) console.log("  FALHA " + nome + (obs !== undefined ? "  (" + obs + ")" : ""));
  if (!cond) falhas++;
}

const TOKENS = {
  "--ms-tinta": "#0b7285", "--ms-tinta-escura": "#095c6b", "--ms-tinta-fundo": "#e6f4f5",
  "--ms-texto": "#1f2a37", "--ms-texto-2": "#5b6573", "--ms-texto-3": "#5f6a77",
  "--ms-linha": "#e3e7ec", "--ms-linha-tinta": "#b6dde1", "--ms-fundo-2": "#f1f3f5", "--ms-fundo-3": "#e9ecef",
  "--ms-carimbo": "#a12626", "--ms-carimbo-fundo": "#fde8e8",
  "--ms-ambar": "#8a5200", "--ms-ambar-fundo": "#fff4e2", "--ms-foco": "#0b7285",
  "--ms-r-s": "6px", "--ms-r-m": "10px", "--ms-r-l": "14px", "--ms-r-xl": "20px",
  "--ms-ease": "cubic-bezier(.23,1,.32,1)",
};

/* core/*.js e modules/**\/*.js, sem assets/ e sem modules/apac (fora do pacote) */
function arquivosDoEscopo() {
  const lista = [];
  function varrer(dir) {
    for (const nome of fs.readdirSync(path.join(RAIZ, dir))) {
      const rel = dir + "/" + nome;
      const st = fs.statSync(path.join(RAIZ, rel));
      if (st.isDirectory()) {
        if (nome === "assets" || rel === "modules/apac") continue;
        varrer(rel);
      } else if (nome.endsWith(".js")) {
        lista.push({ arquivo: rel, fonte: fs.readFileSync(path.join(RAIZ, rel), "utf8") });
      }
    }
  }
  varrer("core");
  varrer("modules");
  return lista;
}

/* O "CSS" de cada arquivo: o fonte sem comentarios de bloco, sem a linha
 * que declara os tokens e sem SVG em data: URL (que nao le variavel). */
function lerCss() {
  return arquivosDoEscopo().map(({ arquivo, fonte }) => ({
    arquivo,
    css: fonte
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/^.*:host \{ --ms-.*$/m, "")
      .replace(/data:image\/svg\+xml[^"')]*/g, ""),
  }));
}

function contraste(a, b) {
  const lum = (h) => {
    const c = [1, 3, 5].map((i) => parseInt(h.substr(i, 2), 16) / 255)
      .map((v) => (v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)));
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  };
  const x = lum(a), y = lum(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

const dock = fs.readFileSync(path.join(RAIZ, "core/dock.js"), "utf8");

/* ---------- Task 1: tokens, contraste, foco ---------- */
for (const [nome, valor] of Object.entries(TOKENS))
  ok("token " + nome, dock.includes(nome + ": " + valor + ";"));

const PROIBIDAS_T1 = ["#8a97a4", "#8a93a0", "#60a5fa"];
for (const { arquivo, css } of lerCss())
  for (const c of PROIBIDAS_T1) ok(arquivo + " sem " + c, !css.toLowerCase().includes(c));

ok("foco usa token", /focus-visible[^}]*outline:\s*2px solid var\(--ms-foco\)/.test(dock));
for (const f of ["#ffffff", "#f1f3f5", "#fff4e2", "#fde8e8"])
  ok("texto-3 em " + f, contraste(TOKENS["--ms-texto-3"], f) >= 4.5, contraste(TOKENS["--ms-texto-3"], f).toFixed(2));
ok("foco >= 3:1", contraste(TOKENS["--ms-foco"], "#ffffff") >= 3);

/* Review Focus 1: so a lateral cria <style> — senao o token nao chega */
for (const { arquivo, fonte } of arquivosDoEscopo())
  if (arquivo !== "core/dock.js")
    ok(arquivo + " não cria <style> próprio", !/createElement\(\s*["']style["']\s*\)/.test(fonte));

/* ---------- Task 2: uma marca so ---------- */
const PROIBIDAS_T2 = ["#1a4fa0", "#123a7a", "#1a56ad", "#24457f"];
for (const { arquivo, css } of lerCss())
  for (const c of PROIBIDAS_T2) ok(arquivo + " sem " + c, !css.toLowerCase().includes(c));
/* Review Focus 5: estilo inline tambem */
for (const { arquivo, fonte } of arquivosDoEscopo())
  ok(arquivo + " inline sem cor proibida",
    ![...PROIBIDAS_T1, ...PROIBIDAS_T2].some((c) => new RegExp("\\.style\\.\\w+\\s*=\\s*[\"']" + c, "i").test(fonte)));
ok("aviso sem faixa lateral", !/\.ms-aviso\s*\{[^}]*border-left:\s*4px/.test(dock.replace(/",\s*"/g, "")));

/* ---------- Task 3: escala de fonte ---------- */
const FONTES = [11, 12, 13, 14, 16, 20, 24, 34];
for (const { arquivo, css } of lerCss())
  for (const m of css.matchAll(/font-size:\s*([\d.]+)px/g))
    ok(arquivo + " font-size " + m[1], FONTES.includes(Number(m[1])));
for (const { arquivo, css } of lerCss()) ok(arquivo + " sem Inter", !/font-family:\s*Inter/i.test(css));

/* ---------- Task 4: escala de raios ---------- */
const RAIOS = [6, 8, 10, 12, 14, 20, 999];
for (const { arquivo, css } of lerCss())
  for (const m of css.matchAll(/border-radius:\s*(\d+)px/g))
    ok(arquivo + " raio " + m[1], RAIOS.includes(Number(m[1])));

/* ---------- Task 5: catraca de cores distintas ---------- */
const LIMITE_HEX = 171; // so pode descer
const hex = new Set();
for (const { css } of lerCss()) for (const m of css.matchAll(/#[0-9a-f]{3,6}\b/gi)) hex.add(m[0].toLowerCase());
ok("hex distintos <= " + LIMITE_HEX, hex.size <= LIMITE_HEX, hex.size);
console.log("  hex distintos: " + hex.size);

/* ---------- conferencia das telas: toda cor de texto com AA no branco ---------- */
for (const { arquivo, css } of lerCss())
  for (const m of css.matchAll(/(?<![\w-])color:\s*(#[0-9a-f]{6})\b/gi))
    ok(arquivo + " texto " + m[1] + " >= 4,5:1", contraste(m[1].toLowerCase(), "#ffffff") >= 4.5, contraste(m[1].toLowerCase(), "#ffffff").toFixed(2));
for (const { arquivo, css } of lerCss()) ok(arquivo + " sem #17457f", !css.toLowerCase().includes("#17457f"));

/* ---------- revisao final: botoes secundarios nao perdem a moldura ---------- */
const fontes = Object.fromEntries(arquivosDoEscopo().map((a) => [a.arquivo, a.fonte]));
for (const [arq, sel] of [["core/confirmar.js", ".msc-manter {"], ["core/dock.js", ".ms-aviso-btn-sec {"],
                          ["core/novidades.js", ".msn-btn-sec {"], ["core/manager.js", ".msm-abrir-form {"]]) {
  const regra = (fontes[arq].split(sel)[1] || "").split("}")[0];
  ok(arq + " " + sel + " borda var(--ms-linha-tinta)", /border:[^;]*var\(--ms-linha-tinta\)/.test(regra));
}
for (const { arquivo, css } of lerCss()) ok(arquivo + " sem #eef4fb", !css.toLowerCase().includes("#eef4fb"));

console.log(falhas ? falhas + " falha(s)" : "design-sistema: tudo ok");
process.exit(falhas ? 1 : 0);
