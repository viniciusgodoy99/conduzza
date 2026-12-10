import { beforeEach, describe, expect, it, vi } from "vitest";

// Server Actions da aba Integracoes (pedido do dono de 10/12/2026): a
// credencial e testada ANTES de gravar, vive so na tabela de segredo (pelo
// cliente de servico) e nunca volta; a clinica e sempre a da sessao; os
// vinculos vao pela sessao (a RLS e o gatilho conferem de novo).

const CLINICA = "0a0a0a0a-0000-4000-8000-00000000000a";
const EU = "7b7b7b7b-0000-4000-8000-000000000001";
const LOCAL = "3d3d3d3d-0000-4000-8000-000000000001";
const OUTRO = "3d3d3d3d-0000-4000-8000-000000000002";

type Op = {
  por: "sessao" | "servico";
  tabela: string;
  tipo: "select" | "insert" | "update" | "upsert" | "delete";
  valores?: unknown;
  opcoes?: unknown;
  filtros: [string, string, unknown][];
};
type Resposta = { data: unknown; error: unknown };

const estado = {
  ops: [] as Op[],
  responder: (op: Op): Resposta => {
    void op;
    return { data: null, error: null };
  },
  papel: "admin" as string,
  comSessao: true,
};

function construtor(por: Op["por"], tabela: string) {
  const op: Op = { por, tabela, tipo: "select", filtros: [] };
  const resolver = async (): Promise<Resposta> => {
    estado.ops.push(op);
    return estado.responder(op);
  };
  const muda = (tipo: Op["tipo"]) => (valores?: unknown, opcoes?: unknown) => {
    op.tipo = tipo;
    op.valores = valores;
    op.opcoes = opcoes;
    return api;
  };
  const filtro = (nome: string) => (coluna: string, valor?: unknown) => {
    op.filtros.push([nome, coluna, valor]);
    return api;
  };
  const api = {
    select: () => api,
    insert: muda("insert"),
    update: muda("update"),
    upsert: muda("upsert"),
    delete: muda("delete"),
    eq: filtro("eq"),
    in: filtro("in"),
    order: () => api,
    maybeSingle: resolver,
    then: (ok: (r: Resposta) => unknown, falha?: (e: unknown) => unknown) =>
      resolver().then(ok, falha),
  };
  return api;
}

const cliente = vi.hoisted(() => ({
  testar: vi.fn(),
  unidades: vi.fn(),
  profissionais: vi.fn(),
  procedimentos: vi.fn(),
  convenios: vi.fn(),
  credenciais: [] as unknown[],
}));

vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("@/lib/log", () => ({
  log: { info: () => undefined, warn: () => undefined, error: () => undefined },
}));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    from: (tabela: string) => construtor("sessao", tabela),
  }),
}));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (tabela: string) => construtor("servico", tabela),
  }),
}));
vi.mock("@/lib/auth/active-clinic", () => ({
  getSessionContext: async () =>
    estado.comSessao
      ? {
          userId: EU,
          active: { clinicId: CLINICA, role: estado.papel, status: "ativo" },
        }
      : null,
}));
vi.mock("@/lib/integrations/agenda-externa", () => ({
  criarClienteDaAgenda: (credenciais: unknown) => {
    cliente.credenciais.push(credenciais);
    return {
      testarConexao: cliente.testar,
      listarUnidades: cliente.unidades,
      listarProfissionais: cliente.profissionais,
      listarProcedimentos: cliente.procedimentos,
      listarConvenios: cliente.convenios,
    };
  },
}));

const {
  carregarCadastrosDeLaAction,
  conectarAgendaAction,
  desconectarAgendaAction,
  lerIntegracaoAction,
  salvarVinculosAction,
  testarAgendaAction,
} = await import("@/app/(app)/configuracoes/integracoes-actions");
const { TEXTOS_DA_INTEGRACAO } = await import(
  "@/lib/domain/integracao-de-agenda"
);

const QUARK = {
  sistema: "quarkclinic",
  authToken: "tok",
  chaveKey: "chave",
  secretKey: "segredo",
};
const ok = <T>(dados: T) => ({ ok: true as const, dados });
const falhou = (motivo: string) => ({
  ok: false as const,
  motivo,
  status: null,
  detalhe: "Paciente Maria já agendada",
});

function ops(tabela: string, tipo: Op["tipo"]) {
  return estado.ops.filter((op) => op.tabela === tabela && op.tipo === tipo);
}

function responderCom(mapa: Record<string, (op: Op) => Resposta>) {
  estado.responder = (op) =>
    mapa[`${op.tabela}:${op.tipo}`]?.(op) ?? { data: null, error: null };
}

beforeEach(() => {
  estado.ops = [];
  estado.papel = "admin";
  estado.comSessao = true;
  responderCom({});
  cliente.credenciais.length = 0;
  for (const dublê of [
    cliente.testar,
    cliente.unidades,
    cliente.profissionais,
    cliente.procedimentos,
    cliente.convenios,
  ]) {
    dublê.mockReset();
  }
  cliente.testar.mockResolvedValue(ok({ identificacao: "Clínica X" }));
});

describe("conectarAgendaAction", () => {
  it("testa a credencial e só então grava a integração e o segredo, na clínica da sessão", async () => {
    expect(await conectarAgendaAction(QUARK)).toEqual({ ok: true });
    expect(cliente.credenciais).toEqual([QUARK]);
    const [linha] = ops("integracao_de_agenda", "upsert");
    expect(linha!.por).toBe("servico");
    expect(linha!.valores).toMatchObject({
      clinic_id: CLINICA,
      sistema: "quarkclinic",
      situacao: "conectada",
      identificacao: "Clínica X",
      ultimo_erro: null,
      conectada_por: EU,
    });
    // A credencial so na tabela de segredo, e nunca na linha da integracao.
    expect(JSON.stringify(linha!.valores)).not.toContain("tok");
    const [segredo] = ops("integracao_de_agenda_secret", "upsert");
    expect(segredo!.por).toBe("servico");
    expect(segredo!.valores).toEqual({ clinic_id: CLINICA, credenciais: QUARK });
    const [trilha] = ops("audit_log", "insert");
    expect(trilha!.valores).toEqual({
      clinic_id: CLINICA,
      user_id: EU,
      action: "conectou_sistema_de_agenda",
      entity: "integracao_de_agenda",
      entity_id: CLINICA,
    });
  });

  it("o sistema recusou: nada é gravado, e a frase é a nossa, nunca a de lá", async () => {
    cliente.testar.mockResolvedValue(falhou("credencial_recusada"));
    const resultado = await conectarAgendaAction(QUARK);
    expect(resultado.ok).toBe(false);
    expect(JSON.stringify(resultado)).toContain("QuarkClinic recusou");
    expect(JSON.stringify(resultado)).not.toContain("Maria");
    expect(estado.ops).toEqual([]);
  });

  it("trocar de sistema apaga a integração anterior antes (segredo e vínculos saem junto)", async () => {
    responderCom({
      "integracao_de_agenda:select": () => ({
        data: { sistema: "conceive" },
        error: null,
      }),
    });
    expect(await conectarAgendaAction(QUARK)).toEqual({ ok: true });
    const [remocao] = ops("integracao_de_agenda", "delete");
    expect(remocao!.filtros).toContainEqual(["eq", "clinic_id", CLINICA]);
    expect(estado.ops.indexOf(remocao!)).toBeLessThan(
      estado.ops.indexOf(ops("integracao_de_agenda", "upsert")[0]!),
    );
  });

  it("o segredo não gravou numa integração nova: a linha sai, para não ficar integração sem credencial", async () => {
    responderCom({
      "integracao_de_agenda_secret:upsert": () => ({
        data: null,
        error: { code: "XX000" },
      }),
    });
    expect(await conectarAgendaAction(QUARK)).toEqual({
      ok: false,
      error: TEXTOS_DA_INTEGRACAO.naoSalvou,
    });
    expect(ops("integracao_de_agenda", "delete")).toHaveLength(1);
    expect(ops("audit_log", "insert")).toEqual([]);
  });

  it("recepção, sem sessão e entrada fora do formato: nem testa nem grava", async () => {
    for (const entrada of [
      { ...QUARK, clinicId: "outra" },
      { sistema: "quarkclinic", authToken: "t" },
      { sistema: "feegow" },
      "x",
    ]) {
      expect(await conectarAgendaAction(entrada)).toEqual({
        ok: false,
        error: TEXTOS_DA_INTEGRACAO.dadosInvalidos,
      });
    }
    estado.papel = "recepcao";
    expect(await conectarAgendaAction(QUARK)).toEqual({
      ok: false,
      error: TEXTOS_DA_INTEGRACAO.semPermissao,
    });
    estado.comSessao = false;
    expect((await conectarAgendaAction(QUARK)).ok).toBe(false);
    expect(cliente.testar).not.toHaveBeenCalled();
    expect(estado.ops).toEqual([]);
  });
});

describe("testarAgendaAction e desconectarAgendaAction", () => {
  const comSegredo = {
    "integracao_de_agenda_secret:select": () => ({
      data: { credenciais: QUARK },
      error: null,
    }),
  };

  it("o teste que falha grava a situação com o código curto, nunca a frase de lá", async () => {
    responderCom(comSegredo);
    cliente.testar.mockResolvedValue(falhou("fora_do_ar"));
    const resultado = await testarAgendaAction();
    expect(resultado.ok).toBe(false);
    const [mudanca] = ops("integracao_de_agenda", "update");
    expect(mudanca!.valores).toMatchObject({
      situacao: "com_erro",
      ultimo_erro: "fora_do_ar",
    });
    expect(JSON.stringify(mudanca!.valores)).not.toContain("Maria");
    expect(mudanca!.filtros).toContainEqual(["eq", "clinic_id", CLINICA]);
  });

  it("o teste que passa grava conectada; sem credencial, diz que não há sistema", async () => {
    responderCom(comSegredo);
    expect(await testarAgendaAction()).toEqual({ ok: true });
    expect(ops("integracao_de_agenda", "update")[0]!.valores).toMatchObject({
      situacao: "conectada",
      ultimo_erro: null,
    });
    responderCom({});
    expect(await testarAgendaAction()).toEqual({
      ok: false,
      error: TEXTOS_DA_INTEGRACAO.semIntegracao,
    });
  });

  it("desconectar apaga a integração da clínica da sessão e registra a trilha", async () => {
    expect(await desconectarAgendaAction()).toEqual({ ok: true });
    const [remocao] = ops("integracao_de_agenda", "delete");
    expect(remocao!.por).toBe("servico");
    expect(remocao!.filtros).toEqual([["eq", "clinic_id", CLINICA]]);
    expect(ops("audit_log", "insert")[0]!.valores).toMatchObject({
      action: "desconectou_sistema_de_agenda",
    });
    estado.papel = "profissional";
    estado.ops = [];
    expect((await desconectarAgendaAction()).ok).toBe(false);
    expect(estado.ops).toEqual([]);
  });
});

describe("carregarCadastrosDeLaAction", () => {
  beforeEach(() => {
    responderCom({
      "integracao_de_agenda_secret:select": () => ({
        data: { credenciais: QUARK },
        error: null,
      }),
    });
  });

  it("devolve só id e nome; a lista que não veio fica nula", async () => {
    cliente.unidades.mockResolvedValue(ok([{ id: "1", nome: "Matriz" }]));
    cliente.profissionais.mockResolvedValue(
      ok([{ id: "2", nome: "Dra. Ana", especialidade: "Dermatologia" }]),
    );
    cliente.procedimentos.mockResolvedValue(falhou("fora_do_ar"));
    cliente.convenios.mockResolvedValue(ok([]));
    expect(await carregarCadastrosDeLaAction()).toEqual({
      ok: true,
      externos: {
        unidade: [{ id: "1", nome: "Matriz" }],
        profissional: [{ id: "2", nome: "Dra. Ana" }],
        procedimento: null,
        convenio: [],
      },
    });
  });

  it("nada veio: a frase da falha, sem a de lá", async () => {
    for (const lista of [
      cliente.unidades,
      cliente.profissionais,
      cliente.procedimentos,
      cliente.convenios,
    ]) {
      lista.mockResolvedValue(falhou("credencial_recusada"));
    }
    const resultado = await carregarCadastrosDeLaAction();
    expect(resultado.ok).toBe(false);
    expect(JSON.stringify(resultado)).not.toContain("Maria");
  });
});

describe("salvarVinculosAction", () => {
  it("casa e desfaz pela sessão, sempre na clínica da sessão", async () => {
    expect(
      await salvarVinculosAction({
        tipo: "profissional",
        vinculos: [
          { localId: LOCAL, externoId: "12", externoNome: "Dra. Ana" },
          { localId: OUTRO, externoId: null, externoNome: null },
        ],
      }),
    ).toEqual({ ok: true });
    const [desfaz] = ops("integracao_de_agenda_vinculo", "delete");
    expect(desfaz!.por).toBe("sessao");
    expect(desfaz!.filtros).toEqual([
      ["eq", "clinic_id", CLINICA],
      ["eq", "tipo", "profissional"],
      ["in", "local_id", [OUTRO]],
    ]);
    const [casa] = ops("integracao_de_agenda_vinculo", "upsert");
    expect(casa!.por).toBe("sessao");
    expect(casa!.valores).toEqual([
      {
        clinic_id: CLINICA,
        tipo: "profissional",
        local_id: LOCAL,
        externo_id: "12",
        externo_nome: "Dra. Ana",
      },
    ]);
    expect(casa!.opcoes).toEqual({ onConflict: "clinic_id,tipo,local_id" });
  });

  it("o banco recusou (cadastro de outra clínica): não salvou, sem trilha", async () => {
    responderCom({
      "integracao_de_agenda_vinculo:upsert": () => ({
        data: null,
        error: { code: "23503" },
      }),
    });
    expect(
      await salvarVinculosAction({
        tipo: "unidade",
        vinculos: [{ localId: LOCAL, externoId: "1", externoNome: null }],
      }),
    ).toEqual({ ok: false, error: TEXTOS_DA_INTEGRACAO.naoSalvou });
    expect(ops("audit_log", "insert")).toEqual([]);
  });
});

describe("lerIntegracaoAction", () => {
  it("monta a integração, os vínculos e os cadastros daqui, sem credencial nenhuma", async () => {
    responderCom({
      "integracao_de_agenda:select": () => ({
        data: {
          sistema: "conceive",
          situacao: "com_erro",
          identificacao: null,
          ultimo_teste_em: "2026-12-10T12:00:00Z",
          ultimo_erro: "fora_do_ar",
        },
        error: null,
      }),
      "integracao_de_agenda_vinculo:select": () => ({
        data: [
          { tipo: "unidade", local_id: LOCAL, externo_id: "1", externo_nome: "Matriz" },
          { tipo: "paciente", local_id: OUTRO, externo_id: "2", externo_nome: null },
        ],
        error: null,
      }),
      "professional:select": () => ({
        data: [{ id: LOCAL, name: "Dra. Ana", active: false }],
        error: null,
      }),
    });
    const resultado = await lerIntegracaoAction();
    expect(resultado).toMatchObject({
      ok: true,
      podeGerenciar: true,
      integracao: { sistema: "conceive", situacao: "com_erro" },
      vinculos: [
        { tipo: "unidade", localId: LOCAL, externoId: "1", externoNome: "Matriz" },
      ],
      locais: {
        unidade: [],
        profissional: [{ id: LOCAL, nome: "Dra. Ana", ativo: false }],
      },
    });
    // Nada pelo cliente de servico: a aba nunca le o segredo.
    expect(estado.ops.every((op) => op.por === "sessao")).toBe(true);
    expect(
      estado.ops.some((op) => op.tabela === "integracao_de_agenda_secret"),
    ).toBe(false);
  });
});
