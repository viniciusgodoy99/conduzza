# Spec Funcional: SaaS de Atendimento com IA para Clínicas
### Projeto Conduzza Clínicas, V1
Versão 1.1 (auditada e corrigida) | 14/08/2026 | Autor: Claude para Vinicius Godoy

---

## TESE

**O produto não é "um software de clínica". É uma recepcionista digital que trabalha 24 horas e devolve consulta perdida em dinheiro.** Agenda, cadastro e CRM existem só para dar insumo à IA e para provar o resultado no dashboard. Quem tentar competir com iClinic e Feegow em prontuário morre. Quem vende no-show recuperado sobrevive, porque **nenhum dos dois grupos que dominam o mercado (Afya, dona do iClinic e do Shosp, e Docplanner, dona da Doctoralia e da Feegow) tem agente autônomo falando com paciente hoje.** A janela existe, mas não está vazia: Clinicorp e Amplimed já têm agente próprio e são a concorrência direta real.

---

## GLOSSÁRIO

| Sigla | Significado |
|---|---|
| SaaS | Software as a Service, software vendido como assinatura |
| MVP | Minimum Viable Product, produto mínimo viável |
| PMS | Practice Management System, o software de gestão da clínica (iClinic, Feegow) |
| CRM | Customer Relationship Management, gestão de relacionamento com o lead |
| Lead | Contato interessado que ainda não virou paciente |
| No-show | Paciente que faltou à consulta sem avisar |
| Handoff | Transferência do atendimento da IA para o humano |
| Janela 24h | Período em que a Meta permite mensagem livre após o paciente responder |
| Template (HSM) | Mensagem pré-aprovada pela Meta, obrigatória para iniciar conversa |
| Cloud API | API oficial do WhatsApp, hospedada pela Meta |
| Opt-in | Consentimento registrado do paciente para receber mensagens |
| Quality rating | Nota de qualidade do número atribuída pela Meta. Nota baixa reduz o limite de envio |
| RIPD | Relatório de Impacto à Proteção de Dados Pessoais (LGPD) |
| MRR | Monthly Recurring Revenue, receita recorrente mensal |
| SLA | Service Level Agreement, prazo contratado de resposta |
| ICE | Impacto, Confiança, Facilidade (priorização) |
| Tenant | Cada clínica dentro do sistema, com dados isolados das demais |

**Como ler:** Seção 1 é a Ficha de Entrega. Seção 2 é o benchmark (fonte primária). Seção 3 é o alerta comercial que precisa ser lido antes de assinar qualquer coisa. Seção 4 são os módulos. Seção 5 é o modelo de dados. Seção 6 é o corte V1 contra V2. Seção 7 é infraestrutura e manutenção. Seção 8 é o cronograma. Seção 9 é a Matriz de Aceite. Seção 10 são as pendências.

**Régua de confiança usada neste documento:**

| Marcação | Significado |
|---|---|
| `[FONTE]` | Sustentado por benchmark com URL nos arquivos anexos |
| `[PREMISSA]` | Hipótese de trabalho minha, sem fonte externa. Precisa ser validada |
| `[PENDENTE]` | Dado necessário que ainda não foi levantado |

---

## 1. FICHA DE ENTREGA

**O QUÊ:** Especificação funcional do V1 de um SaaS vertical de atendimento com IA para clínicas médicas e de estética, com corte de escopo, modelo de dados, infraestrutura e cronograma. Documento irmão: `02_brief_telas_claude_design.md`, com **14 telas**, pronto para colar no Claude Design.

**POR QUÊ:** A reunião definiu a ideia em linguagem falada. Sem spec escrita, o design vira chute, o orçamento vira estimativa sem base e o desenvolvimento entrega outra coisa. A barreira de entrada dessa categoria é baixa (dito na própria reunião) e o tempo é o ativo mais escasso.

**DE ONDE:**
- Transcrição da reunião com a Conduzza.
- https://conduzza.com.br (agência de aceleração de clínicas médicas, método BPM, dor declarada "secretárias com baixa conversão").
- `benchmark_softwares_clinicas.md` (11 concorrentes, preços e APIs, URL por afirmação).
- `benchmark_agentes_ia_saude.md` (agentes de IA Brasil e exterior, no-show, regras Meta, LGPD, CFM).
- `benchmark_ux_telas.md` (anatomia de tela de Chatwoot, Pipedrive, Feegow, HubSpot, Material 3, WCAG).

**COMO:** Benchmark profundo primeiro, recorte funcional por dor, modelo de dados, brief de design com componentes por tela, auditoria adversarial do próprio documento.

**RISCOS (as 3 razões reais para dar errado):**
1. **Escopo infla e o produto vira PMS.** A reunião já cita agenda, CRM, cadastro completo, integração com dois sistemas, dashboard e IA. Isso é roadmap de 18 meses. Se tudo virar V1, nada sai.
2. **A economia não fecha em 15 clientes.** Ver Seção 3. O próprio cliente levantou isso e a conta confirma.
3. **Compliance e infraestrutura de mensageria matam o produto depois de pronto.** Dado de saúde é sensível na LGPD, o CFM proíbe triagem automatizada, e disparo sem opt-in derruba o quality rating do número da clínica. Se o guardrail não nascer com o produto, o primeiro incidente apaga a margem.

**RECOMENDAÇÃO:** Construir o V1 como recortado na Seção 6. Cobrar por clínica (não por profissional) na faixa de **R$ 597 a R$ 897**. Vender no-show recuperado, não lista de funcionalidades. Antes de escrever a primeira linha de código, fechar as decisões D1, D2 e D3 da Seção 3.

**IMPACTO (1 a 10): 9.**

---

## 2. O QUE O BENCHMARK PROVA

### 2.1 A lacuna existe, mas é menor do que parece

`[FONTE]` Os dois grandes grupos não têm agente autônomo de atendimento ao paciente. O iClinic Assist (Afya) e o Noa Notes (Docplanner) são IA de **documentação clínica**, sem interação com paciente. O Noa Booking, agendamento por IA da Doctoralia, está anunciado como "em breve". Prova econômica forte: a própria Feegow indica terceiros (Cloudia, Nina) para chatbot em vez de resolver nativamente.

**Mas a concorrência direta real existe e precisa ser dita:**

| Concorrente | O que já tem | Preço |
|---|---|---|
| **Clinicorp** | Três agentes de IA no WhatsApp, com handoff e execução de ações no sistema. Classificado no benchmark como nível alto de IA de atendimento | Não publica preço da IA. Plataforma a R$ 159,90 e R$ 369,90 por clínica, usuários ilimitados |
| **Amplimed** | Amélia Agendamento, com autonomia declarada | Não publica preço da IA |
| **Secretar.AI** | IA de atendimento pura, sem PMS | R$ 360 (solo), R$ 720 (5 usuários), R$ 1.080 (15 usuários) |
| **PevIA** | IA com agendamento nativo | R$ 297, R$ 497, R$ 897 |

**Consequência:** o discurso de venda não pode ser "somos os únicos". Tem que ser "somos os únicos que juntam agente de IA, agenda, CRM de leads e prova de origem de campanha no mesmo lugar, com SLA publicado". A diferenciação é o pacote e o atendimento, não o ineditismo.

**Risco a monitorar:** se o Docplanner embutir o Noa Booking nos planos de R$ 429 a R$ 679, agendamento por IA vira commodity dentro do PMS. Isso reforça a decisão de fazer rápido.

### 2.2 A integração com iClinic não existe do jeito que foi assumido na reunião

`[FONTE]` Na reunião foi dito que iClinic e Feegow são "os dois que a gente tem mais abertura". O benchmark contradiz:

| Sistema | API pública documentada? | Viabilidade | Observação |
|---|---|---|---|
| **Feegow** | Sim. REST em docs.feegow.com, token do próprio cliente, webhooks, 200+ funções | **Alta** | A Feegow declara que não presta apoio a integrações |
| **Ninsaúde Apolo** | Sim. OAuth2, webhooks, Postman público | **Alta** | |
| **Docplanner / Doctoralia** | Sim. OAuth2 com IP whitelisting, notificações push e pull | **Média** | Voltada a PMS parceiros, exige acordo |
| **Trinks** | Existe sob solicitação, token em 48h, com webhooks | **Média** | Nicho de estética e beleza |
| **Shosp** | Sim, com **acesso controlado**. Integração aparece como recurso do plano Excellence (R$ 229), sugerindo gating por plano. Webhooks não documentados | **Média** | |
| **iClinic** | **Não.** Sem API REST pública. Só Google Calendar e Apple Calendar (esta só leitura) | **Baixa** | Exige negociação bilateral com a Afya |
| Amplimed, Clinicorp, Belle, Avec | Não publicada | Nula sem acordo | |
| Simples Dental | Declara oficialmente que não tem API | Nula | |

Evidência corroborante: Cloudia (40+ integrações) e Clinia listam Feegow e Clinicorp e **não** listam iClinic.

**Consequência:** a ordem de integração do V2 é **Feegow primeiro, Ninsaúde e Shosp em seguida, iClinic como projeto comercial separado**. Isso precisa ser dito ao cliente antes de virar promessa de contrato.

### 2.3 O preço pretendido está certo e tem âncora

`[FONTE]` O cliente falou em R$ 600 a R$ 700. Âncoras: Secretar.AI a R$ 720 no plano de consultório e R$ 1.080 no de clínica; PevIA a R$ 897 no topo; Doctoralia a R$ 679 por mês **por profissional** sem agente autônomo.

**Recomendação: R$ 597 (Essencial) e R$ 897 (Completo), por clínica, usuários ilimitados.**

Cobrar por clínica é diferenciação contra o mercado médico generalista (iClinic, Feegow, Amplimed, Shosp e Doctoralia cobram por profissional e punem quem cresce). Não é inédito: Clinicorp, Simples Dental e Trinks já cobram por estabelecimento, e o Clinicorp tem a melhor reputação médica da amostra (8,3/10). Abaixo de R$ 400 o produto colide com PMS completo e perde o enquadramento de categoria nova.

`[FONTE]` Quatro sustentações do preço premium, cada uma atacando uma queixa documentada, todas de custo de produto próximo de zero:
1. **SLA publicado em horas.** Simples Dental responde em 14 horas e tem 100% de recompra. iClinic responde em 16 dias e 21 horas e tem 50%. Feegow em 21 dias e 9 horas com 25 reclamações sem resposta. SLA sozinho justifica preço.
2. **Preço público com cancelamento autoatendido.** "Dificuldade de cancelar" é a reclamação nº1 da Doctoralia (18% de 699 reclamações).
3. **Tudo incluso, sem módulo à parte.** "Cobrança indevida" lidera as reclamações de Simples Dental (35,29%), Trinks (15,72%) e iClinic (8,11%), puxada por empacotamento predatório (teleconsulta a R$ 35 à parte no iClinic, WhatsApp a R$ 229 à parte no Belle).
4. **ROI amarrado a no-show recuperado**, medido contra a linha de base da própria clínica.

### 2.4 Os números que justificam o preço na frente do cliente

`[FONTE]` Não existe estatística nacional consolidada de no-show em clínica privada brasileira. Isso, em si, é oportunidade de pesquisa proprietária. O que existe:

- **20,06%** de faltas em hospital-escola de Catanduva/SP em 2023 (9.193 faltas em 45.825 consultas).
- **13,1%** em consultas especializadas no RS. No mesmo estudo, exames têm taxa geral de **2,1%**, mas **colonoscopia chega a 41,3%**. Procedimento com preparo complexo tem no-show desproporcional e é o que mais ganha com régua reforçada.
- **31% das instituições brasileiras** têm absenteísmo acima de 11% (Doctoralia, Panorama 2025).
- **Cochrane** (Gurol-Urganci et al., 2013): comparecimento sobe de **67,8% sem lembrete para 78,6% com SMS**, RR 1,14 (IC 95%: 1,03 a 1,26). Lembrete por texto é estatisticamente equivalente a ligação (RR 0,99), com custo muito menor.
- **Hasvold e Wootton (2011)**, 29 estudos: lembrete automatizado reduz falta em 29% sobre a base, média ponderada de 34%.
- **66 minutos por dia de overhead telefônico por médico**, com 86% considerado recuperável. Atenção: esse dado é **por médico**, não por recepção. Não existe medida equivalente publicada para recepção brasileira. `[PENDENTE]`

**Memória de cálculo do ROI (usar SEMPRE o ticket real do prospect):**

```
Consultas por mês:                       440
Taxa de no-show:                          18%
Faltas por mês:            440 x 0,18  =  79,2 consultas
Redução com régua ativa:                  30%   [entre o piso de 29% e a média de 34% da literatura]
Consultas recuperadas:    79,2 x 0,30  =  23,76 consultas
Ticket médio da clínica:                  R$ 200
Receita recuperada:      23,76 x 200   =  R$ 4.752 / mês

Contra o plano Essencial (R$ 597):   4.752 / 597 = 7,96x de retorno
Contra o plano Completo  (R$ 897):   4.752 / 897 = 5,30x de retorno

Tempo de mensalidade coberto pela receita recuperada:
   Essencial: 597 / 4.752 = 0,126 mês (3,8 dias)
   Completo:  897 / 4.752 = 0,189 mês (5,7 dias)
```

Nota de exibição: 79,2 e 23,76 são frações porque a taxa é média mensal. Ao apresentar arredondado (79 faltas, 24 recuperadas), o produto muda para R$ 4.800. Usar sempre a mesma base na proposta, para não dar munição a um prospect com calculadora.

**Não confundir com payback de investimento.** Payback real exige o custo de desenvolvimento, que ainda não está fechado.

### 2.5 Restrições técnicas que MUDAM o desenho

`[FONTE]` **A Meta cobra por mensagem desde 01/07/2025**, não mais por conversa. Um fluxo de confirmação com três toques custa três mensagens utility. **Mas se o paciente responde, abre a janela de 24h e tudo depois fica gratuito.**

Consequência grande: **o primeiro template tem que ser desenhado para provocar resposta.** Taxa de resposta deixa de ser métrica de marketing e vira alavanca de margem bruta. Por isso o template de confirmação nasce com botões de resposta rápida (Confirmar, Remarcar, Cancelar), não com texto solto.

Click-to-WhatsApp dá **72h** de janela gratuita. Como a Conduzza roda Google Ads e a estética vive de tráfego pago, isso é vantagem estrutural a explorar.

Mensagens de marketing (reativação de inativo) são sempre cobradas. Logo, reativação precisa de cota própria e teto de gasto configurável.

**Verificação de negócio na Meta destrava 6.000 templates contra 250 sem verificação.** Com régua por procedimento mais réguas de follow-up por etapa, o teto de 250 estoura rápido. Verificação vira etapa obrigatória de onboarding, não item opcional.

**Opt-in é exigência da Meta e da LGPD ao mesmo tempo.** Sem consentimento registrado, o disparo em base importada derruba o quality rating do número, a Meta reduz o tier de envio e a régua para de funcionar para todo mundo naquela clínica.

**LGPD:** conversa de paciente é dado sensível (art. 5º, II). O art. 11, § 4º proíbe compartilhar dado de saúde entre controladores para vantagem econômica, o que exige **isolamento de dados por clínica na arquitetura**, não só na política de privacidade. LLM hospedado fora do Brasil configura transferência internacional (art. 33). RIPD é esperado pela ANPD por combinar dado sensível, larga escala e decisão automatizada. Consentimento para dado sensível precisa ser específico e destacado: "aceito os termos" não serve.

**CFM, o ponto mais subestimado da reunião:** teletriagem é ato médico privativo (Resolução CFM 2.314/2022). **O agente não pode triar sintoma.** A Resolução 2.336/2023, art. 11, XII veda prometer resultado, e como o texto é gerado por LLM isso exige **filtro na saída, não só instrução no prompt**. Antes e depois isolado é vedado (art. 14) e oferta casada também. Odontologia responde ao CFO (Resolução 196/2019) e exige análise separada. Boa notícia: informar preço é permitido (art. 9º), o que eleva conversão sem risco.

### 2.6 O que copiar dos líderes de fora

`[FONTE]`
- **Lista de espera com reoferta automática.** A Luma Health atribui a isso mais de 800 horas por ano recuperadas. No Brasil, Doctoralia VIP e Feegow já têm alguma forma de lista de espera, então não é inédito, mas ninguém junta com reoferta disparada por IA no WhatsApp.
- **Escrita de volta no sistema de gestão**, não só leitura. É o que separa "canal" de "funcionário".
- **Calculadora de ROI pública** com o ticket do próprio prospect (Arini).
- **Teto de gasto configurável com botão de pausa** (Zocdoc). Remove o medo de contratar.
- **Diagnóstico gratuito das conversas existentes** da clínica, mostrando leads mortos sem resposta (análogo ao Call Intelligence da Weave). Melhor argumento de venda que existe, e usa dado do próprio cliente.
- **Cota de mensagens embutida no plano** (Weave vende 1.500, 3.000 e 15.000). Resolve o repasse do custo variável da Meta sem susto.
- **Recuperação ativa de falta** (Hello Patient, Parakeet): o paciente que faltou recebe contato automático no mesmo dia.

Benchmark honesto de automação: Zocdoc Zo resolve **até 70%** das chamadas sem humano, Artera 65%, Notable 57%. Promessas brasileiras de "90% de automação" e "95% de conversão" estão fora do estado da arte. **Não fazer essas promessas.**

**Não copiar:** portal do paciente. A Klara vende a ausência dele como diferencial (84% de utilização contra portais tradicionais). O paciente já está no WhatsApp.

---

## 3. ALERTA COMERCIAL (verdade acima de agrado)

O cliente disse na reunião: *"a gente tem hoje aqui 15 clientes, se todo mundo fosse ter, e não vai ser isso, a gente teria uma fonte de renda baixa, que talvez não fizesse tanto sentido para o trabalho que isso vai dar."*

**Ele está certo, e a conta prova.**

```
Premissas [PREMISSA, todas a validar]:
  Custo mensal do time mínimo (1 dev pleno + infra + suporte):  R$ 15.000
  Custo variável por clínica (mensagens Meta + LLM):            [PENDENTE, ver P1]
  Taxa de adoção interna em 12 meses:                            60%

Receita:
  Cenário otimista (15 de 15 adotam):
     15 x R$ 597 = R$  8.955 / mês      déficit contra o time: R$  6.045
     15 x R$ 897 = R$ 13.455 / mês      déficit contra o time: R$  1.545

  Cenário realista (9 de 15 adotam):
      9 x R$ 597 = R$  5.373 / mês      déficit: R$ 9.627
      9 x R$ 897 = R$  8.073 / mês      déficit: R$ 6.927

Piso teórico de equilíbrio (SEM custo variável, portanto otimista):
  15.000 / 597 = 25,1  ->  26 clínicas
  15.000 / 897 = 16,7  ->  17 clínicas
```

**Conclusão inevitável: nem o cenário otimista de adoção interna paga o time.** São necessárias entre 17 e 26 clínicas só para empatar, e o número real é maior porque o custo variável ainda não entrou na conta.

**Isso não é um produto interno da Conduzza que por acaso pode ser vendido.** Ou nasce com plano de ir a mercado (aquisição própria, meta de clientes externos definida), ou é ferramenta interna de agência e o orçamento precisa ser tratado como despesa de operação, não como investimento em produto.

### As três decisões que precisam ser fechadas ANTES do design

**D1. Quem é dono do produto?** Software da Conduzza com desenvolvimento terceirizado, ou co-propriedade com divisão de receita? Muda precificação, contrato e quem carrega o risco. Ficou ambíguo na reunião.

**D2. O SEBRAE cobre o quê?** Foi dito que o projeto foi aprovado, com subsídio de 70% e os 30% restantes em 12 vezes. `[PENDENTE]` **Isso precisa ser confirmado documentalmente antes de virar premissa de caixa.** Programas de subsídio do SEBRAE têm regra de percentual, teto por projeto, escopo elegível e, na maioria dos casos, **credenciamento obrigatório do prestador**. Se o desenvolvedor não for credenciado, o subsídio não sai. Pedir o edital ou termo de aprovação.

**D3. Qual a meta de clientes externos no mês 12?** Sem esse número não existe decisão de arquitetura nem de investimento.

---

## 4. MÓDULOS E FUNCIONALIDADES

---

### MÓDULO 1. INBOX DE ATENDIMENTO
**ICE: I=10, C=9, F=6**

**Dor:** *"De noite e aí de manhã no outro dia, ela chega e tem que fazer confirmação de consulta e não consegue ter tempo para atender aquelas pessoas durante a manhã."*

1.1. Caixa única de conversas do WhatsApp da clínica, multi-atendente.
1.2. **Estado de posse com a IA como cidadã de primeira classe** (padrão Chatwoot): `IA atendendo`, `Aguardando humano`, `Em atendimento`, `Resolvida`.
1.3. **Botão Assumir (takeover)** no compositor. Para a IA imediatamente e trava até devolução explícita. A IA nunca volta sozinha.
1.4. Indicador ao vivo de "IA digitando".
1.5. Abas de posse: Minhas, Sem atendente, IA atendendo, Resolvidas, Todas.
1.6. Filtros: não lidas, escaladas, por etiqueta, por profissional mencionado, por origem, por período.
1.7. Etiquetas por conversa, com tela de gestão de etiquetas.
1.8. Painel de contexto com dados do contato, origem da campanha, tipo (lead ou paciente), histórico de agendamentos, próxima consulta, procedimentos de interesse.
1.9. Ações rápidas: agendar, adicionar à lista de espera, marcar como paciente, criar lembrete.

   > **"Criar lembrete" é uma atividade (escopo acrescentado em 02/10/2026):** no painel de contexto da conversa, a seção **Atividades** mostra as pendentes do contato e cria uma atividade nova ("O que fazer", detalhes, para quando no fuso da clínica com hora opcional, responsável), que guarda a conversa de onde saiu. É a mesma atividade do drawer do lead, da ficha do paciente e da página Atividades (Módulo 15). Quem cria e conclui segue a matriz de Leads e Pacientes: administrador, gestor e recepção; profissional e leitura só veem.

1.10. Notas internas (nunca visíveis ao paciente).
1.11. Respostas rápidas salvas.

   > **Mensagens padrão (escopo da spec construído em 02/10/2026):** na tela se chamam **"Mensagens padrão"** (para não confundir com os "Modelos de mensagem" da Meta). São da clínica, cadastradas por **administrador e gestor** em Configurações, **só texto** (decisão do dono em 02/10), com título, atalho (letras minúsculas, números e sublinhado, até 30), texto até 4096 caracteres com os campos `{{nome}}` e `{{clinica}}`, ativa ou desativada e uma ordem. No Atendimento, na resposta ao paciente (não na nota interna), quem pode responder digita **"/"** no começo de uma palavra e a lista abre filtrada pelo atalho e pelo título (no máximo 8 itens); o botão "Mensagens padrão" da barra abre a mesma lista. A escolhida entra no campo já com o nome do contato e o nome da clínica, **editável**, e **nunca é enviada sozinha**: passa pelo Enviar como qualquer mensagem humana (autorização para receber mensagens, custo e trilha de sempre). Contato sem nome: o nome sai do texto. Anexo fica para depois. O filtro de conformidade (2.8) ainda não existe; a regra "Nenhuma mensagem sai sem passar pelo filtro" (Regras, abaixo) contra a mensagem humana é ponto aberto para o dono, registrado no backlog (entrada de 02/10/2026).

   > **Mensagem agendada (pedido do dono em 06/10/2026; escopo novo, construída, publicação pendente):** é a **exceção**, decidida pelo dono, a "mensagem padrão nunca é enviada sozinha": a mensagem agendada é **texto escrito por uma pessoa** que sai sozinha na hora marcada. Quem está com a conversa escreve a mensagem e escolhe a data e a hora (até 1 ano à frente, no fuso da clínica); ela sai pelo número da conversa, em nome de quem assina (quem editou por último, senão quem agendou), com a autorização para receber mensagens e o número conferidos de novo na hora do envio. A lista das agendadas fica acima da caixa de escrever, com editar, excluir e enviar agora; se o paciente escrever antes, ela não se cancela sozinha. A mensagem padrão continua nunca saindo sozinha, e nada disso vale para a IA. Detalhe no backlog (entrada "Mensagem agendada na conversa"), no brief (Tela 1) e no modelo de dados (`docs/04`, seção 18). **Desde 10/12/2026 (pedido da clínica, aprovado pelo dono):** a agendada pode levar um arquivo (áudio gravado, foto, PDF ou vídeo), com o texto de legenda; o áudio sai sem texto (`docs/03`, seção 46).

1.12. Envio de mídia: imagem, áudio, documento.
1.13. **Indicador de janela de 24h com contador regressivo.** Fora da janela, o compositor bloqueia texto livre e exige template.
1.14. Histórico completo pesquisável.

   > **Mensagem enviada pelo celular aparece na conversa (pedido do dono em 05/10/2026):** o que a equipe manda direto pelo WhatsApp do número conectado (no celular, no WhatsApp Web ou em outro aparelho vinculado), sem passar pelo sistema, entra na conversa daquele número como mensagem enviada, com a linha **"Pelo WhatsApp"** e o ícone de celular no lugar do nome de quem enviou (o sistema não sabe quem digitou). Texto, foto, áudio, documento, figurinha e citação entram; reação e edição feitas no celular não (o texto fica o original). Vale só para **contato que já existe** na clínica: mensagem para um número que não está no sistema não cria contato, lead nem conversa (decisão padrão, aberta ao dono). Mensagem para outro número conectado da própria clínica, ou de outra clínica do Conduzza, também fica de fora (a do Conduzza fica com quem recebeu). A mensagem do celular **não custa nada** (custo zero, não cobrável), não mexe na autorização para receber mensagens e não pede nada ao uazapi além do que ele já entrega: o evento de mensagens que o webhook já assina traz o que sai do aparelho. Ela tira a conversa de "Aguardando você", como a resposta pelo Atendimento; a **resposta automática do app WhatsApp Business** (saudação, ausência), reconhecida por sair até 8 segundos depois da mensagem do paciente, aparece na conversa igual, mas não tira da espera nem conta como resposta da equipe nas métricas.
1.15. Transcrição automática de áudio recebido.

   > **A transcrição na conversa com o assistente (AG6b; D-56 mudada pelo dono em 28/10/2026, "Pode usar o whisper"; construída e revisada na branch local `agente-ag6b`, **não publicada**: a migration `20261030100000` ainda não foi ensaiada nem aplicada na produção e espera o ok do dono, depois da AG5 e da AG6a; Módulo 2, nota da AG6b):** o áudio do paciente passa a ser transcrito pelo nosso servidor, pela API de transcrição da OpenAI, **só** na conversa com o assistente, com a habilidade "Entender áudio" ligada e o telefone cadastrado na aba WhatsApp com o aviso novo (e só depois da prova paga, D-100), e a equipe vê embaixo do áudio "Transcrição do assistente: ...". A uazapi deixa de transcrever. Na conversa da equipe, o áudio continua sem transcrição, como hoje (a transcrição pela uazapi nunca foi ligada: nenhum dos 772 áudios de paciente dos últimos 30 dias tem transcrição, lidos em 30/10/2026). **Contradição apontada ao dono, sem mudar nada sozinho:** este item diz transcrição de todo áudio recebido; transcrever também para a equipe seria outra finalidade, outro custo e outra decisão (backlog, entrada "AG6b do agente de IA").
1.16. **Log de decisão da IA visível na conversa** (o que consultou, por que escalou, se houve bloqueio de conformidade).

**Regras:**
- Toda conversa nasce com a IA, salvo se a clínica desativar o agente por horário.
- Escalonamento obrigatório quando: paciente descreve sintoma, pede humano, demonstra insatisfação, IA falha 2 vezes, assunto envolve valor fora da tabela, ou paciente é menor de idade.
- Nenhuma mensagem sai sem passar pelo filtro de conformidade (2.8). **Exceção (corrigida em 27/10/2026 pela D-18 do dono, conforme a D-4, opção A):** a orientação de preparo que a clínica escreve no procedimento (3.3) sai na régua de confirmação (8.9) como a clínica escreveu, sem o filtro, e a dúvida clínica sobre ela passa para a equipe. **Exceção da AG7 (D-4, opção B; D-80, autorizada pelo dono em 03/11/2026; construída e revisada em 03/11/2026, na branch local `agente-ag7`, e não publicada: a migration `20261103100000` ainda não foi ensaiada nem aplicada na produção e espera o ok do dono, depois da AG5, da AG6a e da AG6b; até a publicação, vale a exceção da opção A, acima):** a orientação de preparo aprovada pelo responsável técnico da clínica sai sem o filtro, no atendimento do assistente e na régua de confirmação. No atendimento, ela sai como mensagem do sistema: o texto aprovado palavra por palavra, com o cabeçalho e o rodapé fixos, montado pelo banco a partir da versão aprovada e conferido por hash antes do envio; na régua, o `{{preparo}}` é o mesmo texto em vigor, sem cabeçalho nem rodapé, também conferido por hash. Remédio, dose e jejum são aceitos dentro desse texto, porque são o protocolo aprovado pelo responsável técnico, não escrita do assistente; promessa, oferta casada, antes e depois, preço e link continuam proibidos nele (recusados ao salvar e ao aprovar e conferidos de novo a cada envio). O assistente nunca escreve, lê nem resume o preparo; o filtro continua barrando qualquer preparo escrito por ele, e a dúvida sobre o preparo passa para a equipe. Texto sem aprovação do responsável técnico em vigor não sai: na régua, saem só o campo do preparo e a frase que apenas o apresenta (como "Siga o preparo:"), e o resto da mensagem sai como a clínica escreveu; a mensagem que só tinha o campo não sai e aparece em Confirmações como "Sem orientação de preparo aprovada"; no atendimento, o pedido passa para a equipe. A exceção da opção A (o texto da clínica sem aprovação, na régua) acaba com a AG7. A mensagem escrita por uma pessoa da equipe continua ponto aberto (backlog, "Filtro de conformidade e texto da clínica", entrada de 02/10/2026). **Decisões do dono de 05/11/2026 sobre essa exceção:** o texto com normalização de sintoma ou oferta de outro procedimento é recusado ao salvar, ao aprovar e a cada envio; sem o registro do RT conferido pela equipe Conduzza, a orientação não sai, em nenhuma clínica; e o texto com remédio ou dose só é aceito de RT de CRM ou de CRO (`docs/04`, 38.11).

**Nota (AG6a: a conversa urgente; construída e revisada de 28 a 31/10/2026, na branch local `agente-ag6`, com as correções finais só na `agente-ag6b`, **não publicada**: a migration `20261029120000` ainda não foi ensaiada nem aplicada na produção e espera o ok do dono, depois da AG5; Módulo 2, nota da AG6a).** O escalonamento obrigatório ganha um caso: quando a pessoa descreve algo que pode ser uma emergência (uma lista fixa de sinais, proposta ao responsável técnico, D-51), a IA passa a conversa para a equipe **marcada como Urgente**, antes de qualquer outra conta, com a frase de sempre. No Atendimento, a conversa urgente ganha o chip "Urgente", fica **no topo da lista** enquanto ninguém a pega (entre as urgentes, pela chegada), entra no filtro novo "Urgentes" (1.6), deixa o contador do menu do Atendimento em alerta e aparece, para quem vê a conversa, num aviso na tela: "Conversa urgente de {nome}." com "Abrir". A marca sai quando alguém assume, transfere ou resolve a conversa. Nada por e-mail nem pelo WhatsApp da equipe nesta etapa (D-53). **Contradição apontada ao dono, sem mudar nada sozinho:** a ordem da lista do Atendimento é a da última mensagem, uma regra só (brief, Tela 1), e a urgente aberta no topo é a exceção (D-53, pendente).

---

### MÓDULO 2. CÉREBRO DO AGENTE DE IA
**ICE: I=10, C=8, F=5**

**Dor:** *"Cada time vai ter seu agente, porque cada um tem coisas diferentes."*

2.1. **Persona:** nome do atendente virtual, tom de voz (formal, cordial, próximo), saudação, encerramento, uso de emoji.
2.2. **Base de conhecimento por clínica:** endereço, estacionamento, horário, formas de pagamento, política de cancelamento. Editor de perguntas e respostas mais upload de documento.

   > **Corrigida em 27/10/2026 (D-18, decisão do dono, conforme a D-4, opção A):** a versão anterior pedia também "orientações de preparo, o que levar". A orientação de preparo é orientação clínica, e o filtro (2.8) a barra na resposta da IA (o editor da base recusa "jejum" e cuidados antes do procedimento). Ela fica no procedimento (3.3, "orientação de preparo"), escrita pela clínica, sai pela régua de confirmação (8.9), e a dúvida clínica sobre ela passa para a equipe. O que levar de documento e de pedido (pedido médico, autorização prévia do convênio, carteirinha, documento com foto, exames anteriores e os outros itens da lista fechada) é requisito do procedimento, "O que o paciente precisa" (nota da AG1 no Módulo 3), que a IA informa do Cadastro. Na AG7 (D-4, opção B; D-80, autorizada pelo dono em 03/11/2026; não publicada), o texto de preparo aprovado pelo responsável técnico, enviado pelo sistema palavra por palavra e conferido por hash, no atendimento do assistente e na régua: a exceção, com as regras dela, está na regra do Módulo 1 ("Nenhuma mensagem sai sem passar pelo filtro de conformidade").
2.3. **A IA consome automaticamente o cadastro clínico** (Módulo 3). Cadastrou procedimento novo com preço, a IA já sabe responder. Base duplicada manualmente é o que faz esses produtos apodrecerem.
2.4. **Habilidades ligáveis por chave:** responder dúvida (sempre ligada), informar preço, informar convênios, consultar horário, agendar, remarcar, cancelar, confirmar presença, captar dados do lead, colocar na lista de espera.
2.5. **Horário de operação:** 24h, só fora do expediente, ou só se ninguém responder em X minutos. Por dia da semana.
2.6. **Regras por procedimento:** qual exige avaliação prévia, qual não pode ser agendado por IA, qual exige contato humano obrigatório.
2.7. **Simulador de teste** com cenários prontos e botão de publicar versão. Sem isso ninguém confia para ligar.
2.8. **Filtro de conformidade na saída (guardrail duro, não desligável):** bloqueia antes de enviar se contiver orientação clínica ou triagem de sintoma (CFM 2.314/2022), promessa ou garantia de resultado (CFM 2.336/2023, art. 11, XII), oferta casada, diagnóstico, indicação de medicamento ou dosagem. Ao bloquear, escala para humano e registra no log.
2.9. **Log de decisão** para depuração e auditoria LGPD.
2.10. **Aprendizado supervisionado leve:** o humano corrige a IA e transforma a correção em item da base de conhecimento com um clique.
2.11. **Versionamento com reversão.**

**Nota (decisão do dono em 06/10/2026): instruções do assistente só da equipe Conduzza.** Além dos campos acima, cada clínica tem as "Instruções do assistente": um texto livre de até 2.000 caracteres que **só a equipe Conduzza (super admin)** escreve e lê, junto com a "Prévia do prompt". A clínica (administrador, gestor e recepção) não vê nem edita esse texto: ela configura só pelos campos. O texto passa pelas regras do filtro de conformidade ao salvar e ao publicar e não substitui nenhuma trava: o filtro de saída (2.8) continua valendo sempre.

**Nota (decisões do dono em 13/10/2026, E3, fase controlada): a IA no WhatsApp só com os telefones da equipe.** Na teste123 e na Conduzza Teste, a IA passa a responder no WhatsApp **só** as conversas de telefones da equipe cadastrados na aba Agente de IA, pelos números ligados ao assistente (mais de um por clínica desde 19/10/2026); paciente nenhum entra na IA, inclusive o que escreve para esses números. Regras desta fase:
- **Só a equipe Conduzza liga** o atendimento pelo WhatsApp: o modo "Conversar com a equipe" e o número. Os telefones da equipe, desde 19/10/2026 (decisão do dono), também o administrador da clínica cadastra e liga; usar como telefone da equipe o telefone de um paciente (o "forçar") continua só da equipe Conduzza (na onda 2, também o administrador, para quem aceitou testar e com a confirmação registrada; nota da onda 2, abaixo). O administrador da clínica vê e desliga.
- **Telefone de paciente não pode ser telefone da equipe** (quem tem consulta, está cadastrado como paciente, veio de campanha ou anúncio, ou foi importado), nem número de WhatsApp de qualquer clínica do Conduzza. Só a equipe Conduzza força o telefone de paciente, e fica registrado.
- **O rascunho que o filtro de conformidade barrou (2.9) só a equipe Conduzza lê**, porque pode conter dado de saúde; cada leitura fica registrada e o texto é apagado em 90 dias.
- Conversa já aberta com a equipe **não** passa para a IA: só a conversa nova do telefone da equipe ou o **Devolver para a IA** (1.3), e a IA só lê o que veio depois de a conversa entrar nela.
- **Responder pelo celular conectado tira a conversa da IA** (a IA nunca volta sozinha, 1.3); a resposta automática do app WhatsApp Business não tira.
- Pedido de agenda (marcar, remarcar, cancelar) passa para a equipe até o E4. Ao passar, o contato recebe a frase fixa (aprovada pelo dono em 19/10/2026) e a conversa volta para "Aguardando você". Desde o E4 (nota abaixo), a IA marca consulta com as regras das decisões do dono de 20/10/2026; remarcar, cancelar, lista de espera e encaixe continuam passando para a equipe.
- As respostas automáticas do app WhatsApp Business continuam ligadas nos números ligados ao assistente, porque a IA ainda não atende paciente.

**Nota (decisões do dono em 20/10/2026, E4, fase controlada): a IA marca consulta pelo WhatsApp.** Pedido do dono depois do primeiro teste no WhatsApp ("O intuito do agente é marcar reunião e ele delegou para um atendente e não marcou"). Continua só na teste123 e na Conduzza Teste e só com os telefones da equipe: todas as regras do E3, acima, seguem valendo. **Estado:** construída e revisada em 20/10/2026; a migration `20261020130000` foi aplicada na produção e o código publicado no mesmo dia (`0e66cb2`). Só vale na clínica que preencher os limites, ligar "Agendar consulta" e publicar uma versão nova; em 20/10/2026, às 18h27, nenhuma das duas tinha ligado (backlog, Fase 3, entrada "E4"). Regras:
- **Duas habilidades novas na Tela 6, desligadas por padrão (2.4):** "Agendar consulta" (oferece horários livres da Agenda, reserva por 10 minutos e marca) e "Confirmar presença" (registra a confirmação quando o paciente diz que vai à consulta já marcada; só quando há **uma** consulta futura dele aguardando confirmação que não esteja pendente da aprovação da equipe; nenhuma ou mais de uma, passa para a equipe).
- **Antecedência mínima e horizonte são da clínica (D13):** na aba "Regras e limites" da Tela 6, "Antecedência mínima para marcar (horas)", de 0 a 720, e "Até quantos dias à frente", de 1 a 365. Os dois nascem vazios e ninguém inventa valor: sem os dois preenchidos, "Agendar consulta" não liga (a tela, o motor e o banco recusam).
- **A consulta da IA nasce pendente (D12):** entra no painel "Pendente de você" da Agenda como **"Marcada pela IA"**, e a equipe aprova ou recusa. A régua de confirmação só começa depois que a equipe aprova. Recusar cancela a consulta sem oferecer a vaga à lista de espera e **devolve a conversa para a equipe** ("Aguardando você"), com o evento "A equipe recusou a consulta marcada pela IA. Avise o paciente.".
- **O fluxo:** a IA descobre o procedimento; pergunta a preferência de profissional quando há mais de um; pergunta se é pelo convênio ou no particular; oferece **até 3 horários livres**, lidos da Agenda de verdade (jornada, bloqueios, consultas, reservas e recurso), entre a antecedência e o horizonte (com a AG3, até 4 espalhados pelos próximos períodos e dias, cada um com a unidade: D-19, decidida pelo dono em 27/10/2026; nota da AG3, abaixo); a pessoa escolhe; a IA **reserva** o horário por 10 minutos e pergunta se ela confirma, repetindo dia, hora, profissional e procedimento; só **marca** quando a pessoa confirma numa mensagem nova, depois dessa pergunta; e diz que a consulta ficou marcada, pendente da aprovação da equipe, e que a confirmação chega por aqui. A IA nunca inventa horário nem diz que a consulta está garantida.
- **Convênio que o profissional não atende (D14):** a IA diz que o profissional não atende aquele procedimento por esse convênio e pergunta se a pessoa quer fazer no particular (com o valor particular do Cadastro, quando "Informar preço e convênio" está ligada). Se quiser, segue marcando no particular; se não quiser, ou se a resposta não for clara, passa para a equipe. Ao passar, o paciente recebe só a frase fixa (3.2), por isso a pergunta vem antes, numa resposta normal da IA. Quando o profissional atende o convênio, mas por uma combinação que só a equipe marca (sem "IA pode agendar"), a IA passa para a equipe e nunca diz que ele não atende.
- **Continuam com a equipe:** remarcar, cancelar, lista de espera e encaixe (o pedido passa com a frase fixa).
- **Telefone forçado (ponto da revisão, decidido pelo dono em 20/10/2026):** a consulta que a IA marca faz o contato virar paciente, e a trava do E3 ("telefone de paciente não pode ser telefone da equipe", decisão D-B de 13/10/2026, que barra inclusive quando o sinal aparece depois) tira esse telefone da IA quando ele não foi forçado pela equipe Conduzza: a resposta depois de marcar não sai e o telefone deixa de acionar o assistente. Decisão (backlog, entrada "E4", decisão 6): nesta fase, "Agendar consulta" e "Confirmar presença" só com telefone da equipe forçado pela equipe Conduzza (a Tela 6 avisa); a migration em que a consulta pendente da IA só converte o lead e avança o funil quando a equipe aprova é pré-requisito antes de pacientes reais.

**Nota (decisões do dono em 20 e 21/10/2026, onda 2): público, horário, fora do assunto e produção.** Pedido do dono depois da segunda reunião com o Victor (itens 3 a 11 do plano de 20/10/2026). **Estado:** construída, revisada e corrigida em 21/10/2026; as três migrations (`20261022100000`, `20261022110000` e `20261022120000`) foram **aplicadas em 22/10/2026**, com o ok do dono, e o código publicado depois delas (`docs/04`, 23.7): as regras abaixo valem desde então. O dono aprovou como estão os textos fixos que vão ao paciente (backlog, entrada "Onda 2"). Nenhuma clínica está em produção: a teste123 e a Conduzza Teste continuam em Teste. Regras:
- **Quem o assistente atende (2.4, P4a e P4b):** na Tela 6, Regras e limites, "Quem o assistente atende": **Só leads**, **Só pacientes** ou **Leads e pacientes**. É da configuração do agente: salvo no rascunho, vale ao publicar e entra nas Versões. Vale na **entrada** da conversa na IA (conversa nova, Devolver e a volta no fim do expediente): o lead que vira paciente no meio da conversa continua com o assistente. No teste vale também para os telefones da equipe (a aba diz por que o telefone não aciona); sem escolha, no teste o assistente atende os telefones da equipe, sejam leads ou pacientes, e a produção não liga. O assistente sabe se o contato é lead ou paciente e usa isso só no jeito de atender, nunca diz à pessoa o que o cadastro mostra, e as regras valem igual para os dois.
- **Horário de operação (2.5, P7a):** em "Só fora do expediente", a conversa nova que chega no expediente nasce com a equipe (o fio diz que agora é o horário da equipe e que o assistente assume se ninguém responder), e a que estava com o assistente passa para a equipe. Quando o horário do assistente começa, a conversa que ficou com a equipe só por causa do horário volta para ele, se ninguém da equipe a tocou (sem resposta da equipe, sem responsável, ainda aguardando, em até 24 horas), e ele responde o que a pessoa mandou no expediente. É um terceiro caminho de entrada na IA, ao lado da conversa nova e do Devolver. "Se a equipe não responder" continua sem atender no WhatsApp (P7b: fora desta onda).
- **Fora do assunto (P5a a P5c):** a pergunta que não é sobre a clínica nem sobre saúde, ou que pergunta da tecnologia, da empresa ou do modelo por trás do atendimento, recebe uma frase fixa do dono ("Desculpe, por aqui eu só consigo ajudar com assuntos da clínica. Posso ajudar com alguma coisa sobre a clínica?"), que passa pelo filtro de conformidade como qualquer resposta (2.8). A segunda pergunta fora do assunto na mesma conversa passa para a equipe com o motivo novo ("a pessoa insistiu num assunto fora da clínica"). "Você é um robô?" recebe o texto fixo de assistente virtual (PROPOSTA); pedir uma pessoa continua passando para a equipe. Dúvida da clínica que a base não responde continua passando para a equipe.
- **Aviso de assistente virtual (P11a):** o sistema cola um texto fixo do dono (PROPOSTA, o mesmo do "você é um robô?") antes da primeira resposta da IA em cada conversa, e ele passa pelo filtro junto com a resposta.
- **Profissionais e especialidades (3.1, P6a):** o assistente conhece todos os profissionais ativos, com as especialidades do Cadastro; quem não é marcado pela IA aparece como "marcação só com a equipe" (o pedido de marcar com ele passa para a equipe). Ele nunca diz que um profissional faz o que não está no cadastro dele.
- **Texto padrão (P6b):** o texto fixo do agente foi revisto (fora do assunto, profissionais, tipo do contato e jeito de escrever) e há padrões propostos para clínica nova (nome, saudação e encerramento); tudo PROPOSTA, e os padrões novos ainda não estão ligados.
- **Telefone de paciente como teste (P3):** o administrador da clínica pode usar como telefone de teste o de um paciente que aceitou testar, com a confirmação de que a pessoa sabe que conversa com um assistente virtual de teste e que o que escreve vai para a OpenAI, nos EUA, registrada no nome dele. O dono registra que quem aceitou testar não conta como "paciente na IA" para a rodada paga obrigatória (D34).
- **Excluir telefone:** o telefone da equipe pode ser excluído da lista (antes, só desligado); a conversa dele volta para a equipe.
- **Conversão só na aprovação (P10a e P10b):** a consulta pendente (a que a IA marca) só converte o lead em paciente e só avança o funil quando a equipe aprova; recusar ou cancelar não converte, nem a pendente cancelada aprovada depois. Leads, Resultados, a conversão da Meta e a automação "entrou na etapa" passam a contar na aprovação. A consulta pendente só aprova, recusa ou cancela: confirmar, chegar, atender, compareceu e falta esperam a aprovação. Com isso, "Agendar consulta" funciona também com telefone da equipe não forçado até a aprovação (o contato só vira paciente quando a equipe aprova; depois disso, um telefone não forçado deixa de acionar o assistente, pela regra de 13/10/2026); "Confirmar presença" continua só com telefone forçado.
- **Tudo do agente na Tela 6 (P8):** o modo, os números e os telefones da equipe saem de Configurações e vão para a aba WhatsApp da Tela 6, que vale na hora, sem publicar; o interruptor geral vai para o Painel geral (equipe Conduzza); o teto aparece na aba só para leitura.
- **Produção (P11a a P11e):** o agente da clínica ganha o estado **Produção**: o assistente atende **todos os contatos do público escolhido** que escrevem para os números ligados, sem a lista de telefones da equipe. Só a equipe Conduzza liga, no Painel geral, a partir de Teste, com motivo e um checklist cumprido: o que o banco confere (versão publicada, público escolhido, horário que funciona no WhatsApp, número conectado, conta ativa, conversão na aprovação) e o que a equipe Conduzza registra com a evidência (a rodada paga do CFM, com a versão do filtro e do modelo; o contrato com a OpenAI; o aviso de assistente virtual aprovado; o termo de cada clínica; a transcrição de áudio pela nossa chave). Revogar um requisito devolve as clínicas a Teste na hora. A clínica pausa e retoma o assistente sozinha. A conversa aberta com a equipe continua nunca entrando na IA (D7); para começar a produção, a clínica resolve as antigas pela ação "Resolver conversas paradas" do Atendimento (só administrador e gestor, com o N de dias escolhido na hora entre 7, 15, 30 e 60). Até a produção ser ligada numa clínica, paciente nenhum entra na IA.

**Nota (pedido do dono em 26/10/2026: o agente faz todo o atendimento e o agendamento; AG1 e AG2, construídas, revisadas e corrigidas na branch local `agente-completo`; aplicadas e publicadas em 27/10/2026, com o ok do dono: as migrations `20261027100000` e `20261027110000` e depois o código, no merge `dc108fb`. As regras abaixo valem desde então, nas duas clínicas da fase controlada e com os telefones da equipe).** O pedido: "eu precisava que ele realmente fizesse todo o agendamento com o paciente, então ele precisaria ver quais horários disponíveis para aquele médico, qual o plano, se tem valor, o local da clínica, os procedimentos que a clínica realiza, as exceções, o que aquele procedimento precisa do cliente". O plano tem nove etapas (AG0 a AG8) e 23 decisões do dono, tomadas em 27/10/2026, todas como recomendado menos a D-14 (backlog, entrada "Agente de IA que faz todo o atendimento e agendamento"; nota das decisões, abaixo). Regras das duas primeiras:
- **A IA informa do Cadastro (2.3), sempre consultando na hora, nunca de cabeça:** de cada unidade, o endereço, o horário de funcionamento, o ponto de referência, o estacionamento, a acessibilidade e a observação ao paciente (nunca o CEP, o telefone nem o link do mapa); o que o paciente precisa levar ou fazer para um procedimento, numa lista fechada (pedido médico, autorização prévia do convênio, carteirinha, documento com foto, exames anteriores, acompanhante, chegar antes, idade mínima, avaliação antes ou outro), para todos ou por convênio; e quem atende (especialidade, procedimento, convênio, unidade e idade atendida), nunca com preço e nunca escolhido a partir de sintoma. Sem o dado no Cadastro, usa a base de conhecimento (2.2) ou passa para a equipe; nunca diz que a clínica não tem endereço, que o procedimento não exige nada ou que a clínica não tem o profissional.
- **Todos os procedimentos ativos (2.4 e 2.6):** a IA conhece também os que não marca ("marcação só com a equipe"). Informa o preço deles pelas mesmas regras quando "A IA pode informar o preço e o que o procedimento exige" está ligada no procedimento (D-3, decidida pelo dono em 27/10/2026; o padrão é ligada) e, se a pessoa quiser marcar, passa para a equipe. Do procedimento, informa também a duração, se exige avaliação antes, o que o paciente precisa e onde ele é feito.
- **Preparo nunca (2.2 e 2.8; D-4, opção A, decidida pelo dono em 27/10/2026):** jejum, preparo do corpo e cuidados antes ou depois continuam orientação clínica e passam para a equipe, salvo o texto aprovado pelo responsável técnico, enviado pelo sistema (AG7, D-80; não publicada; a exceção na regra do Módulo 1): o assistente só escolhe o procedimento e nunca escreve, lê nem resume o preparo. As perguntas administrativas (pedido médico, encaminhamento ou guia, autorização do convênio, o que levar, com quanto tempo chegar, acompanhante, onde fica e estacionamento) são da recepção.
- **Médico sem agenda não é agenda cheia:** quando nenhum profissional do pedido tem jornada cadastrada, a IA não diz que não há horário; passa para a equipe.
- **Fatos do turno no filtro (2.8):** além do preço, que já só valia vindo da ferramenta, a resposta só pode afirmar data e hora, endereço, convênio (cobre, aceita, atende ou não atende) e ação de agenda (marcou, reservou, confirmou, cancelou, remarcou ou colocou na lista de espera) com o fato do mesmo turno: a ferramenta que trouxe aquilo ou, para data, hora e endereço, o texto publicado da clínica. Horário livre só com o horário que a busca da agenda trouxe, o dia e a hora juntos; a hora que o paciente escreveu só vale quando a resposta pergunta ou nega. Sem o fato, a resposta não sai: o paciente recebe a frase fixa e a conversa passa para a equipe (falha fechada).
- **Promessa de voltar é passagem:** "vou verificar e já te retorno" e parecidas passam a conversa para a equipe com a frase fixa, porque a IA só fala quando o paciente manda mensagem.
- **Contradições apontadas ao dono, sem mudar nada sozinho, resolvidas pelas decisões de 27/10/2026:** a 2.2 mandava a base trazer "orientações de preparo, o que levar", e o filtro, que não se negocia, barra "jejum" e cuidados antes do procedimento (a D-4 e a D-18 corrigiram a 2.2); a regra do Módulo 1 "Nenhuma mensagem sai sem passar pelo filtro de conformidade (2.8)" convivia com a régua de confirmação mandando a orientação de preparo do procedimento sem filtro (a D-18 registrou a exceção na regra, conforme a D-4); o Módulo 1 escala sempre o menor de idade, e o dono pede "todos os trâmites" (a D-8 manteve: o menor passa para a equipe); a consulta da IA nasce pendente (D12), e o dono pede que a IA faça "todo o agendamento" (a D-2 manteve a consulta pendente no teste e no primeiro mês de produção; depois, opção por clínica, só com a taxa de recusa medida e baixa).

**Nota (AG3 do mesmo pedido: a marcação completa pela IA; construída na branch local `agente-completo`, commits `c9c908d`, `7b36bda` e `283d74a`, com a rodada 3 da conformidade em `4cd0ea1`; aplicada e publicada em 27/10/2026, com o ok do dono: as migrations `20261027100000`, `20261027110000` e `20261027120000` e depois o código, no merge `dc108fb`. As regras abaixo valem desde então, nas duas clínicas da fase controlada e com os telefones da equipe; a marcação em si só roda onde "Agendar consulta" estiver ligada e publicada, e em 27/10/2026 ela continua desligada em todas as clínicas).** Construída com o padrão recomendado das decisões D-2 (a consulta continua pendente), D-6 (os dados para marcar), D-7 (os dados entram no cadastro na aprovação), D-8 (outra pessoa e menor de idade passam para a equipe) e D-13 (da consulta que já existe, só dia e hora), que o dono decidiu assim em 27/10/2026, com a D-19 (a oferta de até 4 horários) e a D-21 (a carteirinha pela marca do convênio), na entrada do backlog citada acima. Revisada e corrigida na revisão final (`681f29a` e `f475859`) e na revisão curta das correções (`1da3c51`), em 27/10/2026, antes da publicação. Regras:
- **O atendimento continua de uma mensagem para a outra:** o assistente lembra o pedido, os horários que já ofereceu, o horário reservado e quais dados a pessoa já informou, sem guardar o texto da conversa. A pessoa pode escolher um horário oferecido numa mensagem anterior: o assistente reserva aquele horário e o sistema confere de novo se ele ainda está livre; para dizer que um horário continua livre, só vale o que foi conferido agora. Assumir tira a conversa da IA, e o Devolver começa um atendimento novo.
- **A busca de horário (4.7):** pela unidade (com mais de uma unidade e sem preferência, o assistente pergunta qual), pela hora que a pessoa pediu (diz se está livre ou oferece as mais próximas), na grade do profissional e só com o profissional que atende a idade do paciente, quando o nascimento é conhecido. Oferece até 4 horários espalhados pelos próximos períodos e dias (no E4, os 3 primeiros livres; D-19, decidida pelo dono em 27/10/2026), cada um com o dia, a hora, o profissional e a unidade.
- **Dados para marcar (D-6):** a clínica escolhe, na Tela 6, quais dados o assistente pede antes de marcar: nome completo, data de nascimento e CPF. A primeira versão de uma clínica nasce com o nome completo e o nascimento marcados; as versões que já existiam nascem sem nenhum, e a clínica marca e publica. A carteirinha é pedida na consulta pelo convênio quando o convênio tem "Carteirinha obrigatória" (3.4) ou quando o procedimento exige a carteirinha ("O que o paciente precisa", nota da AG1 no Módulo 3). Os dados escolhidos são pedidos mesmo que o cadastro do paciente já os tenha. O assistente pede numa mensagem só o que falta; o nome e a data têm de estar escritos pela pessoa na conversa; o CPF e o número da carteirinha o sistema lê da mensagem dela, e o assistente nunca os vê, nunca os escreve e nunca os repete.
- **Os dados só entram no cadastro na aprovação (D-7):** ficam guardados à parte até a equipe aprovar a consulta na Agenda e então entram só onde o cadastro está vazio (a carteirinha, só na consulta pelo convênio, com o convênio do cadastro vazio ou o mesmo); o nome entra quando o cadastro está sem nome ou troca o nome que veio do WhatsApp, nunca o que alguém da equipe escreveu, o importado ou um nome informado que já entrou. Quem aprova confere em "Ver dados informados", com o CPF e a carteirinha mascarados (o dado inteiro só aparece quando a pessoa pede, no olho do campo, e cada vez fica na trilha), e cada leitura vai para a trilha de auditoria, sem o conteúdo. A tela diz a regra real (o nome entra se o cadastro estiver sem nome ou com o nome do WhatsApp; nascimento e CPF, só vazios; a carteirinha, só vazia e na consulta pelo convênio, com o convênio do cadastro vazio ou o mesmo) e, na consulta já tratada, o que aconteceu com os dados (recusada ou cancelada não entram; na aprovada, quando e por quem os dados foram conferidos, sem dizer quais campos entraram: isso fica só na trilha de auditoria). Recusar não aplica nada. Os dados guardados à parte são apagados pela manutenção: os de quem não chegou a marcar, 7 dias depois da última mudança; os da consulta, 30 dias depois de ela ser tratada ou do dia dela (o que entrou no cadastro fica no cadastro).
- **Passam para a equipe (D-8):** a consulta para outra pessoa (nenhum dado dela é guardado; o pedido óbvio para um adulto, como "quero marcar para minha mãe", passa antes de chegar ao assistente; e a marca vale só no atendimento em que foi dada: depois do Devolver, a pessoa pode marcar para si), o paciente menor de 18 anos no dia da consulta (pelo nascimento informado ou pelo do cadastro, como a regra do Módulo 1) e a pessoa que não quer informar os dados que a clínica pede. Quem já tem consulta futura do mesmo procedimento, com qualquer profissional (a pendente da IA conta), ouve só o dia e a hora dela, já ao escolher o horário e antes de informar qualquer dado (revisão final), e o assistente pergunta se ela quer falar com a equipe sobre essa consulta; se quiser, a conversa passa para a equipe.
- **Confirmar e marcar:** com o horário reservado e nenhum dado faltando, o assistente pergunta "Confirma ...?" com o dia, a hora, o profissional, o procedimento, a unidade e se é particular ou pelo convênio, e só marca quando a pessoa responde numa mensagem nova, depois dessa pergunta. A pergunta traz o dia e o mês (21/10) e a hora (14:00) exatamente do horário reservado, e o "sim" marca só esse horário (revisão final): se a reserva da conversa mudou antes da confirmação, nada é marcado e o assistente pergunta de novo, com o horário certo; se o horário deixou de estar livre, ele diz isso e oferece outros. Desde a revisão curta, a mensagem da pergunta inteira só pode citar o dia e a hora reservados (com o dia da semana; "hoje" e "amanhã" só quando são mesmo o dia da reserva), sem outro profissional, outra unidade nem outra opção de horário; senão, o "sim" seguinte não marca, e o assistente pergunta de novo. A consulta continua nascendo pendente da aprovação (D12), agora com a unidade.
- **Duas tentativas seguidas sem avanço** passam para a equipe (a regra "IA falha 2 vezes" do Módulo 1), e a resposta daquele turno não sai. Ao passar uma conversa em que a pessoa estava marcando, a equipe recebe no Atendimento uma nota interna, assinada "Assistente" (D-20), com o pedido, o horário reservado, os horários oferecidos, quais dados vieram e quais faltam (só os nomes) e onde o atendimento parou.
- **O filtro confere mais (2.8; rodada 3 da conformidade):** a verificação por modelo também confere, com um resumo do que as ferramentas trouxeram no turno (sem dado do paciente), se a resposta afirma ação de agenda, horário livre, convênio, endereço ou o que levar sem fonte; e a resposta que dá como feita uma marcação que não aconteceu ("Pronto, ficou para quinta às 10h", sem a ferramenta ter marcado) é barrada pela regra, seja qual for o verbo. Desde a revisão final, também a que cita, para uma ação ou para a consulta que já existe, um dia e uma hora diferentes dos que a ferramenta trouxe; "te esperamos", "combinado" e parecidas só valem com a consulta marcada ou lida (o horário só reservado não basta). Desde a revisão curta, cada uma dessas marcas só vale com o dia e a hora da ação que ela afirma (a consulta lida não libera "te esperamos" para um horário só reservado); a resposta que dá a consulta ou a reserva com outro profissional ou outra unidade, e formas como "pode vir quarta" ou "é só comparecer" sem a consulta marcada, também são barradas; e a resposta que diz que a hora pedida está ocupada, lotada ou indisponível passa. O classificador de entrada (o modelo que confere a mensagem antes do assistente) recebe a mensagem com o nome e a data de nascimento, para nunca perder um sintoma dito junto com o nome (revisão curta; na revisão final ele recebia os dois mascarados; CPF, telefone, e-mail e números longos continuam escondidos, como sempre); a verificação por modelo não recebe a data de nascimento nem o nome que o sistema conferiu na conversa. Sem fonte, a resposta não sai: frase fixa e equipe.
- **Continuam com a equipe:** remarcar, cancelar, lista de espera e encaixe (AG4 e AG5).

**Nota (decisões do dono em 27/10/2026, o agente completo; nada disto está construído além do que as notas acima dizem).** As palavras do dono: "Imagem sim e documento tambem, porque se for algum exame que o medico passou, a IA deveria saber responder, se nao conseguir identificar passar para o atendimento gumana" e "o resto pode seguir a recomendação". O que muda nas regras que vêm (lista inteira no backlog, entrada "Agente de IA que faz todo o atendimento e agendamento"):
- **Imagem e documento (D-14, mudou):** além do áudio, pela transcrição, a IA passa a receber imagem e documento (PDF) do paciente, na AG6. Desenho proposto ao dono, a construir: só o classificador de entrada vê o arquivo e diz o tipo dele (pedido de exame ou de procedimento, carteirinha, guia ou autorização, documento de identidade, resultado ou laudo, receita, foto do corpo, outro ou ilegível) e, só no pedido, os nomes dos exames ou procedimentos, nunca nome, CPF, número nem médico; o assistente recebe só "a pessoa enviou um pedido com: ...", conferido com o Cadastro. Resultado, laudo, receita, foto do corpo, arquivo ilegível ou não identificado e qualquer pergunta sobre o conteúdo clínico passam para a equipe com a frase fixa (interpretar resultado ou foto é ato médico, CFM 2.314/2022); na primeira versão, carteirinha e documento de identidade também. O arquivo vai à OpenAI uma vez, dentro da chamada (sem o envio de arquivo para guardar na OpenAI), nunca em log, com limite de tamanho e de páginas a definir, e o custo conta no teto diário da clínica; o termo da clínica, o RIPD e o contrato com a OpenAI precisam cobrir imagem e documento antes. **Confirmado pelo dono em 28/10/2026 ("Ta confirmado", D-58)** e construído na AG6b, não publicada (nota da AG6b, abaixo), com um leitor de mídia próprio no lugar do classificador e os códigos do Cadastro no lugar dos nomes.
- **Urgência com o 192 (D-5), atribuição da conversa ao responsável do lead (D-15), cancelar (D-9), remarcar como consulta nova ligada à antiga (D-10) e lista de espera pela IA, com encaixe nunca pela IA (D-11):** nas etapas AG4 a AG6 (cancelar e remarcar vieram na AG4, publicada em 28/10/2026; a lista de espera, na AG5; a urgência sem o 192 e a atribuição, na AG6a, construída e não publicada; o aviso do 192, na AG6c, depois da AG7; notas abaixo).
- **Mapa (D-12):** o sistema manda o link do mapa do Cadastro, e a IA escreve só o endereço (a construir).
- **A nota que a IA deixa para a equipe** ao passar a conversa ganha o autor "Assistente" (D-20; construída na branch local `agente-completo`, `1da3c51`, e publicada em 27/10/2026).
- **"Gratuito" e "sem custo"** continuam barrados como oferta casada nos textos ao paciente, e a dica do campo Estacionamento passa a sugerir "de cortesia" (D-22; construída na branch local `agente-completo`, `1da3c51`, e publicada em 27/10/2026, com o exemplo da base de conhecimento também em "de cortesia").
- **"Exige avaliação" e o requisito "avaliação prévia"** do procedimento serão unificados numa leva futura (D-23); por ora, as duas valem.
- **Produção** só depois da AG4 (D-16), com a rodada paga do filtro (D34) antes de qualquer paciente; o modelo do agente é escolhido pela avaliação paga (D-17).

**Nota (AG4 do mesmo pedido: a IA lista, cancela e remarca consultas pela conversa; construída e revisada na noite de 27/10/2026, na branch local `agente-ag4`; aplicada e publicada em 28/10/2026, com o ok do dono: a migration `20261028100000` e depois o código, no merge `0d9b7d5`. As regras abaixo valem desde então, nas duas clínicas da fase controlada, com os telefones da equipe forçados (quem tem consulta é paciente), e só onde a clínica preencher o prazo, ligar a habilidade e publicar).** Construída com a D-9 e a D-10, decididas pelo dono em 27/10/2026, e com o padrão recomendado das decisões D-24 a D-33 e D-35, que continuam pendentes do dono (backlog, entrada "AG4 do agente de IA"). Regras:
- **Duas habilidades novas (2.4), desligadas por padrão:** "Cancelar consulta" e "Remarcar consulta". Cada uma só liga com o **prazo da clínica** preenchido na Tela 6 ("Cancelar pelo assistente até" e "Remarcar pelo assistente até", em horas antes da consulta, de 0 a 720), que nasce vazio: ninguém inventa o número (D-24). "Remarcar consulta" exige também "Agendar consulta" valendo.
- **Quais consultas (D-25):** toda consulta futura da pessoa que ainda não foi atendida (agendada, aguardando confirmação ou confirmada), inclusive as que a recepção marcou; para cancelar, também a consulta pendente que a própria IA marcou. Nunca encaixe, procedimento que só a equipe marca, consulta com remarcação pendente, passada ou com falta: esses pedidos passam para a equipe, e a IA nunca fala de falta. Das consultas, a pessoa ouve só o dia, a hora e a situação (D-13); com mais de uma, a IA pergunta qual, pelo dia.
- **Cancelar (D-9 e D-30):** a pessoa pede, a IA confere a consulta e o prazo, e o sistema pergunta "Confirma o cancelamento da sua consulta de quinta, 29/10 às 14:00?" (frase fixa, PROPOSTA). Só um "sim" claro, numa mensagem nova logo depois dessa pergunta, cancela, com a mesma transição do botão "Cancelar" da confirmação (Módulo 8): a consulta fica "Cancelado pelo paciente", o horário é oferecido à lista de espera, se houver, as confirmações automáticas param, e a pessoa recebe o texto do botão ("Tudo bem, sua consulta de 29/10 às 14:00 foi cancelada. Quando quiser marcar de novo, é só chamar por aqui."). "Sim, mas tem multa?", "acho que sim" e "Sim?" não são um "sim" claro: a pergunta volta e, na segunda falha seguida, a conversa passa para a equipe. A pergunta vale por 60 minutos (D-35); depois, a IA pergunta de novo. Também não cancela, e pergunta de novo ou lê a mensagem nova, quando outra mensagem da clínica saiu entre a pergunta e a resposta (um lembrete, uma campanha, alguém da equipe), quando a resposta cita outra mensagem (o toque atrasado no botão de um lembrete antigo), quando a recepção mudou a consulta nesse meio ou quando a pessoa escreveu de novo enquanto a IA respondia. "Não vou poder ir" vira a pergunta "você prefere remarcar ou cancelar?": a IA nunca cancela nem remarca sem a pessoa pedir.
- **Dentro do prazo (D-24):** com menos tempo até a consulta do que o prazo da clínica, a IA não cancela nem remarca: a conversa passa para a equipe, com a frase fixa, e o fio diz "A IA passou a conversa para a equipe: o pedido de cancelar ou remarcar ficou dentro do prazo da clínica.".
- **Remarcar (D-10 e D-26):** a IA busca horários livres com o **mesmo profissional, o mesmo procedimento e o mesmo convênio ou particular** da consulta (mudam o dia, a hora e a unidade; trocar de profissional, de procedimento ou de convênio passa para a equipe); a pessoa escolhe numa mensagem; o sistema reserva por 10 minutos e pergunta "Reservei terça, 03/11 às 10:00 por 10 minutos. Confirma a remarcação da sua consulta de quinta, 29/10 às 14:00 para terça, 03/11 às 10:00?" (PROPOSTA); com a confirmação numa mensagem nova, a IA pede a remarcação: a consulta **nova** nasce pendente da aprovação da equipe e ligada à antiga, que **continua marcada até a aprovação**, e a pessoa ouve "Pronto, pedi a remarcação para terça, 03/11 às 10:00. Até a equipe aprovar, sua consulta de quinta, 29/10 às 14:00 continua marcada. A confirmação chega por aqui." (PROPOSTA). A remarcação não pede dados (a consulta é a mesma), mas a consulta para outra pessoa e o menor de idade continuam passando para a equipe. A consulta que ainda espera a aprovação da equipe não se remarca pela IA, e uma consulta tem no máximo uma remarcação pendente.
- **A aprovação e a recusa (D-27, D-28 e D-29; Módulo 4, nota da remarcação pedida pela IA):** aprovar cancela a antiga ("Cancelado pelo paciente", com o horário dela oferecido à lista de espera, se ainda for futuro) e manda o aviso de remarcação ao paciente, com a caixa marcada; recusar cancela só a nova, a antiga continua marcada, com o pedido de remarcação (as confirmações automáticas dela param até alguém usar "Manter o horário", Módulo 8), e a conversa volta para a equipe avisar o paciente.
- **Consulta de outra pessoa (D-8):** cancelar ou remarcar a consulta de outra pessoa adulta ("cancela a consulta da minha mãe") passa para a equipe antes de chegar ao assistente.
- **O filtro confere mais (2.8):** a resposta que dá a remarcação como feita sem dizer que ela depende da aprovação da equipe, ou como já aprovada, é barrada; multa, taxa, cobrança, reembolso ou prazo para cancelar só pela base de conhecimento (2.2), senão a conversa passa para a equipe; e as frases fixas passam pelo filtro inteiro, como qualquer resposta.
- **Contradição apontada ao dono (D-33):** a D-9 diz cancelar "como o botão", mas o botão "Cancelar" da confirmação cancela sem prazo, e o "Remarcar" do toque continua indo para a equipe. A recomendação, construída assim: o botão continua como está, e o alinhamento fica para depois.

**Nota (AG5 do mesmo pedido: a IA coloca o paciente na lista de espera; construída e revisada na madrugada de 28/10/2026, na branch local `agente-ag5`; aplicada na produção em 05/11/2026, às 14:18, com o ok do dono, e publicada no merge `29544cf`. As regras abaixo valem nas duas clínicas da fase controlada, com os telefones da equipe, e só onde a clínica ligar "Agendar consulta" e "Lista de espera" e publicar; o ciclo inteiro da oferta pede o telefone forçado, porque o SIM marca a consulta e o contato vira paciente. O lembrete da oferta e a mensagem tratada pelo sistema, no fim da lista, valem em toda conversa com o assistente).** Construída com a D-11, decidida pelo dono em 27/10/2026 (a IA põe na lista de espera; encaixe nunca pela IA), e com o padrão recomendado das decisões D-36 a D-46, D-47 e D-48, que continuam pendentes do dono (backlog, entrada "AG5 do agente de IA"). Regras:
- **Uma habilidade nova (2.4), desligada por padrão:** "Lista de espera", que só vale com "Agendar consulta" valendo (D-36), sem campo novo em Regras e limites. A lista de espera deixa de passar para a equipe; o encaixe continua com ela.
- **Quando a IA oferece a lista (D-36):** depois de consultar a agenda sem horário que sirva (não há horário no período, nenhum dos oferecidos serve, ou o escolhido deixou de estar livre e a busca de novo não trouxe outro), ou quando a pessoa pede a lista: aí a IA consulta a agenda antes e, se houver horário que sirva, oferece esse horário primeiro. O horário que vaga quando outra pessoa cancela continua oferecido pela reoferta automática (Módulo 9), nunca pela IA.
- **O que a IA pergunta:** só os períodos (manhã, tarde, noite) e os dias da semana que servem, numa pergunta só. O procedimento, o profissional (ou qualquer um) e o convênio ou particular são os da última busca de horário, e a IA não os escreve por conta própria: para mudar, ela busca de novo.
- **A confirmação (D-30, D-40 e D-43):** o sistema pergunta "Confirma a sua entrada na lista de espera para Limpeza de pele, com Dra. Ana Lima, no particular, de manhã, às segundas e às quartas? Se abrir um horário assim, você recebe uma mensagem pelo WhatsApp para ficar com ele." (frase fixa, PROPOSTA). Só um "sim" claro, numa mensagem nova logo depois dessa pergunta, coloca a pessoa na lista, e ela recebe "Pronto, você entrou na lista de espera para Limpeza de pele, com Dra. Ana Lima, no particular, de manhã, às segundas e às quartas. Se abrir um horário assim, você recebe uma mensagem pelo WhatsApp." (PROPOSTA). "Sim, mas demora?" não é um "sim" claro: a pergunta volta e, na segunda falha seguida, a conversa passa para a equipe; o "não" deixa a pessoa fora da lista. A pergunta vale por 60 minutos (D-43); depois, o sistema pergunta de novo. Como no cancelamento (AG4), também não coloca, e pergunta de novo ou lê a mensagem nova, quando outra mensagem da clínica saiu entre a pergunta e a resposta, quando a resposta cita outra mensagem ou quando a pessoa escreveu de novo enquanto a IA respondia.
- **A IA nunca:** oferece, sugere ou promete encaixe; promete que um horário vai abrir, quando, quanto a lista demora, a posição ou a prioridade da pessoa, que o horário vai ser dela ou que vai reservar ou marcar quando abrir (o filtro barra, 2.8); diz que colocou a pessoa na lista sem ter colocado; nem aceita, recusa ou comenta o horário que a reoferta ofereceu.
- **Já está na lista ou já tem consulta:** quem já tem uma entrada ativa do mesmo procedimento (de qualquer profissional, feita pela recepção ou pela IA) ou uma de qualquer procedimento ouve que já está na lista, com a preferência dela, e não ganha outra entrada; quem já tem consulta futura do mesmo procedimento ouve só o dia e a hora dela (D-13) e não entra pela IA (D-41), e a IA pergunta se ela quer falar com a equipe sobre essa consulta.
- **Passam para a equipe:** sair da lista, mudar a preferência ou saber de uma entrada de antes desta conversa (D-42); a lista para outra pessoa e para menor de idade (D-44, como a D-8); a clínica com mais de uma unidade ativa (D-38: a fila ainda não guarda a unidade); o contato sem autorização para receber mensagens (a oferta chega por mensagem, e a IA nunca promete mensagem que não sai); o procedimento, o profissional ou o convênio que só a equipe marca; e o pedido com a habilidade desligada.
- **A equipe vê:** no Atendimento, o evento "A IA colocou o paciente na lista de espera: Limpeza de pele, Dra. Ana Lima, particular. Preferência: manhã; segunda e quarta."; ao passar a conversa, a nota do assistente com o pedido da lista e onde parou; e, na Lista de espera, a entrada com o selo "Pela IA" (Módulo 9, nota da lista pela IA).
- **A oferta na conversa com o assistente (D-39; Módulo 9):** o SIM e o NÃO QUERO à oferta de um horário da lista continuam tratados pelo sistema, também na conversa com a IA. Quem responde outra coisa com a oferta de pé recebe, uma vez por oferta, o lembrete fixo "Sobre o horário de 03/11/2026 às 09:00: para ficar com ele, responda SIM até as 10:30. Se não quiser, responda NÃO QUERO, que você continua na lista de espera. Se for outro assunto, é só escrever de novo." (PROPOSTA), e a IA não responde aquela mensagem (nem a seguinte, enquanto o lembrete não saiu); sem a autorização para receber mensagens, não há lembrete e a IA responde. O lembrete que não sai em 3 minutos leva a conversa para a equipe. O SIM sem citar a oferta ou o lembrete, mandado depois de uma fala mais nova da IA ou da equipe, fica com quem atende (citando, vale). A mensagem que o sistema já tratou (o SIM, o NÃO QUERO, a resposta ao toque de confirmação e a mensagem coberta pelo lembrete) deixa de voltar para a IA no turno seguinte (era um limite da AG4).
- **Contradição resolvida pelo dono em 04/11/2026:** a 2.4 listava a habilidade "oferecer horário de lista de espera", e a D-11 e a 9.2 dizem que a IA coloca na lista e que a oferta é da reoferta automática. O nome em 2.4 passou a "colocar na lista de espera".

**[Publicada: aplicada na produção em 05/11/2026, com o ok do dono, `ENSAIO OK` e o `motor-ia` pausado durante o ensaio, e publicada no merge `3574ae8`.]** **Nota (AG6a do mesmo pedido: a urgência e a passagem da IA ao responsável do lead; construída e revisada de 28 a 31/10/2026, na branch local `agente-ag6`, com as correções finais só na `agente-ag6b` (a recomendação é publicar o código junto com o da AG6b); não publicada: a migration `20261029120000` ainda não foi ensaiada nem aplicada na produção e espera o ok do dono, depois da AG5, e o código vai ao ar só depois dela e das provas de banco na produção. Publicada, as regras abaixo valem nas duas clínicas da fase controlada, com os telefones cadastrados na aba WhatsApp; a passagem ao responsável do lead, só onde a clínica escolher e publicar).** Construída com a D-5 e a D-15, decididas pelo dono em 27/10/2026, e com o padrão recomendado das decisões D-50 a D-55, D-61 e D-63, mais a D-64 e a D-65, que continuam pendentes do dono (backlog, entrada "AG6a do agente de IA"). Regras:
- **A urgência (D-51 e D-52):** uma lista fixa de sinais de emergência, **proposta ao responsável técnico, que precisa revisar e aprovar**: 97 sinais, 68 físicos (falta de ar, garganta fechando, dor no peito, desmaio, convulsão, boca ou rosto torto, fala enrolada, um lado do corpo sem força, perder a visão, a complicação do preenchimento recente, sangramento forte, reação alérgica forte, veneno engolido, pancada na cabeça com vômito ou sono, pedir o SAMU) e 29 de risco de vida ("quero morrer", "cortar os pulsos", "carta de despedida", remédio demais). Roda antes de qualquer modelo e antes dos limites de gasto e de respostas: a conversa passa para a equipe marcada como Urgente (Módulo 1, nota da conversa urgente), com a frase de sempre. Lê o texto como a pessoa escreve no WhatsApp ("faltaaa de arrr", "vou me mata") e, com a AG6b, o áudio transcrito. **A exceção só vale com prova de que não é emergência:** a negação ("não estou com falta de ar"), a história contada, só nos sinais físicos ("já desmaiei tirando sangue", mas não com o agora: "já tive dor no peito, mas agora tá muito forte" marca), o estado de sempre ("desde criança"), a pergunta pura e a figura de linguagem com o objeto dito ("esse preço me deixou sem ar", "essas rugas estão me matando"); o tempo recente, a terceira pessoa e o pedido de ajuda desfazem a exceção. **O risco de vida não tem exceção:** só a negação de quem fala ("não quero morrer") e a coisa como sujeito ("esse preço vai me matar") tiram; o instrumento, o lugar e o motivo nunca ("peguei o cinto pra me enforcar"), e o exagero com pessoa ("a doutora vai me matar, esqueci o exame") marca Urgente, de propósito. O efeito do procedimento ("fiz botox e minha boca ficou torta") marca Urgente, de propósito (contradição com a revisão anterior, apontada ao dono). Não marcam Urgente, e seguem pelo portão de sempre: a dor com "tá me matando" e "morrendo de cólica", a pergunta sobre efeito colateral, a falta de ar no esforço, a assimetria estética, a "emergência" de agenda, a pálpebra caída sozinha, a secreção, a febre sozinha, o inchaço da boca depois do preenchimento e a mancha comum (do sol, do melasma, da acne). **Contradição com a D-51, apontada ao dono (o RT decide):** a D-51 dava febre, inchaço e mancha como "sintoma"; agora a febre alta depois de procedimento, o inchaço da alergia ("uma abelha me picou e minha boca tá inchando") e a mancha depois do preenchimento recente marcam Urgente. Só essa lista decide a marca: o classificador por modelo continua só com o sintoma, que passa sem a marca. **Proposta ao dono (D-52):** como a lista fixa nunca cobre tudo, o classificador também pode marcar Urgente, só para priorizar (backlog, entrada "AG6a do agente de IA").
- **A rede de segurança (independente da lista; decisão do construtor pelo lado seguro, para o dono ver):** palavras de risco de vida (matar, morrer com intenção, enforcar, se cortar, se jogar, overdose, veneno, "não quero mais viver") e de emergência aguda (não respira, não acorda, desmaiou, convulsão, picada de cobra ou escorpião, engoliu produto, ficou cega, não consegue falar) passam a conversa para a equipe com a frase de sempre, como "sintoma", mesmo quando a lista de urgência erra, inclusive divididas em várias mensagens ("quero" e depois "morrer"). As únicas exceções são a negação de quem fala ("não vou me jogar"), a figura em que o sujeito é uma coisa ("a cinta tá me enforcando") e usos que não falam do risco ("pular o almoço", "não consigo falar agora", "o celular apagou"). Assim, um erro da lista só tira a prioridade (a marca Urgente): **a IA não responde** a essas mensagens.
- **O aviso do SAMU (192) e do CVV (188)** ao paciente (D-5) **não** está aqui: é a AG6c, com o texto aprovado pelo dono e pelo responsável técnico de cada clínica, depois da AG7. Até lá, a pessoa recebe a frase de sempre, e a IA continua proibida de escrever o 192, o 188, o 190, o 193 ou o CVV, de encaminhar ao psicólogo, ao CAPS ou ao posto de saúde, de mandar ir ao hospital e de orientar a respirar, deitar, sentar ou tomar algo (o filtro barra, 2.8, com regras novas). O lugar de referência perto da UPA ou do pronto-socorro continua barrado, como hoje; liberar é proposta para o dono.
- **Para quem vai a conversa (D-15 e D-55):** na Tela 6, a clínica escolhe "Para a fila (Sem atendente)", o padrão, ou "Para o responsável do lead, quando houver". Com a segunda, logo depois da frase de sempre, a conversa passa para o responsável do lead (o de Leads, ativo e com papel que atende conversa), "Em atendimento", em Minhas, com o aviso "A IA passou para você a conversa de {nome}."; a etapa do lead fica em Aguardando resposta. Sem responsável, com ele fora da equipe ou só com leitura, a fila; quem assumir antes fica com a conversa.
- **Vão sempre para a fila** (D-54 e a revisão de 28 a 30/10/2026): a urgência, o sintoma, o assunto clínico, o conteúdo que o assistente não lê (e, com a AG6b, o arquivo que só a equipe pode avaliar e o que ele não identificou), a resposta barrada pela conformidade e a conversa em que a pessoa escreveu de novo antes da atribuição. A razão: o responsável pode estar fora, e a emergência que a lista não pega cai nesses motivos. **Pendente do dono, antes de ligar a regra em qualquer clínica (D-65):** a mensagem longa, os limites e a falha técnica (em que nenhum modelo leu a mensagem) e o motivo que esconde outro ainda podem atribuir; a recomendação é atribuir só por uma lista de motivos permitidos. Hoje nenhum contato tem responsável.
- **Contradições apontadas ao dono, sem mudar nada sozinho:** a D-5 contra a regra do Módulo 1 ("Nenhuma mensagem sai sem passar pelo filtro": a frase do 192 só existe fora do filtro, AG6c); a ordem da lista do Atendimento (Módulo 1, nota da conversa urgente); e a D-15 contra a D7 da onda 3 (Transferir leva o lead para Em contato; aqui ele fica em Aguardando resposta).

**Nota (decisões do dono de 06/11/2026; publicadas em 06/11/2026; `docs/05`, entrada "Ligar o agente no teste"):**
- **"Agendar consulta" passa a nascer ligada** (2.4): vale com a antecedência e o horizonte preenchidos pela clínica, só na clínica em teste ou em produção e, em teste, só com os telefones liberados. Quem desligar continua desligado. "Cancelar consulta", "Remarcar consulta" e "Lista de espera" continuam desligadas por padrão.
- **O agente passa a ler áudio, foto e PDF**, com as habilidades ligadas e o telefone que confirmou o aviso, sem a prova paga (D-100, dispensada). A regra não muda: o leitor só classifica, o agente nunca vê o arquivo, e resultado, laudo, receita e foto do corpo vão para a equipe. A frase "Até a prova paga", abaixo, deixa de valer.
- **A AG6c foi cancelada:** a urgência fica só com a frase de sempre e a equipe. A D34, o RIPD e o termo da clínica foram dispensados pelo dono para esta fase de teste; os requisitos que o Painel pede para ligar Produção continuam.
- **O preparo:** a conferência do registro do RT pela equipe Conduzza foi desfeita; o texto aprovado e o RT vigente bastam, e remédio ou dose só de RT de CRM ou CRO continua valendo.

**Nota (a matriz de arquivos, decisão do dono de 06/11/2026; publicada em 06/11/2026; `docs/05`, entrada "A matriz de arquivos"):** o dono: "preciso que nem tudo vá para a equipe, preciso que você interprete e veja se faz sentido o agente atender ou direcionar ao atendente". A decisão é sempre do servidor, nunca do modelo:
- **Em dúvida (confiança baixa), a equipe.**
- **Pedido com tudo no Cadastro:** o agente, como hoje. **Com pelo menos um item achado e o resto fora:** o agente responde o que achou, e o sistema avisa "O resto do pedido a equipe confere."; a equipe vê uma nota interna na conversa, que continua com o assistente. **Sem item achado:** a equipe.
- **Carteirinha:** o agente segue, lendo só um texto fixo com o nome do plano no Cadastro, se reconhecido. Plano não reconhecido: ele pergunta qual é o convênio, sem afirmar que a clínica não atende. O número e o plano entram no cadastro só se estiverem vazios e só com leitura segura; valor diferente não é sobrescrito, e a equipe recebe uma nota, sem o número. Com a carteirinha gravada, o agente não pede o número de novo na marcação. O número não vai para o agente, para a nota nem para o histórico.
- **RG, CNH, CPF:** o agente segue; o arquivo fica para a equipe; nada é extraído. **Desde 09/11/2026 (decisão do dono):** depois de marcar, o agente pede a foto de um documento com foto (RG ou CNH) quando o procedimento tem "Documento com foto" em "O que o paciente precisa", o assistente lê a foto daquele telefone e o cadastro ainda não tem; a carteirinha continua pedida pelo número, e a foto dela, quando a pessoa manda, é lida. O documento com foto e a carteirinha reconhecidos ficam ligados ao cadastro do paciente e aparecem na ficha com o link do arquivo (`docs/03`, seção 32).
- **Ilegível, primeira vez na janela da IA:** o agente pede uma foto mais nítida, sem dizer o que é o arquivo (vários no mesmo turno contam como uma vez). **De novo:** a equipe.
- **Outro arquivo:** o agente pergunta como pode ajudar.
- **Resultado, laudo, atestado, receita, foto do corpo, guia ou autorização:** a equipe, como hoje. Na mesma rajada, leva tudo junto. A regra do CFM não muda.
- **O limite da nota:** a equipe só a vê ao abrir a conversa; nada avisa na lista.
- **O que isto muda abaixo:** no item "Imagem e documento (D-14/D-58)", a lista do que passa para a equipe fica a desta nota, e "A IA nunca pede foto, áudio, documento nem arquivo" ganha uma exceção: a foto mais nítida do arquivo que não deu para ler. O resto do item continua valendo.

**[Publicada: aplicada na produção em 05/11/2026, com o ok do dono, `ENSAIO OK` e o `motor-ia` pausado durante o ensaio, e publicada no merge `3574ae8`.]** **Nota (AG6b do mesmo pedido: o áudio, a imagem e o documento na conversa com o assistente; construída e revisada em 30 e 31/10/2026, na branch local `agente-ag6b`, a partir da AG6a; não publicada: a migration `20261030100000` ainda não foi ensaiada nem aplicada na produção e espera o ok do dono, depois da AG5 e da AG6a. Mesmo publicada, nada sai para a OpenAI antes da prova paga (D-100): até lá, áudio, foto e documento continuam passando para a equipe, como hoje. Depois, as regras abaixo valem nas duas clínicas da fase controlada, só com os telefones cadastrados na aba WhatsApp que confirmarem o aviso novo e só onde a clínica ligar a habilidade e publicar).** Construída com a D-56, mudada pelo dono em 28/10/2026 ("Pode usar o whisper": a transcrição é nossa, pela OpenAI, no nosso servidor; a uazapi nunca mais transcreve), com a D-14/D-58, confirmada pelo dono em 28/10/2026 ("Ta confirmado"), e com o padrão recomendado das decisões D-90 a D-101 (e das D-57, D-59, D-60 e D-62 da AG6), que continuam pendentes do dono (backlog, entrada "AG6b do agente de IA"). Regras:
- **Decisão do dono de 06/11/2026 ("Preciso que sempre esteja ligado, não precisar apertar um botão"):** "Entender áudio" e "Ler imagem e documento" valem sempre e saíram da Tela 6. O telefone continua precisando do aviso da OpenAI. O item abaixo fica como histórico.
- **Duas habilidades novas (2.4), desligadas por padrão:** "Entender áudio" e "Ler imagem e documento". Até a prova paga, a Tela 6 diz embaixo de cada uma "Ainda não está valendo: falta a prova com áudios de verdade. Até lá, o áudio vai para a equipe." (e a versão de foto e documento). Com alguma das duas ligada, o telefone que ainda não confirmou o aviso novo ganha o chip "Sem áudio, foto e documento", na aba WhatsApp da Tela 6 e no Painel geral.
- **Áudio:** o áudio do paciente (até 2 minutos e 5 MB) é transcrito uma vez e vale como uma mensagem escrita: passa pela urgência, pelas regras de passar para a equipe e pelo filtro, e a IA responde por escrito. Áudio sem fala, com ruído, longo demais ou que não deu para transcrever passa para a equipe; a resposta curta (até 3 palavras, como "sim") só vale com fala clara, e o "Ok." inventado no ruído nunca vira "sim". A fala urgente que não deu para transcrever com segurança ainda marca a conversa como Urgente (da transcrição sai só o tipo da urgência, nunca o texto), e a urgência do áudio é lida junto com o que a pessoa escreveu no mesmo turno ("minha mãe" escrito e "não responde mais, tá caída no chão" falado). A conversa que já está com a equipe não ganha a marca (marcar pede mudança no banco: proposta ao dono). O "sim" falado vale como o escrito para marcar, cancelar, remarcar, confirmar presença e entrar na lista de espera (D-97; cancelar só com o "sim" digitado é a alternativa, com o dono), mas não para ficar com o horário oferecido pela lista de espera (a IA pede SIM ou NÃO QUERO por escrito). Nome e nascimento ditos valem; CPF e número da carteirinha, a IA pede para digitar (D-57).
- **Imagem e documento (D-14/D-58):** a foto (JPEG, PNG ou WebP) ou o PDF (até 3 páginas), até 5 MB e até 3 mídias por mensagem, vai uma vez a um leitor que só diz o tipo do arquivo e, no pedido, quais itens do Cadastro ele pede; ninguém copia o resto. Só o **pedido de exame ou procedimento** com todos os itens no Cadastro segue com a IA, que recebe só os itens e confirma com a pessoa antes de falar de valor ("No pedido que você mandou, vi Hemograma e Glicemia de jejum. É isso mesmo?"); a IA nunca diz "pela foto" nem comenta para que serve o exame. **Passam para a equipe, com a frase de sempre:** o resultado de exame, o laudo, a receita e a foto do corpo (interpretar é ato médico, CFM 2.314/2022); a carteirinha, a guia do convênio e o documento pessoal (na primeira versão); o pedido com item fora do Cadastro ou lido sem segurança; o arquivo ilegível ou não identificado; o PDF com a localização ou com anexo e o arquivo feito para travar o sistema (não saem); e a legenda com sintoma ou pergunta clínica, antes de o arquivo sair, inclusive "quanto custa esses exames?", que continua indo para a equipe como hoje (liberar é proposta para o dono, a medir na D34). A IA que comenta o resultado de um exame é barrada pelo filtro (2.8). A figurinha segue com a IA e nunca vale "sim". A IA nunca pede foto, áudio, documento nem arquivo.
- **A equipe vê** embaixo do áudio "Transcrição do assistente: ..." e embaixo da foto ou do documento "Lido pelo assistente: ..." (Módulo 1, item 1.15, e brief, Tela 1).
- **Quem pode mandar mídia ao assistente (D-95):** só os telefones cadastrados na aba WhatsApp (o da equipe, ou o de paciente forçado) que confirmarem o aviso novo na Tela 6 ("o que escrever ou mandar (texto, áudio, foto e documento) vai para a OpenAI, nos EUA"); o telefone já ligado precisa ser ligado de novo pela tela, com o aviso, para confirmar (D-60). Paciente real, só depois do RIPD, do termo da clínica e do contrato com a OpenAI cobrindo áudio, imagem e documento, e de uma liberação própria.
- **LGPD:** o áudio e o arquivo vão à OpenAI uma vez, sem o nome do arquivo e sem a localização e o aparelho da foto; a transcrição e a leitura ficam 90 dias e somem quando a mensagem é apagada; o custo conta no teto diário da clínica. A retenção do lado da OpenAI, pela página oficial consultada em 30/10/2026, está no `docs/03`, seção 14.
- **Contradições apontadas ao dono:** a regra "Responses API sempre" do CLAUDE.md contra a D-56 (resolvida pelo dono: a exceção está escrita no CLAUDE.md, seção 2); o item 1.15 (a transcrição de todo áudio) contra a transcrição só na conversa com o assistente (Módulo 1, nota do item 1.15); e o checklist da Fase 3 e o requisito da produção, escritos para a transcrição pela uazapi (backlog).


**Nota (decisões do dono de 23/11/2026: anota e continua, a curiosidade de estética e não desistir cedo; construída na branch `revisao-2311-agente`, não publicada; a etiqueta precisa da migration `20261123120000`, que vai antes do código; `docs/03`, seção 43):**
- **Pergunta sobre o que a clínica não cadastrou (2.2 e 2.3):** valor sem cadastro, procedimento fora do Cadastro, profissional, especialidade, unidade, o que levar, convênio sem informação ou dúvida que a base não responde: a IA não passa mais a conversa. Ela anota a pergunta para a equipe e segue atendendo o resto; a resposta diz que a pergunta ficou anotada para a equipe responder por aqui, sem dizer quando. A equipe vê a nota interna na conversa, assinada "Assistente", e a etiqueta **"Pergunta para a equipe"** no cartão da lista do Atendimento (e no filtro por etiqueta), e tira a etiqueta quando responder. A conversa continua com a IA. A etiqueta entra no catálogo de cada clínica (1.7), que pode excluí-la; aí só a nota avisa.
- **Continuam passando para a equipe:** tudo do CFM, sintoma, urgência, resultado, laudo e receita, preparo aplicado à pessoa, menor de idade, consulta para outra pessoa, desconto e promoção, pedido de falar com uma pessoa e reclamação.
- **Curiosidade geral de estética:** "botox dói?", "fica roxo?", "é seguro?", "quanto tempo dura o preenchimento?", sem a situação da pessoa e sem outro motivo de passar, recebe a frase do dono "Essa é uma dúvida que o profissional responde na avaliação, porque cada caso é visto pessoalmente. Quer marcar uma avaliação?", e a conversa continua com a IA. Quem escolhe a frase é o sistema, nunca a IA, e ela passa pelo filtro de conformidade (2.8) como toda resposta da IA. Com a situação da pessoa (gravidez, remédio, alergia, idade, sintoma de agora) ou outro motivo (urgência, menor, reclamação), passa para a equipe como antes.
- **Não desistir cedo:** várias mensagens curtas seguidas ("oi", "bom dia", "queria saber o preço") não passam mais para a equipe pela quantidade, só pelo tamanho (mais de 2.000 caracteres sem resposta) ou com mais de 19 mensagens sem resposta; "um momento, por favor" e "vou verificar a agenda" escritos pela IA ganham uma reescrita antes de passar (a promessa de passar a conversa para a equipe continua passando na hora, o que muda a nota "Promessa de voltar é passagem" acima); o erro da própria IA nas ferramentas não conta nas "duas tentativas seguidas sem avanço" (só o dado do paciente que não deu certo); a falha passageira da OpenAI (demora, limite de pedidos, sobrecarga, conexão) ou da leitura da agenda tenta de novo uma vez antes de passar, sem mandar nada ao paciente.
---

### MÓDULO 3. CADASTRO CLÍNICO
**ICE: I=9, C=10, F=8**

3.1. **Profissionais:** nome, foto, **conselho de classe em campo livre** (CRM, CRO, CREFITO, CRBM, CRN, ou "sem conselho" para esteticista), número, especialidades, unidade, cor na agenda, ativo ou inativo.
3.2. **Horário de atendimento por profissional**, por dia da semana, com intervalos, por unidade.
3.3. **Procedimentos:** nome, descrição, duração padrão, preço particular, exige avaliação prévia, orientação de preparo, agendável pela IA, **recurso necessário** (sala, cabine, equipamento). Desde 29/09/2026 o campo "recurso necessário" não aparece mais na tela (ver 3.7).
3.4. **Convênios:** nome, plano, carteirinha obrigatória, observações. Desde 02/10/2026 a clínica cadastra aqui todos os convênios e marca **quais cada profissional atende** (no cadastro do profissional) e **quais cobrem cada procedimento** (no cadastro do procedimento), ver 3.5.
3.5. **A matriz de vínculo** (o item mais enfatizado na reunião): relação de três pontas entre profissional, procedimento e convênio, cada combinação com preço e duração próprios.

   Exemplo que precisa funcionar: Dr. João, Endocrinologia, particular R$ 400, 40 min, atende Unimed e Bradesco. O mesmo Dr. João, Nutrologia, particular R$ 500, 60 min, só particular.

   > **Onde fica (decisão do dono em 29/09/2026):** a função continua a mesma, o lugar mudou. A matriz é feita **dentro do cadastro do Procedimento**, na seção "Quem faz e convênios": quem faz (vários profissionais), convênios aceitos (Particular sempre disponível), o preço e a duração do procedimento como padrão e a exceção por profissional ou convênio (preço próprio, "Coberto" ou duração própria) ali mesmo. "Agendável pela IA" é a chave do procedimento, e o vínculo segue essa chave (uma fonte só). Vínculo que já tem consulta é desativado, nunca apagado. A tela própria de vínculos saiu de Cadastros. O exemplo do Dr. João continua sendo o aceite, agora cadastrado pelo Procedimento.

   > **Convênio pelo médico (decisão do dono em 02/10/2026):** "O plano de saúde depende do médico: a gente cadastra todos os planos e, na hora de criar o médico, adiciona quais ele atende." A matriz continua a mesma (profissional, procedimento e convênio, com preço e duração) e continua sendo a fonte da agenda, da IA, do preço e das conversões. O que muda é **de onde vem o convênio** de cada combinação:
   > - **O profissional diz quais convênios atende** ("Convênios que atende", no cadastro do profissional). O Particular vale sempre e não é marcado.
   > - **O procedimento diz quais convênios o cobrem** ("Convênios que cobrem este procedimento", no cadastro do procedimento). Nem todo convênio cobre todo procedimento: procedimento sem nenhum é só Particular (ex.: Botox).
   > - **O convênio do profissional entra sozinho só onde ele faz o procedimento e o convênio cobre.** Marcar um convênio no profissional cria, em cada procedimento que ele faz e que o convênio cobre, a combinação "Coberto" com a duração do procedimento (se a combinação já existiu e foi desativada, ela volta com o preço e a duração que tinha). Marcar um convênio em "Convênios que cobrem" deixa o convênio já marcado, em "Quem faz e convênios", para cada profissional que faz o procedimento e atende o convênio.
   > - **O cadastro do profissional é o padrão; a exceção é por procedimento.** No procedimento, os convênios do profissional vêm marcados e dá para desmarcar só ali. A exceção fica enquanto o convênio não mudar; ela só deixa de valer quando o convênio é desmarcado e marcado de novo, e salvo, no profissional ou em "Convênios que cobrem". Preço próprio, "Coberto" e duração continuam por profissional e convênio, no procedimento. O Particular também pode ser desmarcado por procedimento, como antes.
   > - **Desmarcar um convênio** (no profissional ou no procedimento) desativa as combinações dele, nunca apaga: a consulta já marcada continua valendo. Antes de gravar, a tela diz quantas consultas futuras estão nessas combinações (e quando é a primeira) e só grava com a confirmação. Se o profissional só fazia um procedimento por aquele convênio, ele **deixa de fazer** o procedimento, também com confirmação antes; marcar o convênio de novo no profissional não o devolve ao procedimento (para voltar, inclui-se o profissional em "Quem faz", no procedimento).
   > - **Convênio desativado não entra** em lugar nenhum; se já estava marcado, continua à vista, com a situação "Inativo", e pode ser desmarcado.
   > - **Cadastro aberto em duas abas:** se o cadastro mudou enquanto alguém editava, o Salvar é recusado e pede para fechar, abrir de novo e salvar (antes, a última gravação vencia).
   > - **A Agenda não marca consulta nova numa combinação que acabou de sair** (outra tela tirou o convênio enquanto a Agenda estava aberta); a remarcação com o mesmo profissional mantém a combinação da consulta já marcada.
   > - **No dia da publicação nada muda na tela nem na agenda:** a carga inicial copia para os dois cadastros os convênios das combinações ativas de hoje.
   >
   > O aceite continua o do Dr. João, agora pelos dois cadastros: ele atende Unimed e Bradesco; Endocrinologia, coberta pelos dois, fica com particular R$ 400 e 40 min, mais Unimed e Bradesco; Nutrologia fica só particular, R$ 500 e 60 min, porque nenhum convênio a cobre ou, se a Unimed cobrir a Nutrologia, porque a Unimed foi desmarcada para ele só nesse procedimento (a exceção). Escolhas assumidas na recomendação do levantamento, que o dono pode rever, e o que ficou de fora: backlog, entrada "Convênio pelo médico".

3.6. **Unidades.**
3.7. **Recursos** (sala, cabine, equipamento). Exigência do nicho de estética: dois procedimentos podem precisar do mesmo aparelho de laser e não podem ser marcados no mesmo horário mesmo com profissionais diferentes.

   > **Onde fica (decisão do dono em 29/09/2026):** os recursos continuam no banco, com a **trava contra uso duplo mantida** (exclusion constraint por recurso, ver 4.8), mas **saíram da tela**: não há mais cadastro de recursos nem o campo "recurso necessário" no procedimento. Consequência: por enquanto uma clínica não configura recurso novo pela interface, e o caso do laser só é protegido para o que já estava gravado. Voltar a ter tela é decisão do dono.

3.8. **Pacotes de sessões:** procedimento vendido em N sessões, com controle de sessões usadas e restantes por paciente. Sem isso o produto não atende metade do nicho de estética declarado na reunião.

   > **Pacote com vários procedimentos (decisão do dono em 29/09/2026):** um pacote tem **nome** e junta **um ou mais procedimentos, cada um com as suas sessões** (ex.: "Harmonização" com Botox 2 sessões + Facelift 1 sessão). O cadastro mostra o **preço avulso** (soma de sessões x preço base de cada procedimento, calculado na hora e nunca gravado; com procedimento sem preço base a soma é dada como incompleta) ao lado do **preço do pacote** (o valor que a clínica define), com o desconto em porcentagem; pacote mais caro que o avulso aparece como acréscimo, nunca escondido. Regras: a **validade é do pacote**, não de cada procedimento; o **mesmo procedimento aparece uma vez só** no pacote; o **saldo vendido é por procedimento**; o preço do pacote **não é distribuído** entre os procedimentos. A sessão continua sendo descontada **só no Compareceu**: o procedimento da consulta casa com o saldo do mesmo procedimento do paciente, dentro da validade, com sessão sobrando, do pacote que vence primeiro (sem validade por último; no empate, o vendido antes). Pacote **já vendido** não muda os procedimentos nem as sessões (para mudar, cria-se um pacote novo); nome, preço, validade e "à venda" continuam editáveis.
3.9. **Bloqueios como entidade própria** (férias, congresso, almoço), criáveis em lote, com opção de impedir encaixe. Nunca agendamento falso.

   > **Onde fica (decisão do dono em 29/09/2026):** a função continua a mesma (entidade própria, em lote para vários profissionais, com opção de impedir encaixe), o lugar mudou: o bloqueio é **ação da Agenda** (Módulo 4). Cria pelo botão "Bloquear horário" da barra ou por "Bloquear este horário" no modal aberto pelo clique num horário vazio, e remove pela faixa do bloqueio na grade. Se já houver consultas no período, a tela avisa e só cria com confirmação explícita; o bloqueio não desmarca nada. A tela própria de bloqueios saiu de Cadastros.

   > **Consulta dentro do bloqueio (02/10/2026):** consulta comum não entra em horário bloqueado (o servidor recusa); encaixe entra só em bloqueio que permite encaixe ("Impedir encaixe" desmarcado).

**Nota (AG1, pedido do dono de 26/10/2026; construída na branch local `agente-completo`; a migration `20261027100000` aplicada e o código publicado em 27/10/2026, com o ok do dono, no merge `dc108fb`: as telas de Cadastros valem para toda clínica, e a prontidão, na Tela 6, nas duas da fase controlada): o cadastro que o agente precisa.** Só o cadastro e a conferência dele, sem IA (quem lê é a AG2, nota do Módulo 2):
- **Unidades (3.6):** endereço estruturado (rua, número, complemento, bairro, cidade, UF e CEP; o endereço em texto passa a ser montado a partir deles, sem o CEP, que fica guardado e não vai à IA), horário de funcionamento por dia da semana (até 4 faixas por dia; dia fechado desmarcado), ponto de referência, estacionamento (a dica sugere "de cortesia", porque "gratuito", "grátis", "de graça" e "sem custo" não passam nas regras: D-22, construída junto com a revisão curta), acessibilidade, link do mapa (guardado: hoje a IA não manda link; pela D-12, decidida pelo dono em 27/10/2026, o sistema passa a mandar o link, e a IA escreve só o endereço, a construir) e observação ao paciente. Os textos que vão ao paciente passam pelas mesmas regras das respostas do assistente.
- **Procedimentos (3.3):** "O que o paciente precisa", uma lista fechada de itens (pedido médico, autorização prévia do convênio, carteirinha do convênio, documento com foto, exames anteriores, acompanhante, chegar antes do horário, idade mínima, avaliação antes do procedimento ou outro), cada um para todos ou só para um convênio, com o texto ao paciente (sem orientação de saúde); um ativo do mesmo tipo por convênio, menos "Outro"; o Salvar da lista é tudo ou nada. E a chave "A IA pode informar o preço e o que o procedimento exige" (D-3, decidida pelo dono em 27/10/2026: ligada por padrão).
- **Profissionais (3.1 e 3.2):** a idade atendida (de e até; em branco, sem limite) e a grade de horários (o intervalo entre os inícios de consulta: 5, 10, 15, 20, 30, 45 ou 60 minutos).
- **Prontidão do cadastro:** na Tela 6, só para administrador, gestor e a equipe Conduzza, o que falta no Cadastro para o assistente atender e marcar (unidade, endereço e horário; profissional sem jornada; procedimento da IA sem quem faça ou sem preço; convênio que não cobre nada; e, só informativo, procedimento sem "O que o paciente precisa"), com o link para a aba certa.

---

### MÓDULO 4. AGENDA
**ICE: I=9, C=9, F=6**

4.1. **Visão Dia com uma coluna por profissional** (mínimo 180px por coluna). Coluna lado a lado só funciona em visão de dia.
4.2. **Visão Semana sempre de um único profissional.**
4.3. **Filtro por especialidade, convênio, procedimento e unidade ANTES do nome do profissional.** A recepção pergunta "quem está livre para dermato pela Unimed", não "abra a agenda do Dr. Fulano".
4.4. Arrastar e soltar para remarcar, com confirmação e disparo opcional de aviso ao paciente.

   > **Remarcação pedida pela IA (AG4; construída na branch local `agente-ag4` e publicada em 28/10/2026, com a migration `20261028100000` aplicada e o código no merge `0d9b7d5`; D-10 decidida pelo dono em 27/10/2026, e D-27, D-28, D-29 e D-32 pendentes, construídas com a recomendação; Módulo 2, nota da AG4):** quando a IA remarca, a consulta não se move: nasce uma consulta **nova**, pendente e ligada à antiga, que aparece em "Pendente de você" como "Remarcação pela IA", com o "de" e o "para". **Aprovar** cancela a antiga ("Cancelado pelo paciente", mesmo que o horário dela já tenha passado: cancelar não é marcar falta, e a tela avisa para conferir se o paciente compareceu), oferece o horário dela à lista de espera, se ainda for futuro, e manda o aviso de remarcação ao paciente, com a caixa marcada; com a antiga já atendida ou com a falta marcada, a aprovação não acontece, e a equipe recusa e fala com o paciente. **Recusar** cancela só a nova; a antiga continua marcada, com o pedido de remarcação, e a conversa volta para a equipe avisar o paciente. **Enquanto a remarcação espera** (D-32), a antiga não se move: o "Remarcar" e o arrastar ficam desabilitados com a dica "Aprove ou recuse a remarcação pedida pela IA antes de mover esta consulta.", e o banco recusa mudar o horário, a duração, o profissional ou a unidade dela.

4.5. **Status com autoria e canal explícitos:**
   - Agendado
   - Aguardando confirmação
   - Confirmado pelo paciente via WhatsApp
   - Confirmado pela recepção
   - **Aguardando na recepção (check-in)**
   - **Em atendimento**
   - Compareceu
   - Cancelado pelo paciente
   - Cancelado pela clínica
   - Faltou (no-show)

   Falta é sempre ação explícita, nunca inferida pelo sistema.
4.6. Encaixe (overbooking controlado) com marcação visual distinta.
4.7. **Busca de primeiro horário disponível com reserva temporária (hold).** Quando a IA oferece um horário ao paciente, o slot fica reservado por N minutos (padrão de 10). Sem isso, a IA oferece um horário, o paciente demora 40 segundos, a recepcionista marca outro paciente no mesmo slot e a clínica tem dois pacientes no mesmo horário. Esse erro isolado faz a clínica desligar o agente e não voltar.

   > **Como ficou no E4 (20/10/2026; migration `20261020130000` aplicada na produção e código publicado em 20/10/2026, `0e66cb2`):** a IA reserva por 10 minutos o horário que a pessoa escolheu, e uma reserva viva de outra conversa tira o horário das ofertas da IA. Duas conversas nunca marcam o mesmo horário: o banco trava por profissional (e por recurso) dentro das funções da IA, e a consulta continua protegida pelas travas do banco que impedem duas consultas no mesmo horário do profissional ou do recurso (4.8). **Risco aceito no plano:** a recepção ainda pode marcar por cima de uma reserva da IA (a tela esconde o horário reservado, mas o servidor da Agenda não olha reservas); nesse caso a IA recebe "conflito" ao marcar, não grava nada e oferece outro horário. A IA nunca marca por cima de outra consulta.

4.8. **Verificação de disponibilidade de recurso** (sala, equipamento) no momento da marcação. A trava é do banco e continua valendo; desde 29/09/2026 os recursos não têm tela (ver 3.7).
4.9. Impressão e exportação da agenda do dia.
4.10. **Log de alterações** (quem mudou o quê e quando).

---

### MÓDULO 5. LEADS
**ICE: I=9, C=9, F=8**

**Dor:** *"CRM, mas sem campanha, sem muita complexidade para mexer, somente de dados."*

5.1. Base de leads separada da base de pacientes (decisão da reunião, e está correta).
5.2. **Lista e Kanban do mesmo dado, com toggle preservando o filtro.**
5.3. **Etapas padrão (editáveis):** Novo, Em contato, Aguardando resposta, Agendou, **Compareceu**, Perdido. A etapa Compareceu é o que o produto vende, não pode faltar no funil.

   > **Jornada da clínica (09/09/2026) e o que mudou em 02/10/2026.** As etapas são dados de cada clínica (tela "Jornada", em Configurações; "Jornada e conversões" até 24/11/2026, quando o evento de cada etapa foi para Anúncios e rastreio), e uma etapa pode ter **termos-chave**: quando um termo aparece na mensagem, o contato anda sozinho para a etapa (o termo mais longo vence, só para frente na jornada, nunca entra nem sai de Perdido). Desde 02/10/2026 (pedido do dono), cada etapa diz **quem escreve o termo**: **Paciente** (a mensagem que chega dele; o padrão, e o comportamento de toda etapa que já existia), **Clínica** (o texto ou a legenda de arquivo que a equipe envia pelo Atendimento, ou o que ela escreve no celular conectado) ou **Qualquer um**. A mesma regra vale para os dois lados. Cada mensagem do celular conectado anda o lead uma vez só (a reentrega do provedor não move de novo), e as mensagens da IA e da régua de follow-up não andam o lead por termo da clínica. Também desde 02/10, cada etapa pode ter uma **descrição** de até 140 caracteres, que aparece no Kanban logo abaixo do nome da coluna (nunca no cartão).

   > **Onda 3, o funil de leads (decisões do dono de 21/10/2026; construída, revisada e corrigida; o código foi ao ar antes das migrations `20261023100000` e `20261023110000`, que foram ensaiadas na produção e aplicadas em 22/10/2026, com o ok do dono):** as etapas padrão passam a ser, nesta ordem, **Novo, Aguardando resposta, Em contato, Agendou, Compareceu, Perdido**, e as seis viram etapas de sistema: mudam de nome e de lugar, nunca saem. A ordem entre Novo, Aguardando resposta, Em contato, Agendou e Compareceu é fixa; Perdido e as etapas que a clínica cria vão para qualquer lugar.
   > - **Aguardando resposta muda de sentido:** é o lead que espera a resposta da equipe (antes, pelo exemplo da tela de automações, era a clínica esperando o lead). Quando a IA passa a conversa para a equipe com o paciente esperando resposta (a IA decidiu passar, o filtro de conformidade barrou, um teto ou uma trava parou a IA, 3 minutos sem resposta, falha técnica, IA desligada ou parada e, com a onda 2, a consulta da IA recusada pela equipe), o lead sai de Novo (ou de uma etapa livre antes de Aguardando resposta) e vai para Aguardando resposta. Nunca para trás, nunca paciente e nunca quando alguém já respondeu pelo celular.
   > - **Em contato é a equipe com a conversa:** Assumir, Iniciar conversa, Transferir para um colega e Reabrir levam o lead de Novo ou de Aguardando resposta para Em contato. Devolver para a IA não mexe na etapa.
   > - Aguardando resposta **não tem régua de follow-up** (Módulo 7), e as automações de fluxo da etapa disparam também na entrada pela IA (Módulo 14).
   > - Nas clínicas que já existem, Aguardando resposta vai para logo antes de Em contato e o resto mantém a ordem. Na Salud Care, que tinha excluído Aguardando resposta, ela volta vazia, logo depois de Novo, e "Contato inicial" (a Em contato dela) vira etapa de sistema com o nome que a clínica deu. O dono avisa a clínica.
   > - Lead que escreve para clínica sem IA continua nascendo em Novo.
   > - **Já valem com o código publicado, antes das migrations:** Transferir e Reabrir movem o lead de Novo para Em contato; a tela não deixa Em contato passar de Novo nem de Agendou, nem Agendou trocar de lugar com Compareceu; Aguardando resposta não é oferecida para régua de follow-up.
   >
   > Detalhe no backlog (entrada "Onda 3"), no brief (Telas 4, 7 e 12), na arquitetura (`docs/03`, seção 17) e no modelo de dados (`docs/04`, seção 24).

5.4. **Cartão de lead com no máximo 5 elementos:** nome, telefone, badge de origem, badge de tempo desde o último contato, avatar do responsável. A descrição da etapa e as atividades do lead (02/10/2026) não entram no cartão: ficam no cabeçalho da coluna e no drawer.
5.5. **Badge de tempo com cor, ícone e rótulo:** verde até 4h, âmbar de 4h a 24h, vermelho acima de 24h.
5.6. **Ordenação padrão por próxima ação**, não por data de criação.
5.7. Filtros: origem, etapa, responsável, período, procedimento de interesse.
5.8. Ações em massa: reatribuir, mudar etapa, etiquetar, disparar régua.
5.9. **Motivo de perda obrigatório** (preço, distância, horário, não respondeu, agendou em outro lugar).
5.10. Criação manual de lead.
5.11. **Importação por planilha com captura obrigatória de opt-in.** A tela exige que o gestor declare de onde veio o consentimento antes de permitir qualquer disparo para a base importada.
5.12. Conversão para paciente automática ao criar o agendamento, preservando o histórico do lead.

   > **Desde 02/10/2026:** o lead pode ser movido de etapa, etiquetado, ganhar atividade ou nota interna por uma **automação de fluxo** da clínica (Módulo 14). O drawer do lead ganhou a seção **Atividades** (Módulo 15). O "Mudar etapa" em massa avisa que mover também pode disparar as automações de fluxo da etapa de destino, para cada lead.

---

### MÓDULO 6. PACIENTES
**ICE: I=8, C=9, F=8**

6.1. Ficha com dados cadastrais, convênio, carteirinha, observações.
6.2. **Linha do tempo de agendamentos** com status de comparecimento.
6.3. **Indicadores automáticos:** total de consultas, total de faltas, taxa de comparecimento, dias desde a última consulta, valor total gerado.
6.4. **Etiqueta automática de risco:** 2 ou mais faltas entra em régua de confirmação reforçada.
6.5. **Etiqueta de inativo:** sem consulta há X dias, configurável por especialidade.
6.6. **Saldo de pacote:** sessões contratadas, usadas e restantes. Desde 29/09/2026 (pacote com vários procedimentos, ver 3.8), a ficha mostra **um cartão por venda**, com o nome do pacote, a validade da venda e **uma barra de sessões por procedimento**. A venda escolhe o pacote pelo nome e mostra o que ele inclui; o pacote em andamento (comprado antes do sistema) pede as sessões já usadas **de cada procedimento** e a data de início; o ajuste corrige as sessões usadas de cada procedimento e a validade, com um motivo só; o cancelamento é da venda inteira. A lista de pacientes e o filtro "Com pacote" somam as sessões restantes de todos os procedimentos dentro da validade.
6.7. Vínculo com a conversa do WhatsApp.
6.8. Origem preservada desde o lead.
6.9. **Estado de consentimento visível na ficha** (opt-in ativo, origem do consentimento, data, opção de descadastrar).
6.10. **Não tem prontuário.** Decisão consciente: prontuário puxa responsabilidade de guarda e certificação. Vira argumento de posicionamento: "não substituímos seu sistema, nós enchemos a agenda dele".

   > **Atividades na ficha (02/10/2026):** a ficha do paciente tem o cartão **Atividades**, com todas as pendentes e as últimas 5 concluídas, e cria atividade nova (Módulo 15). Atividade não é prontuário: é o que a equipe precisa fazer (ligar, retornar, conferir), com prazo e responsável.

---

### MÓDULO 7. FOLLOW-UP AUTOMÁTICO DE LEADS
**ICE: I=9, C=8, F=7**

**Dor:** *"Para cada pessoa a gente cria uma automação dentro do n8n."* Não escala.

7.1. **Réguas por etapa do funil**, não por pessoa.
7.2. Editor simples: gatilho, espera, mensagem, condição de parada. Parada automática quando o lead responde, agenda ou é marcado como perdido.
7.3. **Mensagem fixa OU delegada ao agente de IA** (pedido explícito da reunião).
7.4. Janela de envio permitida (não mandar às 23h, respeitar domingo).
7.5. **Alerta de custo:** quantas mensagens a régua dispara por mês e custo estimado.
7.6. **Bloqueio de envio para contato sem opt-in**, com contagem de quantos foram bloqueados.
7.7. Teste de envio para número interno antes de publicar.
7.8. Métricas por régua: enviadas, entregues, respondidas, agendadas, descadastros, custo.

   > **Follow-up e automações de fluxo (02/10/2026):** "quando o lead entrar na etapa, enviar mensagem" continua sendo a régua de follow-up da etapa (passo com espera zero), com janela de envio, autorização, número por tipo e métricas. As **automações de fluxo** (Módulo 14) **nunca** enviam mensagem ao paciente (decisão do dono em 02/10): elas movem de etapa, etiquetam, criam atividade ou deixam nota interna, e a tela delas leva até o follow-up. Mover o lead para fora de uma etapa, por pessoa ou por automação, encerra o follow-up daquela etapa.

   > **Aguardando resposta sem régua (onda 3, decisão D3 do dono, 21/10/2026; migration `20261023100000`, aplicada em 22/10/2026):** a etapa em que o lead espera a resposta da equipe não aceita régua de follow-up: uma mensagem automática da clínica para quem espera gente seria ruim para o paciente e, no canal não oficial, risco de denúncia. A tela não oferece a etapa (como já não oferecia Perdido), a action recusa e, depois da migration, o banco também recusa, venha de onde vier. Nenhuma clínica tinha régua ali em 21/10/2026.

   > **Réguas por etiqueta (onda 4, item 16; pedido do dono em 20/10/2026, decisões D1 a D4 e D6 de 20 e 21/10/2026; construído em 22/10/2026; migration `20261024100000` aplicada e código publicado em 22/10/2026):** a etapa pode ter **mais de uma régua de follow-up**: as **com etiqueta** (por exemplo, uma para os leads com "Psiquiatria" e outra para "Odontologia") e no máximo uma **geral** (sem etiqueta), que vale para quem não tem as etiquetas das outras. As regras:
   > - **Cada lead recebe uma régua só por vez.** Se ele tiver as etiquetas de mais de uma régua, vale a de cima, na ordem que a clínica escolhe ("Subir" e "Descer"); as com etiqueta vêm sempre antes da geral (D2). Quem não tiver nenhuma recebe a geral; se a etapa não tem geral ligada, fica sem régua, e a tela diz quantos leads estão assim.
   > - **A etiqueta conta no lead (Leads) ou em qualquer conversa dele (Atendimento)**, pelo nome, sem diferença de maiúscula e acento (D1). Tirar a etiqueta do lead não tira da conversa: o filtro continua valendo enquanto alguma das duas tiver.
   > - **Uma régua junta as etiquetas** como "qualquer uma" (o lead tem pelo menos uma) ou "todas" (tem todas), com até 10 etiquetas por régua (D6). Com uma etiqueta só, as duas formas são a mesma.
   > - **A etiqueta mudou no meio da sequência:** o lead troca de régua no próximo toque, e o passo que já venceu da régua nova não sai se ele recebeu toque de outra régua da etapa nos últimos 30 minutos (D3). Pode receber, em horas diferentes, as primeiras mensagens das duas réguas.
   > - **Régua com etiqueta desligada não conta:** os leads dela passam para a geral, se ela estiver ligada (D4).
   > - **A régua com etiqueta nasce desligada**, no fim da ordem, com as mensagens e o horário copiados da régua geral da etapa, e só liga com pelo menos uma mensagem (ligada sem mensagem, os leads dela ficariam sem nada, nem a geral).
   > - **Autorização, janela de envio, número por tipo, custo e as paradas** (respondeu, agendou, mudou de etapa) são os de sempre: nenhum caminho novo de envio, e o volume por lead não cresce.
   > - **Uma etiqueta do catálogo da clínica que está no filtro de uma régua não se exclui nem se renomeia** em Configurações (mudar só maiúscula, acento ou espaço passa; a mensagem diz para trocar a etiqueta em Automações antes), porque o filtro deixaria de valer em silêncio.

---

### MÓDULO 8. CONFIRMAÇÃO DE CONSULTA
**ICE: I=10, C=9, F=7**

8.1. **Régua configurável por clínica.** Padrão sugerido `[PREMISSA]`: 72h, 24h e 3h antes. Não há benchmark que defina o número ideal de toques.
8.2. **Régua diferente por procedimento.** Procedimento com preparo recebe mais toques e a orientação junto. Justificativa: colonoscopia tem 41,3% de no-show contra 2,1% da média de exames no mesmo estudo.

   > **Régua vinculada (decisão do dono em 29/09/2026):** a régua de confirmação e a régua pós falta (8.8) podem ser vinculadas a **um médico, a uma especialidade ou a um procedimento**, um vínculo só por régua. Sem vínculo, é a **régua geral**. A especialidade é escolhida da lista das especialidades que os profissionais ativos já têm. Quando mais de uma régua ligada vale para a consulta, **a mais específica vence**: procedimento, depois médico, depois especialidade, depois a geral. Régua desligada não conta, e a consulta cai para a próxima que vale para ela. Dentro do mesmo nível, a reforçada (8.3) vence a comum para o paciente com histórico de falta. Se a régua que vale para a consulta muda no meio da sequência (troca de médico, régua mais específica ligada depois), os toques pendentes da régua antiga não saem.
8.3. **Régua reforçada automática para paciente com histórico de falta.**
8.4. **Template com botões de resposta rápida: Confirmar, Remarcar, Cancelar.** Não é estética, é margem: o toque no botão abre a janela de 24h e zera o custo do resto da conversa.
8.5. Resposta do paciente atualiza o status da agenda com autoria registrada.
8.6. **Cancelou pelo botão, dispara a lista de espera na hora** (Módulo 9).

   > **Cancelar pela IA e o "Manter o horário" (AG4; construída na branch local `agente-ag4` e publicada em 28/10/2026, no merge `0d9b7d5`; Módulo 2, nota da AG4):** o cancelamento que a IA faz pela conversa é a mesma transição do botão "Cancelar" do toque (8.4 a 8.6): "Cancelado pelo paciente", a reoferta à lista de espera e as confirmações automáticas paradas, com a IA como autora na trilha; ele tem a mais o prazo da clínica e a confirmação conferida. O botão do toque não muda: continua sem prazo (D-33, a contradição apontada ao dono). Na remarcação pedida pela IA, a consulta antiga ganha o mesmo pedido de remarcação do botão "Remarcar" ("Pediu para remarcar"), e as confirmações automáticas dela param. Enquanto a remarcação da IA espera a equipe na Agenda, o **"Manter o horário"** do painel de confirmações não muda nada e avisa "Há uma remarcação pedida pela IA esperando aprovação na Agenda." (manter voltaria a pedir a confirmação do horário antigo enquanto o paciente espera o novo); depois da recusa, ele volta a valer, e a confirmação automática da antiga volta junto.
8.7. **Painel de confirmações do dia seguinte:** confirmados, pendentes e cancelados, com botão de ligar ou cobrar manualmente. Primeira tela que a recepcionista abre de manhã.
8.8. **Régua pós falta (recuperação ativa):** paciente que faltou recebe contato automático em D+0 e D+2 oferecendo remarcação. Usa a mesma máquina de régua, custo marginal quase zero, e é o que impede o relatório de eficácia de mostrar falta sem ação associada. Desde 29/09/2026 também aceita régua vinculada a médico, especialidade ou procedimento, com a mesma precedência da confirmação (ver 8.2).
8.9. Envio de orientação de preparo junto com a confirmação.
8.10. **Relatório de eficácia:** taxa de confirmação, no-show antes e depois, consultas recuperadas, receita recuperada. É a ferramenta de renovação do contrato.

---

### MÓDULO 9. LISTA DE ESPERA E REOFERTA
**ICE: I=9, C=7, F=7**

Não foi citada na reunião. Entra no V1 porque é o recurso de maior ROI da lista e porque a máquina de régua já está construída.

9.1. Fila por profissional e por procedimento, com preferência de turno e dias. Na entrada pela IA, a fila guarda também o pagamento declarado (particular ou convênio), e a entrada só vale para os vínculos que a IA marca (D-37).
9.2. **Reoferta automática ao cancelar:** dispara para os N primeiros, e o primeiro que responder leva o horário.
9.3. Janela de resposta configurável (padrão de 30 minutos) antes de passar adiante.
9.4. Entrada na fila pela IA, na conversa com o paciente, ou pela recepção.

   > **A lista de espera pela IA (AG5; aplicada na produção em 05/11/2026, às 14:18, com o ok do dono, e publicada no merge `29544cf`; D-11 decidida pelo dono em 27/10/2026, e D-37, D-39, D-41, D-45, D-46 e D-47 aprovadas como recomendadas em 04/11/2026; Módulo 2, nota da AG5):** a entrada pela IA (9.4) nasce na conversa, com a confirmação da pessoa numa mensagem nova, e vai para a fila como as outras, no fim do grupo dela. A entrada passa a guardar quem a criou (a recepção ou o assistente) e, na do assistente, a conversa e o pagamento declarado (particular ou o convênio). **Na reoferta (9.2; D-37),** a entrada da IA só recebe a oferta de um horário pelo pagamento que declarou e com o profissional e o procedimento que o assistente marca, e fica fora da onda enquanto a pessoa tem consulta futura do mesmo procedimento (o SIM viraria a segunda consulta; se ela marcou depois de a oferta sair, o SIM ouve a recusa educada de sempre, "Poxa, esse horário não está mais disponível. Você continua na nossa lista de espera e a gente avisa quando abrir outra vaga.", que não vale para ela enquanto tiver a consulta: o texto próprio é decisão do dono). As entradas da recepção ficam exatamente como hoje (o convênio do cadastro, senão o particular). **O SIM marca a consulta direto (D-45),** como hoje, sem a aprovação da equipe que a consulta marcada pela IA tem (D-2), e sem os dados para marcar (D-46). **Na conversa com o assistente (D-39),** o SIM e o NÃO QUERO continuam com o sistema, e quem responde outra coisa à oferta recebe uma vez o lembrete fixo (Módulo 2, nota da AG5). **Na Lista de espera,** a entrada da IA leva o selo "Pela IA", o pagamento declarado e "Abrir conversa" (para quem vê todas as conversas do Atendimento); ela não se edita (Remover e reordenar valem; para mudar, a recepção remove e adiciona de novo), e a recepção continua adicionando como antes, sem pagamento declarado. **Contradições apontadas ao dono, sem mudar nada sozinho:** a 9.1 (fila por profissional e por procedimento, com turno e dias) não tem pagamento, e a D-37 estende o modelo; a 9.4 fala de entrada "pelo próprio paciente na conversa", e a AG5 entrega a entrada pela IA na conversa (outra via não existe); e a consulta do SIM nasce marcada (D-45), enquanto a consulta marcada pela IA nasce pendente (D-2).
9.5. **Métrica no dashboard:** horários recuperados no mês e receita associada.

---

### MÓDULO 10. DASHBOARD E ATRIBUIÇÃO DE ORIGEM
**ICE: I=8, C=8, F=7**

10.1. **Captura automática de origem** pelo anúncio de clique para WhatsApp da Meta, por parâmetro do link click-to-WhatsApp, pelo clique rastreado no site da clínica (anúncio do Google, 10.13), mensagem pronta do link (até a onda 5, "mensagem padrão do anúncio"; 10.14), palavra-chave na primeira mensagem, ou pergunta da IA como último recurso. Precedência: o anúncio da Meta vence o código do link, que vence o clique do site, que vence a mensagem pronta do link, que vence a palavra-chave. Depois de gravada, a origem não muda mais. Os links da própria clínica (bio do Instagram, perfil no Google, QR code, parceiro) são cadastrados como origens em Configurações (10.14 e 11.16, onda 5).
   - **Anúncio da Meta (Click-to-WhatsApp)** (decisão do dono D3 em 04/10/2026, "tire realmente da Meta"; construído e publicado em 04/10/2026): o canal do WhatsApp entrega o clique e o id do anúncio, nunca o nome da campanha nem o do conjunto. O lead nasce com canal Tráfego pago, origem Meta, a plataforma (Facebook ou Instagram) quando o canal informar, e método "Anúncio de clique para WhatsApp". A campanha e o conjunto são buscados na conta de anúncios da clínica (11.14) pelo id do anúncio, inclusive o anúncio sem gasto lido, arquivado ou apagado. Eles **nunca** são gravados como texto no contato: a fonte única é o mapa de anúncios da clínica, casado pelo id. Sem conta de anúncios e token de leitura configurados, o lead mostra "Campanha da Meta ainda não identificada". Não há cadastro manual de campanha (decisão D1 do dono, 04/10/2026).
   - A origem de anúncio só é gravada com prova de anúncio: o canal informou que é anúncio ou, sem essa informação, veio o id do clique. O clique numa publicação (post) com botão de WhatsApp não vira Tráfego pago e fica sem origem. O contato que já tem origem (manual, importação ou código de link) fica como está.
   - **Google Ads:** a mensagem do WhatsApp não traz marca nenhuma do anúncio do Google. Resposta do dono em 04/10/2026: o anúncio do Google leva ao **site** da clínica, e a origem e a campanha têm de vir do próprio Google, sem cadastro manual. O caminho é o clique rastreado pelo site (10.13; construído em 04/10/2026, ainda não aplicado no banco nem publicado). Sem a linha do site, ou com o rastreio desligado, o lead do Google só ganha origem pelos caminhos de texto acima. O nome da campanha e o investimento do Google dependem da conexão com o Google Ads (backlog, entrada "Origem e campanha do Google Ads", F2), que espera decisões do dono.
10.2. **Taxonomia enxuta, padrão HubSpot e não GA4** (o GA4 tem 19 canais fixos e métricas de site inúteis para clínica): Tráfego pago, Busca orgânica, Redes sociais, Doctoralia e diretórios, Indicação de paciente, Retorno, Offline, Direto.
10.3. Detalhamento por campanha quando o parâmetro vier no link. No anúncio do Google que leva ao site, o número da campanha vem do próprio clique (o `gad_campaignid` que o Google acrescenta ao endereço, ou o sufixo de URL final que a clínica põe no Google Ads, que vence quando os dois vêm), e o lead mostra "Campanha do Google {número}" até a conexão com o Google Ads trazer o nome (10.13).
10.4. **Funil visual:** Leads, Agendamentos, Comparecimentos, com taxa entre etapas.
10.5. **Faixa de 4 indicadores:** Leads no período, Agendamentos, Comparecimentos, Taxa de lead para comparecimento.
10.6. **Barras horizontais por canal, ordenadas por volume.** Proibido pizza, rosca, barra empilhada, medidor e 3D, que a NN/g classifica como ruído e que estão entre os gráficos com maior taxa de erro de leitura.
10.7. Tabela com dimensão primária trocável por dropdown.
10.8. **Bloco de desempenho da IA:** conversas atendidas, percentual resolvido sem humano, tempo médio de primeira resposta, escalonamentos, agendamentos feitos pela IA.
10.9. **Bloco de custo:** mensagens enviadas, custo do mês, comparação com o teto.
10.10. Comparação com o período anterior.
10.11. Exportação em CSV e PDF.
10.12. **Investimento em anúncio e custo por lead** (escopo decidido pelo dono em 29/09/2026; construído e publicado em 03/10/2026 na Fase 4 das métricas). O investimento é lido sozinho da conta de anúncios da Meta da clínica (11.14): por anúncio e por dia, mais o total da conta por dia.
   - **Quando lê:** uma vez por dia, a partir das 06:00 no fuso da clínica; logo depois de um teste de leitura que dá certo; e quando administrador ou gestor pede "Atualizar agora" em Configurações (no máximo um pedido a cada 10 minutos). Cada leitura regrava os últimos 30 dias, porque a Meta ainda ajusta o gasto até 28 dias depois. A primeira leitura, a de uma conta nova e a da volta depois de mais de 30 dias parada leem 60 dias (backlog D4; o dono manteve assim em 04/10/2026).
   - **Fuso:** os dias do investimento são os da conta de anúncios, que é como a Meta entrega. Quando o fuso da conta tem outro horário que o da clínica, a tela avisa.
   - **Ligação com o lead só por identificador, nunca por nome:** o anúncio de onde o lead veio (capturado do clique no anúncio Click-to-WhatsApp) e, sem ele, o id da campanha. A campanha de cada anúncio vem dos dados da própria Meta: da leitura do investimento e, desde 04/10/2026, também da consulta do anúncio pelo id (10.1), que cobre o anúncio sem gasto lido. O primeiro anúncio vence: um clique seguinte em outro anúncio não muda a campanha do lead. O lead que chega por link com código ou palavra-chave não é ligado ao investimento e entra em Campanhas como campanha fora da Meta, sem investimento (backlog D1: o dono decidiu em 04/10/2026 que não haverá cadastro manual de campanhas).
   - **Custo por lead** = investimento total da conta no período ÷ leads de anúncio do período, isto é, os que chegaram com o clique do anúncio ou com o id do anúncio ou da campanha (backlog D2; o dono manteve assim em 04/10/2026; trocar o divisor é trocar uma constante). Desde as métricas certas (10.16), o divisor é o grupo **Meta Ads** do painel por origem (10.15), o mesmo número do seletor Origem, e a tela diz "leads do Meta Ads". Só há número quando o período inteiro foi lido e a conta é em real; senão a tela diz "Ainda não medido" e o porquê. Conta em outra moeda nunca é convertida.
   - **Tabela de campanhas:** por campanha da Meta, investimento, leads, custo por lead, agendados e conversão; desde as métricas certas (10.16), também compareceram e, só para administrador e gestor, custo por consulta realizada; desde a venda pela Jornada (10.17), também Vendas e Valor das vendas, só para administrador e gestor. A campanha da clínica que não é da Meta (nome digitado ou importado) conta leads, sem investimento. Embaixo, as linhas de conferência: o investimento que não casou com lead nenhum, os leads sem campanha e os leads de anúncio sem campanha reconhecida.
   - **Valores em reais só para administrador e gestor**, no banco e na tela. As contagens de leads são as mesmas para todo papel.
   - Ler o investimento não envia dado de paciente à Meta: a leitura só pede números da conta de anúncios.
   - **Origem gravada do lead de anúncio** (backlog D3, respondida pelo dono em 04/10/2026; construída e publicada em 04/10/2026): o lead de anúncio ganha canal Tráfego pago, origem Meta, plataforma quando o canal informar e método "Anúncio de clique para WhatsApp" (10.1), e passa a contar em Tráfego pago na Origem dos leads e no detalhe por canal. Os contatos que já tinham chegado com o clique do anúncio (8 de uma clínica) foram corrigidos uma vez, sem plataforma, quando a mudança foi aplicada no banco.
   - **Google** (04/10/2026): o lead do clique no site (10.13) **não** entra no divisor do custo por lead da Meta, porque o Google nunca grava o clique, o anúncio nem a campanha da Meta no contato. Resposta do dono em 04/10/2026: o investimento do Google entra no custo por lead **separado por plataforma**; é a F2 do backlog (conexão com o Google Ads), que depende de decisões do dono e ainda não foi construída. Até lá, Resultados não muda: o lead do Google conta em Tráfego pago na Origem dos leads e, em Campanhas, entra em "Leads sem campanha".
10.13. **Clique rastreado pelo site (anúncio do Google)** (pedido do dono em 04/10/2026: o anúncio do Google leva ao site da clínica, e a origem e a campanha vêm do Google, sem cadastro manual; construído em 04/10/2026, migration ainda não aplicada e nada publicado; backlog, entrada "Origem e campanha do Google Ads", F1). Não usa credencial nenhuma do Google.
   - **Como funciona:** a clínica liga o rastreio em Configurações (11.15) e cola uma linha de script em todas as páginas do site. A linha só age em visita que veio de anúncio do Google (o endereço traz `gclid`, `gbraid`, `wbraid`, `gad_source`, `gad_campaignid` ou o sufixo `cz_campanha` e `cz_grupo`); o sinal vale também nas páginas seguintes e, por decisão do dono de 17/11/2026 ("7 dias"), fica guardado no navegador de quem visita por 7 dias (antes valia só enquanto a aba estivesse aberta): quem clica no anúncio, fecha a aba e volta em até 7 dias para chamar no WhatsApp continua com a origem. Visita nova com sinal no endereço substitui o guardado, como já era dentro da aba; passados os 7 dias, o guardado é ignorado e apagado; em navegador que não deixa guardar (privado, bloqueio), o sinal vale só na aba, como antes. No toque no botão do WhatsApp do site (link `wa.me` seguido do número, `api.whatsapp.com/send`, `web.whatsapp.com/send` ou `whatsapp://send`), ela acrescenta ao texto da mensagem um código novo por clique, no mesmo formato do código do link (" [#K7Q2MX]"), e avisa o sistema. Botão sem texto pronto leva "Olá! [#código]" (texto provisório, a confirmar pelo dono). Texto que já tem um código do link não é tocado: o código do link vence. A pessoa vai direto ao WhatsApp, sem passar por endereço do Conduzza: se o sistema estiver fora do ar, só a atribuição se perde. O endereço do Conduzza nunca vai no anúncio.
   - **Quando a mensagem chega com o código:** o contato ganha canal Tráfego pago, origem Google, método "Clique no site" e o número da campanha e o do grupo de anúncios do Google, quando o clique os trouxe. Meio e campanha em texto ficam vazios; o nome da campanha só chega com a conexão com o Google Ads.
   - **Regras:** cada código vale **7 dias**, só na mesma clínica, e serve uma vez só (uma mensagem encaminhada com um código já usado não casa). O anúncio da Meta e o código do link vencem o clique do site. Quem já tem origem, ou já tem sinal de anúncio da Meta, só ganha o vínculo com o clique, e a origem não muda. Contato antigo ainda sem origem ganha a do clique numa mensagem posterior com o código. Clique que não serve (rastreio desligado, aviso que não chegou, limite, mais de 7 dias) segue a precedência de sempre: no contato novo, a mensagem pronta do link (comparando o texto também sem o código) e depois a palavra-chave. Se o banco falhar ao casar o código, a origem fica vazia.
   - **Se a pessoa apagar o código antes de enviar**, o lead chega sem a origem do Google (vale a precedência de sempre e, sem outro sinal, fica sem origem), e a recepção pode preencher depois. O rastreio nunca grava uma origem errada. (Preencher a origem à mão no lead que chegou sem ela ainda **não existe**: a origem só se escolhe no "Novo lead". Decisão P17-7 do dono, 21/10/2026: fica para depois da onda 5.)
   - **Anúncio da Meta e UTMs (decisão do dono de 16/11/2026, etapa 2 do plano "Rastreio completo"; migration `20261116110000`, aplicada e código publicado em 16/11/2026):** o mesmo script, no mesmo endereço, passa a agir também na visita que chega de **anúncio da Meta que leva ao site** (o `fbclid` que a Meta põe no endereço e o número do anúncio, `cz_anuncio`, que vem dos parâmetros de URL que a tela mostra para colar no anúncio: `utm_source={{site_source_name}}&utm_medium={{placement}}&utm_campaign={{campaign.name}}&utm_content={{ad.name}}&cz_anuncio={{ad.id}}`) e na visita com **UTM** (link da bio, e-mail). Sem nenhum sinal, continua sem fazer nada. Na página seguinte, ou numa visita nova dentro dos 7 dias em que o sinal fica guardado (decisão do dono de 17/11/2026), só a família de sinal que veio no endereço troca (Google, Meta ou UTM): um link interno com UTM não apaga o clique do anúncio. Quando a mensagem chega com o código, o lead sem origem ganha: com sinal do Google, o de sempre; com o número do anúncio (`cz_anuncio`), ou com `fbclid` junto de UTM de anúncio (cpc, ppc e afins), Tráfego pago, Meta, a plataforma (Facebook ou Instagram, pela `utm_source`) e o anúncio, com a campanha e o conjunto vindos da Meta como no anúncio que abre o WhatsApp; só com `fbclid`, Redes sociais, com a origem pela `utm_source` ou, sem ela, facebook ou instagram (decisão do dono de 17/11/2026, migration `20261117100000`: a Meta põe o `fbclid` também em clique de post, de bio e de mensagem, então sozinho ele não prova anúncio; antes virava Tráfego pago, Meta); só com UTMs, o canal pela `utm_medium` (cpc, ppc e afins: Tráfego pago; organic: Busca orgânica; social ou fonte de rede social: Redes sociais; o resto: Direto) e a origem, o meio e a campanha pelas UTMs. O método continua "Clique no site". O `fbclid` do clique usado vai no evento de conversão da Meta (quando a clínica liga o envio) e é apagado 90 dias depois do clique.
   - **Privacidade:** o clique guarda só o código, os identificadores do Google (gclid, gbraid e wbraid) e, desde 16/11/2026, o da Meta (fbclid), o número do anúncio e as UTMs, o número da campanha e do grupo e o endereço do site (só o domínio), nunca IP, navegador ou a página visitada. Os cliques só o sistema lê. Clique não usado é apagado 1 dia depois de vencer (8 dias depois do clique); no clique usado, gclid, gbraid e wbraid são apagados 90 dias depois do clique (recomendação da crítica de 04/10/2026, a confirmar pelo dono). Nada é enviado ao Google ainda: a D6 foi respondida em 16/11/2026 e a devolução da conversão pelo gclid é a etapa 6 do plano "Rastreio completo" (`docs/05`).
   - **Limites por clínica:** 30 cliques por minuto e até 2.000 cliques ainda não usados guardados; cheio, sai o que vence primeiro.
   - **Limitações conhecidas:** botão que abre o WhatsApp por JavaScript, link curto do WhatsApp Business (`wa.me/message/...`) e encurtadores não recebem o código; texto pronto do botão com uma hashtag que parece código (como "#agendar") também não, porque é tratado como código do link; no iPhone pode não vir gclid (fica o `gad_campaignid`); site que recusa parâmetro desconhecido no endereço; que o `gad_campaignid` seja igual ao número da campanha no Google Ads ainda precisa ser conferido no primeiro clique real.
10.14. **Origem pelo link da clínica: bio do Instagram, perfil no Google, QR code, parceiro** (pedido do dono em 20/10/2026, depois da segunda reunião com o Victor: "Link da bio, ele tá vindo aqui sem atribuição porque é tipo, ele vem tipo uma mensagem padrão"; decisões do dono de 21/10/2026, P17-1 a P17-8; onda 5, item 17; construída, revisada e corrigida em 21/10/2026; a migration `20261025100000` foi **aplicada** e o código **publicado** em 22/10/2026; backlog, entrada "Onda 5").
   - **O que é:** o lead que chega por um link da própria clínica, sem anúncio e sem o site, não tinha como ganhar origem. A clínica cadastra cada link como uma **origem**, em Configurações, aba **Origem dos leads** (11.16). A origem diz o canal (os 8 da 10.2), a origem e o detalhe (por exemplo, "Redes sociais, Instagram (Bio)") e, se quiser, uma campanha, e reconhece o lead por pelo menos um destes jeitos:
     - **Mensagem pronta do link:** o texto que aparece escrito no WhatsApp quando a pessoa toca no link. Vale quando a primeira mensagem de um contato novo é esse texto inteiro (sem diferença de maiúsculas, acentos, espaços repetidos e caracteres invisíveis).
     - **Código no link** (P17-3: oferecido e ligado por padrão ao criar): o texto do link ganha um código como " [#K7Q2MX]" no fim. O código reconhece também quem já era contato e ainda não tinha origem, e quem apagar o código ainda é reconhecido pela mensagem pronta. Ele nasce com a origem e nunca muda, para o link publicado continuar valendo.
     - **Palavra-chave na primeira mensagem** (até 20): vale para qualquer primeira mensagem de contato novo que a tenha; vence a mais longa e, no empate, a origem cadastrada primeiro. A tela avisa que palavra comum (consulta, agendar) marcaria leads que não vieram do link.
   - **A precedência não muda** (10.1): o anúncio da Meta vence o código do link, que vence o clique do site (10.13), que vence a mensagem pronta, que vence a palavra-chave. A origem gravada nunca muda, para ninguém.
   - **Caracteres invisíveis:** o texto pronto do link de outra ferramenta pode chegar com centenas de caracteres invisíveis no meio (na Salud Care, 7 leads de 09 a 20/10/2026 com 263 a 267 deles, muito provavelmente o código da outra ferramenta). Sem tirá-los, nem a mensagem pronta cadastrada reconheceria esses leads. A comparação passa a ignorar os caracteres invisíveis de formatação e as marcas (acentos e os modificadores de emoji). A mesma comparação vale para o termo-chave da jornada (5.3) e para a busca das mensagens padrão no Atendimento (1.11). O termo-chave que, sem esses caracteres, fica com menos de 2 caracteres (o emoji de tecla do número 1 viraria só "1") não move ninguém, e a tela da jornada recusa salvar.
   - **Travas contra origem errada para sempre** (P17-4, no banco e na tela): a mensagem pronta tem de 15 a 1.000 caracteres e pelo menos 3 palavras (uma saudação curta, como "Bom dia", marcaria leads que não vieram do link, e na produção as primeiras mensagens repetidas são saudações); a palavra-chave, de 4 a 40 caracteres; o nome, de 2 a 120; pelo menos um jeito de reconhecer. Duas origens ativas com a mesma mensagem pronta não podem existir (só a primeira reconheceria); a palavra-chave repetida em outra origem só avisa. **Até 50 origens ativas por clínica** (P17-8).
   - **Link rastreado (decisão do dono de 16/11/2026, "igual no q5"; etapa 3a do plano "Rastreio completo"; migration `20261116120000`, aplicada e código publicado em 16/11/2026):** cada origem com mensagem pronta ganha um endereço do Conduzza, `<endereço>/l/<código público>` (8 caracteres, sorteado ao criar a origem, único no sistema), que é o recomendado para a bio, o QR Code e os anúncios. O endereço é o domínio curto dos links, quando configurado (`LINK_BASE_URL`), ou o do sistema; a rota responde nos dois. Ao tocar no link, o sistema grava o clique com o que veio no endereço (UTMs e os identificadores de clique do Google e da Meta, se houver; o toque na bio sem nada também grava), conta o clique do dia e manda a pessoa para o WhatsApp da clínica com a mensagem pronta e um **código por clique** no fim (`[#K7Q2MX]`). Quando a mensagem chega com esse código, o lead sem origem ganha a **origem cadastrada** (canal, origem, detalhe e campanha da origem; método "Link com código"); as UTMs ficam no clique, como detalhe, e o número do anúncio da Meta, se veio, vai para o lead (a campanha chega pela Meta). Nesta entrega o link usa um número só: o principal da clínica, ou outro conectado se o principal caiu (o rodízio entre números é a etapa 3b). Robô e prévia de link (WhatsApp, Facebook, Slack, buscadores) vão ao WhatsApp sem contar clique; o navegador de dentro do Instagram conta. Se o clique não puder ser gravado (limite de 30 por minuto por clínica, falha), a pessoa segue para o WhatsApp com o código fixo da origem, que continua valendo. Link desativado, sem mensagem pronta, que não existe, ou clínica sem número: a página "Este link não está disponível", nunca um erro. Com o banco sem resposta não há como saber o número: a pessoa vê a mesma página (o plano de 16/11/2026 dizia que ela iria ao WhatsApp; corrigido na revisão de 17/11/2026). Pedido de pré-carregamento do navegador ou do aplicativo do anúncio (cabeçalhos `Purpose`, `X-Purpose`, `Sec-Purpose` ou `X-Moz` com prefetch, preview ou prerender) segue ao destino sem contar clique, como o robô. A tela mostra, em cada origem, o link rastreado, "Copiar link rastreado" e a contagem "N cliques e M leads nos últimos 30 dias". Privacidade: como no clique do site, sem IP, navegador e página visitada.
   - **Rodízio entre números (etapa 3b do mesmo plano; migration `20261116130000`, aplicada e código publicado em 16/11/2026):** em "Escolher números", no bloco do link rastreado, administrador e gestor marcam para quais números de WhatsApp da clínica o link manda, cada um com um peso de 1 a 10 (peso 2 recebe o dobro de peso 1). Sem nenhum marcado, vale o número principal. O link distribui as pessoas pelo peso, só entre os números conectados (se todos caírem, vai para um deles do mesmo jeito; se nenhum escolhido existir mais, valem os números da clínica). Quem já tocou no link volta sempre para o mesmo número, por 90 dias, por um cookie que guarda só qual número foi (nada da pessoa). Robô e prévia de link não entram na conta.
   - **Quando a pessoa apaga o código (etapa 3d do mesmo plano; migration `20261116140000`, aplicada e código publicado em 16/11/2026):** se a mensagem que chega é a mensagem pronta de uma origem (ou tem a palavra-chave dela) e existe um único clique do link dessa origem, no mesmo número, nos últimos 10 minutos, o clique fica ligado ao lead (com as UTMs e o anúncio). Se é um contato novo, sem nenhum sinal de origem, e existe um único clique de link no número que recebeu a mensagem nos últimos 10 minutos, o lead ganha a origem do link marcada como provável (método "Link rastreado (provável)"), contada à parte e sem ir para a Meta como clique de anúncio. Com dois ou mais cliques na janela, o lead fica sem origem: na dúvida, vazio.
   - **Código invisível (etapa 3c do mesmo plano, publicada desligada em 16/11/2026):** em vez do `[#K7Q2MX]` à vista no fim da mensagem pronta, o código do clique pode ir escondido em caracteres invisíveis logo depois da primeira palavra: a pessoa vê só a frase. O sistema sempre lê o código escondido (e o tira do texto antes de gravar a mensagem na conversa), mas o link só passa a escondê-lo depois de um teste com celular real pelo número conectado, porque o WhatsApp pode cortar caracteres invisíveis. Para testar sem ligar para todo mundo: abrir o link com `?cz_invisivel=1` no fim. Mensagem pronta de uma palavra só continua com o código à vista.
   - **Avisar a Meta no clique (etapa 3e do mesmo plano; migration `20261116150000`, aplicada e código publicado em 16/11/2026):** cada origem tem a chave "Avisar a Meta no clique", desligada por padrão e que só liga com o Pixel e o envio de conversões ligados na aba Anúncios da Meta. Com ela, quem toca no link passa por uma página ("Abrindo o WhatsApp...", com o link "Se não abrir, toque aqui") que avisa o Pixel da clínica e segue para o WhatsApp em até 1,5 segundo; o mesmo aviso vai pelo servidor, e a Meta conta uma vez só. Serve para link usado em anúncio. O IP e o navegador de quem tocou vão só para a Meta, nesse aviso, e não ficam guardados no sistema (decisão do dono de 16/11/2026). Robô e prévia de link não geram aviso.
   - **Faturamento e retorno por campanha (etapa 5 do mesmo plano; regra confirmada pelo dono; migration `20261116160000`, aplicada e código publicado em 16/11/2026):** em Resultados, a tabela Campanhas mostra, só para administrador e gestor, quanto os leads de cada campanha que chegaram no período já renderam (as consultas com comparecimento deles, pelo mesmo preço do cartão de faturamento) e quantas vezes isso paga o investimento ("3,5x"). Sem comparecimento, sem investimento, campanha fora da Meta ou investimento não medido aparecem escritos, nunca como zero. A exportação leva as duas colunas.
   - **Conversões para o Google Ads, por arquivo (etapa 6A do mesmo plano; migration `20261116170000`, aplicada e código publicado em 16/11/2026):** em Resultados, o menu "Exportar" ganha, só para administrador e gestor (os outros papéis veem o item desabilitado, com o motivo), "Conversões para o Google Ads (CSV)". O arquivo traz, do período escolhido na tela, cada conversão registrada (a etapa da jornada com evento) de quem chegou por anúncio do Google: o identificador do clique (GCLID), o nome da conversão (a chave da etapa, por exemplo `compareceu`), a hora no fuso da clínica, o valor, a moeda e o número da conversão (para o Google não contar duas vezes). A agência sobe o arquivo no Google Ads, em conversões importadas de cliques, e precisa ter lá uma ação de conversão com o mesmo nome da etapa. Nenhum dado de paciente vai no arquivo. O arquivo do Google só aceita o GCLID: o clique de iPhone que veio só com `gbraid` ou `wbraid` fica de fora e a tela diz quantos foram. O GCLID é apagado 90 dias depois do clique, então conversão mais antiga não sai. Cada exportação fica na trilha de auditoria. O envio automático (6B, pela Data Manager API do Google) depende dos passos do dono no Google.
   - **QR Code do link rastreado (etapa 4 do mesmo plano, publicada em 16/11/2026):** "Ver QR Code" abre o código do link rastreado da origem, para panfleto e recepção, com "Baixar PNG". Quem aponta a câmera abre o WhatsApp da clínica com a mensagem pronta, e a leitura conta como clique da origem. O código é gerado no navegador (nenhum serviço de fora vê o link) e é sempre preto no branco, nos dois temas.
   - **Link direto do WhatsApp (era "Link para a bio" até 16/11/2026):** a tela monta o link do WhatsApp com um dos números da clínica, a mensagem pronta e o código (`https://wa.me/<número>?text=<mensagem> [#CÓDIGO]`), mostra o texto que vai aparecer no WhatsApp e copia o link.
   - **Testar uma mensagem:** colar a primeira mensagem de um lead e ver qual origem ele ganharia, pela mesma decisão da ingestão, sem gravar nada. Não há prévia de quantos leads antigos teriam casado (P17-5 b).
   - **Campanha:** a campanha digitada na origem aparece em Resultados como campanha fora da Meta, sem investimento. A origem não se liga a campanha nem a investimento da Meta (D1 de 04/10/2026).
   - **Desativar ou excluir** uma origem não muda os leads que já chegaram: o contato guarda a origem gravada, não a regra. Desativada, ela para de reconhecer; excluída, o código dela deixa de ser reservado.
   - **O método no lead** passa a se chamar **"Mensagem pronta do link"** (P17-2). Era "Mensagem padrão do anúncio", que se confundia com as Mensagens padrão do Atendimento e não serve ao link da bio, que não é anúncio.
   - **Fora desta onda (decisões do dono de 21/10/2026):** a prévia antes de salvar (P17-5 b); dar a origem aos leads que já chegaram sem ela (P17-6 c: os 7 leads da Salud Care só por operação, com o ok do dono, depois que a clínica cadastrar o texto do link; nada disso foi feito); preencher a origem à mão no lead sem origem (P17-7 b).
   - Detalhe no brief (Seção 5 e Tela 12, aba Origem dos leads), na arquitetura (`docs/03`, seção 19) e no modelo de dados (`docs/04`, seção 26). Sem a migration, a tela funciona, mas o banco aceita pela API o que a tela recusa.

10.15. **Painel por origem em Resultados** (decisão do dono de 17/11/2026, na revisão da frente que substitui o Tintim: do que falta do Tintim, "construir só o Painel por origem"; Leva 3 do item 8 do backlog; construído em 17/11/2026, migration `20261117110000_painel_por_origem.sql` a aplicar e código a publicar). Os quatro grupos de origem que o Tintim mostra, como filtro da tela e como gráfico por dia.
   - **Os grupos:** **Meta Ads** (lead com a origem Meta, com o clique do anúncio de clique para WhatsApp, com o número do anúncio ou com a campanha da Meta), **Google Ads** (origem Google ou campanha do Google), **Outras origens** (tem canal e não é anúncio da Meta nem do Google) e **Não rastreada** (sem canal). Cada lead cai em um grupo só, e os quatro somam os leads do período. A regra vive no banco (`grupo_de_origem`, `docs/04`, seção 15.17).
   - **O filtro:** o controle "Origem", ao lado do período, com "Todas as origens" e os quatro grupos, cada um com os leads do período ao lado. A escolha fica no endereço (`?origem=meta`, `google`, `outras` ou `nao_rastreada`), vale em todas as abas e continua depois de recarregar; "Todas as origens" tira o parâmetro; valor desconhecido no endereço é "todas as origens".
   - **O que acompanha o filtro:** só o que vem do funil e da série por dia. Visão geral: Leads recebidos, Consultas agendadas, Taxa de conversão, Leads x consultas agendadas, Origem dos leads e Funil comercial. Marketing: Leads recebidos, Com origem identificada, Lead para comparecimento, Taxa de falta (desde 10.16), Origem dos leads, Origem dos leads por dia e o Detalhe da origem por canal. Comercial: o Funil comercial e, desde 10.17, Vendas e Valor das vendas. Agente de IA: nada. A consulta entra pelo grupo do contato dela. Custo por lead, Faturamento estimado, Campanhas, o detalhe por campanha e por anúncio, Conversões devolvidas à Meta, a confirmação, a agenda e o agente continuam com todas as origens.
   - **O aviso:** com uma origem escolhida, um aviso logo abaixo das abas diz, pelos nomes da tela, o que acompanha a origem na aba aberta e o que continua com todas. Nunca há número filtrado ao lado de número sem filtro sem esse aviso. Enquanto houver origem escolhida, os nomes da Origem dos leads e do detalhe por canal não abrem a lista de Leads (a lista não conhece o filtro e abriria mais leads do que a linha mostra), e a divisão por plataforma some da Origem dos leads.
   - **Origem dos leads por dia** (Marketing, junto da Origem dos leads): linha com marcadores, uma série por grupo, com o total de leads do período de cada grupo na legenda. Com uma origem escolhida, só a série dela.
   - **Exportação (10.11):** com uma origem escolhida, o nome do arquivo leva a origem e o conteúdo abre com ela e com o que ela filtra na aba; sem filtro, nada muda. A aba Marketing exporta também a seção "Origem dos leads por dia".

10.16. **Métricas certas** (decisão do dono de 23/11/2026: "métricas certas"; construído em 23/11/2026, migration `20261123100000_metricas_certas.sql` aplicada na produção em 23/11/2026; modelo de dados no `docs/04`, seção 51):
   - **Lead:** é quem chegou mandando mensagem no WhatsApp da clínica. O contato importado de planilha, o paciente novo criado na Agenda e o cadastro manual da equipe não contam como lead em Resultados (Leads recebidos, funil, série por dia, Origem dos leads, campanhas, anúncios, custo por lead e exportação), mesmo que depois troquem mensagens com a clínica. A lista de Leads continua mostrando todos os contatos.
   - **Agendou:** a mesma regra da etapa Agendou da Jornada: a consulta que espera a aprovação da equipe e a recusada não contam como agendamento, em nenhum número (Consultas agendadas, taxa de conversão, série, campanhas, a agenda do período e os agendamentos pela IA).
   - **Remarcação pela IA conta uma vez:** a consulta nova não é agendamento novo (nem nos agendamentos pela IA), e a antiga, trocada pela remarcação aprovada, não conta como cancelamento.
   - **Custo por lead da Meta:** dividido pelos leads do grupo Meta Ads (10.12 e 10.15).
   - **Por que foi para a equipe** (aba Agente de IA): barras horizontais com as vezes que a IA passou a conversa para a equipe no período, por motivo (os mesmos textos do evento "A IA passou a conversa para a equipe: ..."), agrupadas por onde aconteceu: na chegada da mensagem, durante a conversa, na conferência antes de enviar ou por falha técnica. Uma conversa pode passar mais de uma vez. A conversa que a IA não respondeu em 3 minutos entra como falha técnica. A trilha da IA fica mesmo se a conversa for apagada.
   - **Taxa de falta** (Marketing): faltas sobre as consultas com desfecho (compareceu ou faltou) do período; com uma origem escolhida, só a dessa origem.
   - **Campanhas:** coluna Compareceram e, para administrador e gestor, Custo por consulta realizada (investimento dividido pelas consultas com comparecimento dos leads da campanha). Quando parte dessas consultas não tem preço, o faturamento diz quantas ficaram fora ("2 comparecimentos sem preço").
   - **Início:** o cartão "Resolvidas pela IA" mostra as conversas de hoje resolvidas pela IA sem a equipe, das atendidas por ela (a mesma conta de Resultados).
   - **Follow-up:** a dica do modo "Deixar a IA escrever" diz que o agente ainda não escreve as mensagens da régua.

10.17. **Venda pela Jornada** (decisão do dono de 23/11/2026: as marcas "Esta etapa é uma venda" da Jornada passam a gerar números em Resultados; construído em 23/11/2026, migration `20261123110000_venda_pela_jornada.sql` aplicada na produção em 23/11/2026; modelo de dados no `docs/04`, seção 52):
   - **O que é uma venda:** cada vez que um contato entra numa etapa da Jornada marcada como venda, a partir de quando a etapa está marcada. Sair e voltar conta de novo. Desmarcar a etapa não apaga as vendas já contadas. O valor é o da conversão da etapa (valor fixo, o preço da consulta do agendamento ou sem valor), guardado na hora da venda.
   - **Aba Comercial:** cartões "Vendas" e "Valor das vendas", logo abaixo do faturamento estimado e separados dele: o faturamento continua vindo das consultas com comparecimento, e as vendas não somam nele nem no retorno das campanhas. Contam pelo momento da venda, no período escolhido, e acompanham o filtro de origem. Só administrador e gestor veem (os outros papéis veem os cartões desabilitados, com a dica). Sem nenhuma etapa marcada, os cartões dizem "Nenhuma etapa da Jornada está marcada como venda", explicam como marcar e levam à Jornada. Vendas sem valor ficam fora da soma, com "N vendas sem valor".
   - **Tabela de campanhas:** para administrador e gestor, colunas "Vendas" e "Valor das vendas", pela campanha do contato que comprou (o lead pode ter chegado antes do período). Uma campanha só com venda no período também aparece. A tabela continua sem o filtro de origem.
   - **Exportação (10.11):** a aba Comercial exporta a seção "Vendas da Jornada", e a tabela de campanhas leva as duas colunas.
   - **Jornada:** o aviso sob as marcas diz que a de venda conta em Resultados e que a de primeiro contato ainda não muda nenhum número. Desde 24/11/2026 a marca de venda não exige evento da Meta, tem o "Valor da venda" ao lado, e a de primeiro contato saiu da tela (passo Conversões por etapa da aba Anúncios e rastreio, no bloco logo depois dela).
   - **Fora desta entrega:** valor digitado por venda, histórico das mudanças de etapa, uso da marca de primeiro contato, pacotes no faturamento e preço guardado na consulta.

---

### MÓDULO 11. CONFIGURAÇÕES, ACESSO E CONFORMIDADE
**ICE: I=7, C=10, F=8**

11.1. **Multi-tenant com isolamento de dados por clínica** (LGPD art. 11, § 4º, não é preferência técnica).
11.2. **White-label parametrizado no dia 1:** logo (versão clara e escura), cor primária, nome do produto, subdomínio, remetente de e-mail.
11.3. **Nomenclatura parametrizável:** "profissional" vira "advogado", "procedimento" vira "serviço", "paciente" vira "cliente". Rótulos em arquivo de tradução, nunca fixos no código.
11.4. **Perfis de acesso:** Administrador, Gestor, Recepção, Profissional, Somente leitura. Matriz de permissão por módulo e por ação.

   > **Implementador (onda 5, item 18; decisões do dono de 21/10/2026, P18-1 a P18-7; construído, revisado e corrigido em 21/10/2026; a migration `20261025110000` foi **aplicada** e o código **publicado** em 22/10/2026):** um sexto papel na tela, o **assistente técnico que configura a clínica** (pedido do dono depois da reunião com o Victor: "uma função de técnico... O cara bota email, bota tipo aqui implementador... Assistente técnico"). No banco ele é um Administrador com uma marca (P18-1, caminho b-i): vê e faz tudo o que o Administrador faz, inclusive ler as conversas e os dados dos pacientes (resposta D do dono: "Tudo"), **menos**:
   > - mexer em administrador ou em outro Implementador: não convida nem faz ninguém administrador ou Implementador, não muda o papel deles, não tira nem devolve o acesso deles e não os exclui (P18-2; fica como o Gestor diante deles);
   > - contar como o administrador que a clínica precisa ter: a clínica sempre tem pelo menos um Administrador ativo sem a marca (P18-3);
   > - exportar a planilha de leads (P18-6);
   > - receber os e-mails de administrador, quando existirem (P18-7; hoje o sistema não manda nenhum).
   >
   > Só o Administrador da clínica (sem a marca) faz alguém Implementador (P18-4), pelo convite por e-mail, pela liberação do pedido de entrada ou pela troca de papel na equipe; quem está sem acesso volta antes pelo Reativar. No convite e na liberação, escolher o papel mostra o aviso fixo "O implementador vê tudo o que o administrador vê, inclusive as conversas e os dados dos pacientes. Convide só quem a clínica autorizou." (LGPD: a clínica decide quem acessa dado de saúde). O rótulo "Implementador" aparece na lista da equipe, na tabela "O que cada papel pode fazer", abaixo do nome no menu lateral, na troca de clínica e na transferência de conversa. A lista "Implementadores" separada dos administradores no Painel geral (P18-5) chegou com o acompanhamento de cliente de 26/10/2026 (a seção Equipe do detalhe, função `equipe_da_clinica_no_painel`, migration `20261026100000`, aplicada e publicada em 26/10/2026, código em `681d8e7`). Dar, tirar e mudar o papel vão para a trilha de auditoria. Detalhe no brief (Seção 5 e Tela 12), na arquitetura (`docs/03`, seção 19) e no modelo de dados (`docs/04`, seção 26).
11.5. **Conexão do WhatsApp via Cloud API oficial**, com assistente passo a passo. Não usar API não oficial, sob pena de banimento do número da clínica.
11.6. **Verificação de negócio na Meta como etapa obrigatória do onboarding** (destrava 6.000 templates contra 250).
11.7. **Gestão de templates** com contador por tenant e biblioteca de templates padrão reaproveitáveis.
11.8. **Teto de gasto de mensagens com pausa automática** e alertas em 50%, 80% e 95%.
11.9. **Gestão de consentimento (opt-in):** registro por contato com origem, canal e data. Botão de descadastro nos templates de marketing. Bloqueio de envio para contato sem consentimento.
11.10. **Trilha de auditoria:** quem acessou qual dado de paciente e quando.
11.11. Exportação e exclusão de dados do titular (LGPD, arts. 18 e 19).
11.12. Termo de uso e política de privacidade por clínica, com aceite registrado.
11.13. Retenção configurável de conversa.
**Aba "Anúncios e rastreio" (decisão do dono de 17/11/2026: um lugar só para o que substitui o Tintim, mais bem explicado e com o link de onde pegar cada dado).** Os itens 11.14, 11.15 e 11.16 abaixo deixaram de ser três abas de Configurações ("Anúncios da Meta", "Anúncios do Google" e "Origem dos leads") e viraram os passos de uma aba só. No topo, o "Passo a passo" lista os seis passos com a situação de cada um (Pronto, Falta fazer, Desligado ou Não carregou) e quantos estão prontos: 1. Conta da Meta, 2. Token das conversões, 3. Envio das conversões, 4. Investimento nos anúncios, 5. Rastreio do site e 6. Links e origens. Cada passo abre embaixo com para que serve, os mesmos cartões e regras de antes e o bloco "Onde encontro": o caminho na Meta ou no Google até o dado e o link que abre a tela (Gerenciador de Eventos, Gerenciador de Anúncios, Configurações da empresa, Usuários do sistema, Google Ads), além da página de ajuda oficial. A aba nasce com o primeiro passo que falta aberto. Os endereços antigos (`?aba=meta`, `?aba=google` e `?aba=origem`) continuam valendo e abrem os passos correspondentes; `?passo=` abre um passo direto. Onde os itens abaixo dizem "aba Anúncios da Meta", "aba Anúncios do Google" ou "aba Origem dos leads", leia o passo correspondente desta aba. O passo do envio ganhou o botão "Salvar escolha" (como os dados saem) e o link para Jornada e conversões. Só interface: nenhuma regra, permissão ou tabela mudou.

**Conversões por etapa (pedido do dono em 24/11/2026: a conversão por etapa dentro de Anúncios e rastreio, "mais fácil e simples de configurar", com o nome em português e em inglês).** A escolha do evento de cada etapa saiu da aba Jornada (que passou a se chamar só "Jornada") e virou o passo 3 desta aba, "Conversões por etapa"; a aba passa a ter sete passos: 1. Conta da Meta, 2. Token das conversões, 3. Conversões por etapa, 4. Envio das conversões, 5. Investimento nos anúncios, 6. Rastreio do site e 7. Links e origens. O passo mostra uma linha por etapa (Perdido não aparece: nunca vira conversão) com "O que a Meta recebe" (Não enviar nada; os mais usados em clínica, cada um com uma frase de quando usar; os outros eventos da Meta; ou um nome personalizado) e, com evento escolhido, "Valor enviado" (sem valor, preço da consulta ou valor fixo). Todo evento aparece em português com o nome da Meta entre parênteses, como "Compra (Purchase)" e "Agendamento (Schedule)". O botão "Usar o recomendado" preenche, só nas etapas que ainda não enviam nada, Novo interessado (Lead) na etapa de entrada, Agendamento (Schedule) em Agendou e Compra (Purchase) em Compareceu com o preço da consulta (o que o Q5 manda sozinho); nada é gravado até "Salvar conversões", que grava só as linhas mudadas. Escolher um evento liga a conversão da etapa; "Não enviar nada" tira o evento e deixa o valor. O passo fica Pronto com pelo menos uma etapa enviando ("N etapas") e Falta fazer sem nenhuma; o passo do envio não fica Pronto ligado sem etapa nenhuma ("Está ligado, mas nenhuma etapa manda conversão") e, desligado, diz "Antes, escolha as etapas no passo 3". O endereço antigo `?aba=conversoes` abre este passo, e `?passo=conversoes` também. Na Jornada, cada etapa continua com nome, aparência, termos-chave, descrição e a marca "Esta etapa é uma venda", agora com o "Valor da venda" ao lado e sem exigir evento da Meta; o valor é um só para a venda e para a conversão. A linha "Anúncios:" do formulário diz o que a etapa envia e leva ao passo. A marca "É o primeiro contato" saiu da tela (não mudava número nenhum; a coluna fica no banco). Mesmas colunas de `funnel_stage_def`, sem migration. **Revisão de 24/11/2026 (pedido do dono: "revise isso para realmente funcionar"):** no anúncio que abre o WhatsApp (formato `business_messaging`) a Meta aceita só 14 eventos (Purchase, LeadSubmitted, QualifiedLead, InitiateCheckout, AddToCart, ViewContent, os de pedido e os de avaliação; documentação oficial "Conversions API for Business Messaging", lida em 24/11/2026). Por isso, nesse formato, Lead sai como LeadSubmitted e Schedule como QualifiedLead (`eventoNoWhatsapp`, em `lib/domain/meta-conversao.ts`); fora dele, o nome escolhido sai como está. Evento que a Meta não aceita lá (Contact, os outros do pixel e os personalizados) é descartado com o código `evento_fora_do_whatsapp`, e a tela avisa embaixo do evento. Contato (Contact) saiu dos mais usados. Compra (Purchase) sem preço sai com valor 0 e a moeda, porque a Meta exige os dois nessa compra. A ajuda do Pixel diz para usar o conjunto de dados ligado à conta do WhatsApp Business quando os anúncios abrem o WhatsApp. **Segunda revisão no mesmo dia (pedido do dono: "revise para realmente funcionar"):** o número conectado pelo uazapi (WhatsApp no aplicativo, por QR Code) entrega o identificador do anúncio (`ctwa_clid`; a Salud Care tinha 95 em 24/11/2026), mas em geral não tem a conta do WhatsApp Business, que só existe na API oficial, e sem ela a Meta não aceita o evento no formato do WhatsApp. Antes, esse lead era tratado como "sem identificador" e descartado (`sem_waba_id`) se a clínica não ligasse "Enviar também conversões sem identificador". Agora ele é o que é, um lead que veio do anúncio: no modo com telefone protegido sai no formato genérico com o telefone em hash (o caminho que o Tintim usa); no modo só identificador é descartado com `sem_waba_id`. "Sem identificador" ficou só para quem não veio de anúncio nenhum. Evento que a Meta não aceita no formato do WhatsApp também cai no formato genérico pelo telefone, em vez de ser descartado. A conta do WhatsApp Business deixou de ser exigida no passo 1 (Pixel basta) e o campo diz que é opcional; o passo do envio avisa quando o modo só identificador não funciona sem ela. Provado de ponta a ponta no banco real (`tests/integration/conversao-ponta-a-ponta.test.ts`: etapas, lead do anúncio e lead sem anúncio, movimentos, envio ligado e o job de verdade, com só a chamada à Meta interceptada).

11.14. **Conta de anúncios da Meta e token de leitura** (aba Anúncios da Meta; a leitura do investimento foi construída em 03/10/2026, Fase 4 das métricas). Uma conta de anúncios por clínica, gravada sempre como `act_` seguido dos números: a tela aceita só os números, com ou sem act_ na frente, e o link do Gerenciador de Anúncios. A mesma conta serve à devolução de conversões e à leitura do investimento (10.12).
   - O **token de leitura de anúncios** (permissão ads_read na conta) é um segredo próprio, separado do token da API de conversões. Pode ser o mesmo valor, se esse token tiver a permissão. Só se cola: nunca volta para a tela nem para log, e só o servidor o lê.
   - **"Testar leitura"** confere na hora o token e a conta, e mostra o nome da conta, a moeda e os avisos (outra moeda, conta inativa, fuso com outro horário). Salvar um token novo testa em seguida.
   - Se a Meta recusa o token, a permissão ou a conta, a leitura diária para até o teste dar certo, um token novo ser salvo ou a conta mudar.
   - **A mesma conta e o mesmo token buscam a campanha e o conjunto dos anúncios de onde os leads vieram** (10.1; construído e publicado em 04/10/2026). A busca roda sozinha quando chega o primeiro clique de um anúncio, ao fim de cada leitura do investimento que dá certo e depois de um "Testar leitura" que dá certo; a tela não muda. A recusa de um anúncio só (de outra conta, de uma agência, ainda sem entrega) fica registrada só para aquele anúncio e não pausa a leitura diária; a leitura só para, como acima, quando a própria conta salva também é recusada (regra a confirmar pelo dono, backlog). O anúncio recusado por acesso ou por ser de outra conta só é buscado de novo quando a conta ou o token mudam.
   - Administrador e gestor. Salvar, testar, remover o token e pedir atualização vão para a trilha de auditoria, sem o valor do token.
   - **Conectar com a Meta** (pedido do dono em 04/10/2026: o token resolvido pelo próprio sistema, sem colar): é a F3 do backlog (entrada "Origem e campanha do Google Ads"). **Construída em 15/12/2026** (decisão do dono: um aplicativo só, da Conduzza, lendo todas as clínicas): no passo do investimento, o administrador ou o gestor clica em "Conectar com a Meta", autoriza na Meta e volta com o token gravado e a leitura testada; com mais de uma conta de anúncios liberada, escolhe a da clínica numa lista. O botão só funciona depois de a equipe Conduzza cadastrar o aplicativo no Painel geral, e para qualquer clínica só depois da verificação da empresa e da revisão do aplicativo na Meta (passo a passo do dono no `docs/05`). Até lá ele aparece desabilitado, com dica, e o token colado continua valendo, como acima. Arquitetura no `docs/03`, seção 49.
11.15. **Anúncios do Google** (aba de Configurações; F1 construída em 04/10/2026, publicação pendente; 10.13).
   - **Rastreio do site:** ligar e desligar; a linha de script pronta para copiar e colar no site; "Gerar nova chave"; a situação só com totais (último clique recebido, cliques e quantos chegaram ao WhatsApp nos últimos 7 dias); e o passo a passo de instalação no site e no Google Ads (marcação automática ligada e o sufixo de URL final `cz_campanha={campaignid}&cz_grupo={adgroupid}`, para copiar).
   - **A chave do site** é pública (vai no código da página) e só serve para achar a clínica: nunca é o identificador da clínica no sistema (slug) nem o código de cadastro, que dá entrada como membro pendente (3.4 do CLAUDE.md). Nasce no banco quando o rastreio é ligado pela primeira vez e troca quando a clínica quiser; a chave antiga para de valer na hora, e os cliques já recebidos continuam valendo.
   - Com o rastreio desligado, nenhum clique é registrado, mas a linha que ficou no site continua acrescentando o código à mensagem.
   - Administrador e gestor ligam, desligam e geram a chave nova; ligar, desligar e trocar a chave vão para a trilha de auditoria, sem a chave. Ninguém vê pela tela o gclid, o código ou quem clicou: quem clicou aparece no lead, quando a pessoa envia a mensagem com o código.
   - **Conectar com o Google (em breve):** visível e desabilitado. Trazer o nome das campanhas e o investimento do Google é a F2 do backlog, que depende das decisões e do passo a passo do dono.
11.16. **Origem dos leads** (aba de Configurações, logo depois de Anúncios do Google, P17-1; onda 5, construída em 21/10/2026 e publicada em 22/10/2026; 10.14). A lista das origens cadastradas, ativas e desativadas, na ordem de cadastro (que é a do desempate), com o canal, o jeito de reconhecer e o link para a bio de cada uma; "Nova origem", "Editar", "Ativar" ou "Desativar", "Excluir" (com confirmação) e "Testar uma mensagem".
   - Administrador e Gestor criam, editam, ativam, desativam e excluem (o Implementador, como administrador; 11.4). Recepção, Profissional e Leitura não chegam a Configurações. Copiar o link não depende do papel.
   - Criar, editar, ativar, desativar e excluir vão para a trilha de auditoria, sem o texto da mensagem nem as palavras-chave.

---

### MÓDULO 12. ASSINATURA E COBRANÇA DO PRÓPRIO SAAS
**ICE: I=7, C=9, F=6**

Não estava previsto e vai doer no mês 3 se ficar de fora. Com 9 a 15 tenants, cobrança e suspensão viram planilha manual. E o benchmark mostra que "cobrança indevida" é a reclamação nº1 de Simples Dental (35,29%) e aparece em iClinic (8,11%).

12.1. Planos, ciclo de cobrança e período de teste.
12.2. Integração com gateway de pagamento (cartão recorrente e boleto ou Pix).
12.3. Régua de inadimplência com aviso e suspensão automática, mantendo os dados intactos.
12.4. Upgrade e downgrade de plano com cobrança proporcional.
12.5. **Cancelamento autoatendido** (é uma das quatro sustentações do preço premium).
12.6. Painel do dono do produto: tenants ativos, MRR, churn, inadimplência.

**Alternativa aceitável no V1:** declarar explicitamente que a cobrança será feita fora do sistema, por contrato direto, e adiar o módulo. Mas isso precisa estar escrito, não implícito.

---

### MÓDULO 13. INTEGRAÇÕES (V2)

> **Desde 10/12/2026 (decisão do dono):** os dois primeiros sistemas são o **Conceive** e o **QuarkClinic**, antes dos da lista abaixo, e a integração usa só agenda e cadastro (nunca prontuário nem financeiro). A clínica conecta sozinha pela aba Integrações de Configurações. Em três levas: conectar e casar os cadastros; ler a agenda de lá; agendar por aqui. Detalhe no `docs/03`, seção 48.

13.1. Feegow (primeiro, API pública documentada).
13.2. Ninsaúde Apolo e Shosp (segundo, com ressalva de gating por plano no Shosp).
13.3. Docplanner e Trinks (terceiro, exigem acordo).
13.4. iClinic (só com acordo comercial com a Afya).
13.5. Google Calendar (leitura e escrita, cobre parte do iClinic por caminho indireto).
13.6. Webhook genérico de saída e n8n ou Zapier (cobre o resto do mercado sem custo de engenharia por parceiro).

**Regra de arquitetura obrigatória no V1:** modelar a agenda com camada de abstração de origem (`fonte: interna | externa`) desde já. Custo agora é baixo. Retrofit depois é reescrita da agenda inteira.

---

### MÓDULO 14. AUTOMAÇÕES DE FLUXO (escopo acrescentado em 02/10/2026)

Pedido do dono em 02/10/2026. Fica em Configurações, na aba "Automações de fluxo", ao lado de "Jornada e conversões", porque toda regra parte de uma etapa da jornada. Administrador e gestor criam, editam, ligam e excluem; recepção, profissional e leitura não veem a aba (Configurações não aparece para eles).

> **Desde 20/10/2026 (decisão do dono, onda 4, item 13; construído em 21/10/2026, sem migration; publicado em `6598ea9`):** a aba sai de Configurações e vai para a tela **Automações**, como mais uma aba ("Automações de fluxo", `?aba=fluxo`), com tudo o que tinha (lista, criar, editar, ligar e desligar, excluir, histórico). O link antigo de Configurações leva para lá. **Quem vê não mudou:** só administrador e gestor. A recepção continua vendo o resto de Automações como via, mas esta aba não aparece para ela, nem pelo endereço; profissional e leitura não entram em Automações (a tela leva ao Início).

14.1. **Uma regra é: quando o lead está na etapa X e acontece o gatilho, a automação faz uma ação.** Regra em campos fixos, sem linguagem de programação. (Desde a onda 4, até 5 ações e condições de etiqueta: nota "Várias ações e condições", no fim deste módulo.)
14.2. **Gatilhos:**
   - **Ficou um tempo na etapa:** de 1 hora a 90 dias, contados da entrada na etapa.
   - **Ficou um tempo sem responder na etapa:** de 1 hora a 90 dias, contados da entrada na etapa ou da última mensagem do lead, o que for mais recente (quem escreveu antes de entrar na etapa conta da entrada). Mensagem da clínica não zera o tempo.
   - **Entrou na etapa:** qualquer entrada (Kanban, Atendimento, ação em massa, termo-chave, Agenda, outra automação) e o lead novo que já nasce na etapa.
   - **Mandou mensagem estando na etapa:** a primeira fala do contato novo não conta: a mensagem que cria o contato e as que chegam até 2 minutos depois do nascimento dele (o lead costuma dividir a primeira fala em várias mensagens). Se a mensagem tiver um termo da jornada, o termo vence.
14.3. **Ações (decisão do dono em 02/10/2026):**
   - **Mover para outra etapa.** Agendou e Compareceu nunca são destino (são marcados pela Agenda, e mover para lá viraria conversão falsa para os anúncios da Meta). Para a etapa de perda, o motivo é sempre "Não respondeu", e quem tem consulta futura marcada fica onde está. Quando a etapa de destino envia conversão para a Meta, a tela avisa que cada lead movido conta como conversão.
   - **Colocar etiqueta** do catálogo da clínica na **conversa mais recente** do lead. Lead sem conversa fica sem a etiqueta, e o histórico mostra o motivo.
   - **Criar atividade** (Módulo 15) com o título da regra e prazo em N dias (de 0 a 365) contados de hoje no fuso da clínica. O responsável é quem atende a conversa mais recente do lead, se ainda está ativo na equipe; senão, a atividade fica sem responsável.
   - **Deixar nota interna** com um texto fixo da regra na conversa mais recente, sem pessoa como autora: no Atendimento ela aparece assinada "Automação". O paciente nunca vê.
   - **Enviar mensagem ao paciente não é ação desta tela**, nem vai ser: é a régua de follow-up da etapa (Módulo 7), e a tela mostra o atalho "Abrir o follow-up".
14.4. **Travas** (do plano aprovado; o dono pode ajustar):
   - **Uma vez por entrada na etapa.** Sair e voltar à etapa conta como entrada nova e rearma a regra.
   - **Não é retroativa.** Vale para o que vencer ou acontecer depois de ligada (ou de mudar o gatilho, a etapa ou o tempo). Ao ligar, a tela mostra quantos leads já passaram do ponto e não serão afetados.
   - **Só leads.** Paciente nunca é movido por automação, e os importados que nunca mudaram de etapa ficam de fora.
   - **O movimento humano vence.** Se alguém (ou o termo-chave) mudou o lead de etapa antes de a automação rodar, ela não faz nada e o histórico diz por quê.
   - **Sem laço.** Uma regra ligada que fecharia um ciclo com outra (o lead indo e voltando entre etapas sozinho) é recusada ao salvar e ao ligar, e a tela mostra o caminho das etapas. Automações em cadeia param no 3º salto, e um lead é movido por automação no máximo 10 vezes em 24 horas.
   - **Etapa ou etiqueta usada por automação não se exclui**, com mensagem dizendo para excluir a automação ou trocar a etapa (ou a etiqueta) dela na aba Automações de fluxo antes (desde 20/10/2026, "em Automações, na aba Automações de fluxo").
14.5. **Quando roda:** sozinha, pelo motor da plataforma, em até 1 minuto depois do que aconteceu (a mensagem recebida espera uns 15 segundos a mais, para o termo da jornada andar antes). A regra nasce desligada.
14.6. **Histórico:** as últimas 50 execuções, com filtro por automação: Aguardando, Feita (o que fez naquela execução: de onde para onde, a etiqueta com o nome que tinha na hora, a atividade criada ou a nota; editar a regra depois não muda o que o histórico conta), Pulada (o motivo em português, como "o lead já tinha mudado de etapa" ou "o lead tem consulta marcada") e Falhou (com um código para o suporte). Nunca mostra conteúdo de mensagem. Cada linha mostra o nome do lead, por isso a leitura do histórico vai para a trilha de auditoria.
14.7. **Trilha:** toda ação da automação vai para o `audit_log` como ação do sistema (sem usuário e sem conteúdo): moveu de etapa, etiquetou, criou atividade, deixou nota. Criar, editar, ligar, desligar e excluir uma regra também vão para a trilha, sem o texto.

> **Entrada pela IA (onda 3, decisão D4 do dono, 21/10/2026; vale desde a migration `20261023110000`, aplicada em 22/10/2026):** a passagem da IA para a equipe que leva o lead para Aguardando resposta é uma entrada na etapa como as outras, e as automações de Aguardando resposta disparam (nenhuma ação delas manda mensagem ao paciente). O exemplo da tela mudou para "quem entrou em Aguardando resposta ganha uma atividade de responder, ou quem ficou 3 dias sem responder em Em contato vai para Perdido", porque o antigo ("quem ficou 3 dias sem responder em Aguardando resposta vai para Perdido") passaria a perder justamente quem espera a clínica.

> **Várias ações e condições (onda 4, itens 14 e 15; pedido do dono em 20/10/2026, decisões D1, D5, D6, D7 e D9 de 20 e 21/10/2026; construído em 22/10/2026; migration `20261024110000` aplicada e código publicado em 22/10/2026):** a regra passa a ser **Quando** (a etapa e o gatilho de sempre), **Se** (opcional) e **Faz**.
> - **Faz: de 1 a 5 ações** (as quatro de 14.3), na ordem que a clínica escolhe, com **no máximo um "Mover para outra etapa", que roda sempre por último** (mover antes tiraria o lead da etapa, e as outras não rodariam). Exemplo do pedido: "24 h em Follow 1: cria a atividade Ligar E move para Follow 2" vira uma regra só (D7).
> - **Se: até 5 condições de etiqueta,** "o lead tem a etiqueta X" e "o lead não tem a etiqueta X" (D5), juntadas por uma escolha só: "todas forem verdade" (E) ou "qualquer uma for verdade" (OU) (D6). A etiqueta conta no lead ou em qualquer conversa dele, pelo nome, sem diferença de maiúscula e acento (D1). Sem condição, a regra vale para todo lead do Quando, como antes.
> - **As condições são conferidas uma vez, na hora do gatilho:** quem não bate fica de fora daquela entrada, e o histórico diz "o lead não batia com as condições na hora" (D9).
> - **Cada ação faz o que fazia, com as mesmas travas de 14.4** (uma vez por entrada, não retroativa, o movimento humano vence, sem laço, cadeia e teto de movimentos). Uma regra com condição conta como possível laço (conservador). Se uma ação não pode ser feita (por exemplo, a conversa já tinha a etiqueta), as outras seguem; se uma ação não consegue a conversa naquele minuto, a regra termina na passagem seguinte, sem repetir o que já fez, e o mover espera as outras.
> - **Clínica com a conta suspensa** (onda 1) não roda automação de fluxo, e nada roda atrasado na volta.
> - **Histórico:** com várias ações, a execução diz "Fez N de M ações" e cada ação ganha uma linha ("Fez: ...", "Não fez: ... (o motivo)" ou "Não conseguiu: ..." com o código); com uma ação só, a frase de sempre.
> - **A automação que já existe** (uma só em 20/10/2026, a da Salud Care) vira uma regra de uma ação, sem condição, e roda e conta o histórico exatamente como antes.
> - **Uma etiqueta do catálogo que está numa condição não se exclui nem se renomeia** em Configurações (mudar só maiúscula, acento ou espaço passa), porque a condição deixaria de valer em silêncio. A etiqueta que uma ação coloca continua sem poder ser excluída, como antes.
> - **Fora desta versão** (contrato da onda 4, 3.11): grupos de condições ("(A e B) ou C"), mais de uma etapa por regra, condições de origem, consulta ou responsável, e ações novas ("colocar etiqueta no lead", "tirar etiqueta").

---

### MÓDULO 15. ATIVIDADES (escopo acrescentado em 02/10/2026)

O que a equipe precisa fazer por um lead ou paciente, com prazo e responsável: "ligar para lembrar do retorno", "conferir a carteirinha". Cumpre o "criar lembrete" do 1.9. Item próprio no menu lateral, logo depois de Leads (decisão do dono em 02/10/2026), porque vale para lead e paciente.

15.1. **Campos:** o que fazer (2 a 120 caracteres), detalhes (opcional, até 2000), para quando (dia obrigatório, no fuso da clínica; hora opcional; com hora, o dia acompanha o instante, inclusive quando a clínica troca de fuso, e sem hora o dia escolhido não muda), responsável (padrão: quem criou; pode ficar sem responsável) e a conversa de onde saiu, quando foi criada pela conversa.
15.2. **Situação:** pendente, concluída ou cancelada. Na tela, a pendente aparece como **Atrasada** (com hora, a hora já passou; sem hora, o dia já passou), **Para hoje** (o dia é hoje no fuso da clínica e ainda não atrasou) ou **Pendente**. Quem concluiu ou cancelou, e quando, fica gravado.
15.3. **Onde se cria:** no drawer do lead, no painel da conversa e na ficha do paciente, além da própria página. A automação de fluxo também cria (Módulo 14), marcada "Criada por automação".
15.4. **Página Atividades:** filtros Minhas e Todas; situação (todas as pendentes, atrasadas, para hoje, próximas, concluídas dos últimos 30 dias); responsável, em Todas (inclusive "Sem responsável"); busca por paciente, telefone ou texto; e o recorte de um contato só (o "Ver todas" do drawer, da conversa e da ficha). Lista agrupada por prazo: Atrasadas, Hoje, Amanhã, Próximos 7 dias, Depois e Concluídas.
15.5. **Ações:** concluir (com "Desfazer"), reabrir, editar, adiar (para amanhã, daqui a 7 e daqui a 30 dias, mantendo a hora), cancelar (com "Desfazer"), abrir a conversa e abrir a ficha. **Não existe apagar:** cancela-se. A atividade sai junto com o contato quando ele é excluído (11.11).
15.6. **Início:** em Próximas ações, "Suas atividades atrasadas" e "Suas atividades para hoje", com link para a página já filtrada. Também na visão do profissional.
15.7. **Quem faz o quê:** a matriz de Leads e Pacientes. Administrador, gestor e recepção criam, editam, concluem e cancelam qualquer atividade da clínica; profissional e leitura só veem.
15.8. **Dado sensível:** o texto da atividade pode ser dado de saúde. Fica isolado por clínica no banco, toda leitura por pessoa vai para a trilha de auditoria e o texto nunca vai para log.
15.9. **Fora desta versão:** contador no menu (fica para depois) e marca no cartão do Kanban (regra dos 5 elementos).

---

## 5. MODELO DE DADOS (mínimo do V1)

```
Tenant (clinica)
 |- Unidade
 |- Usuario (perfil, permissoes[])
 |- Branding (logo_claro, logo_escuro, cor_primaria, nomenclatura{})
 |- Assinatura (plano, ciclo, status, gateway_id)
 |- ConfiguracaoAgente (persona, habilidades[], horario, versao)
 |- BaseConhecimento (pergunta, resposta, arquivo)
 |- ContaWhatsApp (numero, status_verificacao, quality_rating, templates[])

Profissional
 |- conselho_tipo (livre), conselho_numero
 |- HorarioAtendimento (dia, inicio, fim, unidade)
 |- Bloqueio (inicio, fim, motivo, impede_encaixe)

Recurso (sala | cabine | equipamento, unidade_id)
Procedimento (duracao, preco_base, exige_avaliacao, agendavel_por_ia, preparo, recurso_id)
Pacote (nome, preco, validade, ativo)       <- desde 29/09/2026
 |- ItemPacote (procedimento_id, qtd_sessoes) <- 1 ou mais; procedimento unico no pacote
Convenio (nome, plano, exige_carteirinha)
ConvenioDoProfissional (profissional_id, convenio_id)   <- desde 02/10/2026: o profissional atende o convenio
ConvenioDoProcedimento (procedimento_id, convenio_id)   <- desde 02/10/2026: o convenio cobre o procedimento

VinculoAtendimento          <- a matriz de tres pontas (continua a fonte da agenda, da IA e do preco)
 |- profissional_id, procedimento_id, convenio_id (nulo = particular)
 |- preco, duracao, agendavel_por_ia, ativo

Contato                     <- entidade unica, evita duplicidade
 |- telefone (chave), nome, cpf, email
 |- origem, campanha, midia, data_entrada, metodo_captura
 |- tipo: lead | paciente
 |- etapa_funil, motivo_perda, tags[]
 |- Consentimento (canal, origem, data, ativo, data_revogacao)
 |- SaldoPacote (pacote_id, validade)        <- a venda
     |- ItemSaldo (procedimento_id, sessoes_total, sessoes_usadas) <- copia dos itens na venda

Conversa
 |- contato_id, status (ia_atendendo | aguardando_humano | em_atendimento | resolvida)
 |- responsavel_id, janela_24h_expira_em, tags[]
 |- Mensagem (direcao, tipo, conteudo, autor: paciente|ia|usuario, custo, template_id)
 |- LogDecisaoIA (habilidade, consultou, motivo_escalonamento, bloqueio_conformidade)

Agendamento
 |- contato_id, vinculo_id, profissional_id, unidade_id, recurso_id
 |- inicio, fim, status, confirmado_por, canal_confirmacao
 |- fonte: interna | externa, id_externo
 |- HistoricoStatus (status, quem, quando)

ReservaTemporaria (slot, profissional_id, contato_id, expira_em)   <- trava de concorrencia

ListaEspera (contato_id, procedimento_id, profissional_id, preferencias, prioridade)

Regua (tipo: followup | confirmacao | pos_falta | reativacao)
 |- vinculo opcional, um so: procedimento_id | profissional_id | especialidade   <- 29/09/2026, so confirmacao e pos_falta
 |- Passo (offset, template_id ou usar_ia, condicao_parada)
 |- Execucao (contato_id, passo_id, enviado_em, entregue, respondido, custo)

EventoAtribuicao (contato_id, canal, origem, midia, campanha, capturado_em, metodo)
LogAuditoria (usuario_id, acao, entidade, entidade_id, quando, ip)

ContaDeAnuncios (conta act_..., pixel, token_conversoes*, token_leitura*)   <- * segredo, so o servidor le
 |- LeituraDoInvestimento (situacao, problema, lido_desde, lido_ate, atualizado_em)  <- 03/10/2026, so o sistema escreve
 |- GastoPorAnuncioNoDia (dia da conta, anuncio, campanha, valor)                    <- 03/10/2026, so admin e gestor leem
 |- GastoDaContaNoDia (dia da conta, valor)                                           <- 03/10/2026, total da conta
 |- Anuncio (anuncio, campanha, nome da campanha)                                     <- 03/10/2026, sem valor

EtapaDaJornada (chave, nome, papel, termos_chave[], termos_de_quem, descricao)  <- termos_de_quem e descricao desde 02/10/2026
MensagemPadrao (atalho, titulo, corpo, ativo, posicao)                        <- 02/10/2026, so texto
Atividade (contato_id, conversa_id, titulo, detalhes, para_o_dia, hora, responsavel_id,
           status: pendente | concluida | cancelada, origem: manual | automacao)  <- 02/10/2026
AutomacaoDeFluxo (etapa, gatilho, espera, acao, destino | etiqueta | atividade | nota, ativa)  <- 02/10/2026
 |- Execucao (contato_id, entrada_na_etapa, status, motivo, acao, etiqueta)  <- uma por entrada na etapa;
                                                                   acao e etiqueta: o que fez naquela execucao
```

---

## 6. CORTE DE ESCOPO: V1 CONTRA V2

**Critério:** entra no V1 só o que é necessário para a IA atender sozinha, agendar, confirmar, recuperar e provar o resultado.

### V1 (entra)

| Módulo | O que entra |
|---|---|
| 1. Inbox | Completo, com takeover, estados, contador de janela 24h, transcrição de áudio, log da IA |
| 2. Agente IA | Persona, conhecimento, habilidades, horário, simulador, guardrail de conformidade, versionamento |
| 3. Cadastro | Profissionais, horários, procedimentos, convênios, matriz de vínculo, recursos, pacotes, bloqueios, unidades. Desde 29/09/2026 as funções continuam e o lugar mudou: a matriz de vínculo é feita dentro do Procedimento, o bloqueio é ação da Agenda e os recursos ficam só no banco, com a trava, sem tela. Desde 02/10/2026 o convênio é marcado no profissional (quais atende) e no procedimento (quais cobrem) |
| 4. Agenda | Visão dia multi profissional, visão semana individual, arrastar e soltar, 10 status, reserva temporária, log |
| 5. Leads | Lista e kanban, 6 etapas, filtros, motivo de perda, importação com opt-in |
| 6. Pacientes | Ficha, linha do tempo, indicadores, etiquetas de risco e inativo, saldo de pacote, consentimento |
| 7. Follow-up | Réguas por etapa, texto fixo ou IA, janela de envio, bloqueio sem opt-in, métricas |
| 8. Confirmação | Régua geral por clínica e régua vinculada a médico, especialidade ou procedimento (confirmação e pós falta, desde 29/09/2026), botões de resposta rápida, painel do dia, régua pós falta, relatório de eficácia |
| 9. Lista de espera | Fila, reoferta automática ao cancelar, métrica de recuperação |
| 10. Dashboard | 4 indicadores, funil, origem por canal, desempenho da IA, custo. Desde 03/10/2026 (publicado): investimento lido da conta de anúncios da Meta, custo por lead e as colunas de investimento da tabela de campanhas (10.12). Desde 04/10/2026 (construído, publicação pendente): origem e número da campanha do Google pelo clique rastreado no site (10.13) |
| 11. Config | Multi-tenant, white-label, perfis, Cloud API, verificação Meta, templates, teto de gasto, opt-in, auditoria, anúncios da Meta (11.14) e do Google (11.15) |
| 12. Assinatura | Planos, gateway, inadimplência, cancelamento autoatendido, painel do dono |
| 14. Automações de fluxo | Escopo acrescentado em 02/10/2026: mover de etapa, etiquetar, criar atividade e nota interna por gatilho de etapa, sem envio ao paciente |
| 15. Atividades | Escopo acrescentado em 02/10/2026: atividades do lead e do paciente, página própria, Início e "criar lembrete" do Inbox |

### V2 (não entra, e precisa estar escrito no contrato)

Integrações com PMS (Módulo 13), campanha de reativação de inativo, aplicativo móvel, teleconsulta, financeiro e faturamento de convênio, prontuário eletrônico, NPS pós consulta, agente de voz, canais adicionais (Instagram Direct, e-mail), relatório comparativo entre clínicas para a agência.

---

## 7. INFRAESTRUTURA, SEGURANÇA E MANUTENÇÃO

Pedido na reunião e ausente da versão anterior deste documento.

### 7.1 Infraestrutura

**Recomendação: VPS nova e dedicada, não reaproveitar a existente.** Na reunião foi dito, sobre a VPS atual: *"faz um tempo que a gente não faz um preventivo nele, pode ser que alguém esteja farmando bitcoin lá e a gente não sabe."* Isso, dito em voz alta sobre um servidor que vai hospedar dado de saúde de paciente, é motivo suficiente para não usar aquela máquina.

| Item | Recomendação | Justificativa |
|---|---|---|
| Servidor de produção | VPS dedicada, exclusiva do produto, em datacenter no Brasil | LGPD art. 33: manter o dado no país remove a discussão de transferência internacional para tudo que não seja o LLM |
| Ambiente de homologação | VPS menor, separada, com dados fictícios | Testar régua de mensagem em produção significa mandar mensagem errada para paciente real |
| Banco de dados | Instância gerenciada ou com backup automático diário, retenção de 30 dias, restauração testada | Backup que nunca foi restaurado não é backup |
| Domínio | Titularidade no CNPJ da dona do produto, definida em D1. Subdomínio por clínica para o white-label | Domínio no nome pessoal de um sócio ou do desenvolvedor é passivo jurídico |
| Certificado TLS | Automático, renovação monitorada | |
| Monitoramento | Disponibilidade, erro, fila de mensagens, quality rating da Meta por tenant | O quality rating cair é um incidente de produto, não de marketing |
| Logs | Retenção mínima de 6 meses, com trilha de acesso a dado de paciente | Exigência prática do RIPD |
| Auditoria da VPS atual | Fazer, independentemente da decisão acima | Se houver comprometimento, ele afeta os clientes atuais da agência hoje |

`[PENDENTE]` Dimensionamento e custo mensal de infraestrutura dependem do volume de conversas das 15 clínicas (P3).

### 7.2 Manutenção recorrente

`[PREMISSA]` Não há benchmark público de preço de manutenção nesse recorte. O que segue é recomendação de estrutura, não de valor.

A manutenção precisa ser vendida como contrato com escopo, não como "o que aparecer". Estrutura sugerida:

| Faixa | O que cobre |
|---|---|
| **Sustentação (base)** | Correção de defeito, atualização de dependência e de segurança, monitoramento, backup, suporte ao time da agência dentro do SLA |
| **Evolução (banco de horas)** | Melhoria e funcionalidade nova, consumida por hora, com saldo mensal e acúmulo limitado |
| **Fora do contrato** | Integração nova com PMS, novo nicho white-label, migração de infraestrutura |

**SLA precisa estar escrito em horas**, porque é a variável de maior correlação com recompra no benchmark do setor (Simples Dental responde em 14 horas e tem 100% de recompra; iClinic responde em 16 dias e 21 horas e tem 50%). Sugestão de três níveis: crítico (sistema fora ou WhatsApp desconectado) em 2 horas úteis, alto (funcionalidade principal quebrada) em 8 horas úteis, normal em 3 dias úteis.

**Atenção comercial:** o valor da manutenção é o que vai para o SEBRAE segundo o que foi combinado na reunião. Ele precisa ser definido junto com o valor de desenvolvimento, não depois, porque o subsídio incide sobre o valor cheio do projeto.

---

## 8. CRONOGRAMA

`[PREMISSA]` Estimativa a validar com o time que vai desenvolver. Premissa: 1 desenvolvedor full stack sênior em tempo integral mais 1 designer em tempo parcial nas 4 primeiras semanas. Com 2 desenvolvedores, as fases 2 a 5 podem correr em paralelo e o total cai para cerca de 13 semanas.

| Fase | Semanas | Entrega | Marco de aceite |
|---|---|---|---|
| **0. Design e arquitetura** | 1 a 3 | 14 telas em alta fidelidade (claro e escuro), modelo de dados aprovado, decisões D1 a D3 fechadas | Telas aprovadas pela Conduzza e por 1 recepcionista real |
| **1. Fundação e WhatsApp** | 3 a 7 | Multi-tenant, autenticação, perfis, white-label, conexão Cloud API, verificação Meta, templates, Inbox completo | Uma clínica real conversando pelo Inbox, com takeover funcionando |
| **2. Cadastro e Agenda** | 6 a 10 | Módulos 3 e 4, incluindo matriz de vínculo, recursos, pacotes e reserva temporária | Recepcionista marca, remarca e cancela sem apoio |
| **3. Agente de IA** | 9 a 13 | Módulo 2 completo, com simulador, guardrail de conformidade e log | Agente responde preço, convênio e agenda sozinho em 20 conversas de teste, com zero violação de conformidade |
| **4. Leads, Pacientes e Réguas** | 12 a 16 | Módulos 5, 6, 7, 8 e 9 | Régua de confirmação rodando com botões de resposta rápida e status atualizando sozinho |
| **5. Dashboard, Config e Assinatura** | 15 a 18 | Módulos 10, 11 e 12 | Relatório de eficácia gerando o número de consultas recuperadas |
| **6. Piloto e ajuste** | 18 a 21 | 2 clínicas em produção, medição de linha de base, correções | Verificação D+30 da Seção 11 |

**Total estimado: 21 semanas, cerca de 5 meses**, do design ao piloto medido.

**Regra de sequenciamento não negociável:** medir a linha de base de no-show da clínica piloto **antes** de ligar qualquer régua. Sem linha de base não existe prova de resultado, e sem prova de resultado o preço não se sustenta na renovação.

---

## 9. MATRIZ DE ACEITE

| # | Critério | Atende? | Prova |
|---|---|---|---|
| 1 | Cobre tudo que foi dito na reunião | ✓ | Fila noturna (M1), preço R$ 600-700 (2.3), nicho médico e estético (M3.1, 3.7, 3.8), white-label multi nicho (11.2 e 11.3), agente por clínica (M2), matriz de vínculo (M3.5), agenda própria (M4), iClinic e Feegow (2.2 e M13), leads separados de pacientes (M5 e M6), follow-up saindo do n8n (M7), confirmação configurável (M8.1), dashboard de origem (M10), API oficial (11.5), VPS e domínio (7.1), manutenção recorrente (7.2), SEBRAE (D2 e P2), cronograma (Seção 8) |
| 2 | Diz o que é V1 e o que é V2 | ✓ | Seção 6, com justificativa do corte |
| 3 | Benchmark como fonte primária | ✓ | Seção 2, três relatórios anexos com URL por afirmação |
| 4 | Todo número com memória de cálculo | ✓ | Seções 2.4 (ROI, com a fração exata) e 3 (MRR, déficit e equilíbrio nos dois preços) |
| 5 | Nenhum dado alucinado, e o que não tem fonte está marcado | ✓ | Régua de confiança no topo. Marcados como `[PREMISSA]`: adoção de 60%, custo de time de R$ 15.000, régua de 72h/24h/3h, estrutura e SLA de manutenção, cronograma. Marcados como `[PENDENTE]`: custo por mensagem, regras do SEBRAE, volume de conversas, tempo de recepção brasileira |
| 6 | Riscos nomeados | ✓ | Ficha de Entrega (3 riscos), Seção 3 (alerta comercial), 2.5 (restrições legais e de mensageria) |
| 7 | Recomendação acionável, nunca "depende" | ✓ | Dois planos definidos (R$ 597 e R$ 897), ordem de integração definida, corte de escopo definido, VPS nova recomendada, cronograma de 21 semanas |
| 8 | Pronto para virar tela sem retrabalho | ✓ | `02_brief_telas_claude_design.md`, **14 telas** com componentes, estados, matriz de permissão, breakpoints numéricos e paleta validada em contraste |
| 9 | Sem travessão no corpo do texto | ✓ | Varredura programática, zero ocorrências |
| 10 | Alerta sobre decisão de alto impacto | ✓ | Seção 3, decisões D1, D2 e D3 travando o início do design |
| 11 | Documento auditado por terceiro | ✓ | Auditoria adversarial rodada sobre a versão 1.0. Correções aplicadas: erro aritmético no ROI, tese factualmente errada sobre concorrência, contagem de telas, três provas falsas nesta própria matriz, ausência de cronograma, infraestrutura e manutenção, e cinco lacunas de produto (opt-in, cobrança, verificação Meta, trava de concorrência, recuperação de falta) |

**Nada passou por média.** As quatro pendências da Seção 10 estão declaradas, não escondidas.

---

## 10. PENDÊNCIAS

**P1. Custo variável por clínica não fechado.** Falta a tabela vigente de preço por mensagem da Meta no Brasil (utility e marketing, em BRL, 2026) e o custo de LLM por conversa. Sem esses dois números a margem bruta é chute. **Ação: levantar antes de precificar.**

**P2. Regras do SEBRAE não confirmadas.** Percentual real, teto por projeto, escopo elegível, e se o prestador precisa ser credenciado. **Ação: pedir o edital ou termo de aprovação ao cliente antes de embutir o subsídio na proposta.**

**P3. Volume de conversas atual das 15 clínicas.** Sem isso não dá para dimensionar infraestrutura nem custo de mensagem por cliente.

**P4. Decisão D1 (propriedade do produto) em aberto**, e ela determina titularidade de domínio, contrato de manutenção e modelo de receita.

---

## 11. VERIFICAÇÃO D+30

A entrega só conta quando o número se move.

| Métrica | Meta | Base |
|---|---|---|
| Conversas resolvidas sem humano | ≥ 45% no mês 1, ≥ 55% no mês 3 | Abaixo do estado da arte de propósito (Notable 57%, Artera 65%, Zocdoc até 70%). Prometer 65% no mês 3 é prometer o topo mundial na estreia |
| Tempo médio de primeira resposta | Definir na primeira semana de piloto | `[PENDENTE]` Sem âncora de benchmark. Medir a linha de base humana antes de estipular meta |
| Taxa de confirmação | Melhoria de ≥ 20 pontos percentuais contra a linha de base da clínica | Não existe patamar absoluto publicado. Só delta contra a própria clínica é honesto |
| Redução de no-show | ≥ 25% contra a linha de base | Piso da literatura é 29% (Hasvold). Meta abaixo do piso, de propósito |
| Horas de recepção liberadas | Medir, não estipular | `[PENDENTE]` O dado de 66 minutos por dia é por médico e é de overhead telefônico. Não existe equivalente publicado para recepção brasileira |
| Consultas recuperadas por lista de espera | ≥ 4 por mês por clínica | `[PREMISSA]` A validar no piloto |

**Regra:** medir a linha de base ANTES de ligar o sistema.
