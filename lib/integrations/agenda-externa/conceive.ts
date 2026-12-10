import { mesmoTelefone, normalizarTelefone } from "@/lib/domain/telefone";

import { falha, requisitar, type RespostaHttp } from "./http";
import type {
  ClienteDaAgendaExterna,
  ConsultaExterna,
  CredenciaisDaAgenda,
  Falha,
  HorarioLivre,
  ItemExterno,
  OpcoesDoCliente,
  PacienteExterno,
  ProcedimentoExterno,
  ProfissionalExterno,
  Resultado,
  SituacaoExterna,
} from "./provider";

// Cliente do Conceive, escrito pela documentacao oficial (Swagger 2, Django
// REST). NADA aqui foi conferido com credencial de verdade: cada ponto que a
// documentacao nao confirma esta marcado com SUPOSICAO.
//
// ESCOPO (ver provider.ts): so agenda e cadastro. O Conceive tem rotas de
// prontuario, prescricao, laudo, atestado e financeiro: nenhuma e chamada
// daqui. As listas de paciente e de agendamento trazem "atestados" embutido
// no paciente: o campo nunca e lido.
//
// O horario livre e um agendamento com situacao 1 (ABERTO), e marcar e ocupar
// esse agendamento: o horarioId e o id da consulta marcada sao o mesmo numero.
//
// REGRA ABSOLUTA: nenhum log neste arquivo. Por ele passam nome, telefone e
// CPF de paciente, e a senha da clinica.

/** Fixa: nenhum endereco vindo de fora (nem o "next" da paginacao) e seguido. */
const BASE = "https://app.conceive.net.br";
const ITENS_POR_PAGINA = 100;
const PAGINAS_MAXIMAS = 50;
const DIAS_MAXIMOS = 31;
const SITUACAO_ABERTA = "1";

// A documentacao escreve so tres situacoes: ABERTO(1), que e o horario livre,
// e os nomes AGENDADO e ATENDIDO, sem numero. SUPOSICAO: o campo "status" traz
// esse nome. O resto vira "outra", com o original guardado.
const SITUACAO_PELO_NOME = new Map<string, SituacaoExterna>([
  ["agendado", "agendada"],
  ["atendido", "atendida"],
]);

type Filtros = Record<string, string | null | undefined>;

function certo<T>(dados: T): { ok: true; dados: T } {
  return { ok: true, dados };
}

function campo(valor: unknown, nome: string): unknown {
  return valor !== null && typeof valor === "object"
    ? (valor as Record<string, unknown>)[nome]
    : undefined;
}

function texto(valor: unknown): string | null {
  if (typeof valor === "number" && Number.isFinite(valor)) {
    return String(valor);
  }
  return typeof valor === "string" && valor.trim() ? valor.trim() : null;
}

function lista(valor: unknown): unknown[] {
  return Array.isArray(valor) ? valor : [];
}

/** Converte e descarta o que nao deu para ler (item sem id, sem data). */
function validos<T>(itens: unknown[], ler: (item: unknown) => T | null): T[] {
  return itens.flatMap((item) => {
    const lido = ler(item);
    return lido === null ? [] : [lido];
  });
}

// "id" numas listas e "pk" noutras (convenio e procedimento-convenio).
function idDe(valor: unknown): string | null {
  return texto(campo(valor, "id")) ?? texto(campo(valor, "pk"));
}

// O campo aninhado vem como objeto ({ id }) ou como o numero puro (agenda).
function referencia(valor: unknown): string | null {
  return typeof valor === "object" ? idDe(valor) : texto(valor);
}

// Os ids do Conceive sao inteiros; no contrato viajam como texto. So digitos
// tambem impede que um id vire outro caminho na URL.
function inteiro(valor: string | null | undefined): number | null {
  return valor && /^\d{1,15}$/.test(valor) ? Number(valor) : null;
}

/** Os grupos da expressao; lista vazia se o texto nao casou. */
function grupos(expressao: RegExp, valor: string): string[] {
  return expressao.exec(valor)?.slice(1) ?? [];
}

// "2026-12-10T14:30:00-03:00" (date-time das listas) ou "10/12/2026 14:30"
// (como a resposta do agendar descreve). SUPOSICAO: o texto ja esta no
// relogio da clinica; o fuso escrito depois da hora e ignorado.
function dataEHora(valor: unknown): { data: string; hora: string } | null {
  const bruto = texto(valor) ?? "";
  const [data, hora] = grupos(/^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2})/, bruto);
  if (data && hora) {
    return { data, hora };
  }
  const [dia, mes, ano, horaBr] = grupos(
    /^(\d{2})\/(\d{2})\/(\d{4}) (\d{2}:\d{2})/,
    bruto,
  );
  return dia && mes && ano && horaBr
    ? { data: `${ano}-${mes}-${dia}`, hora: horaBr }
    : null;
}

/** Dias de "de" a "ate" (yyyy-MM-dd), contando as duas pontas; null se invalido. */
function diasDoPeriodo(de: string, ate: string): number | null {
  const formato = /^\d{4}-\d{2}-\d{2}$/;
  if (!formato.test(de) || !formato.test(ate)) {
    return null;
  }
  const dias =
    (Date.parse(`${ate}T00:00:00Z`) - Date.parse(`${de}T00:00:00Z`)) /
      86_400_000 +
    1;
  return Number.isFinite(dias) && dias >= 1 ? dias : null;
}

// "(11) 98765-4321", como o exemplo da documentacao, sem somar nem tirar
// digito. Fora do padrao brasileiro, vai como veio.
function telefoneParaOConceive(e164: string): string {
  const [ddd, inicio, fim] = grupos(/^\+55(\d{2})(\d{4,5})(\d{4})$/, e164);
  return ddd && inicio && fim ? `(${ddd}) ${inicio}-${fim}` : e164;
}

/** So o que vira E.164 sem inventar digito; o resto e descartado. */
function telefonesDe(...valores: unknown[]): string[] {
  const telefones = validos(valores, (valor) =>
    normalizarTelefone(texto(valor) ?? ""),
  );
  return [...new Set(telefones)];
}

function itemDe(item: unknown): ItemExterno | null {
  const id = idDe(item);
  return id ? { id, nome: texto(campo(item, "nome")) ?? "" } : null;
}

function profissionalDe(item: unknown): ProfissionalExterno | null {
  const base = itemDe(item);
  if (!base) {
    return null;
  }
  const especialidades = validos(lista(campo(item, "especialidades")), (uma) =>
    texto(campo(uma, "nome")),
  );
  return { ...base, especialidade: especialidades.join(", ") || null };
}

function pacienteDe(item: unknown): PacienteExterno | null {
  const id = idDe(item);
  if (!id) {
    return null;
  }
  return {
    id,
    nome: texto(campo(item, "nome")) ?? "",
    telefones: telefonesDe(campo(item, "celular"), campo(item, "telefone")),
    cpf: texto(campo(item, "cpf")),
    email: texto(campo(item, "email")),
  };
}

function aberto(item: unknown): boolean {
  return texto(campo(item, "situacao")) === SITUACAO_ABERTA;
}

function horarioDe(
  item: unknown,
): (HorarioLivre & { horarioId: string }) | null {
  const id = idDe(item);
  const quando = dataEHora(campo(item, "dt_agendamento"));
  if (!id || !quando) {
    return null;
  }
  return {
    ...quando,
    agendaId: referencia(campo(item, "agenda")),
    profissionalId: referencia(campo(item, "profissional")),
    unidadeId: referencia(campo(item, "clinica")),
    horarioId: id,
  };
}

function consultaDe(item: unknown): ConsultaExterna | null {
  const horario = horarioDe(item);
  if (!horario) {
    return null;
  }
  const { horarioId, ...resto } = horario;
  const paciente = campo(item, "paciente");
  const procedimentos = lista(campo(item, "procedimentos"));
  const numero = texto(campo(item, "situacao"));
  const nome = texto(campo(item, "status"));
  return {
    ...resto,
    id: horarioId,
    situacao: SITUACAO_PELO_NOME.get((nome ?? "").toLowerCase()) ?? "outra",
    situacaoOriginal:
      [numero, nome].filter(Boolean).join(" ") || "sem situacao",
    pacienteId: referencia(paciente),
    pacienteNome:
      texto(campo(paciente, "nome")) ?? texto(campo(item, "nome_paciente")),
    pacienteTelefone:
      telefonesDe(
        campo(paciente, "celular"),
        campo(paciente, "telefone"),
        campo(item, "telefone_paciente"),
      )[0] ?? null,
    // O convenio do agendamento vem sem id (definicao "Convenio"): o id esta
    // em cada procedimento.
    convenioId:
      referencia(campo(item, "convenio")) ??
      validos(procedimentos, (um) => texto(campo(um, "convenio_id")))[0] ??
      null,
    procedimentoIds: validos(
      procedimentos,
      (um) =>
        texto(campo(um, "procedimento_id")) ??
        referencia(campo(um, "procedimento")),
    ),
  };
}

export function criarClienteDoConceive(
  credenciais: Extract<CredenciaisDaAgenda, { sistema: "conceive" }>,
  opcoes: OpcoesDoCliente = {},
): ClienteDaAgendaExterna {
  // O token vive so na memoria deste cliente: nunca em banco, nunca em log.
  let acesso: string | null = null;
  let renovacao: string | null = null;

  // O unico lugar de onde a senha sai.
  async function entrar(): Promise<Falha | null> {
    const resposta = await requisitar({
      ...opcoes,
      metodo: "POST",
      url: `${BASE}/token/`,
      corpo: { username: credenciais.usuario, password: credenciais.senha },
    });
    if (!resposta.ok) {
      // O simplejwt recusa o login com 401; campo em branco vem como 400.
      return resposta.motivo === "recusado"
        ? falha("credencial_recusada", resposta.status, resposta.detalhe)
        : resposta;
    }
    const novo = texto(campo(resposta.json, "access"));
    if (!novo) {
      return falha("resposta_invalida", resposta.status);
    }
    acesso = novo;
    renovacao = texto(campo(resposta.json, "refresh"));
    return null;
  }

  async function renovar(): Promise<Falha | null> {
    if (renovacao) {
      const resposta = await requisitar({
        ...opcoes,
        metodo: "POST",
        url: `${BASE}/token/refresh`,
        corpo: { refresh: renovacao },
      });
      const novo = resposta.ok ? texto(campo(resposta.json, "access")) : null;
      if (novo) {
        acesso = novo;
        return null;
      }
    }
    return entrar();
  }

  async function pedir(
    metodo: "GET" | "POST",
    caminho: string,
    corpo?: unknown,
  ): Promise<RespostaHttp> {
    if (!acesso) {
      const recusa = await entrar();
      if (recusa) {
        return recusa;
      }
    }
    // SUPOSICAO: prefixo "Bearer" (o esquema da documentacao tem esse nome,
    // mas so diz "cabecalho Authorization").
    const enviar = () =>
      requisitar({
        ...opcoes,
        metodo,
        url: `${BASE}${caminho}`,
        cabecalhos: { Authorization: `Bearer ${acesso}` },
        corpo,
      });
    const resposta = await enviar();
    if (resposta.ok || resposta.status !== 401) {
      return resposta;
    }
    // Token vencido: renova uma vez e repete uma vez. O 401 chega antes de o
    // Conceive gravar, entao repetir um POST aqui nao marca duas vezes.
    const recusa = await renovar();
    return recusa ?? enviar();
  }

  async function lerTudo(
    caminho: string,
    filtros: Filtros = {},
  ): Promise<Resultado<unknown[]>> {
    const consulta = new URLSearchParams({
      page_size: String(ITENS_POR_PAGINA),
    });
    for (const [nome, valor] of Object.entries(filtros)) {
      if (valor) {
        consulta.set(nome, valor);
      }
    }
    const itens: unknown[] = [];
    for (let pagina = 1; pagina <= PAGINAS_MAXIMAS; pagina++) {
      consulta.set("page", String(pagina));
      const resposta = await pedir("GET", `${caminho}?${consulta.toString()}`);
      if (!resposta.ok) {
        return resposta;
      }
      const resultados = campo(resposta.json, "results");
      if (!Array.isArray(resultados)) {
        return falha("resposta_invalida", resposta.status);
      }
      itens.push(...lista(resultados));
      // O "next" so diz que ha mais; o endereco dele nao e seguido.
      if (!campo(resposta.json, "next")) {
        return certo(itens);
      }
    }
    // Lista cortada passaria por completa: melhor recusar.
    return falha("recusado", null, "Lista grande demais para ler de uma vez.");
  }

  async function listar<T>(
    caminho: string,
    filtros: Filtros,
    ler: (item: unknown) => T | null,
  ): Promise<Resultado<T[]>> {
    const itens = await lerTudo(caminho, filtros);
    return itens.ok ? certo(validos(itens.dados, ler)) : itens;
  }

  const cliente: ClienteDaAgendaExterna = {
    sistema: "conceive",

    async testarConexao() {
      const unidades = await cliente.listarUnidades();
      return unidades.ok
        ? certo({ identificacao: unidades.dados[0]?.nome || null })
        : unidades;
    },

    listarUnidades: () => listar("/api/clinicas/", {}, itemDe),
    listarProfissionais: () => listar("/api/profissional/", {}, profissionalDe),
    listarConvenios: () => listar("/api/convenio/", {}, itemDe),

    // O id que a clinica casa e o do PROCEDIMENTO (o mesmo que volta em cada
    // consulta), nao o do procedimento-convenio: esse depende do convenio e
    // da clinica e e achado na hora de agendar.
    async listarProcedimentos() {
      const unidades = await cliente.listarUnidades();
      if (!unidades.ok) {
        return unidades;
      }
      // /api/procedimento-convenio/ exige clinica e convenio: uma leitura por par.
      // shortcut: pares lidos em sequencia; se a clinica tiver convenios demais para o prazo de quem chama, ler em lotes paralelos.
      const procedimentos = new Map<string, ProcedimentoExterno>();
      for (const unidade of unidades.dados) {
        const convenios = await listar(
          "/api/convenio/",
          { clinica_id: unidade.id },
          itemDe,
        );
        if (!convenios.ok) {
          return convenios;
        }
        for (const convenio of convenios.dados) {
          const linhas = await lerTudo("/api/procedimento-convenio/", {
            clinica_id: unidade.id,
            convenio_id: convenio.id,
          });
          if (!linhas.ok) {
            return linhas;
          }
          for (const linha of linhas.dados) {
            const id = referencia(campo(linha, "procedimento"));
            if (id && !procedimentos.has(id)) {
              const nome = texto(campo(linha, "procedimento_nome")) ?? "";
              procedimentos.set(id, { id, nome });
            }
          }
        }
      }
      return certo([...procedimentos.values()]);
    },

    async listarAgendas() {
      const agendas = await lerTudo("/api/agendas/");
      if (!agendas.ok) {
        return agendas;
      }
      // A agenda traz so o NOME da clinica (definicao "Clinica", sem id): o id
      // sai de /api/clinicas/, e so quando um unico nome casa.
      const unidades = await cliente.listarUnidades();
      if (!unidades.ok) {
        return unidades;
      }
      const unidadeDoNome = (nome: string | null): string | null => {
        const iguais = unidades.dados.filter((uma) => uma.nome === nome);
        return iguais.length === 1 ? (iguais[0]?.id ?? null) : null;
      };
      return certo(
        validos(agendas.dados, (item) => {
          const base = itemDe(item);
          const clinica = campo(item, "clinica");
          return base
            ? {
                ...base,
                profissionalId: referencia(campo(item, "profissional")),
                unidadeId:
                  referencia(clinica) ??
                  unidadeDoNome(texto(campo(clinica, "nome"))),
                // A agenda do Conceive nao tem especialidade.
                especialidadeId: null,
              }
            : null;
        }),
      );
    },

    async listarHorariosLivres(pedido) {
      const dias = diasDoPeriodo(pedido.de, pedido.ate);
      if (dias === null) {
        return falha("recusado", null, "Período inválido.");
      }
      if (dias > DIAS_MAXIMOS) {
        return falha(
          "recusado",
          null,
          `No máximo ${DIAS_MAXIMOS} dias por pedido.`,
        );
      }
      // SUPOSICAO: os filtros de data aceitam yyyy-MM-dd e incluem o dia final.
      const itens = await lerTudo("/api/agendamentos/", {
        dt_inicio: pedido.de,
        dt_fim: pedido.ate,
        situacao: SITUACAO_ABERTA,
        profissional_id: pedido.profissionalId,
        agenda_id: pedido.agendaId,
      });
      if (!itens.ok) {
        return itens;
      }
      // Conferido aqui tambem, sem confiar no filtro: horario ocupado ou com
      // paciente nunca pode ser oferecido.
      const livres = itens.dados.filter(
        (item) =>
          aberto(item) &&
          !referencia(campo(item, "paciente")) &&
          !texto(campo(item, "nome_paciente")),
      );
      return certo(
        validos(livres, horarioDe).filter(
          (um) => um.data >= pedido.de && um.data <= pedido.ate,
        ),
      );
    },

    async listarConsultas(pedido) {
      if (diasDoPeriodo(pedido.de, pedido.ate) === null) {
        return falha("recusado", null, "Período inválido.");
      }
      const itens = await lerTudo("/api/agendamentos/", {
        dt_inicio: pedido.de,
        dt_fim: pedido.ate,
        profissional_id: pedido.profissionalId,
      });
      if (!itens.ok) {
        return itens;
      }
      // O agendamento aberto e horario livre, nao consulta.
      const ocupados = itens.dados.filter((item) => !aberto(item));
      return certo(
        validos(ocupados, consultaDe).filter(
          (uma) => uma.data >= pedido.de && uma.data <= pedido.ate,
        ),
      );
    },

    async buscarPacientes(pedido) {
      const cpf = pedido.cpf?.replace(/\D/g, "");
      const nome = pedido.nome?.trim();
      // A documentacao so filtra paciente por nome e CPF. Ler todos os
      // pacientes da clinica para achar um telefone esta fora de questao.
      if (!cpf && !nome) {
        return falha(
          "nao_suportado",
          null,
          "O Conceive só busca paciente por nome ou CPF.",
        );
      }
      const achados = await listar(
        "/api/pacientes/",
        { cpf, nome },
        pacienteDe,
      );
      const telefone = pedido.telefone;
      if (!achados.ok || !telefone) {
        return achados;
      }
      return certo(
        achados.dados.filter((um) =>
          um.telefones.some((dele) => mesmoTelefone(dele, telefone)),
        ),
      );
    },

    async criarPaciente(pedido) {
      const cpf = pedido.cpf?.replace(/\D/g, "");
      const [ano, mes, dia] = grupos(
        /^(\d{4})-(\d{2})-(\d{2})$/,
        pedido.nascimento ?? "",
      );
      const resposta = await pedir("POST", "/api/pacientes/", {
        nome: pedido.nome,
        // A documentacao exige nascimento e sexo. O contrato nao tem sexo (o
        // enum aceita vazio) e o nascimento e opcional: vai o que ha, e o
        // Conceive decide. SUPOSICAO: nascimento em dd/MM/yyyy, como as
        // outras rotas de cadastro descrevem.
        nascimento: ano && mes && dia ? `${dia}/${mes}/${ano}` : null,
        sexo: "",
        celular: telefoneParaOConceive(pedido.telefone),
        ...(cpf ? { cpf } : {}),
        ...(pedido.email ? { email: pedido.email } : {}),
      });
      if (!resposta.ok) {
        return resposta;
      }
      const id = idDe(resposta.json);
      if (id) {
        return certo({ id });
      }
      // A documentacao devolve o cadastro SEM id: procura quem acabou de
      // entrar, para quem chama nao cadastrar a mesma pessoa de novo.
      const achados = await cliente.buscarPacientes(
        cpf ? { cpf } : { nome: pedido.nome, telefone: pedido.telefone },
      );
      const nome = pedido.nome.trim().toLowerCase();
      const criado = achados.ok
        ? achados.dados.find((um) =>
            cpf
              ? um.cpf?.replace(/\D/g, "") === cpf
              : um.nome.toLowerCase() === nome,
          )
        : undefined;
      return criado
        ? certo({ id: criado.id })
        : falha("resposta_invalida", resposta.status);
    },

    async agendar(pedido) {
      const horario = inteiro(pedido.horario.horarioId);
      if (horario === null) {
        return falha(
          "recusado",
          null,
          "Horário sem identificador do Conceive.",
        );
      }
      const unidade = pedido.horario.unidadeId;
      const profissional = inteiro(pedido.profissionalId);
      const convenio = inteiro(pedido.convenioId);
      const avulso = "id" in pedido.paciente ? null : pedido.paciente;
      const paciente =
        "id" in pedido.paciente ? inteiro(pedido.paciente.id) : null;
      if (
        !unidade ||
        profissional === null ||
        convenio === null ||
        (!avulso && paciente === null)
      ) {
        return falha("recusado", null, "Dados do agendamento incompletos.");
      }
      const procedimentos: Record<string, number>[] = [];
      for (const id of pedido.procedimentoIds) {
        const linhas = await lerTudo("/api/procedimento-convenio/", {
          clinica_id: unidade,
          convenio_id: pedido.convenioId,
          procedimento_id: id,
        });
        if (!linhas.ok) {
          return linhas;
        }
        const linha = linhas.dados.find(
          (uma) =>
            referencia(campo(uma, "procedimento")) === id &&
            campo(uma, "ativo") !== false,
        );
        const procedimento = inteiro(id);
        const procedimentoConvenio = inteiro(idDe(linha));
        if (procedimento === null || procedimentoConvenio === null) {
          return falha(
            "recusado",
            null,
            "Procedimento sem cadastro neste convênio.",
          );
        }
        procedimentos.push({
          procedimento,
          procedimento_convenio: procedimentoConvenio,
          convenio,
          profissional,
        });
      }
      const resposta = await pedir(
        "POST",
        `/api/agendamentos/${horario}/agendar_paciente/`,
        {
          ...(avulso
            ? {
                nome_paciente: avulso.nome,
                telefone_paciente: telefoneParaOConceive(avulso.telefone),
              }
            : { paciente }),
          profissional,
          convenio,
          procedimentos,
        },
      );
      if (!resposta.ok) {
        return resposta;
      }
      // Marcou. O id e o do proprio horario (o da URL): resposta sem ele nao
      // pode virar falha, senao quem chama marcaria a pessoa de novo.
      return certo({ consultaId: idDe(resposta.json) ?? String(horario) });
    },

    async cancelar(pedido) {
      const id = inteiro(pedido.consultaId);
      if (id === null) {
        return falha(
          "recusado",
          null,
          "Consulta sem identificador do Conceive.",
        );
      }
      // O corpo e vazio na documentacao ("SemDados"): o motivo nao tem para
      // onde ir.
      const resposta = await pedir(
        "POST",
        `/api/agendamentos/${id}/cancelar_agendamento/`,
        {},
      );
      return resposta.ok ? certo(null) : resposta;
    },

    // A documentacao nao tem rota de confirmar: "atualizar_legenda" troca a
    // etiqueta de cor da clinica e o campo "confirmado" so aparece na leitura.
    confirmar: async () => falha("nao_suportado", null, null),
  };

  return cliente;
}
