"use server";

import { revalidatePath } from "next/cache";

import { getSessionContext } from "@/lib/auth/active-clinic";
import {
  credenciaisSchema,
  TEXTOS_DA_INTEGRACAO,
  textoDaFalha,
  TIPOS_DE_VINCULO,
  vinculosSchema,
  type CadastroLocal,
  type IntegracaoDaClinica,
  type TipoDeVinculo,
  type VinculoDaIntegracao,
} from "@/lib/domain/integracao-de-agenda";
import { canEdit, canView } from "@/lib/domain/permissions";
import { criarClienteDaAgenda } from "@/lib/integrations/agenda-externa";
import {
  ehSistemaDeAgenda,
  type CredenciaisDaAgenda,
  type ItemExterno,
  type Resultado,
} from "@/lib/integrations/agenda-externa/provider";
import { log } from "@/lib/log";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

// Aba Integracoes de Configuracoes (pedido do dono de 10/12/2026): conectar
// o sistema de agenda da clinica (QuarkClinic ou Conceive) e casar os
// cadastros. Primeira leva: nada aqui le nem grava consulta ou paciente.
//
// A CREDENCIAL E SO DE ESCRITA. Ela vive em integracao_de_agenda_secret (RLS
// ligada, nenhuma policy): entra pela Server Action, e testada ANTES de ser
// gravada e nunca volta para a tela. A linha de integracao_de_agenda (sem
// segredo) e lida pela sessao (a policy e da gestao) e escrita pelo servidor.
// Os vinculos sao lidos e escritos pela sessao (RLS da gestao; o gatilho
// conferir_vinculo_da_integracao confere a clinica do cadastro daqui).
//
// Trilha em audit_log com a entidade e o id da clinica, nunca com a
// credencial. Log so com codigo curto.

type Guarda = { userId: string; clinicId: string };
type Recusa = { ok: false; error: string };

export type EstadoDaIntegracaoResult =
  | {
      ok: true;
      podeGerenciar: boolean;
      integracao: IntegracaoDaClinica | null;
      vinculos: VinculoDaIntegracao[];
      locais: Record<TipoDeVinculo, CadastroLocal[]>;
    }
  | Recusa;

export type IntegracaoActionResult = { ok: true } | Recusa;

export type CadastrosDeLaResult =
  | {
      ok: true;
      /** Nulo no cadastro que o sistema nao devolveu */
      externos: Record<TipoDeVinculo, ItemExterno[] | null>;
    }
  | Recusa;

async function exigirGestao(): Promise<Guarda | Recusa> {
  const context = await getSessionContext();
  if (!context?.active) {
    return { ok: false, error: TEXTOS_DA_INTEGRACAO.sessaoExpirada };
  }
  if (!canEdit(context.active.role, "configuracoes")) {
    return { ok: false, error: TEXTOS_DA_INTEGRACAO.semPermissao };
  }
  return { userId: context.userId, clinicId: context.active.clinicId };
}

async function auditar(guard: Guarda, action: string): Promise<void> {
  const supabase = await createClient();
  await supabase.from("audit_log").insert({
    clinic_id: guard.clinicId,
    user_id: guard.userId,
    action,
    entity: "integracao_de_agenda",
    entity_id: guard.clinicId,
  });
}

/** A credencial gravada da clinica da sessao, so na memoria do servidor. */
async function lerCredenciais(
  clinicId: string,
): Promise<CredenciaisDaAgenda | null> {
  const { data } = await createAdminClient()
    .from("integracao_de_agenda_secret")
    .select("credenciais")
    .eq("clinic_id", clinicId)
    .maybeSingle();
  const lidas = credenciaisSchema.safeParse(
    (data as { credenciais: unknown } | null)?.credenciais,
  );
  return lidas.success ? lidas.data : null;
}

const TABELA_DO_TIPO: Record<TipoDeVinculo, string> = {
  unidade: "unit",
  profissional: "professional",
  procedimento: "procedure",
  convenio: "insurance",
};

/** A integracao, os vinculos e os cadastros daqui, para a aba. */
export async function lerIntegracaoAction(): Promise<EstadoDaIntegracaoResult> {
  const context = await getSessionContext();
  if (!context?.active) {
    return { ok: false, error: TEXTOS_DA_INTEGRACAO.sessaoExpirada };
  }
  if (!canView(context.active.role, "configuracoes")) {
    return { ok: false, error: TEXTOS_DA_INTEGRACAO.semPermissao };
  }
  const clinicId = context.active.clinicId;
  const supabase = await createClient();
  const [integracao, vinculos, ...cadastros] = await Promise.all([
    supabase
      .from("integracao_de_agenda")
      .select("sistema, situacao, identificacao, ultimo_teste_em, ultimo_erro")
      .eq("clinic_id", clinicId)
      .maybeSingle(),
    supabase
      .from("integracao_de_agenda_vinculo")
      .select("tipo, local_id, externo_id, externo_nome")
      .eq("clinic_id", clinicId),
    ...TIPOS_DE_VINCULO.map((tipo) =>
      supabase
        .from(TABELA_DO_TIPO[tipo])
        .select("id, name, active")
        .eq("clinic_id", clinicId)
        .order("name"),
    ),
  ]);
  if (integracao.error || vinculos.error || cadastros.some((c) => c.error)) {
    return { ok: false, error: TEXTOS_DA_INTEGRACAO.naoLeu };
  }
  const linha = integracao.data as {
    sistema: string;
    situacao: string;
    identificacao: string | null;
    ultimo_teste_em: string | null;
    ultimo_erro: string | null;
  } | null;
  const locais = {} as Record<TipoDeVinculo, CadastroLocal[]>;
  TIPOS_DE_VINCULO.forEach((tipo, indice) => {
    locais[tipo] = (
      (cadastros[indice]?.data ?? []) as {
        id: string;
        name: string;
        active: boolean | null;
      }[]
    ).map((c) => ({ id: c.id, nome: c.name, ativo: c.active !== false }));
  });
  return {
    ok: true,
    podeGerenciar: canEdit(context.active.role, "configuracoes"),
    integracao:
      linha && ehSistemaDeAgenda(linha.sistema)
        ? {
            sistema: linha.sistema,
            situacao: linha.situacao === "com_erro" ? "com_erro" : "conectada",
            identificacao: linha.identificacao,
            ultimoTesteEm: linha.ultimo_teste_em,
            ultimoErro: linha.ultimo_erro,
          }
        : null,
    vinculos: (
      (vinculos.data ?? []) as {
        tipo: string;
        local_id: string;
        externo_id: string;
        externo_nome: string | null;
      }[]
    ).flatMap((v) =>
      (TIPOS_DE_VINCULO as readonly string[]).includes(v.tipo)
        ? [
            {
              tipo: v.tipo as TipoDeVinculo,
              localId: v.local_id,
              externoId: v.externo_id,
              externoNome: v.externo_nome,
            },
          ]
        : [],
    ),
    locais,
  };
}

/**
 * Testa a credencial no sistema e, so se ele aceitar, grava. Trocar de
 * sistema apaga a integracao anterior (a credencial e os vinculos saem junto:
 * vinculo de um sistema nao vale para o outro).
 */
export async function conectarAgendaAction(
  input: unknown,
): Promise<IntegracaoActionResult> {
  const guard = await exigirGestao();
  if ("error" in guard) {
    return guard;
  }
  const lidas = credenciaisSchema.safeParse(input);
  if (!lidas.success) {
    return { ok: false, error: TEXTOS_DA_INTEGRACAO.dadosInvalidos };
  }
  const credenciais = lidas.data;
  const teste = await criarClienteDaAgenda(credenciais).testarConexao();
  if (!teste.ok) {
    log.warn("integracao_agenda_recusada", {
      clinic_id: guard.clinicId,
      error_code: teste.motivo,
    });
    return {
      ok: false,
      error: textoDaFalha(teste.motivo, credenciais.sistema),
    };
  }

  const admin = createAdminClient();
  const { data: anterior } = await admin
    .from("integracao_de_agenda")
    .select("sistema")
    .eq("clinic_id", guard.clinicId)
    .maybeSingle();
  if (anterior && anterior.sistema !== credenciais.sistema) {
    const { error } = await admin
      .from("integracao_de_agenda")
      .delete()
      .eq("clinic_id", guard.clinicId);
    if (error) {
      return { ok: false, error: TEXTOS_DA_INTEGRACAO.naoSalvou };
    }
  }
  const { error: erroDaLinha } = await admin
    .from("integracao_de_agenda")
    .upsert({
      clinic_id: guard.clinicId,
      sistema: credenciais.sistema,
      situacao: "conectada",
      identificacao: teste.dados.identificacao?.slice(0, 200) ?? null,
      ultimo_teste_em: new Date().toISOString(),
      ultimo_erro: null,
      conectada_por: guard.userId,
    });
  if (erroDaLinha) {
    return { ok: false, error: TEXTOS_DA_INTEGRACAO.naoSalvou };
  }
  const { error: erroDoSegredo } = await admin
    .from("integracao_de_agenda_secret")
    .upsert({ clinic_id: guard.clinicId, credenciais });
  if (erroDoSegredo) {
    // Integracao sem credencial nao serve: se era nova, sai; a que ja
    // existia continua com a credencial antiga e avisa o erro.
    if (!anterior || anterior.sistema !== credenciais.sistema) {
      await admin
        .from("integracao_de_agenda")
        .delete()
        .eq("clinic_id", guard.clinicId);
    }
    return { ok: false, error: TEXTOS_DA_INTEGRACAO.naoSalvou };
  }
  await auditar(guard, "conectou_sistema_de_agenda");
  revalidatePath("/configuracoes");
  return { ok: true };
}

/** Testa de novo a credencial gravada e guarda a situacao. */
export async function testarAgendaAction(): Promise<IntegracaoActionResult> {
  const guard = await exigirGestao();
  if ("error" in guard) {
    return guard;
  }
  const credenciais = await lerCredenciais(guard.clinicId);
  if (!credenciais) {
    return { ok: false, error: TEXTOS_DA_INTEGRACAO.semIntegracao };
  }
  const teste = await criarClienteDaAgenda(credenciais).testarConexao();
  await createAdminClient()
    .from("integracao_de_agenda")
    .update({
      situacao: teste.ok ? "conectada" : "com_erro",
      ultimo_teste_em: new Date().toISOString(),
      ultimo_erro: teste.ok ? null : teste.motivo,
      ...(teste.ok
        ? { identificacao: teste.dados.identificacao?.slice(0, 200) ?? null }
        : {}),
    })
    .eq("clinic_id", guard.clinicId);
  revalidatePath("/configuracoes");
  return teste.ok
    ? { ok: true }
    : { ok: false, error: textoDaFalha(teste.motivo, credenciais.sistema) };
}

/** Apaga a integracao: a credencial e os vinculos saem junto (cascade). */
export async function desconectarAgendaAction(): Promise<IntegracaoActionResult> {
  const guard = await exigirGestao();
  if ("error" in guard) {
    return guard;
  }
  const { error } = await createAdminClient()
    .from("integracao_de_agenda")
    .delete()
    .eq("clinic_id", guard.clinicId);
  if (error) {
    return { ok: false, error: TEXTOS_DA_INTEGRACAO.naoSalvou };
  }
  await auditar(guard, "desconectou_sistema_de_agenda");
  revalidatePath("/configuracoes");
  return { ok: true };
}

function itens(resultado: Resultado<ItemExterno[]>): ItemExterno[] | null {
  return resultado.ok
    ? resultado.dados.map(({ id, nome }) => ({ id, nome }))
    : null;
}

/**
 * Os cadastros do sistema de la (unidades, profissionais, procedimentos e
 * convenios), para a tela de casar. Sao nomes do cadastro da clinica, nunca
 * de paciente. O que nao veio fica nulo, e a tela diz qual.
 */
export async function carregarCadastrosDeLaAction(): Promise<CadastrosDeLaResult> {
  const guard = await exigirGestao();
  if ("error" in guard) {
    return guard;
  }
  const credenciais = await lerCredenciais(guard.clinicId);
  if (!credenciais) {
    return { ok: false, error: TEXTOS_DA_INTEGRACAO.semIntegracao };
  }
  const cliente = criarClienteDaAgenda(credenciais);
  const [unidades, profissionais, procedimentos, convenios] =
    await Promise.all([
      cliente.listarUnidades(),
      cliente.listarProfissionais(),
      cliente.listarProcedimentos(),
      cliente.listarConvenios(),
    ]);
  const falhas = [unidades, profissionais, procedimentos, convenios].flatMap(
    (r) => (r.ok ? [] : [r.motivo]),
  );
  if (falhas.length === 4) {
    log.warn("integracao_agenda_sem_cadastros", {
      clinic_id: guard.clinicId,
      error_code: falhas[0],
    });
    return {
      ok: false,
      error: textoDaFalha(falhas[0]!, credenciais.sistema),
    };
  }
  return {
    ok: true,
    externos: {
      unidade: itens(unidades),
      profissional: itens(profissionais),
      procedimento: itens(procedimentos),
      convenio: itens(convenios),
    },
  };
}

/** Grava (ou desfaz, com externoId nulo) os vinculos de um tipo. */
export async function salvarVinculosAction(
  input: unknown,
): Promise<IntegracaoActionResult> {
  const guard = await exigirGestao();
  if ("error" in guard) {
    return guard;
  }
  const lidos = vinculosSchema.safeParse(input);
  if (!lidos.success) {
    return { ok: false, error: TEXTOS_DA_INTEGRACAO.dadosInvalidos };
  }
  const { tipo, vinculos } = lidos.data;
  const supabase = await createClient();
  const desfeitos = vinculos.filter((v) => v.externoId === null);
  const casados = vinculos.filter((v) => v.externoId !== null);
  if (desfeitos.length > 0) {
    const { error } = await supabase
      .from("integracao_de_agenda_vinculo")
      .delete()
      .eq("clinic_id", guard.clinicId)
      .eq("tipo", tipo)
      .in(
        "local_id",
        desfeitos.map((v) => v.localId),
      );
    if (error) {
      return { ok: false, error: TEXTOS_DA_INTEGRACAO.naoSalvou };
    }
  }
  if (casados.length > 0) {
    const { error } = await supabase
      .from("integracao_de_agenda_vinculo")
      .upsert(
        casados.map((v) => ({
          clinic_id: guard.clinicId,
          tipo,
          local_id: v.localId,
          externo_id: v.externoId,
          externo_nome: v.externoNome,
        })),
        { onConflict: "clinic_id,tipo,local_id" },
      );
    if (error) {
      return { ok: false, error: TEXTOS_DA_INTEGRACAO.naoSalvou };
    }
  }
  await auditar(guard, "casou_cadastros_da_agenda");
  revalidatePath("/configuracoes");
  return { ok: true };
}
