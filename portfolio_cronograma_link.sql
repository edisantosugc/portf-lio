-- =====================================================================
-- ATUALIZAÇÃO DO PORTFÓLIO: campo "Link do roteiro"
-- Só ACRESCENTA uma coluna na tabela portfolio_cronograma. Não apaga nada.
-- Pode rodar mais de uma vez sem problema.
-- =====================================================================
alter table public.portfolio_cronograma add column if not exists link_roteiro text;

alter table public.portfolio_cronograma drop constraint if exists portfolio_cronograma_link_roteiro_check;
alter table public.portfolio_cronograma add constraint portfolio_cronograma_link_roteiro_check
  check (link_roteiro is null or (link_roteiro ~* '^https://' and char_length(link_roteiro) <= 2000));

NOTIFY pgrst, 'reload schema';

select 'Link do roteiro: pronto ✓' as resultado;
