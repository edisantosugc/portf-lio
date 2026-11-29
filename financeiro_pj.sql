-- =====================================================================
-- FINANCEIRO PJ: fonte de renda nos ganhos + lista de marcas/plataformas
-- de afiliação. Só ADICIONA coisas: nenhum lançamento é alterado, e os
-- ganhos manuais antigos ficam SEM fonte (você classifica no painel).
-- Cole no SQL Editor do Supabase (aba nova) e clique em "Run".
-- =====================================================================

-- 1) Marcas/plataformas de afiliação (lista que você escolhe e pode aumentar)
create table if not exists public.painel_negocio_plataformas (
  id uuid primary key default gen_random_uuid(),
  nome text not null,
  cliente_id uuid references public.painel_clientes(id) on delete set null, -- mesma marca do cadastro de Clientes (logo)
  created_at timestamptz not null default now()
);
create unique index if not exists idx_negocio_plataformas_nome on public.painel_negocio_plataformas (lower(nome));

alter table public.painel_negocio_plataformas enable row level security;
drop policy if exists "Usuaria autenticada ve plataformas" on public.painel_negocio_plataformas;
create policy "Usuaria autenticada ve plataformas"
  on public.painel_negocio_plataformas for all to authenticated using (true) with check (true);
drop policy if exists "Gustavo bloqueado" on public.painel_negocio_plataformas;
create policy "Gustavo bloqueado" on public.painel_negocio_plataformas
  as restrictive for all to authenticated
  using (not public.eh_conta_gustavo()) with check (not public.eh_conta_gustavo());
grant select, insert, update, delete on public.painel_negocio_plataformas to authenticated;

insert into public.painel_negocio_plataformas (nome) values
  ('Shopee'), ('Shein'), ('TikTok Shop'), ('Galant'), ('Saint Germain'), ('Doutor Lava Tudo')
on conflict do nothing;

-- 2) Ganhos: fonte de renda (afiliacao | app | mentoria | ugc | influ), marca/plataforma e tipo de venda do app
alter table public.negocio_lancamentos add column if not exists fonte text;
alter table public.negocio_lancamentos add column if not exists plataforma_id uuid
  references public.painel_negocio_plataformas(id) on delete set null;
alter table public.negocio_lancamentos add column if not exists app_tipo_venda text; -- pronto | app_mentoria

NOTIFY pgrst, 'reload schema';

select 'Financeiro PJ: banco pronto ✓' as resultado,
       (select count(*) from public.painel_negocio_plataformas) as "Marcas/plataformas na lista";
