import { describe, expect, it } from "vitest";

import {
  credenciaisSchema,
  nomeParaComparar,
  SISTEMAS_DA_INTEGRACAO,
  sugerirVinculos,
  textoDaFalha,
  TEXTOS_DA_INTEGRACAO,
  vinculosSchema,
} from "@/lib/domain/integracao-de-agenda";
import { detalheDoCorpo, requisitar } from "@/lib/integrations/agenda-externa/http";
import { SISTEMAS_DE_AGENDA } from "@/lib/integrations/agenda-externa/provider";

// Aba Integracoes (pedido do dono de 10/12/2026): as regras da tela e a
// requisicao comum dos dois clientes.

const UUID = "0a0a0a0a-0000-4000-8000-00000000000a";

describe("credencial de cada sistema", () => {
  it("cada sistema tem os campos dele, e o esquema recusa o que sobra ou falta", () => {
    expect(Object.keys(SISTEMAS_DA_INTEGRACAO).sort()).toEqual(
      [...SISTEMAS_DE_AGENDA].sort(),
    );
    expect(
      credenciaisSchema.safeParse({
        sistema: "quarkclinic",
        authToken: " t ",
        chaveKey: "c",
        secretKey: "s",
      }),
    ).toMatchObject({ success: true, data: { authToken: "t" } });
    expect(
      credenciaisSchema.safeParse({
        sistema: "conceive",
        usuario: "u",
        senha: " com espaço ",
      }),
    ).toMatchObject({ success: true, data: { senha: " com espaço " } });
    for (const errada of [
      { sistema: "quarkclinic", authToken: "t", chaveKey: "c" },
      { sistema: "conceive", usuario: "u", senha: "s", authToken: "t" },
      { sistema: "feegow", usuario: "u", senha: "s" },
      { sistema: "conceive", usuario: "  ", senha: "s" },
    ]) {
      expect(credenciaisSchema.safeParse(errada).success).toBe(false);
    }
  });

  it("os campos da tela são os do esquema", () => {
    for (const sistema of SISTEMAS_DE_AGENDA) {
      const campos = Object.fromEntries(
        SISTEMAS_DA_INTEGRACAO[sistema].campos.map((c) => [c.nome, "x"]),
      );
      expect(credenciaisSchema.safeParse({ sistema, ...campos }).success).toBe(
        true,
      );
    }
  });
});

describe("vínculos", () => {
  it("o esquema aceita casar e desfazer, e recusa tipo e id fora do contrato", () => {
    expect(
      vinculosSchema.safeParse({
        tipo: "profissional",
        vinculos: [
          { localId: UUID, externoId: "12", externoNome: "Dra. Ana" },
          { localId: UUID, externoId: null, externoNome: null },
        ],
      }).success,
    ).toBe(true);
    for (const errado of [
      { tipo: "paciente", vinculos: [] },
      { tipo: "unidade", vinculos: [{ localId: "x", externoId: "1", externoNome: null }] },
      { tipo: "unidade", vinculos: [{ localId: UUID, externoId: "", externoNome: null }] },
      { tipo: "unidade", vinculos: [], clinicId: UUID },
    ]) {
      expect(vinculosSchema.safeParse(errado).success).toBe(false);
    }
  });

  it("sugere pelo nome só quando bate com um cadastro de lá, e nunca troca o que já existe", () => {
    expect(nomeParaComparar("Dra. Ângela  Araújo")).toBe("angela araujo");
    const locais = [
      { id: "a", nome: "Dra. Ângela Araújo", ativo: true },
      { id: "b", nome: "Bruno Lima", ativo: true },
      { id: "c", nome: "Carla Dias", ativo: true },
      { id: "d", nome: "Davi", ativo: true },
    ];
    const externos = [
      { id: "1", nome: "ANGELA ARAUJO" },
      { id: "2", nome: "Bruno Lima" },
      { id: "3", nome: "Bruno Lima" },
      { id: "4", nome: "Carla Dias" },
    ];
    expect(sugerirVinculos(locais, externos, { c: "9" })).toEqual({ a: "1" });
  });
});

describe("textos", () => {
  it("a falha vira uma frase com o nome do sistema, sem travessão", () => {
    for (const motivo of [
      "credencial_recusada",
      "limite",
      "fora_do_ar",
      "nao_suportado",
      "resposta_invalida",
      "recusado",
      "nao_encontrado",
    ] as const) {
      const frase = textoDaFalha(motivo, "conceive");
      expect(frase).toContain("Conceive");
      expect(frase).not.toMatch(/[—–]/);
    }
    for (const frase of Object.values(TEXTOS_DA_INTEGRACAO)) {
      expect(frase).not.toMatch(/[—–]/);
    }
  });
});

describe("requisição dos clientes de agenda", () => {
  const resposta = (status: number, corpo: unknown) =>
    new Response(JSON.stringify(corpo), { status });

  it("lê JSON, manda o corpo como JSON e classifica a recusa", async () => {
    const chamadas: { url: string; init: RequestInit }[] = [];
    const fetchFn = (async (url: string, init: RequestInit) => {
      chamadas.push({ url, init });
      return chamadas.length === 1
        ? resposta(200, { ok: 1 })
        : resposta(401, { detail: "Token inválido" });
    }) as unknown as typeof fetch;
    expect(
      await requisitar({
        metodo: "POST",
        url: "https://exemplo.test/a",
        corpo: { a: 1 },
        cabecalhos: { "Auth-token": "t" },
        fetchFn,
      }),
    ).toEqual({ ok: true, status: 200, json: { ok: 1 } });
    expect(chamadas[0]!.init.body).toBe('{"a":1}');
    expect(chamadas[0]!.init.headers).toMatchObject({
      "Auth-token": "t",
      "Content-Type": "application/json",
    });
    expect(
      await requisitar({ metodo: "GET", url: "https://exemplo.test/b", fetchFn }),
    ).toEqual({
      ok: false,
      motivo: "credencial_recusada",
      status: 401,
      detalhe: "Token inválido",
    });
  });

  it("a leitura repete na falha passageira; gravar sai uma vez só", async () => {
    let leituras = 0;
    const leitura = (async () => {
      leituras += 1;
      return leituras < 2 ? resposta(503, {}) : resposta(200, []);
    }) as unknown as typeof fetch;
    expect(
      (await requisitar({ metodo: "GET", url: "https://exemplo.test", fetchFn: leitura }))
        .ok,
    ).toBe(true);
    expect(leituras).toBe(2);

    let gravacoes = 0;
    const gravacao = (async () => {
      gravacoes += 1;
      throw new Error("rede");
    }) as unknown as typeof fetch;
    expect(
      await requisitar({
        metodo: "POST",
        url: "https://exemplo.test",
        corpo: {},
        fetchFn: gravacao,
      }),
    ).toMatchObject({ ok: false, motivo: "fora_do_ar" });
    expect(gravacoes).toBe(1);
  });

  it("a frase do erro sai dos campos conhecidos, cortada", () => {
    expect(detalheDoCorpo({ mensagem: "Horário ocupado" })).toBe(
      "Horário ocupado",
    );
    expect(detalheDoCorpo({ status: "ERROR", errorDetail: "Sem vaga" })).toBe(
      "Sem vaga",
    );
    expect(detalheDoCorpo({ telefone: ["Formato inválido"] })).toBe(
      "Formato inválido",
    );
    expect(detalheDoCorpo("x".repeat(500))).toHaveLength(200);
    expect(detalheDoCorpo(null)).toBeNull();
  });
});
