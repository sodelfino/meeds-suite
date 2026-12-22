/* ------------------------------------------------------------------
 * modules/sala-espera/regras.js — quem esta online, em que ordem, e o som
 * ------------------------------------------------------------------
 * Funcoes puras: sem rede, sem tela, sem relogio proprio.
 *
 * PRIVACIDADE: a resposta da agenda traz nome, CPF e telefone. Daqui so
 * saem id, horario, especialidade e check-in — o resto e descartado em
 * normalizar(), e nenhum outro arquivo do modulo guarda a resposta.
 * ------------------------------------------------------------------ */
(function (raiz) {
  "use strict";

  /* Internet do paciente que cai e volta nao e uma chegada nova. */
  const TOLERANCIA_QUEDA_MS = 5 * 60 * 1000;

  /* A API manda hora local sem fuso ("2026-12-22T10:30:00"): le do texto. */
  function hora(texto) {
    const m = /T(\d{2}):(\d{2})/.exec(texto || "");
    return m ? m[1] + "h" + m[2] : "";
  }

  function normalizar(item) {
    const ag = item.agendamento || {};
    return {
      id: String(item.id || ""),
      hora: hora((item.gestaoHorario || {}).horarioInicial),
      especialidade: (item.especialidade || {}).descricao || "",
      checkin: ag.checkinStatus === true ? hora(ag.checkinAt) || "—" : "",
    };
  }

  /* Compara com a hora do SERVIDOR: relogio errado no computador do medico
   * nao pode acender nem apagar ninguem. Resposta estranha lanca, para o
   * ciclo tratar como falha em vez de concluir "ninguem online". */
  function idsOnline(json) {
    const agora = Date.parse(json && json.serverTime);
    if (isNaN(agora) || !Array.isArray(json.presencas)) throw new Error("presenca em formato inesperado");
    return json.presencas
      .filter(function (p) { return Date.parse(p.expiraEm) > agora; })
      .map(function (p) { return p.atendimentoId; });
  }

  /* `—` (check-in sem horario) vem depois dos horarios na ordem de texto. */
  function porChegada(a, b) {
    if (!a.item.checkin !== !b.item.checkin) return a.item.checkin ? -1 : 1;
    if (a.item.checkin !== b.item.checkin) return a.item.checkin < b.item.checkin ? -1 : 1;
    return a.ordem - b.ordem;
  }

  function avaliar(anterior, itens, ids, agoraMs) {
    const estado = new Map();
    const online = [];
    const novos = [];
    let ordem = 0;
    if (anterior) anterior.forEach(function (r) { ordem = Math.max(ordem, r.ordem); });

    itens.forEach(function (item) {
      const antes = anterior && anterior.get(item.id);
      if (ids.indexOf(item.id) === -1) {
        if (antes) estado.set(item.id, { online: false, vistoEm: antes.vistoEm, ordem: antes.ordem });
        return;
      }
      const chegou = !antes || (!antes.online && agoraMs - antes.vistoEm > TOLERANCIA_QUEDA_MS);
      const registro = { online: true, vistoEm: agoraMs, ordem: chegou ? ++ordem : antes.ordem };
      estado.set(item.id, registro);
      online.push({ item: item, ordem: registro.ordem });
      if (chegou) novos.push(item);
    });

    return {
      estado: estado,
      online: online.sort(porChegada).map(function (o) { return o.item; }),
      novos: novos,
    };
  }

  /* Quem ja fez check-in o Meeds acabou de notificar: ai o cartao e mudo. */
  function tocaSom(novos, primeira) {
    return !primeira && novos.some(function (p) { return !p.checkin; });
  }

  raiz.MeedsSuiteOnlineRegras = { normalizar: normalizar, idsOnline: idsOnline, avaliar: avaliar, tocaSom: tocaSom };
})(typeof unsafeWindow !== "undefined" ? unsafeWindow : typeof window !== "undefined" ? window : globalThis);
