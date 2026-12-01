import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import {
  AbaPrompt,
  entradaDoPrompt,
  valoresDoPrompt,
} from "@/components/agente/aba-prompt";
import { TooltipProvider } from "@/components/ui/tooltip";
import { ROTULO_DO_MODELO } from "@/lib/domain/agente/config";

// Aba Prompt (decisao do dono de 01/12/2026): o prompt padrao preenchido,
// o modelo e o nivel de raciocinio; o que e igual ao padrao grava nulo; so
// o administrador e a equipe Conduzza editam.

const PADRAO = "Você é a recepcionista virtual da clínica.";
const VERSAO = "agente-111111111111";
const SEM_ESCOLHA = {
  prompt: null,
  promptPadraoVersao: null,
  modelo: null,
  esforco: null,
};

function aba(
  props: Partial<React.ComponentProps<typeof AbaPrompt>> = {},
): string {
  return renderToStaticMarkup(
    <TooltipProvider>
      <AbaPrompt
        config={SEM_ESCOLHA}
        padrao={PADRAO}
        versaoDoPadrao={VERSAO}
        podeEditar
        dica={null}
        pendente={false}
        salvando={false}
        aoSalvar={vi.fn()}
        {...props}
      />
    </TooltipProvider>,
  );
}

describe("aba Prompt", () => {
  it("sem escolha, o campo vem com o padrão e o modelo e o raciocínio padrão", () => {
    expect(valoresDoPrompt(SEM_ESCOLHA, PADRAO)).toEqual({
      prompt: PADRAO,
      modelo: "gpt-6.1-sol",
      esforco: "low",
    });
    const html = aba();
    expect(html).toContain(PADRAO);
    // O Select do Radix so escreve o rotulo escolhido no navegador.
    expect(html).toContain(">Modelo<");
    expect(html).toContain("Nível de raciocínio");
    expect(ROTULO_DO_MODELO["gpt-6.1-sol"]).toContain("padrão");
    expect(html).toContain("Restaurar o padrão");
    expect(html).not.toMatch(/[–—]/);
  });

  it("o que é igual ao padrão grava nulo (segue o padrão quando ele melhorar)", () => {
    expect(
      entradaDoPrompt(
        { prompt: ` ${PADRAO} `, modelo: "gpt-6.1-sol", esforco: "low" },
        PADRAO,
      ),
    ).toEqual({ prompt: null, modelo: null, esforco: null });
    expect(
      entradaDoPrompt(
        { prompt: "Meu texto", modelo: "gpt-6-luna", esforco: "high" },
        PADRAO,
      ),
    ).toEqual({ prompt: "Meu texto", modelo: "gpt-6-luna", esforco: "high" });
  });

  it("quem não é administrador vê tudo desabilitado, com a dica", () => {
    const html = aba({
      podeEditar: false,
      dica: "Somente o administrador da clínica ou a equipe Conduzza muda o prompt.",
    });
    expect(html).toMatch(/<fieldset disabled=""/);
    expect(html).toMatch(
      /<button[^>]*type="submit"[^>]*disabled=""[^>]*>Salvar prompt/,
    );
  });

  it("avisa quando o padrão mudou depois da edição da clínica", () => {
    expect(
      aba({
        config: { ...SEM_ESCOLHA, prompt: "Meu", promptPadraoVersao: "agente-antiga" },
      }),
    ).toContain("O prompt padrão mudou depois da última edição desta clínica.");
    expect(
      aba({
        config: { ...SEM_ESCOLHA, prompt: "Meu", promptPadraoVersao: VERSAO },
      }),
    ).not.toContain("O prompt padrão mudou");
  });
});
