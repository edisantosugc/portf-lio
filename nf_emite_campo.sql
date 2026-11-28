-- =====================================================================
-- "EMITE NOTA FISCAL?" NO TRABALHO
-- Campo novo: true = Sim, false = Não, vazio = ainda não respondido.
-- Só os trabalhos que JÁ têm nota vinculada ficam "Sim" sozinhos; os
-- outros ficam sem resposta (ela marca no card da aba Trabalhos).
-- Cole no SQL Editor do Supabase (aba nova) e clique em "Run".
-- =====================================================================
alter table public.painel_ugc_trabalhos add column if not exists emite_nf boolean;

update public.painel_ugc_trabalhos t
   set emite_nf = true
 where t.emite_nf is null
   and (t.nota_fiscal_id is not null
        or exists (select 1 from public.painel_notas_fiscais n where n.trabalho_id = t.id));

NOTIFY pgrst, 'reload schema';

select 'Emite nota fiscal: banco pronto ✓' as resultado,
       (select count(*) from public.painel_ugc_trabalhos where emite_nf is null) as "Trabalhos pra você marcar";
