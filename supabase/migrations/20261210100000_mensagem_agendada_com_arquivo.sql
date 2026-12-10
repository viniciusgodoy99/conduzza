-- ---------------------------------------------------------------------------
-- Mensagem agendada com arquivo (audio, foto, PDF ou video)
-- ---------------------------------------------------------------------------
-- Pedido da clinica levado pelo Victor (reuniao de novembro de 2026: "poder
-- programar uma mensagem em audio, so gravar um audio e programar") e
-- aprovado pelo dono em 10/12/2026 ("Faca").
--
-- O QUE MUDA:
-- 1. mensagem_agendada ganha midia_tipo, midia_mime e midia_nome (um arquivo
--    por agendada). O arquivo fica no balde midia-conversas, em
--    <clinic_id>/<id da agendada>: o caminho nao e gravado, sai do id. No
--    envio, a mensagem nasce com o MESMO id, entao a policy de leitura do
--    balde (segundo segmento = message.id), a rota de midia e o apagar valem
--    sem excecao nova. Ate o envio, ninguem le o arquivo.
-- 2. O CHECK texto_enquanto_vale aceita a agendada so com arquivo (audio nao
--    tem legenda).
-- 3. proteger_mensagem_agendada: com arquivo, o texto e a legenda (opcional,
--    ate 1024), e a sessao nao muda as tres colunas do arquivo. A funcao foi
--    tirada da producao (pg_get_functiondef) em 10/12/2026 e so os trechos
--    marcados com [arquivo] mudaram.
--
-- O arquivo da agendada que nao vai mais sair (excluida ou dispensada) e
-- apagado pelo motor (limparArquivosDeAgendadas, lib/jobs/mensagem-agendada.ts),
-- que depois zera as tres colunas: o banco nao apaga arquivo do Storage.
--
-- ORDEM: esta migration ANTES do codigo (o codigo novo le as colunas). O
-- codigo antigo nao conhece as colunas e segue funcionando.
--
-- ROLLBACK (manual): reaplicar o corpo anterior de proteger_mensagem_agendada
-- (supabase/operacao/rollback/20261210100000-proteger_mensagem_agendada-anterior.sql);
-- recriar texto_enquanto_vale como
-- check (texto is not null or situacao not in ('agendada', 'enviando')), o
-- que exige nenhuma agendada viva so com arquivo; drop das tres colunas.

alter table public.mensagem_agendada
  add column midia_tipo text,
  add column midia_mime text,
  add column midia_nome text;

comment on column public.mensagem_agendada.midia_tipo is
  'O arquivo que sai junto (image, audio, ptt, video, document). O arquivo fica em midia-conversas/<clinic_id>/<id>.';

alter table public.mensagem_agendada
  add constraint midia_da_agendada check (
    (midia_tipo is null and midia_mime is null and midia_nome is null)
    or (
      midia_tipo in ('image', 'audio', 'ptt', 'video', 'document')
      and midia_mime is not null
      and char_length(midia_mime) between 3 and 100
      and (midia_nome is null or char_length(midia_nome) between 1 and 255)
    )
  );

alter table public.mensagem_agendada
  drop constraint texto_enquanto_vale;
alter table public.mensagem_agendada
  add constraint texto_enquanto_vale check (
    texto is not null
    or midia_tipo is not null
    or situacao not in ('agendada', 'enviando')
  );

CREATE OR REPLACE FUNCTION public.proteger_mensagem_agendada()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid uuid := auth.uid();
  v_fuso text;
  v_hoje date;
  v_excluir boolean;
  v_dispensar boolean;
  v_editar boolean;
  v_so_fk public.mensagem_agendada;
  -- Teto de agendadas ativas por contato (A5, padrao assumido; o dono pode
  -- trocar). Espelho: TETO_DE_AGENDADAS_POR_CONTATO.
  v_teto constant integer := 10;
begin
  -- Motor, executor, remover_numero e revogacao (sem sessao ou pela GUC).
  if v_uid is null
     or coalesce(current_setting('conduzza.agendada_pelo_sistema', true), '') = 'sim' then
    new.updated_at := now();
    return new;
  end if;

  -- ON DELETE SET NULL de conversa, job, mensagem ou atividade apagada: a
  -- cascata roda dentro do gatilho da FK (profundidade > 1) com a sessao de
  -- quem apagou. Passa so quando a unica mudanca e a FK virando nula.
  if tg_op = 'UPDATE' and pg_trigger_depth() > 1 then
    v_so_fk := new;
    if new.conversation_id is null then v_so_fk.conversation_id := old.conversation_id; end if;
    if new.job_id is null then v_so_fk.job_id := old.job_id; end if;
    if new.message_id is null then v_so_fk.message_id := old.message_id; end if;
    if new.atividade_id is null then v_so_fk.atividade_id := old.atividade_id; end if;
    if v_so_fk is not distinct from old then
      new.updated_at := now();
      return new;
    end if;
  end if;

  new.updated_at := now();
  select coalesce(c.timezone, 'America/Fortaleza') into v_fuso
    from public.clinic c where c.id = new.clinic_id;
  v_fuso := coalesce(v_fuso, 'America/Fortaleza');
  v_hoje := (now() at time zone v_fuso)::date;

  if tg_op = 'INSERT' then
    -- Autoria e estado inicial: sempre do banco, nunca do cliente.
    new.criada_por := v_uid;
    new.criada_em := now();
    new.situacao := 'agendada';
    new.motivo := null;
    new.job_id := null;
    new.message_id := null;
    new.atividade_id := null;
    new.enviada_em := null;
    new.encerrada_em := null;
    new.editada_por := null;
    new.editada_em := null;
    new.cancelada_por := null;
    new.cancelada_em := null;
    new.dispensada_por := null;
    new.dispensada_em := null;
    -- Primeiro a permissao: quem nao escreve nesta clinica nao aprende nada
    -- sobre numero, conversa ou autorizacao dela pelas mensagens abaixo (o
    -- gatilho roda antes do WITH CHECK da policy).
    if not public.user_can_write(new.clinic_id) then
      raise exception 'Sem permissão para agendar mensagens nesta clínica.'
        using errcode = '42501';
    end if;
    -- [arquivo] com arquivo, o texto e a legenda: opcional e ate 1024.
    if new.midia_tipo is null then
      if new.texto is null or char_length(btrim(new.texto)) not between 1 and 4096 then
        raise exception 'Escreva a mensagem (até 4096 caracteres).'
          using errcode = '23514';
      end if;
    elsif new.texto is not null and char_length(btrim(new.texto)) not between 1 and 1024 then
      raise exception 'A legenda ficou longa demais.'
        using errcode = '23514';
    end if;
    if new.enviar_em <= now() then
      raise exception 'Essa hora já passou. Escolha outra.'
        using errcode = '23514';
    end if;
    if (new.enviar_em at time zone v_fuso)::date > (v_hoje + interval '1 year')::date then
      raise exception 'Mais de 1 ano à frente não dá para agendar.'
        using errcode = '23514';
    end if;
    if not exists (
      select 1 from public.whatsapp_account w
       where w.id = new.whatsapp_account_id
         and w.clinic_id = new.clinic_id
         and w.removido_em is null
    ) then
      raise exception 'O número desta conversa foi removido. Não dá para agendar por ele.'
        using errcode = '23514';
    end if;
    if not exists (
      select 1 from public.conversation c
       where c.id = new.conversation_id
         and c.clinic_id = new.clinic_id
         and c.contact_id = new.contact_id
         and c.whatsapp_account_id = new.whatsapp_account_id
         and c.status = 'em_atendimento'
         and c.assignee_user_id = v_uid
    ) then
      raise exception 'Assuma a conversa antes de agendar.'
        using errcode = '42501';
    end if;
    if public.consentimento_vigente(new.clinic_id, new.contact_id, 'whatsapp') is not true then
      raise exception 'Este contato não autorizou receber mensagens. Registre a autorização na ficha antes de agendar.'
        using errcode = '23514';
    end if;
    -- Teto com trava por contato: duas insercoes simultaneas do mesmo
    -- contato (duas abas, dois numeros) contam uma depois da outra. A
    -- contagem roda depois da espera, com snapshot novo (READ COMMITTED), e
    -- ve a linha que a outra ja gravou. Dura so ate o fim da transacao.
    perform pg_advisory_xact_lock(
      hashtextextended('mensagem_agendada:' || new.contact_id::text, 0)
    );
    if (
      select count(*) from public.mensagem_agendada a
       where a.clinic_id = new.clinic_id
         and a.contact_id = new.contact_id
         and a.situacao = 'agendada'
    ) >= v_teto then
      raise exception 'Este contato já tem muitas mensagens agendadas. Exclua uma antes de agendar outra.'
        using errcode = '23514';
    end if;
    return new;
  end if;

  -- UPDATE pela sessao: so texto, hora, exclusao e dispensa.
  if (new.id, new.clinic_id, new.contact_id, new.whatsapp_account_id,
      new.conversation_id, new.criada_por, new.criada_em, new.job_id,
      new.message_id, new.atividade_id, new.enviada_em, new.encerrada_em,
      new.motivo,
      -- [arquivo] o arquivo nao muda pela sessao (so o motor limpa).
      new.midia_tipo, new.midia_mime, new.midia_nome)
     is distinct from
     (old.id, old.clinic_id, old.contact_id, old.whatsapp_account_id,
      old.conversation_id, old.criada_por, old.criada_em, old.job_id,
      old.message_id, old.atividade_id, old.enviada_em, old.encerrada_em,
      old.motivo,
      old.midia_tipo, old.midia_mime, old.midia_nome) then
    raise exception 'Só o texto, a hora, a exclusão e o dispensar mudam por aqui.'
      using errcode = '42501';
  end if;
  v_excluir := new.situacao is distinct from old.situacao;
  v_dispensar := old.dispensada_em is null and new.dispensada_em is not null;
  v_editar := new.texto is distinct from old.texto
              or new.enviar_em is distinct from old.enviar_em;
  -- Carimbos nunca vem do cliente.
  new.editada_por := old.editada_por;
  new.editada_em := old.editada_em;
  new.cancelada_por := old.cancelada_por;
  new.cancelada_em := old.cancelada_em;
  new.dispensada_por := old.dispensada_por;
  new.dispensada_em := old.dispensada_em;
  if v_excluir::int + v_dispensar::int + v_editar::int > 1 then
    raise exception 'Faça uma mudança de cada vez.'
      using errcode = '42501';
  end if;

  if v_excluir then
    if new.situacao <> 'cancelada' or old.situacao not in ('agendada', 'enviando') then
      raise exception 'Só dá para excluir uma mensagem agendada ou na fila para sair.'
        using errcode = '42501';
    end if;
    if old.situacao = 'enviando' then
      -- Atomico com o claim, que so reivindica 'pendente': ou o job e
      -- cancelado aqui, ou ja comecou a sair e a exclusao perde. A message
      -- do job que 'falhou' com codigo de falhas_sem_envio() certamente nao
      -- saiu (o job so voltou a 'pendente' para tentar de novo): cancela.
      -- Qualquer outra message (enviando, enviada, envio_incerto, codigo
      -- fora da lista ou nulo) pode ter chegado: a exclusao perde.
      update public.job_queue j
         set status = 'cancelado',
             last_error = 'cancelada_pela_clinica'
       where j.id = old.job_id
         and j.status = 'pendente'
         and not exists (
           select 1 from public.message m
            where m.job_id = j.id
              and not coalesce(
                m.delivery_status = 'falhou'
                  and m.error_code = any (public.falhas_sem_envio()),
                false)
         );
      if not found then
        raise exception 'Esta mensagem já começou a sair e não dá mais para excluir. Confira a conversa.'
          using errcode = 'CZ409';
      end if;
    end if;
    new.cancelada_por := v_uid;
    new.cancelada_em := now();
    new.encerrada_em := now();
    new.texto := null;
    return new;
  end if;

  if v_dispensar then
    if old.situacao not in ('nao_enviada', 'nao_confirmada') then
      raise exception 'Só uma mensagem que não saiu pode ser dispensada.'
        using errcode = '42501';
    end if;
    new.dispensada_por := v_uid;
    new.dispensada_em := now();
    new.texto := null;
    return new;
  end if;

  if v_editar then
    if old.situacao <> 'agendada' then
      raise exception 'Esta mensagem já começou a sair e a mudança não foi salva. Confira a conversa.'
        using errcode = 'CZ409';
    end if;
    -- A1: qualquer pessoa que escreve e ve a agendada (RLS) edita; ela passa
    -- a assinar.
    -- [arquivo] a mesma regra do INSERT.
    if new.midia_tipo is null then
      if new.texto is null or char_length(btrim(new.texto)) not between 1 and 4096 then
        raise exception 'Escreva a mensagem (até 4096 caracteres).'
          using errcode = '23514';
      end if;
    elsif new.texto is not null and char_length(btrim(new.texto)) not between 1 and 1024 then
      raise exception 'A legenda ficou longa demais.'
        using errcode = '23514';
    end if;
    if new.enviar_em is distinct from old.enviar_em then
      if new.enviar_em <= now() then
        raise exception 'Essa hora já passou. Escolha outra.'
          using errcode = '23514';
      end if;
      if (new.enviar_em at time zone v_fuso)::date > (v_hoje + interval '1 year')::date then
        raise exception 'Mais de 1 ano à frente não dá para agendar.'
          using errcode = '23514';
      end if;
    end if;
    new.editada_por := v_uid;
    new.editada_em := now();
  end if;
  return new;
end;
$function$;
