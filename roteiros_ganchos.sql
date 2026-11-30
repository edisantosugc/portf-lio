-- =====================================================================
-- ROTEIRO: A MARCA ESCOLHE O GANCHO
-- Quando o roteiro tem 2+ blocos de "Gancho" e você marca "A marca escolhe
-- um", o link da marca mostra "Aprovo esse gancho" em cada gancho. Sem
-- escolher, ela não consegue aprovar o roteiro. O link de gravação mostra
-- só o gancho escolhido. Só ADICIONA coisas.
-- Cole no SQL Editor do Supabase (aba nova) e clique em "Run".
-- =====================================================================

alter table public.painel_roteiros add column if not exists ganchos_marca_escolhe boolean; -- vazio = não perguntado
alter table public.painel_roteiros add column if not exists gancho_escolhido integer;        -- posição do bloco (0 = primeiro)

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
    'ganchos_marca_escolhe', coalesce(v.ganchos_marca_escolhe, false),
    'gancho_escolhido', v.gancho_escolhido,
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

-- A marca escolhe (ou desfaz) o gancho — só antes de responder o roteiro
create or replace function public.escolher_gancho_publico(p_token text, p_bloco integer default null)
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
  if v.status in ('aprovado', 'aguardando_ajustes') then raise exception 'Esse roteiro já foi respondido.'; end if;
  if not coalesce(v.ganchos_marca_escolhe, false) then raise exception 'Esse roteiro não tem escolha de gancho.'; end if;
  if p_bloco is not null then
    if p_bloco < 0 or p_bloco >= coalesce(jsonb_array_length(v.blocos), 0)
       or (v.blocos -> p_bloco ->> 'titulo') not ilike '%gancho%' then
      raise exception 'Gancho inválido.';
    end if;
  end if;
  update public.painel_roteiros set gancho_escolhido = p_bloco where id = v.id;
end;
$$;
revoke all on function public.escolher_gancho_publico(text, integer) from public;
grant execute on function public.escolher_gancho_publico(text, integer) to anon;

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
  -- Depois de aprovado (ou com ajustes já enviados), a marca não responde mais.
  -- Só volta a abrir quando a Edi edita o roteiro (vira versão nova, "Enviado pra aprovação").
  if v.status in ('aprovado', 'aguardando_ajustes') then raise exception 'Esse roteiro já foi respondido.'; end if;

  -- conta quantos BLOCOS receberam ajuste (não quantos textos)
  select count(distinct bloco) into v_qtd from public.painel_roteiros_observacoes_bloco where roteiro_id = v.id and versao = v.versao;

  -- Marca escolhe o gancho: sem escolher, não aprova (pedir ajuste continua livre)
  if p_tipo = 'aprovado' and coalesce(v.ganchos_marca_escolhe, false) and v.gancho_escolhido is null then
    raise exception 'Escolha um gancho antes de aprovar o roteiro.';
  end if;

  if p_tipo = 'aprovado' then
    -- aprovou mesmo com ajustes pendentes (ela confirmou na página): os ajustes são descartados
    delete from public.painel_roteiros_observacoes_bloco where roteiro_id = v.id and versao = v.versao;
    v_qtd := 0;
    -- guarda exatamente o que a marca aprovou: é isso que o link de gravação mostra
    update public.painel_roteiros
       set status = 'aprovado',
           aprovado_em = now(),
           alterado_apos_aprovacao = false,
           aprovado_snapshot = jsonb_build_object(
             'versao', v.versao, 'marca', v.marca, 'produto', v.produto, 'duracao_prevista', v.duracao_prevista,
             'titulo', v.titulo, 'texto_tela_inicial', v.texto_tela_inicial, 'blocos', v.blocos,
             'legenda', v.legenda, 'cenas', v.cenas, 'roteiro_html', v.roteiro_html,
             'ganchos_marca_escolhe', coalesce(v.ganchos_marca_escolhe, false), 'gancho_escolhido', v.gancho_escolhido)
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

NOTIFY pgrst, 'reload schema';

select 'Escolha de gancho: banco pronto ✓' as resultado;
