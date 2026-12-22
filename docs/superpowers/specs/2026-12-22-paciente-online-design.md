# Aviso de paciente online — desenho

**Data:** 22/12/2026 · **Estado:** comportamento e visual aprovados por Marcelo no protótipo
(`docs/design/paciente-online-prototipo.html`).

## Para quê

O médico precisa saber que o paciente **já está na sala online**, com ou sem check-in. O
atendimento pode ser por ordem de chegada: quem tem consulta às 10h30 pode ser atendido antes de
quem tem às 9h. Hoje a bolinha verde do Meeds só aparece na tela Consultas.

## O que não faz

- Não avisa antes do horário nem por atraso.
- Não notifica check-in: o Meeds já notifica ("Novo check-in").
- Não mostra nada durante um atendimento.
- Não troca de tela sozinho. Não mostra, guarda nem registra em log nome ou CPF.
- Fora desta versão: notificação do sistema, ajuste de som próprio, botão na lateral, tempo real.

## Comportamento

Um cartão único, no canto dos avisos, lista os pacientes agendados de hoje que estão online.

| O que acontece | O que o Suite faz |
|---|---|
| Entra sem check-in | Cartão, com um som curto, uma vez |
| Entra já com check-in | Cartão, sem som |
| Online faz check-in | Só a linha muda, se o cartão estiver aberto |
| Sai da sala | A linha some; sem ninguém, o cartão some |
| Médico clica "Ok" ou X | Fecha; só volta quando outro paciente entrar |
| Começa um atendimento | O cartão some |
| Termina o atendimento | Volta, sem som, se o cartão estava aberto ou se alguém entrou nesse meio-tempo e continua online |
| Página recém-aberta | Cartão com quem já está online, sem som |
| Volta em até 5 min depois de sair | Não é nova chegada: não toca som. Só reabre o cartão se ele tinha fechado sozinho, sem "Ok" |

- **Ordem:** quem fez check-in, pelo horário do check-in; depois os demais, por ordem em que o
  Suite os viu entrar.
- **Linhas:** no máximo 4; o resto vira "e mais N". O título conta todos.
- **Textos:** "Paciente online" / "N pacientes online"; "10h30 · Clínico Geral"; "Check-in às
  10h29" ou "Ainda sem check-in"; botões "Abrir consultas" e "Ok".
  Dado que faltar não vira erro: check-in sem horário é "Check-in feito"; consulta sem hora nem
  especialidade é "Consulta de hoje".
- **"Abrir consultas"** clica no item Consultas do menu do Meeds (`a[href="/inicio"]`), sem
  recarregar a página. Sem o item na tela, navega para `/inicio`.
- **Dúvida = silêncio:** se não der para saber se há atendimento aberto, não mostra nada.
- **Falha de rede:** mantém o cartão por até 2 min; depois fecha, para não afirmar algo velho.

## De onde vêm os dados

Tudo por GET na sessão do próprio médico, a cada 30 s, uma rodada por vez:

1. Rota `/atendimento/…` aberta → em atendimento; nenhuma consulta.
2. `/bff/api/v1/atendimento?profissionalId=…&statusAtendimentoId=3&statusAtendimentoId=7&skip=1&take=1`
   → `totalCount > 0` é atendimento aberto. É a mesma pergunta que o Meeds faz para calar o aviso dele.
3. `/bff/api/v1/atendimento?agendado=true&profissionalId=…&dataInicialAgendada=AAAA-MM-DDT00:00:00&dataFinalAgendada=AAAA-MM-DDT23:59:59&skip=1&take=100&statusAtendimentoId=1&statusAtendimentoId=2`
   → agenda pendente de hoje.
4. `/bff/api/v1/presencas/pacientes?atendimentoIds=…&atendimentoIds=…`
   → `{serverTime, presencas:[{atendimentoId, expiraEm}]}`. Online = `expiraEm` depois de `serverTime`.

O `profissionalId` vem da pergunta 2, que a própria tela faz sobre o médico logado; antes disso, nada
é consultado. Cada pedido desiste em 15 s. Desligar a função ou sair do
Meeds apaga esse id.
`horarioInicial` e `checkinAt` são horas locais sem fuso ("2026-12-22T10:30:00"): a hora é lida do
texto, sem `Date`.

## Visual e movimento

Usa `criarAviso` e os tokens `--ms-*`. Largura 300 px. Bolinha `#2b8a3e` (já existe nos ícones),
sempre com texto. Entrada do cartão: `ms-aviso-entra`, .18 s. Linha nova: a mesma. Linha que sai:
opacidade, .14 s. Cartão que some sozinho: .16 s; por clique, na hora. Nada em laço.
`prefers-reduced-motion` desliga tudo. No toque, botões de 44 px.

## Abordagens

- **A. Consultar a cada 30 s (escolhida).** Funciona em qualquer tela e não clica em nada. Custo:
  até 30 s de atraso.
- **B. Escutar o canal em tempo real** (`/user/queue/attend`). Instantâneo, mas exige um gancho
  novo no núcleo e as mensagens não foram observadas.
- **C. Ler a bolinha na tela.** Só funciona com Consultas aberta.

O módulo `sala-espera`, em standby, dá lugar a este: mesma pasta e mesmo id, conteúdo novo. A
detecção de check-in e o painel dele saem, porque o Meeds já faz isso.

## Antes de publicar

Validar numa sessão real, com alguém como paciente: a consulta de presença feita pelo Suite; quanto
tempo o "online" demora a apagar; o silêncio durante atendimento. A gravação de 22/12 só mostrou
`expiraEm: null` (offline); o formato "online" foi lido no código público do site.
Merge e tag dependem de autorização de Marcelo.
