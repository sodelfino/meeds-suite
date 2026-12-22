/* ------------------------------------------------------------------
 * core/core.user.js — nucleo compartilhado do Assistente Meeds
 * ------------------------------------------------------------------
 * Expoe window.MeedsSuite, o unico ponto de contato entre o nucleo e os
 * modulos. Um modulo NAO conhece o Tampermonkey, nao toca em fetch/XHR,
 * nao sabe onde o botao dele vai parar na tela e nao decide sozinho se
 * o medico esta logado. Ele so declara o que e e implementa a sua regra
 * de negocio.
 *
 * CONTRATO DE MODULO (ver docs/ARQUITETURA.md)
 *   {
 *     id, nome, descricao, versao,
 *     configPadrao: {},
 *     temBotao: true,      // a APRESENTACAO do botao (rotulo, icone,
 *                          // forma) vive no bloco "apresentacao" da
 *                          // ficha no manifest.json — nunca aqui. D58.
 *     assinaturasRede: [ { regex, metodos } ],
 *     start(deps), stop(), aoCargaRede(evt)
 *   }
 * deps = { core, network, dom, storage, dock, decisao, config, botao }
 * ------------------------------------------------------------------ */
(function (raiz) {
  "use strict";

  // Log pelo adaptador (core/log.js); console direto so se o arquivo rodar sozinho.
  const LOG = raiz.MeedsSuiteLog || raiz.console || console;

  /* FONTE UNICA DE VERSAO: manifest.json.
   * O build substitui o marcador abaixo pela versao de la e tambem
   * escreve o @version do userscript e o package.json. Nao edite a
   * versao aqui nem no bootloader — so no manifest.
   * O valor de reserva existe para o arquivo continuar rodavel solto,
   * fora do pacote (por exemplo num teste unitario). */
  const VERSAO_NUCLEO = "__MEEDS_VERSAO__" === "__MEEDS" + "_VERSAO__" ? "dev" : "__MEEDS_VERSAO__"; // eslint-disable-line no-constant-condition -- proposital: o build troca o marcador; solto (teste), vira "dev"

  const Auth = raiz.MeedsSuiteAuth;
  const Dock = raiz.MeedsSuiteDock;
  const Net = raiz.MeedsSuiteNetwork;
  const Dom = raiz.MeedsSuiteDom;
  const Decisao = raiz.MeedsSuiteDecisao;
  const Storage = raiz.MeedsSuiteStorage;
  const Cadastro = raiz.MeedsSuiteCadastro;

  const registro = [];          // definicoes na ordem de registro
  let ouvintesCadastro = [];  // modulos que redesenham a lista de medicos
  const ouvintesEvento = {};    // barramento entre modulos (ver abaixo)
  const porId = {};             // id -> { def, estado }
  let iniciado = false;
  let storageNucleo = null;
  let manifesto = null;

  /* ------------------------------------------------------------------
   * CONFIG REMOTA DE SELETORES (com fallback embutido)
   * ------------------------------------------------------------------
   * Permite corrigir rotulos/textos que o Meeds mudar sem redistribuir o
   * userscript para todos os medicos. E DADO, nunca codigo: o nucleo so
   * aceita um objeto JSON com listas de strings e mescla por cima do
   * fallback. Se a busca falhar (sem internet, dominio bloqueado, CSP),
   * o fallback embutido continua valendo — mesma estrategia ja provada
   * pelo remumes.json do Assistente REMUME.
   * ------------------------------------------------------------------ */
  const SELETORES_FALLBACK = {
    rotulos: {
      nascimento: ["Data de Nascimento", "Data de nascimento", "Nascimento", "Dt. Nascimento"],
      /* "Documentos" (CPF + CNS juntos): ver core/dom-reader.js. Esta lista
       * e a que vale em producao quando a remota (seletores.json) falha; a
       * remota, quando chega, SOBRESCREVE a do dom-reader — por isso as tres
       * copias precisam ser iguais (tests/seletores-sincronizados.test.js). */
      cpf: ["CPF", "C.P.F.", "CPF do paciente", "Documentos"],
      /* "Parentesco" confirmado pela sonda em 22/09/2026 (relatorio real
       * rodado pelo usuario contra des-doctor-calltech): o rotulo "Nome
       * da Mae" nao existe mais como leaf isolado no cartao do paciente
       * do v2 — o campo aparece sob "Parentesco". Mantidas as variantes
       * antigas, caso o v1 (ou uma tela antiga do v2) ainda use "Mae". */
      mae: ["Nome da Mãe", "Nome da mãe do paciente", "Nome da Mae", "Mãe", "Filiação", "Filiacao", "Parentesco"],
      telefone: ["Telefone", "Celular", "Contato"],
      contadorFila: ["Aguardando", "Aguardando atendimento", "Na fila"],
    },
    toasts: {
      /* "novo atendimento" e o texto do v1. O Meeds novo (des-doctor-
       * calltech, gravacao de 22/09/2026) manda "Novo paciente na fila de
       * Pronto Atendimento" — confirmado visualmente no toast real, nao
       * so no manual. As duas frases NAO compartilham um substring
       * contiguo ("novo" e "atendimento" ficam separados por "paciente
       * na fila de pronto"), entao o casamento antigo nunca dispararia
       * no v2 sozinho — por isso as tres variantes convivem aqui. */
      novoAtendimento: [
        "novo atendimento",
        "novo paciente na fila de pronto atendimento",
        "novo paciente na fila",
      ],
    },
  };

  const seletores = JSON.parse(JSON.stringify(SELETORES_FALLBACK));
  const URL_SELETORES_PADRAO =
    "https://raw.githubusercontent.com/sodelfino/meeds-suite/main/seletores.json";

  function ehObjetoSimples(x) {
    return !!x && typeof x === "object" && !Array.isArray(x);
  }

  /* Um grupo ("rotulos", "toasts") e um objeto cujo valor de cada chave
   * e uma LISTA DE TEXTOS — dado, nunca codigo. */
  function grupoDeSeletoresValido(g) {
    if (!ehObjetoSimples(g)) return false;
    return Object.keys(g).every(function (chave) {
      const v = g[chave];
      return Array.isArray(v) && v.every(function (x) { return typeof x === "string"; });
    });
  }

  function validarSeletores(dados) {
    if (!ehObjetoSimples(dados)) return false;
    return ["rotulos", "toasts"].every(function (grupo) {
      return dados[grupo] === undefined || grupoDeSeletoresValido(dados[grupo]);
    });
  }


  function atualizarSeletoresRemoto(url) {
    const alvo = url || URL_SELETORES_PADRAO;
    try {
      return fetch(alvo, { cache: "no-store" })
        .then(function (r) {
          if (!r.ok) return null;
          return r.json();
        })
        .then(function (dados) {
          if (!dados) return false;
          if (!validarSeletores(dados)) {
            LOG.warn("[Assistente Meeds] seletores remotos com formato inesperado, mantendo fallback embutido.");
            return false;
          }
          // mescla por GRUPO, nao substitui o objeto inteiro: um arquivo
          // remoto que so corrige "mae" nao pode apagar o resto.
          Object.keys(dados).forEach(function (grupo) {
            seletores[grupo] = Object.assign({}, seletores[grupo] || {}, dados[grupo]);
          });
          // repassa ao dom-reader para a leitura de paciente ja usar
          if (seletores.rotulos) Object.assign(Dom.VARIANTES, seletores.rotulos);
          return true;
        })
        .catch(function (e) {
          LOG.warn("[Assistente Meeds] nao foi possivel buscar seletores remotos, usando fallback.", e);
          return false;
        });
    } catch (e) {
      return Promise.resolve(false);
    }
  }

  function obterSeletor(grupo, chave) {
    const g = seletores[grupo] || {};
    if (g[chave]) return g[chave].slice();
    const f = (SELETORES_FALLBACK[grupo] || {})[chave];
    return f ? f.slice() : [];
  }

  /* ------------------------------------------------------------------
   * BARRAMENTO ENTRE MODULOS
   * ------------------------------------------------------------------
   * Modulos nao se enxergam nem se importam: se um chamasse o outro pelo
   * nome, desligar um quebraria o outro, e o "adicionar o sexto sem tocar
   * nos cinco" deixaria de valer. Eles conversam por evento.
   *
   * Caso concreto que motivou isto: a busca de CID-10 precisa inserir o
   * codigo escolhido no laudo que estiver aberto — sem saber QUAL laudo e,
   * nem se algum esta aberto. Ela publica "cid:escolhido"; quem estiver
   * com o modal aberto atende. Se ninguem atender, quem publicou decide o
   * que fazer (no caso, copia para a area de transferencia).
   *
   * publicar() devolve quantos ouvintes ATENDERAM de fato — um ouvinte
   * que devolve true. E o que permite esse "se ninguem atendeu, faca
   * outra coisa".
   * ------------------------------------------------------------------ */
  function assinarEvento(nome, fn, idModulo) {
    if (!ouvintesEvento[nome]) ouvintesEvento[nome] = [];
    const registro = { fn: fn, idModulo: idModulo || null };
    ouvintesEvento[nome].push(registro);
    return function cancelar() {
      ouvintesEvento[nome] = (ouvintesEvento[nome] || []).filter(function (o) {
        return o !== registro;
      });
    };
  }

  function publicarEvento(nome, dados) {
    let atenderam = 0;
    (ouvintesEvento[nome] || []).slice().forEach(function (o) {
      try {
        if (o.fn(dados) === true) atenderam++;
      } catch (e) {
        LOG.warn("[Assistente Meeds] ouvinte do evento", nome, "falhou em", o.idModulo, e);
      }
    });
    return atenderam;
  }

  function cancelarEventosDoModulo(idModulo) {
    Object.keys(ouvintesEvento).forEach(function (nome) {
      ouvintesEvento[nome] = ouvintesEvento[nome].filter(function (o) {
        return o.idModulo !== idModulo;
      });
    });
  }

  /* ------------------------------------------------------------------
   * REGISTRO DE MODULOS
   * ------------------------------------------------------------------ */
  function registerModule(def) {
    if (!def || !def.id) {
      LOG.warn("[Assistente Meeds] registerModule chamado sem id, ignorando.");
      return;
    }
    if (porId[def.id]) {
      LOG.warn("[Assistente Meeds] modulo duplicado ignorado:", def.id);
      return;
    }
    const entrada = {
      def: def,
      rodando: false,
      cancelamentosRede: [],
      botaoHandle: null,
      deps: null,
    };
    porId[def.id] = entrada;
    registro.push(entrada);

    // Se o nucleo ja subiu (modulo registrado tarde), respeita a
    // preferencia salva e sobe o modulo na hora.
    if (iniciado && estaHabilitado(def.id)) iniciarModulo(entrada);
    return entrada;
  }

  /* O manifest.json e a FONTE DE VERDADE de nome, descricao e versao.
   * O que estiver no registerModule() do modulo vale so como reserva,
   * para o caso de o modulo nao estar listado no manifest (ex: durante o
   * desenvolvimento, antes do passo 3 do guia).
   *
   * Por que assim: nome e descricao sao texto que o administrador pode
   * querer ajustar sem abrir codigo. Se vivessem em dois lugares, um dia
   * divergiriam — foi o que aconteceu com os comentarios de posicao dos
   * botoes nos scripts antigos. Com o manifest mandando, editar o texto
   * do painel e editar um arquivo de dados. */
  function fichaDoManifesto(id) {
    if (!manifesto || !Array.isArray(manifesto.modulos)) return null;
    for (let i = 0; i < manifesto.modulos.length; i++) {
      if (manifesto.modulos[i].id === id) return manifesto.modulos[i];
    }
    return null;
  }

  /* ------------------------------------------------------------------
   * APRESENTACAO DO BOTAO — do manifest, nunca do modulo
   * ------------------------------------------------------------------
   * O rotulo, o icone e a forma do botao (com texto ou so icone) vem do
   * bloco `apresentacao` da ficha do modulo no manifest.json. O modulo
   * so diz o que fazer no clique. Ver decisao D58 em docs/ARQUITETURA.md.
   *
   * `def.botao` continua sendo lido como RESERVA — mas so serve a um
   * modulo em desenvolvimento que ainda nao esta no manifest. Nos modulos
   * empacotados, build.js reprova declarar botao no proprio arquivo, pelo
   * mesmo motivo que reprova posicao fixa: dois lugares para a mesma
   * coisa divergem.
   *
   * Devolve o spec pronto para Dock.registrarBotao, ou null quando o
   * modulo nao tem botao (cid10 e previa-pdf acoplam-se a outra tela).
   * ------------------------------------------------------------------ */
  /* Botao pela ficha do manifest (o caminho normal, D58). */
  function specDaApresentacao(def, ficha, ap) {
    if (ap.formaBotao === "nenhum" || !ap.icone) return null;
    const comRotulo = ap.formaBotao === "rotulo";
    return {
      icone: ap.icone,
      rotulo: comRotulo ? (ap.rotuloBotao || ficha.nome || "") : "",
      variante: comRotulo ? undefined : "icone",
      titulo: ap.cabecalho || ficha.nome || def.nome || "",
      prioridade: typeof ficha.prioridadeBotao === "number" ? ficha.prioridadeBotao : undefined,
    };
  }

  /* Reserva: botao declarado no proprio modulo (so para modulo em
   * desenvolvimento, que ainda nao esta no manifest). */
  function specDoProprioModulo(def) {
    if (!def.botao) return null;
    return {
      icone: def.botao.icone,
      rotulo: def.botao.rotulo,
      variante: def.botao.variante,
      titulo: def.botao.titulo || def.nome,
      prioridade: def.botao.prioridade,
    };
  }

  function montarSpecBotao(def, ficha) {
    const ap = ficha && ficha.apresentacao;
    return ap ? specDaApresentacao(def, ficha, ap) : specDoProprioModulo(def);
  }


  function listarModulos() {
    return registro.map(function (e) {
      const m = fichaDoManifesto(e.def.id) || {};
      return {
        id: e.def.id,
        temAjustes: typeof e.abrirAjustes === "function",
        temTutorial: typeof e.iniciarTutorial === "function",
        nome: m.nome || e.def.nome || e.def.id,
        descricao: m.descricao || e.def.descricao || "",
        resumo: m.resumo || "",
        icone: (m.apresentacao && m.apresentacao.icone) || "",
        versao: m.versao || e.def.versao || "?",
        habilitado: estaHabilitado(e.def.id),
        sempreAtivo: sempreAtivo(e.def.id),
        rodando: e.rodando,
      };
    });
  }

  /* Um modulo marcado com sempreAtivo no manifest nao pode ser desligado.
   * Nao e censura de opcao: sao melhorias do PROPRIO formulario do laudo
   * (a busca de CID dentro do campo, a previa do documento). Elas nao
   * criam botao nem ruido na tela — desligar so deixaria o formulario
   * pior, sem nada em troca. Por isso nao ha chave para elas no painel. */
  function sempreAtivo(id) {
    const m = fichaDoManifesto(id);
    return !!(m && m.sempreAtivo);
  }

  /* Padrao de fabrica de UM modulo.
   *
   * Quem nao declara nada entra LIGADO: um modulo novo nao pode exigir
   * que o medico descubra sozinho que precisa liga-lo.
   *
   * `padraoHabilitado: false` e o contrario — o modulo existe mas nao
   * aparece sem o medico pedir. No v2 e o caso do APAC e do CID, porque
   * o Meeds novo passou a ter os dois NATIVOS.
   *
   * `sempreAtivo` e `padraoHabilitado: false` sao contraditorios por
   * construcao: um diz "nao ha como desligar", o outro diz "entra
   * desligado". No v1 o CID era `sempreAtivo`, com a justificativa de
   * que era melhoria do formulario sem contrapartida. Essa premissa
   * caiu no Meeds novo: o campo CID agora tem busca propria, e encaixar
   * a nossa em cima significaria duas listas de autocompletar no mesmo
   * input. Por isso, no v2, o CID voltou a ser chave de verdade — e o
   * `sempreAtivo` ficou so com a previa do documento, onde a premissa
   * original continua valendo. */
  function padraoDoModulo(id) {
    const m = fichaDoManifesto(id);
    return !m || m.padraoHabilitado !== false;
  }

  /* Preferencia de habilitacao. Padrao: modulo novo entra HABILITADO,
   * para que quem ja usava os 5 scripts nao precise ligar nada na mao
   * depois de migrar. */
  function estaHabilitado(id) {
    if (sempreAtivo(id)) return true;
    const mapa = storageNucleo ? storageNucleo.ler("modulos", {}) : {};
    /* Preferencia gravada sempre vence o padrao: se o medico ligou o
     * APAC uma vez, uma atualizacao nao pode desligar de novo. */
    if (mapa && Object.prototype.hasOwnProperty.call(mapa, id)) return !!mapa[id];
    return padraoDoModulo(id);
  }

  function definirHabilitado(id, valor) {
    if (!storageNucleo) return;
    if (sempreAtivo(id)) {
      /* Nao ha caminho na interface que chegue aqui, mas a regra vale
       * tambem para quem chamar pelo console. */
      LOG.debug("[Assistente Meeds] " + id + " e sempre ativo; o pedido de desligar foi ignorado.");
      return;
    }
    storageNucleo.atualizar("modulos", {}, function (guardado) {
      const mapa = guardado || {};
      mapa[id] = !!valor;
      return mapa;
    });

    const entrada = porId[id];
    if (!entrada) return;
    // HABILITAR/DESABILITAR NAO PODE EXIGIR RELOAD (requisito do contrato)
    if (valor && !entrada.rodando) iniciarModulo(entrada);
    else if (!valor && entrada.rodando) pararModulo(entrada);
  }

  /* ------------------------------------------------------------------
   * CICLO DE VIDA DE UM MODULO
   * ------------------------------------------------------------------ */
  // Botao: a APRESENTACAO vem do manifest (montarSpecBotao), o dock
  // POSICIONA, e o modulo so diz o que fazer no clique.
  function registrarBotaoDoModulo(entrada, def, ficha) {
    const specBotao = montarSpecBotao(def, ficha);
    if (specBotao) {
      specBotao.id = def.id;
      specBotao.aoClicar = function () {
        if (typeof entrada.aoClicarBotao !== "function") return;
        try {
          entrada.aoClicarBotao();
        } catch (e) {
          LOG.warn("[Assistente Meeds] clique falhou em", def.id, e);
          avisarFalhaNoClique(entrada, specBotao);
        }
      };
      return Dock.registrarBotao(specBotao);
    }
    return null;
  }

  // Assinaturas de rede declaradas no contrato — o nucleo assina por
  // conta do modulo e guarda os cancelamentos para o stop().
  function assinarRedeDoModulo(entrada, def) {
    (def.assinaturasRede || []).forEach(function (assinatura) {
      const cancelar = Net.assinar(
        { regex: assinatura.regex, metodos: assinatura.metodos, idModulo: def.id },
        function (evt) {
          if (typeof def.aoCargaRede === "function") {
            try {
              def.aoCargaRede(evt);
            } catch (e) {
              LOG.warn("[Assistente Meeds] aoCargaRede falhou em", def.id, e);
            }
          }
        }
      );
      entrada.cancelamentosRede.push(cancelar);
    });
  }

  function iniciarModulo(entrada) {
    if (entrada.rodando) return;
    const def = entrada.def;
    const ficha = fichaDoManifesto(def.id);
    try {
      const storage = Storage.criarStorage(def.id);
      const config = storage.lerConfig(def.configPadrao || {});

      entrada.botaoHandle = registrarBotaoDoModulo(entrada, def, ficha);

      assinarRedeDoModulo(entrada, def);

      const deps = {
        core: API,
        network: {
          assinar: function (spec, cb) {
            const cancelar = Net.assinar(
              { regex: spec.regex, metodos: spec.metodos, idModulo: def.id },
              cb
            );
            entrada.cancelamentosRede.push(cancelar);
            return cancelar;
          },
        },
        dom: Dom,
        storage: storage,
        dock: {
          toast: Dock.toast,
          criarOverlay: Dock.criarOverlay,
          criarBanner: Dock.criarBanner,
          criarMolduraAlerta: Dock.criarMolduraAlerta,
          /* Para o modulo injetar CSS de elementos que ele acopla FORA
           * da propria janela — como o autocomplete de CID, que vive
           * dentro do formulario de outro modulo. */
          adicionarEstilo: Dock.adicionarEstilo,
          criarAviso: Dock.criarAviso,
        },
        decisao: Decisao,
        auth: Auth,
        config: config,
        botao: entrada.botaoHandle,
        seletor: obterSeletor,
        /* o modulo avisa o nucleo qual funcao roda no clique do botao */
        aoClicarBotao: function (fn) {
          entrada.aoClicarBotao = fn;
        },
        /* Tela de ajustes do modulo. Registrar aqui faz aparecer um link
         * "Ajustes" ao lado da chave liga/desliga no painel da
         * engrenagem. Antes, a configuracao do alarme so abria com clique
         * direito no botao — ninguem descobre isso sozinho. */
        aoAbrirAjustes: function (fn) {
          entrada.abrirAjustes = fn;
        },
        /* Mesma ideia de aoAbrirAjustes, para o tutorial guiado. Registrar
         * aqui faz aparecer o botao "🎓 Ver tutorial" ao lado de
         * "⚙️ Configurar" no painel da engrenagem. */
        aoIniciarTutorial: function (fn) {
          entrada.iniciarTutorial = fn;
        },
        /* Cadastro de medicos: unico e compartilhado. O modulo so LE a
         * lista e manda abrir o painel; quem edita e o nucleo. */
        cadastro: Cadastro,
        abrirCadastro: function () {
          raiz.MeedsSuiteManager.abrir("medicos");
        },
        abrirCadastroEstabelecimentos: function () {
          raiz.MeedsSuiteManager.abrir("estabelecimentos");
        },
        /* Chamado sempre que o cadastro muda, para o modulo redesenhar o
         * <select> de medicos sem o usuario precisar reabrir o modal. */
        aoMudarCadastro: function (fn) {
          ouvintesCadastro.push({ idModulo: def.id, fn: fn });
        },
        /* Barramento entre modulos. assinar devolve o cancelamento; o
         * nucleo tambem limpa tudo do modulo no stop(). */
        assinarEvento: function (nome, fn) {
          return assinarEvento(nome, fn, def.id);
        },
        publicarEvento: publicarEvento,
      };
      entrada.deps = deps;

      if (typeof def.start === "function") def.start(deps);
      entrada.rodando = true;
      LOG.debug("[Assistente Meeds] modulo iniciado:", def.id, def.versao);
    } catch (e) {
      LOG.error("[Assistente Meeds] falha ao iniciar modulo", def.id, e);
      // Um modulo que explode no start nao pode derrubar os outros:
      // desfazemos o que ja foi criado e seguimos.
      pararModulo(entrada, true);
    }
  }

  /* Um erro no clique de um modulo sumia no console: o medico clicava e
   * nada acontecia, sem saber se era para esperar, tentar de novo ou
   * pedir ajuda. Mesma regra de core/mensagens.js — o que houve, por que
   * e o que fazer agora. Nao afirma "nao abriu": o erro pode ter vindo
   * depois da janela aberta. Um aviso por modulo, que se atualiza em vez
   * de empilhar quando o medico tenta de novo. */
  function avisarFalhaNoClique(entrada, spec) {
    const nome = (spec && (spec.titulo || spec.rotulo)) || entrada.def.nome || entrada.def.id;
    const aviso = {
      titulo: "Algo deu errado em " + nome,
      corpo: [
        "Um erro interno interrompeu esta função, e a janela pode não ter aberto por completo.",
        "Tente de novo. Se continuar, copie o diagnóstico técnico em ⚙️ → Sobre e envie ao suporte.",
      ],
      acoes: [{
        rotulo: "Abrir Sobre",
        aoClicar: function () {
          if (raiz.MeedsSuiteManager) raiz.MeedsSuiteManager.abrir("sobre");
        },
      }],
      autoFecharMs: 20000,
    };
    if (entrada.avisoFalha && entrada.avisoFalha.estaVisivel()) entrada.avisoFalha.atualizar(aviso);
    else entrada.avisoFalha = Dock.criarAviso(aviso);
  }

  function pararModulo(entrada, silencioso) {
    const def = entrada.def;
    try {
      if (entrada.rodando && typeof def.stop === "function") def.stop();
    } catch (e) {
      LOG.warn("[Assistente Meeds] stop() falhou em", def.id, e);
    }
    entrada.cancelamentosRede.forEach(function (cancelar) {
      try {
        cancelar();
      } catch (e) {
        /* silencioso */
      }
    });
    entrada.cancelamentosRede = [];
    Net.cancelarPorModulo(def.id);
    ouvintesCadastro = ouvintesCadastro.filter(function (o) {
      return o.idModulo !== def.id;
    });
    cancelarEventosDoModulo(def.id);
    if (entrada.botaoHandle) {
      try {
        entrada.botaoHandle.remover();
      } catch (e) {
        /* silencioso */
      }
      entrada.botaoHandle = null;
    }
    entrada.aoClicarBotao = null;
    entrada.abrirAjustes = null;
    entrada.iniciarTutorial = null;
    entrada.rodando = false;
    if (!silencioso) LOG.debug("[Assistente Meeds] modulo parado:", def.id);
  }

  /* ------------------------------------------------------------------
   * BOOTSTRAP
   * ------------------------------------------------------------------ */
  const INTERVALO_RECHECAGEM_MS = 1500;

  function recheckPeriodico() {
    // Regra unica de visibilidade que os 5 scripts implementavam cada um
    // por si: na tela de login, nada da suite aparece.
    Dock.definirVisibilidadeGeral(Auth.estaLogado());
  }

  let carregouPreferencias = false;

  /* ------------------------------------------------------------------
   * LAUDOS DESLIGADOS NA PRIMEIRA INSTALACAO (v2.49.0) — sem desligar
   * de quem ja usava
   * ------------------------------------------------------------------
   * Laudo de Sete Lagoas e de Conceicao do Mato Dentro passaram a ter
   * `padraoHabilitado: false`: so servem a quem atende o municipio, e o
   * medico liga quando precisar. Mas o padrao so vale para quem NUNCA
   * mexeu na chave — e quem ja tinha o Assistente e nunca mexeu estava
   * com os dois ligados. Sem isto, a atualizacao tiraria o botao dessa
   * pessoa sem ela pedir.
   *
   * Quem ja usava: a marca de "boas-vindas vistas" existe. Para essa
   * pessoa, grava ligado o que ela tinha (so onde ela nunca escolheu).
   * Roda UMA vez por navegador; numa instalacao nova so grava a marca,
   * para que na proxima abertura — com as boas-vindas ja vistas — ela
   * nao seja confundida com quem ja usava. */
  const LAUDOS_AGORA_DESLIGADOS = ["lme-sete-lagoas", "cmd"];
  const MARCA_PADRAO_LAUDOS = "padrao_laudos_v2_49";

  function preservarLaudosDeQuemJaUsava(storage, jaUsava) {
    if (!storage || storage.ler(MARCA_PADRAO_LAUDOS, false) === true) return false;
    let mudou = false;
    if (jaUsava) {
      const mapa = storage.ler("modulos", {}) || {};
      LAUDOS_AGORA_DESLIGADOS.forEach(function (id) {
        if (!Object.prototype.hasOwnProperty.call(mapa, id)) {
          mapa[id] = true;
          mudou = true;
        }
      });
      if (mudou) storage.gravar("modulos", mapa);
    }
    storage.gravar(MARCA_PADRAO_LAUDOS, true);
    return mudou;
  }

  /* Dock: host, estado recolhido e translucidez. */
  function prepararDock() {
  Dock.garantirHost();
  /* Segunda camada contra dock duplicado: se sobrou um host de uma
   * execucao anterior (SPA que remontou a pagina), remove o orfao. */
  raiz.MeedsSuiteDiagnostico.limparDockOrfao("meeds-suite-dock-host");

  /* Estado da caixa de botoes. Fica no mesmo armazenamento duravel
   * das outras preferencias, entao sobrevive ao logout — recolheu,
   * volta recolhido. Padrao: aberta, para quem nunca mexeu nao
   * estranhar a tela. */
  Dock.definirRecolhido(storageNucleo.ler("dock_recolhido", false) === true);
  Dock.aoAlternarRecolhido(function (valor) {
    storageNucleo.gravar("dock_recolhido", !!valor);
  });

  /* Translucidez em repouso: comportamento padrao, sem chave. O pedido
   * que originou isto foi "que nao atrapalhe a visualizacao da tela",
   * e o alarme — o unico que nao pode passar despercebido — ja e
   * excecao e nunca fica translucido. A preferencia antiga deixa de
   * valer, e a chave saiu do painel (ver D30). */
  Dock.definirTranslucidez(true);
  storageNucleo.remover("dock_translucido");
  }

  /* Migracoes de dados guardados de versoes anteriores (cadastro,
   * historico, preferencias, modelos, laudos, municipio por CNES). Rodam
   * antes de qualquer modulo subir, na mesma ordem de sempre. */
  function rodarMigracoes() {
  /* MIGRACAO DO CADASTRO — roda antes de qualquer modulo subir, para
   * que o primeiro <select> de medicos ja apareca preenchido. */
  Cadastro.migrarSeNecessario();
  /* Tira do disco o nome completo de paciente que o historico do APAC
   * gravava na versao anterior, convertendo para a referencia curta. */
  raiz.MeedsSuiteHistorico.migrarHistoricoApac();
  raiz.MeedsSuiteHistorico.migrarHistoricoApacGlobal();

  /* A preferencia de ligado/desligado tambem e por id: sem isto, quem
   * tinha desligado a APAC de Itauna veria a APAC global aparecer
   * sozinha, e quem a tinha ligada perderia a escolha. */
  (function migrarPreferenciaApac() {
    const mapa = storageNucleo.ler("modulos", {}) || {};
    if (Object.prototype.hasOwnProperty.call(mapa, "apac-itauna")) {
      if (!Object.prototype.hasOwnProperty.call(mapa, "apac")) mapa.apac = mapa["apac-itauna"];
      delete mapa["apac-itauna"];
      storageNucleo.gravar("modulos", mapa);
      LOG.debug("[Assistente Meeds] preferencia da APAC migrada de apac-itauna para apac.");
    }
  })();

  /* Antes da APAC global o estabelecimento era salvo sem municipio.
   * A regra de compatibilidade mostra esses cadastros em TODAS as
   * cidades — o que ate a versao anterior era inofensivo (so existia
   * Itauna) e agora deixaria o CNES de Itauna a um clique de sair numa
   * APAC de Betim. Aqui o municipio e preenchido pelo CNES, que e
   * unico e esta em dados/apac.json: e conferencia, nao adivinhacao.
   * Quem tem um CNES que nao esta na tabela fica como estava. */
  /* Antes da APAC global o estabelecimento era salvo sem municipio.
   * A regra de compatibilidade mostra esses cadastros em TODAS as
   * cidades — inofensivo enquanto so existia Itauna, mas agora isso
   * deixaria o CNES de Itauna a um clique de sair numa APAC de Betim.
   * O municipio e preenchido pelo CNES, que consta em dados/apac.json. */
  /* Modelos salvos sob o id antigo da APAC seguem o mesmo caminho da
   * preferencia e do historico — quem renomeia um modulo herda a
   * obrigacao de levar junto o que o medico guardou nele. */
  if (raiz.MeedsSuiteModelos) raiz.MeedsSuiteModelos.migrarId("apac-itauna", "apac");

  preservarLaudosDeQuemJaUsava(storageNucleo, raiz.MeedsSuiteDiagnostico.boasVindasConcluidas());

  (function carimbarMunicipioPeloCnes() {
    const dados = raiz.MEEDS_DADOS_APAC;
    if (!dados || !dados.municipios || !Cadastro || !Cadastro.preencherMunicipioPeloCnes) return;
    const deQuemE = {};
    Object.keys(dados.municipios).forEach(function (cidade) {
      (dados.municipios[cidade].estabelecimentos || []).forEach(function (e) {
        if (e && e.cnes) deQuemE[String(e.cnes).replace(/\D/g, "")] = cidade;
      });
    });
    const mudou = Cadastro.preencherMunicipioPeloCnes(deQuemE);
    if (mudou) LOG.debug("[Assistente Meeds] municipio preenchido em", mudou, "estabelecimento(s) pelo CNES.");
  })();
  }

  /* O que o medico ve ao abrir, depois que tudo subiu: */
  function avisosDeEntrada() {
  /* Aviso de atualizacao: compara a versao atual com a ultima que o
   * medico viu. Roda ANTES do diagnostico de propósito — quem acabou
   * de instalar tem que ver as boas-vindas, nao um "atualizado". */
  raiz.MeedsSuiteNovidades.verificar({ dock: Dock, versaoAtual: VERSAO_NUCLEO });

  /* Boas-vindas na primeira vez e aviso se os scripts antigos ainda
   * estiverem ativos (eles rodam em document-idle, entao a checagem
   * espera alguns segundos antes de olhar o DOM). */
  raiz.MeedsSuiteDiagnostico.verificar(Dock, storageNucleo);
  }

  function iniciar(opcoes) {
    if (iniciado) return;
    opcoes = opcoes || {};
    manifesto = opcoes.manifesto || null;

    if (!Auth.ehFramePrincipal()) {
      // TRAVA DE FRAME: uma vez, no nucleo, em vez de cinco vezes.
      return;
    }

    /* No Safari/iPad as preferencias vivem no IndexedDB, que e
     * assincrono. Nenhum modulo pode subir antes de elas estarem em
     * memoria: quem le um cache vazio acha que nunca foi configurado e
     * liga sozinho — exatamente o bug que estamos consertando.
     *
     * No Tampermonkey isto resolve no mesmo instante (a leitura ja e
     * sincrona), entao o boot nao fica mais lento la. */
    if (!carregouPreferencias) {
      Storage.carregar()
        .catch(function (e) {
          LOG.warn("[Assistente Meeds] preferencias nao carregaram, usando padroes.", e);
        })
        .then(function () {
          carregouPreferencias = true;
          iniciar(opcoes);
        });
      return;
    }

    storageNucleo = Storage.storageDoNucleo();
    if (raiz.MeedsSuiteNoturno) raiz.MeedsSuiteNoturno.iniciar();
    prepararDock();

    // engrenagem: SEMPRE presente, mesmo com todos os modulos desligados
    /* Migracoes de dados guardados — rodam antes de qualquer modulo subir. */
    rodarMigracoes();

    raiz.MeedsSuiteManager.montar({
      dock: Dock,
      listarModulos: listarModulos,
      estaHabilitado: estaHabilitado,
      definirHabilitado: definirHabilitado,
      versaoNucleo: VERSAO_NUCLEO,
      manifesto: manifesto,
      dockTranslucido: function (valor) {
        return API.dockTranslucido(valor);
      },
      contato: (manifesto && manifesto.contato) || null,
      abrirAjustesDe: function (id) {
        if (porId[id] && typeof porId[id].abrirAjustes === "function") porId[id].abrirAjustes();
      },
      abrirTutorialDe: function (id) {
        if (porId[id] && typeof porId[id].iniciarTutorial === "function") porId[id].iniciarTutorial();
      },
      aoMudarCadastro: function () {
        ouvintesCadastro.forEach(function (o) {
          try {
            o.fn();
          } catch (e) {
            LOG.warn("[Assistente Meeds] ouvinte de cadastro falhou em", o.idModulo, e);
          }
        });
      },
    });

    registro.forEach(function (entrada) {
      if (estaHabilitado(entrada.def.id)) iniciarModulo(entrada);
    });

    recheckPeriodico();
    setInterval(recheckPeriodico, INTERVALO_RECHECAGEM_MS);

    atualizarSeletoresRemoto(opcoes.urlSeletores);

    avisosDeEntrada();

    iniciado = true;
    LOG.debug("[Assistente Meeds] nucleo " + VERSAO_NUCLEO + " iniciado com " + registro.length + " modulo(s).");
  }

  var API = { // eslint-disable-line no-var -- usada antes desta linha; com let/const daria erro de zona morta (TDZ)
    versao: VERSAO_NUCLEO,
    novidades: raiz.MeedsSuiteNovidades,
    registerModule: registerModule,
    listarModulos: listarModulos,
    /* so para teste (tests/padrao-laudos.test.js) */
    _preservarLaudosDeQuemJaUsava: preservarLaudosDeQuemJaUsava,
    estaHabilitado: estaHabilitado,
    definirHabilitado: definirHabilitado,
    iniciar: iniciar,
    toast: function (msg, ms) {
      Dock.toast(msg, ms);
    },
    seletor: obterSeletor,
    atualizarSeletoresRemoto: atualizarSeletoresRemoto,
    cadastro: Cadastro,
    assinarEvento: assinarEvento,
    publicarEvento: publicarEvento,
    /* Aparencia do dock. Fica na API do NUCLEO e nao nas dependencias
     * do modulo de proposito: como o modulo nao decide posicao de botao,
     * tambem nao decide opacidade da pilha inteira. Quem chama isto e o
     * painel da engrenagem.
     *
     * (No v2 esta funcao foi parar, por engano, no objeto de
     * dependencias do modulo — o `abrirCadastro` existe nos dois, e a
     * ancora pegou o errado. Daria a um modulo qualquer o poder de
     * apagar a pilha inteira.) */
    dockTranslucido: function (valor) {
      if (valor === undefined) return Dock.estaTranslucido();
      Dock.definirTranslucidez(!!valor);
      if (storageNucleo) storageNucleo.gravar("dock_translucido", !!valor);
      return !!valor;
    },
    abrirCadastro: function () {
      raiz.MeedsSuiteManager.abrir("medicos");
    },
    abrirCadastroEstabelecimentos: function () {
      raiz.MeedsSuiteManager.abrir("estabelecimentos");
    },
    formatos: raiz.MeedsSuiteFormatos,
    dom: Dom,
    decisao: Decisao,
    auth: Auth,
    _registro: registro,
    _pararModulo: function (id) {
      if (porId[id]) pararModulo(porId[id]);
    },
  };

  raiz.MeedsSuite = API;
})(typeof unsafeWindow !== "undefined" ? unsafeWindow : typeof window !== "undefined" ? window : globalThis);
