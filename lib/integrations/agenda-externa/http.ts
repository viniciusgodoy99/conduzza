import type { Falha, MotivoDaFalha } from "./provider";

// Requisicao HTTP dos clientes de agenda, no molde da CAPI da Meta
// (lib/integrations/meta/capi.ts): prazo explicito com AbortController,
// repeticao LOCAL com espera crescente so para falha passageira, resultado
// tipado e fetch injetavel para teste.
//
// SO LEITURA REPETE. Gravar (agendar, cancelar, confirmar, cadastrar) sai uma
// vez: a resposta perdida de um agendamento que entrou, repetida, marcaria o
// paciente duas vezes. Quem chama decide o que fazer com "fora_do_ar".
//
// REGRA ABSOLUTA: corpo e resposta nunca vao para log.

export const PRAZO_PADRAO_MS = 10_000;
export const REPETICOES_PADRAO = 2;
/** O detalhe que a tela mostra, cortado para nunca virar um documento. */
const DETALHE_MAXIMO = 200;

export type PedidoHttp = {
  metodo: "GET" | "POST" | "PATCH" | "PUT";
  url: string;
  cabecalhos?: Record<string, string>;
  /** Vira JSON */
  corpo?: unknown;
  fetchFn?: typeof fetch;
  timeoutMs?: number;
  maxRetries?: number;
};

export type RespostaHttp = { ok: true; status: number; json: unknown } | Falha;

function motivoDoStatus(status: number): MotivoDaFalha {
  if (status === 401 || status === 403) {
    return "credencial_recusada";
  }
  if (status === 404) {
    return "nao_encontrado";
  }
  if (status === 429) {
    return "limite";
  }
  if (status >= 500) {
    return "fora_do_ar";
  }
  return "recusado";
}

/** A frase do erro, nos campos que os dois sistemas usam. */
export function detalheDoCorpo(corpo: unknown): string | null {
  if (typeof corpo === "string") {
    return corpo.trim().slice(0, DETALHE_MAXIMO) || null;
  }
  if (!corpo || typeof corpo !== "object") {
    return null;
  }
  const campos = corpo as Record<string, unknown>;
  // errorDetail e o campo do envelope do QuarkClinic.
  for (const nome of [
    "detail",
    "errorDetail",
    "message",
    "mensagem",
    "error",
    "erro",
  ]) {
    const valor = campos[nome];
    if (typeof valor === "string" && valor.trim()) {
      return valor.trim().slice(0, DETALHE_MAXIMO);
    }
  }
  // Django REST devolve { campo: ["frase"] }: a primeira frase serve.
  for (const valor of Object.values(campos)) {
    const primeira = Array.isArray(valor) ? valor[0] : null;
    if (typeof primeira === "string" && primeira.trim()) {
      return primeira.trim().slice(0, DETALHE_MAXIMO);
    }
  }
  return null;
}

export function falha(
  motivo: MotivoDaFalha,
  status: number | null = null,
  detalhe: string | null = null,
): Falha {
  return { ok: false, motivo, status, detalhe };
}

export async function requisitar(pedido: PedidoHttp): Promise<RespostaHttp> {
  const fetchFn = pedido.fetchFn ?? fetch;
  const prazo = pedido.timeoutMs ?? PRAZO_PADRAO_MS;
  // So a leitura repete (ver o cabecalho do arquivo).
  const repeticoes =
    pedido.metodo === "GET" ? (pedido.maxRetries ?? REPETICOES_PADRAO) : 0;

  let ultima: Falha = falha("fora_do_ar");
  for (let tentativa = 0; tentativa <= repeticoes; tentativa++) {
    if (tentativa > 0) {
      const espera = 500 * 2 ** (tentativa - 1) + Math.random() * 250;
      await new Promise((resolve) => setTimeout(resolve, espera));
    }
    const controlador = new AbortController();
    const relogio = setTimeout(() => controlador.abort(), prazo);
    try {
      const resposta = await fetchFn(pedido.url, {
        method: pedido.metodo,
        headers: {
          Accept: "application/json",
          ...(pedido.corpo === undefined
            ? {}
            : { "Content-Type": "application/json" }),
          ...pedido.cabecalhos,
        },
        ...(pedido.corpo === undefined
          ? {}
          : { body: JSON.stringify(pedido.corpo) }),
        signal: controlador.signal,
      });
      const texto = await resposta.text().catch(() => "");
      let json: unknown = null;
      if (texto) {
        try {
          json = JSON.parse(texto);
        } catch {
          json = texto;
        }
      }
      if (resposta.ok) {
        return { ok: true, status: resposta.status, json };
      }
      const motivo = motivoDoStatus(resposta.status);
      ultima = falha(motivo, resposta.status, detalheDoCorpo(json));
      if (motivo !== "fora_do_ar" && motivo !== "limite") {
        // Erro do pedido ou da credencial: repetir nao conserta.
        return ultima;
      }
    } catch {
      // Prazo estourado ou rede: passageiro.
      ultima = falha("fora_do_ar");
    } finally {
      clearTimeout(relogio);
    }
  }
  return ultima;
}
