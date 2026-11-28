-- =====================================================================
-- "EMITE NOTA FISCAL?" — LISTA DOS TRABALHOS QUE JÁ EXISTEM (SÓ LEITURA)
-- Não altera nada. Mostra cada trabalho e se ele já tem nota vinculada.
-- Os que já têm nota vão ficar com "Sim" sozinhos; os outros você marca.
-- Cole no SQL Editor do Supabase (aba nova) e clique em "Run".
-- =====================================================================
select
  t.marca                                     as "Marca",
  coalesce(t.tipo_trabalho, '—')              as "O que foi fechado",
  case t.etapa
    when 'novo_lead' then 'Novo trabalho' when 'briefing_recebido' then 'Briefing recebido'
    when 'roteiro' then 'Roteiro' when 'gravar' then 'Gravar' when 'editar' then 'Editar'
    when 'entregue_marca_dagua' then 'Entregue c/ marca d''água' when 'enviado_aprovacao' then 'Enviado p/ aprovação'
    when 'aprovado_marca' then 'Aprovado pela marca' when 'aguardando_postagem' then 'Aguardando postagem'
    when 'entregue_sem_marca_dagua' then 'Entregue s/ marca d''água' when 'postado' then 'Postado'
    when 'concluido' then 'Concluído' when 'arquivado' then 'Arquivado' else t.etapa end as "Etapa",
  coalesce(t.valor::text, '—')                as "Valor",
  case when exists (select 1 from public.painel_notas_fiscais n where n.trabalho_id = t.id) or t.nota_fiscal_id is not null
       then 'Já tem nota → fica "Sim" sozinho'
       when t.nf_status = 'sem_emissao' then 'Marcado antes como "Sem emissão" → você decide'
       else 'Você marca Sim ou Não' end       as "Emite nota fiscal?"
from public.painel_ugc_trabalhos t
order by t.marca, t.created_at;
