import { falha, requisitar, type RespostaHttp } from "./http";
import type {
  AgendaExterna,
  ClienteDaAgendaExterna,
  ConsultaExterna,
  CredenciaisDaAgenda,
  Falha,
  HorarioLivre,
  ItemExterno,
  OpcoesDoCliente,
  Resultado,
  SituacaoExterna,
} from "./provider";

// Cliente do QuarkClinic (pedido do dono de 10/12/2026), escrito so pela
// documentacao (OpenAPI 3), sem credencial de verdade. Onde ela nao confirma
// o formato, o comentario diz SUPOSICAO e o codigo falha alto
// ("resposta_invalida") em vez de adivinhar.
//
// ESCOPO: so agenda e cadastro. Financeiro (contas, vendas, saldo,
// lancamento, negociacoes, orcamentos), /api/mail/teste, /api/aaf/debug e
// /v1/bomedico ficam de fora de proposito.
//
// REGRA ABSOLUTA: nenhum log aqui (passam nome, telefone e CPF de paciente).

/** Fixa: a credencial nunca escolhe para onde o token vai. */
const BASE = "https://api.quark.tec.br/clinic/ext";

/** A API nao diz quantas paginas existem: teto para nunca rodar sem fim. */
const TETO_DE_PAGINAS = 100;
/** GET /v1/agendamentos recusa janela maior que 30 dias. */
const DIAS_POR_FATIA = 30;
const MAXIMO_DE_DIAS_DE_CONSULTAS = 366;
/** Horario livre e uma chamada por agenda e por dia. */
const MAXIMO_DE_DIAS_DE_HORARIOS = 31;
const TETO_DE_CHAMADAS_DE_HORARIOS = 120;
const DETALHE_MAXIMO = 200;
const DIA_MS = 86_400_000;

// SUPOSICAO nos que a documentacao so nomeia: a fila de dentro da clinica
// (da recepcao a pos-consulta) e "em_atendimento"; EXCLUIDO e "cancelada";
// PRE_AGENDAMENTO, AVALIACAO, TRANSFERIDO, REAGENDADO, AUSENTE_POS_CONSULTA
// e os dois PAGAMENTO_* ficam em "outra".
const SITUACOES = new Map<string, SituacaoExterna>([
  ["AGENDADO", "agendada"],
  ["CONFIRMADO", "confirmada"],
  ["CANCELADO", "cancelada"],
  ["CANCELADO_VIA_SMS", "cancelada"],
  ["EXCLUIDO", "cancelada"],
  ["FALTOU", "faltou"],
  ["AGUARDANDO_RECEPCAO", "em_atendimento"],
  ["RECEPCAO", "em_atendimento"],
  ["AGUARDANDO_PRE_CONSULTA", "em_atendimento"],
  ["PRE_CONSULTA", "em_atendimento"],
  ["AGUARDANDO_ATENDIMENTO", "em_atendimento"],
  ["EM_ATENDIMENTO", "em_atendimento"],
  ["AGUARDANDO_POS_CONSULTA", "em_atendimento"],
  ["POS_CONSULTA", "em_atendimento"],
  ["ATENDIMENTO_COMPLETO", "atendida"],
]);

/** Horario vago ou bloqueado usa o mesmo enum, mas nao e consulta. */
const NAO_E_CONSULTA = new Set(["LIVRE", "HORARIO_BLOQUEADO"]);

type Registro = Record<string, unknown>;
/** Um item lido da API, ja com o id conferido. */
type Lido = { id: string; campos: Registro };
type RespostaLida = Extract<RespostaHttp, { ok: true }>;

function ok<T>(dados: T): { ok: true; dados: T } {
  return { ok: true, dados };
}

function registro(valor: unknown): Registro | null {
  return typeof valor === "object" && valor !== null && !Array.isArray(valor)
    ? (valor as Registro)
    : null;
}

function texto(valor: unknown): string | null {
  return typeof valor === "string" && valor.trim() ? valor.trim() : null;
}

/** Os textos de uma lista (ou de um valor so). */
function textos(valor: unknown): string[] {
  const lista: unknown[] = Array.isArray(valor) ? valor : [valor];
  return lista.flatMap((item) => texto(item) ?? []);
}

/** O id do QuarkClinic e inteiro. So digitos passam: ele entra em URL. */
function lerId(valor: unknown): string | null {
  if (typeof valor === "number") {
    return Number.isSafeInteger(valor) && valor >= 0 ? String(valor) : null;
  }
  return typeof valor === "string" && /^\d{1,15}$/.test(valor.trim())
    ? String(Number(valor))
    : null;
}

function numero(valor: unknown): number | null {
  const id = lerId(valor);
  return id === null ? null : Number(id);
}

function numeros(ids: string[]): number[] | null {
  const lidos = ids.map(numero).filter((id): id is number => id !== null);
  return lidos.length === ids.length ? lidos : null;
}

function comId(registros: Registro[]): Lido[] {
  return registros.flatMap((campos) => {
    const id = lerId(campos.id);
    // Item sem id nao serve para nada do contrato.
    return id === null ? [] : [{ id, campos }];
  });
}

function ativo(lido: Lido): boolean {
  return lido.campos.ativo !== false;
}

function itemDe({ id, campos }: Lido): ItemExterno {
  return { id, nome: texto(campos.nome) ?? "" };
}

/** "yyyy-MM-dd" de um dia que existe vira a contagem de dias. E so calendario: sem fuso. */
function diaDe(data: unknown): number | null {
  const partes =
    typeof data === "string" ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(data) : null;
  if (!partes) {
    return null;
  }
  const ms = Date.UTC(
    Number(partes[1]),
    Number(partes[2]) - 1,
    Number(partes[3]),
  );
  // 31/02 nao existe e o Date rolaria para marco.
  return new Date(ms).toISOString().slice(0, 10) === data ? ms / DIA_MS : null;
}

function dataDoDia(dia: number): string {
  return new Date(dia * DIA_MS).toISOString().slice(0, 10);
}

/** "yyyy-MM-dd" vira "dd-MM-yyyy" (consultar) ou "dd/MM/yyyy" (gravar). */
function dataParaOQuark(data: string, separador: "-" | "/"): string {
  return data.split("-").reverse().join(separador);
}

/**
 * SUPOSICAO: a documentacao so diz "date-time". Le "dd/MM/yyyy",
 * "dd-MM-yyyy" e ISO (com ou sem hora), sempre a data como esta escrita.
 */
function lerData(valor: unknown): string | null {
  if (typeof valor !== "string") {
    return null;
  }
  const iso = /^(\d{4}-\d{2}-\d{2})(?:$|[T ])/.exec(valor.trim());
  const br = /^(\d{2})[/-](\d{2})[/-](\d{4})(?:$|[T ])/.exec(valor.trim());
  const data = iso ? iso[1] : br ? `${br[3]}-${br[2]}-${br[1]}` : undefined;
  return data !== undefined && diaDe(data) !== null ? data : null;
}

/**
 * A hora do relogio da clinica, como vier escrita ("14:30", "14:30:00",
 * "08:00 - 08:30", data e hora). SUPOSICAO: instante marcado como UTC ("Z",
 * "+0000") ou numero nao e lido, porque sem o fuso da clinica a hora sairia
 * errada em silencio.
 */
function lerHora(valor: unknown): string | null {
  if (
    typeof valor !== "string" ||
    /\d[T ][\d:.]+(Z|[+-]00:?00)$/.test(valor.trim())
  ) {
    return null;
  }
  const partes = /(?:^|[T\s])(\d{1,2}):(\d{2})/.exec(valor.trim());
  if (!partes || Number(partes[1]) > 23 || Number(partes[2]) > 59) {
    return null;
  }
  return `${String(partes[1]).padStart(2, "0")}:${partes[2]}`;
}

/** Veio alguma coisa e nao deu para ler: formato fora do previsto, que falha alto. */
function ilegivel(bruto: unknown, lido: string | null): boolean {
  return lido === null && bruto !== null && bruto !== undefined && bruto !== "";
}

/**
 * DDD e numero de um telefone brasileiro, com ou sem o 55 e com ou sem o
 * nono digito: so tira o que nao e digito, nunca inventa um. Com "+" na
 * frente o DDI esta escrito, e so o 55 serve.
 * shortcut: numero de fora do Brasil vira nulo, trocar quando houver clinica com paciente estrangeiro.
 */
function dddENumero(telefone: unknown): string | null {
  if (typeof telefone !== "string") {
    return null;
  }
  const digitos = telefone.replace(/\D/g, "");
  if (
    !telefone.trim().startsWith("+") &&
    (digitos.length === 10 || digitos.length === 11)
  ) {
    return digitos;
  }
  return (digitos.length === 12 || digitos.length === 13) &&
    digitos.startsWith("55")
    ? digitos.slice(2)
    : null;
}

function paraE164(telefone: unknown): string | null {
  const nacional = dddENumero(telefone);
  return nacional === null ? null : `+55${nacional}`;
}

/** "(DDD) XXXXX-XXXX", ou "(DDD) XXXX-XXXX" quando o numero nao tem o nono digito. */
function telefoneParaOQuark(telefone: unknown): string | null {
  const nacional = dddENumero(telefone);
  return nacional === null
    ? null
    : `(${nacional.slice(0, 2)}) ${nacional.slice(2, -4)}-${nacional.slice(-4)}`;
}

/** HTTP 2xx com status "ERROR" no envelope: o QuarkClinic recusou. */
function recusaDoEnvelope(resposta: RespostaLida): Falha | null {
  const envelope = registro(resposta.json);
  return envelope?.status === "ERROR"
    ? falha(
        "recusado",
        resposta.status,
        texto(envelope.errorDetail)?.slice(0, DETALHE_MAXIMO) ?? null,
      )
    : null;
}

/**
 * Os itens de uma resposta 2xx. A documentacao mostra o envelope RespostaApi
 * ({ status, errorDetail, page, organizacao, response }) com "response" como
 * UM objeto ate nas listagens, e os horarios livres como lista pura.
 * SUPOSICAO: "response" pode ser lista, um objeto ou faltar (nada), e a
 * lista pura tambem vale.
 */
function itensDe(resposta: RespostaLida): Resultado<Registro[]> {
  const recusa = recusaDoEnvelope(resposta);
  if (recusa) {
    return recusa;
  }
  const envelope = registro(resposta.json);
  let conteudo = resposta.json;
  if (envelope) {
    if (!("response" in envelope) && typeof envelope.status !== "string") {
      return falha("resposta_invalida", resposta.status);
    }
    conteudo = envelope.response ?? [];
  }
  const lista: unknown[] | null = Array.isArray(conteudo)
    ? conteudo
    : registro(conteudo)
      ? [conteudo]
      : null;
  if (lista === null) {
    return falha("resposta_invalida", resposta.status);
  }
  const registros: Registro[] = [];
  for (const item of lista) {
    const lido = registro(item);
    if (lido) {
      registros.push(lido);
    }
  }
  return ok(registros);
}

/** A documentacao diz um inteiro puro; dentro do envelope tambem vale. */
function idGravado(json: unknown): string | null {
  const envelope = registro(json);
  if (!envelope) {
    return lerId(json);
  }
  return lerId(envelope.id) ?? idGravado(envelope.response);
}

function idDaGravacao(resposta: RespostaHttp): Resultado<string> {
  if (!resposta.ok) {
    return resposta;
  }
  const recusa = recusaDoEnvelope(resposta);
  if (recusa) {
    return recusa;
  }
  const id = idGravado(resposta.json);
  // Quem chama precisa saber: 2xx sem id legivel pode ter gravado.
  return id === null ? falha("resposta_invalida", resposta.status) : ok(id);
}

function agendaDe({ id, campos }: Lido): AgendaExterna {
  return {
    ...itemDe({ id, campos }),
    profissionalId: lerId(campos.profissionalId),
    unidadeId: lerId(campos.clinicaId),
    // A documentacao nao poe especialidade na agenda; se a API mandar, vale.
    especialidadeId:
      lerId(campos.especialidadeId) ??
      lerId(registro(campos.especialidade)?.id),
  };
}

function consultaDe({ id, campos }: Lido): ConsultaExterna | "ilegivel" | null {
  const original = texto(campos.statusMarcacao) ?? "";
  if (NAO_E_CONSULTA.has(original)) {
    return null;
  }
  const data = lerData(campos.dataAgendamento);
  const hora = lerHora(campos.horaAgendamento);
  if (
    ilegivel(campos.dataAgendamento, data) ||
    ilegivel(campos.horaAgendamento, hora)
  ) {
    return "ilegivel";
  }
  if (data === null || hora === null) {
    return null;
  }
  const procedimentoId =
    lerId(campos.procedimentoId) ?? lerId(registro(campos.procedimento)?.id);
  return {
    id,
    data,
    hora,
    situacao: SITUACOES.get(original) ?? "outra",
    situacaoOriginal: original,
    pacienteId: lerId(campos.pacienteId),
    pacienteNome: texto(campos.nomePaciente),
    pacienteTelefone:
      paraE164(campos.telefoneComDDI) ?? paraE164(campos.telefone),
    profissionalId:
      lerId(campos.profissionalId) ?? lerId(registro(campos.profissional)?.id),
    unidadeId: lerId(campos.clinicaId),
    agendaId: lerId(campos.agendaId),
    convenioId: lerId(registro(campos.convenio)?.id),
    procedimentoIds: procedimentoId === null ? [] : [procedimentoId],
  };
}

export function criarClienteDoQuarkClinic(
  credenciais: Extract<CredenciaisDaAgenda, { sistema: "quarkclinic" }>,
  opcoes: OpcoesDoCliente = {},
): ClienteDaAgendaExterna {
  const leitura = { "Auth-token": credenciais.authToken };
  // As chaves de gravar so viajam em quem grava.
  const gravacao = {
    ...leitura,
    "X-Chave-Key": credenciais.chaveKey,
    "X-Secret-Key": credenciais.secretKey,
  };

  function endereco(rota: string, consulta: Record<string, string> = {}) {
    const parametros = new URLSearchParams(consulta).toString();
    return `${BASE}${rota}${parametros ? `?${parametros}` : ""}`;
  }

  function ler(rota: string, consulta?: Record<string, string>) {
    return requisitar({
      ...opcoes,
      metodo: "GET",
      url: endereco(rota, consulta),
      cabecalhos: leitura,
    });
  }

  function gravar(
    metodo: "POST" | "PATCH",
    rota: string,
    extra: { consulta?: Record<string, string>; corpo?: unknown } = {},
  ) {
    return requisitar({
      ...opcoes,
      metodo,
      url: endereco(rota, extra.consulta),
      cabecalhos: gravacao,
      corpo: extra.corpo,
    });
  }

  /**
   * Todas as paginas de uma listagem. A documentacao so diz que existe
   * "page": nao diz se conta do 0 ou do 1 nem como saber que acabou.
   * SUPOSICAO: a primeira ida vai sem "page" e as seguintes pedem 1, 2, 3;
   * acaba na pagina sem item novo (vazia ou repetida). A pagina 1 pode ser a
   * primeira de novo (API que conta do 1), entao ela sozinha nao encerra.
   */
  async function listar(
    rota: string,
    consulta: Record<string, string> = {},
  ): Promise<Resultado<Lido[]>> {
    const vistos = new Set<string>();
    const itens: Lido[] = [];
    for (let pagina = 0; pagina < TETO_DE_PAGINAS; pagina++) {
      const resposta = await ler(
        rota,
        pagina === 0 ? consulta : { ...consulta, page: String(pagina) },
      );
      if (!resposta.ok) {
        return resposta;
      }
      const lidos = itensDe(resposta);
      if (!lidos.ok) {
        return lidos;
      }
      const novos = comId(lidos.dados).filter((item) => !vistos.has(item.id));
      for (const item of novos) {
        vistos.add(item.id);
        itens.push(item);
      }
      if (novos.length === 0 && !(pagina === 1 && lidos.dados.length > 0)) {
        return ok(itens);
      }
    }
    // Lista cortada passaria por lista inteira: melhor recusar.
    return falha("recusado", null, "Lista grande demais no QuarkClinic");
  }

  async function listarItens(
    rota: string,
    consulta?: Record<string, string>,
  ): Promise<Resultado<ItemExterno[]>> {
    const lista = await listar(rota, consulta);
    return lista.ok ? ok(lista.dados.filter(ativo).map(itemDe)) : lista;
  }

  /** Um cadastro pelo id; so vale o item que tem o id pedido. */
  async function buscarUm(rota: string, id: string): Promise<Resultado<Lido>> {
    const resposta = await ler(rota);
    if (!resposta.ok) {
      return resposta;
    }
    const itens = itensDe(resposta);
    if (!itens.ok) {
      return itens;
    }
    const achado = comId(itens.dados).find((item) => item.id === id);
    return achado ? ok(achado) : falha("nao_encontrado", resposta.status);
  }

  async function buscarAgenda(
    agendaId: string,
  ): Promise<Resultado<AgendaExterna>> {
    const id = lerId(agendaId);
    if (id === null) {
      return falha("recusado", null, "Agenda invalida");
    }
    const agenda = await buscarUm(`/v1/agendas/${id}`, id);
    return agenda.ok ? ok(agendaDe(agenda.dados)) : agenda;
  }

  async function listarAgendas(): Promise<Resultado<AgendaExterna[]>> {
    const lista = await listar("/v1/agendas");
    // "ativo" falso e agenda removida: nao pode ser oferecida.
    return lista.ok ? ok(lista.dados.filter(ativo).map(agendaDe)) : lista;
  }

  /**
   * A agenda do QuarkClinic nao diz a especialidade e a API nao lista
   * especialidades: o unico lugar documentado e o procedimento. So vale
   * quando ele tem uma; com varias, quem chama precisa dizer qual.
   */
  async function especialidadeDoProcedimento(
    id: string,
  ): Promise<Resultado<number | null>> {
    const procedimento = await buscarUm(`/v1/procedimentos/${id}`, id);
    if (!procedimento.ok) {
      return procedimento;
    }
    const especialidades: unknown = procedimento.dados.campos.especialidades;
    const lista: unknown[] = Array.isArray(especialidades)
      ? especialidades
      : [];
    const ids = lista
      .map((item) => numero(registro(item)?.id))
      .filter((item): item is number => item !== null);
    return ok(ids.length === 1 ? (ids[0] ?? null) : null);
  }

  return {
    sistema: "quarkclinic",

    async testarConexao() {
      // SUPOSICAO: a documentacao nao garante que /api/status confere o
      // token, e o que ele devolve nao diz de quem e a credencial.
      // /v1/clinicas confere e da o nome, sem dado de paciente.
      const status = await ler("/api/status");
      if (!status.ok) {
        return status;
      }
      const clinicas = await ler("/v1/clinicas");
      if (!clinicas.ok) {
        return clinicas;
      }
      const itens = itensDe(clinicas);
      if (!itens.ok) {
        return itens;
      }
      const nomes = itens.dados.flatMap((clinica) => texto(clinica.nome) ?? []);
      return ok({ identificacao: nomes[0] ?? null });
    },

    listarUnidades: () => listarItens("/v1/clinicas"),

    async listarProfissionais() {
      const lista = await listar("/v1/profissionais");
      if (!lista.ok) {
        return lista;
      }
      return ok(
        lista.dados.filter(ativo).map((lido) => ({
          ...itemDe(lido),
          especialidade:
            texto(lido.campos.especialidades) ??
            texto(textos(lido.campos.especialidadesList).join(", ")),
        })),
      );
    },

    listarProcedimentos: () =>
      listarItens("/v1/procedimentos", { somenteAtivo: "true" }),

    listarConvenios: () => listarItens("/v1/convenios"),

    listarAgendas,

    async listarHorariosLivres(pedido) {
      const inicio = diaDe(pedido.de);
      const fim = diaDe(pedido.ate);
      const profissionalId =
        pedido.profissionalId === undefined
          ? undefined
          : lerId(pedido.profissionalId);
      if (
        inicio === null ||
        fim === null ||
        fim < inicio ||
        profissionalId === null
      ) {
        return falha("recusado", null, "Periodo ou profissional invalido");
      }
      const dias = fim - inicio + 1;
      if (dias > MAXIMO_DE_DIAS_DE_HORARIOS) {
        return falha("recusado", null, "Periodo maior que 31 dias");
      }

      let agendas: AgendaExterna[];
      if (pedido.agendaId !== undefined) {
        const agenda = await buscarAgenda(pedido.agendaId);
        if (!agenda.ok) {
          return agenda;
        }
        agendas = [agenda.dados];
      } else {
        const todas = await listarAgendas();
        if (!todas.ok) {
          return todas;
        }
        // Agenda que nao diz de quem e nao da para filtrar: fica.
        agendas = todas.dados.filter(
          (agenda) =>
            profissionalId === undefined ||
            agenda.profissionalId === null ||
            agenda.profissionalId === profissionalId,
        );
      }
      if (agendas.length * dias > TETO_DE_CHAMADAS_DE_HORARIOS) {
        return falha(
          "recusado",
          null,
          "Agendas e dias demais: diminua o periodo ou escolha a agenda",
        );
      }

      const livres: HorarioLivre[] = [];
      const vistos = new Set<string>();
      // Uma chamada por vez: a organizacao tem limite de chamadas
      // simultaneas (Organizacao.apiChamadasSimultaneas).
      for (const agenda of agendas) {
        for (let dia = inicio; dia <= fim; dia++) {
          const resposta = await ler(
            `/v1/agendas/${agenda.id}/horarios-livres`,
            { data: dataParaOQuark(dataDoDia(dia), "-") },
          );
          if (!resposta.ok) {
            return resposta;
          }
          const datas = itensDe(resposta);
          if (!datas.ok) {
            return datas;
          }
          for (const doDia of datas.dados) {
            const data = lerData(doDia.data);
            if (ilegivel(doDia.data, data)) {
              return falha("resposta_invalida", resposta.status);
            }
            // A resposta e uma lista de datas: fora do periodo nao entra.
            if (data === null || data < pedido.de || data > pedido.ate) {
              continue;
            }
            const horarios: unknown[] = Array.isArray(doDia.horarios)
              ? doDia.horarios
              : [];
            for (const bruto of horarios) {
              const intervalo = registro(bruto);
              if (!intervalo) {
                return falha("resposta_invalida", resposta.status);
              }
              // LOTADO e BLOQUEADO vem no mesmo formato.
              if ((intervalo.status ?? "LIVRE") !== "LIVRE") {
                continue;
              }
              // SUPOSICAO: "intervalo" e texto que comeca pela hora do
              // horario ("08:00" ou "08:00 - 08:30").
              const hora = lerHora(intervalo.intervalo);
              if (ilegivel(intervalo.intervalo, hora)) {
                return falha("resposta_invalida", resposta.status);
              }
              const chave = `${agenda.id}|${data}|${hora}`;
              if (hora === null || vistos.has(chave)) {
                continue;
              }
              vistos.add(chave);
              livres.push({
                data,
                hora,
                agendaId: agenda.id,
                profissionalId: agenda.profissionalId,
                unidadeId: agenda.unidadeId,
                horarioId: null,
              });
            }
          }
        }
      }
      return ok(livres);
    },

    async listarConsultas(pedido) {
      const inicio = diaDe(pedido.de);
      const fim = diaDe(pedido.ate);
      const profissionalId =
        pedido.profissionalId === undefined
          ? undefined
          : lerId(pedido.profissionalId);
      if (
        inicio === null ||
        fim === null ||
        fim < inicio ||
        profissionalId === null
      ) {
        return falha("recusado", null, "Periodo ou profissional invalido");
      }
      if (fim - inicio + 1 > MAXIMO_DE_DIAS_DE_CONSULTAS) {
        return falha("recusado", null, "Periodo maior que um ano");
      }
      const consultas: ConsultaExterna[] = [];
      for (let de = inicio; de <= fim; de += DIAS_POR_FATIA) {
        const ate = Math.min(de + DIAS_POR_FATIA - 1, fim);
        const fatia = await listar("/v1/agendamentos", {
          data_agendamento_inicio: dataParaOQuark(dataDoDia(de), "-"),
          data_agendamento_fim: dataParaOQuark(dataDoDia(ate), "-"),
          ...(profissionalId === undefined
            ? {}
            : { id_profissional: profissionalId }),
        });
        if (!fatia.ok) {
          return fatia;
        }
        for (const lido of fatia.dados) {
          const consulta = consultaDe(lido);
          if (consulta === "ilegivel") {
            return falha("resposta_invalida", 200);
          }
          if (consulta) {
            consultas.push(consulta);
          }
        }
      }
      return ok(consultas);
    },

    async buscarPacientes() {
      // A API nao busca paciente por telefone, CPF nem nome: /v2/pacientes
      // so lista por periodo e /v1/pacientes devolve o cadastro inteiro.
      // Varrer todos os pacientes a cada busca nao e leitura que se faca
      // (LGPD e limite de chamadas).
      return falha(
        "nao_suportado",
        null,
        "O QuarkClinic nao busca paciente por telefone, CPF ou nome",
      );
    },

    async criarPaciente(pedido) {
      const telefone = telefoneParaOQuark(pedido.telefone);
      if (telefone === null) {
        return falha("recusado", null, "Telefone fora do padrao brasileiro");
      }
      if (pedido.nascimento && diaDe(pedido.nascimento) === null) {
        return falha("recusado", null, "Data de nascimento invalida");
      }
      const resposta = await gravar("POST", "/v1/pacientes", {
        corpo: {
          nome: pedido.nome,
          telefone,
          // SUPOSICAO: CPF so com digitos (a documentacao nao diz o formato).
          ...(pedido.cpf ? { cpf: pedido.cpf.replace(/\D/g, "") } : {}),
          ...(pedido.email ? { email: pedido.email } : {}),
          ...(pedido.nascimento
            ? { dataNascimento: dataParaOQuark(pedido.nascimento, "/") }
            : {}),
        },
      });
      const id = idDaGravacao(resposta);
      return id.ok ? ok({ id: id.dados }) : id;
    },

    async agendar(pedido) {
      const { horario, paciente } = pedido;
      const agendaId = lerId(horario.agendaId);
      const convenioId = numero(pedido.convenioId);
      const procedimentosIds = numeros(pedido.procedimentoIds);
      if (
        agendaId === null ||
        convenioId === null ||
        procedimentosIds === null ||
        diaDe(horario.data) === null ||
        !/^([01]\d|2[0-3]):[0-5]\d$/.test(horario.hora)
      ) {
        return falha("recusado", null, "Pedido de agendamento invalido");
      }

      let unidadeId = numero(horario.unidadeId);
      let especialidadeId = numero(pedido.especialidadeId);
      if (unidadeId === null || especialidadeId === null) {
        const agenda = await buscarAgenda(agendaId);
        if (!agenda.ok) {
          return agenda;
        }
        unidadeId ??= numero(agenda.dados.unidadeId);
        especialidadeId ??= numero(agenda.dados.especialidadeId);
      }
      const primeiro = procedimentosIds[0];
      if (especialidadeId === null && primeiro !== undefined) {
        const doProcedimento = await especialidadeDoProcedimento(
          String(primeiro),
        );
        if (!doProcedimento.ok) {
          return doProcedimento;
        }
        especialidadeId = doProcedimento.dados;
      }
      if (unidadeId === null) {
        return falha("recusado", null, "Agenda sem unidade no QuarkClinic");
      }
      if (especialidadeId === null) {
        return falha(
          "recusado",
          null,
          "Informe a especialidade do agendamento",
        );
      }

      let quem: { pacienteId: number } | { nomePaciente: string };
      let telefone: string | null;
      if ("id" in paciente) {
        const pacienteId = lerId(paciente.id);
        if (pacienteId === null) {
          return falha("recusado", null, "Paciente invalido");
        }
        // A API exige telefonePaciente ate com pacienteId, e o pedido com id
        // nao traz telefone: vem do cadastro do proprio QuarkClinic.
        const cadastro = await buscarUm(
          `/v2/pacientes/${pacienteId}`,
          pacienteId,
        );
        if (!cadastro.ok) {
          return cadastro;
        }
        telefone =
          textos(cadastro.dados.campos.telefones).flatMap(
            (cadastrado) => telefoneParaOQuark(cadastrado) ?? [],
          )[0] ?? null;
        quem = { pacienteId: Number(pacienteId) };
      } else {
        telefone = telefoneParaOQuark(paciente.telefone);
        quem = { nomePaciente: paciente.nome };
      }
      if (telefone === null) {
        return falha(
          "recusado",
          null,
          "Telefone do paciente fora do padrao brasileiro",
        );
      }

      const resposta = await gravar("POST", "/v1/agendamentos", {
        corpo: {
          unidadeId,
          especialidadeId,
          convenioId,
          agendaId: Number(agendaId),
          procedimentosIds,
          ...quem,
          telefonePaciente: telefone,
          data: dataParaOQuark(horario.data, "/"),
          hora: horario.hora,
        },
      });
      const id = idDaGravacao(resposta);
      return id.ok ? ok({ consultaId: id.dados }) : id;
    },

    async cancelar(pedido) {
      const id = lerId(pedido.consultaId);
      if (id === null) {
        return falha("recusado", null, "Consulta invalida");
      }
      const resposta = await gravar(
        "PATCH",
        `/v1/agendamentos/${id}/cancelar`,
        {
          consulta: { motivo: pedido.motivo },
        },
      );
      if (!resposta.ok) {
        return resposta;
      }
      return recusaDoEnvelope(resposta) ?? ok(null);
    },

    async confirmar(pedido) {
      const id = lerId(pedido.consultaId);
      if (id === null) {
        return falha("recusado", null, "Consulta invalida");
      }
      const resposta = await gravar(
        "PATCH",
        `/v1/agendamentos/${id}/confirmar`,
      );
      if (!resposta.ok) {
        return resposta;
      }
      return recusaDoEnvelope(resposta) ?? ok(null);
    },
  };
}
