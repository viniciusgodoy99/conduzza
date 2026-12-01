-- ---------------------------------------------------------------------------
-- Prompt, modelo e raciocinio por clinica; carteirinha nos dados para
-- marcar; "Atendendo os contatos" pela aba, sem os requisitos (decisoes do
-- dono de 01/12/2026)
-- ---------------------------------------------------------------------------
-- O dono: "ter uma aba para ter o prompt do agente de IA ... o prompt e a
-- temperatura para ser escolhido e tambem o modelo"; "Administrador da
-- clinica tambem" edita; no lugar da temperatura, o nivel de raciocinio (os
-- dois modelos pensam antes de responder e a API recusa temperatura); "ter
-- tambem a possibilidade de dados para marcar a consulta ter a
-- carteirinha"; e, sobre "Atendendo os contatos", "Pode desconsiderar esses
-- 12 pre requisitos".
--
-- O QUE MUDA:
--   1. ai_agent_config ganha, versionadas como o resto (grava no rascunho,
--      vale ao publicar, volta no restaurar):
--      - prompt (text, nula = o texto padrao do codigo, TEXTO_FIXO_DO_AGENTE),
--        ate 60.000 caracteres;
--      - prompt_padrao_versao (a VERSAO_DO_PROMPT do padrao quando a clinica
--        editou: a tela avisa quando o padrao mudou depois);
--      - modelo (nula = o padrao do codigo; gpt-6.1-sol ou gpt-6-luna, os
--        dois com preco em llm_preco);
--      - esforco (nula = o padrao; low, medium ou high);
--      - exige_carteirinha (boolean, padrao falso): pede o numero da
--        carteirinha em toda consulta pelo convenio.
--      A sessao le as cinco (grant por coluna) e grava so exige_carteirinha
--      (pela policy do rascunho, administrador e gestor, como os exige_*).
--      prompt, modelo e esforco so pela RPC salvar_prompt_do_agente:
--      administrador ATIVO da clinica ou equipe Conduzza (o gestor nao).
--   2. agente_garantir_rascunho e restaurar_versao_do_agente copiam as
--      colunas novas (corpo de producao de 01/12/2026 + as linhas do marcador
--      [prompt e carteirinha]).
--   3. dados_que_faltam_para_marcar: com exige_carteirinha, falta a
--      carteirinha em toda consulta pelo convenio (alem do convenio ou do
--      procedimento que a exige, como antes). Particular nunca.
--   4. definir_liberacao_da_ia: numero_inteiro ("Atendendo os contatos")
--      deixa de exigir a equipe Conduzza e o checklist; o estado da clinica
--      acompanha o modo (teste <-> producao) na mesma transacao; ficam a
--      versao publicada e um numero ligado (P0001 sem_versao_publicada,
--      sem_numero_ligado). Sai o P0001 clinica_em_producao.
--   5. definir_numero_da_ia: o administrador liga numero tambem com a
--      clinica em producao.
--   6. definir_agente_da_clinica (Painel geral): producao sem conferir
--      requisitos_da_producao (que fica so como informacao).
--
-- TRAVAS (lock_timeout de 3 s): ACCESS EXCLUSIVE em ai_agent_config pelos
-- ADD COLUMN e CHECKs (colunas nulas ou com default constante, sem reescrever
-- a tabela), ate o commit. O resto e catalogo. Com a tabela ocupada por 3 s,
-- falha inteira (55P03) e nada e gravado: rodar de novo.
--
-- ORDEM DE PUBLICACAO: esta migration ANTES do codigo (o codigo novo le as
-- colunas; sem elas, 42703). Com a migration e o codigo de hoje nada muda:
-- as colunas nascem nulas/falsas e o codigo de hoje nao as le; as funcoes 4
-- a 6 so deixam passar o que antes era recusado.
--
-- ROLLBACK (manual): voltar o codigo; depois recriar os seis corpos de antes
-- (pg_get_functiondef de 01/12/2026, guardados no scratchpad da sessao e
-- nas migrations 20261109120000, 20261106130000, 20261110140000 e
-- 20261026100000) e tirar as colunas. SE PERDE: os prompts, modelos e
-- raciocinios escritos pelas clinicas e a escolha da carteirinha.
-- ---------------------------------------------------------------------------

set local lock_timeout = '3s';

-- ---------------------------------------------------------------------------
-- 1) As colunas, os CHECKs e os grants
-- ---------------------------------------------------------------------------

alter table public.ai_agent_config
  add column prompt text,
  add column prompt_padrao_versao text,
  add column modelo text,
  add column esforco text,
  add column exige_carteirinha boolean not null default false,
  add constraint ai_agent_config_prompt_valido check (
    prompt is null or char_length(btrim(prompt)) between 1 and 60000
  ),
  add constraint ai_agent_config_prompt_padrao_versao_valida check (
    prompt_padrao_versao is null or char_length(prompt_padrao_versao) <= 40
  ),
  add constraint ai_agent_config_modelo_valido check (
    modelo is null or modelo in ('gpt-6.1-sol', 'gpt-6-luna')
  ),
  add constraint ai_agent_config_esforco_valido check (
    esforco is null or esforco in ('low', 'medium', 'high')
  );

grant select (prompt, prompt_padrao_versao, modelo, esforco, exige_carteirinha),
      update (exige_carteirinha)
  on public.ai_agent_config to authenticated;

comment on column public.ai_agent_config.prompt is
  'O prompt do agente desta versao (decisao do dono de 01/12/2026): o texto que vai ao modelo antes dos blocos da clinica. Nulo: o padrao do codigo (TEXTO_FIXO_DO_AGENTE), que acompanha as melhorias. So pela RPC salvar_prompt_do_agente (administrador ativo ou equipe Conduzza). As travas do CFM ficam no filtro de saida, que nao depende dele.';
comment on column public.ai_agent_config.prompt_padrao_versao is
  'A VERSAO_DO_PROMPT do padrao quando a clinica escreveu o prompt: diferente da atual, a tela avisa que o padrao mudou. Nula com prompt nulo.';
comment on column public.ai_agent_config.modelo is
  'O modelo do agente desta versao (decisao do dono de 01/12/2026): gpt-6.1-sol ou gpt-6-luna (os dois com preco em llm_preco). Nulo: o padrao do codigo. O verificador e o classificador nao mudam.';
comment on column public.ai_agent_config.esforco is
  'O nivel de raciocinio do agente desta versao (reasoning.effort da OpenAI: low, medium ou high), no lugar da temperatura, que a API recusa com raciocinio. Nulo: o padrao do codigo.';
comment on column public.ai_agent_config.exige_carteirinha is
  'Decisao do dono de 01/12/2026: a IA pede o numero da carteirinha em toda consulta pelo convenio (dados_que_faltam_para_marcar), alem de quando o convenio ou o procedimento exige. Particular nunca.';

-- ---------------------------------------------------------------------------
-- 2) A RPC do prompt, do modelo e do raciocinio
-- ---------------------------------------------------------------------------

create function public.salvar_prompt_do_agente(
  p_clinic_id uuid,
  p_prompt text,
  p_prompt_padrao_versao text,
  p_modelo text,
  p_esforco text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_prompt text := nullif(btrim(p_prompt), '');
  v_id uuid;
begin
  if p_clinic_id is null then
    raise exception using errcode = '22004', message = 'Informe a clínica.';
  end if;
  -- Administrador ATIVO da clinica (com escrita) ou equipe Conduzza; sem
  -- sessao, so a service role e o SQL editor. O gestor nao (decisao do dono).
  if auth.uid() is null then
    if coalesce(auth.role(), 'service_role') <> 'service_role' then
      raise exception using errcode = '42501',
        message = 'Somente o administrador da clínica ou a equipe do Conduzza muda o prompt.';
    end if;
  elsif not (
    public.is_product_admin()
    or (public.user_has_role(p_clinic_id, array['admin'])
        and public.user_can_write(p_clinic_id))
  ) then
    raise exception using errcode = '42501',
      message = 'Somente o administrador da clínica ou a equipe do Conduzza muda o prompt.';
  end if;
  if char_length(v_prompt) > 60000 then
    raise exception using errcode = '22023',
      message = 'O prompt tem no máximo 60.000 caracteres.';
  end if;
  if p_modelo is not null and p_modelo not in ('gpt-6.1-sol', 'gpt-6-luna') then
    raise exception using errcode = '22023', message = 'Modelo inválido.';
  end if;
  if p_esforco is not null and p_esforco not in ('low', 'medium', 'high') then
    raise exception using errcode = '22023', message = 'Nível de raciocínio inválido.';
  end if;
  perform public.agente_exigir_fase_controlada(p_clinic_id);

  v_id := public.agente_garantir_rascunho(p_clinic_id);
  update public.ai_agent_config
     set prompt = v_prompt,
         prompt_padrao_versao = case when v_prompt is null then null
                                     else nullif(btrim(p_prompt_padrao_versao), '') end,
         modelo = p_modelo,
         esforco = p_esforco
   where id = v_id;

  -- Sem o texto: so que mudou.
  insert into public.audit_log (clinic_id, user_id, action, entity, entity_id)
  values (p_clinic_id, auth.uid(), 'editou_prompt_do_agente', 'ai_agent_config', v_id);
end;
$$;

revoke all on function public.salvar_prompt_do_agente(uuid, text, text, text, text)
  from public, anon, authenticated;
grant execute on function public.salvar_prompt_do_agente(uuid, text, text, text, text)
  to authenticated, service_role;

comment on function public.salvar_prompt_do_agente(uuid, text, text, text, text) is
  'Grava no rascunho do agente o prompt (vazio vira nulo, o padrao), a versao do padrao de quando foi escrito, o modelo e o nivel de raciocinio (nulos = os padroes do codigo). Administrador ativo com escrita ou equipe Conduzza (42501; o gestor nao); clinica da fase controlada ou e_de_teste (42501); prompt acima de 60.000, modelo ou raciocinio fora da lista: 22023. Grava audit_log sem o texto.';

-- ---------------------------------------------------------------------------
-- 3) As funcoes que mudam (corpos de producao de 01/12/2026 + marcadores
--    [prompt e carteirinha] e [producao pela aba])
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.agente_garantir_rascunho(p_clinic_id uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  v_id uuid;
  v_versao integer;
begin
  perform pg_advisory_xact_lock(
    hashtextextended('ai_agent_config:' || p_clinic_id::text, 0)
  );

  select a.id into v_id
    from public.ai_agent_config a
   where a.clinic_id = p_clinic_id
     and a.status = 'rascunho';
  if found then
    return v_id;
  end if;

  select coalesce(max(a.version), 0) + 1 into v_versao
    from public.ai_agent_config a
   where a.clinic_id = p_clinic_id;

  begin
    insert into public.ai_agent_config (
      clinic_id, version, agent_name, tone, use_emoji, greeting, closing,
      skills, operating_mode, fallback_minutes, operating_hours,
      escalation_rules, instrucoes
      -- [agenda da ia] inicio
      , agenda_antecedencia_horas, agenda_horizonte_dias
      -- [agenda da ia] fim
      -- [onda 2: publico da ia] inicio
      , publico_atendido
      -- [onda 2: publico da ia] fim
      -- [agendamento completo] inicio
      , exige_nome_completo, exige_nascimento, exige_cpf
      -- [agendamento completo] fim
      -- [remarcar e cancelar] inicio
      , cancelar_antecedencia_horas, remarcar_antecedencia_horas
      -- [remarcar e cancelar] fim
      -- [frase do assistente] inicio
      , frase_do_assistente
      -- [frase do assistente] fim
      -- [prompt e carteirinha] inicio
      , prompt, prompt_padrao_versao, modelo, esforco, exige_carteirinha
      -- [prompt e carteirinha] fim
    )
    select p_clinic_id, v_versao, a.agent_name, a.tone, a.use_emoji,
           a.greeting, a.closing, a.skills, a.operating_mode,
           a.fallback_minutes, a.operating_hours, a.escalation_rules,
           a.instrucoes
           -- [agenda da ia] inicio
           , a.agenda_antecedencia_horas, a.agenda_horizonte_dias
           -- [agenda da ia] fim
           -- [onda 2: publico da ia] inicio
           , a.publico_atendido
           -- [onda 2: publico da ia] fim
           -- [agendamento completo] inicio
           , a.exige_nome_completo, a.exige_nascimento, a.exige_cpf
           -- [agendamento completo] fim
           -- [remarcar e cancelar] inicio
           , a.cancelar_antecedencia_horas, a.remarcar_antecedencia_horas
           -- [remarcar e cancelar] fim
           -- [frase do assistente] inicio
           , a.frase_do_assistente
           -- [frase do assistente] fim
           -- [prompt e carteirinha] inicio
           , a.prompt, a.prompt_padrao_versao, a.modelo, a.esforco, a.exige_carteirinha
           -- [prompt e carteirinha] fim
      from public.ai_agent_config a
     where a.clinic_id = p_clinic_id
       and a.status = 'publicada'
     order by a.version desc
     limit 1
    returning id into v_id;

    if v_id is null then
      insert into public.ai_agent_config (clinic_id, version)
      values (p_clinic_id, v_versao)
      returning id into v_id;
    end if;
  exception when unique_violation then
    raise exception using errcode = 'CZ409',
      message = 'O agente de IA foi alterado ao mesmo tempo por outra pessoa. Tente de novo.';
  end;

  insert into public.audit_log (clinic_id, user_id, action, entity, entity_id)
  values (p_clinic_id, auth.uid(), 'criou_rascunho_do_agente', 'ai_agent_config', v_id);

  return v_id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.restaurar_versao_do_agente(p_clinic_id uuid, p_versao integer)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_origem public.ai_agent_config%rowtype;
  v_id uuid;
begin
  if p_clinic_id is null or p_versao is null then
    raise exception using errcode = '22004',
      message = 'Informe a clínica e a versão.';
  end if;
  perform public.agente_exigir_quem_configura(p_clinic_id);
  perform public.agente_exigir_fase_controlada(p_clinic_id);

  select * into v_origem
    from public.ai_agent_config a
   where a.clinic_id = p_clinic_id
     and a.version = p_versao
     and a.status = 'publicada';
  if not found then
    raise exception using errcode = 'P0002',
      message = 'Versão não encontrada.';
  end if;

  v_id := public.agente_garantir_rascunho(p_clinic_id);

  update public.ai_agent_config
     set agent_name = v_origem.agent_name,
         -- [agenda da ia] inicio
         agenda_antecedencia_horas = v_origem.agenda_antecedencia_horas,
         agenda_horizonte_dias = v_origem.agenda_horizonte_dias,
         -- [agenda da ia] fim
         -- [onda 2: publico da ia] inicio
         publico_atendido = v_origem.publico_atendido,
         -- [onda 2: publico da ia] fim
         -- [agendamento completo] inicio
         exige_nome_completo = v_origem.exige_nome_completo,
         exige_nascimento = v_origem.exige_nascimento,
         exige_cpf = v_origem.exige_cpf,
         -- [agendamento completo] fim
         -- [remarcar e cancelar] inicio
         cancelar_antecedencia_horas = v_origem.cancelar_antecedencia_horas,
         remarcar_antecedencia_horas = v_origem.remarcar_antecedencia_horas,
         -- [remarcar e cancelar] fim
         -- [frase do assistente] inicio
         frase_do_assistente = v_origem.frase_do_assistente,
         -- [frase do assistente] fim
         -- [prompt e carteirinha] inicio
         prompt = v_origem.prompt,
         prompt_padrao_versao = v_origem.prompt_padrao_versao,
         modelo = v_origem.modelo,
         esforco = v_origem.esforco,
         exige_carteirinha = v_origem.exige_carteirinha,
         -- [prompt e carteirinha] fim
         tone = v_origem.tone,
         use_emoji = v_origem.use_emoji,
         greeting = v_origem.greeting,
         closing = v_origem.closing,
         skills = v_origem.skills,
         operating_mode = v_origem.operating_mode,
         fallback_minutes = v_origem.fallback_minutes,
         operating_hours = v_origem.operating_hours,
         escalation_rules = v_origem.escalation_rules,
         instrucoes = v_origem.instrucoes
   where id = v_id;

  -- A base viva passa a valer como a congelada daquela versao, sem apagar
  -- nada: o item ativo que nao esta nela fica DESATIVADO (guardado, como a
  -- tela promete; os ja desativados ficam como estao), volta com a mesma id
  -- o que foi excluido, e o que esta nela fica com o texto dela e ativo.
  update public.knowledge_item k
     set active = false
   where k.clinic_id = p_clinic_id
     and k.active
     and not exists (
       select 1
         from jsonb_array_elements(v_origem.conhecimento) e
        where (e ->> 'id')::uuid = k.id
     );

  insert into public.knowledge_item as k (id, clinic_id, question, answer, active)
  select (e ->> 'id')::uuid, p_clinic_id, e ->> 'pergunta', e ->> 'resposta', true
    from jsonb_array_elements(v_origem.conhecimento) e
  on conflict (id) do update
     set question = excluded.question,
         answer = excluded.answer,
         active = true
   where k.clinic_id = excluded.clinic_id
     and (k.question, k.answer, k.active)
         is distinct from (excluded.question, excluded.answer, true);

  insert into public.audit_log (clinic_id, user_id, action, entity, entity_id)
  values (p_clinic_id, auth.uid(), 'restaurou_versao_do_agente', 'ai_agent_config', v_id);

  return v_id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.dados_que_faltam_para_marcar(p_clinic_id uuid, p_service_link_id uuid, p_nome_completo text, p_data_nascimento date, p_cpf text, p_carteirinha text, p_contato uuid DEFAULT NULL::uuid)
 RETURNS text[]
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
declare
  v_config record;
  v_vinculo record;
  v_faltam text[] := array[]::text[];
  -- [prompt e carteirinha] inicio
  v_exige_carteirinha boolean := false;
  -- [prompt e carteirinha] fim
begin
  -- A versao em uso e a ultima publicada (a mesma de conferir_horario_da_ia).
  select a.exige_nome_completo, a.exige_nascimento, a.exige_cpf,
         a.exige_carteirinha
    into v_config
    from public.ai_agent_config a
   where a.clinic_id = p_clinic_id
     and a.status = 'publicada'
   order by a.version desc
   limit 1;
  if found then
    if v_config.exige_nome_completo and p_nome_completo is null then
      v_faltam := array_append(v_faltam, 'nome_completo');
    end if;
    if v_config.exige_nascimento and p_data_nascimento is null then
      v_faltam := array_append(v_faltam, 'data_nascimento');
    end if;
    if v_config.exige_cpf and p_cpf is null then
      v_faltam := array_append(v_faltam, 'cpf');
    end if;
    -- [prompt e carteirinha] inicio
    v_exige_carteirinha := coalesce(v_config.exige_carteirinha, false);
    -- [prompt e carteirinha] fim
  end if;
  -- A carteirinha (D-6: so se a clinica ligar): so na consulta pelo
  -- convenio, quando o convenio tem "Carteirinha obrigatoria"
  -- (insurance.requires_card, o Cadastro de convenios) ou o procedimento tem
  -- o requisito carteirinha ativo para todos ou para esse convenio
  -- (procedure_requirement, o cadastro da AG1).
  if p_carteirinha is null and p_service_link_id is not null then
    select sl.procedure_id, sl.insurance_id into v_vinculo
      from public.service_link sl
     where sl.id = p_service_link_id
       and sl.clinic_id = p_clinic_id;
    if found and v_vinculo.insurance_id is not null and (
      -- [prompt e carteirinha] Decisao do dono de 01/12/2026: a clinica
      -- pode pedir a carteirinha em toda consulta pelo convenio.
      v_exige_carteirinha
      or exists (
        select 1
          from public.insurance i
         where i.id = v_vinculo.insurance_id
           and i.clinic_id = p_clinic_id
           and i.requires_card
      )
      or exists (
        select 1
          from public.procedure_requirement q
         where q.clinic_id = p_clinic_id
           and q.procedure_id = v_vinculo.procedure_id
           and q.tipo = 'carteirinha'
           and q.ativo
           and (q.insurance_id is null or q.insurance_id = v_vinculo.insurance_id)
      )
    ) and not exists (
      -- [matriz de 06/11/2026] O cadastro ja tem o numero, deste convenio ou
      -- sem convenio (a regra de aplicar_dados_na_aprovacao): nao pede de novo.
      select 1
        from public.contact k
       where k.id = p_contato
         and k.clinic_id = p_clinic_id
         and nullif(btrim(k.insurance_card), '') is not null
         and (k.insurance_id is null or k.insurance_id = v_vinculo.insurance_id)
    ) then
      v_faltam := array_append(v_faltam, 'carteirinha');
    end if;
  end if;
  return v_faltam;
end;
$function$;

CREATE OR REPLACE FUNCTION public.definir_liberacao_da_ia(p_clinic_id uuid, p_liberada boolean, p_modo text DEFAULT NULL::text, p_motivo text DEFAULT NULL::text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_motivo text := nullif(btrim(p_motivo), '');
  -- [whatsapp so pela equipe] inicio
  v_modo_atual text;
  -- [whatsapp so pela equipe] fim
  -- [producao pela aba] inicio
  v_de_teste boolean;
  v_estado text;
  v_producao boolean;
  -- [producao pela aba] fim
begin
  perform public.ia_exigir_quem_libera(p_clinic_id);
  if p_clinic_id is null or p_liberada is null then
    raise exception using errcode = '22004',
      message = 'Informe a clínica e se a IA fica liberada.';
  end if;
  -- [onda 2: producao] inicio
  -- Onda 2 (M3): numero_inteiro (todos os contatos), que o gatilho
  -- ia_liberacao_so_na_lista so deixa em clinica em producao.
  if p_modo is not null and p_modo not in ('simulador', 'contatos', 'numero_inteiro') then
    raise exception using errcode = '22023',
      message = 'Modo inválido: use simulador, contatos ou numero_inteiro.';
  end if;
  -- [onda 2: producao] fim
  if char_length(v_motivo) > 500 then
    raise exception using errcode = '22023',
      message = 'O motivo tem no máximo 500 caracteres.';
  end if;
  if not exists (select 1 from public.clinic c where c.id = p_clinic_id) then
    raise exception using errcode = 'P0002',
      message = 'Clínica não encontrada.';
  end if;

  -- Trava a linha da clinica ate o commit (corrida com a sessao, secao 9 do E0).
  perform 1 from public.ia_liberacao l where l.clinic_id = p_clinic_id for update;

  select l.modo into v_modo_atual
    from public.ia_liberacao l
   where l.clinic_id = p_clinic_id;

  -- [producao pela aba] inicio
  -- Decisao do dono de 01/12/2026 ("Pode desconsiderar esses 12 pre
  -- requisitos"): "Atendendo os contatos" (numero_inteiro) liga e desliga
  -- pela aba, pelo administrador da clinica ou pela equipe Conduzza
  -- (ia_exigir_quem_libera, acima), sem o checklist da producao. O estado
  -- da clinica (ia_clinica_habilitada) acompanha o modo aqui mesmo: ligar
  -- numero_inteiro poe a clinica em producao ANTES da linha de liberacao (o
  -- gatilho ia_liberacao_so_na_lista exige), e qualquer outra escolha com a
  -- clinica em producao a devolve a teste (antes, P0001 clinica_em_producao).
  -- Fica o minimo para funcionar: uma versao publicada e um numero ligado
  -- ao assistente. Clinica e_de_teste nao tem estado (o gatilho a deixa
  -- passar) e nao muda de estado aqui.
  select c.e_de_teste into v_de_teste from public.clinic c where c.id = p_clinic_id;
  select h.estado into v_estado
    from public.ia_clinica_habilitada h
   where h.clinic_id = p_clinic_id
   for update;
  v_producao := p_liberada and coalesce(p_modo, v_modo_atual, '') = 'numero_inteiro';
  if v_producao then
    if not exists (
      select 1 from public.ai_agent_config a
       where a.clinic_id = p_clinic_id and a.status = 'publicada'
    ) then
      raise exception using errcode = 'P0001', message = 'sem_versao_publicada',
        hint = 'Publique o agente antes de atender os contatos.';
    end if;
    if not exists (
      select 1
        from public.ia_numero_liberado n
        join public.whatsapp_account w on w.id = n.whatsapp_account_id
       where n.clinic_id = p_clinic_id
         and n.ativo
         and w.clinic_id = p_clinic_id
         and w.removido_em is null
    ) then
      raise exception using errcode = 'P0001', message = 'sem_numero_ligado',
        hint = 'Ligue um número ao assistente antes de atender os contatos.';
    end if;
    if not v_de_teste and v_estado is distinct from 'producao' then
      if v_estado is distinct from 'teste' then
        -- So a partir de teste: a equipe Conduzza habilita o agente antes.
        raise exception using errcode = 'P0001', message = 'agente_nao_habilitado',
          hint = 'A equipe Conduzza habilita o agente desta clínica antes.';
      end if;
      update public.ia_clinica_habilitada h
         set estado = 'producao', alterado_em = now(), alterado_por = auth.uid(),
             motivo = coalesce(v_motivo, 'Ligado pela aba Agente de IA')
       where h.clinic_id = p_clinic_id;
      insert into public.audit_log (clinic_id, user_id, action, entity, entity_id, detalhes)
      values (p_clinic_id, auth.uid(), 'mudou_agente_da_clinica', 'ia_clinica_habilitada',
              p_clinic_id, jsonb_build_object('estado', 'producao', 'pela', 'aba'));
    end if;
  elsif v_estado = 'producao' then
    update public.ia_clinica_habilitada h
       set estado = 'teste', alterado_em = now(), alterado_por = auth.uid(),
           motivo = coalesce(v_motivo, 'Desligado pela aba Agente de IA')
     where h.clinic_id = p_clinic_id;
    insert into public.audit_log (clinic_id, user_id, action, entity, entity_id, detalhes)
    values (p_clinic_id, auth.uid(), 'mudou_agente_da_clinica', 'ia_clinica_habilitada',
            p_clinic_id, jsonb_build_object('estado', 'teste', 'pela', 'aba'));
  end if;
  -- [producao pela aba] fim

  -- UPDATE antes do INSERT (nunca upsert): o ON CONFLICT dispara o gatilho
  -- de INSERT (T3a) mesmo com a linha existente, e desligar tem de passar.
  update public.ia_liberacao l
     set liberada = p_liberada,
         modo = coalesce(p_modo, l.modo),
         motivo = v_motivo,
         alterado_por = auth.uid()
   where l.clinic_id = p_clinic_id;
  if not found then
    insert into public.ia_liberacao (clinic_id, modo, liberada, motivo, alterado_por)
    values (p_clinic_id, coalesce(p_modo, 'simulador'), p_liberada, v_motivo, auth.uid());
  end if;

  perform public.ia_desligar(array[p_clinic_id]);

  insert into public.audit_log (clinic_id, user_id, action, entity, entity_id)
  values (p_clinic_id, auth.uid(), 'editou', 'ia_liberacao', p_clinic_id);

  return p_liberada;
end;
$function$;

CREATE OR REPLACE FUNCTION public.definir_numero_da_ia(p_clinic_id uuid, p_whatsapp_account_id uuid, p_ativo boolean)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  perform public.ia_exigir_quem_libera(p_clinic_id);
  if p_clinic_id is null or p_whatsapp_account_id is null or p_ativo is null then
    raise exception using errcode = '22004',
      message = 'Informe a clínica, o número e se ele fica liberado.';
  end if;

  -- Trava a linha da clinica ate o commit (corrida com a sessao, secao 9 do E0).
  perform 1 from public.ia_liberacao l where l.clinic_id = p_clinic_id for update;

  -- [producao pela aba] Desde 01/12/2026 (decisao do dono), o
  -- administrador da clinica liga numero tambem com o assistente atendendo
  -- os contatos (ia_exigir_quem_libera, acima; o numero tem de ser da
  -- clinica e nao removido, gatilho ia_numero_liberado_coerente).

  -- [varios numeros] inicio
  -- Decisao do dono de 19/10/2026: a IA pode atender mais de um numero da
  -- mesma clinica. Ligar este numero NAO mexe nos outros (de 06/10 ate a
  -- decisao, ligar desligava os outros da clinica na mesma transacao). Cada
  -- numero liga e desliga sozinho, debaixo da mesma trava da clinica: duas
  -- chamadas ao mesmo tempo, cada uma ligando um numero, terminam com os
  -- dois ligados. Desligar devolve so as conversas DESTE numero
  -- (ia_desligar, abaixo, decide conversa a conversa pelo numero dela).
  -- [varios numeros] fim

  update public.ia_numero_liberado n
     set clinic_id = p_clinic_id,
         ativo = p_ativo,
         alterado_por = auth.uid()
   where n.whatsapp_account_id = p_whatsapp_account_id;
  if not found then
    insert into public.ia_numero_liberado (whatsapp_account_id, clinic_id, ativo, alterado_por)
    values (p_whatsapp_account_id, p_clinic_id, p_ativo, auth.uid());
  end if;

  perform public.ia_desligar(array[p_clinic_id]);

  insert into public.audit_log (clinic_id, user_id, action, entity, entity_id)
  values (p_clinic_id, auth.uid(), 'editou', 'ia_numero_liberado', p_whatsapp_account_id);

  return p_ativo;
end;
$function$;

CREATE OR REPLACE FUNCTION public.definir_agente_da_clinica(p_clinic_id uuid, p_estado text, p_motivo text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_motivo text := nullif(btrim(p_motivo), '');
  v_de_teste boolean;
begin
  -- So a equipe Conduzza (super admin), a service role e o SQL editor.
  perform public.ia_exigir_equipe_conduzza();
  if p_clinic_id is null or p_estado is null then
    raise exception using errcode = '22004',
      message = 'Informe a clínica e o estado do agente.';
  end if;
  -- [onda 2: producao] inicio
  if p_estado not in ('desligado', 'teste', 'producao') then
    raise exception using errcode = '22023', message = 'estado_invalido',
      hint = 'Use desligado, teste ou producao.';
  end if;
  -- [onda 2: producao] fim
  if char_length(v_motivo) > 300 then
    raise exception using errcode = '22023', message = 'motivo_invalido',
      hint = 'O motivo tem no máximo 300 caracteres.';
  end if;
  -- [onda 2: producao] inicio
  -- Producao: motivo obrigatorio, de 3 a 300 caracteres.
  if p_estado = 'producao' and coalesce(char_length(v_motivo), 0) < 3 then
    raise exception using errcode = '22023', message = 'motivo_invalido',
      hint = 'Para ligar a produção, o motivo tem de 3 a 300 caracteres.';
  end if;
  -- [onda 2: producao] fim
  select c.e_de_teste into v_de_teste from public.clinic c where c.id = p_clinic_id;
  if not found then
    raise exception using errcode = 'P0002', message = 'Clínica não encontrada.';
  end if;
  if v_de_teste then
    -- As suites automatizadas ligam a IA das clinicas e_de_teste pelo
    -- caminho delas (definir_liberacao_da_ia); elas nunca entram na lista.
    raise exception using errcode = 'P0001', message = 'clinica_de_teste';
  end if;
  -- [onda 2: producao] teste e producao recusam a conta suspensa
  if p_estado in ('teste', 'producao') and public.clinica_esta_suspensa(p_clinic_id) then
    raise exception using errcode = 'P0001', message = 'clinica_suspensa';
  end if;

  -- A mesma ordem de travas das definir_*_da_ia: a linha de liberacao
  -- primeiro, depois a do estado.
  perform 1 from public.ia_liberacao l where l.clinic_id = p_clinic_id for update;
  -- [producao pela aba] Decisao do dono de 01/12/2026: a producao nao
  -- confere mais os requisitos (requisitos_da_producao fica so como
  -- informacao no Painel geral). O minimo para funcionar (versao publicada
  -- e numero ligado) e conferido em definir_liberacao_da_ia.

  insert into public.ia_clinica_habilitada as h
    (clinic_id, estado, alterado_em, alterado_por, motivo)
  values (p_clinic_id, p_estado, now(), auth.uid(), v_motivo)
  on conflict (clinic_id) do update
     set estado = excluded.estado,
         alterado_em = excluded.alterado_em,
         alterado_por = excluded.alterado_por,
         motivo = excluded.motivo;

  if p_estado = 'teste' then
    -- A clinica acabou de entrar na lista: fica liberada em modo contatos
    -- (so os telefones da equipe) pelo caminho que ja existe.
    perform public.definir_liberacao_da_ia(p_clinic_id, true, 'contatos', v_motivo);
  -- [onda 2: producao] inicio
  elsif p_estado = 'producao' then
    -- O estado ja gravado (o gatilho ia_liberacao_so_na_lista ve a
    -- producao): liberada em numero_inteiro (todos os contatos, com o
    -- publico da versao publicada) pelo caminho que ja existe. De
    -- producao para teste e o ramo de cima: modo contatos e
    -- ia_desligar (as conversas de quem nao e telefone da equipe voltam
    -- para a equipe, sem mensagem ao paciente).
    perform public.definir_liberacao_da_ia(p_clinic_id, true, 'numero_inteiro', v_motivo);
  -- [onda 2: producao] fim
  else
    -- Fora da lista a IA ja nao atende; a linha de liberacao fica desligada
    -- (o gatilho ia_liberacao_so_na_lista deixa desligar sempre) e as
    -- conversas do agente voltam para a equipe.
    update public.ia_liberacao l
       set liberada = false,
           motivo = v_motivo,
           alterado_por = auth.uid()
     where l.clinic_id = p_clinic_id
       and l.liberada;
    perform public.ia_desligar(array[p_clinic_id]);
  end if;

  insert into public.audit_log (clinic_id, user_id, action, entity, entity_id, detalhes)
  values (p_clinic_id, auth.uid(), 'mudou_agente_da_clinica', 'ia_clinica_habilitada',
          p_clinic_id, jsonb_build_object('estado', p_estado, 'motivo', v_motivo));
end;
$function$;

comment on function public.agente_garantir_rascunho(uuid) is
  'Interna (sem guarda de papel). Trava a clinica (consultiva ai_agent_config:<clinica>) e devolve o rascunho; sem rascunho, cria um copiando a ultima publicada (inclusive instrucoes, antecedencia e horizonte da agenda, o publico atendido, os dados que a IA exige para marcar e a carteirinha, os prazos para cancelar e remarcar, a frase de assistente virtual, o prompt, o modelo e o raciocinio) ou os padroes, com version = max + 1, e grava audit_log criou_rascunho_do_agente. Corrida com um INSERT direto do sistema: CZ409.';

comment on function public.dados_que_faltam_para_marcar(uuid, uuid, text, date, text, text, uuid) is
  'Interna (nenhum papel da API executa): os dados que faltam para a IA marcar, em ordem (nome_completo, data_nascimento, cpf, carteirinha). Os tres primeiros pela ultima versao publicada (exige_nome_completo, exige_nascimento, exige_cpf; sem versao publicada, nenhum). A carteirinha so com vinculo de convenio e, nele, a versao publicada com exige_carteirinha (01/12/2026), o convenio com Carteirinha obrigatoria (insurance.requires_card) ou o requisito carteirinha ativo do procedimento para todos ou para esse convenio (procedure_requirement). Nulo = nao informado. Matriz de 06/11/2026: p_contato (nulo = como antes); a carteirinha nao falta com contact.insurance_card preenchido, se contact.insurance_id for o convenio do vinculo ou estiver vazio.';

comment on function public.definir_liberacao_da_ia(uuid, boolean, text, text) is
  'Liga ou desliga a IA da clinica e escolhe o modo (simulador, contatos ou numero_inteiro). Administrador ativo da clinica da fase controlada (ou e_de_teste), equipe Conduzza, service role ou SQL editor (ia_exigir_quem_libera, 42501). Desde 01/12/2026 (decisao do dono) numero_inteiro ("Atendendo os contatos") liga pela aba, sem os requisitos: so com versao publicada (P0001 sem_versao_publicada), um numero ligado ao assistente (P0001 sem_numero_ligado) e a clinica em teste (P0001 agente_nao_habilitado); o estado da clinica vai a producao na mesma transacao, e qualquer outra escolha com a clinica em producao a devolve a teste (trilha mudou_agente_da_clinica com pela = aba). Devolve as conversas que saem da IA (ia_desligar) e grava audit_log.';

comment on function public.definir_agente_da_clinica(uuid, text, text) is
  'O agente de IA da clinica: desligado, teste ou producao (onda 2). So super admin, service role e SQL editor (42501). Clinica e_de_teste: P0001 clinica_de_teste; teste ou producao em conta suspensa: P0001 clinica_suspensa. Teste: a clinica entra na lista e fica liberada em modo contatos. Producao: so com motivo (3 a 300; 22023 motivo_invalido), liberada em numero_inteiro; desde 01/12/2026 sem conferir requisitos_da_producao (decisao do dono), com o minimo de definir_liberacao_da_ia (versao publicada e numero ligado). Desligado: sai da lista, a liberacao fica desligada e as conversas do agente voltam para a equipe. Trilha mudou_agente_da_clinica {estado, motivo}.';
