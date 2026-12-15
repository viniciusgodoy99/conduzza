"use server";

import { randomBytes } from "node:crypto";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { dadosDaClinicaSchema } from "@/components/configuracoes/dados-da-clinica";
import {
  barrarMexidaEmAdmin,
  recusaDaEquipe,
  recusaDePapelDeAdmin,
} from "@/components/configuracoes/papel-na-equipe";
import { getSessionContext } from "@/lib/auth/active-clinic";
import { normalizarTexto } from "@/lib/domain/attribution";
import {
  recusaDaEtapaUsadaPorAutomacao,
  recusaDaEtiquetaUsadaPorAutomacao,
} from "@/lib/domain/automacoes-de-fluxo";
import {
  ICONES_DE_ETAPA,
  LIMITE_DA_DESCRICAO,
  TERMOS_DE_QUEM,
  dicaDaOrdemFixa,
  ehRecusaDaOrdemFixa,
  normalizarDescricaoDaEtapa,
  traduzirRecusaDaJornada,
  trocaDeOrdemPermitida,
  type EtapaDaJornada,
} from "@/lib/domain/jornada";
import { normalizarContaDeAnuncios } from "@/lib/domain/meta-anuncios";
import {
  canEdit,
  ehAdminPleno,
  PAPEIS_NA_TELA,
  papelDoBanco,
  papelNaTela,
  permissionHint,
} from "@/lib/domain/permissions";
import type { PapelNaTela, Role } from "@/lib/domain/permissions";
import { repescarConversoesDaMeta } from "@/lib/jobs/repescar-conversoes-meta";
import { lerMarcasDaClinica } from "@/lib/queries/implementadores";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

// Acoes de equipe: liberar quem pediu entrada por codigo, recusar, mudar o
// papel de quem ja esta na clinica, tirar e devolver acesso, e gerir o codigo
// de acesso. Tudo com a sessao do usuario (RLS aplica) e com checagem
// explicita de papel: administrador e gestor gerenciam a equipe (decisao do
// dono em 25/08/2026), com o gestor barrado em tudo que envolve administrador.
//
// Implementador (onda 5, item 18): no banco e um vinculo admin com a marca
// (membro_implementador). Ele gerencia a equipe como o administrador, mas
// fica como o gestor diante de administrador e de outro Implementador
// (P18-2), e so o administrador pleno (sem a marca) faz alguem
// Implementador (P18-4). Dar ou tirar o papel passa pelas RPCs
// entrar_como_implementador e deixar_de_ser_implementador, que gravam papel
// e marca na mesma transacao (com a sessao: a RLS e os gatilhos decidem).

export type TeamActionResult = { ok: boolean; error?: string };

// O papel como a tela o escolhe: os cinco do banco e o Implementador.
const papelSchema = z.enum(PAPEIS_NA_TELA);

const alvoSchema = z.object({ user_id: z.uuid() });
const mudarPapelSchema = z.object({ user_id: z.uuid(), papel: papelSchema });
const vincularProfissionalSchema = z.object({
  user_id: z.uuid(),
  /** nulo desfaz o vinculo */
  professional_id: z.uuid().nullable(),
});

async function requireGestorOuAdmin() {
  const context = await getSessionContext();
  if (!context?.active) {
    return { error: "Sessão expirada. Entre de novo." as const };
  }
  const { role } = context.active;
  if (!canEdit(role, "configuracoes")) {
    return {
      error:
        permissionHint(role, "configuracoes") ??
        "Somente administradores e gestores gerenciam a equipe.",
    };
  }
  return {
    context,
    clinicId: context.active.clinicId,
    role,
    // Administrador sem a marca de Implementador: so ele mexe em
    // administrador e da o papel de administrador ou de Implementador.
    pleno: ehAdminPleno(role, context.active.implementador),
  };
}

// Os gatilhos de clinic_member (migrations 20260825160000 e 20261025110000)
// recusam em portugues e ja explicam o motivo; as RPCs do Implementador
// recusam com uma chave (papel_mudou, ja_e_implementador). Repassar o motivo
// ajuda muito mais que um "algo deu errado" generico. Erro de policy nao
// vaza detalhe: vira permissao (recusaDaEquipe).
function mensagemDeErro(
  error: { code?: string; message?: string } | null,
  fallback: string,
): string {
  return recusaDaEquipe(error) ?? fallback;
}

async function auditar(
  supabase: Awaited<ReturnType<typeof createClient>>,
  clinicId: string,
  userId: string,
  action: string,
  entityId: string,
  entity = "clinic_member",
): Promise<void> {
  await supabase.from("audit_log").insert({
    clinic_id: clinicId,
    user_id: userId,
    action,
    entity,
    entity_id: entityId,
  });
}

/**
 * A pessoa tem a marca de Implementador nesta clinica? So se pergunta de
 * quem tem o vinculo admin (a marca so existe nele). Nulo: a leitura falhou
 * (quem precisa da resposta para decidir recusa e pede para tentar de novo).
 */
async function alvoEImplementador(
  supabase: Awaited<ReturnType<typeof createClient>>,
  clinicId: string,
  userId: string,
  role: Role,
): Promise<boolean | null> {
  if (role !== "admin") {
    return false;
  }
  const marcas = await lerMarcasDaClinica(supabase, clinicId);
  return marcas.ok ? marcas.ids.has(userId) : null;
}

const MARCA_NAO_CONFERIDA =
  "Não foi possível conferir o papel desta pessoa. Tente de novo.";

/**
 * Quem nao e administrador pleno nao tira nem devolve o acesso de
 * administrador ou de Implementador (P18-2). A marca so muda a frase: sem
 * conseguir le-la, vale a de administrador (o gatilho do banco recusa do
 * mesmo jeito). Administrador pleno: nulo.
 */
async function recusaDiante(
  supabase: Awaited<ReturnType<typeof createClient>>,
  guard: { clinicId: string; pleno: boolean },
  alvoId: string,
  alvo: Alvo,
): Promise<string | null> {
  if (guard.pleno) {
    return null;
  }
  const implementador = await alvoEImplementador(
    supabase,
    guard.clinicId,
    alvoId,
    alvo.role,
  );
  return barrarMexidaEmAdmin(
    false,
    papelNaTela(alvo.role, implementador === true),
  );
}

// O cadastro de profissional que o usuario com papel Profissional vai ser:
// precisa existir NESTA clinica e estar ativo (inativo some da Agenda). A
// leitura e pela sessao, entao a RLS ja recorta a clinica; o gatilho
// exigir_cadastro_da_mesma_clinica confere de novo no banco.
async function conferirProfissional(
  supabase: Awaited<ReturnType<typeof createClient>>,
  clinicId: string,
  professionalId: string,
): Promise<string | null> {
  const { data, error } = await supabase
    .from("professional")
    .select("id, active")
    .eq("clinic_id", clinicId)
    .eq("id", professionalId)
    .maybeSingle();
  if (error) {
    return "Não foi possível conferir o profissional. Tente de novo.";
  }
  if (!data) {
    return "Este profissional não faz parte da clínica.";
  }
  if (!data.active) {
    return "Este profissional está desativado em Cadastros. Reative antes de ligar.";
  }
  return null;
}

type Alvo = { role: Role; status: "ativo" | "pendente" | "inativo" };

async function carregarAlvo(
  supabase: Awaited<ReturnType<typeof createClient>>,
  clinicId: string,
  userId: string,
): Promise<Alvo | null> {
  const { data } = await supabase
    .from("clinic_member")
    .select("role, status")
    .eq("clinic_id", clinicId)
    .eq("user_id", userId)
    .maybeSingle();
  return (data as Alvo | null) ?? null;
}

// Guarda de aplicacao rodada ANTES do banco (barrarMexidaEmAdmin e
// recusaDePapelDeAdmin, em components/configuracoes/papel-na-equipe.ts). Os
// gatilhos recusam do mesmo jeito, mas aqui a recusa sai antes da escrita e
// com o nome da acao certa.

export async function aprovarMembroAction(
  userId: string,
  papel: string,
  /**
   * So vale para o papel Profissional: o cadastro da agenda que a pessoa
   * vai ser. Opcional, porque o vinculo tambem se faz depois, na lista.
   */
  professionalId?: string | null,
): Promise<TeamActionResult> {
  const guard = await requireGestorOuAdmin();
  if ("error" in guard) {
    return { ok: false, error: guard.error };
  }
  const parsedUser = z.uuid().safeParse(userId);
  const parsedPapel = papelSchema.safeParse(papel);
  const parsedProfissional = z
    .uuid()
    .nullable()
    .optional()
    .safeParse(professionalId);
  if (
    !parsedUser.success ||
    !parsedPapel.success ||
    !parsedProfissional.success
  ) {
    return { ok: false, error: "Dados inválidos." };
  }
  const recusaDoPapel = recusaDePapelDeAdmin(
    guard.pleno,
    parsedPapel.data,
    "liberar",
  );
  if (recusaDoPapel) {
    return { ok: false, error: recusaDoPapel };
  }

  const supabase = await createClient();
  if (parsedPapel.data === "implementador") {
    return liberarComoImplementador(supabase, guard, parsedUser.data);
  }
  const papelEscolhido: Role = parsedPapel.data;
  const vinculo =
    papelEscolhido === "profissional"
      ? (parsedProfissional.data ?? null)
      : null;
  if (vinculo) {
    const recusa = await conferirProfissional(
      supabase,
      guard.clinicId,
      vinculo,
    );
    if (recusa) {
      return { ok: false, error: recusa };
    }
  }

  const { data, error } = await supabase
    .from("clinic_member")
    .update({
      status: "ativo",
      role: papelEscolhido,
      ...(vinculo ? { professional_id: vinculo } : {}),
    })
    .eq("clinic_id", guard.clinicId)
    .eq("user_id", parsedUser.data)
    .eq("status", "pendente")
    .select("user_id");
  if (error) {
    return {
      ok: false,
      error: mensagemDeErro(error, "Não foi possível liberar o acesso."),
    };
  }
  if (!data || data.length === 0) {
    return { ok: false, error: "Este pedido já foi tratado." };
  }

  await auditar(
    supabase,
    guard.clinicId,
    guard.context.userId,
    "liberou_acesso",
    parsedUser.data,
  );
  if (vinculo) {
    await auditar(
      supabase,
      guard.clinicId,
      guard.context.userId,
      "vinculou_profissional",
      parsedUser.data,
    );
  }
  revalidatePath("/configuracoes");
  return { ok: true };
}

type GuardaDaEquipe = {
  context: { userId: string };
  clinicId: string;
  pleno: boolean;
};

/**
 * Libera o pedido de entrada como Implementador: o vinculo pendente vira
 * admin ativo e ganha a marca, na mesma transacao (RPC; o papel lido no
 * pedido confere que ninguem mexeu antes). So o administrador pleno chega
 * aqui (a action confere; a RPC confere de novo).
 */
async function liberarComoImplementador(
  supabase: Awaited<ReturnType<typeof createClient>>,
  guard: GuardaDaEquipe,
  userId: string,
): Promise<TeamActionResult> {
  const alvo = await carregarAlvo(supabase, guard.clinicId, userId);
  if (!alvo || alvo.status !== "pendente") {
    return { ok: false, error: "Este pedido já foi tratado." };
  }
  const { error } = await supabase.rpc("entrar_como_implementador", {
    p_clinic_id: guard.clinicId,
    p_user_id: userId,
    p_situacao_lida: "pendente",
    p_papel_lido: alvo.role,
  });
  if (error) {
    return {
      ok: false,
      error: (error.message ?? "").includes("papel_mudou")
        ? "Este pedido já foi tratado."
        : mensagemDeErro(error, "Não foi possível liberar o acesso."),
    };
  }
  await auditar(
    supabase,
    guard.clinicId,
    guard.context.userId,
    "liberou_acesso",
    userId,
  );
  await auditar(
    supabase,
    guard.clinicId,
    guard.context.userId,
    "marcou_implementador",
    userId,
  );
  revalidatePath("/configuracoes");
  return { ok: true };
}

/**
 * Liga (ou desliga, com nulo) o usuario de papel Profissional ao cadastro de
 * profissional da agenda (achados 1, 31 e 120). Sem esse vinculo, o
 * user_professional_id() do banco e nulo: a Agenda, o Inicio e os Resultados
 * do profissional ficam vazios e as policies recusam qualquer agendamento
 * dele. Antes, o unico caminho era SQL direto.
 */
export async function vincularProfissionalAction(
  input: unknown,
): Promise<TeamActionResult> {
  const guard = await requireGestorOuAdmin();
  if ("error" in guard) {
    return { ok: false, error: guard.error };
  }
  const parsed = vincularProfissionalSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: "Dados inválidos." };
  }
  const { user_id: alvoId, professional_id: profissionalId } = parsed.data;

  const supabase = await createClient();
  const alvo = await carregarAlvo(supabase, guard.clinicId, alvoId);
  if (!alvo) {
    return { ok: false, error: "Esta pessoa não faz parte da equipe." };
  }
  if (alvo.role !== "profissional") {
    return {
      ok: false,
      error:
        "Só quem tem o papel Profissional é ligado a um profissional da agenda.",
    };
  }
  if (profissionalId) {
    const recusa = await conferirProfissional(
      supabase,
      guard.clinicId,
      profissionalId,
    );
    if (recusa) {
      return { ok: false, error: recusa };
    }
  }

  const { data, error } = await supabase
    .from("clinic_member")
    .update({ professional_id: profissionalId })
    .eq("clinic_id", guard.clinicId)
    .eq("user_id", alvoId)
    .eq("role", "profissional")
    .select("user_id");
  if (error) {
    return {
      ok: false,
      error: mensagemDeErro(
        error,
        "Não foi possível ligar ao profissional da agenda.",
      ),
    };
  }
  if (!data || data.length === 0) {
    return {
      ok: false,
      error: "O papel mudou em outro lugar. Recarregue a página.",
    };
  }

  await auditar(
    supabase,
    guard.clinicId,
    guard.context.userId,
    profissionalId ? "vinculou_profissional" : "desvinculou_profissional",
    alvoId,
  );
  revalidatePath("/configuracoes");
  revalidatePath("/agenda");
  revalidatePath("/inicio");
  revalidatePath("/relatorios");
  return { ok: true };
}

export async function recusarMembroAction(
  userId: string,
): Promise<TeamActionResult> {
  const guard = await requireGestorOuAdmin();
  if ("error" in guard) {
    return { ok: false, error: guard.error };
  }
  const parsedUser = z.uuid().safeParse(userId);
  if (!parsedUser.success) {
    return { ok: false, error: "Dados inválidos." };
  }

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("clinic_member")
    .delete()
    .eq("clinic_id", guard.clinicId)
    .eq("user_id", parsedUser.data)
    .eq("status", "pendente")
    .select("user_id");
  if (error) {
    return {
      ok: false,
      error: mensagemDeErro(error, "Não foi possível recusar o pedido."),
    };
  }
  if (!data || data.length === 0) {
    return { ok: false, error: "Este pedido já foi tratado." };
  }
  await auditar(
    supabase,
    guard.clinicId,
    guard.context.userId,
    "recusou_acesso",
    parsedUser.data,
  );
  revalidatePath("/configuracoes");
  return { ok: true };
}

export async function mudarPapelAction(
  input: unknown,
): Promise<TeamActionResult> {
  const guard = await requireGestorOuAdmin();
  if ("error" in guard) {
    return { ok: false, error: guard.error };
  }
  const parsed = mudarPapelSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: "Dados inválidos." };
  }
  const { user_id: alvoId, papel } = parsed.data;
  if (alvoId === guard.context.userId) {
    return { ok: false, error: "Você não altera o próprio papel." };
  }

  const supabase = await createClient();
  const alvo = await carregarAlvo(supabase, guard.clinicId, alvoId);
  if (!alvo) {
    return { ok: false, error: "Esta pessoa não faz parte da equipe." };
  }
  // A marca so importa no vinculo admin (nulo: a leitura falhou).
  const implementador = await alvoEImplementador(
    supabase,
    guard.clinicId,
    alvoId,
    alvo.role,
  );
  const papelAtual = papelNaTela(alvo.role, implementador === true);
  const barrado = barrarMexidaEmAdmin(guard.pleno, papelAtual);
  if (barrado) {
    return { ok: false, error: barrado };
  }
  const recusaDoPapel = recusaDePapelDeAdmin(guard.pleno, papel, "trocar");
  if (recusaDoPapel) {
    return { ok: false, error: recusaDoPapel };
  }
  // So o administrador pleno chega aqui diante de um admin. Sem conferir a
  // marca, nao da para saber se a troca e "tirar a marca" ou "trocar o
  // papel": recusa e pede para tentar de novo.
  if (implementador === null) {
    return { ok: false, error: MARCA_NAO_CONFERIDA };
  }
  if (papelAtual === papel) {
    return { ok: true };
  }
  if (papel === "implementador") {
    return fazerImplementador(supabase, guard, alvoId, alvo);
  }
  if (implementador) {
    return tirarImplementador(supabase, guard, alvoId, papel);
  }

  // Update condicional pelo papel lido: se alguem mudou antes numa outra aba,
  // nenhuma linha volta e a tela avisa em vez de sobrescrever calada.
  const { data, error } = await supabase
    .from("clinic_member")
    .update({ role: papel })
    .eq("clinic_id", guard.clinicId)
    .eq("user_id", alvoId)
    .eq("role", alvo.role)
    .select("user_id");
  if (error) {
    return {
      ok: false,
      error: mensagemDeErro(error, "Não foi possível mudar o papel."),
    };
  }
  if (!data || data.length === 0) {
    return {
      ok: false,
      error: "O papel mudou em outro lugar. Recarregue a página.",
    };
  }

  await auditar(
    supabase,
    guard.clinicId,
    guard.context.userId,
    "mudou_papel",
    alvoId,
  );
  revalidatePath("/configuracoes");
  return { ok: true };
}

/**
 * Faz de quem ja esta na equipe o Implementador: o papel vira admin (se
 * ainda nao era) e a marca entra, na mesma transacao (RPC, com o papel lido:
 * aba desatualizada recebe papel_mudou). Quem esta sem acesso volta antes
 * pelo Reativar.
 */
async function fazerImplementador(
  supabase: Awaited<ReturnType<typeof createClient>>,
  guard: GuardaDaEquipe,
  alvoId: string,
  alvo: Alvo,
): Promise<TeamActionResult> {
  if (alvo.status !== "ativo") {
    return {
      ok: false,
      error:
        alvo.status === "pendente"
          ? "Libere o pedido de entrada no quadro de pedidos."
          : "Esta pessoa está sem acesso. Use Reativar antes de fazer dela implementador.",
    };
  }
  const { error } = await supabase.rpc("entrar_como_implementador", {
    p_clinic_id: guard.clinicId,
    p_user_id: alvoId,
    p_situacao_lida: alvo.status,
    p_papel_lido: alvo.role,
  });
  if (error) {
    return {
      ok: false,
      error: mensagemDeErro(error, "Não foi possível mudar o papel."),
    };
  }
  if (alvo.role !== "admin") {
    await auditar(
      supabase,
      guard.clinicId,
      guard.context.userId,
      "mudou_papel",
      alvoId,
    );
  }
  await auditar(
    supabase,
    guard.clinicId,
    guard.context.userId,
    "marcou_implementador",
    alvoId,
  );
  revalidatePath("/configuracoes");
  return { ok: true };
}

/**
 * Tira a marca de Implementador: para Administrador, so a marca sai (vira
 * administrador pleno); para outro papel, o papel troca e a marca sai pelo
 * gatilho do banco (RPC; papel_mudou se a marca ja tinha saido).
 */
async function tirarImplementador(
  supabase: Awaited<ReturnType<typeof createClient>>,
  guard: GuardaDaEquipe,
  alvoId: string,
  papel: PapelNaTela,
): Promise<TeamActionResult> {
  const papelNovo = papelDoBanco(papel);
  const { error } = await supabase.rpc("deixar_de_ser_implementador", {
    p_clinic_id: guard.clinicId,
    p_user_id: alvoId,
    p_papel_novo: papelNovo,
  });
  if (error) {
    return {
      ok: false,
      error: mensagemDeErro(error, "Não foi possível mudar o papel."),
    };
  }
  await auditar(
    supabase,
    guard.clinicId,
    guard.context.userId,
    "tirou_implementador",
    alvoId,
  );
  if (papelNovo !== "admin") {
    await auditar(
      supabase,
      guard.clinicId,
      guard.context.userId,
      "mudou_papel",
      alvoId,
    );
  }
  revalidatePath("/configuracoes");
  return { ok: true };
}

export async function desativarMembroAction(
  input: unknown,
): Promise<TeamActionResult> {
  const guard = await requireGestorOuAdmin();
  if ("error" in guard) {
    return { ok: false, error: guard.error };
  }
  const parsed = alvoSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: "Dados inválidos." };
  }
  const alvoId = parsed.data.user_id;
  if (alvoId === guard.context.userId) {
    return { ok: false, error: "Você não tira o próprio acesso." };
  }

  const supabase = await createClient();
  const alvo = await carregarAlvo(supabase, guard.clinicId, alvoId);
  if (!alvo) {
    return { ok: false, error: "Esta pessoa não faz parte da equipe." };
  }
  const barrado = await recusaDiante(supabase, guard, alvoId, alvo);
  if (barrado) {
    return { ok: false, error: barrado };
  }

  const { data, error } = await supabase
    .from("clinic_member")
    .update({ status: "inativo" })
    .eq("clinic_id", guard.clinicId)
    .eq("user_id", alvoId)
    .eq("status", "ativo")
    .select("user_id");
  if (error) {
    return {
      ok: false,
      error: mensagemDeErro(error, "Não foi possível tirar o acesso."),
    };
  }
  if (!data || data.length === 0) {
    return { ok: false, error: "Esta pessoa já está sem acesso." };
  }

  await auditar(
    supabase,
    guard.clinicId,
    guard.context.userId,
    "desativou_acesso",
    alvoId,
  );
  revalidatePath("/configuracoes");
  return { ok: true };
}

export async function reativarMembroAction(
  input: unknown,
): Promise<TeamActionResult> {
  const guard = await requireGestorOuAdmin();
  if ("error" in guard) {
    return { ok: false, error: guard.error };
  }
  const parsed = alvoSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: "Dados inválidos." };
  }
  const alvoId = parsed.data.user_id;
  if (alvoId === guard.context.userId) {
    return { ok: false, error: "Você não altera o próprio acesso." };
  }

  const supabase = await createClient();
  const alvo = await carregarAlvo(supabase, guard.clinicId, alvoId);
  if (!alvo) {
    return { ok: false, error: "Esta pessoa não faz parte da equipe." };
  }
  const barrado = await recusaDiante(supabase, guard, alvoId, alvo);
  if (barrado) {
    return { ok: false, error: barrado };
  }

  const { data, error } = await supabase
    .from("clinic_member")
    .update({ status: "ativo" })
    .eq("clinic_id", guard.clinicId)
    .eq("user_id", alvoId)
    .eq("status", "inativo")
    .select("user_id");
  if (error) {
    return {
      ok: false,
      error: mensagemDeErro(error, "Não foi possível devolver o acesso."),
    };
  }
  if (!data || data.length === 0) {
    return { ok: false, error: "Esta pessoa já tem acesso." };
  }

  await auditar(
    supabase,
    guard.clinicId,
    guard.context.userId,
    "reativou_acesso",
    alvoId,
  );
  revalidatePath("/configuracoes");
  return { ok: true };
}

export async function gerarNovoCodigoAction(): Promise<TeamActionResult> {
  const guard = await requireGestorOuAdmin();
  if ("error" in guard) {
    return { ok: false, error: guard.error };
  }
  const supabase = await createClient();
  // Codigo e segredo de acesso: gerador criptografico (randomBytes), nunca
  // Math.random, que e previsivel. 10 caracteres de alfabeto sem ambiguidade.
  // O unique do banco confere; o valor antigo para de funcionar na hora, que
  // e o objetivo da rotacao. A tabela clinic_access_code e legivel e
  // atualizavel por administrador e gestor (policy propria, migration
  // 20260925110000, decisao do dono de 24/09/2026).
  const alfabeto = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = randomBytes(10);
  const novo = Array.from(
    bytes,
    (byte) => alfabeto[byte % alfabeto.length],
  ).join("");
  // .select() porque a RLS filtra o UPDATE sem erro: zero linhas e recusa,
  // nunca "funcionou" (achados 0 e 122).
  const { data, error } = await supabase
    .from("clinic_access_code")
    .update({ code: novo })
    .eq("clinic_id", guard.clinicId)
    .select("clinic_id");
  if (error) {
    return { ok: false, error: "Não foi possível gerar um código novo." };
  }
  if (!data || data.length === 0) {
    return {
      ok: false,
      error:
        "O código não mudou: seu perfil não gira o código desta clínica. O código antigo continua valendo.",
    };
  }
  await auditar(
    supabase,
    guard.clinicId,
    guard.context.userId,
    "gerou_codigo_da_clinica",
    guard.clinicId,
    "clinic_access_code",
  );
  revalidatePath("/configuracoes");
  return { ok: true };
}

export async function alternarCodigoAction(
  ativo: unknown,
): Promise<TeamActionResult> {
  const guard = await requireGestorOuAdmin();
  if ("error" in guard) {
    return { ok: false, error: guard.error };
  }
  const parsed = z.boolean().safeParse(ativo);
  if (!parsed.success) {
    return { ok: false, error: "Dados inválidos." };
  }
  // RPC e nao UPDATE direto em clinic: a policy de UPDATE de clinic e so do
  // administrador (ela tambem abre nome e fuso), e o gestor gerencia o
  // codigo. A funcao confere admin ou gestor e altera SO allow_code_signup;
  // recusa vira erro, nunca zero linhas caladas (achados 0 e 122).
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("definir_entrada_por_codigo", {
    p_clinic_id: guard.clinicId,
    p_ativo: parsed.data,
  });
  if (error || data !== parsed.data) {
    return {
      ok: false,
      error:
        error?.code === "42501"
          ? "Seu perfil não altera a entrada por código."
          : "Não foi possível alterar a entrada por código.",
    };
  }
  await auditar(
    supabase,
    guard.clinicId,
    guard.context.userId,
    parsed.data ? "ligou_entrada_por_codigo" : "desligou_entrada_por_codigo",
    guard.clinicId,
    "clinic",
  );
  revalidatePath("/configuracoes");
  return { ok: true };
}

/**
 * Aba "Clinica" (achado 123): nome e fuso. So o administrador, porque o nome
 * e o que o paciente le nas mensagens automaticas e o fuso move a regua, a
 * agenda e o corte de hoje e amanha. O UPDATE vai pela sessao: a policy
 * "admin da clinica edita a clinica" e quem autoriza; o guard daqui so
 * explica antes.
 */
export async function salvarDadosDaClinicaAction(
  entrada: unknown,
): Promise<TeamActionResult> {
  const context = await getSessionContext();
  if (!context?.active) {
    return { ok: false, error: "Sessão expirada. Entre de novo." };
  }
  if (context.active.role !== "admin") {
    return {
      ok: false,
      error: "Somente o administrador altera o nome e o fuso da clínica.",
    };
  }
  const parsed = dadosDaClinicaSchema.safeParse(entrada);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Dados inválidos.",
    };
  }
  const clinicId = context.active.clinicId;

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("clinic")
    .update({ name: parsed.data.nome, timezone: parsed.data.timezone })
    .eq("id", clinicId)
    .select("id");
  if (error) {
    return { ok: false, error: "Não foi possível salvar os dados da clínica." };
  }
  if (!data || data.length === 0) {
    return {
      ok: false,
      error: "Somente o administrador altera o nome e o fuso da clínica.",
    };
  }

  await auditar(
    supabase,
    clinicId,
    context.userId,
    "editou_dados_da_clinica",
    clinicId,
    "clinic",
  );
  // O nome aparece na barra superior e no seletor de clinica; o fuso, em toda
  // tela com hora. Revalida o layout inteiro.
  revalidatePath("/", "layout");
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Jornada da clinica (funnel_stage_def): as etapas do funil, configuraveis, no
// modelo da Jornada de Compra do Tintim, com a conversao da Meta morando NA
// etapa. As protecoes de estrutura (chave e papel imutaveis, etapa de sistema
// indelevel, etapa ocupada nao se exclui) sao GATILHOS no banco; estas actions
// so traduzem as recusas para a lingua de quem atende. Cliente de SESSAO
// sempre: quem autoriza e a policy.

const TONS_DE_ETAPA = [
  "neutral",
  "info",
  "warning",
  "success",
  "alert",
] as const;

// O catalogo de icones vem da fonte unica (lib/domain/jornada.ts): o que o
// app sabe desenhar e o que a action aceita, sem espelho para dessincronizar.
const NOMES_DE_ICONES = Object.keys(ICONES_DE_ETAPA) as [string, ...string[]];

const TERMO_CURTO_DEMAIS =
  "Cada termo precisa de pelo menos 2 caracteres, sem contar acentos, marcas de emoji e caracteres invisíveis.";

// O valor da etapa (fixo ou o preco da consulta) e um so: vale para a venda
// (Jornada) e para a conversao que vai aos anuncios (Anuncios e rastreio).
const valorDaEtapaSchema = {
  value_source: z.enum(["service_link", "fixo"]).nullable(),
  value_cents: z.number().int().min(0).max(100_000_000).nullable(),
};
const VALOR_FIXO_SEM_REAIS = "Informe o valor em reais para usar valor fixo.";

// Desde 24/11/2026 (pedido do dono) a Jornada grava so a venda; o evento da
// Meta mora no passo "Conversoes por etapa" de Anuncios e rastreio. O valor so
// vai quando a etapa e venda: desmarcar a venda nao apaga o valor que a
// conversao usa.
const vendaDaEtapaSchema = z
  .object({ is_sale: z.boolean(), ...valorDaEtapaSchema })
  .refine(
    (dados) => dados.value_source !== "fixo" || dados.value_cents !== null,
    { message: VALOR_FIXO_SEM_REAIS },
  );

const etapaDaJornadaSchema = z.object({
  /** ausente = criar etapa nova; presente = editar a existente */
  chave: z
    .string()
    .trim()
    .regex(/^[a-z0-9_]{1,40}$/)
    .nullable(),
  nome: z.string().trim().min(2).max(60),
  tom: z.enum(TONS_DE_ETAPA),
  icone: z.enum(NOMES_DE_ICONES),
  // Termos que movem o lead para esta etapa sozinhos (fase 4). Mesmos limites
  // das palavras-chave de campanha, que sao o molde. O minimo de 2 vale
  // tambem DEPOIS de normalizar (revisao da onda 5; etapaPorTermoChave
  // ignora termo mais curto): a normalizacao tira marcas e invisiveis, e o
  // emoji de tecla (o 1 com U+FE0F e U+20E3) viraria "1". O refine (e nao um
  // min) faz a mensagem chegar na tela: so issue custom vira texto.
  termos_chave: z
    .array(
      z
        .string()
        .trim()
        .min(2)
        .max(40)
        .refine((termo) => normalizarTexto(termo).length >= 2, {
          message: TERMO_CURTO_DEMAIS,
        }),
    )
    .max(20),
  // Quem escreve o termo (02/10/2026): o check termos_de_quem_valido do
  // banco aceita exatamente estes tres.
  termos_de_quem: z.enum(TERMOS_DE_QUEM),
  // Descricao do Kanban (02/10/2026): espacos colapsados e vazio vira null,
  // porque o check descricao_de_etapa_com_tamanho recusa string vazia. O
  // refine (e nao um max) faz a mensagem chegar na tela: so issue custom
  // vira texto para a pessoa.
  descricao: z
    .string()
    .max(2000)
    .nullable()
    .transform(normalizarDescricaoDaEtapa)
    .refine((texto) => texto === null || texto.length <= LIMITE_DA_DESCRICAO, {
      message: `A descrição da etapa cabe em até ${LIMITE_DA_DESCRICAO} caracteres.`,
    }),
  venda: vendaDaEtapaSchema,
});

/** Nome vira chave: sem acento, minusculo, underscore. "Comprou pacote" -> comprou_pacote */
function chaveDoNome(nome: string): string {
  const base = nome
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 32);
  return base.length > 0 ? base : "etapa";
}

// traduzirRecusaDaJornada vive em lib/domain/jornada.ts (pura e testada em
// unidade): la fica a lista das recusas do gatilho proteger_jornada e dos
// checks da tabela que a tela mostra.

export async function salvarEtapaDaJornadaAction(
  entrada: unknown,
): Promise<TeamActionResult> {
  const guard = await requireGestorOuAdmin();
  if ("error" in guard) {
    return { ok: false, error: guard.error };
  }
  const parsed = etapaDaJornadaSchema.safeParse(entrada);
  if (!parsed.success) {
    const amigavel = parsed.error.issues.find(
      (issue) => issue.code === "custom",
    );
    return { ok: false, error: amigavel?.message ?? "Dados inválidos." };
  }
  const dados = parsed.data;
  const supabase = await createClient();

  const conversao = dados.venda.is_sale
    ? {
        is_sale: true,
        value_source: dados.venda.value_source,
        value_cents:
          dados.venda.value_source === "fixo" ? dados.venda.value_cents : null,
      }
    : { is_sale: false };

  if (dados.chave) {
    const { data: linhas, error } = await supabase
      .from("funnel_stage_def")
      .update({
        nome: dados.nome,
        tom: dados.tom,
        icone: dados.icone,
        descricao: dados.descricao,
        termos_chave: dados.termos_chave,
        termos_de_quem: dados.termos_de_quem,
        ...conversao,
      })
      .eq("clinic_id", guard.clinicId)
      .eq("chave", dados.chave)
      .select("id");
    if (error || !linhas || linhas.length === 0) {
      return {
        ok: false,
        error:
          traduzirRecusaDaJornada(error?.message) ??
          "Não foi possível salvar a etapa.",
      };
    }
    await supabase.from("audit_log").insert({
      clinic_id: guard.clinicId,
      user_id: guard.context.userId,
      action: "editou_etapa_da_jornada",
      entity: "funnel_stage_def",
      entity_id: linhas[0]!.id,
    });
  } else {
    // Criar: a chave nasce do nome, com sufixo se ja existir; a posicao entra
    // no fim da jornada. Se a leitura das existentes falhar, PARA: seguir com
    // lista vazia inseriria posicao 10 empatada com a etapa de entrada.
    const { data: existentes, error: erroLeitura } = await supabase
      .from("funnel_stage_def")
      .select("chave, posicao")
      .eq("clinic_id", guard.clinicId);
    if (erroLeitura) {
      return {
        ok: false,
        error: "Não foi possível ler a jornada. Tente de novo.",
      };
    }
    const chaves = new Set((existentes ?? []).map((linha) => linha.chave));
    let chave = chaveDoNome(dados.nome);
    let sufixo = 2;
    while (chaves.has(chave)) {
      chave = `${chaveDoNome(dados.nome).slice(0, 28)}_${sufixo}`;
      sufixo += 1;
    }
    const maiorPosicao = Math.max(
      0,
      ...(existentes ?? []).map((linha) => linha.posicao as number),
    );
    const { data: nova, error } = await supabase
      .from("funnel_stage_def")
      .insert({
        clinic_id: guard.clinicId,
        chave,
        nome: dados.nome,
        posicao: maiorPosicao + 10,
        tom: dados.tom,
        icone: dados.icone,
        descricao: dados.descricao,
        termos_chave: dados.termos_chave,
        termos_de_quem: dados.termos_de_quem,
        ...conversao,
      })
      .select("id")
      .single();
    if (error || !nova) {
      return {
        ok: false,
        error:
          traduzirRecusaDaJornada(error?.message) ??
          mensagemDeErro(error, "Não foi possível criar a etapa."),
      };
    }
    await supabase.from("audit_log").insert({
      clinic_id: guard.clinicId,
      user_id: guard.context.userId,
      action: "criou_etapa_da_jornada",
      entity: "funnel_stage_def",
      entity_id: nova.id,
    });
  }

  revalidatePath("/configuracoes");
  revalidatePath("/leads");
  return { ok: true };
}

const conversoesDasEtapasSchema = z.object({
  etapas: z
    .array(
      z
        .object({
          chave: z.string().trim().regex(/^[a-z0-9_]{1,40}$/),
          // nulo = a etapa nao manda nada
          meta_event_name: z.string().trim().min(1).max(100).nullable(),
          ...valorDaEtapaSchema,
        })
        .refine(
          (dados) =>
            dados.meta_event_name === null ||
            dados.value_source !== "fixo" ||
            dados.value_cents !== null,
          { message: VALOR_FIXO_SEM_REAIS },
        ),
    )
    .min(1)
    .max(60),
});

/**
 * O passo "Conversoes por etapa" de Anuncios e rastreio (pedido do dono em
 * 24/11/2026): grava o evento e o valor de varias etapas de uma vez. Escolher
 * um evento liga a conversao (conversao_ativa); "Nao enviar" tira o evento e
 * deixa o valor, que a venda da Jornada tambem usa. Cada etapa e um UPDATE
 * proprio: uma recusa para no meio e diz qual etapa, e as de antes ficam.
 */
export async function salvarConversoesDasEtapasAction(
  entrada: unknown,
): Promise<TeamActionResult> {
  const guard = await requireGestorOuAdmin();
  if ("error" in guard) {
    return { ok: false, error: guard.error };
  }
  const parsed = conversoesDasEtapasSchema.safeParse(entrada);
  if (!parsed.success) {
    const amigavel = parsed.error.issues.find(
      (issue) => issue.code === "custom",
    );
    return { ok: false, error: amigavel?.message ?? "Dados inválidos." };
  }
  const supabase = await createClient();

  for (const etapa of parsed.data.etapas) {
    const valores = etapa.meta_event_name
      ? {
          meta_event_name: etapa.meta_event_name,
          conversao_ativa: true,
          value_source: etapa.value_source,
          value_cents:
            etapa.value_source === "fixo" ? etapa.value_cents : null,
        }
      : { meta_event_name: null };
    const { data: linhas, error } = await supabase
      .from("funnel_stage_def")
      .update(valores)
      .eq("clinic_id", guard.clinicId)
      .eq("chave", etapa.chave)
      .select("id, nome");
    if (error || !linhas || linhas.length === 0) {
      return {
        ok: false,
        error:
          traduzirRecusaDaJornada(error?.message) ??
          "Não foi possível salvar as conversões. Confira e tente de novo.",
      };
    }
    await supabase.from("audit_log").insert({
      clinic_id: guard.clinicId,
      user_id: guard.context.userId,
      action: "editou_conversao_da_etapa",
      entity: "funnel_stage_def",
      entity_id: linhas[0]!.id,
    });
  }

  revalidatePath("/configuracoes");
  return { ok: true };
}

export async function reordenarEtapaDaJornadaAction(
  chave: unknown,
  direcao: unknown,
): Promise<TeamActionResult> {
  const guard = await requireGestorOuAdmin();
  if ("error" in guard) {
    return { ok: false, error: guard.error };
  }
  const parsedChave = z
    .string()
    .regex(/^[a-z0-9_]{1,40}$/)
    .safeParse(chave);
  const parsedDirecao = z.enum(["subir", "descer"]).safeParse(direcao);
  if (!parsedChave.success || !parsedDirecao.success) {
    return { ok: false, error: "Dados inválidos." };
  }

  // A troca vive na RPC reordenar_etapa_da_jornada (migration 20260909150000):
  // transacao unica com FOR UPDATE e renumeracao completa. A primeira versao
  // fazia duas escritas soltas daqui e podia deixar duas etapas empatadas na
  // mesma posicao para sempre, o que desligava o avanco automatico do funil
  // (achado da revisao adversarial de 09/09/2026). SECURITY INVOKER: a RLS
  // continua decidindo quem reordena.
  const supabase = await createClient();

  // Decisao D6 do dono (21/10/2026): duas etapas do caminho do lead (Novo,
  // Aguardando resposta, Em contato, Agendou e Compareceu) nao trocam de
  // lugar. A tela ja desabilita a seta, mas tela nao protege nada: a regra
  // vale aqui tambem, ANTES da RPC, com a mesma funcao pura da tela. Com o
  // banco de antes da migration 20261023100000 a RPC ainda nao recusa, e a
  // regra pura ja trava Em contato pela chave (revisao de 21/10/2026: a
  // cadeia invertida nesse meio tempo ficaria congelada pela migration).
  // Leitura que falha nao deixa passar.
  const { data: jornada, error: erroDaJornada } = await supabase
    .from("funnel_stage_def")
    .select("chave, nome, papel, posicao")
    .eq("clinic_id", guard.clinicId)
    .order("posicao", { ascending: true })
    .order("chave", { ascending: true });
  if (erroDaJornada || !jornada) {
    return { ok: false, error: "Não foi possível reordenar. Tente de novo." };
  }
  const etapasDaJornada = jornada as Pick<
    EtapaDaJornada,
    "chave" | "nome" | "papel" | "posicao"
  >[];
  const troca = trocaDeOrdemPermitida(
    etapasDaJornada,
    parsedChave.data,
    parsedDirecao.data,
  );
  if (!troca.permitida && troca.dica) {
    return { ok: false, error: troca.dica };
  }

  const { data: etapaMovida, error } = await supabase.rpc(
    "reordenar_etapa_da_jornada",
    {
      p_clinic_id: guard.clinicId,
      p_chave: parsedChave.data,
      p_direcao: parsedDirecao.data,
    },
  );
  if (error && ehRecusaDaOrdemFixa(error)) {
    // A RPC (e o gatilho conferir_ordem_da_jornada) recusa o mesmo com o
    // hint ordem_de_sistema: a jornada mudou entre a leitura e a troca. A
    // resposta diz a ordem com os nomes que a clinica deu.
    return { ok: false, error: dicaDaOrdemFixa(etapasDaJornada) };
  }
  if (error || !etapaMovida) {
    return {
      ok: false,
      error: error?.message.includes("ponta da jornada")
        ? "A etapa já está na ponta da jornada."
        : "Não foi possível reordenar. Tente de novo.",
    };
  }

  await supabase.from("audit_log").insert({
    clinic_id: guard.clinicId,
    user_id: guard.context.userId,
    action: "reordenou_etapa_da_jornada",
    entity: "funnel_stage_def",
    entity_id: etapaMovida as string,
  });

  revalidatePath("/configuracoes");
  revalidatePath("/leads");
  return { ok: true };
}

export async function excluirEtapaDaJornadaAction(
  chave: unknown,
): Promise<TeamActionResult> {
  const guard = await requireGestorOuAdmin();
  if ("error" in guard) {
    return { ok: false, error: guard.error };
  }
  const parsed = z
    .string()
    .regex(/^[a-z0-9_]{1,40}$/)
    .safeParse(chave);
  if (!parsed.success) {
    return { ok: false, error: "Dados inválidos." };
  }

  const supabase = await createClient();
  const { data: removidas, error } = await supabase
    .from("funnel_stage_def")
    .delete()
    .eq("clinic_id", guard.clinicId)
    .eq("chave", parsed.data)
    .select("id");
  if (error || !removidas || removidas.length === 0) {
    return {
      ok: false,
      // Etapa usada por automacao de fluxo: pelo hint que o banco devolve
      // (etapa_usada_por_automacao), dizendo onde resolver.
      error:
        recusaDaEtapaUsadaPorAutomacao(error) ??
        traduzirRecusaDaJornada(error?.message) ??
        "Não foi possível excluir a etapa.",
    };
  }

  await supabase.from("audit_log").insert({
    clinic_id: guard.clinicId,
    user_id: guard.context.userId,
    action: "excluiu_etapa_da_jornada",
    entity: "funnel_stage_def",
    entity_id: removidas[0]!.id,
  });
  revalidatePath("/configuracoes");
  revalidatePath("/leads");
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Etiquetas de CONVERSA (21/09/2026): o vocabulario da clinica para marcar
// conversas no Inbox. Admin e gestor mantem o catalogo; quem atende so
// APLICA (e isso acontece pela RPC etiquetar_conversa, fora destas actions).
//
// Mesma forma das actions da jornada: guard, Zod, cliente de SESSAO, chave
// derivada do nome com desempate, audit_log e revalidate.

/** Catalogo grande mata a fileira de chips e o popover de aplicar. */
const MAXIMO_DE_ETIQUETAS = 20;

const etiquetaDeConversaSchema = z.object({
  /** ausente = criar; presente = editar a existente */
  chave: z
    .string()
    .trim()
    .regex(/^[a-z0-9_]{1,40}$/)
    .nullable(),
  nome: z.string().trim().min(2).max(32),
  tom: z.enum(["neutral", "info", "warning", "success", "alert"]),
});

export async function salvarEtiquetaDeConversaAction(
  entrada: unknown,
): Promise<TeamActionResult> {
  const guard = await requireGestorOuAdmin();
  if ("error" in guard) {
    return { ok: false, error: guard.error };
  }
  const parsed = etiquetaDeConversaSchema.safeParse(entrada);
  if (!parsed.success) {
    return {
      ok: false,
      error: "Confira o nome (de 2 a 32 caracteres) e a cor.",
    };
  }
  const dados = parsed.data;
  const supabase = await createClient();

  if (dados.chave) {
    const { data: linhas, error } = await supabase
      .from("conversation_tag_def")
      .update({ nome: dados.nome, tom: dados.tom })
      .eq("clinic_id", guard.clinicId)
      .eq("chave", dados.chave)
      .select("id");
    if (error || !linhas || linhas.length === 0) {
      // Onda 4 (D1): renomear etiqueta cujo nome esta num filtro (condicao
      // de automacao ou regua de follow-up por etiqueta) e recusado pelo
      // banco, com a mensagem que diz onde trocar.
      return {
        ok: false,
        error:
          error?.code === "23505"
            ? "Já existe uma etiqueta com esse nome."
            : (recusaDaEtiquetaUsadaPorAutomacao(error) ??
              "Não foi possível salvar a etiqueta."),
      };
    }
    await supabase.from("audit_log").insert({
      clinic_id: guard.clinicId,
      user_id: guard.context.userId,
      action: "editou_etiqueta_de_conversa",
      entity: "conversation_tag_def",
      entity_id: linhas[0]!.id,
    });
    revalidatePath("/configuracoes");
    revalidatePath("/atendimento");
    return { ok: true };
  }

  // Criar: precisa do catalogo atual para o teto e para desempatar a chave.
  const { data: existentes, error: erroLeitura } = await supabase
    .from("conversation_tag_def")
    .select("chave")
    .eq("clinic_id", guard.clinicId);
  if (erroLeitura) {
    // Leitura que DECIDE a chave: erro vira erro, nunca chave palpitada.
    return {
      ok: false,
      error: "Não foi possível ler as etiquetas. Tente de novo.",
    };
  }
  if ((existentes ?? []).length >= MAXIMO_DE_ETIQUETAS) {
    return {
      ok: false,
      error:
        "Vinte etiquetas já é muita coisa para escolher na hora do atendimento. Exclua uma antes de criar outra.",
    };
  }
  const usadas = new Set((existentes ?? []).map((linha) => linha.chave));
  const base = chaveDoNome(dados.nome);
  let chave = base;
  let sufixo = 2;
  while (usadas.has(chave)) {
    chave = `${base}_${sufixo}`;
    sufixo += 1;
  }

  const { data: criada, error } = await supabase
    .from("conversation_tag_def")
    .insert({
      clinic_id: guard.clinicId,
      chave,
      nome: dados.nome,
      tom: dados.tom,
    })
    .select("id")
    .single();
  if (error || !criada) {
    return {
      ok: false,
      error:
        error?.code === "23505"
          ? "Já existe uma etiqueta com esse nome."
          : "Não foi possível criar a etiqueta.",
    };
  }

  await supabase.from("audit_log").insert({
    clinic_id: guard.clinicId,
    user_id: guard.context.userId,
    action: "criou_etiqueta_de_conversa",
    entity: "conversation_tag_def",
    entity_id: criada.id,
  });
  revalidatePath("/configuracoes");
  revalidatePath("/atendimento");
  return { ok: true };
}

export async function excluirEtiquetaDeConversaAction(
  chave: unknown,
): Promise<TeamActionResult> {
  const guard = await requireGestorOuAdmin();
  if ("error" in guard) {
    return { ok: false, error: guard.error };
  }
  const parsed = z
    .string()
    .regex(/^[a-z0-9_]{1,40}$/)
    .safeParse(chave);
  if (!parsed.success) {
    return { ok: false, error: "Dados inválidos." };
  }

  // O gatilho do banco remove a etiqueta das conversas junto, o que mantem a
  // invariante "toda chave em tags existe no catalogo".
  const supabase = await createClient();
  const { data: removidas, error } = await supabase
    .from("conversation_tag_def")
    .delete()
    .eq("clinic_id", guard.clinicId)
    .eq("chave", parsed.data)
    .select("id");
  if (error || !removidas || removidas.length === 0) {
    // Etiqueta usada por automacao de fluxo: proteger_etiqueta_de_conversa
    // recusa com o hint etiqueta_usada_por_automacao; a tela diz onde
    // resolver em vez do generico.
    return {
      ok: false,
      error:
        recusaDaEtiquetaUsadaPorAutomacao(error) ??
        "Não foi possível excluir a etiqueta.",
    };
  }

  await supabase.from("audit_log").insert({
    clinic_id: guard.clinicId,
    user_id: guard.context.userId,
    action: "excluiu_etiqueta_de_conversa",
    entity: "conversation_tag_def",
    entity_id: removidas[0]!.id,
  });
  revalidatePath("/configuracoes");
  revalidatePath("/atendimento");
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Anuncios da Meta (R6): a conta que recebera as conversoes de volta.
//
// A configuracao legivel (pixel, conta, WABA, codigo de teste) vive em
// meta_ads_account e a policy de gestao autoriza pela SESSAO. O token da
// CAPI vive em meta_ads_account_secret, que nao tem policy nenhuma: so o
// admin client escreve, DEPOIS do guard de papel, e o valor nunca volta ao
// navegador (write-only). Ligar o envio revalida tudo e enfileira os
// eventos registrados da janela de 7 dias da CAPI; os mais antigos sao
// descartados com codigo, nunca em silencio.

const MENSAGEM_DA_CONTA_DE_ANUNCIOS =
  "Confira a conta de anúncios: são só números, com ou sem act_ na frente.";

const contaMetaSchema = z.object({
  pixel_id: z
    .string()
    .trim()
    .regex(/^\d{5,20}$/)
    .nullable(),
  // Sempre act_<digitos> (CHECK ad_account_id_formato, migration
  // 20261003100000): aceita so numeros, act_ ou ACT_ na frente, espacos no
  // meio e o link do Gerenciador de Anuncios com ?act=, e grava normalizado.
  ad_account_id: z
    .string()
    .nullable()
    .transform((valor, ctx) => {
      if (valor === null || valor.trim() === "") {
        return null;
      }
      const conta = normalizarContaDeAnuncios(valor);
      if (!conta) {
        ctx.addIssue({ code: "custom", message: MENSAGEM_DA_CONTA_DE_ANUNCIOS });
        return z.NEVER;
      }
      return conta;
    }),
  whatsapp_business_account_id: z
    .string()
    .trim()
    .regex(/^\d{5,20}$/)
    .nullable(),
  // O Chrome ja preencheu este campo com o e-mail do login: so letras,
  // numeros, _ e - passam, para nada alem de um codigo ir a Meta.
  test_event_code: z
    .string()
    .trim()
    .min(1)
    .max(40)
    .regex(/^[A-Za-z0-9_-]+$/)
    .nullable(),
  send_unmatched: z.boolean(),
  // O banco embarga qualquer valor aqui ate a decisao D6 (LGPD) do dono
  // (gatilho conferir_token_antes_de_ligar_envio); a tela ja explica.
  modo_user_data: z.enum(["ctwa_apenas", "telefone_hasheado"]).nullable(),
});

export type ResultadoDaContaMeta =
  | { ok: true; adAccountId: string | null }
  | { ok: false; error: string };

export async function salvarContaMetaAction(
  entrada: unknown,
): Promise<ResultadoDaContaMeta> {
  const guard = await requireGestorOuAdmin();
  if ("error" in guard) {
    return { ok: false, error: guard.error ?? "Sessão expirada. Entre de novo." };
  }
  const parsed = contaMetaSchema.safeParse(entrada);
  if (!parsed.success) {
    const contaRecusada = parsed.error.issues.some(
      (issue) => issue.path[0] === "ad_account_id",
    );
    const codigoRecusado = parsed.error.issues.some(
      (issue) => issue.path[0] === "test_event_code",
    );
    return {
      ok: false,
      error: contaRecusada
        ? MENSAGEM_DA_CONTA_DE_ANUNCIOS
        : codigoRecusado
          ? "Confira o código de evento de teste: são só letras e números, como TEST12345. Sem código, deixe em branco."
          : "Confira os campos: os identificadores da Meta são só números.",
    };
  }

  const supabase = await createClient();
  const { error } = await supabase
    .from("meta_ads_account")
    .upsert(
      { clinic_id: guard.clinicId, ...parsed.data },
      { onConflict: "clinic_id" },
    );
  if (error) {
    return {
      ok: false,
      error: mensagemDeErro(error, "Não foi possível salvar a conta."),
    };
  }

  await supabase.from("audit_log").insert({
    clinic_id: guard.clinicId,
    user_id: guard.context.userId,
    action: "salvou_conta_meta",
    entity: "meta_ads_account",
    entity_id: guard.clinicId,
  });
  revalidatePath("/configuracoes");
  // Trocar a conta volta a leitura do investimento para "nao testada"
  // (gatilho reiniciar_leitura_do_gasto_meta): Resultados muda junto.
  revalidatePath("/relatorios");

  // Pixel corrigido, jeito de enviar trocado ou conta do WhatsApp Business
  // preenchida com o envio ja ligado: o que falhou ou foi descartado por isso
  // nos ultimos 7 dias volta para a fila (revisao de 30/11/2026). Antes, so
  // o token e a chave do envio repescavam.
  const admin = createAdminClient();
  const { data: conta } = await admin
    .from("meta_ads_account")
    .select("envio_ativado")
    .eq("clinic_id", guard.clinicId)
    .maybeSingle();
  if (conta?.envio_ativado) {
    const repescagem = await repescarConversoesDaMeta(admin, guard.clinicId);
    if (!repescagem.ok) {
      return {
        ok: false,
        error:
          "A conta foi salva, mas as conversões paradas não voltaram para a fila. Desligue e ligue o envio para tentar outra vez.",
      };
    }
  }
  // O valor normalizado volta para o campo mostrar act_... depois de salvar.
  return { ok: true, adAccountId: parsed.data.ad_account_id };
}

export async function salvarTokenMetaAction(
  entrada: unknown,
): Promise<TeamActionResult> {
  const guard = await requireGestorOuAdmin();
  if ("error" in guard) {
    return { ok: false, error: guard.error };
  }
  const parsed = z
    .object({ capi_access_token: z.string().trim().min(20).max(500) })
    .safeParse(entrada);
  if (!parsed.success) {
    return {
      ok: false,
      error: "O token parece incompleto. Cole o valor inteiro, sem espaços.",
    };
  }

  // Tabela-secret nao tem policy: escrita SO pelo admin client, depois do
  // guard de papel acima (padrao whatsapp-connect).
  const admin = createAdminClient();
  const { error } = await admin.from("meta_ads_account_secret").upsert(
    {
      clinic_id: guard.clinicId,
      capi_access_token: parsed.data.capi_access_token,
    },
    { onConflict: "clinic_id" },
  );
  if (error) {
    return { ok: false, error: "Não foi possível salvar o token." };
  }

  // Auditoria SEM o valor, obvio.
  const supabase = await createClient();
  await supabase.from("audit_log").insert({
    clinic_id: guard.clinicId,
    user_id: guard.context.userId,
    action: "atualizou_token_meta",
    entity: "meta_ads_account_secret",
    entity_id: guard.clinicId,
  });
  revalidatePath("/configuracoes");

  // Token trocado com o envio ja ligado: o que falhou com o token antigo
  // (dentro dos 7 dias) volta para a fila. Sem isto, corrigir o token nao
  // recuperava nada (achado da revisao de 17/11/2026).
  const { data: conta } = await admin
    .from("meta_ads_account")
    .select("envio_ativado")
    .eq("clinic_id", guard.clinicId)
    .maybeSingle();
  if (conta?.envio_ativado) {
    const repescagem = await repescarConversoesDaMeta(admin, guard.clinicId);
    if (!repescagem.ok) {
      return {
        ok: false,
        error:
          "O token foi salvo, mas as conversões com falha não voltaram para a fila. Desligue e ligue o envio para tentar outra vez.",
      };
    }
    revalidatePath("/relatorios");
  }
  return { ok: true };
}

export async function alternarEnvioMetaAction(
  entrada: unknown,
): Promise<TeamActionResult> {
  const guard = await requireGestorOuAdmin();
  if ("error" in guard) {
    return { ok: false, error: guard.error };
  }
  const parsed = z.object({ ligar: z.boolean() }).safeParse(entrada);
  if (!parsed.success) {
    return { ok: false, error: "Dados inválidos." };
  }

  const supabase = await createClient();
  const { data: linhas, error } = await supabase
    .from("meta_ads_account")
    .update({ envio_ativado: parsed.data.ligar })
    .eq("clinic_id", guard.clinicId)
    .select("clinic_id");
  if (error || !linhas || linhas.length === 0) {
    const recusa = error?.message.includes("cadastre o token")
      ? "Para ligar o envio, cadastre o token da API de conversões."
      : error?.message.includes("envio_exige_configuracao") ||
          error?.code === "23514"
        ? "Para ligar o envio, preencha o Pixel e escolha como enviar os dados."
        : "Não foi possível alterar o envio.";
    return { ok: false, error: recusa };
  }

  // Trilha e telas ANTES da repescagem: o envio ja mudou no banco. Se a fila
  // falhar no meio, a chave nao pode continuar mostrando "desligado" nem o
  // ligar ficar sem registro (achado da revisao de 17/11/2026).
  await supabase.from("audit_log").insert({
    clinic_id: guard.clinicId,
    user_id: guard.context.userId,
    action: parsed.data.ligar
      ? "ligou_envio_de_conversoes"
      : "desligou_envio_de_conversoes",
    entity: "meta_ads_account",
    entity_id: guard.clinicId,
  });
  revalidatePath("/configuracoes");
  revalidatePath("/relatorios");

  if (parsed.data.ligar) {
    const repescagem = await repescarConversoesDaMeta(
      createAdminClient(),
      guard.clinicId,
    );
    if (!repescagem.ok) {
      const falhas = repescagem.falhas;
      return {
        ok: false,
        error:
          falhas === null
            ? "O envio ligou, mas os registros antigos não entraram na fila. Desligue e ligue de novo para tentar outra vez."
            : `O envio ligou, mas ${falhas} ${falhas === 1 ? "registro antigo não entrou" : "registros antigos não entraram"} na fila. Desligue e ligue de novo para tentar outra vez.`,
      };
    }
  }
  return { ok: true };
}
