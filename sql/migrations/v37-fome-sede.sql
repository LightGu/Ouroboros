-- v37 — estoque compartilhado e registro diário de fome/sede

begin;

create table if not exists public.recursos_sobrevivencia (
  mesa_id uuid primary key references public.mesas(id) on delete cascade,
  comidas integer not null default 0 check (comidas between 0 and 1000000),
  aguas integer not null default 0 check (aguas between 0 and 1000000),
  atualizado_em timestamptz not null default now(),
  atualizado_por uuid references auth.users(id) on delete set null
);

create table if not exists public.consumos_sobrevivencia (
  personagem_id uuid primary key references public.personagens(id) on delete cascade,
  mesa_id uuid not null references public.mesas(id) on delete cascade,
  alimentado_em date,
  hidratado_em date,
  atualizado_em timestamptz not null default now(),
  atualizado_por uuid references auth.users(id) on delete set null,
  unique (personagem_id, mesa_id)
);

create index if not exists idx_consumos_sobrevivencia_mesa
  on public.consumos_sobrevivencia (mesa_id);

alter table public.recursos_sobrevivencia enable row level security;
alter table public.consumos_sobrevivencia enable row level security;

drop policy if exists recursos_sobrevivencia_ler on public.recursos_sobrevivencia;
create policy recursos_sobrevivencia_ler on public.recursos_sobrevivencia
  for select to authenticated using (public.eh_membro(mesa_id));

drop policy if exists consumos_sobrevivencia_ler on public.consumos_sobrevivencia;
create policy consumos_sobrevivencia_ler on public.consumos_sobrevivencia
  for select to authenticated using (public.eh_membro(mesa_id));

revoke all on public.recursos_sobrevivencia, public.consumos_sobrevivencia from anon, authenticated;
grant select on public.recursos_sobrevivencia, public.consumos_sobrevivencia to authenticated;

create or replace function public.data_sobrevivencia_atual()
returns date language sql stable set search_path = public as $$
  select (now() at time zone 'America/Sao_Paulo')::date;
$$;

create or replace function public.ajustar_recursos_sobrevivencia(
  p_mesa uuid, p_comidas integer, p_aguas integer
)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not public.eh_mestre(p_mesa) then
    raise exception 'Só o mestre pode ajustar os mantimentos' using errcode = '42501';
  end if;
  if p_comidas is null or p_aguas is null or p_comidas < 0 or p_aguas < 0
     or p_comidas > 1000000 or p_aguas > 1000000 then
    raise exception 'Quantidade de mantimentos inválida';
  end if;

  insert into public.recursos_sobrevivencia
    (mesa_id, comidas, aguas, atualizado_em, atualizado_por)
  values (p_mesa, p_comidas, p_aguas, now(), auth.uid())
  on conflict (mesa_id) do update set
    comidas = excluded.comidas, aguas = excluded.aguas,
    atualizado_em = now(), atualizado_por = auth.uid();

  return jsonb_build_object(
    'comidas', p_comidas, 'aguas', p_aguas,
    'hoje', public.data_sobrevivencia_atual()
  );
end $$;

create or replace function public.definir_consumo_sobrevivencia(
  p_personagem uuid, p_tipo text, p_consumiu boolean
)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_mesa uuid;
  v_dono uuid;
  v_rapido boolean;
  v_hoje date := public.data_sobrevivencia_atual();
  v_alimentado date;
  v_hidratado date;
  v_ja_consumiu boolean;
  v_comidas integer;
  v_aguas integer;
begin
  if p_tipo not in ('comida', 'agua') or p_consumiu is null then
    raise exception 'Tipo de consumo inválido';
  end if;

  select mesa_id, dono_id, rapido into v_mesa, v_dono, v_rapido
    from public.personagens where id = p_personagem;
  if v_mesa is null then raise exception 'Personagem não encontrado'; end if;
  if v_rapido then raise exception 'Personagens rápidos não usam fome e sede'; end if;
  if not public.eh_mestre(v_mesa) and v_dono is distinct from auth.uid() then
    raise exception 'Você não pode alterar este personagem' using errcode = '42501';
  end if;
  if not p_consumiu and not public.eh_mestre(v_mesa) then
    raise exception 'Só o mestre pode desfazer um consumo' using errcode = '42501';
  end if;

  insert into public.recursos_sobrevivencia (mesa_id)
    values (v_mesa) on conflict (mesa_id) do nothing;
  select comidas, aguas into v_comidas, v_aguas
    from public.recursos_sobrevivencia where mesa_id = v_mesa for update;

  insert into public.consumos_sobrevivencia (personagem_id, mesa_id)
    values (p_personagem, v_mesa) on conflict (personagem_id) do nothing;
  select alimentado_em, hidratado_em into v_alimentado, v_hidratado
    from public.consumos_sobrevivencia where personagem_id = p_personagem for update;

  v_ja_consumiu := coalesce(case when p_tipo = 'comida'
    then v_alimentado = v_hoje else v_hidratado = v_hoje end, false);

  if p_consumiu and not v_ja_consumiu then
    if p_tipo = 'comida' and v_comidas <= 0 then raise exception 'Não há comida no estoque'; end if;
    if p_tipo = 'agua' and v_aguas <= 0 then raise exception 'Não há água no estoque'; end if;
    update public.recursos_sobrevivencia set
      comidas = comidas - case when p_tipo = 'comida' then 1 else 0 end,
      aguas = aguas - case when p_tipo = 'agua' then 1 else 0 end,
      atualizado_em = now(), atualizado_por = auth.uid()
      where mesa_id = v_mesa
      returning comidas, aguas into v_comidas, v_aguas;
    update public.consumos_sobrevivencia set
      alimentado_em = case when p_tipo = 'comida' then v_hoje else alimentado_em end,
      hidratado_em = case when p_tipo = 'agua' then v_hoje else hidratado_em end,
      atualizado_em = now(), atualizado_por = auth.uid()
      where personagem_id = p_personagem;
  elsif not p_consumiu and v_ja_consumiu then
    update public.recursos_sobrevivencia set
      comidas = comidas + case when p_tipo = 'comida' then 1 else 0 end,
      aguas = aguas + case when p_tipo = 'agua' then 1 else 0 end,
      atualizado_em = now(), atualizado_por = auth.uid()
      where mesa_id = v_mesa
      returning comidas, aguas into v_comidas, v_aguas;
    update public.consumos_sobrevivencia set
      alimentado_em = case when p_tipo = 'comida' then null else alimentado_em end,
      hidratado_em = case when p_tipo = 'agua' then null else hidratado_em end,
      atualizado_em = now(), atualizado_por = auth.uid()
      where personagem_id = p_personagem;
  end if;

  select alimentado_em, hidratado_em into v_alimentado, v_hidratado
    from public.consumos_sobrevivencia where personagem_id = p_personagem;
  return jsonb_build_object(
    'personagem_id', p_personagem, 'comidas', v_comidas, 'aguas', v_aguas,
    'alimentado_em', v_alimentado, 'hidratado_em', v_hidratado, 'hoje', v_hoje
  );
end $$;

revoke all on function public.data_sobrevivencia_atual() from public;
revoke all on function public.ajustar_recursos_sobrevivencia(uuid, integer, integer) from public;
revoke all on function public.definir_consumo_sobrevivencia(uuid, text, boolean) from public;
grant execute on function public.data_sobrevivencia_atual() to authenticated;
grant execute on function public.ajustar_recursos_sobrevivencia(uuid, integer, integer) to authenticated;
grant execute on function public.definir_consumo_sobrevivencia(uuid, text, boolean) to authenticated;

do $$ begin
  begin alter publication supabase_realtime add table public.recursos_sobrevivencia; exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table public.consumos_sobrevivencia; exception when duplicate_object then null; end;
end $$;

commit;
