-- =====================================================================
-- NOTAS FISCAIS LIGADAS AOS TRABALHOS + CARTÃO CNPJ DO CLIENTE
--
-- Só ADICIONA: a nota fiscal continua guardada em Administrativo → Notas
-- Fiscais; agora ela pode apontar pra um trabalho (um trabalho pode ter
-- várias notas, ex.: 50% antes e 50% depois). E o cliente ganha o campo
-- do cartão CNPJ (arquivo na pasta privada dos documentos).
--
-- Cole este arquivo inteiro no SQL Editor do Supabase (aba nova) e clique em "Run".
-- Pode rodar de novo sem problema.
-- =====================================================================

alter table public.painel_notas_fiscais add column if not exists trabalho_id uuid
  references public.painel_ugc_trabalhos(id) on delete set null;
create index if not exists idx_painel_notas_fiscais_trabalho on public.painel_notas_fiscais (trabalho_id);

-- Unificação: nota que hoje está ligada ao trabalho pelo jeito antigo (trabalho → nota)
-- passa a ficar vinculada pelo jeito novo (nota → trabalho). Nada é apagado.
update public.painel_notas_fiscais n
   set trabalho_id = t.id
  from public.painel_ugc_trabalhos t
 where t.nota_fiscal_id = n.id and n.trabalho_id is null;

-- Arquivo de NF que ficou só dentro do trabalho (sem linha em Notas Fiscais): cria a linha.
insert into public.painel_notas_fiscais (data_emissao, cliente_id, valor, arquivo_url, arquivo_nome, trabalho_id)
select coalesce(t.data_pago, t.data_entrega, t.data_fechamento, current_date), t.cliente_id, t.valor,
       t.nf_arquivo_url, t.nf_arquivo_nome, t.id
  from public.painel_ugc_trabalhos t
 where t.nf_arquivo_url is not null
   and t.nota_fiscal_id is null
   and not exists (select 1 from public.painel_notas_fiscais n where n.arquivo_url = t.nf_arquivo_url);

-- Cartão CNPJ do cliente (bucket privado documentos-juridicos, pasta cartoes-cnpj/)
alter table public.painel_clientes add column if not exists cartao_cnpj_url text;
alter table public.painel_clientes add column if not exists cartao_cnpj_nome text;

NOTIFY pgrst, 'reload schema';

select 'Notas fiscais nos trabalhos: banco pronto ✓' as resultado,
       (select count(*) from public.painel_notas_fiscais where trabalho_id is not null) as "Notas já vinculadas a trabalhos";
