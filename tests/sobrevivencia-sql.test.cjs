const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { PGlite } = require('@electric-sql/pglite');

test('fome e sede descontam, bloqueiam estoque negativo e respeitam o dono', async () => {
  const db = new PGlite();
  const mestre = '00000000-0000-0000-0000-000000000001';
  const jogador = '00000000-0000-0000-0000-000000000002';
  const estranho = '00000000-0000-0000-0000-000000000003';
  const mesa = '10000000-0000-0000-0000-000000000000';
  const personagem = '20000000-0000-0000-0000-000000000000';
  try {
    await db.exec(`
      create role anon; create role authenticated;
      create schema auth;
      create table auth.users(id uuid primary key);
      create function auth.uid() returns uuid language sql stable as $$
        select nullif(current_setting('app.uid', true), '')::uuid
      $$;
      grant usage on schema auth to authenticated;
      grant execute on function auth.uid() to authenticated;
      create table public.mesas(id uuid primary key, mestre_id uuid references auth.users);
      create table public.membros(mesa_id uuid references mesas, user_id uuid references auth.users,
        papel text, primary key(mesa_id, user_id));
      create table public.personagens(id uuid primary key, mesa_id uuid references mesas,
        dono_id uuid references auth.users, rapido boolean not null default false);
      create function public.eh_membro(m uuid) returns boolean language sql security definer stable set search_path=public as $$
        select exists(select 1 from membros where mesa_id=m and user_id=auth.uid())
      $$;
      create function public.eh_mestre(m uuid) returns boolean language sql security definer stable set search_path=public as $$
        select exists(select 1 from mesas where id=m and mestre_id=auth.uid())
      $$;
      create publication supabase_realtime;
      insert into auth.users values ('${mestre}'), ('${jogador}'), ('${estranho}');
      insert into mesas values ('${mesa}', '${mestre}');
      insert into membros values ('${mesa}', '${mestre}', 'mestre'), ('${mesa}', '${jogador}', 'jogador');
      insert into personagens values ('${personagem}', '${mesa}', '${jogador}', false);
    `);
    await db.exec(fs.readFileSync('sql/migrations/v37-fome-sede.sql', 'utf8'));
    await db.exec(fs.readFileSync('sql/migrations/v38-sucatas-upgrades-base.sql', 'utf8'));
    await db.exec(fs.readFileSync('sql/migrations/v39-loot-e-ajuda-upgrades.sql', 'utf8'));

    await db.exec(`set role authenticated; set app.uid='${mestre}';`);
    let r = (await db.query(`select public.ajustar_recursos_sobrevivencia('${mesa}', 1, 1) valor`)).rows[0].valor;
    assert.equal(r.comidas, 1);
    r = (await db.query(`select public.ajustar_recurso_sobrevivencia('${mesa}', 'sucatas', 1) valor`)).rows[0].valor;
    assert.equal(r.sucatas, 3);
    r = (await db.query(`select public.ajustar_recurso_sobrevivencia('${mesa}', 'medicamentos', 1) valor`)).rows[0].valor;
    assert.equal(r.medicamentos, 1);
    r = (await db.query(`select public.ajustar_recurso_sobrevivencia('${mesa}', 'reagentes', 1) valor`)).rows[0].valor;
    assert.equal(r.reagentes, 1);
    r = (await db.query(`select public.ajustar_recurso_sobrevivencia('${mesa}', 'amostras', 1) valor`)).rows[0].valor;
    assert.equal(r.amostras, 1);
    r = (await db.query(`select public.definir_base_liberada('${mesa}', true) valor`)).rows[0].valor;
    assert.equal(r.base_liberada, true);
    assert.equal(r.medicamentos, 1);
    assert.equal(r.reagentes, 1);
    assert.equal(r.amostras, 1);
    await db.query(`select public.garantir_upgrades_base('${mesa}')`);
    assert.equal((await db.query(`select count(*)::int n from public.upgrades_base where mesa_id='${mesa}'`)).rows[0].n, 12);
    const radio = (await db.query(`select chave, requisito, custo, nivel from public.upgrades_base where mesa_id='${mesa}' and chave='radio'`)).rows[0];
    assert.equal(radio.requisito, null);
    assert.equal(radio.custo, 2);
    assert.equal(radio.nivel, 0);
    r = (await db.query(`select public.construir_upgrade_base('${mesa}', 'radio') valor`)).rows[0].valor;
    assert.equal(r.nivel, 1);
    assert.equal(r.sucatas, 1);
    r = (await db.query(`select (public.publicar_missao_radio('${mesa}', 'Chamado do dia', 'Venham antes da névoa.', 'Até o anoitecer')).titulo titulo`)).rows[0];
    assert.equal(r.titulo, 'Chamado do dia');
    await db.exec(`reset role; set role authenticated; set app.uid='${jogador}';`);
    assert.equal((await db.query(`select count(*)::int n from public.upgrades_base where secreto`)).rows[0].n, 0);
    assert.equal((await db.query(`select count(*)::int n from public.missoes_radio`)).rows[0].n, 1);
    await assert.rejects(
      () => db.query(`select public.construir_upgrade_base('${mesa}', 'agua')`),
      /Só o mestre pode construir/
    );
    r = (await db.query(`select public.definir_consumo_sobrevivencia('${personagem}', 'comida', true) valor`)).rows[0].valor;
    assert.equal(r.comidas, 0);
    assert.ok(r.alimentado_em);
    await assert.rejects(
      () => db.query(`select public.definir_consumo_sobrevivencia('${personagem}', 'comida', false)`),
      /Só o mestre pode desfazer/
    );
    await db.exec(`reset role; set role authenticated; set app.uid='${estranho}';`);
    await assert.rejects(
      () => db.query(`select public.definir_consumo_sobrevivencia('${personagem}', 'agua', true)`),
      /não pode alterar/
    );
    await db.exec(`reset role; set role authenticated; set app.uid='${mestre}';`);
    r = (await db.query(`select public.definir_consumo_sobrevivencia('${personagem}', 'comida', false) valor`)).rows[0].valor;
    assert.equal(r.comidas, 1);
    assert.equal(r.alimentado_em, null);
  } finally { await db.close(); }
});
