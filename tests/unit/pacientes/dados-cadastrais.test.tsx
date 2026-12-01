import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import type { ContatoDaFicha } from "@/lib/queries/pacientes";

// Cadastro da ficha em leitura (pedido do dono em 01/12/2026): rotulo e
// valor na grade de 4 colunas, "Não informado" no que falta, e o "Editar"
// no cabecalho do cartao; sem permissao ele fica visivel, desabilitado e com
// a dica. O formulario so aparece depois do clique (estado do cliente, fora
// do alcance do renderToStaticMarkup).

vi.mock("@/app/(app)/pacientes/actions", () => ({
  atualizarPacienteAction: vi.fn(),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn() }),
}));
// A dica vira atributo, para o teste ler o porque do botao desabilitado.
vi.mock("@/components/shared/permission-hint", () => ({
  DisabledWithHint: ({
    hint,
    children,
  }: {
    hint: string;
    children: ReactNode;
  }) => <span data-dica={hint}>{children}</span>,
}));

const { DadosCadastrais } =
  await import("@/components/pacientes/dados-cadastrais");

const DICA = "Seu perfil não pode editar leads e pacientes";

const CONTATO: ContatoDaFicha = {
  id: "10000000-0000-4000-8000-000000000003",
  clinic_id: "c1111111-1111-4111-8111-111111111111",
  name: "Ana Beatriz Lima",
  phone_e164: "+5585999990003",
  cpf: "12345678909",
  email: null,
  birth_date: "1990-03-15",
  insurance_card: null,
  notes: "Prefere o turno da manhã.",
  kind: "paciente",
  tags: [],
  no_show_count: 0,
  source_channel: null,
  source_origin: null,
  source_medium: null,
  source_campaign: null,
  source_captured_at: null,
  source_method: null,
  source_ad_id: null,
  source_google_campaign_id: null,
  anuncio_meta: { estado: "lida", anuncio: null },
  anuncio_whatsapp: { estado: "lida", detalhes: null },
  first_contact_at: "2026-10-01T12:00:00.000Z",
  last_contact_at: null,
  created_at: "2026-10-01T12:00:00.000Z",
  insurance: null,
};

function render(podeEditar: boolean): string {
  return renderToStaticMarkup(
    <DadosCadastrais
      contato={CONTATO}
      convenios={[]}
      podeEditar={podeEditar}
      dica={DICA}
    />,
  );
}

function texto(markup: string): string {
  return markup
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Valor do rotulo na lista de leitura (dt seguido do dd). */
function valorDe(markup: string, rotulo: string): string {
  const achado = new RegExp(`<dt[^>]*>${rotulo}</dt><dd[^>]*>(.*?)</dd>`).exec(
    markup,
  );
  expect(achado, `rótulo "${rotulo}"`).not.toBeNull();
  return texto(achado?.[1] ?? "");
}

function botaoEditar(markup: string): string {
  const achado =
    /(<span data-dica="[^"]*">)?<button[^>]*>(?:(?!<\/button>).)*Editar<\/button>/.exec(
      markup,
    );
  expect(achado, 'botão "Editar"').not.toBeNull();
  return achado?.[0] ?? "";
}

describe("cadastro da ficha", () => {
  it("abre em leitura: os oito campos na grade, com Não informado no que falta", () => {
    const html = render(true);
    expect(html).toMatch(
      /<dl class="[^"]*@min-\[760px\]\/cadastro:grid-cols-4/,
    );
    expect(valorDe(html, "Nome")).toBe("Ana Beatriz Lima");
    expect(valorDe(html, "Telefone")).toBe("(85) 99999-0003");
    expect(valorDe(html, "E-mail")).toBe("Não informado");
    expect(valorDe(html, "CPF")).toBe("123.456.789-09");
    expect(valorDe(html, "Data de nascimento")).toBe("15/03/1990");
    expect(valorDe(html, "Convênio")).toBe("Particular");
    expect(valorDe(html, "Carteirinha")).toBe("Não informado");
    expect(valorDe(html, "Observações")).toBe("Prefere o turno da manhã.");
    // Nada de formulario antes do Editar.
    expect(html).not.toContain("<form");
    expect(html).not.toContain("<input");
    expect(texto(html)).not.toContain("Salvar");
    expect(texto(html)).not.toMatch(/[–—]/);
  });

  it("com permissão: Editar no cabeçalho do cartão, habilitado e sem dica", () => {
    const html = render(true);
    const cabecalho = /<h2[^>]*>Cadastro<\/h2>(.*?)<\/div>/.exec(html)?.[1];
    expect(cabecalho).toContain("Editar");
    const botao = botaoEditar(html);
    expect(botao).not.toMatch(/\sdisabled=""/);
    expect(botao).not.toContain("data-dica");
  });

  it("sem permissão: Editar visível, desabilitado e com a dica", () => {
    const botao = botaoEditar(render(false));
    expect(botao).toMatch(/<button[^>]*\sdisabled=""/);
    expect(botao).toContain(`data-dica="${DICA}"`);
  });
});
