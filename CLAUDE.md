# CLAUDE.md

Regras permanentes do projeto **Conduzza Clínicas**. Leia este arquivo inteiro antes de qualquer tarefa. Ele tem precedência sobre suposições suas.

---

## 1. O que estamos construindo

SaaS multi-tenant que coloca uma recepcionista de IA no WhatsApp de clínicas médicas e de estética. Ela responde 24 horas, informa preço e convênio, agenda, remarca, cancela, confirma consulta e reoferta horário cancelado. O software também guarda leads, pacientes, agenda e mostra de qual campanha cada paciente veio.

**Documentação obrigatória, nesta ordem:**

| Arquivo | Quando ler |
|---|---|
| `docs/01_spec_funcional_conduzza_clinicas.md` | Antes de implementar qualquer módulo. É a fonte da verdade funcional |
| `docs/03_arquitetura.md` | Antes de criar arquivo, escolher biblioteca ou desenhar fluxo |
| `docs/04_modelo_dados.md` | Antes de qualquer migration |
| `docs/05_backlog.md` | Para saber o que fazer agora e em que ordem |
| `docs/02_brief_telas_claude_design.md` | Antes de construir qualquer tela. Tem paleta, tipografia, estados e componentes |

`docs/benchmarks/` é material de pesquisa. Não leia inteiro. Consulte só quando precisar justificar uma decisão de produto.

---

## 2. Stack (não trocar sem me perguntar)

| Camada | Escolha |
|---|---|
| Framework | Next.js 15, App Router, Server Components por padrão |
| Linguagem | TypeScript strict. `any` é erro, não estilo |
| Estilo | Tailwind CSS v4 + shadcn/ui |
| Estado de servidor | TanStack Query |
| Formulários | react-hook-form + Zod |
| Banco | Supabase Postgres, com RLS ligada em toda tabela |
| Auth | Supabase Auth |
| Tempo real | Supabase Realtime (Inbox e Agenda) |
| Arquivos | Supabase Storage |
| Jobs e filas | Tabela `job_queue` executada pelo **motor por pg_cron** (ligado em 02/09/2026): `pg_cron` + `pg_net` chamam `/api/webhooks/motor` na Vercel a cada 20s, que reivindica jobs com `FOR UPDATE SKIP LOCKED`. **Não existe mais worker em servidor nenhum** (`npm run worker` é só ferramenta local de teste). Runbook: `supabase/operacao/motor-por-cron.md` |
| Webhooks | Supabase Edge Functions (Deno) |
| Ícones | Lucide, traço 2px (padrão da biblioteca; decisão de 24/09/2026, alinhada ao design system) |
| Datas | date-fns com locale pt-BR |
| Sistema de agenda da clínica | Conceive e QuarkClinic (decisão do dono de 10/12/2026), pela camada `lib/integrations/agenda-externa/provider.ts`. **Só agenda e cadastro; nunca prontuário, prescrição, laudo, exame nem financeiro.** A credencial vive em `integracao_de_agenda_secret` e nunca volta para a tela. Detalhe no `docs/03`, seção 48 |
| Testes | Vitest (unidade) + Playwright (fluxo crítico) |
| LLM (agente de IA) | OpenAI pelo SDK oficial `openai`, em `lib/integrations/llm/` (decisão de 05/10/2026, no lugar da Anthropic). Responses API com `store: false` sempre (a única exceção é a transcrição de áudio, na linha seguinte); nada de Conversations, `previous_response_id`, Files, Vector Stores, Evals, Batch ou Agents. Agente `gpt-6.1-sol` desde 11/11/2026 (decisão do dono: "Modelo forte"; `gpt-6-luna` por configuração, `IA_MODELO_AGENTE`); verificador do CFM e classificador de entrada `gpt-6-luna` sem raciocínio. **Desde 01/12/2026 (decisão do dono), cada clínica escolhe na aba Prompt do Agente de IA o modelo (`gpt-6.1-sol`, padrão, ou `gpt-6-luna`), o nível de raciocínio (no lugar da temperatura, que a API recusa com raciocínio) e o prompt (o `TEXTO_FIXO_DO_AGENTE` é o padrão; o administrador da clínica e a equipe Conduzza editam, versionado como o resto).** O prompt editável não muda as travas do CFM: elas ficam no filtro de saída. `safety_identifier` é um HMAC de clínica e contato, nunca telefone. Liberado só para as clínicas que a equipe Conduzza habilitou no Painel geral (travas no `docs/04`, seção 17; LGPD e pendências no `docs/03`, seção do LLM); **desde 01/12/2026 (decisão do dono: "Pode desconsiderar esses 12 pré-requisitos"), o administrador liga "Atendendo os contatos" pela aba, sem o checklist da produção** (fica só versão publicada e número ligado). Risco informado e aceito: sem a rodada paga do CFM com o modelo real e sem contrato com a OpenAI e termo da clínica registrados |
| Transcrição de áudio (exceção à Responses API) | **Decisão do dono de 28/10/2026 (D-56): "Pode usar o whisper".** O áudio do paciente é transcrito pela API de transcrição da OpenAI (`audio.transcriptions.create`, modelo `whisper-1`, pelo SDK oficial), no nosso servidor, só em `lib/integrations/llm/transcricao.ts` e só no turno da IA (conversa com a IA, telefone liberado para mídia; desde a decisão do dono de 06/11/2026, áudio, foto e PDF valem sempre, sem chave na tela). É a ÚNICA chamada fora da Responses API: o endpoint não tem `store` nem `safety_identifier`, então vai só o áudio, sem o nome do arquivo do paciente e sem etiquetas (`audio.mp3`, `language: "pt"`, sem `prompt`), com prazo, uma nova tentativa, custo no teto da clínica e falha fechada (sem transcrição, a conversa vai para a equipe). A uazapi nunca transcreve (`transcribe: false`, sem `UAZAPI_OPENAI_KEY`). Imagem e documento (D-14/D-58) vão pela Responses API, no leitor de mídia (`lib/integrations/llm/leitor-de-midia.ts`), embutidos na chamada, sem Files, com saída fechada (a única string livre é o número da carteirinha, decisão do dono de 06/11/2026, validado no servidor e gravado só em `contact.insurance_card`); o agente nunca vê o arquivo nem o número. Retenção e LGPD no `docs/03`, seção 14. |

---

## 3. Regras que não se negociam

### 3.1 Multi-tenant e LGPD

- **Toda tabela de dado de negócio tem `clinic_id NOT NULL` e RLS ligada.** Sem exceção.
- **Nunca** filtrar tenant só no código da aplicação. O filtro vive na policy do Postgres. Se a RLS falhar, o dado não pode vazar.
- Dado de saúde é dado sensível (LGPD art. 5º, II). Conversa de paciente conta como dado de saúde.
- Toda leitura de dado de paciente por usuário humano vai para `audit_log`.
- Nunca logar conteúdo de mensagem de paciente em log de aplicação, Sentry ou console.
- **Conversões para a Meta (decisão do dono de 16/11/2026, a D6: "Tudo, desconsidere o lgpd do nosso lado"):** a clínica escolhe na aba "Anúncios e rastreio" (passo Envio das conversões; era a aba "Anúncios da Meta" até 17/11/2026) como os dados saem (só o identificador do clique, ou também o telefone) e liga o envio. O telefone sai sempre em SHA-256 e sem corte por autorização. Nunca saem conteúdo de conversa, nome nem procedimento. Ligar o envio exige Pixel, modo e token, no banco (CHECK e gatilho; migration `20261116100000`). Risco informado ao dono e aceito: o evento ligado ao telefone é dado de saúde compartilhado com a Meta, e a Meta pode barrar eventos de fundo de funil de contas de saúde.

### 3.2 Conformidade CFM (isso pode fechar a clínica do cliente)

O agente de IA **não pode**, em hipótese alguma:
- fazer triagem de sintoma ou orientar clinicamente (Resolução CFM 2.314/2022, teletriagem é ato médico privativo)
- prometer ou garantir resultado (Resolução CFM 2.336/2023, art. 11, XII)
- indicar medicamento, dosagem ou diagnóstico
- fazer oferta casada de procedimento

**Exceção única, o preparo aprovado pelo responsável técnico (D-80, autorizada pelo dono em 03/11/2026: "Preciso que nesses casos, ele deixe ela recomendar"):** a orientação de preparo de um procedimento, escrita pela clínica e aprovada no sistema pelo responsável técnico (RT) dela, pode conter remédio, dose e jejum. Ela não é texto da IA: sai como mensagem do sistema, palavra por palavra, montada pelo banco a partir da versão aprovada (cabeçalho fixo, o texto aprovado e o rodapé fixo) e conferida por hash no gatilho de `message`; não passa pelo filtro, só sai com a aprovação em vigor (RT vigente, mesmo texto e mesmo nome do procedimento) e para na hora com a suspensão ou a troca do RT. A régua de confirmação manda no `{{preparo}}` só esse texto em vigor, conferido por hash. Só o RT vigente aprova: nem o administrador nem a equipe Conduzza. A exceção vale só para remédio, dose e jejum: promessa, oferta casada, antes e depois, preço e link continuam proibidos também no texto aprovado (recusados ao salvar e ao aprovar e conferidos de novo a cada envio, pela IA e pela régua). A IA nunca escreve, lê, resume nem completa o preparo: ela só escolhe o procedimento (ferramenta `enviar_preparo`) e, por decisão do dono de 06/11/2026 (remédios, opção A), pode mandar antes dele uma frase curta de conversa, de até 160 caracteres, que passa pelo filtro inteiro e por uma regra própria e nunca cita remédio, dose ou como tomar (barrada, sai só o texto aprovado). O texto aprovado nunca vai à OpenAI (nem no histórico, nem quando a régua o mandou). Fora dessa mensagem, tudo acima continua valendo: o filtro na saída barra qualquer preparo que o modelo escreva (jejum, dieta, remédio, dose, cuidados, a resposta curta à pergunta de jejum ou um trecho copiado de um texto da clínica), a pergunta geral de como tomar o remédio do exame ou do preparo, sem remédio pelo nome e sem situação da pessoa, é pedido do texto aprovado (decisão do dono de 06/11/2026); a dúvida sobre o preparo aplicada à pessoa, ou o pedido dele junto de uma situação dela, passa para a equipe.

**A introdução nessa mensagem (decisão do dono em 06/11/2026, opção A: "a IA escreve a conversa em volta e o sistema envia a orientação exata"):** antes do texto aprovado, na mesma mensagem, a IA pode mandar uma frase curta de conversa, de até 160 caracteres. Ela passa pelo filtro inteiro e por uma regra própria que só bloqueia (sem nome de remédio, número, unidade, como tomar nem sintoma; `problemaDaIntroducao` e `preparo_introducao_valida`). Barrada ou com falha, sai só o texto aprovado, sem passar a conversa, e a trilha da decisão registra. O gatilho de `message` continua exigindo o texto aprovado igual, palavra por palavra, depois da introdução.

Isso é implementado como **filtro na saída**, rodando depois do LLM e antes do envio, não como instrução de prompt. Prompt não é garantia. Ao bloquear: não envia, escala para humano, grava em `ai_decision_log`. **Reescrita (decisão do dono de 11/11/2026):** a resposta escrita pelo modelo e barrada só por formato, por fato não confirmado (ação, horário, convênio, endereço), por preço fora do turno ou por dúvida do verificador ganha UMA reescrita, sem ferramenta, com um aviso fixo do motivo, e passa pelo filtro inteiro de novo; barrada de novo, sem tempo ou com falha, escala como acima. Bloqueio do CFM escala na hora, sem reescrita. Nada barrado sai; a decisão gravada é a do texto que saiu, e a reescrita fica na trilha e no log `ia_agente_reescreveu` (sem texto). O filtro tem duas camadas (`lib/domain/conformidade/`): regras determinísticas, que só bloqueiam, e o verificador por modelo; aprovar exige as duas. **Desde a decisão do dono de 11/11/2026 ("Só regras médicas"), o verificador por modelo julga só as oito vedações do CFM; formato e fato (ação, horário, convênio, endereço, preço) ficam só com as regras determinísticas** (os nove casos de fato que só o modelo pegava são risco aceito, `docs/03`, seção 41). **Falha fechada:** verificador fora do ar, prazo estourado, recusa ou saída inválida bloqueiam. Ao bloquear ou escalar, o paciente recebe uma frase fixa aprovada pelo dono, nunca escrita pela IA.

**Anota e continua (decisão do dono de 23/11/2026):** quando a pessoa pergunta algo que a clínica não cadastrou (valor, procedimento, profissional, unidade, requisito, convênio), a IA não passa a conversa: chama `anotar_para_a_equipe`, que grava uma nota interna e a etiqueta "Pergunta para a equipe" (migration `20261123120000`), e segue o atendimento. A pergunta anotada nunca vai para log, trilha nem `ai_decision_log`. A resposta só pode dizer que deixou anotado se a ferramenta rodou no turno, e nunca promete prazo (com prazo, reescreve uma vez; de novo, passa). Erro passageiro (prazo, 429 de ritmo, 503, conexão) devolve o job à fila uma vez, sem nada sair; o erro do próprio modelo não conta para `falhas_seguidas`. Tudo o que passava para a equipe por regra continua passando (CFM, sintoma, urgência, desconto, menor, outra pessoa, pedido de falar com alguém, reclamação).

**Curiosidade geral de estética (decisão do dono de 23/11/2026):** a pergunta geral sobre procedimento estético, sem situação da pessoa, que o portão e o classificador apontam só como sintoma ou assunto clínico, recebe a frase fixa aprovada pelo dono, palavra por palavra ("Essa é uma dúvida que o profissional responde na avaliação, porque cada caso é visto pessoalmente. Quer marcar uma avaliação?", `FRASE_DA_CURIOSIDADE_DE_ESTETICA`, travada por teste), sem o agente rodar e passando pelo filtro inteiro (verificador fora do ar segura). A pergunta com situação da pessoa continua passando para a equipe.

### 3.3 Canal WhatsApp

**Decisão do dono do produto em 19/08/2026, revisando a regra original ("só API oficial"):** o canal inicial é o **uazapi** (API não oficial, pareamento por QR), na modalidade "uazapi agora, oficial depois". Todo código de canal passa pela **camada adaptadora** em `lib/integrations/whatsapp/provider.ts` (provedores `fake`, `uazapi` e, no futuro, `cloud_api`): migrar para a Cloud API oficial é trocar configuração, nunca reescrever. Riscos informados e aceitos para o período de validação: possibilidade de banimento do número por automação não oficial (agravada por disparo em massa), ausência de quality rating (monitorar desconexões como proxy) e botões interativos sem garantia (fallback automático em texto numerado).

O que **não** mudou com essa decisão:

- **Nunca disparar para contato sem `consent.active = true`.** No canal não oficial isso importa ainda mais: denúncia de spam acelera banimento.
- Webhook **idempotente**: `wa_message_id` é chave única, venha de onde vier.
- Toda mensagem enviada grava custo (`cost_cents`): 0 e `billable = false` no uazapi; a tabela `message_pricing` alimenta o cálculo quando o canal oficial existir.
- Disparo em massa (réguas) passa obrigatoriamente pela `job_queue` com rate limit por instância. O atraso anti-ban do provider vale só para resposta 1:1.
- **Janela de 24 horas e templates aprovados são conceitos do canal oficial:** o código fica atrás de `isOfficialChannel` e não aparece na UI com uazapi/fake.
- Nenhum dado de paciente em log, em nenhum canal.

### 3.4 Cadastro e acesso (escopo acrescentado em 20/08/2026)

Decisão do dono do produto, fora do backlog original: o sistema tem **cadastro público**. A pessoa se cadastra criando a clínica (e vira administradora dela) ou pedindo entrada numa clínica existente com o código dela. O convite nominal por e-mail continua existindo.

- **Quem entra por código nasce `pendente`** e a RLS bloqueia todo dado de paciente até um administrador liberar escolhendo o papel. Um código vazado não vira acesso a conversa de paciente.
- O código é rotacionável e desligável pela clínica.
- Convite por e-mail entra ativo, porque já é nominal.
- Criação de clínica, marca e vínculo acontece **numa transação só**, no gatilho `handle_new_user`.
- Ninguém altera o próprio papel nem se autoaprova (gatilho `impedir_auto_aprovacao`).
- Papel `leitura` **não escreve** dado de paciente: a checagem vive na policy (`user_can_write`) e também nas Server Actions, porque esconder botão não protege nada.
- Consentimento revogado **não pode ser reativado**: o descadastro do paciente é definitivo até ele autorizar de novo.

### 3.5 Agenda

- **Conflito de horário é impedido pelo banco**, com exclusion constraint (`btree_gist`), não por checagem no código. Duas requisições simultâneas não podem marcar o mesmo slot.
- Reserva temporária (`slot_hold`) expira sozinha. A IA oferece horário, o slot trava por 10 minutos.
- Falta (`no_show`) é sempre ação explícita de alguém. Nunca inferida por passagem de tempo.

### 3.6 Datas e fuso

- Guardar sempre em `timestamptz` (UTC no banco).
- Exibir sempre no fuso da clínica (`clinic.timezone`, padrão `America/Fortaleza`).
- Nunca usar `new Date()` sem fuso explícito em lógica de régua ou agenda.

---

## 4. Regras de código

- Server Components por padrão. `"use client"` só quando houver estado, evento ou hook de browser.
- Toda mutação passa por Server Action ou Route Handler com validação Zod na entrada. Nunca confiar no cliente.
- Nomes de arquivo em `kebab-case`. Componentes em `PascalCase`. Tabelas e colunas em `snake_case`.
- Nada de `console.log` em código que vai para a branch principal.
- Tipos do banco são **gerados**, nunca escritos à mão: `supabase gen types typescript`.
- Toda função que fala com serviço externo (Meta, LLM, gateway) fica em `lib/integrations/` e tem retry com backoff e timeout explícito.
- Preferir composição a abstração precoce. Não crie camada genérica antes do terceiro caso de uso.

---

## 5. Regras de interface

**Visual plano (decisão do dono de 26/11/2026, substitui parte da de 24/09):** o dono achou o sistema com "cara de IA" e trocou o visual. **Ficam** o logo e as cores da marca (lime `#b2e54f`, ink `#051813`, menu lateral ink com o logo). **Saem** a Manrope e a JetBrains Mono (agora a fonte do sistema, `system-ui`, a mesma do WhatsApp Web), o canvas papel quente (agora fundo branco e cinzas da rampa ink), as sombras em repouso (só menu aberto e janela têm sombra), os cantos grandes (cartão 8px, controle 6px), o rótulo em caixa alta acima de título, o ícone dentro de quadrado colorido e o ícone de brilho para a IA (agora `Bot`). **Texto:** a tela mostra e não explica. Título sem parágrafo embaixo, sem subtítulo em cada cartão, sem frase embaixo de cada item, sem caixa de "Dica:"; ajuda num ícone com dica ou em uma linha curta, só onde evita erro (apagar sem volta, LGPD, CFM, consentimento). Prévia e referências: https://claude.ai/artifact/EL35q6x9JCmstnuGb7anrW. O resto abaixo continua valendo onde não conflita com isto (acessibilidade, status em 3 camadas, sem travessão).

**Largura e espaço (decisão do dono de 28/11/2026):** as telas ocupam a largura toda, inclusive em monitor largo (o dele tem uns 2190px úteis). Nada de limite de 1240px, de coluna estreita centralizada (a conversa do Atendimento usa o fio inteiro) nem de linha só com botões: ações dividem a linha com os filtros ou vão para o cabeçalho do cartão. Texto de ajuda que reservava altura em todas as colunas vira ícone com dica. Antes de entregar tela, conferir também em 2190px de largura.

**Fonte da verdade visual (decisão de 24/09/2026, substitui a de 19/08):** a identidade é a do `Conduzza Design System/` (Manrope e JetBrains Mono, lime `#b2e54f`, ink `#051813`, canvas papel quente, cartões de raio 16 com uma borda fina e uma sombra baixa, sidebar ink de 248px que recolhe para 64px abaixo de 1600px, **claro por padrão**). A especificação de adoção, com os valores exatos e os desvios de acessibilidade, está em `docs/06_adocao_design_system.md`. Onde um tom ou tamanho do design system reprova contraste AA ou o alvo de 40px, ele desce um passo na mesma rampa ou cresce até 40px (autorizado pelo dono). O `docs/02_brief_telas_claude_design.md` continua valendo para **comportamento e conteúdo** das telas (os 12 módulos, os 10 status, a matriz de papéis, os estados obrigatórios). Onde os dois divergem em aparência, vale o design system; onde divergem em regra, vale o brief. O `design_handoff_conduzza_atendimento_ia/` fica só como histórico.

Resumo do que mais se erra:

- Claro por padrão, escuro obrigatório. Use os tokens de `app/globals.css`, nunca hex solto no componente.
- **Todo status é comunicado por 3 camadas: ícone com forma distinta, rótulo em texto e cor.** Nunca só cor. Nunca o mesmo ícone em cores diferentes.
- Proibido: gráfico de pizza, rosca, barra empilhada, medidor, treemap e 3D. Barras horizontais ou linha com marcadores.
- Proibido: gradiente decorativo, vidro fosco, sombra colorida, ilustração 3D.
- **Nenhum travessão no texto de interface.** Nem em copy, nem em placeholder, nem em mensagem de erro. Use vírgula, dois pontos ou parênteses.
- Linguagem de recepcionista, não de programador: "Assumir" e não "handoff", "clínica" e não "tenant", "autorização para receber mensagens" e não "opt-in".
- Alvo de toque mínimo de 40x40px. Contraste WCAG AA (4.5:1 em texto, 3:1 em borda de controle).
- Ação sem permissão fica visível e desabilitada, com dica. Nunca escondida.

---

## 6. Definição de pronto

Uma tarefa só está pronta quando **tudo** abaixo é verdade:

- [ ] `npm run build` passa sem erro e sem warning novo
- [ ] `npm run typecheck` e `npm run lint` limpos
- [ ] RLS testada: um usuário da clínica A **não** consegue ler dado da clínica B (teste automatizado, não inspeção visual)
- [ ] Estados de vazio, carregando e erro implementados, não só o caminho feliz
- [ ] Tema claro e escuro conferidos
- [ ] Nenhum dado de paciente em log
- [ ] Se mexeu em envio de mensagem: opt-in verificado e custo gravado
- [ ] Se mexeu em agenda: teste de duas marcações simultâneas no mesmo slot
- [ ] Se mexeu no agente de IA ou no filtro: bateria de conformidade verde (`tests/unit/conformidade`, roda no prebuild) e nenhum teste chama a OpenAI (o pacote `openai` é trocado por um stub nas configs do vitest e, por qualquer caminho de import, o fetch dos testes recusa host da OpenAI ou da Anthropic: `tests/setup/sem-rede-de-llm.ts`)

---

## 7. Como trabalhar comigo

- **Não invente escopo.** Se não está em `docs/01` ou em `docs/05_backlog.md`, pergunte antes de construir.
- **Não invente dado.** Se falta uma informação (preço da Meta, regra de convênio, número), pare e pergunte. Não preencha com valor plausível.
- Antes de tarefa grande, mostre o plano e espere confirmação.
- Se encontrar contradição entre os documentos, pare e aponte. Não escolha sozinho.
- Se eu pedir algo que quebra uma regra da Seção 3, me avise antes de fazer.
- Prefira dizer "isso vai dar problema porque X" a entregar calado.
