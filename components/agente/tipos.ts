import type {
  ConfigDoAgente,
  ItemDaBase,
  // [AG6b mídia] início
  MidiaNoServidor,
  // [AG6b mídia] fim
  Mudanca,
} from "@/lib/domain/agente/config";
// [AG7 preparo] início
import type { PreparoDaHabilidade } from "@/lib/domain/preparo";
// [AG7 preparo] fim

// Tipos da tela do Agente de IA (Tela 6): o que a pagina (servidor) monta e
// o painel (cliente) desenha. Ficam aqui, e nao nas queries, para a tela nao
// depender do formato das linhas do banco: a pagina converte.

/** Uma versao publicada, com o que ela mudou em relacao a anterior. */
export type VersaoDoAgente = {
  versao: number;
  /** ISO; exibido no fuso da clinica. */
  publicadaEm: string;
  /** Nome de quem publicou; nulo quando a pessoa nao esta mais na clinica. */
  autor: string | null;
  /** diferencasDoRascunho(esta, anterior); a primeira compara com o padrao. */
  mudancas: Mudanca[];
  /** A ultima publicada: a que o assistente usa. */
  emUso: boolean;
};

/** O que o painel precisa para desenhar a tela inteira. */
export type DadosDoPainel = {
  clinicId: string;
  /** Fuso da clinica (CLAUDE.md 3.6): datas das versoes e da publicacao. */
  timezone: string;
  /**
   * O que a tela edita: o rascunho, ou, sem rascunho, a ultima publicada
   * (ou os padroes). A base e sempre a viva (knowledge_item).
   */
  config: ConfigDoAgente;
  /** Ha um rascunho gravado (versao em edicao). */
  temRascunho: boolean;
  /** A ultima publicada, para contar as alteracoes; nula se nunca publicou. */
  publicada: ConfigDoAgente | null;
  /** A base viva; nula quando a leitura falhou. */
  base: ItemDaBase[] | null;
  /** Historico, da mais nova para a mais antiga; nulo quando a leitura falhou. */
  versoes: VersaoDoAgente[] | null;
  /**
   * O rascunho muda as instrucoes da equipe Conduzza em relacao a ultima
   * publicada? Calculado no servidor (lib/agente/painel), sem o texto, para
   * todos os papeis: vira a linha "Instruções da equipe Conduzza" na
   * contagem, no publicar e na proxima versao. Nulo: nao deu para conferir
   * (a tela nao inventa a linha).
   */
  instrucoesMudaram: boolean | null;
  /** Administrador ou gestor com escrita, ou super admin. */
  podeEditar: boolean;
  /** A dica de quem nao edita (recepcao); nula para quem edita. */
  dicaSemPermissao: string | null;
  /** Equipe Conduzza: ve e edita as instrucoes e a previa. */
  superAdmin: boolean;
  /** Previa do texto que o modelo recebe (so super admin; nula para os outros). */
  previaDoPrompt: string | null;
  /**
   * Aba Prompt (decisao do dono de 01/12/2026): o prompt padrao
   * (TEXTO_FIXO_DO_AGENTE) e a versao dele, lidos no servidor (o modulo do
   * prompt nao vai ao navegador), e quem edita: o administrador da clinica e
   * a equipe Conduzza (o gestor ve tudo desabilitado).
   */
  promptPadrao: string;
  versaoDoPromptPadrao: string;
  podeEditarPrompt: boolean;
  /**
   * A versao publicada esta mesmo em uso no WhatsApp: a aba WhatsApp desta
   * tela diz "Conversando com a equipe" ou "Atendendo os contatos", sem
   * motivo de parada (D39, E3). Falso em qualquer duvida (leitura que
   * falhou, papel que nao le a liberacao): a tela fica com "Última
   * publicada".
   */
  emUsoNoWhatsapp: boolean;
  // [AG6b mídia] início
  /**
   * O audio, e a foto e o documento, ja valem no servidor? Calculado na
   * pagina (lib/agente/midia-no-servidor.ts, so as
   * constantes, sem o SDK no navegador). Com o falso, a aba Habilidades diz
   * na habilidade que ela ainda nao vale (revisao das telas da AG6b, item
   * 3). Ausente: a tela nao inventa a dica.
   */
  midiaNoServidor?: MidiaNoServidor;
  // [AG6b mídia] fim
  // [AG7 preparo] início
  /**
   * A orientacao de preparo aprovada pelo responsavel tecnico na clinica,
   * para a nota de "Enviar orientação de preparo": lida na pagina pela
   * sessao, com as regras de hoje conferidas no servidor
   * (fetchPreparoDaHabilidade, lib/queries/preparo.ts), para todo papel que
   * abre a Tela 6. "sem_texto_aprovado" ou "aprovada_sem_envio": a nota diz
   * que o pedido passa para a equipe (e por que). Nulo ou ausente: nao
   * conferiu (a tela nao inventa a nota).
   */
  preparoDaHabilidade?: PreparoDaHabilidade | null;
  // [AG7 preparo] fim
};

/**
 * O que a tela faz quando a acao termina: seDerCerto (fechar o formulario,
 * marcar como salvo) e seFalhar (mostrar o erro do servidor no formulario).
 */
export type RetornoDaAcao = {
  seDerCerto?: () => void;
  seFalhar?: (erro: string) => void;
};

/** O fim de uma acao, como a tela usa. */
export type ResultadoDaAcao = { ok: true } | { ok: false; erro: string };
