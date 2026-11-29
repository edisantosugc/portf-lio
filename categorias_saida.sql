-- =====================================================================
-- FINANCEIRO PJ: CATEGORIA DAS SAÍDAS (investimentos)
-- Só ADICIONA coisas. Saídas antigas ficam SEM categoria (você classifica
-- no painel). Assinaturas e custos de trabalho já têm categoria própria
-- ("Assinatura" e "Produto pra trabalho"), calculada pelo painel.
-- Cole no SQL Editor do Supabase (aba nova) e clique em "Run".
-- =====================================================================

create table if not exists public.painel_negocio_categorias_saida (
  id uuid primary key default gen_random_uuid(),
  nome text not null,
  created_at timestamptz not null default now()
);
create unique index if not exists idx_negocio_categorias_saida_nome on public.painel_negocio_categorias_saida (lower(nome));

alter table public.painel_negocio_categorias_saida enable row level security;
drop policy if exists "Usuaria autenticada ve categorias de saida" on public.painel_negocio_categorias_saida;
create policy "Usuaria autenticada ve categorias de saida"
  on public.painel_negocio_categorias_saida for all to authenticated using (true) with check (true);
drop policy if exists "Gustavo bloqueado" on public.painel_negocio_categorias_saida;
create policy "Gustavo bloqueado" on public.painel_negocio_categorias_saida
  as restrictive for all to authenticated
  using (not public.eh_conta_gustavo()) with check (not public.eh_conta_gustavo());
grant select, insert, update, delete on public.painel_negocio_categorias_saida to authenticated;

insert into public.painel_negocio_categorias_saida (nome) values
  ('Curso'), ('Mentoria'), ('Assinatura'), ('Equipamento'), ('Produto pra trabalho'), ('Outro')
on conflict do nothing;

alter table public.negocio_lancamentos add column if not exists categoria_saida text;

NOTIFY pgrst, 'reload schema';

select 'Categorias de saída: banco pronto ✓' as resultado,
       (select count(*) from public.painel_negocio_categorias_saida) as "Categorias",
       (select count(*) from public.negocio_lancamentos
         where tipo = 'investimento' and categoria is null and categoria_saida is null) as "Saídas antigas pra classificar";
