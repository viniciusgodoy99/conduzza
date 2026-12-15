import { z } from "zod";

// "Conectar com a Meta" (F3; decisao do dono de 15/12/2026: um aplicativo so
// da Conduzza lendo o gasto de todas as clinicas). Modulo PURO: os textos, os
// codigos do retorno e os formatos, usados pela tela, pelas Server Actions e
// pela rota de retorno.
//
// O fluxo: a clinica clica no botao, o servidor guarda um numero de uso unico
// num cookie so do servidor e manda a pessoa para a Meta; a Meta devolve para
// a rota de retorno com esse numero; o servidor confere, troca o codigo pelo
// token e grava no mesmo lugar do token colado. Nada do token, do codigo ou
// da chave do aplicativo passa pela tela nem por log.

/** Cookie httpOnly com o numero de uso unico e a clinica que comecou. */
export const COOKIE_DO_LOGIN_DA_META = "cz_meta_login";
/** A rota para onde a Meta devolve; e o que se cadastra no aplicativo. */
export const CAMINHO_DO_RETORNO_DA_META = "/api/meta/login/retorno";
/** Quanto tempo a pessoa tem para concluir na Meta. */
export const VALIDADE_DO_LOGIN_S = 600;

export function enderecoDeRetornoDaMeta(origem: string): string {
  return `${origem.replace(/\/$/, "")}${CAMINHO_DO_RETORNO_DA_META}`;
}

/** Como a volta da Meta terminou; vai no endereco, entao e so um codigo. */
export const RETORNOS_DA_META = [
  "conectada",
  "escolher",
  "leitura_falhou",
  "cancelada",
  "estado_invalido",
  "outra_clinica",
  "sem_permissao",
  "nao_ligado",
  "sem_conta",
  "sem_ads_read",
  "token_que_vence",
  "app_recusado",
  "falhou",
] as const;

export type RetornoDaMeta = (typeof RETORNOS_DA_META)[number];

export function ehRetornoDaMeta(valor: unknown): valor is RetornoDaMeta {
  return (
    typeof valor === "string" &&
    (RETORNOS_DA_META as readonly string[]).includes(valor)
  );
}

/** A tela de Configuracoes ja aberta no passo do investimento. */
export function destinoDoRetornoDaMeta(retorno: RetornoDaMeta): string {
  return `/configuracoes?aba=rastreio&passo=investimento&meta=${retorno}`;
}

export const TEXTOS_DO_CONECTAR = {
  botao: "Conectar com a Meta",
  conectando: "Abrindo a Meta...",
  naoLigado:
    "A Conduzza ainda não ligou a conexão com a Meta. Por enquanto, cole o token de leitura.",
  semPermissao: "Só administrador e gestor conectam a conta da Meta.",
  sessaoExpirada: "Sessão expirada. Entre de novo.",
  naoAbriu: "Não foi possível abrir a Meta agora. Tente de novo.",
  contasNaoLidas:
    "Não foi possível ler as contas liberadas pela Meta. Conecte de novo.",
  contaForaDaLista:
    "Essa conta não está entre as que a Meta liberou. Escolha uma da lista.",
  contaNaoSalva: "Não foi possível salvar a conta de anúncios. Tente de novo.",
  escolhaAConta: "Conta de anúncios da clínica",
  usarEstaConta: "Usar esta conta",
  semContasNaLista:
    "A Meta não liberou nenhuma conta de anúncios. Conecte de novo e marque a conta da clínica.",
} as const;

type AvisoDoRetorno = {
  tom: "success" | "info" | "warning" | "alert";
  texto: string;
};

const AVISOS: Record<RetornoDaMeta, AvisoDoRetorno> = {
  conectada: {
    tom: "success",
    texto: "Conta da Meta conectada. A leitura do investimento começou.",
  },
  escolher: {
    tom: "info",
    texto: "A Meta liberou mais de uma conta de anúncios. Escolha a da clínica.",
  },
  leitura_falhou: {
    tom: "warning",
    texto:
      "A conta da Meta foi conectada, mas a leitura não funcionou. O motivo está no cartão abaixo.",
  },
  cancelada: {
    tom: "info",
    texto: "A conexão foi cancelada na Meta. Nada mudou.",
  },
  estado_invalido: {
    tom: "alert",
    texto:
      "A conexão não foi concluída, por segurança. Clique em Conectar com a Meta de novo.",
  },
  outra_clinica: {
    tom: "alert",
    texto:
      "A conexão começou em outra clínica. Abra a clínica certa e conecte de novo.",
  },
  sem_permissao: { tom: "alert", texto: TEXTOS_DO_CONECTAR.semPermissao },
  nao_ligado: { tom: "alert", texto: TEXTOS_DO_CONECTAR.naoLigado },
  sem_conta: { tom: "alert", texto: TEXTOS_DO_CONECTAR.semContasNaLista },
  sem_ads_read: {
    tom: "alert",
    texto:
      "A Meta não liberou a leitura dos anúncios. Conecte de novo e aceite a permissão.",
  },
  token_que_vence: {
    tom: "alert",
    texto:
      "A Meta entregou um acesso com validade. Avise a equipe Conduzza: o aplicativo precisa de ajuste.",
  },
  app_recusado: {
    tom: "alert",
    texto:
      "A Meta recusou o aplicativo da Conduzza. Avise a equipe Conduzza.",
  },
  falhou: {
    tom: "alert",
    texto: "Não foi possível conectar agora. Tente de novo.",
  },
};

export function avisoDoRetornoDaMeta(retorno: RetornoDaMeta): AvisoDoRetorno {
  return AVISOS[retorno];
}

// ---------------------------------------------------------------------------
// O aplicativo da Conduzza (Painel geral, so o super admin)
// ---------------------------------------------------------------------------

/** Os mesmos formatos de lib/integrations/meta/login.ts e do CHECK do banco. */
const ID_DA_META = /^\d{5,32}$/;
const SEGREDO_DO_APP = /^[A-Za-z0-9]{16,128}$/;

export const appDaMetaSchema = z
  .object({
    app_id: z.string().trim().regex(ID_DA_META),
    login_config_id: z.string().trim().regex(ID_DA_META),
    /** Nulo: manter a chave que ja esta salva. */
    app_secret: z.string().trim().regex(SEGREDO_DO_APP).nullable(),
  })
  .strict();

export const TEXTOS_DO_APP_DA_META = {
  titulo: "Aplicativo da Meta",
  configurado: "Configurado",
  naoConfigurado: "Não configurado",
  appId: "Identificação do aplicativo",
  configId: "Identificação da configuração do login",
  segredo: "Chave secreta do aplicativo",
  segredoSalvo: "Cole uma nova chave para substituir",
  segredoVazio: "Cole a chave aqui",
  retorno: "Endereço de retorno para cadastrar na Meta",
  salvar: "Salvar aplicativo",
  salvo: "Aplicativo da Meta salvo.",
  dadosInvalidos:
    "Confira os campos: as identificações são só números e a chave são só letras e números.",
  faltaAChave: "Cole a chave secreta do aplicativo para salvar.",
  naoSalvou: "Não foi possível salvar o aplicativo da Meta. Tente de novo.",
  naoLeu: "Não foi possível ler o aplicativo da Meta.",
} as const;
