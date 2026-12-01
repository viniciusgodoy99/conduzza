import { DndContext } from "@dnd-kit/core";
import {
  isValidElement,
  useState,
  type ReactElement,
  type ReactNode,
} from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { KanbanColuna } from "@/components/leads/kanban-coluna";
import type { EtapaDaJornada } from "@/lib/domain/jornada";
import type { LeadResumo } from "@/lib/queries/leads";

// A coluna do Kanban com muitos leads (pedido do dono em 01/12/2026: o Novo
// com 229 cartoes esticava a pagina): desenha 50 cartoes por vez e, no pe,
// "Mostrar mais (faltam N)" desenha mais 50, sem buscar nada. O cabecalho e
// o aria-label continuam com o total. O projeto nao tem jsdom: o clique e o
// onClick achado na arvore, chamado durante o render de uma sonda que roda
// os hooks da coluna como se fossem dela (o React refaz o render na hora).

const NOVO: EtapaDaJornada = {
  id: "e-novo",
  chave: "novo",
  nome: "Novo",
  posicao: 1,
  tom: "info",
  icone: "badge-plus",
  papel: "entrada",
  descricao: null,
  termos_chave: [],
  termos_de_quem: "paciente",
  meta_event_name: null,
  conversao_ativa: false,
  is_sale: false,
  is_first_contact: true,
  value_source: null,
  value_cents: null,
};

function leads(quantos: number): LeadResumo[] {
  return Array.from({ length: quantos }, (_, indice) => ({
    id: `00000000-0000-4000-8000-${String(indice).padStart(12, "0")}`,
    name: `Lead ${indice + 1}`,
    phone_e164: "+5585999990001",
    kind: "lead",
    funnel_stage: "novo",
    lost_reason: null,
    lost_reason_note: null,
    owner_user_id: null,
    tags: [],
    source_channel: null,
    source_campaign: null,
    source_origin: null,
    source_medium: null,
    source_method: null,
    source_ad_id: null,
    source_google_campaign_id: null,
    first_contact_at: "2026-10-05T12:00:00.000Z",
    last_contact_at: null,
    insurance: null,
    consent_ativo: true,
    anuncio_meta: { estado: "lida", anuncio: null },
  }));
}

/** Os elementos da arvore (sem renderizar componentes): para achar o onClick. */
function elementos(no: ReactNode): ReactElement<Record<string, unknown>>[] {
  if (Array.isArray(no)) {
    return no.flatMap(elementos);
  }
  if (!isValidElement<Record<string, unknown>>(no)) {
    return [];
  }
  return [no, ...elementos(no.props.children as ReactNode)];
}

/** A coluna, com "Mostrar mais" tocado `cliques` vezes. */
function Sonda({ lista, cliques }: { lista: LeadResumo[]; cliques: number }) {
  const [feitos, setFeitos] = useState(0);
  const arvore = KanbanColuna({
    etapa: NOVO,
    leads: lista,
    membros: {},
    reguaNome: null,
    podeEditar: true,
    onAbrirLead: () => undefined,
  });
  if (feitos < cliques) {
    const botao = elementos(arvore).find(
      (el) =>
        typeof el.props.onClick === "function" &&
        String(el.props.children).startsWith("Mostrar mais"),
    );
    expect(botao, "o Mostrar mais").toBeDefined();
    setFeitos(feitos + 1);
    (botao?.props.onClick as () => void)();
  }
  return arvore;
}

function coluna(lista: LeadResumo[], cliques = 0): string {
  return renderToStaticMarkup(
    <DndContext>
      <Sonda lista={lista} cliques={cliques} />
    </DndContext>,
  );
}

function cartoes(html: string): number {
  return html.match(/data-cartao-do-lead=""/g)?.length ?? 0;
}

describe("coluna do Kanban com muitos leads", () => {
  it("120 leads: 50 cartões e Mostrar mais (faltam 70), com o total no cabeçalho", () => {
    const html = coluna(leads(120));
    expect(cartoes(html)).toBe(50);
    expect(html).toContain("Mostrar mais (faltam 70)");
    expect(html).toContain('aria-label="Novo, 120 leads"');
    expect(html).toMatch(/cz-num[^"]*">120<\/span>/);
    expect(html).toContain("Lead 50<");
    expect(html).not.toContain("Lead 51<");
  });

  it("tocar em Mostrar mais desenha mais 50, sem mudar o total", () => {
    const html = coluna(leads(120), 1);
    expect(cartoes(html)).toBe(100);
    expect(html).toContain("Mostrar mais (faltam 20)");
    expect(html).toContain('aria-label="Novo, 120 leads"');

    const tudo = coluna(leads(120), 2);
    expect(cartoes(tudo)).toBe(120);
    expect(tudo).not.toContain("Mostrar mais");
  });

  it("até 50 leads: todos os cartões e nenhum Mostrar mais", () => {
    const html = coluna(leads(50));
    expect(cartoes(html)).toBe(50);
    expect(html).not.toContain("Mostrar mais");
  });

  it("a lista rola por dentro da coluna e o botão tem 40px", () => {
    const html = coluna(leads(120));
    expect(html).toMatch(
      /<div class="[^"]*min-h-0 flex-1 [^"]*overflow-y-auto[^"]*">/,
    );
    expect(html).toMatch(/<button[^>]*class="[^"]*h-10 [^"]*w-full[^"]*"/);
    expect(html).not.toMatch(/[–—]/);
  });
});
