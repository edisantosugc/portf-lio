-- =====================================================================
-- ROTEIRO APROVADO FICA TRAVADO
-- Depois que a marca aprova (ou envia ajustes), o link não aceita mais
-- nenhuma resposta: nem aprovar de novo, nem pedir ajuste, nem comentar
-- bloco. Só reabre quando VOCÊ edita o roteiro no painel (vira versão nova
-- e volta pra "Enviado pra aprovação").
-- A página já escondia os botões; isto trava também no banco.
-- Cole no SQL Editor do Supabase (aba nova) e clique em "Run".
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
  -- Depois de aprovado (ou com ajustes já enviados), a marca não responde mais.
  -- Só volta a abrir quando a Edi edita o roteiro (vira versão nova, "Enviado pra aprovação").
  if v.status in ('aprovado', 'aguardando_ajustes') then raise exception 'Esse roteiro já foi respondido.'; end if;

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

NOTIFY pgrst, 'reload schema';

select 'Roteiro aprovado travado: pronto ✓' as resultado;
