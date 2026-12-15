import { timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";

import { salvarTokenDeLeituraMetaAction } from "@/app/(app)/configuracoes/anuncios-meta-actions";
import { getSessionContext } from "@/lib/auth/active-clinic";
import {
  CAMINHO_DO_RETORNO_DA_META,
  COOKIE_DO_LOGIN_DA_META,
  destinoDoRetornoDaMeta,
  enderecoDeRetornoDaMeta,
  type RetornoDaMeta,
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
  conferirToken,
  listarContasAcessiveis,
  trocarCodigoPorToken,
  type FalhaDoLogin,
} from "@/lib/integrations/meta/login";
import { log } from "@/lib/log";
import { gravarContaDeAnunciosDaMeta } from "@/lib/queries/conta-de-anuncios-da-meta";
import { createClient } from "@/lib/supabase/server";

// A volta do "Conectar com a Meta" (F3). A Meta manda a pessoa para ca com o
// codigo e o numero de uso unico (state). Aqui:
// 1. o state tem de ser o do cookie httpOnly que o botao gravou (protege
//    contra uma volta forjada por outro site: so o navegador que comecou tem
//    o cookie); o cookie e apagado em toda resposta;
// 2. a sessao tem de ser de administrador ou gestor da MESMA clinica que
//    comecou (quem troca de clinica no meio nao grava na errada);
// 3. o codigo vira token servidor a servidor, o token e conferido (e do nosso
//    aplicativo, valido, sem validade e com a leitura de anuncios) e as
//    contas que ele alcanca sao lidas;
// 4. a conta de anuncios: a ja salva, se o token a alcanca; senao a unica
//    liberada; com mais de uma, a tela pede para escolher;
// 5. o token e gravado pelo MESMO caminho do token colado
//    (salvarTokenDeLeituraMetaAction): tira a pausa, testa e pede a leitura.
//
// Tudo termina num redirecionamento para Configuracoes com um codigo do que
// aconteceu. O codigo da Meta, o token e a chave do aplicativo nunca vao para
// o endereco, para log nem para a resposta; o log leva so a clinica e o
// problema.

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

function voltar(request: NextRequest, retorno: RetornoDaMeta): NextResponse {
  const resposta = NextResponse.redirect(
    new URL(destinoDoRetornoDaMeta(retorno), request.url),
    303,
  );
  resposta.cookies.set(COOKIE_DO_LOGIN_DA_META, "", {
    httpOnly: true,
    secure: new URL(request.url).protocol === "https:",
    sameSite: "lax",
    path: CAMINHO_DO_RETORNO_DA_META,
    maxAge: 0,
  });
  return resposta;
}

/** O cookie e "numero.clinica"; qualquer outra forma nao vale. */
function lerCookie(valor: string | undefined): {
  numero: string;
  clinicId: string;
} | null {
  if (!valor) {
    return null;
  }
  const ponto = valor.indexOf(".");
  if (ponto < 16 || ponto === valor.length - 1) {
    return null;
  }
  return { numero: valor.slice(0, ponto), clinicId: valor.slice(ponto + 1) };
}

function iguais(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

function retornoDaFalha(falha: FalhaDoLogin): RetornoDaMeta {
  if (falha.problema === "sem_ads_read") {
    return "sem_ads_read";
  }
  return falha.acao === "configurar_app" ? "app_recusado" : "falhou";
}

export async function GET(request: NextRequest): Promise<NextResponse> {
  const url = new URL(request.url);
  const state = url.searchParams.get("state");
  const code = url.searchParams.get("code");

  const cookie = lerCookie(request.cookies.get(COOKIE_DO_LOGIN_DA_META)?.value);
  if (!state || !cookie || !iguais(state, cookie.numero)) {
    return voltar(request, "estado_invalido");
  }

  const context = await getSessionContext();
  if (!context?.active || !canEdit(context.active.role, "configuracoes")) {
    return voltar(request, "sem_permissao");
  }
  const clinicId = context.active.clinicId;
  if (clinicId !== cookie.clinicId) {
    return voltar(request, "outra_clinica");
  }

  // Quem cancela na Meta volta sem o codigo (error=access_denied).
  if (!code) {
    return voltar(request, "cancelada");
  }

  const app = await lerAppDaMeta();
  const origem = origemPublicaDoSistema(url.origin);
  if (!app || !origem) {
    return voltar(request, "nao_ligado");
  }

  const falhou = (passo: string, falha: FalhaDoLogin): NextResponse => {
    log.warn("meta_login_falhou", {
      clinic_id: clinicId,
      kind: passo,
      error_code: falha.problema,
    });
    return voltar(request, retornoDaFalha(falha));
  };

  const prazoEm = Date.now() + 25_000;
  const troca = await trocarCodigoPorToken(
    {
      appId: app.appId,
      appSecret: app.appSecret,
      redirectUri: enderecoDeRetornoDaMeta(origem),
      prazoEm,
    },
    code,
  );
  if (!troca.ok) {
    return falhou("troca", troca);
  }
  const accessToken = troca.token.accessToken;

  const conferencia = await conferirToken(
    { appId: app.appId, appSecret: app.appSecret, prazoEm },
    accessToken,
  );
  if (!conferencia.ok) {
    return falhou("conferencia", conferencia);
  }
  // A leitura roda todo dia, sem ninguem na tela: token que vence pararia
  // sozinho. A configuracao do login tem de ser a de token sem validade.
  if (
    troca.token.expiraEmMs !== null ||
    conferencia.conferido.expiraEmMs !== null
  ) {
    log.warn("meta_login_falhou", {
      clinic_id: clinicId,
      kind: "validade",
      error_code: "token_que_vence",
    });
    return voltar(request, "token_que_vence");
  }

  const lista = await listarContasAcessiveis({
    accessToken,
    appSecret: app.appSecret,
    prazoEm,
  });
  if (!lista.ok) {
    return falhou("contas", lista);
  }
  if (lista.contas.length === 0) {
    return voltar(request, "sem_conta");
  }

  const supabase = await createClient();
  const { data: linha, error: erroDaConta } = await supabase
    .from("meta_ads_account")
    .select("ad_account_id")
    .eq("clinic_id", clinicId)
    .maybeSingle();
  if (erroDaConta) {
    return voltar(request, "falhou");
  }
  const bruta = (linha as { ad_account_id: string | null } | null)
    ?.ad_account_id;
  const salva = bruta ? normalizarContaDeAnuncios(bruta) : null;
  const alcancaASalva =
    salva !== null && lista.contas.some((conta) => conta.id === salva);
  const unica = lista.contas.length === 1 ? lista.contas[0] : undefined;
  const conta: AdAccountId | null = alcancaASalva
    ? salva
    : (unica?.id ?? null);
  if (conta && conta !== salva) {
    const gravou = await gravarContaDeAnunciosDaMeta(supabase, {
      clinicId,
      userId: context.userId,
      conta,
    });
    if (!gravou) {
      return voltar(request, "falhou");
    }
  }

  const resultado = await salvarTokenDeLeituraMetaAction({
    insights_access_token: accessToken,
  });
  if (!resultado.ok && resultado.tokenSalvo !== true) {
    return voltar(request, "falhou");
  }
  await supabase.from("audit_log").insert({
    clinic_id: clinicId,
    user_id: context.userId,
    action: "conectou_com_a_meta",
    entity: "meta_ads_account_secret",
    entity_id: clinicId,
  });
  if (!conta) {
    return voltar(request, "escolher");
  }
  return voltar(request, resultado.ok ? "conectada" : "leitura_falhou");
}
