-- =====================================================================
-- PÁGINA DE APROVAÇÃO DO ROTEIRO — ETAPA 1
-- Só ADICIONA coisas: nenhum roteiro, escolha de gancho ou ajuste já salvo
-- é apagado. Os links que já estão com as marcas continuam funcionando.
--   • campos novos do roteiro: observação do briefing, palavras que pode e
--     não pode falar, referências (links e fotos), troca de idioma, 2º gancho
--   • nome de quem aprovou + dia e hora, à vista na página
--   • aviso no celular quando a marca ABRE o link (só na 1ª vez, e nunca
--     quando é você abrindo pelo navegador do painel)
--   • resumo de uma linha no aviso de resposta ("Gancho: escolheu o 1 · ...")
--   • pedido do 2º gancho (teste A/B): a marca clica e você recebe um aviso
-- Cole no SQL Editor do Supabase (aba nova) e clique em "Run".
-- =====================================================================

-- ---------- 1) Campos novos ----------
alter table public.painel_roteiros add column if not exists briefing_obs text;                       -- ponto principal do briefing
alter table public.painel_roteiros add column if not exists palavras_pode text;                      -- o que pode/deve falar (orientação da marca)
alter table public.painel_roteiros add column if not exists palavras_nao_pode text;                  -- o que NÃO pode falar
alter table public.painel_roteiros add column if not exists referencias jsonb not null default '[]'::jsonb; -- [{tipo:'link'|'foto', url, titulo}]
alter table public.painel_roteiros add column if not exists idioma_ativo boolean not null default false;     -- mostra o botão PT/EN/ES
alter table public.painel_roteiros add column if not exists traducoes jsonb;                         -- {en:{briefing_obs,palavras_pode,palavras_nao_pode}, es:{...}}
alter table public.painel_roteiros add column if not exists gancho_ab_ativo boolean not null default false;  -- oferece o 2º gancho
alter table public.painel_roteiros add column if not exists gancho_ab_valor numeric(10,2);           -- valor do 2º gancho
alter table public.painel_roteiros add column if not exists gancho_ab_pedido_em timestamptz;         -- quando a marca pediu
alter table public.painel_roteiros add column if not exists aprovado_por text;                       -- nome de quem aprovou
alter table public.painel_roteiros_respostas add column if not exists resumo text;                   -- resumo de uma linha da resposta

-- ---------- 2) Aviso no celular (usado pelas funções abaixo) ----------
create or replace function public.roteiro_enviar_push(p_titulo text, p_corpo text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  segredo text;
  -- push sem acento (acento chegava quebrado no celular — ver fix_acentos.sql)
  de text := 'áàâãäéèêëíìîïóòôõöúùûüçÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇ·º';
  pa text := 'aaaaaeeeeiiiiooooouuuucAAAAAEEEEIIIIOOOOOUUUUC-o';
begin
  select valor into segredo from public.app_config where nome = 'sched_secret';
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
      'titulo', translate(left(coalesce(p_titulo, ''), 80), de, pa),
      'corpo', translate(left(coalesce(p_corpo, ''), 230), de, pa),
      'url', '/painel.html'
    )
  );
end;
$$;
revoke all on function public.roteiro_enviar_push(text, text) from public, anon, authenticated;

-- ---------- Nome do bloco no resumo (como aparece no roteiro) ----------
-- "Contexto", "CTA"... Ganchos (2 ou mais) viram "Gancho 1", "Gancho 2", igual à página.
-- Dois blocos com o mesmo nome: nome + número da vez ("Cena 1", "Cena 2"). Sem nome: "Bloco 3".
create or replace function public.roteiro_nome_bloco(p_blocos jsonb, p_idx integer)
returns text
language plpgsql
immutable
set search_path = public
as $$
declare
  v_titulo text := nullif(trim(coalesce(p_blocos -> p_idx ->> 'titulo', '')), '');
  v_qtd integer;
  v_ordem integer;
begin
  if v_titulo is null then return 'Bloco ' || (p_idx + 1); end if;
  if v_titulo ilike '%gancho%' then
    select count(*) filter (where (e.b ->> 'titulo') ilike '%gancho%'),
           count(*) filter (where (e.b ->> 'titulo') ilike '%gancho%' and e.n - 1 <= p_idx)
      into v_qtd, v_ordem
      from jsonb_array_elements(coalesce(p_blocos, '[]'::jsonb)) with ordinality as e(b, n);
    if v_qtd >= 2 then return 'Gancho ' || v_ordem; end if;
    return v_titulo;
  end if;
  select count(*) filter (where lower(trim(coalesce(e.b ->> 'titulo', ''))) = lower(v_titulo)),
         count(*) filter (where lower(trim(coalesce(e.b ->> 'titulo', ''))) = lower(v_titulo) and e.n - 1 <= p_idx)
    into v_qtd, v_ordem
    from jsonb_array_elements(coalesce(p_blocos, '[]'::jsonb)) with ordinality as e(b, n);
  if v_qtd >= 2 then return v_titulo || ' ' || v_ordem; end if;
  return v_titulo;
end;
$$;

-- ---------- 3) Dados do link da marca ----------
-- p_eu = true quando quem abre é a Edi (navegador onde ela entrou no painel):
-- não marca "Visualizado" nem manda aviso.
drop function if exists public.obter_roteiro_publico(text);
create or replace function public.obter_roteiro_publico(p_token text, p_eu boolean default false)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v public.painel_roteiros;
  v_logo text;
begin
  select * into v from public.painel_roteiros where link_token = p_token;
  if not found then return null; end if;

  if v.visualizado_em is null and not coalesce(p_eu, false) then
    update public.painel_roteiros set visualizado_em = now() where id = v.id;
    perform public.roteiro_enviar_push(
      coalesce(v.marca, 'A marca') || ' abriu o roteiro',
      coalesce(nullif(trim(v.titulo), ''), v.produto, 'Roteiro') || ' - abriu o link agora.'
    );
  end if;

  -- logo da marca: do cadastro do cliente (direto no roteiro ou pelo trabalho)
  select c.logo_url into v_logo from public.painel_clientes c where c.id = v.cliente_id;
  if v_logo is null and v.trabalho_id is not null then
    select c.logo_url into v_logo
      from public.painel_ugc_trabalhos t join public.painel_clientes c on c.id = t.cliente_id
     where t.id = v.trabalho_id;
  end if;

  return jsonb_build_object(
    'marca', v.marca,
    'produto', v.produto,
    'categoria', v.categoria,
    'duracao_prevista', v.duracao_prevista,
    'personalizar_cor', v.personalizar_cor,
    'cor_marca', v.cor_marca,
    'logo_url', v_logo,
    'roteiro_html', v.roteiro_html,
    'cenas', v.cenas,
    'titulo', v.titulo,
    'texto_tela_inicial', v.texto_tela_inicial,
    'blocos', v.blocos,
    'legenda', case when v.mostrar_legenda_marca then v.legenda else null end,
    'versao', v.versao,
    'status', v.status,
    'ganchos_marca_escolhe', coalesce(v.ganchos_marca_escolhe, false),
    'gancho_escolhido', v.gancho_escolhido,
    'travado', v.status in ('aprovado', 'aguardando_ajustes'),
    'aprovado_em', v.aprovado_em,
    'aprovado_por', v.aprovado_por,
    'briefing_obs', v.briefing_obs,
    'palavras_pode', v.palavras_pode,
    'palavras_nao_pode', v.palavras_nao_pode,
    'referencias', coalesce(v.referencias, '[]'::jsonb),
    'idioma_ativo', coalesce(v.idioma_ativo, false),
    'traducoes', case when coalesce(v.idioma_ativo, false) then v.traducoes else null end,
    'gancho_ab_ativo', coalesce(v.gancho_ab_ativo, false),
    'gancho_ab_valor', v.gancho_ab_valor,
    'gancho_ab_pedido', v.gancho_ab_pedido_em is not null,
    'observacoes', coalesce((
      select jsonb_agg(jsonb_build_object('id', o.id, 'bloco', o.bloco, 'texto', o.texto) order by o.created_at)
        from public.painel_roteiros_observacoes_bloco o
       where o.roteiro_id = v.id and o.versao = v.versao
    ), '[]'::jsonb)
  );
end;
$$;
revoke all on function public.obter_roteiro_publico(text, boolean) from public;
grant execute on function public.obter_roteiro_publico(text, boolean) to anon, authenticated;

-- ---------- 4) Resposta da marca (aprovar / pedir ajustes) ----------
-- Igual à de antes + nome de quem aprovou + resumo de uma linha pro aviso.
drop function if exists public.responder_roteiro_publico(text, text, text);
create or replace function public.responder_roteiro_publico(p_token text, p_tipo text, p_mensagem text default null, p_nome text default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v public.painel_roteiros;
  v_mensagem text := nullif(trim(coalesce(p_mensagem, '')), '');
  v_nome text := nullif(trim(coalesce(p_nome, '')), '');
  v_qtd integer;
  v_partes text[] := '{}';
  v_ordem integer;
  o record;
begin
  if p_tipo not in ('aprovado', 'ajustes') then raise exception 'Tipo de resposta inválido.'; end if;
  if v_mensagem is not null and length(v_mensagem) > 4000 then raise exception 'Texto muito longo.'; end if;
  if v_nome is not null and length(v_nome) > 120 then raise exception 'Nome muito longo.'; end if;

  select * into v from public.painel_roteiros where link_token = p_token;
  if not found then raise exception 'Link inválido.'; end if;
  if v.status in ('aprovado', 'aguardando_ajustes') then raise exception 'Esse roteiro já foi respondido.'; end if;

  select count(distinct bloco) into v_qtd from public.painel_roteiros_observacoes_bloco where roteiro_id = v.id and versao = v.versao;

  if p_tipo = 'aprovado' and coalesce(v.ganchos_marca_escolhe, false) and v.gancho_escolhido is null then
    raise exception 'Escolha um gancho antes de aprovar o roteiro.';
  end if;

  -- ---- resumo de uma linha (vai no aviso do celular e na aba Mensagens) ----
  if coalesce(v.ganchos_marca_escolhe, false) and v.gancho_escolhido is not null then
    select count(*) into v_ordem
      from jsonb_array_elements(v.blocos) with ordinality as e(b, n)
     where e.n - 1 <= v.gancho_escolhido and (e.b ->> 'titulo') ilike '%gancho%';
    v_partes := v_partes || ('Gancho: escolheu o ' || v_ordem);
  end if;
  if p_tipo = 'ajustes' then
    for o in select bloco, texto from public.painel_roteiros_observacoes_bloco
              where roteiro_id = v.id and versao = v.versao order by bloco, created_at loop
      v_partes := v_partes || (public.roteiro_nome_bloco(v.blocos, o.bloco) || ': ' || case when length(o.texto) > 60 then left(o.texto, 57) || '...' else o.texto end);
    end loop;
    if v_mensagem is not null then
      v_partes := v_partes || ('Geral: ' || case when length(v_mensagem) > 60 then left(v_mensagem, 57) || '...' else v_mensagem end);
    end if;
    v_partes := v_partes || 'Aprovou: não'::text;
  else
    v_partes := v_partes || ('Aprovou: sim' || coalesce(' (' || v_nome || ')', ''));
  end if;

  if p_tipo = 'aprovado' then
    delete from public.painel_roteiros_observacoes_bloco where roteiro_id = v.id and versao = v.versao;
    v_qtd := 0;
    update public.painel_roteiros
       set status = 'aprovado',
           aprovado_em = now(),
           aprovado_por = v_nome,
           alterado_apos_aprovacao = false,
           aprovado_snapshot = jsonb_build_object(
             'versao', v.versao, 'marca', v.marca, 'produto', v.produto, 'duracao_prevista', v.duracao_prevista,
             'titulo', v.titulo, 'texto_tela_inicial', v.texto_tela_inicial, 'blocos', v.blocos,
             'legenda', v.legenda, 'cenas', v.cenas, 'roteiro_html', v.roteiro_html,
             'ganchos_marca_escolhe', coalesce(v.ganchos_marca_escolhe, false), 'gancho_escolhido', v.gancho_escolhido,
             'aprovado_por', v_nome)
     where id = v.id;
  else
    update public.painel_roteiros set status = 'aguardando_ajustes' where id = v.id;
  end if;

  insert into public.painel_roteiros_respostas (roteiro_id, marca, tipo, mensagem, versao, qtd_observacoes, resumo)
  values (v.id, v.marca, p_tipo, v_mensagem, v.versao, v_qtd, array_to_string(v_partes, ' · '));

  if p_tipo = 'ajustes' and v_mensagem is not null then
    insert into public.painel_roteiros_comentarios (roteiro_id, autor, mensagem)
    values (v.id, 'Pedido de ajuste', v_mensagem);
  end if;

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
revoke all on function public.responder_roteiro_publico(text, text, text, text) from public;
grant execute on function public.responder_roteiro_publico(text, text, text, text) to anon, authenticated;

-- ---------- 5) Aviso da resposta: agora com o resumo de uma linha ----------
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
  corpo text;
begin
  select valor into segredo from public.app_config where nome = 'sched_secret';
  aprovado := new.tipo = 'aprovado';
  if coalesce(new.qtd_observacoes, 0) > 0 then
    extra := ' em ' || new.qtd_observacoes || case when new.qtd_observacoes = 1 then ' bloco' else ' blocos' end;
  end if;
  corpo := coalesce(nullif(new.resumo, ''),
    case when aprovado then 'Pode seguir pra gravar.' else 'Pediu ajustes' || extra || case when new.mensagem is not null then ' + observacao geral' else '' end || '. Confira no painel.' end);

  perform public.roteiro_enviar_push(
    case when aprovado then new.marca || ' aprovou o roteiro' else new.marca || ' pediu ajuste no roteiro' end,
    corpo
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
      'versao', new.versao,
      'resumo', new.resumo,
      'titulo', (select coalesce(nullif(trim(r.titulo), ''), r.produto) from public.painel_roteiros r where r.id = new.roteiro_id)
    )
  );

  return new;
end;
$$;

-- ---------- 6) 2º gancho (teste A/B): a marca pede, você recebe o aviso ----------
create or replace function public.pedir_gancho_ab_publico(p_token text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v public.painel_roteiros;
begin
  select * into v from public.painel_roteiros where link_token = p_token;
  if not found then raise exception 'Link inválido.'; end if;
  if not coalesce(v.gancho_ab_ativo, false) then raise exception 'Esse roteiro não oferece 2º gancho.'; end if;
  if v.gancho_ab_pedido_em is not null then return; end if; -- já pediu: não avisa de novo
  update public.painel_roteiros set gancho_ab_pedido_em = now() where id = v.id;
  perform public.roteiro_enviar_push(
    coalesce(v.marca, 'A marca') || ' quer o 2o gancho (teste A/B)',
    coalesce(nullif(trim(v.titulo), ''), v.produto, 'Roteiro')
      || case when v.gancho_ab_valor is not null then ' - +R$ ' || to_char(v.gancho_ab_valor, 'FM999G990D00') else '' end
      || '. Entre em contato pra combinar.'
  );
end;
$$;
revoke all on function public.pedir_gancho_ab_publico(text) from public;
grant execute on function public.pedir_gancho_ab_publico(text) to anon, authenticated;

NOTIFY pgrst, 'reload schema';

select 'Página de aprovação (Etapa 1): banco pronto ✓' as resultado;
