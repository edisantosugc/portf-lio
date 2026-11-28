-- =====================================================================
-- E-MAILS DE TESTE (um de cada aviso) — chegam no seu Gmail com "[TESTE]"
-- no assunto. Não mexe em nada do banco: só chama as funções de e-mail
-- com dados de exemplo. Rode DEPOIS de publicar as funções novas.
-- Cole no SQL Editor do Supabase (aba nova) e clique em "Run".
-- =====================================================================
do $$
declare
  segredo text;
  base text := 'https://dqtoxxngjqyoibdgmrjr.supabase.co/functions/v1/';
  anon text := 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImRxdG94eG5nanF5b2liZGdtcmpyIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODM3NzYyNDMsImV4cCI6MjA5OTM1MjI0M30.sC16nHTB5f_cieiuIGOd86qb3186m4pnC2J2IWODPSc';
  cab jsonb;
begin
  select valor into segredo from public.app_config where nome = 'sched_secret';
  cab := jsonb_build_object('x-sched-key', segredo, 'Content-Type', 'application/json',
                            'apikey', anon, 'Authorization', 'Bearer ' || anon);

  -- 1) Roteiro: marca pediu ajustes (3 blocos + observação geral)
  perform net.http_post(url := base || 'send-roteiro-email', headers := cab,
    body := jsonb_build_object('teste', true, 'marca', 'FREEPET', 'tipo', 'ajustes',
      'qtd_observacoes', 3, 'versao', 2, 'titulo', 'Ração natural — vídeo de 30s',
      'mensagem', 'Trocar o gancho por algo mais direto e incluir a promoção de verão. Ação: até sexta!'));

  -- 2) Roteiro: marca aprovou
  perform net.http_post(url := base || 'send-roteiro-email', headers := cab,
    body := jsonb_build_object('teste', true, 'marca', 'FREEPET', 'tipo', 'aprovado',
      'versao', 2, 'titulo', 'Ração natural — vídeo de 30s'));

  -- 3) Formulário de interesse no app (/formularioadmin)
  perform net.http_post(url := base || 'send-briefing-email', headers := cab,
    body := jsonb_build_object('teste', true, 'nome', 'Joana Conceição (teste)', 'contato', '(11) 90000-0000',
      'respostas', jsonb_build_object('versao_formulario', 2,
        'area_trabalho', 'Criação de conteúdo',
        'formato_desejado', 'Quero pronto e também aprender a mexer nele depois')));
end $$;

select 'Pedi 3 e-mails de teste ✓ — confira o Gmail em 1 minuto' as resultado;
