import { beforeEach, describe, expect, it, vi } from "vitest";

// Mensagem agendada com arquivo (dezembro de 2026): o executor le o arquivo
// do balde e a mensagem nasce com o id da agendada (o caminho do arquivo); a
// faxina do motor so tira do balde o arquivo que nenhuma mensagem usa.

const CLINICA = "0a0a0a0a-0000-4000-8000-00000000000a";
const CONTATO = "3d3d3d3d-0000-4000-8000-000000000001";
const NUMERO = "4e4e4e4e-0000-4000-8000-000000000001";
const AGENDADA = "6a6a6a6a-0000-4000-8000-000000000001";
const OUTRA = "6a6a6a6a-0000-4000-8000-000000000002";
const JOB = "8c8c8c8c-0000-4000-8000-000000000001";
const EU = "7b7b7b7b-0000-4000-8000-000000000001";

const envio = vi.hoisted(() => ({
  midia: vi.fn(),
  texto: vi.fn(),
}));
vi.mock("@/lib/integrations/whatsapp/send", () => ({
  sendWhatsAppMedia: envio.midia,
  sendWhatsAppText: envio.texto,
  falhaPermiteRetry: () => false,
}));

type Resposta = { data: unknown; error: unknown };

const banco = {
  linhas: {} as Record<string, Resposta>,
  mudancas: [] as { tabela: string; valores: unknown; id: unknown }[],
  baixados: [] as string[],
  removidos: [] as string[],
  download: { data: new Blob(["bytes"]), error: null } as Resposta,
};

function tabela(nome: string) {
  let valores: unknown = null;
  const api = {
    select: () => api,
    update: (novos: unknown) => {
      valores = novos;
      return api;
    },
    eq: (_coluna: string, valor: unknown) => {
      if (valores) {
        banco.mudancas.push({ tabela: nome, valores, id: valor });
      }
      return api;
    },
    not: () => api,
    or: () => api,
    in: () => api,
    limit: () => api,
    maybeSingle: async () => banco.linhas[nome] ?? { data: null, error: null },
    then: (resolver: (r: Resposta) => unknown) =>
      Promise.resolve(banco.linhas[nome] ?? { data: [], error: null }).then(
        resolver,
      ),
  };
  return api;
}

const admin = {
  from: (nome: string) => tabela(nome),
  rpc: async (nome: string) =>
    nome === "consentimento_vigente"
      ? { data: true, error: null }
      : { data: "5f5f5f5f-0000-4000-8000-000000000001", error: null },
  storage: {
    from: () => ({
      download: async (caminho: string) => {
        banco.baixados.push(caminho);
        return banco.download;
      },
      remove: async (caminhos: string[]) => {
        banco.removidos.push(...caminhos);
        return { error: null };
      },
    }),
  },
};

const { executarMensagemAgendada, limparArquivosDeAgendadas } =
  await import("@/lib/jobs/mensagem-agendada");

const job = {
  id: JOB,
  clinic_id: CLINICA,
  kind: "enviar_mensagem_agendada",
  whatsapp_account_id: NUMERO,
  payload: { mensagem_agendada_id: AGENDADA, contact_id: CONTATO },
} as never;

function agendada(campos: Record<string, unknown>) {
  return {
    data: {
      situacao: "enviando",
      job_id: JOB,
      texto: null,
      midia_tipo: null,
      midia_mime: null,
      midia_nome: null,
      // Marcada para agora: dentro do prazo e fora da regra da madrugada.
      enviar_em: new Date().toISOString(),
      criada_por: EU,
      editada_por: null,
      whatsapp_account_id: NUMERO,
      contact_id: CONTATO,
      clinic: { timezone: "America/Fortaleza" },
      ...campos,
    },
    error: null,
  };
}

beforeEach(() => {
  banco.linhas = {
    whatsapp_account: {
      data: { connection_status: "conectado", removido_em: null },
      error: null,
    },
  };
  banco.mudancas = [];
  banco.baixados = [];
  banco.removidos = [];
  banco.download = { data: new Blob(["bytes"]), error: null };
  envio.midia.mockReset().mockResolvedValue({ ok: true, messageId: AGENDADA });
  envio.texto.mockReset().mockResolvedValue({ ok: true, messageId: "m" });
});

describe("executor da agendada com arquivo", () => {
  it("lê o arquivo do caminho da agendada e a mensagem nasce com o id dela", async () => {
    banco.linhas.mensagem_agendada = agendada({
      midia_tipo: "ptt",
      midia_mime: "audio/webm",
    });
    expect(await executarMensagemAgendada(admin as never, job)).toEqual({
      ok: true,
    });
    expect(banco.baixados).toEqual([`${CLINICA}/${AGENDADA}`]);
    expect(envio.texto).not.toHaveBeenCalled();
    expect(envio.midia.mock.calls[0]![1]).toMatchObject({
      body: "",
      messageId: AGENDADA,
      jobId: JOB,
      authorUserId: EU,
      manterAguardando: true,
      trilhaDoSistema: true,
      midia: {
        tipo: "ptt",
        mimetype: "audio/webm",
        caminhoNoStorage: `${CLINICA}/${AGENDADA}`,
        base64: Buffer.from("bytes").toString("base64"),
      },
    });
  });

  it("o balde não respondeu: tenta de novo, sem enviar nada", async () => {
    banco.linhas.mensagem_agendada = agendada({
      texto: "Segue o exame",
      midia_tipo: "document",
      midia_mime: "application/pdf",
      midia_nome: "exame.pdf",
    });
    banco.download = { data: null, error: { message: "fora do ar" } };
    expect(await executarMensagemAgendada(admin as never, job)).toEqual({
      ok: false,
      erro: "anexo_ilegivel",
    });
    expect(envio.midia).not.toHaveBeenCalled();
  });

  it("sem arquivo continua pelo texto; sem texto e sem arquivo, nada sai", async () => {
    banco.linhas.mensagem_agendada = agendada({ texto: "Bom dia" });
    expect(await executarMensagemAgendada(admin as never, job)).toEqual({
      ok: true,
    });
    expect(envio.texto.mock.calls[0]![1]).toMatchObject({ body: "Bom dia" });
    expect(banco.baixados).toEqual([]);

    banco.linhas.mensagem_agendada = agendada({});
    expect(await executarMensagemAgendada(admin as never, job)).toMatchObject({
      ok: false,
      erro: "agendada_encerrada",
      definitivo: true,
    });
  });
});

describe("faxina dos arquivos de agendadas", () => {
  it("tira do balde só o arquivo sem mensagem, zera as colunas das duas e respeita o intervalo", async () => {
    banco.linhas.mensagem_agendada = {
      data: [
        { id: AGENDADA, clinic_id: CLINICA },
        { id: OUTRA, clinic_id: CLINICA },
      ],
      error: null,
    };
    // A OUTRA chegou a virar mensagem (envio sem confirmacao): o arquivo e dela.
    banco.linhas.message = { data: [{ id: OUTRA }], error: null };

    const agora = Date.now() + 60 * 60_000;
    await limparArquivosDeAgendadas(admin as never, agora);
    expect(banco.removidos).toEqual([`${CLINICA}/${AGENDADA}`]);
    expect(banco.mudancas).toEqual([
      {
        tabela: "mensagem_agendada",
        valores: { midia_tipo: null, midia_mime: null, midia_nome: null },
        id: AGENDADA,
      },
      {
        tabela: "mensagem_agendada",
        valores: { midia_tipo: null, midia_mime: null, midia_nome: null },
        id: OUTRA,
      },
    ]);

    // Dentro dos 10 minutos seguintes, nem le o banco.
    banco.removidos = [];
    await limparArquivosDeAgendadas(admin as never, agora + 60_000);
    expect(banco.removidos).toEqual([]);
  });
});
