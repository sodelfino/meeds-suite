# REMUME — Pará de Minas/MG

Fonte: arquivo **Medicamentos - Farmácia Básica.xlsx**, fornecido pelo usuário,
aba **Medicamentos Disponíveis**, com disponibilidade do componente básico
datada de **21/10/2026**. O município está identificado no brasão da planilha.
[Planilha de origem](https://docs.google.com/spreadsheets/d/1y-iO2MArJIGd7DpGe_blmUpkwchi7snqBbfrOLP0B5o/edit?gid=1924961163).

Segunda fonte: **TELEMEDICINA.pdf** — *Orientações para prescrição de
medicamentos na rede municipal de Pará de Minas* (Assistência Farmacêutica,
recebido em 03/11/2026). O Anexo I bate com a planilha, exceto a
**amoxicilina 50 mg/mL + clavulanato 12,5 mg/mL pó para suspensão**, que só
aparece no PDF e foi acrescentada (na fixture, com `fonte` e `linha: null`).
Do texto do PDF vieram os avisos ao prescritor: formulário do Anexo II
(amoxicilina + clavulanato suspensão), limite de 2 frascos de repelente por
gestação, “Uso durante a gestação” na receita da sertralina, termo do Anexo III
(etonogestrel) e relatório do Anexo IV na 1ª dispensação de insulinas e insumos
de diabetes. Endereços e horários das farmácias não entraram na consulta.

A transcrição de conferência está em
[tests/fixtures/remume-para-de-minas.json](../tests/fixtures/remume-para-de-minas.json),
com as linhas de origem, os textos e o SHA-256 do Excel recebido.

- Componente básico: 131 medicamentos e insumos — 130 da planilha (linhas
  15–123, 126–138 e 141–148) e 1 do PDF —, com local **Farmácia Central**,
  explicitamente indicado no cabeçalho.
- Componente estratégico: 67 linhas (202–268), correspondentes a 66 itens
  distintos. A doxiciclina 100 mg aparece em dois programas; foi cadastrada uma
  vez e mantém as duas orientações, identificadas por programa. O local fica
  `null`, pois a seção não especifica o local por medicamento.
- Total no extensor: **197 itens** (196 da planilha + 1 do PDF), no formato existente `{nome, local}` e,
  para clonazepam e diazepam, `receituario: "azul"`, seguindo a classificação
  federal já verificada pelo projeto. A anotação genérica de controle especial
  na fonte não basta para atribuir receita azul/amarela aos demais medicamentos.

Os avisos exibidos ao prescritor usam `_meta.avisosItens`, com o nome completo
como termo: público atendido, protocolo, controle especial, condições de uso
contínuo e exigências de CID, exames, notificação e formulários. Os programas
estratégicos mantêm suas orientações separadas. A observação "ANTIMICROBIANO (RDC 471/2021)" sozinha não vira aviso por item (02/12/2026): a validade de 10 dias já está no aviso geral; a amoxicilina + clavulanato em suspensão mostra só a exigência do formulário (Anexo II) e o botão que o abre. O aviso geral (`_meta.avisos`)
resume apenas a validade das receitas. Dados administrativos de dispensação,
documentos pessoais, transporte e explicações do CEAF permanecem na fonte de
conferência; não ocupam a consulta do médico. As regras são exclusivas de
Pará de Minas; as regras universais preexistentes continuam sendo aplicadas.

A seção de medicamentos em falta não contém itens. A fotografia de estoque
do dia 21/10/2026 não é tratada como disponibilidade em tempo real. Os itens
estratégicos são uma relação de programas e requisitos para solicitação, sem
afirmação de estoque. A seção CEAF descreve o processo e não enumera fármacos:
foi preservada como orientação, sem acrescentar medicamentos de outra fonte.

Os nomes foram preservados literalmente, inclusive descrições incompletas
(como as de sertralina), grafias como “Nitonavir” e associações cujas doses
não estão integralmente descritas. Não foram corrigidos princípios ativos,
formas, doses ou apresentações por dedução. A decomposição das exportações
segue as heurísticas existentes, mantendo a descrição original para revisão.

Terceira fonte: **Padronização de Medicamentos Disponíveis para Prescrição
Médica na UPA 24h** (PDF assinado pela RT da Farmácia e pela Direção da UPA,
datado de 17/11/2026, recebido em 10/12/2026). Das 165 linhas, 61 já estavam
na lista (59 da seção 2.1 e 2 da 2.2 — benzatina e lidocaína gel) e ganharam o
local da UPA (`Farmácia Central, UPA 24h`, ou `UPA 24h (uso interno)` para a
benzatina e a lidocaína gel). As 104 restantes entraram com `componente:
"UPA 24h"` e `upa` na fixture: 5 da seção 2.1 (local `UPA 24h`) e 99 da 2.2,
de uso hospitalar (local `UPA 24h (uso interno)`). Equivalências de
concentração aceitas no casamento: amoxicilina 250 mg/5 mL = 50 mg/mL,
amoxicilina + clavulanato 250/62,5 mg por 5 mL = 50/12,5 mg/mL, lidocaína 2% =
20 mg/g. Nomes no formato `denominação concentração - forma`, literais —
inclusive “Rocurônio 10mg0mL” e “Ipratrópio aerossol 0,20 mcg/jato”, que
parecem erro de digitação no PDF. Selo de receita pela regra federal já
usada: fentanila e morfina (amarela), diazepam e midazolam (azul). Total:
**301 itens**.

Validação: `node tests/remume-para-de-minas.test.js` confere a lista contra
a transcrição, as observações, os programas, os locais e a cópia offline.
Integra também `npm run verificar`, junto dos testes de busca e detecção do
município existentes. Regere os artefatos com `npm run sync-fallback` e
`npm run build`, como nas outras REMUMEs.
