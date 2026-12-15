import { beforeEach, describe, expect, it, vi } from "vitest";

// O super admin entra na clinica pelo Painel geral (02/12/2026): a guarda,
// o Zod, a RPC, o cookie da clinica ativa e a ida ao Inicio. A
// autorizacao de verdade (42501) e a do banco, ensaiada na producao.

const CLINICA = "acd9c539-585e-4f2a-a195-712c70099564";

const registro = vi.hoisted(() => ({
  comSessao: true,
  superAdmin: true,
  rpcs: [] as { nome: string; args: unknown }[],
  resposta: { data: null, error: null } as { data: unknown; error: unknown },
  cookies: [] as [string, string][],
  destinos: [] as string[],
}));

// As ações do Painel geral importam o cliente de serviço (aplicativo da Meta).
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    set: (nome: string, valor: string) => registro.cookies.push([nome, valor]),
  }),
}));
vi.mock("next/navigation", () => ({
  redirect: (destino: string) => {
    registro.destinos.push(destino);
    throw new Error("NEXT_REDIRECT");
  },
}));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    rpc: async (nome: string, args: unknown) => {
      registro.rpcs.push({ nome, args });
      return registro.resposta;
    },
  }),
}));
vi.mock("@/lib/auth/active-clinic", () => ({
  ACTIVE_CLINIC_COOKIE: "conduzza-clinica-ativa",
  getSessionContext: async () =>
    registro.comSessao
      ? { userId: "u", isProductAdmin: registro.superAdmin, memberships: [] }
      : null,
}));
vi.mock("@/lib/log", () => ({
  log: { info: () => undefined, warn: () => undefined, error: () => undefined },
}));

import { entrarNaClinicaAction } from "@/app/(admin)/painel-geral/actions";
import { TEXTOS_DO_PAINEL } from "@/components/painel-geral/painel-geral";

beforeEach(() => {
  registro.comSessao = true;
  registro.superAdmin = true;
  registro.rpcs = [];
  registro.resposta = { data: null, error: null };
  registro.cookies = [];
  registro.destinos = [];
});

describe("entrar na clínica pelo painel", () => {
  it("a RPC com a clínica, a clínica ativa no cookie e o Início", async () => {
    await expect(entrarNaClinicaAction({ clinicId: CLINICA })).rejects.toThrow(
      "NEXT_REDIRECT",
    );
    expect(registro.rpcs).toEqual([
      { nome: "entrar_na_clinica_pelo_painel", args: { p_clinic_id: CLINICA } },
    ]);
    expect(registro.cookies).toEqual([["conduzza-clinica-ativa", CLINICA]]);
    expect(registro.destinos).toEqual(["/inicio"]);
  });

  it("quem não é super admin, sem sessão ou com a entrada mexida: nada no banco", async () => {
    registro.superAdmin = false;
    expect(await entrarNaClinicaAction({ clinicId: CLINICA })).toEqual({
      ok: false,
      error: TEXTOS_DO_PAINEL.soEquipeConduzza,
    });
    registro.superAdmin = true;
    for (const entrada of [
      { clinicId: "x" },
      { clinicId: CLINICA, extra: 1 },
      "x",
    ]) {
      expect(await entrarNaClinicaAction(entrada)).toEqual({
        ok: false,
        error: TEXTOS_DO_PAINEL.dadosInvalidos,
      });
    }
    registro.comSessao = false;
    expect((await entrarNaClinicaAction({ clinicId: CLINICA })).ok).toBe(false);
    expect(registro.rpcs).toEqual([]);
    expect(registro.cookies).toEqual([]);
  });

  it("o banco recusa: o texto, sem cookie e sem ir ao Início", async () => {
    registro.resposta = { data: null, error: { code: "XX000" } };
    expect(await entrarNaClinicaAction({ clinicId: CLINICA })).toEqual({
      ok: false,
      error: TEXTOS_DO_PAINEL.naoEntrou,
    });
    registro.resposta = { data: null, error: { code: "P0002" } };
    expect(await entrarNaClinicaAction({ clinicId: CLINICA })).toEqual({
      ok: false,
      error: TEXTOS_DO_PAINEL.clinicaNaoEncontrada,
    });
    expect(registro.cookies).toEqual([]);
    expect(registro.destinos).toEqual([]);
  });
});
