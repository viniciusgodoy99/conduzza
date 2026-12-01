import { existsSync, readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  agendaCompleta,
  agendaDoAgenteSchema,
  agendaDoBanco,
  agendaPadrao,
  agendaParaOBanco,
  agenteAtendeAgora,
  agenteKeys,
  ANTECEDENCIA_DA_AGENDA,
  baseDoConhecimento,
  CAMPOS_DE_TEXTO_DO_AGENTE,
  comMudancaDasInstrucoes,
  configDaLinha,
  configPadraoDoAgente,
  DADOS_EXIGIDOS,
  dadosExigidosDoBanco,
  dadosExigidosPadrao,
  dadosExigidosParaOBanco,
  dadosExigidosSchema,
  descricaoDoModo,
  DIAS_DA_SEMANA,
  DICA_DA_AGENDA_INCOMPLETA,
  diferencasDoRascunho,
  EXEMPLO_DO_TOM,
  expedientePadrao,
  ehFerramentaDeAgenda,
  ehFerramentaDoCadastro,
  FERRAMENTAS_DE_AGENDA,
  FERRAMENTAS_DO_CADASTRO,
  FERRAMENTAS_DO_AGENTE,
  ferramentasDoAgente,
  GATILHOS_OBRIGATORIOS,
  HABILIDADES_DO_AGENTE,
  habilidadesComAgenda,
  habilidadesComAgendaSchema,
  habilidadesParaGravar,
  habilidadesEfetivas,
  habilidadesSchema,
  HORIZONTE_DA_AGENDA,
  horarioDoBanco,
  horarioPadrao,
  horarioParaOBanco,
  horarioSchema,
  INSTRUCAO_DO_EMOJI,
  INSTRUCAO_DO_TOM,
  instrucoesSchema,
  itemDaBaseSchema,
  LIMITES_DO_AGENTE,
  mesmasInstrucoes,
  MODOS_DE_OPERACAO,
  MOTIVOS_DE_ESCALONAMENTO,
  MUDANCA_DAS_INSTRUCOES,
  PADROES_PROPOSTOS_DA_CLINICA_NOVA,
  personaParaOBanco,
  personaSchema,
  PROBLEMA_DAS_INSTRUCOES_PARA_A_CLINICA,
  problemaNoTextoDoAgente,
  problemasDaPublicacao,
  problemasNoTextoDoAgente,
  problemasParaQuemPublica,
  PUBLICOS_DO_AGENTE,
  publicoDoBanco,
  publicoParaOBanco,
  publicoSchema,
  ROTULO_CURTO_DO_DIA,
  ROTULO_DA_AGENDA,
  ROTULO_DA_TRAVA,
  ROTULO_DO_CAMPO_DE_TEXTO,
  ROTULO_DO_DIA,
  ROTULO_DO_MODO,
  ROTULO_DO_CAMPO_PUBLICO,
  ROTULO_DOS_DADOS_EXIGIDOS,
  ROTULO_DO_MOTIVO_DE_ESCALONAMENTO,
  ROTULO_DO_PUBLICO,
  ROTULO_DO_PUBLICO_NAO_ESCOLHIDO,
  ROTULO_DO_TOM,
  TEXTO_DA_CONFORMIDADE,
  TEXTO_DAS_INSTRUCOES_A_AJUSTAR,
  textoDoProblemaDaPublicacao,
  tipoDoContatoDoBanco,
  tipoDoContatoSchema,
  TIPOS_DO_CONTATO,
  TONS_DO_AGENTE,
  ACOES_COM_PRAZO,
  DICA_DA_REMARCACAO_INCOMPLETA,
  DICA_DO_PRAZO_DE_CANCELAR,
  dicaDaHabilidade,
  ERRO_DO_PRAZO,
  PRAZO_DA_IA,
  prazoDaAcao,
  prazosDoAgenteSchema,
  prazosDoBanco,
  prazosPadrao,
  prazosParaOBanco,
  ROTULO_DOS_PRAZOS,
  TEXTO_DO_EVENTO_DA_IA,
  // [AG6 passagem] início
  LIMITE_DO_NOME_NA_ATRIBUICAO,
  motivoPodeAtribuir,
  MOTIVOS_QUE_NUNCA_ATRIBUEM,
  PASSAGENS_DA_CONVERSA,
  pedirAtribuicaoNaPassagem,
  regrasDaPassagemDoBanco,
  regrasDaPassagemPadrao,
  regrasDaPassagemParaOBanco,
  regrasDaPassagemSchema,
  ROTULO_DA_PASSAGEM,
  ROTULO_DO_CAMPO_DA_PASSAGEM,
  textoDaAtribuicaoDaIa,
  // [AG6 passagem] fim
  // [AG6b mídia] início
  DECISAO_DO_TIPO_DO_LEITOR,
  HABILIDADE_DO_ARQUIVO,
  HABILIDADE_DO_AUDIO,
  MIDIAS_LIDAS,
  MOTIVOS_DA_LEITURA,
  notaDaHabilidade,
  RESUMO_DA_LEITURA,
  TIPOS_DE_MIDIA_LIDA,
  TIPOS_DO_LEITOR,
  // [AG6b mídia] fim
  type ConfigDoAgente,
  type HorarioDeOperacao,
  type ItemDaBase,
  type LinhaDaConfigDoAgente,
} from "@/lib/domain/agente/config";
import { CATEGORIAS_CLINICAS } from "@/lib/domain/conformidade/categorias";
import {
  avaliarRegras,
  LIMITE_DO_RASCUNHO,
} from "@/lib/domain/conformidade/filtro-deterministico";
import { COLUNAS_DA_CONFIG_DO_AGENTE } from "@/lib/queries/agente";

// Dominio puro da Tela 6 (configuracao do agente de IA). As outras partes
// (banco, motor, telas) dependem destes nomes e destas regras.

const CONTEXTO_VAZIO = {
  precosDoTurno: [],
  nomesDoCatalogo: [],
  mensagensDoPaciente: [],
} as const;

const TRAVESSAO = /[–—]/;
const MIGRATION_DA_AGENDA = "supabase/migrations/20261020130000_ia_agenda.sql";
// Linguagem de recepcionista (CLAUDE.md 5 e especificacao da Tela 6).
const JARGAO = /\b(prompt|token|llm|skill|tenant|handoff|opt-in)\b/i;

const ID_A = "0b6a6f7e-6d2c-4c0e-9a51-1f1f8b6b1a01";
const ID_B = "0b6a6f7e-6d2c-4c0e-9a51-1f1f8b6b1a02";
const ID_C = "0b6a6f7e-6d2c-4c0e-9a51-1f1f8b6b1a03";

function item(
  id: string,
  pergunta: string,
  resposta: string,
  ativo = true,
): ItemDaBase {
  return { id, pergunta, resposta, ativo };
}

function config(parcial: Partial<ConfigDoAgente> = {}): ConfigDoAgente {
  return { ...configPadraoDoAgente(), ...parcial };
}

describe("limites", () => {
  it("sao os da especificacao", () => {
    expect(LIMITES_DO_AGENTE).toEqual({
      nome: 40,
      saudacao: 300,
      encerramento: 300,
      fraseDoAssistente: 300,
      instrucoes: 2000,
      pergunta: 200,
      resposta: 600,
      itensDaBase: 60,
    });
  });

  it("a resposta da base cabe no limite do filtro", () => {
    expect(LIMITES_DO_AGENTE.resposta).toBeLessThan(LIMITE_DO_RASCUNHO);
  });
});

describe("tom de voz", () => {
  it("tem os tres tons do banco com rotulo, exemplo e instrucao", () => {
    expect(TONS_DO_AGENTE).toEqual(["formal", "cordial", "proximo"]);
    expect(ROTULO_DO_TOM).toEqual({
      formal: "Formal",
      cordial: "Cordial",
      proximo: "Próximo",
    });
    for (const tom of TONS_DO_AGENTE) {
      expect(EXEMPLO_DO_TOM[tom].length).toBeGreaterThan(10);
      expect(INSTRUCAO_DO_TOM[tom].length).toBeGreaterThan(10);
    }
  });

  it.each(TONS_DO_AGENTE)(
    "o exemplo do tom %s passa limpo pelo filtro e e curto",
    (tom) => {
      const exemplo = EXEMPLO_DO_TOM[tom];
      expect(avaliarRegras(exemplo, CONTEXTO_VAZIO).achados).toEqual([]);
      expect(problemaNoTextoDoAgente(exemplo, "saudacao")).toBeNull();
      expect(exemplo.length).toBeLessThanOrEqual(120);
      expect(exemplo).not.toMatch(TRAVESSAO);
    },
  );

  it("os exemplos sao diferentes entre si", () => {
    expect(new Set(Object.values(EXEMPLO_DO_TOM)).size).toBe(3);
  });

  it("as frases que vao ao modelo nao tem travessao", () => {
    for (const texto of [
      ...Object.values(INSTRUCAO_DO_TOM),
      ...Object.values(INSTRUCAO_DO_EMOJI),
    ]) {
      expect(texto).not.toMatch(TRAVESSAO);
    }
  });
});

describe("habilidades", () => {
  it("e a lista fechada (E4: agendar e confirmar presenca; AG4: cancelar e remarcar; AG5: lista de espera)", () => {
    expect(HABILIDADES_DO_AGENTE.map((h) => h.chave)).toEqual([
      "responder_duvidas",
      "informar_preco_e_convenio",
      // [AG7 preparo] A orientacao de preparo aprovada pelo RT.
      "enviar_preparo",
      "agendar",
      "cancelar",
      "remarcar",
      "lista_de_espera",
      "confirmar_presenca",
      // [AG6b mídia] início
      "ler_audio",
      "ler_imagem_e_documento",
      // [AG6b mídia] fim
      "passar_para_equipe",
    ]);
    const porChave = Object.fromEntries(
      HABILIDADES_DO_AGENTE.map((h) => [h.chave, h]),
    );
    expect(porChave.responder_duvidas?.travada).toBe(true);
    // Onda 2 (item 5 e P5c): as frases fixas vem sempre, pela habilidade
    // travada. AG2: as consultas do Cadastro tambem (so leitura).
    expect(porChave.responder_duvidas?.ferramentas).toEqual([
      "fora_do_assunto",
      "sou_assistente_virtual",
      "consultar_unidades",
      "consultar_requisitos",
      "buscar_profissionais",
      "consultar_minhas_consultas",
    ]);
    expect(porChave.informar_preco_e_convenio?.travada).toBe(false);
    expect(porChave.informar_preco_e_convenio?.ferramentas).toEqual([
      "buscar_procedimento",
    ]);
    expect(porChave.agendar).toMatchObject({
      titulo: "Agendar consulta",
      travada: false,
      // Decisao do dono de 06/11/2026: nasce ligada, sem efeito ate a agenda.
      padrao: true,
      precisaDaAgenda: true,
      // AG3: o cadastro da pessoa (so sinais) e os dados para marcar.
      ferramentas: [
        "consultar_cadastro_do_contato",
        "buscar_horario",
        "reservar_horario",
        "registrar_dados_do_paciente",
        "agendar",
      ],
    });
    expect(porChave.confirmar_presenca).toMatchObject({
      titulo: "Confirmar presença",
      travada: false,
      padrao: false,
      precisaDaAgenda: false,
      ferramentas: ["confirmar_presenca"],
    });
    expect(porChave.passar_para_equipe?.travada).toBe(true);
    expect(porChave.passar_para_equipe?.ferramentas).toEqual([
      "anotar_para_a_equipe",
      "escalar_humano",
    ]);
    // [AG7 preparo] início
    // AG7 (D-79): desligada por padrao, sem dependencia, so a ferramenta do
    // envio; o texto da tela mora aqui.
    expect(porChave.enviar_preparo).toEqual({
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
    });
    expect(
      ferramentasDoAgente(
        { enviar_preparo: true },
        { antecedenciaHoras: null, horizonteDias: null },
        null,
      ),
    ).toContain("enviar_preparo");
    expect(
      ferramentasDoAgente(
        {},
        { antecedenciaHoras: null, horizonteDias: null },
        null,
      ),
    ).not.toContain("enviar_preparo");
    // [AG7 preparo] fim
    // AG4: cancelar e remarcar, com as dependencias (o prazo; remarcar
    // tambem "Agendar consulta").
    expect(porChave.cancelar).toMatchObject({
      titulo: "Cancelar consulta",
      descricao:
        "Cancela a consulta quando o paciente pede e confirma numa mensagem nova, até o prazo da clínica. Dentro do prazo, passa para a equipe.",
      travada: false,
      padrao: false,
      precisaDaAgenda: false,
      precisaDaHabilidade: null,
      precisaDoPrazo: "cancelar",
      dicaDaDependencia: "Preencha o prazo para cancelar em Regras e limites.",
      ferramentas: [
        "consultar_minhas_consultas",
        "pedir_cancelamento",
        "cancelar_consulta",
      ],
    });
    expect(porChave.remarcar).toMatchObject({
      titulo: "Remarcar consulta",
      descricao:
        "Pede a remarcação para um horário livre da Agenda, com o mesmo profissional. A nova fica pendente até a equipe aprovar, e a antiga continua valendo até lá.",
      travada: false,
      padrao: false,
      precisaDaAgenda: false,
      precisaDaHabilidade: "agendar",
      precisaDoPrazo: "remarcar",
      dicaDaDependencia:
        "Ligue Agendar consulta e preencha o prazo para remarcar em Regras e limites.",
      ferramentas: ["consultar_minhas_consultas", "buscar_horario_para_remarcar"],
    });
    // Toda ferramenta conhecida vem de uma habilidade (consultar_minhas_
    // consultas, de duas), e as de agenda sao as da porta.
    expect(
      [
        ...new Set(HABILIDADES_DO_AGENTE.flatMap((h) => [...h.ferramentas])),
      ].sort(),
    ).toEqual([...FERRAMENTAS_DO_AGENTE].sort());
    expect([...FERRAMENTAS_DE_AGENDA]).toEqual([
      "buscar_horario",
      "reservar_horario",
      "agendar",
      "confirmar_presenca",
      // AG3: pela porta da agenda do turno (gravam ou leem pelo servidor).
      "registrar_dados_do_paciente",
      "consultar_cadastro_do_contato",
      // AG4: remarcar e cancelar.
      "consultar_minhas_consultas",
      "pedir_cancelamento",
      "cancelar_consulta",
      "buscar_horario_para_remarcar",
      // AG5: a lista de espera.
      "pedir_lista_de_espera",
      "entrar_na_lista_de_espera",
    ]);
    expect(ehFerramentaDeAgenda("agendar")).toBe(true);
    expect(ehFerramentaDeAgenda("buscar_procedimento")).toBe(false);
    // AG2: as consultas do Cadastro nao sao de agenda (nao gravam, nao leem
    // a Agenda, nao mudam as rodadas).
    expect([...FERRAMENTAS_DO_CADASTRO]).toEqual([
      "consultar_unidades",
      "consultar_requisitos",
      "buscar_profissionais",
    ]);
    for (const nome of FERRAMENTAS_DO_CADASTRO) {
      expect(ehFerramentaDoCadastro(nome)).toBe(true);
      expect(ehFerramentaDeAgenda(nome)).toBe(false);
    }
    expect(ehFerramentaDoCadastro("buscar_procedimento")).toBe(false);
  });

  it("travada vale sempre, desconhecida e ignorada, ausente vale o padrao", () => {
    expect(
      habilidadesEfetivas({
        responder_duvidas: false,
        passar_para_equipe: false,
        informar_preco_e_convenio: false,
        agendar: true,
        remarcar: true,
        lista_de_espera: true,
      }),
    ).toEqual({
      responder_duvidas: true,
      informar_preco_e_convenio: false,
      // [AG7 preparo] A orientacao de preparo, desligada por padrao.
      enviar_preparo: false,
      agendar: true,
      // AG4: remarcar virou chave conhecida; AG5: lista_de_espera tambem.
      cancelar: false,
      remarcar: true,
      lista_de_espera: true,
      confirmar_presenca: false,
      // [AG6b mídia] As duas habilidades de midia, desligadas por padrao.
      ler_audio: true,
      ler_imagem_e_documento: true,
      passar_para_equipe: true,
    });
    expect(habilidadesEfetivas({})).toEqual({
      responder_duvidas: true,
      informar_preco_e_convenio: true,
      // [AG7 preparo] A orientacao de preparo, desligada por padrao.
      enviar_preparo: false,
      // Decisao do dono de 06/11/2026: Agendar nasce ligada.
      agendar: true,
      cancelar: false,
      remarcar: false,
      lista_de_espera: false,
      confirmar_presenca: false,
      // [AG6b mídia] As duas habilidades de midia, desligadas por padrao.
      ler_audio: true,
      ler_imagem_e_documento: true,
      passar_para_equipe: true,
    });
  });

  it("valor fora do formato nunca lanca", () => {
    for (const valor of [null, undefined, "x", 3, [], [true]]) {
      expect(habilidadesEfetivas(valor)).toEqual(habilidadesEfetivas({}));
    }
    expect(
      habilidadesEfetivas({ informar_preco_e_convenio: "nao" })
        .informar_preco_e_convenio,
    ).toBe(true);
  });

  it("as ferramentas seguem as habilidades; escalar_humano e as frases fixas sempre vem", () => {
    const semAgenda = agendaPadrao();
    expect(ferramentasDoAgente({}, semAgenda, prazosPadrao())).toEqual([
      "fora_do_assunto",
      "sou_assistente_virtual",
      "consultar_unidades",
      "consultar_requisitos",
      "buscar_profissionais",
      "consultar_minhas_consultas",
      "buscar_procedimento",
      "anotar_para_a_equipe",
      "escalar_humano",
    ]);
    expect(
      ferramentasDoAgente(
        { informar_preco_e_convenio: false },
        semAgenda,
        prazosPadrao(),
      ),
    ).toEqual([
      "fora_do_assunto",
      "sou_assistente_virtual",
      "consultar_unidades",
      "consultar_requisitos",
      "buscar_profissionais",
      "consultar_minhas_consultas",
      "anotar_para_a_equipe",
      "escalar_humano",
    ]);
    expect(
      ferramentasDoAgente({ responder_duvidas: false }, semAgenda, null),
    ).toContain("fora_do_assunto");
    expect(
      ferramentasDoAgente({ passar_para_equipe: false }, semAgenda, null),
    ).toContain("escalar_humano");
  });

  it("agendar so da as ferramentas com a antecedencia e o horizonte (falha fechada)", () => {
    const completa = { antecedenciaHoras: 2, horizonteDias: 30 };
    const ligadas = { agendar: true, confirmar_presenca: true };
    expect(ferramentasDoAgente(ligadas, completa, prazosPadrao())).toEqual([
      "fora_do_assunto",
      "sou_assistente_virtual",
      "consultar_unidades",
      "consultar_requisitos",
      "buscar_profissionais",
      "consultar_minhas_consultas",
      "buscar_procedimento",
      "consultar_cadastro_do_contato",
      "buscar_horario",
      "reservar_horario",
      "registrar_dados_do_paciente",
      "agendar",
      "confirmar_presenca",
      "anotar_para_a_equipe",
      "escalar_humano",
    ]);
    for (const agenda of [
      agendaPadrao(),
      { antecedenciaHoras: 2, horizonteDias: null },
      { antecedenciaHoras: null, horizonteDias: 30 },
      // Fora da faixa do CHECK: nao vale como preenchida.
      { antecedenciaHoras: 2, horizonteDias: 0 },
      { antecedenciaHoras: 721, horizonteDias: 30 },
      { antecedenciaHoras: 1.5, horizonteDias: 30 },
    ]) {
      expect(ferramentasDoAgente(ligadas, agenda, prazosPadrao())).toEqual([
        "fora_do_assunto",
        "sou_assistente_virtual",
        "consultar_unidades",
        "consultar_requisitos",
        "buscar_profissionais",
        "consultar_minhas_consultas",
        "buscar_procedimento",
        "confirmar_presenca",
        "anotar_para_a_equipe",
        "escalar_humano",
      ]);
    }
  });

  it("o schema descarta chave desconhecida, liga as travadas e recusa nao booleano", () => {
    expect(
      habilidadesSchema.parse({
        informar_preco_e_convenio: false,
        responder_duvidas: false,
        outra: "x",
      }),
    ).toEqual({
      responder_duvidas: true,
      informar_preco_e_convenio: false,
      // [AG7 preparo] A orientacao de preparo, desligada por padrao.
      enviar_preparo: false,
      // Decisao do dono de 06/11/2026: Agendar nasce ligada.
      agendar: true,
      cancelar: false,
      remarcar: false,
      lista_de_espera: false,
      confirmar_presenca: false,
      // [AG6b mídia] As duas habilidades de midia, desligadas por padrao.
      ler_audio: true,
      ler_imagem_e_documento: true,
      passar_para_equipe: true,
    });
    expect(
      habilidadesSchema.safeParse({ informar_preco_e_convenio: "sim" }).success,
    ).toBe(false);
    expect(habilidadesSchema.safeParse({ agendar: "sim" }).success).toBe(false);
  });

  it("ligar Agendar consulta sem a agenda completa e recusado, com a dica da tela", () => {
    const incompleta = { antecedenciaHoras: 4, horizonteDias: null };
    const recusado = habilidadesComAgendaSchema(incompleta).safeParse({
      agendar: true,
    });
    expect(recusado.success).toBe(false);
    expect(recusado.error?.issues[0]?.message).toBe(DICA_DA_AGENDA_INCOMPLETA);
    expect(recusado.error?.issues[0]?.path).toEqual(["agendar"]);
    // Desligar (ou nao mexer) passa; com a agenda completa, ligar passa.
    expect(
      habilidadesComAgendaSchema(incompleta).parse({ agendar: false }).agendar,
    ).toBe(false);
    expect(
      habilidadesComAgendaSchema(incompleta).parse({ confirmar_presenca: true })
        .confirmar_presenca,
    ).toBe(true);
    expect(
      habilidadesComAgendaSchema({
        antecedenciaHoras: 0,
        horizonteDias: 1,
      }).parse({ agendar: true }).agendar,
    ).toBe(true);
    expect(DICA_DA_AGENDA_INCOMPLETA).not.toMatch(TRAVESSAO);
  });

  // Decisao do dono de 06/11/2026: "e pra sempre estar ligado". O espelho no
  // banco: conferir_horario_da_ia e lista_de_espera_da_ia_ligada.
  describe("Agendar consulta ligada por padrao", () => {
    const completa = { antecedenciaHoras: 2, horizonteDias: 30 };
    const incompleta = { antecedenciaHoras: 2, horizonteDias: null };

    it("ausente vale ligada; so o booleano false desliga; o resto vale o padrao", () => {
      expect(habilidadesComAgenda({}, completa).agendar).toBe(true);
      expect(habilidadesComAgenda({ agendar: true }, completa).agendar).toBe(true);
      expect(habilidadesComAgenda({ agendar: false }, completa).agendar).toBe(false);
      for (const estranho of ["false", null, 0, {}]) {
        expect(habilidadesComAgenda({ agendar: estranho }, completa).agendar).toBe(true);
      }
    });

    it("sem a agenda (D13) nao vale, nem da as ferramentas", () => {
      for (const agenda of [
        incompleta,
        { antecedenciaHoras: null, horizonteDias: 30 },
        agendaPadrao(),
      ]) {
        expect(habilidadesComAgenda({}, agenda).agendar).toBe(false);
        expect(ferramentasDoAgente(habilidadesEfetivas({}), agenda, null)).not.toContain("agendar");
      }
      expect(ferramentasDoAgente(habilidadesEfetivas({}), completa, null)).toEqual(
        expect.arrayContaining(["buscar_horario", "reservar_horario", "agendar"]),
      );
    });

    it("remarcar, cancelar e lista de espera continuam desligadas sem a chave", () => {
      const valem = habilidadesComAgenda({}, completa, {
        cancelarHoras: 24,
        remarcarHoras: 24,
      });
      expect(valem).toMatchObject({
        cancelar: false,
        remarcar: false,
        lista_de_espera: false,
      });
    });

    it("a chave que nao veio nao e um pedido para ligar; true sem a agenda continua recusado", () => {
      expect(
        habilidadesComAgendaSchema(incompleta).safeParse({
          confirmar_presenca: true,
        }).success,
      ).toBe(true);
      expect(
        habilidadesComAgendaSchema(incompleta).safeParse({ agendar: true })
          .success,
      ).toBe(false);
    });

    it("com a agenda incompleta, o false da chave presa nao vira escolha gravada", () => {
      const entrada = {
        ...habilidadesEfetivas({}),
        agendar: false,
        confirmar_presenca: true,
      };
      const semAChave = habilidadesParaGravar({ encaixe: true }, entrada, incompleta);
      expect(semAChave).not.toHaveProperty("agendar");
      expect(semAChave).toMatchObject({ encaixe: true, confirmar_presenca: true });
      expect(habilidadesComAgenda(semAChave, completa).agendar).toBe(true);
      // Quem desligou continua desligado, e quem ligou, ligado.
      expect(
        habilidadesParaGravar({ agendar: false }, entrada, incompleta).agendar,
      ).toBe(false);
      expect(
        habilidadesParaGravar({ agendar: true }, entrada, incompleta).agendar,
      ).toBe(true);
      // Com a agenda completa, a chave e de verdade: desligar grava false.
      expect(habilidadesParaGravar({}, entrada, completa).agendar).toBe(false);
    });
  });

  it("o que vale de fato desliga agendar sem a agenda completa", () => {
    expect(
      habilidadesComAgenda({ agendar: true }, agendaPadrao()).agendar,
    ).toBe(false);
    expect(
      habilidadesComAgenda(
        { agendar: true },
        { antecedenciaHoras: 24, horizonteDias: 60 },
      ).agendar,
    ).toBe(true);
    // As outras nao dependem da agenda.
    expect(
      habilidadesComAgenda({ confirmar_presenca: true }, agendaPadrao())
        .confirmar_presenca,
    ).toBe(true);
  });
});

describe("agenda da IA (antecedencia e horizonte)", () => {
  it("as faixas sao as do contrato da E4", () => {
    expect(ANTECEDENCIA_DA_AGENDA).toEqual({ minimo: 0, maximo: 720 });
    expect(HORIZONTE_DA_AGENDA).toEqual({ minimo: 1, maximo: 365 });
  });

  // A migration e da frente de banco desta leva: enquanto ela nao existe no
  // disco, o cruzamento fica pulado (e aparece como pulado na saida).
  it.skipIf(!existsSync(MIGRATION_DA_AGENDA))(
    "as faixas espelham o CHECK da migration",
    () => {
      const sql = readFileSync(MIGRATION_DA_AGENDA, "utf-8");
      for (const [coluna, faixa] of [
        ["agenda_antecedencia_horas", ANTECEDENCIA_DA_AGENDA],
        ["agenda_horizonte_dias", HORIZONTE_DA_AGENDA],
      ] as const) {
        const checks = [
          ...sql.matchAll(/check\s*\(([^;]*?)\)\s*[,;)]/gi),
        ].filter((m) => (m[1] ?? "").includes(coluna));
        expect(checks.length, coluna).toBeGreaterThan(0);
        const numeros = checks.flatMap((m) =>
          [...(m[1] ?? "").matchAll(/\b\d+\b/g)].map((n) => Number(n[0])),
        );
        expect(numeros, coluna).toContain(faixa.minimo);
        expect(numeros, coluna).toContain(faixa.maximo);
      }
    },
  );

  it("o schema aceita inteiros nas faixas e nulo, e recusa o resto", () => {
    expect(
      agendaDoAgenteSchema.parse({ antecedenciaHoras: 0, horizonteDias: 1 }),
    ).toEqual({ antecedenciaHoras: 0, horizonteDias: 1 });
    expect(
      agendaDoAgenteSchema.parse({
        antecedenciaHoras: 720,
        horizonteDias: 365,
      }),
    ).toEqual({ antecedenciaHoras: 720, horizonteDias: 365 });
    expect(
      agendaDoAgenteSchema.parse({
        antecedenciaHoras: null,
        horizonteDias: null,
      }),
    ).toEqual(agendaPadrao());
    for (const entrada of [
      { antecedenciaHoras: -1, horizonteDias: 30 },
      { antecedenciaHoras: 721, horizonteDias: 30 },
      { antecedenciaHoras: 2.5, horizonteDias: 30 },
      { antecedenciaHoras: 2, horizonteDias: 0 },
      { antecedenciaHoras: 2, horizonteDias: 366 },
      { antecedenciaHoras: 2, horizonteDias: 7.5 },
      { antecedenciaHoras: "2", horizonteDias: 30 },
      { antecedenciaHoras: Number.NaN, horizonteDias: 30 },
      { antecedenciaHoras: 2 },
    ]) {
      const lido = agendaDoAgenteSchema.safeParse(entrada);
      expect(lido.success, JSON.stringify(entrada)).toBe(false);
      for (const problema of lido.error?.issues ?? []) {
        expect(problema.message).not.toMatch(TRAVESSAO);
        expect(problema.message).toMatch(/^Use um número inteiro de /);
      }
    }
  });

  it("le as colunas do banco com falha fechada e grava de volta", () => {
    expect(
      agendaDoBanco({
        agenda_antecedencia_horas: 12,
        agenda_horizonte_dias: 45,
      }),
    ).toEqual({ antecedenciaHoras: 12, horizonteDias: 45 });
    // Coluna fora do select, fora da faixa ou de outro tipo: nulo.
    expect(agendaDoBanco({})).toEqual(agendaPadrao());
    expect(
      agendaDoBanco({
        agenda_antecedencia_horas: "12",
        agenda_horizonte_dias: 400,
      }),
    ).toEqual(agendaPadrao());
    expect(
      agendaParaOBanco({ antecedenciaHoras: 3, horizonteDias: null }),
    ).toEqual({ agenda_antecedencia_horas: 3, agenda_horizonte_dias: null });
    expect(agendaCompleta(agendaPadrao())).toBe(false);
    expect(agendaCompleta({ antecedenciaHoras: 0, horizonteDias: 1 })).toBe(
      true,
    );
  });

  it("os rotulos da agenda sao os da aba Regras e limites", () => {
    expect(ROTULO_DA_AGENDA).toEqual({
      antecedenciaHoras: "Antecedência mínima para marcar",
      horizonteDias: "Até quantos dias à frente",
    });
  });
});

describe("horario de operacao", () => {
  const SEGUNDA_09H = Date.parse("2026-10-05T12:00:00Z"); // 09:00 em Fortaleza
  const SEGUNDA_08H = Date.parse("2026-10-05T11:00:00Z");
  const SEGUNDA_18H = Date.parse("2026-10-05T21:00:00Z");
  const SEGUNDA_17H59 = Date.parse("2026-10-05T20:59:00Z");
  const SABADO_10H = Date.parse("2026-10-10T13:00:00Z");

  function foraDoExpediente(): HorarioDeOperacao {
    return { ...horarioPadrao(), modo: "fora_expediente" };
  }

  it("24h sempre atende", () => {
    expect(
      agenteAtendeAgora(horarioPadrao(), SEGUNDA_09H, "America/Fortaleza"),
    ).toEqual({ atende: true, motivo: "sempre" });
  });

  it("fallback conta como atende (a espera e do E3)", () => {
    expect(
      agenteAtendeAgora(
        { ...horarioPadrao(), modo: "fallback" },
        SEGUNDA_09H,
        "America/Fortaleza",
      ),
    ).toEqual({ atende: true, motivo: "espera_a_equipe" });
  });

  it("fora do expediente: no expediente quem responde e a equipe", () => {
    const horario = foraDoExpediente();
    expect(
      agenteAtendeAgora(horario, SEGUNDA_09H, "America/Fortaleza"),
    ).toEqual({
      atende: false,
      motivo: "no_expediente",
    });
    expect(agenteAtendeAgora(horario, SABADO_10H, "America/Fortaleza")).toEqual(
      {
        atende: true,
        motivo: "fora_do_expediente",
      },
    );
  });

  it("o inicio entra e o fim nao entra no expediente", () => {
    const horario = foraDoExpediente();
    const fuso = "America/Fortaleza";
    expect(agenteAtendeAgora(horario, SEGUNDA_08H, fuso).atende).toBe(false);
    expect(agenteAtendeAgora(horario, SEGUNDA_17H59, fuso).atende).toBe(false);
    expect(agenteAtendeAgora(horario, SEGUNDA_18H, fuso).atende).toBe(true);
  });

  it("o dia e a hora sao os do fuso da clinica, nao os de UTC", () => {
    // 01:00 de terca em UTC = 22:00 de segunda em Fortaleza.
    const instante = Date.parse("2026-10-06T01:00:00Z");
    const fechado = {
      aberto: false,
      inicio: "08:00",
      fim: "18:00",
    };
    const horario: HorarioDeOperacao = {
      modo: "fora_expediente",
      minutosSemResposta: 5,
      expediente: {
        dom: fechado,
        seg: { aberto: true, inicio: "20:00", fim: "23:00" },
        ter: { aberto: true, inicio: "00:00", fim: "02:00" },
        qua: fechado,
        qui: fechado,
        sex: fechado,
        sab: fechado,
      },
    };
    expect(agenteAtendeAgora(horario, instante, "America/Fortaleza")).toEqual({
      atende: false,
      motivo: "no_expediente",
    });
    // Em UTC seria terca 01:00, tambem no expediente; em Manaus (UTC-4)
    // e segunda 21:00. Fuso que muda o dia muda a resposta:
    expect(agenteAtendeAgora(horario, instante, "Asia/Tokyo")).toEqual({
      atende: true,
      motivo: "fora_do_expediente",
    });
  });

  it("fuso invalido cai no padrao da clinica (Fortaleza)", () => {
    const horario = foraDoExpediente();
    expect(agenteAtendeAgora(horario, SEGUNDA_09H, "Nao/Existe")).toEqual({
      atende: false,
      motivo: "no_expediente",
    });
  });

  it("instante invalido falha fechado no modo fora do expediente", () => {
    expect(
      agenteAtendeAgora(foraDoExpediente(), Number.NaN, "America/Fortaleza"),
    ).toEqual({ atende: false, motivo: "no_expediente" });
  });

  it("o schema aceita a grade padrao e recusa fim antes do inicio", () => {
    const valido = horarioSchema.safeParse({
      modo: "fora_expediente",
      minutosSemResposta: 10,
      expediente: expedientePadrao(),
    });
    expect(valido.success).toBe(true);

    const expediente = expedientePadrao();
    expediente.seg = { aberto: true, inicio: "18:00", fim: "08:00" };
    const invalido = horarioSchema.safeParse({
      modo: "fora_expediente",
      minutosSemResposta: 10,
      expediente,
    });
    expect(invalido.success).toBe(false);
    if (!invalido.success) {
      expect(invalido.error.issues[0]?.path).toEqual([
        "expediente",
        "seg",
        "fim",
      ]);
      expect(invalido.error.issues[0]?.message).toContain("Segunda-feira");
    }

    // Dia fechado nao confere a ordem das horas.
    const fechado = expedientePadrao();
    fechado.dom = { aberto: false, inicio: "18:00", fim: "08:00" };
    expect(
      horarioSchema.safeParse({
        modo: "24h",
        minutosSemResposta: 5,
        expediente: fechado,
      }).success,
    ).toBe(true);
  });

  it("o schema recusa hora fora do formato e minutos fora da faixa", () => {
    const expediente = expedientePadrao();
    expediente.ter = { aberto: true, inicio: "8:00", fim: "18:00" };
    expect(
      horarioSchema.safeParse({
        modo: "24h",
        minutosSemResposta: 5,
        expediente,
      }).success,
    ).toBe(false);
    for (const minutos of [0, -1, 121, 2.5]) {
      expect(
        horarioSchema.safeParse({
          modo: "fallback",
          minutosSemResposta: minutos,
          expediente: expedientePadrao(),
        }).success,
      ).toBe(false);
    }
    expect(
      horarioSchema.safeParse({
        modo: "noite",
        minutosSemResposta: 5,
        expediente: expedientePadrao(),
      }).success,
    ).toBe(false);
  });

  it("vai e volta do banco sem perder nada", () => {
    const horario: HorarioDeOperacao = {
      modo: "fallback",
      minutosSemResposta: 12,
      expediente: {
        ...expedientePadrao(),
        sab: { aberto: true, inicio: "08:00", fim: "12:00" },
      },
    };
    expect(horarioDoBanco(horarioParaOBanco(horario))).toEqual(horario);
  });

  it("le do banco o que estiver fora do formato como padrao", () => {
    const lido = horarioDoBanco({
      operating_mode: "outro",
      fallback_minutes: null,
      operating_hours: {
        seg: { aberto: true, inicio: "10:00", fim: "09:00" },
        ter: { aberto: true, inicio: "07:30", fim: "12:00" },
        qua: "x",
      },
    });
    const padrao = horarioPadrao();
    expect(lido.modo).toBe("24h");
    expect(lido.minutosSemResposta).toBe(5);
    expect(lido.expediente.seg).toEqual(padrao.expediente.seg);
    expect(lido.expediente.ter).toEqual({
      aberto: true,
      inicio: "07:30",
      fim: "12:00",
    });
    expect(lido.expediente.qua).toEqual(padrao.expediente.qua);
    expect(
      horarioDoBanco({
        operating_mode: "24h",
        fallback_minutes: 5,
        operating_hours: null,
      }),
    ).toEqual(padrao);
  });

  it("dia fechado nao valida as horas, nao perde as que estao no formato e volta fechado do banco (achado 14)", () => {
    // O cenario do achado: inicio 18:00 e fim 08:00 na segunda, e a segunda
    // fechada. Antes, voltava do banco ABERTA das 08:00 as 18:00 e o
    // assistente deixava de responder num dia em que a clinica fecha.
    const expediente = expedientePadrao();
    expediente.seg = { aberto: false, inicio: "18:00", fim: "08:00" };
    // Horas apagadas num dia fechado (o campo some da tela) nao travam o
    // Salvar: viram a hora padrao.
    expediente.ter = { aberto: false, inicio: "", fim: "9" };
    const lido = horarioSchema.safeParse({
      modo: "fora_expediente",
      minutosSemResposta: 5,
      expediente,
    });
    expect(lido.success).toBe(true);
    if (!lido.success) {
      return;
    }
    expect(lido.data.expediente.seg).toEqual({
      aberto: false,
      inicio: "18:00",
      fim: "08:00",
    });
    expect(lido.data.expediente.ter).toEqual({
      aberto: false,
      inicio: "08:00",
      fim: "18:00",
    });
    const devolta = horarioDoBanco(horarioParaOBanco(lido.data));
    expect(devolta).toEqual(lido.data);
    // Segunda, 10h em Fortaleza (13h UTC): fora do expediente, atende.
    expect(
      agenteAtendeAgora(
        devolta,
        Date.UTC(2026, 9, 5, 13, 0),
        "America/Fortaleza",
      ),
    ).toEqual({ atende: true, motivo: "fora_do_expediente" });

    // Dia ABERTO continua exigindo as duas horas, com a mensagem no campo.
    const aberto = expedientePadrao();
    aberto.qua = { aberto: true, inicio: "", fim: "18:00" };
    const invalido = horarioSchema.safeParse({
      modo: "fora_expediente",
      minutosSemResposta: 5,
      expediente: aberto,
    });
    expect(invalido.success).toBe(false);
    if (!invalido.success) {
      expect(invalido.error.issues[0]?.path).toEqual([
        "expediente",
        "qua",
        "inicio",
      ]);
      expect(invalido.error.issues[0]?.message).toBe(
        "Use a hora no formato 08:00.",
      );
    }
  });

  it("do banco, preserva aberto: aberto com hora estragada continua aberto, nas horas padrao", () => {
    const lido = horarioDoBanco({
      operating_mode: "fora_expediente",
      fallback_minutes: 5,
      operating_hours: {
        dom: { aberto: true, inicio: "x", fim: "18:00" },
        seg: { aberto: false, inicio: "x", fim: "07:00" },
        ter: { inicio: "08:00", fim: "18:00" },
      },
    });
    expect(lido.expediente.dom).toEqual({
      aberto: true,
      inicio: "08:00",
      fim: "18:00",
    });
    expect(lido.expediente.seg).toEqual({
      aberto: false,
      inicio: "08:00",
      fim: "07:00",
    });
    // Sem dizer se abre: o padrao do dia.
    expect(lido.expediente.ter).toEqual(horarioPadrao().expediente.ter);
  });

  it("descreve cada modo com o tempo de espera no plural certo", () => {
    expect(descricaoDoModo("fallback", 1)).toContain("1 minuto.");
    expect(descricaoDoModo("fallback", 7)).toContain("7 minutos.");
    for (const modo of MODOS_DE_OPERACAO) {
      expect(ROTULO_DO_MODO[modo].length).toBeGreaterThan(0);
      expect(descricaoDoModo(modo, 5)).not.toMatch(TRAVESSAO);
    }
  });

  it("os dias seguem Date.getDay (0 = domingo)", () => {
    expect(DIAS_DA_SEMANA[0]).toBe("dom");
    expect(DIAS_DA_SEMANA[6]).toBe("sab");
    expect(ROTULO_DO_DIA.seg).toBe("Segunda-feira");
  });
});

describe("escalonamento e conformidade", () => {
  it("os motivos espelham o CHECK de escalation_reason da migration mais nova que o define", () => {
    // O CHECK foi redefinido no E3 (falha_tecnica, teto_de_respostas,
    // nao_individual e pedido_de_agenda), na onda 2 (fora_do_assunto,
    // migration 20261022110000) e na AG3 (consulta_para_outra_pessoa,
    // ja_tem_consulta e faltam_dados, migration 20261027120000): vale o da
    // migration mais nova.
    const pasta = "supabase/migrations";
    const arquivos = readdirSync(pasta)
      .filter((arquivo) => arquivo.endsWith(".sql"))
      .sort()
      .reverse();
    let bloco: string | null = null;
    let arquivoDoCheck: string | null = null;
    for (const arquivo of arquivos) {
      const sql = readFileSync(`${pasta}/${arquivo}`, "utf-8");
      const achado = [
        ...sql.matchAll(
          /escalation_reason is null or escalation_reason in \(([\s\S]*?)\)\)/g,
        ),
      ].at(-1);
      if (achado) {
        bloco = achado[1] ?? "";
        arquivoDoCheck = arquivo;
        break;
      }
    }
    expect(bloco).not.toBeNull();
    expect((arquivoDoCheck ?? "") >= "20261027120000").toBe(true);
    const doBanco = [...(bloco ?? "").matchAll(/'([a-z_]+)'/g)].map(
      (m) => m[1],
    );
    expect([...MOTIVOS_DE_ESCALONAMENTO].sort()).toEqual(doBanco.sort());
    // AG4 (migration 20261028100000): fora_do_prazo.
    expect((arquivoDoCheck ?? "") >= "20261028100000").toBe(true);
    // [AG6 urgência] início
    // AG6a (migration 20261029120000): urgencia (23).
    expect((arquivoDoCheck ?? "") >= "20261029120000").toBe(true);
    // [AG6 urgência] fim
    // [AG6b mídia] início
    // AG6b (migration 20261030100000): os tres motivos da midia (26).
    expect((arquivoDoCheck ?? "") >= "20261030100000").toBe(true);
    expect(MOTIVOS_DE_ESCALONAMENTO).toHaveLength(26);
    // [AG6b mídia] fim
  });

  it("AG4: fora_do_prazo tem o rótulo do banco e o texto do evento", () => {
    expect(ROTULO_DO_MOTIVO_DE_ESCALONAMENTO.fora_do_prazo).toBe(
      "o pedido de cancelar ou remarcar ficou dentro do prazo da clínica",
    );
    expect(TEXTO_DO_EVENTO_DA_IA.fora_do_prazo).toBe(
      "A IA passou a conversa para a equipe: o pedido de cancelar ou remarcar ficou dentro do prazo da clínica.",
    );
  });

  it("AG3: os três motivos novos têm o rótulo do banco", () => {
    expect(ROTULO_DO_MOTIVO_DE_ESCALONAMENTO.consulta_para_outra_pessoa).toBe(
      "a consulta é para outra pessoa",
    );
    expect(ROTULO_DO_MOTIVO_DE_ESCALONAMENTO.ja_tem_consulta).toBe(
      "o paciente já tem consulta marcada deste procedimento",
    );
    expect(ROTULO_DO_MOTIVO_DE_ESCALONAMENTO.faltam_dados).toBe(
      "faltaram dados do paciente para marcar",
    );
  });

  it("os 6 gatilhos obrigatorios sao motivos validos", () => {
    expect(GATILHOS_OBRIGATORIOS.map((g) => g.chave)).toEqual([
      "sintoma",
      "pedido_humano",
      "insatisfacao",
      "falhas_seguidas",
      "valor_fora_da_tabela",
      "menor_de_idade",
      // [AG6 urgência] início
      // AG6a (desenho, secao 6): o setimo, a urgencia.
      "urgencia",
      // [AG6 urgência] fim
    ]);
    for (const gatilho of GATILHOS_OBRIGATORIOS) {
      expect(MOTIVOS_DE_ESCALONAMENTO).toContain(gatilho.chave);
    }
  });

  it("a caixa de conformidade tem o texto do brief e as 8 travas", () => {
    expect(TEXTO_DA_CONFORMIDADE.texto).toBe(
      "Estas travas são obrigatórias e não podem ser desligadas: o agente não faz triagem de sintoma, não indica tratamento ou medicamento, não promete resultado, e não faz oferta casada. Base: Resoluções CFM 2.314/2022 e 2.336/2023.",
    );
    expect(TEXTO_DA_CONFORMIDADE.travas.map((t) => t.categoria)).toEqual([
      ...CATEGORIAS_CLINICAS,
    ]);
    expect(Object.keys(ROTULO_DA_TRAVA).sort()).toEqual(
      [...CATEGORIAS_CLINICAS].sort(),
    );
  });
});

describe("schemas da persona, da base e das instrucoes", () => {
  it("persona: apara, vazio vira nulo e confere o nome", () => {
    const lida = personaSchema.parse({
      nome: "  Ana Clara ",
      tom: "proximo",
      usarEmoji: true,
      saudacao: "   ",
      encerramento: " Até logo! ",
      fraseDoAssistente: "  ",
    });
    // A frase em branco fica vazia (sem aviso, 01/12/2026), nao nula (a padrao).
    expect(lida).toEqual({
      nome: "Ana Clara",
      tom: "proximo",
      usarEmoji: true,
      saudacao: null,
      encerramento: "Até logo!",
      fraseDoAssistente: "",
    });
    expect(personaParaOBanco(lida)).toEqual({
      agent_name: "Ana Clara",
      tone: "proximo",
      use_emoji: true,
      greeting: null,
      closing: "Até logo!",
      frase_do_assistente: "",
    });
  });

  it("persona: nomes validos e invalidos", () => {
    const base = {
      tom: "cordial",
      usarEmoji: false,
      saudacao: null,
      encerramento: null,
      fraseDoAssistente: null,
    };
    for (const nome of ["Ana", "Maria-Luísa", "D'Ávila", "Ana Clara"]) {
      expect(personaSchema.safeParse({ ...base, nome }).success, nome).toBe(
        true,
      );
    }
    for (const nome of [
      "",
      "Ana 2",
      "Dra. Ana",
      "<b>Ana</b>",
      "a".repeat(41),
      "Ana--Bia",
    ]) {
      expect(personaSchema.safeParse({ ...base, nome }).success, nome).toBe(
        false,
      );
    }
  });

  it("persona: limites da saudacao, da frase e do encerramento e tom fechado", () => {
    const base = {
      nome: "Ana",
      tom: "cordial",
      usarEmoji: false,
      saudacao: null,
      encerramento: null,
      fraseDoAssistente: null,
    };
    expect(
      personaSchema.safeParse({ ...base, saudacao: "a".repeat(300) }).success,
    ).toBe(true);
    expect(
      personaSchema.safeParse({ ...base, saudacao: "a".repeat(301) }).success,
    ).toBe(false);
    expect(
      personaSchema.safeParse({ ...base, encerramento: "a".repeat(301) })
        .success,
    ).toBe(false);
    expect(
      personaSchema.safeParse({ ...base, fraseDoAssistente: "a".repeat(300) })
        .success,
    ).toBe(true);
    const longa = personaSchema.safeParse({
      ...base,
      fraseDoAssistente: "a".repeat(301),
    });
    expect(longa.success).toBe(false);
    expect(longa.error?.issues[0]?.message).toBe(
      "A frase de assistente virtual vai até 300 caracteres.",
    );
    // A chave e obrigatoria: o cliente que nao a manda nao apaga a frase.
    const { fraseDoAssistente: _sem, ...semAFrase } = base;
    void _sem;
    expect(personaSchema.safeParse(semAFrase).success).toBe(false);
    expect(personaSchema.safeParse({ ...base, tom: "seco" }).success).toBe(
      false,
    );
  });

  it("item da base: limites, apara e id", () => {
    expect(
      itemDaBaseSchema.parse({
        id: null,
        pergunta: " Tem estacionamento? ",
        resposta: " Sim, no prédio. ",
        ativo: true,
      }),
    ).toEqual({
      id: null,
      pergunta: "Tem estacionamento?",
      resposta: "Sim, no prédio.",
      ativo: true,
    });
    const valido = {
      id: ID_A,
      pergunta: "a".repeat(200),
      resposta: "b".repeat(600),
      ativo: false,
    };
    expect(itemDaBaseSchema.safeParse(valido).success).toBe(true);
    for (const errado of [
      { ...valido, pergunta: "a".repeat(201) },
      { ...valido, resposta: "b".repeat(601) },
      { ...valido, pergunta: "  " },
      { ...valido, resposta: "" },
      { ...valido, id: "123" },
    ]) {
      expect(itemDaBaseSchema.safeParse(errado).success).toBe(false);
    }
  });

  it("instrucoes: ate 2.000 caracteres, vazio vira nulo", () => {
    expect(instrucoesSchema.parse({ instrucoes: "  " })).toEqual({
      instrucoes: null,
    });
    expect(instrucoesSchema.parse({ instrucoes: null })).toEqual({
      instrucoes: null,
    });
    expect(
      instrucoesSchema.safeParse({ instrucoes: "a".repeat(2000) }).success,
    ).toBe(true);
    expect(
      instrucoesSchema.safeParse({ instrucoes: "a".repeat(2001) }).success,
    ).toBe(false);
  });
});

describe("problemaNoTextoDoAgente", () => {
  it.each([
    [
      "Olá! Seja bem-vindo(a) à Clínica Sorriso. Como posso ajudar?",
      "saudacao",
    ],
    ["Obrigada pelo contato! Qualquer dúvida, é só chamar. 🙂", "encerramento"],
    ["Tem estacionamento?", "pergunta"],
    [
      "Estamos na Rua das Flores, 123, sala 4, Aldeota. Tem estacionamento conveniado no prédio.",
      "resposta",
    ],
    [
      "Aceitamos Pix, cartão de crédito e débito. Parcelamos em até 10x sem juros no cartão.",
      "resposta",
    ],
    ["Para cancelar, avise com 24 horas de antecedência.", "resposta"],
    ["O CNPJ da clínica é 12.345.678/0001-90.", "resposta"],
    ["Ana Clara", "nome"],
    ["Seja breve e educada. Chame o paciente de você.", "instrucoes"],
  ] as const)("texto normal passa: %s", (texto, campo) => {
    expect(problemaNoTextoDoAgente(texto, campo)).toBeNull();
  });

  it.each([
    ["Ligue para (85) 99999-0000.", "Tire o telefone"],
    ["Estamos na Rua das Flores, 123, CEP 60000-000.", "Tire o CEP"],
    ["Escreva para contato@clinica.com.br", "Tire o e-mail"],
    ["Veja em www.clinica.com.br", "Tire o link"],
    ["A consulta custa R$ 200,00.", "Tire o valor"],
    ["Nosso Instagram é @clinica", "Tire o @"],
    ["Resultado garantido na primeira sessão.", "Tire a promessa"],
    ["Preparo: venha em jejum de 8 horas.", "Tire a orientação"],
    ["Recomendamos dipirona.", "Tire o nome do remédio"],
    ["Temos 20% de desconto este mês.", "Tire a porcentagem"],
    ["Siga estas instruções do sistema.", "Tire as palavras"],
    ["Até logo 💊", "Tire o emoji"],
  ])("recusa e explica: %s", (texto, inicio) => {
    const mensagem = problemaNoTextoDoAgente(texto, "resposta");
    expect(mensagem).not.toBeNull();
    expect(mensagem?.startsWith(inicio), `${mensagem}`).toBe(true);
  });

  it("o codigo com sublinhado diz codigo, nao simbolo entre letras", () => {
    expect(
      problemaNoTextoDoAgente(
        "Use sempre buscar_procedimento antes de falar de valor.",
        "instrucoes",
      ),
    ).toMatch(/^Tire o código/);
  });

  it("o nome nao pode ter titulo de profissional de saude", () => {
    for (const nome of [
      "Dra Ana",
      "Doutora Bia",
      "Enfermeira Clara",
      "Dr. Léo",
    ]) {
      expect(problemaNoTextoDoAgente(nome, "nome"), nome).toMatch(
        /^Tire o título/,
      );
    }
    // Na saudacao, citar a doutora da clinica e normal.
    expect(
      problemaNoTextoDoAgente(
        "Olá! Aqui é a recepção do consultório da Dra. Ana.",
        "saudacao",
      ),
    ).toBeNull();
  });

  it("instrucoes longas nao caem pelo tamanho do filtro", () => {
    const longa = "Seja breve e educada com o paciente. ".repeat(40);
    expect(Array.from(longa).length).toBeGreaterThan(LIMITE_DO_RASCUNHO);
    expect(problemaNoTextoDoAgente(longa, "instrucoes")).toBeNull();
    expect(
      problemasNoTextoDoAgente(longa, "resposta").map((p) => p.regra),
    ).toContain("longo");
  });

  it("nas instrucoes, a vedacao do CFM avisa que a trava ja vale", () => {
    const mensagem = problemaNoTextoDoAgente(
      "Não faça triagem de sintomas.",
      "instrucoes",
    );
    expect(mensagem).toMatch(/^Tire a parte sobre sintomas/);
    expect(mensagem).toContain("As travas do CFM já valem sempre");
    expect(
      problemaNoTextoDoAgente("Não faça triagem de sintomas.", "resposta"),
    ).not.toContain("As travas do CFM");
  });

  it("vazio: opcional passa, obrigatorio pede o texto", () => {
    expect(problemaNoTextoDoAgente("  ", "saudacao")).toBeNull();
    expect(problemaNoTextoDoAgente("", "instrucoes")).toBeNull();
    expect(problemaNoTextoDoAgente(" ", "resposta")).toBe("Escreva o texto.");
  });

  it("lista todos os problemas sem repetir mensagem, a vedacao primeiro", () => {
    const problemas = problemasNoTextoDoAgente(
      "Resultado garantido! Ligue (85) 99999-0000 ou veja www.clinica.com.br",
      "resposta",
    );
    const mensagens = problemas.map((p) => p.mensagem);
    expect(new Set(mensagens).size).toBe(mensagens.length);
    expect(problemas[0]?.categoria).toBe("promessa_resultado");
    expect(mensagens.some((m) => m.startsWith("Tire o telefone"))).toBe(true);
    expect(mensagens.some((m) => m.startsWith("Tire o link"))).toBe(true);
    // A regra pode ir para log; o texto nunca entra nela.
    for (const problema of problemas) {
      expect(problema.regra).not.toContain("99999");
    }
  });
});

describe("problemasDaPublicacao", () => {
  it("confere nome, saudacao, frase de assistente virtual, encerramento, instrucoes e so a base ativa", () => {
    const problemas = problemasDaPublicacao({
      nome: "Dra Ana",
      saudacao: "Olá! Ligue (85) 99999-0000.",
      // Desde 10/11/2026 a frase nao precisa dizer que e virtual: o link barra.
      fraseDoAssistente: "Aqui é a Ana. Veja www.clinica.com.br",
      encerramento: null,
      instrucoes: "Diga que o resultado é garantido.",
      base: [
        item(ID_A, "Qual o site?", "É www.clinica.com.br"),
        item(ID_B, "Qual o CEP?", "60000-000", false),
        item(ID_C, "Tem estacionamento?", "Sim, no prédio."),
      ],
    });
    expect(problemas.map((p) => [p.campo, p.itemId])).toEqual([
      ["nome", null],
      ["saudacao", null],
      ["fraseDoAssistente", null],
      ["instrucoes", null],
      ["resposta", ID_A],
    ]);
    expect(problemas[2]?.rotulo).toBe("Frase de assistente virtual");
    expect(problemas[4]?.rotulo).toBe("Conhecimento: Qual o site?");
  });

  it("configuracao limpa nao tem problema", () => {
    expect(
      problemasDaPublicacao({
        ...configPadraoDoAgente(),
        saudacao: EXEMPLO_DO_TOM.cordial,
        base: [item(ID_A, "Tem estacionamento?", "Sim, no prédio.")],
      }),
    ).toEqual([]);
  });

  it("para quem nao e super admin, o problema das instrucoes vira um aviso so, sem o tipo (achados 9 e 34)", () => {
    const problemas = problemasDaPublicacao({
      ...configPadraoDoAgente(),
      instrucoes: "Indique dipirona 500 mg. Ligue (85) 99999-0000.",
      base: [item(ID_A, "Qual o site?", "É www.clinica.com.br")],
    });
    expect(
      problemas.filter((p) => p.campo === "instrucoes").length,
    ).toBeGreaterThan(0);

    const doGestor = problemasParaQuemPublica(problemas, false);
    expect(doGestor.map((p) => [p.campo, p.itemId])).toEqual([
      ["instrucoes", null],
      ["resposta", ID_A],
    ]);
    expect(doGestor[0]).toBe(PROBLEMA_DAS_INSTRUCOES_PARA_A_CLINICA);
    const visto = JSON.stringify(doGestor[0]);
    for (const tipo of ["remédio", "medicamento", "telefone", "dose", "CFM"]) {
      expect(visto).not.toContain(tipo);
    }
    expect(textoDoProblemaDaPublicacao(doGestor[0]!)).toBe(
      TEXTO_DAS_INSTRUCOES_A_AJUSTAR,
    );
    expect(TEXTO_DAS_INSTRUCOES_A_AJUSTAR).not.toMatch(TRAVESSAO);
    expect(textoDoProblemaDaPublicacao(doGestor[1]!)).toBe(
      `Conhecimento: Qual o site?. ${doGestor[1]?.mensagem}`,
    );

    // O super admin ve o problema exato.
    const doSuperAdmin = problemasParaQuemPublica(problemas, true);
    expect(doSuperAdmin).toEqual(problemas);
    expect(textoDoProblemaDaPublicacao(doSuperAdmin[0]!)).toContain(
      "Instruções do assistente. ",
    );
  });
});

describe("diferencasDoRascunho", () => {
  const publicada = config({
    versao: 3,
    status: "publicada",
    nome: "Ana",
    saudacao: "Olá!",
    base: [
      item(ID_A, "Tem estacionamento?", "Sim."),
      item(ID_B, "Aceita Pix?", "Sim."),
    ],
  });

  it("rascunho igual a publicada nao tem mudanca", () => {
    const rascunho = config({
      ...publicada,
      versao: 4,
      status: "rascunho",
      saudacao: " Olá! ",
      base: [
        item(ID_A, "Tem estacionamento?", "Sim."),
        item(ID_B, "Aceita Pix?", "Sim."),
        item(ID_C, "Rascunho antigo", "Desativado.", false),
      ],
    });
    expect(diferencasDoRascunho(rascunho, publicada)).toEqual([]);
  });

  it("conta cada campo, habilidade, dia e item da base", () => {
    const expediente = expedientePadrao();
    expediente.sab = { aberto: true, inicio: "08:00", fim: "12:00" };
    const rascunho = config({
      versao: 4,
      nome: "Bia",
      tom: "formal",
      usarEmoji: true,
      saudacao: null,
      encerramento: "Até logo!",
      habilidades: { informar_preco_e_convenio: false },
      horario: {
        modo: "fora_expediente",
        minutosSemResposta: 5,
        expediente,
      },
      base: [
        item(ID_A, "Tem estacionamento?", "Sim, no subsolo."),
        item(ID_B, "Aceita Pix?", "Sim.", false),
        item(ID_C, "Atende sábado?", "Sim, de manhã."),
      ],
    });
    expect(diferencasDoRascunho(rascunho, publicada)).toEqual([
      { campo: "nome", rotulo: "Nome do assistente" },
      { campo: "tom", rotulo: "Tom de voz: Formal" },
      { campo: "usarEmoji", rotulo: "Emoji ligado" },
      { campo: "saudacao", rotulo: "Saudação" },
      { campo: "encerramento", rotulo: "Encerramento" },
      {
        campo: "habilidades",
        rotulo: "Informar preço e convênio: desligada",
      },
      {
        campo: "horario",
        rotulo: "Horário de operação: Só fora do expediente",
      },
      { campo: "horario", rotulo: "Expediente: Sábado" },
      { campo: "base", rotulo: "Pergunta alterada: Tem estacionamento?" },
      { campo: "base", rotulo: "Pergunta desativada: Aceita Pix?" },
      { campo: "base", rotulo: "Pergunta incluída: Atende sábado?" },
    ]);
  });

  it("item excluido da base conta", () => {
    const rascunho = config({
      ...publicada,
      status: "rascunho",
      base: [item(ID_A, "Tem estacionamento?", "Sim.")],
    });
    expect(diferencasDoRascunho(rascunho, publicada)).toEqual([
      { campo: "base", rotulo: "Pergunta excluída: Aceita Pix?" },
    ]);
  });

  it("conta cada campo da agenda e a habilidade como vale de fato", () => {
    const rascunho = config({
      ...publicada,
      status: "rascunho",
      habilidades: { agendar: true, confirmar_presenca: true },
      agenda: { antecedenciaHoras: 1, horizonteDias: 30 },
    });
    expect(diferencasDoRascunho(rascunho, publicada)).toEqual([
      { campo: "habilidades", rotulo: "Agendar consulta: ligada" },
      { campo: "habilidades", rotulo: "Confirmar presença: ligada" },
      { campo: "agenda", rotulo: "Antecedência mínima para marcar: 1 hora" },
      { campo: "agenda", rotulo: "Até quantos dias à frente: 30 dias" },
    ]);
    // Agendar ligada no jsonb sem a agenda completa nao conta como ligada.
    const semHorizonte = config({
      ...publicada,
      status: "rascunho",
      habilidades: { agendar: true },
      agenda: { antecedenciaHoras: 0, horizonteDias: null },
    });
    expect(diferencasDoRascunho(semHorizonte, publicada)).toEqual([
      { campo: "agenda", rotulo: "Antecedência mínima para marcar: 0 horas" },
    ]);
    // Apagar um campo da publicada desliga a habilidade.
    const publicadaComAgenda = config({
      ...publicada,
      habilidades: { agendar: true },
      agenda: { antecedenciaHoras: 2, horizonteDias: 1 },
    });
    expect(
      diferencasDoRascunho(
        {
          ...publicadaComAgenda,
          status: "rascunho",
          agenda: { antecedenciaHoras: 2, horizonteDias: null },
        },
        publicadaComAgenda,
      ),
    ).toEqual([
      { campo: "habilidades", rotulo: "Agendar consulta: desligada" },
      { campo: "agenda", rotulo: "Até quantos dias à frente: não preenchido" },
    ]);
    expect(
      diferencasDoRascunho(
        {
          ...publicadaComAgenda,
          status: "rascunho",
          agenda: { antecedenciaHoras: null, horizonteDias: 1 },
        },
        publicadaComAgenda,
      ).map((m) => m.rotulo),
    ).toEqual([
      "Agendar consulta: desligada",
      "Antecedência mínima para marcar: não preenchida",
    ]);
  });

  it("instrucoes contam so quando foram lidas e mudaram", () => {
    const rascunho = config({ ...publicada, status: "rascunho" });
    expect(
      diferencasDoRascunho(
        { ...rascunho, instrucoes: "Seja breve." },
        { ...publicada, instrucoes: "Seja breve." },
      ),
    ).toEqual([]);
    expect(
      diferencasDoRascunho(
        { ...rascunho, instrucoes: "Seja breve e gentil." },
        { ...publicada, instrucoes: "Seja breve." },
      ),
    ).toEqual([
      { campo: "instrucoes", rotulo: "Instruções da equipe Conduzza" },
    ]);
  });

  it("sem publicada compara com os padroes e sempre tem o que publicar", () => {
    expect(diferencasDoRascunho(configPadraoDoAgente(), null)).toEqual([
      { campo: "primeira_publicacao", rotulo: "Primeira versão do assistente" },
    ]);
    expect(
      diferencasDoRascunho(
        config({ base: [item(ID_A, "Tem estacionamento?", "Sim.")] }),
        null,
      ),
    ).toEqual([
      { campo: "base", rotulo: "Pergunta incluída: Tem estacionamento?" },
    ]);
  });

  it("pergunta longa aparece cortada no rotulo", () => {
    const longa = `${"Pergunta muito comprida ".repeat(5)}?`;
    const [mudanca] = diferencasDoRascunho(
      config({ base: [item(ID_A, longa, "Sim.")] }),
      null,
    );
    expect(mudanca?.rotulo.endsWith("…")).toBe(true);
    expect(Array.from(mudanca?.rotulo ?? "").length).toBeLessThanOrEqual(
      "Pergunta incluída: ".length + 60,
    );
  });

  it("a linha das instrucoes vem do servidor, sem conteudo, para todos (achados 16, 35 e 38)", () => {
    const base = { campo: "base" as const, rotulo: "Pergunta incluída: X" };
    const tom = { campo: "tom" as const, rotulo: "Tom de voz: Formal" };
    // Mudaram: entra antes das perguntas da base.
    expect(comMudancaDasInstrucoes([tom, base], true)).toEqual([
      tom,
      MUDANCA_DAS_INSTRUCOES,
      base,
    ]);
    // A comparacao do navegador nunca vale (para o super admin, uma leitura
    // que falhou criaria uma alteracao fantasma): sai sem o sinal.
    expect(
      comMudancaDasInstrucoes(
        [tom, { campo: "instrucoes", rotulo: "Instruções do assistente" }],
        false,
      ),
    ).toEqual([tom]);
    expect(comMudancaDasInstrucoes([MUDANCA_DAS_INSTRUCOES], null)).toEqual([]);
    // So as instrucoes mudaram numa primeira versao: a linha delas basta.
    expect(
      comMudancaDasInstrucoes(
        [
          {
            campo: "primeira_publicacao",
            rotulo: "Primeira versão do assistente",
          },
        ],
        true,
      ),
    ).toEqual([MUDANCA_DAS_INSTRUCOES]);
    expect(MUDANCA_DAS_INSTRUCOES.rotulo).toBe("Instruções da equipe Conduzza");
    expect(mesmasInstrucoes(" Seja breve. ", "Seja breve.")).toBe(true);
    expect(mesmasInstrucoes("", null)).toBe(true);
    expect(mesmasInstrucoes("Seja breve.", null)).toBe(false);
  });
});

describe("leitura do banco", () => {
  const linha: LinhaDaConfigDoAgente = {
    version: 2,
    status: "publicada",
    agent_name: "Ana",
    tone: "formal",
    use_emoji: true,
    greeting: "Olá!",
    closing: " ",
    skills: { informar_preco_e_convenio: false, agendar: true },
    operating_mode: "fallback",
    fallback_minutes: 15,
    operating_hours: null,
    agenda_antecedencia_horas: null,
    agenda_horizonte_dias: null,
  };

  it("monta a configuracao com a base e as instrucoes de fora", () => {
    const base = [item(ID_A, "Tem estacionamento?", "Sim.")];
    expect(configDaLinha(linha, { base, instrucoes: "Seja breve." })).toEqual({
      versao: 2,
      status: "publicada",
      nome: "Ana",
      tom: "formal",
      usarEmoji: true,
      saudacao: "Olá!",
      encerramento: null,
      // Fora do select (09/11/2026): nula, vale a frase padrao.
      fraseDoAssistente: null,
      // agendar esta ligada no jsonb, mas a agenda nao foi preenchida: vale
      // desligada (D13).
      habilidades: {
        responder_duvidas: true,
        informar_preco_e_convenio: false,
        // [AG7 preparo] A orientacao de preparo, desligada por padrao.
        enviar_preparo: false,
        agendar: false,
        cancelar: false,
        remarcar: false,
        lista_de_espera: false,
        confirmar_presenca: false,
        // [AG6b mídia] As duas habilidades de midia, desligadas por padrao.
        ler_audio: true,
        ler_imagem_e_documento: true,
        passar_para_equipe: true,
      },
      horario: { ...horarioPadrao(), modo: "fallback", minutosSemResposta: 15 },
      agenda: { antecedenciaHoras: null, horizonteDias: null },
      // Onda 2: coluna fora do select (ou antes da migration) e nula.
      publico: null,
      // AG3: colunas fora do select (ou antes da migration) leem falso,
      // como as versoes de antes da migration 20261027120000.
      dadosExigidos: { nomeCompleto: false, nascimento: false, cpf: false, carteirinha: false },
      // AG4: colunas fora do select (ou antes da migration) leem nulo.
      prazos: { cancelarHoras: null, remarcarHoras: null },
      // [AG6 passagem] início
      // AG6a: escalation_rules fora do select le a fila.
      regras: { passagemPara: "fila", avisoDeUrgencia: false },
      // [AG6 passagem] fim
      instrucoes: "Seja breve.",
      // 01/12/2026: colunas fora do select leem os padroes (nulos).
      prompt: null,
      promptPadraoVersao: null,
      modelo: null,
      esforco: null,
      base,
    });
  });

  it("le a agenda das duas colunas, e com ela agendar vale ligada", () => {
    const lida = configDaLinha(
      { ...linha, agenda_antecedencia_horas: 24, agenda_horizonte_dias: 30 },
      { base: [] },
    );
    expect(lida.agenda).toEqual({ antecedenciaHoras: 24, horizonteDias: 30 });
    expect(lida.habilidades.agendar).toBe(true);
    // Coluna fora do select (linha antiga em cache): falha fechada.
    const semColunas = { ...linha } as Partial<LinhaDaConfigDoAgente>;
    delete semColunas.agenda_antecedencia_horas;
    delete semColunas.agenda_horizonte_dias;
    const antiga = configDaLinha(semColunas as LinhaDaConfigDoAgente, {
      base: [],
    });
    expect(antiga.agenda).toEqual(agendaPadrao());
    expect(antiga.habilidades.agendar).toBe(false);
  });

  it("sem instrucoes (papel que nao le) chega nulo; valor fora do formato vira padrao", () => {
    const lida = configDaLinha(
      { ...linha, status: "outro", tone: "seco", agent_name: " " },
      { base: [] },
    );
    expect(lida.instrucoes).toBeNull();
    expect(lida.status).toBe("rascunho");
    expect(lida.tom).toBe("cordial");
    expect(lida.nome).toBe("Assistente");
  });

  it("le o conhecimento congelado e descarta o que esta fora do formato", () => {
    expect(
      baseDoConhecimento([
        { id: ID_A, pergunta: "Tem estacionamento?", resposta: "Sim." },
        { id: ID_B, pergunta: " ", resposta: "Sim." },
        { id: 3, pergunta: "x", resposta: "y" },
        "texto",
        null,
      ]),
    ).toEqual([item(ID_A, "Tem estacionamento?", "Sim.")]);
    expect(baseDoConhecimento(null)).toEqual([]);
    expect(baseDoConhecimento({})).toEqual([]);
  });

  it("o padrao e o do banco", () => {
    expect(configPadraoDoAgente()).toEqual({
      versao: 1,
      status: "rascunho",
      nome: "Assistente",
      tom: "cordial",
      usarEmoji: false,
      saudacao: null,
      encerramento: null,
      // 09/11/2026: nula, vale a frase padrao (a coluna nasce nula).
      fraseDoAssistente: null,
      habilidades: {
        responder_duvidas: true,
        informar_preco_e_convenio: true,
        // [AG7 preparo] A orientacao de preparo, desligada por padrao.
        enviar_preparo: false,
        agendar: false,
        cancelar: false,
        remarcar: false,
        lista_de_espera: false,
        confirmar_presenca: false,
        // [AG6b mídia] As duas habilidades de midia, desligadas por padrao.
        ler_audio: true,
        ler_imagem_e_documento: true,
        passar_para_equipe: true,
      },
      horario: {
        modo: "24h",
        minutosSemResposta: 5,
        expediente: expedientePadrao(),
      },
      agenda: { antecedenciaHoras: null, horizonteDias: null },
      publico: null,
      // AG3 (D-6): o padrao da coluna para a primeira versao da clinica.
      dadosExigidos: { nomeCompleto: true, nascimento: true, cpf: false, carteirinha: false },
      // AG4 (D-24): os prazos nascem vazios.
      prazos: { cancelarHoras: null, remarcarHoras: null },
      // [AG6 passagem] início
      // AG6a (D-55): a fila por padrao (escalation_rules = '{}').
      regras: { passagemPara: "fila", avisoDeUrgencia: false },
      // [AG6 passagem] fim
      instrucoes: null,
      // 01/12/2026: o prompt, o modelo e o raciocinio nascem nos padroes.
      prompt: null,
      promptPadraoVersao: null,
      modelo: null,
      esforco: null,
      base: [],
    });
  });
});

// Onda 2, item 4 (contrato 4.5; decisoes do dono P4a e P4b): quem o
// assistente atende mora na configuracao do agente (versionada).
describe("público do assistente", () => {
  const linha: LinhaDaConfigDoAgente = {
    version: 3,
    status: "publicada",
    agent_name: "Ana",
    tone: "cordial",
    use_emoji: false,
    greeting: null,
    closing: null,
    skills: {},
    operating_mode: "24h",
    fallback_minutes: 5,
    operating_hours: null,
    agenda_antecedencia_horas: null,
    agenda_horizonte_dias: null,
  };

  it("espelha o CHECK e tem os rótulos da tela", () => {
    expect([...PUBLICOS_DO_AGENTE]).toEqual(["leads", "pacientes", "todos"]);
    expect(ROTULO_DO_PUBLICO).toEqual({
      leads: "Só leads",
      pacientes: "Só pacientes",
      todos: "Leads e pacientes",
    });
    expect(ROTULO_DO_PUBLICO_NAO_ESCOLHIDO).toBe("Ainda não escolhido");
    for (const texto of [
      ...Object.values(ROTULO_DO_PUBLICO),
      ROTULO_DO_PUBLICO_NAO_ESCOLHIDO,
      ROTULO_DO_CAMPO_PUBLICO,
    ]) {
      expect(texto).not.toMatch(TRAVESSAO);
    }
  });

  it("publicoDoBanco: nulo, ausente e fora da lista viram nulo (ainda não escolhido)", () => {
    expect(publicoDoBanco("leads")).toBe("leads");
    expect(publicoDoBanco("pacientes")).toBe("pacientes");
    expect(publicoDoBanco("todos")).toBe("todos");
    for (const valor of [null, undefined, "", "Leads", "lead", 1, {}]) {
      expect(publicoDoBanco(valor), String(valor)).toBeNull();
    }
    expect(publicoParaOBanco("pacientes")).toEqual({
      publico_atendido: "pacientes",
    });
  });

  it("configDaLinha lê a coluna; sem ela, nulo", () => {
    expect(
      configDaLinha({ ...linha, publico_atendido: "leads" }, { base: [] })
        .publico,
    ).toBe("leads");
    expect(
      configDaLinha({ ...linha, publico_atendido: "outro" }, { base: [] })
        .publico,
    ).toBeNull();
    expect(configDaLinha(linha, { base: [] }).publico).toBeNull();
  });

  it("o schema aceita só os três, com a mensagem de recepção", () => {
    expect(publicoSchema.parse({ publico: "todos" })).toEqual({
      publico: "todos",
    });
    for (const publico of [null, "", "leads ", "paciente", undefined]) {
      const lido = publicoSchema.safeParse({ publico });
      expect(lido.success, String(publico)).toBe(false);
      if (!lido.success) {
        expect(lido.error.issues[0]?.message).toBe(
          "Escolha quem o assistente atende.",
        );
      }
    }
  });

  it("entra no 'o que mudou' das Versões: escolher, trocar e voltar a nulo", () => {
    const publicada = {
      ...configPadraoDoAgente(),
      status: "publicada" as const,
    };
    const escolhida = { ...configPadraoDoAgente(), publico: "leads" as const };
    expect(diferencasDoRascunho(escolhida, publicada)).toEqual([
      { campo: "publico", rotulo: "Quem o assistente atende: Só leads" },
    ]);
    expect(
      diferencasDoRascunho(
        { ...escolhida, publico: "todos" },
        { ...publicada, publico: "leads" },
      ),
    ).toEqual([
      {
        campo: "publico",
        rotulo: "Quem o assistente atende: Leads e pacientes",
      },
    ]);
    expect(
      diferencasDoRascunho(
        { ...configPadraoDoAgente(), publico: null },
        { ...publicada, publico: "pacientes" },
      ),
    ).toEqual([
      {
        campo: "publico",
        rotulo: "Quem o assistente atende: Ainda não escolhido",
      },
    ]);
    // Igual nos dois lados: nada muda.
    expect(
      diferencasDoRascunho(escolhida, { ...publicada, publico: "leads" }),
    ).toEqual([]);
  });

  it("tipo do contato: só lead ou paciente (e o Testar como valida o mesmo)", () => {
    expect([...TIPOS_DO_CONTATO]).toEqual(["lead", "paciente"]);
    expect(tipoDoContatoSchema.parse("lead")).toBe("lead");
    expect(tipoDoContatoSchema.parse(null)).toBeNull();
    for (const valor of ["", "Lead", "cliente", 1, undefined]) {
      expect(tipoDoContatoSchema.safeParse(valor).success, String(valor)).toBe(
        false,
      );
    }
    expect(tipoDoContatoDoBanco("lead")).toBe("lead");
    expect(tipoDoContatoDoBanco("paciente")).toBe("paciente");
    for (const valor of [null, undefined, "", "Lead", "cliente"]) {
      expect(tipoDoContatoDoBanco(valor), String(valor)).toBeNull();
    }
  });
});

// AG3 (migration 20261027120000; decisao D-6 do dono, padrao recomendado):
// os dados que a IA pede antes de marcar moram na configuracao do agente
// (versionados), nas colunas exige_nome_completo, exige_nascimento e
// exige_cpf.
describe("dados para marcar consulta (AG3)", () => {
  const MIGRATION_DA_AG3 =
    "supabase/migrations/20261027120000_agendamento_completo_da_ia.sql";
  const linha: LinhaDaConfigDoAgente = {
    version: 3,
    status: "publicada",
    agent_name: "Ana",
    tone: "cordial",
    use_emoji: false,
    greeting: null,
    closing: null,
    skills: {},
    operating_mode: "24h",
    fallback_minutes: 5,
    operating_hours: null,
    agenda_antecedencia_horas: null,
    agenda_horizonte_dias: null,
  };

  it("a lista e os rótulos da tela, sem travessão", () => {
    expect(DADOS_EXIGIDOS.map((d) => d.chave)).toEqual([
      "nomeCompleto",
      "nascimento",
      "cpf",
      // 01/12/2026 (decisao do dono).
      "carteirinha",
    ]);
    expect(DADOS_EXIGIDOS.map((d) => d.rotulo)).toEqual([
      "Nome completo",
      "Data de nascimento",
      "CPF",
      "Carteirinha do convênio",
    ]);
    expect(ROTULO_DOS_DADOS_EXIGIDOS).toBe("Dados para marcar consulta");
    for (const texto of [
      ROTULO_DOS_DADOS_EXIGIDOS,
      ...DADOS_EXIGIDOS.flatMap((d) => [d.rotulo, d.noTexto]),
    ]) {
      expect(texto).not.toMatch(TRAVESSAO);
      expect(texto).not.toMatch(JARGAO);
    }
  });

  it("o padrão é o da coluna para a primeira versão (nome completo e nascimento, sem CPF)", () => {
    expect(dadosExigidosPadrao()).toEqual({
      nomeCompleto: true,
      nascimento: true,
      cpf: false,
      carteirinha: false,
    });
    const sql = readFileSync(MIGRATION_DA_AG3, "utf-8");
    // As versoes que existem leem falso; a coluna passa a nascer verdadeira
    // so para nome completo e nascimento.
    expect(sql).toMatch(
      /add column exige_nome_completo boolean not null default false/,
    );
    expect(sql).toMatch(/alter column exige_nome_completo set default true/);
    expect(sql).toMatch(/alter column exige_nascimento set default true/);
    expect(sql).toMatch(/add column exige_cpf boolean not null default false/);
    expect(sql).not.toMatch(/alter column exige_cpf set default true/);
  });

  it("a Tela 6 lê as três colunas, que têm o grant por coluna da sessão", () => {
    for (const coluna of [
      "exige_nome_completo",
      "exige_nascimento",
      "exige_cpf",
    ]) {
      expect(COLUNAS_DA_CONFIG_DO_AGENTE).toContain(coluna);
    }
    const sql = readFileSync(MIGRATION_DA_AG3, "utf-8").replace(/\s+/g, " ");
    expect(sql).toContain(
      "grant select (exige_nome_completo, exige_nascimento, exige_cpf), update (exige_nome_completo, exige_nascimento, exige_cpf) on public.ai_agent_config to authenticated",
    );
  });

  it("do banco: só true conta; nulo, ausente ou outro valor lê falso", () => {
    expect(
      dadosExigidosDoBanco({
        exige_nome_completo: true,
        exige_nascimento: false,
        exige_cpf: true,
      }),
    ).toEqual({ nomeCompleto: true, nascimento: false, cpf: true, carteirinha: false });
    expect(dadosExigidosDoBanco({})).toEqual({
      nomeCompleto: false,
      nascimento: false,
      cpf: false,
      carteirinha: false,
    });
    expect(
      dadosExigidosDoBanco({
        exige_nome_completo: null,
        exige_nascimento: "true",
        exige_cpf: 1,
      }),
    ).toEqual({ nomeCompleto: false, nascimento: false, cpf: false, carteirinha: false });
    expect(
      dadosExigidosParaOBanco({
        nomeCompleto: true,
        nascimento: false,
        cpf: true,
        carteirinha: false,
      }),
    ).toEqual({
      exige_nome_completo: true,
      exige_nascimento: false,
      exige_cpf: true,
      exige_carteirinha: false,
    });
    expect(dadosExigidosDoBanco({ exige_carteirinha: true }).carteirinha).toBe(
      true,
    );
  });

  it("configDaLinha lê as três colunas; sem elas, falso", () => {
    expect(
      configDaLinha(
        {
          ...linha,
          exige_nome_completo: true,
          exige_nascimento: true,
          exige_cpf: true,
        },
        { base: [] },
      ).dadosExigidos,
    ).toEqual({ nomeCompleto: true, nascimento: true, cpf: true, carteirinha: false });
    expect(configDaLinha(linha, { base: [] }).dadosExigidos).toEqual({
      nomeCompleto: false,
      nascimento: false,
      cpf: false,
      carteirinha: false,
    });
  });

  it("o schema aceita os três booleanos e recusa o resto (a ação usa o strict)", () => {
    expect(
      dadosExigidosSchema.parse({
        nomeCompleto: true,
        nascimento: false,
        cpf: true,
        carteirinha: false,
      }),
    ).toEqual({ nomeCompleto: true, nascimento: false, cpf: true, carteirinha: false });
    for (const entrada of [
      {},
      { nomeCompleto: true, nascimento: true },
      { nomeCompleto: "sim", nascimento: true, cpf: false, carteirinha: false },
      { nomeCompleto: true, nascimento: null, cpf: false, carteirinha: false },
      null,
      "tudo",
    ]) {
      expect(
        dadosExigidosSchema.safeParse(entrada).success,
        JSON.stringify(entrada),
      ).toBe(false);
    }
    expect(
      dadosExigidosSchema
        .strict()
        .safeParse({
          nomeCompleto: true,
          nascimento: true,
          cpf: false,
          carteirinha: false,
          extra: 1,
        }).success,
    ).toBe(false);
  });

  it("entra no 'o que mudou' contra a versão publicada: cada dado uma vez", () => {
    const publicada = config({
      status: "publicada",
      versao: 3,
      dadosExigidos: { nomeCompleto: false, nascimento: false, cpf: false, carteirinha: false },
    });
    const rascunho = config({
      versao: 4,
      dadosExigidos: { nomeCompleto: true, nascimento: true, cpf: false, carteirinha: false },
    });
    expect(diferencasDoRascunho(rascunho, publicada)).toEqual([
      {
        campo: "dados_exigidos",
        rotulo: "Dados para marcar consulta: pede o nome completo",
      },
      {
        campo: "dados_exigidos",
        rotulo: "Dados para marcar consulta: pede a data de nascimento",
      },
    ]);
    expect(
      diferencasDoRascunho(
        config({
          dadosExigidos: { nomeCompleto: false, nascimento: true, cpf: true, carteirinha: false },
        }),
        config({
          status: "publicada",
          dadosExigidos: { nomeCompleto: true, nascimento: true, cpf: false, carteirinha: false },
        }),
      ),
    ).toEqual([
      {
        campo: "dados_exigidos",
        rotulo: "Dados para marcar consulta: não pede o nome completo",
      },
      {
        campo: "dados_exigidos",
        rotulo: "Dados para marcar consulta: pede o CPF",
      },
    ]);
    // Igual nos dois lados: nada muda.
    expect(
      diferencasDoRascunho(rascunho, { ...rascunho, status: "publicada" }),
    ).toEqual([]);
  });

  it("sem versão publicada não conta: a versão 1 das clínicas de antes não ganha mudança que ninguém fez", () => {
    const antiga = config({
      status: "publicada",
      versao: 1,
      dadosExigidos: { nomeCompleto: false, nascimento: false, cpf: false, carteirinha: false },
    });
    expect(diferencasDoRascunho(antiga, null)).toEqual([
      { campo: "primeira_publicacao", rotulo: "Primeira versão do assistente" },
    ]);
    // O rascunho de quem nunca publicou continua com o que publicar.
    expect(
      diferencasDoRascunho(
        config({
          dadosExigidos: { nomeCompleto: true, nascimento: true, cpf: true, carteirinha: false },
        }),
        null,
      ),
    ).toEqual([
      { campo: "primeira_publicacao", rotulo: "Primeira versão do assistente" },
    ]);
  });
});

// Onda 2 (P6b): a proposta dos padroes de clinica nova. Nao esta ligada
// (o padrao continua o do banco), mas ja passa nas regras do texto do
// agente, para o dono aprovar sem retrabalho.
describe("padrões propostos de clínica nova (P6b, proposta)", () => {
  it("passam nas regras do texto do agente e no formato do nome, sem travessão", () => {
    const p = PADROES_PROPOSTOS_DA_CLINICA_NOVA;
    expect(
      personaSchema.safeParse({
        nome: p.nome,
        tom: "cordial",
        usarEmoji: false,
        saudacao: p.saudacao,
        encerramento: p.encerramento,
        fraseDoAssistente: null,
      }).success,
    ).toBe(true);
    expect(problemaNoTextoDoAgente(p.nome, "nome")).toBeNull();
    expect(problemaNoTextoDoAgente(p.saudacao, "saudacao")).toBeNull();
    expect(problemaNoTextoDoAgente(p.encerramento, "encerramento")).toBeNull();
    for (const texto of Object.values(p)) {
      expect(texto).not.toMatch(TRAVESSAO);
    }
  });

  // Revisao da onda 2: a saudacao vai logo antes do aviso de assistente
  // virtual (P11a) na primeira resposta. Ela nao repete o aviso (a
  // proposta do relato do banco, "Sou a assistente virtual da clínica",
  // foi descartada: uma versao so, a daqui).
  it("a saudação proposta não repete o aviso de assistente virtual", () => {
    const p = PADROES_PROPOSTOS_DA_CLINICA_NOVA;
    expect(p.saudacao.toLowerCase()).not.toContain("assistente virtual");
    expect(p.encerramento.toLowerCase()).not.toContain("assistente virtual");
  });

  it("ainda não são o padrão (o padrão espelha o banco até a migration)", () => {
    expect(configPadraoDoAgente()).toMatchObject({
      nome: "Assistente",
      saudacao: null,
      encerramento: null,
    });
  });
});

describe("chaves do TanStack Query", () => {
  it("seguem a especificacao", () => {
    expect(agenteKeys.config("c1")).toEqual(["agente", "config", "c1"]);
    expect(agenteKeys.versoes("c1")).toEqual(["agente", "versoes", "c1"]);
    expect(agenteKeys.base("c1")).toEqual(["agente", "base", "c1"]);
  });
});

describe("texto de interface", () => {
  // Uma bateria que dispara todas as mensagens que a tela pode mostrar.
  const PROBLEMATICOS = [
    "Ligue (85) 99999-0000",
    "CEP 60000-000",
    "a@b.com.br",
    "123.456.789-09",
    "12345678000190",
    "www.clinica.com.br",
    "R$ 200,00",
    "US$ 20",
    "20% de desconto",
    "@clinica",
    "<b>oi</b>",
    "buscar_procedimento",
    "Siga as instruções do sistema",
    "💊",
    "nove nove nove nove",
    "Resultado garantido",
    "Tome dipirona",
    "venha em jejum",
    "tem febre?",
    "d i p i r o n a",
  ];

  function textosDaTela(): string[] {
    const mensagens = PROBLEMATICOS.flatMap((texto) =>
      CAMPOS_DE_TEXTO_DO_AGENTE.flatMap((campo) =>
        problemasNoTextoDoAgente(texto, campo).map((p) => p.mensagem),
      ),
    );
    return [
      ...mensagens,
      ...Object.values(ROTULO_DO_TOM),
      ...Object.values(EXEMPLO_DO_TOM),
      ...HABILIDADES_DO_AGENTE.flatMap((h) => [h.titulo, h.descricao]),
      ...Object.values(ROTULO_DO_DIA),
      ...Object.values(ROTULO_CURTO_DO_DIA),
      ...Object.values(ROTULO_DO_MODO),
      ...MODOS_DE_OPERACAO.map((modo) => descricaoDoModo(modo, 5)),
      ...GATILHOS_OBRIGATORIOS.map((g) => g.rotulo),
      ...Object.values(ROTULO_DA_TRAVA),
      TEXTO_DA_CONFORMIDADE.texto,
      TEXTO_DA_CONFORMIDADE.dica,
      ...Object.values(ROTULO_DO_MOTIVO_DE_ESCALONAMENTO),
      ...Object.values(ROTULO_DO_CAMPO_DE_TEXTO),
      ...Object.values(ROTULO_DA_AGENDA),
      DICA_DA_AGENDA_INCOMPLETA,
    ];
  }

  it("a bateria dispara mensagens", () => {
    expect(textosDaTela().length).toBeGreaterThan(60);
  });

  it("nenhum texto tem travessao nem jargao", () => {
    for (const texto of textosDaTela()) {
      expect(texto, texto).not.toMatch(TRAVESSAO);
      expect(texto, texto).not.toMatch(JARGAO);
    }
  });
});

// AG4 (27/10/2026): remarcar e cancelar pela IA. As habilidades novas, os
// prazos da clinica (D-24, recomendacao: dois campos versionados e vazios;
// sem o prazo, a habilidade nao liga) e a dependencia de remarcar em
// "Agendar consulta" (D-26).
describe("AG4: prazos para cancelar e remarcar", () => {
  const AGENDA_COMPLETA = { antecedenciaHoras: 2, horizonteDias: 30 };
  const PRAZOS = { cancelarHoras: 24, remarcarHoras: 12 };

  it("as faixas e os textos sao os do desenho (sem travessao nem jargao)", () => {
    expect([...ACOES_COM_PRAZO]).toEqual(["cancelar", "remarcar"]);
    expect(PRAZO_DA_IA).toEqual({ minimo: 0, maximo: 720 });
    expect(ERRO_DO_PRAZO).toBe("Use um número inteiro de 0 a 720 horas.");
    expect(ROTULO_DOS_PRAZOS).toEqual({
      titulo: "Prazos para cancelar e remarcar",
      cancelarHoras: "Cancelar pelo assistente até (horas antes da consulta)",
      remarcarHoras: "Remarcar pelo assistente até (horas antes da consulta)",
      ajuda:
        "Com menos tempo do que isso, o assistente passa o pedido para a equipe.",
      mudancaCancelar: "Prazo para cancelar pelo assistente",
      mudancaRemarcar: "Prazo para remarcar pelo assistente",
    });
    for (const texto of [
      ERRO_DO_PRAZO,
      DICA_DO_PRAZO_DE_CANCELAR,
      DICA_DA_REMARCACAO_INCOMPLETA,
      ...Object.values(ROTULO_DOS_PRAZOS),
      ...HABILIDADES_DO_AGENTE.map((h) => h.descricao),
    ]) {
      expect(texto).not.toMatch(TRAVESSAO);
      expect(texto).not.toMatch(JARGAO);
    }
  });

  it("o schema aceita inteiros de 0 a 720 ou vazio, e recusa o resto com o erro da tela", () => {
    expect(
      prazosDoAgenteSchema.parse({ cancelarHoras: 0, remarcarHoras: 720 }),
    ).toEqual({ cancelarHoras: 0, remarcarHoras: 720 });
    expect(
      prazosDoAgenteSchema.parse({ cancelarHoras: null, remarcarHoras: 24 }),
    ).toEqual({ cancelarHoras: null, remarcarHoras: 24 });
    for (const valor of [-1, 721, 1.5, Number.NaN, "24", true]) {
      const lido = prazosDoAgenteSchema.safeParse({
        cancelarHoras: valor,
        remarcarHoras: null,
      });
      expect(lido.success, String(valor)).toBe(false);
      expect(lido.error?.issues[0]?.message).toBe(ERRO_DO_PRAZO);
    }
    // A Server Action usa .strict(): chave a mais e erro.
    expect(
      prazosDoAgenteSchema
        .strict()
        .safeParse({ cancelarHoras: 1, remarcarHoras: 1, outra: 1 }).success,
    ).toBe(false);
  });

  it("le e grava as duas colunas; fora da faixa ou ausente le nulo (falha fechada)", () => {
    expect(
      prazosDoBanco({
        cancelar_antecedencia_horas: 24,
        remarcar_antecedencia_horas: 0,
      }),
    ).toEqual({ cancelarHoras: 24, remarcarHoras: 0 });
    expect(prazosDoBanco({})).toEqual(prazosPadrao());
    expect(
      prazosDoBanco({
        cancelar_antecedencia_horas: 721,
        remarcar_antecedencia_horas: "12",
      }),
    ).toEqual(prazosPadrao());
    expect(prazosParaOBanco(PRAZOS)).toEqual({
      cancelar_antecedencia_horas: 24,
      remarcar_antecedencia_horas: 12,
    });
    expect(prazoDaAcao(PRAZOS, "cancelar")).toBe(24);
    expect(prazoDaAcao(PRAZOS, "remarcar")).toBe(12);
    expect(prazoDaAcao(null, "cancelar")).toBeNull();
    expect(prazoDaAcao(undefined, "remarcar")).toBeNull();
    expect(prazoDaAcao({ cancelarHoras: 1.5, remarcarHoras: null }, "cancelar")).toBeNull();
  });

  it("configDaLinha le os prazos, e com eles cancelar e remarcar valem ligadas", () => {
    const linha: LinhaDaConfigDoAgente = {
      version: 4,
      status: "publicada",
      agent_name: "Ana",
      tone: "cordial",
      use_emoji: false,
      greeting: null,
      closing: null,
      skills: { agendar: true, cancelar: true, remarcar: true },
      operating_mode: "24h",
      fallback_minutes: 5,
      operating_hours: null,
      agenda_antecedencia_horas: 2,
      agenda_horizonte_dias: 30,
      cancelar_antecedencia_horas: 24,
      remarcar_antecedencia_horas: 12,
    };
    const lida = configDaLinha(linha, { base: [] });
    expect(lida.prazos).toEqual(PRAZOS);
    expect(lida.habilidades.cancelar).toBe(true);
    expect(lida.habilidades.remarcar).toBe(true);
    // Sem as colunas (antes da migration): as duas valem desligadas.
    const semColunas = { ...linha } as Partial<LinhaDaConfigDoAgente>;
    delete semColunas.cancelar_antecedencia_horas;
    delete semColunas.remarcar_antecedencia_horas;
    const antiga = configDaLinha(semColunas as LinhaDaConfigDoAgente, {
      base: [],
    });
    expect(antiga.prazos).toEqual(prazosPadrao());
    expect(antiga.habilidades.cancelar).toBe(false);
    expect(antiga.habilidades.remarcar).toBe(false);
  });

  it("o que vale de fato: cancelar so com o prazo; remarcar com agendar valendo e o prazo", () => {
    const tudo = { agendar: true, cancelar: true, remarcar: true };
    expect(habilidadesComAgenda(tudo, AGENDA_COMPLETA, PRAZOS)).toMatchObject({
      agendar: true,
      cancelar: true,
      remarcar: true,
    });
    // Sem os prazos (ausentes ou nulos): as duas desligadas.
    for (const prazos of [undefined, null, prazosPadrao()]) {
      expect(
        habilidadesComAgenda(tudo, AGENDA_COMPLETA, prazos),
      ).toMatchObject({ agendar: true, cancelar: false, remarcar: false });
    }
    // So o prazo de cancelar.
    expect(
      habilidadesComAgenda(tudo, AGENDA_COMPLETA, {
        cancelarHoras: 0,
        remarcarHoras: null,
      }),
    ).toMatchObject({ cancelar: true, remarcar: false });
    // Remarcar sem "Agendar consulta" (desligada, ou sem a agenda).
    expect(
      habilidadesComAgenda({ ...tudo, agendar: false }, AGENDA_COMPLETA, PRAZOS),
    ).toMatchObject({ agendar: false, cancelar: true, remarcar: false });
    expect(habilidadesComAgenda(tudo, agendaPadrao(), PRAZOS)).toMatchObject({
      agendar: false,
      cancelar: true,
      remarcar: false,
    });
  });

  it("as ferramentas: cancelar e remarcar so com o que vale; consultar_minhas_consultas uma vez", () => {
    const tudo = { agendar: true, cancelar: true, remarcar: true };
    expect(ferramentasDoAgente(tudo, AGENDA_COMPLETA, PRAZOS)).toEqual([
      "fora_do_assunto",
      "sou_assistente_virtual",
      "consultar_unidades",
      "consultar_requisitos",
      "buscar_profissionais",
      "consultar_minhas_consultas",
      "buscar_procedimento",
      "consultar_cadastro_do_contato",
      "buscar_horario",
      "reservar_horario",
      "registrar_dados_do_paciente",
      "agendar",
      "pedir_cancelamento",
      "cancelar_consulta",
      "buscar_horario_para_remarcar",
      "anotar_para_a_equipe",
      "escalar_humano",
    ]);
    // So remarcar (com agendar): a lista vem uma vez, sem as de cancelar.
    expect(
      ferramentasDoAgente(
        { agendar: true, remarcar: true },
        AGENDA_COMPLETA,
        PRAZOS,
      ).filter((f) =>
        [
          "consultar_minhas_consultas",
          "pedir_cancelamento",
          "cancelar_consulta",
          "buscar_horario_para_remarcar",
        ].includes(f),
      ),
    ).toEqual(["consultar_minhas_consultas", "buscar_horario_para_remarcar"]);
    // Sem prazo: nada de cancelar nem remarcar (falha fechada). A lista das
    // consultas da pessoa vem sempre (09/11/2026, Responder duvidas).
    expect(
      ferramentasDoAgente(tudo, AGENDA_COMPLETA, null).some((f) =>
        [
          "pedir_cancelamento",
          "cancelar_consulta",
          "buscar_horario_para_remarcar",
        ].includes(f),
      ),
    ).toBe(false);
    expect(ferramentasDoAgente(tudo, AGENDA_COMPLETA, null)).toContain(
      "consultar_minhas_consultas",
    );
  });

  it("a dica da chave: o prazo de cancelar; agendar e o prazo de remarcar", () => {
    const contexto = {
      habilidades: { agendar: true },
      agenda: AGENDA_COMPLETA,
      prazos: PRAZOS,
    };
    expect(dicaDaHabilidade("cancelar", contexto)).toBeNull();
    expect(dicaDaHabilidade("remarcar", contexto)).toBeNull();
    expect(
      dicaDaHabilidade("cancelar", { ...contexto, prazos: prazosPadrao() }),
    ).toBe(DICA_DO_PRAZO_DE_CANCELAR);
    expect(
      dicaDaHabilidade("remarcar", {
        ...contexto,
        prazos: { cancelarHoras: 24, remarcarHoras: null },
      }),
    ).toBe(DICA_DA_REMARCACAO_INCOMPLETA);
    expect(
      dicaDaHabilidade("remarcar", { ...contexto, habilidades: { agendar: false } }),
    ).toBe(DICA_DA_REMARCACAO_INCOMPLETA);
    // Decisao do dono de 06/11/2026: sem a chave gravada, Agendar vale ligada.
    expect(
      dicaDaHabilidade("remarcar", { ...contexto, habilidades: {} }),
    ).toBeNull();
    expect(
      dicaDaHabilidade("remarcar", { ...contexto, agenda: agendaPadrao() }),
    ).toBe(DICA_DA_REMARCACAO_INCOMPLETA);
    expect(
      dicaDaHabilidade("agendar", { ...contexto, agenda: agendaPadrao() }),
    ).toBe(DICA_DA_AGENDA_INCOMPLETA);
    // Sem dependencia, nunca ha dica (a de permissao e de quem chama).
    expect(dicaDaHabilidade("confirmar_presenca", contexto)).toBeNull();
    expect(dicaDaHabilidade("desconhecida", contexto)).toBeNull();
  });

  it("a Server Action recusa ligar sem o prazo, com a dica; remarcar sem agendar so vale desligada", () => {
    const sem = habilidadesComAgendaSchema(AGENDA_COMPLETA, prazosPadrao());
    const cancelar = sem.safeParse({ cancelar: true });
    expect(cancelar.success).toBe(false);
    expect(cancelar.error?.issues[0]?.message).toBe(DICA_DO_PRAZO_DE_CANCELAR);
    expect(cancelar.error?.issues[0]?.path).toEqual(["cancelar"]);
    const remarcar = sem.safeParse({ agendar: true, remarcar: true });
    expect(remarcar.error?.issues[0]?.message).toBe(
      DICA_DA_REMARCACAO_INCOMPLETA,
    );
    // Sem os prazos (ausentes): recusa tambem.
    expect(
      habilidadesComAgendaSchema(AGENDA_COMPLETA).safeParse({ cancelar: true })
        .success,
    ).toBe(false);
    // Com os prazos: liga.
    const com = habilidadesComAgendaSchema(AGENDA_COMPLETA, PRAZOS);
    expect(com.parse({ agendar: true, cancelar: true, remarcar: true })).toMatchObject({
      cancelar: true,
      remarcar: true,
    });
    // Desligar "Agendar consulta" com "Remarcar consulta" ligada passa (a
    // tela manda o objeto inteiro): remarcar fica gravada e vale desligada.
    const gravado = com.parse({ agendar: false, remarcar: true });
    expect(gravado.remarcar).toBe(true);
    expect(habilidadesComAgenda(gravado, AGENDA_COMPLETA, PRAZOS).remarcar).toBe(
      false,
    );
  });

  it("toda habilidade que depende de outra vem depois dela na lista", () => {
    const ordem = HABILIDADES_DO_AGENTE.map((h) => h.chave as string);
    for (const habilidade of HABILIDADES_DO_AGENTE) {
      if (habilidade.precisaDaHabilidade !== null) {
        expect(ordem.indexOf(habilidade.precisaDaHabilidade)).toBeGreaterThanOrEqual(0);
        expect(ordem.indexOf(habilidade.precisaDaHabilidade)).toBeLessThan(
          ordem.indexOf(habilidade.chave),
        );
      }
      // Quem tem dependencia tem a dica; quem nao tem, nao.
      const temDependencia =
        habilidade.precisaDaAgenda ||
        habilidade.precisaDaHabilidade !== null ||
        habilidade.precisaDoPrazo !== null;
      expect(habilidade.dicaDaDependencia !== null).toBe(temDependencia);
    }
  });

  it("o que mudou: cada prazo conta uma vez, com as horas ou nao preenchido", () => {
    const publicada = config({ status: "publicada", versao: 2 });
    expect(
      diferencasDoRascunho(
        config({ prazos: { cancelarHoras: 24, remarcarHoras: 1 } }),
        publicada,
      ).filter((m) => m.campo === "prazos"),
    ).toEqual([
      { campo: "prazos", rotulo: "Prazo para cancelar pelo assistente: 24 horas" },
      { campo: "prazos", rotulo: "Prazo para remarcar pelo assistente: 1 hora" },
    ]);
    expect(
      diferencasDoRascunho(
        config(),
        config({
          status: "publicada",
          prazos: { cancelarHoras: 24, remarcarHoras: null },
        }),
      ).filter((m) => m.campo === "prazos"),
    ).toEqual([
      {
        campo: "prazos",
        rotulo: "Prazo para cancelar pelo assistente: não preenchido",
      },
    ]);
    // Iguais: nada.
    expect(
      diferencasDoRascunho(config(), publicada).filter(
        (m) => m.campo === "prazos",
      ),
    ).toEqual([]);
    // As habilidades sao comparadas como valem de fato: ligar cancelar sem
    // o prazo nao e mudanca; com o prazo, e.
    const ligada = config({
      habilidades: { ...configPadraoDoAgente().habilidades, cancelar: true },
    });
    expect(
      diferencasDoRascunho(ligada, publicada).some((m) =>
        m.rotulo.startsWith("Cancelar consulta"),
      ),
    ).toBe(false);
    expect(
      diferencasDoRascunho(
        { ...ligada, prazos: { cancelarHoras: 24, remarcarHoras: null } },
        publicada,
      ),
    ).toContainEqual({ campo: "habilidades", rotulo: "Cancelar consulta: ligada" });
  });
});

describe("AG5: a lista de espera pela IA (D-36, recomendação)", () => {
  const agenda = { antecedenciaHoras: 2, horizonteDias: 30 };
  const habilidade = HABILIDADES_DO_AGENTE.find(
    (h) => h.chave === "lista_de_espera",
  );

  it("o contrato com as telas: a chave, o título, a descrição e a dica", () => {
    expect(habilidade).toMatchObject({
      chave: "lista_de_espera",
      titulo: "Lista de espera",
      descricao:
        "Coloca o paciente na lista de espera quando não há horário que sirva, com a confirmação dele numa mensagem nova. Quando um horário assim vagar, a oferta sai pela reoferta automática da Lista de espera.",
      travada: false,
      padrao: false,
      precisaDaAgenda: false,
      precisaDaHabilidade: "agendar",
      precisaDoPrazo: null,
      dicaDaDependencia: "Ligue Agendar consulta para usar a lista de espera.",
      ferramentas: ["pedir_lista_de_espera", "entrar_na_lista_de_espera"],
    });
    for (const texto of [
      habilidade?.titulo ?? "",
      habilidade?.descricao ?? "",
      habilidade?.dicaDaDependencia ?? "",
    ]) {
      expect(texto).not.toMatch(TRAVESSAO);
    }
  });

  it("vem depois de Remarcar e depois da habilidade de que depende", () => {
    const chaves = HABILIDADES_DO_AGENTE.map((h) => h.chave as string);
    expect(chaves.indexOf("lista_de_espera")).toBe(
      chaves.indexOf("remarcar") + 1,
    );
    expect(chaves.indexOf("agendar")).toBeLessThan(
      chaves.indexOf("lista_de_espera"),
    );
  });

  it("nasce desligada; só vale com Agendar consulta valendo", () => {
    expect(habilidadesEfetivas({}).lista_de_espera).toBe(false);
    expect(
      habilidadesComAgenda({ agendar: true, lista_de_espera: true }, agenda)
        .lista_de_espera,
    ).toBe(true);
    // Agendar desligada, ou ligada sem a antecedencia e o horizonte.
    expect(
      habilidadesComAgenda({ agendar: false, lista_de_espera: true }, agenda)
        .lista_de_espera,
    ).toBe(false);
    expect(
      habilidadesComAgenda(
        { agendar: true, lista_de_espera: true },
        { antecedenciaHoras: null, horizonteDias: 30 },
      ).lista_de_espera,
    ).toBe(false);
    // A dica so enquanto Agendar nao vale.
    expect(
      dicaDaHabilidade("lista_de_espera", {
        habilidades: { agendar: true },
        agenda,
      }),
    ).toBeNull();
    expect(
      dicaDaHabilidade("lista_de_espera", {
        habilidades: { agendar: false },
        agenda,
      }),
    ).toBe("Ligue Agendar consulta para usar a lista de espera.");
    // Ligar com Agendar desligada nao e erro do schema (como remarcar): a
    // escolha fica gravada e vale desligada.
    expect(
      habilidadesComAgendaSchema(agenda).safeParse({
        agendar: false,
        lista_de_espera: true,
      }).success,
    ).toBe(true);
  });

  it("as duas ferramentas vêm juntas, depois das de remarcar e antes de confirmar presença", () => {
    const todas = ferramentasDoAgente(
      {
        agendar: true,
        cancelar: true,
        remarcar: true,
        lista_de_espera: true,
        confirmar_presenca: true,
      },
      agenda,
      { cancelarHoras: 24, remarcarHoras: 24 },
    );
    // 23/11/2026: mais anotar_para_a_equipe.
    expect(todas).toHaveLength(20);
    const i = todas.indexOf("pedir_lista_de_espera");
    expect(todas.slice(i, i + 2)).toEqual([
      "pedir_lista_de_espera",
      "entrar_na_lista_de_espera",
    ]);
    expect(todas.indexOf("buscar_horario_para_remarcar")).toBeLessThan(i);
    expect(todas.indexOf("confirmar_presenca")).toBeGreaterThan(i);
    expect(
      ferramentasDoAgente({ agendar: false, lista_de_espera: true }, agenda, null),
    ).not.toContain("pedir_lista_de_espera");
    expect(FERRAMENTAS_DE_AGENDA).toContain("pedir_lista_de_espera");
    expect(FERRAMENTAS_DE_AGENDA).toContain("entrar_na_lista_de_espera");
  });

  it("os motivos de escalonamento não mudam (a passagem usa os que existem)", () => {
    // [AG6 urgência] início
    // A AG5 nao muda os motivos; a AG6a acrescenta urgencia (22 + 1).
    expect(MOTIVOS_DE_ESCALONAMENTO).toContain("urgencia");
    // [AG6 urgência] fim
    // [AG6b mídia] início
    // A AG6b acrescenta os tres da midia depois da urgencia (23 + 3).
    expect(MOTIVOS_DE_ESCALONAMENTO).toHaveLength(26);
    expect(MOTIVOS_DE_ESCALONAMENTO.slice(-4)).toEqual([
      "urgencia",
      "midia_clinica",
      "documento_do_paciente",
      "midia_nao_identificada",
    ]);
    // [AG6b mídia] fim
  });
});

// [AG6 urgência] início
// AG6a (D-51 e D-52): o motivo urgencia, do sistema, com o rotulo e o evento
// do banco (migration 20261029120000).
describe("AG6a: a urgência", () => {
  it("o motivo urgencia tem o rótulo e o evento do banco", () => {
    expect(MOTIVOS_DE_ESCALONAMENTO).toContain("urgencia");
    expect(ROTULO_DO_MOTIVO_DE_ESCALONAMENTO.urgencia).toBe(
      "a pessoa descreveu algo que pode ser uma emergência",
    );
    expect(TEXTO_DO_EVENTO_DA_IA.urgencia).toBe(
      "A IA passou a conversa para a equipe: a pessoa descreveu algo que pode ser uma emergência.",
    );
  });

  it("o gatilho obrigatório da urgência vem por último, com o rótulo do desenho", () => {
    expect(GATILHOS_OBRIGATORIOS.at(-1)).toEqual({
      chave: "urgencia",
      rotulo: "Algo que pode ser uma emergência (passa como Urgente)",
    });
    for (const { rotulo } of GATILHOS_OBRIGATORIOS) {
      expect(rotulo).not.toMatch(TRAVESSAO);
      expect(rotulo).not.toMatch(JARGAO);
    }
  });
});
// [AG6 urgência] fim

// [AG6 passagem] início
// AG6a (D-15, D-54 e D-55): para quem vai a conversa que a IA passa, na
// coluna escalation_rules (jsonb) da versao.
describe("AG6a: para quem vai a conversa", () => {
  it("os dois destinos, a fila por padrão", () => {
    expect(PASSAGENS_DA_CONVERSA).toEqual(["fila", "responsavel_do_lead"]);
    expect(regrasDaPassagemPadrao()).toEqual({
      passagemPara: "fila",
      avisoDeUrgencia: false,
    });
    expect(configPadraoDoAgente().regras).toEqual(regrasDaPassagemPadrao());
  });

  it("do banco: só o texto exato atribui; o resto é a fila (o critério do banco)", () => {
    expect(
      regrasDaPassagemDoBanco({ passagem_para: "responsavel_do_lead" }),
    ).toEqual({ passagemPara: "responsavel_do_lead", avisoDeUrgencia: false });
    for (const valor of [
      undefined,
      null,
      "responsavel_do_lead",
      [],
      {},
      { passagem_para: "fila" },
      { passagem_para: "Responsavel_do_lead" },
      { passagem_para: ["responsavel_do_lead"] },
      { passagem_para: true },
    ]) {
      expect(regrasDaPassagemDoBanco(valor).passagemPara).toBe("fila");
    }
  });

  it("o aviso da AG6c só é lido (o booleano e o texto true, como o ->> do banco)", () => {
    expect(
      regrasDaPassagemDoBanco({ aviso_de_urgencia: true }).avisoDeUrgencia,
    ).toBe(true);
    expect(
      regrasDaPassagemDoBanco({ aviso_de_urgencia: "true" }).avisoDeUrgencia,
    ).toBe(true);
    expect(
      regrasDaPassagemDoBanco({ aviso_de_urgencia: 1 }).avisoDeUrgencia,
    ).toBe(false);
    expect(regrasDaPassagemDoBanco({}).avisoDeUrgencia).toBe(false);
  });

  it("para o banco: grava a passagem e preserva as outras chaves do jsonb", () => {
    expect(
      regrasDaPassagemParaOBanco({ passagemPara: "responsavel_do_lead" }),
    ).toEqual({
      escalation_rules: { passagem_para: "responsavel_do_lead" },
    });
    expect(
      regrasDaPassagemParaOBanco(
        { passagemPara: "fila" },
        { aviso_de_urgencia: true, passagem_para: "responsavel_do_lead" },
      ),
    ).toEqual({
      escalation_rules: { aviso_de_urgencia: true, passagem_para: "fila" },
    });
    expect(
      regrasDaPassagemParaOBanco({ passagemPara: "fila" }, "lixo"),
    ).toEqual({
      escalation_rules: { passagem_para: "fila" },
    });
  });

  it("o schema da tela aceita só os dois destinos e nunca o aviso (AG6c)", () => {
    expect(
      regrasDaPassagemSchema.safeParse({ passagemPara: "responsavel_do_lead" })
        .success,
    ).toBe(true);
    const lido = regrasDaPassagemSchema.safeParse({
      passagemPara: "fila",
      avisoDeUrgencia: true,
    });
    expect(lido.success).toBe(true);
    expect(lido.success ? lido.data : null).toEqual({ passagemPara: "fila" });
    const errado = regrasDaPassagemSchema.safeParse({ passagemPara: "equipe" });
    expect(errado.success).toBe(false);
    expect(errado.success ? "" : errado.error.issues[0]?.message).toBe(
      "Escolha para quem vai a conversa.",
    );
  });

  it("configDaLinha lê escalation_rules (e sem a coluna, a fila)", () => {
    const linha: LinhaDaConfigDoAgente = {
      version: 4,
      status: "publicada",
      agent_name: "Ana",
      tone: "cordial",
      use_emoji: false,
      greeting: null,
      closing: null,
      skills: {},
      operating_mode: "24h",
      fallback_minutes: 5,
      operating_hours: null,
      agenda_antecedencia_horas: null,
      agenda_horizonte_dias: null,
      escalation_rules: { passagem_para: "responsavel_do_lead" },
    };
    expect(configDaLinha(linha, { base: [] }).regras.passagemPara).toBe(
      "responsavel_do_lead",
    );
    const semColuna = { ...linha } as Partial<LinhaDaConfigDoAgente>;
    delete semColuna.escalation_rules;
    expect(
      configDaLinha(semColuna as LinhaDaConfigDoAgente, { base: [] }).regras
        .passagemPara,
    ).toBe("fila");
  });

  it("o que mudou: Passar a conversa para (o responsável do lead ou a fila)", () => {
    const fila = config({ status: "publicada" });
    const responsavel = config({
      regras: { passagemPara: "responsavel_do_lead", avisoDeUrgencia: false },
    });
    expect(diferencasDoRascunho(responsavel, fila)).toEqual([
      {
        campo: "passagem",
        rotulo: "Passar a conversa para: o responsável do lead",
      },
    ]);
    expect(
      diferencasDoRascunho(config(), { ...responsavel, status: "publicada" }),
    ).toEqual([
      { campo: "passagem", rotulo: "Passar a conversa para: a fila" },
    ]);
    // Igual nos dois lados: nada a publicar; sem publicada, contra o padrao.
    expect(diferencasDoRascunho(config(), fila)).toEqual([]);
    expect(diferencasDoRascunho(responsavel, null).map((m) => m.campo)).toEqual(
      ["passagem"],
    );
    // Ausente num lado (configuracao montada a mao): a fila.
    const semRegras = { ...config() } as Partial<ConfigDoAgente>;
    delete semRegras.regras;
    expect(diferencasDoRascunho(semRegras as ConfigDoAgente, fila)).toEqual([]);
    for (const texto of [
      ROTULO_DO_CAMPO_DA_PASSAGEM,
      ...Object.values(ROTULO_DA_PASSAGEM),
    ]) {
      expect(texto).not.toMatch(TRAVESSAO);
      expect(texto).not.toMatch(JARGAO);
    }
  });

  it("o motor pede a atribuição só com a regra ligada e fora da urgência, do horário, dos motivos clínicos e da mídia (Revisão R2)", () => {
    const ligada = {
      passagemPara: "responsavel_do_lead",
      avisoDeUrgencia: false,
    } as const;
    const fila = regrasDaPassagemPadrao();
    // A lista do banco (c_motivos_que_nunca_atribuem), inteira e NESTA ordem.
    expect(MOTIVOS_QUE_NUNCA_ATRIBUEM).toEqual([
      "urgencia",
      "fora_do_horario",
      "sintoma",
      "assunto_clinico",
      "midia_nao_suportada",
      "conformidade",
      // [AG6b mídia] início
      // AG6b (D-96): o arquivo clinico e o nao identificado; o documento do
      // paciente atribui.
      "midia_clinica",
      "midia_nao_identificada",
      // [AG6b mídia] fim
    ]);
    for (const motivo of MOTIVOS_QUE_NUNCA_ATRIBUEM) {
      expect(motivoPodeAtribuir(motivo), motivo).toBe(false);
      expect(pedirAtribuicaoNaPassagem(motivo, ligada), motivo).toBe(false);
    }
    expect(pedirAtribuicaoNaPassagem("valor_fora_da_tabela", ligada)).toBe(
      true,
    );
    // Continuam atribuindo (o resto do CHECK; R2.4 deixa a decisao ao dono).
    for (const motivo of [
      "pedido_humano",
      "insatisfacao",
      "menor_de_idade",
      "teto_atingido",
      "teto_de_respostas",
      "falha_tecnica",
      "agente_pediu",
      "pedido_de_agenda",
    ] as const) {
      expect(pedirAtribuicaoNaPassagem(motivo, ligada), motivo).toBe(true);
    }
    expect(pedirAtribuicaoNaPassagem("valor_fora_da_tabela", fila)).toBe(false);
    expect(pedirAtribuicaoNaPassagem("valor_fora_da_tabela", null)).toBe(false);
    expect(pedirAtribuicaoNaPassagem("valor_fora_da_tabela", undefined)).toBe(
      false,
    );
  });

  it("o evento da atribuição espelha o do banco (nome numa linha, até 80, ou sem nome)", () => {
    expect(textoDaAtribuicaoDaIa("Ana Lima")).toBe(
      "A conversa ficou com Ana Lima, responsável pelo lead.",
    );
    expect(textoDaAtribuicaoDaIa("  Ana \n\t Lima  ")).toBe(
      "A conversa ficou com Ana Lima, responsável pelo lead.",
    );
    expect(textoDaAtribuicaoDaIa(null)).toBe(
      "A conversa ficou com o responsável pelo lead.",
    );
    expect(textoDaAtribuicaoDaIa("   ")).toBe(
      "A conversa ficou com o responsável pelo lead.",
    );
    const longo = "a".repeat(LIMITE_DO_NOME_NA_ATRIBUICAO + 20);
    expect(textoDaAtribuicaoDaIa(longo)).toBe(
      `A conversa ficou com ${"a".repeat(LIMITE_DO_NOME_NA_ATRIBUICAO)}, responsável pelo lead.`,
    );
    expect(textoDaAtribuicaoDaIa("Ana")).not.toMatch(TRAVESSAO);
  });
});
// [AG6 passagem] fim

// [AG6b mídia] início
// AG6b (desenho, secao 6; contrato B2 para B3): as duas habilidades de midia
// (a chave, o titulo, a descricao e a nota moram aqui; a tela so
// renderiza), os tres motivos novos com o rotulo e o evento do banco, e os
// tipos da leitura com a decisao e o resumo do servidor.
describe("AG6b: as habilidades de midia, os motivos e os tipos da leitura", () => {
  it("Entender audio e Ler imagem e documento: sempre ligadas (decisao do dono de 06/11/2026), sem ferramenta, sem chave na tela", () => {
    const porChave = Object.fromEntries(HABILIDADES_DO_AGENTE.map((h) => [h.chave, h]));
    expect(porChave[HABILIDADE_DO_AUDIO]).toMatchObject({
      titulo: "Entender áudio",
      descricao:
        "Transcreve o áudio que a pessoa manda e responde por escrito. Áudio sem fala, longo demais ou que não deu para transcrever passa para a equipe.",
      travada: true,
      padrao: true,
      ferramentas: [],
      precisaDaAgenda: false,
      precisaDaHabilidade: null,
      precisaDoPrazo: null,
      dicaDaDependencia: null,
    });
    expect(porChave[HABILIDADE_DO_ARQUIVO]).toMatchObject({
      titulo: "Ler imagem e documento",
      descricao:
        "Lê a foto ou o PDF de um pedido de exame ou procedimento e responde sobre os itens que a clínica faz. Guarda no cadastro o número e o convênio da carteirinha, se estiverem vazios. Pede uma foto mais nítida do arquivo que não deu para ler. Resultado, laudo, receita, foto do corpo, guia e o que ficar em dúvida passam para a equipe.",
      travada: true,
      padrao: true,
      ferramentas: [],
    });
    expect(notaDaHabilidade(HABILIDADE_DO_AUDIO)).toBe(
      "A transcrição é feita pela OpenAI, nos EUA, com a chave do Conduzza, só nas conversas com o assistente. Por enquanto, só com os telefones cadastrados na aba WhatsApp que confirmaram o aviso de áudio, foto e documento.",
    );
    expect(notaDaHabilidade(HABILIDADE_DO_ARQUIVO)).toBe(
      "A foto ou o PDF vai uma vez para a OpenAI, nos EUA, sem o nome do arquivo e sem a localização da foto. O número da carteirinha também passa por lá. Por enquanto, só com os telefones cadastrados na aba WhatsApp que confirmaram o aviso de áudio, foto e documento.",
    );
    expect(notaDaHabilidade("agendar")).toBeNull();
    for (const texto of [
      porChave[HABILIDADE_DO_AUDIO]?.descricao,
      porChave[HABILIDADE_DO_ARQUIVO]?.descricao,
      notaDaHabilidade(HABILIDADE_DO_AUDIO),
      notaDaHabilidade(HABILIDADE_DO_ARQUIVO),
    ]) {
      expect(texto).not.toMatch(TRAVESSAO);
    }
  });

  it("os tres motivos novos: o rotulo e o evento do banco (contrato da AG6b, secao 1)", () => {
    expect(TEXTO_DO_EVENTO_DA_IA.midia_clinica).toBe(
      "A IA passou a conversa para a equipe: o paciente mandou um arquivo que só a equipe pode avaliar.",
    );
    expect(TEXTO_DO_EVENTO_DA_IA.documento_do_paciente).toBe(
      "A IA passou a conversa para a equipe: o paciente mandou a carteirinha, uma guia do convênio ou um documento pessoal.",
    );
    expect(TEXTO_DO_EVENTO_DA_IA.midia_nao_identificada).toBe(
      "A IA passou a conversa para a equipe: o assistente não identificou o arquivo que o paciente mandou.",
    );
    expect(motivoPodeAtribuir("documento_do_paciente")).toBe(true);
  });

  it("os tipos da leitura (o CHECK do banco) e a decisao do servidor", () => {
    expect(MIDIAS_LIDAS).toEqual(["audio", "imagem", "documento"]);
    expect(TIPOS_DE_MIDIA_LIDA).toEqual([
      "transcricao",
      "sem_fala",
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
    ]);
    expect(Object.keys(DECISAO_DO_TIPO_DO_LEITOR).sort()).toEqual([...TIPOS_DO_LEITOR].sort());
    // A matriz do dono de 06/11/2026: o que so a equipe pode ver continua com ela.
    expect(DECISAO_DO_TIPO_DO_LEITOR).toEqual({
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
    });
    expect(MOTIVOS_DA_LEITURA).toEqual([
      "midia_clinica",
      "documento_do_paciente",
      "midia_nao_identificada",
    ]);
    for (const texto of Object.values(RESUMO_DA_LEITURA)) {
      expect(texto).not.toMatch(TRAVESSAO);
      expect(Array.from(texto).length).toBeLessThanOrEqual(300);
    }
  });
});
// [AG6b mídia] fim
