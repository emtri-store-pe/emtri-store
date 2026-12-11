-- =====================================================================
-- Usuarios con roles y contraseña inicial
--   admin  : todo, incluido usuarios, Telegram y borrar ejemplos
--   editor : puede registrar y editar todo (ventas, encargos, productos…)
--   lector : solo ve
-- Los usuarios los crea un administrador desde el panel (función "usuarios").
-- La primera vez que entran deben cambiar su contraseña.
-- =====================================================================

alter table public.miembros
    add column rol text not null default 'editor' check (rol in ('admin', 'editor', 'lector')),
    add column debe_cambiar_clave boolean not null default false;

update public.miembros set rol = case when es_admin then 'admin' else 'editor' end;

-- es_admin se sigue usando en el panel: queda siempre igual a (rol = 'admin').
create or replace function private.sincronizar_rol()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
    new.es_admin := new.rol = 'admin';
    return new;
end;
$$;

create trigger miembros_sincronizar_rol
before insert or update on public.miembros
for each row execute function private.sincronizar_rol();

-- ---------------------------------------------------------------------
-- Quién puede editar
-- ---------------------------------------------------------------------
create or replace function private.puede_editar()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
    select exists (
        select 1 from public.miembros m
        where m.user_id = (select auth.uid()) and m.activo and m.rol in ('admin', 'editor')
    );
$$;

create or replace function private.exigir_editor()
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
    if not private.puede_editar() then
        raise exception 'Tu usuario solo puede ver. Pide a un administrador que te dé permiso para editar.'
            using errcode = '42501', hint = 'mostrar';
    end if;
end;
$$;

grant execute on function private.puede_editar() to authenticated;

-- Las funciones que guardan o anulan datos ahora exigen poder editar.
do $$
declare
    f record;
begin
    for f in
        select p.oid
        from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public'
          and p.proname in ('registrar_venta', 'anular_venta', 'crear_encargo', 'registrar_abono', 'anular_abono',
                            'registrar_compra', 'recibir_compra', 'cancelar_compra', 'registrar_movimiento', 'anular_movimiento')
    loop
        execute replace(pg_get_functiondef(f.oid), 'private.exigir_miembro()', 'private.exigir_editor()');
    end loop;
end;
$$;

-- Las políticas de escritura (crear, cambiar, borrar) pasan a exigir poder editar.
do $$
declare
    p record;
begin
    for p in
        select schemaname, tablename, policyname, cmd
        from pg_policies
        where schemaname in ('public', 'storage') and cmd in ('INSERT', 'UPDATE', 'DELETE')
          and (coalesce(qual, '') like '%es_miembro%' or coalesce(with_check, '') like '%es_miembro%')
    loop
        if p.cmd = 'INSERT' then
            execute format('alter policy %I on %I.%I with check (%s)', p.policyname, p.schemaname, p.tablename,
                case when p.schemaname = 'storage' then '(bucket_id = ''fotos'') and (select private.puede_editar())' else '(select private.puede_editar())' end);
        elsif p.cmd = 'UPDATE' then
            execute format('alter policy %I on %I.%I using (%s) with check (%s)', p.policyname, p.schemaname, p.tablename,
                case when p.schemaname = 'storage' then '(bucket_id = ''fotos'') and (select private.puede_editar())' else '(select private.puede_editar())' end,
                case when p.schemaname = 'storage' then '(bucket_id = ''fotos'') and (select private.puede_editar())' else '(select private.puede_editar())' end);
        else
            execute format('alter policy %I on %I.%I using (%s)', p.policyname, p.schemaname, p.tablename,
                case when p.schemaname = 'storage' then '(bucket_id = ''fotos'') and (select private.puede_editar())' else '(select private.puede_editar())' end);
        end if;
    end loop;
end;
$$;

-- ---------------------------------------------------------------------
-- Administrar usuarios
-- ---------------------------------------------------------------------
drop function if exists public.agregar_miembro(text, text, boolean);
drop function if exists public.listar_miembros();

create function public.listar_miembros()
returns table (user_id uuid, nombre text, email text, rol text, activo boolean, debe_cambiar_clave boolean, ultimo_ingreso timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
    perform private.exigir_admin();
    return query
    select m.user_id, m.nombre, u.email::text, m.rol, m.activo, m.debe_cambiar_clave, u.last_sign_in_at
    from public.miembros m
    join auth.users u on u.id = m.user_id
    order by m.activo desc, m.creado;
end;
$$;

create or replace function public.editar_miembro(p_user_id uuid, p_nombre text, p_rol text, p_activo boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
    v_actual public.miembros;
begin
    perform private.exigir_admin();
    select * into v_actual from public.miembros where user_id = p_user_id;
    if not found then
        raise exception 'No encontramos a esa persona.' using hint = 'mostrar';
    end if;
    if p_rol not in ('admin', 'editor', 'lector') then
        raise exception 'Elige qué puede hacer esta persona.' using hint = 'mostrar';
    end if;
    if length(btrim(coalesce(p_nombre, ''))) = 0 then
        raise exception 'Escribe el nombre.' using hint = 'mostrar';
    end if;
    if p_user_id = (select auth.uid()) and (p_rol <> 'admin' or not p_activo) then
        raise exception 'No puedes quitarte a ti mismo el permiso de administrador.' using hint = 'mostrar';
    end if;
    update public.miembros
    set nombre = btrim(p_nombre), rol = p_rol, activo = coalesce(p_activo, true)
    where user_id = p_user_id;
end;
$$;

-- La persona que entra por primera vez marca que ya cambió su contraseña.
create or replace function public.clave_cambiada()
returns void
language sql
security definer
set search_path = ''
as $$
    update public.miembros set debe_cambiar_clave = false where user_id = (select auth.uid());
$$;

revoke all on function public.listar_miembros() from public, anon;
revoke all on function public.editar_miembro(uuid, text, text, boolean) from public, anon;
revoke all on function public.clave_cambiada() from public, anon;
grant execute on function public.listar_miembros() to authenticated;
grant execute on function public.editar_miembro(uuid, text, text, boolean) to authenticated;
grant execute on function public.clave_cambiada() to authenticated;
