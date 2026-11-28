-- =====================================================================
-- TRABALHOS 2.0 — PASSO 1: só ADICIONA campos novos. Não muda nem apaga
-- nenhum dado. O painel que está no ar hoje continua funcionando igual
-- (ele simplesmente ignora os campos novos).
--
-- Cole este arquivo inteiro no SQL Editor do Supabase (aba nova) e clique em "Run".
-- Pode rodar de novo sem problema. No final aparece a lista dos seus
-- trabalhos com o status de hoje e o status novo (só uma prévia: a
-- conversão de verdade é o passo 2, rodado na hora de publicar).
-- =====================================================================

-- ---------- Cliente: cor da marca ----------
alter table public.painel_clientes add column if not exists cor_marca text;

-- ---------- Trabalho: tipo, detalhes de influenciadora, formatos ----------
-- Campos sem valor padrão de propósito: vazio = "como era antes" (o painel novo
-- trata vazio como UGC / pagamento calculado do jeito antigo até a conversão).
alter table public.painel_ugc_trabalhos add column if not exists tipo text
  check (tipo in ('ugc', 'influ'));
alter table public.painel_ugc_trabalhos add column if not exists plataforma text
  check (plataforma in ('instagram', 'tiktok', 'ambos'));
alter table public.painel_ugc_trabalhos add column if not exists publicacao text
  check (publicacao in ('reels', 'reels_stories'));
alter table public.painel_ugc_trabalhos add column if not exists collab boolean not null default false;
alter table public.painel_ugc_trabalhos add column if not exists collab_combinado text;
alter table public.painel_ugc_trabalhos add column if not exists formatos jsonb not null default '[]'::jsonb; -- ["Lo-fi", "Review", ...]
alter table public.painel_ugc_trabalhos add column if not exists data_postagem date;

-- ---------- Trabalho: pagamento separado das colunas ----------
alter table public.painel_ugc_trabalhos add column if not exists pagamento_condicao text
  check (pagamento_condicao in ('antecipado', '50_50', 'apos_aprovacao', 'na_entrega', '30_dias', '60_dias', '90_dias', '120_dias', 'outro'));
alter table public.painel_ugc_trabalhos add column if not exists pagamento_condicao_outro text;
alter table public.painel_ugc_trabalhos add column if not exists pagamento_situacao text
  check (pagamento_situacao in ('pendente', 'parcial', 'pago'));
alter table public.painel_ugc_trabalhos add column if not exists data_pago_parcial date;  -- quando recebeu os primeiros 50%
alter table public.painel_ugc_trabalhos add column if not exists data_pago date;          -- quando ficou 100% pago
-- 50% pago = dois lançamentos no Financeiro UGC: o de sempre (negocio_lancamento_id)
-- vira a 1ª metade (recebida) e este aqui é a 2ª metade (a receber → recebida).
alter table public.painel_ugc_trabalhos add column if not exists negocio_lancamento_2_id uuid
  references public.negocio_lancamentos(id) on delete set null;

-- ---------- Trabalho: resposta da marca no link do roteiro ----------
alter table public.painel_ugc_trabalhos add column if not exists roteiro_aprovado_marca_em timestamptz;
alter table public.painel_ugc_trabalhos add column if not exists roteiro_ajustes_pedidos boolean not null default false;

-- ---------- Roteiro: cliente escolhido da lista ----------
alter table public.painel_roteiros add column if not exists cliente_id uuid
  references public.painel_clientes(id) on delete set null;
create index if not exists idx_painel_roteiros_trabalho on public.painel_roteiros (trabalho_id);

-- ---------- Resposta da marca: texto do ajuste ----------
alter table public.painel_roteiros_respostas add column if not exists mensagem text;

-- ---------- Lista de formatos de vídeo (você adiciona novos pelo painel) ----------
create table if not exists public.painel_ugc_formatos (
  id uuid primary key default gen_random_uuid(),
  nome text not null unique,
  ordem integer not null default 0,
  created_at timestamptz not null default now()
);

alter table public.painel_ugc_formatos enable row level security;

drop policy if exists "Usuaria autenticada gerencia formatos" on public.painel_ugc_formatos;
create policy "Usuaria autenticada gerencia formatos"
  on public.painel_ugc_formatos
  for all
  to authenticated
  using (true)
  with check (true);

drop policy if exists "Gustavo bloqueado" on public.painel_ugc_formatos;
create policy "Gustavo bloqueado" on public.painel_ugc_formatos
  as restrictive for all to authenticated
  using (not public.eh_conta_gustavo())
  with check (not public.eh_conta_gustavo());

grant select, insert, update, delete on public.painel_ugc_formatos to authenticated;

insert into public.painel_ugc_formatos (nome, ordem) values
  ('Criativo', 1), ('Lo-fi', 2), ('Review', 3), ('Depoimento', 4),
  ('Entrevista de rua', 5), ('Palestrinha', 6), ('Novelinha', 7)
on conflict (nome) do nothing;

-- =====================================================================
-- PRÉVIA (só leitura): como cada trabalho vai ficar depois da conversão.
-- =====================================================================
select
  t.marca                                              as "Marca",
  coalesce(t.tipo_trabalho, '—')                       as "O que foi fechado",
  case t.etapa
    when 'novo_lead'         then 'Novo Lead'
    when 'briefing_recebido' then 'Briefing Recebido'
    when 'roteiro'           then 'Roteiro'
    when 'gravar'            then 'Gravar'
    when 'editar'            then 'Editar'
    when 'entregue'          then 'Entregue'
    when 'pago'              then 'Pago'
    when 'arquivado'         then 'Arquivado'
    else t.etapa end                                   as "Status hoje",
  case t.etapa
    when 'novo_lead'         then 'Novo trabalho'
    when 'briefing_recebido' then 'Briefing recebido'
    when 'roteiro'           then 'Roteiro'
    when 'gravar'            then 'Gravar'
    when 'editar'            then 'Editar'
    when 'entregue'          then 'Concluído'
    when 'pago'              then 'Concluído'
    when 'arquivado'         then 'Arquivado'
    else t.etapa end                                   as "Status novo",
  case
    when t.etapa = 'pago' or t.status_pagamento = 'pago' then 'Pago (verde)'
    when t.data_pagamento_prevista is not null
      then 'Vence ' || to_char(t.data_pagamento_prevista, 'DD/MM') || ' (vermelho)'
    else 'Pendente, sem data (vermelho)' end           as "Etiqueta de pagamento"
from public.painel_ugc_trabalhos t
order by
  array_position(array['novo_lead','briefing_recebido','roteiro','gravar','editar','entregue','pago','arquivado'], t.etapa),
  t.marca;
