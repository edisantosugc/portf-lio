-- =====================================================================
-- ROTEIROS EM BLOCOS (roteiros de marca)
--
-- Só ADICIONA coisas — os roteiros antigos (texto corrido / Word) continuam
-- abrindo igual, no painel e no link da marca.
--
-- 1) Campos novos no roteiro: título, texto na tela inicial, blocos, legenda,
--    "mostrar legenda pra marca", versão, aprovação e o link de gravação.
-- 2) Observação da marca por bloco (botão "Comentar este bloco" no link).
-- 3) Link da marca: devolve os blocos e as observações da versão atual.
-- 4) Aprovar: guarda a versão aprovada (é ela que o link de gravação mostra).
-- 5) Link de gravação (gravar.html): só existe depois da aprovação.
-- 6) Aviso (Mensagens, celular, e-mail) com quantos comentários a marca deixou.
--
-- Cole este arquivo inteiro no SQL Editor do Supabase (aba nova) e clique em "Run".
-- Pode rodar de novo sem problema.
-- =====================================================================

-- ---------- 1) Roteiro ----------
alter table public.painel_roteiros add column if not exists titulo text;
alter table public.painel_roteiros add column if not exists texto_tela_inicial text;
alter table public.painel_roteiros add column if not exists blocos jsonb;          -- [{titulo, cena, fala, tela}] — vazio = roteiro antigo
alter table public.painel_roteiros add column if not exists legenda text;
alter table public.painel_roteiros add column if not exists mostrar_legenda_marca boolean not null default false;
alter table public.painel_roteiros add column if not exists versao integer not null default 1;
alter table public.painel_roteiros add column if not exists aprovado_em timestamptz;
alter table public.painel_roteiros add column if not exists aprovado_snapshot jsonb; -- a versão que a marca aprovou
alter table public.painel_roteiros add column if not exists alterado_apos_aprovacao boolean not null default false;
alter table public.painel_roteiros add column if not exists gravacao_token text
  default replace(gen_random_uuid()::text, '-', '');
update public.painel_roteiros set gravacao_token = replace(gen_random_uuid()::text, '-', '') where gravacao_token is null;
create unique index if not exists idx_painel_roteiros_gravacao_token on public.painel_roteiros (gravacao_token);

-- Respostas da marca: de qual versão e quantas observações por bloco ela deixou
alter table public.painel_roteiros_respostas add column if not exists versao integer;
alter table public.painel_roteiros_respostas add column if not exists qtd_observacoes integer not null default 0;

-- ---------- 2) Observação da marca por bloco ----------
create table if not exists public.painel_roteiros_observacoes_bloco (
  id uuid primary key default gen_random_uuid(),
  roteiro_id uuid not null references public.painel_roteiros(id) on delete cascade,
  versao integer not null default 1,
  bloco integer not null,                 -- posição do bloco (0 = primeiro)
  texto text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_roteiros_obs_bloco_roteiro on public.painel_roteiros_observacoes_bloco (roteiro_id, versao);

alter table public.painel_roteiros_observacoes_bloco enable row level security;
drop policy if exists "Usuaria autenticada ve observacoes por bloco" on public.painel_roteiros_observacoes_bloco;
create policy "Usuaria autenticada ve observacoes por bloco"
  on public.painel_roteiros_observacoes_bloco for all to authenticated using (true) with check (true);
drop policy if exists "Gustavo bloqueado" on public.painel_roteiros_observacoes_bloco;
create policy "Gustavo bloqueado" on public.painel_roteiros_observacoes_bloco
  as restrictive for all to authenticated
  using (not public.eh_conta_gustavo()) with check (not public.eh_conta_gustavo());
grant select, insert, update, delete on public.painel_roteiros_observacoes_bloco to authenticated;
-- A marca (sem login) NUNCA mexe na tabela direto: só pelas funções abaixo, com o token do link.

-- ---------- 3) Link da marca ----------
create or replace function public.obter_roteiro_publico(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v public.painel_roteiros;
begin
  select * into v from public.painel_roteiros where link_token = p_token;
  if not found then return null; end if;

  if v.visualizado_em is null then
    update public.painel_roteiros set visualizado_em = now() where id = v.id;
  end if;

  return jsonb_build_object(
    'marca', v.marca,
    'produto', v.produto,
    'categoria', v.categoria,
    'duracao_prevista', v.duracao_prevista,
    'personalizar_cor', v.personalizar_cor,
    'cor_marca', v.cor_marca,
    'roteiro_html', v.roteiro_html,
    'cenas', v.cenas,
    'moodboard', v.moodboard,
    'titulo', v.titulo,
    'texto_tela_inicial', v.texto_tela_inicial,
    'blocos', v.blocos,
    'legenda', case when v.mostrar_legenda_marca then v.legenda else null end,
    'versao', v.versao,
    'status', v.status,
    -- depois de Aprovar ou pedir ajustes, ela não comenta/edita mais (até a próxima versão)
    'travado', v.status in ('aprovado', 'aguardando_ajustes'),
    'observacoes', coalesce((
      select jsonb_agg(jsonb_build_object('id', o.id, 'bloco', o.bloco, 'texto', o.texto) order by o.created_at)
        from public.painel_roteiros_observacoes_bloco o
       where o.roteiro_id = v.id and o.versao = v.versao
    ), '[]'::jsonb)
  );
end;
$$;

-- Observação por bloco: criar, editar, apagar (só na versão atual e antes de responder)
create or replace function public.observacao_bloco_publico(p_token text, p_acao text, p_bloco int default null, p_id uuid default null, p_texto text default null)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v public.painel_roteiros;
  v_texto text := nullif(trim(coalesce(p_texto, '')), '');
  v_id uuid;
begin
  select * into v from public.painel_roteiros where link_token = p_token;
  if not found then raise exception 'Link inválido.'; end if;
  if v.status in ('aprovado', 'aguardando_ajustes') then raise exception 'Esse roteiro já foi respondido.'; end if;
  if v_texto is not null and length(v_texto) > 4000 then raise exception 'Texto muito longo.'; end if;

  if p_acao = 'criar' then
    if v_texto is null or p_bloco is null or p_bloco < 0 then raise exception 'Observação vazia.'; end if;
    insert into public.painel_roteiros_observacoes_bloco (roteiro_id, versao, bloco, texto)
    values (v.id, v.versao, p_bloco, v_texto) returning id into v_id;
    return v_id;
  elsif p_acao = 'editar' then
    if v_texto is null then raise exception 'Observação vazia.'; end if;
    update public.painel_roteiros_observacoes_bloco set texto = v_texto, updated_at = now()
     where id = p_id and roteiro_id = v.id and versao = v.versao returning id into v_id;
    return v_id;
  elsif p_acao = 'apagar' then
    delete from public.painel_roteiros_observacoes_bloco
     where id = p_id and roteiro_id = v.id and versao = v.versao returning id into v_id;
    return v_id;
  end if;
  raise exception 'Ação inválida.';
end;
$$;

-- ---------- 4) Aprovar / pedir ajustes ----------
create or replace function public.responder_roteiro_publico(p_token text, p_tipo text, p_mensagem text default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v public.painel_roteiros;
  v_mensagem text := nullif(trim(coalesce(p_mensagem, '')), '');
  v_qtd integer;
begin
  if p_tipo not in ('aprovado', 'ajustes') then raise exception 'Tipo de resposta inválido.'; end if;
  if v_mensagem is not null and length(v_mensagem) > 4000 then raise exception 'Texto muito longo.'; end if;

  select * into v from public.painel_roteiros where link_token = p_token;
  if not found then raise exception 'Link inválido.'; end if;

  select count(*) into v_qtd from public.painel_roteiros_observacoes_bloco where roteiro_id = v.id and versao = v.versao;

  if p_tipo = 'aprovado' then
    -- guarda exatamente o que a marca aprovou: é isso que o link de gravação mostra
    update public.painel_roteiros
       set status = 'aprovado',
           aprovado_em = now(),
           alterado_apos_aprovacao = false,
           aprovado_snapshot = jsonb_build_object(
             'versao', v.versao, 'marca', v.marca, 'produto', v.produto, 'duracao_prevista', v.duracao_prevista,
             'titulo', v.titulo, 'texto_tela_inicial', v.texto_tela_inicial, 'blocos', v.blocos,
             'legenda', v.legenda, 'cenas', v.cenas, 'roteiro_html', v.roteiro_html)
     where id = v.id;
  else
    update public.painel_roteiros set status = 'aguardando_ajustes' where id = v.id;
  end if;

  -- O aviso em Mensagens → Aprovação de Roteiro (e o push + e-mail, pelo gatilho)
  insert into public.painel_roteiros_respostas (roteiro_id, marca, tipo, mensagem, versao, qtd_observacoes)
  values (v.id, v.marca, p_tipo, v_mensagem, v.versao, v_qtd);

  if p_tipo = 'ajustes' and v_mensagem is not null then
    insert into public.painel_roteiros_comentarios (roteiro_id, autor, mensagem)
    values (v.id, 'Pedido de ajuste', v_mensagem);
  end if;

  -- Trabalho vinculado (igual antes): aprovou → Gravar; ajuste → etiqueta "Ajustes pedidos"
  if v.trabalho_id is not null then
    if p_tipo = 'aprovado' then
      update public.painel_ugc_trabalhos
         set roteiro_aprovado = true, roteiro_aprovado_marca_em = now(), roteiro_ajustes_pedidos = false,
             etapa = case when etapa = 'roteiro' then 'gravar' else etapa end
       where id = v.trabalho_id;
    else
      update public.painel_ugc_trabalhos set roteiro_ajustes_pedidos = true where id = v.trabalho_id;
    end if;
  end if;
end;
$$;

-- ---------- 5) Link de gravação ----------
create or replace function public.obter_gravacao_publico(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v public.painel_roteiros;
begin
  select * into v from public.painel_roteiros where gravacao_token = p_token;
  if not found then return null; end if;
  return jsonb_build_object(
    'aprovado', v.aprovado_snapshot is not null,
    'aprovado_em', v.aprovado_em,
    'alterado_apos_aprovacao', v.alterado_apos_aprovacao and v.status <> 'aprovado',
    'roteiro', v.aprovado_snapshot
  );
end;
$$;

revoke all on function public.obter_roteiro_publico(text) from public;
revoke all on function public.observacao_bloco_publico(text, text, int, uuid, text) from public;
revoke all on function public.responder_roteiro_publico(text, text, text) from public;
revoke all on function public.obter_gravacao_publico(text) from public;
grant execute on function public.obter_roteiro_publico(text) to anon;
grant execute on function public.observacao_bloco_publico(text, text, int, uuid, text) to anon;
grant execute on function public.responder_roteiro_publico(text, text, text) to anon;
grant execute on function public.obter_gravacao_publico(text) to anon;

-- ---------- 6) Aviso com a quantidade de comentários ----------
-- (push sem acento — ver fix_acentos.sql: acento chegava quebrado no celular)
create or replace function public.notificar_resposta_roteiro()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  segredo text;
  aprovado boolean;
  extra text := '';
begin
  select valor into segredo from public.app_config where nome = 'sched_secret';
  aprovado := new.tipo = 'aprovado';
  if coalesce(new.qtd_observacoes, 0) > 0 then
    extra := ' - ' || new.qtd_observacoes || case when new.qtd_observacoes = 1 then ' comentario em bloco' else ' comentarios em blocos' end;
  end if;

  perform net.http_post(
    url := 'https://dqtoxxngjqyoibdgmrjr.supabase.co/functions/v1/send-push',
    headers := jsonb_build_object(
      'x-sched-key', segredo,
      'Content-Type', 'application/json',
      'apikey', 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImRxdG94eG5nanF5b2liZGdtcmpyIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODM3NzYyNDMsImV4cCI6MjA5OTM1MjI0M30.sC16nHTB5f_cieiuIGOd86qb3186m4pnC2J2IWODPSc',
      'Authorization', 'Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImRxdG94eG5nanF5b2liZGdtcmpyIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODM3NzYyNDMsImV4cCI6MjA5OTM1MjI0M30.sC16nHTB5f_cieiuIGOd86qb3186m4pnC2J2IWODPSc'
    ),
    body := jsonb_build_object(
      'conta', 'di',
      'titulo', case when aprovado then new.marca || ' aprovou o roteiro' else new.marca || ' pediu ajuste no roteiro' end,
      'corpo', case when aprovado then 'Pode seguir pra gravar' || extra || '.' else 'Pediu ajustes' || extra || '. Confira no painel.' end,
      'url', '/painel.html'
    )
  );

  perform net.http_post(
    url := 'https://dqtoxxngjqyoibdgmrjr.supabase.co/functions/v1/send-roteiro-email',
    headers := jsonb_build_object(
      'x-sched-key', segredo,
      'Content-Type', 'application/json',
      'apikey', 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImRxdG94eG5nanF5b2liZGdtcmpyIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODM3NzYyNDMsImV4cCI6MjA5OTM1MjI0M30.sC16nHTB5f_cieiuIGOd86qb3186m4pnC2J2IWODPSc',
      'Authorization', 'Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImRxdG94eG5nanF5b2liZGdtcmpyIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODM3NzYyNDMsImV4cCI6MjA5OTM1MjI0M30.sC16nHTB5f_cieiuIGOd86qb3186m4pnC2J2IWODPSc'
    ),
    body := jsonb_build_object(
      'marca', new.marca,
      'tipo', new.tipo,
      'qtd_observacoes', coalesce(new.qtd_observacoes, 0),
      'mensagem', new.mensagem,
      'versao', new.versao
    )
  );

  return new;
end;
$$;

NOTIFY pgrst, 'reload schema';

select 'Roteiros em blocos: banco pronto ✓' as resultado;
