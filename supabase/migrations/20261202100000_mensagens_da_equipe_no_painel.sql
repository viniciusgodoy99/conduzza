-- Mensagens da equipe no Painel geral (pedido do dono de 02/12/2026: "queria
-- poder ver quantas mensagens enviadas pelo sistema, e quantas enviadas pelo
-- whatsapp. para saber se a clinica ta usando o sistema ou so no whatsapp").
--
-- Uma funcao nova, so de leitura, ao lado de painel_cs_das_clinicas (que NAO
-- muda): por clinica, nos ultimos 30 dias, as mensagens de saida escritas por
-- uma PESSOA da equipe:
--   pelo_sistema  = author 'usuario', fora do celular, sem nota interna
--                   (digitadas no Atendimento do Conduzza);
--   pelo_whatsapp = author 'usuario' com pelo_celular (digitadas direto no
--                   WhatsApp do numero pareado: celular, WhatsApp Web).
-- Nao contam a IA, as automaticas do sistema (reguas, avisos) nem a resposta
-- automatica do app WhatsApp Business (author 'sistema' com pelo_celular).
--
-- SO CONTAGENS: nenhum conteudo, nome ou telefone de paciente sai daqui.
-- Mesma guarda e mesmas clinicas de painel_cs_das_clinicas() (sem as
-- e_de_teste das suites). Clinica a clinica (LATERAL), pelo indice
-- message_clinic_created_idx (clinic_id, created_at), como as falhas de envio
-- do painel.
--
-- Zero ALTER: nenhuma tabela muda e nenhuma linha e gravada.
--
-- Rollback:
--   drop function if exists public.mensagens_da_equipe_no_painel();

create function public.mensagens_da_equipe_no_painel()
returns table (clinic_id uuid, pelo_sistema bigint, pelo_whatsapp bigint)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  -- So a equipe Conduzza (super admin), a service role e o SQL editor (a
  -- guarda de painel_cs_das_clinicas).
  if auth.uid() is null then
    if coalesce(auth.role(), 'service_role') <> 'service_role' then
      raise exception using errcode = '42501',
        message = 'Somente a equipe do Conduzza vê o painel geral.';
    end if;
  elsif not public.is_product_admin() then
    raise exception using errcode = '42501',
      message = 'Somente a equipe do Conduzza vê o painel geral.';
  end if;

  return query
  select c.id,
         x.pelo_sistema,
         x.pelo_whatsapp
    from public.clinic c
    cross join lateral (
      select count(*) filter (where not m.pelo_celular and not m.is_internal_note) as pelo_sistema,
             count(*) filter (where m.pelo_celular) as pelo_whatsapp
        from public.message m
       where m.clinic_id = c.id
         and m.created_at >= now() - interval '30 days'
         and m.direction = 'saida'
         and m.author = 'usuario'
    ) x
   where not c.e_de_teste;
end;
$$;

revoke all on function public.mensagens_da_equipe_no_painel() from public, anon;
grant execute on function public.mensagens_da_equipe_no_painel() to authenticated, service_role;

comment on function public.mensagens_da_equipe_no_painel() is
  'Painel geral (02/12/2026): por clinica (sem as e_de_teste), nos ultimos 30 dias, as mensagens de saida escritas por pessoa da equipe (author usuario): pelo_sistema (fora do celular, sem nota interna) e pelo_whatsapp (pelo_celular). Sem IA, automaticas e resposta automatica do app. So contagens. So super admin, service role e SQL editor (42501). Migration 20261202100000.';
