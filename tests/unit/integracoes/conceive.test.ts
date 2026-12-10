import { afterEach, describe, expect, it } from "vitest";

import { criarClienteDoConceive } from "@/lib/integrations/agenda-externa/conceive";
import type { HorarioLivre } from "@/lib/integrations/agenda-externa/provider";

// Cliente do Conceive com fetch falso: nenhum teste toca a rede. O falso
// registra metodo, endereco, cabecalhos e corpo e devolve o que o teste
// mandar. Depois de CADA teste, toda chamada feita e conferida: so a base do
// Conceive, so rota do escopo (agenda e cadastro) e a senha so no /token/.

const BASE = "https://app.conceive.net.br";
const SENHA = "SEGREDO-da-clinica";
const CREDENCIAIS = {
  sistema: "conceive" as const,
  usuario: "recepcao",
  senha: SENHA,
};

const ROTAS_DO_ESCOPO =
  /^\/(token\/|token\/refresh|api\/(clinicas|profissional|convenio|procedimento-convenio|agendas|agendamentos|pacientes)\/|api\/agendamentos\/\d+\/(agendar_paciente|cancelar_agendamento)\/)$/;

type Chamada = {
  metodo: string;
  origem: string;
  caminho: string;
  busca: Record<string, string>;
  cabecalhos: Record<string, string>;
  corpo: unknown;
};
type Resposta = { status?: number; corpo?: unknown };
type Rota = Resposta | ((chamada: Chamada, vez: number) => Resposta);

const todasAsChamadas: Chamada[] = [];

const ROTAS_PADRAO: Record<string, Rota> = {
  "POST /token/": (_chamada, vez) => ({
    corpo: { access: `ACESSO-${vez}`, refresh: `RENOVA-${vez}` },
  }),
};

function pagina(results: unknown[], next: string | null = null): Resposta {
  return { corpo: { count: results.length, next, previous: null, results } };
}

function montar(
  rotas: Record<string, Rota> = {},
  opcoes: { maxRetries?: number } = {},
) {
  const chamadas: Chamada[] = [];
  const vezes = new Map<string, number>();
  const fetchFn: typeof fetch = async (entrada, init) => {
    const url = new URL(String(entrada));
    const chamada: Chamada = {
      metodo: init?.method ?? "GET",
      origem: url.origin,
      caminho: url.pathname,
      busca: Object.fromEntries(url.searchParams),
      cabecalhos: { ...(init?.headers as Record<string, string>) },
      corpo: typeof init?.body === "string" ? JSON.parse(init.body) : undefined,
    };
    chamadas.push(chamada);
    todasAsChamadas.push(chamada);
    const chave = `${chamada.metodo} ${chamada.caminho}`;
    const vez = (vezes.get(chave) ?? 0) + 1;
    vezes.set(chave, vez);
    const rota = rotas[chave] ??
      ROTAS_PADRAO[chave] ?? {
        status: 404,
        corpo: { detail: "rota sem resposta no teste" },
      };
    const { status = 200, corpo } =
      typeof rota === "function" ? rota(chamada, vez) : rota;
    const texto =
      corpo === undefined || typeof corpo === "string"
        ? corpo
        : JSON.stringify(corpo);
    return new Response(texto ?? null, { status });
  };
  return {
    cliente: criarClienteDoConceive(CREDENCIAIS, { fetchFn, ...opcoes }),
    chamadas,
    feitas: () => chamadas.map((uma) => `${uma.metodo} ${uma.caminho}`),
  };
}

afterEach(() => {
  for (const chamada of todasAsChamadas.splice(0)) {
    expect(chamada.origem).toBe(BASE);
    expect(chamada.caminho).toMatch(ROTAS_DO_ESCOPO);
    const fora = JSON.stringify([
      chamada.caminho,
      chamada.busca,
      chamada.cabecalhos,
      chamada.caminho === "/token/" ? null : chamada.corpo,
    ]);
    expect(fora).not.toContain(SENHA);
  }
});

const HORARIO: HorarioLivre = {
  data: "2026-12-15",
  hora: "09:30",
  agendaId: "3",
  profissionalId: "45",
  unidadeId: "7",
  horarioId: "501",
};

const PEDIDO = {
  horario: HORARIO,
  paciente: { id: "123" },
  profissionalId: "45",
  convenioId: "10",
  procedimentoIds: ["5"],
};

const PROCEDIMENTOS_DO_CONVENIO = pagina([
  { pk: 14, procedimento: 5, convenio: 10, clinica: 7, ativo: false },
  { pk: 15, procedimento: 5, convenio: 10, clinica: 7, ativo: true },
  { pk: 16, procedimento: 6, convenio: 10, clinica: 7, ativo: true },
]);

const AGENDAR = "POST /api/agendamentos/501/agendar_paciente/";
const CANCELAR = "POST /api/agendamentos/501/cancelar_agendamento/";

describe("Conceive: login e token", () => {
  it("entra uma vez com usuario e senha e manda o access como Bearer", async () => {
    const { cliente, chamadas, feitas } = montar({
      "GET /api/clinicas/": pagina([{ id: 7, nome: "Clínica Sol" }]),
    });

    expect(await cliente.testarConexao()).toEqual({
      ok: true,
      dados: { identificacao: "Clínica Sol" },
    });
    expect(await cliente.listarUnidades()).toEqual({
      ok: true,
      dados: [{ id: "7", nome: "Clínica Sol" }],
    });

    expect(cliente.sistema).toBe("conceive");
    expect(feitas()).toEqual([
      "POST /token/",
      "GET /api/clinicas/",
      "GET /api/clinicas/",
    ]);
    expect(chamadas[0]?.corpo).toEqual({
      username: "recepcao",
      password: SENHA,
    });
    expect(chamadas[0]?.cabecalhos.Authorization).toBeUndefined();
    expect(chamadas[1]?.cabecalhos.Authorization).toBe("Bearer ACESSO-1");
    expect(chamadas[2]?.cabecalhos.Authorization).toBe("Bearer ACESSO-1");
  });

  it("num 401 renova com o refresh e repete o pedido uma vez", async () => {
    const { cliente, chamadas, feitas } = montar({
      "GET /api/clinicas/": (_chamada, vez) =>
        vez === 1 ? { status: 401 } : pagina([{ id: 7, nome: "Sol" }]),
      "POST /token/refresh": { corpo: { access: "ACESSO-NOVO" } },
    });

    expect(await cliente.listarUnidades()).toEqual({
      ok: true,
      dados: [{ id: "7", nome: "Sol" }],
    });
    expect(feitas()).toEqual([
      "POST /token/",
      "GET /api/clinicas/",
      "POST /token/refresh",
      "GET /api/clinicas/",
    ]);
    expect(chamadas[2]?.corpo).toEqual({ refresh: "RENOVA-1" });
    expect(chamadas[3]?.cabecalhos.Authorization).toBe("Bearer ACESSO-NOVO");
  });

  it("401 de novo depois de renovar nao renova outra vez", async () => {
    const { cliente, feitas } = montar({
      "GET /api/clinicas/": {
        status: 401,
        corpo: { detail: "Token inválido" },
      },
      "POST /token/refresh": { corpo: { access: "ACESSO-NOVO" } },
    });

    expect(await cliente.listarUnidades()).toEqual({
      ok: false,
      motivo: "credencial_recusada",
      status: 401,
      detalhe: "Token inválido",
    });
    expect(feitas()).toEqual([
      "POST /token/",
      "GET /api/clinicas/",
      "POST /token/refresh",
      "GET /api/clinicas/",
    ]);
  });

  it("refresh recusado vira um login novo, e o pedido repete", async () => {
    const { cliente, chamadas, feitas } = montar({
      "GET /api/clinicas/": (_chamada, vez) =>
        vez === 1 ? { status: 401 } : pagina([]),
      "POST /token/refresh": { status: 401 },
    });

    expect(await cliente.listarUnidades()).toEqual({ ok: true, dados: [] });
    expect(feitas()).toEqual([
      "POST /token/",
      "GET /api/clinicas/",
      "POST /token/refresh",
      "POST /token/",
      "GET /api/clinicas/",
    ]);
    expect(chamadas[4]?.cabecalhos.Authorization).toBe("Bearer ACESSO-2");
  });

  it("login recusado vira credencial_recusada e nada mais e chamado", async () => {
    for (const status of [401, 400]) {
      const { cliente, feitas } = montar({
        "POST /token/": { status, corpo: { detail: "Conta não encontrada" } },
      });

      expect(await cliente.testarConexao()).toEqual({
        ok: false,
        motivo: "credencial_recusada",
        status,
        detalhe: "Conta não encontrada",
      });
      expect(feitas()).toEqual(["POST /token/"]);
    }
  });

  it("login 2xx sem access e resposta invalida", async () => {
    const { cliente } = montar({ "POST /token/": { corpo: { refresh: "x" } } });

    expect(await cliente.listarConvenios()).toEqual({
      ok: false,
      motivo: "resposta_invalida",
      status: 200,
      detalhe: null,
    });
  });
});

describe("Conceive: listas", () => {
  it("le todas as paginas sem seguir o endereco do next e descarta item sem id", async () => {
    const { cliente, chamadas } = montar({
      "GET /api/convenio/": (chamada) =>
        chamada.busca.page === "1"
          ? pagina(
              [{ pk: 10, nome: "Unimed" }],
              "https://outro-servidor.example/api/convenio/?page=2",
            )
          : pagina([{ pk: 11, nome: "Particular" }, { nome: "sem id" }, null]),
    });

    expect(await cliente.listarConvenios()).toEqual({
      ok: true,
      dados: [
        { id: "10", nome: "Unimed" },
        { id: "11", nome: "Particular" },
      ],
    });
    expect(chamadas.slice(1).map((uma) => uma.busca)).toEqual([
      { page: "1", page_size: "100" },
      { page: "2", page_size: "100" },
    ]);
  });

  it("para no teto de paginas e recusa em vez de devolver lista cortada", async () => {
    const { cliente, chamadas } = montar({
      "GET /api/convenio/": pagina([{ pk: 1, nome: "A" }], `${BASE}/proxima`),
    });

    expect(await cliente.listarConvenios()).toMatchObject({
      ok: false,
      motivo: "recusado",
    });
    expect(chamadas).toHaveLength(1 + 50);
  });

  it("2xx fora do formato e resposta invalida", async () => {
    for (const corpo of [{ outra: "coisa" }, "<html>manutencao</html>", []]) {
      const { cliente } = montar({ "GET /api/clinicas/": { corpo } });

      expect(await cliente.listarUnidades()).toEqual({
        ok: false,
        motivo: "resposta_invalida",
        status: 200,
        detalhe: null,
      });
    }
  });

  it("profissional sai so com id, nome e especialidades", async () => {
    const { cliente } = montar({
      "GET /api/profissional/": pagina([
        {
          id: 45,
          nome: "Dra. Ana",
          especialidades: [
            { id: 1, nome: "Dermatologia" },
            { id: 2, nome: "Estética" },
          ],
          cpf: "11122233344",
          senha_certificado: "nunca-lido",
        },
        { id: 46, nome: "Dr. Rui" },
      ]),
    });

    expect(await cliente.listarProfissionais()).toEqual({
      ok: true,
      dados: [
        { id: "45", nome: "Dra. Ana", especialidade: "Dermatologia, Estética" },
        { id: "46", nome: "Dr. Rui", especialidade: null },
      ],
    });
  });

  it("procedimentos saem do procedimento-convenio, por clinica e convenio, sem repetir", async () => {
    const { cliente, chamadas } = montar({
      "GET /api/clinicas/": pagina([{ id: 7, nome: "Sol" }]),
      "GET /api/convenio/": pagina([
        { pk: 10, nome: "Unimed" },
        { pk: 11, nome: "Particular" },
      ]),
      "GET /api/procedimento-convenio/": (chamada) =>
        chamada.busca.convenio_id === "10"
          ? pagina([{ pk: 15, procedimento: 5, procedimento_nome: "Consulta" }])
          : pagina([
              { pk: 25, procedimento: 5, procedimento_nome: "Consulta" },
              { pk: 26, procedimento: 6, procedimento_nome: "Limpeza de pele" },
              {
                pk: 27,
                procedimento: null,
                procedimento_nome: "Sem procedimento",
              },
            ]),
    });

    expect(await cliente.listarProcedimentos()).toEqual({
      ok: true,
      dados: [
        { id: "5", nome: "Consulta" },
        { id: "6", nome: "Limpeza de pele" },
      ],
    });
    expect(
      chamadas
        .filter((uma) => uma.caminho !== "/token/")
        .map((uma) => [
          uma.caminho,
          uma.busca.clinica_id,
          uma.busca.convenio_id,
        ]),
    ).toEqual([
      ["/api/clinicas/", undefined, undefined],
      ["/api/convenio/", "7", undefined],
      ["/api/procedimento-convenio/", "7", "10"],
      ["/api/procedimento-convenio/", "7", "11"],
    ]);
  });

  it("agenda aponta para o profissional pelo id e para a clinica pelo nome", async () => {
    const { cliente } = montar({
      "GET /api/agendas/": pagina([
        {
          id: 3,
          nome: "Agenda Dra. Ana",
          profissional: { id: 45, nome: "Dra. Ana" },
          clinica: { nome: "Sol" },
        },
        { id: 4, nome: "Agenda solta", clinica: { nome: "Lua" } },
        { id: 5, nome: "Nome repetido", clinica: { nome: "Filial" } },
      ]),
      "GET /api/clinicas/": pagina([
        { id: 7, nome: "Sol" },
        { id: 8, nome: "Filial" },
        { id: 9, nome: "Filial" },
      ]),
    });

    expect(await cliente.listarAgendas()).toEqual({
      ok: true,
      dados: [
        {
          id: "3",
          nome: "Agenda Dra. Ana",
          profissionalId: "45",
          unidadeId: "7",
          especialidadeId: null,
        },
        {
          id: "4",
          nome: "Agenda solta",
          profissionalId: null,
          unidadeId: null,
          especialidadeId: null,
        },
        {
          id: "5",
          nome: "Nome repetido",
          profissionalId: null,
          unidadeId: null,
          especialidadeId: null,
        },
      ],
    });
  });
});

describe("Conceive: horarios livres e consultas", () => {
  it("horario livre e o agendamento aberto (situacao 1), com o id dele no horarioId", async () => {
    const base = {
      situacao: 1,
      agenda: 3,
      profissional: { id: 45, nome: "Dra. Ana" },
      clinica: { id: 7, nome: "Sol" },
      paciente: null,
      nome_paciente: null,
    };
    const { cliente, chamadas } = montar({
      "GET /api/agendamentos/": pagina([
        { ...base, id: 501, dt_agendamento: "2026-12-15T09:30:00-03:00" },
        // Ocupado, com paciente, sem id, sem data e fora do periodo: nenhum sai.
        {
          ...base,
          id: 502,
          situacao: 2,
          dt_agendamento: "2026-12-15T10:00:00",
        },
        {
          ...base,
          id: 503,
          paciente: { id: 9 },
          dt_agendamento: "2026-12-15T10:30:00",
        },
        {
          ...base,
          id: 504,
          nome_paciente: "Avulso",
          dt_agendamento: "2026-12-15T11:00:00",
        },
        { ...base, dt_agendamento: "2026-12-15T11:30:00" },
        { ...base, id: 505, dt_agendamento: null },
        { ...base, id: 506, dt_agendamento: "2026-12-20T08:00:00" },
        { ...base, id: 507, dt_agendamento: "16/12/2026 14:00" },
      ]),
    });

    expect(
      await cliente.listarHorariosLivres({
        de: "2026-12-15",
        ate: "2026-12-16",
        agendaId: "3",
        profissionalId: "45",
      }),
    ).toEqual({
      ok: true,
      dados: [
        HORARIO,
        { ...HORARIO, data: "2026-12-16", hora: "14:00", horarioId: "507" },
      ],
    });
    expect(chamadas[1]?.busca).toEqual({
      dt_inicio: "2026-12-15",
      dt_fim: "2026-12-16",
      situacao: "1",
      profissional_id: "45",
      agenda_id: "3",
      page: "1",
      page_size: "100",
    });
  });

  it("aceita 31 dias e recusa 32 ou data fora do formato sem chamar nada", async () => {
    const { cliente, chamadas } = montar({
      "GET /api/agendamentos/": pagina([]),
    });

    for (const periodo of [
      { de: "2026-12-01", ate: "2027-01-01" },
      { de: "15/12/2026", ate: "2026-12-16" },
      { de: "2026-12-16", ate: "2026-12-15" },
    ]) {
      expect(await cliente.listarHorariosLivres(periodo)).toMatchObject({
        ok: false,
        motivo: "recusado",
        status: null,
      });
    }
    expect(chamadas).toHaveLength(0);

    expect(
      await cliente.listarHorariosLivres({
        de: "2026-12-01",
        ate: "2026-12-31",
      }),
    ).toEqual({ ok: true, dados: [] });
  });

  it("consulta: so o nome de situacao que a documentacao escreve e mapeado; o resto e outra", async () => {
    const base = {
      dt_agendamento: "2026-12-15T09:30:00-03:00",
      agenda: 3,
      profissional: { id: 45 },
      clinica: { id: 7 },
      convenio: { nome: "Unimed" },
    };
    // Os numeros 2, 3, 4 e 7 aqui sao arbitrarios: a documentacao so da
    // numero ao ABERTO (1). O mapa e pelo nome que vem em "status".
    const { cliente, chamadas } = montar({
      "GET /api/agendamentos/": pagina([
        { ...base, id: 500, situacao: 1, status: "Aberto" },
        {
          ...base,
          id: 501,
          situacao: 2,
          status: "Agendado",
          paciente: {
            id: 123,
            nome: "Maria Souza",
            celular: "(84) 99999-8888",
            atestados: [{ id: 1 }],
          },
          procedimentos: [
            { id: 900, procedimento_id: "5", convenio_id: "10" },
            { id: 901, procedimento: { id: 6, nome: "Limpeza de pele" } },
          ],
        },
        {
          ...base,
          id: 502,
          situacao: 4,
          status: "ATENDIDO",
          nome_paciente: "João da Silva",
          telefone_paciente: "(11) 98765-4321",
        },
        {
          ...base,
          id: 503,
          situacao: 3,
          status: "Cancelado",
          paciente: { id: 124, nome: "Sem DDD", celular: "99999-8888" },
        },
        { ...base, id: 504, situacao: 7 },
      ]),
    });

    const vazio = {
      data: "2026-12-15",
      hora: "09:30",
      agendaId: "3",
      profissionalId: "45",
      unidadeId: "7",
      pacienteId: null,
      pacienteNome: null,
      pacienteTelefone: null,
      convenioId: null,
      procedimentoIds: [],
    };
    expect(
      await cliente.listarConsultas({
        de: "2026-12-15",
        ate: "2026-12-15",
        profissionalId: "45",
      }),
    ).toEqual({
      ok: true,
      dados: [
        {
          ...vazio,
          id: "501",
          situacao: "agendada",
          situacaoOriginal: "2 Agendado",
          pacienteId: "123",
          pacienteNome: "Maria Souza",
          pacienteTelefone: "+5584999998888",
          convenioId: "10",
          procedimentoIds: ["5", "6"],
        },
        {
          ...vazio,
          id: "502",
          situacao: "atendida",
          situacaoOriginal: "4 ATENDIDO",
          pacienteNome: "João da Silva",
          pacienteTelefone: "+5511987654321",
        },
        {
          ...vazio,
          id: "503",
          situacao: "outra",
          situacaoOriginal: "3 Cancelado",
          pacienteId: "124",
          pacienteNome: "Sem DDD",
        },
        { ...vazio, id: "504", situacao: "outra", situacaoOriginal: "7" },
      ],
    });
    expect(chamadas[1]?.busca).toEqual({
      dt_inicio: "2026-12-15",
      dt_fim: "2026-12-15",
      profissional_id: "45",
      page: "1",
      page_size: "100",
    });
  });
});

describe("Conceive: pacientes", () => {
  it("busca por CPF so com digitos e devolve telefones em E.164, sem repetir", async () => {
    const { cliente, chamadas } = montar({
      "GET /api/pacientes/": pagina([
        {
          id: 123,
          nome: "Maria Souza",
          cpf: "11122233344",
          email: "maria@exemplo.com",
          celular: "(84) 99999-8888",
          telefone: "84999998888",
          atestados: [{ id: 1 }],
        },
        { id: 124, nome: "Sem contato", celular: "9999-8888", telefone: null },
      ]),
    });

    expect(await cliente.buscarPacientes({ cpf: "111.222.333-44" })).toEqual({
      ok: true,
      dados: [
        {
          id: "123",
          nome: "Maria Souza",
          telefones: ["+5584999998888"],
          cpf: "11122233344",
          email: "maria@exemplo.com",
        },
        {
          id: "124",
          nome: "Sem contato",
          telefones: [],
          cpf: null,
          email: null,
        },
      ],
    });
    expect(chamadas[1]?.busca).toEqual({
      cpf: "11122233344",
      page: "1",
      page_size: "100",
    });
  });

  it("com nome e telefone, filtra o telefone aqui (com ou sem o nono digito)", async () => {
    const { cliente, chamadas } = montar({
      "GET /api/pacientes/": pagina([
        { id: 123, nome: "Maria Souza", celular: "(84) 99999-8888" },
        { id: 125, nome: "Maria Souza Lima", celular: "(84) 98888-7777" },
      ]),
    });

    expect(
      await cliente.buscarPacientes({
        nome: " Maria ",
        telefone: "+558499998888",
      }),
    ).toMatchObject({ ok: true, dados: [{ id: "123" }] });
    expect(chamadas[1]?.busca).toEqual({
      nome: "Maria",
      page: "1",
      page_size: "100",
    });
  });

  it("so com telefone nao ha busca: nao_suportado, sem chamar nada", async () => {
    const { cliente, chamadas } = montar();

    expect(
      await cliente.buscarPacientes({ telefone: "+5584999998888" }),
    ).toMatchObject({ ok: false, motivo: "nao_suportado", status: null });
    expect(chamadas).toHaveLength(0);
  });

  it("cria o paciente com telefone e nascimento no formato do Conceive", async () => {
    const { cliente, chamadas, feitas } = montar({
      "POST /api/pacientes/": {
        status: 201,
        corpo: { id: 777, nome: "Maria" },
      },
    });

    expect(
      await cliente.criarPaciente({
        nome: "Maria Souza",
        telefone: "+5584999998888",
        cpf: "111.222.333-44",
        email: "maria@exemplo.com",
        nascimento: "1985-03-15",
      }),
    ).toEqual({ ok: true, dados: { id: "777" } });
    expect(chamadas[1]?.corpo).toEqual({
      nome: "Maria Souza",
      nascimento: "15/03/1985",
      sexo: "",
      celular: "(84) 99999-8888",
      cpf: "11122233344",
      email: "maria@exemplo.com",
    });
    expect(feitas()).toEqual(["POST /token/", "POST /api/pacientes/"]);
  });

  it("cadastro que volta sem id (como na documentacao) e achado pelo nome e telefone", async () => {
    const { cliente, chamadas, feitas } = montar({
      "POST /api/pacientes/": { status: 201, corpo: { nome: "Maria Souza" } },
      "GET /api/pacientes/": pagina([
        { id: 700, nome: "Maria Souza Lima", celular: "(84) 99999-8888" },
        { id: 777, nome: "MARIA SOUZA", celular: "(84) 99999-8888" },
      ]),
    });

    expect(
      await cliente.criarPaciente({
        nome: "Maria Souza",
        telefone: "+5584999998888",
      }),
    ).toEqual({ ok: true, dados: { id: "777" } });
    expect(chamadas[1]?.corpo).toEqual({
      nome: "Maria Souza",
      nascimento: null,
      sexo: "",
      celular: "(84) 99999-8888",
    });
    expect(feitas()).toEqual([
      "POST /token/",
      "POST /api/pacientes/",
      "GET /api/pacientes/",
    ]);
  });

  it("cadastro sem id e sem achado e resposta invalida, com o status do cadastro", async () => {
    const { cliente } = montar({
      "POST /api/pacientes/": { status: 201, corpo: { nome: "Maria Souza" } },
      "GET /api/pacientes/": pagina([]),
    });

    expect(
      await cliente.criarPaciente({
        nome: "Maria Souza",
        telefone: "+5584999998888",
      }),
    ).toEqual({
      ok: false,
      motivo: "resposta_invalida",
      status: 201,
      detalhe: null,
    });
  });
});

describe("Conceive: agendar, cancelar e confirmar", () => {
  it("agenda paciente cadastrado no id do horario, com o corpo da documentacao", async () => {
    const { cliente, chamadas, feitas } = montar({
      "GET /api/procedimento-convenio/": PROCEDIMENTOS_DO_CONVENIO,
      [AGENDAR]: { corpo: { id: 501, situacao: "Agendado" } },
    });

    expect(await cliente.agendar(PEDIDO)).toEqual({
      ok: true,
      dados: { consultaId: "501" },
    });
    expect(feitas()).toEqual([
      "POST /token/",
      "GET /api/procedimento-convenio/",
      AGENDAR,
    ]);
    expect(chamadas[1]?.busca).toEqual({
      clinica_id: "7",
      convenio_id: "10",
      procedimento_id: "5",
      page: "1",
      page_size: "100",
    });
    expect(chamadas[2]?.corpo).toEqual({
      paciente: 123,
      profissional: 45,
      convenio: 10,
      procedimentos: [
        {
          procedimento: 5,
          procedimento_convenio: 15,
          convenio: 10,
          profissional: 45,
        },
      ],
    });
  });

  it("agenda paciente avulso com nome e telefone no formato do Conceive", async () => {
    const { cliente, chamadas } = montar({
      "GET /api/procedimento-convenio/": PROCEDIMENTOS_DO_CONVENIO,
      // Marcou e a resposta veio sem id: vale o id do horario.
      [AGENDAR]: { corpo: {} },
    });

    expect(
      await cliente.agendar({
        ...PEDIDO,
        paciente: { nome: "João da Silva", telefone: "+5511987654321" },
      }),
    ).toEqual({ ok: true, dados: { consultaId: "501" } });
    expect(chamadas[2]?.corpo).toEqual({
      nome_paciente: "João da Silva",
      telefone_paciente: "(11) 98765-4321",
      profissional: 45,
      convenio: 10,
      procedimentos: [
        {
          procedimento: 5,
          procedimento_convenio: 15,
          convenio: 10,
          profissional: 45,
        },
      ],
    });
  });

  it("telefone formatado sem inventar digito: fixo, sem o nono e estrangeiro", async () => {
    const formatados: unknown[] = [];
    for (const telefone of ["+558432221111", "+558499998888", "+14155550100"]) {
      const { cliente, chamadas } = montar({
        "GET /api/procedimento-convenio/": PROCEDIMENTOS_DO_CONVENIO,
        [AGENDAR]: { corpo: { id: 501 } },
      });
      await cliente.agendar({ ...PEDIDO, paciente: { nome: "Ana", telefone } });
      formatados.push(chamadas[2]?.corpo);
    }

    expect(formatados).toMatchObject([
      { telefone_paciente: "(84) 3222-1111" },
      { telefone_paciente: "(84) 9999-8888" },
      { telefone_paciente: "+14155550100" },
    ]);
  });

  it("sem horarioId, ou com dado que nao e id, recusa sem chamar nada", async () => {
    const { cliente, chamadas } = montar();

    for (const pedido of [
      { ...PEDIDO, horario: { ...HORARIO, horarioId: null } },
      { ...PEDIDO, horario: { ...HORARIO, horarioId: "501/../502" } },
      { ...PEDIDO, horario: { ...HORARIO, unidadeId: null } },
      { ...PEDIDO, paciente: { id: "abc" } },
      { ...PEDIDO, convenioId: "" },
    ]) {
      expect(await cliente.agendar(pedido)).toMatchObject({
        ok: false,
        motivo: "recusado",
        status: null,
      });
    }
    expect(chamadas).toHaveLength(0);
  });

  it("procedimento sem cadastro no convenio recusa antes de marcar", async () => {
    const { cliente, feitas } = montar({
      "GET /api/procedimento-convenio/": PROCEDIMENTOS_DO_CONVENIO,
    });

    expect(
      await cliente.agendar({ ...PEDIDO, procedimentoIds: ["99"] }),
    ).toMatchObject({ ok: false, motivo: "recusado", status: null });
    expect(feitas()).toEqual([
      "POST /token/",
      "GET /api/procedimento-convenio/",
    ]);
  });

  it("horario que o Conceive recusa volta como recusado, com a frase dele", async () => {
    const { cliente } = montar({
      "GET /api/procedimento-convenio/": PROCEDIMENTOS_DO_CONVENIO,
      [AGENDAR]: {
        status: 400,
        corpo: { detail: "Erro ao atualizar atendimento" },
      },
    });

    expect(await cliente.agendar(PEDIDO)).toEqual({
      ok: false,
      motivo: "recusado",
      status: 400,
      detalhe: "Erro ao atualizar atendimento",
    });
  });

  it("cancela com corpo vazio: o motivo nao sai daqui", async () => {
    const { cliente, chamadas, feitas } = montar({ [CANCELAR]: {} });

    expect(
      await cliente.cancelar({
        consultaId: "501",
        motivo: "Paciente desistiu",
      }),
    ).toEqual({ ok: true, dados: null });
    expect(feitas()).toEqual(["POST /token/", CANCELAR]);
    expect(chamadas[1]?.corpo).toEqual({});
    expect(JSON.stringify(chamadas)).not.toContain("desistiu");

    expect(
      await cliente.cancelar({ consultaId: "501/../9", motivo: "x" }),
    ).toMatchObject({ ok: false, motivo: "recusado" });
    expect(chamadas).toHaveLength(2);
  });

  it("confirmar nao existe na documentacao: nao_suportado, sem chamar nada", async () => {
    const { cliente, chamadas } = montar();

    expect(await cliente.confirmar({ consultaId: "501" })).toEqual({
      ok: false,
      motivo: "nao_suportado",
      status: null,
      detalhe: null,
    });
    expect(chamadas).toHaveLength(0);
  });
});

describe("Conceive: falha passageira", () => {
  it("5xx em GET repete", async () => {
    const { cliente, feitas } = montar(
      {
        "GET /api/clinicas/": (_chamada, vez) =>
          vez === 1 ? { status: 503 } : pagina([{ id: 7, nome: "Sol" }]),
      },
      { maxRetries: 1 },
    );

    expect(await cliente.listarUnidades()).toEqual({
      ok: true,
      dados: [{ id: "7", nome: "Sol" }],
    });
    expect(feitas()).toEqual([
      "POST /token/",
      "GET /api/clinicas/",
      "GET /api/clinicas/",
    ]);
  });

  it("5xx em POST nao repete: quem chama decide", async () => {
    const { cliente, feitas } = montar({
      "GET /api/procedimento-convenio/": PROCEDIMENTOS_DO_CONVENIO,
      [AGENDAR]: { status: 503 },
      [CANCELAR]: { status: 500 },
    });

    expect(await cliente.agendar(PEDIDO)).toMatchObject({
      ok: false,
      motivo: "fora_do_ar",
      status: 503,
    });
    expect(
      await cliente.cancelar({ consultaId: "501", motivo: "x" }),
    ).toMatchObject({ ok: false, motivo: "fora_do_ar", status: 500 });
    expect(feitas()).toEqual([
      "POST /token/",
      "GET /api/procedimento-convenio/",
      AGENDAR,
      CANCELAR,
    ]);
  });
});
