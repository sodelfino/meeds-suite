# Testes

Há testes automatizados de dados e lógica em `npm run verificar` e uma
regressão de interface em Chromium em `npm run teste:exames-ui`. A página
estática com mock da API também permite conferir o comportamento manualmente,
sem tocar em produção.

## Teste de fumaça manual

```bash
npm run build
python3 -m http.server 8731
```

Abra <http://localhost:8731/tests/smoke.html>.

> Precisa ser por HTTP, não `file://` — o `fetch` do mock e as buscas remotas
> se comportam diferente em `file://`.

A página imita a tela do Meeds: cartão de paciente com os rótulos reais
("Nome da Mãe", "CPF", "Data de Nascimento", "Feminino", "47 anos e 2 meses"),
card de métrica "Aguardando" e um mock de `GET /api/v1/Atendimento`.

Para os testes que geram PDF, carregue jsPDF e pdf-lib pelo CDN antes — no uso
real quem faz isso é o `@require` do Tampermonkey.

## Resultado da última execução

**160 casos, 160 passaram, 0 falharam.** Executado em 31/08/2026 contra
`dist/meeds-suite.safari.user.js` v2.13.0 (corpo idêntico ao pacote do Tampermonkey).

### Núcleo, dock e login

| # | O que verifica | Resultado |
|---|---|---|
| 1 | Núcleo sobe | ✅ |
| 2 | Hook de rede instalado uma única vez | ✅ |
| 3 | **Instância única**: a segunda execução desiste | ✅ |
| 4 | Um único dock no DOM | ✅ |
| 5 | Dock empilha os 6 botões sozinho | ✅ |
| 6 | Engrenagem no pé da pilha | ✅ |
| 7 | Tudo some na tela de login | ✅ |
| 8 | Volta a aparecer depois do login | ✅ |

### Leitura de tela

| # | O que verifica | Resultado |
|---|---|---|
| 9 | Lê os 7 campos do cartão do paciente | ✅ |
| 10 | Variantes de rótulo: "Filiação" no lugar de "Nome da Mãe" | ✅ |
| 11 | **Recusa decidir** com dois contadores divergentes | ✅ |

### Cadastro de médicos *(novo)*

| # | O que verifica | Resultado |
|---|---|---|
| 12 | Começa vazio — os dados saíram do código | ✅ |
| 13 | Cadastro grava e sobrevive ao recarregar | ✅ |
| 14 | Backup e restauração (troca de computador) | ✅ |
| 15 | Backup rejeita arquivo inválido, com mensagem que explica | ✅ |

### Alarme de fila

| # | O que verifica | Resultado |
|---|---|---|
| 16 | Primeira leitura só define a base, não dispara | ✅ |
| 17 | Paciente novo dispara o alarme | ✅ |
| 18 | **Moldura noturna** aparece junto com o banner | ✅ |
| 19 | Silencia sozinho quando a fila esvazia | ✅ |
| 20 | Moldura some junto | ✅ |

### Assistente REMUME

| # | O que verifica | Resultado |
|---|---|---|
| 21 | Fallback embutido: 11 municípios sem internet | ✅ |
| 22 | "lozartna" → "Losartana potássica" | ✅ |
| 23 | "buscopan" → escopolamina | ✅ |

### Geradores de laudo

| # | O que verifica | Resultado |
|---|---|---|
| 24 | **Erro nomeia o campo que falta**, com o rótulo da tela | ✅ |
| 25 | **Médico auto-selecionado** quando há um só cadastrado | ✅ |
| 26 | Gera o PDF do CMD (`LAUDO_CMD_….pdf`) | ✅ |
| 27 | Caixa verde de sucesso no modal | ✅ |
| 32 | Gera o PDF de Sete Lagoas (`LME_….pdf`) | ✅ |
| 33 | Caixa verde de sucesso | ✅ |
| 35 | Estabelecimento/CNES vem de `dados/formularios.json` | ✅ |
| 36 | Gera e baixa o PDF da APAC (22 KB) | ✅ |
| 37 | Seção de assinatura aparece após gerar | ✅ |
| 38 | Fluxo gov.br abre o portal | ✅ |

> **Atenção ao escrever teste para a APAC:** ela gera o PDF e só baixa quando o
> médico escolhe "Assinar via gov.br" ou "Baixar sem assinar". Verificar o
> download logo após "Gerar PDF" dá falso negativo — foi o que aconteceu na
> primeira execução deste roteiro.

### Histórico *(novo)*

| # | O que verifica | Resultado |
|---|---|---|
| 28 | Registra o documento gerado (CMD) | ✅ |
| 29 | **Não grava nome completo**: só "J.C.S. · •••909" | ✅ |
| 30 | "Reabrir" repõe a parte clínica | ✅ |
| 31 | "Reabrir" **não** repõe os dados do paciente | ✅ |
| 34 | Histórico do LME | ✅ |
| 39 | Histórico da APAC, também sem nome completo | ✅ |

### Painel da engrenagem

| # | O que verifica | Resultado |
|---|---|---|
| 40 | Lista as 5 funções | ✅ |
| 41 | Link "Ajustes" aparece no alarme | ✅ |
| 42 | Crédito "Assistente Meeds — Por: Marcelo" | ✅ |
| 43 | Desligar tira o botão na hora, sem recarregar | ✅ |
| 44 | Religar traz de volta | ✅ |
| 45 | "Ajustes" abre a configuração do alarme | ✅ |

### Primeira instalação e scripts antigos *(novo)*

| # | O que verifica | Resultado |
|---|---|---|
| 46 | Boas-vindas na primeira execução, apontando o ⚙️ | ✅ |
| 47 | **Detecta script antigo ativo** e explica como desativar | ✅ |
| 48 | "Não avisar de novo" fica salvo | ✅ |

> O teste 47 simula o script antigo montando o botão **6 segundos** depois do
> carregamento, porque é assim no mundo real (eles rodam em `document-idle`).
> A checagem é repetida em 4s, 10s, 20s e 45s — uma checagem única perderia
> esse caso.


### Aviso de atualização *(novo)*

| # | O que verifica | Resultado |
|---|---|---|
| 57 | Primeira instalação mostra boas-vindas, **não** "atualizado" | ✅ |
| 58 | Primeira instalação já registra a versão atual | ✅ |
| 59 | Reabrir na mesma versão não mostra nada | ✅ |
| 60 | Atualização mostra o aviso, com as três categorias | ✅ |
| 61 | A versão é gravada ao **exibir**, não ao fechar (evita repetir em outra aba) | ✅ |
| 62 | Pulo de versões (2.2.0 → 2.5.0) mostra as 3 acumuladas | ✅ |
| 63 | Comparação numérica: 2.10.0 é maior que 2.9.0 | ✅ |
| 64 | ⚙️ → Sobre mostra crédito, versão e histórico completo | ✅ |

Para simular uma atualização sem publicar nada:

```js
localStorage.setItem("meeds-suite:ultima_versao_vista", "2.2.0");
location.reload();
```


### Busca do REMUME — marcas, acentos e fonética *(novo)*

| # | O que verifica | Resultado |
|---|---|---|
| 65 | Erro com acento: "dipironá" → Dipirona | ✅ 5 resultados |
| 66 | Erro fonético: "cimvastatina" → Sinvastatina | ✅ 4 resultados |
| 67 | Marca presente: "Tylenol" → Paracetamol do município | ✅ 3 resultados |
| 68 | Avisa de onde veio: *"Mostrando Paracetamol — princípio ativo de Tylenol."* | ✅ |
| 69 | Marca ausente: "Allegra" → *"Allegra (Fexofenadina) não consta na REMUME deste município."* | ✅ |
| 70 | Marca ausente **não** vira item selecionável | ✅ só a explicação |
| 71 | **Nenhum resultado vem de fora da REMUME do município** | ✅ 24 itens conferidos, 0 violações |
| 72 | Falsos positivos: "dipirona" não traz digoxina | ✅ |
| 73 | Falsos positivos: "losartana" não traz lorazepam | ✅ |
| 74 | Falsos positivos: "clonazepam" não traz clonidina | ✅ |
| 75 | Falsos positivos: "amoxicilina" não traz amitriptilina | ✅ |

> O teste **71** é o mais importante do arquivo. Ele pega cada resultado
> devolvido pela busca e confere, item por item, que o texto existe
> literalmente na REMUME do município selecionado. Foi rodado em Macaé e Sete
> Lagoas, com termos que exercitam todos os caminhos (marca, acento, fonética,
> marca ausente). **Nunca remova nem afrouxe este teste:** ele é a garantia
> mecânica da regra de ouro (ver ARQUITETURA.md, D22).

Como reproduzir a garantia do teste 71:

```js
// no console, com a consulta REMUME aberta
const host = document.getElementById("meeds-suite-dock-host").shadowRoot;
const norm = s => s.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/\s+/g," ").trim();
const lista = window.MEEDS_REMUMES_FALLBACK["Macaé"].map(x => norm(String(x).split("(Local de acesso:")[0]));
// digite algo na busca, depois:
Array.from(host.querySelectorAll("#rm-results li .rm-item-text"))
  .map(li => norm(li.textContent))
  .filter(n => !lista.includes(n));   // tem que devolver []
```


### Sala de Espera *(HISTÓRICO — virou "Paciente online" na v2.83.0; ver `tests/paciente-online.test.js`)*

> Os casos abaixo passaram quando o módulo foi escrito e continuam válidos como
> registro. Eles **não rodam** no teste de fumaça atual, porque o módulo saiu do
> pacote: `manifest.json` o move para `_modulosEmStandby`. Ao reativá-lo, rode
> esta seção de novo antes de publicar.

| # | O que verifica | Resultado |
|---|---|---|
| 76 | Primeira leitura fotografa o estado e **não** notifica | ✅ |
| 77 | Contador no botão mostra quantos aguardam | ✅ |
| 78 | Paciente novo gera aviso, com nome, hora e espera | ✅ |
| 79 | Mesmo paciente na leitura seguinte **não** notifica de novo | ✅ |
| 80 | Três chegando juntos viram **um** aviso: "3 pacientes na sala de espera" | ✅ |
| 81 | Quem sai da fila some do conjunto de vistos | ✅ |
| 82 | Quem volta a aguardar conta como chegada nova | ✅ |
| 83 | Painel lista todos, com o tempo de espera de cada um | ✅ |
| 84 | Não consulta a API na tela de login | ✅ 0 chamadas |
| 85 | Desligar o módulo interrompe a consulta periódica | ✅ 0 chamadas |
| 86 | Religar volta a funcionar | ✅ |

Auditoria de privacidade do módulo (feita por inspeção do código):

| Verificação | Resultado |
|---|---|
| Grava algo em disco? | ❌ nada — `localStorage`, `GM_setValue` e afins não aparecem |
| Envia dados para fora? | ❌ só um `fetch` same-origin para o próprio Meeds |
| Registra nome de paciente no console? | ❌ os dois `console.debug` usam texto fixo, sem PII |

O mock de agendados na página de teste (`window.__agendados`) reproduz a forma
real da resposta — `items`, `statusAtendimentoId`, `agendamento.checkinStatus`,
`gestaoHorario.horarioInicial`, `cliente.razaoSocialNome` — para os testes
exercitarem o mesmo caminho que roda em produção.


### Desempenho da busca de CID-10 *(novo)*

Medido com a base completa publicada (14.233 códigos), no mesmo computador,
antes e depois da otimização:

| O que | Antes | Depois |
|---|---|---|
| Montar o índice | 910 ms, **na carga da página** | 348 ms, fora do caminho crítico |
| Busca "enxaqueca" | 1424 ms | 6 ms |
| Busca "diabetes" | ~600 ms | 9 ms |
| Busca "dor lombar" | 1492 ms | 9 ms |
| Busca com erro de digitação | ~1000 ms | ~88 ms |
| Pior caso medido | 1500 ms | 127 ms |
| Linhas desenhadas de uma vez | todas | no máximo 50 |

| # | O que verifica | Resultado |
|---|---|---|
| 65 | O índice **não** é montado na carga da página | ✅ |
| 66 | Busca larga ("dor") não desenha milhares de linhas | ✅ 50 linhas |
| 67 | O contador diz quantos ficaram de fora | ✅ |
| 68 | Erro de digitação continua achando ("enxaqeca" → G43) | ✅ |
| 69 | REMUME sem regressão depois da otimização | ✅ 6 termos |

> Para repetir a medição, com o pacote carregado:
> ```js
> const B = window.MeedsSuiteBusca;
> const cids = (await (await fetch("/dados/cid10.json")).json()).cids;
> let t = performance.now();
> const idx = B.criarIndice(Object.keys(cids).map(c => ({codigo:c, descricao:cids[c]})),
>                           i => i.codigo + " " + i.descricao);
> console.log("índice", Math.round(performance.now()-t), "ms");
> t = performance.now(); B.buscar("enxaqueca", idx, {}); 
> console.log("busca", Math.round(performance.now()-t), "ms");
> ```

### CID-10 dentro do laudo *(novo)*

| # | O que verifica | Resultado |
|---|---|---|
| 70 | O campo de CID dos três laudos é conectado | ✅ |
| 71 | Digitar o nome da doença mostra sugestões (máx. 8) | ✅ |
| 72 | Digitar o código também funciona ("I10") | ✅ |
| 73 | Escolher preenche **código e descrição** nos campos certos | ✅ |
| 74 | Setas + Enter selecionam sem o mouse | ✅ |
| 75 | Desligar o módulo devolve o campo a texto livre | ✅ |
| 76 | Religar reconecta o campo | ✅ |

> O teste 75 existe porque o autocomplete envolve o campo num contêiner: se o
> `stop()` não desfizesse isso, desligar o módulo deixaria lixo no formulário
> de **outro** módulo.

### Boas-vindas uma vez só *(corrigido)*

| # | O que verifica | Resultado |
|---|---|---|
| 77 | Primeira visita mostra a apresentação | ✅ |
| 78 | A marca é gravada ao **exibir**, não ao fechar | ✅ |
| 79 | Dispensar clicando **fora** mantém gravado | ✅ |
| 80 | F5 não traz de volta | ✅ |
| 81 | Navegar entre telas (SPA) não traz de volta | ✅ |
| 82 | Guarda só `meeds_assistente_boas_vindas_v1=concluido` | ✅ |

> O teste 79 é a regressão que motivou a correção: fechar clicando fora era o
> único caminho que não gravava nada, e era o mais natural de todos.


### CID-10 dentro do campo do laudo *(reescrito na v2.9.0)*

A busca de CID **não tem mais tela própria**. Ela existe apenas no campo
CID-10 dos geradores. Os casos abaixo cobrem os critérios de aceite do escopo
contextual.

| # | O que verifica | Resultado |
|---|---|---|
| 87 | O dock **não** tem mais entrada de CID | ✅ 7 botões, nenhum de CID |
| 88 | Não existe overlay global de CID | ✅ `.cid-modal` não existe |
| 89 | Campo do APAC busca por código ("J06.9") | ✅ |
| 90 | Campo do APAC busca por código sem ponto ("J069") | ✅ casamento exato |
| 91 | Campo do APAC busca por texto ("enxaqueca") | ✅ G43 em primeiro |
| 92 | Campo de Sete Lagoas por código e por texto | ✅ I10 / M54.5 |
| 93 | Campo de CMD por código e por texto | ✅ I10 / M54.5 |
| 94 | Selecionar preenche **código e descrição** | ✅ nos três geradores |
| 95 | A lista fecha ao escolher e **não reabre** | ✅ |
| 96 | Teclado: ↑ ↓ movem, Enter escolhe, Esc fecha | ✅ |
| 97 | Um único autocomplete por campo (sem datalist) | ✅ `list=null` |
| 98 | Buscar **não** dispara chamada de rede | ✅ 0 chamadas |
| 99 | Módulo desativado devolve o campo ao original | ✅ sem wrap, sem lista, sem marca, sem estilo; placeholder restaurado |
| 100 | O índice **não** é reconstruído a cada tecla | ✅ 0 reconstruções em 3 teclas |

> O teste **99** confere resíduo por resíduo, porque desligar um módulo tem que
> devolver a tela ao estado anterior: `.cid-campo-wrap`, `.cid-sug`, a marca
> `__cidConectado`, o `<style>` do autocomplete e o `placeholder` original.

#### Todos os campos de CID (v2.10.0)

Os **cinco** campos de CID dos geradores usam o mesmo motor, o mesmo índice e o
mesmo debounce.

| Campo | Gerador | Campo do formulário oficial |
|---|---|---|
| `apac-cid1` | APAC | 37 — CID-10 principal |
| `apac-cid2` | APAC | 38 — CID-10 secundário |
| `apac-cid3` | APAC | 39 — associados |
| `lme-cid` | Sete Lagoas | Diagnóstico |
| `cmd-cid` | CMD | Diagnóstico |

| # | O que verifica | Resultado |
|---|---|---|
| 101 | Busca por texto nos três campos da APAC | ✅ G43 em todos |
| 102 | Código com e sem ponto em `apac-cid2` e `apac-cid3` | ✅ J06.9 em ambos |
| 103 | Seleção no principal preenche código **e** descrição | ✅ G43.0 |
| 104 | Seleção no secundário preenche **só ele** | ✅ M54.5 |
| 105 | Secundário **não** sobrescreve a descrição do principal | ✅ |
| 106 | Seleção nos associados não mexe nos outros dois | ✅ G43.0 / M54.5 / I10 |
| 107 | A lista fecha após a seleção, nos três | ✅ |
| 108 | Um autocomplete por campo: 5 listas no total | ✅ |
| 109 | Desativar não deixa resíduo em nenhum dos cinco | ✅ placeholder restaurado em cada um |
| 110 | Religar reconecta os cinco, sem wrap duplo | ✅ |
| 111 | Sem listener duplicado: 1 busca por digitação | ✅ |
| 112 | Índice não reconstruído a cada tecla | ✅ 0 reconstruções |
| 113 | Nenhuma chamada de rede | ✅ |
| 114 | Sem botão, janela ou datalist reintroduzidos | ✅ |
| 115 | LME e CMD: código sem ponto e seleção | ✅ M54.5 + descrição |
| 116 | Regressão: REMUME, Sala de Espera e os 7 módulos | ✅ 7/7 ativos |

> O teste **105** é o que justifica o desenho: só o CID **principal** alimenta a
> "Descrição do diagnóstico" (campo 36). Se o secundário também escrevesse ali,
> escolher um CID associado apagaria a descrição do principal — o médico
> perderia o que já tinha, sem perceber.


#### Desempenho (v2.9.0)

Medido no motor, sobre a base completa de **14.233 códigos**, sem UI:

| Operação | Tempo |
|---|---|
| Montagem do índice (uma vez, sob demanda) | 369 ms |
| Busca "diabetes" | 8 ms |
| Busca "enxaqueca" | 10 ms |
| Busca "J06.9" | 10 ms |
| Busca "dia" (prefixo curto) | 6 ms |
| Busca "dor lombar" | 3 ms |
| Busca sem resultado ("abc", "xyz") | 11–19 ms |

Equivalente ao medido na v2.8.0 — a mudança de escopo não custou desempenho.
O índice continua sendo montado **uma vez**, sob demanda, e o debounce de
180 ms segue no lugar.

Para repetir a medição:

```js
const B = window.MeedsSuiteBusca;
const cids = (await (await fetch("/dados/cid10.json")).json()).cids;
const t0 = performance.now();
const idx = B.criarIndice(
  Object.keys(cids).map(c => ({ codigo: c, descricao: cids[c] })),
  i => i.codigo + " " + i.codigo.replace(/[^A-Za-z0-9]/g, "") + " " + i.descricao
);
console.log("índice:", Math.round(performance.now() - t0), "ms");
["diabetes","enxaqueca","J06.9","dia"].forEach(t => {
  const a = performance.now();
  B.buscar(t, idx, { limite: 8 });
  console.log(t, Math.round(performance.now() - a), "ms");
});
```


### Painel em abas e feedback *(v2.11.0)*

| # | O que verifica | Resultado |
|---|---|---|
| 117 | Sala de Espera fora da distribuição (6 módulos, 6 botões) | ✅ |
| 118 | Painel tem 4 abas e abre em "Funções" | ✅ |
| 119 | Só um painel visível por vez | ✅ |
| 120 | O subtítulo do cabeçalho acompanha a aba | ✅ |
| 121 | Formulário de médico começa fechado; o botão abre | ✅ |
| 122 | Máscara de CPF segue ativa dentro da aba | ✅ |
| 123 | Salvar fecha o formulário e mostra confirmação | ✅ |
| 124 | Backup/restauração no rodapé discreto da aba | ✅ |
| 125 | Aba Unidades cadastra normalmente | ✅ |
| 126 | Aba Sobre: crédito, versão, "ver o que mudou" e feedback | ✅ |
| 127 | Feedback: 3 tipos de assunto | ✅ |
| 128 | Feedback avisa para não escrever dado de paciente | ✅ |
| 129 | Feedback mostra o que vai junto, antes de enviar | ✅ |
| 130 | Enviar vazio é recusado, com explicação | ✅ |
| 131 | `mailto:` com destino, assunto e corpo corretos | ✅ |
| 132 | Corpo leva versão, funções ligadas e navegador | ✅ |
| 133 | **A assinatura técnica não carrega dado de paciente** | ✅ |
| 134 | "Copiar" monta assunto + corpo | ✅ |
| 135 | Regressão: REMUME e CID inline intactos | ✅ |

> O teste **133** compara a assinatura técnica contra uma lista de termos que
> nunca podem aparecer (nomes usados no mock, CPF, a palavra "paciente"). É a
> garantia mecânica de que o feedback não vira um canal de vazamento — o risco
> real de qualquer botão que envie texto livre a partir de uma tela clínica.

O subtítulo do cabeçalho (teste **120**) existe por causa de um defeito
concreto da versão anterior: quem rolava até o formulário de cadastro via o
título ainda dizendo *"ative apenas as funções que você usa"*.


### Prévia do documento *(v2.12.0)*

| # | O que verifica | Resultado |
|---|---|---|
| 136 | Prévia reflete o digitado, depois do debounce | ✅ 1 render, 88 ms |
| 137 | **Prévia e PDF final são o mesmo documento** | ✅ 99,28% byte a byte |
| 138 | Nenhuma renderização com o painel fechado | ✅ 0 |
| 139 | 20 teclas geram muito menos de 20 renderizações | ✅ **1** |
| 140 | Fechar revoga o blob e remove o iframe | ✅ |
| 141 | Abrir/fechar 3× não duplica painel nem iframe | ✅ 3 painéis, 0 iframes órfãos |
| 142 | Alternar entre geradores não mistura dados | ✅ `LME_…` / `LAUDO_CMD_…` |
| 143 | Zero chamadas de rede no ciclo | ✅ |
| 144 | Nada do documento em `localStorage` | ✅ só a preferência do painel |
| 145 | Desativar não deixa resíduo | ✅ 0 painéis, 0 alças, CSS removido |
| 146 | Modal volta ao lugar original | ✅ filho direto do overlay |
| 147 | Religar reconecta os 3, sem duplicar | ✅ |
| 148 | Tela estreita não oferece o painel, formulário intacto | ✅ |
| 149 | Formulário vazio não gera erro | ✅ APAC desenha com procedimento em branco |
| 150 | Acentuação renderiza corretamente | ✅ "alteração de enzimas hepáticas" |
| 151 | Regressão: REMUME, CID nos 5 campos, dock | ✅ 7 módulos, 6 botões |

#### Teste 137 — a evidência que mais importa

Gerei o PDF pela prévia e pelo botão, com os mesmos dados, e comparei byte a
byte:

```
tamanho preview: 147.365 bytes
tamanho final:   147.365 bytes
primeiros 146.311 bytes: IDÊNTICOS  (99,28% do arquivo)
```

Os 1.054 bytes finais diferem. Para provar que a diferença é o carimbo de
tempo da biblioteca, e não a prévia, gerei **dois PDFs finais seguidos**:

```
final A vs final B: também diferem, no MESMO offset (146.312)
```

Ou seja: dois arquivos "oficiais" gerados com um segundo de diferença já não
são byte-idênticos entre si. A prévia não é mais diferente do final do que o
final é de si mesmo. Está previsto em `docs/VIABILIDADE-PREVIEW.md`.

#### Desempenho

Medido pela porta real (`produzirPdf`, a mesma do botão "Gerar"):

| Gerador | Medições limpas | Tamanho |
|---|---|---|
| APAC | 8 · 11 · 12 · 13 · 22 ms | 19 KB |
| Sete Lagoas | 23 · 28 · 29 · 33 · 41 · 53 ms | 117 KB |
| CMD | 50 · 52 · 54 · 68 · 80 · 88 · 100 ms | 141 KB |

**Todos abaixo dos ~400 ms.** Pior caso limpo: 100 ms (CMD).

> **Ressalva honesta sobre a medição.** O painel do navegador do ambiente de
> teste é escondido entre uma chamada e outra, e o Chrome estrangula timers e
> continuações assíncronas em aba de segundo plano. Em rajadas de gerações
> coladas, o CMD chegou a marcar ~3.000 ms — mas a instrumentação por fase
> mostrou que **as etapas síncronas ficaram em 3 a 8 ms em todas as
> iterações**; só os dois `await` (`PDFDocument.load` e `doc.save()`)
> incharam. É a assinatura de throttling, não de custo de CPU.
>
> Para medir com rigor, rode o trecho abaixo num Chrome comum, com a aba em
> primeiro plano:

```js
// com um gerador aberto e a prévia ligada
let fichas = [];
MeedsSuite.assinarEvento("preview:registrar-gerador", f => { fichas.push(f); return true; });
MeedsSuite.publicarEvento("preview:pronto", {});
setTimeout(async () => {
  for (const f of fichas) {
    const ms = [];
    for (let i = 0; i < 5; i++) {
      await new Promise(r => setTimeout(r, 800));   // mesmo intervalo do debounce
      const t = performance.now();
      await f.produzirPdf();
      ms.push(Math.round(performance.now() - t));
    }
    console.log(f.id, ms);
  }
}, 300);
```


### Safari / iPad *(v2.13.0)*

O teste de fumaça passou a carregar **a variante Safari**, de propósito: um
navegador comum não tem `GM_setValue` nem `unsafeWindow` — que é exatamente o
ambiente do app Userscripts com `@grant none`. Como o corpo dos dois arquivos é
idêntico byte a byte, a suíte inteira cobre os dois alvos.

| # | O que verifica | Resultado |
|---|---|---|
| 152 | Ambiente sem GM e sem `unsafeWindow` (igual ao Safari) | ✅ |
| 153 | Núcleo sobe sem GM: 7 módulos, 6 botões | ✅ |
| 154 | Hub de rede instalado no escopo da página | ✅ |
| 155 | **O hub enxerga o `fetch` da página** — o que o escopo isolado quebraria | ✅ evento recebido |
| 156 | Cadastro cai para `localStorage` e funciona | ✅ |
| 157 | Detecção de iOS: Mac sem toque → `false` | ✅ |
| 158 | Detecção de iOS: Mac **com** toque (iPadOS 13+) → `true` | ✅ |
| 159 | Corpo dos dois pacotes é idêntico | ✅ byte a byte |
| 160 | REMUME e CID intactos na variante Safari | ✅ |

O teste **155** é o que justifica a escolha de `@grant none`: com qualquer
`@grant`, o Userscripts move o script para o content script scope e esse evento
não chegaria — o alarme de fila, a captura do paciente na APAC e a detecção de
município do REMUME ficariam cegos.

> **O que ainda não foi verificado em aparelho real.** Não tenho iPad aqui.
> Falta confirmar no dispositivo: a instalação pelo app Userscripts, o download
> do PDF indo para Arquivos, e a suposição de que o Safari do iOS não renderiza
> PDF em `<iframe>` — é por causa dela que a prévia não é oferecida ali. Se a
> prévia funcionar no seu iPad, o comentário em `modules/preview-pdf/index.js`
> diz qual linha trocar.


### Faxina do repositório *(QA de limpeza)*

Executado em 01/09/2026 contra `dist/meeds-suite.user.js` v2.14.0.

**Método:** um cruzamento automático de cada arquivo versionado contra o
`manifest.json` e contra o texto de todos os outros arquivos, mais um detector
de funções definidas e nunca chamadas. Nada foi removido por impressão.

| # | O que verifica | Resultado |
|---|---|---|
| 83 | Nenhum arquivo versionado ficou sem referência | ✅ |
| 84 | Nenhuma função definida e nunca chamada | ✅ |
| 85 | `cimvastatina` → sinvastatina (capacidade que a fonética removida cobria) | ✅ |
| 86 | REMUME sem regressão (6 termos) | ✅ |
| 87 | CID no campo dos três laudos: sugestão e preenchimento | ✅ |
| 88 | Máscara de CPF | ✅ |
| 89 | Painel: abas, crédito, versão e histórico | ✅ |
| 90 | Ligar/desligar módulo ao vivo | ✅ |
| 91 | Alarme: base → disparo → auto-silêncio + moldura | ✅ |
| 92 | Boas-vindas aparece na 1ª visita e **não** na 2ª | ✅ |
| 93 | Sala de Espera: 31 testes de unidade | ✅ |

> **Dois testes meus deram falso negativo e vale registrar por quê**, porque a
> mesma armadilha volta:
> 1. o crédito do painel foi procurado por `.msm-credito`, mas a classe virou
>    `.msm-sobre-credito` quando o painel ganhou abas — o produto estava certo;
> 2. o teste das boas-vindas limpou o `localStorage` **depois** de a página já
>    ter decidido se mostrava o aviso. Para valer, é preciso limpar **e
>    recarregar**.

### Defeitos encontrados pela própria limpeza

O detector de código morto achou dois defeitos reais na Sala de Espera, que os
testes anteriores não pegavam:

| Defeito | Como aparecia |
|---|---|
| `confirmarDesaparecidos` definida e **nunca chamada** | a consulta de confirmação — peça central da detecção — não rodava |
| `confirmacaoEmAndamento` e `falhasSeguidas` **nunca declaradas** | `ReferenceError` no primeiro paciente que saísse do filtro |

Os dois passaram por `node --check` porque ele só valida sintaxe. O teste 7 foi
reescrito para exigir que a consulta de confirmação **aconteça** (antes ele só
verificava que "não quebra"), e ganhou dois vizinhos: 7b (quem já chegou não
gera consulta extra) e 10b (nenhuma URL sem `ProfissionalId`).

### Funções sempre ativas *(novo)*

Executado em 01/09/2026 contra `dist/meeds-suite.user.js` v2.18.0.
**31 verificações, 31 passaram.**

| # | O que verifica | Resultado |
|---|---|---|
| 94 | O painel não mostra chave para a busca de CID nem para a prévia | ✅ |
| 95 | As outras cinco funções seguem com chave | ✅ |
| 96 | A nota do rodapé nomeia as duas sempre ativas | ✅ |
| 97 | Quem tinha **desligado** antes: as duas voltam sozinhas | ✅ |
| 98 | `definirHabilitado` pelo console é ignorado para elas | ✅ |
| 99 | Ligar/desligar as demais continua valendo na hora | ✅ |
| 100 | Campo de CID conectado nos três laudos, com a função sempre ativa | ✅ |
| 101 | Prévia do documento montada ao abrir o laudo | ✅ |

> **Como resetar o estado para testar do zero.** O armazenamento deixou de ser
> só `localStorage`: as preferências vivem num banco durável (IndexedDB
> `meeds-suite`), para sobreviver a "limpar dados do site" no iPad. Um
> `localStorage.clear()` **não** reseta mais nada — e isso me custou três
> rodadas de falso negativo neste QA. O reset correto:
>
> ```js
> localStorage.clear(); sessionStorage.clear();
> // feche as outras abas do mesmo endereço: uma conexão aberta bloqueia o delete
> indexedDB.deleteDatabase("meeds-suite");
> ```
>
> Depois disso, recarregue a página **numa aba nova** — o painel de teste
> reaproveita o contexto JS ao renavegar para a mesma URL, então o núcleo não
> reinicializa e o estado antigo continua em memória.

### APAC para vários municípios *(v2.19.0)*

Executado em 03/09/2026 contra `dist/meeds-suite.user.js` v2.19.0.
**Navegador: 19 verificações. Sem navegador: 24 (`npm run teste-apac`).**

Migração de quem vinha da v2.18 — estado semeado no armazenamento **durável**
(pela API, não pelo `localStorage`; ver o box de reset acima):

| # | O que verifica | Resultado |
|---|---|---|
| 102 | A preferência migra de `apac-itauna` para `apac` | ✅ |
| 103 | A preferência dos outros módulos não é tocada | ✅ |
| 104 | O histórico de APACs migra e continua reabrível | ✅ |
| 105 | A chave antiga do histórico fica vazia | ✅ |
| 106 | O botão passa a se chamar só **APAC** | ✅ |

Município e estabelecimento — é aqui que mora o risco de emitir uma APAC com o
CNES de outra cidade:

| # | O que verifica | Resultado |
|---|---|---|
| 107 | O município é o primeiro campo e lista os três | ✅ |
| 108 | Com mais de um município, nada vem pré‑selecionado | ✅ |
| 109 | Itaúna traz a unidade semeada e o CNES 2105578 | ✅ |
| 110 | Betim e Sete Lagoas **não** herdam a unidade de Itaúna | ✅ |
| 111 | Trocar de município zera estabelecimento e CNES | ✅ |
| 112 | Voltar a Itaúna recupera a unidade | ✅ |
| 113 | Gerar sem município é barrado, com o campo nomeado | ✅ |
| 114 | Fluxo completo em Itaúna gera PDF (22 KB) com o CNES certo | ✅ |
| 115 | O documento entra no histórico sem o nome completo do paciente | ✅ |

> **Dois defeitos reais encontrados por este QA**, ambos corrigidos antes de
> publicar:
>
> 1. `semearEstabelecimentos()` não carimbava o município na ficha. A unidade
>    semeada ficava "sem município" e a regra de compatibilidade a mostrava em
>    **todas** as cidades — ou seja, o CNES de Itaúna aparecia na lista de Betim.
> 2. Quem vinha da v2.18 tinha a unidade salva sem município, com o mesmo
>    efeito. Passou a ser preenchida na subida **pelo CNES**, que é único e
>    consta em `dados/apac.json`.
>
> Nenhum dos dois aparece na tela: a lista simplesmente traz uma unidade a mais,
> plausível, e o médico escolheria sem desconfiar. Foram achados pelo teste sem
> navegador, não pelo roteiro manual — que é a razão de ele existir.

> **jsPDF no ambiente de teste.** A geração falha na página de fumaça com
> "o componente que monta o arquivo (jsPDF) não carregou": a página local não o
> traz. Carregue-o antes de testar a geração:
> ```js
> await new Promise((ok, falhou) => { const s = document.createElement("script");
>   s.src = "https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js";
>   s.onload = ok; s.onerror = falhou; document.head.appendChild(s); });
> ```

### Estabelecimentos de Betim e Sete Lagoas *(v2.19.1)*

Executado em 03/09/2026, **7 verificações no navegador + 6 sem navegador**,
todas passando. Betim entrou com uma unidade e Sete Lagoas com as três do laudo
de Sete Lagoas — o que fez aparecer um defeito que a versão anterior não podia
mostrar, porque até então todo município tinha no máximo uma unidade.

| # | O que verifica | Resultado |
|---|---|---|
| 116 | Sem município escolhido, nenhuma unidade é listada | ✅ |
| 117 | Betim (1 unidade) já vem selecionada — é seguro | ✅ |
| 118 | Sete Lagoas (3 unidades): **nenhuma** vem selecionada | ✅ |
| 119 | Escolher UBS Cidade de Deus preenche o CNES dela | ✅ |
| 120 | Trocar de município não carrega a escolha da cidade anterior | ✅ |
| 121 | Voltar a Sete Lagoas não restaura a escolha antiga | ✅ |
| 122 | APAC de Sete Lagoas sai com o CNES escolhido e nenhum outro | ✅ |

> **A armadilha do `Number("")`.** O `<select>` de estabelecimento guarda o
> **índice** como texto e o placeholder vale `""`. `Number("")` não é `NaN`:
> é **0**. Então "nenhum escolhido" era lido como "o primeiro da lista", em três
> lugares diferentes — inclusive no que monta o PDF. Com um município de uma
> unidade só isso passava despercebido (o primeiro era mesmo o certo); com as
> três de Sete Lagoas, a APAC saía com o CNES da Saúde Auditiva sem o médico ter
> tocado no campo.
>
> A leitura da escolha ficou num único ponto, `estabelecimentoDaVez()`, que exige
> um índice de dígitos. A regra está fixada em `tests/apac-municipio.test.js`
> para ninguém reintroduzir o `Number()` cru.

### Revisão funcional e enxugamento de textos *(v2.21.0)*

Executado em 03/09/2026 percorrendo a interface como o médico a usa, do
primeiro acesso em diante. **113 verificações sem navegador + 21 no navegador.**

| # | O que verifica | Resultado |
|---|---|---|
| 123 | Instalação nova: boas-vindas aparecem e citam o botão **⌄**, que é o real | ✅ |
| 124 | Os 7 módulos sobem depois do login e a pilha monta os 4 botões | ✅ |
| 125 | Desligar uma função tira o botão na hora; religar traz de volta | ✅ |
| 126 | As duas sempre ativas seguem sem chave, com a nota no rodapé | ✅ |
| 127 | "Ajustes" do alarme continua abrindo | ✅ |
| 128 | CID-10 sugere sozinho dentro do laudo e preenche ao clicar | ✅ |
| 129 | Prévia disponível no laudo | ✅ |
| 130 | REMUME: busca por erro de digitação, nome comercial e marca da UPA | ✅ |
| 131 | REMUME: o cabeçalho não contradiz mais o seletor de município | ✅ |
| 132 | Backup leva médicos **e** unidades; backup antigo continua importando | ✅ |
| 133 | Unidade restaurada chega no município certo, sem vazar para outro | ✅ |

**Três defeitos corrigidos, todos encontrados por usar a interface e não por
ler o código:**

1. As boas-vindas mandavam recolher os botões pelo **✕**, mas na v2.20.0 ele
   virou **⌄**. A primeira instrução que o médico recebe apontava para um botão
   que não existe mais.
2. Na Consulta REMUME, o cabeçalho dizia "município não identificado" enquanto o
   seletor logo abaixo mostrava a cidade escolhida — a tela se contradizia. O
   subtítulo agora só aparece quando o município vem do atendimento, que é a
   informação nova; quando não vem, o seletor já responde sozinho.
3. **O backup não salvava as unidades.** As semeadas voltam sozinhas na máquina
   nova, mas a que o médico cadastrou à mão — justamente a que não está na lista
   — só existia no navegador dele. O fluxo se chama "Trocando de computador?" e
   perdia exatamente o cadastro que deu trabalho.

**Texto removido**, sem perder informação: boas-vindas de ~950 para 309
caracteres (cinco parágrafos viraram dois); a aba Médicos dizia três vezes que o
cadastro é uma vez só; a aba Unidades repetia o próprio subtítulo; saíram as
justificativas de projeto ("porque melhoram o próprio formulário", "os dados não
ficam mais no código do programa" — história do repositório, não do médico); e a
lista de funções deixou de estampar cinco números de versão diferentes, que não
dizem nada ao médico e ainda conflitavam com a versão do pacote na aba Sobre.

### Escada de atenção do alarme *(v2.22.0)*

Executado em 04/09/2026. **136 verificações sem navegador** (23 novas em
`tests/atencao.test.js`) **+ 19 no navegador**, todas passando.

| # | O que verifica | Resultado |
|---|---|---|
| 134 | Aba visível **e** com foco = "aqui"; qualquer outra combinação = "fora" | ✅ |
| 135 | Notificação **só** dispara com o médico fora da aba | ✅ |
| 136 | A notificação usa `tag`: substitui a anterior em vez de empilhar | ✅ |
| 137 | Ela é silenciosa — o som é do módulo, com o volume que o médico escolheu | ✅ |
| 138 | Título ganha `(3)` e volta exatamente como estava | ✅ |
| 139 | O contador sobrevive à navegação da SPA e limpa o título **novo** | ✅ |
| 140 | Favicone vira contador e o do Meeds volta | ✅ |
| 141 | Silenciar mantém o distintivo (os pacientes continuam na fila) | ✅ |
| 142 | Fila vazia limpa título e favicone | ✅ |
| 143 | Desligar o módulo devolve a aba como estava | ✅ |
| 144 | Banner diz o motivo: "2 aguardando" | ✅ |
| 145 | Sem `Notification` nem Wake Lock (Safari/iPad), nada quebra | ✅ |
| 146 | Com notificação bloqueada, o painel **diz** que está bloqueada | ✅ |
| 147 | CSS respeita `prefers-reduced-motion`; nenhuma animação acima de 3 Hz | ✅ |
| 148 | APAC, LME e CMD seguem com campos e rótulos corretos | ✅ |

> **Um defeito de CSS que atravessava módulos.** As bolinhas de escolha do painel
> do alarme apareciam **acima** do texto, e a bolinha esticava até 344 px. A
> causa não estava no alarme: APAC, LME e CMD declaravam
> `input,select,textarea{width:100%}` e `label{display:block}` sem escopo, e
> todos os módulos dividem o mesmo shadow root. As regras foram escopadas ao
> container de cada módulo (ver D29). Aqui o efeito era cosmético — o mesmo
> vazamento numa regra de `display` esconderia um campo obrigatório de outro
> laudo sem ninguém notar.

> **Como testar a notificação de verdade.** A página de fumaça roda em
> `localhost` com a permissão negada por padrão, então o caminho da notificação
> é coberto pelo teste sem navegador (com `Notification` de mentira). Para ver na
> mão: libere a notificação no cadeado da barra de endereço, ligue a opção em
> ⚙️ › Alarme de fila, **clique em outra janela** e só então simule a chegada de
> um paciente. Com a aba em foco ela não dispara — de propósito.

### Três chaves a menos *(v2.23.0)*

Executado em 04/09/2026. **136 verificações sem navegador + 9 no navegador**,
todas passando.

| # | O que verifica | Resultado |
|---|---|---|
| 149 | A chave "Botões discretos" sumiu do painel, texto incluído | ✅ |
| 150 | Quem tinha desligado a translucidez: ela volta ligada | ✅ |
| 151 | E a preferência antiga é apagada do armazenamento durável | ✅ |
| 152 | O alarme não tem mais chaves de aviso nem de tela acesa | ✅ |
| 153 | No lugar delas, a tela mostra o **estado** do aviso | ✅ |
| 154 | Com a permissão bloqueada, a tela diz onde liberar | ✅ |
| 155 | O botão "Ativar avisos" só aparece com a permissão pendente | ✅ |
| 156 | "Ajustes" virou "⚙️ Configurar Alarme de Fila", com cara de botão | ✅ |
| 157 | E continua abrindo a configuração do módulo | ✅ |

> **Semear estado antigo tem ordem.** Duas verificações deram falso negativo
> porque eu gravei a preferência antiga **depois** de a página carregar — o
> núcleo já tinha rodado a migração. O estado pré-atualização precisa ir para o
> armazenamento **durável** (pela API, não pelo `localStorage`) e só então
> recarregar. Mesmo tropeço da migração da APAC; vale reler o box de reset acima
> antes de montar qualquer teste de atualização.

### Compatibilidade com o Edge *(v2.24.0)*

Revisão feita em 04/09/2026. **Não foi possível executar no Edge**: ele não está
instalado na máquina de desenvolvimento. O que segue é análise do código
mais os dois ajustes que ela produziu — a execução no Edge continua pendente e
precisa ser feita numa máquina que o tenha.

**Piso de versão.** Nada no pacote é exclusivo do Chrome. As APIs com requisito
maior estão todas protegidas por teste de existência: `canvas.roundRect` cai para
`rect`, `navigator.wakeLock` e `Notification` são checados antes de usar, e
`requestIdleCallback` só adianta trabalho quando existe. Quem define o piso é o
CSS: `gap` em flexbox (Chromium 84) e `inset` (Chromium 87). **Edge 87+**,
portanto — o Edge atual está na casa dos 130.

O `feedback.js` já identifica o Edge corretamente, testando `Edg/` **antes** de
`Chrome/` — a ordem importa, porque o user-agent do Edge contém as duas.

| # | O que verifica | Resultado |
|---|---|---|
| 158 | Nenhuma API sem proteção acima do piso declarado | ✅ |
| 159 | `roundRect` tem alternativa; `wakeLock`/`Notification` são checados | ✅ |
| 160 | Copiar tem alternativa quando não há Clipboard API | ✅ |
| 161 | Detecção de iOS não classifica Edge/Windows como iPad | ✅ |
| 162 | Aba congelada é detectada e informada (4 verificações novas) | ✅ |
| 163 | Afunilamento normal de aba de fundo não gera falso alarme | ✅ |

**Dois riscos que são de comportamento do Edge, não de API:**

1. **Guias em suspensão, ligado de fábrica.** Aba suspensa para os timers: o
   Meeds deixa de consultar a fila e **o alarme não toca** — sem erro, sem aviso.
   É o pior modo de falha possível para um alarme, porque é silencioso. Não dá
   para impedir pela página; passou a ser detectado (pulso de 30 s, tolerância de
   3×, que cobre o afunilamento normal sem falso positivo) e informado ao médico
   quando a aba acorda. **A instrução para o plantonista é acrescentar
   `meeds.com.br` em Configurações › Sistema e desempenho › "Nunca colocar estes
   sites em suspensão".**
2. **Solicitações de notificação silenciosas, ligado de fábrica.** O Edge engole o
   pedido de permissão e só pisca um sino na barra de endereço. O médico clicava
   em "Ativar avisos do sistema" e nada acontecia. A tela agora diz onde olhar.

### Modelos salvos *(v2.28.0 / 2.28.1)*

**182 verificações sem navegador** (33 novas em `tests/modelos.test.js`) **+ 21
no navegador**, todas passando.

| # | O que verifica | Resultado |
|---|---|---|
| 164 | Nenhum dado de paciente entra no modelo, por dois caminhos | ✅ |
| 165 | Campo de paciente incluído por engano na lista ainda assim é recusado | ✅ |
| 166 | Cada gerador tem os seus modelos; um não vê o do outro | ✅ |
| 167 | Mesmo nome corrige, não duplica — e preserva a ★ | ✅ |
| 168 | Só existe **um** modelo padrão por gerador | ✅ |
| 169 | O padrão entra sozinho ao abrir, e só com os campos clínicos vazios | ✅ |
| 170 | Nunca sobrescreve o que o médico já escreveu | ✅ |
| 171 | Persiste com Tampermonkey **e** sem (Safari/iPad, só IndexedDB) | ✅ |
| 172 | Sobrevive ao logout que limpa o `localStorage` | ✅ |
| 173 | Sem nenhum modelo, a lista de escolha não aparece — só o convite | ✅ |
| 174 | Salvar faz a lista aparecer, já com o modelo selecionado | ✅ |

> **"Vazio" não é "sem valor nenhum".** O modelo padrão não entrava, e a causa
> era a variante do eco nascer em "REPOUSO": o formulário nunca parecia vazio.
> Um `<select>` só conta como preenchido se o médico o tirou do valor inicial.

> **A verificação de persistência no navegador ficou inconclusiva, e a culpa foi
> do teste.** Depois de vários `indexedDB.deleteDatabase("meeds-suite")` com
> conexões abertas, o IndexedDB da origem travou — `indexedDB.open` deixou de
> responder e nada mais persistia, nem o histórico nem o cadastro. É exatamente a
> armadilha descrita no box de reset acima, e foi a segunda vez nesta série.
> A persistência foi então provada **sem navegador**, com o `core/storage.js` de
> verdade e os dois caminhos de campo (com e sem `GM_setValue`), que é
> reproduzível e não depende do estado da aba. Ao investigar "não persiste",
> **descarte primeiro o IndexedDB envenenado**: feche todas as abas da origem e
> abra uma janela nova.

### Revisão de rotas e perfis *(v2.32.1)*

Feita em 08/09/2026 a partir de duas gravações — uma do perfil **médico**, outra
do **operador** —, comparando as chamadas de rede reais de cada um. Os dois usam
telas e rotas diferentes:

| perfil | rota | consulta da fila |
|---|---|---|
| médico | `/emergency-care` | `StatusAtendimentoId=2` + `EspecialidadeId` + `take=5` |
| operador | `/administrator/monitoring/emergency-care` | `StatusAtendimentoId=2` + `Active=true` + `take=100` |
| operador | (mesma tela) | `StatusAtendimentoId=1&StatusAtendimentoId=2` + `take=5` |

**Um defeito encontrado.** Aquela última consulta pede **dois estados ao mesmo
tempo**. O teste antigo procurava `StatusAtendimentoId=2` em qualquer lugar da
URL e a aceitava — então pacientes em estado 1 entravam na contagem de
"aguardando" e podiam disparar o alarme. Agora o `2` precisa ser o **único**
estado pedido: uma lista que mistura estados não é a fila de espera.

**Duas confirmações**, que valem tanto quanto a correção:

- **`ProfissionalId` não aparece na fila de espera de nenhum dos dois perfis** —
  só nas listas de "meus atendimentos" (estados 3, 5, 6 e 7). A exclusão que
  existia estava certa. Era a hipótese mais provável de defeito e não era um.
- **A APAC continua recebendo o paciente no perfil médico**: `/api/v1/Atendimento/{uuid}`
  é chamada em `/emergency-care`, e é a captura de rede que alimenta o
  preenchimento. Vale notar que `location.href` **nunca** carrega o UUID nessa
  rota (é SPA), então `idAtualDaUrl()` devolve `null` para o médico — a segunda
  camada (varredura de URL) não vale para ele, e o botão "Atualizar paciente" cai
  na leitura de tela. Nenhum dos dois é falha: a captura de rede cobre.

| # | O que verifica | Resultado |
|---|---|---|
| 175 | A fila do **médico** é reconhecida (com `EspecialidadeId`) | ✅ |
| 176 | A fila do **operador** é reconhecida (com `take=100`) | ✅ |
| 177 | Lista que mistura estado 1 e 2 **não** é tratada como fila | ✅ |
| 178 | `ProfissionalId` continua excluindo "meus atendimentos" | ✅ |
| 179 | Estados 3, 5, 6 e 7 não são a fila | ✅ |
| 180 | `=2` não casa com `=12` nem `=20` | ✅ |

As URLs dos testes são as **reais**, copiadas das gravações — não inventadas.

### Manual de treinamento *(v2.33.0)*

`docs/manual/Assistente-Meeds-Manual.pdf` — 18 páginas, uma função por assunto,
com 11 telas reais do produto.

As imagens **não são capturadas à mão**. `tests/smoke.html` ganhou um roteiro de
cenas (`?cena=`), e `scripts/capturar-telas.sh` roda cada uma no Chrome sem
janela. `scripts/gerar-manual.sh` monta o PDF. Os dois devem rodar sempre que a
interface mudar: manual com print velho ensina o que o produto não faz mais, e o
médico confia no manual, não na tela.

Três coisas que a montagem exigiu e valem para quem for mexer:

- **A página de teste não pode aparecer no manual.** No modo cena o andaime
  (seções numeradas, botões de simulação, console) some e fica um fundo neutro.
  O fundo é neutro de propósito, não uma imitação da tela do Meeds — um print que
  finge ser o produto de outra pessoa ensina errado.
- **Congelar antes de fotografar.** O Chrome sem janela tira a foto quando o
  tempo virtual acaba, e a página tem timers que nunca param — o poll da fila, o
  relógio do distintivo. Sob tempo virtual eles disparam em rajada e comem o
  orçamento antes de a cena ficar pronta. A cena limpa todos os timers no fim.
- **Limite por cena.** Mesmo assim o Chrome às vezes não encerra sozinho (cena
  com animação contínua segura o compositor). O script mata o processo após 35 s
  — a imagem já foi escrita a essa altura.

### Extensibilidade

Verificado à parte: criei um sexto módulo a partir de `modules/_template`,
acrescentei uma linha ao `manifest.json` e rodei `npm run build`. Ele apareceu
na pilha, na posição declarada, com a janela funcionando — **sem uma linha
alterada** nos cinco módulos existentes nem no núcleo. Depois removi.

### Cabeçalho oficial da APAC *(v2.42.0)*

O cabeçalho passou a ser a imagem do formulário real do Ministério da Saúde
(`doc.addImage`) em vez de desenhado à mão — ver decisão D59. Como jsPDF só
existe via `@require` do Tampermonkey, gerar o PDF de verdade exige navegador;
não dá para testar em Node como o resto da suíte. Verificado manualmente pelo
fluxo real do produto (preencher → Gerar PDF → Baixar sem assinar), capturando
o `Blob` via `URL.createObjectURL` interceptado — sem digitar dado de paciente
real:

- as **3 cidades** (Itaúna, Betim, Sete Lagoas);
- **5 tipos de procedimento**, incluindo os dois com campo condicional —
  Doppler (libera o território vascular) e "Outro" (código SIGTAP manual);
- em nenhuma das 5 combinações houve erro de validação do módulo nem exceção
  de JavaScript (`window.onerror` / `console.error` monitorados durante toda
  a geração);
- o PDF do caso Doppler foi validado estruturalmente com `pdfinfo` e
  `pdftoppm` (abre, 1 página, A4, sem corrupção) e o campo do procedimento
  conferido visualmente — "DOPPLER AORTA ABDOMINAL", código correto.

O que **não** precisa mais de navegador para ser verificado a cada mudança:
`tests/apac-cabecalho.test.js` confere que o asset da imagem continua listado
no manifest, que o base64 decodifica para um PNG de verdade (assinatura de
arquivo, não string vazia ou corrompida), que a proporção é a de uma faixa de
cabeçalho (não uma página inteira nem um ícone), e que o módulo ainda chama
`doc.addImage` com uma reserva para o caso de o asset não carregar. Não prova
que o PDF final está correto — prova que a peça que sustenta essa correção não
foi apagada nem corrompida em silêncio.

## Verificações que rodam sem navegador

```bash
npm run verificar             # manifest, regras de arquitetura, fallback e as suites de teste
npm run teste-apac            # so a separacao de municipio da APAC
npm run teste-apac-cabecalho  # so o asset do cabecalho oficial (v2.42.0)
```

O build **reprova** (código de saída 1) se algum módulo — ou o próprio
`modules/_template` — tiver posição hardcoded em pixel ou hook próprio de
fetch/XHR. Verificado introduzindo as duas violações de propósito.

## O que ainda não é coberto

- Não há teste automatizado em CI. O roteiro acima é manual.
- O layout dos PDFs não é comparado pixel a pixel com o original, com uma
  exceção: o cabeçalho da APAC (v2.42.0) **é** a imagem do formulário oficial,
  então ali não há como divergir — o resto do corpo da APAC e os PDFs de LME/
  CMD seguem com a garantia de que as funções de geração foram extraídas
  **verbatim** e que os PDFs base são byte a byte idênticos aos dos
  repositórios de origem.
- O comportamento contra a API real do Meeds (formatos de payload que o mock não
  reproduz) só será exercido na validação em produção.
- A detecção dos scripts antigos depende de eles manterem os mesmos ids no DOM.
  Se algum dia mudarem, atualize a lista em `core/diagnostico.js`.


## Rolagem e orientações dos exames — v2.68.4

A regressão de Macaé é exercitada no navegador real, sem rede externa:

```bash
npm ci
npx playwright install chromium
npm run teste:exames-ui
```

O runner usa `CHROMIUM_PATH` quando informado, o Chromium de `/usr/bin/chromium`
se disponível, ou o navegador instalado pelo Playwright. Inicia e encerra seu
próprio servidor de teste em endereço local e porta temporária. O CI e a
publicação executam esse teste após instalar o navegador.

Cenários: desktop 1091×895, janela 800×600, celular 390×700 e área útil de
546×448 com escala 2, equivalente ao espaço disponível em zoom de 200%.
Verifica as 13 orientações de Macaé, expansão por teclado, espaço da lista,
rolagem sem deslocar a busca, acesso ao último dos 94 exames, paginação,
restrição específica junto à mamografia e recolhimento ao trocar município.
As listas e orientações clínicas não foram modificadas.
