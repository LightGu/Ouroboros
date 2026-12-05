-- v39 — loot expandido para ajuda comunitária e pesquisa da cura
begin;

alter table public.recursos_sobrevivencia
  add column if not exists medicamentos integer not null default 0,
  add column if not exists reagentes integer not null default 0,
  add column if not exists amostras integer not null default 0;

alter table public.recursos_sobrevivencia drop constraint if exists recursos_sobrevivencia_medicamentos_check;
alter table public.recursos_sobrevivencia add constraint recursos_sobrevivencia_medicamentos_check check (medicamentos between 0 and 1000000);
alter table public.recursos_sobrevivencia drop constraint if exists recursos_sobrevivencia_reagentes_check;
alter table public.recursos_sobrevivencia add constraint recursos_sobrevivencia_reagentes_check check (reagentes between 0 and 1000000);
alter table public.recursos_sobrevivencia drop constraint if exists recursos_sobrevivencia_amostras_check;
alter table public.recursos_sobrevivencia add constraint recursos_sobrevivencia_amostras_check check (amostras between 0 and 1000000);

create or replace function public.ajustar_recurso_sobrevivencia(p_mesa uuid, p_recurso text, p_delta integer)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_comidas integer; v_aguas integer; v_sucatas integer;
  v_medicamentos integer; v_reagentes integer; v_amostras integer;
  v_base boolean; v_novo integer;
begin
  if not public.eh_mestre(p_mesa) then raise exception 'Só o mestre pode ajustar os recursos' using errcode = '42501'; end if;
  if p_recurso not in ('comidas', 'aguas', 'sucatas', 'medicamentos', 'reagentes', 'amostras')
     or p_delta not in (-1, 1) then raise exception 'Ajuste de recurso inválido'; end if;
  insert into public.recursos_sobrevivencia (mesa_id) values (p_mesa) on conflict (mesa_id) do nothing;
  select comidas, aguas, sucatas, medicamentos, reagentes, amostras, base_liberada
    into v_comidas, v_aguas, v_sucatas, v_medicamentos, v_reagentes, v_amostras, v_base
    from public.recursos_sobrevivencia where mesa_id = p_mesa for update;
  v_novo := case p_recurso
    when 'comidas' then v_comidas + p_delta when 'aguas' then v_aguas + p_delta
    when 'sucatas' then v_sucatas + p_delta when 'medicamentos' then v_medicamentos + p_delta
    when 'reagentes' then v_reagentes + p_delta else v_amostras + p_delta end;
  if v_novo not between 0 and 1000000 then raise exception 'O recurso não pode ficar negativo'; end if;
  update public.recursos_sobrevivencia set
    comidas = case when p_recurso = 'comidas' then v_novo else comidas end,
    aguas = case when p_recurso = 'aguas' then v_novo else aguas end,
    sucatas = case when p_recurso = 'sucatas' then v_novo else sucatas end,
    medicamentos = case when p_recurso = 'medicamentos' then v_novo else medicamentos end,
    reagentes = case when p_recurso = 'reagentes' then v_novo else reagentes end,
    amostras = case when p_recurso = 'amostras' then v_novo else amostras end,
    atualizado_em = now(), atualizado_por = auth.uid() where mesa_id = p_mesa
    returning comidas, aguas, sucatas, medicamentos, reagentes, amostras, base_liberada
      into v_comidas, v_aguas, v_sucatas, v_medicamentos, v_reagentes, v_amostras, v_base;
  return jsonb_build_object(
    'comidas', v_comidas, 'aguas', v_aguas, 'sucatas', v_sucatas,
    'medicamentos', v_medicamentos, 'reagentes', v_reagentes, 'amostras', v_amostras,
    'base_liberada', v_base);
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
  select jsonb_build_object(
    'comidas', comidas, 'aguas', aguas, 'sucatas', sucatas,
    'medicamentos', medicamentos, 'reagentes', reagentes, 'amostras', amostras,
    'base_liberada', base_liberada)
    into v_resultado from public.recursos_sobrevivencia where mesa_id = p_mesa;
  return v_resultado;
end $$;

commit;
