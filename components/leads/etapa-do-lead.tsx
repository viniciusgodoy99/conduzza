"use client";

import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import { ChevronDown, Workflow } from "lucide-react";
import { useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";

import { mudarEtapaAction } from "@/app/(app)/leads/actions";
import { ModalMotivoPerda } from "@/components/leads/modal-motivo-perda";
import {
  decidirMudancaDeEtapa,
  DialogoMoverParaEtapa,
  nomesDasReguas,
  OpcoesDeEtapa,
  reguasPorEtapa,
  type ConfirmacaoDeEtapa,
} from "@/components/leads/mudar-etapa";
import { PopoverSobDemanda } from "@/components/leads/popover-sob-demanda";
import { nomeOuTelefone } from "@/components/leads/rotulos";
import { DisabledWithHint } from "@/components/shared/permission-hint";
import { StatusChip } from "@/components/shared/status-chip";
import { STATUS_TONE_VARS } from "@/lib/design/status";
import { definicaoDaEtapa, type EtapaDaJornada } from "@/lib/domain/jornada";
import {
  leadsKeys,
  type LeadResumo,
  type ReguaDaEtapa,
} from "@/lib/queries/leads";
import { cn } from "@/lib/utils";

// A etapa de UM lead, na linha da lista e na gaveta (pedido do dono em
// 20/10/2026, com o print da lista: "nao consigo alterar a etapa ... por
// aqui, era pra eu conseguir"). O chip da etapa vira um botao com a seta,
// que abre a lista das etapas da jornada com a atual marcada. Escolher segue
// as regras da barra em massa (mudar-etapa.tsx): Perdido abre o motivo da
// perda, etapa com regua confirma antes, sem regua move direto. Mover e
// otimista como o arrasto do Kanban: a lista muda na hora e, se o servidor
// recusar, volta e avisa.
//
// Sem permissao (profissional e leitura) o chip continua legivel, com a
// seta apagada, desabilitado e com a dica do projeto: nunca escondido.

/**
 * Muda a etapa de um lead na cache da lista e grava. Se o servidor recusar,
 * so ESTE lead volta para onde estava, e so se ninguem mexeu nele enquanto
 * isso (outra mudanca ou o tempo real); o aviso diz o motivo. O arrasto do
 * Kanban e a etapa da linha e da gaveta usam o mesmo. Devolve se gravou.
 */
export async function moverEtapaNaHora(
  queryClient: QueryClient,
  clinicId: string,
  leadId: string,
  destino: string,
): Promise<boolean> {
  const chave = leadsKeys.lista(clinicId);
  const antes = queryClient
    .getQueryData<LeadResumo[]>(chave)
    ?.find((lead) => lead.id === leadId);
  queryClient.setQueryData<LeadResumo[]>(chave, (atual) =>
    atual?.map((lead) =>
      lead.id === leadId
        ? {
            ...lead,
            funnel_stage: destino,
            lost_reason: null,
            lost_reason_note: null,
          }
        : lead,
    ),
  );
  let resultado: { ok: boolean; error?: string };
  try {
    resultado = await mudarEtapaAction({
      contact_ids: [leadId],
      etapa: destino,
    });
  } catch {
    resultado = { ok: false };
  }
  if (resultado.ok) {
    return true;
  }
  if (antes) {
    queryClient.setQueryData<LeadResumo[]>(chave, (atual) =>
      atual?.map((lead) =>
        lead.id === leadId && lead.funnel_stage === destino
          ? {
              ...lead,
              funnel_stage: antes.funnel_stage,
              lost_reason: antes.lost_reason,
              lost_reason_note: antes.lost_reason_note,
            }
          : lead,
      ),
    );
  }
  toast.error(resultado.error ?? "Não foi possível mudar a etapa.");
  return false;
}

/**
 * Os leads que o motivo da perda gravou, ja em Perdido na lista (sem
 * esperar o tempo real). A chave de sistema 'perdido' existe em toda
 * jornada, e e ela que o motivo grava.
 */
export function aplicarPerdaNaCache(
  queryClient: QueryClient,
  clinicId: string,
  ids: readonly string[],
  motivo: string,
  nota: string | null,
): void {
  queryClient.setQueryData<LeadResumo[]>(leadsKeys.lista(clinicId), (atual) =>
    atual?.map((lead) =>
      ids.includes(lead.id)
        ? {
            ...lead,
            funnel_stage: "perdido",
            lost_reason: motivo,
            lost_reason_note: nota,
          }
        : lead,
    ),
  );
}

type ConfirmacaoDoLead = ConfirmacaoDeEtapa & { lead: LeadResumo };

/**
 * O que a linha e a gaveta precisam para mudar a etapa de um lead: escolher
 * (as regras da barra em massa), pedir o motivo da perda (o "Marcar
 * perdido" da gaveta) e os dois dialogos, montados uma vez por quem usa.
 */
export function useMudarEtapaDoLead({
  clinicId,
  reguas,
}: {
  clinicId: string;
  /** Etapas com regua de follow-up ligada; null quando nao deu para ler */
  reguas: ReguaDaEtapa[] | null;
}): {
  escolher: (
    lead: LeadResumo,
    etapa: EtapaDaJornada,
    gatilho?: HTMLElement | null,
  ) => void;
  pedirMotivo: (lead: LeadResumo) => void;
  dialogos: ReactNode;
} {
  const queryClient = useQueryClient();
  const [confirmacao, setConfirmacao] = useState<ConfirmacaoDoLead | null>(
    null,
  );
  const [perdaIds, setPerdaIds] = useState<string[] | null>(null);
  // O chip que abriu o dialogo. Quando o dialogo fecha, a lista do popover
  // ja saiu da tela, e o padrao do Radix devolveria o foco a ela (ao nada).
  const voltarPara = useRef<HTMLElement | null>(null);

  const mover = (lead: LeadResumo, chave: string, nome: string) => {
    void moverEtapaNaHora(queryClient, clinicId, lead.id, chave).then(
      (gravou) => {
        if (gravou) {
          toast.success(`Etapa alterada para ${nome}.`);
        }
      },
    );
  };

  const escolher = (
    lead: LeadResumo,
    etapa: EtapaDaJornada,
    gatilho: HTMLElement | null = null,
  ) => {
    if (etapa.chave === lead.funnel_stage) {
      return;
    }
    const decisao = decidirMudancaDeEtapa(etapa, reguas);
    if (decisao.tipo === "mover") {
      mover(lead, etapa.chave, etapa.nome);
      return;
    }
    voltarPara.current = gatilho;
    if (decisao.tipo === "pedir_motivo") {
      setPerdaIds([lead.id]);
      return;
    }
    setConfirmacao({
      lead,
      chave: etapa.chave,
      nome: etapa.nome,
      regua: decisao.regua,
      reguas: decisao.reguas,
    });
  };

  const pedirMotivo = (lead: LeadResumo) => {
    voltarPara.current = null;
    setPerdaIds([lead.id]);
  };

  const devolverFoco = (evento: Event) => {
    const alvo = voltarPara.current;
    voltarPara.current = null;
    if (alvo?.isConnected) {
      evento.preventDefault();
      alvo.focus();
    }
  };

  const dialogos = (
    <>
      <DialogoMoverParaEtapa
        confirmacao={confirmacao}
        quem={{
          tipo: "lead",
          nome: confirmacao ? nomeOuTelefone(confirmacao.lead) : "",
          autorizado: confirmacao?.lead.consent_ativo ?? false,
        }}
        aoCancelar={() => setConfirmacao(null)}
        aoConfirmar={({ chave, nome }) => {
          if (confirmacao) {
            setConfirmacao(null);
            mover(confirmacao.lead, chave, nome);
          }
        }}
        aoDevolverFoco={devolverFoco}
      />
      <ModalMotivoPerda
        contactIds={perdaIds}
        onFechar={() => setPerdaIds(null)}
        onSucesso={(ids, motivo, nota) =>
          aplicarPerdaNaCache(queryClient, clinicId, ids, motivo, nota)
        }
        aoDevolverFoco={devolverFoco}
      />
    </>
  );

  return { escolher, pedirMotivo, dialogos };
}

/**
 * O chip da etapa como botao, com a lista das etapas. Escolher a etapa
 * atual so fecha a lista.
 */
export function SeletorDeEtapa({
  lead,
  jornada,
  reguas,
  podeEditar,
  dica,
  tamanho = "sm",
  aoEscolher,
}: {
  lead: Pick<LeadResumo, "name" | "phone_e164" | "funnel_stage">;
  jornada: readonly EtapaDaJornada[];
  /** Etapas com regua de follow-up ligada; null quando nao deu para ler */
  reguas: readonly ReguaDaEtapa[] | null;
  podeEditar: boolean;
  dica: string;
  /** sm (20px) na lista; md (24px) na gaveta. O alvo e de 40px nos dois */
  tamanho?: "sm" | "md";
  /** Recebe a etapa escolhida e o botao, para o foco voltar a ele */
  aoEscolher: (etapa: EtapaDaJornada, gatilho: HTMLElement | null) => void;
}) {
  const [aberto, setAberto] = useState(false);
  const gatilho = useRef<HTMLButtonElement>(null);
  const def = jornada.find((etapa) => etapa.chave === lead.funnel_stage);
  // Etapa fora da jornada nao derruba nada: mostra a chave crua, que pelo
  // menos diz a verdade (o banco impede o caso; isto cobre cache velho na
  // troca de jornada), e a lista continua oferecendo as etapas de agora.
  const definicao = def ? definicaoDaEtapa(def) : null;
  const rotuloDaEtapa = definicao?.label ?? lead.funnel_stage;
  const seta = (
    <ChevronDown
      aria-hidden
      className={cn(
        "shrink-0 group-disabled/etapa:opacity-45",
        tamanho === "sm" ? "-mr-0.5 size-3" : "-mr-[3px] size-[13px]",
      )}
    />
  );

  const botao = (
    <button
      ref={gatilho}
      type="button"
      disabled={!podeEditar}
      aria-label={`Mudar etapa de ${nomeOuTelefone(lead)}, agora em ${rotuloDaEtapa}`}
      className="group/etapa hit-40 relative inline-flex max-w-full shrink-0 items-center rounded-full text-left outline-none cz-transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus focus-visible:outline-solid enabled:hover:ring-1 enabled:hover:ring-border-strong disabled:cursor-not-allowed aria-expanded:ring-1 aria-expanded:ring-border-strong"
    >
      {definicao ? (
        <StatusChip size={tamanho} definition={definicao}>
          {seta}
        </StatusChip>
      ) : (
        <span
          className={cn(
            "inline-flex items-center gap-1 text-text-secondary",
            tamanho === "sm" ? "text-[13.5px]" : "text-[13px]",
          )}
        >
          {lead.funnel_stage}
          {seta}
        </span>
      )}
    </button>
  );

  if (!podeEditar) {
    return <DisabledWithHint hint={dica}>{botao}</DisabledWithHint>;
  }

  return (
    <PopoverSobDemanda
      aberto={aberto}
      aoMudar={setAberto}
      gatilho={botao}
      align="start"
      className="w-64 gap-0 p-[5px]"
      // Abre com o foco na etapa atual, nao na primeira da lista.
      onOpenAutoFocus={(evento) => {
        const atual = (
          evento.currentTarget as HTMLElement | null
        )?.querySelector<HTMLElement>('[aria-current="true"]');
        if (atual) {
          evento.preventDefault();
          atual.focus();
        }
      }}
    >
      <OpcoesDeEtapa
        jornada={jornada}
        reguas={reguas}
        etapaAtual={lead.funnel_stage}
        aoEscolher={(etapa) => {
          setAberto(false);
          if (etapa.chave !== lead.funnel_stage) {
            aoEscolher(etapa, gatilho.current);
          }
        }}
      />
    </PopoverSobDemanda>
  );
}

/** Onde a etapa fica em relacao a atual, na faixa do detalhe do lead. */
type FaseNaFaixa = "antes" | "atual" | "depois";

/**
 * A faixa das etapas da jornada no detalhe do lead (pedido do dono em
 * 01/12/2026, no desenho do negocio do Bitrix24; refeita no mesmo dia: "melhore
 * essa parte das colunas"): uma barra de progresso. Cada etapa tem a sua
 * barra; da primeira ate a atual elas pintam na cor da atual (como o Bitrix),
 * as de depois ficam cinza. A atual tem o fundo do chip e o nome em negrito.
 * O nome fica numa linha so; as colunas ficam iguais e a de nome comprido
 * ganha o que o nome pede. A de papel perdido fica separada a direita. Cada etapa e icone, nome e cor (3
 * camadas). Tocar numa etapa segue as MESMAS regras do seletor: quem chama
 * passa o escolher do useMudarEtapaDoLead. Sem permissao, tudo visivel,
 * desabilitado e com a dica. Sem hook: o teste acha o onClick na arvore.
 */
export function FaixaDeEtapas({
  etapaAtual,
  jornada,
  reguas,
  podeEditar,
  dica,
  aoEscolher,
}: {
  /** A chave da etapa do lead */
  etapaAtual: string;
  jornada: readonly EtapaDaJornada[];
  /** Etapas com regua de follow-up ligada; null quando nao deu para ler */
  reguas: readonly ReguaDaEtapa[] | null;
  podeEditar: boolean;
  dica: string;
  /** Recebe a etapa escolhida e o botao, para o foco voltar a ele */
  aoEscolher: (etapa: EtapaDaJornada, gatilho: HTMLElement | null) => void;
}) {
  const reguaPorEtapa = reguasPorEtapa(reguas);
  // Perdido pelo PAPEL: a clinica pode ter renomeado a etapa.
  const caminho = jornada.filter((def) => def.papel !== "perdido");
  const perdidas = jornada.filter((def) => def.papel === "perdido");
  const indiceAtual = caminho.findIndex((def) => def.chave === etapaAtual);
  const atualNoCaminho = indiceAtual === -1 ? null : caminho[indiceAtual];
  // A barra pinta ate a atual na cor dela (o progresso, como no Bitrix).
  const corDoProgresso = atualNoCaminho
    ? STATUS_TONE_VARS[definicaoDaEtapa(atualNoCaminho).tone].marker
    : null;

  const segmento = (
    def: EtapaDaJornada,
    fase: FaseNaFaixa,
    corDaBarra: string | null,
  ) => {
    const definicao = definicaoDaEtapa(def);
    const tone = STATUS_TONE_VARS[definicao.tone];
    const Icone = definicao.icon;
    const daEtapa = reguaPorEtapa.get(def.chave);
    const regua = daEtapa ? nomesDasReguas(daEtapa) : null;
    const atual = fase === "atual";
    const botao = (
      <button
        key={def.chave}
        type="button"
        disabled={!podeEditar}
        aria-current={atual ? "step" : undefined}
        title={
          regua
            ? `${definicao.label}, régua de follow-up ligada: ${regua}`
            : definicao.label
        }
        onClick={(evento) => {
          if (!atual) {
            aoEscolher(def, evento.currentTarget);
          }
        }}
        className={cn(
          "flex min-h-10 w-full min-w-0 flex-col justify-center gap-1.5 rounded-md px-2 pt-1.5 pb-1 text-left text-[13px] leading-tight outline-none cz-transition focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus focus-visible:outline-solid disabled:cursor-not-allowed",
          atual ? "font-bold" : "font-medium",
          fase === "antes" && "text-foreground enabled:hover:bg-surface-4",
          fase === "depois" &&
            "text-text-secondary enabled:hover:bg-surface-4 enabled:hover:text-text-strong",
        )}
        style={
          atual ? { color: tone.text, backgroundColor: tone.bg } : undefined
        }
      >
        <span
          aria-hidden
          className="h-1.5 w-full rounded-full"
          style={{ backgroundColor: corDaBarra ?? "var(--surface-5)" }}
        />
        <span className="flex min-w-0 items-center gap-1.5">
          {Icone ? (
            <Icone
              className="size-[15px] shrink-0"
              style={{ color: tone.text }}
              aria-hidden
            />
          ) : null}
          <span className="whitespace-nowrap">{definicao.label}</span>
          {regua ? (
            <>
              <Workflow className="size-3 shrink-0" aria-hidden />
              <span className="sr-only">, com régua de follow-up</span>
            </>
          ) : null}
        </span>
      </button>
    );
    return podeEditar ? (
      botao
    ) : (
      <DisabledWithHint key={def.chave} hint={dica} className="w-full min-w-0">
        {botao}
      </DisabledWithHint>
    );
  };

  return (
    <div
      role="group"
      aria-label="Etapa do lead"
      className="flex cz-scroll gap-4 overflow-x-auto"
    >
      {/* Colunas iguais, e a de nome comprido ganha o que o nome pede: o
          nome nunca corta enquanto cabe; quando nao cabe, a faixa rola de
          lado (celular ou nome muito comprido). */}
      <div className="grid flex-1 auto-cols-[minmax(max-content,1fr)] grid-flow-col gap-1">
        {caminho.map((def, indice) => {
          const fase: FaseNaFaixa =
            indiceAtual === -1 || indice > indiceAtual
              ? "depois"
              : indice === indiceAtual
                ? "atual"
                : "antes";
          return segmento(
            def,
            fase,
            fase === "depois" ? null : corDoProgresso,
          );
        })}
      </div>
      {perdidas.length > 0 ? (
        <div className="grid shrink-0 auto-cols-max grid-flow-col gap-1">
          {perdidas.map((def) =>
            def.chave === etapaAtual
              ? segmento(
                  def,
                  "atual",
                  STATUS_TONE_VARS[definicaoDaEtapa(def).tone].marker,
                )
              : segmento(def, "depois", null),
          )}
        </div>
      ) : null}
    </div>
  );
}
