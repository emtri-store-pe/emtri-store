-- =====================================================================
-- Deshacer errores
--   * Encargos: volver al paso anterior (ya se podía) y reabrir un encargo cancelado.
--   * Compras: volver de "En camino" a "Pedido", deshacer una recepción
--     (resta el stock y devuelve el costo anterior) y reabrir una compra cancelada.
-- =====================================================================

alter table public.encargos add column estado_antes_cancelar text;
alter table public.compras add column estado_antes_cancelar text;
alter table public.compras add column costos_previos jsonb;

-- ---------------------------------------------------------------------
-- Encargos
-- ---------------------------------------------------------------------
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
        if old.estado = 'cancelado' and coalesce(current_setting('emtri.reabrir', true), '') <> '1' then
            raise exception 'Este encargo está cancelado. Usa “Reabrir encargo”.' using hint = 'mostrar';
        end if;
        if new.estado = 'cancelado' then
            new.estado_antes_cancelar := old.estado;
        elsif old.estado = 'cancelado' then
            new.estado_antes_cancelar := null;
        end if;
        -- Al deshacer, el panel envía la fecha de entrega original y se respeta.
        new.entregado_el := case when new.estado = 'entregado' then coalesce(new.entregado_el, old.entregado_el, private.hoy()) else null end;
        new.cancelado_el := case when new.estado = 'cancelado' then private.hoy() else null end;
    end if;
    return new;
end;
$$;

create or replace function public.reabrir_encargo(p_encargo_id bigint)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
    v_enc public.encargos%rowtype;
    v_estado text;
begin
    perform private.exigir_editor();
    select * into v_enc from public.encargos where id = p_encargo_id for update;
    if not found then
        raise exception 'No encontramos ese encargo.' using hint = 'mostrar';
    end if;
    if v_enc.estado <> 'cancelado' then
        raise exception 'Este encargo no está cancelado.' using hint = 'mostrar';
    end if;
    v_estado := coalesce(v_enc.estado_antes_cancelar, 'cotizado');
    perform set_config('emtri.reabrir', '1', true);
    update public.encargos set estado = v_estado where id = p_encargo_id;
    perform set_config('emtri.reabrir', '', true);
    return v_estado;
end;
$$;

-- ---------------------------------------------------------------------
-- Compras
-- ---------------------------------------------------------------------
-- Recibir guarda el costo que tenía cada producto antes, para poder deshacer.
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
    v_previos jsonb := '[]'::jsonb;
    v_prod public.productos%rowtype;
    r record;
begin
    perform private.exigir_editor();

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
        select * into v_prod from public.productos where id = r.producto_id for update;
        v_previos := v_previos || jsonb_build_object(
            'producto_id', r.producto_id,
            'antes', jsonb_build_object('moneda_costo', v_prod.moneda_costo, 'costo_origen', v_prod.costo_origen,
                                        'tipo_cambio', v_prod.tipo_cambio, 'envio_unit', v_prod.envio_unit),
            'puesto', jsonb_build_object('moneda_costo', v_compra.moneda, 'costo_origen', r.costo_unit,
                                         'tipo_cambio', v_compra.tipo_cambio, 'envio_unit', v_envio_unit));
        update public.productos
        set stock = stock + r.cantidad,
            moneda_costo = v_compra.moneda,
            costo_origen = r.costo_unit,
            tipo_cambio = v_compra.tipo_cambio,
            envio_unit = v_envio_unit
        where id = r.producto_id;
    end loop;

    update public.compras
    set estado = 'recibido', recibido_el = private.hoy(), costos_previos = v_previos
    where id = p_compra_id;
end;
$$;

-- Deshacer una recepción hecha por error: resta el stock y devuelve el costo
-- anterior (si nadie lo cambió después). La compra vuelve a "En camino".
create or replace function public.deshacer_recepcion(p_compra_id bigint)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
    v_compra public.compras%rowtype;
    v_prod public.productos%rowtype;
    v_prev jsonb;
    r record;
begin
    perform private.exigir_editor();
    select * into v_compra from public.compras where id = p_compra_id for update;
    if not found then
        raise exception 'No encontramos esa compra.' using hint = 'mostrar';
    end if;
    if v_compra.estado <> 'recibido' then
        raise exception 'Esta compra no está recibida.' using hint = 'mostrar';
    end if;

    for r in select producto_id, sum(cantidad) as cantidad
             from public.compra_items where compra_id = p_compra_id group by producto_id loop
        select * into v_prod from public.productos where id = r.producto_id for update;
        if v_prod.stock < r.cantidad then
            raise exception 'No se puede deshacer: de “%” ya vendiste parte (quedan % y esta compra sumó %). Si fue un error, corrige el stock a mano en el producto.',
                v_prod.nombre, v_prod.stock, r.cantidad using hint = 'mostrar';
        end if;

        select x into v_prev from jsonb_array_elements(coalesce(v_compra.costos_previos, '[]'::jsonb)) x
        where (x ->> 'producto_id')::bigint = r.producto_id limit 1;

        update public.productos
        set stock = stock - r.cantidad
        where id = r.producto_id;

        -- Devuelve el costo anterior solo si sigue siendo el que puso esta compra.
        if v_prev is not null
           and v_prod.moneda_costo = v_prev -> 'puesto' ->> 'moneda_costo'
           and v_prod.costo_origen = (v_prev -> 'puesto' ->> 'costo_origen')::numeric
           and v_prod.tipo_cambio = (v_prev -> 'puesto' ->> 'tipo_cambio')::numeric
           and v_prod.envio_unit = (v_prev -> 'puesto' ->> 'envio_unit')::numeric then
            update public.productos
            set moneda_costo = v_prev -> 'antes' ->> 'moneda_costo',
                costo_origen = (v_prev -> 'antes' ->> 'costo_origen')::numeric,
                tipo_cambio = (v_prev -> 'antes' ->> 'tipo_cambio')::numeric,
                envio_unit = (v_prev -> 'antes' ->> 'envio_unit')::numeric
            where id = r.producto_id;
        end if;
    end loop;

    update public.compras
    set estado = 'en_transito', recibido_el = null, costos_previos = null
    where id = p_compra_id;
end;
$$;

-- Cancelar recuerda en qué estado estaba, para poder reabrir.
create or replace function public.cancelar_compra(p_compra_id bigint)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
    v_estado text;
begin
    perform private.exigir_editor();
    select estado into v_estado from public.compras where id = p_compra_id for update;
    if not found then
        raise exception 'No encontramos esa compra.' using hint = 'mostrar';
    end if;
    if v_estado in ('recibido', 'cancelado') then
        raise exception 'Esta compra ya está cerrada.' using hint = 'mostrar';
    end if;
    update public.compras set estado = 'cancelado', estado_antes_cancelar = v_estado where id = p_compra_id;
    update public.movimientos_caja set anulado = true where compra_id = p_compra_id and not anulado;
end;
$$;

-- Reabrir una compra cancelada por error: vuelve su pago a la caja.
create or replace function public.reabrir_compra(p_compra_id bigint)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
    v_compra public.compras%rowtype;
    v_estado text;
begin
    perform private.exigir_editor();
    select * into v_compra from public.compras where id = p_compra_id for update;
    if not found then
        raise exception 'No encontramos esa compra.' using hint = 'mostrar';
    end if;
    if v_compra.estado <> 'cancelado' then
        raise exception 'Esta compra no está cancelada.' using hint = 'mostrar';
    end if;
    v_estado := coalesce(v_compra.estado_antes_cancelar, 'pedido');
    update public.compras set estado = v_estado, estado_antes_cancelar = null where id = p_compra_id;
    update public.movimientos_caja set anulado = false where compra_id = p_compra_id;
    return v_estado;
end;
$$;

revoke all on function public.reabrir_encargo(bigint) from public, anon;
revoke all on function public.deshacer_recepcion(bigint) from public, anon;
revoke all on function public.reabrir_compra(bigint) from public, anon;
grant execute on function public.reabrir_encargo(bigint) to authenticated;
grant execute on function public.deshacer_recepcion(bigint) to authenticated;
grant execute on function public.reabrir_compra(bigint) to authenticated;
