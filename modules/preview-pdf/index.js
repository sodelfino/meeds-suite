/* ------------------------------------------------------------------
 * modules/preview-pdf/index.js — pré-visualização do documento
 * ------------------------------------------------------------------
 * O QUE MOSTRA
 * O PDF de verdade, ao lado do formulário, atualizado enquanto o médico
 * preenche. Não é um esboço nem uma imitação em HTML: o painel exibe o
 * mesmo arquivo que o botão "Gerar" produz.
 *
 * FONTE ÚNICA DE VERDADE
 * Cada gerador anuncia a própria função `produzirPdf()` pelo barramento
 * (`preview:registrar-gerador`). O preview chama ESSA função — a mesma
 * que o botão do médico usa. Não existe layout paralelo aqui: se alguém
 * mudar uma coordenada no gerador, a prévia muda junto, porque é o
 * mesmo desenho.
 *
 * A única diferença deliberada é a validação: `gerarPdf()` recusa campos
 * obrigatórios vazios, e a prévia precisa desenhar mesmo pela metade —
 * é para isso que ela serve.
 *
 * PRIVACIDADE
 * A prévia mostra dado de paciente, então é tratada como tela clínica:
 * nada vai para a rede, nada é gravado em disco, nada aparece no
 * console. O `blob:` anterior é revogado antes de cada nova prévia, e
 * tudo é limpo ao fechar o painel, ao trocar de gerador, depois de um
 * tempo parado e ao desligar o módulo.
 *
 * POR QUE IFRAME, E NÃO CANVAS
 * O `<iframe>` com `blob:` usa o visualizador de PDF do próprio
 * navegador — o médico vê literalmente o arquivo, com o mesmo motor que
 * vai imprimi-lo. O preço é que esse visualizador não expõe a posição de
 * rolagem à página: dá para preservar a PÁGINA e o ZOOM (pelo fragmento
 * `#page=N&zoom=Z`), não o ponto exato dentro dela. Ver
 * docs/VIABILIDADE-PREVIEW.md.
 * ------------------------------------------------------------------ */
(function (raiz) {
  "use strict";

  // Log pelo adaptador (core/log.js); console direto so se o arquivo rodar sozinho.
  const LOG = raiz.MeedsSuiteLog || raiz.console || console;

  const DEBOUNCE_MS = 700;          // dentro da faixa de 600 a 800 pedida
  let LARGURA_MINIMA = 1100;      // abaixo disso o painel não é oferecido
  const INATIVIDADE_MS = 10 * 60000; // 10 min parado: limpa a prévia da tela
  const LARGURA_PADRAO = 460;
  const LARGURA_MIN = 320;
  const LARGURA_MAX = 900;

  let d = null;
  let geradores = {};   // id -> { ficha, elementos, estado }
  let estiloGlobal = null;

  const CSS = [
    /* o modal do gerador e o painel viram colunas de uma mesma linha */
    ".pv-linha { display:flex; align-items:stretch; gap:14px; width:100%; justify-content:center; }",
    ".pv-painel { display:flex; flex-direction:column; background:#fff; border-radius:6px; box-shadow:0 8px 24px rgba(15,23,42,.2); overflow:hidden; flex-shrink:0; }",
    ".pv-painel[hidden] { display:none; }",
    ".pv-topo { background:var(--ms-tinta); color:#fff; padding:11px 14px; display:flex; align-items:center; justify-content:space-between; gap:10px; flex-shrink:0; }",
    ".pv-titulo { font-size:13px; font-weight:700; }",
    ".pv-estado { font-size:11px; opacity:.85; margin-top:1px; min-height:13px; }",
    ".pv-acoes { display:flex; align-items:center; gap:6px; }",
    ".pv-bt { background:rgba(255,255,255,.18); border:none; color:#fff; border-radius:6px; cursor:pointer; font-size:11px; font-weight:700; font-family:inherit; padding:5px 8px; }",
    ".pv-bt:hover { background:rgba(255,255,255,.32); }",
    ".pv-bt[disabled] { opacity:.4; cursor:default; }",
    ".pv-quadro { flex:1; border:none; width:100%; background:#525659; }",
    ".pv-vazio { flex:1; display:flex; align-items:center; justify-content:center; text-align:center; padding:24px; font-size:13px; color:var(--ms-texto-3); line-height:1.6; background:#f7f9fb; }",

    /* botao que abre/fecha, dentro do cabecalho do gerador */
    ".pv-alternar { background:rgba(255,255,255,.2); border:none; color:#fff; border-radius:14px; padding:5px 10px; font-size:11px; font-weight:700; font-family:inherit; cursor:pointer; }",
    ".pv-alternar:hover { background:rgba(255,255,255,.34); }",
    ".pv-alternar[aria-pressed='true'] { background:#fff; color:var(--ms-tinta-escura); }",

    /* alca de redimensionamento */
    ".pv-alca { width:6px; cursor:col-resize; background:transparent; flex-shrink:0; align-self:stretch; border-radius:6px; }",
    ".pv-alca:hover, .pv-alca.pv-arrastando { background:rgba(255,255,255,.5); }",
  ].join("\n");

  /* ------------------------------------------------------------------
   * ESTADO LEMBRADO (aberto/fechado e largura), por gerador
   * ------------------------------------------------------------------
   * LIGADA por padrão. A regra anterior era o contrário — "quem abre um
   * laudo pela primeira vez quer preencher, não olhar um documento em
   * branco" —, e ela estava errada sobre o que custa caro. O documento
   * em branco incomoda por dois segundos; o erro que só aparece no PDF
   * assinado custa o laudo inteiro, e a prévia é justamente o que mostra
   * o campo trocado ANTES de virar papel.
   *
   * Continua sendo escolha do médico: fechar uma vez fica fechado
   * naquele gerador, para sempre. O que mudou foi de que lado ele começa
   * — e começar vendo o documento é o que serve a quem ainda não conhece
   * o formulário de cor.
   * ------------------------------------------------------------------ */
  /* ------------------------------------------------------------------
   * VIRADA DO PADRAO (uma vez so)
   * ------------------------------------------------------------------
   * Inverter o padrao na v2.29 nao bastou: quem ja tinha fechado a
   * previa alguma vez tinha `aberto:false` gravado, e continuava vendo o
   * comportamento antigo — inclusive quem fechou por engano, ou fechou
   * numa tela estreita meses atras. Do lado de fora parecia que a
   * mudanca nao tinha saido.
   *
   * Esta migracao apaga UMA VEZ a preferencia de aberto/fechado, para
   * todo mundo comecar do padrao novo. Largura e zoom nao sao tocados —
   * esses o medico ajustou de proposito. Depois disso, fechar volta a
   * valer para sempre.
   * ------------------------------------------------------------------ */
  const MARCA_VIRADA = "previa_padrao_invertido";

  function virarPadraoUmaVez() {
    if (d.storage.ler(MARCA_VIRADA, false) === true) return;
    const todas = d.storage.ler("paineis", {}) || {};
    Object.keys(todas).forEach(function (id) {
      if (todas[id] && typeof todas[id] === "object") delete todas[id].aberto;
    });
    d.storage.gravar("paineis", todas);
    d.storage.gravar(MARCA_VIRADA, true);
    LOG.debug("[Assistente Meeds] previa: preferencia antiga de aberto/fechado zerada uma vez.");
  }

  function lerPreferencia(id) {
    const todas = d.storage.ler("paineis", {}) || {};
    const p = todas[id] || {};
    return {
      /* `!== false` e nao `=== true`: sem preferencia gravada, abre. */
      aberto: p.aberto !== false,
      largura: Math.min(LARGURA_MAX, Math.max(LARGURA_MIN, Number(p.largura) || LARGURA_PADRAO)),
      zoom: p.zoom || "page-width",
    };
  }

  function gravarPreferencia(id, mudanca) {
    d.storage.atualizar("paineis", {}, function (guardado) {
      const todas = guardado || {};
      todas[id] = Object.assign({}, todas[id] || {}, mudanca);
      return todas;
    });
  }

  /* ------------------------------------------------------------------
   * iPad / iPhone
   * ------------------------------------------------------------------
   * O Safari do iOS nao exibe PDF dentro de <iframe> de forma
   * confiavel: costuma mostrar so a primeira pagina, ou um quadro em
   * branco. Um painel em branco e pior do que painel nenhum — o medico
   * fica achando que travou. Por isso a previa nao e oferecida ali.
   *
   * O resto do Assistente funciona normalmente no iPad; e so esta funcao
   * que depende do visualizador embutido.
   *
   * SE VOCE TESTOU NO SEU iPAD E A PREVIA APARECE: troque a linha abaixo
   * para `return false;` e rode `npm run build`. Nada mais precisa mudar.
   *
   * iPadOS 13+ se identifica como Mac no userAgent; o que separa os dois
   * e ter mais de um ponto de toque. */
  function ehIOS() {
    const ua = navigator.userAgent || "";
    if (/Windows|Android/.test(ua)) return false;
    const pareceApple = /iPad|iPhone|iPod|Macintosh/.test(ua);
    return pareceApple && (navigator.maxTouchPoints || 0) > 1;
  }

  function cabe() {
    if (ehIOS()) return false;
    return raiz.innerWidth >= LARGURA_MINIMA;
  }

  /* ------------------------------------------------------------------
   * ACOPLAMENTO A UM GERADOR
   * ------------------------------------------------------------------ */
  function registrarGerador(ficha) {
    if (!ficha || !ficha.id || geradores[ficha.id]) return false;

    const modal = ficha.overlay && ficha.overlay.$(ficha.seletorModal);
    if (!modal) return false;

    const pref = lerPreferencia(ficha.id);

    /* O modal passa a ser a primeira coluna de uma linha; o painel é a
     * segunda. Com o painel fechado, a linha tem uma coluna só e o
     * formulário fica exatamente como era. */
    const linha = document.createElement("div");
    linha.className = "pv-linha";
    modal.parentNode.insertBefore(linha, modal);
    linha.appendChild(modal);

    const alca = document.createElement("div");
    alca.className = "pv-alca";
    alca.hidden = true;
    linha.appendChild(alca);

    const painel = document.createElement("div");
    painel.className = "pv-painel";
    painel.hidden = true;
    painel.style.width = pref.largura + "px";
    painel.innerHTML =
      '<div class="pv-topo">' +
      "  <div><div class=\"pv-titulo\">Prévia do documento</div>" +
      '  <div class="pv-estado"></div></div>' +
      '  <div class="pv-acoes">' +
      '    <button type="button" class="pv-bt" data-zoom="menos" title="Diminuir a prévia" aria-label="Diminuir a prévia">&minus;</button>' +
      '    <button type="button" class="pv-bt" data-zoom="mais" title="Aumentar a prévia" aria-label="Aumentar a prévia">+</button>' +
      '    <button type="button" class="pv-bt" data-fechar title="Fechar a prévia">&#10005;</button>' +
      "  </div>" +
      "</div>" +
      '<div class="pv-vazio">Preencha o formulário para ver a prévia aqui.</div>';
    linha.appendChild(painel);

    /* Botão de abrir/fechar, no cabeçalho do próprio gerador — não é um
     * botão novo no dock. */
    const alternar = document.createElement("button");
    alternar.type = "button";
    alternar.className = "pv-alternar";
    alternar.setAttribute("aria-pressed", "false");
    alternar.textContent = "👁 Prévia";
    alternar.title = "Ver o documento enquanto preenche";
    const cabecalho = modal.querySelector(".msc-acoes") || modal.firstElementChild;
    if (cabecalho) cabecalho.insertBefore(alternar, cabecalho.firstChild);

    const g = {
      ficha: ficha,
      modal: modal,
      linha: linha,
      painel: painel,
      alca: alca,
      alternar: alternar,
      quadro: null,
      urlAtual: null,
      timerDebounce: null,
      timerInatividade: null,
      geracao: 0,
      assinaturaAnterior: null,
      aberto: false,
      largura: pref.largura,
      zoom: pref.zoom,
      pagina: 1,
      handlers: {},
      medidas: [],
      renderizacoes: 0,
    };
    geradores[ficha.id] = g;

    alternar.addEventListener("click", function () {
      definirAberto(g, !g.aberto);
    });
    painel.querySelector("[data-fechar]").addEventListener("click", function () {
      definirAberto(g, false);
    });
    painel.querySelector('[data-zoom="mais"]').addEventListener("click", function () {
      mudarZoom(g, 1);
    });
    painel.querySelector('[data-zoom="menos"]').addEventListener("click", function () {
      mudarZoom(g, -1);
    });

    /* Mudança em qualquer campo do formulário agenda uma prévia. Um
     * ouvinte só, delegado no modal — não um por campo. */
    g.handlers.mudou = function () {
      agendar(g);
    };
    modal.addEventListener("input", g.handlers.mudou);
    modal.addEventListener("change", g.handlers.mudou);

    ligarRedimensionamento(g);

    /* A preferência é lembrada, mas só vale se a tela couber. */
    if (pref.aberto && cabe()) definirAberto(g, true, true);
    atualizarDisponibilidade(g);

    return true;
  }

  function atualizarDisponibilidade(g) {
    const disponivel = cabe();
    g.alternar.hidden = !disponivel;
    if (!disponivel && g.aberto) definirAberto(g, false, true);
  }

  function definirAberto(g, aberto, semGravar) {
    g.aberto = !!aberto;
    g.painel.hidden = !g.aberto;
    g.alca.hidden = !g.aberto;
    g.alternar.setAttribute("aria-pressed", String(g.aberto));
    if (!semGravar) gravarPreferencia(g.ficha.id, { aberto: g.aberto });

    if (g.aberto) {
      agendar(g, true);
    } else {
      /* Fechar limpa de verdade: o dado de paciente sai da tela e o blob
       * é revogado. Não fica um documento pendurado em memória. */
      limparPrevia(g);
    }
  }

  function mudarZoom(g, direcao) {
    const escala = ["page-fit", "50", "75", "100", "125", "150", "200"];
    let atual = escala.indexOf(String(g.zoom));
    if (atual === -1) atual = 3;
    const novo = Math.min(escala.length - 1, Math.max(0, atual + direcao));
    g.zoom = escala[novo];
    gravarPreferencia(g.ficha.id, { zoom: g.zoom });
    if (g.quadro && g.urlAtual) g.quadro.src = enderecoComVista(g);
  }

  function enderecoComVista(g) {
    /* O visualizador nativo aceita página e zoom pelo fragmento. É o que
     * dá para preservar entre re-renderizações. */
    return g.urlAtual + "#page=" + g.pagina + "&zoom=" + g.zoom + "&toolbar=1";
  }

  function ligarRedimensionamento(g) {
    let arrastando = false;
    let xInicial = 0;
    let larguraInicial = 0;

    g.handlers.mouseDown = function (ev) {
      arrastando = true;
      xInicial = ev.clientX;
      larguraInicial = g.painel.getBoundingClientRect().width;
      g.alca.classList.add("pv-arrastando");
      ev.preventDefault();
    };
    g.handlers.mouseMove = function (ev) {
      if (!arrastando) return;
      const nova = Math.min(LARGURA_MAX, Math.max(LARGURA_MIN, larguraInicial - (ev.clientX - xInicial)));
      g.largura = Math.round(nova);
      g.painel.style.width = g.largura + "px";
    };
    g.handlers.mouseUp = function () {
      if (!arrastando) return;
      arrastando = false;
      g.alca.classList.remove("pv-arrastando");
      gravarPreferencia(g.ficha.id, { largura: g.largura });
    };

    g.alca.addEventListener("mousedown", g.handlers.mouseDown);
    raiz.addEventListener("mousemove", g.handlers.mouseMove);
    raiz.addEventListener("mouseup", g.handlers.mouseUp);
  }

  /* ------------------------------------------------------------------
   * AGENDAMENTO — o que evita a digitação engasgar
   * ------------------------------------------------------------------ */
  function assinaturaDoFormulario(g) {
    const partes = [];
    g.modal.querySelectorAll("input, select, textarea").forEach(function (campo) {
      partes.push(campo.id + "=" + (campo.value || ""));
    });
    return partes.join("|");
  }

  function agendar(g, imediato) {
    if (!g.aberto) return;                       // painel fechado: nem agenda
    if (!g.ficha.overlay.estaAberto()) return;   // modal fechado: idem

    clearTimeout(g.timerDebounce);
    marcarDesatualizado(g, true);

    g.timerDebounce = setTimeout(function () {
      renderizar(g);
    }, imediato ? 60 : DEBOUNCE_MS);
  }

  function marcarDesatualizado(g, sim) {
    const estado = g.painel.querySelector(".pv-estado");
    /* Só troca o TEXTO, nunca o tamanho do painel: mexer no layout aqui
     * faria a prévia saltar a cada tecla. */
    estado.textContent = sim ? "atualizando…" : g.ultimaLegenda || "";
  }

  function renderizar(g) {
    if (!g.aberto || !g.ficha.overlay.estaAberto()) return;

    /* Aba em segundo plano não renderiza: o médico não está olhando, e
     * gerar PDF à toa gasta CPU dele. Quando voltar, o listener de
     * visibilidade reagenda. */
    if (document.hidden) return;

    const assinatura = assinaturaDoFormulario(g);
    if (assinatura === g.assinaturaAnterior) {
      marcarDesatualizado(g, false);
      return; // nada relevante mudou
    }

    const minhaGeracao = ++g.geracao;
    const t0 = performance.now();

    Promise.resolve()
      .then(function () {
        return g.ficha.produzirPdf();
      })
      .then(function (documento) {
        /* Chegou tarde: outra renderização já começou depois desta.
         * Descarta em vez de sobrescrever o resultado mais novo. */
        if (minhaGeracao !== g.geracao) return;
        if (!g.aberto) return;

        const ms = performance.now() - t0;
        g.medidas.push(ms);
        g.renderizacoes++;
        g.assinaturaAnterior = assinatura;

        mostrar(g, documento.bytes);
        g.ultimaLegenda = documento.filename + " · " + Math.round(ms) + " ms";
        marcarDesatualizado(g, false);
        reiniciarInatividade(g);
      })
      .catch(function () {
        if (minhaGeracao !== g.geracao) return;
        /* Formulário pela metade costuma dar erro de desenho, e isso é
         * esperado — a prévia não é um validador. Mostramos um recado
         * curto, sem detalhe técnico e sem nada do documento. */
        mostrarVazio(g, "Ainda não dá para montar a prévia. Continue preenchendo.");
        g.ultimaLegenda = "";
        marcarDesatualizado(g, false);
      });
  }

  function mostrar(g, bytes) {
    const blob = new Blob([bytes], { type: "application/pdf" });
    const url = URL.createObjectURL(blob);

    /* Revoga a anterior ANTES de trocar: sem isso, cada tecla deixaria
     * um PDF pendurado em memória até a aba fechar. */
    if (g.urlAtual) URL.revokeObjectURL(g.urlAtual);
    g.urlAtual = url;

    const vazio = g.painel.querySelector(".pv-vazio");
    if (vazio) vazio.remove();

    if (!g.quadro) {
      g.quadro = document.createElement("iframe");
      g.quadro.className = "pv-quadro";
      g.quadro.setAttribute("title", "Prévia do documento");
      g.painel.appendChild(g.quadro);
    }
    g.quadro.src = enderecoComVista(g);
  }

  function mostrarVazio(g, texto) {
    if (g.quadro) {
      g.quadro.remove();
      g.quadro = null;
    }
    if (g.urlAtual) {
      URL.revokeObjectURL(g.urlAtual);
      g.urlAtual = null;
    }
    let vazio = g.painel.querySelector(".pv-vazio");
    if (!vazio) {
      vazio = document.createElement("div");
      vazio.className = "pv-vazio";
      g.painel.appendChild(vazio);
    }
    vazio.textContent = texto;
  }

  /* Consultório compartilhado: depois de um tempo parado, o documento
   * sai da tela. Ninguém precisa lembrar de fechar. */
  function reiniciarInatividade(g) {
    clearTimeout(g.timerInatividade);
    g.timerInatividade = setTimeout(function () {
      if (!g.aberto) return;
      mostrarVazio(g, "Prévia ocultada por inatividade. Toque em qualquer campo para gerar de novo.");
      g.assinaturaAnterior = null;
    }, INATIVIDADE_MS);
  }

  function limparPrevia(g) {
    clearTimeout(g.timerDebounce);
    clearTimeout(g.timerInatividade);
    g.geracao++; // invalida qualquer renderização em voo
    if (g.quadro) {
      g.quadro.remove();
      g.quadro = null;
    }
    if (g.urlAtual) {
      URL.revokeObjectURL(g.urlAtual);
      g.urlAtual = null;
    }
    g.assinaturaAnterior = null;
    g.ultimaLegenda = "";
    let vazio = g.painel.querySelector(".pv-vazio");
    if (!vazio) {
      vazio = document.createElement("div");
      vazio.className = "pv-vazio";
      g.painel.appendChild(vazio);
    }
    vazio.textContent = "Preencha o formulário para ver a prévia aqui.";
  }

  function desacoplar(g) {
    limparPrevia(g);
    g.modal.removeEventListener("input", g.handlers.mudou);
    g.modal.removeEventListener("change", g.handlers.mudou);
    g.alca.removeEventListener("mousedown", g.handlers.mouseDown);
    raiz.removeEventListener("mousemove", g.handlers.mouseMove);
    raiz.removeEventListener("mouseup", g.handlers.mouseUp);
    if (g.alternar.parentNode) g.alternar.parentNode.removeChild(g.alternar);
    /* Devolve o modal ao lugar original e desfaz a linha de duas colunas:
     * o formulário volta a ser exatamente o que era. */
    if (g.linha.parentNode) {
      g.linha.parentNode.insertBefore(g.modal, g.linha);
      g.linha.parentNode.removeChild(g.linha);
    }
  }

  let aoMudarTela = null;
  let aoMudarVisibilidade = null;

  /* ----------------------------------------------------------------
   * TUTORIAL GUIADO — ver core/tutorial.js para o mecanismo.
   * Sem painel proprio (botao: null, mesmo desenho do CID-10) — o
   * botao "👁 Prévia" vive dentro de cada gerador, nao na barra do
   * dock. So alcancavel pelo "🎓 Ver tutorial" no painel da
   * engrenagem.
   * ---------------------------------------------------------------- */
  if (raiz.MeedsSuiteTutorial) {
    raiz.MeedsSuiteTutorial.registrar("preview-pdf", {
      titulo: "Prévia do documento",
      passos: [
        {
          icone: "👁️",
          titulo: "O que esta função faz",
          texto:
            "Mostra o PDF de verdade, ao lado do formulário, atualizado enquanto você preenche — nos " +
            "geradores de APAC e de laudo. Não é um esboço nem uma imitação: é o mesmo arquivo que o botão " +
            "\"Gerar\" produz.",
        },
        {
          icone: "🖱️",
          titulo: "Onde ligar",
          texto:
            "O botão \"👁 Prévia\" fica no cabeçalho de cada gerador (APAC, Sete Lagoas, CMD) — não na " +
            "barra de funções principal, porque só faz sentido dentro de um formulário aberto.",
        },
        {
          icone: "✅",
          titulo: "Uma diferença deliberada",
          texto:
            "O botão \"Gerar\" recusa campo obrigatório vazio; a prévia não — ela precisa desenhar mesmo " +
            "pela metade, para você conferir o documento enquanto ainda está preenchendo.",
        },
        {
          icone: "📐",
          titulo: "Tela pequena",
          texto:
            "Em telas estreitas o painel de prévia não é oferecido — não cabe lado a lado com o formulário " +
            "sem espremer os dois.",
        },
      ],
    });
  }

  raiz.MeedsSuite.registerModule({
    id: "preview-pdf",
    nome: "Prévia do documento",
    descricao:
      "Mostra o PDF ao lado do formulário enquanto você preenche, nos geradores de APAC e de laudo. É o mesmo arquivo que será baixado.",
    versao: "1.0.0",
    configPadrao: {},

    /* Sem botão no dock: a prévia só faz sentido dentro de um gerador, e
     * o botão de abrir vive no cabeçalho do próprio gerador. Mesmo
     * desenho do módulo de CID-10. */
    botao: null,
    assinaturasRede: [],

    start: function (deps) {
      d = deps;
      geradores = {};
      estiloGlobal = d.dock.adicionarEstilo(CSS);
      virarPadraoUmaVez();

      deps.assinarEvento("preview:registrar-gerador", function (ficha) {
        return registrarGerador(ficha);
      });

      /* Geradores que subiram antes deste módulo já anunciaram e não
       * encontraram ninguém. Este aviso faz cada um anunciar de novo. */
      deps.publicarEvento("preview:pronto", {});

      if (typeof deps.aoIniciarTutorial === "function") {
        deps.aoIniciarTutorial(function () {
          if (raiz.MeedsSuiteTutorial) raiz.MeedsSuiteTutorial.iniciar("preview-pdf", { dock: d.dock });
        });
      }

      aoMudarTela = function () {
        Object.keys(geradores).forEach(function (id) {
          atualizarDisponibilidade(geradores[id]);
        });
      };
      raiz.addEventListener("resize", aoMudarTela);

      aoMudarVisibilidade = function () {
        if (document.hidden) return;
        Object.keys(geradores).forEach(function (id) {
          const g = geradores[id];
          if (g.aberto) agendar(g);
        });
      };
      document.addEventListener("visibilitychange", aoMudarVisibilidade);
    },

    stop: function () {
      Object.keys(geradores).forEach(function (id) {
        desacoplar(geradores[id]);
      });
      geradores = {};
      if (estiloGlobal && estiloGlobal.parentNode) estiloGlobal.parentNode.removeChild(estiloGlobal);
      estiloGlobal = null;
      if (aoMudarTela) raiz.removeEventListener("resize", aoMudarTela);
      if (aoMudarVisibilidade) document.removeEventListener("visibilitychange", aoMudarVisibilidade);
      aoMudarTela = null;
      aoMudarVisibilidade = null;
      d = null;
    },

    /* exposto só para o teste de fumaça */
    _teste: {
      estado: function () {
        return Object.keys(geradores).map(function (id) {
          const g = geradores[id];
          return {
            id: id,
            aberto: g.aberto,
            temQuadro: !!g.quadro,
            temUrl: !!g.urlAtual,
            renderizacoes: g.renderizacoes,
            medidas: g.medidas.slice(),
          };
        });
      },
      zerarMedidas: function () {
        Object.keys(geradores).forEach(function (id) {
          geradores[id].renderizacoes = 0;
          geradores[id].medidas = [];
        });
      },
      abrir: function (id) {
        if (geradores[id]) definirAberto(geradores[id], true);
      },
      fechar: function (id) {
        if (geradores[id]) definirAberto(geradores[id], false);
      },
      forcarLarguraMinima: function (v) {
        LARGURA_MINIMA = v;
      },
      ehIOS: ehIOS,
    },
  });
})(typeof unsafeWindow !== "undefined" ? unsafeWindow : typeof window !== "undefined" ? window : globalThis);
