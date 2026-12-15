import { renderToString } from "react-dom/server";
import { createElement } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { TooltipProvider } from "@/components/ui/tooltip";
import {
  appDaMetaSchema,
  avisoDoRetornoDaMeta,
  ehRetornoDaMeta,
  RETORNOS_DA_META,
  TEXTOS_DO_APP_DA_META,
  TEXTOS_DO_CONECTAR,
} from "@/lib/domain/conectar-com-a-meta";

// "Conectar com a Meta" (F3): comecar a conexao, escolher a conta, o cadastro
// do aplicativo no Painel geral e o botao na tela. O que nao pode quebrar: so
// a gestao comeca; o numero de uso unico do endereco e o do cookie httpOnly;
// a conta escolhida tem de estar entre as que o token alcanca; so o super
// admin grava o aplicativo, e a chave nunca volta.

const CLINICA = "0a0a0a0a-0000-4000-8000-00000000000a";
const EU = "7b7b7b7b-0000-4000-8000-000000000001";
const SEGREDO = "a1B2c3D4e5F6g7H8i9J0";

type Op = { por: string; tabela: string; tipo: string; valores?: unknown };

const estado = {
  papel: "admin" as string,
  superAdmin: false,
  app: { appId: "123456", configId: "654321", appSecret: SEGREDO } as
    | { appId: string; configId: string; appSecret: string }
    | null,
  token: "T".repeat(60) as string | null,
  contas: [{ id: "act_111111", nome: "Clínica", ativa: true }] as unknown[],
  listaOk: true,
  linhasDoUpdate: [{ id: true }] as unknown[],
  ops: [] as Op[],
  cookies: [] as { nome: string; valor: string; opcoes: Record<string, unknown> }[],
};

function cliente(por: string) {
  return {
    from: (tabela: string) => {
      const op: Op = { por, tabela, tipo: "select" };
      const fim = async () => {
        estado.ops.push(op);
        if (tabela === "meta_ads_account_secret") {
          return { data: { insights_access_token: estado.token }, error: null };
        }
        if (op.tipo === "update") {
          return { data: estado.linhasDoUpdate, error: null };
        }
        return { data: null, error: null };
      };
      const muda = (tipo: string) => (valores?: unknown) => {
        op.tipo = tipo;
        op.valores = valores;
        return api;
      };
      const api = {
        select: () => api,
        eq: () => api,
        upsert: muda("upsert"),
        update: muda("update"),
        insert: muda("insert"),
        maybeSingle: fim,
        then: (ok: (r: unknown) => unknown) => fim().then(ok),
      };
      return api;
    },
  };
}

const testarLeitura = vi.fn(async () => ({ ok: false, error: "teste" }));
const gravarConta = vi.fn(async (c: unknown, e: unknown) => {
  void c;
  void e;
  return true;
});

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: vi.fn(),
  useRouter: () => ({ refresh: vi.fn() }),
}));
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ host: "conduzza.test" }),
  cookies: async () => ({
    set: (nome: string, valor: string, opcoes: Record<string, unknown>) => {
      estado.cookies.push({ nome, valor, opcoes });
    },
  }),
}));
vi.mock("@/lib/auth/active-clinic", () => ({
  ACTIVE_CLINIC_COOKIE: "cz_clinica",
  getSessionContext: async () => ({
    userId: EU,
    isProductAdmin: estado.superAdmin,
    active: { clinicId: CLINICA, role: estado.papel },
  }),
}));
vi.mock("@/lib/integrations/meta/app-da-plataforma", () => ({
  lerAppDaMeta: async () => estado.app,
  origemPublicaDoSistema: (origem: string | null) => origem,
}));
vi.mock("@/lib/integrations/meta/login", async (original) => ({
  ...(await original<typeof import("@/lib/integrations/meta/login")>()),
  listarContasAcessiveis: async () =>
    estado.listaOk
      ? { ok: true, contas: estado.contas, incompleta: false }
      : { ok: false, problema: "token_invalido", acao: "conectar_de_novo" },
}));
vi.mock("@/app/(app)/configuracoes/anuncios-meta-actions", () => ({
  testarLeituraMetaAction: testarLeitura,
}));
vi.mock("@/lib/queries/conta-de-anuncios-da-meta", () => ({
  gravarContaDeAnunciosDaMeta: gravarConta,
}));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => cliente("servico"),
}));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => cliente("sessao"),
}));
vi.mock("@/lib/log", () => ({ log: { warn: vi.fn(), info: vi.fn() } }));

const {
  iniciarConexaoComAMetaAction,
  listarContasDaMetaAction,
  escolherContaDaMetaAction,
} = await import("@/app/(app)/configuracoes/conectar-meta-actions");
const { salvarAppDaMetaAction } = await import(
  "@/app/(admin)/painel-geral/actions"
);
const { ConectarComAMeta } = await import(
  "@/components/configuracoes/conectar-com-a-meta"
);
const { AppDaMeta } = await import("@/components/painel-geral/app-da-meta");

beforeEach(() => {
  vi.clearAllMocks();
  estado.papel = "admin";
  estado.superAdmin = false;
  estado.app = { appId: "123456", configId: "654321", appSecret: SEGREDO };
  estado.token = "T".repeat(60);
  estado.contas = [{ id: "act_111111", nome: "Clínica", ativa: true }];
  estado.listaOk = true;
  estado.linhasDoUpdate = [{ id: true }];
  estado.ops = [];
  estado.cookies = [];
});

describe("começar a conexão", () => {
  it("quem não gerencia não começa", async () => {
    estado.papel = "recepcao";
    expect(await iniciarConexaoComAMetaAction()).toEqual({
      ok: false,
      error: TEXTOS_DO_CONECTAR.semPermissao,
    });
    expect(estado.cookies).toEqual([]);
  });

  it("sem o aplicativo cadastrado: diz que ainda não foi ligado", async () => {
    estado.app = null;
    expect(await iniciarConexaoComAMetaAction()).toEqual({
      ok: false,
      error: TEXTOS_DO_CONECTAR.naoLigado,
    });
    expect(estado.cookies).toEqual([]);
  });

  it("o número do endereço é o do cookie httpOnly, preso à clínica", async () => {
    const r = await iniciarConexaoComAMetaAction();
    if (!r.ok) {
      throw new Error("deveria abrir");
    }
    const url = new URL(r.url);
    const state = url.searchParams.get("state") as string;
    expect(state.length).toBeGreaterThanOrEqual(32);
    expect(url.hostname).toBe("www.facebook.com");
    expect(url.searchParams.get("client_id")).toBe("123456");
    expect(url.searchParams.get("config_id")).toBe("654321");
    expect(url.searchParams.get("redirect_uri")).toBe(
      "https://conduzza.test/api/meta/login/retorno",
    );
    // A chave do aplicativo nunca vai no endereço.
    expect(r.url).not.toContain(SEGREDO);
    expect(estado.cookies).toEqual([
      {
        nome: "cz_meta_login",
        valor: `${state}.${CLINICA}`,
        opcoes: expect.objectContaining({
          httpOnly: true,
          secure: true,
          sameSite: "lax",
          path: "/api/meta/login/retorno",
        }),
      },
    ]);
  });

  it("dois cliques geram números diferentes", async () => {
    await iniciarConexaoComAMetaAction();
    await iniciarConexaoComAMetaAction();
    expect(estado.cookies[0]?.valor).not.toBe(estado.cookies[1]?.valor);
  });
});

describe("escolher a conta", () => {
  it("lista as contas que o token salvo alcança", async () => {
    expect(await listarContasDaMetaAction()).toEqual({
      ok: true,
      contas: estado.contas,
      atual: null,
    });
  });

  it("sem token salvo ou com a Meta recusando: não inventa lista", async () => {
    estado.token = null;
    expect((await listarContasDaMetaAction()).ok).toBe(false);
    estado.token = "T".repeat(60);
    estado.listaOk = false;
    expect(await listarContasDaMetaAction()).toEqual({
      ok: false,
      error: TEXTOS_DO_CONECTAR.contasNaoLidas,
    });
  });

  it("conta fora da lista da Meta é recusada, sem gravar", async () => {
    expect(
      await escolherContaDaMetaAction({ ad_account_id: "act_999999" }),
    ).toEqual({ ok: false, error: TEXTOS_DO_CONECTAR.contaForaDaLista });
    expect(gravarConta).not.toHaveBeenCalled();
    expect(testarLeitura).not.toHaveBeenCalled();
  });

  it.each([{}, { ad_account_id: "111111" }, { ad_account_id: "act_1", x: 1 }])(
    "entrada torta %j é recusada",
    async (entrada) => {
      expect((await escolherContaDaMetaAction(entrada)).ok).toBe(false);
      expect(gravarConta).not.toHaveBeenCalled();
    },
  );

  it("conta da lista: grava pela sessão e testa a leitura", async () => {
    await escolherContaDaMetaAction({ ad_account_id: "act_111111" });
    expect(gravarConta).toHaveBeenCalledWith(expect.anything(), {
      clinicId: CLINICA,
      userId: EU,
      conta: "act_111111",
    });
    expect(testarLeitura).toHaveBeenCalledOnce();
  });

  it("quem não gerencia não escolhe", async () => {
    estado.papel = "leitura";
    expect(
      await escolherContaDaMetaAction({ ad_account_id: "act_111111" }),
    ).toEqual({ ok: false, error: TEXTOS_DO_CONECTAR.semPermissao });
    expect(estado.ops).toEqual([]);
  });
});

describe("o aplicativo no Painel geral", () => {
  const entrada = {
    app_id: "123456",
    login_config_id: "654321",
    app_secret: SEGREDO,
  };

  it("administrador de clínica não grava o aplicativo", async () => {
    const r = await salvarAppDaMetaAction(entrada);
    expect(r.ok).toBe(false);
    expect(estado.ops).toEqual([]);
  });

  it("super admin grava as três coisas numa linha só", async () => {
    estado.superAdmin = true;
    expect(await salvarAppDaMetaAction(entrada)).toEqual({ ok: true });
    expect(estado.ops).toEqual([
      {
        por: "servico",
        tabela: "meta_app_da_plataforma",
        tipo: "upsert",
        valores: expect.objectContaining({
          id: true,
          app_id: "123456",
          login_config_id: "654321",
          app_secret: SEGREDO,
          atualizado_por: EU,
        }),
      },
    ]);
  });

  it("sem chave nova: atualiza as identificações e mantém a chave", async () => {
    estado.superAdmin = true;
    expect(
      await salvarAppDaMetaAction({ ...entrada, app_secret: null }),
    ).toEqual({ ok: true });
    expect(estado.ops).toHaveLength(1);
    expect(estado.ops[0]?.tipo).toBe("update");
    expect(estado.ops[0]?.valores).not.toHaveProperty("app_secret");
  });

  it("sem chave nova e sem linha salva: pede a chave", async () => {
    estado.superAdmin = true;
    estado.linhasDoUpdate = [];
    expect(
      await salvarAppDaMetaAction({ ...entrada, app_secret: null }),
    ).toEqual({ ok: false, error: TEXTOS_DO_APP_DA_META.faltaAChave });
  });

  it.each([
    { ...entrada, app_id: "abc" },
    { ...entrada, app_secret: "curta" },
    { ...entrada, app_secret: "com espaço no meio 123" },
    { ...entrada, extra: 1 },
  ])("entrada torta %j é recusada sem gravar", async (torta) => {
    estado.superAdmin = true;
    expect(await salvarAppDaMetaAction(torta)).toEqual({
      ok: false,
      error: TEXTOS_DO_APP_DA_META.dadosInvalidos,
    });
    expect(estado.ops).toEqual([]);
  });
});

describe("textos e códigos do retorno", () => {
  it("todo código tem aviso, sem travessão", () => {
    for (const retorno of RETORNOS_DA_META) {
      expect(ehRetornoDaMeta(retorno)).toBe(true);
      expect(avisoDoRetornoDaMeta(retorno).texto).not.toMatch(/[—–]/);
    }
    for (const texto of [
      ...Object.values(TEXTOS_DO_CONECTAR),
      ...Object.values(TEXTOS_DO_APP_DA_META),
    ]) {
      expect(texto).not.toMatch(/[—–]/);
    }
  });

  it("o que vem do endereço e não é código conhecido é ignorado", () => {
    expect(ehRetornoDaMeta("conectada<script>")).toBe(false);
    expect(ehRetornoDaMeta(undefined)).toBe(false);
  });

  it("o formato do aplicativo é o mesmo do banco", () => {
    expect(
      appDaMetaSchema.safeParse({
        app_id: " 123456 ",
        login_config_id: "654321",
        app_secret: null,
      }).success,
    ).toBe(true);
  });
});

describe("o botão na tela", () => {
  function html(props: {
    disponivel: boolean;
    podeGerenciar: boolean;
    retorno?: "conectada" | "cancelada" | null;
  }): string {
    return renderToString(
      createElement(
        TooltipProvider,
        null,
        createElement(ConectarComAMeta, {
          disponivel: props.disponivel,
          retorno: props.retorno ?? null,
          podeGerenciar: props.podeGerenciar,
          dica: "Só administrador e gestor mudam isso.",
        }),
      ),
    );
  }

  it("com o aplicativo cadastrado e permissão: botão liberado", () => {
    const saida = html({ disponivel: true, podeGerenciar: true });
    expect(saida).toContain(TEXTOS_DO_CONECTAR.botao);
    expect(saida).not.toMatch(/<button[^>]*disabled=""/);
  });

  it.each([
    { disponivel: false, podeGerenciar: true },
    { disponivel: true, podeGerenciar: false },
  ])("%j: botão visível e desabilitado", (props) => {
    const saida = html(props);
    expect(saida).toContain(TEXTOS_DO_CONECTAR.botao);
    expect(saida).toMatch(/<button[^>]*disabled=""/);
  });

  it("mostra como a volta da Meta terminou", () => {
    expect(
      html({ disponivel: true, podeGerenciar: true, retorno: "conectada" }),
    ).toContain(avisoDoRetornoDaMeta("conectada").texto);
  });
});

describe("o cartão do Painel geral", () => {
  const RETORNO = "https://conduzza.test/api/meta/login/retorno";
  const html = (app: Parameters<typeof AppDaMeta>[0]["app"]) =>
    renderToString(
      createElement(AppDaMeta, { app, enderecoDeRetorno: RETORNO }),
    );

  it("cadastrado: mostra as identificações e o endereço, nunca a chave", () => {
    const saida = html({ appId: "123456", configId: "654321", temChave: true });
    expect(saida).toContain(TEXTOS_DO_APP_DA_META.configurado);
    expect(saida).toContain('value="123456"');
    expect(saida).toContain('value="654321"');
    expect(saida).toContain(RETORNO);
    expect(saida).toMatch(/type="password"[^>]*value=""/);
    expect(saida).toContain('autoComplete="new-password"');
  });

  it("sem cadastro e com falha de leitura: diz o que é", () => {
    expect(html(null)).toContain(TEXTOS_DO_APP_DA_META.naoConfigurado);
    const comErro = html("erro");
    expect(comErro).toContain(TEXTOS_DO_APP_DA_META.naoLeu);
    expect(comErro).toContain(TEXTOS_DO_APP_DA_META.naoConfigurado);
  });
});
