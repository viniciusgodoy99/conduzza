import { createHash } from "node:crypto";

import { describe, expect, it } from "vitest";

import { enviarEventosCapi } from "@/lib/integrations/meta/capi";
import {
  fbcDoClique,
  hashesDoTelefoneParaMeta,
  hashTelefoneParaMeta,
  montarEventoCapi,
} from "@/lib/integrations/meta/payload";

// Aceite do R3: a montagem do evento da Conversions API e pura e obedece as
// regras de privacidade (telefone so hasheado e so no modo permitido) e o
// formato business_messaging confirmado na doc da Meta (ctwa_clid exige o
// whatsapp_business_account_id junto).

const BASE = {
  eventName: "Purchase",
  eventId: "11111111-2222-4333-8444-555555555555",
  eventTimeUnix: 1_775_000_000,
  ctwaClid: "clid-abc",
  wabaId: "9876543210",
  phoneE164: "+5585999990000",
  valueCents: 25000,
  currency: "BRL",
  modo: "telefone_hasheado" as const,
};

describe("hashTelefoneParaMeta", () => {
  it("hasheia o E.164 sem o sinal de mais, só dígitos", () => {
    const esperado = createHash("sha256")
      .update("5585999990000")
      .digest("hex");
    expect(hashTelefoneParaMeta("+5585999990000")).toBe(esperado);
    // Formatacao nao muda o hash: mesmo numero, mesmo resultado.
    expect(hashTelefoneParaMeta("+55 (85) 99999-0000")).toBe(esperado);
  });
});

describe("hashesDoTelefoneParaMeta", () => {
  it("celular gravado sem o nono dígito: a forma com o 9 primeiro, depois a gravada", () => {
    expect(hashesDoTelefoneParaMeta("+558599990000")).toEqual([
      hashTelefoneParaMeta("+5585999990000"),
      hashTelefoneParaMeta("+558599990000"),
    ]);
  });

  it("com o 9, fixo e estrangeiro: um hash só", () => {
    for (const numero of ["+5585999990000", "+558532210000", "+351912345678"]) {
      expect(hashesDoTelefoneParaMeta(numero)).toEqual([
        hashTelefoneParaMeta(numero),
      ]);
    }
  });
});

describe("montarEventoCapi", () => {
  it("com ctwa_clid e WABA monta business_messaging com o par obrigatório", () => {
    const r = montarEventoCapi(BASE);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.evento.action_source).toBe("business_messaging");
    expect(r.evento.messaging_channel).toBe("whatsapp");
    expect(r.evento.user_data.whatsapp_business_account_id).toBe("9876543210");
    expect(r.evento.user_data.ctwa_clid).toBe("clid-abc");
    expect(r.evento.user_data.ph).toEqual([
      hashTelefoneParaMeta("+5585999990000"),
    ]);
    expect(r.evento.custom_data).toEqual({ value: 250, currency: "BRL" });
  });

  it("no modo ctwa_apenas o telefone NUNCA entra, nem havendo telefone", () => {
    const r = montarEventoCapi({ ...BASE, modo: "ctwa_apenas" });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.evento.user_data.ph).toBeUndefined();
    expect(JSON.stringify(r.evento)).not.toContain("5585999990000");
  });

  it("sem valor não há custom_data (valor zero é valor, nulo não), menos na compra", () => {
    const semValor = montarEventoCapi({
      ...BASE,
      eventName: "Lead",
      valueCents: null,
    });
    expect(semValor.ok && semValor.evento.custom_data).toBeUndefined();
    const comZero = montarEventoCapi({ ...BASE, eventName: "Lead", valueCents: 0 });
    expect(comZero.ok && comZero.evento.custom_data).toEqual({
      value: 0,
      currency: "BRL",
    });
  });

  it("compra sem preço vai com valor 0 e a moeda, nos dois formatos (a Meta exige)", () => {
    for (const ctwaClid of ["clid-abc", null]) {
      const r = montarEventoCapi({ ...BASE, ctwaClid, valueCents: null });
      expect(r.ok && r.evento.event_name).toBe("Purchase");
      expect(r.ok && r.evento.custom_data).toEqual({ value: 0, currency: "BRL" });
    }
  });

  it("no anúncio do WhatsApp, Lead vira LeadSubmitted e Schedule vira QualifiedLead (24/11/2026)", () => {
    const lead = montarEventoCapi({ ...BASE, eventName: "Lead", valueCents: null });
    expect(lead.ok && lead.evento.event_name).toBe("LeadSubmitted");
    expect(lead.ok && lead.evento.action_source).toBe("business_messaging");
    const agendou = montarEventoCapi({ ...BASE, eventName: "Schedule", valueCents: null });
    expect(agendou.ok && agendou.evento.event_name).toBe("QualifiedLead");
    // Fora do WhatsApp o nome escolhido sai como esta.
    const noSite = montarEventoCapi({
      ...BASE,
      ctwaClid: null,
      eventName: "Schedule",
      valueCents: null,
    });
    expect(noSite.ok && noSite.evento.event_name).toBe("Schedule");
    expect(noSite.ok && noSite.evento.action_source).toBe("system_generated");
  });

  it("evento que a Meta não aceita no WhatsApp nunca sai nesse formato: vai pelo telefone ou é descartado", () => {
    for (const eventName of ["Contact", "CompleteRegistration", "MeuEventoProprio"]) {
      const porTelefone = montarEventoCapi({ ...BASE, eventName });
      expect(porTelefone.ok && porTelefone.evento).toMatchObject({
        event_name: eventName,
        action_source: "system_generated",
      });
      expect(porTelefone.ok && porTelefone.evento.user_data.ctwa_clid).toBeUndefined();
      expect(montarEventoCapi({ ...BASE, eventName, modo: "ctwa_apenas" })).toEqual({
        ok: false,
        descarte: "evento_fora_do_whatsapp",
      });
    }
  });

  it("sem o par ctwa+waba, modo telefone cai no evento genérico com ph", () => {
    const r = montarEventoCapi({ ...BASE, ctwaClid: null });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.evento.action_source).toBe("system_generated");
    expect(r.evento.messaging_channel).toBeUndefined();
    expect(r.evento.user_data).toEqual({
      ph: [hashTelefoneParaMeta("+5585999990000")],
    });
  });

  it("modo ctwa_apenas sem o par descarta com o código do que falta", () => {
    const semClid = montarEventoCapi({
      ...BASE,
      modo: "ctwa_apenas",
      ctwaClid: null,
    });
    expect(semClid).toEqual({ ok: false, descarte: "sem_ctwa_clid" });
    const semWaba = montarEventoCapi({
      ...BASE,
      modo: "ctwa_apenas",
      wabaId: null,
    });
    expect(semWaba).toEqual({ ok: false, descarte: "sem_waba_id" });
  });

  it("modo telefone sem telefone e sem par não tem o que enviar", () => {
    const r = montarEventoCapi({
      ...BASE,
      ctwaClid: null,
      phoneE164: null,
    });
    expect(r).toEqual({ ok: false, descarte: "sem_identificador" });
  });

  // Etapa 2 do plano de 16/11/2026: o anuncio da Meta que leva ao SITE.
  it("fbc no formato da Meta: fb.1, a hora do clique em ms e o fbclid", () => {
    expect(fbcDoClique("IwAR0_a-b", 1_775_000_000_123)).toBe(
      "fb.1.1775000000123.IwAR0_a-b",
    );
  });

  it("sem o par ctwa+waba, o fbc do clique do site vai no evento genérico", () => {
    const fbc = fbcDoClique("IwAR0_a-b", 1_775_000_000_123);
    const comTelefone = montarEventoCapi({ ...BASE, ctwaClid: null, fbc });
    expect(comTelefone.ok && comTelefone.evento.user_data).toEqual({
      ph: [hashTelefoneParaMeta("+5585999990000")],
      fbc,
    });
    // E identificador de clique, nao dado pessoal: vale no modo ctwa_apenas,
    // e o telefone continua de fora.
    const soClique = montarEventoCapi({
      ...BASE,
      modo: "ctwa_apenas",
      ctwaClid: null,
      fbc,
    });
    expect(soClique.ok && soClique.evento).toMatchObject({
      action_source: "system_generated",
      user_data: { fbc },
    });
    expect(soClique.ok && soClique.evento.user_data.ph).toBeUndefined();
  });

  it("com o par ctwa+waba o evento continua o do anúncio de WhatsApp, sem fbc", () => {
    const r = montarEventoCapi({
      ...BASE,
      fbc: fbcDoClique("IwAR0_a-b", 1_775_000_000_123),
    });
    expect(r.ok && r.evento.action_source).toBe("business_messaging");
    expect(r.ok && r.evento.user_data.fbc).toBeUndefined();
  });
});

describe("enviarEventosCapi (fetch falso)", () => {
  const evento = (() => {
    const r = montarEventoCapi(BASE);
    if (!r.ok) throw new Error("montagem falhou");
    return r.evento;
  })();

  it("manda para o pixel certo, com token e test_event_code no corpo", async () => {
    let urlChamada = "";
    let corpo: Record<string, unknown> = {};
    const fetchFn = (async (url: unknown, init?: RequestInit) => {
      urlChamada = String(url);
      corpo = JSON.parse(String(init?.body));
      return new Response(JSON.stringify({ events_received: 1 }), {
        status: 200,
      });
    }) as typeof fetch;

    const r = await enviarEventosCapi(
      {
        pixelId: "111222333",
        accessToken: "tok-teste",
        testEventCode: "TEST123",
        fetchFn,
      },
      [evento],
    );
    expect(r).toEqual({ ok: true, eventsReceived: 1 });
    expect(urlChamada).toContain("/111222333/events");
    expect(corpo.access_token).toBe("tok-teste");
    expect(corpo.test_event_code).toBe("TEST123");
    expect(Array.isArray(corpo.data) && corpo.data).toHaveLength(1);
  });

  it("4xx não repete e devolve código sem retry", async () => {
    let chamadas = 0;
    const fetchFn = (async () => {
      chamadas += 1;
      return new Response(
        JSON.stringify({ error: { code: 190, type: "OAuthException" } }),
        { status: 401 },
      );
    }) as typeof fetch;

    const r = await enviarEventosCapi(
      { pixelId: "1", accessToken: "x", testEventCode: null, fetchFn },
      [evento],
    );
    expect(r).toEqual({ ok: false, errorCode: "token_invalido", retryable: false });
    expect(chamadas).toBe(1);
  });

  it("Pixel que não existe (400, código 100, subcódigo 33) é pixel_invalido, não payload recusado (30/11/2026)", async () => {
    const fetchFn = (async () =>
      new Response(
        JSON.stringify({
          error: { code: 100, error_subcode: 33, type: "GraphMethodException" },
        }),
        { status: 400 },
      )) as typeof fetch;
    const r = await enviarEventosCapi(
      { pixelId: "1", accessToken: "x", testEventCode: null, fetchFn },
      [evento],
    );
    expect(r).toEqual({ ok: false, errorCode: "pixel_invalido", retryable: false });
  });

  it("parâmetro recusado (400, código 100, sem o subcódigo 33) continua payload_recusado", async () => {
    const fetchFn = (async () =>
      new Response(JSON.stringify({ error: { code: 100 } }), {
        status: 400,
      })) as typeof fetch;
    const r = await enviarEventosCapi(
      { pixelId: "1", accessToken: "x", testEventCode: null, fetchFn },
      [evento],
    );
    expect(r).toEqual({ ok: false, errorCode: "payload_recusado", retryable: false });
  });

  it("5xx tenta de novo e, esgotado, devolve retryable", async () => {
    let chamadas = 0;
    const fetchFn = (async () => {
      chamadas += 1;
      return new Response("{}", { status: 503 });
    }) as typeof fetch;

    const r = await enviarEventosCapi(
      { pixelId: "1", accessToken: "x", testEventCode: null, fetchFn },
      [evento],
    );
    expect(r).toEqual({ ok: false, errorCode: "http_503", retryable: true });
    expect(chamadas).toBe(3); // 1 tentativa + 2 retries
  });
});
