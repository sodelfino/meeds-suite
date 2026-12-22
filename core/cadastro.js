/* ------------------------------------------------------------------
 * core/cadastro.js — cadastro de medicos (dado pessoal, fora do codigo)
 * ------------------------------------------------------------------
 * POR QUE ESTE ARQUIVO EXISTE
 * Ate a v2.0.1, nome/CRM/CPF de 6 medicos ficavam escritos dentro de
 * modules/lme-sete-lagoas/index.js e modules/cmd/index.js, e nome/CNS de
 * 3 medicos em modules/apac-itauna/index.js. Com o repositorio publico,
 * isso e dado pessoal exposto. Agora o cadastro vive SO no navegador do
 * proprio medico.
 *
 * TRES DECISOES QUE IMPORTAM PARA A MANUTENCAO
 *
 * 1. CADASTRO UNICO, NAO UM POR MODULO.
 *    Antes, APAC tinha a sua lista (nome+CNS) e LME/CMD tinham outra
 *    (nome+CRM+CPF). O medico teria que se cadastrar duas vezes. Aqui e
 *    UMA ficha por medico, com todos os campos; cada modulo usa o que
 *    precisa. Cadastra uma vez, funciona nos tres geradores.
 *
 * 2. CHAVE FIXA E IMUTAVEL: "medicos".
 *    Nunca troque essa string. Se a estrutura do registro mudar, faca
 *    MIGRACAO (le o formato antigo, grava o novo, apaga o antigo) — e o
 *    que migrarSeNecessario() faz. Trocar a chave faria o medico perder
 *    o cadastro numa atualizacao, que e exatamente o que nao pode
 *    acontecer.
 *
 * 3. ATUALIZAR O SCRIPT NAO APAGA O CADASTRO.
 *    GM_setValue guarda o dado no armazenamento do Tampermonkey, que e
 *    independente da versao do userscript e sobrevive a atualizacao
 *    automatica, a limpeza de cache e a limpeza de cookies do site.
 *    (localStorage NAO daria essa garantia: o Meeds apaga o
 *    localStorage no logout, e "limpar dados do site" apagaria o
 *    resto.) Desde a v2.14.0 as preferencias de uso seguem a MESMA
 *    regra, em core/storage.js — antes elas ficavam em localStorage e
 *    o medico perdia a configuracao a cada logout.
 * ------------------------------------------------------------------ */
(function (raiz) {
  "use strict";

  // Log pelo adaptador (core/log.js); console direto so se o arquivo rodar sozinho.
  const LOG = raiz.MeedsSuiteLog || raiz.console || console;

  /* NUNCA TROQUE ESTAS CHAVES. Ver decisao 2 acima. */
  const CHAVE = "medicos";
  const CHAVE_ESTABELECIMENTOS = "estabelecimentos";

  /* Chaves de formatos anteriores, lidas uma vez e apagadas depois de
   * migradas. Nao remova daqui sem ter certeza de que nenhum medico
   * ficou para tras numa versao antiga. */
  const CHAVES_ANTIGAS = ["apac_medicos_v1"];

  const VERSAO_ESTRUTURA = 1;

  /* Uma linha por chave, e o resto e problema de core/storage.js:
   * ele decide entre GM (Tampermonkey) e IndexedDB (Safari/iPad) e
   * migra o que ficou no localStorage. Este arquivo tinha a sua propria
   * copia dessa logica ate a v2.14.0, e era ela que fazia o cadastro
   * evaporar no logout do iPad. */
  function porta(chave) {
    return raiz.MeedsSuiteStorage.duravel(chave, "meeds-suite:" + chave);
  }

  function lerBruto(chave, padrao) {
    return porta(chave).ler(padrao);
  }

  function gravarBruto(chave, valor) {
    return porta(chave).gravar(valor);
  }

  function apagarBruto(chave) {
    porta(chave).remover();
  }

  /* --- normalizacao de uma ficha ---
   * Aceita o formato novo (objeto) e os dois formatos antigos de par
   * ([nome, cns] do APAC e [nome, crm, cpf] do LME/CMD). */
  function normalizarFicha(item) {
    if (!item) return null;

    if (Array.isArray(item)) {
      // [nome, cns] — formato antigo do APAC. O CNS nao e mais usado
      // (ver abaixo), entao so o nome sobrevive: o medico completa o CPF.
      if (item.length === 2) {
        return { nome: String(item[0] || "").trim(), crm: "", cpf: "" };
      }
      // [nome, crm, cpf] — formato antigo de LME/CMD
      return {
        nome: String(item[0] || "").trim(),
        crm: String(item[1] || "").trim(),
        cpf: String(item[2] || "").trim(),
      };
    }

    if (typeof item === "object") {
      /* O CNS (Cartao Nacional de Saude) FOI REMOVIDO do cadastro.
       * Motivo: o medico raramente sabe o proprio CNS de cabeca, e o
       * formulario da APAC aceita CPF no campo 43/44 — ele tem uma caixa
       * "( ) CNS  ( ) CPF" justamente para isso. Pedir um numero que a
       * pessoa nao tem a mao era travar o cadastro por nada.
       * Um `cns` que venha de cadastro antigo e simplesmente ignorado. */
      return {
        nome: String(item.nome || "").trim(),
        crm: String(item.crm || "").trim(),
        cpf: String(item.cpf || "").trim(),
      };
    }
    return null;
  }

  function chaveDeIdentidade(ficha) {
    return String(ficha.nome || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/\s+/g, " ")
      .trim()
      .toLowerCase();
  }

  /* Mescla duas fichas do mesmo medico sem perder campo preenchido: um
   * cadastro vindo do APAC (so CNS) somado a um vindo do LME (CRM+CPF)
   * vira uma ficha completa. */
  function mesclarFichas(a, b) {
    return {
      nome: a.nome || b.nome,
      crm: a.crm || b.crm,
      cpf: a.cpf || b.cpf,
    };
  }

  function listar() {
    return medicosDe(lerBruto(CHAVE, null));
  }

  function medicosDe(guardado) {
    if (!guardado) return [];
    const lista = Array.isArray(guardado) ? guardado : guardado.medicos;
    if (!Array.isArray(lista)) return [];
    return lista.map(normalizarFicha).filter(function (f) {
      return f && f.nome;
    });
  }

  /* fn recebe a lista ATUAL e devolve a nova (undefined = nao gravar).
   * Ver as regras de fn em duravel().atualizar, core/storage.js. */
  function alterar(fn) {
    porta(CHAVE).atualizar(null, function (guardado) {
      const nova = fn(medicosDe(guardado));
      return nova && { versao: VERSAO_ESTRUTURA, medicos: nova };
    });
  }

  function adicionar(ficha) {
    const nova = normalizarFicha(ficha);
    if (!nova || !nova.nome) return { ok: false, erro: "Informe pelo menos o nome do médico." };
    const id = chaveDeIdentidade(nova);
    let atualizou = false;
    alterar(function (lista) {
      let existente = -1;
      for (let i = 0; i < lista.length; i++) {
        if (chaveDeIdentidade(lista[i]) === id) existente = i;
      }
      atualizou = existente >= 0;
      if (atualizou) lista[existente] = mesclarFichas(nova, lista[existente]);
      else lista.push(nova);
      return lista;
    });
    return { ok: true, atualizou: atualizou };
  }

  /* Por NOME, nunca por posicao: se outra aba mexeu na lista, a posicao
   * que a tela mostrava ja e de outro medico. */
  function remover(nome) {
    const id = chaveDeIdentidade({ nome: nome });
    let removeu = false;
    alterar(function (lista) {
      const nova = lista.filter(function (f) { return chaveDeIdentidade(f) !== id; });
      removeu = nova.length < lista.length;
      return removeu ? nova : undefined;
    });
    return removeu;
  }

  function estaVazio() {
    return listar().length === 0;
  }

  /* --- MIGRACAO ---
   * Roda uma vez, no start do nucleo. Le os formatos antigos, mescla no
   * formato novo e apaga o antigo. Idempotente: rodar de novo nao
   * duplica nada, porque adicionar() mescla por nome. */
  function migrarSeNecessario() {
    let migrados = 0;
    CHAVES_ANTIGAS.forEach(function (chaveAntiga) {
      const antigo = lerBruto(chaveAntiga, undefined);
      if (!Array.isArray(antigo) || antigo.length === 0) return;
      antigo.forEach(function (item) {
        const f = normalizarFicha(item);
        if (f && f.nome) {
          adicionar(f);
          migrados++;
        }
      });
      apagarBruto(chaveAntiga);
    });
    if (migrados > 0) {
      LOG.debug("[Assistente Meeds] cadastro migrado do formato antigo:", migrados, "medico(s).");
    }
    return migrados;
  }

  /* --- BACKUP / RESTAURACAO ---
   * Cobre troca de computador ou de navegador, e tambem serve para o
   * administrador preparar UM arquivo com a equipe inteira e distribuir:
   * cada medico importa e ja fica com a lista pronta, sem que nenhum CPF
   * precise entrar no codigo. */
  /* O backup leva medicos E unidades. As unidades semeadas voltam
   * sozinhas na maquina nova, mas a que o medico cadastrou a mao —
   * justamente a que nao esta na lista — so existe no navegador dele.
   * Sem ela aqui, "trocando de computador" perdia exatamente o cadastro
   * que deu trabalho. */
  function exportar() {
    return JSON.stringify(
      {
        _formato: "assistente-meeds/cadastro-medicos",
        _versao: VERSAO_ESTRUTURA,
        _exportadoEm: new Date().toISOString().slice(0, 10),
        medicos: listar(),
        estabelecimentos: listarEstabelecimentos(),
      },
      null,
      2
    );
  }

  function importar(textoJson) {
    let dados;
    try {
      dados = JSON.parse(textoJson);
    } catch (e) {
      return { ok: false, erro: "O arquivo não é um backup válido: não consegui ler o conteúdo dele." };
    }
    const lista = Array.isArray(dados) ? dados : dados && dados.medicos;
    if (!Array.isArray(lista)) {
      return {
        ok: false,
        erro: 'O arquivo não parece um backup do Assistente Meeds: não encontrei a lista "medicos" dentro dele.',
      };
    }
    const validos = lista.map(normalizarFicha).filter(function (f) {
      return f && f.nome;
    });
    if (validos.length === 0) {
      return { ok: false, erro: "O backup foi lido, mas não tem nenhum médico com nome preenchido." };
    }
    // acrescenta ao que ja existe, mesclando por nome — restaurar um
    // backup nunca apaga um cadastro que ja estava ali
    validos.forEach(adicionar);

    /* Unidades sao opcionais: um backup gerado antes desta versao nao
     * tem a lista, e continua valendo. */
    let unidades = 0;
    if (Array.isArray(dados.estabelecimentos)) {
      dados.estabelecimentos.forEach(function (e) {
        if (e && e.nome) { adicionarEstabelecimento(e); unidades++; }
      });
    }
    return { ok: true, quantidade: validos.length, unidades: unidades };
  }


  /* ------------------------------------------------------------------
   * montarSelect(elemento, opcoes) — o <select> de medico dos laudos
   * ------------------------------------------------------------------
   * Fica aqui, e nao em cada modulo, para que um sexto gerador de laudo
   * ganhe o mesmo comportamento de graca. Os modulos so dizem onde e o
   * que fazer quando o medico e escolhido.
   *
   * MENOS CLIQUES: se houver exatamente UM medico cadastrado neste
   * navegador, ele ja vem selecionado — o caso comum e o medico usar o
   * proprio computador. Com dois ou mais, NAO escolhemos nenhum: seria
   * adivinhar de quem e a assinatura do laudo, e assinatura errada e um
   * erro caro. E a mesma filosofia do resto do sistema (nao decidir sob
   * ambiguidade).
   *
   * opcoes = {
   *   aoEscolher(ficha | null),   // ficha escolhida, ou null ao limpar
   *   aoPedirCadastro(),          // abrir o painel de cadastro
   * }
   * ------------------------------------------------------------------ */
  const VALOR_CADASTRAR = "__cadastrar";

  function montarSelect(elemento, opcoes) {
    opcoes = opcoes || {};
    /* O value de cada <option> e a posicao NESTA lista, a que esta
     * desenhada — nao numa releitura, que outra aba pode ter mudado. */
    let desenhada = [];

    function escolhida() {
      return /^\d+$/.test(elemento.value) ? desenhada[Number(elemento.value)] || null : null;
    }

    function atualizar() {
      const anterior = escolhida();
      const lista = listar();
      desenhada = lista;
      elemento.innerHTML = "";

      const ph = document.createElement("option");
      ph.value = "";
      ph.textContent = lista.length ? "Selecione o médico…" : "Nenhum médico cadastrado ainda";
      ph.disabled = true;
      ph.selected = true;
      elemento.appendChild(ph);

      lista.forEach(function (ficha, i) {
        const op = document.createElement("option");
        op.value = String(i);
        op.textContent = ficha.nome;
        elemento.appendChild(op);
      });

      const cadastrar = document.createElement("option");
      cadastrar.value = VALOR_CADASTRAR;
      cadastrar.textContent = lista.length ? "＋ Cadastrar outro médico…" : "＋ Cadastrar médico…";
      elemento.appendChild(cadastrar);

      // um so cadastrado: ja seleciona (ver comentario acima)
      if (lista.length === 1) {
        elemento.value = "0";
        if (typeof opcoes.aoEscolher === "function") opcoes.aoEscolher(lista[0]);
      } else if (anterior) {
        lista.forEach(function (ficha, i) {
          if (chaveDeIdentidade(ficha) === chaveDeIdentidade(anterior)) elemento.value = String(i);
        });
      }
    }

    elemento.addEventListener("change", function () {
      if (elemento.value === VALOR_CADASTRAR) {
        elemento.value = "";
        if (typeof opcoes.aoPedirCadastro === "function") opcoes.aoPedirCadastro();
        if (typeof opcoes.aoEscolher === "function") opcoes.aoEscolher(null);
        return;
      }
      if (typeof opcoes.aoEscolher === "function") opcoes.aoEscolher(escolhida());
    });

    atualizar();

    return {
      atualizar: atualizar,
      limpar: function () {
        elemento.value = "";
        if (typeof opcoes.aoEscolher === "function") opcoes.aoEscolher(null);
      },
      escolhido: escolhida,
    };
  }


  /* ------------------------------------------------------------------
   * ESTABELECIMENTOS (nome + CNES)
   * ------------------------------------------------------------------
   * Mesmo desenho do cadastro de medicos: vive no navegador, chave fixa,
   * sobrevive a atualizacao. Antes o estabelecimento da APAC vinha fixo
   * de dados/formularios.json e o medico que atendia por outra unidade
   * tinha que digitar nome e CNES a cada laudo.
   *
   * A lista de dados/formularios.json continua servindo de SEMENTE: na
   * primeira execucao ela e copiada para ca, e a partir dai quem manda e
   * o que o medico cadastrou.
   * ------------------------------------------------------------------ */
  /* O estabelecimento ganhou MUNICIPIO na v2.19.0. Sem ele nao da para
   * separar as unidades de Itauna das de Betim numa lista so — e usar o
   * CNES de outro municipio faz a APAC ser glosada. Cadastro antigo, sem
   * municipio, continua valendo: aparece como "sem municipio" e o medico
   * completa quando quiser. */
  function normalizarEstabelecimento(item) {
    if (!item || typeof item !== "object") return null;
    return {
      nome: String(item.nome || "").trim(),
      cnes: String(item.cnes || "").replace(/\D/g, "").trim(),
      municipio: String(item.municipio || "").trim(),
    };
  }

  function mesmoMunicipio(a, b) {
    return chaveDeIdentidade({ nome: a || "" }) === chaveDeIdentidade({ nome: b || "" });
  }

  /* Estabelecimentos de um municipio. Sem municipio informado, devolve
   * todos — e o caso de quem cadastrou antes desta versao. */
  function listarEstabelecimentosDe(municipio) {
    const todos = listarEstabelecimentos();
    if (!municipio) return todos;
    return todos.filter(function (e) {
      return !e.municipio || mesmoMunicipio(e.municipio, municipio);
    });
  }

  function listarEstabelecimentos() {
    return estabelecimentosDe(lerBruto(CHAVE_ESTABELECIMENTOS, null));
  }

  function estabelecimentosDe(guardado) {
    const lista = guardado && (Array.isArray(guardado) ? guardado : guardado.estabelecimentos);
    if (!Array.isArray(lista)) return [];
    return lista.map(normalizarEstabelecimento).filter(function (e) {
      return e && e.nome;
    });
  }

  function alterarEstabelecimentos(fn) {
    porta(CHAVE_ESTABELECIMENTOS).atualizar(null, function (guardado) {
      const nova = fn(estabelecimentosDe(guardado));
      return nova && { versao: VERSAO_ESTRUTURA, estabelecimentos: nova };
    });
  }

  function adicionarEstabelecimento(item) {
    const novo = normalizarEstabelecimento(item);
    if (!novo || !novo.nome) return { ok: false, erro: "Informe o nome do estabelecimento." };
    const id = novo.nome.toLowerCase();
    let atualizou = false;
    alterarEstabelecimentos(function (lista) {
      let existente = -1;
      for (let i = 0; i < lista.length; i++) {
        if (lista[i].nome.toLowerCase() === id) existente = i;
      }
      atualizou = existente >= 0;
      if (atualizou) {
        lista[existente] = {
          nome: novo.nome,
          cnes: novo.cnes || lista[existente].cnes,
          municipio: novo.municipio || lista[existente].municipio || "",
        };
      }
      else lista.push(novo);
      return lista;
    });
    return { ok: true, atualizou: atualizou };
  }

  /* Por nome, que e a identidade em adicionarEstabelecimento() — ver remover(). */
  function removerEstabelecimento(nome) {
    const id = String(nome || "").trim().toLowerCase();
    let removeu = false;
    alterarEstabelecimentos(function (lista) {
      const nova = lista.filter(function (e) { return e.nome.toLowerCase() !== id; });
      removeu = nova.length < lista.length;
      return removeu ? nova : undefined;
    });
    return removeu;
  }

  /* Copia a semente de dados/formularios.json na primeira execucao. Roda
   * uma vez: depois disso a lista do medico e a que vale, mesmo que ele
   * tenha apagado tudo (por isso a marca separada, e nao "lista vazia"). */
  function semearEstabelecimentos(sementes, municipio) {
    /* A marca de "ja semeei" e por MUNICIPIO. Uma marca global faria o
     * segundo municipio nunca receber a semente dele, so porque o
     * primeiro ja tinha sido semeado. E ela existe separada de "a lista
     * esta vazia" de proposito: quem apagou a unidade semeada nao quer
     * ela de volta na proxima recarga. */
    const marca = "estabelecimentosSemeados" + (municipio ? ":" + municipio : "");
    if (lerBruto(marca, false)) return 0;
    let n = 0;
    (sementes || []).forEach(function (s) {
      if (!s || !s.nome) return;
      /* Carimbar o municipio aqui NAO e detalhe: sem ele a semente fica
       * "sem municipio" e a regra de compatibilidade a mostra em TODAS as
       * cidades — ou seja, o CNES de Itauna apareceria na lista de Betim. */
      const ficha = {};
      Object.keys(s).forEach(function (k) { ficha[k] = s[k]; });
      if (municipio && !ficha.municipio) ficha.municipio = municipio;
      adicionarEstabelecimento(ficha);
      n++;
    });
    gravarBruto(marca, true);
    return n;
  }


  /* Preenche o municipio de quem foi cadastrado antes de a APAC virar
   * multi-municipio. O mapa vem de dados/apac.json (CNES -> cidade), e o
   * CNES e unico por estabelecimento: e conferencia, nao adivinhacao.
   * Quem tem CNES fora da tabela fica exatamente como estava. */
  function preencherMunicipioPeloCnes(mapaCnesParaMunicipio) {
    const mapa = mapaCnesParaMunicipio || {};
    let mudou = 0;
    alterarEstabelecimentos(function (lista) {
      mudou = 0;
      lista.forEach(function (e) {
        const cidade = !e.municipio && mapa[e.cnes];
        if (!cidade) return;
        mudou++;
        e.municipio = cidade;
      });
      return mudou ? lista : undefined;
    });
    return mudou;
  }

  raiz.MeedsSuiteCadastro = {
    CHAVE: CHAVE,
    listar: listar,
    adicionar: adicionar,
    remover: remover,
    estaVazio: estaVazio,
    migrarSeNecessario: migrarSeNecessario,
    exportar: exportar,
    importar: importar,
    normalizarFicha: normalizarFicha,
    montarSelect: montarSelect,
    listarEstabelecimentos: listarEstabelecimentos,
    listarEstabelecimentosDe: listarEstabelecimentosDe,
    adicionarEstabelecimento: adicionarEstabelecimento,
    removerEstabelecimento: removerEstabelecimento,
    semearEstabelecimentos: semearEstabelecimentos,
    preencherMunicipioPeloCnes: preencherMunicipioPeloCnes,
  };
})(typeof unsafeWindow !== "undefined" ? unsafeWindow : typeof window !== "undefined" ? window : globalThis);
