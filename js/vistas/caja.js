import {
    sb, esc, soles, solesHtml, pct, fecha, hoyLima, nombreMes, diaRelativo, num, aviso, textoError, abrirHoja,
    confirmar, conCarga, chips, vacio, CONCEPTOS, METODOS, ESTADO_ENCARGO
} from "../util.js";
import { icono } from "../iconos.js";
import * as datos from "../datos.js";
import { dona } from "../graficos.js";

const COLOR_METODO = { yape: "#B794FF", plin: "#45D4E9", efectivo: "#4ADE80", transferencia: "#6AA6FF", tarjeta: "#FBBF24", otro: "#94A3B8" };

let mesActual = hoyLima().slice(0, 7);
let pestana = "movimientos";

function rangoMes(mes) {
    const [y, m] = mes.split("-").map(Number);
    return [`${mes}-01`, m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, "0")}-01`];
}
function moverMes(mes, d) {
    const [y, m] = mes.split("-").map(Number);
    const x = new Date(y, m - 1 + d, 1);
    return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}`;
}

export async function mostrar(cont, ctx) {
    const [ini, fin] = rangoMes(mesActual);
    const [{ data: movs, error }, resumen, { data: deudas, error: e3 }] = await Promise.all([
        sb.from("movimientos_caja").select("*").gte("fecha", ini).lt("fecha", fin)
            .order("fecha", { ascending: false }).order("creado", { ascending: false }).limit(2000),
        datos.resumen(),
        sb.from("v_encargos").select("id, cliente_nombre, figura, saldo, estado, fecha_estimada, atrasado").neq("estado", "cancelado").gt("saldo", 0).order("fecha_estimada", { nullsFirst: false })
    ]);
    if (error || e3) throw error || e3;

    const validos = movs.filter(m => !m.anulado);
    const ingresos = validos.filter(m => m.tipo === "ingreso").reduce((a, m) => a + Number(m.monto), 0);
    const egresos = validos.filter(m => m.tipo === "egreso").reduce((a, m) => a + Number(m.monto), 0);
    const porCobrar = deudas.reduce((a, d) => a + Number(d.saldo), 0);
    const esEsteMes = mesActual === hoyLima().slice(0, 7);

    const porMetodo = {};
    validos.forEach(m => {
        const k = m.metodo_pago || "otro";
        porMetodo[k] = (porMetodo[k] || 0) + (m.tipo === "ingreso" ? 1 : -1) * Number(m.monto);
    });

    const dias = new Map();
    movs.forEach(m => { if (!dias.has(m.fecha)) dias.set(m.fecha, []); dias.get(m.fecha).push(m); });

    cont.innerHTML = `
        <div class="kpis">
            <div class="kpi kpi-destacado">
                <div class="kpi-cab"><span class="kpi-ico naranja">${icono("billetera")}</span><small>Dinero en caja (total)</small></div>
                <strong data-cifra="${Number(resumen.caja.saldo)}">${solesHtml(resumen.caja.saldo)}</strong>
                <div class="kpi-pie"><span>Todo lo que entró menos lo que salió</span></div></div>
            <div class="kpi">
                <div class="kpi-cab"><span class="kpi-ico verde">${icono("sube")}</span><small>Entró ${esEsteMes ? "este mes" : "en el mes"}</small></div>
                <strong class="texto-verde" data-cifra="${ingresos}">${solesHtml(ingresos)}</strong></div>
            <div class="kpi">
                <div class="kpi-cab"><span class="kpi-ico rojo">${icono("baja")}</span><small>Salió ${esEsteMes ? "este mes" : "en el mes"}</small></div>
                <strong class="texto-rojo" data-cifra="${egresos}">${solesHtml(egresos)}</strong></div>
            <div class="kpi">
                <div class="kpi-cab"><span class="kpi-ico azul">${icono("encargos")}</span><small>Te deben (encargos)</small></div>
                <strong data-cifra="${porCobrar}">${solesHtml(porCobrar)}</strong></div>
        </div>
        <div class="barra-acciones entre">
            <div class="mes-nav">
                <button class="btn-icono" data-mes="-1" aria-label="Mes anterior">${icono("atras")}</button>
                <strong>${nombreMes(mesActual)}</strong>
                <button class="btn-icono" data-mes="1" aria-label="Mes siguiente" ${esEsteMes ? "disabled" : ""}>${icono("flecha")}</button>
            </div>
            <div class="flex">
                <button class="btn btn-sec" data-mov="ingreso">${icono("plus")}Ingreso</button>
                <button class="btn btn-pri" data-mov="egreso">${icono("menos")}Gasto</button>
            </div>
        </div>
        <div class="filtros">
            <button class="filtro ${pestana === "movimientos" ? "activo" : ""}" data-pestana="movimientos">Movimientos</button>
            <button class="filtro ${pestana === "cobrar" ? "activo" : ""}" data-pestana="cobrar">Por cobrar<span class="n">${deudas.length}</span></button>
            <button class="filtro ${pestana === "metodos" ? "activo" : ""}" data-pestana="metodos">Por método de pago</button>
        </div>
        <div id="contenidoCaja"></div>`;

    const c = cont.querySelector("#contenidoCaja");
    if (pestana === "movimientos") {
        c.innerHTML = movs.length ? `<div class="lista">${[...dias.entries()].map(([d, lista]) => {
            const neto = lista.filter(m => !m.anulado).reduce((a, m) => a + (m.tipo === "ingreso" ? 1 : -1) * Number(m.monto), 0);
            return `<div class="grupo-dia"><span>${diaRelativo(d)}</span><span class="${neto < 0 ? "texto-rojo" : ""}">${neto < 0 ? "− " : ""}${soles(Math.abs(neto))}</span></div>
                ${lista.map(itemMov).join("")}`;
        }).join("")}</div>` : vacio("caja", "Sin movimientos este mes", "Las ventas, pagos de encargos y compras aparecen aquí solos. Los gastos los registras con el botón “Gasto”.");
    } else if (pestana === "cobrar") {
        c.innerHTML = deudas.length ? `<div class="lista">${deudas.map(d => `
            <a class="item" href="#encargos">
                <div class="item-cuerpo"><span class="item-titulo">${esc(d.cliente_nombre)}</span>
                    <span class="item-sub">${esc(d.figura)} · ${ESTADO_ENCARGO[d.estado]}${d.fecha_estimada ? " · llega " + fecha(d.fecha_estimada) : ""}</span></div>
                <div class="item-fin"><span class="item-monto">${soles(d.saldo)}</span>${d.atrasado ? `<span class="etq etq-rojo">Atrasado</span>` : ""}</div>
            </a>`).join("")}</div>` : vacio("check", "Nadie te debe", "Todos los encargos están pagados.");
    } else {
        const filas = Object.entries(porMetodo).sort((a, b) => b[1] - a[1]);
        const positivos = filas.filter(([, v]) => v > 0);
        const totalPos = positivos.reduce((a, [, v]) => a + v, 0);
        c.innerHTML = `<div class="tarjeta">
            <p class="texto-2">Neto del mes por cada forma de pago (lo que entró menos lo que salió). Útil para cuadrar Yape, Plin y efectivo.</p>
            ${totalPos > 0 ? dona(positivos.map(([k, v]) => ({ valor: v, color: COLOR_METODO[k] || COLOR_METODO.otro })),
                `<strong>${solesHtml(totalPos, { decimales: false })}</strong><small>neto a favor</small>`) : ""}
            ${filas.length ? `<ul class="leyenda-dona">${filas.map(([k, v]) => `
                <li><i class="punto-leyenda" style="--c:${COLOR_METODO[k] || COLOR_METODO.otro}"></i>${esc(METODOS[k] || "Sin especificar")}
                    <b class="${v < 0 ? "texto-rojo" : ""}">${v < 0 ? "− " : ""}${soles(Math.abs(v))}</b><small>${v > 0 && totalPos > 0 ? pct(v / totalPos * 100) : ""}</small></li>`).join("")}</ul>`
                : `<p class="texto-2 mt">Sin movimientos.</p>`}
        </div>`;
    }

    cont.addEventListener("click", async e => {
        const m = e.target.closest("[data-mes]");
        if (m) { mesActual = moverMes(mesActual, Number(m.dataset.mes)); return ctx.recargar(); }
        const p = e.target.closest("[data-pestana]");
        if (p) { pestana = p.dataset.pestana; return ctx.recargar(); }
        const nv = e.target.closest("[data-mov]");
        if (nv) return nuevoMovimiento(nv.dataset.mov);
        const it = e.target.closest("[data-movimiento]");
        if (it) detalleMov(movs.find(x => String(x.id) === it.dataset.movimiento));
    });
}

function itemMov(m) {
    const ing = m.tipo === "ingreso";
    return `<button class="item" data-movimiento="${m.id}">
        <div class="mov-ico ${ing ? "ingreso" : "egreso"}">${icono(ing ? "sube" : "baja")}</div>
        <div class="item-cuerpo">
            <span class="item-titulo ${m.anulado ? "tachado" : ""}">${esc(m.descripcion || CONCEPTOS[m.concepto])}</span>
            <span class="item-sub">${esc(CONCEPTOS[m.concepto])}${m.metodo_pago ? " · " + esc(METODOS[m.metodo_pago]) : ""}</span>
        </div>
        <div class="item-fin">
            <span class="item-monto ${m.anulado ? "tachado" : ing ? "texto-verde" : "texto-rojo"}">${ing ? "+" : "−"} ${soles(m.monto)}</span>
            ${m.anulado ? `<span class="etq etq-gris">Anulado</span>` : m.es_ejemplo ? `<span class="etq etq-ejemplo">Ejemplo</span>` : ""}
        </div>
    </button>`;
}

function detalleMov(m) {
    if (!m) return;
    const manual = !m.venta_id && !m.abono_id && !m.compra_id;
    const origen = m.venta_id ? "Ventas" : m.abono_id ? "Encargos" : m.compra_id ? "Compras" : "";
    const h = abrirHoja({
        titulo: m.tipo === "ingreso" ? "Ingreso" : "Egreso",
        ancho: "hoja-chica",
        cuerpo: `<div class="lista-simple">
            <div><span>Monto</span><strong class="negrita">${soles(m.monto)}</strong></div>
            <div><span>Concepto</span><strong>${esc(CONCEPTOS[m.concepto])}</strong></div>
            ${m.descripcion ? `<div><span>Detalle</span><strong>${esc(m.descripcion)}</strong></div>` : ""}
            <div><span>Fecha</span><strong>${fecha(m.fecha)}</strong></div>
            ${m.metodo_pago ? `<div><span>Método</span><strong>${esc(METODOS[m.metodo_pago])}</strong></div>` : ""}
            ${m.anulado ? `<div><span>Estado</span><strong class="texto-rojo">Anulado</strong></div>` : ""}
        </div>
        ${!manual && !m.anulado ? `<div class="caja-info">Este movimiento se creó solo desde ${origen}. Si hay un error, corrígelo allí.</div>` : ""}`,
        pie: manual && !m.anulado ? `<button class="btn btn-peligro" data-anular>Anular movimiento</button>` : ""
    });
    h.pie?.querySelector("[data-anular]")?.addEventListener("click", async () => {
        if (!await confirmar("Este movimiento dejará de contar en la caja.", { titulo: "¿Anular?", si: "Sí, anular", peligro: true })) return;
        const { error } = await sb.rpc("anular_movimiento", { p_id: m.id });
        if (error) return aviso(textoError(error), "error");
        aviso("Movimiento anulado.");
        h.cerrar();
        window.dispatchEvent(new CustomEvent("emtri:cambio"));
    });
}

function nuevoMovimiento(tipo) {
    const opciones = tipo === "ingreso"
        ? { aporte: "Aporte de dinero", otro: "Otro ingreso" }
        : { gasto: "Gasto", envio: "Envío / courier", retiro: "Retiro", otro: "Otro" };
    const h = abrirHoja({
        titulo: tipo === "ingreso" ? "Registrar ingreso" : "Registrar gasto",
        cuerpo: `<form class="form" id="formMov" novalidate>
            ${tipo === "ingreso" ? `<div class="caja-info">Las ventas y pagos de encargos se registran solos. Usa esto solo para otros ingresos (ej.: un socio pone dinero).</div>` : ""}
            <label class="campo"><span>Monto</span><div class="con-prefijo"><b>S/</b><input type="text" inputmode="decimal" name="monto" placeholder="0.00" required></div></label>
            <div class="campo"><span>Tipo</span>${chips("concepto", opciones, Object.keys(opciones)[0])}</div>
            <label class="campo"><span>¿En qué fue?</span><input type="text" name="descripcion" maxlength="200" placeholder="${tipo === "ingreso" ? "Ej.: Aporte de socio" : "Ej.: Bolsas y cajas, pasaje, publicidad"}"></label>
            <div class="campo"><span>Método</span>${chips("metodo_pago", METODOS, "efectivo")}</div>
            <label class="campo"><span>Fecha</span><input type="date" name="fecha" value="${hoyLima()}" max="${hoyLima()}"></label>
            <p class="form-error" hidden></p>
        </form>`,
        pie: `<button class="btn btn-pri btn-grande" type="submit" form="formMov">Guardar</button>`
    });
    const form = h.hoja.querySelector("#formMov");
    form.addEventListener("submit", async e => {
        e.preventDefault();
        const err = form.querySelector(".form-error");
        err.hidden = true;
        const fd = new FormData(form);
        const montoV = num(fd.get("monto"));
        if (!montoV || montoV <= 0) { err.textContent = "Escribe el monto."; err.hidden = false; return; }
        await conCarga(h.pie.querySelector("button"), async () => {
            const { data: movId, error } = await sb.rpc("registrar_movimiento", { p: {
                tipo, concepto: fd.get("concepto"), descripcion: fd.get("descripcion"), monto: montoV,
                metodo_pago: fd.get("metodo_pago"), fecha: fd.get("fecha")
            } });
            if (error) { err.textContent = textoError(error); err.hidden = false; return; }
            aviso(tipo === "ingreso" ? "Ingreso guardado." : "Gasto guardado.", "ok", { deshacer: movId ? async () => {
                const { error: er } = await sb.rpc("anular_movimiento", { p_id: movId });
                if (er) throw er;
                aviso("Listo, el movimiento se anuló.");
                window.dispatchEvent(new CustomEvent("emtri:cambio"));
            } : undefined });
            h.cerrar();
            window.dispatchEvent(new CustomEvent("emtri:cambio"));
        });
    });
}
