-- ============================================================
-- Mesa do Mestre — schema Supabase
-- Rode este arquivo inteiro no SQL Editor do Supabase.
-- Pode rodar de novo sem medo: é idempotente.
-- ============================================================

-- ---------- TABELAS ----------

create table if not exists public.perfis (
  id         uuid primary key references auth.users on delete cascade,
  nome       text not null default 'Agente',
  foto       text,
  criado_em  timestamptz not null default now()
);

create table if not exists public.mesas (
  id         uuid primary key default gen_random_uuid(),
  nome       text not null,
  mestre_id  uuid not null references auth.users on delete cascade,
  codigo     text not null unique,
  sistema    text not null default 'ouroboros' check (sistema in ('ouroboros', 'dnd5e')),
  criado_em  timestamptz not null default now()
);

alter table public.mesas add column if not exists sistema text not null default 'ouroboros';
alter table public.mesas drop constraint if exists mesas_sistema_check;
alter table public.mesas add constraint mesas_sistema_check check (sistema in ('ouroboros', 'dnd5e'));

create table if not exists public.membros (
  mesa_id    uuid not null references public.mesas on delete cascade,
  user_id    uuid not null references auth.users on delete cascade,
  papel      text not null check (papel in ('mestre', 'jogador')),
  entrou_em  timestamptz not null default now(),
  primary key (mesa_id, user_id)
);

create table if not exists public.personagens (
  id              uuid primary key default gen_random_uuid(),
  mesa_id         uuid not null references public.mesas on delete cascade,
  dono_id         uuid references auth.users on delete set null,
  ordem           int  not null default 0,
  rapido          boolean not null default false,
  oculto          boolean not null default false,
  dados           jsonb not null default '{}'::jsonb,
  atualizado_em   timestamptz not null default now(),
  atualizado_por  uuid references auth.users on delete set null
);

create index if not exists idx_personagens_mesa on public.personagens (mesa_id, ordem);

-- Anotações do mestre ficam FORA de `dados`: RLS é por linha, não por coluna,
-- então a única forma de o jogador nunca receber esse texto é ele morar em outra tabela.
create table if not exists public.notas_mestre (
  personagem_id uuid primary key references public.personagens on delete cascade,
  mesa_id       uuid not null references public.mesas on delete cascade,
  texto         text not null default ''
);

create table if not exists public.logs (
  id               bigserial primary key,
  mesa_id          uuid not null references public.mesas on delete cascade,
  personagem_id    uuid,
  personagem_nome  text,
  autor_id         uuid,
  autor_nome       text,
  acao             text not null,          -- 'criou' | 'removeu' | 'vida' | 'ficha'
  detalhe          text,
  criado_em        timestamptz not null default now()
);

create index if not exists idx_logs_mesa on public.logs (mesa_id, criado_em desc);

-- ---------- FUNÇÕES DE APOIO ----------
-- SECURITY DEFINER de propósito: se a policy de `membros` consultasse `membros`
-- direto, o Postgres entraria em recursão infinita.

create or replace function public.eh_membro(m uuid)
returns boolean language sql security definer stable set search_path = public as $$
  select exists (select 1 from membros where mesa_id = m and user_id = auth.uid());
$$;

create or replace function public.eh_mestre(m uuid)
returns boolean language sql security definer stable set search_path = public as $$
  select exists (select 1 from mesas where id = m and mestre_id = auth.uid());
$$;

create or replace function public.compartilha_mesa(outro uuid)
returns boolean language sql security definer stable set search_path = public as $$
  select outro = auth.uid() or exists (
    select 1 from public.membros eu
    join public.membros pessoa on pessoa.mesa_id = eu.mesa_id
    where eu.user_id = auth.uid() and pessoa.user_id = outro
  );
$$;

-- ---------- PERFIL AUTOMÁTICO NO CADASTRO ----------

create or replace function public.novo_usuario()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.perfis (id, nome)
  values (new.id, coalesce(nullif(new.raw_user_meta_data->>'nome', ''), split_part(new.email, '@', 1)))
  on conflict (id) do nothing;
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.novo_usuario();

-- ---------- CRIAR / ENTRAR EM MESA ----------

create table if not exists public.tentativas_entrada (
  user_id uuid primary key references auth.users on delete cascade,
  janela timestamptz not null,
  quantidade smallint not null check (quantidade between 1 and 100)
);
alter table public.tentativas_entrada enable row level security;
revoke all on public.tentativas_entrada from anon, authenticated;

drop function if exists public.criar_mesa(text);
drop function if exists public.criar_mesa(text, text);
create or replace function public.criar_mesa(p_nome text, p_sistema text default 'ouroboros')
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_codigo text; v_nome text; v_sistema text;
begin
  if auth.uid() is null then raise exception 'Precisa estar logado'; end if;
  v_nome := coalesce(nullif(trim(p_nome), ''), 'Minha mesa');
  if length(v_nome) > 80 then raise exception 'Nome da mesa longo demais'; end if;
  v_sistema := lower(coalesce(nullif(trim(p_sistema), ''), 'ouroboros'));
  if v_sistema not in ('ouroboros', 'dnd5e') then raise exception 'Sistema de RPG inválido'; end if;
  loop
    v_codigo := upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6));
    exit when not exists (select 1 from public.mesas where codigo = v_codigo);
  end loop;
  insert into public.mesas (nome, mestre_id, codigo, sistema)
  values (v_nome, auth.uid(), v_codigo, v_sistema) returning id into v_id;
  insert into public.membros (mesa_id, user_id, papel) values (v_id, auth.uid(), 'mestre');
  return v_id;
end $$;

-- Retorna NULL em falhas para manter o contador gravado e não revelar se o código existe.
create or replace function public.entrar_na_mesa(p_codigo text)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_mesa uuid; v_quantidade int; v_agora timestamptz := clock_timestamp();
begin
  if auth.uid() is null then raise exception 'Precisa estar logado'; end if;
  insert into public.tentativas_entrada (user_id, janela, quantidade)
  values (auth.uid(), v_agora, 1)
  on conflict (user_id) do update set
    quantidade = case when tentativas_entrada.janela < v_agora - interval '1 minute'
                      then 1 else least(100, tentativas_entrada.quantidade + 1) end,
    janela = case when tentativas_entrada.janela < v_agora - interval '1 minute'
                  then v_agora else tentativas_entrada.janela end
  returning quantidade into v_quantidade;
  if v_quantidade > 10 or p_codigo is null or length(trim(p_codigo)) <> 6 then return null; end if;
  select id into v_mesa from public.mesas where codigo = upper(trim(p_codigo));
  if v_mesa is null then return null; end if;
  insert into public.membros (mesa_id, user_id, papel)
  values (v_mesa, auth.uid(), 'jogador') on conflict (mesa_id, user_id) do nothing;
  return v_mesa;
end $$;

-- o bloco v2 mais abaixo redefine esta função com uma coluna a mais;
-- o drop deixa o arquivo rodável quantas vezes for preciso
drop function if exists public.minhas_mesas();
create or replace function public.minhas_mesas()
returns table (id uuid, nome text, codigo text, papel text, mestre_id uuid, sistema text)
language sql security definer stable set search_path = public as $$
  select m.id, m.nome, m.codigo, mb.papel, m.mestre_id, m.sistema
  from mesas m
  join membros mb on mb.mesa_id = m.id
  where mb.user_id = auth.uid()
  order by m.criado_em;
$$;

-- ---------- LOG AUTOMÁTICO ----------
-- Roda no banco, não no navegador: o jogador não tem como "esquecer" de registrar.

create or replace function public.registrar_log()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_autor      uuid := auth.uid();
  v_autor_nome text;
  v_nome       text;
  v_vida       text := '';
  v_ficha      text := '';
  antes        jsonb;
  depois       jsonb;
  v_id         bigint;
begin
  select nome into v_autor_nome from perfis where id = v_autor;
  v_autor_nome := coalesce(v_autor_nome, 'alguém');

  if TG_OP = 'DELETE' then
    -- se a mesa inteira está sendo apagada, não há log a guardar
    if exists (select 1 from mesas where id = OLD.mesa_id) then
      insert into logs (mesa_id, personagem_id, personagem_nome, autor_id, autor_nome, acao, detalhe)
      values (OLD.mesa_id, OLD.id, coalesce(OLD.dados->>'nome', 'sem nome'), v_autor, v_autor_nome,
              'removeu', 'tirou da mesa');
    end if;
    return OLD;
  end if;

  v_nome := coalesce(nullif(NEW.dados->>'nome', ''), 'sem nome');

  if TG_OP = 'INSERT' then
    insert into logs (mesa_id, personagem_id, personagem_nome, autor_id, autor_nome, acao, detalhe)
    values (NEW.mesa_id, NEW.id, v_nome, v_autor, v_autor_nome, 'criou',
            case when NEW.rapido then 'personagem rápido' else 'ficha nova' end);
    return NEW;
  end if;

  antes  := OLD.dados;
  depois := NEW.dados;

  -- PV / PE / Sanidade: sempre viram log próprio, é o que interessa na sessão
  if (antes->'pv'->>'atual') is distinct from (depois->'pv'->>'atual')
     and (antes->'pv'->>'atual') is not null and (depois->'pv'->>'atual') is not null then
    v_vida := v_vida || format('PV %s → %s. ', antes->'pv'->>'atual', depois->'pv'->>'atual');
  end if;
  if (antes->'pe'->>'atual') is distinct from (depois->'pe'->>'atual')
     and (antes->'pe'->>'atual') is not null and (depois->'pe'->>'atual') is not null then
    v_vida := v_vida || format('PE %s → %s. ', antes->'pe'->>'atual', depois->'pe'->>'atual');
  end if;
  if (antes->'san'->>'atual') is distinct from (depois->'san'->>'atual')
     and (antes->'san'->>'atual') is not null and (depois->'san'->>'atual') is not null then
    v_vida := v_vida || format('SAN %s → %s. ', antes->'san'->>'atual', depois->'san'->>'atual');
  end if;

  if v_vida <> '' then
    insert into logs (mesa_id, personagem_id, personagem_nome, autor_id, autor_nome, acao, detalhe)
    values (NEW.mesa_id, NEW.id, v_nome, v_autor, v_autor_nome, 'vida', trim(v_vida));
  end if;

  -- Demais campos da ficha
  if (antes - 'pv' - 'pe' - 'san') is distinct from (depois - 'pv' - 'pe' - 'san') then
    if (antes->>'nome') is distinct from (depois->>'nome') then
      v_ficha := format('renomeou de "%s" para "%s"', coalesce(antes->>'nome','sem nome'), v_nome);
    else
      v_ficha := 'mexeu na ficha';
    end if;

    -- Digitar na ficha dispara muitos updates. Se já existe um log de ficha
    -- do mesmo autor nos últimos 5 min, atualiza ele em vez de empilhar.
    select id into v_id from logs
     where personagem_id = NEW.id and autor_id = v_autor and acao = 'ficha'
       and criado_em > now() - interval '5 minutes'
     order by criado_em desc limit 1;

    if v_id is not null then
      update logs set criado_em = now(), detalhe = v_ficha, personagem_nome = v_nome where id = v_id;
    else
      insert into logs (mesa_id, personagem_id, personagem_nome, autor_id, autor_nome, acao, detalhe)
      values (NEW.mesa_id, NEW.id, v_nome, v_autor, v_autor_nome, 'ficha', v_ficha);
    end if;
  end if;

  return NEW;
end $$;

drop trigger if exists trg_log_personagens on public.personagens;
create trigger trg_log_personagens
  after insert or update or delete on public.personagens
  for each row execute function public.registrar_log();

-- mantém atualizado_em/por sempre corretos, sem depender do cliente
create or replace function public.carimbar()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  NEW.atualizado_em  := now();
  NEW.atualizado_por := auth.uid();
  return NEW;
end $$;

drop trigger if exists trg_carimbar on public.personagens;
create trigger trg_carimbar
  before insert or update on public.personagens
  for each row execute function public.carimbar();

-- Uma ficha pertence à campanha em que nasceu. Mover entre mesas por update
-- contornaria as regras de criação e pode misturar dados de campanhas.
create or replace function public.bloquear_troca_mesa_personagem()
returns trigger language plpgsql set search_path = public as $$
begin
  if NEW.mesa_id <> OLD.mesa_id then
    raise exception 'Não é permitido mover personagem entre mesas';
  end if;
  return NEW;
end $$;
drop trigger if exists trg_bloquear_troca_mesa_personagem on public.personagens;
create trigger trg_bloquear_troca_mesa_personagem
  before update on public.personagens
  for each row execute function public.bloquear_troca_mesa_personagem();

-- ---------- RLS ----------

alter table public.perfis        enable row level security;
alter table public.mesas         enable row level security;
alter table public.membros       enable row level security;
alter table public.personagens   enable row level security;
alter table public.notas_mestre  enable row level security;
alter table public.logs          enable row level security;

drop policy if exists perfis_ler    on public.perfis;
drop policy if exists perfis_editar on public.perfis;
create policy perfis_ler    on public.perfis for select to authenticated using (public.compartilha_mesa(id));
create policy perfis_editar on public.perfis for update to authenticated using (id = auth.uid()) with check (id = auth.uid());

drop policy if exists mesas_ler      on public.mesas;
drop policy if exists mesas_editar   on public.mesas;
drop policy if exists mesas_apagar   on public.mesas;
create policy mesas_ler    on public.mesas for select to authenticated using (public.eh_membro(id));
create policy mesas_editar on public.mesas for update to authenticated using (mestre_id = auth.uid());
create policy mesas_apagar on public.mesas for delete to authenticated using (mestre_id = auth.uid());

drop policy if exists membros_ler    on public.membros;
drop policy if exists membros_sair   on public.membros;
create policy membros_ler  on public.membros for select to authenticated using (public.eh_membro(mesa_id));
create policy membros_sair on public.membros for delete to authenticated
  using (user_id = auth.uid() or public.eh_mestre(mesa_id));

-- Jogador só enxerga fichas públicas e não ocultas. O dono e o mestre enxergam tudo.
drop policy if exists pers_ler    on public.personagens;
drop policy if exists pers_criar  on public.personagens;
drop policy if exists pers_editar on public.personagens;
drop policy if exists pers_apagar on public.personagens;

create policy pers_ler on public.personagens for select to authenticated
  using (public.eh_membro(mesa_id) and (not oculto or public.eh_mestre(mesa_id))
    and (public.eh_mestre(mesa_id) or dono_id = auth.uid()
         or coalesce(dados->>'fichaPrivada', 'true') <> 'true'));

-- personagem rápido e ficha oculta são ferramentas de mestre
create policy pers_criar on public.personagens for insert to authenticated
  with check (
    public.eh_membro(mesa_id)
    and (not rapido  or public.eh_mestre(mesa_id))
    and (not oculto  or public.eh_mestre(mesa_id))
    and (public.eh_mestre(mesa_id) or dono_id = auth.uid())
  );

create policy pers_editar on public.personagens for update to authenticated
  using  (public.eh_mestre(mesa_id) or dono_id = auth.uid())
  with check (
    public.eh_membro(mesa_id)
    and (public.eh_mestre(mesa_id)
      or (dono_id = auth.uid() and not rapido and not oculto))
  );

create policy pers_apagar on public.personagens for delete to authenticated
  using (public.eh_mestre(mesa_id) or dono_id = auth.uid());

-- Anotações do mestre: só o mestre, ponto.
drop policy if exists notas_mestre_tudo on public.notas_mestre;
create policy notas_mestre_tudo on public.notas_mestre for all to authenticated
  using (public.eh_mestre(mesa_id)) with check (public.eh_mestre(mesa_id));

-- Logs: só o mestre lê. A escrita é do trigger (SECURITY DEFINER), não do cliente.
drop policy if exists logs_ler on public.logs;
create policy logs_ler on public.logs for select to authenticated using (public.eh_mestre(mesa_id));

-- ---------- REALTIME ----------

do $$
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    create publication supabase_realtime;
  end if;
  begin alter publication supabase_realtime add table public.personagens; exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table public.logs;        exception when duplicate_object then null; end;
end $$;

-- ---------- STORAGE (retratos) ----------

insert into storage.buckets (id, name, public)
values ('retratos', 'retratos', true)
on conflict (id) do nothing;

do $$
begin
  drop policy if exists retratos_ler    on storage.objects;
  drop policy if exists retratos_enviar on storage.objects;
  drop policy if exists retratos_trocar on storage.objects;
  drop policy if exists retratos_apagar on storage.objects;

  create policy retratos_ler    on storage.objects for select using (bucket_id = 'retratos');
  create policy retratos_enviar on storage.objects for insert to authenticated with check (
    bucket_id = 'retratos'
    and public.eh_membro(((storage.foldername(name))[1])::uuid)
    and (public.eh_mestre(((storage.foldername(name))[1])::uuid)
         or (storage.foldername(name))[2] = auth.uid()::text)
  );
  create policy retratos_trocar on storage.objects for update to authenticated using (
    bucket_id = 'retratos'
    and public.eh_membro(((storage.foldername(name))[1])::uuid)
    and (public.eh_mestre(((storage.foldername(name))[1])::uuid)
         or (storage.foldername(name))[2] = auth.uid()::text)
  ) with check (
    bucket_id = 'retratos'
    and public.eh_membro(((storage.foldername(name))[1])::uuid)
    and (public.eh_mestre(((storage.foldername(name))[1])::uuid)
         or (storage.foldername(name))[2] = auth.uid()::text)
  );
  create policy retratos_apagar on storage.objects for delete to authenticated using (
    bucket_id = 'retratos'
    and public.eh_membro(((storage.foldername(name))[1])::uuid)
    and (public.eh_mestre(((storage.foldername(name))[1])::uuid)
         or (storage.foldername(name))[2] = auth.uid()::text)
  );
exception when insufficient_privilege then
  raise notice 'Sem permissão pra mexer nas policies de storage. Crie as 4 regras do bucket "retratos" pelo painel (Storage > Policies).';
end $$;


-- ============================================================
-- v2 — rolagens, iniciativa compartilhada, mapa com fog of war
-- ============================================================

-- ---------- COMBATE COMPARTILHADO ----------
-- Fica na mesa pra todo mundo ver de quem é a vez. Só o mestre escreve
-- (a policy mesas_editar já garante isso).

alter table public.mesas
  add column if not exists combate jsonb not null
  default '{"ativo": false, "indice": 0, "rodada": 1}'::jsonb;

drop function if exists public.minhas_mesas();
create or replace function public.minhas_mesas()
returns table (id uuid, nome text, codigo text, papel text, mestre_id uuid, combate jsonb, sistema text)
language sql security definer stable set search_path = public as $$
  select m.id, m.nome, m.codigo, mb.papel, m.mestre_id, m.combate, m.sistema
  from mesas m
  join membros mb on mb.mesa_id = m.id
  where mb.user_id = auth.uid()
  order by m.criado_em;
$$;

-- ---------- ROLAGENS ----------

create table if not exists public.rolagens (
  id               bigserial primary key,
  mesa_id          uuid not null references public.mesas on delete cascade,
  autor_id         uuid references auth.users on delete set null,
  autor_nome       text,
  personagem_nome  text,
  rotulo           text not null,        -- "Luta", "Dano — Fuzil", "Iniciativa"
  formula          text,                 -- "3d20 (maior) + 10"
  dados            int[] not null default '{}',
  descartados      int[] not null default '{}',
  resultado        int not null,
  secreta          boolean not null default false,
  criado_em        timestamptz not null default now()
);

create index if not exists idx_rolagens_mesa on public.rolagens (mesa_id, criado_em desc);

alter table public.rolagens enable row level security;

drop policy if exists rolagens_ler   on public.rolagens;
drop policy if exists rolagens_criar on public.rolagens;

-- rolagem secreta do mestre não aparece pros jogadores
create policy rolagens_ler on public.rolagens for select to authenticated
  using (public.eh_membro(mesa_id) and (not secreta or public.eh_mestre(mesa_id)));

create policy rolagens_criar on public.rolagens for insert to authenticated
  with check (
    public.eh_membro(mesa_id)
    and autor_id = auth.uid()
    and (not secreta or public.eh_mestre(mesa_id))
  );

-- A interface monta a rolagem, mas identidade, horário e limites são garantidos
-- no banco para impedir falsificação do autor e cargas excessivas pela API.
create or replace function public.validar_rolagem()
returns trigger language plpgsql set search_path = public as $$
begin
  NEW.autor_id := auth.uid();
  select nome into NEW.autor_nome from public.perfis where id = auth.uid();
  NEW.autor_nome := coalesce(NEW.autor_nome, 'Agente');
  NEW.criado_em := now();

  if NEW.secreta and not public.eh_mestre(NEW.mesa_id) then
    raise exception 'Só o mestre pode fazer rolagens secretas';
  end if;
  if length(trim(NEW.rotulo)) not between 1 and 200
     or length(coalesce(NEW.formula, '')) > 500
     or length(coalesce(NEW.personagem_nome, '')) > 200
     or cardinality(NEW.dados) > 100
     or cardinality(NEW.descartados) > 100 then
    raise exception 'Rolagem fora dos limites permitidos';
  end if;
  return NEW;
end $$;
drop trigger if exists trg_validar_rolagem on public.rolagens;
create trigger trg_validar_rolagem before insert on public.rolagens
for each row execute function public.validar_rolagem();

-- ---------- MAPAS ----------
-- fog é uma string de '0' (coberto) e '1' (revelado), uma posição por célula,
-- lida em linhas. Barato de guardar e de mandar pela rede.

create table if not exists public.mapas (
  id          uuid primary key default gen_random_uuid(),
  mesa_id     uuid not null references public.mesas on delete cascade,
  nome        text not null default 'Mapa',
  imagem      text,
  colunas     int not null default 30,
  linhas      int not null default 20,
  grade       boolean not null default true,
  fog_ligado  boolean not null default true,
  fog         text not null default '',
  ativo       boolean not null default false,
  criado_em   timestamptz not null default now()
);

create index if not exists idx_mapas_mesa on public.mapas (mesa_id);

create table if not exists public.tokens (
  id             uuid primary key default gen_random_uuid(),
  mapa_id        uuid not null references public.mapas on delete cascade,
  mesa_id        uuid not null references public.mesas on delete cascade,
  personagem_id  uuid references public.personagens on delete set null,
  nome           text not null default '',
  imagem         text,
  cor            text,
  x              real not null default 0.5,   -- fração da largura do mapa (0..1)
  y              real not null default 0.5,   -- fração da altura
  escala         real not null default 1,     -- múltiplo de uma célula
  oculto         boolean not null default false
);

create index if not exists idx_tokens_mapa on public.tokens (mapa_id);

alter table public.mapas  enable row level security;
alter table public.tokens enable row level security;

drop policy if exists mapas_ler  on public.mapas;
drop policy if exists mapas_mexer on public.mapas;
create policy mapas_ler   on public.mapas for select to authenticated using (public.eh_membro(mesa_id));
create policy mapas_mexer on public.mapas for all    to authenticated
  using (public.eh_mestre(mesa_id)) with check (public.eh_mestre(mesa_id));

drop policy if exists tokens_ler    on public.tokens;
drop policy if exists tokens_criar  on public.tokens;
drop policy if exists tokens_mover  on public.tokens;
drop policy if exists tokens_apagar on public.tokens;

create policy tokens_ler on public.tokens for select to authenticated
  using (public.eh_membro(mesa_id) and (not oculto or public.eh_mestre(mesa_id)));

create policy tokens_criar on public.tokens for insert to authenticated
  with check (public.eh_mestre(mesa_id));

-- jogador arrasta o token do próprio personagem; mestre arrasta qualquer um
create policy tokens_mover on public.tokens for update to authenticated
  using (
    public.eh_mestre(mesa_id) or exists (
      select 1 from personagens p where p.id = tokens.personagem_id and p.dono_id = auth.uid()
    )
  )
  with check (
    public.eh_mestre(mesa_id) or exists (
      select 1 from personagens p where p.id = tokens.personagem_id and p.dono_id = auth.uid()
    )
  );

create policy tokens_apagar on public.tokens for delete to authenticated
  using (public.eh_mestre(mesa_id));

-- RLS autoriza linhas, não colunas. Jogador pode mover o próprio token,
-- mas qualquer outro campo continua reservado ao mestre.
create or replace function public.proteger_token()
returns trigger language plpgsql set search_path = public as $$
declare v_mesa_mapa uuid; v_mesa_personagem uuid;
begin
  select mesa_id into v_mesa_mapa from public.mapas where id = NEW.mapa_id;
  if v_mesa_mapa is distinct from NEW.mesa_id then
    raise exception 'O mapa e o token precisam pertencer à mesma mesa';
  end if;
  if NEW.personagem_id is not null then
    select mesa_id into v_mesa_personagem from public.personagens where id = NEW.personagem_id;
    if v_mesa_personagem is distinct from NEW.mesa_id then
      raise exception 'O personagem e o token precisam pertencer à mesma mesa';
    end if;
  end if;
  if TG_OP = 'UPDATE' and not public.eh_mestre(OLD.mesa_id) and
     (NEW.mapa_id, NEW.mesa_id, NEW.personagem_id, NEW.nome, NEW.imagem,
      NEW.cor, NEW.escala, NEW.oculto)
       is distinct from
     (OLD.mapa_id, OLD.mesa_id, OLD.personagem_id, OLD.nome, OLD.imagem,
      OLD.cor, OLD.escala, OLD.oculto) then
    raise exception 'Jogadores só podem mover o próprio token';
  end if;
  if NEW.x < 0 or NEW.x > 1 or NEW.y < 0 or NEW.y > 1 then
    raise exception 'Posição do token fora do mapa';
  end if;
  return NEW;
end $$;
drop trigger if exists trg_proteger_token on public.tokens;
create trigger trg_proteger_token before insert or update on public.tokens
for each row execute function public.proteger_token();

-- ---------- REALTIME v2 ----------

do $$
begin
  begin alter publication supabase_realtime add table public.rolagens; exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table public.mapas;    exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table public.tokens;   exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table public.mesas;    exception when duplicate_object then null; end;
end $$;


-- ============================================================
-- v3 — trilha sonora da mesa
-- (munição vive dentro de personagens.dados, não precisa de tabela)
-- ============================================================

create table if not exists public.sons (
  id         uuid primary key default gen_random_uuid(),
  mesa_id    uuid not null references public.mesas on delete cascade,
  nome       text not null default 'Som',
  categoria  text not null default '',
  arquivo    text not null,
  caminho    text,                                   -- pra conseguir apagar do storage depois
  volume     real not null default 0.8,
  loop       boolean not null default false,
  ordem      int not null default 0,
  criado_em  timestamptz not null default now()
);

create index if not exists idx_sons_mesa on public.sons (mesa_id, ordem);

alter table public.sons enable row level security;

drop policy if exists sons_ler   on public.sons;
drop policy if exists sons_mexer on public.sons;

-- o som toca só na máquina do mestre, então o acervo inteiro é dele.
-- (nome de som entrega spoiler: "Rugido do que mora no subsolo")
create policy sons_ler   on public.sons for select to authenticated using (public.eh_mestre(mesa_id));
create policy sons_mexer on public.sons for all    to authenticated
  using (public.eh_mestre(mesa_id)) with check (public.eh_mestre(mesa_id));

do $$
begin
  begin alter publication supabase_realtime add table public.sons; exception when duplicate_object then null; end;
end $$;

-- bucket separado: áudio é pesado e tem regra de tamanho diferente de retrato
insert into storage.buckets (id, name, public, file_size_limit)
values ('sons', 'sons', true, 20971520)          -- 20 MB por arquivo
on conflict (id) do update set file_size_limit = 20971520;

do $$
begin
  drop policy if exists sons_storage_ler    on storage.objects;
  drop policy if exists sons_storage_enviar on storage.objects;
  drop policy if exists sons_storage_apagar on storage.objects;

  create policy sons_storage_ler    on storage.objects for select using (bucket_id = 'sons');
  create policy sons_storage_enviar on storage.objects for insert to authenticated with check (
    bucket_id = 'sons' and public.eh_mestre(((storage.foldername(name))[1])::uuid)
  );
  create policy sons_storage_apagar on storage.objects for delete to authenticated using (
    bucket_id = 'sons' and public.eh_mestre(((storage.foldername(name))[1])::uuid)
  );
exception when insufficient_privilege then
  raise notice 'Sem permissão nas policies de storage. Crie as regras do bucket "sons" pelo painel.';
end $$;


-- ============================================================
-- v4 — caderno de campanha do mestre (só ele lê, só ele escreve)
-- Os links entre anotações saem do próprio texto, no formato [[Título]],
-- então não existe tabela de arestas: o grafo é derivado na hora.
-- ============================================================

create table if not exists public.anotacoes (
  id             uuid primary key default gen_random_uuid(),
  mesa_id        uuid not null references public.mesas on delete cascade,
  tipo           text not null default 'Nota',
  titulo         text not null,
  texto          text not null default '',
  etiquetas      text[] not null default '{}',
  fixada         boolean not null default false,
  criado_em      timestamptz not null default now(),
  atualizado_em  timestamptz not null default now()
);

create index if not exists idx_anotacoes_mesa on public.anotacoes (mesa_id, atualizado_em desc);

-- título único por mesa (sem diferenciar maiúscula): é o que faz [[Fulano]]
-- apontar sempre pra uma anotação só
create unique index if not exists idx_anotacoes_titulo
  on public.anotacoes (mesa_id, lower(titulo));

alter table public.anotacoes enable row level security;

drop policy if exists anotacoes_mestre on public.anotacoes;
create policy anotacoes_mestre on public.anotacoes for all to authenticated
  using (public.eh_mestre(mesa_id)) with check (public.eh_mestre(mesa_id));

create or replace function public.carimbar_anotacao()
returns trigger language plpgsql as $$
begin
  NEW.atualizado_em := now();
  return NEW;
end $$;

drop trigger if exists trg_carimbar_anotacao on public.anotacoes;
create trigger trg_carimbar_anotacao
  before update on public.anotacoes
  for each row execute function public.carimbar_anotacao();

do $$
begin
  begin alter publication supabase_realtime add table public.anotacoes; exception when duplicate_object then null; end;
end $$;
-- ============================================================
-- v6 — celular: mensagens privadas e "outros números" do mestre
-- ============================================================

-- Personas: números falsos que o mestre usa pra falar com os jogadores
-- sem ser ele mesmo (um NPC, um número desconhecido, etc.)
create table if not exists public.personas (
  id         uuid primary key default gen_random_uuid(),
  mesa_id    uuid not null references public.mesas on delete cascade,
  nome       text not null default 'Desconhecido',
  foto       text,
  criado_em  timestamptz not null default now()
);
create index if not exists idx_personas_mesa on public.personas (mesa_id);

-- Cada mensagem tem exatamente um remetente e um destinatário, e cada lado
-- é OU um usuário OU uma persona. Os CHECKs garantem isso no banco.
create table if not exists public.mensagens (
  id           bigserial primary key,
  mesa_id      uuid not null references public.mesas on delete cascade,
  de_user      uuid references auth.users on delete set null,
  de_persona   uuid references public.personas on delete cascade,
  para_user    uuid references auth.users on delete set null,
  para_persona uuid references public.personas on delete cascade,
  texto        text not null,
  lida         boolean not null default false,
  criado_em    timestamptz not null default now(),
  constraint um_remetente    check (num_nonnulls(de_user, de_persona) = 1),
  constraint um_destinatario check (num_nonnulls(para_user, para_persona) = 1)
);
create index if not exists idx_mensagens_mesa on public.mensagens (mesa_id, criado_em);

alter table public.personas  enable row level security;
alter table public.mensagens enable row level security;

-- Persona é ferramenta de mestre, mas o jogador precisa ler o nome e a foto
-- de quem está falando com ele.
drop policy if exists personas_ler   on public.personas;
drop policy if exists personas_mexer on public.personas;
create policy personas_ler   on public.personas for select to authenticated using (public.eh_membro(mesa_id));
create policy personas_mexer on public.personas for all    to authenticated
  using (public.eh_mestre(mesa_id)) with check (public.eh_mestre(mesa_id));

-- Cada membro lê as próprias conversas. O mestre também precisa ler mensagens
-- das personas que controla, mas não enxerga conversa privada entre jogadores.
-- A visão completa existe somente no RPC protegido do Mestre Principal.
drop policy if exists msg_ler    on public.mensagens;
drop policy if exists msg_criar  on public.mensagens;
drop policy if exists msg_marcar on public.mensagens;

create policy msg_ler on public.mensagens for select to authenticated
  using (
    public.eh_membro(mesa_id)
    and (
      de_user = auth.uid()
      or para_user = auth.uid()
      or (public.eh_mestre(mesa_id) and (de_persona is not null or para_persona is not null))
    )
  );

-- Jogador só manda como ele mesmo. Só o mestre pode falar como persona.
create policy msg_criar on public.mensagens for insert to authenticated
  with check (
    public.eh_membro(mesa_id)
    and (
      (de_user = auth.uid() and de_persona is null)
      or (de_user is null and public.eh_mestre(mesa_id) and exists (
        select 1 from public.personas p where p.id = de_persona and p.mesa_id = mensagens.mesa_id
      ))
    )
    and (
      (para_user is not null and para_persona is null and exists (
        select 1 from public.membros mb where mb.mesa_id = mensagens.mesa_id and mb.user_id = para_user
      ))
      or (para_user is null and para_persona is not null and de_persona is null and exists (
        select 1 from public.personas p where p.id = para_persona and p.mesa_id = mensagens.mesa_id
      ))
    )
    and length(trim(texto)) between 1 and 900
  );

-- Confirmação de leitura vive em `leituras`; mensagens são imutáveis.
revoke update on public.mensagens from authenticated;

do $$
begin
  begin alter publication supabase_realtime add table public.mensagens; exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table public.personas;  exception when duplicate_object then null; end;
end $$;
-- ============================================================
-- v7 — "Tornar meu personagem"
-- Um personagem sem dono só o mestre edita, então o jogador não conseguiria
-- se apropriar dele por UPDATE normal. Esta função faz isso de forma atômica,
-- e só quando a ficha está mesmo livre.
-- ============================================================

create or replace function public.reivindicar_personagem(p_id uuid, p_cor text default null)
returns boolean language plpgsql security definer set search_path = public as $$
declare v_mesa uuid; v_alteradas int;
begin
  if auth.uid() is null then raise exception 'Precisa estar logado'; end if;
  select mesa_id into v_mesa from public.personagens where id = p_id;
  if v_mesa is null then raise exception 'Personagem não encontrado'; end if;
  if not public.eh_membro(v_mesa) then raise exception 'Você não está nesta mesa'; end if;
  if p_cor is not null and p_cor !~ '^#[0-9A-Fa-f]{6}$' then raise exception 'Cor inválida'; end if;
  update public.personagens
     set dono_id = auth.uid(),
         dados = case when p_cor is null then dados else jsonb_set(dados, '{cor}', to_jsonb(p_cor)) end
   where id = p_id and dono_id is null;
  get diagnostics v_alteradas = row_count;
  if v_alteradas <> 1 then raise exception 'Este personagem já tem dono'; end if;
  return true;
end $$;

-- O mestre libera uma ficha para os jogadores reivindicarem.
create or replace function public.liberar_personagem(p_id uuid)
returns boolean language plpgsql security definer set search_path = public as $$
declare v_mesa uuid;
begin
  select mesa_id into v_mesa from personagens where id = p_id;
  if v_mesa is null then raise exception 'Personagem não encontrado'; end if;
  if not public.eh_mestre(v_mesa) then raise exception 'Só o mestre libera fichas'; end if;
  update personagens set dono_id = null where id = p_id;
  return true;
end $$;
-- ============================================================
-- v8 — até onde cada um leu, por conversa
--
-- Por que não usar `mensagens.lida`: o mestre lê a linha inteira da mensagem,
-- então enxergaria a marca de leitura junto. RLS filtra linha, não coluna.
-- Aqui cada pessoa só alcança as PRÓPRIAS linhas — nem o mestre vê.
-- ============================================================

create table if not exists public.leituras (
  user_id   uuid not null references auth.users on delete cascade,
  mesa_id   uuid not null references public.mesas on delete cascade,
  chave     text not null,            -- 'u:<id>' ou 'p:<id>': o outro lado da conversa
  lido_ate  timestamptz not null default now(),
  primary key (user_id, mesa_id, chave)
);

alter table public.leituras enable row level security;

drop policy if exists leituras_minhas on public.leituras;
create policy leituras_minhas on public.leituras for all to authenticated
  using (
    user_id = auth.uid() and public.eh_membro(mesa_id)
    and (
      exists (select 1 from public.membros mb
              where mb.mesa_id = leituras.mesa_id and 'u:' || mb.user_id::text = leituras.chave)
      or exists (select 1 from public.personas p
                 where p.mesa_id = leituras.mesa_id and 'p:' || p.id::text = leituras.chave)
    )
  )
  with check (
    user_id = auth.uid() and public.eh_membro(mesa_id)
    and (
      exists (select 1 from public.membros mb
              where mb.mesa_id = leituras.mesa_id and 'u:' || mb.user_id::text = leituras.chave)
      or exists (select 1 from public.personas p
                 where p.mesa_id = leituras.mesa_id and 'p:' || p.id::text = leituras.chave)
    )
  );
-- ============================================================
-- v9 — liberar contato de persona + anotações dos jogadores
-- ============================================================

-- ---------- quem enxerga qual persona ----------
-- A persona já só aparece pra quem trocou mensagem com ela. Esta tabela é a
-- outra porta: o mestre libera na mão, ou um jogador passa o número a outro.
create table if not exists public.contatos_liberados (
  mesa_id     uuid not null references public.mesas on delete cascade,
  persona_id  uuid not null references public.personas on delete cascade,
  user_id     uuid not null references auth.users on delete cascade,
  por_id      uuid references auth.users on delete set null,
  criado_em   timestamptz not null default now(),
  primary key (persona_id, user_id)
);

alter table public.contatos_liberados enable row level security;

drop policy if exists cl_ler on public.contatos_liberados;
create policy cl_ler on public.contatos_liberados for select to authenticated
  using (user_id = auth.uid() or public.eh_mestre(mesa_id));

-- Inserção só pela função abaixo, que valida quem pode passar o quê.
drop policy if exists cl_apagar on public.contatos_liberados;
create policy cl_apagar on public.contatos_liberados for delete to authenticated
  using (public.eh_mestre(mesa_id));

/* Só passa adiante um número que você mesmo já tem. O mestre passa qualquer um. */
create or replace function public.liberar_contato(p_persona uuid, p_para uuid)
returns boolean language plpgsql security definer set search_path = public as $$
declare v_mesa uuid; v_tem boolean;
begin
  select mesa_id into v_mesa from personas where id = p_persona;
  if v_mesa is null then raise exception 'Número não encontrado'; end if;
  if not public.eh_membro(v_mesa) then raise exception 'Você não está nesta mesa'; end if;

  if not exists (select 1 from membros where mesa_id = v_mesa and user_id = p_para) then
    raise exception 'Essa pessoa não está na mesa';
  end if;

  if not public.eh_mestre(v_mesa) then
    select exists (
      select 1 from mensagens
       where (de_persona = p_persona and para_user = auth.uid())
          or (para_persona = p_persona and de_user = auth.uid())
      union all
      select 1 from contatos_liberados
       where persona_id = p_persona and user_id = auth.uid()
    ) into v_tem;
    if not v_tem then raise exception 'Você não tem esse contato'; end if;
  end if;

  insert into contatos_liberados (mesa_id, persona_id, user_id, por_id)
  values (v_mesa, p_persona, p_para, auth.uid())
  on conflict (persona_id, user_id) do nothing;
  return true;
end $$;

-- ---------- anotações dos jogadores ----------
-- A tabela já existia, mas só o mestre alcançava. Agora cada um tem o
-- próprio caderno, e pode marcar uma anotação como compartilhada.
alter table public.anotacoes add column if not exists autor_id uuid references auth.users on delete set null;
alter table public.anotacoes add column if not exists compartilhada boolean not null default false;

-- o que já existe é do mestre da mesa
update public.anotacoes a
   set autor_id = m.mestre_id
  from public.mesas m
 where m.id = a.mesa_id and a.autor_id is null;

-- título único POR AUTOR: dois jogadores podem ter uma "Igreja" cada um
drop index if exists public.idx_anotacoes_titulo;
create unique index if not exists idx_anotacoes_titulo
  on public.anotacoes (mesa_id, autor_id, lower(titulo));

drop policy if exists anotacoes_mestre on public.anotacoes;
drop policy if exists anot_ler on public.anotacoes;
drop policy if exists anot_criar on public.anotacoes;
drop policy if exists anot_mexer on public.anotacoes;

-- vejo as minhas, as que alguém compartilhou, e o mestre vê tudo —
-- sempre limitado a integrantes da mesma mesa.
create policy anot_ler on public.anotacoes for select to authenticated
  using (
    public.eh_membro(mesa_id)
    and (public.eh_mestre(mesa_id) or autor_id = auth.uid() or compartilhada)
  );

create policy anot_criar on public.anotacoes for insert to authenticated
  with check (public.eh_membro(mesa_id) and autor_id = auth.uid());

-- editar e apagar: só o dono da anotação (o mestre mexe nas dele também)
create policy anot_mexer on public.anotacoes for update to authenticated
  using (autor_id = auth.uid() and public.eh_membro(mesa_id))
  with check (autor_id = auth.uid() and public.eh_membro(mesa_id));

create or replace function public.proteger_identidade_anotacao()
returns trigger language plpgsql set search_path = public as $$
begin
  if NEW.mesa_id is distinct from OLD.mesa_id or NEW.autor_id is distinct from OLD.autor_id then
    raise exception 'Não é permitido mover uma anotação ou trocar seu autor';
  end if;
  return NEW;
end $$;
drop trigger if exists trg_proteger_identidade_anotacao on public.anotacoes;
create trigger trg_proteger_identidade_anotacao before update on public.anotacoes
for each row execute function public.proteger_identidade_anotacao();

drop policy if exists anot_apagar on public.anotacoes;
create policy anot_apagar on public.anotacoes for delete to authenticated
  using (autor_id = auth.uid());

do $$
begin
  begin alter publication supabase_realtime add table public.contatos_liberados; exception when duplicate_object then null; end;
end $$;

-- ============================================================
-- v12 — catálogo de itens (popup "Do catálogo" no inventário)
--
-- Tabela global: o catálogo é o mesmo para todas as mesas e ninguém edita
-- pelo site. Quem escreve é o dono do projeto, rodando o private/catalogo/seed-itens.sql
-- que o scripts/gerar-catalogo.py gera. Por isso não existe policy de escrita.
--
-- São as estatísticas dos livros da Jambô: atrás do login é a mesa consultando
-- o material que comprou; como arquivo público do site, seria distribuição.
-- ============================================================

create table if not exists public.itens_catalogo (
  id         bigint generated always as identity primary key,
  nome       text not null,
  grupo      text not null default 'Equipamento',   -- Arma, Munição, Explosivo, Proteção...
  categoria  smallint not null default 0,           -- 0 a IV, como no livro
  espacos    numeric(5,1) not null default 1,
  dano       text not null default '',
  critico    text not null default '',
  alcance    text not null default '',
  tipo_dano  text not null default '',
  descricao  text not null default '',
  livro      text not null default '',
  pagina     text not null default '',
  unique (nome, livro)
);

create index if not exists idx_catalogo_grupo on public.itens_catalogo (grupo, nome);

alter table public.itens_catalogo enable row level security;

drop policy if exists catalogo_ler on public.itens_catalogo;

-- só leitura, e só para quem está logado
create policy catalogo_ler on public.itens_catalogo
  for select to authenticated using (true);
-- Execute antes de publicar o frontend. Migra histórias existentes como privadas.
begin;
create table if not exists public.historias_personagens (
  personagem_id uuid primary key references public.personagens(id) on delete cascade deferrable initially deferred,
  mesa_id uuid not null references public.mesas(id) on delete cascade,
  texto text not null default ''
);
alter table public.historias_personagens enable row level security;
grant select on public.historias_personagens to authenticated;
drop policy if exists historias_ler on public.historias_personagens;
create policy historias_ler on public.historias_personagens for select to authenticated
using (exists (
  select 1 from public.personagens p
  where p.id = personagem_id and p.mesa_id = historias_personagens.mesa_id
    and public.eh_membro(p.mesa_id)
    and (public.eh_mestre(p.mesa_id) or p.dono_id = auth.uid()
       or (coalesce(p.dados->>'fichaPrivada', 'true') <> 'true'
         and p.dados->'historiaPublica' = 'true'::jsonb))
));
-- Sem policies de escrita: a gravação passa pela permissão da própria ficha.
insert into public.historias_personagens (personagem_id, mesa_id, texto)
select id, mesa_id, coalesce(dados->'descricao'->>'historico', '') from public.personagens
on conflict (personagem_id) do nothing;
update public.personagens
set dados = jsonb_set(dados #- '{descricao,historico}', '{historiaPublica}', 'false'::jsonb)
where dados->'descricao' ? 'historico';

create or replace function public.separar_historia_personagem()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if NEW.dados->'descricao' ? 'historico' then
    insert into public.historias_personagens (personagem_id, mesa_id, texto)
    values (NEW.id, NEW.mesa_id, coalesce(NEW.dados->'descricao'->>'historico', ''))
    on conflict (personagem_id) do update set texto = excluded.texto, mesa_id = excluded.mesa_id;
  end if;
  NEW.dados := NEW.dados #- '{descricao,historico}';
  return NEW;
end $$;
drop trigger if exists trg_separar_historia on public.personagens;
create trigger trg_separar_historia before insert or update on public.personagens
for each row execute function public.separar_historia_personagem();
commit;

-- ============================================================
-- v37 — estoque compartilhado e registro diário de fome/sede
-- ============================================================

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

create index if not exists idx_consumos_sobrevivencia_mesa on public.consumos_sobrevivencia (mesa_id);
alter table public.recursos_sobrevivencia enable row level security;
alter table public.consumos_sobrevivencia enable row level security;
drop policy if exists recursos_sobrevivencia_ler on public.recursos_sobrevivencia;
create policy recursos_sobrevivencia_ler on public.recursos_sobrevivencia for select to authenticated
  using (public.eh_membro(mesa_id));
drop policy if exists consumos_sobrevivencia_ler on public.consumos_sobrevivencia;
create policy consumos_sobrevivencia_ler on public.consumos_sobrevivencia for select to authenticated
  using (public.eh_membro(mesa_id));
revoke all on public.recursos_sobrevivencia, public.consumos_sobrevivencia from anon, authenticated;
grant select on public.recursos_sobrevivencia, public.consumos_sobrevivencia to authenticated;

create or replace function public.data_sobrevivencia_atual()
returns date language sql stable set search_path = public as $$
  select (now() at time zone 'America/Sao_Paulo')::date;
$$;

create or replace function public.ajustar_recursos_sobrevivencia(p_mesa uuid, p_comidas integer, p_aguas integer)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not public.eh_mestre(p_mesa) then raise exception 'Só o mestre pode ajustar os mantimentos' using errcode = '42501'; end if;
  if p_comidas is null or p_aguas is null or p_comidas < 0 or p_aguas < 0 or p_comidas > 1000000 or p_aguas > 1000000 then
    raise exception 'Quantidade de mantimentos inválida';
  end if;
  insert into public.recursos_sobrevivencia (mesa_id, comidas, aguas, atualizado_em, atualizado_por)
    values (p_mesa, p_comidas, p_aguas, now(), auth.uid())
    on conflict (mesa_id) do update set comidas = excluded.comidas, aguas = excluded.aguas,
      atualizado_em = now(), atualizado_por = auth.uid();
  return jsonb_build_object('comidas', p_comidas, 'aguas', p_aguas, 'hoje', public.data_sobrevivencia_atual());
end $$;

create or replace function public.definir_consumo_sobrevivencia(p_personagem uuid, p_tipo text, p_consumiu boolean)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_mesa uuid; v_dono uuid; v_rapido boolean; v_hoje date := public.data_sobrevivencia_atual();
  v_alimentado date; v_hidratado date; v_ja_consumiu boolean; v_comidas integer; v_aguas integer;
begin
  if p_tipo not in ('comida', 'agua') or p_consumiu is null then raise exception 'Tipo de consumo inválido'; end if;
  select mesa_id, dono_id, rapido into v_mesa, v_dono, v_rapido from public.personagens where id = p_personagem;
  if v_mesa is null then raise exception 'Personagem não encontrado'; end if;
  if v_rapido then raise exception 'Personagens rápidos não usam fome e sede'; end if;
  if not public.eh_mestre(v_mesa) and v_dono is distinct from auth.uid() then raise exception 'Você não pode alterar este personagem' using errcode = '42501'; end if;
  if not p_consumiu and not public.eh_mestre(v_mesa) then raise exception 'Só o mestre pode desfazer um consumo' using errcode = '42501'; end if;
  insert into public.recursos_sobrevivencia (mesa_id) values (v_mesa) on conflict (mesa_id) do nothing;
  select comidas, aguas into v_comidas, v_aguas from public.recursos_sobrevivencia where mesa_id = v_mesa for update;
  insert into public.consumos_sobrevivencia (personagem_id, mesa_id) values (p_personagem, v_mesa) on conflict (personagem_id) do nothing;
  select alimentado_em, hidratado_em into v_alimentado, v_hidratado from public.consumos_sobrevivencia where personagem_id = p_personagem for update;
  v_ja_consumiu := coalesce(case when p_tipo = 'comida' then v_alimentado = v_hoje else v_hidratado = v_hoje end, false);
  if p_consumiu and not v_ja_consumiu then
    if p_tipo = 'comida' and v_comidas <= 0 then raise exception 'Não há comida no estoque'; end if;
    if p_tipo = 'agua' and v_aguas <= 0 then raise exception 'Não há água no estoque'; end if;
    update public.recursos_sobrevivencia set comidas = comidas - case when p_tipo = 'comida' then 1 else 0 end,
      aguas = aguas - case when p_tipo = 'agua' then 1 else 0 end, atualizado_em = now(), atualizado_por = auth.uid()
      where mesa_id = v_mesa returning comidas, aguas into v_comidas, v_aguas;
    update public.consumos_sobrevivencia set alimentado_em = case when p_tipo = 'comida' then v_hoje else alimentado_em end,
      hidratado_em = case when p_tipo = 'agua' then v_hoje else hidratado_em end, atualizado_em = now(), atualizado_por = auth.uid()
      where personagem_id = p_personagem;
  elsif not p_consumiu and v_ja_consumiu then
    update public.recursos_sobrevivencia set comidas = comidas + case when p_tipo = 'comida' then 1 else 0 end,
      aguas = aguas + case when p_tipo = 'agua' then 1 else 0 end, atualizado_em = now(), atualizado_por = auth.uid()
      where mesa_id = v_mesa returning comidas, aguas into v_comidas, v_aguas;
    update public.consumos_sobrevivencia set alimentado_em = case when p_tipo = 'comida' then null else alimentado_em end,
      hidratado_em = case when p_tipo = 'agua' then null else hidratado_em end, atualizado_em = now(), atualizado_por = auth.uid()
      where personagem_id = p_personagem;
  end if;
  select alimentado_em, hidratado_em into v_alimentado, v_hidratado from public.consumos_sobrevivencia where personagem_id = p_personagem;
  return jsonb_build_object('personagem_id', p_personagem, 'comidas', v_comidas, 'aguas', v_aguas,
    'alimentado_em', v_alimentado, 'hidratado_em', v_hidratado, 'hoje', v_hoje);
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

-- ============================================================
-- v32 — Mestre Principal global, com autorização e auditoria
-- ============================================================

begin;

create table if not exists public.super_mestres (
  user_id uuid primary key,
  criado_em timestamptz not null default now()
);

insert into public.super_mestres (user_id)
values ('69cb076a-9966-4c6d-9719-0413ebfcd915'::uuid)
on conflict (user_id) do nothing;

create table if not exists public.acessos_super_mestre (
  id bigserial primary key,
  user_id uuid not null,
  acessado_em timestamptz not null default now(),
  origem inet
);

alter table public.super_mestres enable row level security;
alter table public.acessos_super_mestre enable row level security;
revoke all on public.super_mestres, public.acessos_super_mestre from anon, authenticated;

create or replace function public.eh_super_mestre()
returns boolean language sql security definer stable set search_path = public as $$
  select auth.uid() is not null
    and exists (select 1 from public.super_mestres sm where sm.user_id = auth.uid());
$$;

create or replace function public.sou_super_mestre()
returns boolean language sql security definer stable set search_path = public as $$
  select public.eh_super_mestre();
$$;

create index if not exists idx_mensagens_criado_em on public.mensagens (criado_em desc);

create or replace function public.painel_super_mestre_mensagens()
returns table (id bigint, mesa_id uuid, mesa_nome text, mesa_propria boolean,
  mestre_nome text, remetente text, destinatario text, texto text, criado_em timestamptz)
language plpgsql security definer set search_path = public set row_security = off as $$
begin
  if not public.eh_super_mestre() then
    raise exception 'Acesso administrativo negado' using errcode = '42501';
  end if;
  insert into public.acessos_super_mestre (user_id, origem)
  values (auth.uid(), inet_client_addr());
  return query
    select msg.id, ms.id, ms.nome, ms.mestre_id = auth.uid(),
      coalesce(pm.nome, 'Conta removida'),
      coalesce(pde.nome, ude.nome, 'Conta removida'),
      coalesce(ppa.nome, upa.nome, 'Conta removida'),
      msg.texto, msg.criado_em
    from public.mensagens msg
    join public.mesas ms on ms.id = msg.mesa_id
    left join public.perfis pm on pm.id = ms.mestre_id
    left join public.personas pde on pde.id = msg.de_persona
    left join public.perfis ude on ude.id = msg.de_user
    left join public.personas ppa on ppa.id = msg.para_persona
    left join public.perfis upa on upa.id = msg.para_user
    order by msg.criado_em desc;
end $$;

revoke all on function public.eh_super_mestre() from public;
revoke all on function public.sou_super_mestre() from public;
revoke all on function public.painel_super_mestre_mensagens() from public;
grant execute on function public.sou_super_mestre() to authenticated;
grant execute on function public.painel_super_mestre_mensagens() to authenticated;

commit;

-- ============================================================
-- v35 — compartilhamento seletivo e renome transacional de anotações
-- ============================================================

begin;

create table if not exists public.anotacao_compartilhamentos (
  anotacao_id uuid not null references public.anotacoes(id) on delete cascade,
  mesa_id uuid not null references public.mesas(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  criado_em timestamptz not null default now(),
  primary key (anotacao_id, user_id)
);
create index if not exists idx_anotacao_compartilhamentos_mesa_usuario
  on public.anotacao_compartilhamentos (mesa_id, user_id);
alter table public.anotacao_compartilhamentos enable row level security;

insert into public.anotacao_compartilhamentos (anotacao_id, mesa_id, user_id)
select a.id, a.mesa_id, mb.user_id from public.anotacoes a
join public.membros mb on mb.mesa_id = a.mesa_id
where a.compartilhada and mb.user_id is distinct from a.autor_id
on conflict (anotacao_id, user_id) do nothing;
update public.anotacoes set compartilhada = false where compartilhada;

create or replace function public.eh_autor_anotacao(p_anotacao uuid)
returns boolean language sql security definer stable set search_path = public as $$
  select exists (select 1 from public.anotacoes a
    where a.id = p_anotacao and a.autor_id = auth.uid());
$$;

create or replace function public.pode_ler_anotacao(p_anotacao uuid, p_mesa uuid, p_autor uuid)
returns boolean language sql security definer stable set search_path = public as $$
  select public.eh_super_mestre() or (public.eh_membro(p_mesa) and
    (p_autor = auth.uid() or exists (select 1 from public.anotacao_compartilhamentos c
      where c.anotacao_id = p_anotacao and c.user_id = auth.uid())));
$$;

drop policy if exists anot_ler on public.anotacoes;
create policy anot_ler on public.anotacoes for select to authenticated
  using (public.pode_ler_anotacao(id, mesa_id, autor_id));
drop policy if exists anot_comp_ler on public.anotacao_compartilhamentos;
create policy anot_comp_ler on public.anotacao_compartilhamentos for select to authenticated
  using (public.eh_super_mestre() or user_id = auth.uid() or public.eh_autor_anotacao(anotacao_id));
revoke insert, update, delete on public.anotacao_compartilhamentos from anon, authenticated;
grant select on public.anotacao_compartilhamentos to authenticated;

create or replace function public.definir_compartilhamento_anotacao(p_anotacao uuid, p_usuarios uuid[] default '{}')
returns uuid[] language plpgsql security definer set search_path = public as $$
declare v_nota public.anotacoes%rowtype; v_usuarios uuid[] := coalesce(p_usuarios, '{}'::uuid[]); v_resultado uuid[];
begin
  select * into v_nota from public.anotacoes where id = p_anotacao for update;
  if not found or v_nota.autor_id is distinct from auth.uid() or not public.eh_membro(v_nota.mesa_id) then
    raise exception 'Somente o autor pode compartilhar esta anotação' using errcode = '42501';
  end if;
  if exists (select 1 from unnest(v_usuarios) u(user_id) where u.user_id is distinct from auth.uid()
    and not exists (select 1 from public.membros mb where mb.mesa_id = v_nota.mesa_id and mb.user_id = u.user_id)) then
    raise exception 'Destinatário não pertence à mesa' using errcode = '23514';
  end if;
  delete from public.anotacao_compartilhamentos where anotacao_id = p_anotacao;
  insert into public.anotacao_compartilhamentos (anotacao_id, mesa_id, user_id)
    select p_anotacao, v_nota.mesa_id, u.user_id from (select distinct unnest(v_usuarios) user_id) u
    where u.user_id is distinct from auth.uid();
  update public.anotacoes set atualizado_em = now() where id = p_anotacao;
  select coalesce(array_agg(c.user_id order by c.user_id), '{}'::uuid[]) into v_resultado
    from public.anotacao_compartilhamentos c where c.anotacao_id = p_anotacao;
  return v_resultado;
end $$;

create or replace function public.reescrever_wikilinks(p_texto text, p_antigo text, p_novo text)
returns text language plpgsql immutable set search_path = public as $$
declare v_saida text := ''; v_pos integer := 1; v_abre_rel integer; v_abre integer; v_fecha_rel integer;
  v_fecha integer; v_interno text; v_alvo text; v_sufixo text; v_hash integer; v_alias integer;
  v_corte integer; v_esq integer; v_dir integer;
begin
  if p_texto is null or p_antigo is null or p_novo is null then return p_texto; end if;
  loop
    v_abre_rel := strpos(substr(p_texto, v_pos), '[[');
    if v_abre_rel = 0 then return v_saida || substr(p_texto, v_pos); end if;
    v_abre := v_pos + v_abre_rel - 1;
    v_saida := v_saida || substr(p_texto, v_pos, v_abre - v_pos + 2);
    v_fecha_rel := strpos(substr(p_texto, v_abre + 2), ']]');
    if v_fecha_rel = 0 then return v_saida || substr(p_texto, v_abre + 2); end if;
    v_fecha := v_abre + v_fecha_rel + 1;
    v_interno := substr(p_texto, v_abre + 2, v_fecha - v_abre - 2);
    v_hash := strpos(v_interno, '#'); v_alias := strpos(v_interno, '|');
    v_corte := case when v_hash = 0 then v_alias when v_alias = 0 then v_hash else least(v_hash, v_alias) end;
    if v_corte = 0 then v_alvo := v_interno; v_sufixo := '';
    else v_alvo := substr(v_interno, 1, v_corte - 1); v_sufixo := substr(v_interno, v_corte); end if;
    if lower(btrim(v_alvo)) = lower(btrim(p_antigo)) then
      v_esq := length(v_alvo) - length(ltrim(v_alvo)); v_dir := length(v_alvo) - length(rtrim(v_alvo));
      v_alvo := substr(v_alvo, 1, v_esq) || p_novo ||
        case when v_dir > 0 then substr(v_alvo, length(v_alvo) - v_dir + 1) else '' end;
    end if;
    v_saida := v_saida || v_alvo || v_sufixo || ']]'; v_pos := v_fecha + 2;
  end loop;
end $$;

create or replace function public.renomear_anotacao(p_anotacao uuid, p_novo_titulo text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_nota public.anotacoes%rowtype; v_novo text := btrim(coalesce(p_novo_titulo, '')); v_resultado public.anotacoes%rowtype;
begin
  select * into v_nota from public.anotacoes where id = p_anotacao for update;
  if not found or v_nota.autor_id is distinct from auth.uid() or not public.eh_membro(v_nota.mesa_id) then
    raise exception 'Somente o autor pode renomear esta anotação' using errcode = '42501'; end if;
  if v_novo = '' or length(v_novo) > 200 then raise exception 'O título precisa ter entre 1 e 200 caracteres' using errcode = '23514'; end if;
  if v_novo = v_nota.titulo then return to_jsonb(v_nota); end if;
  if exists (select 1 from public.anotacoes a where a.mesa_id = v_nota.mesa_id and a.autor_id = v_nota.autor_id
    and lower(a.titulo) = lower(v_novo) and a.id <> p_anotacao) then
    raise exception 'Já existe uma anotação com esse título' using errcode = '23505'; end if;
  update public.anotacoes set titulo = v_novo where id = p_anotacao;
  update public.anotacoes set texto = public.reescrever_wikilinks(texto, v_nota.titulo, v_novo)
    where mesa_id = v_nota.mesa_id and strpos(texto, '[[') > 0
      and public.reescrever_wikilinks(texto, v_nota.titulo, v_novo) is distinct from texto;
  select * into v_resultado from public.anotacoes where id = p_anotacao;
  return to_jsonb(v_resultado);
end $$;

revoke all on function public.eh_autor_anotacao(uuid) from public;
revoke all on function public.pode_ler_anotacao(uuid, uuid, uuid) from public;
revoke all on function public.definir_compartilhamento_anotacao(uuid, uuid[]) from public;
revoke all on function public.reescrever_wikilinks(text, text, text) from public;
revoke all on function public.renomear_anotacao(uuid, text) from public;
grant execute on function public.eh_autor_anotacao(uuid) to authenticated;
grant execute on function public.pode_ler_anotacao(uuid, uuid, uuid) to authenticated;
grant execute on function public.definir_compartilhamento_anotacao(uuid, uuid[]) to authenticated;
grant execute on function public.renomear_anotacao(uuid, text) to authenticated;

commit;

-- Bestiário pessoal do mestre. Execute no SQL Editor antes de publicar o site.
begin;
create or replace function public.pode_usar_bestiario()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.mesas where mestre_id = auth.uid());
$$;
revoke all on function public.pode_usar_bestiario() from public;
grant execute on function public.pode_usar_bestiario() to authenticated;

create table if not exists public.bestiary (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null check (length(trim(name)) > 0),
  element text,
  vd integer check (vd >= 0),
  type text,
  tags text[] not null default '{}',
  notes text,
  image_path text not null unique,
  created_at timestamptz not null default now(),
  constraint bestiary_image_owner check (split_part(image_path, '/', 1) = owner_id::text)
);
create index if not exists bestiary_owner_name on public.bestiary (owner_id, name);
alter table public.bestiary enable row level security;
grant select, insert on public.bestiary to authenticated;
drop policy if exists bestiary_read on public.bestiary;
create policy bestiary_read on public.bestiary for select to authenticated
using (owner_id = auth.uid() and public.pode_usar_bestiario());
drop policy if exists bestiary_insert on public.bestiary;
create policy bestiary_insert on public.bestiary for insert to authenticated
with check (owner_id = auth.uid() and public.pode_usar_bestiario());

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('bestiary-images', 'bestiary-images', false, 20971520,
        array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- Restritiva também bloqueia este bucket caso exista alguma policy ampla de outro recurso.
drop policy if exists bestiary_storage_guard on storage.objects;
create policy bestiary_storage_guard on storage.objects as restrictive for all to public
using (bucket_id <> 'bestiary-images' or
  (auth.uid() is not null and (storage.foldername(name))[1] = auth.uid()::text))
with check (bucket_id <> 'bestiary-images' or
  (auth.uid() is not null and (storage.foldername(name))[1] = auth.uid()::text));
drop policy if exists bestiary_images_read on storage.objects;
create policy bestiary_images_read on storage.objects for select to authenticated
using (bucket_id = 'bestiary-images' and (storage.foldername(name))[1] = auth.uid()::text
  and public.pode_usar_bestiario());
drop policy if exists bestiary_images_insert on storage.objects;
create policy bestiary_images_insert on storage.objects for insert to authenticated
with check (bucket_id = 'bestiary-images' and (storage.foldername(name))[1] = auth.uid()::text
  and public.pode_usar_bestiario());
-- Permite limpar um upload quando o cadastro falha.
drop policy if exists bestiary_images_delete on storage.objects;
create policy bestiary_images_delete on storage.objects for delete to authenticated
using (bucket_id = 'bestiary-images' and (storage.foldername(name))[1] = auth.uid()::text
  and public.pode_usar_bestiario());
commit;

-- Atualização das imagens sem duplicar o acervo privado existente.
begin;
alter table public.bestiary add column if not exists image_revision integer not null default 1 check (image_revision > 0);
grant update (image_path, image_revision, notes) on public.bestiary to authenticated;
drop policy if exists bestiary_update on public.bestiary;
create policy bestiary_update on public.bestiary for update to authenticated
using (owner_id = auth.uid() and public.pode_usar_bestiario())
with check (owner_id = auth.uid() and public.pode_usar_bestiario());
commit;

-- Limpeza dos históricos da mesa, exclusiva do mestre.
begin;
alter table public.mesas add column if not exists logs_limpos_em timestamptz;
alter table public.mesas add column if not exists rolagens_limpas_em timestamptz;
create or replace function public.limpar_historico(p_mesa uuid, p_tipo text)
returns void language plpgsql security definer set search_path = public as $$
declare corte timestamptz := clock_timestamp();
begin
  if auth.uid() is null or not exists (
    select 1 from public.mesas where id = p_mesa and mestre_id = auth.uid()
  ) then raise exception 'Somente o mestre pode limpar o histórico.'; end if;
  if p_tipo = 'logs' then
    delete from public.logs where mesa_id = p_mesa and criado_em <= corte;
    update public.mesas set logs_limpos_em = corte where id = p_mesa;
  elsif p_tipo = 'rolagens' then
    delete from public.rolagens where mesa_id = p_mesa and criado_em <= corte;
    update public.mesas set rolagens_limpas_em = corte where id = p_mesa;
  else raise exception 'Histórico inválido.';
  end if;
end $$;
revoke all on function public.limpar_historico(uuid, text) from public;
grant execute on function public.limpar_historico(uuid, text) to authenticated;
commit;


-- v18 — catálogo de rituais e componentes
-- Catálogo privado de rituais. Depois, importar private/catalogo/seed-rituais.sql.
begin;
create table if not exists public.rituais_catalogo (
  id bigint generated always as identity primary key,
  nome text not null,
  elemento text not null,
  elementos text[] not null default '{}',
  circulo smallint not null check (circulo between 1 and 4),
  execucao text not null default '',
  alcance text not null default '',
  alvo text not null default '',
  duracao text not null default '',
  resistencia text not null default '',
  descricao text not null default '',
  livro text not null,
  pagina text not null,
  unique (nome, livro)
);
alter table public.rituais_catalogo enable row level security;
revoke all on public.rituais_catalogo from anon, authenticated;
grant select on public.rituais_catalogo to authenticated;
drop policy if exists rituais_catalogo_ler on public.rituais_catalogo;
create policy rituais_catalogo_ler on public.rituais_catalogo
  for select to authenticated using (true);

-- Componentes básicos: categoria 0, um espaço por conjunto (Básico, p. 66–67).
insert into public.itens_catalogo (nome, grupo, categoria, espacos, livro, pagina, descricao)
select 'Componentes ritualísticos de ' || elemento, 'Itens paranormais', 0, 1,
  'Livro Básico', '66–67', 'Conjunto de componentes para conjurar rituais de ' || elemento || '. Medo não utiliza componentes ritualísticos.'
from unnest(array['Sangue', 'Morte', 'Conhecimento', 'Energia']) as elementos(elemento)
on conflict (nome, livro) do update set
  grupo = excluded.grupo, categoria = excluded.categoria, espacos = excluded.espacos,
  pagina = excluded.pagina, descricao = excluded.descricao;
commit;


-- v19 — personalidade e objetivo privados
-- Execute antes de atualizar o site. A mesma visibilidade protege os três campos.
begin;
alter table public.historias_personagens add column if not exists personalidade text not null default '';
alter table public.historias_personagens add column if not exists objetivo text not null default '';

-- Migra apenas campos ainda presentes no JSON compartilhado. Reexecutar não apaga dados privados.
insert into public.historias_personagens as historia (personagem_id, mesa_id, texto, personalidade, objetivo)
select id, mesa_id, coalesce(dados->'descricao'->>'historico', ''),
  coalesce(dados->'descricao'->>'personalidade', ''), coalesce(dados->'descricao'->>'objetivo', '')
from public.personagens
on conflict (personagem_id) do update set
  personalidade = case when (select p.dados->'descricao' ? 'personalidade' from public.personagens p where p.id = excluded.personagem_id)
    then excluded.personalidade else historia.personalidade end,
  objetivo = case when (select p.dados->'descricao' ? 'objetivo' from public.personagens p where p.id = excluded.personagem_id)
    then excluded.objetivo else historia.objetivo end;

create or replace function public.separar_historia_personagem()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if coalesce(NEW.dados->'descricao', '{}'::jsonb) ?| array['historico', 'personalidade', 'objetivo'] then
    insert into public.historias_personagens as historia (personagem_id, mesa_id, texto, personalidade, objetivo)
    values (NEW.id, NEW.mesa_id, coalesce(NEW.dados->'descricao'->>'historico', ''),
      coalesce(NEW.dados->'descricao'->>'personalidade', ''), coalesce(NEW.dados->'descricao'->>'objetivo', ''))
    on conflict (personagem_id) do update set
      texto = case when NEW.dados->'descricao' ? 'historico' then excluded.texto else historia.texto end,
      personalidade = case when NEW.dados->'descricao' ? 'personalidade' then excluded.personalidade else historia.personalidade end,
      objetivo = case when NEW.dados->'descricao' ? 'objetivo' then excluded.objetivo else historia.objetivo end,
      mesa_id = excluded.mesa_id;
  end if;
  NEW.dados := NEW.dados #- '{descricao,historico}' #- '{descricao,personalidade}' #- '{descricao,objetivo}';
  return NEW;
end $$;

update public.personagens
set dados = dados #- '{descricao,personalidade}' #- '{descricao,objetivo}'
where dados->'descricao' ?| array['personalidade', 'objetivo'];
-- A policy historias_ler da v13 já protege a linha inteira para dono/mestre ou história pública.
commit;


-- v20 — classificação de catalisadores
-- Restaura a divisão do catálogo. Depois, execute private/catalogo/seed-itens.sql
-- para carregar as descrições revisadas. Não altera inventários das fichas.
begin;
update public.itens_catalogo set grupo = 'Catalisadores'
where grupo = 'Catalisador'
  or (livro = 'Sobrevivendo ao Horror' and nome in ('Ampliador', 'Perturbador', 'Potencializador', 'Prolongador'))
  or (livro = 'Arquivos Secretos 2' and nome = 'Catalisador Sofisticado e Horrorizado');
update public.itens_catalogo set grupo = 'Itens paranormais'
where livro = 'Sobrevivendo ao Horror'
  and nome in ('Ligação Direta Infernal', 'Medidor de Condição Vertebral', 'Pendrive selado', 'Pé de Morto', 'Valete da Salvação');
-- Estas células da coluna Elemento foram extraídas como nomes de itens.
delete from public.itens_catalogo where livro = 'Sobrevivendo ao Horror'
  and nome in ('Sangue', 'Morte', 'Conhecimento', 'Energia', 'Medo');
commit;

-- Atualizações do schema também promovem convites antigos para o formato forte.
update public.mesas set codigo = upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6))
where codigo !~ '^[0-9A-F]{6}$';
alter table public.mesas drop constraint if exists mesas_codigo_formato;
alter table public.mesas add constraint mesas_codigo_formato check (codigo ~ '^[0-9A-F]{6}$');

-- Limites de tamanho contra abuso de armazenamento por chamadas diretas à API.
alter table public.perfis drop constraint if exists perfis_nome_tamanho;
alter table public.perfis add constraint perfis_nome_tamanho
  check (length(trim(nome)) between 1 and 80 and (foto is null or octet_length(foto) <= 1000000));
alter table public.anotacoes drop constraint if exists anotacoes_tamanho;
alter table public.anotacoes add constraint anotacoes_tamanho
  check (length(trim(titulo)) between 1 and 200 and octet_length(texto) <= 1000000
         and cardinality(etiquetas) <= 50);
alter table public.personagens drop constraint if exists personagens_dados_tamanho;
alter table public.personagens add constraint personagens_dados_tamanho
  check (pg_column_size(dados) <= 2000000);

create or replace function public.novo_usuario()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_nome text;
begin
  v_nome := left(coalesce(nullif(trim(new.raw_user_meta_data->>'nome'), ''), split_part(new.email, '@', 1)), 80);
  insert into public.perfis (id, nome) values (new.id, v_nome) on conflict (id) do nothing;
  return new;
end $$;

-- v28 — PUBLIC inclui anon; a superfície RPC fica explicitamente autenticada.
revoke all on function public.novo_usuario() from public;
revoke all on function public.registrar_log() from public;
revoke all on function public.carimbar() from public;
revoke all on function public.bloquear_troca_mesa_personagem() from public;
revoke all on function public.validar_rolagem() from public;
revoke all on function public.proteger_token() from public;
revoke all on function public.carimbar_anotacao() from public;
revoke all on function public.proteger_identidade_anotacao() from public;
revoke all on function public.separar_historia_personagem() from public;
revoke all on function public.compartilha_mesa(uuid) from public;
revoke all on function public.eh_membro(uuid) from public;
revoke all on function public.eh_mestre(uuid) from public;
revoke all on function public.criar_mesa(text, text) from public;
revoke all on function public.entrar_na_mesa(text) from public;
revoke all on function public.minhas_mesas() from public;
revoke all on function public.reivindicar_personagem(uuid, text) from public;
revoke all on function public.liberar_personagem(uuid) from public;
revoke all on function public.liberar_contato(uuid, uuid) from public;
grant execute on function public.compartilha_mesa(uuid) to authenticated;
grant execute on function public.eh_membro(uuid) to authenticated;
grant execute on function public.eh_mestre(uuid) to authenticated;
grant execute on function public.criar_mesa(text, text) to authenticated;
grant execute on function public.entrar_na_mesa(text) to authenticated;
grant execute on function public.minhas_mesas() to authenticated;
grant execute on function public.reivindicar_personagem(uuid, text) to authenticated;
grant execute on function public.liberar_personagem(uuid) to authenticated;
grant execute on function public.liberar_contato(uuid, uuid) to authenticated;

-- v29 — saldos e histórico financeiro dos personagens
begin;

create table if not exists public.configuracoes_financeiras (
  mesa_id uuid primary key references public.mesas on delete cascade,
  verba_diaria_centavos bigint not null default 10000
    check (verba_diaria_centavos between 0 and 100000000000)
);

create table if not exists public.saldos_personagens (
  personagem_id uuid primary key references public.personagens on delete cascade,
  mesa_id uuid not null references public.mesas on delete cascade,
  saldo_centavos bigint not null default 0 check (saldo_centavos >= 0),
  atualizado_em timestamptz not null default now(),
  unique (personagem_id, mesa_id)
);
create index if not exists idx_saldos_personagens_mesa
  on public.saldos_personagens (mesa_id);

create table if not exists public.operacoes_financeiras (
  id uuid primary key,
  mesa_id uuid not null references public.mesas on delete cascade,
  tipo text not null check (tipo in ('verba_diaria', 'desconto_coletivo', 'ajuste_individual')),
  valor_centavos bigint not null check (valor_centavos <> 0),
  motivo text,
  autor_id uuid not null references auth.users on delete restrict,
  afetados integer not null default 0 check (afetados >= 0),
  criado_em timestamptz not null default now(),
  check (motivo is null or length(motivo) <= 500)
);
create index if not exists idx_operacoes_financeiras_mesa
  on public.operacoes_financeiras (mesa_id, criado_em desc);

create table if not exists public.transacoes_financeiras (
  id bigserial primary key,
  operacao_id uuid not null references public.operacoes_financeiras on delete restrict,
  mesa_id uuid not null references public.mesas on delete cascade,
  personagem_id uuid references public.personagens on delete set null,
  personagem_nome text not null,
  valor_centavos bigint not null check (valor_centavos <> 0),
  saldo_apos_centavos bigint not null check (saldo_apos_centavos >= 0),
  motivo text,
  responsavel_id uuid references auth.users on delete set null,
  responsavel_nome text not null,
  criado_em timestamptz not null default now(),
  unique (operacao_id, personagem_id)
);
create index if not exists idx_transacoes_financeiras_mesa
  on public.transacoes_financeiras (mesa_id, criado_em desc);

alter table public.configuracoes_financeiras enable row level security;
alter table public.saldos_personagens enable row level security;
alter table public.operacoes_financeiras enable row level security;
alter table public.transacoes_financeiras enable row level security;

drop policy if exists configuracoes_financeiras_ler on public.configuracoes_financeiras;
create policy configuracoes_financeiras_ler on public.configuracoes_financeiras
  for select to authenticated using (public.eh_mestre(mesa_id));

drop policy if exists saldos_personagens_ler on public.saldos_personagens;
create policy saldos_personagens_ler on public.saldos_personagens
  for select to authenticated using (
    public.eh_mestre(mesa_id) or exists (
      select 1 from public.personagens p
      where p.id = saldos_personagens.personagem_id
        and p.mesa_id = saldos_personagens.mesa_id and p.dono_id = auth.uid()
    )
  );

drop policy if exists operacoes_financeiras_ler on public.operacoes_financeiras;
create policy operacoes_financeiras_ler on public.operacoes_financeiras
  for select to authenticated using (public.eh_mestre(mesa_id));

drop policy if exists transacoes_financeiras_ler on public.transacoes_financeiras;
create policy transacoes_financeiras_ler on public.transacoes_financeiras
  for select to authenticated using (public.eh_mestre(mesa_id));

-- As tabelas são somente leitura para o cliente. Toda escrita passa pelas RPCs
-- SECURITY DEFINER, que repetem a autorização e executam o lote numa transação.
revoke all on public.configuracoes_financeiras, public.saldos_personagens,
  public.operacoes_financeiras, public.transacoes_financeiras from anon;
revoke insert, update, delete on public.configuracoes_financeiras, public.saldos_personagens,
  public.operacoes_financeiras, public.transacoes_financeiras from authenticated;
grant select on public.configuracoes_financeiras, public.saldos_personagens,
  public.operacoes_financeiras, public.transacoes_financeiras to authenticated;

create or replace function public.configurar_verba_diaria(p_mesa uuid, p_valor_centavos bigint)
returns bigint language plpgsql security definer set search_path = public as $$
begin
  if not public.eh_mestre(p_mesa) then raise exception 'Apenas o mestre pode configurar a verba'; end if;
  if p_valor_centavos is null or p_valor_centavos < 0 or p_valor_centavos > 100000000000 then
    raise exception 'Valor de verba inválido';
  end if;
  insert into public.configuracoes_financeiras (mesa_id, verba_diaria_centavos)
  values (p_mesa, p_valor_centavos)
  on conflict (mesa_id) do update set verba_diaria_centavos = excluded.verba_diaria_centavos;
  return p_valor_centavos;
end $$;

create or replace function public.aplicar_verba_diaria(
  p_mesa uuid, p_motivo text, p_operacao uuid
) returns jsonb language plpgsql security definer set search_path = public as $$
declare v_valor bigint; v_afetados integer; v_autor_nome text; v_existente public.operacoes_financeiras%rowtype;
begin
  if not public.eh_mestre(p_mesa) then raise exception 'Apenas o mestre pode adicionar verba'; end if;
  if p_operacao is null then raise exception 'Identificador da operação ausente'; end if;
  if length(coalesce(p_motivo, '')) > 500 then raise exception 'Motivo longo demais'; end if;
  perform 1 from public.mesas where id = p_mesa for update;
  select * into v_existente from public.operacoes_financeiras where id = p_operacao;
  if found then
    if v_existente.mesa_id <> p_mesa or v_existente.tipo <> 'verba_diaria' then
      raise exception 'Identificador já usado em outra operação';
    end if;
    return jsonb_build_object('afetados', v_existente.afetados, 'valor_centavos', v_existente.valor_centavos, 'duplicada', true);
  end if;
  insert into public.configuracoes_financeiras (mesa_id) values (p_mesa) on conflict do nothing;
  select verba_diaria_centavos into v_valor from public.configuracoes_financeiras where mesa_id = p_mesa;
  if v_valor <= 0 then raise exception 'Configure uma verba maior que zero'; end if;
  select coalesce(nome, 'Mestre') into v_autor_nome from public.perfis where id = auth.uid();
  insert into public.operacoes_financeiras (id, mesa_id, tipo, valor_centavos, motivo, autor_id)
  values (p_operacao, p_mesa, 'verba_diaria', v_valor, nullif(trim(p_motivo), ''), auth.uid());
  insert into public.saldos_personagens (personagem_id, mesa_id, saldo_centavos)
    select id, mesa_id, 0 from public.personagens where mesa_id = p_mesa and not rapido
    on conflict (personagem_id) do nothing;
  with alterados as (
    update public.saldos_personagens s set saldo_centavos = s.saldo_centavos + v_valor, atualizado_em = now()
    from public.personagens p where p.id = s.personagem_id and p.mesa_id = p_mesa and not p.rapido
    returning s.personagem_id, s.saldo_centavos, p.dados->>'nome' as nome
  ), gravados as (
    insert into public.transacoes_financeiras
      (operacao_id, mesa_id, personagem_id, personagem_nome, valor_centavos, saldo_apos_centavos, motivo, responsavel_id, responsavel_nome)
    select p_operacao, p_mesa, personagem_id, coalesce(nullif(nome, ''), 'Sem nome'), v_valor,
      saldo_centavos, nullif(trim(p_motivo), ''), auth.uid(), coalesce(v_autor_nome, 'Mestre') from alterados
    returning 1
  ) select count(*) into v_afetados from gravados;
  update public.operacoes_financeiras set afetados = v_afetados where id = p_operacao;
  return jsonb_build_object('afetados', v_afetados, 'valor_centavos', v_valor, 'duplicada', false);
end $$;

create or replace function public.descontar_todos(
  p_mesa uuid, p_valor_centavos bigint, p_motivo text, p_operacao uuid
) returns jsonb language plpgsql security definer set search_path = public as $$
declare v_afetados integer; v_insuficientes text; v_autor_nome text; v_existente public.operacoes_financeiras%rowtype;
begin
  if not public.eh_mestre(p_mesa) then raise exception 'Apenas o mestre pode descontar dinheiro'; end if;
  if p_valor_centavos is null or p_valor_centavos <= 0 or p_valor_centavos > 100000000000 then raise exception 'Valor inválido'; end if;
  if p_operacao is null then raise exception 'Identificador da operação ausente'; end if;
  if length(coalesce(p_motivo, '')) > 500 then raise exception 'Motivo longo demais'; end if;
  perform 1 from public.mesas where id = p_mesa for update;
  select * into v_existente from public.operacoes_financeiras where id = p_operacao;
  if found then
    if v_existente.mesa_id <> p_mesa or v_existente.tipo <> 'desconto_coletivo' or v_existente.valor_centavos <> -p_valor_centavos then
      raise exception 'Identificador já usado em outra operação';
    end if;
    return jsonb_build_object('afetados', v_existente.afetados, 'valor_centavos', p_valor_centavos, 'duplicada', true);
  end if;
  insert into public.saldos_personagens (personagem_id, mesa_id, saldo_centavos)
    select id, mesa_id, 0 from public.personagens where mesa_id = p_mesa and not rapido
    on conflict (personagem_id) do nothing;
  select string_agg(coalesce(nullif(p.dados->>'nome', ''), 'Sem nome'), ', ' order by p.ordem)
    into v_insuficientes from public.personagens p
    join public.saldos_personagens s on s.personagem_id = p.id
    where p.mesa_id = p_mesa and not p.rapido and s.saldo_centavos < p_valor_centavos;
  if v_insuficientes is not null then raise exception 'Saldo insuficiente: %', v_insuficientes; end if;
  select coalesce(nome, 'Mestre') into v_autor_nome from public.perfis where id = auth.uid();
  insert into public.operacoes_financeiras (id, mesa_id, tipo, valor_centavos, motivo, autor_id)
  values (p_operacao, p_mesa, 'desconto_coletivo', -p_valor_centavos, nullif(trim(p_motivo), ''), auth.uid());
  with alterados as (
    update public.saldos_personagens s set saldo_centavos = s.saldo_centavos - p_valor_centavos, atualizado_em = now()
    from public.personagens p where p.id = s.personagem_id and p.mesa_id = p_mesa and not p.rapido
    returning s.personagem_id, s.saldo_centavos, p.dados->>'nome' as nome
  ), gravados as (
    insert into public.transacoes_financeiras
      (operacao_id, mesa_id, personagem_id, personagem_nome, valor_centavos, saldo_apos_centavos, motivo, responsavel_id, responsavel_nome)
    select p_operacao, p_mesa, personagem_id, coalesce(nullif(nome, ''), 'Sem nome'), -p_valor_centavos,
      saldo_centavos, nullif(trim(p_motivo), ''), auth.uid(), coalesce(v_autor_nome, 'Mestre') from alterados returning 1
  ) select count(*) into v_afetados from gravados;
  update public.operacoes_financeiras set afetados = v_afetados where id = p_operacao;
  return jsonb_build_object('afetados', v_afetados, 'valor_centavos', p_valor_centavos, 'duplicada', false);
end $$;

create or replace function public.ajustar_saldo_personagem(
  p_personagem uuid, p_valor_centavos bigint, p_motivo text, p_operacao uuid
) returns jsonb language plpgsql security definer set search_path = public as $$
declare v_mesa uuid; v_nome text; v_saldo bigint; v_autor_nome text; v_existente public.operacoes_financeiras%rowtype;
begin
  select mesa_id, coalesce(nullif(dados->>'nome', ''), 'Sem nome') into v_mesa, v_nome
    from public.personagens where id = p_personagem and not rapido;
  if v_mesa is null or not public.eh_mestre(v_mesa) then raise exception 'Apenas o mestre pode ajustar este saldo'; end if;
  if p_valor_centavos is null or p_valor_centavos = 0 or abs(p_valor_centavos) > 100000000000 then raise exception 'Valor inválido'; end if;
  if p_operacao is null then raise exception 'Identificador da operação ausente'; end if;
  if length(coalesce(p_motivo, '')) > 500 then raise exception 'Motivo longo demais'; end if;
  perform 1 from public.mesas where id = v_mesa for update;
  select * into v_existente from public.operacoes_financeiras where id = p_operacao;
  if found then
    if v_existente.mesa_id <> v_mesa or v_existente.tipo <> 'ajuste_individual' or v_existente.valor_centavos <> p_valor_centavos then
      raise exception 'Identificador já usado em outra operação';
    end if;
    select saldo_apos_centavos into v_saldo from public.transacoes_financeiras
      where operacao_id = p_operacao and personagem_id = p_personagem;
    if not found then raise exception 'Identificador já usado para outro personagem'; end if;
    return jsonb_build_object('saldo_centavos', v_saldo, 'duplicada', true);
  end if;
  insert into public.saldos_personagens (personagem_id, mesa_id, saldo_centavos)
    values (p_personagem, v_mesa, 0) on conflict (personagem_id) do nothing;
  select saldo_centavos into v_saldo from public.saldos_personagens where personagem_id = p_personagem for update;
  if v_saldo + p_valor_centavos < 0 then raise exception 'Saldo insuficiente para %', v_nome; end if;
  select coalesce(nome, 'Mestre') into v_autor_nome from public.perfis where id = auth.uid();
  insert into public.operacoes_financeiras (id, mesa_id, tipo, valor_centavos, motivo, autor_id, afetados)
  values (p_operacao, v_mesa, 'ajuste_individual', p_valor_centavos, nullif(trim(p_motivo), ''), auth.uid(), 1);
  update public.saldos_personagens set saldo_centavos = saldo_centavos + p_valor_centavos, atualizado_em = now()
    where personagem_id = p_personagem returning saldo_centavos into v_saldo;
  insert into public.transacoes_financeiras
    (operacao_id, mesa_id, personagem_id, personagem_nome, valor_centavos, saldo_apos_centavos, motivo, responsavel_id, responsavel_nome)
  values (p_operacao, v_mesa, p_personagem, v_nome, p_valor_centavos, v_saldo,
    nullif(trim(p_motivo), ''), auth.uid(), coalesce(v_autor_nome, 'Mestre'));
  return jsonb_build_object('saldo_centavos', v_saldo, 'duplicada', false);
end $$;

revoke all on function public.configurar_verba_diaria(uuid, bigint) from public;
revoke all on function public.aplicar_verba_diaria(uuid, text, uuid) from public;
revoke all on function public.descontar_todos(uuid, bigint, text, uuid) from public;
revoke all on function public.ajustar_saldo_personagem(uuid, bigint, text, uuid) from public;
grant execute on function public.configurar_verba_diaria(uuid, bigint) to authenticated;
grant execute on function public.aplicar_verba_diaria(uuid, text, uuid) to authenticated;
grant execute on function public.descontar_todos(uuid, bigint, text, uuid) to authenticated;
grant execute on function public.ajustar_saldo_personagem(uuid, bigint, text, uuid) to authenticated;

do $$ begin
  begin alter publication supabase_realtime add table public.saldos_personagens; exception when duplicate_object then null; end;
end $$;

commit;

-- ============================================================
-- v33 — observação global de mesas, estritamente somente leitura
-- ============================================================

begin;

alter table public.acessos_super_mestre
  add column if not exists acao text not null default 'mensagens',
  add column if not exists mesa_id uuid;

create or replace function public.listar_mesas_observacao()
returns table (id uuid, nome text, sistema text, mestre_nome text, criado_em timestamptz)
language plpgsql security definer stable set search_path = public as $$
begin
  if not public.eh_super_mestre() then raise exception 'Acesso administrativo negado' using errcode = '42501'; end if;
  return query select ms.id, ms.nome, ms.sistema, coalesce(p.nome, 'Conta removida'), ms.criado_em
    from public.mesas ms left join public.perfis p on p.id = ms.mestre_id
    where ms.mestre_id <> auth.uid() order by ms.criado_em desc;
end $$;

create or replace function public.observar_mesa(p_mesa uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_resultado jsonb;
begin
  if not public.eh_super_mestre() then raise exception 'Acesso administrativo negado' using errcode = '42501'; end if;
  select jsonb_build_object(
    'mesa', jsonb_build_object('id', ms.id, 'nome', ms.nome, 'sistema', ms.sistema,
      'combate', ms.combate, 'mestre_id', ms.mestre_id, 'papel', 'observador'),
    'personagens', coalesce((select jsonb_agg(to_jsonb(p) || jsonb_build_object(
      'notas', coalesce(n.texto, ''), 'historia', jsonb_build_object('texto', coalesce(h.texto, ''),
      'personalidade', coalesce(h.personalidade, ''), 'objetivo', coalesce(h.objetivo, ''))) order by p.ordem)
      from public.personagens p left join public.notas_mestre n on n.personagem_id = p.id
      left join public.historias_personagens h on h.personagem_id = p.id where p.mesa_id = ms.id), '[]'::jsonb)
  ) into v_resultado from public.mesas ms where ms.id = p_mesa;
  if v_resultado is null then raise exception 'Mesa não encontrada'; end if;
  insert into public.acessos_super_mestre (user_id, origem, acao, mesa_id)
    values (auth.uid(), inet_client_addr(), 'observar_mesa', p_mesa);
  return v_resultado;
end $$;

revoke all on function public.listar_mesas_observacao() from public;
revoke all on function public.observar_mesa(uuid) from public;
grant execute on function public.listar_mesas_observacao() to authenticated;
grant execute on function public.observar_mesa(uuid) to authenticated;

commit;

-- ============================================================
-- v36 — aba local de mensagens do Mestre Principal
-- ============================================================

begin;

create or replace function public.painel_super_mestre_mensagens_mesa(p_mesa uuid)
returns table (
  id bigint, mesa_id uuid, de_user uuid, de_persona uuid,
  para_user uuid, para_persona uuid, texto text, criado_em timestamptz
)
language plpgsql security definer set search_path = public set row_security = off as $$
begin
  if not public.eh_super_mestre() or not public.eh_mestre(p_mesa) then
    raise exception 'Acesso local do Mestre Principal negado' using errcode = '42501';
  end if;
  insert into public.acessos_super_mestre (user_id, origem, acao, mesa_id)
  values (auth.uid(), inet_client_addr(), 'mensagens_mesa', p_mesa);
  return query
    select msg.id, msg.mesa_id, msg.de_user, msg.de_persona,
      msg.para_user, msg.para_persona, msg.texto, msg.criado_em
    from public.mensagens msg where msg.mesa_id = p_mesa order by msg.criado_em;
end $$;

revoke all on function public.painel_super_mestre_mensagens_mesa(uuid) from public;
grant execute on function public.painel_super_mestre_mensagens_mesa(uuid) to authenticated;

commit;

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
