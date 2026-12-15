"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link2, RefreshCw, Unplug, Wand2 } from "lucide-react";
import { useMemo, useState, useTransition } from "react";
import { toast } from "sonner";

import {
  carregarCadastrosDeLaAction,
  conectarAgendaAction,
  desconectarAgendaAction,
  lerIntegracaoAction,
  salvarVinculosAction,
  testarAgendaAction,
} from "@/app/(app)/configuracoes/integracoes-actions";
import { ErroDaAba } from "@/components/configuracoes/erro-da-aba";
import { Aviso } from "@/components/shared/aviso";
import { DicaDeAjuda } from "@/components/shared/dica-de-ajuda";
import { DisabledWithHint } from "@/components/shared/permission-hint";
import { StatusChip } from "@/components/shared/status-chip";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardAction,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { WHATSAPP_CONNECTION_STATUS } from "@/lib/design/status";
import {
  ROTULO_DO_TIPO,
  SISTEMAS_DA_INTEGRACAO,
  sugerirVinculos,
  TEXTOS_DA_INTEGRACAO,
  TIPOS_DE_VINCULO,
  type CadastroLocal,
  type IntegracaoDaClinica,
  type TipoDeVinculo,
  type VinculoDaIntegracao,
} from "@/lib/domain/integracao-de-agenda";
import {
  SISTEMAS_DE_AGENDA,
  type ItemExterno,
  type SistemaDeAgenda,
} from "@/lib/integrations/agenda-externa/provider";
import { cn } from "@/lib/utils";

// Aba Integracoes (pedido do dono de 10/12/2026): a clinica escolhe o
// sistema de agenda dela, cola a credencial e casa os cadastros daqui com os
// de la. A aba le sozinha (lerIntegracaoAction): nada dela pesa na carga de
// Configuracoes. A credencial so sobe: nunca volta do servidor.

const CHAVE = ["integracao-de-agenda"] as const;
/** O Select nao aceita valor vazio: "sem vinculo" tem valor proprio. */
const NENHUM = "nenhum";

type Externos = Record<TipoDeVinculo, ItemExterno[] | null>;
type Escolhas = Record<TipoDeVinculo, Record<string, string>>;

function escolhasDosVinculos(vinculos: VinculoDaIntegracao[]): Escolhas {
  const escolhas: Escolhas = {
    unidade: {},
    profissional: {},
    procedimento: {},
    convenio: {},
  };
  for (const vinculo of vinculos) {
    escolhas[vinculo.tipo][vinculo.localId] = vinculo.externoId;
  }
  return escolhas;
}

export function IntegracoesTab({ dica }: { dica: string }) {
  const consulta = useQuery({
    queryKey: CHAVE,
    queryFn: () => lerIntegracaoAction(),
    staleTime: 30_000,
  });
  const queryClient = useQueryClient();
  const recarregar = () => queryClient.invalidateQueries({ queryKey: CHAVE });

  if (consulta.isPending) {
    return (
      <Skeleton
        className="h-48 w-full"
        aria-label="Carregando a integração"
      />
    );
  }
  if (consulta.isError || !consulta.data.ok) {
    return <ErroDaAba titulo={TEXTOS_DA_INTEGRACAO.naoLeu} />;
  }
  const { integracao, vinculos, locais, podeGerenciar } = consulta.data;
  return integracao ? (
    <>
      <Conectada
        integracao={integracao}
        podeGerenciar={podeGerenciar}
        dica={dica}
        aoMudar={recarregar}
      />
      <Cadastros
        // Trocou de sistema: recomeca. Releitura da aba nao desmonta, para
        // nao jogar fora o que a pessoa escolheu e ainda nao salvou.
        key={integracao.sistema}
        sistema={integracao.sistema}
        vinculos={vinculos}
        locais={locais}
        podeGerenciar={podeGerenciar}
        dica={dica}
        aoSalvar={recarregar}
      />
    </>
  ) : (
    <Conectar podeGerenciar={podeGerenciar} dica={dica} aoConectar={recarregar} />
  );
}

export function Conectar({
  podeGerenciar,
  dica,
  aoConectar,
  sistemaInicial = null,
  aoCancelar,
}: {
  podeGerenciar: boolean;
  dica: string;
  aoConectar: () => void;
  /** Trocar a credencial: o sistema ja vem escolhido */
  sistemaInicial?: SistemaDeAgenda | null;
  aoCancelar?: () => void;
}) {
  const [sistema, setSistema] = useState<SistemaDeAgenda | null>(
    sistemaInicial,
  );
  const [campos, setCampos] = useState<Record<string, string>>({});
  const [erro, setErro] = useState<string | null>(null);
  const [conectando, iniciar] = useTransition();
  const definicao = sistema ? SISTEMAS_DA_INTEGRACAO[sistema] : null;
  const completo =
    definicao?.campos.every((campo) => campos[campo.nome]?.trim()) ?? false;

  const conectar = () =>
    iniciar(async () => {
      setErro(null);
      const resultado = await conectarAgendaAction({ sistema, ...campos }).catch(
        () => ({ ok: false as const, error: TEXTOS_DA_INTEGRACAO.naoSalvou }),
      );
      if (!resultado.ok) {
        setErro(resultado.error);
        return;
      }
      toast.success(TEXTOS_DA_INTEGRACAO.conectada);
      aoConectar();
    });

  const botao = (
    <Button
      type="submit"
      disabled={!podeGerenciar || !completo || conectando}
    >
      <Link2 aria-hidden />
      {conectando ? "Testando..." : "Testar e conectar"}
    </Button>
  );

  return (
    <Card>
      <CardHeader>
        <CardTitle>Sistema de agenda</CardTitle>
      </CardHeader>
      <CardContent className="grid gap-4">
        {sistemaInicial ? null : (
          <div
            role="radiogroup"
            aria-label="Sistema de agenda"
            className="flex flex-wrap gap-2"
          >
            {SISTEMAS_DE_AGENDA.map((opcao) => (
              <Button
                key={opcao}
                type="button"
                role="radio"
                aria-checked={sistema === opcao}
                variant="outline"
                disabled={!podeGerenciar}
                className={cn(
                  "min-w-40",
                  sistema === opcao &&
                    "border-text-strong bg-surface-3 font-bold text-text-strong",
                )}
                onClick={() => {
                  setSistema(opcao);
                  setCampos({});
                  setErro(null);
                }}
              >
                {SISTEMAS_DA_INTEGRACAO[opcao].nome}
              </Button>
            ))}
          </div>
        )}

        {definicao ? (
          <form
            className="grid max-w-xl gap-3"
            onSubmit={(evento) => {
              evento.preventDefault();
              conectar();
            }}
          >
            {definicao.campos.map((campo, indice) => (
              <div key={campo.nome} className="grid gap-1.5">
                <div className="flex items-center gap-1">
                  <Label htmlFor={`integracao-${campo.nome}`}>
                    {campo.rotulo}
                  </Label>
                  {indice === 0 ? (
                    <DicaDeAjuda
                      texto={definicao.ondeEncontro}
                      rotulo={`Onde encontro: ${definicao.ondeEncontro}`}
                    />
                  ) : null}
                </div>
                <Input
                  id={`integracao-${campo.nome}`}
                  type={campo.secreto ? "password" : "text"}
                  value={campos[campo.nome] ?? ""}
                  onChange={(evento) =>
                    setCampos((atual) => ({
                      ...atual,
                      [campo.nome]: evento.target.value,
                    }))
                  }
                  autoComplete={campo.secreto ? "new-password" : "off"}
                  disabled={!podeGerenciar || conectando}
                  className={campo.secreto ? "font-mono" : undefined}
                />
              </div>
            ))}
            {erro ? (
              <Aviso tom="alert" role="alert">
                {erro}
              </Aviso>
            ) : null}
            <div className="flex flex-wrap gap-2">
              {podeGerenciar ? (
                botao
              ) : (
                <DisabledWithHint hint={dica}>{botao}</DisabledWithHint>
              )}
              {aoCancelar ? (
                <Button
                  type="button"
                  variant="outline"
                  disabled={conectando}
                  onClick={aoCancelar}
                >
                  Cancelar
                </Button>
              ) : null}
            </div>
          </form>
        ) : null}
      </CardContent>
    </Card>
  );
}

export function Conectada({
  integracao,
  podeGerenciar,
  dica,
  aoMudar,
}: {
  integracao: IntegracaoDaClinica;
  podeGerenciar: boolean;
  dica: string;
  aoMudar: () => void;
}) {
  const [ocupado, iniciar] = useTransition();
  const [trocando, setTrocando] = useState(false);
  const [confirmando, setConfirmando] = useState(false);
  const nome = SISTEMAS_DA_INTEGRACAO[integracao.sistema].nome;
  const comErro = integracao.situacao === "com_erro";

  const testar = () =>
    iniciar(async () => {
      const resultado = await testarAgendaAction().catch(() => ({
        ok: false as const,
        error: TEXTOS_DA_INTEGRACAO.naoSalvou,
      }));
      if (resultado.ok) {
        toast.success(TEXTOS_DA_INTEGRACAO.conectada);
      } else {
        toast.error(resultado.error);
      }
      aoMudar();
    });

  const desconectar = () =>
    iniciar(async () => {
      const resultado = await desconectarAgendaAction().catch(() => ({
        ok: false as const,
        error: TEXTOS_DA_INTEGRACAO.naoSalvou,
      }));
      setConfirmando(false);
      if (!resultado.ok) {
        toast.error(resultado.error);
        return;
      }
      aoMudar();
    });

  if (trocando) {
    return (
      <Conectar
        podeGerenciar={podeGerenciar}
        dica={dica}
        sistemaInicial={integracao.sistema}
        aoCancelar={() => setTrocando(false)}
        aoConectar={() => {
          setTrocando(false);
          aoMudar();
        }}
      />
    );
  }

  const acoes = (
    <div className="flex flex-wrap gap-2">
      <Button
        variant="outline"
        disabled={!podeGerenciar || ocupado}
        onClick={testar}
      >
        <RefreshCw aria-hidden />
        {ocupado ? "Testando..." : "Testar conexão"}
      </Button>
      <Button
        variant="outline"
        disabled={!podeGerenciar || ocupado}
        onClick={() => setTrocando(true)}
      >
        Trocar credencial
      </Button>
      <Button
        variant="outline"
        disabled={!podeGerenciar || ocupado}
        onClick={() => setConfirmando(true)}
      >
        <Unplug aria-hidden />
        {TEXTOS_DA_INTEGRACAO.desconectar}
      </Button>
    </div>
  );

  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle className="flex flex-wrap items-center gap-2">
            {nome}
            <StatusChip
              size="sm"
              definition={
                comErro
                  ? {
                      ...WHATSAPP_CONNECTION_STATUS.desconectado,
                      label: "Com erro",
                    }
                  : {
                      ...WHATSAPP_CONNECTION_STATUS.conectado,
                      label: "Conectada",
                    }
              }
            />
          </CardTitle>
          <CardAction>
            {podeGerenciar ? (
              acoes
            ) : (
              <DisabledWithHint hint={dica}>{acoes}</DisabledWithHint>
            )}
          </CardAction>
        </CardHeader>
        {comErro ? (
          <CardContent>
            <Aviso tom="alert" role="note">
              O último teste falhou. Teste de novo ou troque a credencial.
            </Aviso>
          </CardContent>
        ) : null}
      </Card>

      <Dialog open={confirmando} onOpenChange={setConfirmando}>
        <DialogContent className="sm:max-w-[440px]">
          <DialogHeader>
            <DialogTitle>Desconectar o {nome}?</DialogTitle>
            <DialogDescription>
              {TEXTOS_DA_INTEGRACAO.avisoDeDesconectar}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="outline"
              disabled={ocupado}
              onClick={() => setConfirmando(false)}
            >
              Voltar
            </Button>
            <Button
              variant="destructive"
              disabled={ocupado}
              onClick={desconectar}
            >
              {TEXTOS_DA_INTEGRACAO.desconectar}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

export function Cadastros({
  sistema,
  vinculos,
  locais,
  podeGerenciar,
  dica,
  aoSalvar,
}: {
  sistema: SistemaDeAgenda;
  vinculos: VinculoDaIntegracao[];
  locais: Record<TipoDeVinculo, CadastroLocal[]>;
  podeGerenciar: boolean;
  dica: string;
  aoSalvar: () => void;
}) {
  const nome = SISTEMAS_DA_INTEGRACAO[sistema].nome;
  const gravadas = useMemo(() => escolhasDosVinculos(vinculos), [vinculos]);
  const [escolhas, setEscolhas] = useState<Escolhas>(gravadas);
  const [externos, setExternos] = useState<Externos | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, iniciar] = useTransition();

  const buscar = () =>
    iniciar(async () => {
      setErro(null);
      const resultado = await carregarCadastrosDeLaAction().catch(() => ({
        ok: false as const,
        error: TEXTOS_DA_INTEGRACAO.naoLeu,
      }));
      if (!resultado.ok) {
        setErro(resultado.error);
        return;
      }
      setExternos(resultado.externos);
    });

  const sugerir = () => {
    if (!externos) {
      return;
    }
    setEscolhas((atual) => {
      const novas = { ...atual };
      for (const tipo of TIPOS_DE_VINCULO) {
        novas[tipo] = {
          ...atual[tipo],
          ...sugerirVinculos(
            locais[tipo].filter((local) => local.ativo),
            externos[tipo] ?? [],
            atual[tipo],
          ),
        };
      }
      return novas;
    });
  };

  const mudou = TIPOS_DE_VINCULO.some((tipo) =>
    locais[tipo].some(
      (local) => (escolhas[tipo][local.id] ?? "") !== (gravadas[tipo][local.id] ?? ""),
    ),
  );

  const salvar = () =>
    iniciar(async () => {
      setErro(null);
      for (const tipo of TIPOS_DE_VINCULO) {
        const mudancas = locais[tipo]
          .filter(
            (local) =>
              (escolhas[tipo][local.id] ?? "") !==
              (gravadas[tipo][local.id] ?? ""),
          )
          .map((local) => {
            const externoId = escolhas[tipo][local.id] || null;
            return {
              localId: local.id,
              externoId,
              externoNome:
                externos?.[tipo]?.find((e) => e.id === externoId)?.nome ?? null,
            };
          });
        if (mudancas.length === 0) {
          continue;
        }
        const resultado = await salvarVinculosAction({
          tipo,
          vinculos: mudancas,
        }).catch(() => ({
          ok: false as const,
          error: TEXTOS_DA_INTEGRACAO.naoSalvou,
        }));
        if (!resultado.ok) {
          setErro(resultado.error);
          return;
        }
      }
      toast.success(TEXTOS_DA_INTEGRACAO.vinculosSalvos);
      aoSalvar();
    });

  const acoes = (
    <div className="flex flex-wrap gap-2">
      <Button
        variant="outline"
        disabled={!podeGerenciar || ocupado}
        onClick={buscar}
      >
        <RefreshCw aria-hidden />
        {ocupado && !externos ? "Buscando..." : `Buscar no ${nome}`}
      </Button>
      {externos ? (
        <>
          <Button
            variant="outline"
            disabled={!podeGerenciar || ocupado}
            onClick={sugerir}
          >
            <Wand2 aria-hidden />
            Sugerir pelo nome
          </Button>
          <Button
            disabled={!podeGerenciar || ocupado || !mudou}
            onClick={salvar}
          >
            {ocupado ? "Salvando..." : "Salvar"}
          </Button>
        </>
      ) : null}
    </div>
  );

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-1">
          Cadastros
          <DicaDeAjuda
            texto={`Diga qual cadastro do ${nome} corresponde a cada cadastro daqui.`}
          />
        </CardTitle>
        <CardAction>
          {podeGerenciar ? (
            acoes
          ) : (
            <DisabledWithHint hint={dica}>{acoes}</DisabledWithHint>
          )}
        </CardAction>
      </CardHeader>
      <CardContent className="grid gap-5">
        {erro ? (
          <Aviso tom="alert" role="alert">
            {erro}
          </Aviso>
        ) : null}
        <div className="grid gap-x-8 gap-y-5 xl:grid-cols-2">
          {TIPOS_DE_VINCULO.map((tipo) => {
            const ativos = locais[tipo].filter(
              (local) => local.ativo || escolhas[tipo][local.id],
            );
            const casados = ativos.filter(
              (local) => escolhas[tipo][local.id],
            ).length;
            const opcoes = externos?.[tipo] ?? null;
            return (
              <section key={tipo} className="grid content-start gap-2">
                <h3 className="flex items-baseline justify-between gap-2 text-[13.5px] font-semibold text-text-strong">
                  {ROTULO_DO_TIPO[tipo]}
                  <span className="cz-num text-[12px] font-normal text-text-secondary">
                    {casados} de {ativos.length}
                  </span>
                </h3>
                {ativos.length === 0 ? (
                  <p className="text-[13px] text-text-secondary">
                    Nenhum cadastro aqui.
                  </p>
                ) : externos && !opcoes ? (
                  <p className="text-[13px] text-alert-text">
                    O {nome} não devolveu esta lista.
                  </p>
                ) : (
                  <ul className="grid gap-1.5">
                    {ativos.map((local) => {
                      const escolhido = escolhas[tipo][local.id] ?? "";
                      const gravado = vinculos.find(
                        (v) => v.tipo === tipo && v.localId === local.id,
                      );
                      return (
                        <li
                          key={local.id}
                          className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] items-center gap-2"
                        >
                          <span className="truncate text-[13px]">
                            {local.nome}
                          </span>
                          {opcoes ? (
                            <Select
                              value={escolhido || NENHUM}
                              disabled={!podeGerenciar || ocupado}
                              onValueChange={(valor) =>
                                setEscolhas((atual) => ({
                                  ...atual,
                                  [tipo]: {
                                    ...atual[tipo],
                                    [local.id]: valor === NENHUM ? "" : valor,
                                  },
                                }))
                              }
                            >
                              <SelectTrigger
                                aria-label={`${local.nome} no ${nome}`}
                                className="w-full"
                              >
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                <SelectItem value={NENHUM}>
                                  Sem correspondente
                                </SelectItem>
                                {/* O gravado que saiu da lista de la continua
                                    a vista, para ninguem perder sem ver. */}
                                {escolhido &&
                                !opcoes.some((o) => o.id === escolhido) ? (
                                  <SelectItem value={escolhido}>
                                    {gravado?.externoNome ?? escolhido}
                                  </SelectItem>
                                ) : null}
                                {opcoes.map((opcao) => (
                                  <SelectItem key={opcao.id} value={opcao.id}>
                                    {opcao.nome}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          ) : (
                            <span className="truncate text-[13px] text-text-secondary">
                              {gravado?.externoNome ??
                                (gravado ? gravado.externoId : "Sem correspondente")}
                            </span>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>
            );
          })}
        </div>
      </CardContent>
    </Card>
  );
}
