import { expect, test, type Page } from "@playwright/test";

import { adminClient } from "../rls/stack";
import { dados } from "./dados";
import { login } from "./helpers";

// Aceites da Fase 4 sobre a Tela 9 (Pacientes e ficha): a etiqueta de risco de
// falta nasce sozinha das consultas, a ficha mostra os indicadores e a linha do
// tempo, o cadastro persiste, quem pediu para nao receber mensagens so volta com
// evidencia, a lista de espera aparece desabilitada com dica, o papel leitura ve
// tudo sem editar nada e o filtro de pacote separa quem tem saldo. Desde o
// pacote com varios procedimentos (29/09/2026), a ficha mostra um cartao por
// venda com uma barra por procedimento; a venda, o Compareceu por item e o
// travamento do pacote vendido estao em pacote-varios-procedimentos.spec.ts.

const NOME_COM_FALTAS = "Fátima Faltas";
const NOME_COM_PACOTE = "Paulo Pacote";

/** Bloco da ficha pelo titulo: section com o h2 do BlocoFicha. */
function bloco(page: Page, titulo: string) {
  return page.locator("section").filter({
    has: page.getByRole("heading", { name: titulo, exact: true }),
  });
}

/** Cartao de indicador pelo rotulo: o rotulo e o valor moram no mesmo pai. */
function cartao(page: Page, rotulo: string) {
  return page.getByText(rotulo, { exact: true }).locator("..");
}

function linhaDaLista(page: Page, nome: string) {
  return page.getByRole("row").filter({ hasText: nome });
}

test("paciente com 2 faltas recebe a etiqueta sozinho", async ({ page }) => {
  // O fixture semeia duas consultas "faltou" e nenhuma etiqueta em
  // contact.tags: a de "Risco de falta" e DERIVADA na leitura, ninguem marcou.
  const d = dados();
  await login(page, d.emails.gestor);
  await page.goto("/pacientes");

  const linha = linhaDaLista(page, NOME_COM_FALTAS);
  await expect(linha).toBeVisible();
  await expect(linha.getByText("Risco de falta")).toBeVisible();

  await page.goto(`/pacientes/${d.pacientes.comFaltasId}`);
  await expect(
    page.getByRole("heading", { name: NOME_COM_FALTAS, level: 1 }),
  ).toBeVisible();
  await expect(page.getByText("Risco de falta")).toBeVisible();
  await expect(cartao(page, "Faltas")).toContainText("2");
});

test("a ficha abre pelo teclado: o nome do paciente é um link", async ({
  page,
}) => {
  // Sem isto a ficha so abriria com o mouse (clique na linha da tabela), e
  // quem navega por teclado ou usa leitor de tela nao chegaria nela.
  const d = dados();
  await login(page, d.emails.gestor);
  await page.goto("/pacientes");

  const link = page.getByRole("link", {
    name: `Abrir a ficha de ${NOME_COM_FALTAS}`,
  });
  await expect(link).toHaveAttribute(
    "href",
    `/pacientes/${d.pacientes.comFaltasId}`,
  );

  await link.focus();
  await expect(link).toBeFocused();
  await page.keyboard.press("Enter");

  await expect(page).toHaveURL(
    new RegExp(`/pacientes/${d.pacientes.comFaltasId}`),
  );
  await expect(
    page.getByRole("heading", { name: NOME_COM_FALTAS, level: 1 }),
  ).toBeVisible();
});

test("a ficha mostra os três indicadores e a linha do tempo das consultas", async ({
  page,
}) => {
  const d = dados();
  await login(page, d.emails.gestor);
  await page.goto(`/pacientes/${d.pacientes.comFaltasId}`);

  // 1 compareceu e 2 faltou: cancelada nao entra na conta, e a taxa existe.
  await expect(cartao(page, "Total de consultas")).toContainText("3");
  await expect(cartao(page, "Faltas")).toContainText("2");
  await expect(cartao(page, "Taxa de comparecimento")).toContainText("33%");

  // A linha do tempo mostra TUDO, inclusive o que ainda vai acontecer: além
  // das 3 realizadas, esta paciente é a pendente de amanhã da Tela 2. O cartão
  // acima conta só as realizadas, por isso os dois números diferem de
  // propósito.
  const consultas = bloco(page, "Consultas").getByRole("listitem");
  await expect(consultas).toHaveCount(4);
  // Da mais recente para a mais antiga: a primeira é a de amanhã, a única que
  // ainda não aconteceu. Provado pelo que ela NÃO é, para não depender do
  // rótulo exato do status.
  await expect(consultas.first()).not.toContainText("Compareceu");
  await expect(consultas.first()).not.toContainText("Faltou");

  // A linha é buscada pelo estado, não pela posição: consulta nova no seed não
  // pode quebrar a asserção do que a ficha mostra de uma consulta realizada.
  const compareceu = consultas.filter({ hasText: "Compareceu" });
  await expect(compareceu).toHaveCount(1);
  await expect(compareceu).toContainText(/\d{2}\/\d{2}\/\d{4}/);
  await expect(compareceu).toContainText("Consulta endocrinologia");
  await expect(compareceu).toContainText("Dr. João Pereira");
  // Valor do vinculo ATUAL, nunca preco inventado.
  await expect(compareceu).toContainText(/R\$\s?400,00/u);
  await expect(consultas.filter({ hasText: "Faltou" })).toHaveCount(2);
});

test("editar o cadastro persiste depois de recarregar", async ({ page }) => {
  test.skip(
    test.info().project.name !== "desktop-1600",
    "fluxo mutavel de escrita roda uma vez, no desktop",
  );

  const d = dados();
  // Reset idempotente: o retry do Playwright encontraria a observacao trocada.
  const admin = adminClient();
  await admin
    .from("contact")
    .update({ notes: "Prefere o turno da manhã." })
    .eq("id", d.pacientes.comPacoteId)
    .throwOnError();

  await login(page, d.emails.recepcao);
  await page.goto(`/pacientes/${d.pacientes.comPacoteId}`);

  // Desde 01/12/2026 o cartao abre em leitura e o formulario so existe
  // depois do "Editar", no cabecalho do cartao.
  const cadastro = bloco(page, "Cadastro");
  await expect(cadastro).toContainText("Prefere o turno da manhã.");

  // Clicar e CONFERIR, repetindo até pegar: um clique que chegue antes de a
  // página hidratar não abre o formulário.
  const observacoes = cadastro.getByLabel("Observações");
  await expect(async () => {
    const editar = cadastro.getByRole("button", {
      name: "Editar",
      exact: true,
    });
    if (await editar.isVisible()) {
      await editar.click();
    }
    await expect(observacoes).toHaveValue("Prefere o turno da manhã.", {
      timeout: 2_000,
    });
  }).toPass({ timeout: 15_000 });

  const TEXTO_NOVO = "Prefere o fim da tarde, depois das 17h.";
  await observacoes.fill(TEXTO_NOVO);
  await expect(observacoes).toHaveValue(TEXTO_NOVO);
  await cadastro.getByRole("button", { name: "Salvar", exact: true }).click();
  // Prazo folgado so aqui: esta e a primeira chamada da Server Action na
  // suite, e o servidor de desenvolvimento compila a rota na hora.
  await expect(page.getByText("Cadastro atualizado")).toBeVisible({
    timeout: 20_000,
  });
  // Salvo, o cartao volta para a leitura ja com o texto novo.
  await expect(
    cadastro.getByRole("button", { name: "Editar", exact: true }),
  ).toBeVisible({ timeout: 20_000 });
  await expect(cadastro).toContainText(TEXTO_NOVO);

  await page.reload();
  await expect(bloco(page, "Cadastro")).toContainText(TEXTO_NOVO, {
    timeout: 20_000,
  });
});

test("paciente descadastrado mostra o pedido, e a nova autorização exige evidência", async ({
  page,
}) => {
  const d = dados();
  await login(page, d.emails.gestor);
  await page.goto(`/pacientes/${d.pacientes.descadastradoId}`);

  const autorizacao = bloco(page, "Autorização para receber mensagens");
  await expect(autorizacao).toContainText("Pediu para não receber mensagens");
  await expect(autorizacao).toContainText("Descadastrada em");

  await autorizacao
    .getByRole("button", { name: "Registrar nova autorização" })
    .click();
  const dialogo = page.getByRole("dialog");
  const confirmar = dialogo.getByRole("button", {
    name: "Registrar",
    exact: true,
  });
  await expect(confirmar).toBeDisabled();

  await dialogo
    .getByLabel("Evidência (obrigatória)")
    .fill("Pediu no balcão, na frente da recepção");
  await expect(confirmar).toBeEnabled();

  // Sai sem confirmar: a ficha segue descadastrada para as proximas execucoes.
  await dialogo.getByRole("button", { name: "Cancelar" }).click();
  await expect(dialogo).toBeHidden();
});

test("a lista de espera abre a Lista de espera com o paciente já escolhido", async ({
  page,
}) => {
  // A lista de espera existe desde 15/09: a acao da ficha e um link para a
  // Tela 10 com o paciente pre-selecionado.
  const d = dados();
  await login(page, d.emails.gestor);
  await page.goto(`/pacientes/${d.pacientes.comFaltasId}`);

  const espera = page.getByRole("link", {
    name: "Adicionar à lista de espera",
  });
  await expect(espera).toBeVisible();
  await expect(espera).toHaveAttribute(
    "href",
    `/espera?adicionar=${d.pacientes.comFaltasId}`,
  );
  // Desde 01/12/2026 os atalhos moram no cabecalho, ao lado do nome: o
  // cartao "Ações" saiu.
  await expect(bloco(page, "Ações")).toHaveCount(0);
});

test("papel leitura abre a ficha inteira com as ações desabilitadas e com dica", async ({
  page,
}) => {
  const d = dados();
  await login(page, d.emails.leitura);
  await page.goto(`/pacientes/${d.pacientes.comFaltasId}`);

  // Ve tudo: identidade, etiqueta, indicadores e historico.
  await expect(
    page.getByRole("heading", { name: NOME_COM_FALTAS, level: 1 }),
  ).toBeVisible();
  await expect(page.getByText("Risco de falta")).toBeVisible();
  await expect(cartao(page, "Total de consultas")).toContainText("3");
  // 3 realizadas no cartão, 4 na linha do tempo: a de amanhã aparece na lista
  // e não entra na conta de realizadas.
  await expect(bloco(page, "Consultas").getByRole("listitem")).toHaveCount(4);

  const vender = page.getByRole("button", { name: "Vender pacote" });
  await expect(vender).toBeVisible();
  await expect(vender).toBeDisabled();

  const editar = bloco(page, "Cadastro").getByRole("button", {
    name: "Editar",
    exact: true,
  });
  await expect(editar).toBeVisible();
  await expect(editar).toBeDisabled();

  await editar.locator("..").focus();
  await expect(
    page.getByText("Seu perfil não pode editar leads e pacientes"),
  ).toBeVisible();

  // A dica da lista de espera fala da lista de espera, nao de confirmacoes
  // (achado 10 da leva 2).
  const espera = page.getByRole("button", {
    name: "Adicionar à lista de espera",
  });
  await expect(espera).toBeDisabled();
  await espera.locator("..").focus();
  await expect(
    page.getByText("Seu perfil não pode alterar a lista de espera"),
  ).toBeVisible();
});

test("Abrir conversa leva à conversa resolvida quando não há outra", async ({
  page,
}) => {
  // Achados 1 e 8 da leva 2 (achado 70): o Atendimento abre conversa
  // resolvida pelo link, entao a ficha aponta para ela; o botao so fica
  // desabilitado sem conversa nenhuma. A conversa e criada aqui e apagada no
  // fim, para nao mexer nas contagens do Atendimento nos outros specs.
  const d = dados();
  const admin = adminClient();
  const { data: contato } = await admin
    .from("contact")
    .select("clinic_id")
    .eq("id", d.pacientes.comPacoteId)
    .single()
    .throwOnError();
  // Sem conversa aberta antes: a resolvida e a unica que o link pode achar.
  const { data: abertas } = await admin
    .from("conversation")
    .select("id")
    .eq("contact_id", d.pacientes.comPacoteId)
    .neq("status", "resolvida")
    .throwOnError();
  test.skip(
    (abertas ?? []).length > 0,
    "o paciente do fixture já tem conversa aberta",
  );
  const { data: resolvida } = await admin
    .from("conversation")
    .insert({
      clinic_id: (contato as { clinic_id: string }).clinic_id,
      contact_id: d.pacientes.comPacoteId,
      status: "resolvida",
      awaiting_reply: false,
      last_message_at: new Date().toISOString(),
    })
    .select("id")
    .single()
    .throwOnError();
  const conversaId = (resolvida as { id: string }).id;

  try {
    await login(page, d.emails.gestor);
    await page.goto(`/pacientes/${d.pacientes.comPacoteId}`);
    await expect(
      page.getByRole("link", { name: "Abrir conversa" }),
    ).toHaveAttribute("href", `/atendimento?conversa=${conversaId}`);
  } finally {
    await admin.from("conversation").delete().eq("id", conversaId);
  }
});

test("campo vazio da lista é texto, nunca hífen", async ({ page }) => {
  // Receita 4.7 do docs/06: "Nenhuma ainda", "Ainda não medido", "Nenhum".
  const d = dados();
  await login(page, d.emails.gestor);
  await page.goto("/pacientes");
  await expect(linhaDaLista(page, NOME_COM_FALTAS)).toBeVisible();
  await expect(page.getByRole("cell", { name: "-", exact: true })).toHaveCount(
    0,
  );
});

test("a ficha mostra um cartão por venda, com uma barra por procedimento", async ({
  page,
}) => {
  // Fixture no modelo de itens: pacote "Dermatologia 10 sessões" com um item
  // (Consulta dermatologia, 10 sessões) e a venda com 3 usadas, validade de
  // 180 dias. So LE: nada muda no banco.
  const d = dados();
  await login(page, d.emails.gestor);
  await page.goto(`/pacientes/${d.pacientes.comPacoteId}`);

  const saldo = bloco(page, "Saldo de pacote");
  await expect(
    saldo.getByRole("heading", { name: "Dermatologia 10 sessões" }),
  ).toBeVisible();
  await expect(saldo).toContainText("7 sessões restantes");
  await expect(saldo).toContainText("Vale até");
  const itens = saldo.getByRole("list", {
    name: "Procedimentos de Dermatologia 10 sessões",
  });
  await expect(itens.getByRole("listitem")).toHaveCount(1);
  await expect(
    itens.getByRole("img", {
      name: "Consulta dermatologia: 3 de 10 sessões usadas",
    }),
  ).toBeVisible();
  await expect(itens).toContainText("3 de 10 usadas");

  // O ajuste mostra um campo por procedimento, com o valor gravado, e a
  // validade da venda inteira. Sai sem salvar.
  await saldo.getByRole("button", { name: "Ajustar saldo" }).click();
  const ajuste = page.getByRole("dialog", { name: "Ajustar saldo" });
  await expect(
    ajuste.getByLabel("Sessões usadas de Consulta dermatologia"),
  ).toHaveValue("3");
  await expect(ajuste.getByLabel("Validade do pacote")).not.toHaveValue("");
  // Nada mudou: o Salvar fica desabilitado mesmo com motivo.
  await ajuste
    .getByLabel("Motivo (obrigatório)")
    .fill("Conferência do saldo no e2e");
  await expect(
    ajuste.getByRole("button", { name: "Salvar ajuste" }),
  ).toBeDisabled();
  await ajuste.getByRole("button", { name: "Cancelar" }).click();
  await expect(ajuste).toBeHidden();
});

test("papel leitura vê o saldo do pacote, com Ajustar e Cancelar desabilitados", async ({
  page,
}) => {
  const d = dados();
  await login(page, d.emails.leitura);
  await page.goto(`/pacientes/${d.pacientes.comPacoteId}`);

  const saldo = bloco(page, "Saldo de pacote");
  await expect(
    saldo.getByRole("img", {
      name: "Consulta dermatologia: 3 de 10 sessões usadas",
    }),
  ).toBeVisible();
  await expect(
    saldo.getByRole("button", { name: "Ajustar saldo" }),
  ).toBeDisabled();
  await expect(
    saldo.getByRole("button", { name: "Cancelar venda" }),
  ).toBeDisabled();
});

test("o filtro Com pacote deixa na lista quem tem saldo", async ({ page }) => {
  const d = dados();
  await login(page, d.emails.gestor);
  await page.goto("/pacientes");

  await expect(linhaDaLista(page, NOME_COM_PACOTE)).toBeVisible();
  await expect(linhaDaLista(page, NOME_COM_FALTAS)).toBeVisible();

  await page.getByRole("button", { name: "Com pacote" }).click();
  await expect(page).toHaveURL(/pacote=1/);
  await expect(linhaDaLista(page, NOME_COM_PACOTE)).toBeVisible();
  await expect(linhaDaLista(page, NOME_COM_FALTAS)).toHaveCount(0);
});
