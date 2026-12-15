import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { adminClient, anonClient } from "./stack";

// O aplicativo da Conduzza na Meta (migration 20261215100000). O que esta em
// jogo: a chave secreta do aplicativo. NINGUEM le nem grava pela sessao (nem
// o administrador de uma clinica, nem quem nao entrou): so a service role,
// depois da guarda de super admin na Server Action. O super admin usa o mesmo
// papel "authenticated" do banco, entao a recusa vale para ele tambem.
//
// A tabela tem UMA linha, e na producao ela e a configuracao de verdade. Por
// isso as tentativas daqui nunca acertariam essa linha mesmo se a protecao
// quebrasse: a gravacao usa id = false (o CHECK recusa) e a mudanca e a
// exclusao filtram por id = false (nenhuma linha).

const TABELA = "meta_app_da_plataforma";
const SEM_PERMISSAO = "42501";

const admin = adminClient();
const sufixo = crypto.randomUUID().slice(0, 8);
// Senha nova a cada execucao: o repositorio e publico.
const SENHA = `Rls!${crypto.randomUUID()}`;
const EMAIL = `app-meta-admin-${sufixo}@teste.dev`;

let clinica = "";
let usuario = "";

beforeAll(async () => {
  const { data: criada } = await admin
    .from("clinic")
    .insert({
      name: `App Meta ${sufixo}`,
      slug: `app-meta-${sufixo}`,
      e_de_teste: true,
    })
    .select("id")
    .single()
    .throwOnError();
  clinica = criada!.id as string;
  const { data } = await admin.auth.admin.createUser({
    email: EMAIL,
    password: SENHA,
    email_confirm: true,
    user_metadata: { name: "app-meta-admin" },
  });
  usuario = data.user!.id;
  await admin
    .from("clinic_member")
    .insert({
      clinic_id: clinica,
      user_id: usuario,
      role: "admin",
      status: "ativo",
    })
    .throwOnError();
});

afterAll(async () => {
  await admin.from("clinic").delete().eq("id", clinica);
  if (usuario) {
    await admin.auth.admin.deleteUser(usuario);
  }
});

async function tentativas(cliente: ReturnType<typeof anonClient>) {
  return {
    leitura: await cliente.from(TABELA).select("app_id, app_secret"),
    gravacao: await cliente.from(TABELA).insert({
      id: false,
      app_id: "123456",
      login_config_id: "654321",
      app_secret: "a1B2c3D4e5F6g7H8i9J0",
    }),
    mudanca: await cliente
      .from(TABELA)
      .update({ app_id: "123456" })
      .eq("id", false),
    exclusao: await cliente.from(TABELA).delete().eq("id", false),
  };
}

describe("meta_app_da_plataforma", () => {
  it("a service role lê (a tabela existe e a recusa abaixo não é falta dela)", async () => {
    const { error } = await admin.from(TABELA).select("id");
    expect(error).toBeNull();
  });

  it("o administrador de uma clínica não lê nem grava", async () => {
    const cliente = anonClient();
    const { error } = await cliente.auth.signInWithPassword({
      email: EMAIL,
      password: SENHA,
    });
    expect(error).toBeNull();
    const r = await tentativas(cliente);
    expect(r.leitura.data).toBeNull();
    for (const tentativa of Object.values(r)) {
      expect(tentativa.error?.code).toBe(SEM_PERMISSAO);
    }
  });

  it("quem não entrou não lê nem grava", async () => {
    const r = await tentativas(anonClient());
    expect(r.leitura.data).toBeNull();
    for (const tentativa of Object.values(r)) {
      expect(tentativa.error?.code).toBe(SEM_PERMISSAO);
    }
  });
});
