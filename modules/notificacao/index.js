/* ------------------------------------------------------------------
 * modules/notificacao/index.js — ficha de notificacao (SINAN)
 * ------------------------------------------------------------------
 * Gera, na primeira consulta de telemedicina, a ficha de investigacao do
 * SINAN por cima do PDF oficial. O botao abre uma escolha da ficha
 * (Dengue/Chikungunya ou Leishmaniose Tegumentar Americana); o formulario
 * e os dados do paciente sao os mesmos, so o que e da doenca muda. O
 * modulo tem id generico ("notificacao") para receber outras fichas.
 *
 * Este arquivo e so a TELA e a ligacao com o nucleo. Tudo que decide
 * alguma coisa (o que e obrigatorio, idade, onde cada valor cai na ficha,
 * como desenhar) vive em dengue-ficha.js e lta-ficha.js, que nao conhecem
 * DOM e sao testados em Node (tests/notificacao-*.test.js). O PDF e o IBGE chegam como
 * assets gerados por script.
 *
 * PRIVACIDADE: nada do formulario e gravado em disco. Nao ha historico
 * nem modelo salvo nesta ficha de proposito: ao contrario de um laudo, o
 * conteudo clinico de uma notificacao NAO se repete de um paciente para
 * outro — reaproveitar sinais do paciente anterior seria um risco, nao um
 * atalho.
 * ------------------------------------------------------------------ */
(function (raiz) {
  "use strict";

  let d = null;
  let overlay = null;
  let guia = null;
  let pacienteNoFormulario = ""; // assinatura (nome|nascimento) de quem esta no formulario
  let ficha = ""; // "" (tela de escolha) | "dengue" | "lta"

  const F = function () { return raiz.MeedsNotificacaoDengue; };
  const L = function () { return raiz.MeedsNotificacaoLta; };
  const AI = function () { return raiz.MeedsNotificacaoAids; };
  const VL = function () { return raiz.MeedsNotificacaoViolencia; };
  const CV = function () { return raiz.MeedsNotificacaoCovid; };
  /* As telas proprias de cada ficha (AIDS, violencia) entram juntas no mesmo
   * formulario; cada uma so aparece quando a ficha dela esta escolhida. */
  const U = function () {
    const uis = [raiz.MeedsNotificacaoAidsUi, raiz.MeedsNotificacaoViolenciaUi, raiz.MeedsNotificacaoCovidUi];
    return {
      IDS_DATA: [].concat.apply([], uis.map(function (u) { return u.IDS_DATA; })),
      secao: function (h) { return uis.map(function (u) { return u.secao(h); }).join(""); },
      coletar: function (h) { return Object.assign.apply(null, [{}].concat(uis.map(function (u) { return u.coletar(h); }))); },
      condicionais: function (h, dd) { uis.forEach(function (u) { u.condicionais(h, dd); }); },
      reconciliar: function (h, alvo) { uis.forEach(function (u) { u.reconciliar(h, alvo); }); },
      obrigatorios: function (h) { return [].concat.apply([], uis.map(function (u) { return u.obrigatorios ? u.obrigatorios(h) : []; })); },
    };
  };

  const FICHAS = {
    dengue: {
      titulo: "Ficha de notificação — Dengue e Chikungunya",
      info: "Ficha do SINAN da primeira consulta. Exames, internação, classificação e encerramento ficam para a vigilância.",
      pdf: "MEEDS_NOTIF_DENGUE_BASE_PDF_B64",
    },
    aids: {
      titulo: "Ficha de notificação — AIDS (13 anos ou mais)",
      info: "Ficha do SINAN da primeira consulta (13 anos ou mais). Evolução e encerramento ficam para a vigilância.",
      pdf: "MEEDS_NOTIF_AIDS_BASE_PDF_B64",
    },
    violencia: {
      titulo: "Ficha de notificação — Violência interpessoal/autoprovocada",
      info: "Ficha do SINAN da primeira consulta. Encerramento, assinatura e georreferência ficam para a vigilância. Dado sigiloso: envie só à vigilância.",
      pdf: "MEEDS_NOTIF_VIOLENCIA_BASE_PDF_B64",
    },
    lta: {
      titulo: "Ficha de notificação — Leishmaniose Tegumentar",
      info: "Ficha do SINAN da primeira consulta. Exames (como “não realizado”), conclusão e encerramento ficam para a vigilância; tratamento só se começou hoje.",
      pdf: "MEEDS_NOTIF_LTA_BASE_PDF_B64",
    },
    covid: {
      titulo: "Ficha de investigação — COVID-19 (síndrome gripal)",
      info: "Ficha do e-SUS Notifica da primeira consulta. Exames, evolução, classificação e encerramento ficam para a vigilância.",
      pdf: "MEEDS_NOTIF_COVID_BASE_PDF_B64",
    },
  };

  /* ----------------------------------------------------------------
   * Datas e acesso aos campos
   * ---------------------------------------------------------------- */
  function dois(n) { return String(n).padStart(2, "0"); }

  function paraIso(data) {
    return data.getFullYear() + "-" + dois(data.getMonth() + 1) + "-" + dois(data.getDate());
  }

  function hojeIso() { return paraIso(new Date()); }

  function diasAtras(n) {
    const t = new Date();
    t.setDate(t.getDate() - n);
    return paraIso(t);
  }

  function el(id) { return overlay ? overlay.elemento.querySelector("#" + id) : null; }
  function valor(id) { const e = el(id); return e ? String(e.value || "").trim() : ""; }
  function definir(id, v) { const e = el(id); if (e) e.value = v; }

  function marcados(grupo) {
    return Array.prototype.slice
      .call(overlay.elemento.querySelectorAll('input[data-grupo="' + grupo + '"]:checked'))
      .map(function (c) { return c.getAttribute("data-id"); });
  }

  function radio(nome) {
    const r = overlay.elemento.querySelector('input[name="' + nome + '"]:checked');
    return r ? r.value : "";
  }

  /* ----------------------------------------------------------------
   * Os dados do formulario, no formato que a logica entende
   * ---------------------------------------------------------------- */
  /* Pequenas ferramentas que aids-form.js usa (nao duplica o que ja existe aqui). */
  const FERR = {
    esc: function (t) { return esc(t); },
    checks: function (g, i) { return checks(g, i); },
    opcoes: function (i, v) { return opcoes(i, v); },
    opcoesUf: function () { return opcoesUf(); },
    campo: function (id, r, x) { return campo(id, r, x); },
    valor: function (id) { return valor(id); },
    marcados: function (g) { return marcados(g); },
    el: function (id) { return el(id); },
    ficha: function () { return ficha; },
    hoje: function () { return hojeIso(); },
    radio: function (n) { return radio(n); },
    dados: function () { return coletar(); },
    limparGrupo: function (g) {
      overlay.elemento.querySelectorAll('input[data-grupo="' + g + '"]').forEach(function (c) { c.checked = false; });
    },
  };

  function coletar() {
    return Object.assign(coletarBase(), U().coletar(FERR));
  }

  function coletarBase() {
    return {
      ficha: ficha,
      formaClinica: radio("nt-forma"),
      cicatriz: valor("nt-cicatriz"),
      hiv: valor("nt-hiv"),
      tipoEntrada: radio("nt-tipo"),
      parasitologico: valor("nt-lab-parasito"),
      irm: valor("nt-lab-irm"),
      histopatologia: valor("nt-lab-histo"),
      dataTratamento: valor("nt-data-trat"),
      drogaInicial: valor("nt-droga"),
      peso: valor("nt-peso"),
      agravo: radio("nt-agravo"),
      inicioSintomas: valor("nt-inicio"),
      sinais: marcados("sinais"),
      doencas: marcados("doencas"),
      alarme: marcados("alarme"),
      gravidade: marcados("gravidade"),
      semAlarme: !!(el("nt-sem-alarme") && el("nt-sem-alarme").checked),
      semDoencas: !!(el("nt-sem-doencas") && el("nt-sem-doencas").checked),
      dataAlarme: valor("nt-data-alarme"),
      dataGravidade: valor("nt-data-gravidade"),
      outrosOrgaos: valor("nt-outros-orgaos"),
      nome: valor("nt-nome"),
      nascimento: valor("nt-nasc"),
      sexo: radio("nt-sexo"),
      gestante: valor("nt-gestante"),
      raca: valor("nt-raca"),
      escolaridade: valor("nt-escolaridade"),
      cpf: valor("nt-cpf"),
      mae: valor("nt-mae"),
      ocupacao: valor("nt-ocupacao"),
      ufRes: valor("nt-uf-res"),
      municipioRes: valor("nt-mun-res"),
      bairro: valor("nt-bairro"),
      logradouro: valor("nt-logradouro"),
      numero: valor("nt-numero"),
      complemento: valor("nt-complemento"),
      referencia: valor("nt-referencia"),
      cep: valor("nt-cep"),
      telefone: valor("nt-telefone"),
      zona: valor("nt-zona"),
      ufNotif: valor("nt-uf-notif"),
      municipioNotif: valor("nt-mun-notif"),
      unidade: valor("nt-unidade"),
      cnes: valor("nt-cnes"),
      observacoes: valor("nt-obs"),
      medicoNome: valor("nt-medico-nome"),
      medicoFuncao: valor("nt-medico-funcao"),
    };
  }

  /* ----------------------------------------------------------------
   * HTML
   * ---------------------------------------------------------------- */
  function esc(t) {
    return String(t == null ? "" : t).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  function checks(grupo, itens) {
    return itens.map(function (i) {
      return '<label class="nt-check"><input type="checkbox" data-grupo="' + grupo + '" data-id="' + i.id + '"> ' + esc(i.rotulo) + "</label>";
    }).join("");
  }

  function opcoes(itens, vazio) {
    return '<option value="">' + esc(vazio || "—") + "</option>" +
      itens.map(function (i) { return '<option value="' + esc(i.v) + '">' + esc(i.v + " — " + i.r) + "</option>"; }).join("");
  }

  function opcoesUf() {
    return '<option value="">UF</option>' + F().UFS.map(function (u) { return "<option>" + u + "</option>"; }).join("");
  }

  const CSS = [
    raiz.MeedsSuiteCabecalho.CSS,
    raiz.MeedsSuiteGuia.CSS,
    /* Visual de 2.76.0: mesma familia da lateral e dos Ajustes — cartoes
     * brancos, campos maiores, azul-petroleo nas acoes. */
    "#nt-modal { background:#fff; border-radius:20px; max-width:780px; width:100%; max-height:90vh; overflow-y:auto; box-shadow:0 24px 60px rgba(15,23,42,.35); color:var(--ms-texto); }",
    "#nt-body { padding:16px 20px 6px; background:#f8f9fa; }",
    ".nt-sec { margin-bottom:12px; background:#fff; border:1px solid var(--ms-linha); border-radius:14px; padding:14px 16px; }",
    ".nt-sec .nt-sec { border:none; padding:0; margin:12px 0 0; }",
    ".nt-sec h3 { font-size:11px; text-transform:uppercase; letter-spacing:.1em; color:var(--ms-texto-2); margin:0 0 10px; }",
    ".nt-grid2 { display:grid; grid-template-columns:1fr 1fr; gap:10px; }",
    ".nt-grid3 { display:grid; grid-template-columns:1fr 1fr 1fr; gap:10px; }",
    ".nt-grid-uf { display:grid; grid-template-columns:90px 1fr; gap:10px; }",
    "#nt-body label.nt-rot { display:block; font-size:12px; font-weight:600; color:#3b4552; margin-bottom:5px; }",
    "#nt-body input[type=text], #nt-body input[type=date], #nt-body input[type=search], #nt-body select, #nt-body textarea {",
    "  width:100%; box-sizing:border-box; padding:9px 11px; border:1px solid #dde2e7; border-radius:10px; font-size:14px; color:var(--ms-texto); background:#fff; }",
    "#nt-body input:focus, #nt-body select:focus, #nt-body textarea:focus { outline:none; border-color:var(--ms-tinta); box-shadow:0 0 0 3px rgba(11,114,133,.15); }",
    "#nt-body input[type=checkbox], #nt-body input[type=radio] { accent-color:var(--ms-tinta); width:16px; height:16px; margin:0; flex:none; }",
    "#nt-body textarea { min-height:64px; resize:vertical; }",
    ".nt-checks { display:grid; grid-template-columns:repeat(auto-fill,minmax(210px,1fr)); gap:6px 12px; }",
    ".nt-check, .nt-radio { display:flex; align-items:center; gap:8px; font-size:14px; color:var(--ms-texto); cursor:pointer; padding:3px 0; }",
    ".nt-radios { display:flex; flex-wrap:wrap; gap:6px 18px; }",
    ".nt-num { display:inline-block; font-size:11px; font-weight:700; color:var(--ms-tinta-escura); background:var(--ms-tinta-fundo); border-radius:6px; padding:0 6px; margin-right:6px; line-height:17px; }",
    ".nt-sub { font-size:12px; font-weight:600; color:#3b4552; margin:12px 0 6px; }",
    ".nt-info { background:var(--ms-tinta-fundo); color:var(--ms-tinta-escura); font-size:13px; padding:10px 12px; border-radius:10px; margin-bottom:12px; line-height:1.45; }",
    "#nt-alerta { display:none; background:var(--ms-carimbo-fundo); border:2px solid #d92d20; color:var(--ms-carimbo); font-size:14px; font-weight:800; padding:12px 14px; border-radius:12px; margin-bottom:12px; line-height:1.45; }",
    "#nt-alerta.ativo { display:block; }",
    "#nt-erro { display:none; background:var(--ms-carimbo-fundo); border:1px solid #f0b8b8; color:var(--ms-carimbo); font-size:13px; padding:12px 14px; border-radius:12px; margin-top:6px; line-height:1.5; }",
    "#nt-erro ul { margin:6px 0 0; padding-left:18px; }",
    "#nt-sucesso { display:none; background:var(--ms-tinta-fundo); border:1px solid #b6dde1; color:var(--ms-tinta-escura); font-size:13px; line-height:1.55; padding:12px 14px; border-radius:12px; margin-top:6px; }",
    "#nt-aviso-auto { display:none; background:var(--ms-ambar-fundo); color:var(--ms-ambar); font-size:13px; padding:10px 12px; border-radius:10px; margin-bottom:12px; }",
    ".nt-idade { font-size:12px; color:var(--ms-texto-2); margin-top:4px; min-height:14px; }",
    ".nt-oculto { display:none; }",
    ".nt-so-dengue, .nt-so-lta, .nt-so-aids, .nt-so-violencia, .nt-so-covid { display:none; }",
    "#nt-modal[data-ficha=\"dengue\"] .nt-so-dengue, #nt-modal[data-ficha=\"lta\"] .nt-so-lta, #nt-modal[data-ficha=\"aids\"] .nt-so-aids, #nt-modal[data-ficha=\"violencia\"] .nt-so-violencia, #nt-modal[data-ficha=\"covid\"] .nt-so-covid { display:block; }",
    "#nt-modal[data-ficha=\"covid\"] .nt-nao-covid { display:none; }",
    /* Interruptor: mesmo desenho do .msm-switch do painel (core/manager.js). */
    ".nt-switches { display:flex; flex-wrap:wrap; gap:10px 22px; }",
    ".nt-switch { position:relative; display:inline-flex; align-items:center; gap:8px; font-size:14px; color:var(--ms-texto); cursor:pointer; }",
    "#nt-body .nt-switch input { position:absolute; opacity:0; width:0; height:0; }",
    ".nt-slider { position:relative; width:42px; height:24px; flex-shrink:0; background:#ced4da; border-radius:999px; transition:background .18s ease; }",
    ".nt-slider::before { content:''; position:absolute; height:18px; width:18px; margin:3px; background:#fff; border-radius:999px; transition:transform .22s cubic-bezier(.3,1.4,.6,1), width .16s ease; box-shadow:0 1px 3px rgba(0,0,0,.25); }",
    ".nt-switch input:checked + .nt-slider { background:var(--ms-tinta); }",
    ".nt-switch input:checked + .nt-slider::before { transform:translateX(18px); }",
    ".nt-switch:active .nt-slider::before { width:23px; }",
    ".nt-switch:active input:checked + .nt-slider::before { transform:translateX(13px); }",
    ".nt-switch input:focus-visible + .nt-slider { outline:2px solid var(--ms-tinta); outline-offset:2px; }",
    "@media (prefers-reduced-motion: reduce) { .nt-slider, .nt-slider::before { transition:none; } }",
    "#nt-modal[data-ficha=\"aids\"] #nt-obs-wrap { display:none; }",
    "#nt-modal[data-tela=\"escolha\"] #nt-form, #nt-modal[data-tela=\"escolha\"] #nt-footer, #nt-modal[data-tela=\"escolha\"] #nt-trocar, #nt-modal[data-tela=\"escolha\"] #nt-atualizar { display:none; }",
    "#nt-modal:not([data-tela=\"escolha\"]) #nt-escolha { display:none; }",
    ".nt-sigilo { background:#f3f0ff; border:1px solid #d6c9f0; color:#4b2c8a; font-size:13px; padding:10px 12px; border-radius:10px; margin-bottom:12px; line-height:1.45; }",
    ".nt-fotos { margin:10px 0; }",
    ".nt-aviso-foto { background:var(--ms-ambar-fundo); color:#8a4d00; font-size:12px; padding:9px 11px; border-radius:8px; margin-bottom:8px; line-height:1.45; }",
    ".nt-fotos-lista { display:flex; flex-wrap:wrap; gap:8px; margin-top:8px; }",
    ".nt-foto { display:flex; flex-direction:column; align-items:center; gap:3px; width:84px; }",
    ".nt-foto img { width:84px; height:84px; object-fit:cover; display:block; border-radius:8px; border:1px solid #d8dfe6; }",
    ".nt-foto button { border:none; background:none; color:var(--ms-carimbo); font-size:11px; font-weight:700; cursor:pointer; padding:0; }",
    "#nt-escolha { padding-bottom:12px; }",
    "#nt-escolha h3 { font-size:16px; color:var(--ms-texto); margin:4px 0 4px; }",
    "#nt-escolha p { font-size:13px; color:var(--ms-texto-2); margin:0 0 14px; }",
    ".nt-cartoes { display:grid; grid-template-columns:repeat(auto-fill,minmax(160px,1fr)); gap:10px; }",
    "button.nt-cartao { --ac:var(--ms-tinta); display:flex; flex-direction:column; align-items:stretch; text-align:left; gap:4px; background:#fff; border:1px solid var(--ms-linha); border-radius:14px; padding:8px 8px 14px; cursor:pointer; color:var(--ms-texto); font-family:inherit; box-shadow:0 1px 3px rgba(15,23,42,.06); transition:border-color .15s, transform .15s, box-shadow .15s; }",
    "button.nt-cartao:hover { border-color:var(--ac); transform:translateY(-2px); box-shadow:0 8px 20px rgba(15,23,42,.1); }",
    "button.nt-cartao:focus-visible { border-color:var(--ac); outline:3px solid var(--ac); outline-offset:2px; }",
    "button.nt-cartao:active { transform:none; }",
    ".nt-prancha { display:grid; border-radius:8px; overflow:hidden; border:1px solid color-mix(in srgb, var(--ac) 28%, #fff); margin-bottom:8px; }",
    "button.nt-cartao svg { grid-area:1 / 1; display:block; width:100%; height:auto; }",
    "button.nt-cartao .nt-cartao-nome { font-size:13px; font-weight:800; line-height:1.25; padding:0 6px; }",
    "button.nt-cartao .nt-cartao-sub { font-size:12px; color:#5b6672; line-height:1.4; padding:0 6px; }",
    "button.nt-cartao .nt-cartao-cid { grid-area:1 / 1; align-self:start; justify-self:start; margin:6px; font-size:11px; font-weight:800; letter-spacing:.02em; color:var(--ac); background:#fff; border:1px solid var(--ac); border-radius:6px; padding:1px 6px; }",
    "@media (prefers-reduced-motion:reduce) { button.nt-cartao { transition:none; } button.nt-cartao:hover { transform:none; } }",
    "#nt-footer { display:flex; justify-content:flex-end; gap:8px; padding:14px 20px; border-top:1px solid #eef1f4; background:#fff; position:sticky; bottom:0; border-radius:0 0 20px 20px; }",
    "button.nt-primario { background:var(--ms-tinta); color:#fff; border:none; border-radius:10px; padding:11px 20px; font-size:14px; font-weight:700; cursor:pointer; }",
    "button.nt-primario:hover { background:var(--ms-tinta-escura); }",
    "button.nt-primario:disabled { background:#a5cdd3; cursor:not-allowed; }",
    "button.nt-secundario { background:#fff; color:var(--ms-texto); border:1px solid #dde2e7; border-radius:10px; padding:10px 16px; font-size:14px; font-weight:600; cursor:pointer; }",
    "button.nt-secundario:hover { background:var(--ms-fundo-2); }",
    "button.nt-primario:focus-visible, button.nt-secundario:focus-visible { outline:2px solid var(--ms-tinta); outline-offset:2px; }",
    "details.nt-det > summary { cursor:pointer; font-size:13px; font-weight:600; color:var(--ms-tinta); margin-bottom:8px; }",
    "@media (max-width:640px) { .nt-grid2, .nt-grid3 { grid-template-columns:1fr; } }",
  ].join("\n");

  /* Numero do campo na ficha oficial do SINAN (o mesmo que o medico ve
   * no papel). Os campos comuns tem a mesma numeracao em todas as fichas. */
  const NUMEROS_SINAN = {"nt-nome": "8", "nt-nasc": "9", "nt-gestante": "12", "nt-raca": "13", "nt-escolaridade": "14", "nt-cpf": "15", "nt-mae": "16", "nt-uf-res": "17", "nt-mun-res": "18", "nt-bairro": "20", "nt-logradouro": "21", "nt-numero": "22", "nt-complemento": "23", "nt-referencia": "26", "nt-cep": "27", "nt-telefone": "28", "nt-zona": "29", "nt-uf-notif": "4", "nt-mun-notif": "5", "nt-unidade": "6"};

  function num(id) {
    return NUMEROS_SINAN[id] ? '<span class="nt-num nt-nao-covid">' + NUMEROS_SINAN[id] + "</span>" : "";
  }

  /* sufixo: trecho do rotulo que so vale fora da COVID (asterisco, dica do SINAN). */
  function campo(id, rotulo, extra, sufixo) {
    return '<div><label class="nt-rot" for="' + id + '">' + num(id) + esc(rotulo) + (sufixo ? '<span class="nt-nao-covid">' + sufixo + "</span>" : "") + '</label><input type="text" id="' + id + '" autocomplete="off" ' + (extra || "") + "></div>";
  }

  function secaoDoenca() {
    return '<div class="nt-sec"><h3>Doença suspeita *</h3><div class="nt-radios">' +
      '<label class="nt-radio"><input type="radio" name="nt-agravo" id="nt-agravo-dengue" value="dengue"> Dengue (A90)</label>' +
      '<label class="nt-radio"><input type="radio" name="nt-agravo" id="nt-agravo-chik" value="chikungunya"> Chikungunya (A92.0)</label>' +
      "</div></div>";
  }

  function secaoSintomas() {
    return '<div class="nt-sec"><h3>Sintomas</h3>' +
      '<div class="nt-grid3"><div><label class="nt-rot" for="nt-inicio">Início dos sintomas *</label><input type="date" id="nt-inicio"></div></div>' +
      '<div class="nt-sub" id="nt-sinais-rot">Sinais clínicos * (marque os presentes)</div>' +
      '<div class="nt-checks" id="nt-sinais">' + checks("sinais", F().SINAIS_CLINICOS) + "</div>" +
      '<div class="nt-sub" id="nt-doencas-rot">Doenças pré-existentes *</div>' +
      '<label class="nt-check"><input type="checkbox" id="nt-sem-doencas"> <b>Sem doenças pré-existentes</b> (atesto que o paciente não tem nenhuma)</label>' +
      '<div class="nt-checks" id="nt-doencas">' + checks("doencas", F().DOENCAS) + "</div></div>";
  }

  function secaoAlarme() {
    return '<div class="nt-sec" id="nt-sec-alarme"><h3>Sinais de alarme e de gravidade *</h3>' +
      '<label class="nt-check"><input type="checkbox" id="nt-sem-alarme"> <b>Sem sinais de alarme nem de gravidade</b> (atesto que o paciente não apresenta nenhum)</label>' +
      '<div class="nt-sub">Dengue com sinais de alarme</div><div class="nt-checks">' + checks("alarme", F().ALARME) + "</div>" +
      '<div id="nt-linha-data-alarme" class="nt-oculto" style="margin-top:8px;max-width:240px"><label class="nt-rot" for="nt-data-alarme">Início dos sinais de alarme</label><input type="date" id="nt-data-alarme"></div>' +
      '<div class="nt-sub" style="margin-top:10px">Dengue grave (sinais de gravidade)</div><div class="nt-det"><div class="nt-checks">' + checks("gravidade", F().GRAVIDADE) + "</div>" +
      '<div class="nt-grid2" style="margin-top:8px"><div id="nt-linha-data-grav" class="nt-oculto"><label class="nt-rot" for="nt-data-gravidade">Início dos sinais de gravidade</label><input type="date" id="nt-data-gravidade"></div>' +
      '<div id="nt-linha-outros" class="nt-oculto"><label class="nt-rot" for="nt-outros-orgaos">Outros órgãos (especificar)</label><input type="text" id="nt-outros-orgaos" maxlength="40"></div></div></div></div>';
  }

  function secaoPaciente() {
    return '<div class="nt-sec"><h3>Paciente</h3>' +
      '<div class="nt-grid2">' + campo("nt-nome", "Nome completo *") +
      '<div><label class="nt-rot" for="nt-nasc">' + num("nt-nasc") + 'Data de nascimento *</label><input type="date" id="nt-nasc"><div class="nt-idade" id="nt-idade"></div></div></div>' +
      '<div class="nt-sub">Sexo *</div><div class="nt-radios">' +
      '<label class="nt-radio"><input type="radio" name="nt-sexo" id="nt-sexo-f" value="F"> Feminino</label>' +
      '<label class="nt-radio"><input type="radio" name="nt-sexo" value="M"> Masculino</label>' +
      '<label class="nt-radio nt-nao-covid"><input type="radio" name="nt-sexo" value="I"> Ignorado</label></div>' +
      '<div id="nt-linha-gestante" class="nt-oculto nt-nao-covid" style="margin-top:8px;max-width:300px"><label class="nt-rot" for="nt-gestante">' + num("nt-gestante") + 'Gestante *</label><select id="nt-gestante">' + opcoes(F().GESTANTE, "Selecione…") + "</select></div>" +
      '<div class="nt-grid3" style="margin-top:8px">' +
      '<div class="nt-nao-covid"><label class="nt-rot" for="nt-raca">' + num("nt-raca") + 'Raça/cor</label><select id="nt-raca">' + opcoes(F().RACAS) + "</select></div>" +
      '<div class="nt-nao-covid"><label class="nt-rot" for="nt-escolaridade">' + num("nt-escolaridade") + 'Escolaridade</label><select id="nt-escolaridade">' + opcoes(F().ESCOLARIDADES) + "</select></div>" +
      '<div class="nt-nao-covid">' + campo("nt-ocupacao", "Ocupação", 'maxlength="40"') + "</div></div>" +
      '<div class="nt-grid2" style="margin-top:8px">' + campo("nt-cpf", "CPF", 'inputmode="numeric" maxlength="14"', " (vai no campo do Cartão SUS da ficha)") + campo("nt-mae", "Nome da mãe", 'maxlength="60"') + "</div></div>";
  }

  function secaoResidencia() {
    return '<div class="nt-sec"><h3>Residência do paciente</h3>' +
      '<div class="nt-grid-uf"><div><label class="nt-rot" for="nt-uf-res">' + num("nt-uf-res") + 'UF<span class="nt-nao-covid"> *</span></label><select id="nt-uf-res">' + opcoesUf() + "</select></div>" +
      '<div><label class="nt-rot" for="nt-mun-res">' + num("nt-mun-res") + 'Município de residência<span class="nt-nao-covid"> *</span></label><input type="text" id="nt-mun-res" list="nt-lista-mun-res" autocomplete="off" placeholder="digite e escolha da lista"><datalist id="nt-lista-mun-res"></datalist></div></div>' +
      '<div class="nt-grid3" style="margin-top:8px">' + campo("nt-bairro", "Bairro", 'maxlength="40"') + campo("nt-logradouro", "Logradouro", 'maxlength="60"') + campo("nt-numero", "Número", 'maxlength="8"') + "</div>" +
      '<div class="nt-grid3" style="margin-top:8px">' + campo("nt-complemento", "Complemento", 'maxlength="40"') + '<div class="nt-nao-covid">' + campo("nt-referencia", "Ponto de referência", 'maxlength="40"') + "</div>" + campo("nt-cep", "CEP", 'inputmode="numeric" maxlength="9"') + "</div>" +
      '<div class="nt-grid3" style="margin-top:8px">' + campo("nt-telefone", "Telefone com DDD", 'inputmode="tel" maxlength="16" placeholder="(22) 99999-9999"', " *") +
      '<div class="nt-nao-covid"><label class="nt-rot" for="nt-zona">' + num("nt-zona") + 'Zona</label><select id="nt-zona">' + opcoes(F().ZONAS) + "</select></div></div></div>";
  }

  function secaoUnidade() {
    return '<details class="nt-det nt-sec" id="nt-det-unidade"><summary>Unidade e município da notificação (lidos da tela do atendimento)</summary>' +
      '<div class="nt-grid-uf"><div><label class="nt-rot" for="nt-uf-notif">' + num("nt-uf-notif") + 'UF</label><select id="nt-uf-notif">' + opcoesUf() + "</select></div>" +
      '<div><label class="nt-rot" for="nt-mun-notif">' + num("nt-mun-notif") + 'Município da notificação</label><input type="text" id="nt-mun-notif" list="nt-lista-mun-notif" autocomplete="off"><datalist id="nt-lista-mun-notif"></datalist></div></div>' +
      '<div class="nt-grid2" style="margin-top:8px"><div><label class="nt-rot" for="nt-unidade">' + num("nt-unidade") + 'Unidade de saúde</label><input type="text" id="nt-unidade" list="nt-lista-unidades" autocomplete="off"><datalist id="nt-lista-unidades"></datalist></div>' +
      '<div class="nt-nao-covid">' + campo("nt-cnes", "CNES (7 dígitos, opcional)", 'inputmode="numeric" maxlength="7"') + "</div></div></details>";
  }

  function secaoObservacoes() {
    return '<div class="nt-sec"><h3>Observações e responsável</h3>' +
      '<div id="nt-obs-wrap"><label class="nt-rot" for="nt-obs">Observações adicionais (opcional — <span class="nt-nao-covid">vão para a página 2 da ficha</span>)</label>' +
      '<textarea id="nt-obs" maxlength="600"></textarea></div>' +
      '<div class="nt-grid3 nt-nao-covid" style="margin-top:8px"><div><label class="nt-rot" for="nt-medico-sel">Médico (preenche o bloco "Investigador")</label><select id="nt-medico-sel"></select></div>' +
      campo("nt-medico-nome", "Nome", 'maxlength="60"') + campo("nt-medico-funcao", "Função", 'maxlength="40"') + "</div></div>";
  }

  /* Ilustracoes da tela de escolha: pranchas de atlas clinico, SVG proprio
   * (sem imagem externa). Traco de tinta + UM elemento na cor da doenca.
   * Cada prancha tem sua trama (id unico: os tres SVGs dividem o documento). */
  function prancha(id, tint, linha, miolo) {
    return '<svg viewBox="0 0 160 110" aria-hidden="true" focusable="false">' +
      '<defs><pattern id="nt-trama-' + id + '" width="10" height="10" patternUnits="userSpaceOnUse">' +
      '<path d="M10 0H0V10" fill="none" stroke="' + linha + '" stroke-width=".6"/></pattern></defs>' +
      '<rect width="160" height="110" fill="' + tint + '"/>' +
      '<rect width="160" height="110" fill="url(#nt-trama-' + id + ')"/>' + miolo + "</svg>";
  }

  /* Aedes aegypti de perfil: abdome listrado, lira no torax, gota na probosce. */
  const SVG_DENGUE = prancha("dengue", "#e8f2f6", "#b9d6e0",
    '<ellipse cx="82" cy="33" rx="23" ry="6.5" transform="rotate(-16 82 33)" fill="#fff" fill-opacity=".85" stroke="#14263f" stroke-width="1.1"/>' +
    '<path d="M64 38 L100 28" stroke="#14263f" stroke-width=".8"/>' +
    '<g fill="none" stroke="#14263f" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">' +
    '<path d="M62 57 L50 75 L41 93"/><path d="M68 58 L68 79 L65 95"/><path d="M75 57 L90 75 L100 93"/></g>' +
    '<g fill="none" stroke="#fff" stroke-width="1.6" stroke-dasharray="2.5 7"><path d="M62 57 L50 75 L41 93"/><path d="M68 58 L68 79 L65 95"/><path d="M75 57 L90 75 L100 93"/></g>' +
    '<path d="M43 51 L27 61" stroke="#14263f" stroke-width="2" stroke-linecap="round"/>' +
    '<circle cx="48" cy="49" r="6" fill="#14263f"/><ellipse cx="67" cy="47" rx="14" ry="10" fill="#14263f"/>' +
    '<path d="M60 43 Q67 39 74 43 M62 48 Q67 45 72 48" fill="none" stroke="#fff" stroke-width="1.1" stroke-linecap="round"/>' +
    '<ellipse cx="104" cy="55" rx="27" ry="8" transform="rotate(12 104 55)" fill="#14263f"/>' +
    '<g stroke="#fff" stroke-width="2.2" stroke-linecap="round"><path d="M92 48 L90 60"/><path d="M102 49 L101 62"/><path d="M112 51 L112 64"/><path d="M122 54 L123 66"/></g>' +
    '<path d="M24 66 C24 66 19 73 19 76 A5 5 0 0 0 29 76 C29 73 24 66 24 66Z" fill="#1f6f8b"/>');

  /* Leishmaniose cutanea: lesao ulcerada com borda infiltrada + flebotomineo. */
  const SVG_LTA = prancha("lta", "#fbf0e1", "#ecd3b0",
    '<ellipse cx="62" cy="62" rx="48" ry="38" fill="#efc7a6"/>' +
    '<ellipse cx="62" cy="62" rx="36" ry="28" fill="#e2a384"/>' +
    '<ellipse cx="62" cy="62" rx="27" ry="20" fill="#b8402f"/>' +
    '<ellipse cx="62" cy="63" rx="19" ry="13" fill="#7d221b"/>' +
    '<g fill="#d98a7a"><circle cx="54" cy="58" r="2.6"/><circle cx="66" cy="66" r="2"/><circle cx="72" cy="58" r="1.6"/></g>' +
    '<path d="M30 44 C38 36 50 33 62 33" fill="none" stroke="#fff" stroke-opacity=".55" stroke-width="2.4" stroke-linecap="round"/>' +
    '<g transform="translate(124 34)"><path d="M0 0 L-13 -15 L-4 4Z" fill="#fff" stroke="#14263f" stroke-width="1.1"/>' +
    '<path d="M2 0 L15 -15 L6 4Z" fill="#fff" stroke="#14263f" stroke-width="1.1"/>' +
    '<ellipse cx="1" cy="9" rx="3.6" ry="10" fill="#b86a14"/><circle cx="1" cy="-2" r="3.4" fill="#b86a14"/>' +
    '<g stroke="#14263f" stroke-width="1.3" fill="none" stroke-linecap="round" stroke-linejoin="round"><path d="M-2 6 L-12 12 L-14 24"/><path d="M4 6 L14 12 L16 24"/><path d="M-2 11 L-9 19 L-10 30"/><path d="M4 11 L11 19 L12 30"/></g></g>');

  /* AIDS: o laco vermelho, grande e sozinho. */
  const SVG_AIDS = prancha("aids", "#fdebed", "#f3c1c8",
    '<circle cx="80" cy="55" r="46" fill="none" stroke="#c8102e" stroke-opacity=".28" stroke-width="1"/>' +
    '<circle cx="80" cy="55" r="38" fill="none" stroke="#c8102e" stroke-opacity=".18" stroke-width="1" stroke-dasharray="2 4"/>' +
    '<g fill="none" stroke="#c8102e" stroke-linejoin="round" stroke-linecap="round" stroke-width="11">' +
    '<path d="M80 64 C57 40 63 11 80 11 C97 11 103 40 80 64"/><path d="M80 64 L62 98 M80 64 L98 98"/></g>' +
    '<g fill="none" stroke="#fff" stroke-opacity=".38" stroke-linecap="round" stroke-width="2">' +
    '<path d="M70 24 C66 30 66 38 72 46"/><path d="M78 74 L69 90"/></g>');

  /* Violencia: a mao aberta ("pare") dentro de um escudo de protecao. Sem
   * imagem de agressao — o tema e sensivel e a tela fica aberta diante do paciente. */
  const SVG_VIOLENCIA = prancha("violencia", "#f1ecfa", "#d9ccf0",
    '<path d="M80 8 L128 24 V58 C128 82 108 98 80 104 C52 98 32 82 32 58 V24 Z" fill="#fff" fill-opacity=".7" stroke="#14263f" stroke-width="1.6" stroke-linejoin="round"/>' +
    '<path d="M80 16 L119 29 V57 C119 76 103 90 80 96 C57 90 41 76 41 57 V29 Z" fill="none" stroke="#6a3fb5" stroke-opacity=".35" stroke-width="1"/>' +
    '<g fill="none" stroke="#6a3fb5" stroke-width="7.5" stroke-linecap="round">' +
    '<path d="M68 57 L68 33"/><path d="M77 55 L77 27"/><path d="M86 56 L86 31"/><path d="M95 61 L95 42"/><path d="M63 71 L52 58"/></g>' +
    '<rect x="62" y="54" width="37" height="33" rx="11" fill="#6a3fb5"/>' +
    '<path d="M70 72 Q80 80 90 72" fill="none" stroke="#fff" stroke-opacity=".55" stroke-width="1.6" stroke-linecap="round"/>');

  /* COVID-19: o virion de perfil — envelope com as espiculas (proteina S)
   * em volta, so ele na cor da doenca; duas goticulas ao lado. */
  const SVG_COVID = prancha("covid", "#e7f3ec", "#bfdcc9",
    '<g stroke="#14263f" stroke-width="1.6" stroke-linecap="round">' +
    [0, 30, 60, 90, 120, 150, 180, 210, 240, 270, 300, 330].map(function (a) {
      const r = a * Math.PI / 180;
      const x1 = (80 + 30 * Math.cos(r)).toFixed(1), y1 = (55 + 30 * Math.sin(r)).toFixed(1);
      const x2 = (80 + 41 * Math.cos(r)).toFixed(1), y2 = (55 + 41 * Math.sin(r)).toFixed(1);
      return '<path d="M' + x1 + " " + y1 + " L" + x2 + " " + y2 + '"/><circle cx="' + x2 + '" cy="' + y2 + '" r="3.6" fill="#2f7d4f" stroke-width="1.1"/>';
    }).join("") + "</g>" +
    '<circle cx="80" cy="55" r="30" fill="#2f7d4f" stroke="#14263f" stroke-width="1.6"/>' +
    '<g fill="#fff" fill-opacity=".45"><circle cx="70" cy="47" r="4.5"/><circle cx="88" cy="62" r="3.2"/><circle cx="76" cy="66" r="2.4"/><circle cx="91" cy="45" r="2"/></g>' +
    '<path d="M62 40 C66 34 72 31 79 30" fill="none" stroke="#fff" stroke-opacity=".55" stroke-width="2.2" stroke-linecap="round"/>' +
    '<g fill="none" stroke="#14263f" stroke-width="1.1"><circle cx="138" cy="24" r="4"/><circle cx="146" cy="38" r="2.6"/><circle cx="22" cy="86" r="3.4"/></g>');

  /* O carimbo do CID fica sobre a prancha; a cor da doenca vem de --ac. */
  function cartaoFicha(c) {
    return '<button type="button" class="nt-cartao" data-ficha="' + c.id + '" style="--ac:' + c.cor + '">' +
      '<span class="nt-prancha">' + c.svg + '<span class="nt-cartao-cid">' + esc(c.cid) + "</span></span>" +
      '<span class="nt-cartao-nome">' + esc(c.nome) + '</span><span class="nt-cartao-sub">' + esc(c.sub) + "</span></button>";
  }

  const ESCOLHA =
    '<div id="nt-escolha"><h3>Qual ficha de notificação?</h3><p>Escolha a doença suspeita. Os dados do paciente são lidos da tela do atendimento em todas.</p>' +
    '<div class="nt-cartoes">' +
    cartaoFicha({ id: "dengue", cor: "#1f6f8b", svg: SVG_DENGUE, nome: "Dengue e Febre de Chikungunya", sub: "Transmitida pelo mosquito Aedes aegypti", cid: "A90 · A92.0" }) +
    cartaoFicha({ id: "lta", cor: "#b86a14", svg: SVG_LTA, nome: "Leishmaniose Tegumentar Americana", sub: "Úlcera na pele ou nas mucosas — flebotomíneo", cid: "B55.1" }) +
    cartaoFicha({ id: "violencia", cor: "#6a3fb5", svg: SVG_VIOLENCIA, nome: "Violência interpessoal ou autoprovocada", sub: "Notificação compulsória e sigilosa — todas as idades", cid: "Y09" }) +
    cartaoFicha({ id: "aids", cor: "#c8102e", svg: SVG_AIDS, nome: "AIDS (13 anos ou mais)", sub: "Infecção pelo HIV — notificação compulsória e sigilosa", cid: "B24" }) +
    cartaoFicha({ id: "covid", cor: "#2f7d4f", svg: SVG_COVID, nome: "COVID-19 (síndrome gripal)", sub: "Quadro respiratório agudo — e-SUS Notifica", cid: "B34.2" }) +
    "</div></div>";

  function radios(nome, itens) {
    return '<div class="nt-radios" style="flex-direction:column;gap:6px">' + itens.map(function (i, n) {
      return '<label class="nt-radio"><input type="radio" name="' + nome + '" id="' + nome + "-" + (n + 1) + '" value="' + esc(i.v) + '"> ' + esc(i.r) + "</label>";
    }).join("") + "</div>";
  }

  function opcoesPadrao(itens, padrao) {
    return '<option value="">—</option>' + itens.map(function (i) {
      return '<option value="' + esc(i.v) + '"' + (i.v === padrao ? " selected" : "") + ">" + esc(i.v + " — " + i.r) + "</option>";
    }).join("");
  }

  /* Parte da ficha de Leishmaniose: forma clinica (+ fotos da lesao),
   * cicatrizes, HIV, tipo de entrada, laboratorio e tratamento. */
  function secaoLta() {
    const pad = L().PADRAO_LAB;
    return '<div class="nt-sec nt-so-lta" id="nt-sec-forma"><h3>Quadro clínico *</h3>' +
      '<div class="nt-sub">Forma clínica *</div>' + radios("nt-forma", L().FORMAS) +
      '<div class="nt-fotos"><div class="nt-aviso-foto">📷 Por se tratar de telemedicina, anexe fotos nítidas da lesão cutânea/mucosa para subsidiar a investigação e o acompanhamento fitoterápico/médico do caso. As fotos entram no final do PDF da ficha e não ficam guardadas neste computador.</div>' +
      '<input type="file" id="nt-fotos-arq" accept="image/*" multiple class="nt-oculto">' +
      '<button type="button" class="nt-secundario" id="nt-fotos-add">📷 Anexar fotos da lesão</button>' +
      '<div id="nt-fotos-lista" class="nt-fotos-lista"></div></div>' +
      '<div class="nt-sub">Tipo de entrada *</div>' + radios("nt-tipo", L().TIPOS_ENTRADA.filter(function (t) { return t.v !== "9"; })) +
      '<div class="nt-grid2" style="margin-top:10px">' +
      '<div id="nt-linha-cicatriz" class="nt-oculto"><label class="nt-rot" for="nt-cicatriz">Cicatrizes cutâneas (lesão mucosa)</label><select id="nt-cicatriz">' + opcoes(L().CICATRIZ) + "</select></div>" +
      '<div><label class="nt-rot" for="nt-hiv">Co-infecção HIV</label><select id="nt-hiv">' + opcoes(L().HIV) + "</select></div></div></div>" +
      '<details class="nt-det nt-sec nt-so-lta" id="nt-det-lab"><summary>Exames (opcional — já vêm como “não realizado”, comum na primeira consulta)</summary>' +
      '<div class="nt-grid3"><div><label class="nt-rot" for="nt-lab-parasito">Parasitológico direto</label><select id="nt-lab-parasito">' + opcoesPadrao(L().LAB_PARASITO, pad.parasitologico) + "</select></div>" +
      '<div><label class="nt-rot" for="nt-lab-irm">IRM (Montenegro)</label><select id="nt-lab-irm">' + opcoesPadrao(L().LAB_PARASITO, pad.irm) + "</select></div>" +
      '<div><label class="nt-rot" for="nt-lab-histo">Histopatologia</label><select id="nt-lab-histo">' + opcoesPadrao(L().LAB_HISTO, pad.histopatologia) + "</select></div></div></details>" +
      '<details class="nt-det nt-sec nt-so-lta" id="nt-det-trat"><summary>Tratamento — só se foi iniciado nesta consulta (senão: “Não iniciado nesta consulta”)</summary>' +
      '<div class="nt-grid3"><div><label class="nt-rot" for="nt-data-trat">Data de início do tratamento</label><input type="date" id="nt-data-trat"></div>' +
      '<div><label class="nt-rot" for="nt-droga">Droga inicial administrada</label><select id="nt-droga">' + opcoes(L().DROGAS) + "</select></div>" +
      campo("nt-peso", "Peso (kg)", 'inputmode="decimal" maxlength="5"') + '</div>' +
      '<div class="nt-idade" id="nt-aviso-trat">Não iniciado nesta consulta.</div></details>';
  }

  const HTML =
    '<div id="nt-modal" role="dialog" aria-modal="true" data-tela="escolha">' +
    raiz.MeedsSuiteCabecalho.html({
      tom: "documento",
      icone: "notificacao",
      titulo: "Ficha de notificação",
      idTitulo: "nt-titulo",
      idFechar: "nt-fechar",
      acoes: [
        { id: "nt-trocar", rotulo: "↩ Trocar ficha", titulo: "Volta para a escolha da ficha" },
        { id: "nt-atualizar", rotulo: "🔄 Atualizar paciente", titulo: "Lê a tela do atendimento e busca os dados do paciente atual" },
      ],
    }) +
    '<div id="nt-body">' + ESCOLHA + '<div id="nt-form">' +
    '<div class="nt-info" id="nt-info"></div>' +
    '<div id="nt-aviso-auto"></div>' +
    '<div id="nt-alerta" role="alert"></div>' +
    '<div class="nt-so-dengue">' + secaoDoenca() + secaoSintomas() + secaoAlarme() + "</div>" +
    secaoLta() + U().secao(FERR) + secaoPaciente() + secaoResidencia() + secaoUnidade() + secaoObservacoes() +
    '<div id="nt-sucesso"></div><div id="nt-erro"></div>' +
    "</div></div>" +
    '<div id="nt-footer"><button class="nt-secundario" id="nt-limpar" type="button">Limpar campos</button>' +
    '<button class="nt-primario" id="nt-gerar" type="button">Gerar e baixar PDF</button></div>' +
    "</div>";

  /* ----------------------------------------------------------------
   * Obrigatorios: o guia pergunta a MESMA validacao que recusa a geracao
   * ---------------------------------------------------------------- */
  function soDengue() { return ficha === "dengue"; }
  function soLta() { return ficha === "lta"; }

  function soAids() { return ficha === "aids"; }
  function naoCovid() { return ficha !== "covid"; }
  function blocoTransf() { return soAids() && AI().precisaBlocoTransf(coletar()); }

  const OBRIGATORIOS = [
    { campo: "diagnostico", id: "nt-aids-diag", rotulo: "Data do diagnóstico", descricao: "a data do diagnóstico", comoResolver: "data da consulta ou do exame, nunca futura", so: soAids },
    { campo: "vertical", id: "nt-aids-vertical", rotulo: "Transmissão vertical", descricao: "a transmissão vertical (32)", comoResolver: "sim, não ou ignorado", so: soAids },
    { campo: "sexual", id: "nt-aids-sexual", rotulo: "Transmissão sexual", descricao: "a transmissão sexual (33)", comoResolver: "escolha uma opção", so: soAids },
    { campo: "sanguinea", id: "nt-aids-sang", rotulo: "Exposição sanguínea", descricao: "a exposição sanguínea (34)", comoResolver: "não, sim ou ignorado", so: soAids },
    { campo: "exposicoes", id: "nt-aids-exposicoes", rotulo: "Via sanguínea", descricao: "a via de exposição sanguínea", comoResolver: "marque a via", so: function () { return soAids() && valor("nt-aids-sang") === "1"; } },
    { campo: "transfData", id: "nt-aids-t-data", rotulo: "Data da transfusão/acidente", descricao: "a data da transfusão/acidente", comoResolver: "item 35", so: blocoTransf },
    { campo: "transfUf", id: "nt-aids-t-uf", rotulo: "UF da transfusão/acidente", descricao: "a UF da transfusão/acidente", comoResolver: "item 36", so: blocoTransf },
    { campo: "transfMunicipio", id: "nt-aids-t-mun", rotulo: "Município da transfusão/acidente", descricao: "o município da transfusão/acidente", comoResolver: "escolha da lista da UF", so: blocoTransf },
    { campo: "transfInstituicao", id: "nt-aids-t-inst", rotulo: "Instituição da transfusão/acidente", descricao: "a instituição da transfusão/acidente", comoResolver: "item 38", so: blocoTransf },
    { campo: "transfConclusao", id: "nt-aids-t-concl", rotulo: "Conclusão da transfusão/acidente", descricao: "a conclusão da investigação da transfusão/acidente", comoResolver: "item 39", so: blocoTransf },
    { campo: "lab", id: "nt-sec-aids-lab", rotulo: "Evidência laboratorial de HIV", descricao: "a evidência laboratorial de HIV (40)", comoResolver: "resultado de ao menos um teste", so: soAids },
    { campo: "rj", id: "nt-sec-aids-rj", rotulo: "Critério Rio de Janeiro/Caracas", descricao: "o critério Rio de Janeiro/Caracas (41)", comoResolver: "marque os itens ou “Nenhum”", so: soAids },
    { campo: "cdc", id: "nt-sec-aids-cdc", rotulo: "Critério CDC adaptado", descricao: "o critério CDC adaptado (42)", comoResolver: "marque as doenças ou “Nenhuma”", so: soAids },
    { campo: "criterioObito", id: "nt-aids-obito", rotulo: "Critério óbito", descricao: "o critério óbito (43)", comoResolver: "sim, não ou ignorado", so: soAids },
    { campo: "dataObito", id: "nt-aids-d-obito", rotulo: "Data do óbito", descricao: "a data do óbito (48)", comoResolver: "obrigatória com critério óbito", so: function () { return soAids() && valor("nt-aids-obito") === "1"; } },
    { campo: "formaClinica", id: "nt-forma-1", rotulo: "Forma clínica", descricao: "a forma clínica", comoResolver: "cutânea (pele) ou mucosa (nariz/boca)", so: soLta },
    { campo: "tipoEntrada", id: "nt-tipo-1", rotulo: "Tipo de entrada", descricao: "o tipo de entrada", comoResolver: "caso novo, recidiva ou transferência", so: soLta },
    { campo: "dataTratamento", id: "nt-data-trat", rotulo: "Data do tratamento", descricao: "a data de início do tratamento", comoResolver: "informe a data (ou limpe a droga)", so: function () { return soLta() && !!valor("nt-droga") && valor("nt-droga") !== "5"; } },
    { campo: "drogaInicial", id: "nt-droga", rotulo: "Droga inicial", descricao: "a droga inicial administrada", comoResolver: "escolha a droga do tratamento iniciado", so: function () { return soLta() && !!valor("nt-data-trat"); } },
    { campo: "peso", id: "nt-peso", rotulo: "Peso", descricao: "o peso em kg", comoResolver: "a dose é calculada por quilo", so: function () { return soLta() && !!valor("nt-data-trat"); } },
    { campo: "agravo", id: "nt-agravo-dengue", rotulo: "Doença suspeita", descricao: "a doença suspeita", comoResolver: "escolha Dengue ou Chikungunya", so: soDengue },
    { campo: "inicioSintomas", id: "nt-inicio", rotulo: "Início dos sintomas", descricao: "a data de início dos sintomas", comoResolver: "no máximo 15 dias atrás, nunca futura", so: soDengue },
    { campo: "sinais", id: "nt-sinais", rotulo: "Sinais clínicos", descricao: "ao menos um sinal clínico", comoResolver: "marque os presentes", so: soDengue },
    { campo: "doencas", id: "nt-doencas-rot", rotulo: "Doenças pré-existentes", descricao: "a confirmação das doenças pré-existentes", comoResolver: "marque as existentes ou “Sem doenças pré-existentes”", so: soDengue },
    { campo: "alarme", id: "nt-sec-alarme", rotulo: "Sinais de alarme", descricao: "a confirmação dos sinais de alarme", comoResolver: "marque os existentes ou “Sem sinais de alarme”", so: soDengue },
    { campo: "nome", id: "nt-nome", rotulo: "Nome completo", descricao: "o nome do paciente", comoResolver: "clique em “Atualizar paciente” para ler da tela" },
    { campo: "nascimento", id: "nt-nasc", rotulo: "Data de nascimento", descricao: "a data de nascimento", comoResolver: "clique em “Atualizar paciente” para ler da tela" },
    { campo: "sexo", id: "nt-sexo-f", rotulo: "Sexo", descricao: "o sexo do paciente", comoResolver: "clique em “Atualizar paciente” para ler da tela" },
    { campo: "gestante", id: "nt-gestante", rotulo: "Gestante", descricao: "se a paciente está gestante", comoResolver: "escolha o trimestre ou “Não”",
      so: function () { return naoCovid() && radio("nt-sexo") === "F"; } },
    { campo: "ufRes", id: "nt-uf-res", rotulo: "UF de residência", descricao: "a UF de residência", comoResolver: "é onde a vigilância vai agir", so: naoCovid },
    { campo: "municipioRes", id: "nt-mun-res", rotulo: "Município de residência", descricao: "o município de residência", comoResolver: "escolha um da lista da UF", so: naoCovid },
    { campo: "telefone", id: "nt-telefone", rotulo: "Telefone", descricao: "o telefone de contato", comoResolver: "com DDD — é por ele que a vigilância acompanha o paciente", so: naoCovid },
  ];

  function logicaDaFicha() {
    if (ficha === "lta") return L();
    if (ficha === "violencia") return VL();
    if (ficha === "covid") return CV();
    return ficha === "aids" ? AI() : F();
  }

  function errosAtuais() {
    return logicaDaFicha().validar(coletar(), hojeIso());
  }

  function aplicaveis() {
    return OBRIGATORIOS.concat(U().obrigatorios(FERR)).filter(function (o) { return typeof o.so !== "function" || o.so(); });
  }

  function faltando() {
    const comErro = {};
    errosAtuais().forEach(function (e) { comErro[e.campo] = true; });
    return aplicaveis().filter(function (o) { return comErro[o.campo]; });
  }

  /* ----------------------------------------------------------------
   * Comportamento da tela
   * ---------------------------------------------------------------- */
  function atualizarAlerta() {
    const caixa = el("nt-alerta");
    const ativo = ficha === "dengue" && F().temSinalDeAlarme(coletar());
    caixa.classList.toggle("ativo", ativo);
    caixa.textContent = ativo ? "🚨 " + F().TEXTO_ALERTA : "";
  }

  function atualizarCondicionais() {
    const dados = coletar();
    el("nt-linha-gestante").classList.toggle("nt-oculto", dados.sexo !== "F");
    el("nt-linha-cicatriz").classList.toggle("nt-oculto", dados.formaClinica !== "2");
    const trat = !!(dados.dataTratamento || (dados.drogaInicial && dados.drogaInicial !== "5"));
    el("nt-aviso-trat").textContent = trat ? "Tratamento iniciado: informe data, droga e peso." : "Não iniciado nesta consulta.";
    if (trat) el("nt-det-trat").open = true;
    U().condicionais(FERR, dados);
    el("nt-linha-data-alarme").classList.toggle("nt-oculto", dados.alarme.length === 0);
    el("nt-linha-data-grav").classList.toggle("nt-oculto", dados.gravidade.length === 0);
    el("nt-linha-outros").classList.toggle("nt-oculto", dados.gravidade.indexOf("outrosOrgaos") === -1);
    const idade = F().idadeDe(dados.nascimento, hojeIso());
    const rotulos = { "4": "ano(s)", "3": "mês(es)", "2": "dia(s)" };
    el("nt-idade").textContent = idade ? "Idade: " + idade.valor + " " + rotulos[idade.unidade] : "";
  }

  /* "Sem sinais de alarme" e qualquer sinal marcado se excluem. */
  function reconciliarAlarme(alvo) {
    const sem = el("nt-sem-alarme");
    const grupo = alvo && alvo.getAttribute && alvo.getAttribute("data-grupo");
    if (alvo === sem && sem.checked) {
      overlay.elemento.querySelectorAll('input[data-grupo="alarme"], input[data-grupo="gravidade"]').forEach(function (c) { c.checked = false; });
    } else if ((grupo === "alarme" || grupo === "gravidade") && alvo.checked) {
      sem.checked = false;
    }
  }

  /* Mesma exclusao para "Sem doenças pré-existentes". */
  function reconciliarDoencas(alvo) {
    const sem = el("nt-sem-doencas");
    const grupo = alvo && alvo.getAttribute && alvo.getAttribute("data-grupo");
    if (alvo === sem && sem.checked) {
      overlay.elemento.querySelectorAll('input[data-grupo="doencas"]').forEach(function (c) { c.checked = false; });
    } else if (grupo === "doencas" && alvo.checked) {
      sem.checked = false;
    }
  }

  function preencherMunicipios(idUf, idLista) {
    const lista = el(idLista);
    lista.innerHTML = "";
    F().municipiosDe(valor(idUf)).forEach(function (nome) {
      const o = document.createElement("option");
      o.value = nome;
      lista.appendChild(o);
    });
  }

  /* CNES pelo cadastro de estabelecimentos do proprio navegador. */
  function sugerirUnidades() {
    const lista = el("nt-lista-unidades");
    lista.innerHTML = "";
    const todos = d.cadastro && d.cadastro.listarEstabelecimentosDe ? d.cadastro.listarEstabelecimentosDe(valor("nt-mun-notif")) : [];
    todos.forEach(function (e) {
      const o = document.createElement("option");
      o.value = e.nome;
      lista.appendChild(o);
    });
    return todos;
  }

  function completarCnes() {
    const n = F().normalizar(valor("nt-unidade"));
    const achado = sugerirUnidades().filter(function (e) { return F().normalizar(e.nome) === n && e.cnes; })[0];
    if (achado && !valor("nt-cnes")) definir("nt-cnes", achado.cnes);
  }

  function aoMudar(ev) {
    const alvo = ev.target;
    reconciliarAlarme(alvo);
    reconciliarDoencas(alvo);
    U().reconciliar(FERR, alvo);
    if (alvo.id === "nt-aids-t-uf") preencherMunicipios("nt-aids-t-uf", "nt-lista-mun-t");
    if (alvo.id === "nt-aids-trat-uf") preencherMunicipios("nt-aids-trat-uf", "nt-lista-mun-trat");
    if (alvo.id === "nt-v-ocor-uf") preencherMunicipios("nt-v-ocor-uf", "nt-lista-mun-ocor");
    if (alvo.id === "nt-uf-res") preencherMunicipios("nt-uf-res", "nt-lista-mun-res");
    if (alvo.id === "nt-uf-notif") preencherMunicipios("nt-uf-notif", "nt-lista-mun-notif");
    if (alvo.id === "nt-unidade" || alvo.id === "nt-mun-notif") completarCnes();
    atualizarCondicionais();
    atualizarAlerta();
    if (guia) guia.atualizar();
  }

  /* ----------------------------------------------------------------
   * Leitura da tela do atendimento
   * ---------------------------------------------------------------- */
  function preencherSeVazio(id, v, sobrescrever) {
    if (v && (sobrescrever || !valor(id))) definir(id, v);
  }

  function aplicarVinculo(vin) {
    if (vin.uf) { preencherSeVazio("nt-uf-notif", vin.uf); preencherMunicipios("nt-uf-notif", "nt-lista-mun-notif"); }
    preencherSeVazio("nt-mun-notif", vin.municipio);
    preencherSeVazio("nt-unidade", vin.unidade);
    /* O paciente costuma morar no municipio onde e atendido: sugere, e o
     * medico corrige se nao for. */
    if (vin.uf && !valor("nt-uf-res")) {
      definir("nt-uf-res", vin.uf);
      preencherMunicipios("nt-uf-res", "nt-lista-mun-res");
      preencherSeVazio("nt-mun-res", vin.municipio);
    }
    completarCnes();
  }

  /* 12345678909 -> 123.456.789-09 (so quando sao 11 digitos). */
  function formatarCpf(cpf) {
    const x = String(cpf || "").replace(/\D/g, "");
    return x.length === 11 ? x.slice(0, 3) + "." + x.slice(3, 6) + "." + x.slice(6, 9) + "-" + x.slice(9) : String(cpf || "");
  }

  function aplicarPaciente(p, sobrescrever) {
    preencherSeVazio("nt-nome", p.nome, sobrescrever);
    preencherSeVazio("nt-nasc", p.nascimentoISO, sobrescrever);
    preencherSeVazio("nt-telefone", p.telefone, sobrescrever);
    preencherSeVazio("nt-cpf", formatarCpf(p.cpf), sobrescrever);
    preencherSeVazio("nt-mae", F().interpretarParentesco(d.dom.lerLinhasPorRotulo(["Parentesco", "Nome da Mãe", "Filiação"])), sobrescrever);
    if (p.sexo && (sobrescrever || !radio("nt-sexo"))) {
      const r = overlay.elemento.querySelector('input[name="nt-sexo"][value="' + p.sexo + '"]');
      if (r) r.checked = true;
    }
  }

  function lerDaTela(sobrescrever) {
    const p = d.dom.lerPaciente();
    const linhas = d.dom.lerLinhasPorRotulo(["Vínculos", "Vínculo"]);
    aplicarPaciente(p, sobrescrever);
    aplicarVinculo(F().interpretarVinculo(linhas));
    atualizarCondicionais();
    if (guia) guia.atualizar();
    return p;
  }

  /* ----------------------------------------------------------------
   * Fotos da lesao (Leishmaniose): ficam so em memoria ate o PDF sair
   * ---------------------------------------------------------------- */
  let fotos = []; // { bytes: Uint8Array (JPEG), url: miniatura }
  const LADO_MAX_FOTO = 1600;

  /* Qualquer formato que o navegador abra (inclusive HEIC no Safari) vira
   * JPEG reduzido: o PDF so entende JPEG/PNG e a foto de celular e enorme. */
  function lerFoto(arquivo) {
    return new Promise(function (resolve, reject) {
      const origem = URL.createObjectURL(arquivo);
      const img = new Image();
      img.onload = function () {
        const k = Math.min(1, LADO_MAX_FOTO / Math.max(img.naturalWidth, img.naturalHeight));
        const c = document.createElement("canvas");
        c.width = Math.max(1, Math.round(img.naturalWidth * k));
        c.height = Math.max(1, Math.round(img.naturalHeight * k));
        c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(origem);
        c.toBlob(function (blob) {
          if (!blob) { reject(new Error("sem imagem")); return; }
          blob.arrayBuffer().then(function (buf) {
            resolve({ bytes: new Uint8Array(buf), url: URL.createObjectURL(blob) });
          }, reject);
        }, "image/jpeg", 0.85);
      };
      img.onerror = function () { URL.revokeObjectURL(origem); reject(new Error("formato não suportado")); };
      img.src = origem;
    });
  }

  function desenharFotos() {
    const caixa = el("nt-fotos-lista");
    if (!caixa) return;
    caixa.textContent = "";
    fotos.forEach(function (f, i) {
      const wrap = document.createElement("div");
      wrap.className = "nt-foto";
      const img = document.createElement("img");
      img.src = f.url;
      img.alt = "Foto " + (i + 1) + " da lesão";
      const x = document.createElement("button");
      x.type = "button";
      x.title = "Remover esta foto";
      x.textContent = "Remover";
      x.addEventListener("click", function () {
        URL.revokeObjectURL(f.url);
        fotos.splice(i, 1);
        desenharFotos();
      });
      wrap.appendChild(img);
      wrap.appendChild(x);
      caixa.appendChild(wrap);
    });
    el("nt-fotos-add").textContent = fotos.length ? "📷 Anexar mais fotos (" + fotos.length + "/" + L().MAX_FOTOS + ")" : "📷 Anexar fotos da lesão";
  }

  function limparFotos() {
    fotos.forEach(function (f) { URL.revokeObjectURL(f.url); });
    fotos = [];
    desenharFotos();
  }

  async function aoEscolherFotos(ev) {
    const arquivos = Array.prototype.slice.call(ev.target.files || []);
    ev.target.value = "";
    let recusadas = 0;
    for (let i = 0; i < arquivos.length; i++) {
      if (fotos.length >= L().MAX_FOTOS) { recusadas++; continue; }
      try {
        fotos.push(await lerFoto(arquivos[i]));
      } catch (e) {
        recusadas++;
      }
    }
    desenharFotos();
    if (recusadas) d.core.toast(recusadas + " foto(s) não entraram: formato não suportado ou limite de " + L().MAX_FOTOS + " fotos.", 5000);
  }

  function limparForm() {
    overlay.elemento.querySelectorAll("#nt-body input, #nt-body select, #nt-body textarea").forEach(function (c) {
      if (c.type === "checkbox" || c.type === "radio") c.checked = false;
      else if (c.type !== "file") c.value = "";
    });
    definir("nt-lab-parasito", L().PADRAO_LAB.parasitologico);
    definir("nt-lab-irm", L().PADRAO_LAB.irm);
    definir("nt-lab-histo", L().PADRAO_LAB.histopatologia);
    definir("nt-aids-obito", "2");
    el("nt-c-tem-cpf").removeAttribute("data-mexido");
    limparFotos();
    el("nt-aviso-auto").style.display = "none";
    el("nt-erro").style.display = "none";
    el("nt-sucesso").style.display = "none";
    if (seletorMedico) seletorMedico.atualizar();
    atualizarCondicionais();
    atualizarAlerta();
    if (guia) guia.atualizar();
  }

  function assinatura(p) {
    return p.nome ? p.nome + "|" + (p.nascimentoISO || "") : "";
  }

  function abrirModal() {
    const p = d.dom.lerPaciente();
    const sig = assinatura(p);
    /* Outro paciente na tela: formulario novo. Nada do anterior pode
     * sobrar (sinais clinicos de uma pessoa na ficha de outra). */
    if (sig && sig !== pacienteNoFormulario) {
      limparForm();
      pacienteNoFormulario = sig;
    }
    /* Toda abertura comeca no menu das fichas — nunca onde o medico parou.
     * O que ele ja digitou continua guardado (mesmo paciente): so a tela
     * volta ao inicio. */
    ficha = "";
    mostrarTela();
    el("nt-modal").scrollTop = 0;
    lerDaTela(false);
    el("nt-inicio").max = hojeIso();
    el("nt-data-trat").max = hojeIso();
    U().IDS_DATA.forEach(function (id) { el(id).max = hojeIso(); });
    el("nt-inicio").min = diasAtras(15);
    el("nt-nasc").max = hojeIso();
    el("nt-det-unidade").open = !valor("nt-mun-notif");
    atualizarAlerta();
    overlay.abrir();
    if (raiz.MeedsSuiteTutorial) raiz.MeedsSuiteTutorial.iniciarSePrimeiraVez("notificacao", { dock: d.dock });
  }

  /* Escolha da ficha: mostra o formulario da ficha ou a tela de escolha. */
  function mostrarTela() {
    const m = el("nt-modal");
    m.setAttribute("data-tela", ficha ? "form" : "escolha");
    if (ficha) m.setAttribute("data-ficha", ficha);
    else m.removeAttribute("data-ficha");
    el("nt-titulo").textContent = ficha ? FICHAS[ficha].titulo : "Ficha de notificação";
    if (ficha) el("nt-info").textContent = FICHAS[ficha].info;
    el("nt-sucesso").style.display = "none";
    el("nt-erro").style.display = "none";
    atualizarCondicionais();
    atualizarAlerta();
    if (guia) guia.atualizar();
  }

  /* "Tem CPF?" acompanha o CPF lido enquanto o medico nao mexer nele. */
  function sincronizarTemCpf() {
    const temCpf = el("nt-c-tem-cpf");
    if (!temCpf.hasAttribute("data-mexido")) temCpf.checked = !!valor("nt-cpf");
  }

  function escolherFicha(id) {
    if (!FICHAS[id]) return;
    ficha = id;
    /* O agravo da ficha de dengue so existe nela; ao escolher "dengue" ele
     * continua em branco para o medico decidir (Dengue ou Chikungunya). */
    mostrarTela();
    lerDaTela(false);
    /* AIDS: a data do diagnostico nasce como hoje (o medico troca se o
     * diagnostico for de outro dia). */
    if (id === "aids" && !valor("nt-aids-diag")) definir("nt-aids-diag", hojeIso());
    /* COVID: notificacao nasce hoje; "Tem CPF?" acompanha o CPF lido enquanto
     * o medico nao mexer nele; o CNS so entra se a tela trouxer um valido. */
    if (id === "covid") {
      if (!valor("nt-c-data-notif")) definir("nt-c-data-notif", hojeIso());
      /* A ficha COVID nao tem "Ignorado": se a tela leu sexo I, solta o radio oculto
       * para o medico escolher M ou F (a validacao ja cobra). */
      const ign = overlay.elemento.querySelector('input[name="nt-sexo"][value="I"]');
      if (ign && ign.checked) ign.checked = false;
      sincronizarTemCpf();
      preencherCnsDaTela();
    }
    atualizarCondicionais();
    if (guia) guia.atualizar();
    overlay.elemento.querySelector("#nt-modal").scrollTop = 0;
  }

  function preencherCnsDaTela() {
    preencherSeVazio("nt-c-cns", CV().extrairCns(d.dom.lerLinhasPorRotulo(["Documentos", "CNS"]) || []));
  }

  function atualizarPaciente() {
    const p = lerDaTela(true);
    pacienteNoFormulario = assinatura(p) || pacienteNoFormulario;
    if (ficha === "covid") { sincronizarTemCpf(); preencherCnsDaTela(); atualizarCondicionais(); }
    const aviso = el("nt-aviso-auto");
    aviso.style.display = "block";
    aviso.textContent = p.nome
      ? "Dados lidos da tela. Confira antes de gerar."
      : "Não consegui ler os dados do paciente na tela. Preencha manualmente.";
    d.core.toast(p.nome ? "Paciente atualizado." : "Nada encontrado na tela.", 3000);
  }

  /* ----------------------------------------------------------------
   * Medico (opcional): so preenche o bloco "Investigador" da pagina 2
   * ---------------------------------------------------------------- */
  let seletorMedico = null;

  function montarMedicos() {
    seletorMedico = d.cadastro.montarSelect(el("nt-medico-sel"), {
      aoEscolher: function (ficha) {
        definir("nt-medico-nome", ficha ? ficha.nome : "");
        definir("nt-medico-funcao", ficha ? "Médico" + (ficha.crm ? " (CRM " + ficha.crm + ")" : "") : "");
      },
      aoPedirCadastro: function () { d.abrirCadastro(); },
    });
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

  function resolverPdfLib() {
    const escopos = [raiz];
    try { if (typeof unsafeWindow !== "undefined") escopos.push(unsafeWindow); } catch (e) { /* sem unsafeWindow */ }
    try { escopos.push(window); } catch (e) { /* sem window */ }
    try { escopos.push(globalThis); } catch (e) { /* sem globalThis */ }
    for (let i = 0; i < escopos.length; i++) {
      if (escopos[i] && escopos[i].PDFLib) return escopos[i].PDFLib;
    }
    return null;
  }

  // Bibliotecas entram apenas pelo @require verificado; nunca executar downloads.
  function garantirPdfLib() {
    const direto = resolverPdfLib();
    if (direto) return Promise.resolve(direto);
    return Promise.reject(new Error("O componente de PDF não foi carregado. Atualize o Assistente no gerenciador de scripts e recarregue o Meeds."));
  }

  function baixarPdf(bytes, nomeArquivo) {
    const url = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = nomeArquivo;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
  }

  /* FONTE UNICA do documento: o botao "Gerar" e a previa passam por aqui,
   * entao o que se ve na previa e o arquivo que sera baixado. Nao valida
   * (a previa precisa desenhar com o formulario pela metade). */
  async function produzirPdf() {
    const PDFLib = await garantirPdfLib();
    const dados = coletar();
    if (!FICHAS[ficha]) throw new Error("Escolha a ficha de notificação antes de gerar.");
    const logica = logicaDaFicha();
    const doc = await PDFLib.PDFDocument.load(b64ToBytes(raiz[FICHAS[ficha].pdf]));
    await F().aplicarNoPdf(PDFLib, doc, logica.montarOperacoes(dados, hojeIso()));
    if (ficha === "lta" && fotos.length) {
      const h = hojeIso().split("-");
      await L().anexarFotos(PDFLib, doc, fotos.map(function (f) { return { bytes: f.bytes, tipo: "jpg" }; }),
        (dados.nome || "Paciente") + " - " + h[2] + "/" + h[1] + "/" + h[0]);
    }
    const bytes = await doc.save();
    const slug = String(dados.nome || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/[^A-Z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 50);
    const doenca = ficha === "lta" ? "LEISHMANIOSE" : ficha === "aids" ? "AIDS" : ficha === "violencia" ? "VIOLENCIA" : ficha === "covid" ? "COVID19" : dados.agravo === "chikungunya" ? "CHIKUNGUNYA" : "DENGUE";
    return { bytes: bytes, filename: "NOTIFICACAO_" + doenca + "_" + (slug || "PACIENTE") + ".pdf", nome: dados.nome };
  }

  function mostrarErros(erros) {
    const caixa = el("nt-erro");
    caixa.textContent = "";
    const titulo = document.createElement("div");
    titulo.textContent = "Não consegui gerar a ficha porque " + (erros.length === 1 ? "há 1 ponto a corrigir:" : "há " + erros.length + " pontos a corrigir:");
    caixa.appendChild(titulo);
    const ul = document.createElement("ul");
    erros.forEach(function (e) {
      const li = document.createElement("li");
      li.textContent = e.mensagem;
      ul.appendChild(li);
    });
    caixa.appendChild(ul);
    caixa.style.display = "block";
    caixa.scrollIntoView({ behavior: "smooth", block: "center" });
  }

  async function gerarPdf() {
    el("nt-erro").style.display = "none";
    el("nt-sucesso").style.display = "none";
    const erros = errosAtuais();
    if (erros.length) {
      mostrarErros(erros);
      if (guia) guia.apontarPrimeiroPendente();
      return;
    }
    const botao = el("nt-gerar");
    const original = botao.textContent;
    botao.textContent = "Gerando…";
    botao.disabled = true;
    try {
      const doc = await produzirPdf();
      baixarPdf(doc.bytes, doc.filename);
      const ok = el("nt-sucesso");
      ok.textContent = "";
      const negrito = document.createElement("b");
      negrito.textContent = "Ficha gerada e baixada.";
      ok.appendChild(document.createTextNode("✅ "));
      ok.appendChild(negrito);
      ok.appendChild(document.createElement("br"));
      ok.appendChild(document.createTextNode("Arquivo: " + doc.filename + " — procure na pasta de downloads. Encaminhe à vigilância epidemiológica do município conforme o fluxo local."));
      ok.style.display = "block";
      d.core.toast("Pronto — ficha de notificação baixada.", 5000);
    } catch (e) {
      const msg = e && e.message ? e.message : "";
      mostrarErros([{ mensagem: /pdf-lib|componente|rede/i.test(msg)
        ? raiz.MeedsSuiteMensagens.BIBLIOTECA_NAO_CARREGOU("pdf-lib", msg)
        : raiz.MeedsSuiteMensagens.erroTecnico("gerar o PDF", "o programa encontrou um problema ao montar o arquivo",
          "Confira os campos e tente de novo. Se repetir, avise o administrador com a mensagem entre parênteses.", msg) }]);
    } finally {
      botao.textContent = original;
      botao.disabled = false;
    }
  }

  /* ----------------------------------------------------------------
   * Montagem
   * ---------------------------------------------------------------- */
  function montarGuia() {
    guia = raiz.MeedsSuiteGuia.criar({
      aplicaveis: aplicaveis,
      faltando: faltando,
      elementoDe: function (c) { return el(c.id); },
    });
    el("nt-form").insertBefore(guia.elemento, el("nt-form").firstChild);
    guia.atualizar();
  }

  function montarUI() {
    overlay = d.dock.criarOverlay({ estilo: CSS, html: HTML });
    el("nt-fechar").addEventListener("click", overlay.fechar);
    el("nt-atualizar").addEventListener("click", atualizarPaciente);
    el("nt-aids-trat-usar").addEventListener("click", function () {
      definir("nt-aids-trat-uf", valor("nt-uf-notif"));
      preencherMunicipios("nt-aids-trat-uf", "nt-lista-mun-trat");
      definir("nt-aids-trat-mun", valor("nt-mun-notif"));
      definir("nt-aids-trat-unid", valor("nt-unidade"));
      atualizarCondicionais();
      if (guia) guia.atualizar();
    });
    el("nt-v-copiar-res").addEventListener("click", function () {
      definir("nt-v-ocor-uf", valor("nt-uf-res"));
      preencherMunicipios("nt-v-ocor-uf", "nt-lista-mun-ocor");
      definir("nt-v-ocor-mun", valor("nt-mun-res"));
      definir("nt-v-ocor-bairro", valor("nt-bairro"));
      definir("nt-v-ocor-logr", valor("nt-logradouro"));
      definir("nt-v-ocor-num", valor("nt-numero"));
      definir("nt-v-ocor-compl", valor("nt-complemento"));
      definir("nt-v-ocor-ref", valor("nt-referencia"));
      definir("nt-v-ocor-zona", valor("nt-zona"));
      atualizarCondicionais();
      if (guia) guia.atualizar();
    });
    definir("nt-aids-obito", "2");
    el("nt-fotos-add").addEventListener("click", function () { el("nt-fotos-arq").click(); });
    el("nt-fotos-arq").addEventListener("change", aoEscolherFotos);
    el("nt-trocar").addEventListener("click", function () { ficha = ""; mostrarTela(); });
    overlay.elemento.querySelectorAll(".nt-cartao").forEach(function (b) {
      b.addEventListener("click", function () { escolherFicha(b.getAttribute("data-ficha")); });
    });
    el("nt-gerar").addEventListener("click", gerarPdf);
    el("nt-limpar").addEventListener("click", function () { raiz.MeedsSuiteConfirmar.limparCampos(limparForm); });
    ["input", "change"].forEach(function (tipo) { el("nt-modal").addEventListener(tipo, aoMudar); });
    montarMedicos();
    montarGuia();
    atualizarCondicionais();
  }

  if (raiz.MeedsSuiteTutorial) {
    raiz.MeedsSuiteTutorial.registrar("notificacao", {
      titulo: "Ficha de notificação",
      passos: [
        { icone: "📋", titulo: "O que esta função faz",
          texto: "Preenche a ficha de investigação do SINAN por cima do PDF oficial, na primeira consulta: Dengue e Febre de Chikungunya, Leishmaniose Tegumentar Americana, Violência interpessoal/autoprovocada, AIDS (13 anos ou mais) ou COVID-19 (síndrome gripal, ficha do e-SUS Notifica). Você escolhe a ficha pelo desenho e o nome. Exames, tratamento, classificação final e encerramento ficam em branco para a vigilância epidemiológica." },
        { icone: "🩺", titulo: "O que você precisa informar",
          texto: "Dengue/Chikungunya: a doença suspeita, o início dos sintomas (no máximo 15 dias atrás), ao menos um sinal clínico, a confirmação das doenças pré-existentes e a dos sinais de alarme e de gravidade. Leishmaniose: a forma clínica (cutânea ou mucosa) e o tipo de entrada; se iniciou o tratamento, também a droga e o peso. AIDS: os campos obrigatórios do instrumento do SINAN (transmissão, exame de HIV, critérios e critério óbito). Violência: a data e o local da ocorrência, os tipos de violência e os meios de agressão, o provável autor e o encaminhamento; onde a ficha pede 1-Sim/2-Não, você marca o que houve ou confirma “Ignorado”/“Nenhum”. COVID-19: a data da notificação (já vem com hoje), o início dos sintomas, os sintomas e, se houver, as condições; os quatro Sim/Não são interruptores e o CNS entra se a tela trouxer um válido. Na Leishmaniose dá para anexar fotos da lesão, que vão no final do PDF. Nome, nascimento, sexo, CPF e telefone vêm da tela do atendimento; confira. O CPF é sempre o número do paciente na ficha." },
        { icone: "🚨", titulo: "Sinais de alarme (dengue)",
          texto: "Marque os sinais presentes ou escolha “Sem sinais de alarme nem de gravidade”. Se houver algum sinal, aparece um aviso vermelho: oriente o deslocamento imediato a um serviço de pronto atendimento presencial." },
        { icone: "📍", titulo: "Onde o paciente mora",
          texto: "A vigilância age no município de residência, não onde o médico está. O município vem sugerido pela tela; troque se for outro. Escolha da lista para o código do IBGE entrar sozinho." },
        { icone: "💾", titulo: "Gerar",
          texto: "“Gerar e baixar PDF” recusa e aponta o que falta. A ficha baixada deve seguir para a vigilância do município pelo fluxo local. Nada do formulário fica gravado neste computador." },
      ],
    });
  }

  raiz.MeedsSuite.registerModule({
    id: "notificacao",
    nome: "Ficha de notificação",
    descricao: "Gera a ficha de investigação do SINAN (Dengue e Febre de Chikungunya; Leishmaniose Tegumentar Americana; AIDS; Violência interpessoal/autoprovocada) e a do e-SUS Notifica para COVID-19 na primeira consulta, com validação dos campos obrigatórios.",
    versao: "1.3.0",
    configPadrao: {},
    temBotao: true,
    assinaturasRede: [],

    start: function (deps) {
      d = deps;
      montarUI();

      function anunciarPreview() {
        deps.publicarEvento("preview:registrar-gerador", {
          id: "notificacao",
          nome: "Ficha de notificação",
          seletorModal: "#nt-modal",
          overlay: overlay,
          produzirPdf: produzirPdf,
        });
      }
      anunciarPreview();
      deps.assinarEvento("preview:pronto", function () {
        anunciarPreview();
        return true;
      });

      deps.aoMudarCadastro(function () {
        if (seletorMedico) seletorMedico.atualizar();
      });
      deps.aoClicarBotao(abrirModal);
      if (typeof deps.aoIniciarTutorial === "function") {
        deps.aoIniciarTutorial(function () {
          if (raiz.MeedsSuiteTutorial) raiz.MeedsSuiteTutorial.iniciar("notificacao", { dock: d.dock });
        });
      }
    },

    stop: function () {
      limparFotos();
      if (overlay) { overlay.remover(); overlay = null; }
      guia = null;
      seletorMedico = null;
      pacienteNoFormulario = "";
      d = null;
    },
  });
})(typeof unsafeWindow !== "undefined" ? unsafeWindow : typeof window !== "undefined" ? window : globalThis);
