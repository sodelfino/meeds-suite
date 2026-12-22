/* ------------------------------------------------------------------
 * modules/sala-espera/index.js — aviso de paciente online
 * ------------------------------------------------------------------
 * Mostra quais pacientes agendados de hoje ja estao na sala online, com
 * ou sem check-in. A cada 30 s, fora de atendimento:
 *
 *   1. ha atendimento aberto?   (se sim, ou na duvida: silencio)
 *   2. agenda pendente de hoje
 *   3. quem dela esta presente
 *
 * So GET, na sessao do proprio medico. As regras ficam em regras.js; o
 * cartao, em cartao.js. Desenho:
 * docs/superpowers/specs/2026-12-22-paciente-online-design.md
 *
 * So liga no Meeds novo: o medico e descoberto nas chamadas /bff/ que a
 * propria tela faz, e antes disso nada e consultado.
 * ------------------------------------------------------------------ */
(function (raiz) {
  "use strict";

  const LOG = raiz.MeedsSuiteLog || raiz.console || console;
  const Regras = raiz.MeedsSuiteOnlineRegras;

  const INTERVALO_MS = 30 * 1000;
  const LEITURA_VELHA_MS = 2 * 60 * 1000;
  const LIMITE_PEDIDO_MS = 15 * 1000;
  const API = "/bff/api/v1/";
  /* Fragmento nao vai para o servidor. No Safari o fetch do modulo passa pelo
   * hub, e e por aqui que aoCargaRede reconhece e ignora os proprios pedidos. */
  const MARCA = "#paciente-online";

  let d = null;
  let cartao = null;
  let profissionalId = null;
  let timer = null;
  let emAndamento = null;
  /* Sobe quando o modulo para ou o medico muda: resposta que ainda esta
   * voando pertence a geracao anterior e e descartada. */
  let geracao = 0;

  let estado = null; // Map de regras.avaliar; null = ainda sem leitura
  let ultimaBoaEm = 0;
  let suspenso = false; // houve atendimento (ou leitura velha) desde a ultima leitura boa
  let reabrir = false; // o cartao sumiu sozinho, sem o medico fechar

  let audioCtx = null;
  let sons = 0; // so para o teste: em Node nao ha audio

  /* ---------------- rede ---------------- */

  function buscar(caminho) {
    /* Conexao travada nao da erro sozinha, e o ciclo pararia com o cartao velho na tela. */
    const Sinal = raiz.AbortSignal;
    const signal = Sinal && Sinal.timeout ? Sinal.timeout(LIMITE_PEDIDO_MS) : undefined;
    return fetch(API + caminho + MARCA, { credentials: "include", signal: signal }).then(function (r) {
      if (!r.ok) throw new Error("HTTP " + r.status);
      return r.json();
    });
  }

  function hojeLocal() {
    const h = new Date();
    const dois = function (n) { return String(n).padStart(2, "0"); };
    return h.getFullYear() + "-" + dois(h.getMonth() + 1) + "-" + dois(h.getDate());
  }

  /* A mesma pergunta que o Meeds faz para calar o aviso dele. */
  function buscarAtendimentoAberto() {
    return buscar("atendimento?profissionalId=" + profissionalId + "&statusAtendimentoId=3&statusAtendimentoId=7&skip=1&take=1")
      .then(function (json) {
        if (typeof json.totalCount !== "number") throw new Error("contagem em formato inesperado");
        return json.totalCount > 0;
      });
  }

  function buscarAgenda() {
    const dia = hojeLocal();
    // shortcut: so os 100 primeiros do dia, paginar se algum medico passar disso
    return buscar(
      "atendimento?agendado=true&profissionalId=" + profissionalId +
      "&dataInicialAgendada=" + dia + "T00:00:00&dataFinalAgendada=" + dia + "T23:59:59" +
      "&skip=1&take=100&statusAtendimentoId=1&statusAtendimentoId=2"
    ).then(function (json) {
      return json.items.map(Regras.normalizar);
    });
  }

  function buscarOnline(itens) {
    if (!itens.length) return Promise.resolve([]);
    const ids = itens.map(function (p) { return "atendimentoIds=" + encodeURIComponent(p.id); });
    return buscar("presencas/pacientes?" + ids.join("&")).then(Regras.idsOnline);
  }

  /* ---------------- cartao e som ---------------- */

  function naTelaDeAtendimento() {
    return /^\/atendimento\//.test(raiz.location.pathname);
  }

  function esconder() {
    reabrir = reabrir || cartao.visivel();
    cartao.sumir();
  }

  function suspender() {
    esconder();
    suspenso = true;
  }

  function abrirConsultas() {
    const menu = document.querySelector('a[href="/inicio"]');
    if (menu) menu.click();
    else raiz.location.href = "/inicio";
  }

  function tons() {
    [660, 880].forEach(function (frequencia, i) {
      const inicio = audioCtx.currentTime + i * 0.14;
      const tom = audioCtx.createOscillator();
      const ganho = audioCtx.createGain();
      tom.frequency.value = frequencia;
      ganho.gain.setValueAtTime(0.15, inicio);
      ganho.gain.exponentialRampToValueAtTime(0.001, inicio + 0.12);
      tom.connect(ganho);
      ganho.connect(audioCtx.destination);
      tom.start(inicio);
      tom.stop(inicio + 0.12);
    });
  }

  function tocar() {
    sons++;
    try {
      const Ctor = raiz.AudioContext || raiz.webkitAudioContext;
      if (!Ctor) return;
      if (!audioCtx) audioCtx = new Ctor();
      if (audioCtx.state === "running") return tons();
      /* Antes do primeiro clique o navegador segura o som. Liberado tarde,
       * o aviso ja passou: agendar aqui faria todos tocarem juntos depois. */
      const pedidoEm = Date.now();
      audioCtx.resume().then(function () {
        if (Date.now() - pedidoEm < 1000) tons();
      }).catch(function () {});
    } catch (e) {
      /* sem audio, o cartao basta */
    }
  }

  function aplicar(itens, ids) {
    const primeira = estado === null;
    const r = Regras.avaliar(estado, itens, ids, Date.now());
    estado = r.estado;
    ultimaBoaEm = Date.now();

    if (!r.online.length) {
      esconder();
    } else if (r.novos.length || reabrir || cartao.visivel()) {
      cartao.mostrar(r.online);
      reabrir = false;
      if (!suspenso && Regras.tocaSom(r.novos, primeira)) tocar();
    }
    suspenso = false;
  }

  /* ---------------- ciclo ---------------- */

  async function executar(minha) {
    const vale = function () { return minha === geracao; };

    if (naTelaDeAtendimento()) return suspender();
    if (!d.auth.estaLogado()) {
      profissionalId = null; // o proximo login pode ser de outro medico
      return suspender();
    }

    let aberto;
    try {
      aberto = await buscarAtendimentoAberto();
    } catch (e) {
      LOG.warn("[paciente-online] sem saber se ha atendimento aberto: " + e.message);
      /* Nao marca `suspenso`: falha de rede nao e atendimento, e a proxima chegada deve tocar. */
      if (vale()) esconder();
      return;
    }
    if (!vale()) return;
    if (aberto || naTelaDeAtendimento()) return suspender();

    try {
      const itens = await buscarAgenda();
      if (!vale()) return;
      const ids = await buscarOnline(itens);
      if (!vale()) return;
      if (naTelaDeAtendimento()) return suspender();
      aplicar(itens, ids);
    } catch (e) {
      LOG.warn("[paciente-online] leitura falhou: " + e.message);
      if (!vale()) return;
      if (naTelaDeAtendimento() || Date.now() - ultimaBoaEm > LEITURA_VELHA_MS) suspender();
    }
  }

  function rodada() {
    if (emAndamento) return emAndamento;
    if (!d || !profissionalId) return Promise.resolve();
    clearTimeout(timer);
    timer = null;
    const minha = geracao;
    const esta = executar(minha).finally(function () {
      if (minha !== geracao) return;
      emAndamento = null;
      timer = setTimeout(rodada, INTERVALO_MS);
    });
    emAndamento = esta;
    return esta;
  }

  function recomecar() {
    geracao++;
    clearTimeout(timer);
    timer = null;
    emAndamento = null;
    estado = null;
    ultimaBoaEm = 0;
    suspenso = false;
    reabrir = false;
  }

  /* So a pergunta "tenho atendimento aberto?" (status 3 e 7), que o Meeds faz
   * sobre quem esta logado. Uma lista com profissionalId pode ser de um colega. */
  function descobrirMedico(url) {
    if (!/statusAtendimentoId=3(?:&|$)/i.test(url) || !/statusAtendimentoId=7(?:&|$)/i.test(url)) return;
    const m = /\/bff\/api\/v1\/atendimento\?(?:.*&)?profissionalId=([^&]+)/i.exec(url);
    if (!m || m[1] === profissionalId) return;
    recomecar();
    cartao.sumir();
    profissionalId = m[1];
    rodada();
  }

  raiz.MeedsSuite.registerModule({
    id: "sala-espera",
    nome: "Paciente online",
    descricao:
      "Mostra, em qualquer tela, quais pacientes agendados de hoje já estão na sala online, com ou sem check-in. Não aparece durante um atendimento.",
    versao: "2.0.1",
    configPadrao: {},

    assinaturasRede: [{ regex: /\/bff\/api\/v1\/atendimento(?:[/?]|$)/i, metodos: ["GET"] }],

    aoCargaRede: function (evt) {
      if (!d || evt.url.indexOf(MARCA) !== -1) return;
      if (naTelaDeAtendimento()) suspender(); // nao espera os 30 s
      descobrirMedico(evt.url);
    },

    start: function (deps) {
      d = deps;
      recomecar();
      cartao = raiz.MeedsSuiteCartaoOnline.criar(d.dock, abrirConsultas);
    },

    stop: function () {
      recomecar();
      profissionalId = null;
      if (cartao) cartao.destruir();
      cartao = null;
      d = null;
    },

    _teste: {
      rodada: rodada,
      sonsTocados: function () { return sons; },
    },
  });
})(typeof unsafeWindow !== "undefined" ? unsafeWindow : typeof window !== "undefined" ? window : globalThis);
