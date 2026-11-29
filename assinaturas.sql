-- =====================================================================
-- ASSINATURAS (Financeiro PJ): gastos recorrentes (Claude, CapCut...)
-- Só ADICIONA coisas. Nada retroativo é lançado: a primeira saída sai na
-- primeira cobrança a partir do dia do cadastro.
-- - Mensal: o banco lança a SAÍDA sozinho todo dia de cobrança (robô das 7h).
-- - Anual: 7 dias antes e no dia, manda notificação no celular. Só lança
--   quando você clica "Renovei" no painel.
-- Cole no SQL Editor do Supabase (aba nova) e clique em "Run".
-- =====================================================================

-- 1) Categorias (lista que você pode aumentar)
create table if not exists public.painel_assinaturas_categorias (
  id uuid primary key default gen_random_uuid(),
  nome text not null,
  created_at timestamptz not null default now()
);
create unique index if not exists idx_assinaturas_categorias_nome on public.painel_assinaturas_categorias (lower(nome));
insert into public.painel_assinaturas_categorias (nome) values ('Ferramenta'), ('IA'), ('Edição'), ('Outro')
on conflict do nothing;

-- 2) Assinaturas
create table if not exists public.painel_assinaturas (
  id uuid primary key default gen_random_uuid(),
  nome text not null,
  categoria text,
  valor numeric(12,2) not null default 0,          -- valor atual (vale dos próximos lançamentos em diante)
  frequencia text not null default 'mensal' check (frequencia in ('mensal', 'anual')),
  data_inicio date not null default current_date,
  dia_cobranca integer check (dia_cobranca between 1 and 31), -- só mensal
  valor_varia boolean not null default false,       -- cobrado em dólar: lançamento sai com "confirmar valor"
  observacao text,
  status text not null default 'ativa' check (status in ('ativa', 'cancelada')),
  cancelada_em date,
  proxima_cobranca date,                            -- próxima saída a lançar (mensal) / próxima renovação (anual)
  aviso_7d_para date,                               -- anual: renovação pra qual já mandou o aviso de 7 dias
  aviso_dia_para date,                              -- anual: renovação pra qual já mandou o aviso do dia
  created_at timestamptz not null default now()
);

do $$
declare t text;
begin
  foreach t in array array['painel_assinaturas', 'painel_assinaturas_categorias'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists "Usuaria autenticada ve assinaturas" on public.%I', t);
    execute format('create policy "Usuaria autenticada ve assinaturas" on public.%I for all to authenticated using (true) with check (true)', t);
    execute format('drop policy if exists "Gustavo bloqueado" on public.%I', t);
    execute format('create policy "Gustavo bloqueado" on public.%I as restrictive for all to authenticated using (not public.eh_conta_gustavo()) with check (not public.eh_conta_gustavo())', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
  end loop;
end $$;

-- 3) Financeiro PJ: de qual assinatura veio a saída + "confirmar valor"
alter table public.negocio_lancamentos add column if not exists assinatura_id uuid
  references public.painel_assinaturas(id) on delete set null;
alter table public.negocio_lancamentos add column if not exists valor_a_confirmar boolean not null default false;
-- Nunca lança a mesma cobrança duas vezes
create unique index if not exists idx_negocio_assinatura_data
  on public.negocio_lancamentos (assinatura_id, data) where assinatura_id is not null;

-- 4) Datas: dia da cobrança no mês (dia 31 em mês curto cai no último dia)
create or replace function public.assinatura_data_no_mes(p_mes date, p_dia integer)
returns date language sql immutable as $$
  select make_date(extract(year from p_mes)::int, extract(month from p_mes)::int,
                   least(p_dia, extract(day from (date_trunc('month', p_mes) + interval '1 month - 1 day'))::int));
$$;

-- 5) Robô: lança as mensais vencidas e avisa as anuais (7 dias antes e no dia)
create or replace function public.processar_assinaturas()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  a record;
  hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  prox date;
  lancados integer := 0;
  segredo text;
  dias integer;
  valor_txt text;
  anon text := 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImRxdG94eG5nanF5b2liZGdtcmpyIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODM3NzYyNDMsImV4cCI6MjA5OTM1MjI0M30.sC16nHTB5f_cieiuIGOd86qb3186m4pnC2J2IWODPSc';
begin
  -- Mensais: uma saída por cobrança vencida (até hoje), até cancelar
  for a in select * from public.painel_assinaturas
           where frequencia = 'mensal' and proxima_cobranca is not null and dia_cobranca is not null
             and proxima_cobranca <= hoje
             and (status = 'ativa' or (cancelada_em is not null and proxima_cobranca <= cancelada_em)) loop
    prox := a.proxima_cobranca;
    while prox <= hoje and (a.status = 'ativa' or prox <= a.cancelada_em) loop
      insert into public.negocio_lancamentos (descricao, tipo, data, valor, recebido, categoria, assinatura_id, valor_a_confirmar)
      values ('Assinatura · ' || a.nome, 'investimento', prox, a.valor, true, 'assinatura', a.id, a.valor_varia)
      on conflict do nothing;
      lancados := lancados + 1;
      prox := public.assinatura_data_no_mes((date_trunc('month', prox) + interval '1 month')::date, a.dia_cobranca);
    end loop;
    update public.painel_assinaturas set proxima_cobranca = prox where id = a.id;
  end loop;

  -- Anuais: só AVISA (nada é lançado sem ela clicar "Renovei")
  select valor into segredo from public.app_config where nome = 'sched_secret';
  for a in select * from public.painel_assinaturas
           where frequencia = 'anual' and status = 'ativa' and proxima_cobranca is not null loop
    dias := a.proxima_cobranca - hoje;
    valor_txt := 'R$ ' || replace(replace(replace(to_char(a.valor, 'FM999,999,990.00'), ',', 'X'), '.', ','), 'X', '.');
    if dias between 1 and 7 and a.aviso_7d_para is distinct from a.proxima_cobranca then
      perform net.http_post(
        url := 'https://dqtoxxngjqyoibdgmrjr.supabase.co/functions/v1/send-push',
        headers := jsonb_build_object('x-sched-key', segredo, 'Content-Type', 'application/json', 'apikey', anon, 'Authorization', 'Bearer ' || anon),
        body := jsonb_build_object('conta', 'di',
          'titulo', a.nome || ' renova em ' || to_char(a.proxima_cobranca, 'DD/MM'),
          'corpo', valor_txt || '. Vai renovar? Responda no painel.',
          'url', '/painel.html'));
      update public.painel_assinaturas set aviso_7d_para = a.proxima_cobranca where id = a.id;
    elsif dias <= 0 and a.aviso_dia_para is distinct from a.proxima_cobranca then
      perform net.http_post(
        url := 'https://dqtoxxngjqyoibdgmrjr.supabase.co/functions/v1/send-push',
        headers := jsonb_build_object('x-sched-key', segredo, 'Content-Type', 'application/json', 'apikey', anon, 'Authorization', 'Bearer ' || anon),
        body := jsonb_build_object('conta', 'di',
          'titulo', a.nome || ' renova hoje',
          'corpo', valor_txt || '. Renovou ou cancelou? Responda no painel.',
          'url', '/painel.html'));
      update public.painel_assinaturas set aviso_dia_para = a.proxima_cobranca where id = a.id;
    end if;
  end loop;

  return lancados;
end;
$$;
revoke all on function public.processar_assinaturas() from public, anon;
grant execute on function public.processar_assinaturas() to authenticated;

-- 6) Robô todo dia às 7h de Brasília (10h UTC)
select cron.schedule('processar-assinaturas', '0 10 * * *', $$ select public.processar_assinaturas(); $$);

NOTIFY pgrst, 'reload schema';

select 'Assinaturas: banco pronto ✓' as resultado,
       (select count(*) from public.painel_assinaturas_categorias) as "Categorias",
       (select count(*) from cron.job where jobname = 'processar-assinaturas') as "Robô das 7h agendado";
