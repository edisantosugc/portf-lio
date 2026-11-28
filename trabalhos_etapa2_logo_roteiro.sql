-- =====================================================================
-- TRABALHOS 2.0 — PASSO 2: logo da marca, origem "Plataforma", tempo "com a
-- marca" e a resposta da marca no link do roteiro mexendo no trabalho.
--
-- Seguro de rodar com o painel atual no ar: só adiciona campos, tira o campo
-- "cor da marca" do cliente (que nunca chegou a ser usado) e atualiza a
-- função do botão Aprovar/Ajustar do link — o link que já está no ar continua
-- funcionando igual (o texto do ajuste é opcional).
--
-- Cole este arquivo inteiro no SQL Editor do Supabase (aba nova) e clique em "Run".
-- Pode rodar de novo sem problema.
-- =====================================================================

-- ---------- Cliente: sai a cor, entra a logo ----------
alter table public.painel_clientes drop column if exists cor_marca;
alter table public.painel_clientes add column if not exists logo_url text; -- imagem no bucket público roteiros-midia (pasta logos/)

-- ---------- Trabalho: nome da plataforma quando a origem é "Plataforma" ----------
alter table public.painel_ugc_trabalhos add column if not exists origem_plataforma text;

-- ---------- Trabalho: desde quando o vídeo está com a marca ----------
-- Preenchido sozinho (gatilho abaixo) quando o trabalho entra em
-- "Entregue com marca d'água" (UGC) ou "Enviado para aprovação" (Influenciadora).
-- Serve pra coluna Entrega mostrar "Com a marca há X dias".
alter table public.painel_ugc_trabalhos add column if not exists enviado_marca_em timestamptz;

create or replace function public.marcar_trabalho_enviado_marca()
returns trigger
language plpgsql
as $$
begin
  if new.etapa in ('entregue_marca_dagua', 'enviado_aprovacao')
     and (tg_op = 'INSERT' or old.etapa is distinct from new.etapa) then
    new.enviado_marca_em := now();
  end if;
  return new;
end;
$$;

drop trigger if exists trigger_trabalho_enviado_marca on public.painel_ugc_trabalhos;
create trigger trigger_trabalho_enviado_marca
  before insert or update of etapa on public.painel_ugc_trabalhos
  for each row execute function public.marcar_trabalho_enviado_marca();

-- ---------- Link do roteiro: Aprovar / Ajustar (agora com texto do ajuste) ----------
-- Troca a versão de 2 parâmetros por uma de 3 (o 3º é opcional). Quem chamar
-- só com token + tipo (o link que já está no ar) continua funcionando.
drop function if exists public.responder_roteiro_publico(text, text);

create or replace function public.responder_roteiro_publico(p_token text, p_tipo text, p_mensagem text default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_roteiro public.painel_roteiros;
  v_novo_status text;
  v_mensagem text := nullif(trim(coalesce(p_mensagem, '')), '');
begin
  if p_tipo not in ('aprovado', 'ajustes') then
    raise exception 'Tipo de resposta inválido.';
  end if;
  if v_mensagem is not null and length(v_mensagem) > 4000 then
    raise exception 'Texto muito longo.';
  end if;

  select * into v_roteiro from public.painel_roteiros where link_token = p_token;
  if not found then
    raise exception 'Link inválido.';
  end if;

  v_novo_status := case p_tipo when 'aprovado' then 'aprovado' else 'aguardando_ajustes' end;
  update public.painel_roteiros set status = v_novo_status where id = v_roteiro.id;

  -- O aviso em Mensagens → Aprovação de Roteiro (e o push + e-mail, pelo gatilho
  -- que já existe) continua saindo daqui, agora com o texto do ajuste junto.
  insert into public.painel_roteiros_respostas (roteiro_id, marca, tipo, mensagem)
  values (v_roteiro.id, v_roteiro.marca, p_tipo, v_mensagem);

  -- O texto do ajuste também aparece no roteiro, em "Comentários da marca".
  if p_tipo = 'ajustes' and v_mensagem is not null then
    insert into public.painel_roteiros_comentarios (roteiro_id, autor, mensagem)
    values (v_roteiro.id, 'Pedido de ajuste', v_mensagem);
  end if;

  -- Trabalho vinculado: aprovou → sai de "Roteiro" e vai pra "Gravar";
  -- pediu ajuste → continua em "Roteiro" com a etiqueta "Ajustes pedidos".
  if v_roteiro.trabalho_id is not null then
    if p_tipo = 'aprovado' then
      update public.painel_ugc_trabalhos
         set roteiro_aprovado = true,
             roteiro_aprovado_marca_em = now(),
             roteiro_ajustes_pedidos = false,
             etapa = case when etapa = 'roteiro' then 'gravar' else etapa end
       where id = v_roteiro.trabalho_id;
    else
      update public.painel_ugc_trabalhos
         set roteiro_ajustes_pedidos = true
       where id = v_roteiro.trabalho_id;
    end if;
  end if;
end;
$$;

revoke all on function public.responder_roteiro_publico(text, text, text) from public;
grant execute on function public.responder_roteiro_publico(text, text, text) to anon;

NOTIFY pgrst, 'reload schema';

select 'Passo 2 aplicado ✓' as resultado;
