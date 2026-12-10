// Integracao com o sistema de agenda da clinica (pedido do dono de
// 10/12/2026: Conceive e QuarkClinic). Contrato unico dos dois clientes: o
// resto do sistema fala so com esta interface, e trocar ou somar um sistema
// e escrever outro cliente (o molde do provider do WhatsApp).
//
// ESCOPO (decisao do dono de 10/12/2026): so agenda e cadastro (unidades,
// profissionais, procedimentos, convenios, agendas, horarios livres,
// consultas, pacientes, agendar, cancelar e confirmar). NUNCA prontuario,
// prescricao, laudo, atestado, exame nem financeiro: o Conceive oferece
// essas rotas e elas ficam de fora de proposito (dado clinico, regra 3.2).
//
// Datas e horas viajam como o relogio da clinica escreve ("yyyy-MM-dd" e
// "HH:mm"), sem fuso: cada cliente converte para o formato do sistema dele.
// Ids externos sao sempre texto.
//
// REGRA ABSOLUTA: nada daqui vai para log (nome, telefone e CPF de paciente
// passam por estas funcoes). So codigos curtos.

export const SISTEMAS_DE_AGENDA = ["quarkclinic", "conceive"] as const;

export type SistemaDeAgenda = (typeof SISTEMAS_DE_AGENDA)[number];

export function ehSistemaDeAgenda(valor: unknown): valor is SistemaDeAgenda {
  return (
    typeof valor === "string" &&
    (SISTEMAS_DE_AGENDA as readonly string[]).includes(valor)
  );
}

/** O que a clinica cola na aba Integracoes, por sistema. */
export type CredenciaisDaAgenda =
  | {
      sistema: "quarkclinic";
      /** Cabecalho Auth-token: um por organizacao, vale para ler */
      authToken: string;
      /** Cabecalhos X-Chave-Key e X-Secret-Key: exigidos para gravar */
      chaveKey: string;
      secretKey: string;
    }
  | {
      sistema: "conceive";
      /** Usuario do Conceive com permissao de agendar pela API */
      usuario: string;
      senha: string;
    };

export type MotivoDaFalha =
  /** 401 e 403: credencial errada, vencida ou sem permissao */
  | "credencial_recusada"
  /** 404 */
  | "nao_encontrado"
  /** 400, 409 e 422: o sistema recusou o pedido (horario ocupado, dado invalido) */
  | "recusado"
  /** 429 */
  | "limite"
  /** 5xx, rede e prazo estourado, depois das tentativas */
  | "fora_do_ar"
  /** 2xx com corpo fora do contrato */
  | "resposta_invalida"
  /** O sistema nao tem essa operacao */
  | "nao_suportado";

export type Falha = {
  ok: false;
  motivo: MotivoDaFalha;
  status: number | null;
  /**
   * A frase curta que o sistema devolveu, para a tela mostrar a quem
   * configura. Pode citar paciente: NUNCA vai para log.
   */
  detalhe: string | null;
};

export type Resultado<T> = { ok: true; dados: T } | Falha;

export type ItemExterno = { id: string; nome: string };
export type UnidadeExterna = ItemExterno;
export type ConvenioExterno = ItemExterno;
export type ProcedimentoExterno = ItemExterno;
export type ProfissionalExterno = ItemExterno & {
  especialidade: string | null;
};

/** A agenda do sistema: de quem e, onde atende e em qual especialidade. */
export type AgendaExterna = ItemExterno & {
  profissionalId: string | null;
  unidadeId: string | null;
  especialidadeId: string | null;
};

export type HorarioLivre = {
  /** "yyyy-MM-dd" e "HH:mm", no relogio da clinica */
  data: string;
  hora: string;
  agendaId: string | null;
  profissionalId: string | null;
  unidadeId: string | null;
  /**
   * O id do horario no sistema, quando marcar e "ocupar este horario" (no
   * Conceive o horario livre e um agendamento aberto). Nulo quando marcar e
   * mandar agenda, data e hora (QuarkClinic).
   */
  horarioId: string | null;
};

export type SituacaoExterna =
  | "agendada"
  | "confirmada"
  | "cancelada"
  | "em_atendimento"
  | "atendida"
  | "faltou"
  | "outra";

export type ConsultaExterna = {
  id: string;
  data: string;
  hora: string;
  situacao: SituacaoExterna;
  /** Como o sistema chama a situacao (para diagnostico, sem dado de paciente) */
  situacaoOriginal: string;
  pacienteId: string | null;
  pacienteNome: string | null;
  pacienteTelefone: string | null;
  profissionalId: string | null;
  unidadeId: string | null;
  agendaId: string | null;
  convenioId: string | null;
  procedimentoIds: string[];
};

export type PacienteExterno = {
  id: string;
  nome: string;
  telefones: string[];
  cpf: string | null;
  email: string | null;
};

export type PedidoDeAgendamento = {
  /** Um horario devolvido por listarHorariosLivres, sem mexer */
  horario: HorarioLivre;
  /** Paciente ja cadastrado no sistema, ou avulso (telefone em E.164) */
  paciente: { id: string } | { nome: string; telefone: string };
  profissionalId: string;
  convenioId: string;
  procedimentoIds: string[];
  /** O QuarkClinic exige; quando nulo, o cliente usa a da agenda */
  especialidadeId?: string | null;
};

export interface ClienteDaAgendaExterna {
  readonly sistema: SistemaDeAgenda;
  /** A credencial vale? Uma leitura leve, sem dado de paciente. */
  testarConexao(): Promise<Resultado<{ identificacao: string | null }>>;
  listarUnidades(): Promise<Resultado<UnidadeExterna[]>>;
  listarProfissionais(): Promise<Resultado<ProfissionalExterno[]>>;
  listarProcedimentos(): Promise<Resultado<ProcedimentoExterno[]>>;
  listarConvenios(): Promise<Resultado<ConvenioExterno[]>>;
  listarAgendas(): Promise<Resultado<AgendaExterna[]>>;
  /** De e ate em "yyyy-MM-dd", inclusive. */
  listarHorariosLivres(pedido: {
    de: string;
    ate: string;
    agendaId?: string;
    profissionalId?: string;
  }): Promise<Resultado<HorarioLivre[]>>;
  listarConsultas(pedido: {
    de: string;
    ate: string;
    profissionalId?: string;
  }): Promise<Resultado<ConsultaExterna[]>>;
  buscarPacientes(pedido: {
    telefone?: string;
    cpf?: string;
    nome?: string;
  }): Promise<Resultado<PacienteExterno[]>>;
  criarPaciente(pedido: {
    nome: string;
    telefone: string;
    cpf?: string | null;
    email?: string | null;
    nascimento?: string | null;
  }): Promise<Resultado<{ id: string }>>;
  agendar(
    pedido: PedidoDeAgendamento,
  ): Promise<Resultado<{ consultaId: string }>>;
  cancelar(pedido: {
    consultaId: string;
    motivo: string;
  }): Promise<Resultado<null>>;
  confirmar(pedido: { consultaId: string }): Promise<Resultado<null>>;
}

/** Opcoes de teste e de prazo, iguais nos dois clientes. */
export type OpcoesDoCliente = {
  fetchFn?: typeof fetch;
  timeoutMs?: number;
  maxRetries?: number;
};
