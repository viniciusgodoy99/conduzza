-- ---------------------------------------------------------------------------
-- O aplicativo da Conduzza na Meta (botao "Conectar com a Meta", F3)
-- ---------------------------------------------------------------------------
-- Decisao do dono de 15/12/2026: um aplicativo so, da Conduzza, lendo o gasto
-- dos anuncios de todas as clinicas pelo Login do Facebook para Empresas, no
-- lugar de cada clinica colar um token. O aplicativo tem tres dados: a
-- identificacao, a identificacao da configuracao do login e a chave secreta.
-- O dono nao quer variavel de ambiente (decisao de 17/11/2026), entao eles
-- ficam aqui, preenchidos pelo super admin no Painel geral.
--
-- O QUE NASCE (nenhuma tabela existente muda):
-- meta_app_da_plataforma: UMA linha so (id sempre true). E configuracao da
-- plataforma, nao dado de clinica, por isso nao tem clinic_id. RLS ligada e
-- NENHUMA policy de proposito, com revoke de anon e authenticated: so a
-- service role le e escreve, depois da guarda de super admin na Server
-- Action (o contrato de meta_ads_account_secret). A chave secreta nunca
-- volta para a tela.
--
-- O token que a clinica recebe ao conectar continua onde o token colado ja
-- mora (meta_ads_account_secret.insights_access_token): nada muda ali.
--
-- ROLLBACK (manual):
--   drop table public.meta_app_da_plataforma;

create table public.meta_app_da_plataforma (
  id boolean primary key default true,
  app_id text not null,
  login_config_id text not null,
  app_secret text not null,
  atualizado_por uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint meta_app_da_plataforma_uma_linha check (id),
  -- Os mesmos formatos que lib/integrations/meta/login.ts aceita.
  constraint meta_app_da_plataforma_app_id check (app_id ~ '^\d{5,32}$'),
  constraint meta_app_da_plataforma_config_id
    check (login_config_id ~ '^\d{5,32}$'),
  constraint meta_app_da_plataforma_segredo
    check (app_secret ~ '^[A-Za-z0-9]{16,128}$')
);

comment on table public.meta_app_da_plataforma is
  'Aplicativo da Conduzza na Meta (Conectar com a Meta). Uma linha. So a service role le e escreve.';

alter table public.meta_app_da_plataforma enable row level security;

revoke all on public.meta_app_da_plataforma from anon, authenticated;
