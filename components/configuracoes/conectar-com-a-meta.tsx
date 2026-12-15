"use client";

import { Link2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useId, useState, useTransition } from "react";

import {
  escolherContaDaMetaAction,
  iniciarConexaoComAMetaAction,
  listarContasDaMetaAction,
  type ContaParaEscolher,
} from "@/app/(app)/configuracoes/conectar-meta-actions";
import { resultadoDoTesteNaTela } from "@/components/configuracoes/investimento-meta-card";
import { Aviso } from "@/components/shared/aviso";
import { DisabledWithHint } from "@/components/shared/permission-hint";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  avisoDoRetornoDaMeta,
  TEXTOS_DO_CONECTAR,
  type RetornoDaMeta,
} from "@/lib/domain/conectar-com-a-meta";

// "Conectar com a Meta" (F3), no passo Investimento nos anuncios: o botao que
// leva a pessoa para a Meta, o aviso de como a volta terminou e, quando a
// Meta liberou mais de uma conta, a escolha da conta da clinica.
//
// O botao fica sempre visivel: sem permissao ou sem o aplicativo da Conduzza
// cadastrado, desabilitado com a dica do porque (o token colado continua
// valendo logo abaixo).

type ResultadoNaTela = ReturnType<typeof resultadoDoTesteNaTela>;

function EscolherConta() {
  const campoId = useId();
  const router = useRouter();
  const [contas, setContas] = useState<ContaParaEscolher[] | null>(null);
  const [erroDaLista, setErroDaLista] = useState<string | null>(null);
  const [escolhida, setEscolhida] = useState("");
  const [resultado, setResultado] = useState<ResultadoNaTela | null>(null);
  const [salvando, startTransition] = useTransition();

  useEffect(() => {
    let vivo = true;
    listarContasDaMetaAction()
      .catch(() => null)
      .then((r) => {
        if (!vivo) {
          return;
        }
        if (!r?.ok) {
          setErroDaLista(r?.error ?? TEXTOS_DO_CONECTAR.contasNaoLidas);
          return;
        }
        setContas(r.contas);
        setEscolhida(r.atual && r.contas.some((c) => c.id === r.atual) ? r.atual : "");
      });
    return () => {
      vivo = false;
    };
  }, []);

  if (erroDaLista) {
    return (
      <Aviso tom="alert" role="note">
        {erroDaLista}
      </Aviso>
    );
  }
  if (!contas) {
    return (
      <p role="status" className="text-[13px] text-text-secondary">
        Lendo as contas liberadas...
      </p>
    );
  }
  if (contas.length === 0) {
    return (
      <Aviso tom="alert" role="note">
        {TEXTOS_DO_CONECTAR.semContasNaLista}
      </Aviso>
    );
  }

  const usar = () => {
    startTransition(async () => {
      const r = await escolherContaDaMetaAction({
        ad_account_id: escolhida,
      }).catch(() => null);
      setResultado(
        r
          ? resultadoDoTesteNaTela(r)
          : { tom: "alert", texto: TEXTOS_DO_CONECTAR.contaNaoSalva },
      );
      router.refresh();
    });
  };

  return (
    <div className="grid gap-2">
      <div className="grid gap-1.5">
        <Label htmlFor={campoId}>{TEXTOS_DO_CONECTAR.escolhaAConta}</Label>
        <div className="flex flex-wrap gap-2">
          <Select value={escolhida} onValueChange={setEscolhida}>
            <SelectTrigger id={campoId} className="min-w-0 flex-1">
              <SelectValue placeholder="Escolha a conta" />
            </SelectTrigger>
            <SelectContent>
              {contas.map((conta) => (
                <SelectItem key={conta.id} value={conta.id}>
                  {conta.nome ?? "Sem nome"} ({conta.id.replace("act_", "")})
                  {conta.ativa ? "" : ", inativa"}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button
            type="button"
            variant="outline"
            onClick={usar}
            disabled={escolhida === "" || salvando}
          >
            {salvando ? "Salvando..." : TEXTOS_DO_CONECTAR.usarEstaConta}
          </Button>
        </div>
      </div>
      {resultado ? (
        <Aviso tom={resultado.tom} role="note" titulo={resultado.titulo}>
          {resultado.texto}
        </Aviso>
      ) : null}
    </div>
  );
}

export function ConectarComAMeta({
  disponivel,
  retorno,
  podeGerenciar,
  dica,
}: {
  /** O super admin ja cadastrou o aplicativo da Conduzza na Meta. */
  disponivel: boolean;
  /** Como a volta da Meta terminou (do endereco); nulo fora dela. */
  retorno: RetornoDaMeta | null;
  podeGerenciar: boolean;
  /** A dica de quem nao pode gerenciar. */
  dica: string;
}) {
  const [erro, setErro] = useState<string | null>(null);
  const [abrindo, startTransition] = useTransition();

  const conectar = () => {
    setErro(null);
    startTransition(async () => {
      const r = await iniciarConexaoComAMetaAction().catch(() => null);
      if (!r?.ok) {
        setErro(r?.error ?? TEXTOS_DO_CONECTAR.naoAbriu);
        return;
      }
      window.location.assign(r.url);
    });
  };

  const motivo = !podeGerenciar
    ? dica
    : !disponivel
      ? TEXTOS_DO_CONECTAR.naoLigado
      : null;
  const botao = (
    <Button
      type="button"
      onClick={conectar}
      disabled={motivo !== null || abrindo}
    >
      <Link2 aria-hidden />
      {abrindo ? TEXTOS_DO_CONECTAR.conectando : TEXTOS_DO_CONECTAR.botao}
    </Button>
  );
  const aviso = retorno ? avisoDoRetornoDaMeta(retorno) : null;

  return (
    <div className="grid gap-2">
      {motivo ? <DisabledWithHint hint={motivo}>{botao}</DisabledWithHint> : botao}
      {erro ? (
        <Aviso tom="alert" role="alert">
          {erro}
        </Aviso>
      ) : aviso ? (
        <Aviso tom={aviso.tom} role="note">
          {aviso.texto}
        </Aviso>
      ) : null}
      {retorno === "escolher" && podeGerenciar ? <EscolherConta /> : null}
    </div>
  );
}
