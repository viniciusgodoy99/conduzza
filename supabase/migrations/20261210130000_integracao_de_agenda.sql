-- ---------------------------------------------------------------------------
-- Integracao com o sistema de agenda da clinica (Conceive e QuarkClinic)
-- ---------------------------------------------------------------------------
-- Pedido do dono de 10/12/2026 (reunioes com o Victor): uma aba Integracoes
-- em Configuracoes, com os dois sistemas, em que a clinica cola a credencial
-- e casa os cadastros. Esta e a primeira leva (conectar e casar); ler a
-- agenda de la e agendar por aqui vem nas proximas.
--
-- O QUE NASCE (nenhuma tabela existente muda):
-- 1. integracao_de_agenda: a integracao da clinica (uma por clinica), sem
--    segredo: qual sistema, a situacao do ultimo teste e quem conectou. Le
--    quem gerencia (admin e gestor). So o servidor escreve (a Server Action
--    testa a credencial antes de gravar).
-- 2. integracao_de_agenda_secret: a credencial (o token e as duas chaves do
--    QuarkClinic, ou o usuario e a senha do Conceive). RLS ligada e NENHUMA
--    policy de proposito: so a service role le e escreve (o contrato de
--    whatsapp_account_secret e de meta_ads_account_secret).
-- 3. integracao_de_agenda_vinculo: o cadastro daqui casado com o de la
--    (unidade, profissional, procedimento e convenio). A gestao le e escreve;
--    um gatilho confere que o cadastro daqui e da mesma clinica (a chave
--    aponta para quatro tabelas, entao nao cabe numa chave estrangeira).
--
-- Trocar de sistema ou desconectar apaga a linha de integracao_de_agenda, e
-- a credencial e os vinculos saem junto (on delete cascade): vinculo de um
-- sistema nao vale para o outro.
--
-- ROLLBACK (manual):
--   drop table public.integracao_de_agenda_vinculo;
--   drop table public.integracao_de_agenda_secret;
--   drop table public.integracao_de_agenda;
--   drop function public.conferir_vinculo_da_integracao();

create table public.integracao_de_agenda (
  clinic_id uuid primary key references public.clinic (id) on delete cascade,
  sistema text not null,
  situacao text not null default 'conectada',
  -- O que o sistema respondeu no teste (nome da instalacao), sem segredo.
  identificacao text,
  ultimo_teste_em timestamptz,
  -- Codigo curto do motivo (credencial_recusada, fora_do_ar...), nunca a
  -- frase do sistema, que pode citar paciente.
  ultimo_erro text,
  conectada_por uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint sistema_da_integracao check (sistema in ('quarkclinic', 'conceive')),
  constraint situacao_da_integracao check (situacao in ('conectada', 'com_erro')),
  constraint identificacao_da_integracao check (
    identificacao is null or char_length(identificacao) <= 200
  ),
  constraint ultimo_erro_da_integracao check (
    ultimo_erro is null or char_length(ultimo_erro) <= 60
  )
);

create trigger set_updated_at
  before update on public.integracao_de_agenda
  for each row execute function public.set_updated_at();

alter table public.integracao_de_agenda enable row level security;

create policy "gestao le a integracao de agenda"
  on public.integracao_de_agenda for select
  to authenticated
  using (public.user_has_role(clinic_id, array['admin', 'gestor']));

-- So leitura para a sessao: gravar e do servidor.
revoke insert, update, delete, truncate on public.integracao_de_agenda from authenticated, anon;
revoke all on public.integracao_de_agenda from anon;

create table public.integracao_de_agenda_secret (
  clinic_id uuid primary key
    references public.integracao_de_agenda (clinic_id) on delete cascade,
  -- shortcut: credencial em texto numa tabela sem policy, como os outros
  -- segredos do sistema; se a regra mudar, todos vao juntos para o Vault.
  credenciais jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger set_updated_at
  before update on public.integracao_de_agenda_secret
  for each row execute function public.set_updated_at();

alter table public.integracao_de_agenda_secret enable row level security;
revoke all on public.integracao_de_agenda_secret from authenticated, anon;

create table public.integracao_de_agenda_vinculo (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null
    references public.integracao_de_agenda (clinic_id) on delete cascade,
  tipo text not null,
  local_id uuid not null,
  externo_id text not null,
  externo_nome text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint tipo_do_vinculo check (
    tipo in ('unidade', 'profissional', 'procedimento', 'convenio')
  ),
  constraint externo_id_do_vinculo check (char_length(externo_id) between 1 and 100),
  constraint externo_nome_do_vinculo check (
    externo_nome is null or char_length(externo_nome) <= 200
  ),
  constraint um_vinculo_por_cadastro unique (clinic_id, tipo, local_id)
);

create trigger set_updated_at
  before update on public.integracao_de_agenda_vinculo
  for each row execute function public.set_updated_at();

-- O cadastro daqui e desta clinica? A policy confere a clinica da linha; sem
-- isto, quem gerencia a clinica A casaria um profissional da clinica B.
create function public.conferir_vinculo_da_integracao()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_existe boolean;
begin
  case new.tipo
    when 'unidade' then
      select exists (select 1 from public.unit x
                      where x.id = new.local_id and x.clinic_id = new.clinic_id) into v_existe;
    when 'profissional' then
      select exists (select 1 from public.professional x
                      where x.id = new.local_id and x.clinic_id = new.clinic_id) into v_existe;
    when 'procedimento' then
      select exists (select 1 from public.procedure x
                      where x.id = new.local_id and x.clinic_id = new.clinic_id) into v_existe;
    when 'convenio' then
      select exists (select 1 from public.insurance x
                      where x.id = new.local_id and x.clinic_id = new.clinic_id) into v_existe;
    else
      v_existe := false;
  end case;
  if not v_existe then
    raise exception using errcode = '23503',
      message = 'O cadastro escolhido não é desta clínica.';
  end if;
  return new;
end;
$$;

revoke execute on function public.conferir_vinculo_da_integracao() from public, anon, authenticated;

create trigger conferir_vinculo_da_integracao
  before insert or update of tipo, local_id, clinic_id
  on public.integracao_de_agenda_vinculo
  for each row execute function public.conferir_vinculo_da_integracao();

alter table public.integracao_de_agenda_vinculo enable row level security;

create policy "gestao le os vinculos da integracao"
  on public.integracao_de_agenda_vinculo for select
  to authenticated
  using (public.user_has_role(clinic_id, array['admin', 'gestor']));

create policy "gestao escreve os vinculos da integracao"
  on public.integracao_de_agenda_vinculo for all
  to authenticated
  using (public.user_has_role(clinic_id, array['admin', 'gestor']))
  with check (public.user_has_role(clinic_id, array['admin', 'gestor']));

revoke truncate on public.integracao_de_agenda_vinculo from authenticated;
revoke all on public.integracao_de_agenda_vinculo from anon;
