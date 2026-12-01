"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { RotateCcw } from "lucide-react";
import { useForm } from "react-hook-form";
import { z } from "zod";

import { Ajuda } from "@/components/agente/ajuda";
import {
  useAvisarNaoSalvo,
  type AvisarNaoSalvo,
} from "@/components/agente/nao-salvo";
import type { RetornoDaAcao } from "@/components/agente/tipos";
import { Aviso } from "@/components/shared/aviso";
import { DisabledWithHint } from "@/components/shared/permission-hint";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import {
  ESFORCOS_DO_AGENTE,
  LIMITE_DO_PROMPT,
  MODELOS_ESCOLHIVEIS,
  ROTULO_DO_ESFORCO,
  ROTULO_DO_MODELO,
  type ConfigDoAgente,
  type PromptDoAgente,
} from "@/lib/domain/agente/config";

// Aba "Prompt" da Tela 6 (decisao do dono de 01/12/2026): o texto que abre
// as instrucoes do agente, o modelo e o nivel de raciocinio (no lugar da
// temperatura, que a OpenAI recusa com raciocinio). O padrao e o texto de
// hoje (TEXTO_FIXO_DO_AGENTE), que chega pronto do servidor (o modulo do
// prompt nao entra no navegador). Prompt igual ao padrao, modelo e
// raciocinio iguais aos padroes gravam nulo: a clinica continua seguindo o
// padrao quando ele melhorar. Grava no RASCUNHO e vale ao publicar. So o
// administrador da clinica e a equipe Conduzza mudam (a RPC confere); os
// outros veem tudo desabilitado, com a dica. As travas do CFM ficam no
// filtro de saida, que nao depende deste texto.

const valoresSchema = z.object({
  prompt: z.string().max(LIMITE_DO_PROMPT, {
    error: `O prompt vai até ${LIMITE_DO_PROMPT.toLocaleString("pt-BR")} caracteres.`,
  }),
  modelo: z.enum(MODELOS_ESCOLHIVEIS),
  esforco: z.enum(ESFORCOS_DO_AGENTE),
});

type ValoresDoPrompt = z.infer<typeof valoresSchema>;

const MODELO_PADRAO = MODELOS_ESCOLHIVEIS[0];
const ESFORCO_PADRAO = ESFORCOS_DO_AGENTE[0];

export function valoresDoPrompt(
  config: Pick<ConfigDoAgente, "prompt" | "modelo" | "esforco">,
  padrao: string,
): ValoresDoPrompt {
  return {
    prompt: config.prompt ?? padrao,
    modelo: config.modelo ?? MODELO_PADRAO,
    esforco: config.esforco ?? ESFORCO_PADRAO,
  };
}

/** O que vai para a acao: o que e igual ao padrao vira nulo (segue o padrao). */
export function entradaDoPrompt(
  valores: ValoresDoPrompt,
  padrao: string,
): PromptDoAgente {
  const texto = valores.prompt.trim();
  return {
    prompt: texto === "" || texto === padrao.trim() ? null : texto,
    modelo: valores.modelo === MODELO_PADRAO ? null : valores.modelo,
    esforco: valores.esforco === ESFORCO_PADRAO ? null : valores.esforco,
  };
}

const AJUDA =
  "Depois deste texto o sistema junta sozinho: a clínica, a base, os procedimentos, os profissionais, o atendimento em andamento e a hora. As regras do CFM valem sempre, escritas aqui ou não.";

export function AbaPrompt({
  config,
  padrao,
  versaoDoPadrao,
  podeEditar,
  dica,
  pendente,
  salvando,
  aoSalvar,
  aoMudarNaoSalvo,
}: {
  config: Pick<
    ConfigDoAgente,
    "prompt" | "promptPadraoVersao" | "modelo" | "esforco"
  >;
  /** O prompt padrao (TEXTO_FIXO_DO_AGENTE), lido no servidor. */
  padrao: string;
  /** A VERSAO_DO_PROMPT de agora. */
  versaoDoPadrao: string;
  podeEditar: boolean;
  /** Sem permissao: a dica do botao. */
  dica: string | null;
  pendente: boolean;
  salvando: boolean;
  aoSalvar: (entrada: PromptDoAgente, retorno: RetornoDaAcao) => void;
  aoMudarNaoSalvo?: AvisarNaoSalvo;
}) {
  const form = useForm<ValoresDoPrompt>({
    resolver: zodResolver(valoresSchema),
    defaultValues: valoresDoPrompt(config, padrao),
  });
  const travado = !podeEditar;
  const naoSalvo = form.formState.isDirty && !travado;
  useAvisarNaoSalvo(naoSalvo, aoMudarNaoSalvo);
  const erroDoServidor = form.formState.errors.root?.message;
  const texto = form.watch("prompt");
  const padraoMudou =
    config.prompt !== null && config.promptPadraoVersao !== versaoDoPadrao;

  const botaoSalvar = (
    <Button
      type="submit"
      variant="solid"
      disabled={travado || pendente}
      aria-busy={salvando || undefined}
    >
      {salvando ? "Salvando..." : "Salvar prompt"}
    </Button>
  );
  const botaoRestaurar = (
    <Button
      type="button"
      variant="outline"
      disabled={travado || pendente || texto.trim() === padrao.trim()}
      onClick={() =>
        form.setValue("prompt", padrao, {
          shouldDirty: true,
          shouldValidate: true,
        })
      }
    >
      <RotateCcw aria-hidden />
      Restaurar o padrão
    </Button>
  );

  return (
    <Card role="region" aria-labelledby="agente-prompt-titulo">
      <CardHeader className="flex-row flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-1">
          <CardTitle id="agente-prompt-titulo">Prompt</CardTitle>
          <Ajuda rotulo="Prompt" texto={AJUDA} />
        </div>
        {dica ? (
          <DisabledWithHint hint={dica}>{botaoRestaurar}</DisabledWithHint>
        ) : (
          botaoRestaurar
        )}
      </CardHeader>
      <CardContent>
        <Form {...form}>
          <form
            noValidate
            aria-label="Prompt"
            className="grid gap-4"
            onSubmit={(evento) =>
              void form.handleSubmit((valores) =>
                aoSalvar(entradaDoPrompt(valores, padrao), {
                  seDerCerto: () => form.reset(valores),
                  seFalhar: (erro) => form.setError("root", { message: erro }),
                }),
              )(evento)
            }
          >
            {padraoMudou ? (
              <Aviso tom="info" role="note">
                O prompt padrão mudou depois da última edição desta clínica.
              </Aviso>
            ) : null}
            <fieldset disabled={travado} className="grid min-w-0 gap-4">
              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-[minmax(0,360px)_minmax(0,240px)]">
                <FormField
                  control={form.control}
                  name="modelo"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Modelo</FormLabel>
                      <Select
                        value={field.value}
                        onValueChange={field.onChange}
                        disabled={travado}
                      >
                        <FormControl>
                          <SelectTrigger className="w-full">
                            <SelectValue />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          {MODELOS_ESCOLHIVEIS.map((modelo) => (
                            <SelectItem key={modelo} value={modelo}>
                              {ROTULO_DO_MODELO[modelo]}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="esforco"
                  render={({ field }) => (
                    <FormItem>
                      <div className="flex items-center gap-1">
                        <FormLabel>Nível de raciocínio</FormLabel>
                        <Ajuda
                          rotulo="Nível de raciocínio"
                          texto="Mais alto erra menos regra, demora mais e custa mais. Fica no lugar da temperatura, que estes modelos não aceitam."
                        />
                      </div>
                      <Select
                        value={field.value}
                        onValueChange={field.onChange}
                        disabled={travado}
                      >
                        <FormControl>
                          <SelectTrigger className="w-full">
                            <SelectValue />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          {ESFORCOS_DO_AGENTE.map((esforco) => (
                            <SelectItem key={esforco} value={esforco}>
                              {esforco === ESFORCO_PADRAO
                                ? `${ROTULO_DO_ESFORCO[esforco]} (padrão)`
                                : ROTULO_DO_ESFORCO[esforco]}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>
              <FormField
                control={form.control}
                name="prompt"
                render={({ field }) => (
                  <FormItem>
                    <div className="flex items-baseline justify-between gap-2">
                      <FormLabel>Texto do agente</FormLabel>
                      <span
                        className="cz-num text-[11px] text-text-secondary"
                        aria-hidden
                      >
                        {field.value.length.toLocaleString("pt-BR")}/
                        {LIMITE_DO_PROMPT.toLocaleString("pt-BR")}
                      </span>
                    </div>
                    <FormControl>
                      <Textarea
                        {...field}
                        rows={28}
                        maxLength={LIMITE_DO_PROMPT}
                        spellCheck={false}
                        className="min-h-[520px] text-[13px] leading-[1.55]"
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </fieldset>
            {erroDoServidor ? (
              <Aviso tom="alert" role="alert">
                {erroDoServidor}
              </Aviso>
            ) : null}
            <div className="flex flex-wrap items-center gap-3">
              {dica ? (
                <DisabledWithHint hint={dica}>{botaoSalvar}</DisabledWithHint>
              ) : (
                botaoSalvar
              )}
              {naoSalvo ? (
                <span className="text-[13px] text-text-secondary">
                  Alterações ainda não salvas.
                </span>
              ) : null}
            </div>
          </form>
        </Form>
      </CardContent>
    </Card>
  );
}
