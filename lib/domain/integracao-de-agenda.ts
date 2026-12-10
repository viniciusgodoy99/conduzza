import { z } from "zod";

import type {
  CredenciaisDaAgenda,
  ItemExterno,
  MotivoDaFalha,
  SistemaDeAgenda,
} from "@/lib/integrations/agenda-externa/provider";

// Aba Integracoes de Configuracoes (pedido do dono de 10/12/2026): a clinica
// escolhe o sistema de agenda dela (QuarkClinic ou Conceive), cola a
// credencial e casa os cadastros daqui com os de la. Aqui ficam os textos,
// os campos de cada sistema, a validacao e a sugestao pelo nome; a tela e as
// Server Actions so usam.

export type CampoDaCredencial = {
  nome: string;
  rotulo: string;
  /** Segredo: campo de senha, nunca volta do servidor */
  secreto: boolean;
};

export const SISTEMAS_DA_INTEGRACAO: Record<
  SistemaDeAgenda,
  { nome: string; campos: readonly CampoDaCredencial[]; ondeEncontro: string }
> = {
  quarkclinic: {
    nome: "QuarkClinic",
    campos: [
      { nome: "authToken", rotulo: "Token da organização", secreto: true },
      { nome: "chaveKey", rotulo: "Chave", secreto: true },
      { nome: "secretKey", rotulo: "Chave secreta", secreto: true },
    ],
    ondeEncontro:
      "As três chaves são do QuarkClinic. Peça ao suporte deles a liberação da API da sua clínica.",
  },
  conceive: {
    nome: "Conceive",
    campos: [
      { nome: "usuario", rotulo: "Usuário", secreto: false },
      { nome: "senha", rotulo: "Senha", secreto: true },
    ],
    ondeEncontro:
      "Use um usuário do Conceive criado só para a integração, com permissão de agendar pela API.",
  },
};

const chave = z.string().trim().min(1).max(500);

/** A credencial como a tela manda: o sistema e os campos dele, nada a mais. */
export const credenciaisSchema = z.discriminatedUnion("sistema", [
  z
    .object({
      sistema: z.literal("quarkclinic"),
      authToken: chave,
      chaveKey: chave,
      secretKey: chave,
    })
    .strict(),
  z
    .object({
      sistema: z.literal("conceive"),
      usuario: chave,
      senha: z.string().min(1).max(500),
    })
    .strict(),
]) satisfies z.ZodType<CredenciaisDaAgenda>;

export const TIPOS_DE_VINCULO = [
  "unidade",
  "profissional",
  "procedimento",
  "convenio",
] as const;

export type TipoDeVinculo = (typeof TIPOS_DE_VINCULO)[number];

export const ROTULO_DO_TIPO: Record<TipoDeVinculo, string> = {
  unidade: "Unidades",
  profissional: "Profissionais",
  procedimento: "Procedimentos",
  convenio: "Convênios",
};

export const vinculosSchema = z
  .object({
    tipo: z.enum(TIPOS_DE_VINCULO),
    vinculos: z
      .array(
        z
          .object({
            localId: z.uuid(),
            /** Nulo desfaz o vinculo */
            externoId: z.string().trim().min(1).max(100).nullable(),
            externoNome: z.string().trim().max(200).nullable(),
          })
          .strict(),
      )
      .max(500),
  })
  .strict();

export type IntegracaoDaClinica = {
  sistema: SistemaDeAgenda;
  situacao: "conectada" | "com_erro";
  identificacao: string | null;
  ultimoTesteEm: string | null;
  ultimoErro: string | null;
};

export type VinculoDaIntegracao = {
  tipo: TipoDeVinculo;
  localId: string;
  externoId: string;
  externoNome: string | null;
};

export type CadastroLocal = { id: string; nome: string; ativo: boolean };

export const TEXTOS_DA_INTEGRACAO = {
  sessaoExpirada: "Sua sessão expirou. Entre de novo.",
  semPermissao: "Só o administrador e o gestor mexem nas integrações.",
  dadosInvalidos: "Preencha todos os campos.",
  naoSalvou: "Não foi possível salvar. Tente de novo.",
  naoLeu: "Não foi possível carregar a integração.",
  semIntegracao: "Nenhum sistema conectado.",
  conectada: "Conexão funcionando.",
  desconectar: "Desconectar",
  avisoDeDesconectar:
    "A credencial e os cadastros casados são apagados. Para voltar, é preciso conectar e casar de novo.",
  vinculosSalvos: "Cadastros salvos.",
} as const;

/** A frase da tela para cada falha de conexao. Nunca a frase do sistema de fora. */
export function textoDaFalha(
  motivo: MotivoDaFalha,
  sistema: SistemaDeAgenda,
): string {
  const nome = SISTEMAS_DA_INTEGRACAO[sistema].nome;
  switch (motivo) {
    case "credencial_recusada":
      return `O ${nome} recusou a credencial. Confira os campos e a permissão de uso da API.`;
    case "limite":
      return `O ${nome} pediu para esperar. Tente de novo em alguns minutos.`;
    case "fora_do_ar":
      return `O ${nome} não respondeu. Tente de novo em alguns minutos.`;
    case "nao_suportado":
      return `O ${nome} não oferece essa operação.`;
    default:
      return `O ${nome} respondeu de um jeito inesperado. Avise o suporte da Conduzza.`;
  }
}

/** O nome sem acento, caixa, titulo e pontuacao, para comparar. */
export function nomeParaComparar(nome: string): string {
  return nome
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\b(dra?|prof)\b\.?/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/**
 * Sugere, pelo nome, o cadastro de la para cada cadastro daqui que ainda nao
 * esta casado. So quando o nome bate com UM cadastro de la: dois iguais, a
 * pessoa escolhe. Nunca troca um vinculo que ja existe.
 */
export function sugerirVinculos(
  locais: readonly CadastroLocal[],
  externos: readonly ItemExterno[],
  atuais: Readonly<Record<string, string>>,
): Record<string, string> {
  const porNome = new Map<string, string[]>();
  for (const externo of externos) {
    const nome = nomeParaComparar(externo.nome);
    if (nome) {
      porNome.set(nome, [...(porNome.get(nome) ?? []), externo.id]);
    }
  }
  const sugeridos: Record<string, string> = {};
  for (const local of locais) {
    if (atuais[local.id]) {
      continue;
    }
    const iguais = porNome.get(nomeParaComparar(local.nome)) ?? [];
    if (iguais.length === 1) {
      sugeridos[local.id] = iguais[0]!;
    }
  }
  return sugeridos;
}
