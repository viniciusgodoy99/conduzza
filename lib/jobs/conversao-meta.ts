import type { SupabaseClient } from "@supabase/supabase-js";

import { enviarEventosCapi } from "@/lib/integrations/meta/capi";
import {
  fbcDoClique,
  montarEventoCapi,
  type ModoUserData,
} from "@/lib/integrations/meta/payload";
import type { Job, ResultadoDeJob } from "@/lib/jobs/worker";
import { log } from "@/lib/log";

// Job enviar_conversao_meta (R4): pega um conversion_event enfileirado e o
// devolve a Meta. TODA a configuracao e revalidada AQUI, na hora do envio,
// porque ela pode mudar entre o registro e a execucao (envio desligado, modo
// trocado, token removido).
//
// Retry e SEGURO neste job, ao contrario do envio de mensagem: a Meta
// deduplica por event_id + event_name. Evento ja 'enviado' responde ok
// (resposta perdida reenviada). Descartes sao definitivos e ganham codigo
// curto em conversion_event.erro, visiveis no painel de Resultados.
//
// REGRA ABSOLUTA: nenhum dado de paciente em log; o telefone e lido, hasheado
// em memoria pelo payload builder e esquecido.

const JANELA_CAPI_MS = 7 * 24 * 60 * 60 * 1000;
// A conversao da etapa de ENTRADA nasce no INSERT do contato; o anuncio e o
// clique do site sao gravados em pedidos seguintes da ingestao. Se o motor
// pegar o job nesse intervalo, o evento seria descartado (ou sairia sem o
// identificador) para sempre. Evento novo sem identificador espera, uma vez.
const ESPERA_DO_CLIQUE_MS = 60_000;

async function descartar(
  admin: SupabaseClient,
  eventoId: string,
  codigo: string,
): Promise<ResultadoDeJob> {
  const { error } = await admin
    .from("conversion_event")
    .update({ status: "descartado", erro: codigo })
    .eq("id", eventoId);
  if (error) {
    // Sem a gravacao o evento ficaria "na fila" para sempre com o job
    // concluido: melhor devolver erro e deixar o backoff repetir a escrita.
    return { ok: false, erro: "gravar_status_falhou" };
  }
  // Descarte e desfecho do EVENTO; para o job, e trabalho concluido.
  return { ok: true };
}

export async function executarEnvioDeConversao(
  admin: SupabaseClient,
  job: Job,
): Promise<ResultadoDeJob> {
  const eventoId = job.payload.conversion_event_id;
  if (typeof eventoId !== "string") {
    return { ok: false, erro: "payload_invalido", definitivo: true };
  }

  const { data: evento, error: erroEvento } = await admin
    .from("conversion_event")
    .select(
      "id, clinic_id, contact_id, stage_chave, event_name, event_id, value_cents, currency, ctwa_clid, status, created_at",
    )
    .eq("id", eventoId)
    .eq("clinic_id", job.clinic_id)
    .maybeSingle();
  if (erroEvento) {
    return { ok: false, erro: "evento_indisponivel" };
  }
  if (!evento) {
    return { ok: false, erro: "evento_inexistente", definitivo: true };
  }
  if (evento.status === "enviado") {
    return { ok: true };
  }
  if (evento.status === "descartado" || evento.status === "falhou") {
    return { ok: true };
  }

  const [{ data: conta }, { data: secret }] = await Promise.all([
    admin
      .from("meta_ads_account")
      .select(
        "pixel_id, envio_ativado, modo_user_data, send_unmatched, test_event_code, whatsapp_business_account_id",
      )
      .eq("clinic_id", job.clinic_id)
      .maybeSingle(),
    admin
      .from("meta_ads_account_secret")
      .select("capi_access_token")
      .eq("clinic_id", job.clinic_id)
      .maybeSingle(),
  ]);
  if (
    !conta?.envio_ativado ||
    !conta.pixel_id ||
    !conta.modo_user_data ||
    !secret?.capi_access_token
  ) {
    // Envio desligado NAO e um fato sobre o evento, e estado de configuracao:
    // descartar aqui destruiria a fila legitima de quem desligou para religar
    // (o proprio texto de erro da action recomenda isso; achado GRAVE da
    // revisao das correcoes). O evento volta a 'registrado' e o proximo
    // religar o repesca; o que envelhecer alem dos 7 dias e descartado LA,
    // com o codigo da janela.
    const { error: erroReverter } = await admin
      .from("conversion_event")
      .update({ status: "registrado", erro: null })
      .eq("id", evento.id)
      .neq("status", "registrado");
    if (erroReverter) {
      return { ok: false, erro: "gravar_status_falhou" };
    }
    return { ok: true };
  }
  const modo = conta.modo_user_data as ModoUserData;

  if (Date.now() - new Date(evento.created_at).getTime() > JANELA_CAPI_MS) {
    return descartar(admin, evento.id, "fora_da_janela_capi");
  }

  // O contato entra sempre: alem do telefone (modo permitindo), o ctwa_clid
  // ATUAL dele cobre o buraco do snapshot congelado. A conversao de etapa de
  // ENTRADA nasce no INSERT do contato, ANTES de a captura do anuncio gravar
  // o ctwa_clid (achado da revisao adversarial de 09/09/2026): na hora do
  // envio, o clique ja chegou, e primeiro-clique-vence o torna estavel.
  const { data: contato, error: erroContato } = await admin
    .from("contact")
    .select("phone_e164, ctwa_clid, source_ad_id")
    .eq("id", evento.contact_id)
    .maybeSingle();
  if (erroContato || !contato) {
    // Erro de leitura NAO pode virar descarte definitivo com codigo mentiroso
    // (achado da revisao das correcoes): um blip aqui anulava o fallback de
    // ctwa e gravava "sem_identificador" num contato que TEM. Contato nulo de
    // verdade nao existe (FK com cascade apagaria o evento junto); os dois
    // casos sao transitorios e o backoff repete.
    return { ok: false, erro: "contato_indisponivel" };
  }
  const ctwaClid =
    evento.ctwa_clid ?? (contato.ctwa_clid as string | null) ?? null;

  // Decisao D6 do dono (16/11/2026): no modo telefone, o telefone em hash sai
  // de todo contato que converte, sem corte por autorizacao.
  const phoneE164 =
    modo === "telefone_hasheado"
      ? ((contato.phone_e164 as string | null) ?? null)
      : null;

  // Anuncio da Meta que levou ao SITE: o clique casado com o contato guarda o
  // fbclid, que vai no evento como fbc. Erro de leitura repete (o mesmo
  // principio do contato): sem ele o evento sairia pior ou seria descartado.
  const { data: clique, error: erroClique } = await admin
    .from("clique_do_site")
    .select("fbclid, criado_em")
    .eq("clinic_id", job.clinic_id)
    .eq("contact_id", evento.contact_id)
    // O clique casado so pela janela de 10 minutos (provavel) nao prova o
    // anuncio: fica de fora.
    .eq("provavel", false)
    .not("fbclid", "is", null)
    .order("criado_em", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (erroClique) {
    return { ok: false, erro: "clique_indisponivel" };
  }
  const fbc = clique?.fbclid
    ? fbcDoClique(clique.fbclid, new Date(clique.criado_em).getTime())
    : null;

  // A regra do send_unmatched vale pelo clique RESOLVIDO (ctwa ou fbc), nao
  // pelo snapshot: "sem identificador" e o contato que NAO veio de anuncio.
  // Revisao de 24/11/2026: o lead do anuncio que abre o WhatsApp sem a conta
  // do WhatsApp Business (o numero no aplicativo, conectado por QR Code, nao
  // tem uma) VEIO do anuncio; no modo telefone ele sai pelo telefone
  // protegido, o caminho que o Tintim usa, e no modo so identificador o
  // payload descarta com sem_waba_id. Antes (17/11/2026) ele exigia o envio
  // sem identificador ligado, e toda conversao das clinicas no uazapi era
  // descartada.
  // Revisao de 30/11/2026: tambem veio de anuncio quem so trouxe o numero do
  // anuncio (o tipo "ad" sem clique, ou o cz_anuncio do site sem fbclid). No
  // resto do sistema a origem dele ja e Meta; aqui ele era descartado.
  const veioDeAnuncio = Boolean(fbc || ctwaClid || contato.source_ad_id);
  const criadoEm = new Date(evento.created_at).getTime();
  if (!veioDeAnuncio && Date.now() - criadoEm < ESPERA_DO_CLIQUE_MS) {
    return {
      reagendar: new Date(criadoEm + ESPERA_DO_CLIQUE_MS).toISOString(),
      motivo: "aguardando_clique",
    };
  }
  if (!veioDeAnuncio && !conta.send_unmatched) {
    return descartar(admin, evento.id, "sem_identificador");
  }

  const montado = montarEventoCapi({
    eventName: evento.event_name,
    eventId: evento.event_id,
    eventTimeUnix: Math.floor(new Date(evento.created_at).getTime() / 1000),
    ctwaClid,
    wabaId: conta.whatsapp_business_account_id ?? null,
    phoneE164,
    fbc,
    valueCents: evento.value_cents,
    currency: evento.currency,
    modo,
  });
  if (!montado.ok) {
    return descartar(admin, evento.id, montado.descarte);
  }

  const resultado = await enviarEventosCapi(
    {
      pixelId: conta.pixel_id,
      accessToken: secret.capi_access_token,
      testEventCode: conta.test_event_code ?? null,
    },
    [montado.evento],
  );

  if (resultado.ok) {
    // Grava tambem o ctwa resolvido: o snapshot nulo do INSERT precisa virar
    // o valor enviado, senao o painel conta "sem identificador" o que casou.
    const { error: erroGravar } = await admin
      .from("conversion_event")
      .update({
        status: "enviado",
        sent_at: new Date().toISOString(),
        ctwa_clid: ctwaClid,
        erro: null,
      })
      .eq("id", evento.id);
    if (erroGravar) {
      // Reenviar e seguro (a Meta deduplica); ficar "na fila" com o job
      // concluido nao e. O backoff repete e a proxima execucao regrava.
      return { ok: false, erro: "gravar_status_falhou" };
    }
    return { ok: true };
  }

  if (!resultado.retryable) {
    // Erro nosso (token, pixel, payload): marcar e parar. So codigo em log.
    const { error: erroGravar } = await admin
      .from("conversion_event")
      .update({ status: "falhou", erro: resultado.errorCode })
      .eq("id", evento.id);
    if (erroGravar) {
      return { ok: false, erro: "gravar_status_falhou" };
    }
    log.error("conversao_meta_recusada", {
      clinic_id: job.clinic_id,
      conversion_event_id: evento.id,
      error_code: resultado.errorCode,
    });
    return { ok: false, erro: resultado.errorCode, definitivo: true };
  }

  // Transitorio. Na ULTIMA tentativa do job (attempts ja vem incrementado
  // pelo claim), o evento nao pode ficar 'enfileirado' orfao de job para
  // sempre: vira 'falhou' com o codigo, visivel no painel.
  if (job.attempts >= job.max_attempts) {
    await admin
      .from("conversion_event")
      .update({ status: "falhou", erro: resultado.errorCode })
      .eq("id", evento.id);
  }
  return { ok: false, erro: resultado.errorCode };
}
