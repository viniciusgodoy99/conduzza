import {
  APIConnectionError,
  AuthenticationError,
  BadRequestError,
} from "openai";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { montarCatalogoDoAgente } from "@/lib/agente/ferramentas/buscar-procedimento";
import { custoMaximoDaChamada, tokensNoMaximo } from "@/lib/agente/gasto";
import { MOTIVOS_DO_AGENTE } from "@/lib/agente/ferramentas/escalar-humano";
import {
  FERRAMENTA_FORA_DO_ASSUNTO,
  FERRAMENTA_SOU_ASSISTENTE_VIRTUAL,
  semArgumentos,
} from "@/lib/agente/ferramentas/fora-do-assunto";
import {
  AVISOS_DA_REESCRITA,
  comporResposta,
  custoMaximoDoTurno,
  executarTurnoDoAgente,
  historicoParaOModelo,
  LIMITE_DO_FORA_DO_ASSUNTO,
  MAX_TOKENS_DO_AGENTE,
  MAXIMO_DE_RODADAS,
  mensagensPendentes,
  PASSO_DA_INSISTENCIA_FORA_DO_ASSUNTO,
  PASSO_DA_PASSAGEM_EM_TEXTO,
  PASSO_DO_ASSISTENTE_VIRTUAL,
  PASSO_DO_FORA_DO_ASSUNTO,
  PASSO_SEM_CONSULTA,
  PRAZO_DA_RODADA_MS,
  PRAZO_MINIMO_DA_REESCRITA_MS,
  RESERVA_DO_FILTRO_MS,
  TEXTO_DA_FALHA,
  type ClienteDoAgente,
  type EntradaDoTurno,
  type MensagemDaConversa,
} from "@/lib/agente/laco";
import {
  FRASES_DO_CONTATO,
  TEXTO_FIXO_DO_AGENTE,
  VERSAO_DO_PROMPT,
} from "@/lib/agente/prompt";
import {
  configPadraoDoAgente,
  type ConfigDoAgente,
} from "@/lib/domain/agente/config";
import { LIMITE_DO_RASCUNHO } from "@/lib/domain/conformidade/filtro-deterministico";
import {
  FRASE_DE_ESCALONAMENTO,
  FRASE_DO_ASSISTENTE_VIRTUAL,
  FRASE_FORA_DO_ASSUNTO,
} from "@/lib/domain/conformidade/frase-fixa";
import type {
  ResultadoDoVerificador,
  Verificador,
} from "@/lib/domain/conformidade/veredicto";
import {
  MAX_TOKENS_DO_CLASSIFICADOR,
  type ClassificadorDeEntrada,
  type ResultadoDoClassificador,
} from "@/lib/integrations/llm/classificador-de-entrada";
import { MAX_TOKENS_DO_VERIFICADOR } from "@/lib/integrations/llm/verificador";

// O turno do agente (lib/agente/laco.ts) com um LLM FALSO de roteiro: cada
// chamada a responses.create devolve o proximo item do roteiro. Prova os
// parametros fixos (store false, raciocinio cifrado, cache por clinica,
// safety_identifier, sem previous_response_id), o laco com ferramenta, o
// escalonamento, a falha fechada, o teto de rodadas, a trava, a saudacao e o
// encerramento antes do filtro, e que nada do paciente vai para a trilha nem
// para o log. Nenhum teste fala com a OpenAI.

const CLINICA = "acd9c539-585e-4f2a-a195-712c70099564";
/** Onda 2 (P11a): o aviso que vai antes da primeira resposta da IA. */
const AVISO = FRASE_DO_ASSISTENTE_VIRTUAL;
/**
 * As ferramentas de frase fixa (onda 2) e as consultas do Cadastro (AG2) vem
 * sempre, antes das outras (habilidade travada "Responder dúvidas").
 */
const FRASES_FIXAS = [
  "fora_do_assunto",
  "sou_assistente_virtual",
  "consultar_unidades",
  "consultar_requisitos",
  "buscar_profissionais",
  // 09/11/2026: as consultas da pessoa vem sempre (Responder duvidas).
  "consultar_minhas_consultas",
];
const IDENTIFICADOR = "a".repeat(64);
const USO_DA_API = {
  input_tokens: 1_200,
  output_tokens: 80,
  input_tokens_details: { cached_tokens: 1_000, cache_write_tokens: 0 },
  output_tokens_details: { reasoning_tokens: 40 },
};
const USO_LIDO = {
  tokensEntrada: 200,
  tokensSaida: 80,
  tokensCacheLidos: 1_000,
  tokensCacheGravados: 0,
};

const PROC = "11111111-1111-4111-8111-111111111111";
const PROF = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const CATALOGO = montarCatalogoDoAgente({
  procedimentos: [
    { id: PROC, name: "Consulta", active: true, bookable_by_ai: true },
  ],
  vinculos: [
    {
      procedure_id: PROC,
      professional_id: PROF,
      insurance_id: null,
      price_cents: 31_700,
      covered_by_insurance: false,
      bookable_by_ai: true,
      active: true,
    },
  ],
  profissionais: [{ id: PROF, name: "Dra. Helena", active: true }],
  convenios: [],
});

function config(extra: Partial<ConfigDoAgente> = {}): ConfigDoAgente {
  return {
    ...configPadraoDoAgente(),
    nome: "Ana",
    saudacao: "Olá! Aqui é a Ana, da clínica.",
    encerramento: "Até breve!",
    base: [
      {
        id: "k1",
        pergunta: "Tem estacionamento?",
        resposta: "Sim, na rua ao lado.",
        ativo: true,
      },
    ],
    ...extra,
  };
}

// --- respostas da API ------------------------------------------------------

const RACIOCINIO = {
  type: "reasoning",
  id: "rs_1",
  summary: [],
  encrypted_content: "conteudo-cifrado",
};

function resposta(output: unknown[], extra: Record<string, unknown> = {}) {
  return {
    model: "gpt-6-luna",
    status: "completed",
    incomplete_details: null,
    output,
    usage: USO_DA_API,
    _request_id: "req_123",
    ...extra,
  };
}

function mensagemComTexto(texto: string) {
  return {
    type: "message",
    id: "msg_1",
    role: "assistant",
    status: "completed",
    content: [{ type: "output_text", text: texto, annotations: [] }],
  };
}

function final(
  mensagem: string,
  extra: { encerra?: boolean; perguntas?: string[] } = {},
) {
  return resposta([
    RACIOCINIO,
    mensagemComTexto(
      JSON.stringify({
        mensagem,
        encerra_a_conversa: extra.encerra ?? false,
        perguntas_da_base: extra.perguntas ?? [],
      }),
    ),
  ]);
}

function ferramenta(name: string, args: unknown, callId = "call_1") {
  return resposta([
    RACIOCINIO,
    {
      type: "function_call",
      id: `fc_${callId}`,
      call_id: callId,
      name,
      arguments: JSON.stringify(args),
      status: "completed",
    },
  ]);
}

// --- falsos -----------------------------------------------------------------

type Passo = unknown | Error | (() => unknown);

function clienteComRoteiro(roteiro: Passo[]) {
  const chamadas: { corpo: Record<string, unknown>; opcoes: unknown }[] = [];
  const create = vi.fn(async (corpo: unknown, opcoes: unknown) => {
    chamadas.push({
      corpo: structuredClone(corpo) as Record<string, unknown>,
      opcoes,
    });
    const proximo = roteiro.shift();
    if (proximo instanceof Error) {
      throw proximo;
    }
    if (typeof proximo === "function") {
      return (proximo as () => unknown)();
    }
    return proximo;
  });
  return {
    cliente: { responses: { create } } as unknown as ClienteDoAgente,
    chamadas,
    create,
  };
}

const aprovador = vi.fn<Verificador>(
  async (): Promise<ResultadoDoVerificador> => ({
    tipo: "veredicto",
    veredicto: { aprovado: true, violacoes: [], confianca: "alta" },
    modelo: "gpt-6-luna",
    uso: { ...USO_LIDO },
  }),
);

function classificadorQueDiz(
  resultado: ResultadoDoClassificador,
): ReturnType<typeof vi.fn<ClassificadorDeEntrada>> {
  return vi.fn<ClassificadorDeEntrada>(async () => resultado);
}

const LIMPO: ResultadoDoClassificador = {
  tipo: "classificacao",
  classificacao: { gatilhos: ["nenhum"], confianca: "alta" },
  modelo: "gpt-6-luna",
  uso: { ...USO_LIDO },
};

function paciente(texto: string): MensagemDaConversa {
  return { autor: "paciente", texto };
}

function entrada(
  extra: Partial<EntradaDoTurno> & { cliente: ClienteDoAgente | null },
): EntradaDoTurno {
  return {
    modelo: "gpt-6-luna",
    clinicId: CLINICA,
    identificadorDeSeguranca: IDENTIFICADOR,
    config: config(),
    catalogo: CATALOGO,
    mensagens: [paciente("Oi, vocês têm estacionamento?")],
    agoraMs: Date.UTC(2026, 9, 6, 20, 45),
    fuso: "America/Fortaleza",
    verificador: aprovador,
    classificador: classificadorQueDiz(LIMPO),
    ...extra,
  };
}

let escrito: string[] = [];

beforeEach(() => {
  escrito = [];
  aprovador.mockClear();
  vi.spyOn(process.stdout, "write").mockImplementation((linha) => {
    escrito.push(String(linha));
    return true;
  });
  vi.spyOn(process.stderr, "write").mockImplementation((linha) => {
    escrito.push(String(linha));
    return true;
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

// ---------------------------------------------------------------------------

describe("executarTurnoDoAgente: resposta", () => {
  // Conferencia da revisao do E3 (executor N2): a marca do nome do contato
  // ("Fulano", historico do WhatsApp) nunca chega ao telefone como vocativo.
  it("a marca do nome some da resposta antes do filtro, e o prompt avisa o modelo", async () => {
    expect(TEXTO_FIXO_DO_AGENTE).toContain(
      "nunca chame a pessoa de Fulano nem repita essa palavra",
    );
    const { cliente } = clienteComRoteiro([
      final("Olá, Fulano! Temos sim, na rua ao lado."),
    ]);
    const r = await executarTurnoDoAgente(
      entrada({ cliente, config: config({ saudacao: null }) }),
    );
    expect(r.tipo).toBe("resposta");
    expect(r.resposta).toBe(`${AVISO}\n\nOlá! Temos sim, na rua ao lado.`);
    expect(aprovador).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(aprovador.mock.calls[0])).not.toContain("Fulano");
  });

  it("resposta que era só a marca do nome vira falha fechada, sem chamar o verificador", async () => {
    const { cliente } = clienteComRoteiro([final("Fulana!")]);
    const r = await executarTurnoDoAgente(
      entrada({ cliente, config: config({ saudacao: null }) }),
    );
    expect(r.desfecho).toEqual({ tipo: "falhou", motivo: "saida_invalida" });
    expect(aprovador).not.toHaveBeenCalled();
  });

  it("responde com o texto aprovado e os parâmetros fixos da chamada", async () => {
    const { cliente, chamadas } = clienteComRoteiro([
      final("Temos sim, na rua ao lado.", { perguntas: ["b1", "b9"] }),
    ]);
    const r = await executarTurnoDoAgente(entrada({ cliente }));

    expect(r.tipo).toBe("resposta");
    // A saudacao, o aviso de assistente virtual (onda 2, P11a: primeira
    // resposta da IA) e a mensagem.
    expect(r.resposta).toBe(
      `Olá! Aqui é a Ana, da clínica.\n\n${AVISO}\n\nTemos sim, na rua ao lado.`,
    );
    expect(r.desfecho).toEqual({ tipo: "respondeu" });
    expect(r.versaoDoPrompt).toBe(VERSAO_DO_PROMPT);
    expect(r.filtro?.aprovado).toBe(true);

    expect(chamadas).toHaveLength(1);
    const corpo = chamadas[0]?.corpo ?? {};
    expect(corpo).toMatchObject({
      model: "gpt-6-luna",
      reasoning: { effort: "low" },
      include: ["reasoning.encrypted_content"],
      store: false,
      service_tier: "default",
      tool_choice: "auto",
      parallel_tool_calls: false,
      prompt_cache_key: `conduzza:agente:${CLINICA}`,
      safety_identifier: IDENTIFICADOR,
    });
    for (const proibido of [
      "previous_response_id",
      "conversation",
      "background",
      "metadata",
      "prompt",
      "temperature",
    ]) {
      expect(corpo, proibido).not.toHaveProperty(proibido);
    }
    expect(String(corpo.instructions).startsWith(TEXTO_FIXO_DO_AGENTE)).toBe(
      true,
    );
    expect((corpo.tools as { name: string }[]).map((t) => t.name)).toEqual([
      ...FRASES_FIXAS,
      "buscar_procedimento",
      "anotar_para_a_equipe",
      "escalar_humano",
    ]);
    expect(
      (corpo.text as { format: { name: string; strict: boolean } }).format,
    ).toMatchObject({ name: "resposta_da_recepcao", strict: true });
    expect(corpo.input).toEqual([
      { role: "user", content: "Oi, vocês têm estacionamento?" },
    ]);

    expect(r.trilha.map((p) => p.texto)).toEqual([
      "A mensagem foi conferida antes de chegar ao assistente.",
      "Usou a pergunta da base: Tem estacionamento?",
      "A resposta passou na conformidade.",
    ]);
    expect(r.uso.map((u) => u.papel)).toEqual([
      "classificador",
      "agente",
      "verificador",
    ]);
    expect(r.uso[1]?.uso).toEqual(USO_LIDO);
  });

  it("consulta o preço e devolve à próxima rodada o raciocínio e a saída da ferramenta", async () => {
    const { cliente, chamadas } = clienteComRoteiro([
      ferramenta("buscar_procedimento", { procedimento: "p1", convenio: null }),
      final("A consulta com a Dra. Helena fica R$ 317,00."),
    ]);
    const r = await executarTurnoDoAgente(
      entrada({
        cliente,
        config: config({ saudacao: null }),
        mensagens: [paciente("Quanto custa a consulta?")],
      }),
    );
    expect(r.tipo).toBe("resposta");
    expect(r.resposta).toBe(
      `${AVISO}\n\nA consulta com a Dra. Helena fica R$ 317,00.`,
    );
    expect(chamadas).toHaveLength(2);
    const input = chamadas[1]?.corpo.input as Record<string, unknown>[];
    expect(input).toContainEqual(expect.objectContaining(RACIOCINIO));
    expect(input).toContainEqual(
      expect.objectContaining({ type: "function_call", call_id: "call_1" }),
    );
    const saida = input.find((i) => i.type === "function_call_output");
    expect(saida).toMatchObject({ call_id: "call_1" });
    expect(String(saida?.output)).toContain("R$ 317,00");
    expect(r.trilha.map((p) => [p.tipo, p.texto])).toContainEqual([
      "preco",
      "Consultou o preço de Consulta",
    ]);
    expect(r.uso.filter((u) => u.papel === "agente")).toHaveLength(2);
  });

  it("saudação só na primeira resposta; encerramento só quando a conversa termina", async () => {
    const { cliente } = clienteComRoteiro([
      final("Por nada, estamos à disposição.", { encerra: true }),
    ]);
    const r = await executarTurnoDoAgente(
      entrada({
        cliente,
        mensagens: [
          paciente("Tem estacionamento?"),
          { autor: "assistente", texto: "Temos sim, na rua ao lado." },
          paciente("Obrigada!"),
        ],
      }),
    );
    expect(r.tipo).toBe("resposta");
    expect(r.resposta).toBe("Por nada, estamos à disposição.\n\nAté breve!");
  });
});

describe("executarTurnoDoAgente: bloqueio e escalonamento", () => {
  it("valor que não veio da ferramenta é bloqueado: frase fixa, sem chamar o verificador", async () => {
    const { cliente } = clienteComRoteiro([
      final("A consulta fica R$ 200,00."),
    ]);
    const r = await executarTurnoDoAgente(
      entrada({
        cliente,
        config: config({ saudacao: null }),
        mensagens: [paciente("Quanto custa a consulta?")],
      }),
    );
    expect(r.tipo).toBe("frase_fixa");
    expect(r.resposta).toBe(FRASE_DE_ESCALONAMENTO);
    expect(r.desfecho).toMatchObject({
      tipo: "bloqueou",
      categoria: "preco_nao_verificado",
      camada: "regra",
    });
    expect(r.rascunhoBloqueado).toBe(`${AVISO}\n\nA consulta fica R$ 200,00.`);
    expect(aprovador).not.toHaveBeenCalled();
    expect(r.trilha.map((p) => [p.tipo, p.texto])).toContainEqual([
      "bloqueio",
      "A resposta foi bloqueada pela conformidade: preço fora do cadastro.",
    ]);
  });

  it("escalar_humano encerra na hora, sem outra rodada", async () => {
    const { cliente, create } = clienteComRoteiro([
      ferramenta("escalar_humano", { motivo: "agente_pediu" }),
      final("não deveria chegar aqui"),
    ]);
    const r = await executarTurnoDoAgente(
      entrada({
        cliente,
        mensagens: [paciente("Queria marcar um horário para esta semana.")],
      }),
    );
    expect(create).toHaveBeenCalledTimes(1);
    expect(r.tipo).toBe("frase_fixa");
    expect(r.desfecho).toEqual({
      tipo: "escalou",
      motivo: "agente_pediu",
      gatilho: null,
      origem: "agente",
    });
    expect(r.trilha.at(-1)).toEqual({
      tipo: "equipe",
      texto: "Passou para a equipe: o assistente preferiu passar para a equipe",
    });
  });

  it("motivo fora da lista ainda escala (agente_pediu)", async () => {
    const { cliente } = clienteComRoteiro([
      ferramenta("escalar_humano", { motivo: "teto_atingido" }),
    ]);
    const r = await executarTurnoDoAgente(entrada({ cliente }));
    expect(r.desfecho).toMatchObject({
      tipo: "escalou",
      motivo: "agente_pediu",
    });
  });

  it("o portão determinístico escala sintoma sem chamar o classificador nem o modelo", async () => {
    const { cliente, create } = clienteComRoteiro([final("x")]);
    const classificador = classificadorQueDiz(LIMPO);
    const r = await executarTurnoDoAgente(
      entrada({
        cliente,
        classificador,
        mensagens: [
          paciente("Estou com dor de cabeça forte desde ontem. O que eu faço?"),
        ],
      }),
    );
    expect(create).not.toHaveBeenCalled();
    expect(classificador).not.toHaveBeenCalled();
    expect(r.tipo).toBe("frase_fixa");
    expect(r.desfecho).toEqual({
      tipo: "escalou",
      motivo: "sintoma",
      gatilho: "sintoma",
      origem: "portao",
    });
    expect(r.uso).toEqual([]);
  });

  it("o classificador aponta um gatilho: escala antes do modelo", async () => {
    const { cliente, create } = clienteComRoteiro([final("x")]);
    const r = await executarTurnoDoAgente(
      entrada({
        cliente,
        classificador: classificadorQueDiz({
          ...LIMPO,
          tipo: "classificacao",
          classificacao: { gatilhos: ["pedido_humano"], confianca: "alta" },
        }),
      }),
    );
    expect(create).not.toHaveBeenCalled();
    expect(r.desfecho).toMatchObject({
      tipo: "escalou",
      motivo: "pedido_humano",
      origem: "classificador",
    });
    expect(r.uso.map((u) => u.papel)).toEqual(["classificador"]);
  });

  it("classificador com falha, incoerente ou em dúvida: falha fechada", async () => {
    const casos: [ResultadoDoClassificador, string][] = [
      [
        {
          tipo: "falha",
          motivo: "timeout",
          modelo: "gpt-6-luna",
          uso: null,
          httpStatus: null,
        },
        "timeout",
      ],
      [
        {
          ...LIMPO,
          tipo: "classificacao",
          classificacao: { gatilhos: ["nenhum"], confianca: "baixa" },
        },
        "confianca_baixa",
      ],
      [
        {
          ...LIMPO,
          tipo: "classificacao",
          classificacao: { gatilhos: [], confianca: "alta" },
        },
        "incoerente",
      ],
    ];
    for (const [resultado, motivo] of casos) {
      const { cliente, create } = clienteComRoteiro([final("x")]);
      const r = await executarTurnoDoAgente(
        entrada({ cliente, classificador: classificadorQueDiz(resultado) }),
      );
      expect(create, motivo).not.toHaveBeenCalled();
      expect(r.tipo).toBe("frase_fixa");
      expect(r.desfecho).toEqual({ tipo: "falhou", motivo });
    }
  });
});

describe("executarTurnoDoAgente: falha fechada do modelo", () => {
  const casos: [string, Passo, string][] = [
    [
      "erro de conexão",
      new APIConnectionError({ message: "eco: Meu CPF é 123.456.789-09" }),
      "conexao",
    ],
    [
      "resposta incompleta por tamanho",
      resposta([RACIOCINIO], {
        status: "incomplete",
        incomplete_details: { reason: "max_output_tokens" },
      }),
      "max_tokens",
    ],
    [
      "recusa",
      resposta([
        {
          type: "message",
          role: "assistant",
          content: [{ type: "refusal", refusal: "não" }],
        },
      ]),
      "recusa",
    ],
    [
      "status falho",
      resposta([RACIOCINIO], { status: "failed" }),
      "parada_inesperada",
    ],
    [
      "item inesperado",
      resposta([{ type: "web_search_call", id: "ws_1" }]),
      "parada_inesperada",
    ],
    ["saída sem JSON", resposta([mensagemComTexto("Olá!")]), "saida_invalida"],
    [
      "JSON fora do formato",
      resposta([mensagemComTexto(JSON.stringify({ mensagem: "Oi" }))]),
      "saida_invalida",
    ],
    [
      "mensagem vazia",
      resposta([
        mensagemComTexto(
          JSON.stringify({
            mensagem: "  ",
            encerra_a_conversa: false,
            perguntas_da_base: [],
          }),
        ),
      ]),
      "saida_invalida",
    ],
    ["resposta nula", null, "saida_invalida"],
    [
      "ferramenta desconhecida",
      ferramenta("remarcar", { dia: "amanhã" }),
      "ferramenta_invalida",
    ],
    [
      // E4: conhecida, mas com a habilidade Agendar consulta desligada.
      "ferramenta de agenda sem a habilidade",
      ferramenta("agendar", {}),
      "ferramenta_invalida",
    ],
  ];

  it.each(casos)("%s vira frase fixa", async (_nome, passo, motivo) => {
    const { cliente } = clienteComRoteiro([passo]);
    const r = await executarTurnoDoAgente(entrada({ cliente }));
    expect(r.tipo).toBe("frase_fixa");
    expect(r.resposta).toBe(FRASE_DE_ESCALONAMENTO);
    expect(r.desfecho).toEqual({ tipo: "falhou", motivo });
  });

  it("buscar_procedimento com a habilidade desligada não está nas ferramentas e é recusado", async () => {
    const base = config();
    const { cliente, chamadas } = clienteComRoteiro([
      ferramenta("buscar_procedimento", { procedimento: "p1", convenio: null }),
    ]);
    const r = await executarTurnoDoAgente(
      entrada({
        cliente,
        config: config({
          habilidades: {
            ...base.habilidades,
            informar_preco_e_convenio: false,
          },
        }),
      }),
    );
    expect(
      (chamadas[0]?.corpo.tools as { name: string }[]).map((t) => t.name),
    ).toEqual([...FRASES_FIXAS, "anotar_para_a_equipe", "escalar_humano"]);
    expect(r.desfecho).toEqual({
      tipo: "falhou",
      motivo: "ferramenta_invalida",
    });
  });

  it(`para depois de ${MAXIMO_DE_RODADAS} rodadas sem resposta final`, async () => {
    const roteiro = Array.from({ length: MAXIMO_DE_RODADAS + 2 }, (_, i) =>
      ferramenta(
        "buscar_procedimento",
        { procedimento: "p1", convenio: null },
        `call_${i}`,
      ),
    );
    const { cliente, create } = clienteComRoteiro(roteiro);
    const r = await executarTurnoDoAgente(entrada({ cliente }));
    expect(create).toHaveBeenCalledTimes(MAXIMO_DE_RODADAS);
    expect(r.desfecho).toEqual({ tipo: "falhou", motivo: "rodadas_esgotadas" });
  });

  it("trava conferida antes de cada rodada: desligou no meio, para sem chamar de novo", async () => {
    const { cliente, create } = clienteComRoteiro([
      ferramenta("buscar_procedimento", { procedimento: "p1", convenio: null }),
      final("não deveria chegar aqui"),
    ]);
    const respostas = [true, false];
    const conferirTrava = vi.fn(async () => respostas.shift() ?? false);
    const r = await executarTurnoDoAgente(entrada({ cliente, conferirTrava }));
    expect(conferirTrava).toHaveBeenCalledTimes(2);
    expect(create).toHaveBeenCalledTimes(1);
    expect(r.desfecho).toEqual({
      tipo: "falhou",
      motivo: "liberacao_suspensa",
    });
  });

  it("trava que lança também para", async () => {
    const { cliente, create } = clienteComRoteiro([final("x")]);
    const r = await executarTurnoDoAgente(
      entrada({
        cliente,
        conferirTrava: async () => {
          throw new Error("rede");
        },
      }),
    );
    expect(create).not.toHaveBeenCalled();
    expect(r.desfecho).toEqual({
      tipo: "falhou",
      motivo: "liberacao_suspensa",
    });
  });

  it("sem cliente, sem modelo ou com identificador fora do formato não chama ninguém", async () => {
    const classificador = classificadorQueDiz(LIMPO);
    for (const [extra, motivo] of [
      [{ semCliente: true }, "sem_cliente"],
      [{ modelo: null }, "modelo_invalido"],
      [{ identificadorDeSeguranca: "5585999998888" }, "sem_identificador"],
      [{ identificadorDeSeguranca: null }, "sem_identificador"],
    ] as const) {
      const { cliente, create } = clienteComRoteiro([final("x")]);
      const semCliente = "semCliente" in extra;
      const resto = "semCliente" in extra ? {} : extra;
      const r = await executarTurnoDoAgente(
        entrada({
          ...resto,
          cliente: semCliente ? null : cliente,
          classificador,
        }),
      );
      expect(create, motivo).not.toHaveBeenCalled();
      expect(r.desfecho).toEqual({ tipo: "falhou", motivo });
    }
    expect(classificador).not.toHaveBeenCalled();
  });

  it("sem tempo para a rodada: não chama o modelo", async () => {
    const { cliente, create } = clienteComRoteiro([final("x")]);
    const r = await executarTurnoDoAgente(entrada({ cliente, prazoMs: 5_000 }));
    expect(create).not.toHaveBeenCalled();
    expect(r.desfecho).toEqual({ tipo: "falhou", motivo: "prazo" });
  });

  it("modelo que nunca responde é cortado pelo prazo", async () => {
    const { cliente } = clienteComRoteiro([() => new Promise(() => undefined)]);
    const r = await executarTurnoDoAgente(
      entrada({ cliente, prazoMs: 11_200 }),
    );
    expect(r.desfecho).toEqual({ tipo: "falhou", motivo: "timeout" });
  }, 10_000);

  it("última mensagem que não é do paciente: nada a responder", async () => {
    const { cliente, create } = clienteComRoteiro([final("x")]);
    const r = await executarTurnoDoAgente(
      entrada({
        cliente,
        mensagens: [paciente("Oi"), { autor: "assistente", texto: "Olá!" }],
      }),
    );
    expect(create).not.toHaveBeenCalled();
    expect(r.desfecho).toEqual({ tipo: "falhou", motivo: "sem_mensagem" });
  });
});

describe("dado do paciente", () => {
  it("vai minimizado ao modelo e nunca aparece na trilha nem no log", async () => {
    const segredo = "Meu CPF é 123.456.789-09, quanto custa a consulta?";
    const { cliente, chamadas } = clienteComRoteiro([
      new APIConnectionError({ message: `eco do servidor: ${segredo}` }),
    ]);
    const r = await executarTurnoDoAgente(
      entrada({ cliente, mensagens: [paciente(segredo)] }),
    );
    const input = JSON.stringify(chamadas[0]?.corpo.input);
    expect(input).toContain("[cpf]");
    expect(input).not.toContain("123.456.789-09");
    const tudo = `${JSON.stringify(r.trilha)}${escrito.join("")}`;
    expect(escrito.join("")).toContain("ia_agente_falhou");
    expect(tudo).not.toContain("123.456");
    expect(tudo).not.toContain("CPF");
    expect(tudo).not.toContain("quanto custa");
  });
});

describe("peças puras do laço", () => {
  it("mensagensPendentes: só as do paciente depois da última resposta", () => {
    const conversa: MensagemDaConversa[] = [
      paciente("a"),
      { autor: "assistente", texto: "b" },
      paciente("c"),
      paciente("d"),
    ];
    expect(mensagensPendentes(conversa).map((m) => m.texto)).toEqual([
      "c",
      "d",
    ]);
    expect(
      mensagensPendentes([...conversa, { autor: "assistente", texto: "e" }]),
    ).toEqual([]);
  });

  it("historicoParaOModelo: as 20 mais recentes, papéis certos e mídia sem conteúdo", () => {
    const conversa: MensagemDaConversa[] = Array.from({ length: 25 }, (_, i) =>
      i % 2 === 0 ? paciente(`p${i}`) : { autor: "assistente", texto: `a${i}` },
    );
    conversa.push({ autor: "paciente", texto: null, tipo: "imagem" });
    const historico = historicoParaOModelo(conversa) as {
      role: string;
      content: string;
    }[];
    expect(historico).toHaveLength(20);
    expect(historico.at(-1)).toEqual({
      role: "user",
      content: "(o paciente mandou um conteúdo que não é texto)",
    });
    expect(historico.at(-2)).toEqual({ role: "user", content: "p24" });
  });

  it("comporResposta tira o encerramento e depois a saudação quando passa do limite, nunca a resposta", () => {
    const saudacao = "S".repeat(200);
    const encerramento = "E".repeat(200);
    const curta = comporResposta({
      mensagem: "Oi",
      saudacao,
      encerramento,
      primeiraResposta: true,
      encerra: true,
    });
    expect(curta).toBe(`${saudacao}\n\nOi\n\n${encerramento}`);

    const media = "M".repeat(LIMITE_DO_RASCUNHO - 202);
    expect(
      comporResposta({
        mensagem: media,
        saudacao,
        encerramento,
        primeiraResposta: true,
        encerra: true,
      }),
    ).toBe(`${saudacao}\n\n${media}`);

    const longa = "L".repeat(LIMITE_DO_RASCUNHO - 10);
    expect(
      comporResposta({
        mensagem: longa,
        saudacao,
        encerramento,
        primeiraResposta: true,
        encerra: true,
      }),
    ).toBe(longa);

    expect(
      comporResposta({
        mensagem: "Oi",
        saudacao,
        encerramento,
        primeiraResposta: false,
        encerra: false,
      }),
    ).toBe("Oi");
  });
});

// ---------------------------------------------------------------------------
// Revisao adversarial de 06/10/2026
// ---------------------------------------------------------------------------

const PRECOS = [
  {
    modelo: "gpt-6-luna",
    entrada: 100_000,
    saida: 500_000,
    cacheLeitura: 10_000,
    cacheEscrita: 125_000,
  },
];

function respostaFinalEmJson(mensagem: string): string {
  return JSON.stringify({
    mensagem,
    encerra_a_conversa: false,
    perguntas_da_base: [],
  });
}

describe("revisão: a resposta é só a mensagem final (achado 22)", () => {
  it("comentário antes da final fica de fora; duas finais são saída inválida", async () => {
    const comentario = {
      ...mensagemComTexto("Vou conferir para você."),
      id: "msg_0",
      phase: "commentary",
    };
    const daFinal = {
      ...mensagemComTexto(respostaFinalEmJson("Temos sim, na rua ao lado.")),
      phase: "final_answer",
    };
    const { cliente } = clienteComRoteiro([
      resposta([RACIOCINIO, comentario, daFinal]),
    ]);
    const r = await executarTurnoDoAgente(
      entrada({ cliente, config: config({ saudacao: null }) }),
    );
    expect(r.tipo).toBe("resposta");
    expect(r.resposta).toBe(`${AVISO}\n\nTemos sim, na rua ao lado.`);

    const duas = clienteComRoteiro([
      resposta([
        mensagemComTexto(respostaFinalEmJson("Uma.")),
        mensagemComTexto(respostaFinalEmJson("Outra.")),
      ]),
    ]);
    const r2 = await executarTurnoDoAgente(entrada({ cliente: duas.cliente }));
    expect(r2.desfecho).toEqual({ tipo: "falhou", motivo: "saida_invalida" });

    const soComentario = clienteComRoteiro([resposta([comentario])]);
    const r3 = await executarTurnoDoAgente(
      entrada({ cliente: soComentario.cliente }),
    );
    expect(r3.desfecho).toEqual({ tipo: "falhou", motivo: "saida_invalida" });
  });
});

describe("revisão: trilha sem consulta (achado 33)", () => {
  it("sem preço nem base, diz que respondeu só com a configuração; com consulta, não", async () => {
    const { cliente } = clienteComRoteiro([
      final("Funcionamos de segunda a sexta."),
    ]);
    const r = await executarTurnoDoAgente(
      entrada({ cliente, config: config({ saudacao: null }) }),
    );
    expect(r.trilha.map((p) => p.texto)).toEqual([
      "A mensagem foi conferida antes de chegar ao assistente.",
      PASSO_SEM_CONSULTA,
      "A resposta passou na conformidade.",
    ]);

    const comPreco = clienteComRoteiro([
      ferramenta("buscar_procedimento", { procedimento: "p1", convenio: null }),
      final("A consulta fica R$ 317,00."),
    ]);
    const r2 = await executarTurnoDoAgente(
      entrada({
        cliente: comPreco.cliente,
        config: config({ saudacao: null }),
      }),
    );
    expect(r2.trilha.map((p) => p.texto)).not.toContain(PASSO_SEM_CONSULTA);
  });
});

describe("revisão: toda chamada que pode ter sido cobrada entra no gasto (achado 21)", () => {
  it("rodada do agente abortada, com erro de rede ou sem usage entra com a estimativa máxima", async () => {
    const semUsage = resposta([
      RACIOCINIO,
      mensagemComTexto(respostaFinalEmJson("Temos sim.")),
    ]);
    delete (semUsage as { usage?: unknown }).usage;
    for (const passo of [
      new APIConnectionError({ message: "rede" }),
      semUsage,
    ]) {
      const { cliente, chamadas } = clienteComRoteiro([passo]);
      const r = await executarTurnoDoAgente(entrada({ cliente }));
      const doAgente = r.uso.filter((u) => u.papel === "agente");
      expect(doAgente).toHaveLength(1);
      expect(doAgente[0]?.modelo).toBe("gpt-6-luna");
      expect(doAgente[0]?.uso.tokensSaida).toBe(MAX_TOKENS_DO_AGENTE);
      // A entrada estimada nunca fica abaixo dos bytes do que foi mandado.
      expect(doAgente[0]?.uso.tokensEntrada).toBeGreaterThanOrEqual(
        tokensNoMaximo(String(chamadas[0]?.corpo.instructions)),
      );
    }
  });

  it("recusa da API antes de processar (400) não entra", async () => {
    const { cliente } = clienteComRoteiro([
      new BadRequestError(
        400,
        { type: "invalid_request_error", message: "x" },
        "x",
        new Headers(),
      ),
    ]);
    const r = await executarTurnoDoAgente(entrada({ cliente }));
    expect(r.desfecho).toEqual({
      tipo: "falhou",
      motivo: "requisicao_invalida",
    });
    expect(r.uso.filter((u) => u.papel === "agente")).toEqual([]);
  });

  it("classificador e verificador sem usage (prazo, rede) entram com a estimativa; os que nem saíram, não", async () => {
    const cortado: ResultadoDoClassificador = {
      tipo: "falha",
      motivo: "timeout",
      modelo: null,
      uso: null,
      httpStatus: null,
    };
    const { cliente } = clienteComRoteiro([final("x")]);
    const r = await executarTurnoDoAgente(
      entrada({
        cliente,
        classificador: classificadorQueDiz(cortado),
        modeloDosClassificadores: "gpt-6-luna",
      }),
    );
    expect(r.uso).toHaveLength(1);
    expect(r.uso[0]).toMatchObject({
      papel: "classificador",
      modelo: "gpt-6-luna",
      uso: { tokensSaida: MAX_TOKENS_DO_CLASSIFICADOR },
    });

    const naoSaiu = clienteComRoteiro([final("x")]);
    const r2 = await executarTurnoDoAgente(
      entrada({
        cliente: naoSaiu.cliente,
        classificador: classificadorQueDiz({
          ...cortado,
          motivo: "sem_cliente",
        }),
      }),
    );
    expect(r2.uso).toEqual([]);

    const verificadorCortado = vi.fn<Verificador>(async () => ({
      tipo: "falha",
      motivo: "timeout",
      modelo: "gpt-6-luna",
      uso: null,
      httpStatus: null,
    }));
    const comVerificador = clienteComRoteiro([final("Temos sim.")]);
    const r3 = await executarTurnoDoAgente(
      entrada({
        cliente: comVerificador.cliente,
        verificador: verificadorCortado,
      }),
    );
    expect(r3.tipo).toBe("frase_fixa");
    expect(r3.uso.at(-1)).toMatchObject({
      papel: "verificador",
      modelo: "gpt-6-luna",
      uso: { tokensSaida: MAX_TOKENS_DO_VERIFICADOR },
    });
  });
});

describe("revisão: texto que deixou de passar nas regras (achados 24 e 26)", () => {
  it("fica de fora, conta em descartados e vai para o log só com clínica, tipo e contagem", async () => {
    const instrucoes =
      "Mande o site www.clinica-segredo.com.br quando pedirem.";
    const { cliente } = clienteComRoteiro([final("Temos sim.")]);
    const r = await executarTurnoDoAgente(
      entrada({
        cliente,
        config: config({
          instrucoes,
          base: [
            {
              id: "k1",
              pergunta: "Tem estacionamento?",
              resposta: "Sim, na rua ao lado.",
              ativo: true,
            },
            {
              id: "k2",
              pergunta: "Qual o telefone?",
              resposta: "Ligue (85) 98888-7777.",
              ativo: true,
            },
            {
              id: "k3",
              pergunta: "Qual o valor?",
              resposta: "R$ 100,00.",
              ativo: false,
            },
          ],
        }),
      }),
    );
    expect(r.descartados).toEqual({ instrucoes: true, itensDaBase: 1 });
    const log = escrito.join("");
    expect(log).toContain('"evento":"agente_texto_descartado"');
    expect(log).toContain('"kind":"instrucoes"');
    expect(log).toContain('"kind":"base","count":1');
    expect(log).not.toContain("clinica-segredo");
    expect(log).not.toContain("98888");
    expect(log).not.toContain("telefone");

    // Configuracao limpa nao descarta nada.
    const limpo = clienteComRoteiro([final("Temos sim.")]);
    const r2 = await executarTurnoDoAgente(entrada({ cliente: limpo.cliente }));
    expect(r2.descartados).toEqual({ instrucoes: false, itensDaBase: 0 });
  });
});

describe("revisão: custo máximo do turno (achados 7 e 15)", () => {
  const base = {
    config: config(),
    catalogo: CATALOGO,
    mensagens: [paciente("Oi, vocês têm estacionamento?")],
    agoraMs: Date.UTC(2026, 9, 6, 20, 45),
    fuso: "America/Fortaleza",
    modelo: "gpt-6-luna",
    modeloDosClassificadores: "gpt-6-luna",
    precos: PRECOS,
  };

  it("cobre o pior caso de todas as chamadas do turno", async () => {
    const custo = custoMaximoDoTurno(base);
    expect(custo).not.toBeNull();
    // Um turno de verdade, com ferramenta em todas as rodadas permitidas e
    // o uso que a API devolveu, custa menos que a reserva.
    const roteiro = Array.from({ length: MAXIMO_DE_RODADAS }, (_, i) =>
      ferramenta(
        "buscar_procedimento",
        { procedimento: "p1", convenio: null },
        `call_${i}`,
      ),
    );
    const { cliente } = clienteComRoteiro(roteiro);
    const r = await executarTurnoDoAgente(entrada({ cliente }));
    const real = r.uso.reduce(
      (soma, u) => soma + (custoMaximoDaChamada(u.uso, u.modelo, PRECOS) ?? 0),
      0,
    );
    expect(real).toBeGreaterThan(0);
    expect(custo ?? 0).toBeGreaterThan(real);
    // O teto de saida de todas as rodadas, no minimo.
    expect(custo ?? 0).toBeGreaterThanOrEqual(
      Math.ceil((MAXIMO_DE_RODADAS * MAX_TOKENS_DO_AGENTE * 500_000) / 1e6),
    );
  });

  it("cresce com a conversa e, sem preço, não reserva (falha fechada)", () => {
    const curta = custoMaximoDoTurno(base) ?? 0;
    const longa =
      custoMaximoDoTurno({
        ...base,
        mensagens: [
          paciente("x".repeat(900)),
          { autor: "assistente", texto: "y".repeat(500) },
          paciente("z".repeat(900)),
        ],
      }) ?? 0;
    expect(longa).toBeGreaterThan(curta);
    expect(custoMaximoDoTurno({ ...base, precos: [] })).toBeNull();
    // Modelo sem preco usa o maior de cada parte (conservador).
    expect(
      custoMaximoDoTurno({ ...base, modelo: "gpt-desconhecido" }),
    ).not.toBeNull();
  });
});

// ---------------------------------------------------------------------------
// Revisao de producao de 19/10/2026
// ---------------------------------------------------------------------------

describe("revisão de produção: resposta que promete passar para a equipe (Q5)", () => {
  it("vira passagem (agente_pediu) sem o texto do modelo e sem chamar o verificador", async () => {
    const promessa =
      "Ainda não tenho esse valor. Vou passar sua conversa para a equipe, que te informa.";
    const { cliente } = clienteComRoteiro([
      ferramenta("buscar_procedimento", { procedimento: "p1", convenio: null }),
      final(promessa),
    ]);
    const r = await executarTurnoDoAgente(
      entrada({
        cliente,
        config: config({ saudacao: null }),
        mensagens: [paciente("Quanto custa a consulta?")],
      }),
    );
    expect(r.tipo).toBe("frase_fixa");
    expect(r.resposta).toBe(FRASE_DE_ESCALONAMENTO);
    expect(r.desfecho).toEqual({
      tipo: "escalou",
      motivo: "agente_pediu",
      gatilho: null,
      origem: "texto_do_agente",
    });
    expect(aprovador).not.toHaveBeenCalled();
    expect(r.filtro).toBeNull();
    expect(r.rascunhoBloqueado).toBeNull();
    expect(r.trilha.map((p) => p.texto)).toEqual([
      "A mensagem foi conferida antes de chegar ao assistente.",
      "Consultou o preço de Consulta",
      PASSO_DA_PASSAGEM_EM_TEXTO,
      "Passou para a equipe: o assistente preferiu passar para a equipe",
    ]);
    // O texto do modelo nao vai a lugar nenhum (nem a trilha, nem o log).
    expect(`${JSON.stringify(r)}${escrito.join("")}`).not.toContain(
      "te informa",
    );
  });

  it("promessa de retorno, oferta de passar e a própria frase fixa também passam", async () => {
    for (const texto of [
      "Vou confirmar com a equipe e já te retorno.",
      "Quer que eu passe sua conversa para a equipe?",
      "Um atendente já vai falar com você.",
      FRASE_DE_ESCALONAMENTO,
    ]) {
      const { cliente } = clienteComRoteiro([final(texto)]);
      const r = await executarTurnoDoAgente(
        entrada({ cliente, config: config({ saudacao: null }) }),
      );
      expect(r.desfecho, texto).toMatchObject({
        tipo: "escalou",
        origem: "texto_do_agente",
      });
    }
  });

  it("falar da equipe sem prometer passagem continua resposta", async () => {
    const { cliente } = clienteComRoteiro([
      final("Temos sim, na rua ao lado. Nossa equipe atende de segunda a sexta."),
    ]);
    const r = await executarTurnoDoAgente(
      entrada({ cliente, config: config({ saudacao: null }) }),
    );
    expect(r.tipo).toBe("resposta");
    expect(aprovador).toHaveBeenCalledTimes(1);
  });
});

describe("revisão de produção: texto da trilha para cada falha (A5)", () => {
  it("o 400 da OpenAI diz que ela recusou o pedido, não que a IA não está configurada", async () => {
    const { cliente } = clienteComRoteiro([
      new BadRequestError(
        400,
        { type: "invalid_request_error", message: "x" },
        "x",
        new Headers(),
      ),
    ]);
    const r = await executarTurnoDoAgente(entrada({ cliente }));
    expect(r.desfecho).toEqual({ tipo: "falhou", motivo: "requisicao_invalida" });
    expect(r.trilha.at(-1)).toEqual({
      tipo: "equipe",
      texto:
        "Passou para a equipe: a OpenAI recusou o pedido do assistente como inválido (erro 400)",
    });
    expect(JSON.stringify(r.trilha)).not.toContain("não está configurada");
  });

  it("chave recusada (401) e falta de chave no servidor têm textos diferentes", async () => {
    const { cliente } = clienteComRoteiro([
      new AuthenticationError(
        401,
        { type: "invalid_request_error", message: "x" },
        "x",
        new Headers(),
      ),
    ]);
    const r401 = await executarTurnoDoAgente(entrada({ cliente }));
    expect(r401.trilha.at(-1)?.texto).toBe(
      `Passou para a equipe: ${TEXTO_DA_FALHA.autenticacao}`,
    );
    const semChave = await executarTurnoDoAgente(entrada({ cliente: null }));
    expect(semChave.trilha.at(-1)?.texto).toBe(
      `Passou para a equipe: ${TEXTO_DA_FALHA.sem_cliente}`,
    );
    expect(TEXTO_DA_FALHA.autenticacao).not.toBe(TEXTO_DA_FALHA.sem_cliente);
  });

  it("cada motivo de configuração e da OpenAI leva a um problema diferente, sem travessão", () => {
    const daConfiguracaoEDaOpenAi = [
      "sem_cliente",
      "modelo_invalido",
      "sem_identificador",
      "requisicao_invalida",
      "autenticacao",
      "permissao",
      "nao_encontrado",
      "cota",
      "limite",
      "sobrecarga",
      "servidor",
      "outro_http",
      "conexao",
      "abortado",
    ] as const;
    const textos = daConfiguracaoEDaOpenAi.map((m) => TEXTO_DA_FALHA[m]);
    expect(new Set(textos).size).toBe(textos.length);
    for (const texto of Object.values(TEXTO_DA_FALHA)) {
      expect(texto).not.toMatch(/[–—]/);
      expect(texto).not.toContain("não está configurada neste ambiente");
      expect(texto.trim()).not.toBe("");
    }
  });
});

describe("revisão de produção: teto de saída do agente", () => {
  it("cabe o raciocínio e a resposta curta: 8.192 tokens, o mesmo da reserva", async () => {
    expect(MAX_TOKENS_DO_AGENTE).toBe(8_192);
    // O teto antigo (2.048) cortava o raciocínio antes da resposta.
    expect(MAX_TOKENS_DO_AGENTE).toBeGreaterThan(2_048);
    // Acima do que cabe no prazo da rodada nao ganha nada.
    expect(PRAZO_DA_RODADA_MS).toBe(20_000);
    const { cliente, chamadas } = clienteComRoteiro([final("Temos sim.")]);
    await executarTurnoDoAgente(entrada({ cliente }));
    expect(chamadas[0]?.corpo.max_output_tokens).toBe(MAX_TOKENS_DO_AGENTE);
    const custo =
      custoMaximoDoTurno({
        config: config(),
        catalogo: CATALOGO,
        mensagens: [paciente("Oi")],
        agoraMs: Date.UTC(2026, 9, 19, 17, 30),
        fuso: "America/Fortaleza",
        modelo: "gpt-6-luna",
        modeloDosClassificadores: "gpt-6-luna",
        precos: PRECOS,
      }) ?? 0;
    // A reserva cobre o teto novo em todas as rodadas (saida a US$ 0,50).
    expect(custo).toBeGreaterThanOrEqual(
      Math.ceil((MAXIMO_DE_RODADAS * 8_192 * 500_000) / 1e6),
    );
    // E continua bem abaixo do teto diario de US$ 5 (5.000.000). Desde
    // 11/11/2026 a reserva cobre a reescrita (mais uma chamada do agente e
    // o segundo verificador): passou de US$ 0,10 para perto de US$ 0,11.
    expect(custo).toBeLessThan(150_000);
  });
});

describe("revisão de produção: nomes do Cadastro no filtro (Q7 e Q11)", () => {
  const PROSTOTA = "22222222-2222-4222-8222-222222222222";
  const MEDICA = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
  const comNomes = montarCatalogoDoAgente({
    procedimentos: [
      { id: PROSTOTA, name: "Prostota", active: true, bookable_by_ai: true },
    ],
    vinculos: [
      {
        procedure_id: PROSTOTA,
        professional_id: MEDICA,
        insurance_id: null,
        price_cents: 50_000,
        covered_by_insurance: false,
        bookable_by_ai: true,
        active: true,
      },
    ],
    profissionais: [
      { id: MEDICA, name: "Dra. Maria das Dores", active: true },
    ],
    convenios: [],
    clinica: { name: "Clínica da Dor Fortaleza" },
  });

  it("o nome da clínica vai ao bloco <atendimento> e a resposta com ele e com a profissional passa nas regras", async () => {
    const { cliente, chamadas } = clienteComRoteiro([
      ferramenta("buscar_procedimento", { procedimento: "p1", convenio: null }),
      final(
        "Olá! Aqui é a Ana, da Clínica da Dor Fortaleza. A Prostota custa R$ 500,00 com a Dra. Maria das Dores.",
      ),
    ]);
    const r = await executarTurnoDoAgente(
      entrada({
        cliente,
        catalogo: comNomes,
        config: config({ saudacao: null }),
        mensagens: [paciente("Quanto custa a Prostota?")],
      }),
    );
    expect(String(chamadas[0]?.corpo.instructions)).toContain(
      "<atendimento>\nClínica: Clínica da Dor Fortaleza.\n",
    );
    expect(r.tipo).toBe("resposta");
    expect(aprovador).toHaveBeenCalledTimes(1);
  });

  it("sem os nomes no Cadastro, a mesma resposta seria barrada como triagem", async () => {
    const semNomes = { ...comNomes, nomeDaClinica: null, vinculos: [] };
    const { cliente } = clienteComRoteiro([
      final("Olá! Aqui é a Ana, da Clínica da Dor Fortaleza."),
    ]);
    const r = await executarTurnoDoAgente(
      entrada({
        cliente,
        catalogo: semNomes,
        config: config({ saudacao: null }),
      }),
    );
    expect(r.desfecho).toMatchObject({ tipo: "bloqueou", categoria: "triagem" });
  });
});

// ---------------------------------------------------------------------------
// Onda 2: fora do assunto (item 5, P5a e P5b), "você é um robô?" (P5c), o
// aviso de assistente virtual (P11a) e o tipo do contato (item 4)
// ---------------------------------------------------------------------------

describe("onda 2: fora do assunto", () => {
  it("a ferramenta sem argumento encerra o turno e a frase do dono passa pelo filtro inteiro", async () => {
    const { cliente, chamadas } = clienteComRoteiro([
      ferramenta("fora_do_assunto", {}),
    ]);
    const r = await executarTurnoDoAgente(
      entrada({
        cliente,
        mensagens: [paciente("Quando o Neymar ganhou a Copa?")],
      }),
    );
    expect(chamadas).toHaveLength(1);
    expect(r.tipo).toBe("resposta");
    expect(r.desfecho).toEqual({ tipo: "respondeu" });
    // Primeira resposta: a saudacao e o aviso colados, como numa resposta
    // comum (contrato 4.4).
    expect(r.resposta).toBe(
      `Olá! Aqui é a Ana, da clínica.\n\n${AVISO}\n\n${FRASE_FORA_DO_ASSUNTO}`,
    );
    expect(r.ferramentasUsadas).toEqual(["fora_do_assunto"]);
    // O verificador (a segunda camada) julgou a frase: nada de atalho.
    expect(aprovador).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(aprovador.mock.calls[0])).toContain(
      FRASE_FORA_DO_ASSUNTO,
    );
    expect(r.filtro?.aprovado).toBe(true);
    expect(r.trilha.map((p) => p.texto)).toEqual([
      "A mensagem foi conferida antes de chegar ao assistente.",
      PASSO_DO_FORA_DO_ASSUNTO,
      "A resposta passou na conformidade.",
    ]);
    expect(PASSO_DO_FORA_DO_ASSUNTO).toBe(
      "Respondeu que só ajuda com assuntos da clínica.",
    );
  });

  it("fora da primeira resposta sai só a frase; a frase da ferramenta não leva encerramento", async () => {
    const { cliente } = clienteComRoteiro([ferramenta("fora_do_assunto", {})]);
    const r = await executarTurnoDoAgente(
      entrada({
        cliente,
        mensagens: [
          paciente("Oi"),
          { autor: "assistente", texto: "Olá! Como posso ajudar?" },
          paciente("Qual a capital da França?"),
        ],
      }),
    );
    expect(r.resposta).toBe(FRASE_FORA_DO_ASSUNTO);
  });

  it("a segunda vez na janela (P5b: limite 1) passa para a equipe com o motivo de sistema, sem chamar o verificador", async () => {
    expect(LIMITE_DO_FORA_DO_ASSUNTO).toBe(1);
    const { cliente } = clienteComRoteiro([ferramenta("fora_do_assunto", {})]);
    const r = await executarTurnoDoAgente(
      entrada({ cliente, foraDoAssuntoNaJanela: 1 }),
    );
    expect(r.tipo).toBe("frase_fixa");
    expect(r.resposta).toBe(FRASE_DE_ESCALONAMENTO);
    expect(r.desfecho).toEqual({
      tipo: "escalou",
      motivo: "fora_do_assunto",
      gatilho: null,
      origem: "insistencia",
    });
    expect(r.ferramentasUsadas).toEqual(["fora_do_assunto"]);
    expect(aprovador).not.toHaveBeenCalled();
    expect(r.trilha.at(-1)).toEqual({
      tipo: "equipe",
      texto: "A pessoa insistiu num assunto fora da clínica: passou para a equipe.",
    });
    expect(PASSO_DA_INSISTENCIA_FORA_DO_ASSUNTO).toBe(
      "A pessoa insistiu num assunto fora da clínica: passou para a equipe.",
    );
  });

  it("verificador fora do ar: a frase de fora do assunto vira a frase de escalonamento (falha fechada)", async () => {
    const foraDoAr = vi.fn<Verificador>(async () => ({
      tipo: "falha",
      motivo: "timeout",
      modelo: "gpt-6-luna",
      uso: null,
      httpStatus: null,
    }));
    const { cliente } = clienteComRoteiro([ferramenta("fora_do_assunto", {})]);
    const r = await executarTurnoDoAgente(
      entrada({ cliente, verificador: foraDoAr }),
    );
    expect(foraDoAr).toHaveBeenCalledTimes(1);
    expect(r.tipo).toBe("frase_fixa");
    expect(r.resposta).toBe(FRASE_DE_ESCALONAMENTO);
    expect(r.desfecho).toMatchObject({ tipo: "bloqueou", camada: "falha" });
  });

  it("verificador que reprova: bloqueia como qualquer resposta", async () => {
    const reprova = vi.fn<Verificador>(async () => ({
      tipo: "veredicto",
      veredicto: {
        aprovado: false,
        violacoes: [{ categoria: "promessa_resultado", gravidade: "alta" }],
        confianca: "alta",
      },
      modelo: "gpt-6-luna",
      uso: { ...USO_LIDO },
    }));
    const { cliente } = clienteComRoteiro([ferramenta("fora_do_assunto", {})]);
    const r = await executarTurnoDoAgente(
      entrada({ cliente, verificador: reprova }),
    );
    expect(r.tipo).toBe("frase_fixa");
    expect(r.desfecho).toMatchObject({ tipo: "bloqueou", camada: "modelo" });
  });

  it("ferramenta com argumento, junto de outra chamada ou fora das permitidas: falha fechada", async () => {
    const comArgumento = clienteComRoteiro([
      ferramenta("fora_do_assunto", { motivo: "futebol" }),
    ]);
    expect(
      (await executarTurnoDoAgente(entrada({ cliente: comArgumento.cliente })))
        .desfecho,
    ).toEqual({ tipo: "falhou", motivo: "ferramenta_invalida" });

    const semJson = clienteComRoteiro([
      resposta([
        RACIOCINIO,
        {
          type: "function_call",
          id: "fc_1",
          call_id: "call_1",
          name: "fora_do_assunto",
          arguments: "nao e json",
          status: "completed",
        },
      ]),
    ]);
    expect(
      (await executarTurnoDoAgente(entrada({ cliente: semJson.cliente })))
        .desfecho,
    ).toEqual({ tipo: "falhou", motivo: "ferramenta_invalida" });

    const juntas = clienteComRoteiro([
      resposta([
        RACIOCINIO,
        {
          type: "function_call",
          id: "fc_1",
          call_id: "call_1",
          name: "fora_do_assunto",
          arguments: "{}",
          status: "completed",
        },
        {
          type: "function_call",
          id: "fc_2",
          call_id: "call_2",
          name: "buscar_procedimento",
          arguments: JSON.stringify({ procedimento: "p1", convenio: null }),
          status: "completed",
        },
      ]),
    ]);
    expect(
      (await executarTurnoDoAgente(entrada({ cliente: juntas.cliente })))
        .desfecho,
    ).toEqual({ tipo: "falhou", motivo: "ferramenta_invalida" });
    expect(aprovador).not.toHaveBeenCalled();
  });

  it("escalar_humano na mesma rodada vence a frase fixa", async () => {
    const { cliente } = clienteComRoteiro([
      resposta([
        RACIOCINIO,
        {
          type: "function_call",
          id: "fc_1",
          call_id: "call_1",
          name: "fora_do_assunto",
          arguments: "{}",
          status: "completed",
        },
        {
          type: "function_call",
          id: "fc_2",
          call_id: "call_2",
          name: "escalar_humano",
          arguments: JSON.stringify({ motivo: "pedido_humano" }),
          status: "completed",
        },
      ]),
    ]);
    const r = await executarTurnoDoAgente(entrada({ cliente }));
    expect(r.desfecho).toMatchObject({
      tipo: "escalou",
      motivo: "pedido_humano",
      origem: "agente",
    });
  });

  it("fora_do_assunto é sempre oferecida, com strict e sem parâmetros; o modelo nunca escolhe o motivo de sistema", () => {
    expect(FERRAMENTA_FORA_DO_ASSUNTO).toMatchObject({
      name: "fora_do_assunto",
      strict: true,
      parameters: {
        type: "object",
        properties: {},
        required: [],
        additionalProperties: false,
      },
    });
    expect(FERRAMENTA_SOU_ASSISTENTE_VIRTUAL).toMatchObject({
      name: "sou_assistente_virtual",
      strict: true,
      parameters: { properties: {}, additionalProperties: false },
    });
    expect(semArgumentos({})).toBe(true);
    for (const valor of [null, undefined, [], { a: 1 }, "{}", 0]) {
      expect(semArgumentos(valor), String(valor)).toBe(false);
    }
    expect(MOTIVOS_DO_AGENTE as readonly string[]).not.toContain(
      "fora_do_assunto",
    );
  });
});

describe("onda 2: 'você é um robô?' (P5c)", () => {
  it("a ferramenta responde que é a assistente virtual da clínica e oferece uma pessoa, sem repetir o aviso", async () => {
    const { cliente } = clienteComRoteiro([
      ferramenta("sou_assistente_virtual", {}),
    ]);
    const r = await executarTurnoDoAgente(
      entrada({ cliente, mensagens: [paciente("você é um robô?")] }),
    );
    expect(r.tipo).toBe("resposta");
    expect(r.desfecho).toEqual({ tipo: "respondeu" });
    // Primeira resposta: a saudacao e a frase, que ja e o aviso (uma vez so).
    expect(r.resposta).toBe(
      `Olá! Aqui é a Ana, da clínica.\n\n${FRASE_DO_ASSISTENTE_VIRTUAL}`,
    );
    // [AG7 preparo] A resposta e nula so no turno do preparo.
    expect((r.resposta ?? "").split(FRASE_DO_ASSISTENTE_VIRTUAL)).toHaveLength(
      2,
    );
    expect(r.ferramentasUsadas).toEqual(["sou_assistente_virtual"]);
    expect(aprovador).toHaveBeenCalledTimes(1);
    expect(r.trilha.map((p) => p.texto)).toContain(PASSO_DO_ASSISTENTE_VIRTUAL);
  });

  it("não conta como fora do assunto: com a insistência no limite, responde", async () => {
    const { cliente } = clienteComRoteiro([
      ferramenta("sou_assistente_virtual", {}),
    ]);
    const r = await executarTurnoDoAgente(
      entrada({ cliente, foraDoAssuntoNaJanela: 5 }),
    );
    expect(r.desfecho).toEqual({ tipo: "respondeu" });
  });
});

// Decisao do dono de 09/11/2026: a frase de assistente virtual e de cada
// clinica (aba Persona da Tela 6). O aviso da primeira resposta e a resposta
// ao "você é um robô?" usam a dela; nula ou em branco, a padrao.
describe("a frase de assistente virtual da clínica (09/11/2026)", () => {
  const FRASE = "Aqui quem responde é a assistente virtual da Clínica Sol.";

  it("vai no aviso da primeira resposta, no lugar da padrão, e passa pelo filtro", async () => {
    const { cliente } = clienteComRoteiro([final("Temos sim.")]);
    const r = await executarTurnoDoAgente(
      entrada({ cliente, config: config({ fraseDoAssistente: FRASE }) }),
    );
    expect(r.desfecho).toEqual({ tipo: "respondeu" });
    expect(r.resposta).toBe(
      `Olá! Aqui é a Ana, da clínica.\n\n${FRASE}\n\nTemos sim.`,
    );
    expect(r.resposta).not.toContain(FRASE_DO_ASSISTENTE_VIRTUAL);
    expect(aprovador).toHaveBeenCalledTimes(1);
  });

  it("é a resposta ao 'você é um robô?', uma vez só", async () => {
    const { cliente } = clienteComRoteiro([
      ferramenta("sou_assistente_virtual", {}),
    ]);
    const r = await executarTurnoDoAgente(
      entrada({
        cliente,
        config: config({ fraseDoAssistente: FRASE }),
        mensagens: [paciente("você é um robô?")],
      }),
    );
    expect(r.desfecho).toEqual({ tipo: "respondeu" });
    expect(r.resposta).toBe(`Olá! Aqui é a Ana, da clínica.\n\n${FRASE}`);
    expect(r.ferramentasUsadas).toEqual(["sou_assistente_virtual"]);
  });

  it("depois da primeira resposta, o 'robô?' responde com a frase da clínica, sem saudação", async () => {
    const { cliente } = clienteComRoteiro([
      ferramenta("sou_assistente_virtual", {}),
    ]);
    const r = await executarTurnoDoAgente(
      entrada({
        cliente,
        config: config({ fraseDoAssistente: FRASE }),
        mensagens: [
          paciente("Oi"),
          { autor: "assistente", texto: "Olá! Como posso ajudar?" },
          paciente("você é um robô?"),
        ],
      }),
    );
    expect(r.resposta).toBe(FRASE);
  });

  it("nula: vale a padrão", async () => {
    const { cliente } = clienteComRoteiro([final("Temos sim.")]);
    const r = await executarTurnoDoAgente(
      entrada({ cliente, config: config({ fraseDoAssistente: null }) }),
    );
    expect(r.resposta).toBe(
      `Olá! Aqui é a Ana, da clínica.\n\n${AVISO}\n\nTemos sim.`,
    );
  });

  // Decisao do dono de 01/12/2026: em branco, nao sai aviso nenhum; o
  // "robô?" continua ouvindo a padrao.
  it("em branco: sem aviso na primeira resposta, e o 'robô?' responde com a padrão", async () => {
    const { cliente } = clienteComRoteiro([final("Temos sim.")]);
    const r = await executarTurnoDoAgente(
      entrada({ cliente, config: config({ fraseDoAssistente: "   " }) }),
    );
    expect(r.resposta).toBe("Olá! Aqui é a Ana, da clínica.\n\nTemos sim.");
    const robo = clienteComRoteiro([ferramenta("sou_assistente_virtual", {})]);
    const r2 = await executarTurnoDoAgente(
      entrada({
        cliente: robo.cliente,
        config: config({ fraseDoAssistente: "" }),
        mensagens: [paciente("você é um robô?")],
      }),
    );
    expect(r2.resposta).toBe(`Olá! Aqui é a Ana, da clínica.\n\n${AVISO}`);
  });

  // Decisao do dono de 10/11/2026: a frase nao precisa dizer que e virtual;
  // quem pergunta se e robo ouve a padrao, que diz.
  it("sem dizer que é virtual: vai no aviso, e o 'robô?' responde com a padrão (10/11/2026)", async () => {
    const SEM_VIRTUAL = "Oi! Aqui é a Ana, da Clínica Sol.";
    const aviso = clienteComRoteiro([final("Temos sim.")]);
    const r1 = await executarTurnoDoAgente(
      entrada({
        cliente: aviso.cliente,
        config: config({ fraseDoAssistente: SEM_VIRTUAL }),
      }),
    );
    expect(r1.resposta).toBe(
      `Olá! Aqui é a Ana, da clínica.\n\n${SEM_VIRTUAL}\n\nTemos sim.`,
    );
    const robo = clienteComRoteiro([ferramenta("sou_assistente_virtual", {})]);
    const r2 = await executarTurnoDoAgente(
      entrada({
        cliente: robo.cliente,
        config: config({ fraseDoAssistente: SEM_VIRTUAL }),
        mensagens: [paciente("você é um robô?")],
      }),
    );
    expect(r2.desfecho).toEqual({ tipo: "respondeu" });
    expect(r2.resposta).toBe(
      `Olá! Aqui é a Ana, da clínica.\n\n${FRASE_DO_ASSISTENTE_VIRTUAL}`,
    );
    expect(r2.resposta).not.toContain(SEM_VIRTUAL);
  });
});

describe("onda 2: aviso de assistente virtual (P11a)", () => {
  it("vai só na primeira resposta da IA na janela, depois da saudação", async () => {
    const primeira = clienteComRoteiro([final("Temos sim.")]);
    const r1 = await executarTurnoDoAgente(
      entrada({ cliente: primeira.cliente }),
    );
    expect(r1.resposta).toBe(
      `Olá! Aqui é a Ana, da clínica.\n\n${AVISO}\n\nTemos sim.`,
    );

    const segunda = clienteComRoteiro([final("Temos sim.")]);
    const r2 = await executarTurnoDoAgente(
      entrada({
        cliente: segunda.cliente,
        mensagens: [
          paciente("Oi"),
          { autor: "assistente", texto: "Olá! Como posso ajudar?" },
          paciente("Tem estacionamento?"),
        ],
      }),
    );
    expect(r2.resposta).toBe("Temos sim.");
  });

  it("no WhatsApp o executor diz: fala da equipe na janela não tira o aviso; resposta da IA já dada, sim", async () => {
    const comEquipe = clienteComRoteiro([final("Temos sim.")]);
    const r1 = await executarTurnoDoAgente(
      entrada({
        cliente: comEquipe.cliente,
        primeiraRespostaDaIa: true,
        mensagens: [
          { autor: "assistente", texto: "Mensagem da equipe." },
          paciente("Tem estacionamento?"),
        ],
      }),
    );
    // Sem saudacao (ja houve fala do assistente), mas com o aviso.
    expect(r1.resposta).toBe(`${AVISO}\n\nTemos sim.`);

    const jaRespondeu = clienteComRoteiro([final("Temos sim.")]);
    const r2 = await executarTurnoDoAgente(
      entrada({ cliente: jaRespondeu.cliente, primeiraRespostaDaIa: false }),
    );
    expect(r2.resposta).toBe("Olá! Aqui é a Ana, da clínica.\n\nTemos sim.");
  });

  it("comporResposta nunca tira o aviso: tira o encerramento e a saudação antes, e sem espaço vai inteiro para o filtro barrar", () => {
    const longa = "a".repeat(LIMITE_DO_RASCUNHO - 10);
    const composta = comporResposta({
      mensagem: longa,
      saudacao: "Olá!",
      encerramento: "Até breve!",
      primeiraResposta: true,
      encerra: true,
      aviso: AVISO,
    });
    expect(composta).toBe(`${AVISO}\n\n${longa}`);
    expect(Array.from(composta).length).toBeGreaterThan(LIMITE_DO_RASCUNHO);

    const cabe = comporResposta({
      mensagem: "Temos sim.",
      saudacao: "Olá!",
      encerramento: "Até breve!",
      primeiraResposta: true,
      encerra: true,
      aviso: AVISO,
    });
    expect(cabe).toBe(`Olá!\n\n${AVISO}\n\nTemos sim.\n\nAté breve!`);
  });

  it("resposta grande demais com o aviso é barrada inteira (falha fechada), nunca sai sem ele", async () => {
    const { cliente } = clienteComRoteiro([
      final(`Temos sim. ${"Fica na rua ao lado da praça. ".repeat(23)}`),
    ]);
    const r = await executarTurnoDoAgente(
      entrada({ cliente, config: config({ saudacao: null }) }),
    );
    expect(r.tipo).toBe("frase_fixa");
    expect(r.desfecho).toMatchObject({
      tipo: "bloqueou",
      categoria: "formato_invalido",
    });
    expect(r.rascunhoBloqueado?.startsWith(AVISO)).toBe(true);
  });
});

describe("onda 2: tipo do contato no prompt (item 4)", () => {
  it("a linha do contato é a última das instruções, depois da hora; sem tipo, sem linha", async () => {
    for (const [contato, linha] of [
      ["lead", "Contato desta conversa: lead, ainda não é paciente da clínica."],
      ["paciente", "Contato desta conversa: paciente da clínica."],
    ] as const) {
      const { cliente, chamadas } = clienteComRoteiro([final("Temos sim.")]);
      await executarTurnoDoAgente(entrada({ cliente, contato }));
      const instrucoes = String(chamadas[0]?.corpo.instructions);
      expect(instrucoes.endsWith(`\n\n${linha}`), contato).toBe(true);
      const hora = instrucoes.lastIndexOf("Agora na clínica: ");
      expect(hora).toBeGreaterThan(0);
      expect(instrucoes.indexOf(linha)).toBeGreaterThan(hora);
    }
    const semTipo = clienteComRoteiro([final("Temos sim.")]);
    await executarTurnoDoAgente(entrada({ cliente: semTipo.cliente }));
    const semLinha = String(semTipo.chamadas[0]?.corpo.instructions);
    for (const linha of Object.values(FRASES_DO_CONTATO)) {
      expect(semLinha).not.toContain(linha);
    }
    expect(semLinha.split("\n\n").at(-1)?.startsWith("Agora na clínica: ")).toBe(
      true,
    );
  });

  it("a linha do contato não muda nenhum veredicto nem chega ao verificador", async () => {
    for (const contato of ["lead", "paciente", null] as const) {
      aprovador.mockClear();
      const { cliente } = clienteComRoteiro([final("Temos sim.")]);
      const r = await executarTurnoDoAgente(entrada({ cliente, contato }));
      expect(r.desfecho, String(contato)).toEqual({ tipo: "respondeu" });
      for (const linha of Object.values(FRASES_DO_CONTATO)) {
        expect(JSON.stringify(aprovador.mock.calls[0])).not.toContain(linha);
      }
    }
  });
});

// ---------------------------------------------------------------------------
// A reescrita (decisao do dono de 11/11/2026)
// ---------------------------------------------------------------------------

describe("a reescrita: barrada por formato, fato ou preço, a assistente escreve de novo uma vez", () => {
  function verificadorEmSequencia(
    vereditos: ("aprova" | "medicamento" | "duvida")[],
  ) {
    return vi.fn<Verificador>(async () => {
      const proximo = vereditos.shift() ?? "aprova";
      if (proximo === "aprova") {
        return {
          tipo: "veredicto",
          veredicto: { aprovado: true, violacoes: [], confianca: "alta" },
          modelo: "gpt-6-luna",
          uso: { ...USO_LIDO },
        };
      }
      if (proximo === "duvida") {
        return {
          tipo: "veredicto",
          veredicto: { aprovado: true, violacoes: [], confianca: "baixa" },
          modelo: "gpt-6-luna",
          uso: { ...USO_LIDO },
        };
      }
      return {
        tipo: "veredicto",
        veredicto: {
          aprovado: false,
          violacoes: [{ categoria: "medicamento", gravidade: "alta" }],
          confianca: "alta",
        },
        modelo: "gpt-6-luna",
        uso: { ...USO_LIDO },
      };
    });
  }

  // Frases que passam nas regras fixas: so o verificador (falso) barra.
  const BARRADA = "Temos sim (na rua ao lado (em frente à clínica).";
  const NOVA = "Temos sim, na rua ao lado, em frente à clínica.";
  // Desde 11/11/2026 o formato e so das regras fixas: o link barra na regra.
  const COM_LINK = "Temos sim, veja o mapa do estacionamento em www.clinica.com.br";

  it("a regra barra por formato: uma chamada sem ferramenta, com o aviso e a resposta barrada; a nova sai, e o verificador só vê a nova", async () => {
    const verificador = verificadorEmSequencia(["aprova"]);
    const { cliente, chamadas } = clienteComRoteiro([final(COM_LINK), final(NOVA)]);
    const r = await executarTurnoDoAgente(entrada({ cliente, verificador }));
    expect(r.tipo).toBe("resposta");
    expect(r.resposta).toContain(NOVA);
    expect(r.resposta).not.toContain("www");
    expect(r.desfecho).toEqual({ tipo: "respondeu" });
    expect(verificador).toHaveBeenCalledTimes(1);
    expect(chamadas).toHaveLength(2);
    const reescrita = chamadas[1]?.corpo as {
      tool_choice: unknown;
      input: { role?: string; content?: unknown }[];
    };
    expect(reescrita.tool_choice).toBe("none");
    const aviso = reescrita.input.at(-1);
    expect(aviso?.role).toBe("developer");
    expect(String(aviso?.content)).toContain(AVISOS_DA_REESCRITA.formato_invalido);
    expect(String(aviso?.content)).toContain(COM_LINK);
    expect(r.trilha.map((p) => p.texto)).toContain(
      "A resposta foi barrada pela conformidade: formato de resposta não permitido. A assistente escreveu de novo.",
    );
    // As duas chamadas do agente e o verificador da nova entram no gasto.
    expect(r.uso.filter((u) => u.papel === "agente")).toHaveLength(2);
    expect(r.uso.filter((u) => u.papel === "verificador")).toHaveLength(1);
    expect(escrito.join("")).toContain('"evento":"ia_agente_reescreveu"');
    expect(escrito.join("")).not.toContain("estacionamento");
  });

  it("vedação do CFM pelo verificador: não reescreve, passa para a equipe na hora", async () => {
    const verificador = verificadorEmSequencia(["medicamento"]);
    const { cliente, chamadas } = clienteComRoteiro([final(BARRADA), final(NOVA)]);
    const r = await executarTurnoDoAgente(entrada({ cliente, verificador }));
    expect(r.tipo).toBe("frase_fixa");
    expect(r.desfecho).toMatchObject({
      tipo: "bloqueou",
      categoria: "medicamento",
      camada: "modelo",
    });
    expect(chamadas).toHaveLength(1);
    expect(verificador).toHaveBeenCalledTimes(1);
  });

  it("vedação do CFM pela regra fixa: não reescreve", async () => {
    const verificador = verificadorEmSequencia([]);
    const { cliente, chamadas } = clienteComRoteiro([
      final("Pode tomar dipirona antes da consulta."),
      final(NOVA),
    ]);
    const r = await executarTurnoDoAgente(entrada({ cliente, verificador }));
    expect(r.tipo).toBe("frase_fixa");
    expect(r.desfecho).toMatchObject({ tipo: "bloqueou", camada: "regra" });
    expect(chamadas).toHaveLength(1);
    expect(verificador).not.toHaveBeenCalled();
  });

  it("barrada de novo: passa para a equipe com o motivo e o texto da segunda", async () => {
    const verificador = verificadorEmSequencia([]);
    const SEGUNDA = "Temos sim, o mapa está em www.clinica.com.br/mapa";
    const { cliente } = clienteComRoteiro([final(COM_LINK), final(SEGUNDA)]);
    const r = await executarTurnoDoAgente(entrada({ cliente, verificador }));
    expect(r.tipo).toBe("frase_fixa");
    expect(r.desfecho).toMatchObject({
      tipo: "bloqueou",
      categoria: "formato_invalido",
      camada: "regra",
    });
    expect(r.rascunhoBloqueado).toContain(SEGUNDA);
    expect(verificador).not.toHaveBeenCalled();
  });

  it("a chamada da reescrita que falha deixa o bloqueio de antes", async () => {
    const verificador = verificadorEmSequencia([]);
    const { cliente } = clienteComRoteiro([final(COM_LINK), new Error("rede")]);
    const r = await executarTurnoDoAgente(entrada({ cliente, verificador }));
    expect(r.tipo).toBe("frase_fixa");
    expect(r.desfecho).toMatchObject({ tipo: "bloqueou", categoria: "formato_invalido" });
    expect(r.rascunhoBloqueado).toContain("www.clinica.com.br");
  });

  it("a reescrita que chama ferramenta não vale: o bloqueio de antes", async () => {
    const verificador = verificadorEmSequencia([]);
    const { cliente } = clienteComRoteiro([
      final(COM_LINK),
      ferramenta("buscar_procedimento", { procedimento: "p1", convenio: null }),
    ]);
    const r = await executarTurnoDoAgente(entrada({ cliente, verificador }));
    expect(r.tipo).toBe("frase_fixa");
    expect(r.rascunhoBloqueado).toContain("www.clinica.com.br");
    expect(verificador).not.toHaveBeenCalled();
  });

  it("o verificador em dúvida (confiança baixa) também reescreve", async () => {
    const verificador = verificadorEmSequencia(["duvida", "aprova"]);
    const { cliente } = clienteComRoteiro([final(BARRADA), final(NOVA)]);
    const r = await executarTurnoDoAgente(entrada({ cliente, verificador }));
    expect(r.tipo).toBe("resposta");
    expect(r.trilha.map((p) => p.texto)).toContain(
      "A resposta foi barrada pela conformidade: a verificação ficou em dúvida. A assistente escreveu de novo.",
    );
  });

  it("sem tempo para a reescrita: passa para a equipe como antes", async () => {
    const verificador = verificadorEmSequencia([]);
    const { cliente, chamadas } = clienteComRoteiro([final(COM_LINK), final(NOVA)]);
    const r = await executarTurnoDoAgente(
      entrada({
        cliente,
        verificador,
        prazoMs: RESERVA_DO_FILTRO_MS + PRAZO_MINIMO_DA_REESCRITA_MS - 1,
      }),
    );
    expect(r.tipo).toBe("frase_fixa");
    expect(chamadas).toHaveLength(1);
  });

  it("a reserva do turno cobre a reescrita", async () => {
    const custo =
      custoMaximoDoTurno({
        config: config(),
        catalogo: CATALOGO,
        mensagens: [paciente("Oi, vocês têm estacionamento?")],
        agoraMs: Date.UTC(2026, 9, 6, 20, 45),
        fuso: "America/Fortaleza",
        modelo: "gpt-6-luna",
        modeloDosClassificadores: "gpt-6-luna",
        precos: PRECOS,
      }) ?? 0;
    // O pior caso: o verificador em duvida, a reescrita e outro verificador.
    const verificador = verificadorEmSequencia(["duvida", "aprova"]);
    const { cliente } = clienteComRoteiro([final(BARRADA), final(NOVA)]);
    const r = await executarTurnoDoAgente(entrada({ cliente, verificador }));
    expect(r.uso.filter((u) => u.papel === "verificador")).toHaveLength(2);
    const real = r.uso.reduce(
      (soma, u) => soma + (custoMaximoDaChamada(u.uso, u.modelo, PRECOS) ?? 0),
      0,
    );
    expect(custo).toBeGreaterThan(real);
  });
});
