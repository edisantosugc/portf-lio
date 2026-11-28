-- =====================================================================
-- ROTEIROS EM BLOCOS — AJUSTE: pedido de ajuste só por bloco
--
-- - O aviso (Mensagens, celular, e-mail) passa a dizer "Pediu ajustes em X blocos"
--   (conta blocos, não textos) e avisa quando tem observação geral.
-- - Se a marca aprovar mesmo tendo pedido ajustes (ela confirma na página), os
--   ajustes daquela versão são descartados.
--
-- Cole este arquivo inteiro no SQL Editor do Supabase (aba nova) e clique em "Run".
-- =====================================================================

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

  -- conta quantos BLOCOS receberam ajuste (não quantos textos)
  select count(distinct bloco) into v_qtd from public.painel_roteiros_observacoes_bloco where roteiro_id = v.id and versao = v.versao;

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
    extra := ' em ' || new.qtd_observacoes || case when new.qtd_observacoes = 1 then ' bloco' else ' blocos' end;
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
      'corpo', case when aprovado then 'Pode seguir pra gravar.' else 'Pediu ajustes' || extra || case when new.mensagem is not null then ' + observacao geral' else '' end || '. Confira no painel.' end,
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

select 'Ajuste por bloco: banco pronto ✓' as resultado;
