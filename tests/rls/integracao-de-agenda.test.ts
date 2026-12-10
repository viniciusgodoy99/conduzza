import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { adminClient, anonClient } from "./stack";

// Integracao com o sistema de agenda (migration 20261210130000). O que esta
// em jogo: a credencial do sistema da clinica (NINGUEM le pela sessao, nem o
// administrador), a integracao e os vinculos de uma clinica nunca aparecem
// para a outra, so a gestao le e so o servidor grava a integracao, e o
// vinculo nunca casa um cadastro de outra clinica.

const admin = adminClient();
const sufixo = crypto.randomUUID().slice(0, 8);
// Senha nova a cada execucao: o repositorio e publico.
const SENHA = `Rls!${crypto.randomUUID()}`;

let clinicaA = "";
let clinicaB = "";
let profissionalA = "";
let profissionalB = "";

async function criarUsuario(
  email: string,
  clinicId: string,
  role: string,
): Promise<void> {
  const { data } = await admin.auth.admin.createUser({
    email,
    password: SENHA,
    email_confirm: true,
    user_metadata: { name: email.split("@")[0] },
  });
  await admin.from("clinic_member").insert({
    clinic_id: clinicId,
    user_id: data.user!.id,
    role,
    status: "ativo",
  });
}

async function logado(email: string) {
  const cliente = anonClient();
  const { error } = await cliente.auth.signInWithPassword({
    email,
    password: SENHA,
  });
  if (error) {
    throw new Error(`login ${email}: ${error.message}`);
  }
  return cliente;
}

const email = (papel: string) => `integ-${papel}-${sufixo}@teste.dev`;

beforeAll(async () => {
  const { data: clinicas } = await admin
    .from("clinic")
    .insert([
      { name: `Integ A ${sufixo}`, slug: `integ-a-${sufixo}`, e_de_teste: true },
      { name: `Integ B ${sufixo}`, slug: `integ-b-${sufixo}`, e_de_teste: true },
    ])
    .select("id, slug")
    .throwOnError();
  clinicaA = clinicas!.find((c) => c.slug === `integ-a-${sufixo}`)!.id as string;
  clinicaB = clinicas!.find((c) => c.slug === `integ-b-${sufixo}`)!.id as string;

  await Promise.all([
    criarUsuario(email("admin-a"), clinicaA, "admin"),
    criarUsuario(email("recepcao-a"), clinicaA, "recepcao"),
    criarUsuario(email("admin-b"), clinicaB, "admin"),
  ]);

  const { data: profissionais } = await admin
    .from("professional")
    .insert([
      { clinic_id: clinicaA, name: "Profissional A" },
      { clinic_id: clinicaB, name: "Profissional B" },
    ])
    .select("id, clinic_id")
    .throwOnError();
  profissionalA = profissionais!.find((p) => p.clinic_id === clinicaA)!
    .id as string;
  profissionalB = profissionais!.find((p) => p.clinic_id === clinicaB)!
    .id as string;

  // A integracao das duas clinicas, gravada pelo servidor (service role).
  await admin
    .from("integracao_de_agenda")
    .insert([
      { clinic_id: clinicaA, sistema: "quarkclinic" },
      { clinic_id: clinicaB, sistema: "conceive" },
    ])
    .throwOnError();
  await admin
    .from("integracao_de_agenda_secret")
    .insert({
      clinic_id: clinicaA,
      credenciais: { sistema: "quarkclinic", authToken: `tok-${sufixo}` },
    })
    .throwOnError();
  await admin
    .from("integracao_de_agenda_vinculo")
    .insert({
      clinic_id: clinicaA,
      tipo: "profissional",
      local_id: profissionalA,
      externo_id: "10",
      externo_nome: "Profissional de la",
    })
    .throwOnError();
});

afterAll(async () => {
  await admin.from("clinic").delete().in("id", [clinicaA, clinicaB]);
  for (let pagina = 1; pagina <= 10; pagina++) {
    const { data } = await admin.auth.admin.listUsers({
      page: pagina,
      perPage: 200,
    });
    const usuarios = data?.users ?? [];
    for (const usuario of usuarios) {
      if (usuario.email?.includes(`-${sufixo}@teste.dev`)) {
        await admin.auth.admin.deleteUser(usuario.id);
      }
    }
    if (usuarios.length < 200) {
      break;
    }
  }
});

describe("integracao_de_agenda", () => {
  it("a gestão lê a da própria clínica; a da outra volta vazia; a recepção não lê", async () => {
    const adminA = await logado(email("admin-a"));
    const { data: minha } = await adminA
      .from("integracao_de_agenda")
      .select("clinic_id, sistema");
    expect(minha).toEqual([{ clinic_id: clinicaA, sistema: "quarkclinic" }]);

    const { data: alheia, error } = await adminA
      .from("integracao_de_agenda")
      .select("sistema")
      .eq("clinic_id", clinicaB);
    expect(error).toBeNull();
    expect(alheia).toHaveLength(0);

    const recepcao = await logado(email("recepcao-a"));
    const { data: daRecepcao } = await recepcao
      .from("integracao_de_agenda")
      .select("sistema");
    expect(daRecepcao ?? []).toHaveLength(0);
  });

  it("ninguém grava pela sessão, nem o administrador da própria clínica", async () => {
    const adminA = await logado(email("admin-a"));
    const mudanca = await adminA
      .from("integracao_de_agenda")
      .update({ sistema: "conceive" })
      .eq("clinic_id", clinicaA)
      .select("clinic_id");
    expect(mudanca.data ?? []).toHaveLength(0);
    const remocao = await adminA
      .from("integracao_de_agenda")
      .delete()
      .eq("clinic_id", clinicaA)
      .select("clinic_id");
    expect(remocao.data ?? []).toHaveLength(0);
    // Anti falso positivo: a linha continua como o servidor gravou.
    const { data: conferida } = await admin
      .from("integracao_de_agenda")
      .select("sistema")
      .eq("clinic_id", clinicaA)
      .single();
    expect(conferida?.sistema).toBe("quarkclinic");
  });
});

describe("integracao_de_agenda_secret", () => {
  it("a credencial não é lida nem gravada pela sessão, nem pelo administrador", async () => {
    const adminA = await logado(email("admin-a"));
    const leitura = await adminA
      .from("integracao_de_agenda_secret")
      .select("credenciais");
    expect(leitura.data ?? []).toHaveLength(0);
    const gravacao = await adminA
      .from("integracao_de_agenda_secret")
      .update({ credenciais: { sistema: "quarkclinic", authToken: "x" } })
      .eq("clinic_id", clinicaA)
      .select("clinic_id");
    expect(gravacao.data ?? []).toHaveLength(0);
    // Anti falso positivo: ela existe e continua a mesma.
    const { data: guardada } = await admin
      .from("integracao_de_agenda_secret")
      .select("credenciais")
      .eq("clinic_id", clinicaA)
      .single();
    expect(
      (guardada?.credenciais as { authToken?: string } | null)?.authToken,
    ).toBe(`tok-${sufixo}`);
  });
});

describe("integracao_de_agenda_vinculo", () => {
  it("a gestão lê e grava os da própria clínica; os da outra voltam vazios", async () => {
    const adminA = await logado(email("admin-a"));
    const { data: meus } = await adminA
      .from("integracao_de_agenda_vinculo")
      .select("externo_id");
    expect(meus).toEqual([{ externo_id: "10" }]);

    const adminB = await logado(email("admin-b"));
    const { data: alheios, error } = await adminB
      .from("integracao_de_agenda_vinculo")
      .select("externo_id")
      .eq("clinic_id", clinicaA);
    expect(error).toBeNull();
    expect(alheios).toHaveLength(0);

    const troca = await adminA
      .from("integracao_de_agenda_vinculo")
      .update({ externo_id: "11" })
      .eq("clinic_id", clinicaA)
      .eq("local_id", profissionalA)
      .select("externo_id");
    expect(troca.data).toEqual([{ externo_id: "11" }]);
  });

  it("o vínculo nunca entra na clínica de outro, nem casa cadastro de outra clínica", async () => {
    const adminB = await logado(email("admin-b"));
    // Na clinica A, por quem e da B: a policy recusa.
    const naOutra = await adminB.from("integracao_de_agenda_vinculo").insert({
      clinic_id: clinicaA,
      tipo: "profissional",
      local_id: profissionalA,
      externo_id: "99",
    });
    expect(naOutra.error).not.toBeNull();
    // Na propria clinica, com o profissional da A: o gatilho recusa.
    const cadastroAlheio = await adminB
      .from("integracao_de_agenda_vinculo")
      .insert({
        clinic_id: clinicaB,
        tipo: "profissional",
        local_id: profissionalA,
        externo_id: "99",
      });
    expect(cadastroAlheio.error?.code).toBe("23503");
    // O da propria clinica entra.
    const certo = await adminB.from("integracao_de_agenda_vinculo").insert({
      clinic_id: clinicaB,
      tipo: "profissional",
      local_id: profissionalB,
      externo_id: "7",
    });
    expect(certo.error).toBeNull();
  });

  it("a recepção não lê nem grava vínculo", async () => {
    const recepcao = await logado(email("recepcao-a"));
    const { data } = await recepcao
      .from("integracao_de_agenda_vinculo")
      .select("externo_id");
    expect(data ?? []).toHaveLength(0);
    const gravacao = await recepcao.from("integracao_de_agenda_vinculo").insert({
      clinic_id: clinicaA,
      tipo: "profissional",
      local_id: profissionalA,
      externo_id: "5",
    });
    expect(gravacao.error).not.toBeNull();
  });

  it("desconectar (apagar a integração) leva a credencial e os vínculos junto", async () => {
    await admin
      .from("integracao_de_agenda")
      .delete()
      .eq("clinic_id", clinicaA)
      .throwOnError();
    const [{ data: segredos }, { data: vinculos }] = await Promise.all([
      admin
        .from("integracao_de_agenda_secret")
        .select("clinic_id")
        .eq("clinic_id", clinicaA),
      admin
        .from("integracao_de_agenda_vinculo")
        .select("id")
        .eq("clinic_id", clinicaA),
    ]);
    expect(segredos).toHaveLength(0);
    expect(vinculos).toHaveLength(0);
  });
});
