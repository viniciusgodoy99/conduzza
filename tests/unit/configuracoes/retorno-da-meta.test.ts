import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

// A volta do "Conectar com a Meta" (app/api/meta/login/retorno). O que nao
// pode quebrar: a volta sem o numero do cookie nao faz nada; quem trocou de
// clinica ou nao gerencia nao grava; token com validade, sem leitura ou sem
// conta nao e salvo; e nem o codigo nem o token aparecem no endereco de volta.

const CLINICA = "0a0a0a0a-0000-4000-8000-00000000000a";
const OUTRA = "0b0b0b0b-0000-4000-8000-00000000000b";
const EU = "7b7b7b7b-0000-4000-8000-000000000001";
const NUMERO = "n".repeat(43);
const TOKEN = "T".repeat(60);

const estado = {
  papel: "admin" as string,
  clinica: CLINICA as string,
  comSessao: true,
  app: { appId: "123456", configId: "654321", appSecret: "s".repeat(32) } as
    | { appId: string; configId: string; appSecret: string }
    | null,
  contaSalva: null as string | null,
  troca: { ok: true, token: { accessToken: TOKEN, expiraEmMs: null } } as unknown,
  conferencia: {
    ok: true,
    conferido: {
      tipo: "SYSTEM_USER",
      escopos: ["ads_read"],
      expiraEmMs: null,
      acessoAosDadosExpiraEmMs: null,
    },
  } as unknown,
  contas: [] as { id: string; nome: string | null; ativa: boolean }[],
  salvar: { ok: true } as unknown,
  inseridos: [] as unknown[],
};

const trocar = vi.fn(async () => estado.troca);
const conferir = vi.fn(async () => estado.conferencia);
const listar = vi.fn(async () => ({
  ok: true,
  contas: estado.contas,
  incompleta: false,
}));
const salvarToken = vi.fn(async (entrada: unknown) => {
  void entrada;
  return estado.salvar;
});
const gravarConta = vi.fn(async (cliente: unknown, entrada: unknown) => {
  void cliente;
  void entrada;
  return true;
});

vi.mock("@/lib/auth/active-clinic", () => ({
  getSessionContext: async () =>
    estado.comSessao
      ? {
          userId: EU,
          active: { clinicId: estado.clinica, role: estado.papel },
        }
      : null,
}));
vi.mock("@/lib/integrations/meta/app-da-plataforma", () => ({
  lerAppDaMeta: async () => estado.app,
  origemPublicaDoSistema: (origem: string | null) => origem,
}));
vi.mock("@/lib/integrations/meta/login", () => ({
  trocarCodigoPorToken: trocar,
  conferirToken: conferir,
  listarContasAcessiveis: listar,
}));
vi.mock("@/app/(app)/configuracoes/anuncios-meta-actions", () => ({
  salvarTokenDeLeituraMetaAction: salvarToken,
}));
vi.mock("@/lib/queries/conta-de-anuncios-da-meta", () => ({
  gravarContaDeAnunciosDaMeta: gravarConta,
}));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    from: () => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({
            data: { ad_account_id: estado.contaSalva },
            error: null,
          }),
        }),
      }),
      insert: async (valores: unknown) => {
        estado.inseridos.push(valores);
        return { error: null };
      },
    }),
  }),
}));
vi.mock("@/lib/log", () => ({ log: { warn: vi.fn(), info: vi.fn() } }));

const { GET } = await import("@/app/api/meta/login/retorno/route");

function pedido(
  consulta: string,
  cookie: string | null = `${NUMERO}.${CLINICA}`,
): NextRequest {
  return new NextRequest(
    `https://conduzza.test/api/meta/login/retorno?${consulta}`,
    cookie ? { headers: { cookie: `cz_meta_login=${cookie}` } } : undefined,
  );
}

function destino(resposta: Response): string {
  return new URL(resposta.headers.get("location") ?? "").searchParams.get(
    "meta",
  ) as string;
}

const CONTA = (id: string) => ({ id, nome: `Conta ${id}`, ativa: true });
const VOLTA_BOA = `state=${NUMERO}&code=codigo-da-meta`;

beforeEach(() => {
  vi.clearAllMocks();
  estado.papel = "admin";
  estado.clinica = CLINICA;
  estado.comSessao = true;
  estado.app = { appId: "123456", configId: "654321", appSecret: "s".repeat(32) };
  estado.contaSalva = null;
  estado.troca = { ok: true, token: { accessToken: TOKEN, expiraEmMs: null } };
  estado.conferencia = {
    ok: true,
    conferido: {
      tipo: "SYSTEM_USER",
      escopos: ["ads_read"],
      expiraEmMs: null,
      acessoAosDadosExpiraEmMs: null,
    },
  };
  estado.contas = [CONTA("act_111111")];
  estado.salvar = { ok: true };
  estado.inseridos = [];
});

describe("o numero de uso unico", () => {
  it.each([
    ["sem cookie", VOLTA_BOA, null],
    ["com outro numero", `state=${"x".repeat(43)}&code=c`, undefined],
    ["sem state", "code=c", undefined],
    ["com cookie torto", VOLTA_BOA, "curto.x"],
  ])("%s: nao troca o codigo nem grava", async (_nome, consulta, cookie) => {
    const resposta = await GET(pedido(consulta, cookie));
    expect(destino(resposta)).toBe("estado_invalido");
    expect(trocar).not.toHaveBeenCalled();
    expect(salvarToken).not.toHaveBeenCalled();
  });

  it("o cookie e apagado em toda resposta", async () => {
    const resposta = await GET(pedido(VOLTA_BOA));
    expect(resposta.headers.get("set-cookie")).toMatch(
      /cz_meta_login=;.*Max-Age=0/i,
    );
  });
});

describe("quem volta", () => {
  it("sem sessao ou sem papel de gestao nao conecta", async () => {
    estado.papel = "recepcao";
    expect(destino(await GET(pedido(VOLTA_BOA)))).toBe("sem_permissao");
    estado.comSessao = false;
    expect(destino(await GET(pedido(VOLTA_BOA)))).toBe("sem_permissao");
    expect(trocar).not.toHaveBeenCalled();
  });

  it("quem trocou de clinica no meio nao grava na errada", async () => {
    estado.clinica = OUTRA;
    expect(destino(await GET(pedido(VOLTA_BOA)))).toBe("outra_clinica");
    expect(trocar).not.toHaveBeenCalled();
  });

  it("quem cancelou na Meta volta sem nada mudar", async () => {
    const resposta = await GET(
      pedido(`state=${NUMERO}&error=access_denied`),
    );
    expect(destino(resposta)).toBe("cancelada");
    expect(trocar).not.toHaveBeenCalled();
  });

  it("sem o aplicativo cadastrado nao ha o que trocar", async () => {
    estado.app = null;
    expect(destino(await GET(pedido(VOLTA_BOA)))).toBe("nao_ligado");
    expect(trocar).not.toHaveBeenCalled();
  });
});

describe("o token", () => {
  it("uma conta liberada: grava a conta, salva o token e conecta", async () => {
    const resposta = await GET(pedido(VOLTA_BOA));
    expect(destino(resposta)).toBe("conectada");
    expect(gravarConta).toHaveBeenCalledWith(expect.anything(), {
      clinicId: CLINICA,
      userId: EU,
      conta: "act_111111",
    });
    expect(salvarToken).toHaveBeenCalledWith({ insights_access_token: TOKEN });
    expect(estado.inseridos).toEqual([
      expect.objectContaining({
        clinic_id: CLINICA,
        action: "conectou_com_a_meta",
      }),
    ]);
  });

  it("o endereco de volta nao leva o codigo nem o token", async () => {
    const resposta = await GET(pedido(VOLTA_BOA));
    const local = resposta.headers.get("location") ?? "";
    expect(local).toBe(
      "https://conduzza.test/configuracoes?aba=rastreio&passo=investimento&meta=conectada",
    );
    expect(local).not.toContain(TOKEN);
    expect(local).not.toContain("codigo-da-meta");
  });

  it("a troca usa o endereco de retorno exato", async () => {
    await GET(pedido(VOLTA_BOA));
    expect(trocar).toHaveBeenCalledWith(
      expect.objectContaining({
        redirectUri: "https://conduzza.test/api/meta/login/retorno",
      }),
      "codigo-da-meta",
    );
  });

  it("a conta ja salva que o token alcanca fica como esta", async () => {
    estado.contaSalva = "act_222222";
    estado.contas = [CONTA("act_111111"), CONTA("act_222222")];
    expect(destino(await GET(pedido(VOLTA_BOA)))).toBe("conectada");
    expect(gravarConta).not.toHaveBeenCalled();
    expect(salvarToken).toHaveBeenCalled();
  });

  it("mais de uma conta e nenhuma salva: salva o token e pede a escolha", async () => {
    estado.contas = [CONTA("act_111111"), CONTA("act_222222")];
    estado.salvar = { ok: false, error: "sem conta", tokenSalvo: true };
    expect(destino(await GET(pedido(VOLTA_BOA)))).toBe("escolher");
    expect(gravarConta).not.toHaveBeenCalled();
    expect(salvarToken).toHaveBeenCalled();
  });

  it("leitura que falha depois de salvar avisa, sem dizer que conectou", async () => {
    estado.salvar = { ok: false, error: "x", tokenSalvo: true, problema: "outro" };
    expect(destino(await GET(pedido(VOLTA_BOA)))).toBe("leitura_falhou");
  });

  it("token que nao foi salvo vira falha", async () => {
    estado.salvar = { ok: false, error: "x", tokenSalvo: false };
    expect(destino(await GET(pedido(VOLTA_BOA)))).toBe("falhou");
  });

  it.each([
    ["na troca", () => {
      estado.troca = { ok: true, token: { accessToken: TOKEN, expiraEmMs: 1 } };
    }],
    ["na conferencia", () => {
      estado.conferencia = {
        ok: true,
        conferido: { tipo: "USER", escopos: ["ads_read"], expiraEmMs: 1, acessoAosDadosExpiraEmMs: null },
      };
    }],
  ])("token com validade %s e recusado sem salvar", async (_nome, preparar) => {
    preparar();
    expect(destino(await GET(pedido(VOLTA_BOA)))).toBe("token_que_vence");
    expect(salvarToken).not.toHaveBeenCalled();
    expect(gravarConta).not.toHaveBeenCalled();
  });

  it("sem a leitura de anuncios: pede para conectar de novo, sem salvar", async () => {
    estado.conferencia = {
      ok: false,
      problema: "sem_ads_read",
      acao: "conectar_de_novo",
    };
    expect(destino(await GET(pedido(VOLTA_BOA)))).toBe("sem_ads_read");
    expect(salvarToken).not.toHaveBeenCalled();
  });

  it("problema do aplicativo da Conduzza vira aviso para a equipe", async () => {
    estado.troca = {
      ok: false,
      problema: "redirect_divergente",
      acao: "configurar_app",
    };
    expect(destino(await GET(pedido(VOLTA_BOA)))).toBe("app_recusado");
    expect(conferir).not.toHaveBeenCalled();
  });

  it("nenhuma conta liberada: nao salva o token", async () => {
    estado.contas = [];
    expect(destino(await GET(pedido(VOLTA_BOA)))).toBe("sem_conta");
    expect(salvarToken).not.toHaveBeenCalled();
  });
});
