-- =====================================================================
-- TRABALHOS 2.0 — PASSO 3: CONVERSÃO (rodar SÓ na hora de publicar)
--
-- 1) Faz uma CÓPIA DE SEGURANÇA da tabela de trabalhos e dos lançamentos do
--    Financeiro UGC ligados a eles (tabelas *_backup_20261128).
-- 2) Converte os status antigos pros novos:
--      Novo Lead          → Novo trabalho      (mesmo código, só muda o nome na tela)
--      Briefing/Roteiro/Gravar/Editar → iguais
--      Entregue           → Concluído, pagamento "Pendente"
--      Pago               → Concluído, pagamento "Pago"
--      Arquivado          → Arquivado
-- 3) Todos ficam com Tipo = UGC.
-- 4) Roteiros antigos com o mesmo nome de um cliente cadastrado ficam ligados a ele.
--
-- Cole este arquivo inteiro no SQL Editor do Supabase (aba nova) e clique em "Run".
-- Rodar de novo não estraga nada (a cópia de segurança só é feita na 1ª vez).
--
-- PRA VOLTAR ATRÁS (só se algo der errado), rode:
--   update public.painel_ugc_trabalhos t
--      set etapa = b.etapa, tipo = b.tipo, pagamento_situacao = b.pagamento_situacao
--     from public.painel_ugc_trabalhos_backup_20261128 b
--    where b.id = t.id;
-- =====================================================================

-- ---------- 1) Cópia de segurança ----------
create table if not exists public.painel_ugc_trabalhos_backup_20261128 as
  select * from public.painel_ugc_trabalhos;

create table if not exists public.negocio_lancamentos_backup_20261128 as
  select n.* from public.negocio_lancamentos n
   where n.id in (select negocio_lancamento_id from public.painel_ugc_trabalhos where negocio_lancamento_id is not null);

-- Tabela nova sem RLS fica aberta pela internet — liga o RLS sem nenhuma regra
-- (ninguém lê pela API; só dá pra ver/usar aqui pelo SQL Editor).
alter table public.painel_ugc_trabalhos_backup_20261128 enable row level security;
alter table public.negocio_lancamentos_backup_20261128 enable row level security;

-- ---------- 2) e 3) Conversão ----------
update public.painel_ugc_trabalhos
   set pagamento_situacao = case
         when etapa = 'pago' or status_pagamento = 'pago' then 'pago'
         else 'pendente' end
 where pagamento_situacao is null;

update public.painel_ugc_trabalhos set etapa = 'concluido' where etapa in ('entregue', 'pago');

update public.painel_ugc_trabalhos set tipo = 'ugc' where tipo is null;

-- ---------- 4) Roteiros antigos → cliente com o mesmo nome ----------
update public.painel_roteiros r
   set cliente_id = c.id
  from public.painel_clientes c
 where r.cliente_id is null
   and lower(trim(r.marca)) = lower(trim(c.nome_marca));

-- ---------- Conferência ----------
select
  t.marca as "Marca",
  case t.etapa
    when 'novo_lead' then 'Novo trabalho' when 'briefing_recebido' then 'Briefing recebido'
    when 'roteiro' then 'Roteiro' when 'gravar' then 'Gravar' when 'editar' then 'Editar'
    when 'concluido' then 'Concluído' when 'arquivado' then 'Arquivado' else t.etapa end as "Status agora",
  t.tipo as "Tipo",
  t.pagamento_situacao as "Pagamento",
  (select count(*) from public.painel_ugc_trabalhos_backup_20261128) as "Trabalhos na cópia de segurança"
from public.painel_ugc_trabalhos t
order by t.marca;
