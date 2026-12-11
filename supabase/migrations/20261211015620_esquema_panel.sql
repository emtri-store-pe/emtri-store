-- =====================================================================
-- EmTri Store · Panel de gestión · esquema inicial
-- Solo miembros del negocio (tabla miembros) pueden leer o escribir.
-- Las operaciones que mueven stock o caja pasan por funciones (RPC)
-- para que siempre queden cuadradas.
-- =====================================================================

create extension if not exists pg_net with schema extensions;

create schema if not exists private;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated;

-- ---------------------------------------------------------------------
-- Miembros del negocio
-- ---------------------------------------------------------------------
create table public.miembros (
    user_id uuid primary key references auth.users(id) on delete cascade,
    nombre text not null check (length(btrim(nombre)) between 1 and 80),
    es_admin boolean not null default false,
    activo boolean not null default true,
    creado timestamptz not null default now()
);

create or replace function private.es_miembro()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
    select exists (
        select 1 from public.miembros m
        where m.user_id = (select auth.uid()) and m.activo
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
        where m.user_id = (select auth.uid()) and m.activo and m.es_admin
    );
$$;

create or replace function private.exigir_miembro()
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
    if not private.es_miembro() then
        raise exception 'Tu usuario no tiene acceso a este panel.' using errcode = '42501', hint = 'mostrar';
    end if;
end;
$$;

create or replace function private.exigir_admin()
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
    if not private.es_admin() then
        raise exception 'Solo un administrador puede hacer esto.' using errcode = '42501', hint = 'mostrar';
    end if;
end;
$$;

create or replace function private.hoy()
returns date
language sql
stable
set search_path = ''
as $$ select (now() at time zone 'America/Lima')::date; $$;

create or replace function private.soles(p numeric)
returns text
language sql
immutable
set search_path = ''
as $$ select 'S/ ' || to_char(coalesce(p, 0), 'FM999G999G990D00'); $$;

create or replace function private.tocar_actualizado()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
    new.actualizado := now();
    return new;
end;
$$;

revoke all on all functions in schema private from public, anon, authenticated;
grant execute on function private.es_miembro() to authenticated;
grant execute on function private.es_admin() to authenticated;

-- ---------------------------------------------------------------------
-- Catálogo
-- ---------------------------------------------------------------------
create table public.categorias (
    id smallint generated always as identity primary key,
    nombre text not null unique check (length(btrim(nombre)) between 1 and 60),
    orden smallint not null default 0
);

insert into public.categorias (nombre, orden) values
    ('Figura original (Japón)', 1),
    ('Personalizado', 2),
    ('Merch y accesorios', 3),
    ('Otro', 9);

create table public.proveedores (
    id bigint generated always as identity primary key,
    nombre text not null check (length(btrim(nombre)) between 1 and 120),
    pais text,
    contacto text,
    notas text,
    activo boolean not null default true,
    es_ejemplo boolean not null default false,
    creado timestamptz not null default now()
);

create table public.productos (
    id bigint generated always as identity primary key,
    nombre text not null check (length(btrim(nombre)) between 1 and 160),
    categoria_id smallint references public.categorias(id) on delete set null,
    franquicia text,
    proveedor_id bigint references public.proveedores(id) on delete set null,
    foto_url text,
    moneda_costo text not null default 'PEN' check (moneda_costo in ('PEN', 'USD', 'JPY')),
    costo_origen numeric(12, 2) not null default 0 check (costo_origen >= 0),
    tipo_cambio numeric(12, 6) not null default 1 check (tipo_cambio > 0),
    envio_unit numeric(12, 2) not null default 0 check (envio_unit >= 0),
    costo_unit numeric(12, 2) generated always as (round(costo_origen * tipo_cambio + envio_unit, 2)) stored,
    precio_venta numeric(12, 2) not null default 0 check (precio_venta >= 0),
    stock integer not null default 0 check (stock >= 0),
    stock_minimo integer not null default 1 check (stock_minimo >= 0),
    activo boolean not null default true,
    notas text,
    es_ejemplo boolean not null default false,
    creado timestamptz not null default now(),
    actualizado timestamptz not null default now()
);

create index productos_categoria_idx on public.productos (categoria_id);
create index productos_proveedor_idx on public.productos (proveedor_id);

create trigger productos_actualizado before update on public.productos
    for each row execute function private.tocar_actualizado();

-- ---------------------------------------------------------------------
-- Compras a proveedor (logística)
-- ---------------------------------------------------------------------
create table public.compras (
    id bigint generated always as identity primary key,
    proveedor_id bigint references public.proveedores(id) on delete set null,
    fecha date not null default ((now() at time zone 'America/Lima')::date),
    estado text not null default 'pedido' check (estado in ('pedido', 'en_transito', 'recibido', 'cancelado')),
    tracking text,
    fecha_estimada date,
    moneda text not null default 'PEN' check (moneda in ('PEN', 'USD', 'JPY')),
    tipo_cambio numeric(12, 6) not null default 1 check (tipo_cambio > 0),
    envio_total numeric(12, 2) not null default 0 check (envio_total >= 0),
    total_pen numeric(12, 2) not null default 0 check (total_pen >= 0),
    notas text,
    recibido_el date,
    es_ejemplo boolean not null default false,
    creado timestamptz not null default now(),
    actualizado timestamptz not null default now()
);

create index compras_proveedor_idx on public.compras (proveedor_id);

create table public.compra_items (
    id bigint generated always as identity primary key,
    compra_id bigint not null references public.compras(id) on delete cascade,
    producto_id bigint not null references public.productos(id) on delete restrict,
    cantidad integer not null check (cantidad > 0),
    costo_unit numeric(12, 2) not null check (costo_unit >= 0)
);

create index compra_items_compra_idx on public.compra_items (compra_id);
create index compra_items_producto_idx on public.compra_items (producto_id);

create trigger compras_actualizado before update on public.compras
    for each row execute function private.tocar_actualizado();

-- ---------------------------------------------------------------------
-- Ventas
-- ---------------------------------------------------------------------
create table public.ventas (
    id bigint generated always as identity primary key,
    fecha date not null default ((now() at time zone 'America/Lima')::date),
    cliente_nombre text,
    cliente_celular text,
    canal text not null default 'tienda' check (canal in ('tienda', 'whatsapp', 'instagram', 'facebook', 'tiktok', 'feria', 'otro')),
    metodo_pago text not null default 'efectivo' check (metodo_pago in ('efectivo', 'yape', 'plin', 'transferencia', 'tarjeta', 'otro')),
    subtotal numeric(12, 2) not null default 0 check (subtotal >= 0),
    descuento numeric(12, 2) not null default 0 check (descuento >= 0),
    total numeric(12, 2) not null default 0 check (total >= 0),
    costo_total numeric(12, 2) not null default 0 check (costo_total >= 0),
    estado text not null default 'valida' check (estado in ('valida', 'anulada')),
    motivo_anulacion text,
    anulada_el timestamptz,
    notas text,
    creado_por uuid default auth.uid() references auth.users(id) on delete set null,
    es_ejemplo boolean not null default false,
    creado timestamptz not null default now()
);

create index ventas_fecha_idx on public.ventas (fecha desc);
create index ventas_creado_por_idx on public.ventas (creado_por);

create table public.venta_items (
    id bigint generated always as identity primary key,
    venta_id bigint not null references public.ventas(id) on delete cascade,
    producto_id bigint not null references public.productos(id) on delete restrict,
    cantidad integer not null check (cantidad > 0),
    precio_unit numeric(12, 2) not null check (precio_unit >= 0),
    costo_unit numeric(12, 2) not null default 0 check (costo_unit >= 0)
);

create index venta_items_venta_idx on public.venta_items (venta_id);
create index venta_items_producto_idx on public.venta_items (producto_id);

-- ---------------------------------------------------------------------
-- Encargos a crédito
-- ---------------------------------------------------------------------
create table public.encargos (
    id bigint generated always as identity primary key,
    cliente_nombre text not null check (length(btrim(cliente_nombre)) between 1 and 120),
    cliente_celular text,
    figura text not null check (length(btrim(figura)) between 1 and 200),
    franquicia text,
    detalle text,
    foto_url text,
    precio_pactado numeric(12, 2) not null check (precio_pactado >= 0),
    costo_real numeric(12, 2) check (costo_real >= 0),
    cuotas smallint check (cuotas between 1 and 24),
    estado text not null default 'cotizado' check (estado in ('cotizado', 'comprado', 'en_transito', 'llego', 'entregado', 'cancelado')),
    fecha_estimada date,
    entregado_el date,
    cancelado_el date,
    notas text,
    es_ejemplo boolean not null default false,
    creado timestamptz not null default now(),
    actualizado timestamptz not null default now()
);

create index encargos_estado_idx on public.encargos (estado);

create trigger encargos_actualizado before update on public.encargos
    for each row execute function private.tocar_actualizado();

create table public.abonos (
    id bigint generated always as identity primary key,
    encargo_id bigint not null references public.encargos(id) on delete cascade,
    fecha date not null default ((now() at time zone 'America/Lima')::date),
    monto numeric(12, 2) not null check (monto > 0),
    metodo_pago text not null default 'efectivo' check (metodo_pago in ('efectivo', 'yape', 'plin', 'transferencia', 'tarjeta', 'otro')),
    tipo text not null default 'abono' check (tipo in ('adelanto', 'abono')),
    nota text,
    anulado boolean not null default false,
    creado_por uuid default auth.uid() references auth.users(id) on delete set null,
    creado timestamptz not null default now()
);

create index abonos_encargo_idx on public.abonos (encargo_id);
create index abonos_creado_por_idx on public.abonos (creado_por);

-- ---------------------------------------------------------------------
-- Caja (libro de movimientos)
-- ---------------------------------------------------------------------
create table public.movimientos_caja (
    id bigint generated always as identity primary key,
    fecha date not null default ((now() at time zone 'America/Lima')::date),
    tipo text not null check (tipo in ('ingreso', 'egreso')),
    concepto text not null check (concepto in ('venta', 'adelanto', 'abono', 'compra', 'envio', 'gasto', 'aporte', 'retiro', 'otro')),
    descripcion text,
    monto numeric(12, 2) not null check (monto > 0),
    metodo_pago text check (metodo_pago in ('efectivo', 'yape', 'plin', 'transferencia', 'tarjeta', 'otro')),
    venta_id bigint references public.ventas(id) on delete cascade,
    abono_id bigint references public.abonos(id) on delete cascade,
    compra_id bigint references public.compras(id) on delete cascade,
    anulado boolean not null default false,
    creado_por uuid default auth.uid() references auth.users(id) on delete set null,
    es_ejemplo boolean not null default false,
    creado timestamptz not null default now()
);

create index movimientos_fecha_idx on public.movimientos_caja (fecha desc);
create index movimientos_venta_idx on public.movimientos_caja (venta_id);
create index movimientos_abono_idx on public.movimientos_caja (abono_id);
create index movimientos_compra_idx on public.movimientos_caja (compra_id);
create index movimientos_creado_por_idx on public.movimientos_caja (creado_por);

-- ---------------------------------------------------------------------
-- Vistas de lectura (respetan RLS de las tablas base)
-- ---------------------------------------------------------------------
create view public.v_encargos
with (security_invoker = true)
as
select
    e.*,
    coalesce(p.pagado, 0)::numeric(12, 2) as pagado,
    greatest(e.precio_pactado - coalesce(p.pagado, 0), 0)::numeric(12, 2) as saldo,
    (e.fecha_estimada is not null
        and e.fecha_estimada < (now() at time zone 'America/Lima')::date
        and e.estado in ('cotizado', 'comprado', 'en_transito')) as atrasado
from public.encargos e
left join lateral (
    select sum(a.monto) as pagado
    from public.abonos a
    where a.encargo_id = e.id and not a.anulado
) p on true;

create view public.v_productos
with (security_invoker = true)
as
select
    p.*,
    c.nombre as categoria,
    pr.nombre as proveedor,
    (p.precio_venta - p.costo_unit)::numeric(12, 2) as ganancia_unit,
    case when p.precio_venta > 0
        then round((p.precio_venta - p.costo_unit) / p.precio_venta * 100, 1)
        else null end as margen_pct,
    case when p.stock = 0 then 'agotado'
         when p.stock <= p.stock_minimo then 'bajo'
         else 'ok' end as estado_stock
from public.productos p
left join public.categorias c on c.id = p.categoria_id
left join public.proveedores pr on pr.id = p.proveedor_id;

-- ---------------------------------------------------------------------
-- RLS: solo miembros. Las tablas que mueven stock/caja son de solo
-- lectura para el navegador; se escriben con las funciones de abajo.
-- ---------------------------------------------------------------------
alter table public.miembros enable row level security;
alter table public.categorias enable row level security;
alter table public.proveedores enable row level security;
alter table public.productos enable row level security;
alter table public.compras enable row level security;
alter table public.compra_items enable row level security;
alter table public.ventas enable row level security;
alter table public.venta_items enable row level security;
alter table public.encargos enable row level security;
alter table public.abonos enable row level security;
alter table public.movimientos_caja enable row level security;

revoke all on all tables in schema public from anon;
revoke all on public.miembros, public.categorias, public.proveedores, public.productos,
    public.compras, public.compra_items, public.ventas, public.venta_items,
    public.encargos, public.abonos, public.movimientos_caja,
    public.v_encargos, public.v_productos
    from authenticated;

grant select on public.miembros, public.categorias, public.proveedores, public.productos,
    public.compras, public.compra_items, public.ventas, public.venta_items,
    public.encargos, public.abonos, public.movimientos_caja,
    public.v_encargos, public.v_productos
    to authenticated;

-- Escritura directa permitida solo donde no hay dinero ni stock automático.
grant insert, update, delete on public.proveedores to authenticated;
grant insert, update, delete on public.productos to authenticated;
grant update (proveedor_id, tracking, fecha_estimada, notas, estado) on public.compras to authenticated;
grant update (cliente_nombre, cliente_celular, figura, franquicia, detalle, foto_url,
    precio_pactado, costo_real, cuotas, estado, fecha_estimada, notas) on public.encargos to authenticated;
grant insert, update, delete on public.categorias to authenticated;

create policy "Miembros leen miembros" on public.miembros for select to authenticated using ((select private.es_miembro()));
create policy "Miembros leen categorias" on public.categorias for select to authenticated using ((select private.es_miembro()));
create policy "Miembros editan categorias" on public.categorias for insert to authenticated with check ((select private.es_miembro()));
create policy "Miembros actualizan categorias" on public.categorias for update to authenticated using ((select private.es_miembro())) with check ((select private.es_miembro()));
create policy "Miembros borran categorias" on public.categorias for delete to authenticated using ((select private.es_miembro()));

create policy "Miembros leen proveedores" on public.proveedores for select to authenticated using ((select private.es_miembro()));
create policy "Miembros crean proveedores" on public.proveedores for insert to authenticated with check ((select private.es_miembro()));
create policy "Miembros actualizan proveedores" on public.proveedores for update to authenticated using ((select private.es_miembro())) with check ((select private.es_miembro()));
create policy "Miembros borran proveedores" on public.proveedores for delete to authenticated using ((select private.es_miembro()));

create policy "Miembros leen productos" on public.productos for select to authenticated using ((select private.es_miembro()));
create policy "Miembros crean productos" on public.productos for insert to authenticated with check ((select private.es_miembro()));
create policy "Miembros actualizan productos" on public.productos for update to authenticated using ((select private.es_miembro())) with check ((select private.es_miembro()));
create policy "Miembros borran productos" on public.productos for delete to authenticated using ((select private.es_miembro()));

create policy "Miembros leen compras" on public.compras for select to authenticated using ((select private.es_miembro()));
create policy "Miembros actualizan compras" on public.compras for update to authenticated using ((select private.es_miembro())) with check ((select private.es_miembro()));
create policy "Miembros leen items de compra" on public.compra_items for select to authenticated using ((select private.es_miembro()));

create policy "Miembros leen ventas" on public.ventas for select to authenticated using ((select private.es_miembro()));
create policy "Miembros leen items de venta" on public.venta_items for select to authenticated using ((select private.es_miembro()));

create policy "Miembros leen encargos" on public.encargos for select to authenticated using ((select private.es_miembro()));
create policy "Miembros actualizan encargos" on public.encargos for update to authenticated using ((select private.es_miembro())) with check ((select private.es_miembro()));
create policy "Miembros leen abonos" on public.abonos for select to authenticated using ((select private.es_miembro()));

create policy "Miembros leen caja" on public.movimientos_caja for select to authenticated using ((select private.es_miembro()));

-- ---------------------------------------------------------------------
-- Guardas: estados que solo cambian por función
-- ---------------------------------------------------------------------
create or replace function private.guardar_estado_compra()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
    -- Las funciones del panel corren como su dueño; el navegador corre como "authenticated".
    if current_user not in ('authenticated', 'anon') then
        return new;
    end if;
    if old.estado in ('recibido', 'cancelado') and new.estado is distinct from old.estado then
        raise exception 'Esta compra ya está cerrada y no puede cambiar de estado.' using hint = 'mostrar';
    end if;
    if new.estado in ('recibido', 'cancelado') and new.estado is distinct from old.estado then
        raise exception 'Usa los botones "Recibir" o "Cancelar compra".' using hint = 'mostrar';
    end if;
    return new;
end;
$$;

create trigger compras_guardar_estado before update on public.compras
    for each row execute function private.guardar_estado_compra();

create or replace function private.antes_de_actualizar_encargo()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
    v_pagado numeric;
begin
    if new.precio_pactado is distinct from old.precio_pactado then
        select coalesce(sum(monto), 0) into v_pagado
        from public.abonos where encargo_id = new.id and not anulado;
        if new.precio_pactado < v_pagado then
            raise exception 'El precio no puede ser menor a lo que el cliente ya pagó (%).', private.soles(v_pagado) using hint = 'mostrar';
        end if;
    end if;

    if new.estado is distinct from old.estado then
        if old.estado = 'cancelado' then
            raise exception 'Este encargo está cancelado. Crea uno nuevo si el cliente lo vuelve a pedir.' using hint = 'mostrar';
        end if;
        new.entregado_el := case when new.estado = 'entregado' then private.hoy() else null end;
        new.cancelado_el := case when new.estado = 'cancelado' then private.hoy() else null end;
    end if;
    return new;
end;
$$;

create trigger encargos_antes_actualizar before update on public.encargos
    for each row execute function private.antes_de_actualizar_encargo();

-- ---------------------------------------------------------------------
-- Avisos por Telegram (pg_net + Vault, como en Kantu Floral)
-- ---------------------------------------------------------------------
create table public.ajustes_avisos (
    id smallint primary key default 1 check (id = 1),
    telegram_activo boolean not null default true,
    avisar_venta boolean not null default true,
    avisar_abono boolean not null default true,
    avisar_stock_bajo boolean not null default true,
    avisar_encargo_llego boolean not null default true,
    avisar_atrasos boolean not null default true,
    actualizado timestamptz not null default now()
);

insert into public.ajustes_avisos (id) values (1) on conflict (id) do nothing;

alter table public.ajustes_avisos enable row level security;
revoke all on public.ajustes_avisos from public, anon, authenticated;
create policy "Sin acceso directo a ajustes de avisos" on public.ajustes_avisos
    as restrictive for all to anon, authenticated using (false) with check (false);

create or replace function private.tg_secreto(p_nombre text)
returns text
language sql
stable
security definer
set search_path = ''
as $$
    select ds.decrypted_secret
    from vault.decrypted_secrets ds
    where ds.name = p_nombre
    order by ds.updated_at desc nulls last
    limit 1;
$$;

create or replace function private.tg_escape(p text)
returns text
language sql
immutable
set search_path = ''
as $$ select replace(replace(replace(coalesce(p, ''), '&', '&amp;'), '<', '&lt;'), '>', '&gt;'); $$;

-- Envía un mensaje si Telegram está configurado. Nunca rompe la operación.
create or replace function private.tg_enviar(p_texto text, p_aviso text default null, p_forzar boolean default false)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
    s public.ajustes_avisos%rowtype;
    v_token text;
    v_chat text;
    v_req bigint;
begin
    select * into s from public.ajustes_avisos where id = 1;
    if not p_forzar then
        if not found or not s.telegram_activo then return null; end if;
        if p_aviso is not null and not coalesce((to_jsonb(s) ->> p_aviso)::boolean, false) then
            return null;
        end if;
    end if;

    v_token := private.tg_secreto('emtri_telegram_bot_token');
    v_chat := private.tg_secreto('emtri_telegram_chat_id');
    if v_token is null or v_chat is null then
        return null;
    end if;

    select net.http_post(
        url := 'https://api.telegram.org/bot' || v_token || '/sendMessage',
        body := jsonb_build_object(
            'chat_id', v_chat,
            'text', left(p_texto, 3900),
            'parse_mode', 'HTML',
            'disable_web_page_preview', true
        ),
        headers := jsonb_build_object('Content-Type', 'application/json'),
        timeout_milliseconds := 5000
    ) into v_req;
    return v_req;
exception when others then
    return null;
end;
$$;

-- Aviso de stock bajo / agotado cuando el stock cruza el mínimo.
create or replace function private.aviso_stock()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
    if new.activo and new.stock < old.stock then
        if new.stock = 0 then
            perform private.tg_enviar('⛔ <b>Agotado:</b> ' || private.tg_escape(new.nombre), 'avisar_stock_bajo');
        elsif new.stock <= new.stock_minimo and old.stock > new.stock_minimo then
            perform private.tg_enviar('⚠️ <b>Stock bajo:</b> ' || private.tg_escape(new.nombre) || E'\nQuedan ' || new.stock || ' unidades.', 'avisar_stock_bajo');
        end if;
    end if;
    return new;
exception when others then
    return new;
end;
$$;

create trigger productos_aviso_stock after update of stock on public.productos
    for each row execute function private.aviso_stock();

-- Aviso cuando un encargo llega.
create or replace function private.aviso_encargo()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
    v_saldo numeric;
begin
    if new.estado = 'llego' and old.estado is distinct from 'llego' then
        select greatest(new.precio_pactado - coalesce(sum(monto), 0), 0) into v_saldo
        from public.abonos where encargo_id = new.id and not anulado;
        perform private.tg_enviar(
            '📦 <b>Llegó un encargo</b>' || E'\n' ||
            private.tg_escape(new.figura) || E'\n' ||
            'Cliente: ' || private.tg_escape(new.cliente_nombre) || E'\n' ||
            case when v_saldo > 0 then 'Falta cobrar: ' || private.soles(v_saldo) else 'Ya está pagado completo ✅' end,
            'avisar_encargo_llego'
        );
    end if;
    return new;
exception when others then
    return new;
end;
$$;

create trigger encargos_aviso after update of estado on public.encargos
    for each row execute function private.aviso_encargo();

-- Resumen diario de atrasos (lo ejecuta pg_cron si está disponible).
create or replace function private.revisar_atrasos()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
    v_texto text := '';
    r record;
begin
    for r in
        select figura, cliente_nombre, fecha_estimada
        from public.encargos
        where estado in ('cotizado', 'comprado', 'en_transito')
          and fecha_estimada is not null and fecha_estimada < private.hoy()
        order by fecha_estimada
        limit 15
    loop
        v_texto := v_texto || E'\n• ' || private.tg_escape(r.figura) || ' (' || private.tg_escape(r.cliente_nombre) || ') — esperado ' || to_char(r.fecha_estimada, 'DD/MM/YYYY');
    end loop;
    if v_texto <> '' then
        v_texto := '⏰ <b>Encargos atrasados</b>' || v_texto;
    end if;

    for r in
        select c.fecha_estimada, coalesce(p.nombre, 'Proveedor') as proveedor, c.tracking
        from public.compras c
        left join public.proveedores p on p.id = c.proveedor_id
        where c.estado in ('pedido', 'en_transito')
          and c.fecha_estimada is not null and c.fecha_estimada < private.hoy()
        order by c.fecha_estimada
        limit 15
    loop
        if position('Compras atrasadas' in v_texto) = 0 then
            v_texto := v_texto || case when v_texto <> '' then E'\n\n' else '' end || '🚚 <b>Compras atrasadas</b>';
        end if;
        v_texto := v_texto || E'\n• ' || private.tg_escape(r.proveedor) || coalesce(' · ' || private.tg_escape(r.tracking), '') || ' — esperado ' || to_char(r.fecha_estimada, 'DD/MM/YYYY');
    end loop;

    if v_texto <> '' then
        perform private.tg_enviar(v_texto, 'avisar_atrasos');
    end if;
end;
$$;

-- ---------------------------------------------------------------------
-- Funciones de negocio (RPC)
-- ---------------------------------------------------------------------

-- Registrar una venta: descuenta stock y suma a caja.
create or replace function public.registrar_venta(p jsonb)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
    v_id bigint;
    v_item jsonb;
    v_prod public.productos%rowtype;
    v_cant integer;
    v_precio numeric;
    v_sub numeric := 0;
    v_costo numeric := 0;
    v_desc numeric := coalesce(nullif(p ->> 'descuento', '')::numeric, 0);
    v_total numeric;
    v_unid integer := 0;
    v_lineas integer := 0;
    v_primero text;
    v_detalle text := '';
    v_fecha date := coalesce(nullif(p ->> 'fecha', '')::date, private.hoy());
    v_metodo text := coalesce(nullif(p ->> 'metodo_pago', ''), 'efectivo');
    v_cliente text := nullif(btrim(coalesce(p ->> 'cliente_nombre', '')), '');
begin
    perform private.exigir_miembro();

    if jsonb_typeof(p -> 'items') is distinct from 'array' or jsonb_array_length(p -> 'items') = 0 then
        raise exception 'Agrega al menos un producto.' using hint = 'mostrar';
    end if;

    insert into public.ventas (fecha, cliente_nombre, cliente_celular, canal, metodo_pago, notas)
    values (
        v_fecha,
        v_cliente,
        nullif(btrim(coalesce(p ->> 'cliente_celular', '')), ''),
        coalesce(nullif(p ->> 'canal', ''), 'tienda'),
        v_metodo,
        nullif(btrim(coalesce(p ->> 'notas', '')), '')
    )
    returning id into v_id;

    for v_item in select * from jsonb_array_elements(p -> 'items') loop
        v_cant := nullif(v_item ->> 'cantidad', '')::integer;
        if v_cant is null or v_cant <= 0 then
            raise exception 'La cantidad debe ser mayor a cero.' using hint = 'mostrar';
        end if;

        update public.productos
        set stock = stock - v_cant
        where id = (v_item ->> 'producto_id')::bigint and stock >= v_cant
        returning * into v_prod;

        if not found then
            select * into v_prod from public.productos where id = (v_item ->> 'producto_id')::bigint;
            if not found then
                raise exception 'Uno de los productos ya no existe.' using hint = 'mostrar';
            end if;
            raise exception 'No hay stock suficiente de "%": quedan %.', v_prod.nombre, v_prod.stock using hint = 'mostrar';
        end if;

        v_precio := coalesce(nullif(v_item ->> 'precio_unit', '')::numeric, v_prod.precio_venta);
        if v_precio < 0 then
            raise exception 'El precio no puede ser negativo.' using hint = 'mostrar';
        end if;

        insert into public.venta_items (venta_id, producto_id, cantidad, precio_unit, costo_unit)
        values (v_id, v_prod.id, v_cant, v_precio, v_prod.costo_unit);

        v_sub := v_sub + v_cant * v_precio;
        v_costo := v_costo + v_cant * v_prod.costo_unit;
        v_unid := v_unid + v_cant;
        v_lineas := v_lineas + 1;
        v_primero := coalesce(v_primero, v_prod.nombre);
        v_detalle := v_detalle || E'\n• ' || v_cant || ' × ' || private.tg_escape(v_prod.nombre) || ' (' || private.soles(v_precio) || ')';
    end loop;

    if v_desc < 0 or v_desc > v_sub then
        raise exception 'El descuento no puede ser mayor que el total.' using hint = 'mostrar';
    end if;
    v_total := v_sub - v_desc;

    update public.ventas
    set subtotal = v_sub, descuento = v_desc, total = v_total, costo_total = v_costo
    where id = v_id;

    if v_total > 0 then
        insert into public.movimientos_caja (fecha, tipo, concepto, descripcion, monto, metodo_pago, venta_id)
        values (
            v_fecha, 'ingreso', 'venta',
            'Venta: ' || v_primero || case when v_lineas > 1 then ' y ' || (v_lineas - 1) || ' más' else '' end,
            v_total, v_metodo, v_id
        );
    end if;

    perform private.tg_enviar(
        '🛒 <b>Nueva venta · ' || private.soles(v_total) || '</b>' || v_detalle ||
        case when v_desc > 0 then E'\nDescuento: ' || private.soles(v_desc) else '' end ||
        E'\nPago: ' || v_metodo ||
        coalesce(E'\nCliente: ' || private.tg_escape(v_cliente), ''),
        'avisar_venta'
    );

    return v_id;
end;
$$;

-- Anular una venta: devuelve stock y saca el ingreso de caja.
create or replace function public.anular_venta(p_venta_id bigint, p_motivo text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
    v_venta public.ventas%rowtype;
    r record;
begin
    perform private.exigir_miembro();

    select * into v_venta from public.ventas where id = p_venta_id for update;
    if not found then
        raise exception 'No encontramos esa venta.' using hint = 'mostrar';
    end if;
    if v_venta.estado = 'anulada' then
        raise exception 'Esta venta ya estaba anulada.' using hint = 'mostrar';
    end if;

    for r in select producto_id, cantidad from public.venta_items where venta_id = p_venta_id loop
        update public.productos set stock = stock + r.cantidad where id = r.producto_id;
    end loop;

    update public.ventas
    set estado = 'anulada', anulada_el = now(), motivo_anulacion = nullif(btrim(coalesce(p_motivo, '')), '')
    where id = p_venta_id;

    update public.movimientos_caja set anulado = true where venta_id = p_venta_id;
end;
$$;

-- Crear un encargo (con adelanto opcional).
create or replace function public.crear_encargo(p jsonb)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
    v_id bigint;
    v_precio numeric := coalesce(nullif(p ->> 'precio_pactado', '')::numeric, 0);
    v_adelanto numeric := coalesce(nullif(p ->> 'adelanto', '')::numeric, 0);
begin
    perform private.exigir_miembro();

    if v_precio < 0 then
        raise exception 'El precio no puede ser negativo.' using hint = 'mostrar';
    end if;
    if v_adelanto < 0 or v_adelanto > v_precio then
        raise exception 'El adelanto no puede ser mayor que el precio pactado.' using hint = 'mostrar';
    end if;

    insert into public.encargos (
        cliente_nombre, cliente_celular, figura, franquicia, detalle, foto_url,
        precio_pactado, costo_real, cuotas, estado, fecha_estimada, notas
    ) values (
        btrim(coalesce(p ->> 'cliente_nombre', '')),
        nullif(btrim(coalesce(p ->> 'cliente_celular', '')), ''),
        btrim(coalesce(p ->> 'figura', '')),
        nullif(btrim(coalesce(p ->> 'franquicia', '')), ''),
        nullif(btrim(coalesce(p ->> 'detalle', '')), ''),
        nullif(btrim(coalesce(p ->> 'foto_url', '')), ''),
        v_precio,
        nullif(p ->> 'costo_real', '')::numeric,
        nullif(p ->> 'cuotas', '')::smallint,
        coalesce(nullif(p ->> 'estado', ''), 'cotizado'),
        nullif(p ->> 'fecha_estimada', '')::date,
        nullif(btrim(coalesce(p ->> 'notas', '')), '')
    ) returning id into v_id;

    if v_adelanto > 0 then
        perform public.registrar_abono(v_id, v_adelanto, coalesce(nullif(p ->> 'metodo_pago', ''), 'efectivo'), 'Adelanto', null, 'adelanto');
    end if;

    return v_id;
end;
$$;

-- Registrar un abono (o adelanto) de un encargo.
create or replace function public.registrar_abono(
    p_encargo_id bigint,
    p_monto numeric,
    p_metodo text default 'efectivo',
    p_nota text default null,
    p_fecha date default null,
    p_tipo text default 'abono'
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
    v_enc public.encargos%rowtype;
    v_pagado numeric;
    v_saldo numeric;
    v_abono_id bigint;
    v_fecha date := coalesce(p_fecha, private.hoy());
    v_tipo text := case when p_tipo = 'adelanto' then 'adelanto' else 'abono' end;
begin
    perform private.exigir_miembro();

    select * into v_enc from public.encargos where id = p_encargo_id for update;
    if not found then
        raise exception 'No encontramos ese encargo.' using hint = 'mostrar';
    end if;
    if v_enc.estado = 'cancelado' then
        raise exception 'Este encargo está cancelado.' using hint = 'mostrar';
    end if;
    if p_monto is null or p_monto <= 0 then
        raise exception 'Escribe un monto mayor a cero.' using hint = 'mostrar';
    end if;

    select coalesce(sum(monto), 0) into v_pagado from public.abonos where encargo_id = p_encargo_id and not anulado;
    v_saldo := v_enc.precio_pactado - v_pagado;
    if p_monto > v_saldo then
        raise exception 'El monto es mayor que el saldo pendiente (%).', private.soles(v_saldo) using hint = 'mostrar';
    end if;

    insert into public.abonos (encargo_id, fecha, monto, metodo_pago, tipo, nota)
    values (p_encargo_id, v_fecha, p_monto, coalesce(nullif(p_metodo, ''), 'efectivo'), v_tipo, nullif(btrim(coalesce(p_nota, '')), ''))
    returning id into v_abono_id;

    insert into public.movimientos_caja (fecha, tipo, concepto, descripcion, monto, metodo_pago, abono_id, es_ejemplo)
    values (
        v_fecha, 'ingreso', v_tipo,
        initcap(v_tipo) || ': ' || v_enc.figura || ' (' || v_enc.cliente_nombre || ')',
        p_monto, coalesce(nullif(p_metodo, ''), 'efectivo'), v_abono_id, v_enc.es_ejemplo
    );

    v_saldo := v_saldo - p_monto;

    perform private.tg_enviar(
        '💰 <b>' || initcap(v_tipo) || ' recibido · ' || private.soles(p_monto) || '</b>' || E'\n' ||
        private.tg_escape(v_enc.figura) || E'\n' ||
        'Cliente: ' || private.tg_escape(v_enc.cliente_nombre) || E'\n' ||
        case when v_saldo > 0 then 'Saldo pendiente: ' || private.soles(v_saldo) else '¡Pagado completo! ✅' end,
        'avisar_abono'
    );

    return jsonb_build_object('abono_id', v_abono_id, 'saldo', v_saldo);
end;
$$;

-- Anular un abono registrado por error.
create or replace function public.anular_abono(p_abono_id bigint)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
    perform private.exigir_miembro();
    update public.abonos set anulado = true where id = p_abono_id and not anulado;
    if not found then
        raise exception 'Ese pago ya estaba anulado o no existe.' using hint = 'mostrar';
    end if;
    update public.movimientos_caja set anulado = true where abono_id = p_abono_id;
end;
$$;

-- Registrar una compra a proveedor (sale de caja como egreso).
create or replace function public.registrar_compra(p jsonb)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
    v_id bigint;
    v_item jsonb;
    v_tc numeric := coalesce(nullif(p ->> 'tipo_cambio', '')::numeric, 1);
    v_moneda text := coalesce(nullif(p ->> 'moneda', ''), 'PEN');
    v_envio numeric := coalesce(nullif(p ->> 'envio_total', '')::numeric, 0);
    v_total numeric := 0;
    v_cant integer;
    v_costo numeric;
    v_fecha date := coalesce(nullif(p ->> 'fecha', '')::date, private.hoy());
    v_prov text;
    v_pagar boolean := coalesce((p ->> 'registrar_pago')::boolean, true);
begin
    perform private.exigir_miembro();

    if jsonb_typeof(p -> 'items') is distinct from 'array' or jsonb_array_length(p -> 'items') = 0 then
        raise exception 'Agrega al menos un producto a la compra.' using hint = 'mostrar';
    end if;
    if v_moneda = 'PEN' then v_tc := 1; end if;
    if v_tc <= 0 then
        raise exception 'El tipo de cambio debe ser mayor a cero.' using hint = 'mostrar';
    end if;

    insert into public.compras (proveedor_id, fecha, estado, tracking, fecha_estimada, moneda, tipo_cambio, envio_total, notas)
    values (
        nullif(p ->> 'proveedor_id', '')::bigint,
        v_fecha,
        case when p ->> 'estado' = 'en_transito' then 'en_transito' else 'pedido' end,
        nullif(btrim(coalesce(p ->> 'tracking', '')), ''),
        nullif(p ->> 'fecha_estimada', '')::date,
        v_moneda, v_tc, v_envio,
        nullif(btrim(coalesce(p ->> 'notas', '')), '')
    ) returning id into v_id;

    for v_item in select * from jsonb_array_elements(p -> 'items') loop
        v_cant := nullif(v_item ->> 'cantidad', '')::integer;
        v_costo := coalesce(nullif(v_item ->> 'costo_unit', '')::numeric, 0);
        if v_cant is null or v_cant <= 0 then
            raise exception 'La cantidad debe ser mayor a cero.' using hint = 'mostrar';
        end if;
        if v_costo < 0 then
            raise exception 'El costo no puede ser negativo.' using hint = 'mostrar';
        end if;
        insert into public.compra_items (compra_id, producto_id, cantidad, costo_unit)
        values (v_id, (v_item ->> 'producto_id')::bigint, v_cant, v_costo);
        v_total := v_total + v_cant * v_costo * v_tc;
    end loop;

    v_total := round(v_total + v_envio, 2);
    update public.compras set total_pen = v_total where id = v_id;

    if v_pagar and v_total > 0 then
        select nombre into v_prov from public.proveedores where id = nullif(p ->> 'proveedor_id', '')::bigint;
        insert into public.movimientos_caja (fecha, tipo, concepto, descripcion, monto, metodo_pago, compra_id)
        values (v_fecha, 'egreso', 'compra', 'Compra a ' || coalesce(v_prov, 'proveedor'), v_total,
                nullif(p ->> 'metodo_pago', ''), v_id);
    end if;

    return v_id;
end;
$$;

-- Recibir una compra: suma stock y actualiza el costo de cada producto.
create or replace function public.recibir_compra(p_compra_id bigint)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
    v_compra public.compras%rowtype;
    v_unidades integer;
    v_envio_unit numeric;
    r record;
begin
    perform private.exigir_miembro();

    select * into v_compra from public.compras where id = p_compra_id for update;
    if not found then
        raise exception 'No encontramos esa compra.' using hint = 'mostrar';
    end if;
    if v_compra.estado in ('recibido', 'cancelado') then
        raise exception 'Esta compra ya está cerrada.' using hint = 'mostrar';
    end if;

    select coalesce(sum(cantidad), 0) into v_unidades from public.compra_items where compra_id = p_compra_id;
    v_envio_unit := case when v_unidades > 0 then round(v_compra.envio_total / v_unidades, 2) else 0 end;

    for r in select producto_id, sum(cantidad) as cantidad,
                    round(sum(cantidad * costo_unit) / sum(cantidad), 2) as costo_unit
             from public.compra_items where compra_id = p_compra_id group by producto_id loop
        update public.productos
        set stock = stock + r.cantidad,
            moneda_costo = v_compra.moneda,
            costo_origen = r.costo_unit,
            tipo_cambio = v_compra.tipo_cambio,
            envio_unit = v_envio_unit
        where id = r.producto_id;
    end loop;

    update public.compras set estado = 'recibido', recibido_el = private.hoy() where id = p_compra_id;
end;
$$;

-- Cancelar una compra que no llegó: devuelve el egreso de caja.
create or replace function public.cancelar_compra(p_compra_id bigint)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
    v_estado text;
begin
    perform private.exigir_miembro();
    select estado into v_estado from public.compras where id = p_compra_id for update;
    if not found then
        raise exception 'No encontramos esa compra.' using hint = 'mostrar';
    end if;
    if v_estado in ('recibido', 'cancelado') then
        raise exception 'Esta compra ya está cerrada.' using hint = 'mostrar';
    end if;
    update public.compras set estado = 'cancelado' where id = p_compra_id;
    update public.movimientos_caja set anulado = true where compra_id = p_compra_id;
end;
$$;

-- Movimiento manual de caja (gastos, envíos, aportes, retiros).
create or replace function public.registrar_movimiento(p jsonb)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
    v_id bigint;
    v_tipo text := p ->> 'tipo';
    v_concepto text := coalesce(nullif(p ->> 'concepto', ''), 'otro');
    v_monto numeric := nullif(p ->> 'monto', '')::numeric;
begin
    perform private.exigir_miembro();
    if v_tipo is null or v_tipo not in ('ingreso', 'egreso') then
        raise exception 'Elige si es ingreso o egreso.' using hint = 'mostrar';
    end if;
    if (v_tipo = 'ingreso' and v_concepto not in ('aporte', 'otro'))
       or (v_tipo = 'egreso' and v_concepto not in ('gasto', 'envio', 'retiro', 'otro')) then
        raise exception 'Ese concepto no aplica para este tipo de movimiento.' using hint = 'mostrar';
    end if;
    if v_monto is null or v_monto <= 0 then
        raise exception 'Escribe un monto mayor a cero.' using hint = 'mostrar';
    end if;

    insert into public.movimientos_caja (fecha, tipo, concepto, descripcion, monto, metodo_pago)
    values (
        coalesce(nullif(p ->> 'fecha', '')::date, private.hoy()),
        v_tipo, v_concepto,
        nullif(btrim(coalesce(p ->> 'descripcion', '')), ''),
        v_monto,
        nullif(p ->> 'metodo_pago', '')
    ) returning id into v_id;
    return v_id;
end;
$$;

create or replace function public.anular_movimiento(p_id bigint)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
    perform private.exigir_miembro();
    update public.movimientos_caja
    set anulado = true
    where id = p_id and not anulado and venta_id is null and abono_id is null and compra_id is null;
    if not found then
        raise exception 'Este movimiento se anula desde su venta, encargo o compra.' using hint = 'mostrar';
    end if;
end;
$$;

-- ---------------------------------------------------------------------
-- Dashboard
-- ---------------------------------------------------------------------
create or replace function public.resumen_panel()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
    v_hoy date := private.hoy();
    v_ini date := date_trunc('month', private.hoy())::date;
    v_fin date := (date_trunc('month', private.hoy()) + interval '1 month')::date;
    v_ant date := (date_trunc('month', private.hoy()) - interval '1 month')::date;
    v_dias integer;
    v_trans integer;
    v_res jsonb;
begin
    perform private.exigir_miembro();
    v_dias := v_fin - v_ini;
    v_trans := v_hoy - v_ini + 1;

    with ingresos as (
        select fecha, total, costo_total from public.ventas
        where estado = 'valida' and fecha >= v_ant and fecha < v_fin
        union all
        select entregado_el, precio_pactado, coalesce(costo_real, 0) from public.encargos
        where estado = 'entregado' and entregado_el >= v_ant and entregado_el < v_fin
    ),
    mes as (
        select coalesce(sum(total), 0) as total, coalesce(sum(total - costo_total), 0) as ganancia, count(*) as n
        from ingresos where fecha >= v_ini
    ),
    ant as (
        select coalesce(sum(total), 0) as total, coalesce(sum(total - costo_total), 0) as ganancia, count(*) as n
        from ingresos where fecha < v_ini and fecha < v_ant + v_trans
    ),
    ant_completo as (
        select coalesce(sum(total), 0) as total from ingresos where fecha < v_ini
    ),
    serie as (
        select d::date as dia, coalesce(sum(i.total), 0) as total
        from generate_series(v_ini, v_hoy, interval '1 day') d
        left join ingresos i on i.fecha = d::date
        group by d order by d
    ),
    top as (
        select p.nombre, p.foto_url, sum(vi.cantidad) as unidades, sum(vi.cantidad * vi.precio_unit) as ingresos
        from public.venta_items vi
        join public.ventas v on v.id = vi.venta_id
        join public.productos p on p.id = vi.producto_id
        where v.estado = 'valida' and v.fecha >= v_ini and v.fecha < v_fin
        group by p.id, p.nombre, p.foto_url
        order by unidades desc, ingresos desc
        limit 5
    ),
    stock as (
        select
            coalesce(sum(stock * costo_unit) filter (where activo), 0) as valor_costo,
            coalesce(sum(stock * precio_venta) filter (where activo), 0) as valor_venta,
            coalesce(sum(stock) filter (where activo), 0) as unidades,
            count(*) filter (where activo and stock = 0) as agotados,
            count(*) filter (where activo and stock > 0 and stock <= stock_minimo) as bajos
        from public.productos
    ),
    cobrar as (
        select
            coalesce(sum(saldo), 0) as total,
            count(*) filter (where saldo > 0) as encargos,
            count(*) filter (where atrasado) as atrasados,
            count(*) filter (where estado = 'llego') as por_entregar
        from public.v_encargos
        where estado <> 'cancelado'
    ),
    flujo as (
        select
            case when fecha_estimada is null then null
                 when fecha_estimada < v_ini then v_ini
                 else date_trunc('month', fecha_estimada)::date end as mes,
            sum(saldo) as monto
        from public.v_encargos
        where estado <> 'cancelado' and saldo > 0
        group by 1
    ),
    caja as (
        select
            coalesce(sum(case when tipo = 'ingreso' then monto else -monto end), 0) as saldo,
            coalesce(sum(monto) filter (where tipo = 'ingreso' and fecha >= v_ini and fecha < v_fin), 0) as ingresos_mes,
            coalesce(sum(monto) filter (where tipo = 'egreso' and fecha >= v_ini and fecha < v_fin), 0) as egresos_mes
        from public.movimientos_caja
        where not anulado
    ),
    compras_atr as (
        select count(*) as n from public.compras
        where estado in ('pedido', 'en_transito') and fecha_estimada is not null and fecha_estimada < v_hoy
    )
    select jsonb_build_object(
        'hoy', v_hoy,
        'dias_mes', v_dias,
        'dias_transcurridos', v_trans,
        'mes', (select to_jsonb(mes) from mes),
        'mes_anterior', (select to_jsonb(ant) from ant),
        'mes_anterior_completo', (select total from ant_completo),
        'proyeccion', round((select total from mes) / greatest(v_trans, 1) * v_dias, 2),
        'serie', coalesce((select jsonb_agg(jsonb_build_object('dia', dia, 'total', total) order by dia) from serie), '[]'::jsonb),
        'top', coalesce((select jsonb_agg(to_jsonb(top) order by unidades desc, ingresos desc) from top), '[]'::jsonb),
        'stock', (select to_jsonb(stock) from stock),
        'por_cobrar', (select to_jsonb(cobrar) from cobrar),
        'flujo', coalesce((select jsonb_agg(jsonb_build_object('mes', mes, 'monto', monto) order by mes nulls last) from flujo), '[]'::jsonb),
        'caja', (select to_jsonb(caja) from caja),
        'compras_atrasadas', (select n from compras_atr)
    ) into v_res;

    return v_res;
end;
$$;

-- ---------------------------------------------------------------------
-- Usuarios del panel (solo admin)
-- ---------------------------------------------------------------------
create or replace function public.listar_miembros()
returns table (user_id uuid, nombre text, email text, es_admin boolean, activo boolean, ultimo_ingreso timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
    perform private.exigir_admin();
    return query
    select m.user_id, m.nombre, u.email::text, m.es_admin, m.activo, u.last_sign_in_at
    from public.miembros m
    join auth.users u on u.id = m.user_id
    order by m.creado;
end;
$$;

create or replace function public.agregar_miembro(p_email text, p_nombre text, p_es_admin boolean default false)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
    v_user uuid;
begin
    perform private.exigir_admin();
    select id into v_user from auth.users where lower(email) = lower(btrim(p_email));
    if v_user is null then
        raise exception 'Ese correo todavía no tiene usuario. Primero créalo en Supabase → Authentication → Users.' using hint = 'mostrar';
    end if;
    insert into public.miembros (user_id, nombre, es_admin, activo)
    values (v_user, btrim(p_nombre), coalesce(p_es_admin, false), true)
    on conflict (user_id) do update set nombre = excluded.nombre, es_admin = excluded.es_admin, activo = true;
end;
$$;

create or replace function public.quitar_miembro(p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
    perform private.exigir_admin();
    if p_user_id = (select auth.uid()) then
        raise exception 'No puedes quitarte el acceso a ti mismo.' using hint = 'mostrar';
    end if;
    update public.miembros set activo = false where user_id = p_user_id;
end;
$$;

-- ---------------------------------------------------------------------
-- Telegram (solo admin; el token nunca vuelve al navegador)
-- ---------------------------------------------------------------------
create or replace function public.telegram_estado()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
    s public.ajustes_avisos%rowtype;
begin
    perform private.exigir_admin();
    select * into s from public.ajustes_avisos where id = 1;
    return jsonb_build_object(
        'token_listo', private.tg_secreto('emtri_telegram_bot_token') is not null,
        'chat_listo', private.tg_secreto('emtri_telegram_chat_id') is not null,
        'ajustes', to_jsonb(s) - 'id'
    );
end;
$$;

create or replace function public.telegram_guardar(p_token text default null, p_chat_id text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
    v_token text := nullif(btrim(coalesce(p_token, '')), '');
    v_chat text := nullif(btrim(coalesce(p_chat_id, '')), '');
    v_id uuid;
begin
    perform private.exigir_admin();
    if v_token is not null then
        if v_token !~ '^[0-9]{5,15}:[A-Za-z0-9_-]{30,60}$' then
            raise exception 'Ese token no parece válido. Cópialo completo desde BotFather.' using hint = 'mostrar';
        end if;
        select id into v_id from vault.secrets where name = 'emtri_telegram_bot_token';
        if v_id is null then
            perform vault.create_secret(v_token, 'emtri_telegram_bot_token', 'EmTri · token del bot de Telegram');
        else
            perform vault.update_secret(v_id, v_token);
        end if;
    end if;
    if v_chat is not null then
        if v_chat !~ '^-?[0-9]{3,20}$' then
            raise exception 'El código del chat debe ser solo números.' using hint = 'mostrar';
        end if;
        v_id := null;
        select id into v_id from vault.secrets where name = 'emtri_telegram_chat_id';
        if v_id is null then
            perform vault.create_secret(v_chat, 'emtri_telegram_chat_id', 'EmTri · chat de avisos');
        else
            perform vault.update_secret(v_id, v_chat);
        end if;
    end if;
    return public.telegram_estado();
end;
$$;

create or replace function public.telegram_ajustes(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
    perform private.exigir_admin();
    update public.ajustes_avisos set
        telegram_activo = coalesce((p ->> 'telegram_activo')::boolean, telegram_activo),
        avisar_venta = coalesce((p ->> 'avisar_venta')::boolean, avisar_venta),
        avisar_abono = coalesce((p ->> 'avisar_abono')::boolean, avisar_abono),
        avisar_stock_bajo = coalesce((p ->> 'avisar_stock_bajo')::boolean, avisar_stock_bajo),
        avisar_encargo_llego = coalesce((p ->> 'avisar_encargo_llego')::boolean, avisar_encargo_llego),
        avisar_atrasos = coalesce((p ->> 'avisar_atrasos')::boolean, avisar_atrasos),
        actualizado = now()
    where id = 1;
    return public.telegram_estado();
end;
$$;

create or replace function public.telegram_probar()
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
begin
    perform private.exigir_admin();
    return private.tg_enviar('🟠 <b>EmTri Store</b>' || E'\n' || '¡Listo! Aquí llegarán los avisos de ventas, pagos, stock y encargos.', null, true);
end;
$$;

-- Pide a Telegram los últimos mensajes del bot (para encontrar el chat).
create or replace function public.telegram_buscar_chats()
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
    v_token text;
begin
    perform private.exigir_admin();
    v_token := private.tg_secreto('emtri_telegram_bot_token');
    if v_token is null then
        raise exception 'Primero guarda el token del bot.' using hint = 'mostrar';
    end if;
    return net.http_get(
        url := 'https://api.telegram.org/bot' || v_token || '/getUpdates?limit=20',
        timeout_milliseconds := 5000
    );
end;
$$;

create or replace function public.telegram_leer_respuesta(p_request_id bigint)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
    r record;
    v_body jsonb;
    v_chats jsonb;
begin
    perform private.exigir_admin();
    select status_code, content, error_msg into r from net._http_response where id = p_request_id;
    if not found then
        return jsonb_build_object('listo', false);
    end if;
    begin
        v_body := r.content::jsonb;
    exception when others then
        v_body := null;
    end;
    select coalesce(jsonb_agg(distinct jsonb_build_object(
        'id', u -> 'message' -> 'chat' ->> 'id',
        'nombre', coalesce(u -> 'message' -> 'chat' ->> 'title',
            btrim(coalesce(u -> 'message' -> 'chat' ->> 'first_name', '') || ' ' || coalesce(u -> 'message' -> 'chat' ->> 'last_name', ''))),
        'tipo', u -> 'message' -> 'chat' ->> 'type'
    )), '[]'::jsonb)
    into v_chats
    from jsonb_array_elements(case when jsonb_typeof(v_body -> 'result') = 'array' then v_body -> 'result' else '[]'::jsonb end) u
    where u -> 'message' -> 'chat' ->> 'id' is not null;

    return jsonb_build_object(
        'listo', true,
        'ok', coalesce((v_body ->> 'ok')::boolean, false),
        'detalle', coalesce(v_body ->> 'description', r.error_msg),
        'chats', v_chats
    );
end;
$$;

-- ---------------------------------------------------------------------
-- Datos de ejemplo: borrar todo lo marcado como ejemplo (solo admin)
-- ---------------------------------------------------------------------
create or replace function public.borrar_datos_ejemplo()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
    perform private.exigir_admin();
    delete from public.movimientos_caja where es_ejemplo
        or venta_id in (select id from public.ventas where es_ejemplo)
        or compra_id in (select id from public.compras where es_ejemplo)
        or abono_id in (select a.id from public.abonos a join public.encargos e on e.id = a.encargo_id where e.es_ejemplo);
    delete from public.ventas where es_ejemplo;
    delete from public.encargos where es_ejemplo;
    delete from public.compras where es_ejemplo;
    delete from public.productos where es_ejemplo
        and id not in (select producto_id from public.venta_items)
        and id not in (select producto_id from public.compra_items);
    delete from public.proveedores where es_ejemplo
        and id not in (select proveedor_id from public.productos where proveedor_id is not null)
        and id not in (select proveedor_id from public.compras where proveedor_id is not null);
end;
$$;

-- ---------------------------------------------------------------------
-- Permisos de funciones
-- ---------------------------------------------------------------------
revoke all on all functions in schema private from public, anon, authenticated;
grant execute on function private.es_miembro() to authenticated;
grant execute on function private.es_admin() to authenticated;

revoke all on function public.registrar_venta(jsonb) from public, anon;
revoke all on function public.anular_venta(bigint, text) from public, anon;
revoke all on function public.crear_encargo(jsonb) from public, anon;
revoke all on function public.registrar_abono(bigint, numeric, text, text, date, text) from public, anon;
revoke all on function public.anular_abono(bigint) from public, anon;
revoke all on function public.registrar_compra(jsonb) from public, anon;
revoke all on function public.recibir_compra(bigint) from public, anon;
revoke all on function public.cancelar_compra(bigint) from public, anon;
revoke all on function public.registrar_movimiento(jsonb) from public, anon;
revoke all on function public.anular_movimiento(bigint) from public, anon;
revoke all on function public.resumen_panel() from public, anon;
revoke all on function public.listar_miembros() from public, anon;
revoke all on function public.agregar_miembro(text, text, boolean) from public, anon;
revoke all on function public.quitar_miembro(uuid) from public, anon;
revoke all on function public.telegram_estado() from public, anon;
revoke all on function public.telegram_guardar(text, text) from public, anon;
revoke all on function public.telegram_ajustes(jsonb) from public, anon;
revoke all on function public.telegram_probar() from public, anon;
revoke all on function public.telegram_buscar_chats() from public, anon;
revoke all on function public.telegram_leer_respuesta(bigint) from public, anon;
revoke all on function public.borrar_datos_ejemplo() from public, anon;

grant execute on function public.registrar_venta(jsonb) to authenticated;
grant execute on function public.anular_venta(bigint, text) to authenticated;
grant execute on function public.crear_encargo(jsonb) to authenticated;
grant execute on function public.registrar_abono(bigint, numeric, text, text, date, text) to authenticated;
grant execute on function public.anular_abono(bigint) to authenticated;
grant execute on function public.registrar_compra(jsonb) to authenticated;
grant execute on function public.recibir_compra(bigint) to authenticated;
grant execute on function public.cancelar_compra(bigint) to authenticated;
grant execute on function public.registrar_movimiento(jsonb) to authenticated;
grant execute on function public.anular_movimiento(bigint) to authenticated;
grant execute on function public.resumen_panel() to authenticated;
grant execute on function public.listar_miembros() to authenticated;
grant execute on function public.agregar_miembro(text, text, boolean) to authenticated;
grant execute on function public.quitar_miembro(uuid) to authenticated;
grant execute on function public.telegram_estado() to authenticated;
grant execute on function public.telegram_guardar(text, text) to authenticated;
grant execute on function public.telegram_ajustes(jsonb) to authenticated;
grant execute on function public.telegram_probar() to authenticated;
grant execute on function public.telegram_buscar_chats() to authenticated;
grant execute on function public.telegram_leer_respuesta(bigint) to authenticated;
grant execute on function public.borrar_datos_ejemplo() to authenticated;

-- ---------------------------------------------------------------------
-- Fotos (bucket público de lectura; solo miembros suben o borran)
-- ---------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('fotos', 'fotos', true, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

create policy "Miembros suben fotos" on storage.objects for insert to authenticated
    with check (bucket_id = 'fotos' and (select private.es_miembro()));
create policy "Miembros actualizan fotos" on storage.objects for update to authenticated
    using (bucket_id = 'fotos' and (select private.es_miembro()))
    with check (bucket_id = 'fotos' and (select private.es_miembro()));
create policy "Miembros borran fotos" on storage.objects for delete to authenticated
    using (bucket_id = 'fotos' and (select private.es_miembro()));
