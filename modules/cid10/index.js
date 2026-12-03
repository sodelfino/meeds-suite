/* ------------------------------------------------------------------
 * modules/cid10/index.js — CID-10 dentro do campo do laudo
 * ------------------------------------------------------------------
 * O PROBLEMA QUE RESOLVE
 * Os tres geradores de laudo traziam, cada um, uma listinha curada de
 * CID: 42 codigos em Sete Lagoas, 90 em CMD, 52 na APAC — 91 distintos
 * somando os tres. A CID-10 tem 14.233. E o autocomplete exigia saber o
 * CODIGO: quem digitava "enxaqueca" nao achava nada, porque a busca era
 * pela chave, nao pela descricao.
 *
 * Aqui a busca e pelo NOME da doenca (ou pelo codigo, tanto faz), na
 * base completa, com a mesma tolerancia a erro de digitacao que o
 * REMUME ja tinha — o motor agora e do nucleo (core/busca.js).
 *
 * COMO ELE CONVERSA COM OS LAUDOS
 * Este modulo nao conhece nenhum laudo. Ao escolher um codigo, ele
 * PUBLICA o evento "cid:escolhido"; o laudo que estiver com o modal
 * aberto atende e preenche o proprio campo. Se nenhum atender, o codigo
 * vai para a area de transferencia. Assim, um sexto gerador de laudo
 * passa a receber CID sem que este arquivo mude uma linha.
 *
 * DADOS
 * A base completa vive em dados/cid10.json e e buscada pela internet
 * (1 MB — embutir no pacote faria toda atualizacao baixar isso de novo).
 * O fallback embutido tem os 90 codigos que os laudos ja traziam, para o
 * modulo continuar util sem internet. Mesma estrategia do REMUME.
 * ------------------------------------------------------------------ */
(function (raiz) {
  "use strict";

  // Log pelo adaptador (core/log.js); console direto so se o arquivo rodar sozinho.
  const LOG = raiz.MeedsSuiteLog || raiz.console || console;

  const URL_BASE =
    "https://raw.githubusercontent.com/sodelfino/meeds-suite/main/dados/cid10.json";

  let d = null;
  let cids = null;      // { codigo: descricao }

  /* O indice NAO e montado na carga da pagina.
   * Medido com a base completa: montar custa ~364 ms de thread
   * bloqueada, e num computador mais modesto isso passa de um segundo —
   * o medico veria a tela do Meeds travar sem entender por que. Ele e
   * montado quando realmente precisa: na primeira busca. Se o navegador
   * oferecer tempo ocioso (requestIdleCallback), aproveitamos para
   * adiantar isso enquanto ninguem esta esperando. */
  let indice = null;
  let montandoIndice = false;
  let estiloCampos = null;

  /* Quantas sugestoes cabem no autocomplete de dentro do laudo. Menos que
   * na janela de busca: e uma lista flutuante sobre o formulario, nao
   * uma tela inteira. */
  const MAX_SUGESTOES = 8;

  /* Apelidos que o medico usa na boca do dia a dia. So AMPLIAM o que da
   * para digitar; nao alteram nenhuma descricao oficial. Mesmo mecanismo
   * dos sinonimos do REMUME (frase inteira, casamento exato). */
  const SINONIMOS = {
    infarto: ["iam", "ataque cardiaco"],
    /* "derrame" ficou de fora de proposito: em CID-10 ele tambem e
     * derrame pericardico (I31.3) e derrame pleural (J90), entao trazia
     * o resultado errado na frente do AVC. */
    "acidente vascular cerebral": ["avc"],
    hipertensao: ["pressao alta", "has"],
    diabetes: ["dm"],
    "insuficiencia cardiaca": ["icc"],
    "doenca pulmonar obstrutiva cronica": ["dpoc"],
    "infeccao do trato urinario": ["itu"],
    "doenca renal cronica": ["drc"],
    cefaleia: ["dor de cabeca"],
    lombalgia: ["dor lombar", "dor nas costas"],
    "transtorno depressivo": ["depressao"],
    "transtorno de ansiedade": ["ansiedade"],
    obesidade: ["sobrepeso"],
    "sindrome de down": ["trissomia do 21"],
    epilepsia: ["convulsao"],
  };

  /* CSS do autocomplete que vive DENTRO do campo de CID de cada laudo.
   * Nao ha medida em pixel de canto aqui: a lista se ancora no proprio
   * campo (top:100%), nao na janela. Quem posiciona coisa na tela
   * continua sendo o dock do nucleo. */
  const CSS_CAMPO = [
    ".cid-campo-wrap { position:relative; }",
    ".cid-sug { position:absolute; top:100%; left:0; right:0; z-index:5; background:#fff; border:1px solid #d8dfe6; border-top:none; border-radius:0 0 8px 8px; box-shadow:0 8px 20px rgba(0,0,0,.14); max-height:230px; overflow-y:auto; }",
    ".cid-sug[hidden] { display:none; }",
    ".cid-sug-item { display:flex; gap:8px; align-items:baseline; padding:7px 10px; cursor:pointer; font-size:12px; line-height:1.4; border-bottom:1px solid #f1f5f9; }",
    ".cid-sug-item:last-child { border-bottom:none; }",
    ".cid-sug-item:hover, .cid-sug-item.cid-sug-focado { background:#e8f0f8; }",
    ".cid-sug-cod { font-family:ui-monospace,Menlo,monospace; font-weight:700; color:var(--ms-tinta-escura); flex-shrink:0; }",
    ".cid-sug-desc { color:#16221f; }",
    ".cid-sug-vazio { padding:9px 10px; font-size:12px; color:var(--ms-texto-3); font-style:italic; }",
    ".cid-sug-rodape { padding:6px 10px; font-size:11px; color:var(--ms-texto-3); border-top:1px solid #f1f5f9; background:#fafbfc; }",
  ].join("\n");

  function escapeHtml(str) {
    return String(str == null ? "" : str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");
  }

  /* ---- base de dados ---- */
  /* `_completa` nao e lido: o aviso de "caiu no fallback" ja sai no
   * console.warn de quem chama. O argumento fica porque documenta no
   * call-site qual base entrou -- a de 14.233 codigos ou a embutida. */
  function aplicarBase(mapa, _completa) {
    cids = mapa;
    indice = null; // sera remontado sob demanda, com a base nova
    agendarMontagemOciosa();
  }

  /* Monta o indice se ainda nao existir. O indice pesquisa CODIGO e
   * DESCRICAO juntos, entao "I48" e "fibrilacao" chegam ao mesmo item. */
  function garantirIndice() {
    if (indice || montandoIndice || !cids) return indice;
    montandoIndice = true;
    try {
      indice = raiz.MeedsSuiteBusca.criarIndice(
        Object.keys(cids).map(function (cod) {
          return { codigo: cod, descricao: cids[cod] };
        }),
        function (item) {
          /* O codigo entra DUAS vezes: como esta ("J06.9") e sem
           * pontuacao ("J069"). O medico digita das duas formas, e sem a
           * segunda o "J069" so casava por aproximacao — funcionava, mas
           * com nota baixa e disputando com vizinhos. Assim e casamento
           * exato. */
          return item.codigo + " " + item.codigo.replace(/[^A-Za-z0-9]/g, "") + " " + item.descricao;
        }
      );
    } finally {
      montandoIndice = false;
    }
    return indice;
  }

  /* Adianta a montagem em tempo ocioso, quando o navegador oferece. Se
   * nao oferecer, nada acontece e a montagem fica para a primeira busca
   * — que e o comportamento garantido. */
  function agendarMontagemOciosa() {
    if (typeof raiz.requestIdleCallback !== "function") return;
    raiz.requestIdleCallback(
      function () {
        garantirIndice();
      },
      { timeout: 8000 }
    );
  }

  function buscarBaseCompleta() {
    return fetch(URL_BASE, { cache: "no-store" })
      .then(function (r) {
        if (!r.ok) return null;
        return r.json();
      })
      .then(function (dados) {
        if (!dados || !dados.cids || typeof dados.cids !== "object") {
          LOG.warn("[CID-10] arquivo remoto com formato inesperado, mantendo a copia embutida.");
          return false;
        }
        aplicarBase(dados.cids, true);
          return true;
      })
      .catch(function (e) {
        LOG.warn("[CID-10] nao foi possivel baixar a base completa, usando a copia embutida.", e);
        return false;
      });
  }

  /* ---- escolha de um codigo ---- */
  /* ---- UI ---- */
  /* ------------------------------------------------------------------
   * CONECTAR UM CAMPO DE CID DE UM LAUDO
   * ------------------------------------------------------------------
   * O fluxo principal do medico e dentro do formulario: ele clica no
   * campo CID-10 do laudo, digita o nome da doenca, ve os resultados e
   * escolhe — codigo e descricao entram sozinhos, nos campos certos. A
   * janela de busca separada continua existindo como apoio.
   *
   * Este modulo NAO conhece nenhum laudo. Cada laudo ANUNCIA o proprio
   * campo pelo barramento ("cid:conectar-campo") e diz o que fazer com a
   * escolha. Se o modulo de CID estiver desligado, ninguem atende e o
   * campo segue funcionando como texto livre, como sempre foi.
   * ------------------------------------------------------------------ */
  let camposConectados = [];

  function conectarCampo(pedido) {
    const input = pedido && pedido.input;
    if (!input || input.__cidConectado) return false;
    input.__cidConectado = true;

    /* a lista precisa de um ancoradouro com position:relative */
    const wrap = document.createElement("div");
    wrap.className = "cid-campo-wrap";
    input.parentNode.insertBefore(wrap, input);
    wrap.appendChild(input);

    const sug = document.createElement("div");
    sug.className = "cid-sug";
    sug.hidden = true;
    wrap.appendChild(sug);

    const placeholderOriginal = input.getAttribute("placeholder");
    if (!placeholderOriginal || /digite ou escolha/i.test(placeholderOriginal)) {
      input.setAttribute("placeholder", "código ou nome da doença");
    }
    input.setAttribute("autocomplete", "off");

    let itens = [];
    let foco = -1;
    let debounce = null;
    /* Depois de escolher, o campo dispara "input" para o gerador reagir
     * (preencher a descricao, marcar o formulario como alterado). Esse
     * mesmo evento reabria a lista 180ms depois, agora com o codigo
     * recem-escolhido como termo — a lista "voltava" sozinha logo apos o
     * medico clicar. Esta marca ignora exatamente esse disparo. */
    let ignorarProximoInput = false;

    function fechar() {
      sug.hidden = true;
      foco = -1;
    }

    function escolher(item) {
      input.value = item.codigo;
      ignorarProximoInput = true;
      input.dispatchEvent(new Event("input", { bubbles: true }));
      if (typeof pedido.aoEscolher === "function") pedido.aoEscolher(item.codigo, item.descricao);
      fechar();
    }

    function marcar(novo) {
      const linhas = sug.querySelectorAll(".cid-sug-item");
      if (!linhas.length) return;
      if (linhas[foco]) linhas[foco].classList.remove("cid-sug-focado");
      foco = Math.min(Math.max(novo, 0), linhas.length - 1);
      linhas[foco].classList.add("cid-sug-focado");
      linhas[foco].scrollIntoView({ block: "nearest" });
    }

    function abrirCom(termo) {
      const texto = String(termo || "").trim();
      if (texto.length < 2) {
        fechar();
        return;
      }

      const r = raiz.MeedsSuiteBusca.buscar(texto, garantirIndice(), {
        sinonimos: SINONIMOS,
        limite: MAX_SUGESTOES,
        config: { PESO_SINONIMO: 2.2 },
      });
      itens = r.itens;
      foco = -1;

      if (!itens.length) {
        sug.innerHTML = '<div class="cid-sug-vazio">Nenhum CID encontrado para “' + escapeHtml(texto) + '”. Tente outra parte do nome ou o código (ex.: I10).</div>';
        sug.hidden = false;
        return;
      }

      sug.innerHTML =
        itens
          .map(function (it, i) {
            return (
              '<div class="cid-sug-item" data-i="' + i + '">' +
              '<span class="cid-sug-cod">' + escapeHtml(it.codigo) + "</span>" +
              '<span class="cid-sug-desc">' + escapeHtml(it.descricao) + "</span>" +
              "</div>"
            );
          })
          .join("") +
        (r.total > itens.length
          ? '<div class="cid-sug-rodape">' + r.total.toLocaleString("pt-BR") +
            " encontrados — escreva mais para refinar</div>"
          : "");

      sug.querySelectorAll(".cid-sug-item").forEach(function (linha) {
        // mousedown, e nao click: o clique perderia para o blur do campo
        linha.addEventListener("mousedown", function (ev) {
          ev.preventDefault();
          escolher(itens[Number(linha.getAttribute("data-i"))]);
        });
      });
      sug.hidden = false;
    }

    /* Os handlers ficam guardados para o stop() poder remove-los. Sem
     * isso, desligar o modulo desfazia o HTML mas deixava os ouvintes
     * presos no input — e religar empilharia um segundo conjunto. */
    const handlers = {};

    handlers.input = function () {
      if (ignorarProximoInput) {
        ignorarProximoInput = false;
        clearTimeout(debounce);
        return;
      }
      clearTimeout(debounce);
      debounce = setTimeout(function () {
        abrirCom(input.value);
      }, 180);
    };
    handlers.focus = function () {
      if (input.value.trim().length >= 2) abrirCom(input.value);
    };
    handlers.blur = function () {
      setTimeout(fechar, 120);
    };
    handlers.keydown = function (ev) {
      if (sug.hidden) return;
      if (ev.key === "ArrowDown") {
        ev.preventDefault();
        marcar(foco + 1);
      } else if (ev.key === "ArrowUp") {
        ev.preventDefault();
        marcar(foco - 1);
      } else if (ev.key === "Enter") {
        if (itens.length) {
          ev.preventDefault();
          escolher(itens[foco >= 0 ? foco : 0]);
        }
      } else if (ev.key === "Escape") {
        fechar();
      }
    };

    Object.keys(handlers).forEach(function (evento) {
      input.addEventListener(evento, handlers[evento]);
    });

    camposConectados.push({
      input: input,
      wrap: wrap,
      sug: sug,
      handlers: handlers,
      placeholderOriginal: placeholderOriginal,
      cancelarDebounce: function () {
        clearTimeout(debounce);
      },
    });
    return true;
  }

  /* ----------------------------------------------------------------
   * TUTORIAL GUIADO — ver core/tutorial.js para o mecanismo.
   * Este modulo NAO tem painel proprio (botao: null, de proposito — ver
   * comentario abaixo), entao nao ha "primeira vez que abre" para
   * oferecer sozinho: o tutorial so e alcancavel pelo botao "🎓 Ver
   * tutorial" no painel da engrenagem, explicando como um campo sem
   * botao nenhum passa a funcionar.
   * ---------------------------------------------------------------- */
  if (raiz.MeedsSuiteTutorial) {
    raiz.MeedsSuiteTutorial.registrar("cid10", {
      titulo: "Busca de CID-10 nos laudos",
      passos: [
        {
          icone: "🔎",
          titulo: "O que esta função faz",
          texto:
            "Liga a tabela completa da CID-10 (14.233 códigos) ao campo de CID de qualquer laudo aberto — " +
            "APAC, Sete Lagoas, CMD. Não tem botão próprio na barra: ela funciona DENTRO do campo que já " +
            "existe no formulário.",
        },
        {
          icone: "⌨️",
          titulo: "Busque pelo nome, não só pelo código",
          texto:
            "Digite o nome da doença (\"enxaqueca\") ou o código — os dois funcionam, com a mesma " +
            "tolerância a erro de digitação da busca de medicamentos. Escolha na própria linha do " +
            "formulário; não abre uma janela separada.",
        },
        {
          icone: "🧩",
          titulo: "Funciona em qualquer laudo, sem repetir trabalho",
          texto:
            "Antes, cada gerador de laudo tinha sua própria lista curta de CID. Agora é uma base só, ligada " +
            "a todos — um laudo novo recebe a busca completa sem precisar copiar nada aqui.",
        },
      ],
    });
  }

  raiz.MeedsSuite.registerModule({
    id: "cid10",
    nome: "Busca de CID-10 nos laudos",
    descricao:
      "Liga a tabela completa da CID-10 ao campo CID dos laudos: digite o código ou o nome da doença e escolha na própria linha do formulário.",
    versao: "1.2.0",
    configPadrao: {},

    /* SEM BOTAO NO DOCK, de proposito.
     * Este modulo nao tem tela propria: ele existe para atender o campo
     * de CID dos laudos. Um botao aqui abriria um segundo caminho para a
     * mesma coisa — foi o que confundiu na v2.8.0, com a janela autonoma
     * competindo com o autocomplete do proprio campo.
     * O contrato aceita botao: null justamente para isto. */
    botao: null,

    assinaturasRede: [],

    start: function (deps) {
      d = deps;
      aplicarBase(raiz.MEEDS_CID10_FALLBACK || {}, false);
      estiloCampos = d.dock.adicionarEstilo(CSS_CAMPO);

      /* Um laudo anuncia o campo de CID dele e diz o que fazer com a
       * escolha. Devolver true e o que diz "conectei". */
      deps.assinarEvento("cid:conectar-campo", function (pedido) {
        return conectarCampo(pedido);
      });

      /* Os laudos que subiram ANTES deste modulo ja anunciaram os campos
       * e nao encontraram ninguem escutando. Este aviso faz cada um deles
       * anunciar de novo. */
      deps.publicarEvento("cid:pronto", {});

      buscarBaseCompleta();

      if (typeof deps.aoIniciarTutorial === "function") {
        deps.aoIniciarTutorial(function () {
          if (raiz.MeedsSuiteTutorial) raiz.MeedsSuiteTutorial.iniciar("cid10", { dock: d.dock });
        });
      }
    },

    stop: function () {
      /* Desligar o modulo tem que devolver os campos ao estado original:
       * o formulario do laudo continua ali, e o campo tem que voltar a
       * ser texto livre. */
      camposConectados.forEach(function (c) {
        try {
          c.cancelarDebounce();
          Object.keys(c.handlers).forEach(function (evento) {
            c.input.removeEventListener(evento, c.handlers[evento]);
          });
          c.wrap.parentNode.insertBefore(c.input, c.wrap);
          c.wrap.parentNode.removeChild(c.wrap);
          if (c.placeholderOriginal === null) c.input.removeAttribute("placeholder");
          else c.input.setAttribute("placeholder", c.placeholderOriginal);
          delete c.input.__cidConectado;
        } catch (e) {}
      });
      camposConectados = [];
      if (estiloCampos && estiloCampos.parentNode) estiloCampos.parentNode.removeChild(estiloCampos);
      estiloCampos = null;
      indice = null;
      d = null;
    },
  });
})(typeof unsafeWindow !== "undefined" ? unsafeWindow : typeof window !== "undefined" ? window : globalThis);
