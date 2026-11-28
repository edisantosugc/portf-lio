-- =====================================================================
-- CUSTOS DO TRABALHO (compra do produto, frete, outro)
-- Só ADICIONA coisas: nada é apagado nem alterado nos dados que já existem.
-- Nenhum custo é criado sozinho nos trabalhos antigos.
-- Cole no SQL Editor do Supabase (aba nova) e clique em "Run".
-- =====================================================================

-- 1) Trabalho: "Teve custo neste trabalho?" (vazio = não respondido)
alter table public.painel_ugc_trabalhos add column if not exists teve_custo boolean;

-- 2) Financeiro UGC: categoria do lançamento + de qual trabalho ele veio
alter table public.negocio_lancamentos add column if not exists categoria text;
alter table public.negocio_lancamentos add column if not exists trabalho_id uuid
  references public.painel_ugc_trabalhos(id) on delete cascade;
create index if not exists idx_negocio_lancamentos_trabalho on public.negocio_lancamentos (trabalho_id);

-- 3) Custos de cada trabalho
create table if not exists public.painel_ugc_custos (
  id uuid primary key default gen_random_uuid(),
  trabalho_id uuid not null references public.painel_ugc_trabalhos(id) on delete cascade,
  tipo text not null default 'produto',          -- produto | frete | outro
  descricao text,
  valor numeric(12,2) not null default 0,
  data date not null default current_date,
  comprovante_url text,                          -- caminho no bucket privado documentos-juridicos
  comprovante_nome text,
  negocio_lancamento_id uuid references public.negocio_lancamentos(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists idx_painel_ugc_custos_trabalho on public.painel_ugc_custos (trabalho_id);

alter table public.painel_ugc_custos enable row level security;
drop policy if exists "Usuaria autenticada ve custos" on public.painel_ugc_custos;
create policy "Usuaria autenticada ve custos"
  on public.painel_ugc_custos for all to authenticated using (true) with check (true);
drop policy if exists "Gustavo bloqueado" on public.painel_ugc_custos;
create policy "Gustavo bloqueado" on public.painel_ugc_custos
  as restrictive for all to authenticated
  using (not public.eh_conta_gustavo()) with check (not public.eh_conta_gustavo());
grant select, insert, update, delete on public.painel_ugc_custos to authenticated;

NOTIFY pgrst, 'reload schema';

select 'Custos do trabalho: banco pronto ✓' as resultado,
       (select count(*) from public.painel_ugc_custos) as "Custos cadastrados (deve ser 0)";
