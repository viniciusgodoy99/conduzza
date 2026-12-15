import "server-only";

import { createAdminClient } from "@/lib/supabase/admin";

// O aplicativo da Conduzza na Meta (tabela meta_app_da_plataforma, uma linha,
// so a service role). Quem chama ja conferiu o papel: aqui nao ha guarda. A
// chave secreta sai daqui so para as chamadas a Meta, nunca para a tela, para
// log ou para o retorno de uma Server Action.

export type AppDaMeta = {
  appId: string;
  configId: string;
  appSecret: string;
};

/** Nulo: o super admin ainda nao cadastrou o aplicativo, ou a leitura falhou. */
export async function lerAppDaMeta(): Promise<AppDaMeta | null> {
  const admin = createAdminClient();
  const { data, error } = await admin
    .from("meta_app_da_plataforma")
    .select("app_id, login_config_id, app_secret")
    .maybeSingle();
  const linha = data as {
    app_id: string;
    login_config_id: string;
    app_secret: string;
  } | null;
  if (error || !linha) {
    return null;
  }
  return {
    appId: linha.app_id,
    configId: linha.login_config_id,
    appSecret: linha.app_secret,
  };
}

export type AppDaMetaNoPainel = {
  appId: string;
  configId: string;
  /** Existe chave salva (o valor nunca vai para a tela). */
  temChave: boolean;
};

/**
 * O que o Painel geral mostra: as duas identificacoes e se ha chave. Quem
 * chama ja conferiu que e o super admin. "erro": a leitura falhou.
 */
export async function lerAppDaMetaParaOPainel(): Promise<
  AppDaMetaNoPainel | null | "erro"
> {
  try {
    const admin = createAdminClient();
    const { data, error } = await admin
      .from("meta_app_da_plataforma")
      .select("app_id, login_config_id")
      .maybeSingle();
    if (error) {
      return "erro";
    }
    const linha = data as { app_id: string; login_config_id: string } | null;
    return linha
      ? { appId: linha.app_id, configId: linha.login_config_id, temChave: true }
      : null;
  } catch {
    return "erro";
  }
}

/** So o "existe", para a tela saber se o botao funciona. Nunca lanca. */
export async function appDaMetaConfigurado(): Promise<boolean> {
  try {
    const admin = createAdminClient();
    const { data, error } = await admin
      .from("meta_app_da_plataforma")
      .select("id")
      .maybeSingle();
    return !error && data !== null;
  } catch {
    return false;
  }
}

/**
 * O endereco publico do sistema. PUBLIC_APP_URL manda (e o mesmo valor na ida
 * e na volta, como a Meta exige); sem ela, a origem da requisicao.
 */
export function origemPublicaDoSistema(daRequisicao: string | null): string | null {
  const configurada = process.env.PUBLIC_APP_URL?.replace(/\/$/, "");
  return configurada || daRequisicao || null;
}
