-- ---------------------------------------------------------------------------
-- O passo de regua so entra em regua da propria clinica
-- ---------------------------------------------------------------------------
-- Achado da revisao de seguranca de 10/12/2026 (gravidade media), corrigido
-- com o ok do dono no mesmo dia.
--
-- O QUE ESTAVA ABERTO: cadence_step tem clinic_id e cadence_id, e a chave
-- estrangeira so conferia cadence_id. A policy "gestao escreve passos"
-- confere a clinica DA LINHA. Um administrador ou gestor da clinica A que
-- soubesse o id de uma regua da clinica B gravava, pela API, um passo com
-- clinic_id = A e cadence_id = regua de B. O planejador (planejar_reguas)
-- junta o passo pela regua, entao o texto dele sairia para os pacientes de B,
-- e a equipe de B nao veria o passo (a RLS filtra pelo clinic_id do passo).
-- Em 10/12/2026 havia 0 passos nessa situacao (12 reguas, 27 passos).
--
-- O QUE MUDA: a chave estrangeira passa a levar a clinica junto. O banco
-- recusa (23503) o passo cuja clinica nao e a da regua. A chave antiga, so
-- pela regua, continua (as duas apagam o passo junto com a regua).
--
-- ROLLBACK (manual):
--   alter table public.cadence_step drop constraint cadence_step_regua_da_mesma_clinica;
--   alter table public.cadence drop constraint cadence_id_clinic_id_key;

alter table public.cadence
  add constraint cadence_id_clinic_id_key unique (id, clinic_id);

alter table public.cadence_step
  add constraint cadence_step_regua_da_mesma_clinica
  foreign key (cadence_id, clinic_id)
  references public.cadence (id, clinic_id)
  on delete cascade;
