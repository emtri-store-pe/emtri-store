import { sb, esc, soles, solesHtml, pct, fechaCorta, nombreMes, fotoProducto, METODOS } from "../util.js";
import { icono } from "../iconos.js";
import * as datos from "../datos.js";
import { barrasDias, dona } from "../graficos.js";
import { htmlWidgets, accionWidget } from "../widgets.js";

const COLOR_METODO = { yape: "#B794FF", plin: "#45D4E9", efectivo: "#4ADE80", transferencia: "#6AA6FF", tarjeta: "#FBBF24", otro: "#94A3B8" };

function variacion(actual, anterior) {
    if (!anterior) return `<div class="kpi-pie"><span>${actual > 0 ? "Primer mes con datos" : "Sin datos del mes pasado"}</span></div>`;
    const v = (actual - anterior) / anterior * 100;
    if (Math.abs(v) < 0.5) return `<div class="kpi-pie"><span>Igual que el mes pasado</span></div>`;
    const clase = v > 0 ? "sube" : "baja";
    return `<div class="kpi-pie"><span class="var ${clase}">${icono(clase)}${v > 0 ? "+" : ""}${pct(v)}</span><span>vs. mes pasado</span></div>`;
}

export function saludo() {
    const h = Number(new Intl.DateTimeFormat("es-PE", { timeZone: "America/Lima", hour: "numeric", hourCycle: "h23" }).format(new Date()));
    return h < 12 ? "Buenos días" : h < 19 ? "Buenas tardes" : "Buenas noches";
}

function kpi({ ico, color, titulo, valor, formato = "soles", pie, destacado = false }) {
    const texto = formato === "pct" ? pct(valor) : solesHtml(valor);
    const cifra = valor === null || valor === undefined ? "" : `data-cifra="${Number(valor)}" data-formato="${formato}"`;
    return `<div class="kpi ${destacado ? "kpi-destacado" : ""}">
        <div class="kpi-cab"><span class="kpi-ico ${color}">${icono(ico)}</span><small>${titulo}</small></div>
        <strong ${cifra}>${texto}</strong>
        ${pie}
    </div>`;
}

export async function mostrar(cont, ctx) {
    const [r, { data: bajos, error: e2 }, { data: encargosAlerta, error: e3 }] = await Promise.all([
        datos.resumen(),
        sb.from("v_productos").select("id, nombre, stock, estado_stock").eq("activo", true).neq("estado_stock", "ok").order("stock").limit(5),
        sb.from("v_encargos").select("id, figura, cliente_nombre, estado, atrasado, saldo").or("atrasado.eq.true,estado.eq.llego").limit(10)
    ]);
    if (e2 || e3) throw e2 || e3;
    ctx.resumenListo?.(r);

    const mes = r.mes;
    const ant = r.mes_anterior;
    const ticket = mes.n ? mes.total / mes.n : 0;
    const ticketAnt = ant.n ? ant.total / ant.n : 0;
    const margen = mes.total > 0 ? mes.ganancia / mes.total * 100 : null;
    const nombre = String(ctx.miembro.nombre || "").split(" ")[0];
    const mesNombre = nombreMes(r.hoy).split(" ")[0];
    ctx.encabezado?.({ titulo: `${saludo()}${nombre ? ", " + nombre : ""}`, sub: `Así va ${mesNombre.toLowerCase()} en EmTri Store` });

    // ---------- Alertas ----------
    const alertas = [];
    const llegaron = (encargosAlerta || []).filter(e => e.estado === "llego");
    const nLlegaron = r.por_cobrar.por_entregar;
    const nAtrasados = r.por_cobrar.atrasados;
    const flecha = icono("flecha", "ico-fin");
    if (nLlegaron) alertas.push(`<a class="alerta verde" href="#encargos">${icono("encargos")}<span>${nLlegaron === 1 && llegaron[0] ? `Llegó el encargo de ${esc(llegaron[0].cliente_nombre)}: avísale para entregar` : `${nLlegaron} encargos llegaron y esperan entrega`}</span>${flecha}</a>`);
    if (nAtrasados) alertas.push(`<a class="alerta roja" href="#encargos">${icono("reloj")}<span>${nAtrasados === 1 ? "1 encargo pasó" : nAtrasados + " encargos pasaron"} la fecha estimada</span>${flecha}</a>`);
    if (r.stock.agotados) alertas.push(`<a class="alerta roja" href="#productos">${icono("alerta")}<span>${r.stock.agotados} producto${r.stock.agotados > 1 ? "s" : ""} agotado${r.stock.agotados > 1 ? "s" : ""}</span>${flecha}</a>`);
    if (r.stock.bajos) alertas.push(`<a class="alerta" href="#productos">${icono("alerta")}<span>${r.stock.bajos} producto${r.stock.bajos > 1 ? "s" : ""} con stock bajo${bajos?.length ? ": " + esc(bajos.filter(b => b.estado_stock === "bajo").slice(0, 2).map(b => b.nombre).join(", ")) : ""}</span>${flecha}</a>`);
    if (r.compras_atrasadas) alertas.push(`<a class="alerta" href="#compras">${icono("compras")}<span>${r.compras_atrasadas} compra${r.compras_atrasadas > 1 ? "s" : ""} a proveedor atrasada${r.compras_atrasadas > 1 ? "s" : ""}</span>${flecha}</a>`);

    // ---------- Ventas por día ----------
    const conVenta = r.serie.filter(s => Number(s.total) > 0);
    const mejor = conVenta.reduce((m, s) => Number(s.total) > Number(m?.total || 0) ? s : m, null);
    const promedio = r.dias_transcurridos ? Number(mes.total) / r.dias_transcurridos : 0;
    const ultimoDia = `${r.hoy.slice(0, 8)}${String(r.dias_mes).padStart(2, "0")}`;
    const mitad = `${r.hoy.slice(0, 8)}15`;

    // ---------- Métodos de pago ----------
    const metodos = (r.metodos || []).map(m => ({ ...m, monto: Number(m.monto) }));
    const totalMetodos = metodos.reduce((a, m) => a + m.monto, 0);

    // ---------- Encargos por estado ----------
    const est = r.encargos_estados || {};
    const pasos = [["cotizado", "Cotizado", "gris"], ["comprado", "Comprado", "azul"], ["en_transito", "En camino", "naranja"], ["llego", "Llegó", "verde"]];
    const maxEst = Math.max(1, ...pasos.map(([k]) => est[k]?.n || 0));
    const enCurso = pasos.reduce((a, [k]) => a + (est[k]?.n || 0), 0);

    // ---------- Top productos ----------
    const maxTop = Math.max(1, ...r.top.map(t => Number(t.unidades)));

    // ---------- Almacén ----------
    const costo = Number(r.stock.valor_costo);
    const venta = Number(r.stock.valor_venta);
    const potencial = Math.max(0, venta - costo);
    const pCosto = venta > 0 ? Math.min(100, costo / venta * 100) : 100;

    // ---------- Cobros que vienen ----------
    const maxFlujo = Math.max(1, ...r.flujo.map(f => Number(f.monto)));

    cont.innerHTML = `
        <div class="saludo-movil">
            <h2>${saludo()}${nombre ? ", " + esc(nombre) : ""}</h2>
            <p>Así va ${mesNombre.toLowerCase()} en EmTri Store.</p>
        </div>

        <div class="acciones-rapidas">
            <button class="accion-rapida" data-rapida="encargo">${icono("encargos")}Nuevo encargo</button>
            <button class="accion-rapida" data-rapida="pago">${icono("dinero")}Registrar pago</button>
            <button class="accion-rapida" data-rapida="producto">${icono("productos")}Agregar producto</button>
        </div>

        ${alertas.length ? `<div class="alertas">${alertas.join("")}</div>` : ""}

        <div class="widgets-en-linea">${htmlWidgets(r)}</div>

        <div class="kpis">
            ${kpi({ ico: "ventas", color: "naranja", titulo: "Ventas del mes", valor: mes.total, pie: variacion(mes.total, ant.total), destacado: true })}
            ${kpi({ ico: "sube", color: "verde", titulo: "Ganancia", valor: mes.ganancia, pie: variacion(mes.ganancia, ant.ganancia) })}
            ${kpi({ ico: "porcentaje", color: "azul", titulo: "Margen", valor: margen, formato: "pct", pie: `<div class="kpi-pie"><span>de cada venta es ganancia</span></div>` })}
            ${kpi({ ico: "recibo", color: "violeta", titulo: "Ticket promedio", valor: ticket, pie: variacion(ticket, ticketAnt) })}
        </div>

        <div class="rejilla-graficos">
            <section class="tarjeta tarjeta-flex">
                <div class="tarjeta-cab"><h3>${icono("grafico")}Ventas por día</h3><a href="#ventas">Ver ventas</a></div>
                <div class="leyenda">
                    <span><i class="punto-leyenda" style="--c:#9DB8F5"></i>Promedio diario <b>${soles(promedio)}</b></span>
                    ${mejor ? `<span><i class="punto-leyenda" style="--c:#F7931E"></i>Mejor día <b>${fechaCorta(mejor.dia)} · ${soles(mejor.total)}</b></span>` : ""}
                    ${r.dias_transcurridos < r.dias_mes ? `<span><i class="punto-leyenda rayado"></i>Días que faltan</span>` : ""}
                </div>
                ${barrasDias(r.serie, r.dias_mes, r.hoy, promedio)}
                <div class="eje"><span>${fechaCorta(r.serie[0]?.dia)}</span><span>${fechaCorta(mitad)}</span><span>${fechaCorta(ultimoDia)}</span></div>
            </section>
            <section class="tarjeta">
                <div class="tarjeta-cab"><h3>${icono("billetera")}Cómo te pagan</h3><span class="etq etq-gris">${esc(mesNombre)}</span></div>
                ${totalMetodos > 0 ? `
                    ${dona(metodos.map(m => ({ valor: m.monto, color: COLOR_METODO[m.metodo] || COLOR_METODO.otro })),
                        `<strong>${solesHtml(totalMetodos, { decimales: false })}</strong><small>cobrado este mes</small>`)}
                    <ul class="leyenda-dona">${metodos.map(m => `
                        <li><i class="punto-leyenda" style="--c:${COLOR_METODO[m.metodo] || COLOR_METODO.otro}"></i>${esc(METODOS[m.metodo] || "Otro")}
                            <b>${soles(m.monto)}</b><small>${pct(m.monto / totalMetodos * 100)}</small></li>`).join("")}
                    </ul>` : `<p class="texto-2">Cuando cobres ventas o adelantos este mes, aquí verás si te pagan por Yape, Plin o efectivo.</p>`}
            </section>
        </div>

        <div class="rejilla-2">
            <section class="tarjeta">
                <div class="tarjeta-cab"><h3>${icono("chispa")}Lo más vendido</h3><span class="etq etq-gris">${esc(mesNombre)}</span></div>
                ${r.top.length ? `<div class="ranking">${r.top.map((t, i) => `
                    <div class="rk ${i === 0 ? "primero" : ""}">
                        <span class="rk-n">${i + 1}</span>
                        ${fotoProducto(t.foto_url, t.nombre, "foto-chica")}
                        <div class="rk-cuerpo">
                            <span class="item-titulo">${esc(t.nombre)}</span>
                            <div class="rk-barra"><i style="--p:${(Number(t.unidades) / maxTop * 100).toFixed(1)}%;--i:${i}"></i></div>
                        </div>
                        <div class="rk-fin"><strong>${t.unidades} vendido${t.unidades > 1 ? "s" : ""}</strong><small>${soles(t.ingresos)}</small></div>
                    </div>`).join("")}</div>`
                    : `<p class="texto-2">Cuando registres ventas, aquí verás tus productos estrella.</p>`}
            </section>
            <section class="tarjeta">
                <div class="tarjeta-cab"><h3>${icono("encargos")}Encargos en curso</h3><a href="#encargos">Ver encargos</a></div>
                ${enCurso ? `<div class="embudo">${pasos.map(([k, nom, color], i) => `
                    <a class="em-fila em-${color}" href="#encargos">
                        <span class="em-nombre">${nom}</span>
                        <span class="em-pista"><i style="--p:${((est[k]?.n || 0) / maxEst * 100).toFixed(1)}%;--i:${i}"></i></span>
                        <strong>${est[k]?.n || 0}</strong>
                        <small>${(est[k]?.saldo || 0) > 0 ? "debe " + soles(est[k].saldo) : "—"}</small>
                    </a>`).join("")}</div>`
                    : `<p class="texto-2">No hay encargos en curso. Cuando un cliente te pida una figura, regístrala en Encargos.</p>`}
            </section>
        </div>

        <div class="rejilla-2">
            <section class="tarjeta">
                <div class="tarjeta-cab"><h3>${icono("productos")}Almacén</h3><a href="#productos">Ver productos</a></div>
                <div class="stats-3">
                    <div><small>Unidades</small><strong>${Number(r.stock.unidades).toLocaleString("es-PE")}</strong></div>
                    <div><small>Te costó</small><strong>${solesHtml(costo, { decimales: false })}</strong></div>
                    <div><small>Si vendes todo</small><strong>${solesHtml(venta, { decimales: false })}</strong></div>
                </div>
                <div class="barra-segmentos" title="Costo vs. ganancia posible"><i class="costo" style="--p:${pCosto.toFixed(1)}%"></i><i class="ganancia" style="--p:${(100 - pCosto).toFixed(1)}%"></i></div>
                <div class="leyenda">
                    <span><i class="punto-leyenda" style="--c:#CBD3DF"></i>Lo que te costó</span>
                    <span><i class="punto-leyenda" style="--c:#4ADE80"></i>Ganancia si vendes todo <b>${soles(potencial)}</b></span>
                </div>
            </section>
            <section class="tarjeta">
                <div class="tarjeta-cab"><h3>${icono("calendario")}Cobros que vienen</h3><a href="#caja">Ver caja</a></div>
                ${r.flujo.length ? `<div class="flujo">${r.flujo.map((f, i) => `
                    <div class="flujo-fila">
                        <span class="flujo-mes">${f.mes ? nombreMes(f.mes) : "Sin fecha"}</span>
                        <span class="flujo-pista"><i style="--p:${(Number(f.monto) / maxFlujo * 100).toFixed(1)}%;--i:${i}"></i></span>
                        <strong>${soles(f.monto)}</strong>
                    </div>`).join("")}
                    <div class="flujo-total"><span>Total por cobrar</span><strong>${solesHtml(r.por_cobrar.total)}</strong></div>
                </div>` : `<p class="texto-2">No hay saldos pendientes. ¡Todo cobrado!</p>`}
            </section>
        </div>`;


    cont.addEventListener("click", async e => {
        const w = e.target.closest("[data-widget]");
        if (w) return accionWidget(w);
        const b = e.target.closest("[data-rapida]");
        if (!b) return;
        if (b.dataset.rapida === "venta") return (await import("./ventas.js")).nuevaVenta(ctx);
        if (b.dataset.rapida === "encargo") return (await import("./encargos.js")).formularioEncargo(null);
        if (b.dataset.rapida === "pago") return (await import("./encargos.js")).elegirEncargoParaPago();
        if (b.dataset.rapida === "producto") return (await import("./productos.js")).formularioProducto(null);
    });
}
