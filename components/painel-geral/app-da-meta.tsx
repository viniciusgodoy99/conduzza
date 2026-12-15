"use client";

import { Check } from "lucide-react";
import { useId, useState, useTransition } from "react";
import { toast } from "sonner";

import { salvarAppDaMetaAction } from "@/app/(admin)/painel-geral/actions";
import { LIGADO_DESLIGADO_STATUS } from "@/components/agente/whatsapp/agente-de-ia";
import { Aviso } from "@/components/shared/aviso";
import { StatusChip } from "@/components/shared/status-chip";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardAction,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { TEXTOS_DO_APP_DA_META } from "@/lib/domain/conectar-com-a-meta";
import type { AppDaMetaNoPainel } from "@/lib/integrations/meta/app-da-plataforma";

// O aplicativo da Conduzza na Meta, no Painel geral (so o super admin): as
// duas identificacoes, a chave secreta (write-only, nunca volta) e o endereco
// de retorno que se cadastra na Meta. Com ele salvo, o botao "Conectar com a
// Meta" das clinicas passa a funcionar.

export function AppDaMeta({
  app,
  enderecoDeRetorno,
}: {
  /** Nulo: ainda nao cadastrado. "erro": a leitura falhou. */
  app: AppDaMetaNoPainel | null | "erro";
  /** O endereco exato para cadastrar no aplicativo; nulo: desconhecido. */
  enderecoDeRetorno: string | null;
}) {
  const ids = useId();
  const salvo = app !== null && app !== "erro" ? app : null;
  const [appId, setAppId] = useState(salvo?.appId ?? "");
  const [configId, setConfigId] = useState(salvo?.configId ?? "");
  const [segredo, setSegredo] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [salvando, startTransition] = useTransition();

  const salvar = () => {
    setErro(null);
    startTransition(async () => {
      const r = await salvarAppDaMetaAction({
        app_id: appId,
        login_config_id: configId,
        app_secret: segredo.trim() === "" ? null : segredo,
      }).catch(() => null);
      if (!r?.ok) {
        setErro(r?.error ?? TEXTOS_DO_APP_DA_META.naoSalvou);
        return;
      }
      setSegredo("");
      toast.success(TEXTOS_DO_APP_DA_META.salvo);
    });
  };

  return (
    <Card role="region" aria-labelledby={`${ids}-titulo`}>
      <CardHeader>
        <CardTitle id={`${ids}-titulo`}>{TEXTOS_DO_APP_DA_META.titulo}</CardTitle>
        <CardAction>
          <StatusChip
            size="sm"
            definition={{
              ...LIGADO_DESLIGADO_STATUS[salvo ? "ligado" : "desligado"],
              label: salvo
                ? TEXTOS_DO_APP_DA_META.configurado
                : TEXTOS_DO_APP_DA_META.naoConfigurado,
            }}
          />
        </CardAction>
      </CardHeader>
      <CardContent className="grid gap-3">
        {app === "erro" ? (
          <Aviso tom="alert" role="note">
            {TEXTOS_DO_APP_DA_META.naoLeu}
          </Aviso>
        ) : null}
        <div className="grid gap-3 md:grid-cols-3">
          <div className="grid content-start gap-1.5">
            <Label htmlFor={`${ids}-app`}>{TEXTOS_DO_APP_DA_META.appId}</Label>
            <Input
              id={`${ids}-app`}
              value={appId}
              onChange={(evento) => setAppId(evento.target.value)}
              inputMode="numeric"
              className="cz-num"
              autoComplete="off"
            />
          </div>
          <div className="grid content-start gap-1.5">
            <Label htmlFor={`${ids}-config`}>
              {TEXTOS_DO_APP_DA_META.configId}
            </Label>
            <Input
              id={`${ids}-config`}
              value={configId}
              onChange={(evento) => setConfigId(evento.target.value)}
              inputMode="numeric"
              className="cz-num"
              autoComplete="off"
            />
          </div>
          <div className="grid content-start gap-1.5">
            <Label htmlFor={`${ids}-segredo`}>
              {TEXTOS_DO_APP_DA_META.segredo}
            </Label>
            <Input
              id={`${ids}-segredo`}
              type="password"
              value={segredo}
              onChange={(evento) => setSegredo(evento.target.value)}
              placeholder={
                salvo
                  ? TEXTOS_DO_APP_DA_META.segredoSalvo
                  : TEXTOS_DO_APP_DA_META.segredoVazio
              }
              className="font-mono"
              // "off" o Chrome ignora em campo de senha e preenche o login.
              autoComplete="new-password"
              spellCheck={false}
            />
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3">
          {enderecoDeRetorno ? (
            <p className="min-w-0 text-[13px] text-text-secondary">
              {TEXTOS_DO_APP_DA_META.retorno}:{" "}
              <code className="font-mono break-all text-text-strong">
                {enderecoDeRetorno}
              </code>
            </p>
          ) : (
            <span />
          )}
          <Button type="button" onClick={salvar} disabled={salvando}>
            <Check aria-hidden />
            {salvando ? "Salvando..." : TEXTOS_DO_APP_DA_META.salvar}
          </Button>
        </div>
        {erro ? (
          <Aviso tom="alert" role="alert">
            {erro}
          </Aviso>
        ) : null}
      </CardContent>
    </Card>
  );
}
