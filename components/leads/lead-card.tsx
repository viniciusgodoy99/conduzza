"use client";

import { useDraggable } from "@dnd-kit/core";

import { ContactAvatar } from "@/components/atendimento/contact-avatar";
import { ChipDeOrigem } from "@/components/leads/chip-de-origem";
import { rotuloDoCanal, tempoRelativo } from "@/components/leads/rotulos";
import { StatusChip } from "@/components/shared/status-chip";
import { CONTACT_RECENCY } from "@/lib/design/status";
import { recencyDe } from "@/lib/domain/leads-ui";
import { formatarTelefone } from "@/lib/domain/telefone";
import type { LeadResumo } from "@/lib/queries/leads";
import { cn } from "@/lib/utils";

// Cartao do Kanban no desenho do KanbanCard do design system Conduzza, com o
// conteudo do brief: ate 5 elementos (nome, telefone, origem, tempo desde o
// ultimo contato e o responsavel), cada um condicional (sem valor, o
// elemento some; nunca rotulo orfao). Do kit NAO entram ticket em R$, tempo
// parado nem "urgente": nao ha dado para eles (C25). Arrastavel com 8px de
// ativacao, entao o clique continua abrindo o drawer. O telefone aparece
// formatado, como uma pessoa discaria.
//
// data-cartao-do-lead marca o cartao para o arrasto do quadro para os lados
// (arrastar-para-os-lados.ts) nunca comecar nele. O cursor e sempre do
// cartao: sem edicao, o padrao, e nao a mao do quadro que o envolve.
//
// Arrastando (01/12/2026): a coluna rola por dentro e cortaria o cartao fora
// dela, entao quem anda com o ponteiro e a copia do DragOverlay
// (CartaoArrastado, no kanban-board); o cartao fica no lugar, apagado.

const CASCA_DO_CARTAO =
  "grid w-full gap-2 rounded-xl border border-border bg-card p-[11px] text-left";

function ConteudoDoCartao({
  lead,
  nomeResponsavel,
}: {
  lead: LeadResumo;
  nomeResponsavel: string | null;
}) {
  const recencia = recencyDe(lead.last_contact_at, new Date());
  const origem = rotuloDoCanal(lead.source_channel);
  const telefone = formatarTelefone(lead.phone_e164);
  const temRecencia = recencia !== null && lead.last_contact_at !== null;

  return (
    <>
      <span className="grid min-w-0 gap-0.5">
        <span className="truncate text-[13px] leading-tight font-semibold text-text-strong">
          {lead.name ?? <span className="cz-num">{telefone}</span>}
        </span>
        {lead.name ? (
          <span className="truncate text-xs text-text-secondary cz-num">
            {telefone}
          </span>
        ) : null}
      </span>
      {origem || temRecencia || nomeResponsavel ? (
        <span className="flex flex-wrap items-center gap-1">
          {origem ? <ChipDeOrigem rotulo={origem} /> : null}
          {recencia && lead.last_contact_at ? (
            <StatusChip
              size="sm"
              definition={CONTACT_RECENCY[recencia]}
              label={tempoRelativo(lead.last_contact_at)}
            />
          ) : null}
          {nomeResponsavel ? (
            <span title={nomeResponsavel} className="ml-auto shrink-0">
              <ContactAvatar name={nomeResponsavel} phone="" size={24} />
            </span>
          ) : null}
        </span>
      ) : null}
    </>
  );
}

/** A copia que segue o ponteiro no arrasto (DragOverlay do kanban-board). */
export function CartaoArrastado({
  lead,
  nomeResponsavel,
}: {
  lead: LeadResumo;
  nomeResponsavel: string | null;
}) {
  return (
    <div
      aria-hidden
      className={cn(CASCA_DO_CARTAO, "cursor-grabbing shadow-pop")}
    >
      <ConteudoDoCartao lead={lead} nomeResponsavel={nomeResponsavel} />
    </div>
  );
}

export function LeadCard({
  lead,
  nomeResponsavel,
  podeEditar,
  onAbrir,
}: {
  lead: LeadResumo;
  nomeResponsavel: string | null;
  podeEditar: boolean;
  onAbrir: (lead: LeadResumo) => void;
}) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: lead.id,
    data: { lead },
    disabled: !podeEditar,
  });
  // O dnd-kit marca aria-disabled quando o arrasto esta desligado (papel sem
  // edicao), mas o cartao continua clicavel para abrir o drawer: sem esta
  // limpeza, leitores de tela e testes tratariam o cartao como inerte (mesmo
  // truque de appointment-block).
  const { "aria-disabled": _ariaDisabledDoDnd, ...atributosDeArrasto } =
    attributes;
  void _ariaDisabledDoDnd;

  return (
    <button
      type="button"
      ref={setNodeRef}
      {...listeners}
      {...atributosDeArrasto}
      data-cartao-do-lead=""
      onClick={() => onAbrir(lead)}
      className={cn(
        CASCA_DO_CARTAO,
        "transition-colors duration-(--dur-fast) outline-none hover:border-border-heavy focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus focus-visible:outline-solid",
        podeEditar ? "cursor-grab" : "cursor-default",
        isDragging && "opacity-40",
      )}
      aria-label={`Abrir ${lead.name ?? formatarTelefone(lead.phone_e164)}`}
    >
      <ConteudoDoCartao lead={lead} nomeResponsavel={nomeResponsavel} />
    </button>
  );
}
