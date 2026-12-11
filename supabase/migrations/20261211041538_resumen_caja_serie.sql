-- Dashboard: agrega el saldo de caja día a día del mes (para el gráfico de línea de "En caja").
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
    v_6m date := (date_trunc('month', private.hoy()) - interval '5 months')::date;
    v_dias integer;
    v_trans integer;
    v_res jsonb;
begin
    perform private.exigir_miembro();
    v_dias := v_fin - v_ini;
    v_trans := v_hoy - v_ini + 1;

    with ingresos as (
        select fecha, total, costo_total from public.ventas
        where estado = 'valida' and fecha >= v_6m and fecha < v_fin
        union all
        select entregado_el, precio_pactado, coalesce(costo_real, 0) from public.encargos
        where estado = 'entregado' and entregado_el >= v_6m and entregado_el < v_fin
    ),
    mes as (
        select coalesce(sum(total), 0) as total, coalesce(sum(total - costo_total), 0) as ganancia, count(*) as n
        from ingresos where fecha >= v_ini
    ),
    ant as (
        select coalesce(sum(total), 0) as total, coalesce(sum(total - costo_total), 0) as ganancia, count(*) as n
        from ingresos where fecha >= v_ant and fecha < v_ini and fecha < v_ant + v_trans
    ),
    ant_completo as (
        select coalesce(sum(total), 0) as total from ingresos where fecha >= v_ant and fecha < v_ini
    ),
    meses as (
        select m::date as mes, coalesce(sum(i.total), 0) as total, coalesce(sum(i.total - i.costo_total), 0) as ganancia
        from generate_series(v_6m, v_ini, interval '1 month') m
        left join ingresos i on i.fecha >= m::date and i.fecha < (m + interval '1 month')::date
        group by m
    ),
    serie as (
        select d::date as dia, coalesce(sum(i.total), 0) as total
        from generate_series(v_ini, v_hoy, interval '1 day') d
        left join ingresos i on i.fecha = d::date
        group by d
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
    metodos as (
        -- Cómo pagaron los clientes este mes (ventas, adelantos y pagos de encargos).
        select coalesce(metodo_pago, 'otro') as metodo, sum(monto) as monto
        from public.movimientos_caja
        where not anulado and tipo = 'ingreso' and concepto in ('venta', 'adelanto', 'abono')
          and fecha >= v_ini and fecha < v_fin
        group by 1
    ),
    estados as (
        select estado, count(*) as n, coalesce(sum(saldo), 0) as saldo
        from public.v_encargos
        where estado in ('cotizado', 'comprado', 'en_transito', 'llego')
        group by estado
    ),
    canales as (
        select canal, sum(total) as total, count(*) as n
        from public.ventas
        where estado = 'valida' and fecha >= v_ini and fecha < v_fin
        group by canal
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
            coalesce(sum(precio_pactado), 0) as pactado,
            coalesce(sum(pagado), 0) as pagado,
            count(*) filter (where saldo > 0) as encargos,
            count(*) filter (where atrasado) as atrasados,
            count(*) filter (where estado = 'llego') as por_entregar,
            count(*) filter (where estado in ('cotizado', 'comprado', 'en_transito', 'llego')) as en_curso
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
    caja_ini as (
        select coalesce(sum(case when tipo = 'ingreso' then monto else -monto end), 0) as saldo
        from public.movimientos_caja
        where not anulado and fecha < v_ini
    ),
    caja_dias as (
        select d::date as dia,
               coalesce(sum(case when m.tipo = 'ingreso' then m.monto else -m.monto end), 0) as neto
        from generate_series(v_ini, v_hoy, interval '1 day') d
        left join public.movimientos_caja m on m.fecha = d::date and not m.anulado
        group by d
    ),
    compras_atr as (
        select
            count(*) filter (where fecha_estimada is not null and fecha_estimada < v_hoy) as atrasadas,
            count(*) as abiertas,
            coalesce(sum(total_pen), 0) as en_camino
        from public.compras
        where estado in ('pedido', 'en_transito')
    )
    select jsonb_build_object(
        'hoy', v_hoy,
        'dias_mes', v_dias,
        'dias_transcurridos', v_trans,
        'mes', (select to_jsonb(mes) from mes),
        'mes_anterior', (select to_jsonb(ant) from ant),
        'mes_anterior_completo', (select total from ant_completo),
        'proyeccion', round((select total from mes) / greatest(v_trans, 1) * v_dias, 2),
        'meses', coalesce((select jsonb_agg(to_jsonb(meses) order by mes) from meses), '[]'::jsonb),
        'serie', coalesce((select jsonb_agg(jsonb_build_object('dia', dia, 'total', total) order by dia) from serie), '[]'::jsonb),
        'top', coalesce((select jsonb_agg(to_jsonb(top) order by unidades desc, ingresos desc) from top), '[]'::jsonb),
        'metodos', coalesce((select jsonb_agg(to_jsonb(metodos) order by monto desc) from metodos), '[]'::jsonb),
        'canales', coalesce((select jsonb_agg(to_jsonb(canales) order by total desc) from canales), '[]'::jsonb),
        'encargos_estados', coalesce((select jsonb_object_agg(estado, jsonb_build_object('n', n, 'saldo', saldo)) from estados), '{}'::jsonb),
        'stock', (select to_jsonb(stock) from stock),
        'por_cobrar', (select to_jsonb(cobrar) from cobrar),
        'flujo', coalesce((select jsonb_agg(jsonb_build_object('mes', mes, 'monto', monto) order by mes nulls last) from flujo), '[]'::jsonb),
        'caja', (select to_jsonb(caja) from caja),
        'caja_inicial', (select saldo from caja_ini),
        'caja_serie', coalesce((
            select jsonb_agg(jsonb_build_object('dia', dia, 'saldo', saldo) order by dia)
            from (
                select dia, (select saldo from caja_ini) + sum(neto) over (order by dia) as saldo
                from caja_dias
            ) s
        ), '[]'::jsonb),
        'compras', (select to_jsonb(compras_atr) from compras_atr),
        'compras_atrasadas', (select atrasadas from compras_atr)
    ) into v_res;

    return v_res;
end;
$$;

revoke all on function public.resumen_panel() from public, anon;
grant execute on function public.resumen_panel() to authenticated;
