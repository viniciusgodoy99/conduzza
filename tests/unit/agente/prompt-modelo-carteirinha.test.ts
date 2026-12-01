import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { dadosQueFaltam, dadosVazios } from "@/lib/agente/atendimento";
import { CATALOGO_VAZIO } from "@/lib/agente/ferramentas/buscar-procedimento";
import {
  FRASES_DO_ATENDIMENTO,
  montarInstrucoes,
  TEXTO_FIXO_DO_AGENTE,
  textoDoAgente,
  VERSAO_DO_PROMPT,
  versaoDoPromptDa,
} from "@/lib/agente/prompt";
import {
  configDaLinha,
  configPadraoDoAgente,
  diferencasDoRascunho,
  ESFORCOS_DO_AGENTE,
  LIMITE_DO_PROMPT,
  MODELOS_ESCOLHIVEIS,
  promptDoAgenteSchema,
  ROTULO_DO_ESFORCO,
  ROTULO_DO_MODELO,
  type ConfigDoAgente,
  type LinhaDaConfigDoAgente,
} from "@/lib/domain/agente/config";
import {
  MODELO_PADRAO_DO_AGENTE,
  MODELOS_DO_AGENTE,
  parametrosFixosDoAgente,
} from "@/lib/integrations/llm/openai";

import { CONV, PROC } from "./agenda-fixtures";
import { catalogoDoCadastro } from "./cadastro-fixtures";

// Decisoes do dono de 01/12/2026: a aba Prompt (o prompt da clinica, o
// modelo e o nivel de raciocinio no lugar da temperatura) e a carteirinha
// nos dados para marcar.

const MIGRATION = "supabase/migrations/20261201100000_prompt_modelo_carteirinha_e_producao.sql";
const TRAVESSAO = /[–—]/;

function config(extra: Partial<ConfigDoAgente> = {}): ConfigDoAgente {
  return { ...configPadraoDoAgente(), nome: "Ana", ...extra };
}

const LINHA: LinhaDaConfigDoAgente = {
  version: 3,
  status: "rascunho",
  agent_name: "Ana",
  tone: "cordial",
  use_emoji: false,
  greeting: null,
  closing: null,
  skills: {},
  operating_mode: "24h",
  fallback_minutes: null,
  operating_hours: null,
  agenda_antecedencia_horas: null,
  agenda_horizonte_dias: null,
};

describe("o prompt da clínica", () => {
  it("sem prompt vale o padrão; com prompt, ele abre as instruções e os blocos continuam depois", () => {
    expect(textoDoAgente({ prompt: null })).toBe(TEXTO_FIXO_DO_AGENTE);
    expect(textoDoAgente({ prompt: "   " })).toBe(TEXTO_FIXO_DO_AGENTE);
    const meu = "Você é a recepcionista da Clínica Sol.";
    const texto = montarInstrucoes({
      config: config({ prompt: ` ${meu} ` }),
      catalogo: CATALOGO_VAZIO,
      agoraTexto: "terça-feira, 01/12/2026, 10:00",
    });
    expect(texto.startsWith(meu)).toBe(true);
    expect(texto).not.toContain(TEXTO_FIXO_DO_AGENTE);
    expect(texto).toContain("<atendimento>");
    expect(texto).toContain("Seu nome: Ana.");
    expect(texto).toContain("Agora na clínica: terça-feira, 01/12/2026, 10:00.");
  });

  it("a versão gravada em cada decisão é a do texto que foi ao modelo", () => {
    expect(versaoDoPromptDa({ prompt: null })).toBe(VERSAO_DO_PROMPT);
    const a = versaoDoPromptDa({ prompt: "Texto A" });
    expect(a).toMatch(/^agente-[0-9a-f]{12}$/);
    expect(a).not.toBe(VERSAO_DO_PROMPT);
    expect(versaoDoPromptDa({ prompt: " Texto A " })).toBe(a);
    expect(versaoDoPromptDa({ prompt: "Texto B" })).not.toBe(a);
  });

  it("o schema da aba: vazio vira o padrão, o teto e as listas fechadas", () => {
    expect(
      promptDoAgenteSchema.parse({ prompt: "  ", modelo: null, esforco: null }),
    ).toEqual({ prompt: null, modelo: null, esforco: null });
    expect(
      promptDoAgenteSchema.parse({
        prompt: " Oi ",
        modelo: "gpt-6-luna",
        esforco: "high",
      }),
    ).toEqual({ prompt: "Oi", modelo: "gpt-6-luna", esforco: "high" });
    expect(
      promptDoAgenteSchema.safeParse({
        prompt: "a".repeat(LIMITE_DO_PROMPT + 1),
        modelo: null,
        esforco: null,
      }).success,
    ).toBe(false);
    expect(
      promptDoAgenteSchema.safeParse({ prompt: null, modelo: "gpt-5", esforco: null })
        .success,
    ).toBe(false);
    expect(
      promptDoAgenteSchema.safeParse({ prompt: null, modelo: null, esforco: "max" })
        .success,
    ).toBe(false);
  });

  it("configDaLinha lê o prompt, o modelo e o raciocínio; valor fora da lista vale o padrão", () => {
    const lida = configDaLinha(
      {
        ...LINHA,
        prompt: " Meu prompt ",
        prompt_padrao_versao: VERSAO_DO_PROMPT,
        modelo: "gpt-6-luna",
        esforco: "medium",
      },
      { base: [] },
    );
    expect(lida).toMatchObject({
      prompt: "Meu prompt",
      promptPadraoVersao: VERSAO_DO_PROMPT,
      modelo: "gpt-6-luna",
      esforco: "medium",
    });
    const estranha = configDaLinha(
      { ...LINHA, modelo: "gpt-5", esforco: "max" },
      { base: [] },
    );
    expect(estranha.modelo).toBeNull();
    expect(estranha.esforco).toBeNull();
  });

  it("o que mudou conta o prompt, o modelo e o raciocínio", () => {
    const publicada = config({ status: "publicada", versao: 2 });
    const rascunho = config({
      versao: 3,
      prompt: "Novo",
      modelo: "gpt-6-luna",
      esforco: "high",
    });
    expect(
      diferencasDoRascunho(rascunho, publicada).map((m) => m.rotulo),
    ).toEqual(
      expect.arrayContaining(["Prompt", "Modelo", "Nível de raciocínio"]),
    );
    expect(diferencasDoRascunho(config({ versao: 3 }), publicada)).toEqual([]);
  });
});

describe("o modelo e o nível de raciocínio", () => {
  it("a lista da tela é a do motor e a do banco, com o padrão primeiro", () => {
    expect([...MODELOS_ESCOLHIVEIS].sort()).toEqual(
      Object.keys(MODELOS_DO_AGENTE).sort(),
    );
    expect(MODELOS_ESCOLHIVEIS[0]).toBe(MODELO_PADRAO_DO_AGENTE);
    const sql = readFileSync(MIGRATION, "utf-8");
    expect(sql).toContain(
      `modelo is null or modelo in (${MODELOS_ESCOLHIVEIS.map((m) => `'${m}'`).join(", ")})`,
    );
    expect(sql).toContain(
      `esforco is null or esforco in (${ESFORCOS_DO_AGENTE.map((e) => `'${e}'`).join(", ")})`,
    );
    for (const texto of [
      ...Object.values(ROTULO_DO_MODELO),
      ...Object.values(ROTULO_DO_ESFORCO),
    ]) {
      expect(texto).not.toMatch(TRAVESSAO);
    }
  });

  it("o raciocínio escolhido vai na chamada; sem escolha, o padrão do modelo; nunca temperatura", () => {
    expect(parametrosFixosDoAgente("gpt-6.1-sol").reasoning.effort).toBe(
      MODELOS_DO_AGENTE["gpt-6.1-sol"].esforco,
    );
    for (const esforco of ESFORCOS_DO_AGENTE) {
      const fixos = parametrosFixosDoAgente("gpt-6-luna", esforco);
      expect(fixos.reasoning.effort).toBe(esforco);
      expect(fixos.model).toBe("gpt-6-luna");
      expect(fixos.store).toBe(false);
      expect("temperature" in fixos).toBe(false);
    }
  });
});

describe("a carteirinha em toda consulta pelo convênio", () => {
  const catalogo = catalogoDoCadastro();
  const exigidos = {
    nomeCompleto: false,
    nascimento: false,
    cpf: false,
    carteirinha: true,
  };

  it("com a caixa marcada falta pelo convênio, mesmo sem requisito; particular nunca", () => {
    // O Exame pela Amil nao tem requisito nem "Carteirinha obrigatoria".
    const pelaAmil = { procedimentoId: PROC.exame, convenioId: CONV.amil };
    expect(
      dadosQueFaltam({
        exigidos: { ...exigidos, carteirinha: false },
        informados: dadosVazios(),
        vinculo: pelaAmil,
        catalogo,
      }),
    ).toEqual([]);
    expect(
      dadosQueFaltam({
        exigidos,
        informados: dadosVazios(),
        vinculo: pelaAmil,
        catalogo,
      }),
    ).toEqual(["carteirinha"]);
    expect(
      dadosQueFaltam({
        exigidos,
        informados: dadosVazios(),
        vinculo: { procedimentoId: PROC.exame, convenioId: null },
        catalogo,
      }),
    ).toEqual([]);
    // Ja no cadastro para esse convenio: nao pede de novo.
    expect(
      dadosQueFaltam({
        exigidos,
        informados: {
          ...dadosVazios(),
          carteirinhaNoCadastro: { convenioId: CONV.amil },
        },
        vinculo: pelaAmil,
        catalogo,
      }),
    ).toEqual([]);
  });

  it("o bloco <atendimento> diz ao modelo que pede a carteirinha pelo convênio", () => {
    const comAgenda = (dadosExigidos: ConfigDoAgente["dadosExigidos"]) =>
      montarInstrucoes({
        config: config({
          habilidades: { ...configPadraoDoAgente().habilidades, agendar: true },
          agenda: { antecedenciaHoras: 2, horizonteDias: 30 },
          dadosExigidos,
        }),
        catalogo: CATALOGO_VAZIO,
        agoraTexto: "agora",
      });
    expect(
      comAgenda({ nomeCompleto: true, nascimento: false, cpf: false, carteirinha: true }),
    ).toContain(
      "Dados que a clínica pede para marcar: nome completo, e o número da carteirinha em toda consulta pelo convênio.",
    );
    expect(
      comAgenda({ nomeCompleto: false, nascimento: false, cpf: false, carteirinha: true }),
    ).toContain(FRASES_DO_ATENDIMENTO.soCarteirinhaExigida);
  });

  it("o banco pede a carteirinha pela coluna, e o rascunho e o restaurar a copiam", () => {
    const sql = readFileSync(MIGRATION, "utf-8");
    expect(sql).toContain("add column exige_carteirinha boolean not null default false");
    expect(sql).toContain("v_exige_carteirinha := coalesce(v_config.exige_carteirinha, false);");
    expect(sql).toContain("exige_carteirinha = v_origem.exige_carteirinha,");
    expect(sql).toContain(", a.prompt, a.prompt_padrao_versao, a.modelo, a.esforco, a.exige_carteirinha");
  });
});
