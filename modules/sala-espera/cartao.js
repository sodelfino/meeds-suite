/* ------------------------------------------------------------------
 * modules/sala-espera/cartao.js — o cartao "Paciente online"
 * ------------------------------------------------------------------
 * Um cartao so, com uma linha por paciente. Atualiza linha a linha, sem
 * usar aviso.atualizar(): ele refaz o cartao e repetiria a animacao de
 * entrada a cada leitura.
 *
 * Fechado por clique some na hora; quando some sozinho, sai suave.
 * ------------------------------------------------------------------ */
(function (raiz) {
  "use strict";

  const MAX_LINHAS = 4;

  const CSS = [
    /* largura fixa: a lista muda e o cartao nao pode pular */
    ".ms-aviso.ms-online-aviso { width: 300px; max-width: 100%; }",
    ".ms-online-aviso .ms-aviso-titulo { font-size: 14px; }",
    ".ms-online-lista { list-style: none; margin: 0; padding: 0; }",
    ".ms-online-item { display: grid; grid-template-columns: 10px 1fr; column-gap: 10px; align-items: baseline; padding: 6px 0; animation: ms-aviso-entra .18s var(--ms-ease); transition: opacity .14s var(--ms-ease); }",
    ".ms-online-item + .ms-online-item { border-top: 1px solid var(--ms-linha); }",
    ".ms-online-item.ms-saindo { opacity: 0; }",
    ".ms-online-ponto { width: 10px; height: 10px; border-radius: 999px; background: #2B8A3E; }",
    ".ms-online-hora { font-weight: 600; color: var(--ms-texto); font-variant-numeric: tabular-nums; }",
    ".ms-online-checkin { grid-column: 2; color: var(--ms-texto-2); font-variant-numeric: tabular-nums; }",
    ".ms-online-mais { color: var(--ms-texto-2); padding-top: 6px; }",
    ".ms-online-mais[hidden] { display: none; }",
    ".ms-online-aviso .ms-aviso-btn { min-height: 36px; }",
    "@media (pointer: coarse) {",
    "  .ms-online-aviso .ms-aviso-btn, .ms-online-aviso .ms-aviso-fechar { min-height: 44px; min-width: 44px; }",
    "  .ms-online-aviso .ms-aviso-fechar { margin: -12px -12px -14px 0; }",
    "}",
    ".ms-aviso.ms-online-aviso.ms-saindo { opacity: 0; transform: translateY(4px); transition: opacity .16s var(--ms-ease), transform .16s var(--ms-ease); }",
    "@media (prefers-reduced-motion: reduce) {",
    "  .ms-online-item { animation: none; transition: none; }",
    "  .ms-aviso.ms-online-aviso.ms-saindo { transition: none; }",
    "}",
  ].join("\n");

  function textoCheckin(checkin) {
    if (!checkin) return "Ainda sem check-in";
    return checkin === "—" ? "Check-in feito" : "Check-in às " + checkin;
  }

  function criarLinha() {
    const li = document.createElement("li");
    li.className = "ms-online-item";
    ["ponto", "hora", "checkin"].forEach(function (parte) {
      const s = document.createElement("span");
      s.className = "ms-online-" + parte;
      li.appendChild(s);
    });
    li.firstChild.setAttribute("aria-hidden", "true");
    return li;
  }

  function criar(dock, aoAbrir) {
    const estilo = dock.adicionarEstilo(CSS);
    let aviso = null;
    let lista = null;
    let mais = null;
    let linhas = new Map();

    function visivel() {
      return !!aviso && aviso.estaVisivel();
    }

    function montar() {
      linhas = new Map();
      aviso = dock.criarAviso({
        titulo: "",
        corpo: "",
        acoes: [
          { rotulo: "Abrir consultas", aoClicar: aoAbrir },
          { rotulo: "Ok", primario: false },
        ],
      });
      const el = aviso.elemento;
      el.classList.add("ms-online-aviso");
      el.setAttribute("role", "group");
      el.setAttribute("aria-label", "Pacientes online");
      el.querySelector(".ms-aviso-titulo").setAttribute("role", "status");
      lista = document.createElement("ul");
      lista.className = "ms-online-lista";
      mais = document.createElement("div");
      mais.className = "ms-online-mais";
      const corpo = el.querySelector(".ms-aviso-corpo");
      corpo.appendChild(lista);
      corpo.appendChild(mais);
    }

    function sumir() {
      if (!visivel()) return;
      const saindo = aviso;
      aviso = null;
      saindo.elemento.classList.add("ms-saindo");
      setTimeout(saindo.fechar, 170);
    }

    function mostrar(online) {
      if (!online.length) return sumir();
      if (!visivel()) montar();

      const n = online.length;
      const cabem = online.slice(0, MAX_LINHAS);
      aviso.elemento.querySelector(".ms-aviso-titulo").textContent = n === 1 ? "Paciente online" : n + " pacientes online";

      linhas.forEach(function (li, id) {
        if (cabem.some(function (p) { return p.id === id; })) return;
        linhas.delete(id);
        li.classList.add("ms-saindo");
        setTimeout(function () { li.remove(); }, 150);
      });

      cabem.forEach(function (p, i) {
        let li = linhas.get(p.id);
        if (!li) {
          li = criarLinha();
          linhas.set(p.id, li);
        }
        li.children[1].textContent = [p.hora, p.especialidade].filter(Boolean).join(" · ") || "Consulta de hoje";
        li.children[2].textContent = textoCheckin(p.checkin);
        /* So move quem esta fora do lugar: reinserir repetiria a entrada. */
        const ficam = Array.prototype.filter.call(lista.children, function (x) { return !x.classList.contains("ms-saindo"); });
        if (ficam[i] !== li) lista.insertBefore(li, ficam[i] || null);
      });

      mais.hidden = n <= MAX_LINHAS;
      mais.textContent = "e mais " + (n - MAX_LINHAS);
    }

    function destruir() {
      if (aviso) aviso.fechar();
      aviso = null;
      estilo.remove();
    }

    return { mostrar: mostrar, sumir: sumir, visivel: visivel, destruir: destruir };
  }

  raiz.MeedsSuiteCartaoOnline = { criar: criar };
})(typeof unsafeWindow !== "undefined" ? unsafeWindow : typeof window !== "undefined" ? window : globalThis);
