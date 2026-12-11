-- =====================================================================
-- Trabajo en equipo:
--   1. Chat de apuntes del equipo (tabla notas, en vivo con Realtime).
--   2. Historial: quién hizo cada cambio (tabla historial, llenada por
--      triggers; nadie la puede editar desde el panel).
--   3. "Registrado por" en productos, compras y encargos (ventas, abonos
--      y caja ya lo tenían).
-- =====================================================================

-- ---------------------------------------------------------------------
-- 3. Autor de cada registro
-- ---------------------------------------------------------------------
alter table public.productos add column if not exists creado_por uuid default auth.uid() references auth.users(id) on delete set null;
alter table public.compras   add column if not exists creado_por uuid default auth.uid() references auth.users(id) on delete set null;
alter table public.encargos  add column if not exists creado_por uuid default auth.uid() references auth.users(id) on delete set null;
create index if not exists productos_creado_por_idx on public.productos (creado_por);
create index if not exists compras_creado_por_idx on public.compras (creado_por);
create index if not exists encargos_creado_por_idx on public.encargos (creado_por);

-- El autor siempre es quien está conectado (no se puede poner a otro).
create or replace function private.poner_autor()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
    if auth.uid() is not null then
        new.creado_por := auth.uid();
    end if;
    return new;
end;
$$;

create trigger productos_autor before insert on public.productos for each row execute function private.poner_autor();
create trigger compras_autor   before insert on public.compras   for each row execute function private.poner_autor();
create trigger encargos_autor  before insert on public.encargos  for each row execute function private.poner_autor();
create trigger ventas_autor    before insert on public.ventas    for each row execute function private.poner_autor();

-- ---------------------------------------------------------------------
-- 1. Chat de apuntes
-- ---------------------------------------------------------------------
create table public.notas (
    id bigint generated always as identity primary key,
    user_id uuid default auth.uid() references auth.users(id) on delete set null,
    texto text not null check (length(btrim(texto)) between 1 and 1000),
    creado timestamptz not null default now()
);
create index notas_creado_idx on public.notas (creado desc);
create index notas_user_idx on public.notas (user_id);

alter table public.notas enable row level security;
revoke all on public.notas from public, anon, authenticated;
grant select, insert, delete on public.notas to authenticated;

create policy "Miembros leen notas" on public.notas for select to authenticated
    using ((select private.es_miembro()));
create policy "Miembros escriben notas" on public.notas for insert to authenticated
    with check ((select private.es_miembro()) and user_id = (select auth.uid()));
create policy "Cada uno borra sus notas" on public.notas for delete to authenticated
    using ((select private.es_miembro()) and (user_id = (select auth.uid()) or (select private.es_admin())));

-- ---------------------------------------------------------------------
-- 2. Historial de cambios
-- ---------------------------------------------------------------------
create table public.historial (
    id bigint generated always as identity primary key,
    creado timestamptz not null default now(),
    user_id uuid references auth.users(id) on delete set null,
    autor text,
    modulo text not null check (modulo in ('productos', 'ventas', 'compras', 'encargos', 'caja', 'usuarios')),
    registro_id bigint,
    texto text not null
);
create index historial_creado_idx on public.historial (creado desc);
create index historial_user_idx on public.historial (user_id, creado desc);
create index historial_modulo_idx on public.historial (modulo, registro_id);

alter table public.historial enable row level security;
revoke all on public.historial from public, anon, authenticated;
grant select on public.historial to authenticated;
-- La función de usuarios (service_role) anota cuando crea un usuario.
grant select, insert on public.historial to service_role;

create policy "Miembros leen historial" on public.historial for select to authenticated
    using ((select private.es_miembro()));

-- Anota una línea a nombre de quien está conectado.
create or replace function private.anotar(p_modulo text, p_id bigint, p_texto text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
    v_uid uuid := auth.uid();
begin
    if v_uid is null or p_texto is null then
        return;
    end if;
    insert into public.historial (user_id, autor, modulo, registro_id, texto)
    values (v_uid, (select m.nombre from public.miembros m where m.user_id = v_uid), p_modulo, p_id, p_texto);
end;
$$;

-- ¿El cambio viene de una función del panel (venta, compra...)? Entonces
-- el stock o el costo del producto cambió como consecuencia y ya queda
-- anotado en la venta o la compra.
create or replace function private.viene_de_funcion()
returns boolean
language sql
stable
set search_path = ''
as $$ select coalesce(current_setting('request.path', true), '') like '/rpc/%'; $$;

-- ---------- Productos ----------
create or replace function private.hist_productos()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
    v text[] := '{}';
begin
    if tg_op = 'INSERT' then
        perform private.anotar('productos', new.id,
            format('agregó el producto «%s» (stock %s, precio %s)', new.nombre, new.stock, private.soles(new.precio_venta)));
        return null;
    end if;
    if tg_op = 'DELETE' then
        if not old.es_ejemplo then
            perform private.anotar('productos', old.id, format('eliminó el producto «%s»', old.nombre));
        end if;
        return null;
    end if;
    if private.viene_de_funcion() then
        return null;
    end if;
    if new.nombre is distinct from old.nombre then v := v || format('nombre antes «%s»', old.nombre); end if;
    if new.precio_venta is distinct from old.precio_venta then
        v := v || format('precio %s → %s', private.soles(old.precio_venta), private.soles(new.precio_venta));
    end if;
    if new.stock is distinct from old.stock then v := v || format('stock %s → %s', old.stock, new.stock); end if;
    if new.costo_unit is distinct from old.costo_unit then
        v := v || format('costo %s → %s', private.soles(old.costo_unit), private.soles(new.costo_unit));
    end if;
    if new.stock_minimo is distinct from old.stock_minimo then v := v || format('stock mínimo %s → %s', old.stock_minimo, new.stock_minimo); end if;
    if new.foto_url is distinct from old.foto_url then v := v || 'foto'::text; end if;
    if new.activo is distinct from old.activo then v := v || (case when new.activo then 'lo volvió a mostrar' else 'lo ocultó' end); end if;
    if (new.categoria_id, new.franquicia, new.proveedor_id, new.notas, new.moneda_costo)
        is distinct from (old.categoria_id, old.franquicia, old.proveedor_id, old.notas, old.moneda_costo) then
        v := v || 'otros datos'::text;
    end if;
    if cardinality(v) > 0 then
        perform private.anotar('productos', new.id, format('editó «%s»: %s', new.nombre, array_to_string(v, ', ')));
    end if;
    return null;
end;
$$;

create trigger productos_historial after insert or update or delete on public.productos
    for each row execute function private.hist_productos();

-- ---------- Ventas ----------
-- Se anota al final de la operación (diferido) para tener el total y los productos ya guardados.
create or replace function private.hist_venta_nueva()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
    v record;
    v_items text;
begin
    select * into v from public.ventas where id = new.id;
    if not found then
        return null;
    end if;
    select string_agg(vi.cantidad || '× ' || p.nombre, ', ' order by vi.id) into v_items
    from public.venta_items vi join public.productos p on p.id = vi.producto_id
    where vi.venta_id = new.id;
    perform private.anotar('ventas', v.id,
        format('registró una venta de %s%s%s', private.soles(v.total),
            case when v_items is not null then ': ' || v_items else '' end,
            case when nullif(btrim(v.cliente_nombre), '') is not null then ' (cliente: ' || btrim(v.cliente_nombre) || ')' else '' end));
    return null;
end;
$$;

create constraint trigger ventas_historial_nueva after insert on public.ventas
    deferrable initially deferred
    for each row execute function private.hist_venta_nueva();

create or replace function private.hist_venta_cambio()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
    if new.estado = 'anulada' and old.estado is distinct from 'anulada' then
        perform private.anotar('ventas', new.id,
            format('anuló una venta de %s%s', private.soles(new.total),
                case when nullif(btrim(new.motivo_anulacion), '') is not null then ' (motivo: ' || btrim(new.motivo_anulacion) || ')' else '' end));
    end if;
    return null;
end;
$$;

create trigger ventas_historial_cambio after update on public.ventas
    for each row execute function private.hist_venta_cambio();

-- ---------- Compras ----------
create or replace function private.nombre_estado_compra(p text)
returns text
language sql
immutable
set search_path = ''
as $$
    select case p when 'pedido' then 'Pedido' when 'en_transito' then 'En camino'
        when 'recibido' then 'Recibido' when 'cancelado' then 'Cancelado' else p end;
$$;

create or replace function private.desc_compra(p_id bigint)
returns text
language sql
stable
security definer
set search_path = ''
as $$
    select 'la compra' || coalesce(' a ' || pr.nombre, '') || ' de ' || private.soles(c.total_pen)
    from public.compras c left join public.proveedores pr on pr.id = c.proveedor_id
    where c.id = p_id;
$$;

create or replace function private.hist_compra_nueva()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
    v_items text;
begin
    if not exists (select 1 from public.compras where id = new.id) then
        return null;
    end if;
    select string_agg(ci.cantidad || '× ' || p.nombre, ', ' order by ci.id) into v_items
    from public.compra_items ci join public.productos p on p.id = ci.producto_id
    where ci.compra_id = new.id;
    perform private.anotar('compras', new.id,
        format('registró %s%s', private.desc_compra(new.id), case when v_items is not null then ': ' || v_items else '' end));
    return null;
end;
$$;

create constraint trigger compras_historial_nueva after insert on public.compras
    deferrable initially deferred
    for each row execute function private.hist_compra_nueva();

create or replace function private.hist_compra_cambio()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
    if new.estado is distinct from old.estado then
        perform private.anotar('compras', new.id,
            format('pasó %s de «%s» a «%s»', private.desc_compra(new.id),
                private.nombre_estado_compra(old.estado), private.nombre_estado_compra(new.estado)));
    elsif (new.proveedor_id, new.tracking, new.fecha_estimada, new.notas)
        is distinct from (old.proveedor_id, old.tracking, old.fecha_estimada, old.notas) then
        perform private.anotar('compras', new.id, format('editó los datos de %s', private.desc_compra(new.id)));
    end if;
    return null;
end;
$$;

create trigger compras_historial_cambio after update on public.compras
    for each row execute function private.hist_compra_cambio();

-- ---------- Encargos ----------
create or replace function private.nombre_estado_encargo(p text)
returns text
language sql
immutable
set search_path = ''
as $$
    select case p when 'cotizado' then 'Cotizado' when 'comprado' then 'Comprado' when 'en_transito' then 'En camino'
        when 'llego' then 'Llegó' when 'entregado' then 'Entregado' when 'cancelado' then 'Cancelado' else p end;
$$;

create or replace function private.hist_encargos()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
    if tg_op = 'INSERT' then
        perform private.anotar('encargos', new.id,
            format('creó el encargo «%s» para %s (precio %s)', new.figura, new.cliente_nombre, private.soles(new.precio_pactado)));
    elsif tg_op = 'DELETE' then
        if not old.es_ejemplo then
            perform private.anotar('encargos', old.id, format('eliminó el encargo «%s» de %s', old.figura, old.cliente_nombre));
        end if;
    elsif new.estado is distinct from old.estado then
        perform private.anotar('encargos', new.id,
            format('pasó el encargo «%s» de %s a «%s»', new.figura, new.cliente_nombre, private.nombre_estado_encargo(new.estado)));
    elsif (new.cliente_nombre, new.cliente_celular, new.figura, new.franquicia, new.detalle, new.foto_url,
           new.precio_pactado, new.costo_real, new.cuotas, new.fecha_estimada, new.notas)
        is distinct from (old.cliente_nombre, old.cliente_celular, old.figura, old.franquicia, old.detalle, old.foto_url,
           old.precio_pactado, old.costo_real, old.cuotas, old.fecha_estimada, old.notas) then
        perform private.anotar('encargos', new.id,
            format('editó el encargo «%s» de %s%s', new.figura, new.cliente_nombre,
                case when new.precio_pactado is distinct from old.precio_pactado
                    then format(' (precio %s → %s)', private.soles(old.precio_pactado), private.soles(new.precio_pactado)) else '' end));
    end if;
    return null;
end;
$$;

create trigger encargos_historial after insert or update or delete on public.encargos
    for each row execute function private.hist_encargos();

-- ---------- Pagos de encargos ----------
create or replace function private.hist_abonos()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
    e record;
begin
    select figura, cliente_nombre into e from public.encargos where id = new.encargo_id;
    if tg_op = 'INSERT' then
        perform private.anotar('encargos', new.encargo_id,
            format('registró %s de %s del encargo «%s» (%s)',
                case when new.tipo = 'adelanto' then 'un adelanto' else 'un pago' end,
                private.soles(new.monto), e.figura, e.cliente_nombre));
    elsif new.anulado and not old.anulado then
        perform private.anotar('encargos', new.encargo_id,
            format('anuló un pago de %s del encargo «%s» (%s)', private.soles(new.monto), e.figura, e.cliente_nombre));
    end if;
    return null;
end;
$$;

create trigger abonos_historial after insert or update on public.abonos
    for each row execute function private.hist_abonos();

-- ---------- Caja (solo movimientos hechos a mano) ----------
create or replace function private.hist_caja()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
    v_que text;
begin
    if new.venta_id is not null or new.abono_id is not null or new.compra_id is not null then
        return null;
    end if;
    v_que := format('%s de %s%s', case when new.tipo = 'ingreso' then 'un ingreso' else 'un gasto' end,
        private.soles(new.monto), coalesce(': ' || nullif(btrim(new.descripcion), ''), ''));
    if tg_op = 'INSERT' then
        perform private.anotar('caja', new.id, 'registró ' || v_que);
    elsif new.anulado and not old.anulado then
        perform private.anotar('caja', new.id, 'anuló ' || v_que);
    end if;
    return null;
end;
$$;

create trigger caja_historial after insert or update on public.movimientos_caja
    for each row execute function private.hist_caja();

-- ---------- Usuarios ----------
create or replace function private.hist_miembros()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
    v text[] := '{}';
begin
    if new.rol is distinct from old.rol then
        v := v || format('le cambió el permiso a %s: «%s»', new.nombre,
            case new.rol when 'admin' then 'Administrador' when 'editor' then 'Puede editar' else 'Solo ver' end);
    end if;
    if new.activo is distinct from old.activo then
        v := v || case when new.activo then format('le devolvió el acceso a %s', new.nombre) else format('le quitó el acceso a %s', new.nombre) end;
    end if;
    if new.nombre is distinct from old.nombre then
        v := v || format('cambió el nombre de %s a %s', old.nombre, new.nombre);
    end if;
    if cardinality(v) > 0 then
        perform private.anotar('usuarios', null, array_to_string(v, '; '));
    end if;
    return null;
end;
$$;

create trigger miembros_historial after update on public.miembros
    for each row execute function private.hist_miembros();

-- Las funciones nuevas solo las usan los triggers.
revoke all on function private.poner_autor(), private.anotar(text, bigint, text), private.viene_de_funcion(),
    private.hist_productos(), private.hist_venta_nueva(), private.hist_venta_cambio(),
    private.nombre_estado_compra(text), private.desc_compra(bigint), private.hist_compra_nueva(),
    private.hist_compra_cambio(), private.nombre_estado_encargo(text), private.hist_encargos(),
    private.hist_abonos(), private.hist_caja(), private.hist_miembros()
    from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- En vivo: el panel escucha el chat y el historial
-- ---------------------------------------------------------------------
alter publication supabase_realtime add table public.notas, public.historial;
