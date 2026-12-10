import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

// A aba Integracoes (pedido do dono de 10/12/2026), nos tres estados: sem
// sistema, conectada e a tela de casar cadastros. As Server Actions nao
// rodam aqui (so no clique).

vi.mock("@/app/(app)/configuracoes/integracoes-actions", () => ({
  carregarCadastrosDeLaAction: vi.fn(),
  conectarAgendaAction: vi.fn(),
  desconectarAgendaAction: vi.fn(),
  lerIntegracaoAction: vi.fn(),
  salvarVinculosAction: vi.fn(),
  testarAgendaAction: vi.fn(),
}));

const { Cadastros, Conectada, Conectar } = await import(
  "@/components/configuracoes/integracoes-tab"
);
const { TooltipProvider } = await import("@/components/ui/tooltip");

const DICA = "Só o administrador e o gestor mexem nas integrações.";
const LOCAIS = {
  unidade: [{ id: "u1", nome: "Matriz", ativo: true }],
  profissional: [
    { id: "p1", nome: "Dra. Ana", ativo: true },
    { id: "p2", nome: "Dr. Inativo", ativo: false },
  ],
  procedimento: [],
  convenio: [{ id: "c1", nome: "Unimed", ativo: true }],
};

describe("aba Integrações", () => {
  it("sem sistema: os dois sistemas para escolher, e os campos só depois da escolha", () => {
    const html = renderToStaticMarkup(
      <Conectar podeGerenciar dica={DICA} aoConectar={() => undefined} />,
    );
    expect(html).toContain("QuarkClinic");
    expect(html).toContain("Conceive");
    expect(html).toContain('role="radiogroup"');
    expect(html).not.toContain("Testar e conectar");
  });

  it("trocar a credencial do QuarkClinic: as três chaves, todas como senha, e o botão travado até preencher", () => {
    const html = renderToStaticMarkup(
      <Conectar
        podeGerenciar
        dica={DICA}
        sistemaInicial="quarkclinic"
        aoConectar={() => undefined}
        aoCancelar={() => undefined}
      />,
    );
    for (const rotulo of ["Token da organização", "Chave", "Chave secreta"]) {
      expect(html).toContain(rotulo);
    }
    expect(html.match(/type="password"/g)).toHaveLength(3);
    expect(html).toMatch(/<button[^>]*type="submit"[^>]*disabled/);
    expect(html).toContain("Cancelar");
    expect(html).not.toContain('role="radiogroup"');
  });

  it("Conceive pede usuário e senha, e só a senha é campo de senha", () => {
    const html = renderToStaticMarkup(
      <Conectar
        podeGerenciar
        dica={DICA}
        sistemaInicial="conceive"
        aoConectar={() => undefined}
      />,
    );
    expect(html).toContain("Usuário");
    expect(html.match(/type="password"/g)).toHaveLength(1);
  });

  it("conectada: o nome do sistema, a situação em texto e as três ações; com erro, o aviso", () => {
    const base = {
      sistema: "conceive" as const,
      identificacao: null,
      ultimoTesteEm: null,
      ultimoErro: null,
    };
    const certa = renderToStaticMarkup(
      <Conectada
        integracao={{ ...base, situacao: "conectada" }}
        podeGerenciar
        dica={DICA}
        aoMudar={() => undefined}
      />,
    );
    expect(certa).toContain("Conceive");
    expect(certa).toContain("Conectada");
    for (const acao of ["Testar conexão", "Trocar credencial", "Desconectar"]) {
      expect(certa).toContain(acao);
    }
    expect(certa).not.toContain("O último teste falhou");
    const comErro = renderToStaticMarkup(
      <Conectada
        integracao={{ ...base, situacao: "com_erro", ultimoErro: "fora_do_ar" }}
        podeGerenciar
        dica={DICA}
        aoMudar={() => undefined}
      />,
    );
    expect(comErro).toContain("Com erro");
    expect(comErro).toContain("O último teste falhou");
    // O codigo do erro nunca vai cru para a tela.
    expect(comErro).not.toContain("fora_do_ar");
  });

  it("cadastros: cada tipo com a contagem, o gravado à vista antes de buscar, e o inativo sem vínculo de fora", () => {
    const html = renderToStaticMarkup(
      <Cadastros
        sistema="quarkclinic"
        vinculos={[
          {
            tipo: "profissional",
            localId: "p1",
            externoId: "12",
            externoNome: "ANA SOUZA",
          },
        ]}
        locais={LOCAIS}
        podeGerenciar
        dica={DICA}
        aoSalvar={() => undefined}
      />,
    );
    for (const titulo of ["Unidades", "Profissionais", "Procedimentos", "Convênios"]) {
      expect(html).toContain(titulo);
    }
    expect(html).toContain("Buscar no QuarkClinic");
    expect(html).toContain("ANA SOUZA");
    expect(html).toContain("1 de 1");
    expect(html).toContain("0 de 1");
    expect(html).toContain("Nenhum cadastro aqui.");
    expect(html).not.toContain("Dr. Inativo");
    // Salvar e Sugerir so depois de buscar as listas de la.
    expect(html).not.toContain("Sugerir pelo nome");
    expect(html).not.toMatch(/[—–]/);
  });

  it("quem não gerencia vê tudo desabilitado", () => {
    // A dica da acao desabilitada usa o provider do shell.
    const html = renderToStaticMarkup(
      <TooltipProvider>
        <Conectada
          integracao={{
            sistema: "quarkclinic",
            situacao: "conectada",
            identificacao: null,
            ultimoTesteEm: null,
            ultimoErro: null,
          }}
          podeGerenciar={false}
          dica={DICA}
          aoMudar={() => undefined}
        />
      </TooltipProvider>,
    );
    expect(html.match(/<button[^>]*disabled/g)?.length).toBeGreaterThanOrEqual(3);
  });
});
