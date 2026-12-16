-- =====================================================================
-- CRONOGRAMA DO PORTFÓLIO (aba Portfólio > sub-aba "Cronograma")
-- Só CRIA uma tabela nova. Não mexe em nenhuma tabela existente.
-- Mesma trava do Cronograma de Conteúdos: só a dona, visitantes nada,
-- ninguém apaga (pra tirar uma ideia: status "Descartado").
-- Pode rodar mais de uma vez sem problema.
-- =====================================================================

create table if not exists public.portfolio_cronograma (
  id uuid primary key default gen_random_uuid(),

  -- Em qual lista está (calculado sozinho pelo status: "No portfólio" = No portfólio)
  lista text not null default 'Grade' check (lista in ('Grade','No portfólio')),
  -- Posição na Grade (a ordem que a Edi deixa; menor = mais em cima)
  posicao double precision not null,

  titulo text not null check (char_length(trim(titulo)) between 1 and 500),
  nicho text check (char_length(nicho) <= 100),               -- lista editável no painel (assistente_config)
  produto text check (char_length(produto) <= 500),
  marca text check (char_length(marca) <= 300),
  data_comemorativa text check (char_length(data_comemorativa) <= 100),
  formato text check (char_length(formato) <= 100),
  tem_produto text check (tem_produto in ('Sim','Preciso comprar','Preciso pedir pra marca')),
  status text not null default 'Ideia'
    check (status in ('Ideia','Produto pendente','Roteiro pronto','A gravar','Gravado (falta editar)',
                      'Editado','No portfólio','Descartado')),
  data_prevista date,
  data_portfolio date,                                         -- quando entrou no portfólio
  roteiro jsonb check (pg_column_size(roteiro) < 500000),       -- {titulo, texto_tela_inicial, blocos:[{titulo,cena,fala,tela}], legenda}
  link_video text check (link_video is null or (link_video ~* '^https://' and char_length(link_video) <= 2000)),
  link_roteiro text check (link_roteiro is null or (link_roteiro ~* '^https://' and char_length(link_roteiro) <= 2000)),   -- (instalação nova; quem já tinha a tabela roda portfolio_cronograma_link.sql)
  observacoes text check (char_length(observacoes) <= 500000),

  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists portfolio_cronograma_ordem on public.portfolio_cronograma (lista, posicao);

-- ---------- Regras automáticas ----------
-- 1) Status "No portfólio" => vai pra lista "No portfólio" (data de hoje se não vier data).
-- 2) Sai do "No portfólio" => volta pro FIM da Grade (e a data de entrada é limpa).
-- 3) Ideia nova sem posição => entra no fim da Grade.
-- 4) Fora isso, a posição nunca muda sozinha.
create or replace function public.portfolio_cronograma_regras()
returns trigger
language plpgsql
as $$
declare
  maior double precision;
  precisa_posicao boolean := false;
begin
  new.lista := case when new.status = 'No portfólio' then 'No portfólio' else 'Grade' end;

  if new.lista = 'No portfólio' and new.data_portfolio is null then
    new.data_portfolio := (now() at time zone 'America/Sao_Paulo')::date;
  elsif new.lista = 'Grade' then
    new.data_portfolio := null;   -- saiu do portfólio: a data de entrada não vale mais
  end if;

  if tg_op = 'INSERT' then
    precisa_posicao := new.posicao is null;
  else
    precisa_posicao := (old.lista = 'No portfólio' and new.lista = 'Grade');
    new.updated_at := now();
  end if;

  if precisa_posicao then
    select max(posicao) into maior from public.portfolio_cronograma where lista = 'Grade' and id <> new.id;
    new.posicao := coalesce(maior, 0) + 1;
  elsif new.posicao is null then
    new.posicao := coalesce(old.posicao, 0);
  end if;

  return new;
end;
$$;

drop trigger if exists portfolio_cronograma_regras on public.portfolio_cronograma;
create trigger portfolio_cronograma_regras before insert or update on public.portfolio_cronograma
  for each row execute function public.portfolio_cronograma_regras();

-- ---------- Segurança (RLS) ----------
alter table public.portfolio_cronograma enable row level security;

revoke all on public.portfolio_cronograma from anon;
revoke delete on public.portfolio_cronograma from authenticated, service_role;

drop policy if exists "Dona le cronograma portfolio" on public.portfolio_cronograma;
create policy "Dona le cronograma portfolio" on public.portfolio_cronograma
  for select to authenticated using (public.assistente_eh_dona());
drop policy if exists "Dona cria cronograma portfolio" on public.portfolio_cronograma;
create policy "Dona cria cronograma portfolio" on public.portfolio_cronograma
  for insert to authenticated with check (public.assistente_eh_dona());
drop policy if exists "Dona atualiza cronograma portfolio" on public.portfolio_cronograma;
create policy "Dona atualiza cronograma portfolio" on public.portfolio_cronograma
  for update to authenticated using (public.assistente_eh_dona()) with check (public.assistente_eh_dona());

-- Lista de nichos (editável pelo painel, sem código). Só cria se ainda não existir.
insert into public.assistente_config (chave, valor)
values ('portfolio_cron_nichos', '["Pet","Fitness","Casa e Decoração","Beleza e Autocuidado","Tech","Moda","Alimentos e Bebidas","Serviços","Outro"]'::jsonb)
on conflict (chave) do nothing;

NOTIFY pgrst, 'reload schema';

select 'Cronograma do Portfólio: banco pronto ✓' as resultado;
