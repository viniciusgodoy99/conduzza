import { describe, expect, it } from "vitest";

import type {
  HorarioLivre,
  OpcoesDoCliente,
} from "@/lib/integrations/agenda-externa/provider";
import { criarClienteDoQuarkClinic } from "@/lib/integrations/agenda-externa/quarkclinic";

// Cliente do QuarkClinic com fetch falso: nada de rede. Os formatos sao os da
// documentacao (OpenAPI); o que ela nao confirma esta marcado como SUPOSICAO
// no cliente e so uma credencial de verdade valida.

const BASE = "https://api.quark.tec.br/clinic/ext";
const CREDENCIAIS = {
  sistema: "quarkclinic",
  authToken: "token-de-teste",
  chaveKey: "chave-de-teste",
  secretKey: "segredo-de-teste",
} as const;

type Chamada = {
  metodo: string;
  /** Sem a base e sem a consulta: "/v1/convenios" */
  rota: string;
  consulta: Record<string, string>;
  cabecalhos: Record<string, string>;
  corpo: unknown;
};

function json(corpo: unknown, status = 200): Response {
  return new Response(JSON.stringify(corpo), { status });
}

/** O envelope RespostaApi da documentacao. */
function envelope(response: unknown) {
  return { status: "OK", page: 0, organizacao: 77, response };
}

/** Fetch falso: registra cada chamada e devolve o que o teste mandar. */
function montar(
  responder: (chamada: Chamada) => unknown,
  opcoes: OpcoesDoCliente = {},
) {
  const chamadas: Chamada[] = [];
  const fetchFn = (async (entrada: unknown, init?: RequestInit) => {
    const url = new URL(String(entrada));
    expect(url.href.startsWith(`${BASE}/`)).toBe(true);
    const chamada: Chamada = {
      metodo: init?.method ?? "GET",
      rota: url.pathname.replace("/clinic/ext", ""),
      consulta: Object.fromEntries(url.searchParams),
      cabecalhos: { ...(init?.headers as Record<string, string>) },
      corpo: typeof init?.body === "string" ? JSON.parse(init.body) : undefined,
    };
    chamadas.push(chamada);
    const resposta = responder(chamada);
    return resposta instanceof Response ? resposta : json(resposta);
  }) as typeof fetch;
  const cliente = criarClienteDoQuarkClinic(CREDENCIAIS, {
    fetchFn,
    ...opcoes,
  });
  return { chamadas, cliente };
}

/** Listagem de uma API que conta as paginas do 0 (sem "page" e a primeira). */
function paginas(...listas: unknown[][]) {
  return (chamada: Chamada) =>
    envelope(listas[Number(chamada.consulta.page ?? 0)] ?? []);
}

/** Uma resposta por "METODO /rota"; rota fora do mapa vira 418 e o teste ve. */
function rotas(mapa: Record<string, (chamada: Chamada) => unknown>) {
  return (chamada: Chamada) => {
    const responder = mapa[`${chamada.metodo} ${chamada.rota}`];
    return responder ? responder(chamada) : json({}, 418);
  };
}

function idsDe(resultado: { ok: boolean; dados?: { id: string }[] }) {
  return resultado.dados?.map((item) => item.id);
}

const HORARIO: HorarioLivre = {
  data: "2026-12-10",
  hora: "14:30",
  agendaId: "5",
  profissionalId: "7",
  unidadeId: "2",
  horarioId: null,
};

const MARCACAO = {
  id: 501,
  agendaId: 5,
  especialidadeId: 3,
  nomePaciente: "Maria Teste",
  dataAgendamento: "10/12/2026",
  horaAgendamento: "14:30",
  convenio: { id: 8, nome: "Particular" },
  pacienteId: 31,
  procedimentoId: 12,
  statusMarcacao: "AGENDADO",
  telefone: "(84) 99999-8888",
  profissionalId: 7,
  clinicaId: 2,
};

describe("cabecalhos", () => {
  it("ler leva so o Auth-token", async () => {
    const { chamadas, cliente } = montar(paginas([{ id: 1, nome: "Unimed" }]));
    const resultado = await cliente.listarConvenios();
    expect(resultado).toEqual({
      ok: true,
      dados: [{ id: "1", nome: "Unimed" }],
    });
    expect(chamadas.length).toBeGreaterThan(0);
    for (const chamada of chamadas) {
      expect(chamada.metodo).toBe("GET");
      expect(chamada.rota).toBe("/v1/convenios");
      expect(chamada.cabecalhos["Auth-token"]).toBe("token-de-teste");
      expect(chamada.cabecalhos["X-Chave-Key"]).toBeUndefined();
      expect(chamada.cabecalhos["X-Secret-Key"]).toBeUndefined();
    }
  });

  it("gravar leva o token e as duas chaves", async () => {
    const { chamadas, cliente } = montar(() => envelope(null));
    await cliente.confirmar({ consultaId: "9001" });
    expect(chamadas[0]?.cabecalhos).toMatchObject({
      "Auth-token": "token-de-teste",
      "X-Chave-Key": "chave-de-teste",
      "X-Secret-Key": "segredo-de-teste",
    });
  });
});

describe("paginacao", () => {
  it("le ate a pagina vazia, numa API que conta do 0", async () => {
    const { chamadas, cliente } = montar(
      paginas([{ id: 1 }, { id: 2 }], [{ id: 3 }]),
    );
    expect(idsDe(await cliente.listarConvenios())).toEqual(["1", "2", "3"]);
    expect(chamadas.map((chamada) => chamada.consulta.page)).toEqual([
      undefined,
      "1",
      "2",
    ]);
  });

  it("nao perde nem repete nada numa API que conta do 1", async () => {
    // Sem "page" e com page=1 vem a mesma primeira pagina.
    const doUm = [[{ id: 1 }, { id: 2 }], [{ id: 3 }]];
    const { chamadas, cliente } = montar((chamada) =>
      envelope(doUm[Number(chamada.consulta.page ?? 1) - 1] ?? []),
    );
    expect(idsDe(await cliente.listarConvenios())).toEqual(["1", "2", "3"]);
    expect(chamadas).toHaveLength(4);
  });

  it("para na pagina repetida, numa API que ignora a pagina", async () => {
    const { chamadas, cliente } = montar(() => envelope([{ id: 1 }]));
    expect(idsDe(await cliente.listarConvenios())).toEqual(["1"]);
    expect(chamadas).toHaveLength(3);
  });

  it("recusa no teto de paginas em vez de devolver lista cortada", async () => {
    let proximo = 0;
    const { chamadas, cliente } = montar(() => envelope([{ id: proximo++ }]));
    expect(await cliente.listarConvenios()).toMatchObject({
      ok: false,
      motivo: "recusado",
    });
    expect(chamadas).toHaveLength(100);
  });

  it("aceita response como um objeto so e descarta item sem id", async () => {
    const umSo = montar((chamada) =>
      envelope(chamada.consulta.page ? [] : { id: 4, nome: "Matriz" }),
    );
    expect(await umSo.cliente.listarUnidades()).toEqual({
      ok: true,
      dados: [{ id: "4", nome: "Matriz" }],
    });
    const semId = montar(paginas([{ nome: "sem id" }, { id: "9" }]));
    expect(await semId.cliente.listarUnidades()).toEqual({
      ok: true,
      dados: [{ id: "9", nome: "" }],
    });
  });
});

describe("cadastros", () => {
  it("profissional: especialidade em texto, e o inativo fica fora", async () => {
    const { cliente } = montar(
      paginas([
        { id: 7, nome: "Ana", ativo: true, especialidades: "Dermatologia" },
        { id: 8, nome: "Bia", especialidadesList: ["Clinica", "Estetica"] },
        { id: 9, nome: "Caio", ativo: false },
        { id: 10, nome: "Davi" },
      ]),
    );
    expect(await cliente.listarProfissionais()).toEqual({
      ok: true,
      dados: [
        { id: "7", nome: "Ana", especialidade: "Dermatologia" },
        { id: "8", nome: "Bia", especialidade: "Clinica, Estetica" },
        { id: "10", nome: "Davi", especialidade: null },
      ],
    });
  });

  it("procedimento pede so os ativos", async () => {
    const { chamadas, cliente } = montar(paginas([{ id: 12, nome: "Botox" }]));
    expect(idsDe(await cliente.listarProcedimentos())).toEqual(["12"]);
    expect(chamadas[0]?.rota).toBe("/v1/procedimentos");
    expect(chamadas[0]?.consulta.somenteAtivo).toBe("true");
  });

  it("agenda aponta profissional e unidade, e a removida fica fora", async () => {
    const { cliente } = montar(
      paginas([
        { id: 5, nome: "Dra. Ana", profissionalId: 7, clinicaId: 2 },
        { id: 6, nome: "Sala 2", ativo: false, profissionalId: 8 },
      ]),
    );
    expect(await cliente.listarAgendas()).toEqual({
      ok: true,
      dados: [
        {
          id: "5",
          nome: "Dra. Ana",
          profissionalId: "7",
          unidadeId: "2",
          especialidadeId: null,
        },
      ],
    });
  });
});

describe("testarConexao", () => {
  it("confere o status e a credencial numa leitura sem paciente", async () => {
    const { chamadas, cliente } = montar(
      rotas({
        "GET /api/status": () => ({ status: "UP", appName: "quark" }),
        "GET /v1/clinicas": () => envelope([{ id: 2, nome: "Clinica Sol" }]),
      }),
    );
    expect(await cliente.testarConexao()).toEqual({
      ok: true,
      dados: { identificacao: "Clinica Sol" },
    });
    expect(chamadas.map((chamada) => chamada.rota)).toEqual([
      "/api/status",
      "/v1/clinicas",
    ]);
  });

  it("401 vira credencial_recusada, venha do status ou da leitura", async () => {
    const noStatus = montar(() => json({}, 401));
    expect(await noStatus.cliente.testarConexao()).toMatchObject({
      ok: false,
      motivo: "credencial_recusada",
      status: 401,
    });
    expect(noStatus.chamadas).toHaveLength(1);

    // /api/status aberto, sem conferir o token: a leitura e quem recusa.
    const naLeitura = montar(
      rotas({
        "GET /api/status": () => ({ status: "UP" }),
        "GET /v1/clinicas": () => json({}, 401),
      }),
    );
    expect(await naLeitura.cliente.testarConexao()).toMatchObject({
      ok: false,
      motivo: "credencial_recusada",
    });
  });
});

describe("listarConsultas", () => {
  it("fatia o periodo em janelas de 30 dias, em dd-MM-yyyy", async () => {
    const { chamadas, cliente } = montar(paginas());
    const resultado = await cliente.listarConsultas({
      de: "2026-01-01",
      ate: "2026-03-15",
      profissionalId: "7",
    });
    expect(resultado).toEqual({ ok: true, dados: [] });
    expect(chamadas.map((chamada) => chamada.consulta)).toEqual([
      {
        data_agendamento_inicio: "01-01-2026",
        data_agendamento_fim: "30-01-2026",
        id_profissional: "7",
      },
      {
        data_agendamento_inicio: "31-01-2026",
        data_agendamento_fim: "01-03-2026",
        id_profissional: "7",
      },
      {
        data_agendamento_inicio: "02-03-2026",
        data_agendamento_fim: "15-03-2026",
        id_profissional: "7",
      },
    ]);
    expect(chamadas[0]?.rota).toBe("/v1/agendamentos");
  });

  it("converte data, hora, telefone e ids na volta", async () => {
    const { cliente } = montar(
      paginas([
        MARCACAO,
        {
          id: 502,
          dataAgendamento: "2026-12-11T00:00:00",
          horaAgendamento: "2026-12-11T09:05:00-03:00",
          statusMarcacao: "CONFIRMADO",
          telefone: "(84) 3333-4444",
          telefoneComDDI: "55 (84) 98888-7777",
          profissional: { id: 7, nome: "Ana" },
          procedimento: { id: 13, nome: "Consulta" },
        },
        { id: 503, statusMarcacao: "AGENDADO", telefone: "99999-8888" },
      ]),
    );
    const resultado = await cliente.listarConsultas({
      de: "2026-12-10",
      ate: "2026-12-11",
    });
    expect(resultado).toEqual({
      ok: true,
      dados: [
        {
          id: "501",
          data: "2026-12-10",
          hora: "14:30",
          situacao: "agendada",
          situacaoOriginal: "AGENDADO",
          pacienteId: "31",
          pacienteNome: "Maria Teste",
          pacienteTelefone: "+5584999998888",
          profissionalId: "7",
          unidadeId: "2",
          agendaId: "5",
          convenioId: "8",
          procedimentoIds: ["12"],
        },
        {
          id: "502",
          data: "2026-12-11",
          hora: "09:05",
          situacao: "confirmada",
          situacaoOriginal: "CONFIRMADO",
          pacienteId: null,
          pacienteNome: null,
          pacienteTelefone: "+5584988887777",
          profissionalId: "7",
          unidadeId: null,
          agendaId: null,
          convenioId: null,
          procedimentoIds: ["13"],
        },
        // A 503 nao tem data nem hora: nao da para usar.
      ],
    });
  });

  it("telefone sem o nono digito sai como veio, e sem DDD vira nulo", async () => {
    const { cliente } = montar(
      paginas([
        { ...MARCACAO, id: 1, telefone: "(84) 3333-4444" },
        { ...MARCACAO, id: 2, telefone: "99999-8888" },
      ]),
    );
    const resultado = await cliente.listarConsultas({
      de: "2026-12-10",
      ate: "2026-12-10",
    });
    expect(
      resultado.ok && resultado.dados.map((item) => item.pacienteTelefone),
    ).toEqual(["+558433334444", null]);
  });

  it("mapeia cada situacao e guarda a original", async () => {
    const esperado: [string, string][] = [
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
      ["AVALIACAO", "outra"],
      ["PRE_AGENDAMENTO", "outra"],
      ["AUSENTE_POS_CONSULTA", "outra"],
      ["TRANSFERIDO", "outra"],
      ["REAGENDADO", "outra"],
      ["PAGAMENTO_AGUARDANDO", "outra"],
      ["PAGAMENTO_INFORMADO", "outra"],
      ["STATUS_QUE_NAO_EXISTE", "outra"],
      ["constructor", "outra"],
    ];
    // Horario vago ou bloqueado usa o mesmo enum, mas nao e consulta.
    const todas = [
      ...esperado.map(([original]) => original),
      "LIVRE",
      "HORARIO_BLOQUEADO",
    ];
    const { cliente } = montar(
      paginas(
        todas.map((statusMarcacao, indice) => ({
          ...MARCACAO,
          id: indice + 1,
          statusMarcacao,
        })),
      ),
    );
    const resultado = await cliente.listarConsultas({
      de: "2026-12-10",
      ate: "2026-12-10",
    });
    expect(
      resultado.ok &&
        resultado.dados.map((item) => [item.situacaoOriginal, item.situacao]),
    ).toEqual(esperado);
  });

  it("hora marcada como UTC nao e adivinhada: resposta_invalida", async () => {
    for (const horaAgendamento of [
      "1970-01-01T17:30:00.000+0000",
      "2026-12-10T17:30:00Z",
      1765387800000,
    ]) {
      const { cliente } = montar(paginas([{ ...MARCACAO, horaAgendamento }]));
      const resultado = await cliente.listarConsultas({
        de: "2026-12-10",
        ate: "2026-12-10",
      });
      expect(resultado).toMatchObject({
        ok: false,
        motivo: "resposta_invalida",
      });
    }
  });

  it("recusa periodo invertido, data que nao existe e mais de um ano", async () => {
    const { chamadas, cliente } = montar(paginas());
    for (const [de, ate] of [
      ["2026-12-10", "2026-12-09"],
      ["2026-02-30", "2026-03-01"],
      ["10/12/2026", "11/12/2026"],
      ["2026-01-01", "2027-06-01"],
    ] as const) {
      expect(await cliente.listarConsultas({ de, ate })).toMatchObject({
        ok: false,
        motivo: "recusado",
      });
    }
    expect(chamadas).toHaveLength(0);
  });
});

describe("listarHorariosLivres", () => {
  it("uma chamada por dia na agenda pedida, so com os livres", async () => {
    const { chamadas, cliente } = montar(
      rotas({
        "GET /v1/agendas/5": () =>
          envelope({
            id: 5,
            nome: "Dra. Ana",
            profissionalId: 7,
            clinicaId: 2,
          }),
        "GET /v1/agendas/5/horarios-livres": (chamada) =>
          chamada.consulta.data === "10-12-2026"
            ? [
                {
                  data: "10/12/2026",
                  horarios: [
                    { intervalo: "08:00 - 08:30", status: "LIVRE" },
                    { intervalo: "08:30 - 09:00", status: "LOTADO" },
                    { intervalo: "9:00", status: "LIVRE" },
                    { intervalo: "12:00 - 13:00", status: "BLOQUEADO" },
                  ],
                },
              ]
            : [
                {
                  data: "2026-12-11",
                  horarios: [{ intervalo: "23:30-00:00" }],
                },
              ],
      }),
    );
    const resultado = await cliente.listarHorariosLivres({
      de: "2026-12-10",
      ate: "2026-12-11",
      agendaId: "5",
    });
    const daAgenda = {
      agendaId: "5",
      profissionalId: "7",
      unidadeId: "2",
      horarioId: null,
    };
    expect(resultado).toEqual({
      ok: true,
      dados: [
        { data: "2026-12-10", hora: "08:00", ...daAgenda },
        { data: "2026-12-10", hora: "09:00", ...daAgenda },
        { data: "2026-12-11", hora: "23:30", ...daAgenda },
      ],
    });
    expect(
      chamadas.map((chamada) => [chamada.rota, chamada.consulta.data]),
    ).toEqual([
      ["/v1/agendas/5", undefined],
      ["/v1/agendas/5/horarios-livres", "10-12-2026"],
      ["/v1/agendas/5/horarios-livres", "11-12-2026"],
    ]);
  });

  it("sem agenda, usa as do profissional e as que nao dizem de quem sao", async () => {
    const { chamadas, cliente } = montar(
      rotas({
        "GET /v1/agendas": paginas([
          { id: 5, profissionalId: 7, clinicaId: 2 },
          { id: 6, profissionalId: 8, clinicaId: 2 },
          { id: 7, clinicaId: 3 },
          { id: 8, profissionalId: 7, ativo: false },
        ]),
        "GET /v1/agendas/5/horarios-livres": () => [
          { data: "10-12-2026", horarios: [{ intervalo: "10:00" }] },
          // Dia fora do periodo pedido nao entra.
          { data: "11-12-2026", horarios: [{ intervalo: "10:00" }] },
        ],
        "GET /v1/agendas/7/horarios-livres": () => [],
      }),
    );
    const resultado = await cliente.listarHorariosLivres({
      de: "2026-12-10",
      ate: "2026-12-10",
      profissionalId: "7",
    });
    expect(resultado).toEqual({
      ok: true,
      dados: [
        {
          data: "2026-12-10",
          hora: "10:00",
          agendaId: "5",
          profissionalId: "7",
          unidadeId: "2",
          horarioId: null,
        },
      ],
    });
    expect(
      chamadas
        .map((chamada) => chamada.rota)
        .filter((rota) => rota.endsWith("/horarios-livres")),
    ).toEqual([
      "/v1/agendas/5/horarios-livres",
      "/v1/agendas/7/horarios-livres",
    ]);
  });

  it("recusa mais de 31 dias sem chamar, e agendas demais sem buscar horario", async () => {
    const longo = montar(paginas());
    expect(
      await longo.cliente.listarHorariosLivres({
        de: "2026-12-01",
        ate: "2027-01-01",
      }),
    ).toMatchObject({ ok: false, motivo: "recusado", status: null });
    expect(longo.chamadas).toHaveLength(0);

    // 5 agendas x 31 dias = 155 chamadas, acima do teto de 120.
    const muitas = montar(
      paginas([{ id: 1 }, { id: 2 }, { id: 3 }, { id: 4 }, { id: 5 }]),
    );
    expect(
      await muitas.cliente.listarHorariosLivres({
        de: "2026-12-01",
        ate: "2026-12-31",
      }),
    ).toMatchObject({ ok: false, motivo: "recusado", status: null });
    expect(
      muitas.chamadas.every((chamada) => chamada.rota === "/v1/agendas"),
    ).toBe(true);
  });

  it("formato que nao da para ler vira resposta_invalida", async () => {
    for (const dia of [
      { data: "10/12/2026", horarios: [{ intervalo: "manha" }] },
      { data: "10/12/2026", horarios: ["08:00"] },
      { data: "quinta", horarios: [] },
    ]) {
      const { cliente } = montar(
        rotas({
          "GET /v1/agendas/5": () => envelope({ id: 5 }),
          "GET /v1/agendas/5/horarios-livres": () => [dia],
        }),
      );
      const resultado = await cliente.listarHorariosLivres({
        de: "2026-12-10",
        ate: "2026-12-10",
        agendaId: "5",
      });
      expect(resultado).toEqual({
        ok: false,
        motivo: "resposta_invalida",
        status: 200,
        detalhe: null,
      });
    }
  });
});

describe("agendar", () => {
  const PEDIDO = {
    horario: HORARIO,
    paciente: { nome: "Maria Teste", telefone: "+5584999998888" },
    profissionalId: "7",
    convenioId: "8",
    procedimentoIds: ["12", "13"],
    especialidadeId: "3",
  };

  it("manda o corpo exato num POST so, com as chaves de gravar", async () => {
    const { chamadas, cliente } = montar(() => 9001);
    expect(await cliente.agendar(PEDIDO)).toEqual({
      ok: true,
      dados: { consultaId: "9001" },
    });
    expect(chamadas).toHaveLength(1);
    expect(chamadas[0]).toMatchObject({
      metodo: "POST",
      rota: "/v1/agendamentos",
      consulta: {},
      cabecalhos: {
        "Auth-token": "token-de-teste",
        "X-Chave-Key": "chave-de-teste",
        "X-Secret-Key": "segredo-de-teste",
        "Content-Type": "application/json",
      },
    });
    expect(chamadas[0]?.corpo).toEqual({
      unidadeId: 2,
      especialidadeId: 3,
      convenioId: 8,
      agendaId: 5,
      procedimentosIds: [12, 13],
      nomePaciente: "Maria Teste",
      telefonePaciente: "(84) 99999-8888",
      data: "10/12/2026",
      hora: "14:30",
    });
  });

  it("paciente cadastrado: busca o telefone dele, que a API exige", async () => {
    const { chamadas, cliente } = montar(
      rotas({
        "GET /v2/pacientes/31": () =>
          envelope({
            id: 31,
            nome: "Maria",
            telefones: ["ramal 12", "8433334444"],
          }),
        "POST /v1/agendamentos": () => envelope(9002),
      }),
    );
    expect(
      await cliente.agendar({ ...PEDIDO, paciente: { id: "31" } }),
    ).toEqual({ ok: true, dados: { consultaId: "9002" } });
    expect(chamadas[1]?.corpo).toMatchObject({
      pacienteId: 31,
      telefonePaciente: "(84) 3333-4444",
    });
    expect(chamadas[1]?.corpo).not.toHaveProperty("nomePaciente");
  });

  it("sem especialidade no pedido, usa a unica do procedimento", async () => {
    const { chamadas, cliente } = montar(
      rotas({
        "GET /v1/agendas/5": () => envelope({ id: 5, clinicaId: 2 }),
        "GET /v1/procedimentos/12": () =>
          envelope({ id: 12, especialidades: [{ id: 44, nome: "Dermato" }] }),
        "POST /v1/agendamentos": () => 9003,
      }),
    );
    const resultado = await cliente.agendar({
      ...PEDIDO,
      horario: { ...HORARIO, unidadeId: null },
      especialidadeId: null,
    });
    expect(resultado).toEqual({ ok: true, dados: { consultaId: "9003" } });
    expect(chamadas[2]?.corpo).toMatchObject({
      unidadeId: 2,
      especialidadeId: 44,
    });
  });

  it("procedimento com varias especialidades: recusa sem gravar", async () => {
    const { chamadas, cliente } = montar(
      rotas({
        "GET /v1/agendas/5": () => envelope({ id: 5, clinicaId: 2 }),
        "GET /v1/procedimentos/12": () =>
          envelope({ id: 12, especialidades: [{ id: 44 }, { id: 45 }] }),
      }),
    );
    expect(
      await cliente.agendar({ ...PEDIDO, especialidadeId: null }),
    ).toMatchObject({ ok: false, motivo: "recusado", status: null });
    expect(chamadas.every((chamada) => chamada.metodo === "GET")).toBe(true);
  });

  it("recusa telefone, id ou data invalidos sem chamar a API", async () => {
    const { chamadas, cliente } = montar(() => 1);
    for (const pedido of [
      { ...PEDIDO, paciente: { nome: "Maria", telefone: "+14155550100" } },
      { ...PEDIDO, convenioId: "8; drop" },
      { ...PEDIDO, procedimentoIds: ["12", "x"] },
      { ...PEDIDO, horario: { ...HORARIO, agendaId: null } },
      { ...PEDIDO, horario: { ...HORARIO, data: "10/12/2026" } },
      { ...PEDIDO, horario: { ...HORARIO, hora: "25:00" } },
    ]) {
      expect(await cliente.agendar(pedido)).toMatchObject({
        ok: false,
        motivo: "recusado",
      });
    }
    expect(chamadas).toHaveLength(0);
  });

  it("5xx no POST nao repete, e 2xx sem id e resposta_invalida", async () => {
    const foraDoAr = montar(() => json({}, 500));
    expect(await foraDoAr.cliente.agendar(PEDIDO)).toMatchObject({
      ok: false,
      motivo: "fora_do_ar",
      status: 500,
    });
    expect(foraDoAr.chamadas).toHaveLength(1);

    const semId = montar(() => envelope("agendado"));
    expect(await semId.cliente.agendar(PEDIDO)).toMatchObject({
      ok: false,
      motivo: "resposta_invalida",
      status: 200,
    });
  });
});

describe("criarPaciente", () => {
  it("converte telefone, CPF e nascimento na ida", async () => {
    const { chamadas, cliente } = montar(() => envelope(77));
    const resultado = await cliente.criarPaciente({
      nome: "Joao Teste",
      telefone: "+558433334444",
      cpf: "123.456.789-09",
      email: null,
      nascimento: "1990-03-05",
    });
    expect(resultado).toEqual({ ok: true, dados: { id: "77" } });
    expect(chamadas).toHaveLength(1);
    expect(chamadas[0]).toMatchObject({
      metodo: "POST",
      rota: "/v1/pacientes",
    });
    expect(chamadas[0]?.cabecalhos["X-Secret-Key"]).toBe("segredo-de-teste");
    expect(chamadas[0]?.corpo).toEqual({
      nome: "Joao Teste",
      telefone: "(84) 3333-4444",
      cpf: "12345678909",
      dataNascimento: "05/03/1990",
    });
  });

  it("recusa telefone de fora do padrao sem inventar digito", async () => {
    const { chamadas, cliente } = montar(() => 1);
    expect(
      await cliente.criarPaciente({ nome: "Joao", telefone: "99999-8888" }),
    ).toMatchObject({ ok: false, motivo: "recusado" });
    expect(chamadas).toHaveLength(0);
  });
});

describe("cancelar e confirmar", () => {
  it("cancelar e um PATCH com o motivo na consulta e sem corpo", async () => {
    const { chamadas, cliente } = montar(() => new Response(null));
    expect(
      await cliente.cancelar({ consultaId: "9001", motivo: "Paciente pediu" }),
    ).toEqual({ ok: true, dados: null });
    expect(chamadas).toHaveLength(1);
    expect(chamadas[0]).toMatchObject({
      metodo: "PATCH",
      rota: "/v1/agendamentos/9001/cancelar",
      consulta: { motivo: "Paciente pediu" },
      corpo: undefined,
    });
    expect(chamadas[0]?.cabecalhos["X-Chave-Key"]).toBe("chave-de-teste");
  });

  it("confirmar e um PATCH que nao repete", async () => {
    const certo = montar(() => envelope(null));
    expect(await certo.cliente.confirmar({ consultaId: "9001" })).toEqual({
      ok: true,
      dados: null,
    });
    expect(certo.chamadas[0]).toMatchObject({
      metodo: "PATCH",
      rota: "/v1/agendamentos/9001/confirmar",
      consulta: {},
    });

    const foraDoAr = montar(() => json({}, 503));
    expect(
      await foraDoAr.cliente.confirmar({ consultaId: "9001" }),
    ).toMatchObject({ ok: false, motivo: "fora_do_ar" });
    expect(foraDoAr.chamadas).toHaveLength(1);
  });

  it("status ERROR num 200 e recusa, com a frase do QuarkClinic", async () => {
    const { cliente } = montar(() => ({
      status: "ERROR",
      errorDetail: "Agendamento nao esta com status Agendado",
    }));
    expect(await cliente.cancelar({ consultaId: "9001", motivo: "x" })).toEqual(
      {
        ok: false,
        motivo: "recusado",
        status: 200,
        detalhe: "Agendamento nao esta com status Agendado",
      },
    );
  });

  it("id que nao e numero nunca entra na URL", async () => {
    const { chamadas, cliente } = montar(() => envelope(null));
    for (const consultaId of ["9001/../../v1/saldo", "", "abc"]) {
      expect(await cliente.confirmar({ consultaId })).toMatchObject({
        ok: false,
        motivo: "recusado",
      });
      expect(await cliente.cancelar({ consultaId, motivo: "x" })).toMatchObject(
        { ok: false, motivo: "recusado" },
      );
    }
    expect(chamadas).toHaveLength(0);
  });
});

describe("erros e formato", () => {
  it("5xx em GET repete e, sem melhora, vira fora_do_ar", async () => {
    const { chamadas, cliente } = montar(() => json({}, 502), {
      maxRetries: 1,
    });
    expect(await cliente.listarConvenios()).toMatchObject({
      ok: false,
      motivo: "fora_do_ar",
      status: 502,
    });
    expect(chamadas).toHaveLength(2);
  });

  it("2xx fora do formato vira resposta_invalida", async () => {
    for (const corpo of [
      "<html>manutencao</html>",
      123,
      { total: 3 },
      envelope("texto"),
    ]) {
      const { cliente } = montar(() => corpo);
      expect(await cliente.listarProfissionais()).toEqual({
        ok: false,
        motivo: "resposta_invalida",
        status: 200,
        detalhe: null,
      });
    }
  });

  it("buscar paciente nao existe na API: nao_suportado, sem chamada", async () => {
    const { chamadas, cliente } = montar(paginas());
    expect(
      await cliente.buscarPacientes({ telefone: "+5584999998888" }),
    ).toMatchObject({ ok: false, motivo: "nao_suportado" });
    expect(chamadas).toHaveLength(0);
  });
});
