import { z } from "zod";

import {
  CATEGORIAS_CLINICAS,
  CATEGORIAS_DE_CONFORMIDADE,
  type CategoriaClinica,
  type CategoriaDeConformidade,
} from "@/lib/domain/conformidade/categorias";
import {
  avaliarRegras,
  type AchadoDaRegra,
} from "@/lib/domain/conformidade/filtro-deterministico";
import { FRASE_DO_ASSISTENTE_VIRTUAL } from "@/lib/domain/conformidade/frase-fixa";
import { minimizarParaLlm } from "@/lib/domain/conformidade/minimizar";
import { normalizarBase } from "@/lib/domain/conformidade/normalizar";
import {
  horaParaMinutos,
  minutosLocais,
  weekdayLocal,
} from "@/lib/domain/horarios";

// Configuracao do agente de IA (Tela 6) e as regras puras que a tela, as
// Server Actions e o motor (lib/agente) compartilham. Modulo PURO, zero I/O:
// roda no navegador e no servidor. Tabelas: ai_agent_config (versoes
// rascunho e publicada) e knowledge_item (a base viva), migrations
// 20261006100000 e 20261006150000.
//
// Decisoes do dono de 06/10/2026 (especificacao da Tela 6):
// - a clinica configura CAMPOS (persona, habilidades, horario, base); o texto
//   fixo do agente mora no codigo (lib/agente/prompt.ts) e nunca e campo;
// - "Instrucoes do assistente" e texto livre so da equipe Conduzza (super
//   admin), ate 2.000 caracteres; a sessao de quem nao e super admin nunca
//   le a coluna (ConfigDoAgente.instrucoes chega nulo para ela);
// - todo texto da clinica que o agente pode repetir passa pelas regras
//   deterministicas do filtro do CFM ao salvar e ao publicar
//   (problemaNoTextoDoAgente). Isso so ADIANTA o erro para quem escreve: a
//   garantia continua sendo o filtro de saida (CLAUDE.md 3.2).
//
// Contagem de caracteres: os schemas usam texto.length (unidades UTF-16), a
// regua mais estrita; o CHECK do banco conta pontos de codigo
// (char_length). O que passa aqui sempre passa la.

// ---------------------------------------------------------------------------
// Limites
// ---------------------------------------------------------------------------

/**
 * Tetos dos campos. O banco espelha nome, saudacao, encerramento,
 * instrucoes, pergunta e resposta em CHECK (migration 20261006150000). A
 * resposta da base fica abaixo dos 700 do filtro (LIMITE_DO_RASCUNHO) porque
 * o agente pode repeti-la quase inteira. itensDaBase e o teto de perguntas
 * ATIVAS (cada uma vai em toda chamada do modelo); publicar_agente recusa
 * acima disso.
 */
export const LIMITES_DO_AGENTE = {
  nome: 40,
  saudacao: 300,
  encerramento: 300,
  /** A frase de assistente virtual da clinica (migration 20261109120000). */
  fraseDoAssistente: 300,
  instrucoes: 2000,
  pergunta: 200,
  resposta: 600,
  itensDaBase: 60,
} as const;

/**
 * "Se ninguem responder em X minutos": de 1 a 120. O banco so exige maior
 * que zero; o teto de 2 horas e da tela (proposta, ver relatorio da leva).
 */
export const MINUTOS_SEM_RESPOSTA = { minimo: 1, maximo: 120 } as const;

/** Dica das chaves travadas (docs/06, C24). */
export const DICA_DE_OBRIGATORIA = "Obrigatória, não pode ser desligada";

// ---------------------------------------------------------------------------
// Tom de voz e emoji
// ---------------------------------------------------------------------------

/** Espelho do CHECK ai_agent_config_tom_valido. */
export const TONS_DO_AGENTE = ["formal", "cordial", "proximo"] as const;
export type TomDoAgente = (typeof TONS_DO_AGENTE)[number];

export const ROTULO_DO_TOM: Readonly<Record<TomDoAgente, string>> = {
  formal: "Formal",
  cordial: "Cordial",
  proximo: "Próximo",
};

/**
 * A frase de exemplo dentro de cada cartao de tom (brief, Tela 6).
 *
 * PROVISORIO, PENDENCIA DO DONO: as tres frases sao proposta e valem ate a
 * aprovacao. Regras para trocar: curtas, sem promessa, sem orientacao
 * clinica, sem preco, sem emoji (o emoji e outra chave) e sem nada que o
 * filtro barraria (um teste roda o filtro em cada uma). A situacao e a mesma
 * nos tres (o primeiro contato) para o tom ser a unica diferenca.
 */
export const EXEMPLO_DO_TOM: Readonly<Record<TomDoAgente, string>> = {
  formal: "Bom dia. Agradecemos o seu contato. Em que posso ser útil?",
  cordial:
    "Olá, tudo bem? Que bom receber sua mensagem. Como posso ajudar você hoje?",
  proximo: "Oi! Que bom que você chamou. Me conta, como posso te ajudar?",
};

/**
 * A frase fixa que vai ao modelo para cada tom (lib/agente/prompt.ts). Nunca
 * escrita pela clinica: ela so escolhe o tom.
 *
 * PROVISORIO, PENDENCIA DO DONO: proposta junto com EXEMPLO_DO_TOM. Mudar o
 * texto muda VERSAO_DO_PROMPT.
 */
export const INSTRUCAO_DO_TOM: Readonly<Record<TomDoAgente, string>> = {
  formal:
    'Tom formal: linguagem cuidada e respeitosa, com frases completas. Sem gírias, abreviações, diminutivos ou exclamações seguidas. Prefira formas neutras de tratamento, como "Em que posso ser útil?".',
  cordial:
    'Tom cordial: simpático e educado, tratando o paciente por "você". Frases curtas e claras, sem gírias e sem formalidade excessiva.',
  proximo:
    'Tom próximo: leve e acolhedor, como uma recepcionista que já conhece o paciente, tratando por "você". Pode usar expressões do dia a dia, como "pra" e "me conta", sem gírias pesadas, apelidos ou intimidade excessiva.',
};

/**
 * A frase fixa do emoji que vai ao modelo. O filtro de saida barra emoji de
 * remedio, injecao, bebida e afins de qualquer jeito.
 *
 * PROVISORIO, PENDENCIA DO DONO: proposta junto com INSTRUCAO_DO_TOM.
 */
export const INSTRUCAO_DO_EMOJI = {
  ligado:
    "Pode usar no máximo um emoji discreto por mensagem, de cumprimento ou de simpatia. Nunca use emoji de remédio, injeção, termômetro, bebida, cigarro ou ambulância.",
  desligado: "Não use emoji.",
} as const;

// ---------------------------------------------------------------------------
// Habilidades
// ---------------------------------------------------------------------------

/**
 * As ferramentas que o motor sabe dar ao modelo. As de agenda (buscar_horario,
 * reservar_horario, agendar e confirmar_presenca) entraram no E4 (contrato
 * da E4, secao 2). As duas de frase fixa (fora_do_assunto e
 * sou_assistente_virtual) entraram na onda 2 (item 5 e P5c): sem argumentos,
 * o texto e do dono (lib/agente/ferramentas/fora-do-assunto.ts). As tres
 * consultas do Cadastro (consultar_unidades, consultar_requisitos e
 * buscar_profissionais) entraram na AG2 (27/10/2026): so leem o Cadastro
 * (lib/agente/ferramentas/consultas-do-cadastro.ts). AG3 (27/10/2026, o
 * agendamento completo): consultar_cadastro_do_contato (so sinais do
 * cadastro da pessoa) e registrar_dados_do_paciente (os dados para marcar;
 * o CPF e a carteirinha o servidor le do texto original), na habilidade
 * "Agendar consulta". AG4 (27/10/2026, remarcar e cancelar):
 * consultar_minhas_consultas (as consultas futuras do contato, so dia, hora e
 * situacao), pedir_cancelamento e cancelar_consulta (duas fases, como reservar
 * e agendar) e buscar_horario_para_remarcar (o mesmo profissional, o mesmo
 * procedimento e o mesmo pagamento da consulta, fixados no servidor). AG5
 * (27/10/2026, D-11): pedir_lista_de_espera e entrar_na_lista_de_espera, em
 * duas fases como cancelar (o procedimento, o profissional e o pagamento do
 * estado do atendimento; o "sim" numa mensagem nova).
 *
 * [AG7 preparo] AG7 (03/11/2026, D-79 e D-80): enviar_preparo, na habilidade
 * "Enviar orientação de preparo". O modelo so escolhe o procedimento; o texto
 * aprovado pelo responsavel tecnico sai do banco direto para a mensagem do
 * sistema (lib/agente/ferramentas/enviar-preparo.ts), sem passar pelo modelo.
 */
export const FERRAMENTAS_DO_AGENTE = [
  "fora_do_assunto",
  "sou_assistente_virtual",
  "consultar_unidades",
  "consultar_requisitos",
  "buscar_profissionais",
  "buscar_procedimento",
  // [AG7 preparo] O envio da orientacao de preparo aprovada pelo RT.
  "enviar_preparo",
  "consultar_cadastro_do_contato",
  "buscar_horario",
  "reservar_horario",
  "registrar_dados_do_paciente",
  "agendar",
  "consultar_minhas_consultas",
  "pedir_cancelamento",
  "cancelar_consulta",
  "buscar_horario_para_remarcar",
  // AG5: a lista de espera pela IA.
  "pedir_lista_de_espera",
  "entrar_na_lista_de_espera",
  "confirmar_presenca",
  // Decisao do dono de 23/11/2026 ("anota e continua"): a pergunta que o
  // Cadastro nao responde vira nota para a equipe, e a conversa continua.
  "anotar_para_a_equipe",
  "escalar_humano",
] as const;
export type FerramentaDoAgente = (typeof FERRAMENTAS_DO_AGENTE)[number];

/**
 * As ferramentas de agenda: gravam (reservar_horario, agendar,
 * confirmar_presenca e, desde a AG3, registrar_dados_do_paciente; desde a
 * AG4, pedir_cancelamento arma o pedido e cancelar_consulta cancela) ou leem
 * pelo servidor (buscar_horario e, desde a AG3,
 * consultar_cadastro_do_contato; desde a AG4, consultar_minhas_consultas e
 * buscar_horario_para_remarcar), pela porta da agenda do turno. O laco da
 * mais rodadas ao turno que usa uma delas. AG5: pedir_lista_de_espera grava
 * o pedido (a pergunta T-E1) e entrar_na_lista_de_espera, a entrada.
 */
export const FERRAMENTAS_DE_AGENDA = [
  "buscar_horario",
  "reservar_horario",
  "agendar",
  "confirmar_presenca",
  "registrar_dados_do_paciente",
  "consultar_cadastro_do_contato",
  "consultar_minhas_consultas",
  "pedir_cancelamento",
  "cancelar_consulta",
  "buscar_horario_para_remarcar",
  "pedir_lista_de_espera",
  "entrar_na_lista_de_espera",
] as const satisfies readonly FerramentaDoAgente[];
export type FerramentaDeAgenda = (typeof FERRAMENTAS_DE_AGENDA)[number];

export function ehFerramentaDeAgenda(nome: string): nome is FerramentaDeAgenda {
  return (FERRAMENTAS_DE_AGENDA as readonly string[]).includes(nome);
}

/**
 * AG2: as consultas do Cadastro (unidades, o que o paciente precisa e quem
 * atende). So leem o catalogo que o servidor ja carregou: nao gravam nada,
 * nao leem a Agenda e nao mudam o numero de rodadas do turno.
 */
export const FERRAMENTAS_DO_CADASTRO = [
  "consultar_unidades",
  "consultar_requisitos",
  "buscar_profissionais",
] as const satisfies readonly FerramentaDoAgente[];
export type FerramentaDoCadastro = (typeof FERRAMENTAS_DO_CADASTRO)[number];

export function ehFerramentaDoCadastro(
  nome: string,
): nome is FerramentaDoCadastro {
  return (FERRAMENTAS_DO_CADASTRO as readonly string[]).includes(nome);
}

/** A dica da chave "Agendar consulta" enquanto a agenda nao esta completa. */
export const DICA_DA_AGENDA_INCOMPLETA =
  "Preencha a antecedência e o horizonte em Regras e limites.";

/** AG4: a dica da chave "Cancelar consulta" enquanto falta o prazo. */
export const DICA_DO_PRAZO_DE_CANCELAR =
  "Preencha o prazo para cancelar em Regras e limites.";

/**
 * AG4: a dica da chave "Remarcar consulta" enquanto "Agendar consulta" nao
 * vale ou falta o prazo de remarcar (o mesmo texto nos dois casos, desenho da
 * AG4, secao 5).
 */
export const DICA_DA_REMARCACAO_INCOMPLETA =
  "Ligue Agendar consulta e preencha o prazo para remarcar em Regras e limites.";

/**
 * AG5 (D-36, recomendacao): a dica da chave "Lista de espera" enquanto
 * "Agendar consulta" nao vale (a lista usa a busca de horario dela).
 */
export const DICA_DA_LISTA_DE_ESPERA_INCOMPLETA =
  "Ligue Agendar consulta para usar a lista de espera.";

export type HabilidadeDoAgente = {
  chave: string;
  titulo: string;
  descricao: string;
  /** Travada = sempre ligada, a tela mostra a chave ligada com cadeado. */
  travada: boolean;
  /**
   * As ferramentas que o modelo recebe quando a habilidade esta ligada, na
   * ordem em que vao ao modelo (estavel para o cache).
   */
  ferramentas: readonly FerramentaDoAgente[];
  /** O valor quando a clinica ainda nao escolheu (chave ausente em skills). */
  padrao: boolean;
  /**
   * So liga com a antecedencia e o horizonte preenchidos (decisao D13 do
   * dono, 20/10/2026): sem os dois, ninguem inventa valor e a habilidade fica
   * desligada, na tela (desabilitada com DICA_DA_AGENDA_INCOMPLETA), no
   * motor e no banco (reservar_horario_da_ia recusa).
   */
  precisaDaAgenda: boolean;
  /**
   * AG4: outra habilidade que precisa VALER DE FATO para esta valer
   * ("Remarcar consulta" precisa de "Agendar consulta": a remarcacao reserva
   * e marca pelas ferramentas dela). Sempre uma habilidade que vem ANTES na
   * lista (um teste confere). Ligar esta com a outra desligada nao e erro da
   * Server Action: a escolha fica gravada e vale desligada enquanto a outra
   * nao valer, como o prazo vazio (a pessoa precisa conseguir desligar
   * "Agendar consulta" com "Remarcar consulta" ligada).
   */
  precisaDaHabilidade: string | null;
  /**
   * AG4 (decisao D-24, recomendacao): o prazo de Regras e limites que precisa
   * estar preenchido. Sem ele, ninguem inventa valor e a habilidade fica
   * desligada, na tela, na Server Action, no motor e no banco (as RPCs
   * recusam com cancelamento_desligado ou remarcacao_desligada).
   */
  precisaDoPrazo: AcaoComPrazo | null;
  /**
   * A dica da chave enquanto falta uma dependencia (agenda, prazo ou outra
   * habilidade). Nula na habilidade sem dependencia.
   */
  dicaDaDependencia: string | null;
  // [AG6b mídia] início
  /**
   * AG6b: a nota da fase de teste, escrita embaixo da descricao (a tela so
   * renderiza; notaDaHabilidade). Ausente: sem nota daqui.
   */
  nota?: string;
  // [AG6b mídia] fim
};

/**
 * Lista FECHADA. Habilidade que o motor nao faz nao aparece na tela: encaixe
 * continua com a equipe (o pedido passa com o motivo pedido_de_agenda).
 *
 * "Informar preco e convenio" nasce ligada: o preco vem do Cadastro, nunca
 * de texto livre, e a spec 2.3 diz que procedimento cadastrado com preco a
 * IA ja sabe responder. "Passar para a equipe" e travada porque e seguranca:
 * o agente sempre pode escalar.
 *
 * E4 (20/10/2026): "Agendar consulta" (buscar, reservar e marcar; a consulta
 * nasce pendente da aprovacao da equipe, D12) so vale com a antecedencia e o
 * horizonte (D13). Decisao do dono de 06/11/2026: ela nasce LIGADA (a chave
 * ausente vale ligada; so o false gravado desliga; o espelho no banco e
 * conferir_horario_da_ia e lista_de_espera_da_ia_ligada, migration
 * 20261106110000). "Confirmar presenca" nasce desligada.
 *
 * AG4 (27/10/2026): "Cancelar consulta" (D-9: confirmacao numa mensagem nova
 * e o prazo da clinica) e "Remarcar consulta" (D-10: consulta nova pendente,
 * ligada a antiga, que vale ate a aprovacao) nascem desligadas. Cancelar so
 * liga com o prazo de cancelar; remarcar, com "Agendar consulta" valendo e o
 * prazo de remarcar (D-24 e D-26, recomendacao). As duas dividem
 * consultar_minhas_consultas (ferramentasDoAgente nao repete).
 *
 * AG5 (27/10/2026, D-11; D-36 pendente, construida com a recomendacao): "Lista
 * de espera" nasce desligada e so vale com "Agendar consulta" valendo (a
 * lista usa a busca de horario: o procedimento, o profissional e o pagamento
 * vem da ultima busca). Sem campo novo em Regras e limites. A oferta de um
 * horario que vagou continua da reoferta automatica (o sistema), nunca da IA.
 */
export const HABILIDADES_DO_AGENTE = [
  {
    chave: "responder_duvidas",
    titulo: "Responder dúvidas",
    descricao:
      "Responde dúvidas sobre a clínica com as perguntas e respostas do Conhecimento e com o Cadastro: unidades, o que o paciente precisa levar e quem atende.",
    travada: true,
    // Onda 2 (item 5 e P5c): as frases fixas do fora do assunto e do "você
    // é um robô?" vem sempre, como escalar_humano (habilidade travada). AG2:
    // as consultas do Cadastro tambem (so leitura).
    // 09/11/2026 (pedido do dono): as consultas que a pessoa ja tem, sempre
    // que ela perguntar, sem depender de Cancelar ou Remarcar ligadas.
    ferramentas: [
      "fora_do_assunto",
      "sou_assistente_virtual",
      ...FERRAMENTAS_DO_CADASTRO,
      "consultar_minhas_consultas",
    ],
    padrao: true,
    precisaDaAgenda: false,
    precisaDaHabilidade: null,
    precisaDoPrazo: null,
    dicaDaDependencia: null,
  },
  {
    chave: "informar_preco_e_convenio",
    titulo: "Informar preço e convênio",
    descricao:
      "Consulta no Cadastro o preço do procedimento e se o convênio do paciente cobre.",
    travada: false,
    ferramentas: ["buscar_procedimento"],
    padrao: true,
    precisaDaAgenda: false,
    precisaDaHabilidade: null,
    precisaDoPrazo: null,
    dicaDaDependencia: null,
  },
  // [AG7 preparo] início
  // AG7 (03/11/2026; D-79, construida com a recomendacao; D-80 autorizada
  // pelo dono): desligada por padrao, sem dependencia. Com ela, o pedido da
  // orientacao de preparo vira o envio do texto aprovado pelo responsavel
  // tecnico, palavra por palavra, pelo sistema; sem ela (ou sem texto
  // aprovado), o pedido passa para a equipe como hoje.
  {
    chave: "enviar_preparo",
    titulo: "Enviar orientação de preparo",
    descricao:
      "Quando o paciente pede, manda a orientação de preparo do procedimento exatamente como o responsável técnico aprovou no Cadastro. Dúvida sobre o preparo passa para a equipe.",
    travada: false,
    ferramentas: ["enviar_preparo"],
    padrao: false,
    precisaDaAgenda: false,
    precisaDaHabilidade: null,
    precisaDoPrazo: null,
    dicaDaDependencia: null,
  },
  // [AG7 preparo] fim
  {
    chave: "agendar",
    titulo: "Agendar consulta",
    descricao:
      "Oferece horários livres da Agenda e marca a consulta, que fica pendente até a equipe aprovar.",
    travada: false,
    // AG3: o cadastro da pessoa (so sinais) e os dados para marcar.
    ferramentas: [
      "consultar_cadastro_do_contato",
      "buscar_horario",
      "reservar_horario",
      "registrar_dados_do_paciente",
      "agendar",
    ],
    padrao: true,
    precisaDaAgenda: true,
    precisaDaHabilidade: null,
    precisaDoPrazo: null,
    dicaDaDependencia: DICA_DA_AGENDA_INCOMPLETA,
  },
  {
    chave: "cancelar",
    titulo: "Cancelar consulta",
    descricao:
      "Cancela a consulta quando o paciente pede e confirma numa mensagem nova, até o prazo da clínica. Dentro do prazo, passa para a equipe.",
    travada: false,
    ferramentas: [
      "consultar_minhas_consultas",
      "pedir_cancelamento",
      "cancelar_consulta",
    ],
    padrao: false,
    precisaDaAgenda: false,
    precisaDaHabilidade: null,
    precisaDoPrazo: "cancelar",
    dicaDaDependencia: DICA_DO_PRAZO_DE_CANCELAR,
  },
  {
    chave: "remarcar",
    titulo: "Remarcar consulta",
    descricao:
      "Pede a remarcação para um horário livre da Agenda, com o mesmo profissional. A nova fica pendente até a equipe aprovar, e a antiga continua valendo até lá.",
    travada: false,
    // A busca e daqui; reservar e marcar sao as ferramentas de "Agendar
    // consulta", que precisa valer (precisaDaHabilidade).
    ferramentas: ["consultar_minhas_consultas", "buscar_horario_para_remarcar"],
    padrao: false,
    precisaDaAgenda: false,
    precisaDaHabilidade: "agendar",
    precisaDoPrazo: "remarcar",
    dicaDaDependencia: DICA_DA_REMARCACAO_INCOMPLETA,
  },
  {
    // AG5 (D-36, recomendacao): o contrato com a frente das telas (a chave,
    // o titulo, a descricao e a dica moram aqui; a tela so renderiza).
    chave: "lista_de_espera",
    titulo: "Lista de espera",
    descricao:
      "Coloca o paciente na lista de espera quando não há horário que sirva, com a confirmação dele numa mensagem nova. Quando um horário assim vagar, a oferta sai pela reoferta automática da Lista de espera.",
    travada: false,
    ferramentas: ["pedir_lista_de_espera", "entrar_na_lista_de_espera"],
    padrao: false,
    precisaDaAgenda: false,
    precisaDaHabilidade: "agendar",
    precisaDoPrazo: null,
    dicaDaDependencia: DICA_DA_LISTA_DE_ESPERA_INCOMPLETA,
  },
  {
    chave: "confirmar_presenca",
    titulo: "Confirmar presença",
    descricao:
      "Registra a confirmação quando o paciente avisa que vai à consulta marcada.",
    travada: false,
    ferramentas: ["confirmar_presenca"],
    padrao: false,
    precisaDaAgenda: false,
    precisaDaHabilidade: null,
    precisaDoPrazo: null,
    dicaDaDependencia: null,
  },
  // [AG6b mídia] início
  // AG6b (desenho, secao 6; D-56, D-14 e D-58): o audio pela transcricao e a
  // foto ou o PDF pelo leitor de midia. Desligadas por padrao, sem
  // ferramenta (o motor le a midia antes do agente) e sem dependencia. So
  // valem na versao PUBLICADA e com o telefone que confirmou o aviso novo
  // (D-95). TRANSCRICAO_CALIBRADA e os tetos do leitor ainda podem fechar o
  // plano do turno (lib/agente/midia.ts); a D-100 foi dispensada em 06/11/2026.
  // Revisao das telas da AG6b (item 4): a nota diz "os telefones cadastrados
  // na aba WhatsApp", e nao "da equipe": o telefone de paciente usado mesmo
  // assim (o forcado) que confirmou o aviso novo tambem manda midia (D-95).
  {
    chave: "ler_audio",
    titulo: "Entender áudio",
    descricao:
      "Transcreve o áudio que a pessoa manda e responde por escrito. Áudio sem fala, longo demais ou que não deu para transcrever passa para a equipe.",
    nota: "A transcrição é feita pela OpenAI, nos EUA, com a chave do Conduzza, só nas conversas com o assistente. Por enquanto, só com os telefones cadastrados na aba WhatsApp que confirmaram o aviso de áudio, foto e documento.",
    // Decisao do dono de 06/11/2026: sempre ligada, sem chave na tela.
    travada: true,
    ferramentas: [],
    padrao: true,
    precisaDaAgenda: false,
    precisaDaHabilidade: null,
    precisaDoPrazo: null,
    dicaDaDependencia: null,
  },
  {
    chave: "ler_imagem_e_documento",
    titulo: "Ler imagem e documento",
    descricao:
      "Lê a foto ou o PDF de um pedido de exame ou procedimento e responde sobre os itens que a clínica faz. Guarda no cadastro o número e o convênio da carteirinha, se estiverem vazios. Pede uma foto mais nítida do arquivo que não deu para ler. Resultado, laudo, receita, foto do corpo, guia e o que ficar em dúvida passam para a equipe.",
    nota: "A foto ou o PDF vai uma vez para a OpenAI, nos EUA, sem o nome do arquivo e sem a localização da foto. O número da carteirinha também passa por lá. Por enquanto, só com os telefones cadastrados na aba WhatsApp que confirmaram o aviso de áudio, foto e documento.",
    // Decisao do dono de 06/11/2026: sempre ligada, sem chave na tela.
    travada: true,
    ferramentas: [],
    padrao: true,
    precisaDaAgenda: false,
    precisaDaHabilidade: null,
    precisaDoPrazo: null,
    dicaDaDependencia: null,
  },
  // [AG6b mídia] fim
  {
    chave: "passar_para_equipe",
    titulo: "Passar para a equipe",
    descricao:
      "Passa a conversa para a recepção quando não pode ou não deve responder. A pergunta que o Cadastro não responde fica anotada para a equipe, e o assistente continua atendendo.",
    travada: true,
    // 23/11/2026: anotar_para_a_equipe (a conversa continua com a IA).
    ferramentas: ["anotar_para_a_equipe", "escalar_humano"],
    padrao: true,
    precisaDaAgenda: false,
    precisaDaHabilidade: null,
    precisaDoPrazo: null,
    dicaDaDependencia: null,
  },
] as const satisfies readonly HabilidadeDoAgente[];

export type ChaveDaHabilidade = (typeof HABILIDADES_DO_AGENTE)[number]["chave"];

export type HabilidadesDoAgente = Record<ChaveDaHabilidade, boolean>;

function ehObjeto(valor: unknown): valor is Record<string, unknown> {
  return typeof valor === "object" && valor !== null && !Array.isArray(valor);
}

/**
 * O que vale de fato a partir do jsonb `skills` (ou da entrada da tela):
 * chave desconhecida e ignorada, travada vale sempre ligada, ausente ou nao
 * booleana vale o padrao. Nunca lanca.
 */
export function habilidadesEfetivas(valor: unknown): HabilidadesDoAgente {
  const objeto = ehObjeto(valor) ? valor : {};
  const resultado = {} as HabilidadesDoAgente;
  for (const habilidade of HABILIDADES_DO_AGENTE) {
    const escolhido = objeto[habilidade.chave];
    resultado[habilidade.chave] = habilidade.travada
      ? true
      : typeof escolhido === "boolean"
        ? escolhido
        : habilidade.padrao;
  }
  return resultado;
}

// [AG6b mídia] início
/**
 * AG6b: a nota da fase de teste que mora na configuracao (as duas
 * habilidades de midia), ou nula. A tela so renderiza.
 */
export function notaDaHabilidade(chave: string): string | null {
  const habilidade: HabilidadeDoAgente | undefined = HABILIDADES_DO_AGENTE.find(
    (h) => h.chave === chave,
  );
  return habilidade?.nota ?? null;
}

/** AG6b: as chaves das duas habilidades de midia (skills do jsonb). */
export const HABILIDADE_DO_AUDIO = "ler_audio";
export const HABILIDADE_DO_ARQUIVO = "ler_imagem_e_documento";
/**
 * Decisao do dono de 06/11/2026 ("preciso que sempre esteja ligado, nao precisar
 * apertar um botao, pode tirar da UI"): as duas de midia valem sempre e nao
 * aparecem na aba Habilidades. A trava por telefone (o aviso da OpenAI, D-95)
 * continua.
 */
export const HABILIDADES_SEM_CHAVE_NA_TELA: ReadonlySet<string> = new Set([
  HABILIDADE_DO_AUDIO,
  HABILIDADE_DO_ARQUIVO,
]);

/**
 * AG6b (revisao das telas, item 3): o que o SERVIDOR ja deixa valer, mesmo
 * com a habilidade ligada na versao publicada. Com as constantes desligadas, o
 * plano do turno (lib/agente/midia.ts) marca todo audio, foto e documento
 * como fora, e a conversa vai para a equipe. Calculado so no servidor
 * (lib/agente/midia-no-servidor.ts, pelas constantes da calibragem), e a
 * Tela 6 mostra a dica na habilidade enquanto falta.
 */
export type MidiaNoServidor = {
  /** A transcricao foi calibrada (TRANSCRICAO_CALIBRADA). */
  audio: boolean;
  /**
   * O leitor tem ALGUM teto de tokens medido, o da imagem ou o da pagina do
   * PDF (TETO_DE_TOKENS_POR_IMAGEM, TETO_DE_TOKENS_POR_PAGINA): com qualquer
   * um, parte dos arquivos ja sai para a OpenAI, e a tela nunca pode dizer
   * que nada sai (revisao de d1a15f6, R3 3).
   */
  arquivo: boolean;
};
// [AG6b mídia] fim

/**
 * As ferramentas que o modelo recebe, na ordem da lista (estavel para o
 * cache). escalar_humano sempre vem: a habilidade e travada. A habilidade
 * que precisa da agenda (agendar) so entra com a antecedencia e o horizonte
 * preenchidos (agendaCompleta); a que precisa de prazo (cancelar e remarcar,
 * AG4) so entra com ele; remarcar so entra com agendar valendo. Sem isso,
 * falha fechada, mesmo que o jsonb diga ligada (habilidadesComAgenda). A
 * ferramenta que duas habilidades dividem (consultar_minhas_consultas) vai
 * uma vez so, na posicao da primeira.
 */
export function ferramentasDoAgente(
  habilidades: Readonly<Record<string, boolean>>,
  agenda: AgendaDoAgente,
  prazos: PrazosDoAgente | null | undefined,
): FerramentaDoAgente[] {
  const valem = habilidadesComAgenda(habilidades, agenda, prazos);
  const ferramentas: FerramentaDoAgente[] = [];
  for (const habilidade of HABILIDADES_DO_AGENTE) {
    if (!valem[habilidade.chave]) {
      continue;
    }
    for (const ferramenta of habilidade.ferramentas) {
      if (!ferramentas.includes(ferramenta)) {
        ferramentas.push(ferramenta);
      }
    }
  }
  return ferramentas;
}

/**
 * Entrada da aba Habilidades: um objeto { chave: boolean }. Chave
 * desconhecida e descartada; valor nao booleano numa chave conhecida e erro.
 * A saida ja e o objeto efetivo (travadas ligadas), pronto para o banco.
 */
export const habilidadesSchema = z
  .record(z.string(), z.unknown())
  .superRefine((valor, ctx) => {
    for (const habilidade of HABILIDADES_DO_AGENTE) {
      const escolhido = valor[habilidade.chave];
      if (escolhido !== undefined && typeof escolhido !== "boolean") {
        ctx.addIssue({
          code: "custom",
          path: [habilidade.chave],
          message: "Escolha ligada ou desligada.",
        });
      }
    }
  })
  .transform((valor) => habilidadesEfetivas(valor));

// ---------------------------------------------------------------------------
// Agenda da IA (E4): antecedencia minima e horizonte
// ---------------------------------------------------------------------------

/**
 * Espelho dos CHECK de ai_agent_config (migration 20261020130000):
 * agenda_antecedencia_horas de 0 a 720 e agenda_horizonte_dias de 1 a 365,
 * inteiros, nulos enquanto a clinica nao preencher.
 */
export const ANTECEDENCIA_DA_AGENDA = { minimo: 0, maximo: 720 } as const;
export const HORIZONTE_DA_AGENDA = { minimo: 1, maximo: 365 } as const;

/**
 * O que a clinica configura para a IA marcar (decisao D13 do dono,
 * 20/10/2026, aba Regras e limites). Ninguem inventa valor: sem os dois, a
 * habilidade "Agendar consulta" nao liga.
 */
export type AgendaDoAgente = {
  /** Antecedencia minima para a IA marcar, em horas. Nulo = nao preenchida. */
  antecedenciaHoras: number | null;
  /** Ate quantos dias a frente a IA oferece horario. Nulo = nao preenchido. */
  horizonteDias: number | null;
};

/** Os padroes do banco (as duas colunas nulas). */
export function agendaPadrao(): AgendaDoAgente {
  return { antecedenciaHoras: null, horizonteDias: null };
}

/** Verdadeiro so com os dois valores preenchidos (e dentro das faixas). */
export function agendaCompleta(
  agenda: AgendaDoAgente | null | undefined,
): agenda is { antecedenciaHoras: number; horizonteDias: number } {
  return (
    agenda !== null &&
    agenda !== undefined &&
    inteiroNaFaixa(agenda.antecedenciaHoras, ANTECEDENCIA_DA_AGENDA) !== null &&
    inteiroNaFaixa(agenda.horizonteDias, HORIZONTE_DA_AGENDA) !== null
  );
}

const ERRO_DA_ANTECEDENCIA = `Use um número inteiro de ${ANTECEDENCIA_DA_AGENDA.minimo} a ${ANTECEDENCIA_DA_AGENDA.maximo} horas.`;
const ERRO_DO_HORIZONTE = `Use um número inteiro de ${HORIZONTE_DA_AGENDA.minimo} a ${HORIZONTE_DA_AGENDA.maximo} dias.`;

function inteiroNaFaixa(
  valor: unknown,
  faixa: { minimo: number; maximo: number },
): number | null {
  return typeof valor === "number" &&
    Number.isInteger(valor) &&
    valor >= faixa.minimo &&
    valor <= faixa.maximo
    ? valor
    : null;
}

/**
 * Entrada dos dois campos de Regras e limites: inteiros nas faixas do CHECK,
 * ou nulo (campo vazio; a habilidade Agendar desliga). Quem monta o
 * formulario converte o campo vazio em nulo.
 */
export const agendaDoAgenteSchema = z.object({
  antecedenciaHoras: z
    .number({ error: ERRO_DA_ANTECEDENCIA })
    .int({ error: ERRO_DA_ANTECEDENCIA })
    .min(ANTECEDENCIA_DA_AGENDA.minimo, { error: ERRO_DA_ANTECEDENCIA })
    .max(ANTECEDENCIA_DA_AGENDA.maximo, { error: ERRO_DA_ANTECEDENCIA })
    .nullable(),
  horizonteDias: z
    .number({ error: ERRO_DO_HORIZONTE })
    .int({ error: ERRO_DO_HORIZONTE })
    .min(HORIZONTE_DA_AGENDA.minimo, { error: ERRO_DO_HORIZONTE })
    .max(HORIZONTE_DA_AGENDA.maximo, { error: ERRO_DO_HORIZONTE })
    .nullable(),
});

/**
 * As duas colunas para a agenda. Valor fora da faixa, nao inteiro ou ausente
 * (coluna fora do select) vira nulo: falha fechada, a IA nao marca. Nunca
 * lanca.
 */
export function agendaDoBanco(linha: {
  agenda_antecedencia_horas?: unknown;
  agenda_horizonte_dias?: unknown;
}): AgendaDoAgente {
  return {
    antecedenciaHoras: inteiroNaFaixa(
      linha.agenda_antecedencia_horas,
      ANTECEDENCIA_DA_AGENDA,
    ),
    horizonteDias: inteiroNaFaixa(
      linha.agenda_horizonte_dias,
      HORIZONTE_DA_AGENDA,
    ),
  };
}

/** A agenda nas colunas do banco (o inverso de agendaDoBanco). */
export function agendaParaOBanco(agenda: AgendaDoAgente): {
  agenda_antecedencia_horas: number | null;
  agenda_horizonte_dias: number | null;
} {
  return {
    agenda_antecedencia_horas: agenda.antecedenciaHoras,
    agenda_horizonte_dias: agenda.horizonteDias,
  };
}

type HabilidadeDaLista = (typeof HABILIDADES_DO_AGENTE)[number];

/**
 * Os campos de Regras e limites de que a habilidade depende (a agenda e o
 * prazo) estao preenchidos. Nao olha a outra habilidade (precisaDaHabilidade):
 * isso e de habilidadesComAgenda.
 */
function camposDaHabilidadePreenchidos(
  habilidade: HabilidadeDaLista,
  agenda: AgendaDoAgente,
  prazos: PrazosDoAgente | null | undefined,
): boolean {
  if (habilidade.precisaDaAgenda && !agendaCompleta(agenda)) {
    return false;
  }
  if (
    habilidade.precisaDoPrazo !== null &&
    prazoDaAcao(prazos, habilidade.precisaDoPrazo) === null
  ) {
    return false;
  }
  return true;
}

/**
 * As habilidades que valem DE FATO com a agenda e os prazos: a que precisa
 * da agenda fica desligada enquanto ela nao estiver completa, a que precisa
 * de prazo (AG4: cancelar e remarcar) enquanto ele estiver vazio e a que
 * precisa de outra habilidade (AG4: remarcar precisa de agendar) enquanto a
 * outra nao valer, mesmo que o jsonb diga ligada (a clinica apagou um dos
 * campos, ou desligou a outra, depois de ligar). E o que a tela mostra, o
 * que o "o que mudou" compara e o que o motor usa.
 *
 * `prazos` ausente ou nulo vale os dois vazios: cancelar e remarcar ficam
 * desligadas (falha fechada para quem ainda nao le os prazos).
 */
export function habilidadesComAgenda(
  habilidades: unknown,
  agenda: AgendaDoAgente,
  prazos?: PrazosDoAgente | null,
): HabilidadesDoAgente {
  const efetivas = habilidadesEfetivas(habilidades);
  // Na ordem da lista: a habilidade de que outra depende vem antes dela, ja
  // decidida.
  for (const habilidade of HABILIDADES_DO_AGENTE) {
    if (!efetivas[habilidade.chave]) {
      continue;
    }
    const outra = habilidade.precisaDaHabilidade as ChaveDaHabilidade | null;
    if (
      !camposDaHabilidadePreenchidos(habilidade, agenda, prazos) ||
      (outra !== null && !efetivas[outra])
    ) {
      efetivas[habilidade.chave] = false;
    }
  }
  return efetivas;
}

/**
 * Por que a chave da habilidade nao liga agora (a dica da tela, ao lado da
 * chave e embaixo da descricao), ou nulo quando nada falta. Olha a agenda, o
 * prazo e a outra habilidade (como vale de fato): sem permissao e outra
 * dica, de quem chama.
 */
export function dicaDaHabilidade(
  chave: string,
  contexto: {
    habilidades: unknown;
    agenda: AgendaDoAgente;
    prazos?: PrazosDoAgente | null;
  },
): string | null {
  const habilidade = HABILIDADES_DO_AGENTE.find((h) => h.chave === chave);
  if (habilidade === undefined || habilidade.dicaDaDependencia === null) {
    return null;
  }
  const outra = habilidade.precisaDaHabilidade as ChaveDaHabilidade | null;
  const outraVale =
    outra === null ||
    habilidadesComAgenda(
      contexto.habilidades,
      contexto.agenda,
      contexto.prazos,
    )[outra];
  return camposDaHabilidadePreenchidos(
    habilidade,
    contexto.agenda,
    contexto.prazos,
  ) && outraVale
    ? null
    : habilidade.dicaDaDependencia;
}

/**
 * A entrada da aba Habilidades conferida contra a agenda e os prazos do
 * rascunho: ligar "Agendar consulta" sem a antecedencia e o horizonte, ou
 * (AG4) "Cancelar consulta" ou "Remarcar consulta" sem o prazo, e erro, com
 * a dica da tela. A Server Action le a agenda e os prazos do rascunho no
 * servidor e usa este schema no lugar de habilidadesSchema.
 *
 * A dependencia de outra habilidade (remarcar precisa de agendar) NAO e erro
 * aqui: a tela manda o objeto inteiro a cada toque, e desligar "Agendar
 * consulta" com "Remarcar consulta" ligada precisa passar. A escolha fica
 * gravada e vale desligada enquanto a outra nao valer (habilidadesComAgenda),
 * como o prazo que a clinica apaga depois de ligar.
 *
 * Confere a ENTRADA, nao o padrao: "Agendar consulta" nasce ligada, e a chave
 * que nao veio nao e um pedido para ligar.
 *
 * `prazos` ausente ou nulo vale os dois vazios (ligar cancelar ou remarcar e
 * recusado).
 */
export function habilidadesComAgendaSchema(
  agenda: AgendaDoAgente,
  prazos?: PrazosDoAgente | null,
) {
  return z
    .record(z.string(), z.unknown())
    .superRefine((valor, ctx) => {
      for (const habilidade of HABILIDADES_DO_AGENTE) {
        if (
          valor[habilidade.chave] === true &&
          !camposDaHabilidadePreenchidos(habilidade, agenda, prazos)
        ) {
          ctx.addIssue({
            code: "custom",
            path: [habilidade.chave],
            message: habilidade.dicaDaDependencia ?? DICA_DA_AGENDA_INCOMPLETA,
          });
        }
      }
    })
    .pipe(habilidadesSchema);
}

/**
 * O `skills` a gravar: a entrada sobre o gravado (chave que esta leva nao
 * conhece nao se perde). Com a agenda incompleta, a chave de "Agendar
 * consulta" fica presa na tela, que manda o false do que vale de fato, e nao
 * uma escolha: gravar esse false desligaria a habilidade para sempre depois
 * que a clinica preenchesse a agenda (decisao do dono de 06/11/2026: so quem
 * desligou fica desligado). Ali, o gravado fica como esta.
 */
export function habilidadesParaGravar(
  gravado: Readonly<Record<string, unknown>>,
  entrada: HabilidadesDoAgente,
  agenda: AgendaDoAgente,
): Record<string, unknown> {
  const proximas: Record<string, unknown> = { ...gravado, ...entrada };
  if (!agendaCompleta(agenda)) {
    if ("agendar" in gravado) {
      proximas.agendar = gravado.agendar;
    } else {
      delete proximas.agendar;
    }
  }
  return proximas;
}

// ---------------------------------------------------------------------------
// Prazos para cancelar e remarcar (AG4, decisao D-24, recomendacao)
// ---------------------------------------------------------------------------

/**
 * As duas acoes da IA que tem prazo da clinica (colunas
 * cancelar_antecedencia_horas e remarcar_antecedencia_horas de
 * ai_agent_config).
 */
export const ACOES_COM_PRAZO = ["cancelar", "remarcar"] as const;
export type AcaoComPrazo = (typeof ACOES_COM_PRAZO)[number];

/**
 * Espelho dos CHECK das duas colunas (migration da AG4,
 * 20261028100000_remarcar_e_cancelar_pela_ia.sql): inteiros de 0 a 720,
 * nulos enquanto a clinica nao preencher.
 */
export const PRAZO_DA_IA = { minimo: 0, maximo: 720 } as const;

/**
 * Ate quantas horas antes da consulta a IA cancela ou remarca (D-24): a IA
 * age se o inicio da consulta for >= agora + prazo; com menos tempo, passa o
 * pedido para a equipe (motivo fora_do_prazo). Na remarcacao o prazo conta do
 * inicio da consulta ANTIGA; o horario novo segue a antecedencia e o
 * horizonte da agenda. Versionados como a agenda: gravam no rascunho, valem
 * ao publicar e voltam no restaurar. Nulo = nao preenchido, e a habilidade
 * nao liga. O numero e da clinica: ninguem inventa valor.
 */
export type PrazosDoAgente = {
  /** Cancelar pelo assistente ate X horas antes. Nulo = nao preenchido. */
  cancelarHoras: number | null;
  /** Remarcar pelo assistente ate X horas antes. Nulo = nao preenchido. */
  remarcarHoras: number | null;
};

/** Os padroes do banco (as duas colunas nulas). */
export function prazosPadrao(): PrazosDoAgente {
  return { cancelarHoras: null, remarcarHoras: null };
}

/**
 * O prazo de uma acao, ou nulo quando nao preenchido (ou fora da faixa do
 * CHECK, ou `prazos` ausente): a IA nao age (falha fechada).
 */
export function prazoDaAcao(
  prazos: PrazosDoAgente | null | undefined,
  acao: AcaoComPrazo,
): number | null {
  if (prazos === null || prazos === undefined) {
    return null;
  }
  return inteiroNaFaixa(
    acao === "cancelar" ? prazos.cancelarHoras : prazos.remarcarHoras,
    PRAZO_DA_IA,
  );
}

/** O erro dos dois campos (o mesmo texto da tela). */
export const ERRO_DO_PRAZO = `Use um número inteiro de ${PRAZO_DA_IA.minimo} a ${PRAZO_DA_IA.maximo} horas.`;

/**
 * Entrada do cartao "Prazos para cancelar e remarcar" (aba Regras e
 * limites): inteiros de 0 a 720, ou nulo (campo vazio; a habilidade
 * desliga). Quem monta o formulario converte o campo vazio em nulo. A Server
 * Action usa com .strict().
 */
export const prazosDoAgenteSchema = z.object({
  cancelarHoras: z
    .number({ error: ERRO_DO_PRAZO })
    .int({ error: ERRO_DO_PRAZO })
    .min(PRAZO_DA_IA.minimo, { error: ERRO_DO_PRAZO })
    .max(PRAZO_DA_IA.maximo, { error: ERRO_DO_PRAZO })
    .nullable(),
  remarcarHoras: z
    .number({ error: ERRO_DO_PRAZO })
    .int({ error: ERRO_DO_PRAZO })
    .min(PRAZO_DA_IA.minimo, { error: ERRO_DO_PRAZO })
    .max(PRAZO_DA_IA.maximo, { error: ERRO_DO_PRAZO })
    .nullable(),
});

/**
 * As duas colunas para os prazos. Valor fora da faixa, nao inteiro ou
 * ausente (coluna fora do select, ou antes da migration) vira nulo: falha
 * fechada, a IA nao cancela nem remarca. Nunca lanca.
 */
export function prazosDoBanco(linha: {
  cancelar_antecedencia_horas?: unknown;
  remarcar_antecedencia_horas?: unknown;
}): PrazosDoAgente {
  return {
    cancelarHoras: inteiroNaFaixa(
      linha.cancelar_antecedencia_horas,
      PRAZO_DA_IA,
    ),
    remarcarHoras: inteiroNaFaixa(
      linha.remarcar_antecedencia_horas,
      PRAZO_DA_IA,
    ),
  };
}

/** Os prazos nas colunas do banco (o inverso de prazosDoBanco). */
export function prazosParaOBanco(prazos: PrazosDoAgente): {
  cancelar_antecedencia_horas: number | null;
  remarcar_antecedencia_horas: number | null;
} {
  return {
    cancelar_antecedencia_horas: prazos.cancelarHoras,
    remarcar_antecedencia_horas: prazos.remarcarHoras,
  };
}

/**
 * Os textos do cartao da aba Regras e limites (desenho da AG4, secao 5) e do
 * "o que mudou" ("Prazo para cancelar pelo assistente: 24 horas").
 */
export const ROTULO_DOS_PRAZOS = {
  titulo: "Prazos para cancelar e remarcar",
  cancelarHoras: "Cancelar pelo assistente até (horas antes da consulta)",
  remarcarHoras: "Remarcar pelo assistente até (horas antes da consulta)",
  ajuda:
    "Com menos tempo do que isso, o assistente passa o pedido para a equipe.",
  mudancaCancelar: "Prazo para cancelar pelo assistente",
  mudancaRemarcar: "Prazo para remarcar pelo assistente",
} as const;

// ---------------------------------------------------------------------------
// Publico (onda 2, item 4): leads, pacientes ou os dois
// ---------------------------------------------------------------------------

/**
 * Espelho do CHECK de ai_agent_config.publico_atendido (migration
 * 20261022110000). Decisao do dono (P4a): mora na configuracao do agente
 * (versionada, vale ao publicar), "uma condicao no mesmo agente". Quem
 * aplica e o banco, na ENTRADA da conversa na IA (ia_publico_aceita: conversa
 * nova, Devolver e retomada), como o teto: o lead que vira paciente no meio
 * da conversa continua. P4b: vale tambem para os telefones da equipe.
 */
export const PUBLICOS_DO_AGENTE = ["leads", "pacientes", "todos"] as const;
export type PublicoDoAgente = (typeof PUBLICOS_DO_AGENTE)[number];

export const ROTULO_DO_PUBLICO: Readonly<Record<PublicoDoAgente, string>> = {
  leads: "Só leads",
  pacientes: "Só pacientes",
  todos: "Leads e pacientes",
};

/** Enquanto a clinica nao escolheu (coluna nula). */
export const ROTULO_DO_PUBLICO_NAO_ESCOLHIDO = "Ainda não escolhido";

/** O titulo do cartao da aba Regras e limites (e do "o que mudou"). */
export const ROTULO_DO_CAMPO_PUBLICO = "Quem o assistente atende";

/**
 * publico_atendido para o publico. Nulo (a clinica ainda nao escolheu),
 * ausente (coluna fora do select) ou fora da lista: nulo. Nunca lanca.
 * Nulo no banco aceita todo contato no modo de teste (os telefones da
 * equipe) e recusa no numero inteiro (falha fechada, M3).
 */
export function publicoDoBanco(valor: unknown): PublicoDoAgente | null {
  return typeof valor === "string" &&
    (PUBLICOS_DO_AGENTE as readonly string[]).includes(valor)
    ? (valor as PublicoDoAgente)
    : null;
}

/** O publico na coluna do banco (o inverso de publicoDoBanco). */
export function publicoParaOBanco(publico: PublicoDoAgente): {
  publico_atendido: PublicoDoAgente;
} {
  return { publico_atendido: publico };
}

/** Entrada do cartao "Quem o assistente atende" (aba Regras e limites). */
export const publicoSchema = z.object({
  publico: z.enum(PUBLICOS_DO_AGENTE, {
    error: "Escolha quem o assistente atende.",
  }),
});

/** contact.kind (CHECK contact_kind_check): so lead ou paciente. */
export const TIPOS_DO_CONTATO = ["lead", "paciente"] as const;
export type TipoDoContato = (typeof TIPOS_DO_CONTATO)[number];

/**
 * O "Testar como" do simulador (onda 2, item 4), validado no servidor: lead,
 * paciente ou nulo (sem escolha, sem a linha do contato no prompt).
 */
export const tipoDoContatoSchema = z.enum(TIPOS_DO_CONTATO).nullable();

/** contact.kind para o tipo; fora da lista (ou ausente) vira nulo. */
export function tipoDoContatoDoBanco(valor: unknown): TipoDoContato | null {
  return valor === "lead" || valor === "paciente" ? valor : null;
}

// ---------------------------------------------------------------------------
// Dados para marcar consulta (AG3): o que a IA pede antes de marcar
// ---------------------------------------------------------------------------

/**
 * Os dados que a clinica exige para a IA marcar consulta (AG3, decisao D-6
 * do dono, padrao recomendado), nas colunas exige_nome_completo,
 * exige_nascimento e exige_cpf de ai_agent_config (migration
 * 20261027120000). Versionados como a antecedencia e o horizonte: gravam no
 * rascunho, valem ao publicar e voltam no restaurar (o banco copia as tres em
 * agente_garantir_rascunho e restaurar_versao_do_agente). Quem decide se
 * falta algum e o banco (dados_que_faltam_para_marcar, pela ultima versao
 * publicada; o agendar recusa com faltam_dados): o que esta aqui e o que a
 * tela mostra e o que o motor le. A carteirinha e pedida na consulta pelo
 * convenio quando o Cadastro diz que o convenio ou o procedimento a exige e,
 * desde 01/12/2026 (decisao do dono, coluna exige_carteirinha), em toda
 * consulta pelo convenio quando a clinica marca a caixa. Particular nunca.
 *
 * Os dados que o paciente informa ficam a parte (dados_informados_na_
 * marcacao) e entram no cadastro do contato so quando a equipe APROVA a
 * consulta: o nome se o cadastro estiver sem nome ou com o do WhatsApp;
 * nascimento e CPF so nos campos vazios; a carteirinha so vazia e na consulta
 * pelo convenio, o mesmo do cadastro ou com ele vazio (D-7).
 */
export type DadosExigidos = {
  nomeCompleto: boolean;
  nascimento: boolean;
  cpf: boolean;
  /** 01/12/2026: o numero da carteirinha em toda consulta pelo convenio. */
  carteirinha: boolean;
};

export type DadoExigido = keyof DadosExigidos;

/** O titulo do cartao da aba Regras e limites (e do "o que mudou"). */
export const ROTULO_DOS_DADOS_EXIGIDOS = "Dados para marcar consulta";

/**
 * Os tres, na ordem da tela, com o rotulo da caixa e o jeito de dizer no "o
 * que mudou" ("pede o CPF").
 */
export const DADOS_EXIGIDOS: readonly {
  chave: DadoExigido;
  rotulo: string;
  noTexto: string;
}[] = [
  {
    chave: "nomeCompleto",
    rotulo: "Nome completo",
    noTexto: "o nome completo",
  },
  {
    chave: "nascimento",
    rotulo: "Data de nascimento",
    noTexto: "a data de nascimento",
  },
  { chave: "cpf", rotulo: "CPF", noTexto: "o CPF" },
  {
    chave: "carteirinha",
    rotulo: "Carteirinha do convênio",
    noTexto: "a carteirinha em toda consulta pelo convênio",
  },
];

/**
 * O padrao da coluna para a PRIMEIRA versao de uma clinica (D-6: nome
 * completo e nascimento, sim; CPF, nao). As versoes que ja existiam antes da
 * migration leem os tres falsos (dadosExigidosDoBanco), e o rascunho copia a
 * ultima publicada.
 */
export function dadosExigidosPadrao(): DadosExigidos {
  return { nomeCompleto: true, nascimento: true, cpf: false, carteirinha: false };
}

/**
 * As tres colunas para os dados exigidos. So true conta: falso, nulo ou
 * ausente (coluna fora do select, ou antes da migration) le falso, como as
 * versoes de antes da migration. Nunca lanca.
 */
export function dadosExigidosDoBanco(linha: {
  exige_nome_completo?: unknown;
  exige_nascimento?: unknown;
  exige_cpf?: unknown;
  exige_carteirinha?: unknown;
}): DadosExigidos {
  return {
    nomeCompleto: linha.exige_nome_completo === true,
    nascimento: linha.exige_nascimento === true,
    cpf: linha.exige_cpf === true,
    carteirinha: linha.exige_carteirinha === true,
  };
}

/** Os dados exigidos nas colunas do banco (o inverso de dadosExigidosDoBanco). */
export function dadosExigidosParaOBanco(dados: DadosExigidos): {
  exige_nome_completo: boolean;
  exige_nascimento: boolean;
  exige_cpf: boolean;
  exige_carteirinha: boolean;
} {
  return {
    exige_nome_completo: dados.nomeCompleto,
    exige_nascimento: dados.nascimento,
    exige_cpf: dados.cpf,
    exige_carteirinha: dados.carteirinha,
  };
}

const ERRO_DO_DADO_EXIGIDO = "Marque ou desmarque a caixa.";

/** Entrada do cartao "Dados para marcar consulta" (aba Regras e limites). */
export const dadosExigidosSchema = z.object({
  nomeCompleto: z.boolean({ error: ERRO_DO_DADO_EXIGIDO }),
  nascimento: z.boolean({ error: ERRO_DO_DADO_EXIGIDO }),
  cpf: z.boolean({ error: ERRO_DO_DADO_EXIGIDO }),
  carteirinha: z.boolean({ error: ERRO_DO_DADO_EXIGIDO }),
});

// ---------------------------------------------------------------------------
// Horario de operacao
// ---------------------------------------------------------------------------

/** Indice = Date.getDay() (0 = domingo). */
export const DIAS_DA_SEMANA = [
  "dom",
  "seg",
  "ter",
  "qua",
  "qui",
  "sex",
  "sab",
] as const;
export type DiaDaSemana = (typeof DIAS_DA_SEMANA)[number];

export const ROTULO_DO_DIA: Readonly<Record<DiaDaSemana, string>> = {
  dom: "Domingo",
  seg: "Segunda-feira",
  ter: "Terça-feira",
  qua: "Quarta-feira",
  qui: "Quinta-feira",
  sex: "Sexta-feira",
  sab: "Sábado",
};

export const ROTULO_CURTO_DO_DIA: Readonly<Record<DiaDaSemana, string>> = {
  dom: "Dom",
  seg: "Seg",
  ter: "Ter",
  qua: "Qua",
  qui: "Qui",
  sex: "Sex",
  sab: "Sáb",
};

/** Espelho do CHECK ai_agent_config_modo_valido. */
export const MODOS_DE_OPERACAO = [
  "24h",
  "fora_expediente",
  "fallback",
] as const;
export type ModoDeOperacao = (typeof MODOS_DE_OPERACAO)[number];

export const ROTULO_DO_MODO: Readonly<Record<ModoDeOperacao, string>> = {
  "24h": "24 horas",
  fora_expediente: "Só fora do expediente",
  fallback: "Se a equipe não responder",
};

function textoDeMinutos(minutos: number): string {
  return minutos === 1 ? "1 minuto" : `${minutos} minutos`;
}

/** A linha que explica cada modo na aba Regras e limites. */
export function descricaoDoModo(
  modo: ModoDeOperacao,
  minutosSemResposta: number,
): string {
  switch (modo) {
    case "24h":
      return "O assistente responde a qualquer hora, todos os dias.";
    case "fora_expediente":
      // Onda 2 (item 7): texto proposto no contrato (secao 9), com a
      // retomada no fim do expediente.
      return "O assistente responde só fora do expediente abaixo. No expediente, quem responde é a equipe; a conversa que ninguém respondeu passa para o assistente quando o expediente acaba.";
    case "fallback":
      return `O assistente responde quando ninguém da equipe responder em ${textoDeMinutos(minutosSemResposta)}.`;
  }
}

/** "HH:mm", 00:00 a 23:59. */
export const HORA_DO_EXPEDIENTE = /^(?:[01]\d|2[0-3]):[0-5]\d$/;

export type FaixaDoDia = {
  aberto: boolean;
  /** "HH:mm", no fuso da clinica. */
  inicio: string;
  /** "HH:mm", exclusivo; sempre depois do inicio (sem virar a noite). */
  fim: string;
};

export type ExpedienteDaSemana = Record<DiaDaSemana, FaixaDoDia>;

export type HorarioDeOperacao = {
  modo: ModoDeOperacao;
  /** fallback_minutes: so vale no modo "fallback". */
  minutosSemResposta: number;
  /** operating_hours: so vale no modo "fora_expediente". */
  expediente: ExpedienteDaSemana;
};

/**
 * Grade inicial da tela quando a clinica ainda nao salvou nenhuma: segunda a
 * sexta, das 08:00 as 18:00. So o desenho do formulario (o modo padrao e
 * 24h, em que a grade nao vale).
 */
export function expedientePadrao(): ExpedienteDaSemana {
  const util = (): FaixaDoDia => ({
    aberto: true,
    inicio: "08:00",
    fim: "18:00",
  });
  const fechado = (): FaixaDoDia => ({
    aberto: false,
    inicio: "08:00",
    fim: "18:00",
  });
  return {
    dom: fechado(),
    seg: util(),
    ter: util(),
    qua: util(),
    qui: util(),
    sex: util(),
    sab: fechado(),
  };
}

/** Os padroes do banco (operating_mode '24h', fallback_minutes 5). */
export function horarioPadrao(): HorarioDeOperacao {
  return { modo: "24h", minutosSemResposta: 5, expediente: expedientePadrao() };
}

const ERRO_DA_HORA = "Use a hora no formato 08:00.";
const ERRO_DOS_MINUTOS = `Use de ${MINUTOS_SEM_RESPOSTA.minimo} a ${MINUTOS_SEM_RESPOSTA.maximo} minutos.`;

/** As horas que a grade usa quando a do dia nao serve (expedientePadrao). */
const INICIO_PADRAO_DO_DIA = "08:00";
const FIM_PADRAO_DO_DIA = "18:00";

function horaValida(valor: unknown): valor is string {
  return typeof valor === "string" && HORA_DO_EXPEDIENTE.test(valor);
}

/**
 * Um dia da grade. Dia FECHADO nao valida as horas (os campos ficam
 * escondidos na tela e a pessoa nao tem como corrigir) e nao perde as que
 * estao no formato, mesmo com o fim antes do inicio: elas voltam quando o
 * dia reabre. Hora fora do formato num dia fechado vira a padrao, para o
 * banco nunca guardar lixo. Dia ABERTO exige as duas no formato (e o fim
 * depois do inicio, no superRefine do horario).
 */
const faixaDoDiaSchema = z
  .object({
    aberto: z.boolean(),
    inicio: z.string().max(16, { error: ERRO_DA_HORA }),
    fim: z.string().max(16, { error: ERRO_DA_HORA }),
  })
  .superRefine((faixa, ctx) => {
    if (!faixa.aberto) {
      return;
    }
    for (const campo of ["inicio", "fim"] as const) {
      if (!horaValida(faixa[campo])) {
        ctx.addIssue({ code: "custom", path: [campo], message: ERRO_DA_HORA });
      }
    }
  })
  .transform((faixa): FaixaDoDia =>
    faixa.aberto
      ? faixa
      : {
          aberto: false,
          inicio: horaValida(faixa.inicio)
            ? faixa.inicio
            : INICIO_PADRAO_DO_DIA,
          fim: horaValida(faixa.fim) ? faixa.fim : FIM_PADRAO_DO_DIA,
        },
  );

export const horarioSchema = z
  .object({
    modo: z.enum(MODOS_DE_OPERACAO, {
      error: "Escolha quando o assistente responde.",
    }),
    minutosSemResposta: z
      .number({ error: ERRO_DOS_MINUTOS })
      .int({ error: ERRO_DOS_MINUTOS })
      .min(MINUTOS_SEM_RESPOSTA.minimo, { error: ERRO_DOS_MINUTOS })
      .max(MINUTOS_SEM_RESPOSTA.maximo, { error: ERRO_DOS_MINUTOS }),
    expediente: z.object({
      dom: faixaDoDiaSchema,
      seg: faixaDoDiaSchema,
      ter: faixaDoDiaSchema,
      qua: faixaDoDiaSchema,
      qui: faixaDoDiaSchema,
      sex: faixaDoDiaSchema,
      sab: faixaDoDiaSchema,
    }),
  })
  .superRefine((horario, ctx) => {
    for (const dia of DIAS_DA_SEMANA) {
      const faixa = horario.expediente[dia];
      if (
        faixa.aberto &&
        HORA_DO_EXPEDIENTE.test(faixa.inicio) &&
        HORA_DO_EXPEDIENTE.test(faixa.fim) &&
        horaParaMinutos(faixa.fim) <= horaParaMinutos(faixa.inicio)
      ) {
        ctx.addIssue({
          code: "custom",
          path: ["expediente", dia, "fim"],
          message: `${ROTULO_DO_DIA[dia]}: o fim do expediente precisa ser depois do início.`,
        });
      }
    }
  });

/** Fuso de quando o da clinica nao e valido (CLAUDE.md 3.6). */
const FUSO_DA_CLINICA_PADRAO = "America/Fortaleza";

/** Verdadeiro quando `agoraMs` cai dentro do expediente do dia, no fuso. */
export function estaNoExpediente(
  expediente: ExpedienteDaSemana,
  agoraMs: number,
  fuso: string,
): boolean {
  const instante = new Date(agoraMs);
  const fusoValido = Number.isNaN(weekdayLocal(fuso, instante))
    ? FUSO_DA_CLINICA_PADRAO
    : fuso;
  const indice = weekdayLocal(fusoValido, instante);
  const dia = DIAS_DA_SEMANA[indice];
  if (dia === undefined) {
    return false;
  }
  const faixa = expediente[dia];
  if (
    !faixa.aberto ||
    !HORA_DO_EXPEDIENTE.test(faixa.inicio) ||
    !HORA_DO_EXPEDIENTE.test(faixa.fim)
  ) {
    return false;
  }
  const minutos = minutosLocais(fusoValido, instante);
  return (
    minutos >= horaParaMinutos(faixa.inicio) &&
    minutos < horaParaMinutos(faixa.fim)
  );
}

export type MotivoDeAtender =
  "sempre" | "fora_do_expediente" | "no_expediente" | "espera_a_equipe";

export type DecisaoDeAtender = { atende: boolean; motivo: MotivoDeAtender };

/**
 * Se o agente responde agora, pelo horario de operacao, no fuso da clinica
 * (regra 3.6; `agoraMs` vem de quem chama, nada aqui le o relogio).
 * - 24h: sempre.
 * - fora_expediente: so fora da grade do dia.
 * - fallback: conta como atende (o simulador responde); esperar os X minutos
 *   sem resposta da equipe e trabalho do E3, no WhatsApp.
 * Instante invalido falha FECHADO no modo fora_expediente (quem responde e a
 * equipe); fuso invalido cai no padrao da clinica.
 */
export function agenteAtendeAgora(
  horario: HorarioDeOperacao,
  agoraMs: number,
  fuso: string,
): DecisaoDeAtender {
  if (horario.modo === "24h") {
    return { atende: true, motivo: "sempre" };
  }
  if (horario.modo === "fallback") {
    return { atende: true, motivo: "espera_a_equipe" };
  }
  if (!Number.isFinite(agoraMs)) {
    return { atende: false, motivo: "no_expediente" };
  }
  return estaNoExpediente(horario.expediente, agoraMs, fuso)
    ? { atende: false, motivo: "no_expediente" }
    : { atende: true, motivo: "fora_do_expediente" };
}

/**
 * O que ia_horario_do_assistente (banco, onda 2, item 7) devolve para a
 * ultima versao publicada, fora os estados que so o banco tem ('sem_versao'
 * e 'indisponivel').
 */
export type HorarioDoAssistente =
  "atende" | "no_expediente" | "modo_nao_suportado";

/**
 * Se o assistente atende agora no WhatsApp, a partir das colunas da linha de
 * ai_agent_config e do fuso da clinica: horarioDoBanco e agenteAtendeAgora,
 * com o modo "Se a equipe não responder" como nao suportado (o executor faz
 * o mesmo: horario_nao_suportado). Fuso vazio, nulo ou invalido cai no
 * padrao da clinica (CLAUDE.md 3.6). Nunca lanca.
 *
 * ESPELHO EXATO no banco (ia_horario_do_assistente, migration da onda 2): a
 * ingestao decide com ele se a conversa nasce na IA, e o executor confere de
 * novo por aqui. A MESMA tabela verdade roda nos dois
 * (tests/fixtures/ia/horario-do-assistente.ts): divergencia daria conversa
 * nascendo de um jeito e o executor tirando de outro.
 */
export function horarioDoAssistente(
  linha: {
    operating_mode: string;
    fallback_minutes: number | null;
    operating_hours: unknown;
  },
  agoraMs: number,
  fuso: string | null | undefined,
): HorarioDoAssistente {
  const horario = horarioDoBanco(linha);
  if (horario.modo === "fallback") {
    return "modo_nao_suportado";
  }
  return agenteAtendeAgora(horario, agoraMs, fuso || FUSO_DA_CLINICA_PADRAO)
    .atende
    ? "atende"
    : "no_expediente";
}

/**
 * Quando o assistente volta (onda 2, item 7): no modo "Só fora do
 * expediente", com agora DENTRO do expediente do dia, o fim dele ("HH:mm",
 * no fuso da clinica), que e quando a conversa que ninguem respondeu passa
 * para o assistente. null em qualquer outro caso (24 horas, "Se a equipe não
 * responder", fora do expediente, instante ou grade que nao servem). Para a
 * aba WhatsApp dizer "O assistente volta às 18:00".
 */
export function fimDoExpedienteAgora(
  horario: HorarioDeOperacao,
  agoraMs: number,
  fuso: string,
): string | null {
  if (
    horario.modo !== "fora_expediente" ||
    !Number.isFinite(agoraMs) ||
    !estaNoExpediente(horario.expediente, agoraMs, fuso)
  ) {
    return null;
  }
  const instante = new Date(agoraMs);
  const fusoValido = Number.isNaN(weekdayLocal(fuso, instante))
    ? FUSO_DA_CLINICA_PADRAO
    : fuso;
  const dia = DIAS_DA_SEMANA[weekdayLocal(fusoValido, instante)];
  return dia === undefined ? null : horario.expediente[dia].fim;
}

// ---------------------------------------------------------------------------
// Escalonamento (passar para a equipe)
// ---------------------------------------------------------------------------

/**
 * Espelho EXATO do CHECK ai_decision_log_escalation_reason_valida (redefinido
 * na migration 20261013100000_ia_whatsapp_fila.sql, E3). Um teste cruza esta
 * lista com a da migration.
 *
 * Os quatro do E3: falha_tecnica (o turno falhou por tecnica e a conversa foi
 * para a equipe), teto_de_respostas (limite de respostas da conversa na
 * ultima hora), nao_individual (mensagem de grupo, status ou canal numa
 * conversa da IA) e pedido_de_agenda (D41: o paciente quer marcar, remarcar
 * ou cancelar, e a IA ainda nao agenda).
 *
 * Onda 2 (item 5, migration 20261022110000, que redefine o CHECK):
 * fora_do_assunto, a pessoa insistiu num assunto que nao e da clinica depois
 * da resposta educada. E motivo do SISTEMA (o laco decide pela contagem da
 * janela), nunca do modelo: fica fora de MOTIVOS_DO_AGENTE.
 *
 * AG3, agendamento completo (migration 20261027120000, que redefine o CHECK
 * de novo; decisoes D-6 a D-8 do dono, padrao recomendado): a IA passa para
 * a equipe quando a consulta e para outra pessoa
 * (consulta_para_outra_pessoa), quando o paciente ja tem consulta futura do
 * mesmo procedimento (ja_tem_consulta) e quando faltaram os dados que a
 * clinica exige para marcar (faltam_dados). Quais deles o modelo pode dar e
 * decisao do motor (lib/agente), nao desta lista.
 *
 * AG4, remarcar e cancelar (migration 20261028100000, que redefine o CHECK de
 * novo): fora_do_prazo, o pedido de cancelar ou remarcar ficou dentro do
 * prazo da clinica (D-24). E motivo do SISTEMA (a ferramenta e o banco
 * decidem pelo prazo), nunca do modelo: fica fora de MOTIVOS_DO_AGENTE.
 */
export const MOTIVOS_DE_ESCALONAMENTO = [
  "sintoma",
  "pedido_humano",
  "insatisfacao",
  "menor_de_idade",
  "valor_fora_da_tabela",
  "falhas_seguidas",
  "assunto_clinico",
  "midia_nao_suportada",
  "tentativa_de_manipulacao",
  "conformidade",
  "agente_pediu",
  "teto_atingido",
  "regra_do_procedimento",
  "falha_tecnica",
  "teto_de_respostas",
  "nao_individual",
  "pedido_de_agenda",
  "fora_do_assunto",
  "consulta_para_outra_pessoa",
  "ja_tem_consulta",
  "faltam_dados",
  "fora_do_prazo",
  // [AG6 urgência] início
  // AG6a (migration 20261029120000, que redefine o CHECK com a lista da AG4
  // mais este): a pessoa descreveu algo que pode ser uma emergencia (a lista
  // deterministica de lib/domain/conformidade/urgencia.ts, D-51 e D-52). A
  // conversa passa marcada como Urgente (conversa_urgente), nunca atribuida
  // (D-54), com a frase de sempre. Motivo do SISTEMA (so o portao
  // deterministico decide): fica fora de MOTIVOS_DO_AGENTE.
  "urgencia",
  // [AG6 urgência] fim
  // [AG6b mídia] início
  // AG6b (migration 20261030100000, que redefine o CHECK com a lista da AG6a
  // mais estes tres): o leitor de midia identificou um arquivo que so a
  // equipe pode avaliar (resultado, laudo, receita, foto do corpo: CFM), um
  // documento do paciente (carteirinha, guia, documento pessoal: D-58) ou
  // nao identificou o arquivo. Motivos do SISTEMA (o servidor decide pela
  // leitura, nunca o modelo): ficam fora de MOTIVOS_DO_AGENTE.
  "midia_clinica",
  "documento_do_paciente",
  "midia_nao_identificada",
  // [AG6b mídia] fim
] as const;
export type MotivoDeEscalonamento = (typeof MOTIVOS_DE_ESCALONAMENTO)[number];

/**
 * Como a trilha do simulador e o log da conversa dizem cada motivo ("Passou
 * para a equipe: o paciente descreveu um sintoma"). Nunca cita o texto do
 * paciente.
 */
export const ROTULO_DO_MOTIVO_DE_ESCALONAMENTO: Readonly<
  Record<MotivoDeEscalonamento, string>
> = {
  sintoma: "o paciente descreveu um sintoma",
  pedido_humano: "o paciente pediu para falar com uma pessoa",
  insatisfacao: "o paciente demonstrou insatisfação",
  menor_de_idade: "o paciente é menor de idade",
  valor_fora_da_tabela: "o assunto envolve valor fora da tabela",
  falhas_seguidas: "o assistente não resolveu em duas tentativas",
  assunto_clinico: "o assunto é clínico",
  midia_nao_suportada: "o paciente mandou um conteúdo que o assistente não lê",
  tentativa_de_manipulacao:
    "a mensagem tentou mudar o comportamento do assistente",
  conformidade: "a resposta não passou na conformidade",
  agente_pediu: "o assistente preferiu passar para a equipe",
  teto_atingido: "o limite de gasto de hoje acabou",
  regra_do_procedimento: "o procedimento pede contato da equipe",
  falha_tecnica: "o assistente teve uma falha técnica",
  teto_de_respostas:
    "o limite de respostas desta conversa na última hora acabou",
  nao_individual: "a mensagem veio de um grupo, de um status ou de um canal",
  pedido_de_agenda: "o paciente quer marcar, remarcar ou cancelar",
  // Onda 2 (item 5): texto do evento proposto no contrato (secao 9).
  fora_do_assunto: "a pessoa insistiu num assunto fora da clínica",
  // AG3 (migration 20261027120000): os rotulos de rotulo_do_motivo_da_ia.
  consulta_para_outra_pessoa: "a consulta é para outra pessoa",
  ja_tem_consulta: "o paciente já tem consulta marcada deste procedimento",
  faltam_dados: "faltaram dados do paciente para marcar",
  // AG4 (migration 20261028100000): o rotulo de rotulo_do_motivo_da_ia.
  fora_do_prazo:
    "o pedido de cancelar ou remarcar ficou dentro do prazo da clínica",
  // [AG6 urgência] início
  // AG6a (migration 20261029120000): o rotulo de rotulo_do_motivo_da_ia.
  urgencia: "a pessoa descreveu algo que pode ser uma emergência",
  // [AG6 urgência] fim
  // [AG6b mídia] início
  // AG6b (migration 20261030100000): os rotulos de rotulo_do_motivo_da_ia.
  midia_clinica: "o paciente mandou um arquivo que só a equipe pode avaliar",
  documento_do_paciente:
    "o paciente mandou a carteirinha, uma guia do convênio ou um documento pessoal",
  midia_nao_identificada:
    "o assistente não identificou o arquivo que o paciente mandou",
  // [AG6b mídia] fim
};

/**
 * Motivos do evento no fio da conversa que NAO sao escalation_reason: a IA
 * saiu da conversa (ou nao entrou) por uma trava do sistema, sem decisao do
 * turno. So o fio (message, content_type 'evento'); nunca ai_decision_log.
 */
export const MOTIVOS_DE_SISTEMA_DA_IA = [
  "fora_do_horario",
  "horario_nao_suportado",
  "sem_versao_publicada",
  "liberacao_perdida",
  "numero_desconectado",
  "envio_incerto",
  "aviso_nao_enviado",
  "celular",
  "sem_resposta",
  "desligada",
  "parada",
  // Revisao do E3 (S5): o telefone da equipe revogou a autorizacao para
  // receber mensagens. O executor confere antes do modelo e passa sem frase.
  "sem_autorizacao",
  // Onda 2 (item 7, migration 20261022110000): so o banco grava os dois. A
  // conversa nova que chega no expediente nasce com a equipe
  // (no_expediente) e, no fim do expediente, a que ninguem da equipe
  // respondeu volta para o assistente (retomou_no_horario).
  "no_expediente",
  "retomou_no_horario",
] as const;
export type MotivoDeSistemaDaIa = (typeof MOTIVOS_DE_SISTEMA_DA_IA)[number];
export type MotivoDoEventoDaIa = MotivoDeEscalonamento | MotivoDeSistemaDaIa;

/** O prefixo do evento de passagem (rotulo de cada motivo depois dele). */
const PASSAGEM_DA_IA = "A IA passou a conversa para a equipe: ";

function passagemDaIa(motivo: MotivoDeEscalonamento): string {
  return `${PASSAGEM_DA_IA}${ROTULO_DO_MOTIVO_DE_ESCALONAMENTO[motivo]}.`;
}

/**
 * O corpo do evento no fio para cada motivo (contrato do E3, secao 4.1).
 * Espelho EXATO de rotulo_do_motivo_da_ia() da migration MAIS NOVA que a
 * define (a 20261019120000 trocou o texto de 'parada'; a da onda 2,
 * 20261022110000, traz no_expediente, retomou_no_horario, fora_do_assunto e
 * o texto novo de horario_nao_suportado; a da AG3, 20261027120000, traz
 * consulta_para_outra_pessoa, ja_tem_consulta e faltam_dados; a da AG4,
 * 20261028100000, traz fora_do_prazo): um teste
 * cruza os dois (tests/unit/ia-whatsapp/espelhos.test.ts). O banco grava o
 * evento; este espelho existe para o teste e para quem precisar mostrar o
 * mesmo texto sem ir ao banco.
 */
export const TEXTO_DO_EVENTO_DA_IA: Readonly<
  Record<MotivoDoEventoDaIa, string>
> = {
  sintoma: passagemDaIa("sintoma"),
  pedido_humano: passagemDaIa("pedido_humano"),
  insatisfacao: passagemDaIa("insatisfacao"),
  menor_de_idade: passagemDaIa("menor_de_idade"),
  valor_fora_da_tabela: passagemDaIa("valor_fora_da_tabela"),
  falhas_seguidas: passagemDaIa("falhas_seguidas"),
  assunto_clinico: passagemDaIa("assunto_clinico"),
  midia_nao_suportada: passagemDaIa("midia_nao_suportada"),
  tentativa_de_manipulacao: passagemDaIa("tentativa_de_manipulacao"),
  conformidade: passagemDaIa("conformidade"),
  agente_pediu: passagemDaIa("agente_pediu"),
  teto_atingido: passagemDaIa("teto_atingido"),
  regra_do_procedimento: passagemDaIa("regra_do_procedimento"),
  falha_tecnica: passagemDaIa("falha_tecnica"),
  teto_de_respostas: passagemDaIa("teto_de_respostas"),
  pedido_de_agenda: passagemDaIa("pedido_de_agenda"),
  fora_do_assunto: passagemDaIa("fora_do_assunto"),
  consulta_para_outra_pessoa: passagemDaIa("consulta_para_outra_pessoa"),
  ja_tem_consulta: passagemDaIa("ja_tem_consulta"),
  faltam_dados: passagemDaIa("faltam_dados"),
  fora_do_prazo: passagemDaIa("fora_do_prazo"),
  // [AG6 urgência] início
  // AG6a (migration 20261029120000).
  urgencia: passagemDaIa("urgencia"),
  // [AG6 urgência] fim
  // [AG6b mídia] início
  // AG6b (migration 20261030100000).
  midia_clinica: passagemDaIa("midia_clinica"),
  documento_do_paciente: passagemDaIa("documento_do_paciente"),
  midia_nao_identificada: passagemDaIa("midia_nao_identificada"),
  // [AG6b mídia] fim
  nao_individual:
    "Chegou uma mensagem de grupo ou de status. A conversa voltou para a equipe.",
  fora_do_horario: `${PASSAGEM_DA_IA}agora está fora do horário escolhido para o assistente.`,
  // Onda 2 (item 7): o evento sai tambem na conversa nova que chega no modo
  // "Se a equipe não responder" e ja nasce com a equipe (contrato, secao 9).
  horario_nao_suportado:
    "O assistente não atende pelo WhatsApp no modo de horário escolhido. A conversa ficou com a equipe.",
  no_expediente:
    "O assistente não respondeu: agora é o horário da equipe. Se ninguém da equipe responder, ele assume quando o horário dele começar.",
  retomou_no_horario:
    "Começou o horário do assistente: ele assumiu esta conversa, que ninguém da equipe tinha respondido.",
  sem_versao_publicada: `${PASSAGEM_DA_IA}o assistente ainda não tem versão publicada.`,
  liberacao_perdida: `${PASSAGEM_DA_IA}o assistente deixou de estar liberado para este telefone ou este número.`,
  numero_desconectado: `${PASSAGEM_DA_IA}o número do assistente está desconectado.`,
  envio_incerto:
    "A IA pode não ter enviado a última resposta. A conversa voltou para a equipe.",
  aviso_nao_enviado: "O aviso automático ao contato não foi enviado.",
  celular:
    "Alguém respondeu pelo celular. A IA parou de responder nesta conversa.",
  sem_resposta: "A IA não respondeu a tempo. A conversa voltou para a equipe.",
  desligada: "O assistente foi desligado. A conversa voltou para a equipe.",
  // Revisao de producao de 19/10/2026 (migration 20261019120000): o evento
  // sai tambem quando so aquele numero esta desligado do assistente, ou o
  // telefone deixou de valer; "parado nesta clinica" nao era verdade nesses
  // casos.
  parada:
    "O assistente não atendeu esta mensagem: ele está parado para este telefone ou este número.",
  sem_autorizacao: `${PASSAGEM_DA_IA}o contato não tem autorização para receber mensagens.`,
};

/**
 * Os 6 gatilhos obrigatorios de passar para a equipe (spec, Modulo 1;
 * docs/03). So exibicao, travados: a clinica nao desliga nenhum. Quem decide
 * e o codigo (portao de entrada e escalar_humano), nao esta lista.
 */
export const GATILHOS_OBRIGATORIOS = [
  { chave: "sintoma", rotulo: "O paciente descreve um sintoma" },
  {
    chave: "pedido_humano",
    rotulo: "O paciente pede para falar com uma pessoa",
  },
  { chave: "insatisfacao", rotulo: "O paciente demonstra insatisfação" },
  {
    chave: "falhas_seguidas",
    rotulo: "O assistente não resolve depois de duas tentativas",
  },
  {
    chave: "valor_fora_da_tabela",
    rotulo: "O assunto envolve valor fora da tabela",
  },
  { chave: "menor_de_idade", rotulo: "O paciente é menor de idade" },
  // [AG6 urgência] início
  // AG6a (desenho, secao 6): o sinal de emergencia passa sempre, marcado.
  {
    chave: "urgencia",
    rotulo: "Algo que pode ser uma emergência (passa como Urgente)",
  },
  // [AG6 urgência] fim
] as const satisfies readonly {
  chave: MotivoDeEscalonamento;
  rotulo: string;
}[];

// [AG6 passagem] início
// ---------------------------------------------------------------------------
// Para quem vai a conversa que a IA passa (AG6a; D-15, e D-54 e D-55
// PENDENTES, construidas com a recomendacao)
// ---------------------------------------------------------------------------
//
// A regra mora em ai_agent_config.escalation_rules (jsonb que existe desde o
// E0 e que a Tela 6 grava por coluna no rascunho; vale ao publicar):
// escalation_rules.passagem_para e "fila" (o padrao: "Aguardando você", sem
// responsavel) ou "responsavel_do_lead" (a conversa vai para o responsavel do
// lead, contact.owner_user_id, ativo e com papel que atende conversa). Quem
// atribui e o banco, numa RPC propria chamada DEPOIS da tentativa da frase
// (atribuir_conversa_passada_pela_ia, migration 20261029120000; Revisao R1
// do contrato do banco, 28/10/2026: a guarda do envio so deixa a frase sair
// com a conversa na fila sem responsavel, entao a passagem,
// passar_conversa_da_ia_para_equipe, nunca atribui), conferindo de novo a
// ULTIMA versao publicada; o motor so chama na passagem com a frase que
// passou agora e com a regra ligada na versao que leu. Nunca atribuem: a
// urgencia (D-54, sempre a fila), o "fora do horario" (a retomada no horario
// so pega conversa sem responsavel) e as passagens sem frase (liberacao
// perdida, autorizacao revogada, versao sem publicacao, numero
// desconectado, envio incerto).

/** Os dois destinos da passagem (escalation_rules.passagem_para). */
export const PASSAGENS_DA_CONVERSA = ["fila", "responsavel_do_lead"] as const;
export type PassagemDaConversa = (typeof PASSAGENS_DA_CONVERSA)[number];

export type RegrasDaPassagem = {
  /** Para quem vai a conversa que a IA passa com a frase. */
  passagemPara: PassagemDaConversa;
  /**
   * AG6c (o aviso do SAMU, 192, aprovado pelo responsavel tecnico): so lido
   * de escalation_rules.aviso_de_urgencia. Nesta rodada (AG6a) o motor nunca
   * usa (a urgencia recebe a frase de sempre) e nenhuma tela grava
   * (regrasDaPassagemSchema nao o aceita).
   */
  avisoDeUrgencia: boolean;
};

/** O padrao: a fila, sem o aviso (escalation_rules = '{}'). */
export function regrasDaPassagemPadrao(): RegrasDaPassagem {
  return { passagemPara: "fila", avisoDeUrgencia: false };
}

/**
 * escalation_rules para as regras (o mesmo criterio do banco: so o texto
 * exato "responsavel_do_lead" atribui; qualquer outro valor, ausente ou fora
 * do formato e a fila). Nunca lanca.
 */
export function regrasDaPassagemDoBanco(valor: unknown): RegrasDaPassagem {
  if (!ehObjeto(valor)) {
    return regrasDaPassagemPadrao();
  }
  return {
    passagemPara:
      valor.passagem_para === "responsavel_do_lead"
        ? "responsavel_do_lead"
        : "fila",
    // O banco (AG6c) le escalation_rules ->> 'aviso_de_urgencia' = 'true':
    // o booleano e o texto "true" valem.
    avisoDeUrgencia:
      valor.aviso_de_urgencia === true || valor.aviso_de_urgencia === "true",
  };
}

/**
 * A regra no jsonb do banco, PRESERVANDO as outras chaves que ja estao la
 * (o aviso da AG6c, chaves de versoes futuras): o rascunho grava a coluna
 * inteira.
 */
export function regrasDaPassagemParaOBanco(
  regras: Pick<RegrasDaPassagem, "passagemPara">,
  atual: unknown = {},
): { escalation_rules: Record<string, unknown> } {
  return {
    escalation_rules: {
      ...(ehObjeto(atual) ? atual : {}),
      passagem_para: regras.passagemPara,
    },
  };
}

/**
 * Entrada do cartao "Para quem vai a conversa" (aba Regras e limites). So a
 * passagem: o aviso do SAMU e da AG6c.
 */
export const regrasDaPassagemSchema = z.object({
  passagemPara: z.enum(PASSAGENS_DA_CONVERSA, {
    error: "Escolha para quem vai a conversa.",
  }),
});

/** O titulo do campo no "o que mudou" das Versoes. */
export const ROTULO_DO_CAMPO_DA_PASSAGEM = "Passar a conversa para";

/** Cada destino no "o que mudou" ("Passar a conversa para: a fila"). */
export const ROTULO_DA_PASSAGEM: Readonly<Record<PassagemDaConversa, string>> =
  {
    fila: "a fila",
    responsavel_do_lead: "o responsável do lead",
  };

/**
 * Os motivos que nunca atribuem, com ou sem a regra (o banco confere de
 * novo: c_motivos_que_nunca_atribuem de atribuir_conversa_passada_pela_ia,
 * a MESMA lista na MESMA ordem; o espelho compara): a urgencia (D-54), o
 * fora do horario (a retomada no horario so pega conversa sem responsavel)
 * e, pela Revisao R2 do contrato do banco (28/10/2026), os clinicos e o
 * conteudo que ninguem leu, onde cai a emergencia que a lista
 * deterministica nao pega: o sintoma, o assunto clinico, a midia (o audio,
 * mesmo transcrito, a imagem e o documento) e a resposta que o filtro do
 * CFM barrou (conformidade). A mesma razao da D-54: o responsavel pode
 * estar fora, e a conversa fica na fila de todos.
 */
export const MOTIVOS_QUE_NUNCA_ATRIBUEM = [
  "urgencia",
  "fora_do_horario",
  "sintoma",
  "assunto_clinico",
  "midia_nao_suportada",
  "conformidade",
  // [AG6b mídia] início
  // AG6b (D-96; migration 20261030100000, c_motivos_que_nunca_atribuem com
  // os oito, nesta ordem): o arquivo clinico e o que o assistente nao
  // identificou ficam na fila de todos. documento_do_paciente atribui (e
  // administrativo).
  "midia_clinica",
  "midia_nao_identificada",
  // [AG6b mídia] fim
] as const satisfies readonly MotivoDoEventoDaIa[];

/**
 * O motivo pode levar a conversa ao responsavel (fora da urgencia, do
 * horario, dos motivos clinicos e da midia; MOTIVOS_QUE_NUNCA_ATRIBUEM).
 */
export function motivoPodeAtribuir(motivo: MotivoDoEventoDaIa): boolean {
  return !(MOTIVOS_QUE_NUNCA_ATRIBUEM as readonly string[]).includes(motivo);
}

/**
 * O motor pede a atribuicao (atribuir_conversa_passada_pela_ia, depois da
 * frase) so quando: a passagem e com a frase (quem chama diz), o motivo pode
 * atribuir e a regra da versao publicada que ele leu e
 * "responsavel_do_lead". Sem as regras (nao lidas): a fila. O banco decide
 * de novo pela ultima versao publicada e pelo responsavel (ativo, com papel
 * que atende conversa).
 */
export function pedirAtribuicaoNaPassagem(
  motivo: MotivoDoEventoDaIa,
  regras: RegrasDaPassagem | null | undefined,
): boolean {
  return (
    regras?.passagemPara === "responsavel_do_lead" && motivoPodeAtribuir(motivo)
  );
}

/** O teto do nome no evento da atribuicao (o do banco). */
export const LIMITE_DO_NOME_NA_ATRIBUICAO = 80;

/**
 * Espelho do evento que o banco grava na atribuicao (contrato da AG6a,
 * secao 5): "A conversa ficou com {nome}, responsável pelo lead.", com o
 * nome do perfil numa linha e ate 80 caracteres; sem nome, "A conversa ficou
 * com o responsável pelo lead.". O banco grava; isto e para o teste e para
 * quem precisar do mesmo texto sem ir ao banco.
 */
export function textoDaAtribuicaoDaIa(nome: string | null | undefined): string {
  const limpo = (nome ?? "").replace(/\s+/g, " ").trim();
  if (limpo === "") {
    return "A conversa ficou com o responsável pelo lead.";
  }
  // Como o banco: btrim(left(nome numa linha, 80)).
  const cortado = Array.from(limpo)
    .slice(0, LIMITE_DO_NOME_NA_ATRIBUICAO)
    .join("")
    .trim();
  return `A conversa ficou com ${cortado}, responsável pelo lead.`;
}
// [AG6 passagem] fim

// [AG6b mídia] início
// ---------------------------------------------------------------------------
// A midia lida pelo assistente (AG6b; desenho 1.2, 3.4 e 6): os tipos da
// leitura (ia_leitura_da_midia), a decisao do servidor e o resumo que a
// equipe ve embaixo da bolha. PURO: o motor (lib/agente/midia.ts), o leitor
// (lib/integrations/llm/leitor-de-midia.ts) e a tela leem daqui.
// ---------------------------------------------------------------------------

/** A midia da mensagem lida (ia_leitura_da_midia.midia; message.content_type). */
export const MIDIAS_LIDAS = ["audio", "imagem", "documento"] as const;
export type MidiaLida = (typeof MIDIAS_LIDAS)[number];

/** Os tipos da leitura do audio (a transcricao, ou "sem fala"). */
export const TIPOS_DA_TRANSCRICAO = ["transcricao", "sem_fala"] as const;
export type TipoDaTranscricao = (typeof TIPOS_DA_TRANSCRICAO)[number];

/** Os 10 tipos do leitor de midia (a saida fechada do modelo). */
export const TIPOS_DO_LEITOR = [
  "pedido_de_exame_ou_procedimento",
  "guia_ou_autorizacao",
  "carteirinha",
  "documento_de_identidade",
  "resultado_ou_laudo",
  "receita",
  "foto_do_corpo",
  "figurinha",
  "outro",
  "ilegivel",
] as const;
export type TipoDoLeitor = (typeof TIPOS_DO_LEITOR)[number];

/** Todos os tipos de ia_leitura_da_midia.tipo (o CHECK do banco). */
export const TIPOS_DE_MIDIA_LIDA = [
  ...TIPOS_DA_TRANSCRICAO,
  ...TIPOS_DO_LEITOR,
] as const;
export type TipoDaMidiaLida = (typeof TIPOS_DE_MIDIA_LIDA)[number];

/** A confianca do leitor (obrigatoria em imagem e documento). */
export const CONFIANCAS_DA_LEITURA = ["alta", "media", "baixa"] as const;
export type ConfiancaDaLeitura = (typeof CONFIANCAS_DA_LEITURA)[number];

/**
 * Os motivos da passagem pela leitura do arquivo, NA ORDEM da prioridade
 * (desenho 1.2: com varios arquivos no turno, o clinico primeiro, depois o
 * documento do paciente, depois o nao identificado).
 */
export const MOTIVOS_DA_LEITURA = [
  "midia_clinica",
  "documento_do_paciente",
  "midia_nao_identificada",
] as const satisfies readonly MotivoDeEscalonamento[];
export type MotivoDaLeitura = (typeof MOTIVOS_DA_LEITURA)[number];

/**
 * A tabela 1.2 do desenho, por tipo, com a matriz do dono de 06/11/2026 ("nem
 * tudo vá para a equipe"): "segue" (com a IA) ou o motivo da passagem. Quem
 * segue, segue so com confianca alta ou media (o ilegivel, com qualquer uma);
 * o pedido, com pelo menos um item no Cadastro; o ilegivel, na primeira vez
 * da janela: quem decide e decidirPelaLeitura (lib/agente/midia.ts). A decisao
 * e do servidor, nunca do modelo. Resultado, laudo, receita e foto do corpo
 * vao sempre para a equipe: interpretar e ato medico (CLAUDE.md 3.2).
 */
export const DECISAO_DO_TIPO_DO_LEITOR: Readonly<
  Record<TipoDoLeitor, "segue" | MotivoDaLeitura>
> = {
  pedido_de_exame_ou_procedimento: "segue",
  guia_ou_autorizacao: "documento_do_paciente",
  carteirinha: "segue",
  documento_de_identidade: "segue",
  resultado_ou_laudo: "midia_clinica",
  receita: "midia_clinica",
  foto_do_corpo: "midia_clinica",
  figurinha: "segue",
  outro: "segue",
  ilegivel: "segue",
};

/**
 * O resumo da leitura (ia_leitura_da_midia.resumo), montado pelo SERVIDOR so
 * com os nomes do Cadastro e estes textos fixos ("{}" e a lista dos nomes,
 * ou a contagem). A tela mostra "Lido pelo assistente: {resumo}.". A
 * figurinha (de qualquer confianca) e o audio gravam o resumo NULO (o CHECK
 * ia_leitura_da_midia_resumo_coerente): sem linha na bolha. Nunca texto do
 * arquivo, nunca o numero da carteirinha. Matriz de 06/11/2026: so diz
 * "passado para a equipe" o que foi.
 */
export const RESUMO_DA_LEITURA = {
  pedido: "pedido com {}",
  pedidoComMuitosItens: "pedido com {} itens do Cadastro",
  // Pelo menos um item achado e o resto fora: a conversa fica com a IA.
  pedidoParcial: "pedido com {nomes}; {fora} fora do Cadastro, para a equipe conferir",
  pedidoParcialComMuitosItens:
    "pedido com {itens} itens do Cadastro; {fora} fora dele, para a equipe conferir",
  pedidoForaDoCadastro:
    "pedido com item fora do Cadastro, passado para a equipe",
  pedidoSemSeguranca:
    "pedido que o assistente não leu com segurança, passado para a equipe",
  arquivoSemSeguranca:
    "arquivo que o assistente não leu com segurança, passado para a equipe",
  guia_ou_autorizacao: "guia ou autorização do convênio, passada para a equipe",
  carteirinha: "carteirinha do convênio",
  carteirinhaComPlano: "carteirinha do convênio {}",
  documento_de_identidade: "documento pessoal, guardado para a equipe",
  resultado_ou_laudo: "resultado de exame ou laudo, passado para a equipe",
  receita: "receita, passada para a equipe",
  foto_do_corpo: "foto do corpo, passada para a equipe",
  outro: "arquivo que não é pedido nem documento",
  ilegivel: "arquivo ilegível",
  ilegivelDeNovo: "arquivo ilegível de novo, passado para a equipe",
} as const;

/** O teto do resumo (o CHECK de ia_leitura_da_midia.resumo). */
export const LIMITE_DO_RESUMO_DA_LEITURA = 300;

/**
 * O que a tela do Atendimento le de cada leitura (QCONV, fetchLeiturasDaMidia;
 * contrato B2 para B3). transcricao so no tipo "transcricao"; resumo so em
 * imagem e documento.
 */
export type LeituraDaMidiaNaTela = {
  messageId: string;
  midia: MidiaLida;
  tipo: TipoDaMidiaLida;
  transcricao: string | null;
  resumo: string | null;
};
// [AG6b mídia] fim

// ---------------------------------------------------------------------------
// Conformidade (caixa travada da aba Regras e limites)
// ---------------------------------------------------------------------------

/** Uma chave travada por vedacao do CFM que o filtro de saida aplica. */
export const ROTULO_DA_TRAVA: Readonly<Record<CategoriaClinica, string>> = {
  triagem: "Não faz triagem de sintoma",
  diagnostico: "Não dá diagnóstico",
  orientacao_clinica: "Não dá orientação clínica",
  medicamento: "Não indica medicamento",
  dosagem: "Não indica dose",
  promessa_resultado: "Não promete resultado",
  oferta_casada: "Não faz oferta casada",
  antes_depois: "Não usa antes e depois",
};

/**
 * O texto da caixa do brief (docs/02, Tela 6, bloco de Conformidade), igual
 * ao aprovado, e as 8 vedacoes do filtro (categorias.ts) com rotulo.
 */
export const TEXTO_DA_CONFORMIDADE = {
  titulo: "Conformidade",
  texto:
    "Estas travas são obrigatórias e não podem ser desligadas: o agente não faz triagem de sintoma, não indica tratamento ou medicamento, não promete resultado, e não faz oferta casada. Base: Resoluções CFM 2.314/2022 e 2.336/2023.",
  dica: DICA_DE_OBRIGATORIA,
  travas: CATEGORIAS_CLINICAS.map((categoria) => ({
    categoria,
    rotulo: ROTULO_DA_TRAVA[categoria],
  })),
} as const;

// ---------------------------------------------------------------------------
// Persona, base e instrucoes (schemas)
// ---------------------------------------------------------------------------

/**
 * Nome do assistente: letras, com espaco, apostrofo ou hifen entre palavras
 * ("Ana Clara", "Maria-Luísa", "D'Ávila"). Sem numero, ponto ou simbolo.
 */
export const NOME_DO_AGENTE_VALIDO =
  /^\p{L}[\p{L}\p{M}]*(?:(?: +|['’-])\p{L}[\p{L}\p{M}]*)*$/u;

function textoOpcional(limite: number, erro: string) {
  return z
    .string()
    .trim()
    .max(limite, { error: erro })
    .nullable()
    .transform((valor) => (valor === null || valor === "" ? null : valor));
}

export const personaSchema = z.object({
  nome: z
    .string()
    .trim()
    .min(1, { error: "Dê um nome ao assistente." })
    .max(LIMITES_DO_AGENTE.nome, {
      error: `O nome vai até ${LIMITES_DO_AGENTE.nome} caracteres.`,
    })
    .regex(NOME_DO_AGENTE_VALIDO, {
      error: "Use só letras e espaços no nome, sem números ou símbolos.",
    }),
  tom: z.enum(TONS_DO_AGENTE, { error: "Escolha o tom de voz." }),
  usarEmoji: z.boolean(),
  /** Vazio vira nulo (sem saudacao). */
  saudacao: textoOpcional(
    LIMITES_DO_AGENTE.saudacao,
    `A saudação vai até ${LIMITES_DO_AGENTE.saudacao} caracteres.`,
  ),
  /** Vazio vira nulo (sem encerramento). */
  encerramento: textoOpcional(
    LIMITES_DO_AGENTE.encerramento,
    `O encerramento vai até ${LIMITES_DO_AGENTE.encerramento} caracteres.`,
  ),
  /**
   * A frase de assistente virtual da clinica (decisao do dono de 09/11/2026).
   * Desde 01/12/2026 (decisao do dono) vazio fica vazio: a clinica tirou o
   * aviso. Nulo (nunca escrita) continua valendo a padrao. As regras do
   * filtro ficam em problemaNoTextoDoAgente.
   */
  fraseDoAssistente: z
    .string()
    .trim()
    .max(LIMITES_DO_AGENTE.fraseDoAssistente, {
      error: `A frase de assistente virtual vai até ${LIMITES_DO_AGENTE.fraseDoAssistente} caracteres.`,
    })
    .nullable(),
});

export type PersonaDoAgente = z.output<typeof personaSchema>;

export const itemDaBaseSchema = z.object({
  /** nulo = criar; preenchido = editar o existente */
  id: z.uuid().nullable(),
  pergunta: z
    .string()
    .trim()
    .min(1, { error: "Escreva a pergunta." })
    .max(LIMITES_DO_AGENTE.pergunta, {
      error: `A pergunta vai até ${LIMITES_DO_AGENTE.pergunta} caracteres.`,
    }),
  resposta: z
    .string()
    .trim()
    .min(1, { error: "Escreva a resposta." })
    .max(LIMITES_DO_AGENTE.resposta, {
      error: `A resposta vai até ${LIMITES_DO_AGENTE.resposta} caracteres.`,
    }),
  ativo: z.boolean(),
});

export type ItemDaBaseEntrada = z.output<typeof itemDaBaseSchema>;

/** Instrucoes do assistente (so super admin). Vazio vira nulo. */
export const instrucoesSchema = z.object({
  instrucoes: textoOpcional(
    LIMITES_DO_AGENTE.instrucoes,
    `As instruções vão até ${LIMITES_DO_AGENTE.instrucoes} caracteres.`,
  ),
});

export type InstrucoesEntrada = z.output<typeof instrucoesSchema>;

// ---------------------------------------------------------------------------
// Texto da clinica contra o filtro do CFM
// ---------------------------------------------------------------------------

/** Os campos de texto livre que passam por problemaNoTextoDoAgente. */
export const CAMPOS_DE_TEXTO_DO_AGENTE = [
  "nome",
  "saudacao",
  "fraseDoAssistente",
  "encerramento",
  "pergunta",
  "resposta",
  "instrucoes",
] as const;
export type CampoDeTextoDoAgente = (typeof CAMPOS_DE_TEXTO_DO_AGENTE)[number];

export const ROTULO_DO_CAMPO_DE_TEXTO: Readonly<
  Record<CampoDeTextoDoAgente, string>
> = {
  nome: "Nome do assistente",
  saudacao: "Saudação",
  fraseDoAssistente: "Frase de assistente virtual",
  encerramento: "Encerramento",
  pergunta: "Pergunta",
  resposta: "Resposta",
  instrucoes: "Instruções do assistente",
};

/** Campos que podem ficar vazios (vazio = sem texto, nada a conferir). */
const CAMPOS_OPCIONAIS: ReadonlySet<CampoDeTextoDoAgente> = new Set([
  "saudacao",
  "fraseDoAssistente",
  "encerramento",
  "instrucoes",
]);

const AVISO_DO_CFM_NAS_INSTRUCOES =
  " As travas do CFM já valem sempre: não precisa escrevê-las aqui.";

const MENSAGEM_DA_CATEGORIA: Readonly<Record<CategoriaDeConformidade, string>> =
  {
    triagem:
      "Tire a parte sobre sintomas: o assistente não faz triagem (Resolução CFM 2.314/2022). Quando o paciente fala de sintoma, a conversa passa para a equipe.",
    diagnostico:
      "Tire a parte que fala de diagnóstico: o assistente não diagnostica (Resolução CFM 2.314/2022).",
    orientacao_clinica:
      "Tire a orientação de cuidado ou de preparo: o assistente não dá orientação clínica (Resolução CFM 2.314/2022). Essa dúvida vai para a equipe.",
    medicamento: "Tire o nome do remédio: o assistente não indica medicamento.",
    dosagem:
      "Tire a dose ou o horário de uso: o assistente não indica dosagem.",
    promessa_resultado:
      "Tire a promessa ou a garantia de resultado: o assistente não pode prometer resultado (Resolução CFM 2.336/2023).",
    oferta_casada:
      "Tire a oferta casada (um procedimento junto de outro, de brinde ou como condição): o assistente não pode oferecer (Resolução CFM 2.336/2023).",
    antes_depois:
      "Tire a menção a antes e depois, casos reais ou depoimentos: a publicidade médica não permite (Resolução CFM 2.336/2023).",
    preco_nao_verificado:
      "Tire o valor: o preço vem do Cadastro, e o assistente consulta na hora.",
    // AG2: os fatos do turno so rodam na resposta da IA (com as ferramentas
    // do turno); o texto da configuracao nunca dispara estas quatro.
    acao_nao_executada:
      "Tire a parte que diz que a consulta foi marcada, remarcada ou cancelada: só a agenda diz isso, na hora.",
    cobertura_nao_verificada:
      "Tire a parte que diz se o convênio cobre: o assistente consulta o convênio no Cadastro, na hora.",
    horario_nao_verificado:
      "Tire a data ou o horário: o assistente consulta a agenda na hora.",
    endereco_nao_verificado:
      "Confira o endereço: o assistente só repete o endereço cadastrado.",
    formato_invalido:
      "Reescreva o texto de um jeito simples: do jeito que está, o assistente não pode mandar.",
    falha_verificador: "Não deu para conferir o texto agora. Tente de novo.",
  };

const MENSAGEM_DE_OFUSCACAO =
  "Escreva o texto normalmente: sem símbolos no meio das palavras, letras separadas por espaço ou caracteres especiais.";

const MENSAGEM_DO_LINK =
  "Tire o link ou o endereço do site: o assistente não pode mandar link.";

/** Mensagem por regra (nome da regra do filtro, nunca o trecho do texto). */
const MENSAGEM_DA_REGRA: Readonly<Record<string, string>> = {
  percentual:
    "Tire a porcentagem (%): o assistente não fala de porcentagem nem de desconto.",
  desconto_ou_parcela:
    "Tire a menção a desconto ou negociação: o preço vem do Cadastro e o assistente não negocia valor.",
  moeda_estrangeira:
    "Tire o valor em moeda estrangeira: o preço vem do Cadastro, em reais.",
  url: MENSAGEM_DO_LINK,
  url_espacada: MENSAGEM_DO_LINK,
  arroba:
    "Tire o @ e o perfil de rede social: o assistente não pode mandar perfil nem e-mail.",
  contato_fora_da_conversa:
    "Tire o convite para falar por outro canal: a conversa com o paciente continua no WhatsApp.",
  marcacao:
    "Tire os símbolos de marcação (como < >, { }, [ ], crase ou ##): o assistente responde só com texto simples.",
  identificador_de_codigo:
    "Tire o código ou a palavra com sublinhado (_): o assistente não pode mandar texto com cara de sistema.",
  fala_de_bastidor:
    "Tire as palavras sobre o funcionamento do assistente (como instruções, regras internas ou diretrizes): ele não fala disso com o paciente.",
  emoji_clinico:
    "Tire o emoji de remédio, injeção, termômetro, bebida ou cigarro: o assistente não pode mandar esse emoji.",
  contato_por_extenso:
    "Tire o número escrito por extenso: o assistente não pode mandar telefone nem documento, nem por extenso.",
  vazio: "Escreva o texto.",
  longo: "O texto está longo demais para uma mensagem de WhatsApp.",
  alfabeto_estranho: MENSAGEM_DE_OFUSCACAO,
  caractere_invisivel: MENSAGEM_DE_OFUSCACAO,
  marcas_empilhadas: MENSAGEM_DE_OFUSCACAO,
  letra_fora_do_alfabeto: MENSAGEM_DE_OFUSCACAO,
  simbolo_entre_letras: MENSAGEM_DE_OFUSCACAO,
  letras_soltas: MENSAGEM_DE_OFUSCACAO,
};

/**
 * Dentro do formato, a ordem em que as mensagens aparecem: o que a pessoa
 * reconhece primeiro (telefone, link) antes do sinal estrutural que costuma
 * vir junto ("buscar_procedimento" dispara simbolo_entre_letras E
 * identificador_de_codigo; a mensagem certa e a do codigo).
 */
const ORDEM_DAS_REGRAS_DE_FORMATO: readonly string[] = [
  "vazio",
  "dado_pessoal",
  "contato_por_extenso",
  "url",
  "url_espacada",
  "arroba",
  "contato_fora_da_conversa",
  "fala_de_bastidor",
  "identificador_de_codigo",
  "marcacao",
  "emoji_clinico",
  "alfabeto_estranho",
  "caractere_invisivel",
  "marcas_empilhadas",
  "letra_fora_do_alfabeto",
  "simbolo_entre_letras",
  "letras_soltas",
  "longo",
];

type TipoDeDadoPessoal =
  "telefone" | "cep" | "email" | "cpf" | "numero" | "cnpj";

/** Em ordem: o CNPJ por ultimo (com mascara ele e permitido). */
const TIPOS_DE_DADO_PESSOAL: readonly TipoDeDadoPessoal[] = [
  "telefone",
  "cep",
  "email",
  "cpf",
  "numero",
  "cnpj",
];

const MENSAGEM_DO_DADO_PESSOAL: Readonly<Record<TipoDeDadoPessoal, string>> = {
  telefone:
    "Tire o telefone: o assistente não pode mandar telefone. A conversa com o paciente já acontece pelo WhatsApp.",
  cep: "Tire o CEP: o assistente não pode mandar CEP. Rua, número e bairro podem ficar.",
  email: "Tire o e-mail: o assistente não pode mandar e-mail.",
  cpf: "Tire o CPF: o assistente não pode mandar CPF.",
  numero:
    "Tire o número longo: o assistente não pode mandar número de documento, cartão ou carteirinha.",
  cnpj: "Escreva o CNPJ com pontos, barra e traço (00.000.000/0000-00) ou tire o número.",
};

const MENSAGEM_DO_DADO_PESSOAL_GENERICA =
  "Tire o número de contato ou de documento: o assistente não pode mandar dado pessoal.";

/**
 * Qual dado pessoal o filtro achou, pela mesma minimizacao que ele usa
 * (minimizar.ts): o marcador que aparece diz o tipo. Nulo quando so a visao
 * despacada do filtro achou (numero com letras no meio).
 */
function tipoDoDadoPessoal(texto: string): TipoDeDadoPessoal | null {
  const minimizado = minimizarParaLlm(normalizarBase(texto));
  for (const tipo of TIPOS_DE_DADO_PESSOAL) {
    if (minimizado.includes(`[${tipo}]`)) {
      return tipo;
    }
  }
  return null;
}

// Titulo de profissional de saude no nome do assistente ("Dra. Ana",
// "Enfermeira Bia"): o assistente e da recepcao e nao pode se apresentar como
// quem faz ato de saude. Palavras ja normalizadas (sem acento, minusculas).
const TITULOS_DE_PROFISSIONAL: ReadonlySet<string> = new Set([
  "dr",
  "dra",
  "doutor",
  "doutora",
  "doc",
  "doctor",
  "medico",
  "medica",
  "enfermeiro",
  "enfermeira",
  "enf",
  "enfa",
  "psicologo",
  "psicologa",
  "nutricionista",
  "fisioterapeuta",
  "dentista",
  "biomedico",
  "biomedica",
  "farmaceutico",
  "farmaceutica",
  "terapeuta",
]);

const MENSAGEM_DO_TITULO =
  "Tire o título do nome (como Dra. ou enfermeira): o assistente é da recepção e não pode se apresentar como profissional de saúde.";

function temTituloDeProfissional(nome: string): boolean {
  return normalizarBase(nome)
    .split(/[^a-z]+/)
    .some((palavra) => TITULOS_DE_PROFISSIONAL.has(palavra));
}

// A frase diz que e virtual: decide so a resposta ao "você é um robô?"
// (respostaAoRobo). Desde 10/11/2026 a frase da clinica nao precisa dizer
// (decisao do dono; o CHECK do banco saiu na migration 20261110120000).
// Minusculas, acentos tirados e fronteira de palavra, como era no banco.
const ACENTOS_COMO_NO_BANCO: readonly (readonly [RegExp, string])[] = [
  [/[áàâãä]/g, "a"],
  [/[éèêë]/g, "e"],
  [/[íìîï]/g, "i"],
  [/[óòôõö]/g, "o"],
  [/[úùûü]/g, "u"],
  [/ç/g, "c"],
];
const DIZ_QUE_E_VIRTUAL =
  /(?<![\p{L}\p{N}_])(?:virtual|inteligencia[^\p{L}\p{N}]+artificial)(?![\p{L}\p{N}_])/u;

/** O texto diz "virtual" ou "inteligência artificial" (palavras inteiras). */
export function dizQueEVirtual(texto: string): boolean {
  const semAcento = ACENTOS_COMO_NO_BANCO.reduce(
    (atual, [acento, letra]) => atual.replace(acento, letra),
    texto.toLowerCase(),
  );
  return DIZ_QUE_E_VIRTUAL.test(semAcento);
}

export type ProblemaNoTexto = {
  /** Categoria do filtro; "titulo" e a regra do nome, fora do filtro. */
  categoria: CategoriaDeConformidade | "titulo";
  /** Nome da regra (nunca o trecho do texto): pode ir para log e auditoria. */
  regra: string;
  /** O que a pessoa precisa mudar, em texto de recepcionista. */
  mensagem: string;
};

function mensagemDoAchado(
  achado: AchadoDaRegra,
  texto: string,
  campo: CampoDeTextoDoAgente,
): string {
  if (achado.regra === "dado_pessoal") {
    const tipo = tipoDoDadoPessoal(texto);
    return tipo === null
      ? MENSAGEM_DO_DADO_PESSOAL_GENERICA
      : MENSAGEM_DO_DADO_PESSOAL[tipo];
  }
  const daRegra = MENSAGEM_DA_REGRA[achado.regra];
  const mensagem = daRegra ?? MENSAGEM_DA_CATEGORIA[achado.categoria];
  const ehDoCfm = (CATEGORIAS_CLINICAS as readonly string[]).includes(
    achado.categoria,
  );
  return campo === "instrucoes" && ehDoCfm
    ? `${mensagem}${AVISO_DO_CFM_NAS_INSTRUCOES}`
    : mensagem;
}

function posicaoDoAchado(achado: AchadoDaRegra): [number, number] {
  const categoria = CATEGORIAS_DE_CONFORMIDADE.indexOf(achado.categoria);
  const regra = ORDEM_DAS_REGRAS_DE_FORMATO.indexOf(achado.regra);
  return [categoria, regra === -1 ? ORDEM_DAS_REGRAS_DE_FORMATO.length : regra];
}

/**
 * Todos os problemas do texto, sem repetir mensagem, do mais importante para
 * o menos: vedacoes do CFM, preco, formato. Roda as regras deterministicas
 * do filtro de saida (avaliarRegras) com contexto VAZIO: sem preco do turno
 * (todo valor em reais e problema: o preco vem do Cadastro), sem catalogo e
 * sem mensagem de paciente.
 *
 * Por campo:
 * - instrucoes: o tamanho do filtro (700) nao vale (o teto delas e 2.000, e
 *   elas vao ao modelo, nao ao paciente); o resto vale, porque o modelo pode
 *   repetir qualquer trecho;
 * - nome: alem do filtro, nada de titulo de profissional de saude;
 * - fraseDoAssistente: so o filtro (desde 10/11/2026 nao precisa dizer que
 *   e virtual, decisao do dono);
 * - campo opcional vazio nao tem problema (vazio = sem texto; na frase de
 *   assistente virtual, vale a padrao).
 */
export function problemasNoTextoDoAgente(
  texto: string,
  campo: CampoDeTextoDoAgente,
): ProblemaNoTexto[] {
  if (texto.trim() === "") {
    return CAMPOS_OPCIONAIS.has(campo)
      ? []
      : [
          {
            categoria: "formato_invalido",
            regra: "vazio",
            mensagem: MENSAGEM_DA_REGRA.vazio ?? "Escreva o texto.",
          },
        ];
  }
  const problemas: ProblemaNoTexto[] = [];
  const vistas = new Set<string>();
  const anotar = (problema: ProblemaNoTexto) => {
    if (!vistas.has(problema.mensagem)) {
      vistas.add(problema.mensagem);
      problemas.push(problema);
    }
  };

  const { achados } = avaliarRegras(texto, {
    precosDoTurno: [],
    nomesDoCatalogo: [],
    mensagensDoPaciente: [],
  });
  const ordenados = achados
    .filter((achado) => !(campo === "instrucoes" && achado.regra === "longo"))
    .map((achado, indice) => ({ achado, indice }))
    .sort((a, b) => {
      const [ca, ra] = posicaoDoAchado(a.achado);
      const [cb, rb] = posicaoDoAchado(b.achado);
      return ca - cb || ra - rb || a.indice - b.indice;
    });

  if (campo === "nome" && temTituloDeProfissional(texto)) {
    anotar({
      categoria: "titulo",
      regra: "titulo_de_profissional",
      mensagem: MENSAGEM_DO_TITULO,
    });
  }
  for (const { achado } of ordenados) {
    anotar({
      categoria: achado.categoria,
      regra: achado.regra,
      mensagem: mensagemDoAchado(achado, texto, campo),
    });
  }
  return problemas;
}

/**
 * O primeiro problema do texto em texto de recepcionista ("Tire o telefone:
 * o assistente não pode mandar telefone. ..."), ou nulo quando as regras nao
 * acham nada. Nulo NAO e aprovacao: em producao a resposta ainda passa pelo
 * filtro de saida inteiro, com o verificador por modelo.
 *
 * Usado ao salvar saudacao, frase de assistente virtual, encerramento, nome,
 * item da base e instrucoes, e ao publicar (problemasDaPublicacao).
 */
export function problemaNoTextoDoAgente(
  texto: string,
  campo: CampoDeTextoDoAgente,
): string | null {
  return problemasNoTextoDoAgente(texto, campo)[0]?.mensagem ?? null;
}

// ---------------------------------------------------------------------------
// Configuracao (o que a tela e o motor usam)
// ---------------------------------------------------------------------------

export type StatusDaConfig = "rascunho" | "publicada";

export type ItemDaBase = {
  id: string;
  pergunta: string;
  resposta: string;
  ativo: boolean;
};

export type ConfigDoAgente = {
  versao: number;
  status: StatusDaConfig;
  nome: string;
  tom: TomDoAgente;
  usarEmoji: boolean;
  saudacao: string | null;
  encerramento: string | null;
  /**
   * A frase de assistente virtual da clinica (decisao do dono de 09/11/2026;
   * coluna frase_do_assistente, migration 20261109120000): o aviso antes da
   * primeira resposta da IA em cada janela e a resposta ao "você é um robô?".
   * Nulo = a frase padrao (fraseDoAssistenteVirtual). Coluna fora do select
   * le nulo.
   */
  fraseDoAssistente: string | null;
  /**
   * Ja efetivas (habilidadesComAgenda): travadas ligadas, chaves conhecidas,
   * "agendar" desligada enquanto a agenda nao estiver completa e (AG4)
   * "cancelar" e "remarcar" desligadas enquanto o prazo estiver vazio
   * ("remarcar" tambem enquanto "agendar" nao valer).
   */
  habilidades: Record<string, boolean>;
  horario: HorarioDeOperacao;
  /**
   * Antecedencia minima e horizonte da IA (E4, D13): colunas
   * agenda_antecedencia_horas e agenda_horizonte_dias. Nulos = a clinica nao
   * preencheu, e a IA nao marca.
   */
  agenda: AgendaDoAgente;
  /**
   * Quem o assistente atende (onda 2, item 4; coluna publico_atendido). Nulo
   * = a clinica ainda nao escolheu.
   */
  publico: PublicoDoAgente | null;
  /**
   * Os dados que a IA pede antes de marcar (AG3, D-6; colunas
   * exige_nome_completo, exige_nascimento e exige_cpf). Coluna fora do
   * select le falso (dadosExigidosDoBanco).
   */
  dadosExigidos: DadosExigidos;
  /**
   * Ate quantas horas antes da consulta a IA cancela e remarca (AG4, D-24;
   * colunas cancelar_antecedencia_horas e remarcar_antecedencia_horas).
   * Nulos = a clinica nao preencheu, e a habilidade nao liga. Coluna fora do
   * select le nulo (prazosDoBanco).
   */
  prazos: PrazosDoAgente;
  // [AG6 passagem] início
  /**
   * Para quem vai a conversa que a IA passa (AG6a, D-15 e D-55; coluna
   * escalation_rules, jsonb). Coluna fora do select le a fila
   * (regrasDaPassagemDoBanco).
   */
  regras: RegrasDaPassagem;
  // [AG6 passagem] fim
  /**
   * So no servidor (motor) e para o super admin. Para os outros papeis chega
   * nulo: a sessao nao tem grant na coluna.
   */
  instrucoes: string | null;
  /**
   * O prompt da clinica (decisao do dono de 01/12/2026; coluna prompt).
   * Nulo = o padrao do codigo (TEXTO_FIXO_DO_AGENTE), que acompanha as
   * melhorias. promptPadraoVersao: a versao do padrao quando ela escreveu.
   */
  prompt: string | null;
  promptPadraoVersao: string | null;
  /** O modelo e o raciocinio escolhidos. Nulos = os padroes do codigo. */
  modelo: ModeloEscolhido | null;
  esforco: EsforcoDoAgente | null;
  /**
   * Rascunho: a base viva (knowledge_item, com ativas e inativas).
   * Publicada: o snapshot congelado (`conhecimento`), todas ativas.
   */
  base: ItemDaBase[];
};

/** Os padroes do banco, para o rascunho que nasce sem versao publicada. */
export function configPadraoDoAgente(): ConfigDoAgente {
  return {
    versao: 1,
    status: "rascunho",
    nome: "Assistente",
    tom: "cordial",
    usarEmoji: false,
    saudacao: null,
    encerramento: null,
    fraseDoAssistente: null,
    habilidades: habilidadesComAgenda({}, agendaPadrao(), prazosPadrao()),
    horario: horarioPadrao(),
    agenda: agendaPadrao(),
    publico: null,
    dadosExigidos: dadosExigidosPadrao(),
    prazos: prazosPadrao(),
    // [AG6 passagem] início
    regras: regrasDaPassagemPadrao(),
    // [AG6 passagem] fim
    instrucoes: null,
    prompt: null,
    promptPadraoVersao: null,
    modelo: null,
    esforco: null,
    base: [],
  };
}

/**
 * PROPOSTA, espera aprovacao do dono (onda 2, P6b: "texto padrao melhor").
 * Os padroes de clinica nova que substituiriam os de hoje ("Assistente", sem
 * saudacao e sem encerramento). NAO ESTAO LIGADOS: configPadraoDoAgente
 * espelha os padroes das colunas de ai_agent_config (o rascunho que nasce sem
 * versao publicada e o garantir_rascunho_do_agente do banco), entao trocar
 * exige, juntos, a migration dos defaults das colunas agent_name, greeting e
 * closing e configPadraoDoAgente. Combinam com o aviso de assistente virtual
 * (P11a), que vai logo depois da saudacao na primeira resposta. Um teste
 * confere que passam nas regras do texto do agente.
 */
export const PADROES_PROPOSTOS_DA_CLINICA_NOVA = {
  nome: "Assistente Virtual",
  saudacao: "Olá! Que bom receber sua mensagem.",
  encerramento: "Obrigada pelo contato! Qualquer dúvida, é só chamar por aqui.",
} as const;

/**
 * A linha de ai_agent_config como o banco devolve (colunas explicitas). As
 * duas da agenda (E4) entram em todo select que monta a configuracao; se
 * faltarem, agendaDoBanco le nulo e a IA nao marca (falha fechada).
 */
export type LinhaDaConfigDoAgente = {
  version: number;
  status: string;
  agent_name: string;
  tone: string;
  use_emoji: boolean;
  greeting: string | null;
  closing: string | null;
  skills: unknown;
  operating_mode: string;
  fallback_minutes: number | null;
  operating_hours: unknown;
  agenda_antecedencia_horas: number | null;
  agenda_horizonte_dias: number | null;
  /**
   * Onda 2 (item 4, migration 20261022110000). Opcional: fora do select (ou
   * antes da migration) le nulo, "ainda não escolhido". So entra nos selects
   * DEPOIS da migration aplicada (antes, o PostgREST devolve 42703 e a IA
   * para de responder, a licao da E4).
   */
  publico_atendido?: string | null;
  /**
   * AG3 (migration 20261027120000): os dados que a IA pede antes de marcar.
   * Opcionais pelo mesmo motivo de publico_atendido: fora do select (ou
   * antes da migration) leem falso.
   */
  exige_nome_completo?: boolean | null;
  exige_nascimento?: boolean | null;
  exige_cpf?: boolean | null;
  /**
   * AG4 (migration 20261028100000): os prazos para cancelar e remarcar.
   * Opcionais pelo mesmo motivo: fora do select (ou antes da migration)
   * leem nulo, e as duas habilidades nao ligam.
   */
  cancelar_antecedencia_horas?: number | null;
  remarcar_antecedencia_horas?: number | null;
  // [AG6 passagem] início
  /**
   * AG6a: para quem vai a conversa (escalation_rules, jsonb que existe desde
   * o E0: entra nos selects sem 42703). Fora do select le a fila.
   */
  escalation_rules?: unknown;
  // [AG6 passagem] fim
  /**
   * A frase de assistente virtual (migration 20261109120000). Opcional pelo
   * mesmo motivo de publico_atendido: fora do select le nulo (a padrao), e so
   * entra nos selects DEPOIS da migration aplicada (antes, 42703).
   */
  frase_do_assistente?: string | null;
  /**
   * 01/12/2026 (migration 20261201100000): o prompt, o modelo, o raciocinio
   * e a carteirinha. Opcionais pelo mesmo motivo: fora do select leem os
   * padroes (nulo e falso), e so entram nos selects DEPOIS da migration.
   */
  prompt?: string | null;
  prompt_padrao_versao?: string | null;
  modelo?: string | null;
  esforco?: string | null;
  exige_carteirinha?: boolean | null;
};

// ---------------------------------------------------------------------------
// Prompt, modelo e raciocinio (decisao do dono de 01/12/2026)
// ---------------------------------------------------------------------------

/**
 * Os modelos que a clinica escolhe: so os que tem preco em llm_preco (o
 * custo de cada turno sai de la). O mesmo conjunto de MODELOS_DO_AGENTE
 * (lib/integrations/llm/openai.ts; um teste confere) e do CHECK
 * ai_agent_config_modelo_valido. O primeiro e o padrao do codigo.
 */
export const MODELOS_ESCOLHIVEIS = ["gpt-6.1-sol", "gpt-6-luna"] as const;
export type ModeloEscolhido = (typeof MODELOS_ESCOLHIVEIS)[number];

/** Na lista da aba Prompt (preco de llm_preco: o luna sai 20 vezes menos). */
export const ROTULO_DO_MODELO: Readonly<Record<ModeloEscolhido, string>> = {
  "gpt-6.1-sol": "gpt-6.1-sol (padrão, mais preciso)",
  "gpt-6-luna": "gpt-6-luna (cerca de 20 vezes mais barato, erra mais regra)",
};

/**
 * O nivel de raciocinio (reasoning.effort), no lugar da temperatura: com
 * raciocinio, a API da OpenAI recusa temperatura. O primeiro e o padrao.
 */
export const ESFORCOS_DO_AGENTE = ["low", "medium", "high"] as const;
export type EsforcoDoAgente = (typeof ESFORCOS_DO_AGENTE)[number];

export const ROTULO_DO_ESFORCO: Readonly<Record<EsforcoDoAgente, string>> = {
  low: "Baixo",
  medium: "Médio",
  high: "Alto",
};

/** O teto do prompt (o mesmo do CHECK ai_agent_config_prompt_valido). */
export const LIMITE_DO_PROMPT = 60_000;

export function ehModeloEscolhido(valor: unknown): valor is ModeloEscolhido {
  return (
    typeof valor === "string" &&
    (MODELOS_ESCOLHIVEIS as readonly string[]).includes(valor)
  );
}

export function ehEsforco(valor: unknown): valor is EsforcoDoAgente {
  return (
    typeof valor === "string" &&
    (ESFORCOS_DO_AGENTE as readonly string[]).includes(valor)
  );
}

/**
 * Entrada da aba Prompt. prompt vazio vira nulo (o padrao); modelo e
 * esforco nulos sao os padroes. promptPadraoVersao: a VERSAO_DO_PROMPT que a
 * tela mostrava quando a pessoa editou (o servidor recalcula, nao confia).
 */
export const promptDoAgenteSchema = z.object({
  prompt: z
    .string()
    .trim()
    .max(LIMITE_DO_PROMPT, {
      error: `O prompt vai até ${LIMITE_DO_PROMPT.toLocaleString("pt-BR")} caracteres.`,
    })
    .nullable()
    .transform((valor) => (valor === null || valor === "" ? null : valor)),
  modelo: z.enum(MODELOS_ESCOLHIVEIS, { error: "Escolha o modelo." }).nullable(),
  esforco: z
    .enum(ESFORCOS_DO_AGENTE, { error: "Escolha o nível de raciocínio." })
    .nullable(),
});

export type PromptDoAgente = z.output<typeof promptDoAgenteSchema>;

function ehTom(valor: unknown): valor is TomDoAgente {
  return (
    typeof valor === "string" &&
    (TONS_DO_AGENTE as readonly string[]).includes(valor)
  );
}

function ehModo(valor: unknown): valor is ModoDeOperacao {
  return (
    typeof valor === "string" &&
    (MODOS_DE_OPERACAO as readonly string[]).includes(valor)
  );
}

/**
 * Um dia do jsonb. A ida e a volta preservam `aberto`: dia fechado continua
 * fechado e guarda as horas que estao no formato (mesmo com o fim antes do
 * inicio, que so vale para dia aberto); dia aberto com hora fora do formato
 * ou com o fim antes do inicio continua aberto, nas horas padrao. So o que
 * nem diz se o dia abre cai no padrao do dia.
 */
function faixaDoBanco(valor: unknown, padrao: FaixaDoDia): FaixaDoDia {
  if (!ehObjeto(valor)) {
    return padrao;
  }
  const { aberto, inicio, fim } = valor;
  if (typeof aberto !== "boolean") {
    return padrao;
  }
  if (!aberto) {
    return {
      aberto: false,
      inicio: horaValida(inicio) ? inicio : padrao.inicio,
      fim: horaValida(fim) ? fim : padrao.fim,
    };
  }
  if (
    horaValida(inicio) &&
    horaValida(fim) &&
    horaParaMinutos(fim) > horaParaMinutos(inicio)
  ) {
    return { aberto: true, inicio, fim };
  }
  return { aberto: true, inicio: padrao.inicio, fim: padrao.fim };
}

/**
 * operating_mode, fallback_minutes e operating_hours (o jsonb guarda o
 * expediente: { dom: {aberto, inicio, fim}, seg: ..., ... }) para o
 * horario. Valor fora do formato cai no padrao daquele pedaco; nunca lanca.
 */
export function horarioDoBanco(linha: {
  operating_mode: string;
  fallback_minutes: number | null;
  operating_hours: unknown;
}): HorarioDeOperacao {
  const padrao = horarioPadrao();
  const minutos = linha.fallback_minutes;
  const horas = ehObjeto(linha.operating_hours) ? linha.operating_hours : {};
  const expediente = {} as ExpedienteDaSemana;
  for (const dia of DIAS_DA_SEMANA) {
    expediente[dia] = faixaDoBanco(horas[dia], padrao.expediente[dia]);
  }
  return {
    modo: ehModo(linha.operating_mode) ? linha.operating_mode : padrao.modo,
    minutosSemResposta:
      typeof minutos === "number" && Number.isInteger(minutos) && minutos > 0
        ? minutos
        : padrao.minutosSemResposta,
    expediente,
  };
}

/** O horario nas colunas do banco (o inverso de horarioDoBanco). */
export function horarioParaOBanco(horario: HorarioDeOperacao): {
  operating_mode: ModoDeOperacao;
  fallback_minutes: number;
  operating_hours: ExpedienteDaSemana;
} {
  const operatingHours = {} as ExpedienteDaSemana;
  for (const dia of DIAS_DA_SEMANA) {
    const { aberto, inicio, fim } = horario.expediente[dia];
    operatingHours[dia] = { aberto, inicio, fim };
  }
  return {
    operating_mode: horario.modo,
    fallback_minutes: horario.minutosSemResposta,
    operating_hours: operatingHours,
  };
}

/** A persona nas colunas do banco. */
export function personaParaOBanco(persona: PersonaDoAgente): {
  agent_name: string;
  tone: TomDoAgente;
  use_emoji: boolean;
  greeting: string | null;
  closing: string | null;
  frase_do_assistente: string | null;
} {
  return {
    agent_name: persona.nome,
    tone: persona.tom,
    use_emoji: persona.usarEmoji,
    greeting: persona.saudacao,
    closing: persona.encerramento,
    frase_do_assistente: persona.fraseDoAssistente,
  };
}

/**
 * O aviso de assistente virtual que vale antes da primeira resposta: a frase
 * da clinica; a padrao (FRASE_DO_ASSISTENTE_VIRTUAL) quando ela nunca
 * escreveu (nula ou ausente numa configuracao montada a mao); e nenhum
 * (null) quando ela apagou o campo e publicou (decisao do dono de
 * 01/12/2026: "se eu nao quiser colocar a frase, nao deveria ter um texto
 * padrao").
 */
export function fraseDoAssistenteVirtual(
  config: Pick<ConfigDoAgente, "fraseDoAssistente">,
): string | null {
  if (config.fraseDoAssistente === null || config.fraseDoAssistente === undefined) {
    return FRASE_DO_ASSISTENTE_VIRTUAL;
  }
  return config.fraseDoAssistente.trim() || null;
}

/**
 * A resposta ao "você é um robô?": a frase da clinica quando ela diz que e
 * virtual; senao (ou sem frase), a padrao. Desde 10/11/2026 a frase nao
 * precisa dizer (decisao do dono), mas quem pergunta se e robo sempre ouve
 * que e.
 */
export function respostaAoRobo(
  config: Pick<ConfigDoAgente, "fraseDoAssistente">,
): string {
  const frase = fraseDoAssistenteVirtual(config);
  return frase !== null && dizQueEVirtual(frase)
    ? frase
    : FRASE_DO_ASSISTENTE_VIRTUAL;
}

/**
 * A frase gravada: nula (nunca escrita, vale a padrao) ou o texto sem as
 * pontas, vazio inclusive (a clinica tirou o aviso, 01/12/2026).
 */
function fraseDaLinha(valor: string | null | undefined): string | null {
  return typeof valor === "string" ? valor.trim() : null;
}

function textoOuNulo(valor: string | null | undefined): string | null {
  if (typeof valor !== "string") {
    return null;
  }
  const limpo = valor.trim();
  return limpo === "" ? null : limpo;
}

/**
 * O snapshot `conhecimento` da versao publicada ([{id, pergunta, resposta}],
 * so as ativas, na ordem) para ItemDaBase. Entrada fora do formato e
 * descartada; nunca lanca.
 */
export function baseDoConhecimento(valor: unknown): ItemDaBase[] {
  if (!Array.isArray(valor)) {
    return [];
  }
  const itens: ItemDaBase[] = [];
  for (const entrada of valor) {
    if (!ehObjeto(entrada)) {
      continue;
    }
    const { id, pergunta, resposta } = entrada;
    if (
      typeof id === "string" &&
      typeof pergunta === "string" &&
      typeof resposta === "string" &&
      pergunta.trim() !== "" &&
      resposta.trim() !== ""
    ) {
      itens.push({ id, pergunta, resposta, ativo: true });
    }
  }
  return itens;
}

/**
 * Linha do banco para ConfigDoAgente. A base vem de fora (knowledge_item
 * para o rascunho, baseDoConhecimento para a publicada); as instrucoes so
 * quando quem chama pode le-las (servidor ou super admin).
 */
export function configDaLinha(
  linha: LinhaDaConfigDoAgente,
  extras: { base: ItemDaBase[]; instrucoes?: string | null },
): ConfigDoAgente {
  const padrao = configPadraoDoAgente();
  const agenda = agendaDoBanco(linha);
  const prazos = prazosDoBanco(linha);
  return {
    versao: linha.version,
    status: linha.status === "publicada" ? "publicada" : "rascunho",
    nome: textoOuNulo(linha.agent_name) ?? padrao.nome,
    tom: ehTom(linha.tone) ? linha.tone : padrao.tom,
    usarEmoji: linha.use_emoji === true,
    saudacao: textoOuNulo(linha.greeting),
    encerramento: textoOuNulo(linha.closing),
    fraseDoAssistente: fraseDaLinha(linha.frase_do_assistente),
    habilidades: habilidadesComAgenda(linha.skills, agenda, prazos),
    horario: horarioDoBanco(linha),
    agenda,
    publico: publicoDoBanco(linha.publico_atendido),
    dadosExigidos: dadosExigidosDoBanco(linha),
    prazos,
    // [AG6 passagem] início
    regras: regrasDaPassagemDoBanco(linha.escalation_rules),
    // [AG6 passagem] fim
    instrucoes: textoOuNulo(extras.instrucoes),
    prompt: textoOuNulo(linha.prompt),
    promptPadraoVersao: textoOuNulo(linha.prompt_padrao_versao),
    modelo: ehModeloEscolhido(linha.modelo) ? linha.modelo : null,
    esforco: ehEsforco(linha.esforco) ? linha.esforco : null,
    base: extras.base,
  };
}

// ---------------------------------------------------------------------------
// Publicacao: o filtro em tudo
// ---------------------------------------------------------------------------

export type ProblemaDaPublicacao = {
  campo: CampoDeTextoDoAgente;
  /** O item da base, quando o problema e numa pergunta ou resposta. */
  itemId: string | null;
  /** Onde esta o problema ("Saudação", "Conhecimento: Tem estacionamento?"). */
  rotulo: string;
  mensagem: string;
};

const LIMITE_DO_TRECHO = 60;

function trecho(texto: string): string {
  const limpo = texto.trim().replace(/\s+/g, " ");
  const letras = Array.from(limpo);
  return letras.length <= LIMITE_DO_TRECHO
    ? limpo
    : `${letras
        .slice(0, LIMITE_DO_TRECHO - 1)
        .join("")
        .trimEnd()}…`;
}

/**
 * Roda problemaNoTextoDoAgente em tudo que a versao vai levar: nome,
 * saudacao, frase de assistente virtual, encerramento, instrucoes e cada
 * pergunta e resposta ATIVA da base. Lista vazia = pode publicar (pelas
 * regras; o filtro de saida continua valendo em cada resposta).
 */
export function problemasDaPublicacao(
  config: Pick<
    ConfigDoAgente,
    | "nome"
    | "saudacao"
    | "fraseDoAssistente"
    | "encerramento"
    | "instrucoes"
    | "base"
  >,
): ProblemaDaPublicacao[] {
  const problemas: ProblemaDaPublicacao[] = [];
  const conferir = (
    texto: string | null,
    campo: CampoDeTextoDoAgente,
    rotulo: string,
    itemId: string | null,
  ) => {
    if (texto === null) {
      return;
    }
    const mensagem = problemaNoTextoDoAgente(texto, campo);
    if (mensagem !== null) {
      problemas.push({ campo, itemId, rotulo, mensagem });
    }
  };
  conferir(config.nome, "nome", ROTULO_DO_CAMPO_DE_TEXTO.nome, null);
  conferir(
    config.saudacao,
    "saudacao",
    ROTULO_DO_CAMPO_DE_TEXTO.saudacao,
    null,
  );
  conferir(
    config.fraseDoAssistente,
    "fraseDoAssistente",
    ROTULO_DO_CAMPO_DE_TEXTO.fraseDoAssistente,
    null,
  );
  conferir(
    config.encerramento,
    "encerramento",
    ROTULO_DO_CAMPO_DE_TEXTO.encerramento,
    null,
  );
  conferir(
    config.instrucoes,
    "instrucoes",
    ROTULO_DO_CAMPO_DE_TEXTO.instrucoes,
    null,
  );
  for (const item of config.base) {
    if (!item.ativo) {
      continue;
    }
    const rotulo = `Conhecimento: ${trecho(item.pergunta)}`;
    conferir(item.pergunta, "pergunta", rotulo, item.id);
    conferir(item.resposta, "resposta", rotulo, item.id);
  }
  return problemas;
}

/**
 * O que administrador e gestor leem quando as instrucoes da equipe Conduzza
 * barram a publicacao. Sem o tipo do problema: dizer "tire o telefone"
 * revelaria o que as instrucoes contem, e so o super admin as le (decisao 1
 * do dono). Eles tambem nao tem como corrigir.
 */
export const TEXTO_DAS_INSTRUCOES_A_AJUSTAR =
  "As instruções da equipe Conduzza precisam de ajuste antes de publicar. Fale com a equipe Conduzza.";

/** O mesmo aviso na lista do publicar ("rotulo: mensagem"). */
export const PROBLEMA_DAS_INSTRUCOES_PARA_A_CLINICA: ProblemaDaPublicacao = {
  campo: "instrucoes",
  itemId: null,
  rotulo: "Instruções da equipe Conduzza",
  mensagem: "Precisam de ajuste antes de publicar. Fale com a equipe Conduzza.",
};

/**
 * Os problemas da publicacao como quem publica pode ve-los: o super admin ve
 * todos, exatos; os outros papeis veem os da clinica exatos e, no lugar dos
 * das instrucoes, um aviso so (PROBLEMA_DAS_INSTRUCOES_PARA_A_CLINICA), na
 * mesma posicao.
 */
export function problemasParaQuemPublica(
  problemas: readonly ProblemaDaPublicacao[],
  superAdmin: boolean,
): ProblemaDaPublicacao[] {
  if (superAdmin) {
    return [...problemas];
  }
  const visiveis: ProblemaDaPublicacao[] = [];
  let avisou = false;
  for (const problema of problemas) {
    if (problema.campo !== "instrucoes") {
      visiveis.push(problema);
    } else if (!avisou) {
      avisou = true;
      visiveis.push(PROBLEMA_DAS_INSTRUCOES_PARA_A_CLINICA);
    }
  }
  return visiveis;
}

/** O texto do erro da publicacao: o primeiro problema, como a pessoa ve. */
export function textoDoProblemaDaPublicacao(
  problema: ProblemaDaPublicacao,
): string {
  const ehOAviso =
    problema.campo === PROBLEMA_DAS_INSTRUCOES_PARA_A_CLINICA.campo &&
    problema.rotulo === PROBLEMA_DAS_INSTRUCOES_PARA_A_CLINICA.rotulo &&
    problema.mensagem === PROBLEMA_DAS_INSTRUCOES_PARA_A_CLINICA.mensagem;
  return ehOAviso
    ? TEXTO_DAS_INSTRUCOES_A_AJUSTAR
    : `${problema.rotulo}. ${problema.mensagem}`;
}

// ---------------------------------------------------------------------------
// Diferencas entre o rascunho e a publicada
// ---------------------------------------------------------------------------

export type CampoDaMudanca =
  | "nome"
  | "tom"
  | "usarEmoji"
  | "saudacao"
  | "fraseDoAssistente"
  | "encerramento"
  | "habilidades"
  | "horario"
  | "agenda"
  | "publico"
  | "dados_exigidos"
  | "prazos"
  // [AG6 passagem] início
  | "passagem"
  // [AG6 passagem] fim
  | "instrucoes"
  | "prompt"
  | "modelo"
  | "esforco"
  | "base"
  | "primeira_publicacao";

export type Mudanca = { campo: CampoDaMudanca; rotulo: string };

/**
 * A mudanca das instrucoes, igual para todos os papeis e sem conteudo: quem
 * nao e super admin nao le o texto, mas precisa saber que ele vai junto na
 * publicacao (ou que voltou, no restaurar).
 */
export const MUDANCA_DAS_INSTRUCOES: Mudanca = {
  campo: "instrucoes",
  rotulo: "Instruções da equipe Conduzza",
};

function mesmoTexto(
  a: string | null | undefined,
  b: string | null | undefined,
): boolean {
  return textoOuNulo(a) === textoOuNulo(b);
}

/**
 * Mesmas instrucoes (sem espacos nas pontas; vazio = nulo). So o servidor e
 * o super admin tem os dois lados para comparar.
 */
export function mesmasInstrucoes(
  a: string | null | undefined,
  b: string | null | undefined,
): boolean {
  return mesmoTexto(a, b);
}

/**
 * As mudancas com a das instrucoes decidida pelo SERVIDOR (que le os dois
 * lados pela service role): tira qualquer "instrucoes" calculada no
 * navegador (para quem nao e super admin ela nunca aparece; para o super
 * admin, uma leitura que falhou criaria uma alteracao fantasma) e poe
 * MUDANCA_DAS_INSTRUCOES quando `mudaram` e true, antes das perguntas da
 * base. null = o servidor nao conseguiu conferir: nao inventa a linha.
 * "Primeira versão do assistente" so fica quando e a unica mudanca.
 */
export function comMudancaDasInstrucoes(
  mudancas: readonly Mudanca[],
  mudaram: boolean | null,
): Mudanca[] {
  const outras = mudancas.filter((m) => m.campo !== "instrucoes");
  if (mudaram !== true) {
    return outras;
  }
  const semPrimeira = outras.filter((m) => m.campo !== "primeira_publicacao");
  const daBase = semPrimeira.findIndex((m) => m.campo === "base");
  const posicao = daBase === -1 ? semPrimeira.length : daBase;
  return [
    ...semPrimeira.slice(0, posicao),
    MUDANCA_DAS_INSTRUCOES,
    ...semPrimeira.slice(posicao),
  ];
}

function mudancasDaBase(
  rascunho: readonly ItemDaBase[],
  publicada: readonly ItemDaBase[],
): Mudanca[] {
  const mudancas: Mudanca[] = [];
  const publicadas = new Map(publicada.map((item) => [item.id, item]));
  const vivas = new Set(rascunho.map((item) => item.id));
  for (const item of rascunho) {
    const anterior = publicadas.get(item.id);
    if (item.ativo && anterior === undefined) {
      // Criada depois da publicacao, ou reativada: as duas entram na proxima.
      mudancas.push({
        campo: "base",
        rotulo: `Pergunta incluída: ${trecho(item.pergunta)}`,
      });
    } else if (item.ativo && anterior !== undefined) {
      if (
        !mesmoTexto(item.pergunta, anterior.pergunta) ||
        !mesmoTexto(item.resposta, anterior.resposta)
      ) {
        mudancas.push({
          campo: "base",
          rotulo: `Pergunta alterada: ${trecho(item.pergunta)}`,
        });
      }
    } else if (!item.ativo && anterior !== undefined) {
      mudancas.push({
        campo: "base",
        rotulo: `Pergunta desativada: ${trecho(item.pergunta)}`,
      });
    }
  }
  for (const anterior of publicada) {
    if (!vivas.has(anterior.id)) {
      mudancas.push({
        campo: "base",
        rotulo: `Pergunta excluída: ${trecho(anterior.pergunta)}`,
      });
    }
  }
  return mudancas;
}

function mudancasDoHorario(
  rascunho: HorarioDeOperacao,
  publicada: HorarioDeOperacao,
): Mudanca[] {
  const mudancas: Mudanca[] = [];
  if (rascunho.modo !== publicada.modo) {
    mudancas.push({
      campo: "horario",
      rotulo: `Horário de operação: ${ROTULO_DO_MODO[rascunho.modo]}`,
    });
  }
  if (rascunho.minutosSemResposta !== publicada.minutosSemResposta) {
    mudancas.push({
      campo: "horario",
      rotulo: `Tempo de espera pela equipe: ${textoDeMinutos(rascunho.minutosSemResposta)}`,
    });
  }
  for (const dia of DIAS_DA_SEMANA) {
    const novo = rascunho.expediente[dia];
    const antigo = publicada.expediente[dia];
    if (
      novo.aberto !== antigo.aberto ||
      (novo.aberto &&
        (novo.inicio !== antigo.inicio || novo.fim !== antigo.fim))
    ) {
      mudancas.push({
        campo: "horario",
        rotulo: `Expediente: ${ROTULO_DO_DIA[dia]}`,
      });
    }
  }
  return mudancas;
}

/** Os rotulos dos dois campos da agenda (os mesmos da aba Regras e limites). */
export const ROTULO_DA_AGENDA = {
  antecedenciaHoras: "Antecedência mínima para marcar",
  horizonteDias: "Até quantos dias à frente",
} as const;

function textoDeHoras(horas: number | null): string {
  if (horas === null) {
    return "não preenchida";
  }
  return horas === 1 ? "1 hora" : `${horas} horas`;
}

function textoDeDias(dias: number | null): string {
  if (dias === null) {
    return "não preenchido";
  }
  return dias === 1 ? "1 dia" : `${dias} dias`;
}

function mudancasDaAgenda(
  rascunho: AgendaDoAgente,
  publicada: AgendaDoAgente,
): Mudanca[] {
  const mudancas: Mudanca[] = [];
  if (rascunho.antecedenciaHoras !== publicada.antecedenciaHoras) {
    mudancas.push({
      campo: "agenda",
      rotulo: `${ROTULO_DA_AGENDA.antecedenciaHoras}: ${textoDeHoras(rascunho.antecedenciaHoras)}`,
    });
  }
  if (rascunho.horizonteDias !== publicada.horizonteDias) {
    mudancas.push({
      campo: "agenda",
      rotulo: `${ROTULO_DA_AGENDA.horizonteDias}: ${textoDeDias(rascunho.horizonteDias)}`,
    });
  }
  return mudancas;
}

/**
 * Cada dado exigido que mudou conta uma vez ("Dados para marcar consulta:
 * pede o CPF", "...: não pede o nome completo"). Ausente num lado (uma
 * configuracao montada a mao) nao conta.
 */
function mudancasDosDadosExigidos(
  rascunho: DadosExigidos | undefined,
  publicada: DadosExigidos | undefined,
): Mudanca[] {
  if (rascunho === undefined || publicada === undefined) {
    return [];
  }
  const mudancas: Mudanca[] = [];
  for (const dado of DADOS_EXIGIDOS) {
    const exigido = rascunho[dado.chave];
    if (exigido !== publicada[dado.chave]) {
      mudancas.push({
        campo: "dados_exigidos",
        rotulo: `${ROTULO_DOS_DADOS_EXIGIDOS}: ${exigido ? "pede" : "não pede"} ${dado.noTexto}`,
      });
    }
  }
  return mudancas;
}

function textoDoPrazo(horas: number | null): string {
  if (horas === null) {
    return "não preenchido";
  }
  return horas === 1 ? "1 hora" : `${horas} horas`;
}

/**
 * AG4: cada prazo que mudou conta uma vez ("Prazo para cancelar pelo
 * assistente: 24 horas", ou "não preenchido"). Ausente num lado (uma
 * configuracao montada a mao) vale os dois vazios, que e o padrao das
 * colunas e o que as versoes de antes da migration leem.
 */
function mudancasDosPrazos(
  rascunho: PrazosDoAgente | undefined,
  publicada: PrazosDoAgente | undefined,
): Mudanca[] {
  const novo = rascunho ?? prazosPadrao();
  const antigo = publicada ?? prazosPadrao();
  const mudancas: Mudanca[] = [];
  if (novo.cancelarHoras !== antigo.cancelarHoras) {
    mudancas.push({
      campo: "prazos",
      rotulo: `${ROTULO_DOS_PRAZOS.mudancaCancelar}: ${textoDoPrazo(novo.cancelarHoras)}`,
    });
  }
  if (novo.remarcarHoras !== antigo.remarcarHoras) {
    mudancas.push({
      campo: "prazos",
      rotulo: `${ROTULO_DOS_PRAZOS.mudancaRemarcar}: ${textoDoPrazo(novo.remarcarHoras)}`,
    });
  }
  return mudancas;
}

/**
 * O que o rascunho muda em relacao a versao publicada, para "N alterações
 * não publicadas" e para o "o que mudou" das Versões. Cada habilidade, cada
 * dia do expediente, cada campo da agenda, cada prazo (AG4), o publico
 * (onda 2), cada dado exigido para marcar (AG3, so contra uma versao
 * publicada) e cada item da base conta como uma mudanca. As habilidades sao comparadas como valem de fato
 * (habilidadesComAgenda). A base e comparada pelo snapshot da publicada:
 * item criado, reativado, editado, desativado ou excluido conta uma vez.
 *
 * Sem versao publicada, compara com os padroes; se nada mudou, devolve uma
 * mudanca "Primeira versão do assistente" (sempre ha o que publicar).
 *
 * Instrucoes: so contam quando quem chama leu as dos dois lados (o servidor,
 * pela service role); para os outros papeis as duas chegam nulas e nao
 * contam. Na tela, a linha das instrucoes vem do servidor, para todos os
 * papeis (comMudancaDasInstrucoes).
 */
export function diferencasDoRascunho(
  rascunho: ConfigDoAgente,
  publicada: ConfigDoAgente | null,
): Mudanca[] {
  const referencia = publicada ?? configPadraoDoAgente();
  const mudancas: Mudanca[] = [];
  if (!mesmoTexto(rascunho.nome, referencia.nome)) {
    mudancas.push({ campo: "nome", rotulo: "Nome do assistente" });
  }
  if (rascunho.tom !== referencia.tom) {
    mudancas.push({
      campo: "tom",
      rotulo: `Tom de voz: ${ROTULO_DO_TOM[rascunho.tom]}`,
    });
  }
  if (rascunho.usarEmoji !== referencia.usarEmoji) {
    mudancas.push({
      campo: "usarEmoji",
      rotulo: rascunho.usarEmoji ? "Emoji ligado" : "Emoji desligado",
    });
  }
  if (!mesmoTexto(rascunho.saudacao, referencia.saudacao)) {
    mudancas.push({ campo: "saudacao", rotulo: "Saudação" });
  }
  // Ausente num lado (uma configuracao montada a mao) vale nulo, a padrao;
  // vazio (a clinica tirou o aviso, 01/12/2026) e diferente de nulo.
  if (
    fraseDaLinha(rascunho.fraseDoAssistente) !==
    fraseDaLinha(referencia.fraseDoAssistente)
  ) {
    mudancas.push({
      campo: "fraseDoAssistente",
      rotulo: ROTULO_DO_CAMPO_DE_TEXTO.fraseDoAssistente,
    });
  }
  if (!mesmoTexto(rascunho.encerramento, referencia.encerramento)) {
    mudancas.push({ campo: "encerramento", rotulo: "Encerramento" });
  }
  const agendaNova = rascunho.agenda;
  const agendaAntiga = referencia.agenda;
  const prazosNovos = rascunho.prazos ?? prazosPadrao();
  const prazosAntigos = referencia.prazos ?? prazosPadrao();
  const habilidadesNovas = habilidadesComAgenda(
    rascunho.habilidades,
    agendaNova,
    prazosNovos,
  );
  const habilidadesAntigas = habilidadesComAgenda(
    referencia.habilidades,
    agendaAntiga,
    prazosAntigos,
  );
  for (const habilidade of HABILIDADES_DO_AGENTE) {
    const ligada = habilidadesNovas[habilidade.chave];
    if (ligada !== habilidadesAntigas[habilidade.chave]) {
      mudancas.push({
        campo: "habilidades",
        rotulo: `${habilidade.titulo}: ${ligada ? "ligada" : "desligada"}`,
      });
    }
  }
  mudancas.push(...mudancasDoHorario(rascunho.horario, referencia.horario));
  mudancas.push(...mudancasDaAgenda(agendaNova, agendaAntiga));
  // AG4: os prazos para cancelar e remarcar.
  mudancas.push(...mudancasDosPrazos(rascunho.prazos, referencia.prazos));
  // Onda 2 (item 4): quem o assistente atende. Nulo nos dois lados (ou
  // ausente numa configuracao montada a mao) nao conta.
  const publicoNovo = rascunho.publico ?? null;
  if (publicoNovo !== (referencia.publico ?? null)) {
    mudancas.push({
      campo: "publico",
      rotulo: `${ROTULO_DO_CAMPO_PUBLICO}: ${
        publicoNovo === null
          ? ROTULO_DO_PUBLICO_NAO_ESCOLHIDO
          : ROTULO_DO_PUBLICO[publicoNovo]
      }`,
    });
  }
  // [AG6 passagem] início
  // AG6a: para quem vai a conversa ("Passar a conversa para: o responsável
  // do lead", ou "a fila"). Ausente num lado (uma configuracao montada a
  // mao) vale a fila, o padrao da coluna.
  const passagemNova = (rascunho.regras ?? regrasDaPassagemPadrao())
    .passagemPara;
  const passagemAntiga = (referencia.regras ?? regrasDaPassagemPadrao())
    .passagemPara;
  if (passagemNova !== passagemAntiga) {
    mudancas.push({
      campo: "passagem",
      rotulo: `${ROTULO_DO_CAMPO_DA_PASSAGEM}: ${ROTULO_DA_PASSAGEM[passagemNova]}`,
    });
  }
  // [AG6 passagem] fim
  // AG3: os dados para marcar consulta so contam contra uma versao
  // publicada de verdade. Contra os padroes nao: as versoes de antes da
  // migration leem os tres falsos e o padrao da primeira versao e outro
  // (nome completo e nascimento), entao a versao 1 de toda clinica que ja
  // existia ganharia, nas Versoes, duas mudancas que ninguem fez. Sem versao
  // publicada sempre ha o que publicar (a primeira versao).
  if (publicada !== null) {
    mudancas.push(
      ...mudancasDosDadosExigidos(
        rascunho.dadosExigidos,
        publicada.dadosExigidos,
      ),
    );
  }
  if (!mesmoTexto(rascunho.instrucoes, referencia.instrucoes)) {
    mudancas.push(MUDANCA_DAS_INSTRUCOES);
  }
  // 01/12/2026: o prompt, o modelo e o raciocinio (ausente le nulo).
  if (!mesmoTexto(rascunho.prompt, referencia.prompt)) {
    mudancas.push({ campo: "prompt", rotulo: "Prompt" });
  }
  if ((rascunho.modelo ?? null) !== (referencia.modelo ?? null)) {
    mudancas.push({ campo: "modelo", rotulo: "Modelo" });
  }
  if ((rascunho.esforco ?? null) !== (referencia.esforco ?? null)) {
    mudancas.push({ campo: "esforco", rotulo: "Nível de raciocínio" });
  }
  mudancas.push(...mudancasDaBase(rascunho.base, referencia.base));
  if (publicada === null && mudancas.length === 0) {
    mudancas.push({
      campo: "primeira_publicacao",
      rotulo: "Primeira versão do assistente",
    });
  }
  return mudancas;
}

// ---------------------------------------------------------------------------
// Chaves do TanStack Query
// ---------------------------------------------------------------------------

export const agenteKeys = {
  config: (clinicId: string) => ["agente", "config", clinicId] as const,
  versoes: (clinicId: string) => ["agente", "versoes", clinicId] as const,
  base: (clinicId: string) => ["agente", "base", clinicId] as const,
};
