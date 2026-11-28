-- =====================================================================
-- AVISO POR E-MAIL DO ROTEIRO: passa a mandar o TÍTULO do roteiro
-- ("A marca X pediu ajustes em 3 blocos do roteiro [TÍTULO]").
-- Só troca a função do gatilho; nada nos dados muda.
-- Cole no SQL Editor do Supabase (aba nova) e clique em "Run".
-- =====================================================================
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
      'versao', new.versao,
      'titulo', (select coalesce(nullif(trim(r.titulo), ''), r.produto) from public.painel_roteiros r where r.id = new.roteiro_id)
    )
  );

  return new;
end;
$$;

NOTIFY pgrst, 'reload schema';

select 'Aviso do roteiro com título: pronto ✓' as resultado;
