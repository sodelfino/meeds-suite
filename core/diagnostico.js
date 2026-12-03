/* ------------------------------------------------------------------
 * core/diagnostico.js — instancia unica, scripts antigos e primeira vez
 * ------------------------------------------------------------------
 * Tres problemas de tela que so aparecem no mundo real:
 *
 * 1. BOTAO DUPLICADO POR DUPLA EXECUCAO
 *    A trava de frame ja impede o script de rodar dentro do <iframe> da
 *    videochamada. Mas ela nao cobre tudo: o Meeds e uma SPA e pode
 *    reexecutar o script numa navegacao; e o medico pode acabar com duas
 *    copias instaladas no Tampermonkey (por exemplo, instalando de novo
 *    por um link diferente). Nesses casos apareciam dois docks, um por
 *    cima do outro, e o alarme tocava duas vezes.
 *    Solucao: uma marca no objeto global. A segunda execucao desiste.
 *
 * 2. BOTAO DUPLICADO PELOS SCRIPTS ANTIGOS
 *    Os cinco scripts originais continuam publicados e podem estar
 *    ativos. Cada um injeta o proprio botao. O resultado e a tela com
 *    botoes repetidos e o alarme tocando duas vezes — e o medico nao tem
 *    como saber que a causa e essa.
 *    Solucao: procurar as marcas que os scripts antigos deixam no DOM e
 *    avisar, dizendo exatamente o que fazer (DESATIVAR, nao desinstalar).
 *
 * 3. A PRIMEIRA VEZ
 *    Quem instala nao sabe que existe um painel, nem que da para desligar
 *    o que nao usa. Um aviso unico, na primeira execucao, aponta o ⚙️.
 * ------------------------------------------------------------------ */
(function (raiz) {
  "use strict";

  // Log pelo adaptador (core/log.js); console direto so se o arquivo rodar sozinho.
  const LOG = raiz.MeedsSuiteLog || raiz.console || console;

  const MARCA_INSTANCIA = "__ASSISTENTE_MEEDS_ATIVO__";

  /* ------------------------------------------------------------------
   * BOAS-VINDAS: UMA VEZ SO, PARA SEMPRE
   * ------------------------------------------------------------------
   * A versao anterior guardava a marca em localStorage e so gravava
   * quando o medico clicava em "Ver depois", "Cadastrar agora" ou no X.
   * Fechar clicando FORA da janela — que e o jeito mais natural de
   * dispensar um aviso — nao passava por nenhum desses caminhos, entao
   * nada era gravado e a apresentacao voltava a cada visita. Era esse o
   * incomodo relatado.
   *
   * Duas mudancas:
   *   1. a marca e gravada assim que a apresentacao APARECE, e nao
   *      quando ela e fechada. Qualquer forma de dispensar conta;
   *   2. a marca vai para o armazenamento do Tampermonkey (GM_setValue),
   *      que sobrevive a "limpar dados do site" e a troca de aba, com
   *      localStorage apenas como reserva.
   *
   * O SUFIXO _v1 NA CHAVE E PROPOSITAL: se um dia houver uma mudanca
   * grande que justifique reapresentar o assistente, basta subir para
   * _v2 aqui. Sem isso, ninguem ve de novo — que e o comportamento
   * desejado no dia a dia.
   * ------------------------------------------------------------------ */
  const CHAVE_BOAS_VINDAS = "meeds_assistente_boas_vindas_v1";
  const VALOR_CONCLUIDO = "concluido";
  const CHAVE_ANTIGA_BOAS_VINDAS = "meeds-suite:_core:boasVindas";

  /* Caminho duravel unico — ver core/storage.js. A chave local aqui NAO
   * tem o prefixo "meeds-suite:" (e anterior a ele) e por isso escapa da
   * varredura de migracao do boot; quem a traz para o duravel e a
   * promocao na leitura, dentro do proprio storage. */
  let portaBoasVindas = null;
  function porta() {
    if (!portaBoasVindas) {
      portaBoasVindas = raiz.MeedsSuiteStorage.duravel(CHAVE_BOAS_VINDAS, CHAVE_BOAS_VINDAS);
    }
    return portaBoasVindas;
  }

  function boasVindasConcluidas() {
    if (porta().ler(null) === VALOR_CONCLUIDO) return true;
    try {
      // quem ja tinha visto numa versao anterior nao ve de novo
      if (localStorage.getItem(CHAVE_ANTIGA_BOAS_VINDAS) === '"vista"') {
        marcarBoasVindasConcluidas();
        return true;
      }
    } catch (e) {}
    return false;
  }

  function marcarBoasVindasConcluidas() {
    porta().gravar(VALOR_CONCLUIDO);
  }

  /* ------------------------------------------------------------------
   * 1) INSTANCIA UNICA
   * Devolve false quando JA existe uma instancia viva nesta pagina.
   * Chamado pelo bootloader antes de qualquer coisa criar UI.
   * ------------------------------------------------------------------ */
  function reservarInstancia(versao) {
    try {
      if (raiz[MARCA_INSTANCIA]) {
        LOG.warn(
          "[Assistente Meeds] ja existe uma instancia rodando nesta pagina (versao " +
            raiz[MARCA_INSTANCIA] +
            "). Esta execucao vai parar aqui para nao duplicar os botoes."
        );
        return false;
      }
      raiz[MARCA_INSTANCIA] = versao || true;
      return true;
    } catch (e) {
      return true; // na duvida, deixa rodar: melhor duplicar do que sumir
    }
  }

  /* Segunda camada, contra duplicacao no DOM: se o host do dock ja existe
   * mas foi criado por OUTRA instancia (por exemplo, a marca global se
   * perdeu numa navegacao da SPA), removemos o orfao antes de montar. */
  function limparDockOrfao(idHost) {
    try {
      const hosts = document.querySelectorAll("#" + idHost);
      for (let i = 0; i < hosts.length - 1; i++) {
        hosts[i].parentNode.removeChild(hosts[i]);
      }
      return hosts.length > 1;
    } catch (e) {
      return false;
    }
  }

  /* ------------------------------------------------------------------
   * 2) SCRIPTS ANTIGOS AINDA ATIVOS
   * Cada um deixa uma marca propria no DOM. Sao os seletores reais dos
   * cinco repositorios originais — se mudarem la, atualize aqui.
   * ------------------------------------------------------------------ */
  const ANTIGOS = [
    { seletor: "#af-fab", nome: "Meeds - Alarme de Fila (Plantao Noturno)" },
    { seletor: "#apac-host-root", nome: "Gerador de APAC Itaúna — Meeds + Assinatura" },
    { seletor: "#lme-host-root", nome: "Gerador de Laudo — Sete Lagoas (Meeds)" },
    { seletor: "#cmd-host-root", nome: "Gerador de Laudo de Alto Custo — Conceição do Mato Dentro" },
    { seletor: "#remume-fab", nome: "Meeds - Assistente REMUME" },
  ];

  function detectarAntigos() {
    const achados = [];
    ANTIGOS.forEach(function (a) {
      try {
        if (document.querySelector(a.seletor)) achados.push(a.nome);
      } catch (e) {
        /* silencioso */
      }
    });
    return achados;
  }

  /* ------------------------------------------------------------------
   * 3) AVISOS NA TELA
   * ------------------------------------------------------------------ */
  const CSS = [
    ".msd-aviso { width:100%; max-width:520px; background:#fff; border-radius:20px; box-shadow:0 24px 60px rgba(15,23,42,.35); overflow:hidden; }",
    ".msd-aviso header { padding:16px 18px; background:#fff; color:var(--ms-texto); border-bottom:1px solid #eef1f4; display:flex; align-items:center; gap:12px; }", ".msd-aviso header > div, .msd-aviso header > h2 { flex:1; min-width:0; }", ".msd-boas-vindas header::before { content:'AM'; width:40px; height:40px; border-radius:12px; background:var(--ms-tinta); color:#fff; font-weight:800; font-size:14px; display:flex; align-items:center; justify-content:center; flex:none; }",
    ".msd-aviso header h2 { margin:0; font-size:16px; font-weight:700; color:var(--ms-texto); }",
    ".msd-alerta header { background:#a8520c; color:#fff; } .msd-alerta header h2 { color:#fff; }",
    ".msd-fechar { background:var(--ms-fundo-2); border:none; color:var(--ms-texto-2); width:40px; height:40px; border-radius:12px; margin-left:auto; cursor:pointer; font-size:14px; flex-shrink:0; }",
    ".msd-corpo { padding:16px 18px; font-size:13px; line-height:1.6; color:#16221f; }",
    ".msd-corpo ol, .msd-corpo ul { margin:10px 0; padding-left:20px; }",
    ".msd-corpo li { margin-bottom:5px; }",
    ".msd-lista-scripts { background:#fff7ed; border:1px solid #fed7aa; border-radius:10px; padding:10px 12px; margin:10px 0; font-size:13px; }",
    ".msd-lista-scripts li { color:var(--ms-ambar); }",
    ".msd-rodape { display:flex; justify-content:flex-end; gap:8px; padding:12px 18px; border-top:1px solid #eef2f6; }",
    ".msd-btn { background:var(--ms-tinta); color:#fff; border:none; border-radius:10px; padding:10px 16px; font-size:13px; font-weight:700; cursor:pointer; }",
    ".msd-btn:hover { background:var(--ms-tinta-escura); }",
    ".msd-btn-sec { background:#fff; color:var(--ms-texto); border:1px solid #dde2e7; }",
    ".msd-btn-sec:hover { background:var(--ms-fundo-2); }",
    ".msd-destaque { color:var(--ms-tinta-escura); font-weight:700; }",
  ].join("\n");

  function escapeHtml(str) {
    return String(str == null ? "" : str).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  function avisarScriptsAntigos(dock, nomes, storage) {
    const overlay = dock.criarOverlay({
      estilo: CSS,
      html:
        '<div class="msd-aviso msd-alerta" role="dialog" aria-modal="true">' +
        "  <header><h2>⚠️ Botões duplicados na tela</h2>" +
        '  <button type="button" class="msd-fechar" aria-label="Fechar">&#10005;</button></header>' +
        '  <div class="msd-corpo">' +
        "    <p>O Assistente Meeds já faz tudo o que os scripts antigos faziam. Encontrei " +
        (nomes.length === 1 ? "<b>1 deles</b> ainda ativo" : "<b>" + nomes.length + " deles</b> ainda ativos") +
        " neste navegador — por isso você está vendo botões repetidos" +
        " (e o alarme pode tocar duas vezes).</p>" +
        '    <ul class="msd-lista-scripts">' +
        nomes.map(function (n) { return "<li>" + escapeHtml(n) + "</li>"; }).join("") +
        "    </ul>" +
        "    <p>Para resolver, <span class=\"msd-destaque\">desative</span> esses scripts:</p>" +
        "    <ol>" +
        "      <li>Clique no ícone do Tampermonkey, no canto do navegador.</li>" +
        "      <li>Escolha <b>Painel de controle</b>.</li>" +
        "      <li>Na coluna <b>Ativado</b>, clique no interruptor de cada um deles para ficar cinza.</li>" +
        "      <li>Recarregue a página do Meeds.</li>" +
        "    </ol>" +
        "    <p><b>Desative, não desinstale.</b> Assim, se precisar, você volta atrás com um clique.</p>" +
        "  </div>" +
        '  <div class="msd-rodape">' +
        '    <button type="button" class="msd-btn msd-btn-sec" id="msd-nao-avisar">Não avisar de novo</button>' +
        '    <button type="button" class="msd-btn" id="msd-entendi">Fechar aviso</button>' +
        "  </div>" +
        "</div>",
    });

    function fechar() {
      overlay.fechar();
    }
    overlay.$(".msd-fechar").addEventListener("click", fechar);
    overlay.$("#msd-entendi").addEventListener("click", fechar);
    overlay.$("#msd-nao-avisar").addEventListener("click", function () {
      storage.gravar("avisoScriptsAntigos", "silenciado");
      fechar();
    });
    overlay.abrir();
    return overlay;
  }

  function darBoasVindas(dock, _storage) {
    /* Marca ANTES de mostrar: assim, qualquer jeito de dispensar (X, os
     * botoes, clique fora, fechar a aba) ja conta como visto. */
    marcarBoasVindasConcluidas();

    const overlay = dock.criarOverlay({
      estilo: CSS,
      /* Clicar fora fecha, como em qualquer aviso — e agora isso e
       * seguro, porque a marca ja foi gravada. */
      html:
        '<div class="msd-aviso msd-boas-vindas" role="dialog" aria-modal="true">' +
        "  <header><h2>Bem-vindo ao Assistente Meeds</h2>" +
        '  <button type="button" class="msd-fechar" aria-label="Fechar">&#10005;</button></header>' +
        '  <div class="msd-corpo">' +
        "    <p>Seja bem-vindo! O Assistente Meeds foi criado para <b>apoiar você na jornada de " +
        "       atendimento</b>.</p>" +
        "    <p>Para conhecer o que ele faz, clique na <b>⚙️ engrenagem</b>, no canto inferior direito da " +
        "       tela, e veja as funções disponíveis. Lá você liga e desliga cada uma quando quiser.</p>" +
        "  </div>" +
        '  <div class="msd-rodape">' +
        '    <button type="button" class="msd-btn msd-btn-sec" id="msd-depois">Agora não</button>' +
        '    <button type="button" class="msd-btn" id="msd-funcoes">Conhecer as funções</button>' +
        "  </div>" +
        "</div>",
    });

    function encerrar() {
      marcarBoasVindasConcluidas(); // idempotente
      overlay.fechar();
    }
    overlay.$(".msd-fechar").addEventListener("click", encerrar);
    overlay.$("#msd-depois").addEventListener("click", encerrar);
    overlay.$("#msd-funcoes").addEventListener("click", function () {
      encerrar();
      raiz.MeedsSuiteManager.abrir("funcoes");
    });
    overlay.abrir();
    return overlay;
  }

  /* Roda os dois diagnosticos no start do nucleo.
   *
   * A checagem dos scripts antigos e REPETIDA, nao unica. Eles rodam em
   * document-idle e alguns so montam o botao depois que o medico navega
   * para a tela de atendimento — uma checagem unica aos 4s perderia
   * esses casos e o medico ficaria com botao duplicado sem saber por que.
   * Tentamos algumas vezes, com intervalo crescente, e paramos assim que
   * encontrarmos algo (ou depois da ultima tentativa). */
  const TENTATIVAS_MS = [4000, 10000, 20000, 45000];

  function verificar(dock, storage) {
    if (!boasVindasConcluidas()) {
      setTimeout(function () {
        darBoasVindas(dock, storage);
      }, 1200);
    }

    if (storage.ler("avisoScriptsAntigos", null) === "silenciado") return;

    let jaAvisou = false;
    TENTATIVAS_MS.forEach(function (atraso) {
      setTimeout(function () {
        if (jaAvisou) return;
        if (storage.ler("avisoScriptsAntigos", null) === "silenciado") return;
        const achados = detectarAntigos();
        if (achados.length) {
          jaAvisou = true;
          avisarScriptsAntigos(dock, achados, storage);
        }
      }, atraso);
    });
  }

  /* Em que escopo o script esta rodando?
   *
   * Importa porque muda o que o Assistente consegue fazer. No escopo da
   * pagina o hub de rede enxerga as chamadas do Meeds; no escopo isolado
   * (para onde o Safari empurra o script quando a CSP do site barra a
   * injecao) o DOM e o mesmo, mas o `window` nao — a rede fica invisivel
   * e o alarme de fila passa a decidir so pelos sinais de tela.
   *
   * O teste: mandar a PAGINA definir uma marca. Se ela aparecer aqui, o
   * "aqui" e a propria pagina. Se nao aparecer — porque a marca ficou no
   * outro escopo, ou porque a CSP recusou a tag — nao e. */
  let escopoLembrado = null;
  function escopoDeExecucao() {
    if (escopoLembrado) return escopoLembrado;
    const marca = "__meedsEscopo" + String(MARCA_INSTANCIA).replace(/\W/g, "");
    try {
      const tag = document.createElement("script");
      tag.textContent = "window['" + marca + "']=1;";
      (document.documentElement || document.head).appendChild(tag);
      tag.remove();
    } catch (e) {
      /* sem permissao de criar a tag: tratamos como isolado */
    }
    escopoLembrado = raiz[marca] === 1 ? "pagina" : "isolado";
    try {
      delete raiz[marca];
    } catch (e2) {
      raiz[marca] = undefined;
    }
    return escopoLembrado;
  }

  raiz.MeedsSuiteDiagnostico = {
    boasVindasConcluidas: boasVindasConcluidas,
    marcarBoasVindasConcluidas: marcarBoasVindasConcluidas,
    CHAVE_BOAS_VINDAS: CHAVE_BOAS_VINDAS,
    reservarInstancia: reservarInstancia,
    limparDockOrfao: limparDockOrfao,
    detectarAntigos: detectarAntigos,
    verificar: verificar,
    escopoDeExecucao: escopoDeExecucao,
    MARCA_INSTANCIA: MARCA_INSTANCIA,
  };
})(typeof unsafeWindow !== "undefined" ? unsafeWindow : typeof window !== "undefined" ? window : globalThis);
