-- v38 — base do Ato II, árvore de upgrades, sucatas e missões pelo rádio
begin;

alter table public.recursos_sobrevivencia
  add column if not exists sucatas integer not null default 2,
  add column if not exists base_liberada boolean not null default false;
alter table public.recursos_sobrevivencia drop constraint if exists recursos_sobrevivencia_sucatas_check;
alter table public.recursos_sobrevivencia add constraint recursos_sobrevivencia_sucatas_check
  check (sucatas between 0 and 1000000);

create table if not exists public.upgrades_base (
  mesa_id uuid not null references public.mesas(id) on delete cascade,
  chave text not null,
  nome text not null,
  descricao text not null default '',
  ramo text not null default 'raiz',
  requisito text,
  custo integer not null check (custo between 0 and 1000000),
  nivel integer not null default 0 check (nivel between 0 and 10),
  nivel_max integer not null default 1 check (nivel_max between 1 and 10),
  secreto boolean not null default false,
  revelado boolean not null default false,
  ordem integer not null default 0,
  atualizado_em timestamptz not null default now(),
  primary key (mesa_id, chave),
  foreign key (mesa_id, requisito) references public.upgrades_base(mesa_id, chave) deferrable initially deferred
);

create table if not exists public.missoes_radio (
  id bigint generated always as identity primary key,
  mesa_id uuid not null references public.mesas(id) on delete cascade,
  titulo text not null check (length(trim(titulo)) between 1 and 100),
  mensagem text not null check (length(trim(mensagem)) between 1 and 2000),
  prazo text not null default '' check (length(prazo) <= 120),
  estado text not null default 'ativa' check (estado in ('ativa', 'concluida', 'perdida')),
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  criado_por uuid references auth.users(id) on delete set null
);

create index if not exists idx_upgrades_base_mesa_ordem on public.upgrades_base (mesa_id, ordem);
create index if not exists idx_missoes_radio_mesa_criado on public.missoes_radio (mesa_id, criado_em desc);
alter table public.upgrades_base enable row level security;
alter table public.missoes_radio enable row level security;

drop policy if exists upgrades_base_ler on public.upgrades_base;
create policy upgrades_base_ler on public.upgrades_base for select to authenticated using (
  public.eh_mestre(mesa_id) or (
    public.eh_membro(mesa_id)
    and exists (select 1 from public.recursos_sobrevivencia r where r.mesa_id = upgrades_base.mesa_id and r.base_liberada)
    and (not secreto or revelado)
  )
);
drop policy if exists missoes_radio_ler on public.missoes_radio;
create policy missoes_radio_ler on public.missoes_radio for select to authenticated using (
  public.eh_mestre(mesa_id) or (
    public.eh_membro(mesa_id)
    and exists (select 1 from public.recursos_sobrevivencia r where r.mesa_id = missoes_radio.mesa_id and r.base_liberada)
    and exists (select 1 from public.upgrades_base u where u.mesa_id = missoes_radio.mesa_id and u.chave = 'radio' and u.nivel > 0)
  )
);
revoke all on public.upgrades_base, public.missoes_radio from anon, authenticated;
grant select on public.upgrades_base, public.missoes_radio to authenticated;

create or replace function public.garantir_upgrades_base(p_mesa uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.eh_mestre(p_mesa) then raise exception 'Só o mestre pode preparar a base' using errcode = '42501'; end if;
  insert into public.upgrades_base
    (mesa_id, chave, nome, descricao, ramo, requisito, custo, nivel_max, secreto, revelado, ordem)
  values
    (p_mesa, 'radio', 'Rádio da Base', 'Uma antena remendada e um receptor de longo alcance. Libera as transmissões diárias e revela os ramos da base.', 'raiz', null, 2, 1, false, true, 0),
    (p_mesa, 'agua', 'Água e saneamento', 'Purifica o poço e protege a reserva contra a contaminação cinzenta.', 'sobrevivencia', 'radio', 2, 2, false, true, 10),
    (p_mesa, 'cozinha', 'Cozinha e despensa', 'Conserva mantimentos e diminui o desperdício dos dias ruins.', 'sobrevivencia', 'radio', 2, 2, false, true, 20),
    (p_mesa, 'enfermaria', 'Enfermaria', 'Permite estabilizar feridos e acompanhar os sintomas da doença.', 'sobrevivencia', 'agua', 3, 2, false, true, 30),
    (p_mesa, 'gerador', 'Gerador improvisado', 'Mantém luz, refrigeração e equipamentos essenciais funcionando.', 'estrutura', 'radio', 2, 2, false, true, 40),
    (p_mesa, 'defesas', 'Defesas do perímetro', 'Reforça cercas, portas e alarmes contra encontros perigosos.', 'estrutura', 'radio', 2, 2, false, true, 50),
    (p_mesa, 'oficina', 'Oficina e garagem', 'Recupera ferramentas, peças e veículos para expedições mais longas.', 'estrutura', 'gerador', 3, 2, false, true, 60),
    (p_mesa, 'escuta', 'Mesa de escuta', 'Filtra ruído, triangula sinais e encontra transmissões fora da rota.', 'sinais', 'radio', 2, 2, false, true, 70),
    (p_mesa, 'investigacao', 'Sala de investigação', 'Cruza mapas, pistas e movimentos das facções.', 'sinais', 'escuta', 3, 2, false, true, 80),
    (p_mesa, 'rastreador', 'Neutralizador de rastreamento', 'Remove ou falsifica um sinal oculto ligado ao rádio da equipe.', 'sinais', 'escuta', 3, 1, true, false, 110),
    (p_mesa, 'guine', 'Cultivo de guiné alterada', 'Produz doses instáveis de proteção a partir das plantas recuperadas.', 'sobrevivencia', 'enfermaria', 4, 2, true, false, 120),
    (p_mesa, 'passagem', 'Rota subterrânea', 'Abre uma saída secreta ligada aos túneis antigos.', 'estrutura', 'oficina', 4, 1, true, false, 130)
  on conflict (mesa_id, chave) do nothing;
end $$;

create or replace function public.ajustar_recurso_sobrevivencia(p_mesa uuid, p_recurso text, p_delta integer)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_comidas integer; v_aguas integer; v_sucatas integer; v_base boolean; v_novo integer;
begin
  if not public.eh_mestre(p_mesa) then raise exception 'Só o mestre pode ajustar os recursos' using errcode = '42501'; end if;
  if p_recurso not in ('comidas', 'aguas', 'sucatas') or p_delta not in (-1, 1) then raise exception 'Ajuste de recurso inválido'; end if;
  insert into public.recursos_sobrevivencia (mesa_id) values (p_mesa) on conflict (mesa_id) do nothing;
  select comidas, aguas, sucatas, base_liberada into v_comidas, v_aguas, v_sucatas, v_base
    from public.recursos_sobrevivencia where mesa_id = p_mesa for update;
  v_novo := case p_recurso when 'comidas' then v_comidas + p_delta when 'aguas' then v_aguas + p_delta else v_sucatas + p_delta end;
  if v_novo not between 0 and 1000000 then raise exception 'O recurso não pode ficar negativo'; end if;
  update public.recursos_sobrevivencia set
    comidas = case when p_recurso = 'comidas' then v_novo else comidas end,
    aguas = case when p_recurso = 'aguas' then v_novo else aguas end,
    sucatas = case when p_recurso = 'sucatas' then v_novo else sucatas end,
    atualizado_em = now(), atualizado_por = auth.uid() where mesa_id = p_mesa
    returning comidas, aguas, sucatas, base_liberada into v_comidas, v_aguas, v_sucatas, v_base;
  return jsonb_build_object('comidas', v_comidas, 'aguas', v_aguas, 'sucatas', v_sucatas, 'base_liberada', v_base);
end $$;

create or replace function public.definir_base_liberada(p_mesa uuid, p_liberada boolean)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_resultado jsonb;
begin
  if not public.eh_mestre(p_mesa) then raise exception 'Só o mestre pode liberar a base' using errcode = '42501'; end if;
  if p_liberada is null then raise exception 'Estado da base inválido'; end if;
  perform public.garantir_upgrades_base(p_mesa);
  insert into public.recursos_sobrevivencia (mesa_id, base_liberada) values (p_mesa, p_liberada)
    on conflict (mesa_id) do update set base_liberada = excluded.base_liberada, atualizado_em = now(), atualizado_por = auth.uid();
  select jsonb_build_object('comidas', comidas, 'aguas', aguas, 'sucatas', sucatas, 'base_liberada', base_liberada)
    into v_resultado from public.recursos_sobrevivencia where mesa_id = p_mesa;
  return v_resultado;
end $$;

create or replace function public.construir_upgrade_base(p_mesa uuid, p_chave text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_up public.upgrades_base%rowtype; v_sucatas integer; v_custo integer; v_nivel integer;
begin
  if not public.eh_mestre(p_mesa) then raise exception 'Só o mestre pode construir upgrades' using errcode = '42501'; end if;
  perform public.garantir_upgrades_base(p_mesa);
  select * into v_up from public.upgrades_base where mesa_id = p_mesa and chave = p_chave for update;
  if not found then raise exception 'Upgrade não encontrado'; end if;
  if v_up.nivel >= v_up.nivel_max then raise exception 'Upgrade já está no nível máximo'; end if;
  if v_up.secreto and not v_up.revelado then raise exception 'Revele o upgrade antes de construí-lo'; end if;
  if v_up.requisito is not null then
    select nivel into v_nivel from public.upgrades_base where mesa_id = p_mesa and chave = v_up.requisito;
    if coalesce(v_nivel, 0) < 1 then raise exception 'Construa o upgrade anterior primeiro'; end if;
  end if;
  v_custo := v_up.custo + v_up.nivel;
  insert into public.recursos_sobrevivencia (mesa_id) values (p_mesa) on conflict (mesa_id) do nothing;
  select sucatas into v_sucatas from public.recursos_sobrevivencia where mesa_id = p_mesa for update;
  if v_sucatas < v_custo then raise exception 'Sucatas insuficientes'; end if;
  update public.recursos_sobrevivencia set sucatas = sucatas - v_custo, atualizado_em = now(), atualizado_por = auth.uid()
    where mesa_id = p_mesa returning sucatas into v_sucatas;
  update public.upgrades_base set nivel = nivel + 1, atualizado_em = now()
    where mesa_id = p_mesa and chave = p_chave returning nivel into v_nivel;
  return jsonb_build_object('chave', p_chave, 'nivel', v_nivel, 'sucatas', v_sucatas);
end $$;

create or replace function public.revelar_upgrade_base(p_mesa uuid, p_chave text)
returns boolean language plpgsql security definer set search_path = public as $$
begin
  if not public.eh_mestre(p_mesa) then raise exception 'Só o mestre pode revelar upgrades' using errcode = '42501'; end if;
  update public.upgrades_base set revelado = true, atualizado_em = now() where mesa_id = p_mesa and chave = p_chave and secreto;
  if not found then raise exception 'Upgrade secreto não encontrado'; end if;
  return true;
end $$;

create or replace function public.publicar_missao_radio(p_mesa uuid, p_titulo text, p_mensagem text, p_prazo text default '')
returns public.missoes_radio language plpgsql security definer set search_path = public as $$
declare v_linha public.missoes_radio%rowtype; v_radio integer;
begin
  if not public.eh_mestre(p_mesa) then raise exception 'Só o mestre pode transmitir missões' using errcode = '42501'; end if;
  select nivel into v_radio from public.upgrades_base where mesa_id = p_mesa and chave = 'radio';
  if coalesce(v_radio, 0) < 1 then raise exception 'O rádio ainda não foi construído'; end if;
  insert into public.missoes_radio (mesa_id, titulo, mensagem, prazo, criado_por)
    values (p_mesa, trim(p_titulo), trim(p_mensagem), trim(coalesce(p_prazo, '')), auth.uid()) returning * into v_linha;
  return v_linha;
end $$;

create or replace function public.definir_estado_missao_radio(p_id bigint, p_estado text)
returns public.missoes_radio language plpgsql security definer set search_path = public as $$
declare v_linha public.missoes_radio%rowtype;
begin
  if p_estado not in ('ativa', 'concluida', 'perdida') then raise exception 'Estado inválido'; end if;
  select * into v_linha from public.missoes_radio where id = p_id;
  if not found or not public.eh_mestre(v_linha.mesa_id) then raise exception 'Missão não encontrada ou acesso negado' using errcode = '42501'; end if;
  update public.missoes_radio set estado = p_estado, atualizado_em = now() where id = p_id returning * into v_linha;
  return v_linha;
end $$;

revoke all on function public.garantir_upgrades_base(uuid) from public;
revoke all on function public.ajustar_recurso_sobrevivencia(uuid, text, integer) from public;
revoke all on function public.definir_base_liberada(uuid, boolean) from public;
revoke all on function public.construir_upgrade_base(uuid, text) from public;
revoke all on function public.revelar_upgrade_base(uuid, text) from public;
revoke all on function public.publicar_missao_radio(uuid, text, text, text) from public;
revoke all on function public.definir_estado_missao_radio(bigint, text) from public;
grant execute on function public.garantir_upgrades_base(uuid) to authenticated;
grant execute on function public.ajustar_recurso_sobrevivencia(uuid, text, integer) to authenticated;
grant execute on function public.definir_base_liberada(uuid, boolean) to authenticated;
grant execute on function public.construir_upgrade_base(uuid, text) to authenticated;
grant execute on function public.revelar_upgrade_base(uuid, text) to authenticated;
grant execute on function public.publicar_missao_radio(uuid, text, text, text) to authenticated;
grant execute on function public.definir_estado_missao_radio(bigint, text) to authenticated;

do $$ begin
  begin alter publication supabase_realtime add table public.upgrades_base; exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table public.missoes_radio; exception when duplicate_object then null; end;
end $$;
commit;
