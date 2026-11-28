-- =====================================================================
-- NOTAS FISCAIS × TRABALHOS — PRÉVIA DA UNIFICAÇÃO (SÓ LEITURA)
-- Não altera nada. Mostra as notas fiscais que hoje estão "dentro" dos
-- trabalhos e o que vai acontecer com cada uma quando a gente aplicar.
-- Cole no SQL Editor do Supabase (aba nova) e clique em "Run".
-- =====================================================================
select
  t.marca                                                   as "Trabalho (marca)",
  coalesce(t.tipo_trabalho, '—')                            as "O que foi fechado",
  case when t.nf_status = 'sem_emissao' then 'Sem emissão de NF'
       when t.nf_status = 'emitida' then 'NF emitida'
       else '—' end                                         as "Marcado no trabalho",
  coalesce(n.numero, '—')                                   as "Nº da NF",
  coalesce(to_char(n.data_emissao, 'DD/MM/YYYY'), '—')      as "Data",
  coalesce(n.valor::text, t.valor::text, '—')               as "Valor",
  coalesce(n.arquivo_nome, t.nf_arquivo_nome, '—')          as "Arquivo",
  case
    when n.id is not null then 'Já está em Notas Fiscais → só fica VINCULADA a esse trabalho'
    when t.nf_arquivo_url is not null then 'Arquivo só no trabalho → vai ser CRIADA em Notas Fiscais, já vinculada'
    else 'Nada a fazer (sem arquivo de NF)'
  end                                                       as "O que vai acontecer"
from public.painel_ugc_trabalhos t
left join public.painel_notas_fiscais n on n.id = t.nota_fiscal_id
where t.nota_fiscal_id is not null or t.nf_arquivo_url is not null or t.nf_status is not null
order by t.marca;
