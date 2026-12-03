/* ------------------------------------------------------------------
 * core/dock.js — gerenciador de elementos flutuantes
 * ------------------------------------------------------------------
 * PROBLEMA QUE ESTE ARQUIVO RESOLVE
 * Nos 5 scripts separados, cada um posicionava o proprio botao com um
 * `bottom` fixo em pixel, coordenado NA MAO entre repositorios:
 *   APAC   -> bottom:24px  right:24px
 *   LME    -> bottom:88px  right:24px
 *   CMD    -> bottom:152px right:24px  (o comentario do arquivo ainda
 *             dizia 224px, ja fora de sincronia com o codigo)
 *   REMUME -> bottom:224px right:80px
 *   ALARME -> bottom:24px  left:24px + engrenagem em left:82px
 * Instalar ou remover um script quebrava a pilha inteira, e o CMD ja
 * estava com comentario e codigo divergentes — prova de que coordenar
 * pixel na mao nao escala.
 *
 * SOLUCAO
 * O dock e um flex-container fixo no canto inferior direito. Cada modulo
 * so DECLARA seu botao (rotulo, icone, prioridade) e o dock calcula o
 * empilhamento sozinho. Modulo nenhum escreve bottom/right/left.
 * Prioridade menor = mais embaixo na pilha (mais perto do canto).
 *
 * O dock tambem e dono de:
 *   - toast (mensagens curtas), que antes cada modulo posicionava sozinho;
 *   - overlay/modal em tela cheia, para que nenhum modulo precise de CSS
 *     de posicionamento proprio.
 *
 * Tudo vive dentro de um shadow root do proprio nucleo, entao o CSS do
 * Meeds nao vaza para dentro nem o nosso vaza para fora.
 * ------------------------------------------------------------------ */
(function (raiz) {
  "use strict";

  const ID_HOST = "meeds-suite-dock-host";
  const Z_BASE = 2147483000;

  let shadow = null;
  let elDock = null;
  let elToast = null;
  let elAvisos = null;
  let elCentro = null; // aviso que PRECISA ser lido: no meio da tela
  let elTopo = null;   // aviso fixo na lateral superior direita
  const botoes = []; // { id, prioridade, el, visivel }
  let elAlca = null;
  let elMarca = null;
  let recolhido = false;
  let aoAlternar = null;
  let translucido = true;      // preferencia do medico (o nucleo carrega)
  let timerAdormecer = null;

  /* Quanto tempo depois da ultima interacao a pilha volta a desaparecer.
   * 2,5s foi escolhido para cobrir o intervalo entre soltar o mouse e
   * decidir o proximo clique. Menos que isso e a pilha some enquanto o
   * medico ainda esta mirando; muito mais e ela deixa de sair do
   * caminho, que e o motivo de existir. */
  const MS_ATE_ADORMECER = 2500;
  let timerToast = null;

  const ESTILOS = [
    ":host { all: initial; }",
    ":host { --ms-tinta: #0b7285; --ms-tinta-escura: #095c6b; --ms-tinta-fundo: #e6f4f5; --ms-texto: #1f2a37; --ms-texto-2: #5b6573; --ms-texto-3: #5f6a77; --ms-linha: #e3e7ec; --ms-linha-tinta: #b6dde1; --ms-fundo-2: #f1f3f5; --ms-fundo-3: #e9ecef; --ms-carimbo: #a12626; --ms-carimbo-fundo: #fde8e8; --ms-ambar: #8a5200; --ms-ambar-fundo: #fff4e2; --ms-foco: #0b7285; --ms-r-s: 6px; --ms-r-m: 10px; --ms-r-l: 14px; --ms-r-xl: 20px; --ms-ease: cubic-bezier(.23,1,.32,1); }",
    "* { box-sizing: border-box; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif; }",

    /* --- a lateral (2.74.0) ------------------------------------------
     * Um cartao branco flutuante no canto, em duas formas:
     *   aberta    — cada funcao numa linha, icone + nome;
     *   recolhida — so os icones (48px), o nome aparece no title.
     * Antes eram pilulas azuis soltas e botoes redondos misturados, e
     * "minimizar" escondia tudo. Pedido de 13/11/2026: menu lateral
     * moderno, mensagens curtas, mais confortavel.
     * As cores dos botoes ficam em regras de CLASSE (.ms-btn...), nunca
     * com #dock na frente: modulo pinta o proprio botao com
     * adicionarEstilo (ex.: o "Aviso" amarelo) e precisa ganhar. */
    "#dock {",
    "  position: fixed; right: 16px; bottom: 24px; z-index: " + Z_BASE + ";",
    "  display: flex; flex-direction: column-reverse; align-items: stretch; gap: 4px;",
    "  background: #fff; border: 1px solid var(--ms-linha); border-radius: 20px; padding: 8px;",
    "  box-shadow: 0 12px 32px rgba(15,23,42,.16); min-width: 208px;",
    "  max-height: calc(100vh - 48px); overflow-y: auto; overscroll-behavior: contain;",
    "}",
    "#dock[hidden] { display: none; }",
    "#dock.ms-recolhido { min-width: 0; }",

    ".ms-marca { display: flex; align-items: center; gap: 10px; padding: 4px 6px 8px; color: var(--ms-texto); font-size: 14px; font-weight: 700; white-space: nowrap; }",
    ".ms-marca-sigla { flex: none; width: 36px; height: 36px; border-radius: 12px; background: var(--ms-tinta); color: #fff; font-size: 13px; font-weight: 800; display: flex; align-items: center; justify-content: center; }",
    "#dock.ms-recolhido .ms-marca { justify-content: center; padding: 2px 0 6px; }",
    "#dock.ms-recolhido .ms-marca-nome { display: none; }",

    ".ms-btn {",
    "  display: flex; align-items: center; justify-content: flex-start; gap: 12px;",
    "  background: transparent; color: var(--ms-texto); border: none; border-radius: 12px;",
    "  min-height: 44px; padding: 0 12px; font-size: 14px; font-weight: 600; cursor: pointer;",
    "  box-shadow: none; line-height: 1.2; white-space: nowrap; text-align: left; width: 100%;",
    "  transition: background .12s ease, box-shadow .12s ease, transform .12s ease;",
    "}",
    ".ms-btn:hover { background: var(--ms-fundo-2); }",
    /* O botao afunda um pouco no clique: confirma o toque sem mudar a area
     * clicavel (transform nao mexe no layout, so no desenho). */
    ".ms-btn:active { background: var(--ms-fundo-3); transform: scale(.98); }",
    /* Recolhida: so o icone, num quadrado de 48px. */
    "#dock.ms-recolhido .ms-btn { width: 48px; height: 48px; min-height: 48px; padding: 0; justify-content: center; }",
    "#dock.ms-recolhido .ms-rot { display: none; }",
    /* Botao so de icone (alarme, ajustes, a seta) ganha o nome na lateral
     * aberta pelo data-rotulo — o title deles muda (o alarme diz o modo
     * atual) e seria longo demais para a linha. */
    "#dock:not(.ms-recolhido) .ms-btn[data-rotulo]::after { content: attr(data-rotulo); font-size: 14px; font-weight: 600; font-family: inherit; }",
    /* foco de teclado visivel e discreto: um anel fino, so quando e teclado */
    ".ms-btn:focus-visible, .ms-aviso-btn:focus-visible, .ms-aviso-fechar:focus-visible {",
    "  outline: 2px solid var(--ms-foco); outline-offset: 2px;",
    "}",
    ".ms-btn[hidden] { display: none; }",

    /* icone SVG (core/icones.js): herda a cor do texto do botao */
    ".ms-btn .ms-ico { display: inline-flex; width: 20px; height: 20px; flex-shrink: 0; }",
    ".ms-btn .ms-ico svg { width: 100%; height: 100%; display: block; }",

    /* botao so de icone (alarme, engrenagem): emoji no tamanho do icone */
    ".ms-btn.ms-btn-icone { font-size: 20px; }",
    ".ms-btn .ms-ico { width: 22px; height: 22px; position: relative; }",
    /* Alarme tocando: fundo vermelho, sino branco. */
    ".ms-btn.ms-ativo .ms-ico svg path, .ms-btn.ms-ativo .ms-ico svg circle { stroke: #fff; }",
    ".ms-btn.ms-ativo .ms-ico svg path:first-child { fill: rgba(255,255,255,.3); }",
    /* Ponto azul-petroleo: saiu versao nova (engrenagem). */
    ".ms-btn.ms-tem-novidade .ms-ico::after { content: ''; position: absolute; top: -3px; right: -3px; width: 10px; height: 10px; border-radius: 50%; background: var(--ms-tinta); border: 2px solid #fff; }",
    ".ms-btn.ms-btn-engrenagem { color: var(--ms-texto-2); margin-top: 9px; }",
    /* Divisoria acima dos ajustes: separa as funcoes do rodape. */
    ".ms-btn.ms-btn-engrenagem::before { content: ''; position: absolute; top: -6px; left: 8px; right: 8px; height: 1px; background: var(--ms-linha); }",

    /* --- caixa recolhida ---------------------------------------------
     * Com todas as funcoes ligadas a pilha ocupa boa parte da lateral.
     * Recolhida, sobra uma alca no canto e o resto da tela e do medico.
     *
     * Tres regras, e a ordem entre elas importa:
     *
     * 1. Recolhido esconde os botoes — MENOS o que estiver em alerta.
     *    Se a fila encheu, o alarme sai da caixa e continua piscando.
     *    Esconder um alerta e o oposto do que ele existe para fazer.
     *
     * 2. No computador, passar o mouse perto do canto ja abre: zero
     *    clique. O `@media (hover:hover) and (pointer:fine)` e o que
     *    impede isso de valer no iPad, onde "hover" e um toque preso e
     *    a caixa abriria sozinha ao rolar a tela.
     *
     * 3. Botao escondido por um modulo (`[hidden]`) continua escondido
     *    mesmo com o mouse por cima. A regra abaixo carrega o #dock so
     *    para ganhar da regra de hover na especificidade — sem isso, o
     *    hover ressuscitaria botoes que o modulo desligou. */
    ".ms-btn.ms-alca { background: var(--ms-fundo-2); color: var(--ms-texto-2); font-size: 20px; font-weight: 700; }",
    ".ms-btn.ms-alca:hover { background: var(--ms-fundo-3); }",
    "#dock .ms-btn[hidden] { display: none; }",

    /* --- translucidez em repouso ------------------------------------
     * O que o medico pediu: que a pilha nao atrapalhe a leitura da tela
     * quando ele nao esta usando, e que abrir e fechar seja decisao
     * dele, nao do ponteiro.
     *
     * A VERSAO ANTERIOR ABRIA A PILHA NO HOVER, E ISSO ESTAVA ERRADO
     * POR DOIS MOTIVOS CONCRETOS:
     *   1. o canto inferior direito e rota de passagem, nao destino:
     *      atravessar a regiao fazia sete itens saltarem sobre o
     *      conteudo sem ninguem ter pedido;
     *   2. como so ficava aberto enquanto o ponteiro estivesse dentro,
     *      cortar caminho na diagonal para alcancar um botao fechava a
     *      caixa no meio do movimento.
     *
     * O hover aqui continua existindo, mas mexendo SO NA OPACIDADE. A
     * diferenca nao e detalhe: opacidade nao desloca nada, nao cobre
     * conteudo novo e nao muda a area clicavel — entao nao ha como
     * "sair sem querer" de algo que nao mudou de lugar. Layout no hover
     * e armadilha; opacidade no hover e conforto.
     *
     * A transicao tambem tem lado: some devagar (.45s) e volta rapido
     * (.12s). Sumir e enfeite e pode ser suave; reaparecer e resposta a
     * uma intencao e precisa parecer instantaneo. */
    "#dock { transition: opacity .45s ease; }",
    "#dock.ms-translucido { opacity: .28; }",
    "#dock.ms-translucido.ms-acordado { opacity: 1; transition: opacity .12s ease; }",
    /* Alerta NUNCA fica translucido. Se a fila encheu, o alarme e o
     * unico motivo pelo qual o medico deveria olhar para o canto —
     * apaga-lo seria desligar o aviso pela metade. */
    "#dock.ms-tem-alerta { opacity: 1 !important; }",
    /* No toque nao existe aproximar o ponteiro: o primeiro contato ja e
     * o clique. Entao o repouso e menos apagado ali — 28% num aparelho
     * onde nao da para "espiar antes" vira um botao que o medico precisa
     * adivinhar. */
    "@media (hover: none) { #dock.ms-translucido { opacity: .5; } }",

    /* estado ligado/alerta (usado pelo alarme de fila) */
    ".ms-btn.ms-ativo { background: linear-gradient(135deg, #f97316, #dc2626); box-shadow: 0 4px 18px rgba(220,38,38,.55); animation: ms-pulso 2.2s ease-in-out infinite; }",
    ".ms-btn.ms-ativo:hover { background: linear-gradient(135deg, #ea6a0c, #c31c1c); }",
    ".ms-btn.ms-neutro { background: transparent; }",
    "@keyframes ms-pulso { 0%,100% { box-shadow: 0 4px 18px rgba(220,38,38,.55); } 50% { box-shadow: 0 4px 26px rgba(220,38,38,.9); } }",

    /* --- toast --- */
    "#toast {",
    "  position: fixed; right: 24px; bottom: 24px; z-index: " + (Z_BASE + 3) + ";",
    "  background: #16221f; color: #fff; padding: 9px 14px; border-radius: 6px;",
    "  font-size: 12px; line-height: 1.4; max-width: 340px;",
    "  box-shadow: 0 2px 8px rgba(0,0,0,.2);",
    "  animation: ms-toast-entra .22s cubic-bezier(.2,.8,.2,1);",
    "}",
    "#toast[hidden] { display: none; }",
    /* Sobe do mesmo ponto que os avisos: o movimento de baixo para cima
     * na periferia e o que faz a mensagem ser notada sem roubar o olho. */
    "@keyframes ms-toast-entra { from { opacity: 0; transform: translateY(8px) scale(.98); } to { opacity: 1; transform: none; } }",

    /* --- overlay/modal em tela cheia (dono do posicionamento) --- */
    ".ms-overlay {",
    "  position: fixed; inset: 0; z-index: " + (Z_BASE + 2) + ";",
    "  background: rgba(10,20,18,.55); display: flex; align-items: center;",
    "  justify-content: center; padding: 20px;",
    "}",
    ".ms-overlay[hidden] { display: none; }",

    /* --- avisos, ao lado da pilha, subindo de baixo ------------------
       Ficavam no canto SUPERIOR direito, pela ideia de que o dock e onde
       o medico CLICA e o aviso e algo que ele LE. Na tela do Pronto
       Atendimento isso nao se sustentou: o medico passa o plantao
       olhando a fila e os botoes, na metade de BAIXO da tela, e o aviso
       aparecia no extremo oposto do ponto onde os olhos dele estavam. Um
       cartao de 12 s que ninguem olha e um cartao que nao existe.

       Agora sobem do rodape, encostados na pilha — o mecanismo do MSN,
       que funciona ha 25 anos pelo mesmo motivo: o movimento de baixo
       para cima na periferia da visao e percebido sem tirar o olho do
       que se esta fazendo.

       O `right` daqui e so o PONTO DE PARTIDA, para o caso de ainda nao
       haver botao nenhum para medir: 24 (a margem do #dock) + 52 (botao
       redondo) + 16 de respiro. Quem manda de verdade e a medida da
       largura real da pilha, feita em reposicionarToast() a cada
       mudanca — porque `Laudo — Sete Lagoas` e `REMUME` sao botoes com
       rotulo e passam dos 200px, e um numero fixo aqui poria o cartao em
       cima deles. O canto continua sendo dos botoes e do toast, que se
       desloca pela altura no mesmo lugar do codigo.

       `flex-direction: column` ancorado em baixo faz o resto: o cartao
       novo entra no fim da lista, que e a posicao mais BAIXA, e empurra
       os anteriores para cima. E tambem por isso que atualizar() faz
       appendChild de novo — o aviso corrigido desce para a altura do
       olhar em vez de ficar perdido no topo da pilha. */
    "#avisos {",
    "  position: fixed; bottom: 24px; right: 92px; z-index: " + (Z_BASE + 5) + ";",
    "  display: flex; flex-direction: column; gap: 10px; align-items: flex-end;",
    "  pointer-events: none; max-width: min(380px, calc(100vw - 108px));",
    "}",
    "#avisos > * { pointer-events: auto; }",
    ".ms-aviso {",
    "  background: #fff; border-radius: 6px; width: 100%;",
    "  box-shadow: 0 4px 14px rgba(15,23,42,.18); overflow: hidden;",
    "  border: 1px solid var(--ms-linha);",
    "  animation: ms-aviso-entra .18s ease-out;",
    "}",
    /* Sobe do rodape em vez de deslizar da direita. Os 26px e a saida
       desacelerada dao o "peso" do cartao do MSN — rapido no comeco,
       assentando no fim; um fade puro nao chama a atencao periferica, e
       e exatamente ela que este aviso precisa alcancar. */
    "@keyframes ms-aviso-entra { from { opacity: 0; transform: translateY(10px); } to { opacity: 1; transform: none; } }",
    /* Aviso de ATENCAO (regras do municipio): ambar em vez de azul, e a
       borda pulsa TRES vezes depois de assentar — chama o olho na chegada
       e para. Um cartao que se mexe a consulta toda vira paisagem, e o
       medico aprende a nao olhar. Quem pediu menos movimento ve so o
       ambar (bloco prefers-reduced-motion abaixo). */
    ".ms-aviso.ms-aviso-atencao {",
    "  background: #fffbeb; border-color: #fde68a;",
    "  animation: ms-aviso-entra .18s ease-out, ms-aviso-pulsa .9s ease-in-out .3s 3;",
    "}",
    ".ms-aviso-atencao .ms-aviso-titulo, .ms-aviso-atencao-calmo .ms-aviso-titulo { color: #92400e; }",
    /* Depois de lido no centro, o cartao desce para o canto e fica la,
       ambar e PARADO — ja cumpriu o papel de chamar o olho. */
    ".ms-aviso.ms-aviso-atencao-calmo { background: #fffbeb; border-color: #fde68a; }",
    /* No meio da tela, para ser lido: maior, acima de tudo, sem fundo
       escurecido — o Meeds continua visivel e clicavel em volta. */
    "#avisos-centro {",
    "  position: fixed; top: 50%; left: 50%; transform: translate(-50%, -50%);",
    "  z-index: " + (Z_BASE + 6) + "; width: min(460px, calc(100vw - 32px));",
    "  pointer-events: none;",
    "}",
    "#avisos-centro > * { pointer-events: auto; }",
    /* Lateral superior direita: abaixo do cabecalho do Meeds (~74px) e
       acima da pilha de botoes. Fica a vista a consulta toda sem cobrir
       o formulario, que ocupa o meio da tela. */
    "#avisos-topo {",
    /* A rolagem (para o cartao nunca descer sobre os botoes) corta o que
       passa da caixa. Por isso aqui a sombra e curta e ha 14px de respiro:
       sombra e anel da pulsacao cabem inteiros, sem moldura cortada. */
    "  position: fixed; top: 74px; right: 10px; padding: 14px;",
    "  z-index: " + (Z_BASE + 6) + "; width: min(428px, calc(100vw - 12px)); box-sizing: border-box;",
    "  display: flex; flex-direction: column; gap: 10px; pointer-events: none;",
    "  overflow-y: auto; overscroll-behavior: contain;",
    "}",
    /* flex-shrink 0: sem ele o flex espreme o cartao longo (overflow
       hidden) e corta o botao do fim; assim quem rola e a caixa. */
    "#avisos-topo > * { pointer-events: auto; flex-shrink: 0; }",
    "#avisos-topo .ms-aviso { box-shadow: 0 4px 12px rgba(15,23,42,.22); }",
    "#avisos-topo .ms-aviso.ms-aviso-atencao {",
    "  animation: ms-aviso-entra .18s ease-out, ms-aviso-pulsa-topo .9s ease-in-out .3s 3;",
    "}",
    "@keyframes ms-aviso-pulsa-topo {",
    "  0%, 100% { box-shadow: 0 4px 12px rgba(15,23,42,.22), 0 0 0 0 rgba(217,119,6,0); }",
    "  50% { box-shadow: 0 4px 12px rgba(15,23,42,.22), 0 0 0 5px rgba(217,119,6,.55); }",
    "}",
    "#avisos-topo .ms-aviso-titulo { font-size: 16px; }",
    "#avisos-topo .ms-aviso-corpo { font-size: 14px; line-height: 1.6; }",
    "#avisos-centro .ms-aviso-titulo { font-size: 16px; }",
    "#avisos-centro .ms-aviso-corpo { font-size: 16px; line-height: 1.65; padding: 8px 16px 14px; }",
    "#avisos-centro .ms-aviso-btn { font-size: 13px; padding: 8px 16px; }",
    "@keyframes ms-aviso-pulsa {",
    "  0%, 100% { box-shadow: 0 4px 14px rgba(15,23,42,.18), 0 0 0 0 rgba(217,119,6,0); }",
    "  50% { box-shadow: 0 4px 14px rgba(15,23,42,.18), 0 0 0 5px rgba(217,119,6,.55); }",
    "}",
    ".ms-aviso-topo { display: flex; justify-content: space-between; align-items: flex-start; gap: 10px; padding: 12px 14px 0; }",
    ".ms-aviso-titulo { font-size: 13px; font-weight: 600; color: var(--ms-tinta-escura); line-height: 1.3; }",
    ".ms-aviso-fechar { background: none; border: none; color: var(--ms-texto-3); cursor: pointer; font-size: 16px; line-height: 1; padding: 0 2px; flex-shrink: 0; }",
    ".ms-aviso-fechar:hover { color: #475569; }",
    ".ms-aviso-corpo { padding: 6px 14px 12px; font-size: 13px; line-height: 1.5; color: #16221f; }",
    ".ms-aviso-acoes { display: flex; gap: 8px; padding: 0 14px 12px; }",
    ".ms-aviso-btn { background: var(--ms-tinta); color: #fff; border: none; border-radius: 6px; padding: 7px 13px; font-size: 12px; font-weight: 600; cursor: pointer; transition: background .12s ease; }",
    ".ms-aviso-btn:hover { background: var(--ms-tinta-escura); }",
    ".ms-aviso-btn-sec { background: #fff; color: var(--ms-tinta-escura); border: 1.3px solid var(--ms-linha-tinta); }",
    ".ms-aviso-btn-sec:hover { background: var(--ms-tinta-fundo); }",

    /* contador no canto do botao do dock */
    ".ms-btn { position: relative; }",
    ".ms-badge {",
    "  position: absolute; top: -4px; right: -4px; min-width: 20px; height: 20px;",
    "  padding: 0 5px; border-radius: 999px; background: #dc2626; color: #fff;",
    "  font-size: 11px; font-weight: 800; display: flex; align-items: center;",
    "  justify-content: center; box-shadow: 0 2px 6px rgba(220,38,38,.5);",
    "}",
    ".ms-badge[hidden] { display: none; }",
    /* Pulo curto quando o numero muda: sem isso, "2" virar "3" no canto da
     * tela passa despercebido, e o paciente novo e justamente o que importa. */
    ".ms-badge.ms-badge-pulo { animation: ms-badge-pulo .38s cubic-bezier(.3,1.6,.6,1); }",
    "@keyframes ms-badge-pulo { 0% { transform: scale(1); } 40% { transform: scale(1.35); } 100% { transform: scale(1); } }",

    /* --- moldura de alerta em tela cheia ---
       Plantao noturno costuma ser em sala com luz baixa e o medico
       raramente esta olhando para o topo da tela. Uma moldura pulsante
       na borda inteira do monitor e percebida pela visao periferica, de
       qualquer angulo. Nao intercepta clique (pointer-events:none) para
       nao atrapalhar o Meeds. */
    ".ms-moldura-alerta {",
    "  position: fixed; inset: 0; z-index: " + (Z_BASE + 1) + "; pointer-events: none;",
    "  box-shadow: inset 0 0 0 6px rgba(220,38,38,.9), inset 0 0 60px rgba(220,38,38,.35);",
    "  animation: ms-pulso-moldura 1.1s ease-in-out infinite;",
    "}",
    ".ms-moldura-alerta[hidden] { display: none; }",
    "@keyframes ms-pulso-moldura {",
    "  0%, 100% { box-shadow: inset 0 0 0 6px rgba(220,38,38,.9), inset 0 0 60px rgba(220,38,38,.35); }",
    "  50% { box-shadow: inset 0 0 0 12px rgba(248,113,113,1), inset 0 0 110px rgba(220,38,38,.6); }",
    "}",

    /* --- banner de topo (alarme) --- */
    ".ms-banner {",
    "  position: fixed; top: 0; left: 0; right: 0; z-index: " + (Z_BASE + 4) + ";",
    "  display: flex; align-items: center; justify-content: center; gap: 16px;",
    "  padding: 14px 20px; color: #fff; font-size: 16px; font-weight: 700;",
    "  background: linear-gradient(90deg, #dc2626, #f97316, #dc2626);",
    "  background-size: 200% 100%; box-shadow: 0 4px 16px rgba(0,0,0,.3);",
    "  animation: ms-pisca-fundo 1.1s linear infinite;",
    "}",
    ".ms-banner[hidden] { display: none; }",
    "@keyframes ms-pisca-fundo { 0% { background-position: 0% 0%; } 100% { background-position: 200% 0%; } }",
    ".ms-banner button {",
    "  background: rgba(255,255,255,.2); border: 1.5px solid rgba(255,255,255,.7); color: #fff;",
    "  padding: 8px 16px; border-radius: 8px; font-size: 14px; font-weight: 700; cursor: pointer;",
    "}",
    ".ms-banner button:hover { background: rgba(255,255,255,.35); }",
    ".ms-banner .ms-banner-motivo { font-weight: 500; opacity: .95; font-size: 14px; }",

    /* Quem pediu menos animacao no sistema operacional nao esta pedindo
       menos alarme: o vermelho, o texto e o som continuam. So para de
       pulsar. Vale para enjoo de movimento e para quem simplesmente nao
       aguenta uma tela piscando um plantao inteiro. */
    "@media (prefers-reduced-motion: reduce) {",
    "  .ms-moldura-alerta, .ms-banner, .ms-btn { animation: none !important; }",
    /* O cartao aparece inteiro, sem subir. Quem tem enjoo de movimento
       nao perde o aviso — perde so o deslocamento. */
    "  .ms-aviso, #toast, .ms-badge { animation: none !important; }",
    "  .ms-btn:active { transform: none; }",
    "}",
  ].join("\n");

  function garantirHost() {
    if (shadow) return shadow;
    let host = document.getElementById(ID_HOST);
    if (host && host.shadowRoot) {
      shadow = host.shadowRoot;
      elDock = shadow.getElementById("dock");
      elToast = shadow.getElementById("toast");
      elAvisos = shadow.getElementById("avisos");
      elCentro = shadow.getElementById("avisos-centro");
      elTopo = shadow.getElementById("avisos-topo");
      return shadow;
    }
    host = document.createElement("div");
    host.id = ID_HOST;
    document.body.appendChild(host);
    shadow = host.attachShadow({ mode: "open" });

    const estilo = document.createElement("style");
    estilo.textContent = ESTILOS;
    shadow.appendChild(estilo);

    elDock = document.createElement("div");
    elDock.id = "dock";
    shadow.appendChild(elDock);
    elMarca = document.createElement("div");
    elMarca.className = "ms-marca";
    elMarca.innerHTML = '<span class="ms-marca-sigla" aria-hidden="true">AM</span><span class="ms-marca-nome">Assistente Meeds</span>';
    elDock.appendChild(elMarca);
    criarAlca();
    ligarSensoresDeInteracao();
    definirTranslucidez(translucido);

    elAvisos = document.createElement("div");
    elAvisos.id = "avisos";
    shadow.appendChild(elAvisos);

    elCentro = document.createElement("div");
    elCentro.id = "avisos-centro";
    shadow.appendChild(elCentro);

    elTopo = document.createElement("div");
    elTopo.id = "avisos-topo";
    shadow.appendChild(elTopo);
    /* A pilha e ancorada embaixo: mudar a altura da janela muda onde ela
     * comeca, e o limite do aviso do topo tem que acompanhar. */
    try { window.addEventListener("resize", reposicionarToast); } catch (e) { /* sem window */ }

    elToast = document.createElement("div");
    elToast.id = "toast";
    elToast.hidden = true;
    shadow.appendChild(elToast);

    return shadow;
  }

  /* ------------------------------------------------------------------
   * ACORDAR E ADORMECER
   * ------------------------------------------------------------------
   * "Acordado" e opacidade cheia. Qualquer sinal de intencao acorda —
   * mouse por cima, foco de teclado, toque. Depois de um tempo parado,
   * volta a desaparecer sozinho.
   *
   * O foco de teclado entra na lista por acessibilidade: quem navega de
   * Tab nao gera hover nenhum, e uma pilha a 28% de opacidade seria
   * praticamente invisivel para essa pessoa.
   * ------------------------------------------------------------------ */
  function acordar() {
    if (!elDock) return;
    elDock.classList.add("ms-acordado");
    if (timerAdormecer) clearTimeout(timerAdormecer);
    timerAdormecer = null;
  }

  function agendarAdormecer() {
    if (!elDock) return;
    if (timerAdormecer) clearTimeout(timerAdormecer);
    timerAdormecer = setTimeout(function () {
      timerAdormecer = null;
      /* Nao adormece com o teclado dentro: seria apagar a pilha embaixo
       * do cursor de quem esta navegando por Tab. */
      if (elDock.contains(document.activeElement)) return;
      elDock.classList.remove("ms-acordado");
    }, MS_ATE_ADORMECER);
  }

  function ligarSensoresDeInteracao() {
    if (!elDock) return;
    /* pointerenter/leave em vez de mouseenter: cobre mouse, caneta e
     * toque com o mesmo par de eventos. */
    elDock.addEventListener("pointerenter", acordar);
    elDock.addEventListener("pointerleave", agendarAdormecer);
    /* No toque nao existe "sair": o dedo levanta e pronto. Entao um
     * toque acorda e o proprio timer devolve ao repouso. */
    elDock.addEventListener("pointerdown", function () {
      acordar();
      agendarAdormecer();
    });
    elDock.addEventListener("focusin", acordar);
    elDock.addEventListener("focusout", agendarAdormecer);
  }

  /* Ligada e desligada pelo medico no painel da engrenagem. Desligada, a
   * pilha fica sempre com opacidade cheia — que era o comportamento
   * antes desta versao. */
  function definirTranslucidez(valor) {
    translucido = !!valor;
    if (!elDock) return;
    elDock.classList.toggle("ms-translucido", translucido);
    if (translucido) {
      /* Acorda ANTES de agendar o sono. Na carga da pagina nada ficou
       * "parado" ainda: nascer a 28% faria o medico achar que o
       * Assistente carregou pela metade. Ele aparece inteiro e some
       * depois, que e o que "discreto quando parado" quer dizer. */
      acordar();
      agendarAdormecer();
    } else {
      acordar();
    }
  }

  /* Chamado quando um botao entra ou sai de alerta. Um dock com alarme
   * tocando nao pode desaparecer. */
  function recalcularAlerta() {
    if (!elDock) return;
    let temAlerta = false;
    botoes.forEach(function (b) {
      if (!b.el.hidden && b.el.classList.contains("ms-ativo")) temAlerta = true;
    });
    elDock.classList.toggle("ms-tem-alerta", temAlerta);
  }

  /* A alca nao passa por registrarBotao de proposito: ela nao pertence
   * a modulo nenhum, nao entra na contagem de botoes e precisa ficar
   * sempre encostada no canto, abaixo de qualquer prioridade. */
  function criarAlca() {
    elAlca = document.createElement("button");
    elAlca.type = "button";
    elAlca.className = "ms-btn ms-alca";
    elAlca.addEventListener("click", function () {
      definirRecolhido(!recolhido);
      if (typeof aoAlternar === "function") aoAlternar(recolhido);
    });
    elDock.appendChild(elAlca);
    pintarAlca();
  }

  /* A seta do rodape: recolhida, aponta para fora ("abre os nomes");
   * aberta, aponta para o canto ("recolhe"). Nada some: recolhida, todas
   * as funcoes continuam a um clique, so sem o nome. */
  function pintarAlca() {
    if (!elAlca) return;
    elAlca.textContent = recolhido ? "‹" : "›";
    elAlca.title = recolhido ? "Mostrar os nomes" : "Recolher para ícones";
    if (recolhido) delete elAlca.dataset.rotulo;
    else elAlca.dataset.rotulo = "Recolher";
    elAlca.setAttribute("aria-label", elAlca.title);
    elAlca.setAttribute("aria-expanded", recolhido ? "false" : "true");
  }

  function definirRecolhido(valor) {
    recolhido = !!valor;
    if (elDock) elDock.classList.toggle("ms-recolhido", recolhido);
    /* Minimizar ou expandir e uma intencao explicita: o resultado tem
     * que ficar visivel na hora, e nao a 28% de opacidade. */
    acordar();
    if (translucido) agendarAdormecer();
    pintarAlca();
    reposicionarToast();
  }

  /* Reordena o DOM do dock conforme a prioridade declarada. Como o
   * container e column-reverse, o PRIMEIRO filho fica embaixo — entao
   * ordenar por prioridade crescente coloca o de menor prioridade mais
   * perto do canto, exatamente como o contrato promete. */
  function reordenar() {
    botoes.sort(function (a, b) {
      if (a.prioridade !== b.prioridade) return a.prioridade - b.prioridade;
      return String(a.id).localeCompare(String(b.id));
    });
    botoes.forEach(function (b) {
      elDock.appendChild(b.el);
    });
    /* column-reverse: o PRIMEIRO filho e o mais proximo do canto; o
     * ultimo (a marca) fica no topo. */
    if (elAlca) elDock.insertBefore(elAlca, elDock.firstChild);
    if (elMarca) elDock.appendChild(elMarca);
    pintarAlca();
    reposicionarToast();
  }

  /* ------------------------------------------------------------------
   * AS DUAS CAMADAS FLUTUANTES SAEM DA MEDIDA DO DOCK, NAO DE UM NUMERO
   * ------------------------------------------------------------------
   * Ninguem soma pixel na mao aqui: mede-se o dock de verdade e desloca
   * a partir dele. O toast sobe pela ALTURA; os avisos saem pela
   * LARGURA, para ficarem ao LADO da pilha sem cobri-la.
   *
   * A largura importa porque a pilha nao tem largura fixa: `alarme` e a
   * engrenagem sao botoes redondos de 52px, mas `APAC`, `REMUME`,
   * `Exames` e sobretudo `Laudo — Sete Lagoas` sao botoes com ROTULO, e
   * passam facilmente dos 200px. A primeira versao desta mudanca usou um
   * `right: 92px` fixo (24 da margem + 52 do botao redondo + 16 de
   * respiro) e teria posto o cartao em cima do botao de laudo de quem
   * tem esse modulo ligado — o contrario de "ao lado dos itens".
   *
   * Por isso esta funcao continua sendo o ponto UNICO de posicionamento
   * das duas camadas: ela ja e chamada em todo evento que muda a pilha
   * (registrar, remover, reordenar, recolher), e fazer as duas contas
   * aqui garante que nenhuma delas fique com um gancho de fora.
   * ------------------------------------------------------------------ */
  function reposicionarToast() {
    if (!elDock) return;
    let caixa = null;
    try {
      caixa = elDock.getBoundingClientRect();
    } catch (e) {
      caixa = null;
    }
    const altura = caixa ? caixa.height : 0;
    const largura = caixa ? caixa.width : 0;

    if (elToast) elToast.style.bottom = 24 + (altura > 0 ? altura + 12 : 0) + "px";

    /* O aviso da lateral superior termina ANTES do primeiro botao da
     * pilha. Numa tela baixa (ou com muitos botoes ligados) o cartao
     * ganha rolagem em vez de cobrir um botao — achado no QA de
     * 25/09/2026, numa janela de 600px de altura. */
    if (elTopo) {
      const teto = caixa && caixa.height > 0 ? caixa.top - 6 - 74 : window.innerHeight - 74 - 24;
      elTopo.style.maxHeight = Math.max(140, teto) + "px";
    }

    if (elAvisos) {
      /* Sem botao nenhum medido ainda, cai no mesmo 92px do CSS — o dock
       * vazio nao tem o que cobrir, e a medida chega no primeiro botao. */
      const afastamento = 24 + (largura > 0 ? largura + 16 : 68);
      elAvisos.style.right = afastamento + "px";
      /* O teto acompanha: com uma pilha larga numa janela estreita, o
       * cartao tem que encolher em vez de sair pela esquerda da tela. */
      elAvisos.style.maxWidth = "min(380px, calc(100vw - " + (afastamento + 16) + "px))";
    }
  }

  /* ------------------------------------------------------------------
   * API PUBLICA
   * ------------------------------------------------------------------ */

  /* Conteudo do botao: SVG do core/icones.js quando `icone` casa com uma
   * chave de la; senao texto/emoji, exatamente como antes. Preserva um
   * .ms-badge (contador) que outro caminho tenha anexado. */
  function pintarConteudoBotao(el, icone, rotulo, variante) {
    const badge = el.querySelector(".ms-badge");
    const svg =
      raiz.MeedsSuiteIcones && typeof raiz.MeedsSuiteIcones.obter === "function"
        ? raiz.MeedsSuiteIcones.obter(icone)
        : null;
    const soIcone = variante === "icone" || variante === "engrenagem";

    if (svg) {
      el.textContent = "";
      const caixa = document.createElement("span");
      caixa.className = "ms-ico";
      caixa.setAttribute("aria-hidden", "true");
      caixa.innerHTML = svg; // constante do pacote, dentro do shadow root
      el.appendChild(caixa);
      if (rotulo && !soIcone) {
        const rot = document.createElement("span");
        rot.className = "ms-rot";
        rot.textContent = rotulo;
        el.appendChild(rot);
      }
    } else {
      el.textContent = soIcone
        ? icone || rotulo || ""
        : (icone ? icone + " " : "") + (rotulo || "");
    }
    if (badge) el.appendChild(badge);
  }

  /* registrarBotao({ id, rotulo, icone, prioridade, titulo, variante, aoClicar })
   * Retorna um handle com o que o modulo pode mexer NO SEU botao —
   * e nada mais. Posicao nao esta no handle de proposito. */
  function registrarBotao(spec) {
    garantirHost();
    removerBotao(spec.id); // idempotente: re-registrar substitui

    const el = document.createElement("button");
    el.type = "button";
    el.className = "ms-btn";
    if (spec.variante === "icone") el.classList.add("ms-btn-icone");
    if (spec.variante === "engrenagem") el.classList.add("ms-btn-icone", "ms-btn-engrenagem");
    el.title = spec.titulo || spec.rotulo || "";
    pintarConteudoBotao(el, spec.icone, spec.rotulo, spec.variante);
    /* Sem rotulo (alarme, engrenagem): o nome curto da linha na lateral
     * aberta. O que vem antes do " — " basta ("Assistente Meeds — funcoes,
     * cadastros e ajustes" vira "Assistente Meeds"). */
    if (!spec.rotulo || spec.variante) {
      el.dataset.rotulo = spec.nomeCurto || String(spec.titulo || "").split(" — ")[0];
    }
    if (typeof spec.aoClicar === "function") el.addEventListener("click", spec.aoClicar);

    const registro = {
      id: spec.id,
      prioridade: typeof spec.prioridade === "number" ? spec.prioridade : 100,
      el: el,
    };
    botoes.push(registro);
    elDock.appendChild(el);
    reordenar();

    return {
      elemento: el,
      definirTexto: function (icone, rotulo) {
        /* Mesmo desenho do registro: SVG quando `icone` e uma chave de
         * core/icones.js (o sino do alarme), texto/emoji senao. Preserva
         * o contador (badge). */
        pintarConteudoBotao(el, icone, rotulo, spec.variante);
        reposicionarToast();
      },
      definirTitulo: function (t) {
        el.title = t;
      },
      definirClasse: function (nome, ligado) {
        el.classList.toggle(nome, !!ligado);
        /* Entrar ou sair de alerta muda quem escapa da caixa recolhida,
         * e portanto muda a contagem que a alca mostra. */
        if (nome === "ms-ativo") {
          pintarAlca();
          recalcularAlerta();
          reposicionarToast();
        }
      },
      /* Contador no canto do botao. Passe 0 (ou nada) para esconder. */
      definirContador: function (n) {
        let badge = el.querySelector(".ms-badge");
        if (!badge) {
          badge = document.createElement("span");
          badge.className = "ms-badge";
          el.appendChild(badge);
        }
        const valor = Number(n) || 0;
        const texto = valor > 99 ? "99+" : String(valor);
        const mudou = !badge.hidden && badge.textContent !== texto;
        badge.textContent = texto;
        badge.hidden = valor <= 0;
        if (mudou && !badge.hidden) {
          /* Reinicia a animacao: tirar a classe, forcar o reflow e por de volta. */
          badge.classList.remove("ms-badge-pulo");
          void badge.offsetWidth;
          badge.classList.add("ms-badge-pulo");
        }
      },
      mostrar: function () {
        el.hidden = false;
        pintarAlca();
        recalcularAlerta();
        reposicionarToast();
      },
      esconder: function () {
        el.hidden = true;
        pintarAlca();
        recalcularAlerta();
        reposicionarToast();
      },
      remover: function () {
        removerBotao(spec.id);
      },
    };
  }

  function removerBotao(id) {
    for (let i = botoes.length - 1; i >= 0; i--) {
      if (botoes[i].id === id) {
        if (botoes[i].el.parentNode) botoes[i].el.parentNode.removeChild(botoes[i].el);
        botoes.splice(i, 1);
      }
    }
    reposicionarToast();
  }

  /* Esconde/mostra a pilha inteira de uma vez — usado pelo nucleo na
   * tela de login (regra que os 5 scripts implementavam separado). */
  function definirVisibilidadeGeral(visivel) {
    garantirHost();
    elDock.hidden = !visivel;
    if (!visivel && elToast) elToast.hidden = true;
    /* Remedir ao REAPARECER e obrigatorio, nao zelo.
     *
     * Um dock escondido mede 0x0, e as camadas flutuantes caem no valor
     * de reserva — o que esta certo enquanto ele esta escondido, porque
     * nao ha pilha nenhuma para desviar. O erro e ficar nesse valor
     * DEPOIS que ele volta: a tela de login do Meeds esconde a suite
     * inteira (regra do nucleo), e todo medico atravessa essa tela antes
     * de chegar na fila. Sem esta linha, a pilha voltava com 206px de
     * botoes com rotulo (`Laudo — Sete Lagoas`, `REMUME`) e o aviso
     * continuava afastado dos 92px de reserva — ou seja, em cima deles,
     * justamente no unico caminho por onde todo mundo passa.
     *
     * Achado na conferencia visual da v2.43.8, nao pela suite de testes:
     * geometria de tela e a parte que os testes em Node nao alcancam. */
    if (visivel) reposicionarToast();
  }

  function toast(mensagem, ms) {
    garantirHost();
    elToast.textContent = mensagem;
    elToast.hidden = false;
    reposicionarToast();
    clearTimeout(timerToast);
    timerToast = setTimeout(function () {
      elToast.hidden = true;
    }, ms || 3000);
  }

  /* criarOverlay(html) — devolve um overlay em tela cheia ja posicionado
   * pelo nucleo. O modulo so entrega o conteudo interno e o CSS do
   * proprio conteudo; posicionamento nao e problema dele. */
  function criarOverlay(opcoes) {
    garantirHost();
    opcoes = opcoes || {};
    const overlay = document.createElement("div");
    overlay.className = "ms-overlay";
    overlay.hidden = true;

    if (opcoes.estilo) {
      const st = document.createElement("style");
      st.textContent = opcoes.estilo;
      shadow.appendChild(st);
      overlay.__estilo = st;
    }
    if (opcoes.html) overlay.innerHTML = opcoes.html;

    overlay.addEventListener("click", function (ev) {
      if (ev.target === overlay && opcoes.fecharAoClicarFora !== false) overlay.hidden = true;
    });
    shadow.appendChild(overlay);

    return {
      elemento: overlay,
      $: function (seletor) {
        return overlay.querySelector(seletor);
      },
      $$: function (seletor) {
        return Array.prototype.slice.call(overlay.querySelectorAll(seletor));
      },
      abrir: function () {
        /* Traz para a frente. Todos os overlays vivem no mesmo shadow e
         * com o mesmo z-index, entao quem aparece por cima e quem esta
         * por ULTIMO no DOM. Sem isto, abrir o painel de cadastro a
         * partir do modal de um laudo abria o painel ATRAS do laudo — ele
         * existia, mas o medico nao via, e parecia que o botao nao
         * funcionava. */
        if (overlay.parentNode) overlay.parentNode.appendChild(overlay);
        overlay.hidden = false;
      },
      fechar: function () {
        overlay.hidden = true;
      },
      estaAberto: function () {
        return !overlay.hidden;
      },
      remover: function () {
        if (overlay.parentNode) overlay.parentNode.removeChild(overlay);
        if (overlay.__estilo && overlay.__estilo.parentNode) {
          overlay.__estilo.parentNode.removeChild(overlay.__estilo);
        }
      },
    };
  }

  /* Moldura de alerta em tela cheia, para o alarme ser visto de qualquer
   * angulo em sala escura. Vive no dock porque e posicionamento — o
   * modulo so liga e desliga. */
  function criarMolduraAlerta() {
    garantirHost();
    const moldura = document.createElement("div");
    moldura.className = "ms-moldura-alerta";
    moldura.hidden = true;
    shadow.appendChild(moldura);
    return {
      mostrar: function () { moldura.hidden = false; },
      esconder: function () { moldura.hidden = true; },
      remover: function () { if (moldura.parentNode) moldura.parentNode.removeChild(moldura); },
    };
  }

  /* Banner de topo (usado pelo alarme de fila). Tambem posicionado pelo
   * nucleo — o modulo so diz o texto e o que o botao faz. */
  function criarBanner(html) {
    garantirHost();
    const banner = document.createElement("div");
    banner.className = "ms-banner";
    banner.hidden = true;
    banner.innerHTML = html;
    shadow.appendChild(banner);
    return {
      elemento: banner,
      $: function (s) {
        return banner.querySelector(s);
      },
      mostrar: function () {
        banner.hidden = false;
      },
      esconder: function () {
        banner.hidden = true;
      },
      remover: function () {
        if (banner.parentNode) banner.parentNode.removeChild(banner);
      },
    };
  }

  /* ------------------------------------------------------------------
   * criarAviso({ titulo, corpo, acoes, autoFecharMs })
   * ------------------------------------------------------------------
   * Aviso discreto no canto superior direito. E para INFORMAR — nao tem
   * som e nao bloqueia a tela, ao contrario do banner do alarme, que e
   * para INTERROMPER. Quem precisa dos dois usa os dois.
   *
   * acoes = [{ rotulo, aoClicar, primario }]
   * Devolve um handle com fechar() e atualizar(), porque quem avisa
   * costuma precisar corrigir o que disse: tres pacientes chegando em
   * sequencia devem virar UM aviso que conta ate tres, nao tres avisos
   * empilhados.
   * ------------------------------------------------------------------ */
  function criarAviso(spec) {
    garantirHost();
    spec = spec || {};

    const el = document.createElement("div");
    function classes(s) {
      /* destaque: "atencao" -> ambar, pulsando 3x ao aparecer;
       * "atencao-calmo" -> ambar, parado (ver CSS). */
      return "ms-aviso" + (s.destaque ? " ms-aviso-" + s.destaque : "");
    }
    function destino(s) {
      /* centro: true -> no meio da tela; topo: true -> lateral superior
       * direita; senao, a pilha do canto de baixo. */
      if (s.centro && elCentro) return elCentro;
      if (s.topo && elTopo) return elTopo;
      return elAvisos;
    }
    let timer = null;

    function render(s) {
      el.innerHTML =
        '<div class="ms-aviso-topo"><div class="ms-aviso-titulo"></div>' +
        '<button type="button" class="ms-aviso-fechar" aria-label="Fechar">&#10005;</button></div>' +
        '<div class="ms-aviso-corpo"></div>' +
        (s.acoes && s.acoes.length ? '<div class="ms-aviso-acoes"></div>' : "");

      el.querySelector(".ms-aviso-titulo").textContent = s.titulo || "";
      // textContent, nunca innerHTML: o corpo pode carregar nome de
      // paciente, e nome nao pode virar HTML
      const corpo = el.querySelector(".ms-aviso-corpo");
      corpo.textContent = "";
      (Array.isArray(s.corpo) ? s.corpo : [s.corpo || ""]).forEach(function (linha, i) {
        if (i > 0) corpo.appendChild(document.createElement("br"));
        corpo.appendChild(document.createTextNode(linha));
      });

      el.querySelector(".ms-aviso-fechar").addEventListener("click", fechar);

      const caixa = el.querySelector(".ms-aviso-acoes");
      if (caixa) {
        (s.acoes || []).forEach(function (acao) {
          const b = document.createElement("button");
          b.type = "button";
          b.className = "ms-aviso-btn" + (acao.primario === false ? " ms-aviso-btn-sec" : "");
          b.textContent = acao.rotulo;
          b.addEventListener("click", function () {
            if (typeof acao.aoClicar === "function") acao.aoClicar();
            if (acao.fecha !== false) fechar();
          });
          caixa.appendChild(b);
        });
      }
    }

    function agendarFechamento(ms) {
      if (timer) clearTimeout(timer);
      if (ms > 0) timer = setTimeout(fechar, ms);
    }

    function fechar() {
      if (timer) clearTimeout(timer);
      timer = null;
      if (el.parentNode) el.parentNode.removeChild(el);
    }

    el.className = classes(spec);
    render(spec);
    destino(spec).appendChild(el);
    if (spec.topo) reposicionarToast();
    agendarFechamento(spec.autoFecharMs);

    return {
      elemento: el,
      atualizar: function (novo) {
        spec = Object.assign({}, spec, novo || {});
        el.className = classes(spec);
        render(spec);
        // reaparece no fim da pilha (ou muda entre centro e canto), para o
        // medico reparar na mudanca
        if (el.parentNode) destino(spec).appendChild(el);
        agendarFechamento(spec.autoFecharMs);
      },
      fechar: fechar,
      estaVisivel: function () {
        return !!el.parentNode;
      },
    };
  }

  /* Ponto de extensao para conteudo solto no shadow do nucleo (raro). */
  function adicionarEstilo(css) {
    garantirHost();
    const st = document.createElement("style");
    st.textContent = css;
    shadow.appendChild(st);
    return st;
  }

  raiz.MeedsSuiteDock = {
    garantirHost: garantirHost,
    registrarBotao: registrarBotao,
    removerBotao: removerBotao,
    definirVisibilidadeGeral: definirVisibilidadeGeral,
    /* Quem decide o estado inicial e quem o guarda e o nucleo — o dock
     * so sabe desenhar. Mesma divisao que vale para posicao de botao. */
    definirRecolhido: definirRecolhido,
    definirTranslucidez: definirTranslucidez,
    estaTranslucido: function () {
      return translucido;
    },
    estaRecolhido: function () {
      return recolhido;
    },
    aoAlternarRecolhido: function (fn) {
      aoAlternar = fn;
    },
    toast: toast,
    criarOverlay: criarOverlay,
    criarBanner: criarBanner,
    criarMolduraAlerta: criarMolduraAlerta,
    criarAviso: criarAviso,
    adicionarEstilo: adicionarEstilo,
    _reposicionarToast: reposicionarToast,
  };
})(typeof unsafeWindow !== "undefined" ? unsafeWindow : typeof window !== "undefined" ? window : globalThis);
