/* ------------------------------------------------------------------
 * modules/remume/index.js
 * Origem: sodelfino/meeds-remume-assistant -> meeds-remume-assistant.user.js v1.7.4
 * ------------------------------------------------------------------
 * O QUE MUDOU NA MIGRACAO (e o que NAO mudou)
 *  - REMOVIDO daqui: trava de frame, deteccao de login, patch proprio de
 *    fetch/XHR, o POSICAO_BOTAO (bottom:224px / right:80px) e o loop
 *    proprio de recheque de login. Tudo isso e do nucleo agora.
 *  - PRESERVADO sem alteracao de comportamento: o motor de busca inteiro
 *    (normalizacao, tokenizacao, equivalencia fonetica, Levenshtein com
 *    distancia absoluta maxima, sinonimos por FRASE exigindo casamento
 *    exato, indice por cidade em cache, dica de "termo reconhecido"),
 *    a deteccao de municipio pela API com os quatro formatos de payload,
 *    a deteccao por DOM que RECUSA escolher quando acha mais de um
 *    municipio, o selo de "Local de acesso", a navegacao por teclado, o
 *    botao de copiar com fallback e a atualizacao remota do remumes.json
 *    com validacao de formato e fallback embutido.
 *  - A logica de busca abaixo foi extraida do arquivo original em vez de
 *    reescrita, justamente para nao perder nenhuma das correcoes finas
 *    que ela ja carrega (ex: "novalgina" x "valina", "buscopan" x
 *    "escetamina", a letra "b" de "complexo_b" batendo em tudo).
 *
 * PRIVACIDADE: o JSON do atendimento fica so em memoria; nada de
 * paciente e gravado nem enviado para fora.
 * ------------------------------------------------------------------ */
(function (raiz) {
  "use strict";

  // Log pelo adaptador (core/log.js); console direto so se o arquivo rodar sozinho.
  const LOG = raiz.MeedsSuiteLog || raiz.console || console;

  /* Base de dados: comeca no fallback embutido (gerado por
   * scripts/sync-fallback.js) e e substituida pela versao remota assim
   * que a pagina carrega, se a busca der certo. */
  const REMUMES = JSON.parse(JSON.stringify(raiz.MEEDS_REMUMES_FALLBACK || { _meta: {} }));

  const REMUMES_URL =
    "https://raw.githubusercontent.com/sodelfino/meeds-suite/main/modules/remume/remumes.json";

  let d = null;        // deps do nucleo
  let refs = null;     // referencias da UI
  let overlay = null;
  let timers = [];
  let atendimentoAtual = null;   // ultimo JSON de /api/v1/Atendimento/{id}
  let municipioDetectado = null; // chave de REMUMES inferida da API/DOM

  /* ----------------------------------------------------------------
   * HELPERS DE TEXTO — normalizarTexto agora vem do dom-reader do
   * nucleo (mesma implementacao), o resto e local. A tokenizacao mora
   * em core/busca.js (tokenizarTexto); este modulo nao tokeniza.
   * ---------------------------------------------------------------- */
  function normalizarTexto(str) {
    return raiz.MeedsSuiteDom.normalizarTexto(str);
  }

  // "_meta" e chave reservada (nao e municipio): quem itera "os
  // municipios cadastrados" tem que ignora-la, sempre via esta funcao.
  function chavesMunicipios(objeto) {
    return Object.keys(objeto).filter(function (chave) { return chave !== "_meta"; });
  }
  /* ---- motor de busca (extraido do original, sem alteracao) ---- */




const PREFIXOS_INSTITUCIONAIS = [
    "prefeitura municipal de ",
    "prefeitura de ",
    "municipio de ",
    "fundacao municipal de saude de ",
    "secretaria municipal de saude de ",
    "secretaria de saude de ",
  ];

function extrairNomeCidade(razaoSocialNome) {
    if (!razaoSocialNome) return null;
    /* O nucleo (core/municipio.js) sabe os DOIS formatos de nome de
     * cliente: "PREFEITURA MUNICIPAL DE MACAÉ" e o novo "MACAÉ - RJ".
     * A reserva abaixo so roda se este arquivo for carregado sozinho. */
    if (raiz.MeedsSuiteMunicipio && typeof raiz.MeedsSuiteMunicipio.extrairNomeCidade === "function") {
      return raiz.MeedsSuiteMunicipio.extrairNomeCidade(razaoSocialNome);
    }
    let nome = normalizarTexto(razaoSocialNome);
    for (const prefixo of PREFIXOS_INSTITUCIONAIS) {
      if (nome.startsWith(prefixo)) {
        nome = nome.slice(prefixo.length);
        break;
      }
    }
    return nome.replace(/\s*(?:[-–/]\s*[a-z]{2}|\([a-z]{2}\))$/, "").trim();
  }

function detectarMunicipioDoAtendimento(atendimento) {
    if (!atendimento || typeof atendimento !== "object") return null;

    const candidatos = [];

    // formato mais comum: atendimento.cliente = { razaoSocialNome }
    if (atendimento.cliente && atendimento.cliente.razaoSocialNome) {
      candidatos.push(atendimento.cliente.razaoSocialNome);
    }

    // paciente.cliente = { razaoSocialNome }
    if (atendimento.paciente && atendimento.paciente.cliente && atendimento.paciente.cliente.razaoSocialNome) {
      candidatos.push(atendimento.paciente.cliente.razaoSocialNome);
    }

    // atendimento.clienteId + lista atendimento.clientes[]
    if (atendimento.clienteId && Array.isArray(atendimento.clientes)) {
      const match = atendimento.clientes.find((c) => c && c.id === atendimento.clienteId);
      if (match && match.razaoSocialNome) candidatos.push(match.razaoSocialNome);
    }

    // fallback: lista de clientes com um unico item
    if (Array.isArray(atendimento.clientes) && atendimento.clientes.length === 1) {
      const unico = atendimento.clientes[0];
      if (unico && unico.razaoSocialNome) candidatos.push(unico.razaoSocialNome);
    }

    for (const candidato of candidatos) {
      const nomeCidade = extrairNomeCidade(candidato);
      const chave = encontrarMunicipioNaBase(nomeCidade);
      if (chave) return chave;
    }

    return null;
  }

function separarLocalAcesso(texto) {
    const idx = texto.lastIndexOf(MARCADOR_LOCAL);
    if (idx === -1) return { nome: texto, local: null };
    const nome = texto.slice(0, idx).trim();
    let local = texto.slice(idx + MARCADOR_LOCAL.length).trim();
    if (local.endsWith(")")) local = local.slice(0, -1).trim();
    if (!nome || !local) return { nome: texto, local: null };
    return { nome, local };
  }

  /* O fallback embutido (modules/remume/assets/fallback.js) guarda cada
   * item como STRING, e o marcador de receituario vem depois do de
   * local — entao precisa sair PRIMEIRO, da direita para a esquerda,
   * antes de separarLocalAcesso() rodar no que sobrar. Ver
   * scripts/sync-fallback.js (itemParaStringLegado). */
  const REGEX_MARCADOR_RECEITUARIO = /\s*\[Receituário:\s*(amarela|azul)\]\s*$/i;

  function separarReceituario(texto) {
    const m = REGEX_MARCADOR_RECEITUARIO.exec(texto);
    if (!m) return { texto: texto, receituario: null };
    return { texto: texto.slice(0, m.index).trim(), receituario: m[1].toLowerCase() };
  }

/* "receituario": so existe quando o municipio marcou o medicamento como
   * sujeito a Notificacao de Receita A (amarela) ou B (azul) — a lista de
   * entorpecentes/psicotropicos puros da Portaria 344/98, sem o desconto
   * de dose que tira alguns itens dessa exigencia (ver RECEITUARIO_AVISO
   * abaixo). Nao inventa: fica null quando a fonte nao informa. */
  const RECEITUARIOS_VALIDOS = { amarela: true, azul: true };

  /* Notificacao de Receita A (amarela) e B (azul) ainda nao tem
   * aprovacao para prescricao digital. Se o medicamento entrar
   * JUNTO com outros numa mesma prescricao eletronica, o pedido nao
   * sai como esses receituarios exigem e o paciente pode nao
   * conseguir retirar na farmacia — precisa ir separado, para um
   * medico presencial transcrever na receita fisica correspondente. */
  const RECEITUARIO_INFO = {
    amarela: {
      icone: "🟡",
      rotulo: "Receita Amarela",
      // uma linha (02/12/2026): o selo ja diz a cor; o porque esta no comentario acima
      aviso: "Prescreva separado: Notificação de Receita A (amarela), transcrita em papel por médico presencial.",
    },
    azul: {
      icone: "🔵",
      rotulo: "Receita Azul",
      // uma linha (02/12/2026): o selo ja diz a cor; o porque esta no comentario acima
      aviso: "Prescreva separado: Notificação de Receita B (azul), transcrita em papel por médico presencial.",
    },
  };

  function normalizarItemRemume(item) {
    if (typeof item === "string") {
      const semReceituario = separarReceituario(item);
      const partes = separarLocalAcesso(semReceituario.texto);
      return { nome: partes.nome, local: partes.local, receituario: semReceituario.receituario };
    }
    if (item && typeof item === "object") {
      const receituario = RECEITUARIOS_VALIDOS[item.receituario] ? item.receituario : null;
      return { nome: item.nome || "", local: item.local || null, receituario: receituario };
    }
    return { nome: String(item), local: null, receituario: null };
  }

const FORMAS_FARMACEUTICAS_RX = new RegExp(
    "\\b(" +
      [
        "comprimido", "revestido", "dispersivel", "mastigavel", "sublingual",
        "capsula", "dragea", "drageia",
        "solucao", "suspensao", "xarope", "elixir", "emulsao",
        "pomada", "creme", "gel", "locao",
        "spray", "aerossol", "po", "granulado", "sache",
        "adesivo", "transdermico",
        "ampola", "frasco", "injetavel", "gotas",
        "supositorio", "ovulo", "colirio",
        "caneta", "liofilizado", "inalante", "nasal",
        "oftalmica", "dermatologica", "vaginal", "retal",
      ].join("|") +
      ")\\b"
  );;

/* Concentracao de verdade: numero SEGUIDO DE UNIDADE.
   *
   * A versao anterior cortava no primeiro digito, qualquer um, e o
   * resultado ia para a tela como "voce quis dizer". Nos 2.793 itens
   * dos 11 municipios isso produzia 20 textos quebrados, entre eles
   * "Piridoxina (Vitamina B" e "Colecalciferol (Vitamina D" — o digito
   * que disparava o corte era o da propria vitamina. */
  const CONCENTRACAO_RX = /\d+[\d.,]*\s*(mg\/ml|mcg\/ml|g\/ml|ui\/ml|mg\/g|mg|mcg|kg|g|ui|ml|%)/;

  function extrairPrincipioAtivo(nome) {
    const nomeNormalizado = normalizarTexto(nome);

    const mConc = nomeNormalizado.match(CONCENTRACAO_RX);
    const idxConc = mConc ? mConc.index : -1;

    /* Forma no INICIO faz parte do nome do produto ("Solução Ringer",
     * "Sachê oral Polimixina"): cortar ali deixaria o principio vazio e
     * a funcao devolveria a linha inteira, que nao ajuda ninguem.
     * Procura entao a primeira ocorrencia depois do inicio. */
    let idxForma = -1;
    const rx = new RegExp(FORMAS_FARMACEUTICAS_RX.source, "g");
    let m;
    while ((m = rx.exec(nomeNormalizado)) !== null) {
      if (m.index > 0) {
        idxForma = m.index;
        break;
      }
    }

    const candidatos = [idxConc, idxForma].filter((i) => i > 0);
    if (candidatos.length === 0) return nome.trim();

    // remocao de acento via NFD preserva a contagem de caracteres 1:1 com
    // o original, entao o mesmo indice serve pra cortar a string ORIGINAL
    // sem perder a acentuacao no texto exibido ao medico.
    let principio = nome.slice(0, Math.min(...candidatos));

    /* Parentese aberto e nao fechado significa que o corte caiu DENTRO
     * de um aposto — "Lamivudina (3TC)" virava "Lamivudina (". Recua
     * para antes dele: melhor entregar o nome curto e correto do que um
     * fragmento com pontuacao pendurada. */
    const abre = (principio.match(/\(/g) || []).length;
    const fecha = (principio.match(/\)/g) || []).length;
    if (abre > fecha) principio = principio.slice(0, principio.lastIndexOf("("));

    principio = principio.trim().replace(/[\s,;:\-–—(]+$/, "").trim();
    return normalizarTexto(principio).length >= 3 ? principio : nome.trim();
  }

/* ------------------------------------------------------------------
   * TRADUTOR DE MARCA -> PRINCIPIO ATIVO
   * ------------------------------------------------------------------
   * REGRA DE OURO: esta tabela NUNCA e fonte de medicamento. A REMUME do
   * municipio e a unica fonte de verdade. A tabela so traduz o que o
   * medico digitou ("Tylenol") para o nome que se procura DENTRO da
   * lista ("Paracetamol"). Se o principio ativo traduzido nao estiver na
   * REMUME daquele municipio, o Assistente diz que nao consta e NAO
   * oferece o item — em hipotese nenhuma um resultado vem daqui.
   *
   * O conteudo vem de dados/marcas-medicamentos.json, editavel pelo
   * administrador sem tocar em codigo. */
  const MARCAS = (raiz.MEEDS_MARCAS && raiz.MEEDS_MARCAS.marcas) || [];

  /* Indice de busca das MARCAS (nao dos medicamentos): serve so para
   * reconhecer o nome comercial digitado, inclusive com erro leve. */
  let _indiceMarcas = null;

  function indiceDeMarcas() {
    if (!_indiceMarcas) {
      _indiceMarcas = raiz.MeedsSuiteBusca.criarIndice(MARCAS, function (m) {
        return m.marca;
      });
    }
    return _indiceMarcas;
  }

  /* Devolve { marca, principioAtivo } quando o que foi digitado e um nome
   * comercial reconhecido. Exige casamento exato ou erro leve NO NOME DA
   * MARCA — nao vale aproximar marca por fonetica, que abriria espaco
   * para traduzir para o farmaco errado. */
  function traduzirMarca(termo) {
    const alvo = normalizarTexto(termo);
    if (!alvo) return null;

    for (let i = 0; i < MARCAS.length; i++) {
      if (normalizarTexto(MARCAS[i].marca) === alvo) return MARCAS[i];
    }

    const r = raiz.MeedsSuiteBusca.buscar(termo, indiceDeMarcas(), {
      limite: 1,
      fonetica: false, // ver comentario acima
    });
    return r.melhor || null;
  }


const CONFIG_BUSCA = {
    LIMITE_RESULTADOS: 80,
    /* Teto da dica "voce quis dizer". Nome de principio ativo nao passa
     * disso nem nas associacoes mais longas da base. */
    MAX_LEN_DICA_TERMO: 60,
    LIMIAR_FUZZY: 0.6,
    BONUS_COMECA_COM: 0.2,
    // tamanho minimo do termo digitado para exibir a dica de "termo
    // reconhecido" — abaixo disso o fuzzy fica ruidoso demais pra avisar
    // com confianca que houve correcao.
    MIN_LEN_DICA_TERMO: 4,
  };




function buscarMedicamentos(termo, cidade) {
    /* PIPELINE
     *   1. o que foi digitado e um nome comercial? -> traduz para o
     *      principio ativo e passa a procurar POR ELE;
     *   2. busca dentro da REMUME do municipio (camada exata/parecida e,
     *      se nada aparecer, fonetica);
     *   3. se a marca foi reconhecida mas o principio ativo nao esta na
     *      lista, devolve "nao consta" — sem oferecer nada.
     *
     * Em nenhum ponto um item entra no resultado vindo da tabela de
     * marcas: ela so muda O QUE se procura, nunca ONDE. */
    const indice = obterIndiceBusca(cidade);
    const marca = traduzirMarca(termo);
    const termoDeBusca = marca ? marca.principioAtivo : termo;

    const r = raiz.MeedsSuiteBusca.buscar(termoDeBusca, indice, {
      limite: CONFIG_BUSCA.LIMITE_RESULTADOS,
      config: CONFIG_BUSCA,
    });

    /* Marca reconhecida e principio ativo ausente da REMUME deste
     * municipio: e o caso do "Tylenol em municipio que so tem dipirona".
     * O medico precisa saber que nao ha — e nao ver uma lista vazia sem
     * explicacao, nem (pior) um item que nao existe na lista. */
    if (marca && r.itens.length === 0) {
      return {
        itens: [],
        termoReconhecido: null,
        marca: marca,
        naoConsta: true,
      };
    }

    let termoReconhecido = null;
    if (!marca && r.melhor && (r.viaFuzzy || r.viaFonetica)) {
      const principioAtivo = extrairPrincipioAtivo(r.melhor.nome);
      if (
        principioAtivo &&
        /* Quando o item nao tem concentracao nem forma onde cortar — e
         * o caso de "Nutrição Parenteral Tripla ... via venosa
         * central." — a extracao devolve a linha inteira, por contrato.
         * Isso serve para busca, mas nao para a dica "voce quis dizer":
         * um paragrafo inteiro ali confunde em vez de ajudar. */
        principioAtivo.length <= CONFIG_BUSCA.MAX_LEN_DICA_TERMO &&
        normalizarTexto(principioAtivo) !== normalizarTexto(termo) &&
        normalizarTexto(termo).length >= CONFIG_BUSCA.MIN_LEN_DICA_TERMO
      ) {
        termoReconhecido = principioAtivo;
      }
    }

    return {
      itens: r.itens.map(function (x) {
        return { nome: x.nome, local: x.local, receituario: x.receituario || null };
      }),
      termoReconhecido: termoReconhecido,
      marca: marca,
      naoConsta: false,
      viaFonetica: r.viaFonetica,
    };
  }

function destacarTrecho(texto, termoOriginal) {
    if (!termoOriginal) return escapeHtml(texto);
    // normalizarTexto junta espacos: o texto exibido tambem, para o indice valer nos dois
    texto = String(texto).normalize("NFC").replace(/\s+/g, " ").trim();
    const normTexto = normalizarTexto(texto);
    const normTermo = normalizarTexto(termoOriginal);
    const idx = normTexto.indexOf(normTermo);
    if (idx === -1) return escapeHtml(texto);
    const antes = texto.slice(0, idx);
    const meio = texto.slice(idx, idx + normTermo.length);
    const depois = texto.slice(idx + normTermo.length);
    return `${escapeHtml(antes)}<mark>${escapeHtml(meio)}</mark>${escapeHtml(depois)}`;
  }

function copiarParaAreaDeTransferencia(texto, botao) {
    const marcarSucesso = () => {
      const original = botao.textContent;
      botao.textContent = "✅"; // check
      botao.disabled = true;
      setTimeout(() => {
        botao.textContent = original;
        botao.disabled = false;
      }, 1200);
    };

    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(texto).then(marcarSucesso).catch(() => {
        copiarComFallback(texto, marcarSucesso);
      });
    } else {
      copiarComFallback(texto, marcarSucesso);
    }
  }

function copiarComFallback(texto, callback) {
    try {
      const textarea = document.createElement("textarea");
      textarea.value = texto;
      textarea.style.position = "fixed";
      textarea.style.opacity = "0";
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand("copy");
      document.body.removeChild(textarea);
      callback();
    } catch (e) {
      /* silencioso */
    }
  }

function moverFocoResultado(delta) {
    if (itensRenderizados.length === 0) return;
    const anterior = itensRenderizados[indiceFocado];
    if (anterior) anterior.li.classList.remove("rm-focado");

    indiceFocado = Math.min(Math.max(indiceFocado + delta, 0), itensRenderizados.length - 1);

    const atual = itensRenderizados[indiceFocado];
    if (atual) {
      atual.li.classList.add("rm-focado");
      atual.li.scrollIntoView({ block: "nearest" });
    }
  }
  /* ---- constantes auxiliares usadas pelo motor acima ---- */
  var MARCADOR_LOCAL = "(Local de acesso:"; // eslint-disable-line no-var -- usada antes desta linha; com let/const daria erro de zona morta (TDZ)

  function escapeHtml(str) {
    return String(str == null ? "" : str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");
  }

  function encontrarMunicipioNaBase(nomeCidadeNormalizado) {
    if (!nomeCidadeNormalizado) return null;
    const chaves = chavesMunicipios(REMUMES);
    for (let i = 0; i < chaves.length; i++) {
      if (normalizarTexto(chaves[i]) === nomeCidadeNormalizado) return chaves[i];
    }
    return null;
  }

  /* Sinal independente da API: varre o texto da pagina procurando nomes
   * de municipios conhecidos. O medico atende uma fila multi-tenant, entao
   * mais de um nome pode aparecer ao mesmo tempo (ex: lista de clientes do
   * proprio medico). Nesse caso e mais seguro NAO escolher nenhum do que
   * arriscar o municipio errado — o medico sempre pode selecionar na mao.
   * A regra "so decide se for unico" agora vem do decision-engine. */
  function detectarMunicipioNoDOM() {
    try {
      const textoPagina = raiz.MeedsSuiteDom.textoDaPaginaNormalizado();
      if (!textoPagina) return null;
      const encontrados = chavesMunicipios(REMUMES).filter(function (chave) {
        return textoPagina.indexOf(normalizarTexto(chave)) !== -1;
      });
      return raiz.MeedsSuiteDecisao.unicoOuNada(encontrados);
    } catch (e) {
      return null;
    }
  }

  /* ---- indice de busca por municipio (tokens pre-calculados) ----
   * Recalculado sozinho sempre que o array daquela cidade muda (ex:
   * depois da busca remota substituir os dados). A comparacao e por
   * IDENTIDADE do array, nao por conteudo — barata e suficiente. */
  const _indiceBuscaPorCidade = new Map();

  function obterIndiceBusca(cidade) {
    const lista = REMUMES[cidade] || [];
    const cacheado = _indiceBuscaPorCidade.get(cidade);
    if (cacheado && cacheado.origem === lista) return cacheado.indice;

    // normaliza os itens; o texto pesquisavel inclui o local de acesso,
    // para o medico poder digitar "HPM" e achar o que esta disponivel la
    const itens = lista.map(normalizarItemRemume);
    const indice = raiz.MeedsSuiteBusca.criarIndice(itens, function (item) {
      return item.local ? item.nome + " " + item.local : item.nome;
    });

    _indiceBuscaPorCidade.set(cidade, { origem: lista, indice: indice });
    return indice;
  }

  /* ---- estado da navegacao por teclado ---- */
  var itensRenderizados = []; // eslint-disable-line no-var -- usada antes desta linha; com let/const daria erro de zona morta (TDZ)
  var indiceFocado = -1; // eslint-disable-line no-var -- usada antes desta linha; com let/const daria erro de zona morta (TDZ)

  /* ----------------------------------------------------------------
   * ATUALIZACAO REMOTA DA BASE
   * Busca a lista mais atual de um JSON hospedado. NAO envolve dado de
   * paciente — e so a lista publica de medicamentos por municipio, o
   * mesmo tipo de dado que ja estava embutido. Quem mantem o link
   * atualiza as REMUMEs sem redistribuir o script. Se falhar por
   * qualquer razao, segue com a copia embutida.
   * ---------------------------------------------------------------- */
  function validarFormatoRemumes(dados) {
    if (!dados || typeof dados !== "object" || Array.isArray(dados)) return false;
    const chaves = chavesMunicipios(dados);
    if (chaves.length === 0) return false;
    // avisosItens fora de lista quebraria avisosDoItem a cada resultado da busca
    const avisosItens = dados._meta && dados._meta.avisosItens;
    if (avisosItens && !Object.keys(avisosItens).every(function (c) { return Array.isArray(avisosItens[c]); })) return false;
    return chaves.every(function (chave) {
      return Array.isArray(dados[chave]);
    });
  }

  function atualizarRemumesRemoto() {
    return fetch(REMUMES_URL, { cache: "no-store" })
      .then(function (r) {
        if (!r.ok) return null;
        return r.json();
      })
      .then(function (dadosRemotos) {
        if (!dadosRemotos) return false;
        if (!validarFormatoRemumes(dadosRemotos)) {
          LOG.warn("[Assistente REMUME] JSON remoto com formato inesperado, mantendo copia local.");
          return false;
        }
        Object.keys(REMUMES).forEach(function (chave) {
          delete REMUMES[chave];
        });
        Object.assign(REMUMES, dadosRemotos);
        _indiceBuscaPorCidade.clear();
        reconstruirOpcoesMunicipio();
        return true;
      })
      .catch(function (e) {
        LOG.warn("[Assistente REMUME] nao foi possivel buscar a lista remota, usando copia local.", e);
        return false;
      });
  }

  /* ----------------------------------------------------------------
   * DETECCAO DE MUNICIPIO (rede + DOM)
   * ---------------------------------------------------------------- */
  function aplicarNovoMunicipioDetectado(municipio) {
    if (!municipio || municipio === municipioDetectado) return;
    municipioDetectado = municipio;
    atualizarUIComMunicipio(municipio);
  }

  function processarRespostaAtendimento(dadosJson) {
    try {
      atendimentoAtual = dadosJson;
      const municipio = detectarMunicipioDoAtendimento(dadosJson) || detectarMunicipioNoDOM();
      aplicarNovoMunicipioDetectado(municipio);
    } catch (e) {
      /* silencioso: nunca deve quebrar a pagina do Meeds */
    }
  }

  /* O Meeds e uma SPA: ao trocar de paciente nem sempre refaz a chamada
   * GET /api/v1/Atendimento/{id} (pode atualizar via WebSocket ou
   * reaproveitar dados carregados). Sem esta varredura periodica, o
   * municipio detectado travava no primeiro paciente do plantao. */
  function tentarAtualizarMunicipioViaDOM() {
    aplicarNovoMunicipioDetectado(detectarMunicipioNoDOM());
  }

  /* ----------------------------------------------------------------
   * UI — o overlay vem posicionado do dock; aqui so o conteudo.
   * ---------------------------------------------------------------- */
  const CSS = [
    ".rm-modal { width:100%; max-width:640px; max-height:86vh; background:#fff; border-radius:20px; box-shadow:0 24px 60px rgba(15,23,42,.35); display:flex; flex-direction:column; overflow:hidden; }",
    ".rm-modal header { background:#fff; color:var(--ms-texto); padding:16px 18px; border-bottom:1px solid #eef1f4; display:flex; align-items:center; gap:12px; }", ".rm-modal header > div { flex:1; min-width:0; }", ".rm-modal header::before { content:''; width:40px; height:40px; border-radius:12px; background:#fff0f0 url(\"data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20viewBox%3D%220%200%2024%2024%22%20fill%3D%22none%22%3E%3Cg%20transform%3D%22rotate%28-45%2012%2012%29%22%3E%3Crect%20x%3D%223%22%20y%3D%228%22%20width%3D%2218%22%20height%3D%228%22%20rx%3D%224%22%20fill%3D%22%23fff%22%20stroke%3D%22%23C92A2A%22%20stroke-width%3D%221.6%22%2F%3E%3Cpath%20d%3D%22M12%208h5a4%204%200%200%201%200%208h-5z%22%20fill%3D%22%23FA5252%22%20stroke%3D%22%23C92A2A%22%20stroke-width%3D%221.6%22%2F%3E%3C%2Fg%3E%3C%2Fsvg%3E\") center/24px no-repeat; flex:none; }",
    ".rm-modal header h2 { margin:0; font-size:16px; font-weight:700; color:var(--ms-texto); }",
    ".rm-sub { margin:3px 0 0; font-size:13px; color:var(--ms-texto-2); }",
    ".rm-meta { margin:2px 0 0; font-size:11px; opacity:.75; }",
    ".rm-meta[hidden] { display:none; }",
    ".rm-fechar { background:var(--ms-fundo-2); border:none; color:var(--ms-texto-2); width:40px; height:40px; border-radius:12px; margin-left:auto; cursor:pointer; font-size:14px; flex-shrink:0; }",
    ".rm-fechar:hover { background:var(--ms-fundo-3); }",
    ".rm-body { padding:14px 18px 16px; display:flex; flex-direction:column; gap:10px; min-height:0; flex:1; }",
    ".rm-body label { display:block; font-size:11px; font-weight:700; color:#5b6c68; margin-bottom:4px; }",
    ".rm-body select, .rm-body input { width:100%; padding:8px 10px; border:1px solid #d8e6e3; border-radius:8px; font-size:13px; color:#16221f; }",
    ".rm-hint { font-size:12px; color:#a15c00; background:var(--ms-ambar-fundo); padding:7px 10px; border-radius:8px; }",
    ".rm-hint[hidden] { display:none; }",
    ".rm-hint-alerta { color:#8a2020; background:var(--ms-carimbo-fundo); border:1px solid #f0b8b8; font-weight:600; }",
    /* Aviso do MUNICIPIO (nao do item): regra operacional do atendimento
       naquela cidade, ex. "so receita pra casa". Fica ACIMA da busca e
       independe de termo digitado — diferente de rm-hint, que so aparece
       durante uma busca. Vermelho, nao amarelo: e sobre o que o medico
       pode fazer no atendimento, nao sobre um medicamento especifico. */
    ".rm-aviso-municipio { font-size:12px; line-height:1.45; font-weight:600; color:#8a2020; background:var(--ms-carimbo-fundo); border:1px solid #f0b8b8; border-radius:8px; padding:8px 10px; }",
    ".rm-aviso-municipio[hidden] { display:none; }",
    ".rm-count { font-size:11px; color:#5b6c68; }",
    ".rm-results { list-style:none; margin:0; padding:0; overflow-y:auto; flex:1; min-height:120px; border-top:1px solid #eef2f6; }",
    ".rm-results li { display:flex; flex-wrap:wrap; align-items:center; gap:10px; padding:8px 4px; border-bottom:1px solid #f1f5f9; font-size:13px; line-height:1.45; }",
    ".rm-results li.rm-focado { background:#e3f5f3; }",
    ".rm-item-main { flex:1; min-width:0; }",
    ".rm-item-text mark { background:#fde68a; padding:0 1px; border-radius:6px; }",
    ".rm-local { display:inline-block; margin-left:6px; font-size:11px; color:#0e7a70; background:#e3f5f3; padding:1px 6px; border-radius:6px; white-space:nowrap; }",
    ".rm-receituario { display:inline-block; margin-left:6px; font-size:11px; font-weight:600; padding:1px 6px; border-radius:6px; white-space:nowrap; }",
    ".rm-receituario-amarela { color:#7a5d00; background:#fff3c4; }",
    ".rm-receituario-azul { color:#0b4c8c; background:#dceaff; }",
    ".rm-aviso-receituario { flex-basis:100%; font-size:12px; line-height:1.4; color:#7a5d00; background:#fff8e1; border:1px solid #f2e0a0; border-radius:6px; padding:5px 8px; }",
    ".rm-copiar { background:none; border:1px solid #d8e6e3; border-radius:8px; cursor:pointer; font-size:13px; padding:4px 8px; flex-shrink:0; }",
    ".rm-copiar:hover { background:#e3f5f3; }",
    ".rm-formulario { flex-basis:100%; text-align:left; font-size:12px; font-weight:700; color:var(--ms-tinta-escura); background:var(--ms-tinta-fundo); border:1px solid #b6dde1; border-radius:8px; padding:6px 10px; cursor:pointer; }",
    ".rm-formulario:hover { background:#d2ecee; }",
    ".rm-vazio { color:var(--ms-texto-3); font-style:italic; padding:14px 4px; }",
  ].join("\n");

  function montarUI() {
    overlay = d.dock.criarOverlay({
      estilo: CSS,
      html:
        '<div class="rm-modal" role="dialog" aria-modal="true" aria-labelledby="rm-title">' +
        "  <header><div>" +
        '    <h2 id="rm-title">Consulta REMUME</h2>' +
        '    <p class="rm-sub" id="rm-sub" hidden></p>' +
        '    <p class="rm-meta" id="rm-meta" hidden></p>' +
        "  </div>" +
        '  <button type="button" class="rm-fechar" aria-label="Fechar">&#10005;</button></header>' +
        '  <div class="rm-body">' +
        '    <div><label for="rm-select">Municipio</label><select id="rm-select"></select></div>' +
        '    <div class="rm-aviso-municipio" id="rm-aviso-municipio" hidden></div>' +
        '    <div><label for="rm-search">Buscar principio ativo / medicamento</label>' +
        '      <input id="rm-search" type="text" placeholder="Ex: amoxicilina" autocomplete="off" /></div>' +
        '    <div class="rm-hint" id="rm-hint" hidden></div>' +
        '    <div class="rm-count" id="rm-count"></div>' +
        '    <ul class="rm-results" id="rm-results"></ul>' +
        "  </div>" +
        "</div>",
    });

    refs = {
      sub: overlay.$("#rm-sub"),
      meta: overlay.$("#rm-meta"),
      select: overlay.$("#rm-select"),
      avisoMunicipio: overlay.$("#rm-aviso-municipio"),
      search: overlay.$("#rm-search"),
      hint: overlay.$("#rm-hint"),
      count: overlay.$("#rm-count"),
      results: overlay.$("#rm-results"),
    };

    overlay.$(".rm-fechar").addEventListener("click", overlay.fechar);

    let debounceBusca = null;
    refs.select.addEventListener("change", renderizarResultados);
    refs.search.addEventListener("input", function () {
      clearTimeout(debounceBusca);
      debounceBusca = setTimeout(renderizarResultados, 200);
    });

    // navegacao por teclado: setas percorrem os resultados, Enter copia
    // o item focado (ou o primeiro, se nenhum foi percorrido ainda).
    refs.search.addEventListener("keydown", function (ev) {
      if (ev.key === "ArrowDown") {
        ev.preventDefault();
        moverFocoResultado(1);
      } else if (ev.key === "ArrowUp") {
        ev.preventDefault();
        moverFocoResultado(-1);
      } else if (ev.key === "Enter") {
        ev.preventDefault();
        const alvo = itensRenderizados[indiceFocado] || itensRenderizados[0];
        if (alvo) alvo.botaoCopiar.click();
      }
    });

    reconstruirOpcoesMunicipio();
  }

  function reconstruirOpcoesMunicipio() {
    if (!refs || !refs.select) return;
    const valorAnterior = refs.select.value;
    refs.select.innerHTML = "";
    chavesMunicipios(REMUMES)
      .sort(function (a, b) {
        return a.localeCompare(b, "pt-BR");
      })
      .forEach(function (cidade) {
        const opt = document.createElement("option");
        opt.value = cidade;
        opt.textContent = cidade;
        refs.select.appendChild(opt);
      });

    if (valorAnterior && REMUMES[valorAnterior]) refs.select.value = valorAnterior;
    else if (municipioDetectado && REMUMES[municipioDetectado]) refs.select.value = municipioDetectado;

    atualizarExibicaoMeta();
    if (overlay.estaAberto()) renderizarResultados();
  }

  function atualizarExibicaoMeta() {
    if (!refs || !refs.meta) return;
    const meta = REMUMES._meta;
    if (meta && meta.atualizadoEm) {
      refs.meta.hidden = false;
      refs.meta.textContent = "Dados atualizados em " + meta.atualizadoEm;
    } else {
      refs.meta.hidden = true;
      refs.meta.textContent = "";
    }
  }

  /* O subtitulo so aparece quando o municipio veio do ATENDIMENTO —
   * essa e a informacao nova. Quando nao ha deteccao, ele some: o
   * seletor logo abaixo ja diz qual lista esta aberta, e um
   * "municipio nao identificado" fixo contradizia o que o medico
   * acabara de escolher ali. */
  function atualizarUIComMunicipio(municipio) {
    if (!refs) return;
    refs.sub.hidden = !municipio;
    refs.sub.textContent = municipio ? "Atendimento em: " + municipio : "";
    // so muda a selecao automaticamente se o modal ainda nao foi mexido
    if (!overlay.estaAberto()) refs.select.value = municipio;
  }

  function abrirModal() {
    // reconfirma o municipio na hora de abrir; nao confia so no ultimo
    // valor que a interceptacao de rede capturou (pode estar velho)
    tentarAtualizarMunicipioViaDOM();
    if (municipioDetectado && REMUMES[municipioDetectado]) refs.select.value = municipioDetectado;
    overlay.abrir();
    renderizarResultados();
    setTimeout(function () {
      refs.search.focus();
    }, 50);
    /* So faz alguma coisa na primeira vez (ou se o tutorial nunca foi
     * registrado) — seguro chamar sempre. Abre por CIMA do modal do
     * REMUME, mesmo empilhamento de qualquer overlay aberto a partir de
     * outro (ver comentario em criarOverlay(), core/dock.js). */
    if (raiz.MeedsSuiteTutorial) {
      raiz.MeedsSuiteTutorial.iniciarSePrimeiraVez("remume", { dock: d.dock });
    }
  }

  /* Aviso persistente por municipio (ex.: "so receita pra casa, nao
   * administramos na unidade"). Fica em REMUMES._meta.avisos, chave e o
   * mesmo nome de municipio usado no resto do arquivo. Diferente do
   * rm-hint (que so aparece durante uma busca), este independe de termo
   * digitado — e sobre o ATENDIMENTO naquela cidade, nao sobre um item. */
  function atualizarAvisoMunicipio(cidade) {
    if (!refs || !refs.avisoMunicipio) return;
    const avisos = REMUMES._meta && REMUMES._meta.avisos;
    const texto = avisos && avisos[cidade];
    if (texto) {
      refs.avisoMunicipio.hidden = false;
      refs.avisoMunicipio.textContent = "⚠️ " + texto;
    } else {
      refs.avisoMunicipio.hidden = true;
      refs.avisoMunicipio.textContent = "";
    }
  }

  /* Aviso por TERMO no nome do item. Duas fontes, sempre as duas juntas:
   *   - REMUMES._meta.avisosItens[cidade] = [{ termo, aviso }] — regra DE
   *     MUNICIPIO (ex.: "ampola" em Franco da Rocha).
   *   - REMUMES._meta.avisosItensUniversais = [{ termo, aviso }] — regra
   *     que vale em QUALQUER municipio (Protocolo 1, Callmed: insulina e
   *     anticoagulante sao de uso continuo, a falta e perigosa — "ponte"
   *     ate a UBS, nunca so encaminhar). Mesmo formato dos dois, filtrados
   *     juntos — um item pode acumular aviso de cidade E universal (ex.:
   *     insulina em ampola, em Franco da Rocha: "so IM" + "nao
   *     interrompa"). */
  function regrasDoItem(cidade, nome) {
    const porCidade = REMUMES._meta && REMUMES._meta.avisosItens && REMUMES._meta.avisosItens[cidade];
    const universais = REMUMES._meta && REMUMES._meta.avisosItensUniversais;
    const regras = (Array.isArray(porCidade) ? porCidade : []).concat(Array.isArray(universais) ? universais : []);
    if (!regras.length) return [];
    const n = normalizarTexto(nome);
    return regras
      .filter(function (r) { return r && r.termo && r.aviso && n.indexOf(normalizarTexto(r.termo)) !== -1; })
      /* "exceto": a regra nao vale se o nome tiver algum destes termos —
       * ex.: soro "solucao injetavel ... sistema fechado" e EV, entao o
       * aviso de "so IM" de Barbacena nao se aplica a ele. */
      .filter(function (r) {
        return !(r.exceto || []).some(function (x) { return n.indexOf(normalizarTexto(x)) !== -1; });
      });
  }

  function avisosDoItem(cidade, nome) {
    return regrasDoItem(cidade, nome)
      .map(function (r) { return r.aviso; })
      /* "solução injetável ampola" casa dois termos com o MESMO aviso:
       * mostra uma vez so. */
      .filter(function (aviso, i, todos) { return todos.indexOf(aviso) === i; });
  }

  /* Formulario do municipio que acompanha a receita (pedido de
   * 02/12/2026, Pará de Minas: Amoxicilina + Clavulanato em suspensao).
   * A regra de aviso traz "formulario": <id>; o item ganha o botao que
   * pede ao barramento para abrir esse formulario — quem atende e o
   * proprio gerador, mesmo com o botao dele desligado no dock. */
  function formulariosDoItem(cidade, nome) {
    return regrasDoItem(cidade, nome)
      .map(function (r) { return r.formulario; })
      .filter(function (f, i, todos) { return f && todos.indexOf(f) === i; });
  }

  function abrirFormulario(id) {
    const atenderam = d && typeof d.publicarEvento === "function" ? d.publicarEvento("formulario:abrir", { id: id }) : 0;
    if (!atenderam && d) {
      d.core.toast("Não abri o formulário: esta versão do Assistente não tem esse gerador. Atualize o Assistente e recarregue o Meeds.", 6000);
    }
  }

  function renderizarResultados() {
    if (!refs) return;
    const cidade = refs.select.value;
    atualizarAvisoMunicipio(cidade);
    const lista = REMUMES[cidade] || [];
    const termo = refs.search.value.trim();
    const termoNormalizado = normalizarTexto(termo);

    const resultado = termoNormalizado
      ? buscarMedicamentos(termo, cidade)
      : { itens: lista.map(normalizarItemRemume), termoReconhecido: null };
    const filtrados = resultado.itens;

    refs.count.textContent = termo
      ? filtrados.length + " de " + lista.length + " medicamento(s)"
      : lista.length + " medicamento(s) na REMUME de " + cidade;

    /* Tres avisos possiveis, nesta ordem de prioridade:
     *   - a marca foi reconhecida mas o farmaco NAO esta na REMUME;
     *   - a marca foi reconhecida e traduzida (mostra de onde veio);
     *   - a busca precisou corrigir o que foi digitado. */
    refs.hint.hidden = false;
    if (resultado.naoConsta) {
      refs.hint.className = "rm-hint rm-hint-alerta";
      refs.hint.textContent =
        resultado.marca.marca + " (" + resultado.marca.principioAtivo +
        ") não consta na REMUME deste município.";
    } else if (resultado.marca) {
      refs.hint.className = "rm-hint";
      refs.hint.textContent =
        "Mostrando " + resultado.marca.principioAtivo +
        " — princípio ativo de " + resultado.marca.marca + ".";
    } else if (resultado.termoReconhecido) {
      refs.hint.className = "rm-hint";
      refs.hint.textContent = 'Mostrando resultados para "' + resultado.termoReconhecido + '"';
    } else {
      refs.hint.hidden = true;
      refs.hint.className = "rm-hint";
      refs.hint.textContent = "";
    }

    refs.results.innerHTML = "";
    itensRenderizados = [];
    indiceFocado = -1;

    if (filtrados.length === 0) {
      const vazio = document.createElement("li");
      vazio.className = "rm-vazio";
      vazio.textContent = resultado.naoConsta
        ? "Este município não padroniza esse medicamento. Considere uma alternativa que esteja na lista."
        : termo
        ? 'Nenhum medicamento encontrado para "' + termo + '".'
        : "Nenhum medicamento cadastrado para este município.";
      refs.results.appendChild(vazio);
      return;
    }

    const fragment = document.createDocumentFragment();
    filtrados.slice(0, 300).forEach(function (par) {
      const li = document.createElement("li");

      const principal = document.createElement("div");
      principal.className = "rm-item-main";

      const textoSpan = document.createElement("span");
      textoSpan.className = "rm-item-text";
      textoSpan.innerHTML = destacarTrecho(par.nome, termo);
      principal.appendChild(textoSpan);

      // so sinaliza o local de acesso quando o municipio informa esse
      // dado na fonte; sem o dado nao ha nada a indicar
      if (par.local) {
        const localSpan = document.createElement("span");
        localSpan.className = "rm-local";
        localSpan.title = "Local de acesso informado pelo municipio";
        localSpan.textContent = "\u{1F4CD} " + par.local;
        principal.appendChild(localSpan);
      }

      // selo de receita amarela/azul: so aparece quando o municipio marcou
      // o item na fonte (RECEITUARIOS_VALIDOS), nunca por deducao daqui
      const infoReceituario = par.receituario ? RECEITUARIO_INFO[par.receituario] : null;
      if (infoReceituario) {
        const receituarioSpan = document.createElement("span");
        receituarioSpan.className = "rm-receituario rm-receituario-" + par.receituario;
        receituarioSpan.title = infoReceituario.aviso;
        receituarioSpan.textContent = infoReceituario.icone + " " + infoReceituario.rotulo;
        principal.appendChild(receituarioSpan);
      }
      li.appendChild(principal);

      // linha de aviso completa, alem do selo: o alerta de seguranca nao
      // pode depender de o medico passar o mouse sobre o title do selo
      if (infoReceituario) {
        const avisoDiv = document.createElement("div");
        avisoDiv.className = "rm-aviso-receituario";
        avisoDiv.textContent = "⚠️ Atenção: " + infoReceituario.aviso;
        li.appendChild(avisoDiv);
      }

      avisosDoItem(cidade, par.nome).forEach(function (texto) {
        const avisoItem = document.createElement("div");
        avisoItem.className = "rm-aviso-receituario";
        avisoItem.textContent = "\u26A0\uFE0F Atenção: " + texto;
        li.appendChild(avisoItem);
      });

      formulariosDoItem(cidade, par.nome).forEach(function (id) {
        const botaoForm = document.createElement("button");
        botaoForm.type = "button";
        botaoForm.className = "rm-formulario";
        botaoForm.textContent = "\u{1F4DD} Abrir formulário do município";
        botaoForm.addEventListener("click", function () { abrirFormulario(id); });
        li.appendChild(botaoForm);
      });

      const botaoCopiar = document.createElement("button");
      botaoCopiar.type = "button";
      botaoCopiar.className = "rm-copiar";
      botaoCopiar.title = "Copiar nome do medicamento";
      botaoCopiar.textContent = "\u{1F4CB}";
      // copia SO o nome (sem o sufixo de local): o local e sinal visual
      // pro medico, nao faz parte do que ele cola na prescricao
      botaoCopiar.addEventListener("click", function () {
        copiarParaAreaDeTransferencia(par.nome, botaoCopiar);
      });
      // logo depois da linha do nome: depois dos avisos (largura toda) ele caia numa linha so dele
      li.insertBefore(botaoCopiar, principal.nextSibling);

      itensRenderizados.push({ li: li, botaoCopiar: botaoCopiar });
      fragment.appendChild(li);
    });
    refs.results.appendChild(fragment);
  }

  /* ----------------------------------------------------------------
   * TUTORIAL GUIADO — ver core/tutorial.js para o mecanismo.
   * Registro estatico, independente de o modulo estar rodando. O
   * roteiro cobre, nessa ordem: o que a funcao faz, a busca tolerante
   * a erro de digitacao, o reconhecimento de nome comercial, o aviso
   * de "nao consta" (marca reconhecida mas fora da REMUME daquele
   * municipio), e como trocar de municipio/copiar o resultado.
   * ---------------------------------------------------------------- */
  if (raiz.MeedsSuiteTutorial) {
    raiz.MeedsSuiteTutorial.registrar("remume", {
      titulo: "Consulta REMUME",
      passos: [
        {
          icone: "💊",
          titulo: "O que esta função faz",
          texto:
            "Consulta a Relação Municipal de Medicamentos (REMUME) do município do atendimento — detectado " +
            "sozinho pela tela ou pela rede, sem precisar escolher toda vez. Mostra só o que aquele município " +
            "padroniza de verdade, nunca uma lista geral de medicamentos.",
        },
        {
          icone: "🔎",
          titulo: "Busca tolerante a erro de digitação",
          texto:
            "Digite parte do nome, mesmo com acento errado ou letra trocada — a busca corrige e mostra qual " +
            "termo foi usado (\"Mostrando resultados para...\"), para você conferir que entendeu certo.",
        },
        {
          icone: "🏷️",
          titulo: "Nome comercial também funciona",
          texto:
            "Digitar o nome comercial de um medicamento (não o princípio ativo) funciona: o Assistente " +
            "reconhece a marca e traduz sozinho, avisando de onde veio (\"Mostrando [princípio ativo] — " +
            "princípio ativo de [marca]\").",
        },
        {
          icone: "⚠️",
          titulo: "Quando a marca existe, mas não consta",
          texto:
            "Se a marca foi reconhecida mas o princípio ativo dela não está na REMUME daquele município, o " +
            "aviso diz isso claramente, e a lista sugere considerar uma alternativa que esteja padronizada — " +
            "nunca mostra o que não existe na lista daquele lugar.",
        },
        {
          icone: "🔎",
          titulo: "Agora é sua vez: busque alguma coisa",
          texto: "Digite parte do nome de um medicamento no campo de busca, do jeito que vier à cabeça.",
          alvo: function () {
            return refs && refs.search;
          },
          evento: "input",
        },
        {
          icone: "📋",
          titulo: "Trocar de município e copiar",
          texto:
            "O seletor no topo do painel troca de município a qualquer momento, sem fechar a busca. Cada " +
            "resultado tem um botão para copiar o nome do medicamento — útil na hora de colar no pedido ou " +
            "na receita.",
        },
        {
          icone: "📍",
          titulo: "Troque de município",
          texto: "Escolha outro município no seletor no topo — a busca continua com o mesmo termo.",
          alvo: function () {
            return refs && refs.select;
          },
          evento: "change",
        },
        {
          icone: "📋",
          titulo: "Copie um resultado",
          texto: "Clique no botão de copiar de qualquer item da lista — ele copia só o nome, pronto para colar.",
          alvo: function () {
            return refs && refs.results && refs.results.querySelector(".rm-copiar");
          },
          evento: "click",
        },
      ],
    });
  }

  /* ----------------------------------------------------------------
   * CONTRATO DE MODULO
   * ---------------------------------------------------------------- */
  raiz.MeedsSuite.registerModule({
    id: "remume",
    nome: "Assistente REMUME",
    descricao:
      "Consulta a relacao municipal de medicamentos do municipio do atendimento, com busca tolerante a erro de digitacao e a nome comercial.",
    versao: "2.0.1",
    configPadrao: {},

    // Botao: apresentacao no manifest.json (ficha "remume"). Ver D58.
    temBotao: true,

    assinaturasRede: [{ regex: /\/api\/v1\/Atendimento\/[^/?]+(?:[?#].*)?$/i, metodos: ["GET"] }],

    aoCargaRede: function (evt) {
      if (evt.status !== 200) return;
      const json = evt.json();
      if (json) processarRespostaAtendimento(json);
    },

    start: function (deps) {
      d = deps;
      montarUI();
      deps.aoClicarBotao(abrirModal);
      if (typeof deps.aoIniciarTutorial === "function") {
        deps.aoIniciarTutorial(function () {
          /* Passos guiados (D65) precisam do modal ABERTO antes de
           * começar — senão o alvo existe no DOM mas está invisível
           * ([hidden]), e o passo cairia direto no "Pular este passo".
           * abrirModal() já chama iniciarSePrimeiraVez, que não faz nada
           * aqui (o médico já viu, senão nem existiria este botão) — o
           * iniciar() explícito depois é que força o replay. */
          abrirModal();
          if (raiz.MeedsSuiteTutorial) raiz.MeedsSuiteTutorial.iniciar("remume", { dock: d.dock });
        });
      }
      atualizarRemumesRemoto();
      tentarAtualizarMunicipioViaDOM();
      timers.push(setInterval(tentarAtualizarMunicipioViaDOM, 1500));
    },

    stop: function () {
      timers.forEach(clearInterval);
      timers = [];
      if (overlay) {
        overlay.remover();
        overlay = null;
      }
      refs = null;
      itensRenderizados = [];
      indiceFocado = -1;
      atendimentoAtual = null;
      municipioDetectado = null;
      d = null;
    },

    // Exposto so para teste: como um item da REMUME (objeto do JSON
    // remoto OU string legada do fallback embutido) vira {nome, local,
    // receituario}. Ver tests/remume-receituario.test.js.
    _normalizarItemRemume: function (item) { return normalizarItemRemume(item); },
    _avisosDoItem: function (cidade, nome) { return avisosDoItem(cidade, nome); },
    _formulariosDoItem: function (cidade, nome) { return formulariosDoItem(cidade, nome); },
    _destacarTrecho: function (texto, termo) { return destacarTrecho(texto, termo); },
    _validarFormatoRemumes: function (dados) { return validarFormatoRemumes(dados); },
    _detectarMunicipioDoAtendimento: function (json) { return detectarMunicipioDoAtendimento(json); },
    _definirRemumesParaTeste: function (dados) { Object.keys(REMUMES).forEach(function (k) { delete REMUMES[k]; }); Object.assign(REMUMES, dados); },
  });

  void atendimentoAtual; // guardado so em memoria, para depuracao no console
})(typeof unsafeWindow !== "undefined" ? unsafeWindow : typeof window !== "undefined" ? window : globalThis);
