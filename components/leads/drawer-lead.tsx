"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  CalendarPlus,
  FileUser,
  MessageSquareText,
  UserRoundX,
} from "lucide-react";
import Link from "next/link";

import { abrirDetalheDoContatoAction } from "@/app/(app)/leads/actions";
import { ContactAvatar } from "@/components/atendimento/contact-avatar";
import { BotaoIniciarConversa } from "@/components/atendimento/iniciar-conversa";
import { MarcaPeloCelular } from "@/components/atendimento/pelo-celular";
import { SecaoDeAtividades } from "@/components/atividades/secao-de-atividades";
import { ChipDeOrigem } from "@/components/leads/chip-de-origem";
import { DetalhesDoAnuncio } from "@/components/leads/detalhes-do-anuncio";
import {
  FaixaDeEtapas,
  useMudarEtapaDoLead,
} from "@/components/leads/etapa-do-lead";
import {
  BotaoEtiquetarLead,
  useEtiquetarUmLead,
} from "@/components/leads/etiquetar-um-lead";
import { BotaoMarcarComoPaciente } from "@/components/leads/marcar-como-paciente";
import {
  dataLocal,
  rotuloDoCanal,
  tempoRelativo,
} from "@/components/leads/rotulos";
import { ChipDeEtiqueta } from "@/components/shared/chip-de-etiqueta";
import { ListSkeleton } from "@/components/shared/loading-skeleton";
import { DisabledWithHint } from "@/components/shared/permission-hint";
import { StatusChip } from "@/components/shared/status-chip";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { CONTACT_RECENCY } from "@/lib/design/status";
import {
  LEITURA_SEM_DETALHES,
  type LeituraDosDetalhes,
} from "@/lib/domain/anuncio-do-whatsapp";
import {
  etiquetasDoLead,
  SEM_TONS,
  type LeituraDasEtiquetas,
  type OpcaoDeEtiqueta,
  type TonsDasEtiquetas,
} from "@/lib/domain/etiquetas-do-lead";
import { porChave, type EtapaDaJornada } from "@/lib/domain/jornada";
import {
  campanhaDaMeta,
  campanhaDoContato,
  campanhaForaDaMeta,
  conjuntoDoContato,
  ehLeadDeAnuncio,
  melhorLeitura,
  recencyDe,
  rotuloDoMetodo,
  textoDaOrigem,
  type LeituraDoAnuncio,
  type TextoDeAtribuicao,
} from "@/lib/domain/leads-ui";
import { formatarTelefone } from "@/lib/domain/telefone";
import { atividadesKeys } from "@/lib/queries/atividades";
import {
  leadsKeys,
  type LeadResumo,
  type MensagemDoLead,
  type ReguaDaEtapa,
} from "@/lib/queries/leads";
import { cn } from "@/lib/utils";

// Detalhe do lead: resumo, dados de origem e as ultimas 3 mensagens da
// conversa aberta. Era uma gaveta de 480px (docs/06 secao 5.4); desde
// 01/12/2026 (pedido do dono, no desenho do negocio do Bitrix24) e uma janela
// larga (ate 1200px e 85% da altura, a tela inteira no celular): no
// cabecalho a pessoa e as 4 acoes, logo abaixo a faixa das etapas, e o corpo
// em duas colunas (Dados e Origem a esquerda; Atividades e Conversa a
// direita, a conversa em bolhas: o paciente a esquerda, a clinica a
// direita). O nome continua DrawerLead para quem chama. O detalhe vem da
// abrirDetalheDoContatoAction, nao de uma consulta do navegador: a conversa e
// dado de paciente, entao a leitura precisa deixar rastro de QUEM abriu a
// ficha de QUEM (regra 3.1). O conteudo de mensagem aparece aqui e nunca em
// log.
//
// Acoes do cabecalho, que eram o rodape (achados 99 e 100 da revisao):
// - Abrir ficha: /pacientes/<id>, que funciona tambem para lead (a ficha nao
//   filtra por tipo e grava a trilha de leitura). E o unico caminho para
//   registrar a autorizacao ou corrigir o cadastro de quem nao tem conversa;
// - Abrir conversa: leva a conversa aberta do contato. Sem conversa aberta
//   (depois de o detalhe carregar), vira "Iniciar conversa" (decisao do dono
//   em 20/10/2026): a primeira mensagem pelo sistema, so com a autorizacao
//   registrada e para quem atende e edita leads; sem isso, visivel e
//   desabilitado com a dica. Para o profissional, a RLS so mostra as
//   conversas atribuidas a ele: a dica diz isso tambem, em vez de afirmar que
//   o contato nao tem conversa (achado 7);
// - Agendar: abre a Agenda ja com o agendamento deste contato. Respeita a
//   permissao da Agenda: sem ela, visivel, desabilitado e com dica, porque a
//   Agenda nao abre o modal do link para quem nao agenda (achados 6 e 22).
//
// Tipo (20/10/2026): a linha diz se o contato e lead ou paciente, e o lead
// ganha "Marcar como paciente" ali mesmo (as 4 acoes nao ganham botao). A
// etapa nao muda; quem marca e quem edita leads, como as outras acoes.
//
// Secao Atividades (escopo de 02/10/2026), entre Dados e Conversa: ate 3
// pendentes, "Nova atividade" e "Ver todas". As atividades vem no MESMO
// detalhe da action (com trilha); as 4 acoes nao ganham botao.
//
// Secao Origem (origem real do anuncio, 04/10/2026; docs/02 "dados, origem,
// conversa resumida"): Canal ("Tráfego pago, Meta (Instagram)"), Campanha,
// Conjunto (so lead de anuncio) e Metodo. Campanha e conjunto do lead de
// anuncio vem de meta_anuncio pelo id do anuncio: a leitura do detalhe (mais
// nova) vence a da lista. So leitura: nenhum papel edita a origem aqui (o
// banco a congela depois de gravada).
//
// Detalhes do anuncio (20/10/2026, pedido do dono): o lead de anuncio tem o
// bloco "Detalhes do anúncio" (o mesmo do Atendimento e da ficha), com
// titulo, descricao e link do anuncio (anuncio_do_whatsapp, lido no MESMO
// detalhe da action) e a campanha e o conjunto da Meta, que sairam das
// linhas. A campanha do link ou do Google continua nas linhas.
//
// Etiquetas do lead (20/10/2026): o mesmo ChipDeEtiqueta da lista e do
// cartao, no tom da etiqueta cadastrada com o mesmo nome (sem ela, neutro).
//
// Etapa e etiquetas editaveis aqui (pedido do dono em 20/10/2026, "era pra
// eu conseguir"): a faixa das etapas (era o chip da etapa no cabecalho)
// segue as regras do seletor da linha da lista e da barra em massa
// (etapa-do-lead.tsx); a linha "Etiquetas do lead" ganha o X em cada chip
// (40px de alvo) e o "+" com o painel de etiquetar daquele lead
// (etiquetar-um-lead.tsx). O "Marcar perdido" abre o MESMO motivo da perda.
// Sem permissao, tudo visivel e desabilitado com a dica.

const SEM_OPCOES: readonly OpcaoDeEtiqueta[] = [];

/** O X do chip sem permissao: aparece desabilitado e nunca dispara. */
const NAO_REMOVE = () => undefined;

/** A pele da bolha pelo autor: o lado, o rotulo e a pele dizem quem foi. */
const PELE_DA_BOLHA: Record<MensagemDoLead["author"], string> = {
  paciente: "border-border bg-card text-foreground",
  ia: "border-(--bubble-ai-border) bg-bubble-ai text-bubble-ai-foreground",
  usuario: "border-transparent bg-bubble-out text-bubble-out-foreground",
  sistema: "border-border bg-surface-4 text-foreground",
};

const AUTOR_LABEL: Record<MensagemDoLead["author"], string> = {
  paciente: "Paciente",
  ia: "IA",
  usuario: "Equipe",
  sistema: "Sistema",
};

/**
 * Quem escreveu a mensagem do resumo da conversa. A enviada direto pelo
 * WhatsApp da clinica (pelo_celular) diz "Pelo WhatsApp" com o icone do
 * aparelho, como a bolha do Atendimento: "Equipe" esconderia que ela nao
 * passou pelo sistema, e "Sistema" (a resposta automatica do app) a
 * confundiria com a regua.
 */
export function AutorDaMensagemDoLead({
  mensagem,
}: {
  mensagem: Pick<MensagemDoLead, "author" | "pelo_celular">;
}) {
  if (mensagem.pelo_celular === true) {
    return <MarcaPeloCelular />;
  }
  return <span>{AUTOR_LABEL[mensagem.author]}</span>;
}

function Linha({
  rotulo,
  children,
}: {
  rotulo: string;
  children: React.ReactNode;
}) {
  return (
    <div className="grid grid-cols-[120px_minmax(0,1fr)] items-baseline gap-2 text-[13px]">
      <span className="text-text-secondary">{rotulo}</span>
      <span className="min-w-0 text-foreground">{children}</span>
    </div>
  );
}

/** Campanha ou conjunto: nome em texto normal, o que falta em tom secundario. */
function ValorDeAtribuicao({ valor }: { valor: TextoDeAtribuicao }) {
  return valor.tipo === "nome" ? (
    <span className="break-words">{valor.texto}</span>
  ) : (
    <span className="text-text-secondary">{valor.texto}</span>
  );
}

export function DrawerLead({
  clinicId,
  lead,
  jornada,
  timezone,
  membros,
  podeEditar,
  dica,
  podeAgendar,
  dicaAgendar,
  podeIniciarConversa = false,
  dicaIniciarConversa = "",
  soAtribuidas,
  tonsDeEtiqueta = SEM_TONS,
  reguas = null,
  etiquetasDaClinica = SEM_OPCOES,
  leituraDasEtiquetas = "pronto",
  aoTentarDeNovoAsEtiquetas,
  onFechar,
}: {
  clinicId: string;
  lead: LeadResumo | null;
  jornada: EtapaDaJornada[];
  timezone: string;
  membros: Record<string, string>;
  /** Muda a etapa e as etiquetas; sem permissao, desabilitado com a dica */
  podeEditar: boolean;
  dica: string;
  /** Permissao da Agenda (modulo de destino do "Agendar") */
  podeAgendar: boolean;
  dicaAgendar: string;
  /** Atendimento e leads editaveis: a primeira mensagem pelo sistema */
  podeIniciarConversa?: boolean;
  /** Dica do "Iniciar conversa" desabilitado por papel */
  dicaIniciarConversa?: string;
  /** Profissional: a RLS so mostra as conversas atribuidas a ele */
  soAtribuidas: boolean;
  /** Tom das etiquetas cadastradas, pelo nome; sem catalogo, tudo neutro */
  tonsDeEtiqueta?: TonsDasEtiquetas;
  /**
   * Etapas com regua de follow-up ligada; null quando nao deu para ler (o
   * padrao: mudar de etapa entao sempre confirma antes).
   */
  reguas?: ReguaDaEtapa[] | null;
  /** Cadastradas e em uso nos leads carregados, sem repetir */
  etiquetasDaClinica?: readonly OpcaoDeEtiqueta[];
  /** Leitura das cadastradas: sem ela, o painel avisa e fica com as em uso */
  leituraDasEtiquetas?: LeituraDasEtiquetas;
  aoTentarDeNovoAsEtiquetas?: () => void;
  onFechar: () => void;
}) {
  const queryClient = useQueryClient();
  const etapa = useMudarEtapaDoLead({ clinicId, reguas });
  const etiquetas = useEtiquetarUmLead(clinicId);

  const detalheQuery = useQuery({
    queryKey: leadsKeys.detalhe(lead?.id ?? "nenhum"),
    queryFn: async () => {
      const resultado = await abrirDetalheDoContatoAction(lead?.id ?? "");
      if (!resultado.ok) {
        throw new Error(resultado.error);
      }
      return resultado.detalhe;
    },
    enabled: lead !== null,
    staleTime: 30_000,
  });
  const detalhe = detalheQuery.data ?? null;

  const recencia = lead ? recencyDe(lead.last_contact_at, new Date()) : null;
  const origem = lead ? rotuloDoCanal(lead.source_channel) : null;
  // Leitura do anuncio: a do detalhe (lida agora) vence a da lista; com a
  // lista em erro e o detalhe ainda correndo, e "carregando", nao erro.
  const leituraDaLista: LeituraDoAnuncio | null = lead
    ? detalheQuery.isLoading && lead.anuncio_meta.estado === "erro"
      ? { estado: "carregando" }
      : lead.anuncio_meta
    : null;
  const leituraDoAnuncio = leituraDaLista
    ? melhorLeitura(detalhe?.anuncio_meta, leituraDaLista)
    : null;
  const deAnuncio = lead ? ehLeadDeAnuncio(lead) : false;
  // Lead de anuncio: nas linhas, so a campanha que nao vem da Meta (link ou
  // Google); a da Meta vai para o bloco "Detalhes do anúncio".
  const campanhaNasLinhas =
    lead && leituraDoAnuncio
      ? deAnuncio
        ? campanhaForaDaMeta(lead, detalhe?.campanha_nome)
        : campanhaDoContato(lead, leituraDoAnuncio, detalhe?.campanha_nome)
      : null;
  const campanhaDoBloco =
    lead && leituraDoAnuncio && deAnuncio
      ? campanhaDaMeta(lead, leituraDoAnuncio)
      : null;
  const conjunto =
    lead && leituraDoAnuncio ? conjuntoDoContato(lead, leituraDoAnuncio) : null;
  const textoOrigem = lead ? textoDaOrigem(lead) : null;
  const metodo = lead ? rotuloDoMetodo(lead.source_method) : null;
  // Detalhes do anuncio: vem so no detalhe da action (com trilha).
  const leituraDosDetalhes: LeituraDosDetalhes = detalheQuery.isLoading
    ? { estado: "carregando" }
    : detalheQuery.isError
      ? { estado: "erro" }
      : (detalhe?.anuncio_whatsapp ?? LEITURA_SEM_DETALHES);
  const defs = porChave(jornada);
  const defDoLead = lead ? defs.get(lead.funnel_stage) : undefined;
  const jaPerdido = defDoLead?.papel === "perdido";
  const conversaId = detalhe?.conversation_id ?? null;
  const semConversa = soAtribuidas
    ? "Nenhuma conversa aberta deste contato atribuída a você."
    : "Este contato não tem conversa aberta no WhatsApp.";
  const dicaSemConversa = detalheQuery.isLoading
    ? "Conferindo se este contato tem conversa aberta."
    : detalheQuery.isError
      ? "Não foi possível conferir a conversa deste contato."
      : semConversa;
  // Sem conversa aberta CONFIRMADA (o detalhe voltou), o lugar e do
  // "Iniciar conversa". Carregando ou com erro, continua o "Abrir conversa"
  // desabilitado com a dica de sempre.
  const podeOferecerInicio =
    !conversaId && !detalheQuery.isLoading && !detalheQuery.isError;
  // O profissional nao inicia conversa, e para ele "sem conversa" pode ser
  // "nenhuma atribuida a voce": a dica diz as duas coisas.
  const dicaDoInicio =
    soAtribuidas && !podeIniciarConversa
      ? `${semConversa} ${dicaIniciarConversa}`.trim()
      : dicaIniciarConversa;
  const ehPaciente = lead?.kind === "paciente";
  // Marcou: a lista (e esta gaveta) ja mostram paciente, sem esperar o
  // tempo real; Pacientes recarrega quando abrir.
  const aoMarcarComoPaciente = (contactId: string) => {
    queryClient.setQueryData<LeadResumo[]>(
      leadsKeys.lista(clinicId),
      (atual) =>
        atual
          ? atual.map((l) =>
              l.id === contactId ? { ...l, kind: "paciente" as const } : l,
            )
          : atual,
    );
    void queryClient.invalidateQueries({ queryKey: ["pacientes"] });
  };

  // Acoes que ficam lado a lado: 2x2 no celular, em linha do sm para cima.
  const larguraDaAcao = "w-full sm:w-auto";

  return (
    // Painel que desliza da direita (pedido do dono de 01/12/2026, como o
    // do Bitrix): arredondado do lado de dentro (20px) e 32px abaixo do
    // topo (o dono pediu mais espaco e mais arredondado), cerca de
    // 60% da largura (era 45%; o dono pediu "mais pra esquerda") e nunca
    // menos de 880px, onde as duas colunas cabem (container /lead).
    // Estreito, as colunas empilham e o corpo inteiro rola.
    <Sheet open={lead !== null} onOpenChange={(a) => (!a ? onFechar() : null)}>
      <SheetContent
        side="right"
        aria-describedby={undefined}
        className="@container/lead flex flex-col gap-0 overflow-hidden p-0 data-[side=right]:w-full data-[side=right]:max-sm:rounded-none data-[side=right]:sm:top-8 data-[side=right]:sm:h-auto data-[side=right]:sm:w-[max(60vw,880px)] data-[side=right]:sm:max-w-full data-[side=right]:sm:rounded-tl-[20px] data-[side=right]:sm:rounded-bl-none"
      >
        {lead ? (
          <>
            <div className="flex flex-wrap items-start gap-x-6 gap-y-3 border-b border-border px-5 pt-[18px] pr-14 pb-3.5">
              <div className="flex min-w-0 flex-1 basis-[280px] items-start gap-3">
                <ContactAvatar
                  name={lead.name}
                  phone={lead.phone_e164}
                  size={44}
                />
                <div className="grid min-w-0 gap-1">
                  <SheetTitle className="truncate">
                    {lead.name ?? formatarTelefone(lead.phone_e164)}
                  </SheetTitle>
                  {lead.name ? (
                    <p className="text-[13px] text-text-secondary cz-num">
                      {formatarTelefone(lead.phone_e164)}
                    </p>
                  ) : null}
                  {origem || (recencia && lead.last_contact_at) ? (
                    <div className="mt-1 flex flex-wrap items-center gap-1.5">
                      {origem ? (
                        <ChipDeOrigem rotulo={origem} size="md" />
                      ) : null}
                      {recencia && lead.last_contact_at ? (
                        <StatusChip
                          definition={CONTACT_RECENCY[recencia]}
                          label={tempoRelativo(lead.last_contact_at)}
                        />
                      ) : null}
                    </div>
                  ) : null}
                </div>
              </div>

              <div
                role="group"
                aria-label="Ações do lead"
                className="grid grid-cols-2 gap-2 max-sm:w-full sm:ml-auto sm:flex sm:flex-wrap sm:justify-end"
              >
                <Button variant="outline" className={larguraDaAcao} asChild>
                  <Link href={`/pacientes/${lead.id}`} prefetch={false}>
                    <FileUser className="size-4" />
                    Abrir ficha
                  </Link>
                </Button>
                {conversaId ? (
                  <Button variant="outline" className={larguraDaAcao} asChild>
                    <Link
                      href={`/atendimento?conversa=${conversaId}`}
                      prefetch={false}
                    >
                      <MessageSquareText className="size-4" />
                      Abrir conversa
                    </Link>
                  </Button>
                ) : podeOferecerInicio ? (
                  <BotaoIniciarConversa
                    clinicId={clinicId}
                    contato={{
                      id: lead.id,
                      nome: lead.name,
                      telefone: lead.phone_e164,
                    }}
                    podeIniciar={podeIniciarConversa}
                    dicaSemPermissao={dicaDoInicio}
                    autorizado={lead.consent_ativo}
                    className={larguraDaAcao}
                  />
                ) : (
                  <DisabledWithHint
                    hint={dicaSemConversa}
                    className={larguraDaAcao}
                  >
                    <Button variant="outline" className="w-full" disabled>
                      <MessageSquareText className="size-4" />
                      Abrir conversa
                    </Button>
                  </DisabledWithHint>
                )}
                {podeAgendar ? (
                  <Button variant="outline" className={larguraDaAcao} asChild>
                    <Link href={`/agenda?agendar=${lead.id}`} prefetch={false}>
                      <CalendarPlus className="size-4" />
                      Agendar
                    </Link>
                  </Button>
                ) : (
                  <DisabledWithHint
                    hint={dicaAgendar}
                    className={larguraDaAcao}
                  >
                    <Button variant="outline" className="w-full" disabled>
                      <CalendarPlus className="size-4" />
                      Agendar
                    </Button>
                  </DisabledWithHint>
                )}
                {podeEditar && !jaPerdido ? (
                  <Button
                    variant="destructive"
                    className={larguraDaAcao}
                    onClick={() => etapa.pedirMotivo(lead)}
                  >
                    <UserRoundX className="size-4" />
                    Marcar perdido
                  </Button>
                ) : (
                  <DisabledWithHint
                    hint={jaPerdido ? "Este lead já está em Perdido" : dica}
                    className={larguraDaAcao}
                  >
                    <Button variant="destructive" className="w-full" disabled>
                      <UserRoundX className="size-4" />
                      Marcar perdido
                    </Button>
                  </DisabledWithHint>
                )}
              </div>
            </div>

            {jornada.length > 0 ? (
              <div className="border-b border-border px-5 py-3">
                <FaixaDeEtapas
                  etapaAtual={lead.funnel_stage}
                  jornada={jornada}
                  reguas={reguas}
                  podeEditar={podeEditar}
                  dica={dica}
                  aoEscolher={(destino, gatilho) =>
                    etapa.escolher(lead, destino, gatilho)
                  }
                />
              </div>
            ) : null}

            {/* Painel estreito: as colunas empilham e o corpo inteiro rola;
                com espaco, cada coluna rola sozinha. */}
            <div className="cz-scroll min-h-0 flex-1 overflow-y-auto @min-[880px]/lead:grid @min-[880px]/lead:grid-cols-[340px_minmax(0,1fr)] @min-[880px]/lead:grid-rows-1 @min-[880px]/lead:overflow-hidden">
              <div className="cz-scroll @min-[880px]/lead:min-h-0 @min-[880px]/lead:overflow-y-auto @min-[880px]/lead:border-r @min-[880px]/lead:border-border">
                <section className="grid gap-2.5 border-b border-border px-5 py-4">
                  <h3 className="cz-eyebrow text-text-secondary">Dados</h3>
                  <Linha rotulo="Entrou em">
                    <span className="cz-num">
                      {dataLocal(lead.first_contact_at, timezone)}
                    </span>
                  </Linha>
                  <Linha rotulo="Responsável">
                    {lead.owner_user_id ? (
                      (membros[lead.owner_user_id] ?? (
                        <span className="text-text-secondary">
                          Sem responsável
                        </span>
                      ))
                    ) : (
                      <span className="text-text-secondary">
                        Sem responsável
                      </span>
                    )}
                  </Linha>
                  {/* A autorizacao para receber mensagens saiu da vista da
                      clinica (pedido do dono de 01/12/2026); o envio continua
                      conferindo no servidor. */}
                  <Linha rotulo="Tipo">
                    <span className="flex flex-wrap items-center gap-x-3 gap-y-2">
                      <span>{ehPaciente ? "Paciente" : "Lead"}</span>
                      {ehPaciente ? null : (
                        <BotaoMarcarComoPaciente
                          contactId={lead.id}
                          nome={lead.name ?? formatarTelefone(lead.phone_e164)}
                          podeEditar={podeEditar}
                          dica={dica}
                          size="sm"
                          aoMarcar={() => aoMarcarComoPaciente(lead.id)}
                        />
                      )}
                    </span>
                  </Linha>
                  <Linha rotulo="Etiquetas do lead">
                    <span className="flex flex-wrap items-center gap-1.5">
                      {etiquetasDoLead(lead.tags, tonsDeEtiqueta).map(
                        (etiqueta) =>
                          podeEditar ? (
                            <ChipDeEtiqueta
                              key={etiqueta.nome}
                              nome={etiqueta.nome}
                              tom={etiqueta.tom}
                              aoRemover={() =>
                                etiquetas.remover(lead, etiqueta.nome)
                              }
                            />
                          ) : (
                            <DisabledWithHint key={etiqueta.nome} hint={dica}>
                              <ChipDeEtiqueta
                                nome={etiqueta.nome}
                                tom={etiqueta.tom}
                                aoRemover={NAO_REMOVE}
                                removerDesabilitado
                              />
                            </DisabledWithHint>
                          ),
                      )}
                      {lead.tags.length === 0 ? (
                        <span className="text-text-secondary">Nenhuma</span>
                      ) : null}
                      <BotaoEtiquetarLead
                        lead={lead}
                        podeEditar={podeEditar}
                        dica={dica}
                        opcoes={etiquetasDaClinica}
                        leitura={leituraDasEtiquetas}
                        aoTentarDeNovo={aoTentarDeNovoAsEtiquetas}
                        aoAdicionar={(nome) => etiquetas.adicionar(lead, nome)}
                        aoRemover={(nome) => etiquetas.remover(lead, nome)}
                        tamanho="icon-sm"
                      />
                    </span>
                  </Linha>
                </section>

                <section className="grid gap-2.5 px-5 py-4">
                  <h3 className="cz-eyebrow text-text-secondary">Origem</h3>
                  <Linha rotulo="Canal">
                    {textoOrigem ?? (
                      <span className="text-text-secondary">Não informado</span>
                    )}
                  </Linha>
                  {campanhaNasLinhas ? (
                    <Linha rotulo="Campanha">
                      <ValorDeAtribuicao valor={campanhaNasLinhas} />
                    </Linha>
                  ) : null}
                  {metodo ? <Linha rotulo="Método">{metodo}</Linha> : null}
                  {deAnuncio ? (
                    <DetalhesDoAnuncio
                      key={lead.id}
                      leitura={leituraDosDetalhes}
                      campanha={campanhaDoBloco}
                      conjunto={conjunto}
                      tela="gaveta"
                    />
                  ) : null}
                  {/* Com o detalhe inteiro em erro, o Tentar de novo da Conversa
                    ja refaz a mesma leitura. */}
                  {(campanhaDoBloco?.tipo === "erro" ||
                    (deAnuncio && leituraDosDetalhes.estado === "erro")) &&
                  !detalheQuery.isError ? (
                    <div>
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={detalheQuery.isFetching}
                        onClick={() => void detalheQuery.refetch()}
                      >
                        Tentar de novo
                      </Button>
                    </div>
                  ) : null}
                </section>
              </div>

              <div className="cz-scroll border-t border-border @min-[880px]/lead:min-h-0 @min-[880px]/lead:overflow-y-auto @min-[880px]/lead:border-t-0">
                <section className="grid gap-2.5 border-b border-border px-5 py-4">
                  <h3 className="cz-eyebrow text-text-secondary">Atividades</h3>
                  <SecaoDeAtividades
                    contato={{
                      id: lead.id,
                      nome: lead.name,
                      telefone: lead.phone_e164,
                    }}
                    clinicId={clinicId}
                    timezone={timezone}
                    estado={
                      detalheQuery.isLoading
                        ? "carregando"
                        : detalheQuery.isError || !detalhe?.atividades
                          ? "erro"
                          : "pronto"
                    }
                    atividades={detalhe?.atividades ?? null}
                    aoTentarDeNovo={() => void detalheQuery.refetch()}
                    aoMudar={() => {
                      void queryClient.invalidateQueries({
                        queryKey: leadsKeys.detalhe(lead.id),
                      });
                      void queryClient.invalidateQueries({
                        queryKey: atividadesKeys.todas,
                      });
                    }}
                    nomes={membros}
                    podeEditar={podeEditar}
                    dica={dica}
                  />
                </section>

                <section className="grid gap-3 px-5 py-4">
                  <h3 className="cz-eyebrow text-text-secondary">Conversa</h3>
                  {detalheQuery.isLoading ? (
                    <ListSkeleton rows={3} />
                  ) : detalheQuery.isError ? (
                    <div className="grid justify-items-start gap-2">
                      <p className="text-[13px] text-text-secondary">
                        Não foi possível carregar a conversa.
                      </p>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => void detalheQuery.refetch()}
                      >
                        Tentar de novo
                      </Button>
                    </div>
                  ) : !conversaId || !detalhe ? (
                    <p className="text-[13px] text-text-secondary">
                      {semConversa}
                    </p>
                  ) : detalhe.mensagens.length === 0 ? (
                    <p className="text-[13px] text-text-secondary">
                      A conversa aberta ainda não tem mensagens com o contato.
                    </p>
                  ) : (
                    <ol className="grid gap-3">
                      {detalhe.mensagens.map((mensagem) => {
                        const doPaciente = mensagem.author === "paciente";
                        return (
                          <li
                            key={mensagem.id}
                            className={cn(
                              "grid max-w-[85%] gap-1",
                              doPaciente
                                ? "justify-items-start justify-self-start"
                                : "justify-items-end justify-self-end",
                            )}
                          >
                            <span className="flex flex-wrap items-center gap-1 text-[11px] font-semibold text-text-secondary">
                              <AutorDaMensagemDoLead mensagem={mensagem} />
                              <span>·</span>
                              <span className="font-medium cz-num">
                                {new Date(mensagem.created_at).toLocaleString(
                                  "pt-BR",
                                  {
                                    timeZone: timezone,
                                    day: "2-digit",
                                    month: "2-digit",
                                    hour: "2-digit",
                                    minute: "2-digit",
                                  },
                                )}
                              </span>
                            </span>
                            <p
                              className={cn(
                                "rounded-bubble border px-3 py-2 text-[13.5px] leading-[1.5] break-words",
                                PELE_DA_BOLHA[mensagem.author],
                              )}
                            >
                              {mensagem.body ?? `(${mensagem.content_type})`}
                            </p>
                          </li>
                        );
                      })}
                    </ol>
                  )}
                </section>
              </div>
            </div>
          </>
        ) : null}

        {/* O motivo da perda (Perdido na faixa e "Marcar perdido") e a
            confirmacao da etapa com regua, dentro da janela. */}
        {etapa.dialogos}
      </SheetContent>
    </Sheet>
  );
}
