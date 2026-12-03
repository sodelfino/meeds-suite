/* ------------------------------------------------------------------
 * modules/amoxiclav-para-de-minas/index.js — formulario da suspensao
 * ------------------------------------------------------------------
 * Pará de Minas so dispensa Amoxicilina 50 mg/mL + Clavulanato 12,5
 * mg/mL (frasco 75 mL) com o formulario oficial do municipio preenchido.
 * Esta tela preenche esse formulario e baixa o PDF em DUAS VIAS para o
 * medico assinar. Regras e coordenadas: ficha.js.
 *
 * RAPIDO PARA O MEDICO (pedido de 02/12/2026, com Jam): tudo o que o
 * sistema ja sabe entra sozinho e fica num resumo "ja preenchido" —
 * paciente, nascimento e unidade (tela), medico com CRM para o carimbo
 * (GET /atendimento/<id>), peso quando a triagem registrou (GET
 * /sinais-vitais/atendimento/<id>) e a data. O medico so decide o que e
 * clinico: indicacao, alergia e, se precisar, o peso. Enter gera.
 *
 * DOIS CAMINHOS PARA ABRIR:
 *   1. o botao proprio no dock, quando o medico liga a funcao;
 *   2. o botao "Abrir formulário do município" no item da REMUME de Pará
 *      de Minas — que funciona MESMO COM ESTA FUNCAO DESLIGADA. Por isso o
 *      evento "formulario:abrir" e as escutas de rede sao assinados quando
 *      o arquivo carrega, direto no nucleo e sem idModulo (o stop() nao os
 *      cancela), e a tela usa as pecas globais (MeedsSuiteDock/Dom/Network).
 *
 * PRIVACIDADE: nada e gravado. O que vem da rede fica so em memoria, por
 * atendimento; outro paciente na tela limpa o formulario.
 * ------------------------------------------------------------------ */
(function (raiz) {
  "use strict";

  const ID = "amoxiclav-para-de-minas";
  const RX_PAGINA = /^\/atendimento\/([0-9a-fA-F-]{36})(?:\/|$)/;
  const RX_API_ATENDIMENTO = /\/api\/v1\/atendimento\/([0-9a-fA-F-]{36})(?:[?#].*)?$/i;
  const RX_API_SINAIS = /\/api\/v1\/sinais-vitais\/atendimento\/([0-9a-fA-F-]{36})(?:[?#].*)?$/i;

  let overlay = null;
  let pacienteNoFormulario = "";
  const daRede = {}; // id do atendimento -> { carimbo, peso } (so memoria)

  const F = function () { return raiz.MeedsAmoxiclavPdm; };
  const Dock = function () { return raiz.MeedsSuiteDock; };
  function toast(msg, ms) { if (Dock() && Dock().toast) Dock().toast(msg, ms); }

  function dois(n) { return String(n).padStart(2, "0"); }
  function hojeIso() { const t = new Date(); return t.getFullYear() + "-" + dois(t.getMonth() + 1) + "-" + dois(t.getDate()); }
  function el(id) { return overlay ? overlay.$("#" + id) : null; }
  function valor(id) { const e = el(id); return e ? String(e.value || "").trim() : ""; }
  function definir(id, v) { const e = el(id); if (e) e.value = v; }
  function radio(nome) { const r = overlay.$('input[name="' + nome + '"]:checked'); return r ? r.value : ""; }
  function esc(t) {
    return String(t == null ? "" : t).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function atendimentoDaPagina() {
    try {
      const m = RX_PAGINA.exec((raiz.location && raiz.location.pathname) || "");
      return m ? m[1].toLowerCase() : "";
    } catch (e) {
      return "";
    }
  }

  function coletar() {
    return {
      nome: valor("ac-nome"), nascimento: valor("ac-nasc"), peso: valor("ac-peso"),
      indicacoes: overlay.$$('input[name="ac-ind"]:checked').map(function (c) { return c.value; }),
      outros: valor("ac-outros"), antibioticoAnterior: valor("ac-anterior"), cultura: valor("ac-cultura"),
      alergia: radio("ac-alergia"), alergiaQual: valor("ac-alergia-qual"),
      unidade: valor("ac-unidade"), data: valor("ac-data"), medico: valor("ac-medico"),
    };
  }

  /* ----------------------------------------------------------------
   * HTML
   * ---------------------------------------------------------------- */
  function campo(id, rotulo, extra, tipo, classe) {
    return '<div' + (classe ? ' class="' + classe + '"' : "") + '><label class="ac-rot" for="' + id + '">' + esc(rotulo) + '</label><input type="' + (tipo || "text") + '" id="' + id + '" autocomplete="off" ' + (extra || "") + "></div>";
  }

  const CSS = [
    raiz.MeedsSuiteCabecalho.CSS,
    "#ac-modal { background:#fff; border-radius:20px; max-width:760px; width:100%; max-height:92vh; overflow-y:auto; box-shadow:0 24px 60px rgba(15,23,42,.35); color:var(--ms-texto); }",
    "#ac-body { padding:14px 20px 4px; background:#f8f9fa; }",
    ".ac-sec { margin-bottom:10px; background:#fff; border:1px solid var(--ms-linha); border-radius:14px; padding:12px 16px; }",
    ".ac-sec h3 { font-size:11px; text-transform:uppercase; letter-spacing:.1em; color:var(--ms-texto-2); margin:0 0 8px; }",
    ".ac-grid { display:grid; grid-template-columns:repeat(3, 1fr); gap:10px; }",
    ".ac-grid .ac-larga { grid-column:span 2; }",
    "#ac-body label.ac-rot { display:block; font-size:12px; font-weight:600; color:#3b4552; margin-bottom:4px; }",
    "#ac-body input[type=text], #ac-body input[type=date] { width:100%; box-sizing:border-box; padding:8px 10px; border:1px solid #dde2e7; border-radius:10px; font-size:14px; color:var(--ms-texto); background:#fff; }",
    "#ac-body input:focus { outline:none; border-color:var(--ms-tinta); box-shadow:0 0 0 3px rgba(11,114,133,.15); }",
    /* resumo do que veio sozinho */
    ".ac-auto { display:flex; flex-wrap:wrap; gap:6px; align-items:center; }",
    ".ac-chip { font-size:13px; background:var(--ms-tinta-fundo); color:var(--ms-tinta-escura); border:1px solid #b6dde1; border-radius:999px; padding:4px 10px; }",
    ".ac-chip.ac-falta { background:var(--ms-ambar-fundo); color:var(--ms-ambar); border-color:#f1d7ae; }",
    ".ac-chip b { font-weight:700; }",
    "button.ac-link { background:none; border:none; color:var(--ms-tinta); font-size:13px; font-weight:700; cursor:pointer; padding:4px 6px; margin-left:auto; }",
    /* escolhas grandes, um clique */
    ".ac-opcoes { display:grid; grid-template-columns:1fr 1fr; gap:6px; }",
    ".ac-op { position:relative; display:flex; align-items:center; gap:8px; font-size:13px; line-height:1.3; color:#16221f; cursor:pointer; padding:8px 10px; border:1px solid #dde2e7; border-radius:10px; background:#fff; }",
    ".ac-op:hover { border-color:#9fcfd5; background:#f4fbfb; }",
    ".ac-op input { accent-color:var(--ms-tinta); width:16px; height:16px; margin:0; flex:none; }",
    ".ac-op:has(input:checked) { border-color:var(--ms-tinta); background:var(--ms-tinta-fundo); font-weight:600; }",
    ".ac-op:has(input:focus-visible) { box-shadow:0 0 0 3px rgba(11,114,133,.25); }",
    ".ac-sim-nao { display:grid; grid-template-columns:120px 120px 1fr; gap:8px; align-items:center; }",
    "details.ac-mais summary { cursor:pointer; font-size:13px; font-weight:700; color:var(--ms-tinta); padding:2px 0; }",
    "details.ac-mais[open] summary { margin-bottom:8px; }",
    ".ac-oculto { display:none !important; }",
    "#ac-erro { display:none; background:var(--ms-carimbo-fundo); border:1px solid #f0b8b8; color:var(--ms-carimbo); font-size:13px; padding:10px 14px; border-radius:12px; margin:6px 0; line-height:1.5; }",
    "#ac-erro ul { margin:4px 0 0; padding-left:18px; }",
    "#ac-sucesso { display:none; background:var(--ms-tinta-fundo); border:1px solid #b6dde1; color:var(--ms-tinta-escura); font-size:13px; line-height:1.55; padding:10px 14px; border-radius:12px; margin:6px 0; }",
    "#ac-footer { display:flex; justify-content:space-between; align-items:center; gap:8px; padding:12px 20px; border-top:1px solid #eef1f4; background:#fff; position:sticky; bottom:0; border-radius:0 0 20px 20px; }",
    ".ac-dica { font-size:12px; color:#5b6672; }",
    "button.ac-primario { background:var(--ms-tinta); color:#fff; border:none; border-radius:10px; padding:11px 20px; font-size:14px; font-weight:700; cursor:pointer; }",
    "button.ac-primario:disabled { background:#a5cdd3; cursor:not-allowed; }",
    "@media (max-width:640px) { .ac-grid, .ac-opcoes { grid-template-columns:1fr; } .ac-grid .ac-larga { grid-column:auto; } .ac-sim-nao { grid-template-columns:1fr 1fr; } }",
  ].join("\n");

  function html() {
    const indicacoes = F().INDICACOES.map(function (i) {
      return '<label class="ac-op"><input type="checkbox" name="ac-ind" value="' + esc(i.id) + '"> ' + esc(i.rotulo) + "</label>";
    }).join("");
    return '<div id="ac-modal" role="dialog" aria-modal="true" aria-label="Formulário de Amoxicilina + Clavulanato — Pará de Minas">' +
      raiz.MeedsSuiteCabecalho.html({
        tom: "documento",
        titulo: "Amoxicilina + Clavulanato (suspensão) — Pará de Minas",
        idFechar: "ac-fechar",
        acoes: [{ id: "ac-atualizar", rotulo: "🔄 Atualizar paciente", titulo: "Lê de novo a tela do atendimento" }],
      }) +
      '<div id="ac-body">' +
      /* 1. o que o sistema ja preencheu */
      '<div class="ac-sec"><h3>Já preenchido pelo sistema — confira</h3>' +
      '<div class="ac-auto" id="ac-resumo"></div>' +
      '<div id="ac-dados" class="ac-oculto" style="margin-top:10px"><div class="ac-grid">' +
      campo("ac-nome", "Nome completo *", 'maxlength="90"', "text", "ac-larga") +
      campo("ac-nasc", "Data de nascimento *", "", "date") +
      campo("ac-unidade", "Unidade de origem *", 'maxlength="60"', "text", "ac-larga") +
      campo("ac-data", "Data *", "", "date") +
      campo("ac-medico", "Carimbo do prescritor (nome e CRM)", 'maxlength="80"', "text", "ac-larga") +
      "</div></div></div>" +
      /* 2. so o que e decisao clinica */
      '<div class="ac-sec"><div class="ac-grid">' + campo("ac-peso", "Peso (kg) *", 'inputmode="decimal" maxlength="6" placeholder="18,5"') + "</div></div>" +
      '<div class="ac-sec" id="ac-sec-ind"><h3>Indicação clínica * — clique em uma ou mais</h3><div class="ac-opcoes">' + indicacoes + "</div>" +
      '<div id="ac-linha-outros" class="ac-oculto" style="margin-top:8px">' + campo("ac-outros", "Qual a outra indicação? *", 'maxlength="110"') + "</div></div>" +
      '<div class="ac-sec" id="ac-sec-alergia"><h3>Alergia conhecida a antimicrobianos? *</h3><div class="ac-sim-nao">' +
      '<label class="ac-op"><input type="radio" name="ac-alergia" value="nao"> Não</label>' +
      '<label class="ac-op"><input type="radio" name="ac-alergia" value="sim"> Sim</label>' +
      '<div id="ac-linha-alergia" class="ac-oculto"><input type="text" id="ac-alergia-qual" autocomplete="off" maxlength="90" placeholder="Qual(is)? *" aria-label="Qual(is) antimicrobiano(s)?"></div>' +
      "</div></div>" +
      '<div class="ac-sec"><details class="ac-mais" id="ac-mais"><summary>Informações complementares (opcional): antibiótico anterior, cultura</summary>' +
      campo("ac-anterior", "Antibiótico utilizado anteriormente (falha terapêutica)", 'maxlength="200"') +
      '<div style="margin-top:8px">' + campo("ac-cultura", "Resultado da cultura/antibiograma", 'maxlength="200"') + "</div></details></div>" +
      '<div id="ac-sucesso" role="status"></div><div id="ac-erro" role="alert"></div></div>' +
      '<div id="ac-footer"><span class="ac-dica">Sai em <b>2 vias</b>. Enter também gera.</span>' +
      '<button class="ac-primario" id="ac-gerar" type="button">Gerar PDF (2 vias)</button></div></div>';
  }

  /* ----------------------------------------------------------------
   * Resumo do que veio sozinho
   * ---------------------------------------------------------------- */
  function chip(rotulo, v) {
    return '<span class="ac-chip' + (v ? "" : " ac-falta") + '">' + esc(rotulo) + ": <b>" + esc(v || "falta") + "</b></span>";
  }

  function atualizarResumo() {
    const d = coletar();
    /* falta algo obrigatorio do resumo: abre a edicao sozinho */
    if (!d.nome || !d.nascimento || !d.unidade || !d.data) el("ac-dados").classList.remove("ac-oculto");
    el("ac-resumo").innerHTML =
      chip("Paciente", d.nome) + chip("Nascimento", F().ddmmaaaa(d.nascimento)) + chip("Unidade", d.unidade) +
      chip("Data", F().ddmmaaaa(d.data)) + (d.medico ? chip("Carimbo", d.medico) : "") +
      '<button type="button" class="ac-link" id="ac-editar">' + (el("ac-dados").classList.contains("ac-oculto") ? "Editar" : "Fechar edição") + "</button>";
    el("ac-editar").addEventListener("click", function () {
      el("ac-dados").classList.toggle("ac-oculto");
      atualizarResumo();
    });
  }

  function atualizarCondicionais() {
    const d = coletar();
    el("ac-linha-outros").classList.toggle("ac-oculto", d.indicacoes.indexOf("outros") === -1);
    el("ac-linha-alergia").classList.toggle("ac-oculto", d.alergia !== "sim");
  }

  /* ----------------------------------------------------------------
   * Leitura: tela + rede
   * ---------------------------------------------------------------- */
  function unidadeDoVinculo() {
    const Dom = raiz.MeedsSuiteDom;
    return F().unidadeDasLinhas(Dom && Dom.lerLinhasPorRotulo(["Vínculos", "Vínculo"]));
  }

  /* Peso digitado na Ficha de Atendimento do Meeds (Sinais Vitais →
   * "Peso (kg)"). Ali ele so vai para a API quando o medico clica em
   * Registrar, entao le o proprio campo da tela — o valor, nunca o
   * placeholder. */
  function pesoDaTela() {
    const doc = raiz.document;
    if (!doc) return "";
    // <label> ou texto solto acima do campo (folha sem filhos)
    const rotulos = doc.querySelectorAll("label, span, p, div, legend");
    for (let i = 0; i < rotulos.length; i++) {
      if (rotulos[i].tagName !== "LABEL" && rotulos[i].childElementCount) continue;
      if (!/^peso\b/i.test(String(rotulos[i].textContent || "").trim())) continue;
      const r = rotulos[i];
      let campo = r.htmlFor ? doc.getElementById(r.htmlFor) : r.querySelector("input");
      for (let alvo = r.parentElement, n = 0; !campo && alvo && n < 3; alvo = alvo.parentElement, n++) campo = alvo.querySelector("input");
      const v = campo ? String(campo.value || "").trim().replace(".", ",") : "";
      if (v && Number(v.replace(",", ".")) > 0) return v;
    }
    return "";
  }

  /* Sem carimbo da rede: o cadastro de medicos do Assistente, so se houver
   * UM medico (com varios, nao ha como saber quem esta atendendo). */
  function carimboDoCadastro() {
    const C = raiz.MeedsSuiteCadastro;
    const lista = C && typeof C.listar === "function" ? C.listar() : [];
    if (!lista || lista.length !== 1 || !lista[0].nome) return "";
    return lista[0].nome + (lista[0].crm ? " — CRM " + lista[0].crm : "");
  }

  /* Valor que veio sozinho fica marcado (data-auto) e e atualizado ao
   * reabrir — ex.: peso corrigido na Ficha depois. O que o medico digitou
   * perde a marca e nunca e sobrescrito sem "Atualizar paciente". */
  function preencher(id, v, sobrescrever) {
    const e = el(id);
    if (!e || !v || !(sobrescrever || !e.value || e.dataset.auto === "1")) return;
    e.value = v;
    e.dataset.auto = "1";
  }

  function lerDaTela(sobrescrever) {
    const p = (raiz.MeedsSuiteDom && raiz.MeedsSuiteDom.lerPaciente()) || {};
    const rede = daRede[atendimentoDaPagina()] || {};
    preencher("ac-nome", p.nome, sobrescrever);
    preencher("ac-nasc", p.nascimentoISO, sobrescrever);
    preencher("ac-unidade", unidadeDoVinculo(), sobrescrever);
    preencher("ac-medico", rede.carimbo || carimboDoCadastro(), sobrescrever);
    preencher("ac-peso", pesoDaTela() || rede.peso, sobrescrever);
    if (!valor("ac-data")) definir("ac-data", hojeIso());
    atualizarCondicionais();
    atualizarResumo();
    return p;
  }

  function limparForm() {
    overlay.$$("#ac-body input").forEach(function (c) {
      if (c.type === "checkbox" || c.type === "radio") c.checked = false;
      else { c.value = ""; c.dataset.auto = ""; }
    });
    el("ac-mais").open = false;
    el("ac-dados").classList.add("ac-oculto");
    el("ac-erro").style.display = "none";
    el("ac-sucesso").style.display = "none";
  }

  /* Cursor no primeiro ponto que depende do medico. */
  function focarPendente() {
    const d = coletar();
    const alvo = !d.nome || !d.nascimento || !d.unidade ? (!d.nome ? "ac-nome" : !d.nascimento ? "ac-nasc" : "ac-unidade")
      : !d.peso ? "ac-peso" : null;
    if (alvo) { el(alvo).focus(); return; }
    const primeiro = overlay.$(d.indicacoes.length ? 'input[name="ac-alergia"]' : 'input[name="ac-ind"]');
    if (primeiro) primeiro.focus();
  }

  function garantirOverlay() {
    if (overlay) return overlay;
    overlay = Dock().criarOverlay({ estilo: CSS, html: html() });
    el("ac-fechar").addEventListener("click", overlay.fechar);
    el("ac-atualizar").addEventListener("click", function () {
      const p = lerDaTela(true);
      pacienteNoFormulario = assinatura(p) || pacienteNoFormulario;
      toast(p.nome ? "Paciente atualizado. Confira antes de gerar." : "Não consegui ler o paciente na tela. Preencha manualmente.", 3000);
    });
    el("ac-gerar").addEventListener("click", gerarPdf);
    el("ac-modal").addEventListener("change", function () { el("ac-erro").style.display = "none"; atualizarCondicionais(); atualizarResumo(); });
    el("ac-modal").addEventListener("input", function (ev) {
      ev.target.dataset.auto = ""; // digitado pelo medico
      if (ev.target.closest("#ac-dados")) atualizarResumo();
    });
    el("ac-modal").addEventListener("keydown", function (ev) {
      if (ev.key === "Enter" && !ev.shiftKey && ev.target.tagName !== "BUTTON" && ev.target.tagName !== "SUMMARY") { ev.preventDefault(); gerarPdf(); }
    });
    return overlay;
  }

  function assinatura(p) { return p && p.nome ? p.nome + "|" + (p.nascimentoISO || "") : ""; }

  function abrir() {
    garantirOverlay();
    const p = (raiz.MeedsSuiteDom && raiz.MeedsSuiteDom.lerPaciente()) || {};
    const sig = assinatura(p);
    /* Outro paciente: formulario novo — indicacao, peso e alergia de uma
     * pessoa nao podem ir para o formulario de outra. */
    if (sig && sig !== pacienteNoFormulario) {
      limparForm();
      pacienteNoFormulario = sig;
    }
    el("ac-data").max = hojeIso();
    el("ac-nasc").max = hojeIso();
    lerDaTela(false);
    overlay.abrir();
    focarPendente();
  }

  /* ----------------------------------------------------------------
   * PDF
   * ---------------------------------------------------------------- */
  function b64ToBytes(b64) {
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes;
  }

  // Bibliotecas entram apenas pelo @require verificado; nunca executar downloads.
  function pdfLib() {
    const escopos = [raiz];
    try { if (typeof unsafeWindow !== "undefined") escopos.push(unsafeWindow); } catch (e) { /* sem unsafeWindow */ }
    try { escopos.push(window); } catch (e) { /* sem window */ }
    for (let i = 0; i < escopos.length; i++) if (escopos[i] && escopos[i].PDFLib) return escopos[i].PDFLib;
    throw new Error("O componente de PDF (pdf-lib) não foi carregado. Atualize o Assistente no gerenciador de scripts e recarregue o Meeds.");
  }

  /* FONTE UNICA do documento: o botao "Gerar" (validando) e a previa (o
   * que estiver digitado, incompleto mesmo) passam por aqui. */
  async function produzirPdf(validando) {
    const PDFLib = pdfLib();
    const dados = coletar();
    const doc = await PDFLib.PDFDocument.load(b64ToBytes(raiz.MEEDS_AMOXICLAV_PDM_BASE_PDF_B64));
    const fonte = await doc.embedFont(PDFLib.StandardFonts.Helvetica);
    const negrito = await doc.embedFont(PDFLib.StandardFonts.HelveticaBold);
    const erros = validando === true ? F().validar(dados, hojeIso(), function (t, s) { return fonte.widthOfTextAtSize(t, s); }) : [];
    if (erros.length) { const e = new Error("validacao"); e.erros = erros; throw e; }
    F().preencherPdf(PDFLib, doc, dados, fonte, negrito);
    const slug = String(dados.nome || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/[^A-Z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 50);
    return { bytes: await doc.save(), filename: "AMOXI_CLAV_PARA_DE_MINAS_" + (slug || "PACIENTE") + ".pdf", nome: dados.nome };
  }

  function baixar(bytes, nome) {
    const url = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = nome;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
  }

  const ALVO_DO_ERRO = { nome: "ac-nome", nascimento: "ac-nasc", unidade: "ac-unidade", data: "ac-data", peso: "ac-peso", indicacoes: "ac-sec-ind", outros: "ac-outros", alergia: "ac-sec-alergia", alergiaQual: "ac-alergia-qual", antibioticoAnterior: "ac-anterior", cultura: "ac-cultura" };

  function mostrarErros(erros) {
    const caixa = el("ac-erro");
    caixa.textContent = "Não gerei o formulário porque " + (erros.length === 1 ? "há 1 ponto a corrigir:" : "há " + erros.length + " pontos a corrigir:");
    const ul = document.createElement("ul");
    erros.forEach(function (e) { const li = document.createElement("li"); li.textContent = e.mensagem; ul.appendChild(li); });
    caixa.appendChild(ul);
    caixa.style.display = "block";
    const primeiro = erros[0] && el(ALVO_DO_ERRO[erros[0].campo]);
    if (primeiro) {
      if (primeiro.closest("#ac-dados")) el("ac-dados").classList.remove("ac-oculto");
      if (primeiro.closest("#ac-mais")) el("ac-mais").open = true;
      primeiro.scrollIntoView({ behavior: "smooth", block: "center" });
      const foco = primeiro.matches("input") ? primeiro : primeiro.querySelector("input");
      if (foco) foco.focus({ preventScroll: true });
    }
  }

  let gerando = false;
  async function gerarPdf() {
    if (gerando) return;
    gerando = true;
    el("ac-erro").style.display = "none";
    el("ac-sucesso").style.display = "none";
    const botao = el("ac-gerar");
    botao.disabled = true;
    botao.textContent = "Gerando…";
    try {
      const doc = await produzirPdf(true);
      baixar(doc.bytes, doc.filename);
      const ok = el("ac-sucesso");
      ok.textContent = "✅ Formulário baixado em 2 vias (" + doc.filename + "). Imprima, assine sobre o carimbo e entregue ao paciente junto com a receita em duas vias.";
      ok.style.display = "block";
      toast("Pronto — formulário (2 vias) baixado.", 5000);
    } catch (e) {
      mostrarErros(e && e.erros ? e.erros : [{ mensagem: raiz.MeedsSuiteMensagens.erroTecnico("gerar o PDF", "o programa encontrou um problema ao montar o arquivo",
        "Confira os campos e tente de novo. Se repetir, avise o administrador com a mensagem entre parênteses.", e && e.message) }]);
    } finally {
      gerando = false;
      botao.disabled = false;
      botao.textContent = "Gerar PDF (2 vias)";
    }
  }

  /* ----------------------------------------------------------------
   * Assinado no carregamento (vale com a funcao desligada)
   * ---------------------------------------------------------------- */
  if (raiz.MeedsSuite && typeof raiz.MeedsSuite.assinarEvento === "function") {
    raiz.MeedsSuite.assinarEvento("formulario:abrir", function (pedido) {
      if (!pedido || pedido.id !== ID) return false;
      abrir();
      return true;
    });
  }

  function guardar(url, rx, chave, extrair, evt) {
    const m = rx.exec(url || "");
    if (!m || evt.status !== 200) return;
    const v = extrair(evt.json());
    if (!v) return;
    const id = m[1].toLowerCase();
    daRede[id] = Object.assign({}, daRede[id], { [chave]: v });
    /* chegou com o formulario aberto: preenche o que ainda esta vazio */
    if (overlay && id === atendimentoDaPagina()) lerDaTela(false);
  }

  if (raiz.MeedsSuiteNetwork && typeof raiz.MeedsSuiteNetwork.assinar === "function") {
    raiz.MeedsSuiteNetwork.assinar({ regex: RX_API_ATENDIMENTO, metodos: ["GET"] }, function (evt) {
      guardar(evt.url, RX_API_ATENDIMENTO, "carimbo", function (j) { return F().carimboDoAtendimento(j); }, evt);
    });
    raiz.MeedsSuiteNetwork.assinar({ regex: RX_API_SINAIS, metodos: ["GET"] }, function (evt) {
      guardar(evt.url, RX_API_SINAIS, "peso", function (j) { return F().pesoDosSinaisVitais(j); }, evt);
    });
  }

  raiz.MeedsSuite.registerModule({
    id: ID,
    nome: "Amoxi + Clav — Pará de Minas",
    descricao: "Formulário da SMS de Pará de Minas para Amoxicilina + Clavulanato em suspensão, em duas vias, com os dados do atendimento.",
    versao: "1.0.0",
    configPadrao: {},
    temBotao: true,
    assinaturasRede: [],

    start: function (deps) {
      garantirOverlay();
      function anunciarPreview() {
        deps.publicarEvento("preview:registrar-gerador", {
          id: ID, nome: "Amoxi + Clav — Pará de Minas", seletorModal: "#ac-modal", overlay: overlay, produzirPdf: produzirPdf,
        });
      }
      anunciarPreview();
      deps.assinarEvento("preview:pronto", function () { anunciarPreview(); return true; });
      deps.aoClicarBotao(abrir);
    },

    stop: function () {
      if (overlay) { overlay.remover(); overlay = null; }
      pacienteNoFormulario = "";
    },
  });
})(typeof unsafeWindow !== "undefined" ? unsafeWindow : typeof window !== "undefined" ? window : globalThis);
