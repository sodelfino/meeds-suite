/* ------------------------------------------------------------------
 * modules/amoxiclav-para-de-minas/ficha.js — regras e PDF do formulario
 * ------------------------------------------------------------------
 * FORMULARIO PARA SOLICITACAO DE AMOXICILINA 50 mg/mL + CLAVULANATO DE
 * POTASSIO 12,5 mg/mL - frasco 75 mL (SMS de Para de Minas). A farmacia
 * municipal so dispensa a suspensao com ele preenchido por completo,
 * junto com a receita (duas vias em receituario branco). O comprimido
 * segue o fluxo normal.
 *
 * Sem DOM: o que e obrigatorio e onde cada valor cai no PDF ficam aqui,
 * testados em Node (tests/amoxiclav-para-de-minas.test.js).
 *
 * O PDF oficial nao tem campos editaveis: o texto e desenhado por cima,
 * nas coordenadas medidas com `pdftotext -bbox` (A4, 596 x 842 pt). As
 * duas paginas sao a mesma ficha (vias); a 2a esta < 1 pt deslocada, o
 * que nao aparece no papel, entao as duas usam as mesmas coordenadas.
 * O quadro "PARA USO EXCLUSIVO DA FARMACIA" e as assinaturas ficam em
 * branco.
 * ------------------------------------------------------------------ */
(function (raiz) {
  "use strict";

  const ALTURA = 842;

  const INDICACOES = [
    { id: "pac", rotulo: "Pneumonia adquirida na comunidade (comorbidades e/ou uso de antibiótico nos últimos 3 meses)", topo: 200.7 },
    { id: "broncoaspirativa", rotulo: "Pneumonia broncoaspirativa", topo: 215.3 },
    { id: "mordedura", rotulo: "Profilaxia de mordedura de animais", topo: 229.8 },
    { id: "itu", rotulo: "Infecção do trato urinário", topo: 244.4 },
    { id: "pielonefrite", rotulo: "Pielonefrite", topo: 259.0 },
    { id: "odontogenica", rotulo: "Infecção bucal ou odontogênica", topo: 273.5 },
    { id: "faringite", rotulo: "Faringite/Amigdalite purulenta (2ª escolha)", topo: 288.1 },
    { id: "sinusite", rotulo: "Sinusite bacteriana (sintomas por mais de 7 dias, com dor facial e secreção nasal purulenta)", topo: 302.6 },
    { id: "otite", rotulo: "Otite média aguda (falha da 1ª escolha)", topo: 317.2 },
    { id: "pe-diabetico", rotulo: "Pé diabético", topo: 331.8 },
    { id: "antibiograma", rotulo: "Antibiograma com microrganismo sensível", topo: 346.3 },
    { id: "outros", rotulo: "Outros", topo: 360.9 },
  ];

  /* Linhas de texto: x inicial, x final e a base (yMax do pdftotext) do
   * sublinhado. Campos de duas linhas continuam na segunda. */
  const LINHAS = {
    nome: [{ x: 117, ate: 532, base: 162.9 }],
    nascimento: [{ x: 137, ate: 238, base: 177.5 }],
    peso: [{ x: 284, ate: 335, base: 177.5 }],
    outros: [{ x: 88, ate: 541, base: 372.7 }],
    antibioticoAnterior: [{ x: 282, ate: 521, base: 408.8 }, { x: 38, ate: 519, base: 424.3 }],
    cultura: [{ x: 195, ate: 522, base: 439.9 }, { x: 38, ate: 519, base: 455.4 }],
    alergiaQual: [{ x: 173, ate: 528, base: 486.5 }],
    unidade: [{ x: 137, ate: 357, base: 587.1 }],
  };
  // como o medico ve cada campo, para a mensagem de "nao cabe"
  const ROTULOS = {
    nome: "Nome completo", nascimento: "Data de nascimento", peso: "Peso", outros: "Outra indicação",
    antibioticoAnterior: "Antibiótico utilizado anteriormente", cultura: "Resultado da cultura/antibiograma",
    alergiaQual: "Alergia — qual(is)", unidade: "Unidade de origem",
  };
  /* Carimbo do prescritor (nome + conselho), centrado sobre a linha de
   * assinatura — o medico assina por cima, como sobre um carimbo. */
  const CARIMBO = { de: 179.3, ate: 421.2, base: 557.2 };
  const CAIXA_ALERGIA ={ nao: { x: 36.2, topo: 474.7 }, sim: { x: 90.5, topo: 474.7 } };
  const DATA = { base: 587.1, dia: [416.7, 433.2], mes: [441.8, 458.3], ano: [466.8, 499.8] };
  const TAMANHOS = [10, 9, 8, 7];

  function texto(v) { return String(v == null ? "" : v).replace(/\s+/g, " ").trim(); }

  /* Helvetica padrao do PDF so codifica WinAnsi (Latin-1 + travessoes,
   * aspas curvas, reticencias, marcador): fora disso, tira o acento (NFD)
   * ou descarta — nunca deixa a geracao explodir. */
  function saneaTexto(v) {
    return texto(v).replace(/[^\x20-\x7E\xA0-\xFF–—‘’“”•…]/g, function (c) {
      const base = c.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
      return /^[\x20-\x7E\xA0-\xFF]$/.test(base) ? base : "";
    });
  }

  function ddmmaaaa(iso) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(texto(iso));
    return m ? m[3] + "/" + m[2] + "/" + m[1] : "";
  }

  function pesoValido(v) {
    const n = Number(texto(v).replace(",", "."));
    return isFinite(n) && n > 0 && n <= 300;
  }

  /* Quebra o texto nas linhas do campo, no maior tamanho de letra que
   * couber. null = nao cabe nem em 7 pt. medir(texto, tamanho) -> largura. */
  function distribuir(valor, linhas, medir) {
    const palavras = saneaTexto(valor).split(" ").filter(Boolean);
    if (!palavras.length) return { tamanho: TAMANHOS[0], linhas: [] };
    for (let t = 0; t < TAMANHOS.length; t++) {
      const tam = TAMANHOS[t];
      const saida = [];
      let i = 0;
      for (let l = 0; l < linhas.length && i < palavras.length; l++) {
        const largura = linhas[l].ate - linhas[l].x;
        let atual = palavras[i];
        if (medir(atual, tam) > largura) break;
        i++;
        while (i < palavras.length && medir(atual + " " + palavras[i], tam) <= largura) atual += " " + palavras[i++];
        saida.push(atual);
      }
      if (i === palavras.length) return { tamanho: tam, linhas: saida };
    }
    return null;
  }

  function validar(d, hojeIso, medir) {
    const erros = [];
    function erro(campo, mensagem) { erros.push({ campo: campo, mensagem: mensagem }); }
    if (!texto(d.nome)) erro("nome", "Falta o nome completo do paciente. Clique em “Atualizar paciente” ou digite.");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(texto(d.nascimento))) erro("nascimento", "Falta a data de nascimento do paciente.");
    else if (hojeIso && d.nascimento > hojeIso) erro("nascimento", "A data de nascimento está no futuro. Confira.");
    if (!texto(d.peso)) erro("peso", "Falta o peso do paciente (em kg) — a dose da suspensão depende dele.");
    else if (!pesoValido(d.peso)) erro("peso", "O peso não parece válido. Use só o número em kg, ex.: 18,5.");
    const ind = Array.isArray(d.indicacoes) ? d.indicacoes : [];
    if (!ind.length) erro("indicacoes", "Marque ao menos uma indicação clínica.");
    if (ind.indexOf("outros") !== -1 && !texto(d.outros)) erro("outros", "Você marcou “Outros”: escreva qual é a indicação.");
    if (d.alergia !== "nao" && d.alergia !== "sim") erro("alergia", "Informe se há alergia conhecida a antimicrobianos (Não ou Sim).");
    if (d.alergia === "sim" && !texto(d.alergiaQual)) erro("alergiaQual", "Você marcou alergia: escreva a qual(is) antimicrobiano(s).");
    if (!texto(d.unidade)) erro("unidade", "Falta a unidade de origem (UBS do atendimento).");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(texto(d.data))) erro("data", "Falta a data do formulário.");
    else if (hojeIso && d.data > hojeIso) erro("data", "A data do formulário está no futuro. Use a de hoje.");
    if (typeof medir === "function") {
      Object.keys(LINHAS).forEach(function (campo) {
        if (texto(d[campo]) && !distribuir(d[campo], LINHAS[campo], medir)) {
          erro(campo, "O texto de “" + ROTULOS[campo] + "” não cabe no espaço do formulário. Resuma.");
        }
      });
    }
    return erros;
  }

  /* Desenha nas duas vias. fonte: Helvetica embutida pelo chamador. */
  function preencherPdf(PDFLib, doc, d, fonte, negrito) {
    const tinta = PDFLib.rgb(0.05, 0.1, 0.35);
    function medir(t, tam) { return fonte.widthOfTextAtSize(t, tam); }
    function y(base) { return ALTURA - base + 4; }
    function marcar(pg, x, topo) {
      const tam = 10;
      pg.drawText("X", { x: x + 5.5 - negrito.widthOfTextAtSize("X", tam) / 2, y: ALTURA - topo - 8.6, size: tam, font: negrito, color: tinta });
    }
    function centro(pg, t, faixa, base) {
      const tam = 10;
      pg.drawText(t, { x: (faixa[0] + faixa[1]) / 2 - fonte.widthOfTextAtSize(t, tam) / 2, y: y(base), size: tam, font: fonte, color: tinta });
    }
    const valores = Object.assign({}, d, { nascimento: ddmmaaaa(d.nascimento), peso: texto(d.peso).replace(".", ",") });
    doc.getPages().forEach(function (pg) {
      Object.keys(LINHAS).forEach(function (campo) {
        if (campo === "outros" && (d.indicacoes || []).indexOf("outros") === -1) return;
        if (campo === "alergiaQual" && d.alergia !== "sim") return;
        const r = distribuir(valores[campo], LINHAS[campo], medir);
        if (!r) throw new Error("texto longo demais em " + campo);
        r.linhas.forEach(function (linha, i) {
          pg.drawText(linha, { x: LINHAS[campo][i].x, y: y(LINHAS[campo][i].base), size: r.tamanho, font: fonte, color: tinta });
        });
      });
      INDICACOES.forEach(function (ind) {
        if ((d.indicacoes || []).indexOf(ind.id) !== -1) marcar(pg, 36.2, ind.topo);
      });
      if (CAIXA_ALERGIA[d.alergia]) marcar(pg, CAIXA_ALERGIA[d.alergia].x, CAIXA_ALERGIA[d.alergia].topo);
      const carimbo = saneaTexto(d.medico);
      if (carimbo) {
        let tam = 9;
        while (tam > 6 && fonte.widthOfTextAtSize(carimbo, tam) > CARIMBO.ate - CARIMBO.de) tam--;
        pg.drawText(carimbo, { x: (CARIMBO.de + CARIMBO.ate) / 2 - fonte.widthOfTextAtSize(carimbo, tam) / 2, y: y(CARIMBO.base), size: tam, font: fonte, color: tinta });
      }
      const data = ddmmaaaa(d.data).split("/");
      if (data.length === 3) {
        centro(pg, data[0], DATA.dia, DATA.base);
        centro(pg, data[1], DATA.mes, DATA.base);
        centro(pg, data[2], DATA.ano, DATA.base);
      }
    });
  }

  /* Carimbo a partir de GET /api/v1/atendimento/<id> (formato visto no Jam
   * de 02/12/2026: gestaoHorario.profissional { nome, numeroConselho,
   * ufConselho, conselho.sigla }). "" se faltar o nome. */
  function carimboDoAtendimento(at) {
    const p = at && ((at.gestaoHorario && at.gestaoHorario.profissional) || at.profissional);
    if (!p || !texto(p.nome)) return "";
    const sigla = texto(p.conselho && p.conselho.sigla) || "CRM";
    const numero = texto(p.numeroConselho);
    return texto(p.nome) + (numero ? " — " + sigla + " " + numero + (texto(p.ufConselho) ? "/" + texto(p.ufConselho) : "") : "");
  }

  /* Peso a partir de GET /api/v1/sinais-vitais/atendimento/<id>. No Jam a
   * resposta veio vazia ([]), entao o formato do registro nao foi visto:
   * procura qualquer chave "peso*" com numero plausivel, e fica com a do
   * ULTIMO registro (o mais recente). shortcut: busca por nome de chave;
   * trocar pelo campo exato quando houver uma resposta real com peso. */
  function pesoDosSinaisVitais(json) {
    let achado = "";
    (function andar(o) {
      if (!o || typeof o !== "object") return;
      Object.keys(o).forEach(function (k) {
        const v = o[k];
        if (/^peso/i.test(k) && (typeof v === "number" || typeof v === "string") && pesoValido(v)) achado = texto(v).replace(".", ",");
        else if (v && typeof v === "object") andar(v);
      });
    })(json);
    return achado;
  }

  /* Unidade de origem a partir das linhas do "Vinculos": a cidade vem como
   * "PARÁ DE MINAS-MG" (sem espaco no hifen, Jam de 02/12/2026), "MACAÉ -
   * RJ" ou "PREFEITURA MUNICIPAL DE ..."; a unidade e a outra linha. */
  function unidadeDasLinhas(linhas) {
    for (let i = 0; i < (linhas || []).length; i++) {
      const t = texto(linhas[i]);
      if (t && !/[-–]\s*[A-Za-z]{2}$/.test(t) && !/^prefeitura\s/i.test(t)) return t;
    }
    return "";
  }

  raiz.MeedsAmoxiclavPdm = {
    unidadeDasLinhas: unidadeDasLinhas,
    carimboDoAtendimento: carimboDoAtendimento,
    pesoDosSinaisVitais: pesoDosSinaisVitais,
    INDICACOES: INDICACOES,
    LINHAS: LINHAS,
    validar: validar,
    distribuir: distribuir,
    preencherPdf: preencherPdf,
    saneaTexto: saneaTexto,
    ddmmaaaa: ddmmaaaa,
  };
})(typeof unsafeWindow !== "undefined" ? unsafeWindow : typeof window !== "undefined" ? window : globalThis);
