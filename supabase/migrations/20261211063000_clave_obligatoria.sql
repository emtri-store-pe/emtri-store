-- =====================================================================
-- El cambio de contraseña del primer ingreso se exige en la base de datos:
--  * Mientras debe_cambiar_clave sea true, la persona no ve ni edita nada.
--  * La marca se quita sola cuando su contraseña cambia de verdad
--    (trigger en auth.users), no con una llamada desde el navegador.
-- =====================================================================

create or replace function private.es_miembro()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
    select exists (
        select 1 from public.miembros m
        where m.user_id = (select auth.uid()) and m.activo and not m.debe_cambiar_clave
    );
$$;

create or replace function private.es_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
    select exists (
        select 1 from public.miembros m
        where m.user_id = (select auth.uid()) and m.activo and not m.debe_cambiar_clave and m.rol = 'admin'
    );
$$;

create or replace function private.puede_editar()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
    select exists (
        select 1 from public.miembros m
        where m.user_id = (select auth.uid()) and m.activo and not m.debe_cambiar_clave and m.rol in ('admin', 'editor')
    );
$$;

-- Cada persona puede leer su propia fila (para saber si debe cambiar la contraseña).
create policy "Cada uno lee su fila" on public.miembros
    for select to authenticated using (user_id = (select auth.uid()));

create or replace function private.clave_actualizada()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
    update public.miembros set debe_cambiar_clave = false where user_id = new.id and debe_cambiar_clave;
    return new;
end;
$$;

create trigger emtri_clave_actualizada
after update of encrypted_password on auth.users
for each row when (old.encrypted_password is distinct from new.encrypted_password)
execute function private.clave_actualizada();

drop function if exists public.clave_cambiada();
