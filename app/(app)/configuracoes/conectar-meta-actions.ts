"use server";

import { randomBytes } from "node:crypto";
import { revalidatePath } from "next/cache";
import { cookies, headers } from "next/headers";
import { z } from "zod";

import {
  testarLeituraMetaAction,
  type ResultadoDoTesteDeLeitura,
} from "@/app/(app)/configuracoes/anuncios-meta-actions";
import { getSessionContext } from "@/lib/auth/active-clinic";
import {
  CAMINHO_DO_RETORNO_DA_META,
  COOKIE_DO_LOGIN_DA_META,
  enderecoDeRetornoDaMeta,
  TEXTOS_DO_CONECTAR,
  VALIDADE_DO_LOGIN_S,
} from "@/lib/domain/conectar-com-a-meta";
import {
  normalizarContaDeAnuncios,
  type AdAccountId,
} from "@/lib/domain/meta-anuncios";
import { canEdit } from "@/lib/domain/permissions";
import {
  lerAppDaMeta,
  origemPublicaDoSistema,
} from "@/lib/integrations/meta/app-da-plataforma";
import {
  listarContasAcessiveis,
  montarUrlDoLogin,
} from "@/lib/integrations/meta/login";
import { log } from "@/lib/log";
import { gravarContaDeAnunciosDaMeta } from "@/lib/queries/conta-de-anuncios-da-meta";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

// "Conectar com a Meta" (F3): comecar a conexao e escolher a conta de
// anuncios quando a Meta liberou mais de uma. A volta da Meta mora na rota
// app/api/meta/login/retorno.
//
// Guarda local, como em anuncios-meta-actions.ts: toda funcao exportada de um
// arquivo "use server" vira endpoint, entao cada uma confere o papel por si.
// O token nunca sai daqui: nem no resultado, nem em log.

type Guarda = { userId: string; clinicId: string };

async function requireGestorOuAdmin(): Promise<Guarda | { error: string }> {
  const context = await getSessionContext();
  if (!context?.active) {
    return { error: TEXTOS_DO_CONECTAR.sessaoExpirada };
  }
  if (!canEdit(context.active.role, "configuracoes")) {
    return { error: TEXTOS_DO_CONECTAR.semPermissao };
  }
  return { userId: context.userId, clinicId: context.active.clinicId };
}

export type ResultadoDoInicioDaConexao =
  | { ok: true; url: string }
  | { ok: false; error: string };

/**
 * Devolve o endereco da Meta para a tela abrir. O numero de uso unico (state)
 * fica num cookie httpOnly, junto da clinica que comecou: a rota de retorno
 * so aceita a volta que traz o mesmo numero, no mesmo navegador.
 */
export async function iniciarConexaoComAMetaAction(): Promise<ResultadoDoInicioDaConexao> {
  const guard = await requireGestorOuAdmin();
  if ("error" in guard) {
    return { ok: false, error: guard.error };
  }
  const app = await lerAppDaMeta();
  if (!app) {
    return { ok: false, error: TEXTOS_DO_CONECTAR.naoLigado };
  }
  const cabecalhos = await headers();
  const host = cabecalhos.get("host");
  const origem = origemPublicaDoSistema(
    cabecalhos.get("origin") ?? (host ? `https://${host}` : null),
  );
  if (!origem) {
    return { ok: false, error: TEXTOS_DO_CONECTAR.naoAbriu };
  }
  const state = randomBytes(32).toString("base64url");
  const montada = montarUrlDoLogin({
    appId: app.appId,
    configId: app.configId,
    redirectUri: enderecoDeRetornoDaMeta(origem),
    state,
  });
  if (!montada.ok) {
    log.warn("meta_login_nao_montou", {
      clinic_id: guard.clinicId,
      error_code: montada.problema,
    });
    return { ok: false, error: TEXTOS_DO_CONECTAR.naoAbriu };
  }
  const cookieStore = await cookies();
  cookieStore.set(COOKIE_DO_LOGIN_DA_META, `${state}.${guard.clinicId}`, {
    httpOnly: true,
    secure: origem.startsWith("https://"),
    // Lax: o cookie volta na navegacao que a Meta faz de volta para ca.
    sameSite: "lax",
    path: CAMINHO_DO_RETORNO_DA_META,
    maxAge: VALIDADE_DO_LOGIN_S,
  });
  return { ok: true, url: montada.url };
}

export type ContaParaEscolher = {
  id: AdAccountId;
  nome: string | null;
  ativa: boolean;
};

export type ResultadoDasContasDaMeta =
  | { ok: true; contas: ContaParaEscolher[]; atual: AdAccountId | null }
  | { ok: false; error: string };

/** As contas que o token salvo alcanca; nulo quando nao ha token ou falhou. */
async function contasDoTokenSalvo(
  clinicId: string,
): Promise<ContaParaEscolher[] | null> {
  const admin = createAdminClient();
  const { data, error } = await admin
    .from("meta_ads_account_secret")
    .select("insights_access_token")
    .eq("clinic_id", clinicId)
    .maybeSingle();
  const token = (data as { insights_access_token: string | null } | null)
    ?.insights_access_token;
  if (error || !token) {
    return null;
  }
  // Sem a chave do aplicativo: o token salvo pode ter sido colado (de outro
  // aplicativo), e a prova com a chave errada faria a Meta recusar.
  const lista = await listarContasAcessiveis({
    accessToken: token,
    prazoEm: Date.now() + 12_000,
    timeoutMs: 6_000,
  });
  if (!lista.ok) {
    log.warn("meta_login_contas_nao_lidas", {
      clinic_id: clinicId,
      error_code: lista.problema,
    });
    return null;
  }
  return lista.contas.map((conta) => ({
    id: conta.id,
    nome: conta.nome,
    ativa: conta.ativa,
  }));
}

/** A lista para a escolha na tela, depois de conectar. */
export async function listarContasDaMetaAction(): Promise<ResultadoDasContasDaMeta> {
  const guard = await requireGestorOuAdmin();
  if ("error" in guard) {
    return { ok: false, error: guard.error };
  }
  const contas = await contasDoTokenSalvo(guard.clinicId);
  if (!contas) {
    return { ok: false, error: TEXTOS_DO_CONECTAR.contasNaoLidas };
  }
  const supabase = await createClient();
  const { data } = await supabase
    .from("meta_ads_account")
    .select("ad_account_id")
    .eq("clinic_id", guard.clinicId)
    .maybeSingle();
  const salva = (data as { ad_account_id: string | null } | null)
    ?.ad_account_id;
  return {
    ok: true,
    contas,
    atual: salva ? normalizarContaDeAnuncios(salva) : null,
  };
}

const escolhaSchema = z
  .object({ ad_account_id: z.string().trim().regex(/^act_\d{5,20}$/) })
  .strict();

/**
 * Grava a conta escolhida e testa a leitura. A conta tem de estar entre as
 * que o token salvo alcanca, conferido de novo aqui: a lista da tela nao e
 * garantia.
 */
export async function escolherContaDaMetaAction(
  entrada: unknown,
): Promise<ResultadoDoTesteDeLeitura> {
  const guard = await requireGestorOuAdmin();
  if ("error" in guard) {
    return { ok: false, error: guard.error };
  }
  const parsed = escolhaSchema.safeParse(entrada);
  if (!parsed.success) {
    return { ok: false, error: TEXTOS_DO_CONECTAR.contaForaDaLista };
  }
  const conta = parsed.data.ad_account_id as AdAccountId;
  const contas = await contasDoTokenSalvo(guard.clinicId);
  if (!contas) {
    return { ok: false, error: TEXTOS_DO_CONECTAR.contasNaoLidas };
  }
  if (!contas.some((c) => c.id === conta)) {
    return { ok: false, error: TEXTOS_DO_CONECTAR.contaForaDaLista };
  }
  const supabase = await createClient();
  const gravou = await gravarContaDeAnunciosDaMeta(supabase, {
    clinicId: guard.clinicId,
    userId: guard.userId,
    conta,
  });
  if (!gravou) {
    return { ok: false, error: TEXTOS_DO_CONECTAR.contaNaoSalva };
  }
  revalidatePath("/configuracoes");
  revalidatePath("/relatorios");
  return testarLeituraMetaAction();
}
