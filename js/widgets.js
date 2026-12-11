// Widgets flotantes: columna derecha en PC grande y parte superior del inicio en celular.
import { soles, solesHtml, pct, nombreMes, fechaCorta } from "./util.js";
import { icono } from "./iconos.js";
import { barrasMeses, lineaSaldo } from "./graficos.js";

export function htmlWidgets(r) {
    const mesNombre = nombreMes(r.hoy).split(" ")[0].toLowerCase();
    const proy = Number(r.proyeccion) || 0;
    const ant = Number(r.mes_anterior_completo) || 0;
    const vsAnt = ant > 0 ? (proy - ant) / ant * 100 : null;

    const pc = r.por_cobrar || {};
    const cobrado = Number(pc.pactado) > 0 ? Number(pc.pagado) / Number(pc.pactado) * 100 : 0;

    const caja = r.caja || {};
    const neto = Number(caja.ingresos_mes || 0) - Number(caja.egresos_mes || 0);
    const serie = r.caja_serie?.length
        ? [Number(r.caja_inicial ?? 0), ...r.caja_serie.map(x => Number(x.saldo))]
        : [Number(caja.saldo || 0)];
    const primerDia = r.caja_serie?.[0]?.dia || r.hoy;

    return `
    <section class="widget widget-azul">
        <div class="widget-cab"><span>${icono("chispa")}Proyección del mes</span><span class="pildora">Día ${r.dias_transcurridos} de ${r.dias_mes}</span></div>
        <strong class="widget-cifra" data-cifra="${proy}">${solesHtml(proy, { decimales: false })}</strong>
        <div class="widget-sub">
            ${vsAnt === null ? `<span>Si sigues al ritmo de ${mesNombre}</span>`
                : `<span class="pildora">${icono(vsAnt >= 0 ? "sube" : "baja")}${vsAnt >= 0 ? "+" : ""}${pct(vsAnt)}</span><span>vs. el mes pasado</span>`}
        </div>
        <div class="widget-pie">${barrasMeses(r.meses || [], proy)}</div>
    </section>

    <section class="widget">
        <div class="widget-cab"><span>${icono("encargos")}Te deben</span><a class="mini-enlace" href="#encargos">Encargos</a></div>
        <div class="widget-fila">
            <strong class="widget-cifra" data-cifra="${Number(pc.total) || 0}">${solesHtml(pc.total)}</strong>
            <button class="boton-mas" data-widget="pago" aria-label="Registrar un pago de encargo" title="Registrar un pago">${icono("plus")}</button>
        </div>
        <div class="widget-sub"><span>${pc.encargos || 0} encargo${pc.encargos === 1 ? "" : "s"} con saldo</span></div>
        <div class="widget-pie">
            <div class="progreso" title="Cobrado ${pct(cobrado)} de lo pactado"><i style="width:${Math.min(100, cobrado).toFixed(1)}%"></i></div>
            <div class="eje"><span>Cobrado ${soles(pc.pagado)} (${pct(cobrado)})</span><span>de ${soles(pc.pactado)}</span></div>
            ${estadosDeuda(pc)}
        </div>
    </section>

    <section class="widget">
        <div class="widget-cab"><span>${icono("billetera")}En caja</span><a class="mini-enlace" href="#caja">Ver caja</a></div>
        <strong class="widget-cifra" data-cifra="${Number(caja.saldo) || 0}">${solesHtml(caja.saldo)}</strong>
        <div class="widget-sub"><span class="var ${neto >= 0 ? "sube" : "baja"}">${icono(neto >= 0 ? "sube" : "baja")}${neto >= 0 ? "+" : "−"}${soles(Math.abs(neto))}</span><span>en ${mesNombre}</span></div>
        <div class="widget-pie">
            ${lineaSaldo(serie)}
            <div class="eje"><span>${fechaCorta(primerDia)}</span><span>Hoy</span></div>
        </div>
    </section>`;
}

function estadosDeuda(pc) {
    const llegaron = Number(pc.por_entregar) || 0;
    const atrasados = Number(pc.atrasados) || 0;
    if (!llegaron && !atrasados) return `<div class="widget-etqs"><span class="etq etq-verde">Todo al día</span></div>`;
    return `<div class="widget-etqs">
        ${llegaron ? `<a class="etq etq-verde" href="#encargos">${llegaron} ${llegaron === 1 ? "llegó" : "llegaron"}: avisa al cliente</a>` : ""}
        ${atrasados ? `<a class="etq etq-rojo" href="#encargos">${atrasados} atrasado${atrasados === 1 ? "" : "s"}</a>` : ""}
    </div>`;
}

// Acciones de los widgets (botón "+" de Te deben).
export async function accionWidget(boton) {
    if (boton.dataset.widget === "pago") {
        const { elegirEncargoParaPago } = await import("./vistas/encargos.js");
        elegirEncargoParaPago();
    }
}
