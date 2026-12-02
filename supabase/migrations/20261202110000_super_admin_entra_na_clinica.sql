-- O super admin entra na clinica pelo Painel geral (pedido do dono de
-- 02/12/2026: "faça só com que o superadmin consiga entrar"; sem prazo, sem
-- faixa e sem as travas do Implementador, "depois possa ser que eu faça
-- isso").
--
-- O botao "Entrar na clínica" do detalhe chama entrar_na_clinica_pelo_painel:
-- a conta do super admin ganha um vinculo de administrador ATIVO na clinica
-- (ou o vinculo inativo volta a ativo), e a pessoa trabalha nela como
-- qualquer administrador. O resto do sistema ja trata o super admin com
-- vinculo (as contas antigas de antes de 03/11/2026): o menu da clinica
-- mostra o Painel geral, e o do painel, "Abrir a clínica".
--
-- Desde 03/11/2026 ("Conta propria so para o painel") tres gatilhos de
-- clinic_member barram isso. Cada um ganha a MESMA excecao, entre
-- "[entrada pelo painel] inicio" e "fim": a linha e da propria conta de quem
-- chama, quem chama e super admin e a marca conduzza.entrada_pelo_painel
-- esta ligada na transacao. So esta funcao liga a marca (set_config local),
-- e o PostgREST nao deixa o cliente rodar SQL. Fora disso, os gatilhos
-- ficam iguais byte a byte.
--   - impedir_vinculo_de_super_admin (CZSA1): o super admin com vinculo.
--   - proteger_papel_admin: so o administrador pleno cria administrador.
--   - impedir_auto_aprovacao: ninguem reativa o proprio acesso.
--
-- A entrada grava uma linha em audit_log (entrou_pelo_painel), como toda
-- mudanca de equipe. Nenhum dado de paciente.
--
-- Rollback: drop function public.entrar_na_clinica_pelo_painel(uuid); e os
-- tres gatilhos com os corpos anteriores (md5 do pg_get_functiondef em
-- 02/12/2026: impedir_vinculo_de_super_admin 9a7b9606d759d5cf183fcd04db475c7f,
-- da migration 20261103110000; proteger_papel_admin
-- b147bd3882c9c7d3db8bd6ab4c49178a, da 20261025110000; impedir_auto_aprovacao
-- b03492513adf2dae7114e4d9932adf10), ou seja, estes corpos sem o trecho
-- marcado. Os vinculos criados pela entrada continuam (tirar pela tela de
-- equipe da clinica).

-- ---------------------------------------------------------------------------
-- 1) Os tres gatilhos, com a excecao
-- ---------------------------------------------------------------------------

create or replace function public.impedir_vinculo_de_super_admin()
 returns trigger
 language plpgsql
 security definer
 set search_path to ''
as $function$
begin
  -- [entrada pelo painel] inicio
  if new.user_id = auth.uid()
     and current_setting('conduzza.entrada_pelo_painel', true) = 'sim'
     and public.is_product_admin()
  then
    return new;
  end if;
  -- [entrada pelo painel] fim

  -- A mesma pessoa, sem a linha passar a valer: segue (o que ja existe fica
  -- tolerado ate a limpeza: trocar o papel, tirar o acesso, o UPDATE que nao
  -- muda a situacao).
  if tg_op = 'UPDATE'
     and new.user_id = old.user_id
     and (new.status = old.status or new.status not in ('ativo', 'pendente'))
  then
    return new;
  end if;

  -- A mesma trava de impedir_super_admin_com_vinculo, por conta, ANTES de
  -- olhar product_admin: o vinculo e o product_admin da mesma conta, ao
  -- mesmo tempo, nunca passam os dois.
  perform pg_advisory_xact_lock(
    hashtextextended('super_admin_sem_clinica:' || new.user_id::text, 0)
  );

  if exists (select 1 from public.product_admin pa where pa.user_id = new.user_id) then
    raise exception using errcode = 'CZSA1',
      message = 'Esta conta é da equipe Conduzza e não entra em clínica.',
      hint = 'O super admin usa uma conta só para o painel. Para trabalhar numa clínica, use a conta normal.';
  end if;
  return new;
end;
$function$;

create or replace function public.proteger_papel_admin()
 returns trigger
 language plpgsql
 set search_path to 'public'
as $function$
declare
  v_clinic_id uuid;
begin
  if auth.uid() is null then
    return new;
  end if;
  -- [entrada pelo painel] inicio
  if new.user_id = auth.uid()
     and current_setting('conduzza.entrada_pelo_painel', true) = 'sim'
     and public.is_product_admin()
  then
    return new;
  end if;
  -- [entrada pelo painel] fim
  v_clinic_id := coalesce(old.clinic_id, new.clinic_id);
  if not exists (
    select 1 from clinic_member where clinic_id = v_clinic_id
  ) then
    return new;
  end if;
  -- [implementador] inicio
  -- Onda 5 (P18-2 do dono, 21/10/2026): so o administrador PLENO, sem a
  -- marca de implementador (era user_has_role(v_clinic_id,
  -- array['admin'])). O implementador (vinculo admin com a marca) fica
  -- como o gestor diante de administrador e de outro implementador.
  if public.user_e_admin_pleno(v_clinic_id) then
  -- [implementador] fim
    return new;
  end if;
  if new.role = 'admin' then
    raise exception 'Somente um administrador cria outro administrador.';
  end if;
  if tg_op = 'UPDATE' and old.role = 'admin' then
    raise exception 'Somente um administrador altera o acesso de outro administrador.';
  end if;
  return new;
end;
$function$;

create or replace function public.impedir_auto_aprovacao()
 returns trigger
 language plpgsql
 set search_path to 'public'
as $function$
begin
  -- [entrada pelo painel] inicio
  if new.user_id = auth.uid()
     and current_setting('conduzza.entrada_pelo_painel', true) = 'sim'
     and public.is_product_admin()
  then
    return new;
  end if;
  -- [entrada pelo painel] fim
  if new.user_id = auth.uid()
     and auth.uid() is not null
     and (new.role is distinct from old.role
          or new.status is distinct from old.status) then
    raise exception 'Você não pode alterar o próprio papel nem aprovar o próprio acesso.';
  end if;
  return new;
end;
$function$;

-- ---------------------------------------------------------------------------
-- 2) A entrada
-- ---------------------------------------------------------------------------

create function public.entrar_na_clinica_pelo_painel(p_clinic_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_status text;
  v_role text;
  v_existe boolean;
begin
  if auth.uid() is null or not public.is_product_admin() then
    raise exception using errcode = '42501',
      message = 'Somente a equipe do Conduzza entra na clínica pelo painel geral.';
  end if;
  if p_clinic_id is null then
    raise exception using errcode = '22004', message = 'Informe a clínica.';
  end if;
  if not exists (select 1 from public.clinic c where c.id = p_clinic_id) then
    raise exception using errcode = 'P0002', message = 'Clínica não encontrada.';
  end if;

  -- Trava por conta e clinica: dois cliques ao mesmo tempo nao brigam.
  perform pg_advisory_xact_lock(
    hashtextextended('entrada_pelo_painel:' || auth.uid()::text || ':' || p_clinic_id::text, 0)
  );

  select m.status, m.role into v_status, v_role
    from public.clinic_member m
   where m.clinic_id = p_clinic_id
     and m.user_id = auth.uid();
  v_existe := found;

  -- Ja e administrador ativo: so entra.
  if v_existe and v_status = 'ativo' and v_role = 'admin' then
    return;
  end if;

  perform set_config('conduzza.entrada_pelo_painel', 'sim', true);
  if v_existe then
    update public.clinic_member
       set status = 'ativo', role = 'admin'
     where clinic_id = p_clinic_id
       and user_id = auth.uid();
  else
    insert into public.clinic_member (clinic_id, user_id, role, status)
    values (p_clinic_id, auth.uid(), 'admin', 'ativo');
  end if;
  perform set_config('conduzza.entrada_pelo_painel', '', true);

  insert into public.audit_log (clinic_id, user_id, action, entity, entity_id)
  values (p_clinic_id, auth.uid(), 'entrou_pelo_painel', 'clinic_member', p_clinic_id);
end;
$$;

revoke all on function public.entrar_na_clinica_pelo_painel(uuid) from public, anon;
grant execute on function public.entrar_na_clinica_pelo_painel(uuid) to authenticated;

comment on function public.entrar_na_clinica_pelo_painel(uuid) is
  'O super admin entra na clinica pelo Painel geral (02/12/2026): vinculo de administrador ativo para a propria conta (cria, ou reativa o que existe), com a marca conduzza.entrada_pelo_painel que abre a excecao de impedir_vinculo_de_super_admin, proteger_papel_admin e impedir_auto_aprovacao so nesta transacao. Ja administrador ativo: nada muda. Trilha entrou_pelo_painel. So super admin (42501); 22004 sem clinica; P0002 clinica que nao existe. Migration 20261202110000.';
