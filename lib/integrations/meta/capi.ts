import type {
  EventoCapi,
  EventoDoCliqueCapi,
} from "@/lib/integrations/meta/payload";
import { GRAPH_VERSION } from "@/lib/integrations/meta/versao";

// Adaptador HTTP da Conversions API da Meta, no molde do request do uazapi
// (lib/integrations/whatsapp/uazapi.ts): timeout explicito com
// AbortController, retry LOCAL so para falha transitoria (5xx e rede), 4xx
// nunca repete, resultado tipado, fetch injetavel para teste.
//
// AO CONTRARIO do envio de mensagem, aqui retry entre execucoes do job
// tambem e seguro: a Meta deduplica por event_id + event_name, entao uma
// resposta perdida reenviada nao vira conversao dobrada.
//
// REGRA ABSOLUTA: nunca logar o corpo (carrega hash de telefone). So codigos.

// A versao da Graph vive em lib/integrations/meta/versao.ts (C10 da Fase 4).
const CAPI_TIMEOUT_MS = 10_000;
const MAX_RETRIES = 2;

export type CapiConfig = {
  pixelId: string;
  accessToken: string;
  /** Codigo do Gerenciador de Eventos para validar sem sujar dado real. */
  testEventCode: string | null;
  fetchFn?: typeof fetch;
  /** Prazo de cada tentativa. Padrao 10 s; quem tem pouco tempo (o clique do link) passa menos. */
  timeoutMs?: number;
  /** Novas tentativas depois da primeira. Padrao 2. */
  maxRetries?: number;
};

export type CapiResult =
  | { ok: true; eventsReceived: number }
  | { ok: false; errorCode: string; retryable: boolean };

// A Graph API devolve erro TRANSITORIO com HTTP 400: limite de requisicoes
// (4, 17, 32, 613) e indisponibilidade temporaria (1, 2). Tratar esses como
// definitivos mataria conversao boa por instabilidade passageira (achado da
// revisao adversarial de 09/09/2026).
const CODIGOS_TRANSITORIOS = new Set([1, 2, 4, 17, 32, 341, 613]);

function erroDoCorpo(
  corpo: unknown,
): { code?: number; error_subcode?: number } | undefined {
  return (
    corpo as { error?: { code?: number; error_subcode?: number } } | null
  )?.error;
}

function codigoDoErro(status: number, corpo: unknown): string {
  const erro = erroDoCorpo(corpo);
  if (status === 401 || erro?.code === 190) {
    return "token_invalido";
  }
  // Pixel que nao existe, ou que o token nao alcanca, responde 400 com o
  // codigo 100 e o subcodigo 33 ("Object with ID ... does not exist"), nao
  // 404. Lido como payload recusado, ficava fora da repescagem e o conserto
  // do Pixel nao recuperava nada (revisao de 30/11/2026).
  if (status === 404 || (erro?.code === 100 && erro.error_subcode === 33)) {
    return "pixel_invalido";
  }
  if (status === 400 && erro?.code === 100) {
    return "payload_recusado";
  }
  return `http_${status}`;
}

export async function enviarEventosCapi(
  config: CapiConfig,
  eventos: (EventoCapi | EventoDoCliqueCapi)[],
): Promise<CapiResult> {
  const fetchFn = config.fetchFn ?? fetch;
  const url = `https://graph.facebook.com/${GRAPH_VERSION}/${config.pixelId}/events`;
  const corpo = JSON.stringify({
    data: eventos,
    access_token: config.accessToken,
    ...(config.testEventCode
      ? { test_event_code: config.testEventCode }
      : {}),
  });

  let ultimoErro: CapiResult = {
    ok: false,
    errorCode: "sem_tentativa",
    retryable: true,
  };
  const timeoutMs = config.timeoutMs ?? CAPI_TIMEOUT_MS;
  const maxRetries = config.maxRetries ?? MAX_RETRIES;
  for (let tentativa = 0; tentativa <= maxRetries; tentativa++) {
    if (tentativa > 0) {
      const espera = 500 * 2 ** (tentativa - 1) + Math.random() * 250;
      await new Promise((resolve) => setTimeout(resolve, espera));
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const resposta = await fetchFn(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: corpo,
        signal: controller.signal,
      });
      const json = (await resposta.json().catch(() => null)) as {
        events_received?: number;
      } | null;
      if (resposta.ok) {
        return { ok: true, eventsReceived: json?.events_received ?? 0 };
      }
      if (resposta.status >= 400 && resposta.status < 500) {
        const codigo = erroDoCorpo(json)?.code;
        if (codigo !== undefined && CODIGOS_TRANSITORIOS.has(codigo)) {
          // Limite de requisicoes ou indisponibilidade: vale repetir.
          ultimoErro = {
            ok: false,
            errorCode: `transitorio_${codigo}`,
            retryable: true,
          };
          continue;
        }
        // Erro nosso (token, pixel, payload): repetir nao conserta.
        return {
          ok: false,
          errorCode: codigoDoErro(resposta.status, json),
          retryable: false,
        };
      }
      ultimoErro = {
        ok: false,
        errorCode: codigoDoErro(resposta.status, json),
        retryable: true,
      };
    } catch {
      // Timeout ou falha de rede: transitorio, tenta de novo.
      ultimoErro = { ok: false, errorCode: "rede", retryable: true };
    } finally {
      clearTimeout(timer);
    }
  }
  return ultimoErro;
}
