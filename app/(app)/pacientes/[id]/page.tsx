import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";

import { AtividadesDaFicha } from "@/components/atividades/atividades-da-ficha";
import { AcoesPaciente } from "@/components/pacientes/acoes-paciente";
import { AutorizacaoMensagens } from "@/components/pacientes/autorizacao-mensagens";
import { CabecalhoPaciente } from "@/components/pacientes/cabecalho-paciente";
import { DadosCadastrais } from "@/components/pacientes/dados-cadastrais";
import { DocumentosDoPaciente } from "@/components/pacientes/documentos-do-paciente";
import { IndicadoresPaciente } from "@/components/pacientes/indicadores-paciente";
import { LinhaDoTempo } from "@/components/pacientes/linha-do-tempo";
import { OrigemPaciente } from "@/components/pacientes/origem-paciente";
import {
  PacotesPaciente,
  type PacoteVendavel,
} from "@/components/pacientes/pacotes-paciente";
import { Aviso } from "@/components/shared/aviso";
import { AvisoCelular } from "@/components/shared/aviso-celular";
import { Button } from "@/components/ui/button";
import { getSessionContext } from "@/lib/auth/active-clinic";
import { auditarLeituraDePaciente } from "@/lib/auth/read-audit";
import { createT } from "@/lib/branding/labels";
import { diaCivil } from "@/lib/domain/horarios";
import {
  agregadosDeConsultas,
  etiquetasDoPaciente,
  indicadoresDe,
  saldoDeSessoes,
} from "@/lib/domain/pacientes-ui";
import {
  dicaParaIniciarConversa,
  podeIniciarConversa,
} from "@/lib/domain/iniciar-conversa";
import { vendasQueJaDescontaram } from "@/lib/domain/pacotes-ui";
import { canEdit, permissionHint } from "@/lib/domain/permissions";
import {
  fetchAtividadesDoContato,
  fetchEquipeDaAtividade,
} from "@/lib/queries/atividades";
import { fetchCatalogo } from "@/lib/queries/catalogo";
import {
  fetchDocumentosDoContato,
  fetchFichaPaciente,
} from "@/lib/queries/pacientes";
import { createClient } from "@/lib/supabase/server";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Ficha do paciente (Tela 9). Renderizada no SERVIDOR de proposito: a ficha e
// dado de saude, e a leitura precisa deixar rastro de quem abriu a ficha de
// quem (regra 3.1). Os blocos que escrevem sao de cliente e, depois de
// salvar, chamam router.refresh(): quem recarrega o dado continua sendo o
// servidor, com a trilha junto. Sem tempo real aqui.
export default async function FichaPacientePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const context = await getSessionContext();
  const active = context?.active;
  if (!context || !active) {
    redirect("/inicio");
  }

  const { id } = await params;
  if (!UUID.test(id)) {
    notFound();
  }

  const supabase = await createClient();

  // A trilha entra no MESMO Promise.all da carga: as duas comecam juntas, e a
  // linha do audit_log existe antes de a ficha sair do servidor. As
  // atividades (texto que pode ser dado de saude) ganham a linha propria,
  // "leu atividades" com o id do contato, como no drawer e na conversa; a
  // falha delas so marca o cartao, nunca derruba a ficha.
  const [ficha, catalogo, , atividades, equipe, , documentos] = await Promise.all([
    fetchFichaPaciente(supabase, active.clinicId, id),
    fetchCatalogo(supabase, active.clinicId),
    auditarLeituraDePaciente(supabase, {
      clinicId: active.clinicId,
      userId: context.userId,
      entity: "ficha_paciente",
      entityId: id,
    }),
    fetchAtividadesDoContato(supabase, active.clinicId, id).catch(() => null),
    fetchEquipeDaAtividade(supabase, active.clinicId, context.userId).catch(
      () => null,
    ),
    auditarLeituraDePaciente(supabase, {
      clinicId: active.clinicId,
      userId: context.userId,
      entity: "atividades",
      entityId: id,
    }),
    // 09/11/2026: os documentos pelo WhatsApp; a falha so marca o bloco.
    fetchDocumentosDoContato(supabase, active.clinicId, id).catch(() => null),
  ]);
  // A RLS ja recorta por clinica: sem linha, para esta pessoa a ficha nao
  // existe.
  if (!ficha) {
    notFound();
  }

  const agora = new Date();
  const hojeNaClinica = diaCivil(active.timezone, agora);
  const agregados = agregadosDeConsultas(ficha.consultas, agora);
  // O saldo conta so pacote dentro da validade, no DIA CIVIL da clinica, do
  // mesmo jeito que a RPC da lista conta e que o bloco de pacotes mostra.
  const saldoSessoes = saldoDeSessoes(ficha.pacotes, hojeNaClinica);

  const etiquetas = etiquetasDoPaciente(
    {
      ...agregados,
      saldo_sessoes: saldoSessoes,
      insurance_id: ficha.contato.insurance?.id ?? null,
      profissionais_ids: [],
    },
    agora,
  );

  const nomeDoProcedimento = new Map(
    catalogo.procedimentos.map((procedimento) => [
      procedimento.id,
      procedimento.name,
    ]),
  );
  // So pacote ativo e com procedimentos vai a venda (o banco recusa vender
  // desativado ou vazio). O total cadastrado separa "nenhum pacote
  // cadastrado" de "todos desativados". A venda escolhe pelo nome e mostra
  // os procedimentos com as sessoes de cada um.
  const pacotesDoCatalogo: PacoteVendavel[] = catalogo.pacotes
    .filter((pacote) => pacote.active && pacote.itens.length > 0)
    .map((pacote) => ({
      id: pacote.id,
      nome: pacote.name,
      price_cents: pacote.price_cents,
      validity_days: pacote.validity_days,
      itens: pacote.itens.map((item) => ({
        procedure_id: item.procedure_id,
        nome:
          nomeDoProcedimento.get(item.procedure_id) ?? "Procedimento removido",
        sessions: item.sessions,
      })),
    }));
  // Venda que alguma consulta ja descontou: nao se cancela (a consulta
  // guarda a venda e o item que usou), so se ajusta.
  const saldosQueJaDescontaram = vendasQueJaDescontaram(
    ficha.consultas,
    ficha.pacotes,
  );

  const papel = active.role;
  // Profissional so enxerga as consultas da propria agenda (RLS de
  // appointment): a ficha diz isso em vez de apresentar historico parcial
  // como completo (achado 72).
  const soDaSuaAgenda = papel === "profissional";
  const podeEditar = canEdit(papel, "leads_pacientes");
  const dica =
    permissionHint(papel, "leads_pacientes") ??
    "Seu perfil não pode editar leads e pacientes";
  const podeAgendar = canEdit(papel, "agenda");
  const dicaAgendar =
    permissionHint(papel, "agenda") ?? "Seu perfil não pode alterar a agenda";
  const podeEsperar = canEdit(papel, "confirmacoes_espera");
  // A dica so aparece sem permissao, e ai o permissionHint do modulo falaria
  // em "confirmacoes": a acao e de lista de espera, a frase diz isso.
  const dicaEsperar = "Seu perfil não pode alterar a lista de espera";
  const t = createT(active.labels);

  return (
    <div className="flex w-full flex-col gap-4 p-6">
      <Button variant="ghost" className="-ml-2.5 w-fit" asChild>
        <Link href="/pacientes">
          <ArrowLeft aria-hidden />
          Voltar para {t("paciente", { plural: true })}
        </Link>
      </Button>

      <CabecalhoPaciente
        contato={ficha.contato}
        etiquetas={etiquetas}
        acoes={
          <AcoesPaciente
            clinicId={active.clinicId}
            contactId={ficha.contato.id}
            nome={ficha.contato.name}
            telefone={ficha.contato.phone_e164}
            conversationId={ficha.conversationId}
            podeAgendar={podeAgendar}
            dicaAgendar={dicaAgendar}
            podeEsperar={podeEsperar}
            dicaEsperar={dicaEsperar}
            // "Iniciar conversa" (20/10/2026): Atendimento e pacientes
            // editaveis, e a autorizacao vigente (a linha mais recente
            // ativa); a Server Action confere tudo de novo.
            podeIniciarConversa={podeIniciarConversa(papel)}
            dicaIniciarConversa={dicaParaIniciarConversa(papel) ?? ""}
            autorizado={
              ficha.consentimento !== null &&
              ficha.consentimento.revoked_at === null
            }
            soDaSuaAgenda={soDaSuaAgenda}
          />
        }
      />
      <AvisoCelular />
      {soDaSuaAgenda ? (
        <Aviso tom="info" role="note">
          Você vê só as consultas da sua agenda.
        </Aviso>
      ) : null}
      <IndicadoresPaciente
        indicadores={indicadoresDe(agregados)}
        soDaSuaAgenda={soDaSuaAgenda}
      />

      {/* Coluna larga: o cadastro, as consultas e os pacotes; a estreita, o
          que se consulta de relance (01/12/2026, pedido do dono). */}
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_380px]">
        <div className="grid min-w-0 gap-4">
          <DadosCadastrais
            contato={ficha.contato}
            convenios={catalogo.convenios.map((convenio) => ({
              id: convenio.id,
              name: convenio.name,
            }))}
            podeEditar={podeEditar}
            dica={dica}
          />
          <LinhaDoTempo
            consultas={ficha.consultas}
            timezone={active.timezone}
            contactId={ficha.contato.id}
            podeAgendar={podeAgendar}
            dicaAgendar={dicaAgendar}
            soDaSuaAgenda={soDaSuaAgenda}
          />
          <PacotesPaciente
            contactId={ficha.contato.id}
            pacotes={ficha.pacotes}
            pacotesDoCatalogo={pacotesDoCatalogo}
            pacotesCadastrados={catalogo.pacotes.length}
            saldosQueJaDescontaram={saldosQueJaDescontaram}
            hojeNaClinica={hojeNaClinica}
            podeEditar={podeEditar}
            dica={dica}
            podeCancelarVenda={papel === "admin" || papel === "gestor"}
            dicaCancelarVenda="Só administrador e gestor cancelam venda de pacote"
          />
        </div>
        <div className="grid min-w-0 gap-4">
          <AtividadesDaFicha
            clinicId={active.clinicId}
            contato={{
              id: ficha.contato.id,
              nome: ficha.contato.name,
              telefone: ficha.contato.phone_e164,
            }}
            atividades={atividades}
            equipe={equipe}
            timezone={active.timezone}
            podeEditar={podeEditar}
            dica={dica}
            agoraInicial={agora.toISOString()}
          />
          <AutorizacaoMensagens
            contactId={ficha.contato.id}
            consentimento={ficha.consentimento}
            timezone={active.timezone}
            podeEditar={podeEditar}
            dica={dica}
          />
          <OrigemPaciente contato={ficha.contato} timezone={active.timezone} />
          <DocumentosDoPaciente
            documentos={documentos}
            timezone={active.timezone}
          />
        </div>
      </div>
    </div>
  );
}
