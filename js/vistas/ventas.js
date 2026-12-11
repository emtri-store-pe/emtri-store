import {
    sb, esc, soles, solesHtml, fecha, hora, hoyLima, nombreMes, diaRelativo, num, aviso, textoError,
    abrirHoja, confirmar, conCarga, chips, vacio, fotoProducto, enlaceWa, METODOS, CANALES
} from "../util.js";
import { icono } from "../iconos.js";
import { pintarQuien, nombreDe, equipoListo } from "../equipo.js";
import { elegirProducto, contador, activarContadores } from "../selector.js";

let mesActual = hoyLima().slice(0, 7);

function rangoMes(mes) {
    const [y, m] = mes.split("-").map(Number);
    const ini = `${mes}-01`;
    const sig = m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, "0")}-01`;
    return [ini, sig];
}

function moverMes(mes, delta) {
    const [y, m] = mes.split("-").map(Number);
    const d = new Date(y, m - 1 + delta, 1);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

export async function mostrar(cont, ctx) {
    const [ini, fin] = rangoMes(mesActual);
    const { data: ventas, error } = await sb.from("ventas")
        .select("*, venta_items(cantidad, precio_unit, costo_unit, productos(nombre, foto_url))")
        .gte("fecha", ini).lt("fecha", fin)
        .order("fecha", { ascending: false }).order("creado", { ascending: false })
        .limit(1000);
    if (error) throw error;
    await equipoListo();

    const validas = ventas.filter(v => v.estado === "valida");
    const total = validas.reduce((a, v) => a + Number(v.total), 0);
    const ganancia = validas.reduce((a, v) => a + Number(v.total) - Number(v.costo_total), 0);
    const esEsteMes = mesActual === hoyLima().slice(0, 7);

    const porDia = new Map();
    ventas.forEach(v => {
        if (!porDia.has(v.fecha)) porDia.set(v.fecha, []);
        porDia.get(v.fecha).push(v);
    });

    cont.innerHTML = `
        <div class="barra-acciones entre">
            <div class="mes-nav">
                <button class="btn-icono" data-mes="-1" aria-label="Mes anterior">${icono("atras")}</button>
                <strong>${nombreMes(mesActual)}</strong>
                <button class="btn-icono" data-mes="1" aria-label="Mes siguiente" ${esEsteMes ? "disabled" : ""}>${icono("flecha")}</button>
            </div>
            <button class="btn btn-pri" data-nueva>${icono("plus")}Nueva venta</button>
        </div>
        <div class="cifras">
            <div class="cifra"><small>Vendido</small><strong>${solesHtml(total)}</strong></div>
            <div class="cifra"><small>Ganancia</small><strong>${solesHtml(ganancia)}</strong></div>
            <div class="cifra"><small>Ventas</small><strong>${validas.length}</strong></div>
        </div>
        <div class="lista" id="listaVentas">
            ${ventas.length ? [...porDia.entries()].map(([dia, lista]) => `
                <div class="grupo-dia"><span>${diaRelativo(dia)}</span><span>${soles(lista.filter(v => v.estado === "valida").reduce((a, v) => a + Number(v.total), 0))}</span></div>
                ${lista.map(itemVenta).join("")}`).join("")
            : vacio("ventas", "Sin ventas en este mes", esEsteMes ? "Registra tu primera venta con el botón naranja." : "")}
        </div>`;

    cont.addEventListener("click", e => {
        const m = e.target.closest("[data-mes]");
        if (m) { mesActual = moverMes(mesActual, Number(m.dataset.mes)); return ctx.recargar(); }
        if (e.target.closest("[data-nueva]")) return nuevaVenta(ctx);
        const it = e.target.closest("[data-venta]");
        if (it) detalleVenta(ventas.find(v => String(v.id) === it.dataset.venta), ctx);
    });
}

function resumenItems(v) {
    const items = v.venta_items || [];
    if (!items.length) return "Venta";
    const primero = items[0].productos?.nombre || "Producto";
    const unidades = items.reduce((a, i) => a + i.cantidad, 0);
    return items.length > 1 ? `${primero} y ${items.length - 1} más` : (unidades > 1 ? `${unidades} × ${primero}` : primero);
}

function itemVenta(v) {
    const primero = v.venta_items?.[0]?.productos;
    const anulada = v.estado === "anulada";
    return `<button class="item" data-venta="${v.id}">
        ${fotoProducto(primero?.foto_url, primero?.nombre, "foto-chica")}
        <div class="item-cuerpo">
            <span class="item-titulo ${anulada ? "tachado" : ""}">${esc(resumenItems(v))}</span>
            <span class="item-sub">${hora(v.creado)} · ${esc(METODOS[v.metodo_pago] || v.metodo_pago)}${v.cliente_nombre ? " · " + esc(v.cliente_nombre) : ""}${nombreDe(v.creado_por) ? " · por " + esc(nombreDe(v.creado_por)) : ""}</span>
        </div>
        <div class="item-fin">
            <span class="item-monto ${anulada ? "tachado" : ""}">${soles(v.total)}</span>
            ${anulada ? `<span class="etq etq-rojo">Anulada</span>` : v.es_ejemplo ? `<span class="etq etq-ejemplo">Ejemplo</span>` : ""}
        </div>
    </button>`;
}

function detalleVenta(v, ctx) {
    if (!v) return;
    const anulada = v.estado === "anulada";
    const wa = v.cliente_celular ? enlaceWa(v.cliente_celular,
        `Hola${v.cliente_nombre ? " " + v.cliente_nombre.split(" ")[0] : ""} 👋, gracias por tu compra en EmTri Store 🧡. ¡Que la disfrutes! Cualquier consulta, aquí estamos.`) : "";
    const h = abrirHoja({
        titulo: anulada ? "Venta anulada" : "Detalle de la venta",
        cuerpo: `
            ${anulada ? `<div class="caja-alerta">Esta venta fue anulada${v.motivo_anulacion ? ": " + esc(v.motivo_anulacion) : "."} El stock ya se devolvió.</div>` : ""}
            <div class="lista">
                ${(v.venta_items || []).map(i => `
                    <div class="item">
                        ${fotoProducto(i.productos?.foto_url, i.productos?.nombre, "foto-chica")}
                        <div class="item-cuerpo"><span class="item-titulo">${esc(i.productos?.nombre || "Producto")}</span>
                            <span class="item-sub">${i.cantidad} × ${soles(i.precio_unit)}</span></div>
                        <div class="item-fin"><span class="item-monto">${soles(i.cantidad * i.precio_unit)}</span></div>
                    </div>`).join("")}
            </div>
            <div class="lista-simple">
                ${Number(v.descuento) > 0 ? `<div><span>Subtotal</span><strong>${soles(v.subtotal)}</strong></div><div><span>Descuento</span><strong>− ${soles(v.descuento)}</strong></div>` : ""}
                <div><span>Total cobrado</span><strong class="negrita">${soles(v.total)}</strong></div>
                <div><span>Ganancia</span><strong class="texto-verde">${soles(v.total - v.costo_total)}</strong></div>
                <div><span>Fecha</span><strong>${fecha(v.fecha)} · ${hora(v.creado)}</strong></div>
                <div><span>Pago</span><strong>${esc(METODOS[v.metodo_pago] || v.metodo_pago)}</strong></div>
                <div><span>Canal</span><strong>${esc(CANALES[v.canal] || v.canal)}</strong></div>
                ${v.cliente_nombre ? `<div><span>Cliente</span><strong>${esc(v.cliente_nombre)}</strong></div>` : ""}
                ${v.cliente_celular ? `<div><span>Celular</span><strong>${esc(v.cliente_celular)}</strong></div>` : ""}
                ${v.notas ? `<div><span>Notas</span><strong>${esc(v.notas)}</strong></div>` : ""}
            </div>
            <div data-quien></div>`,
        pie: anulada ? "" : `
            ${wa ? `<a class="btn btn-wa" href="${esc(wa)}" target="_blank" rel="noopener">${icono("whatsapp")}Agradecer</a>` : ""}
            <button class="btn btn-peligro" data-anular>Anular venta</button>`
    });
    pintarQuien(h.cuerpo.querySelector("[data-quien]"), "ventas", v.id);
    h.pie?.querySelector("[data-anular]")?.addEventListener("click", async () => {
        const motivo = await pedirMotivo();
        if (motivo === null) return;
        const { error } = await sb.rpc("anular_venta", { p_venta_id: v.id, p_motivo: motivo });
        if (error) return aviso(textoError(error), "error");
        aviso("Venta anulada. El stock volvió al almacén.");
        h.cerrar();
        window.dispatchEvent(new CustomEvent("emtri:cambio", { detail: { invalidar: ["productos"] } }));
    });
}

function pedirMotivo() {
    return new Promise(resolve => {
        let r = null;
        const h = abrirHoja({
            titulo: "¿Anular esta venta?",
            ancho: "hoja-chica",
            cuerpo: `<p class="texto-confirmar">Los productos vuelven al stock y el dinero sale de la caja.</p>
                <label class="campo"><span>Motivo (opcional)</span><input type="text" maxlength="200" placeholder="Ej.: el cliente devolvió el producto"></label>`,
            pie: `<button class="btn btn-sec" data-cerrar>Volver</button><button class="btn btn-peligro-lleno" data-si>Sí, anular</button>`,
            alCerrar: () => resolve(r)
        });
        h.pie.querySelector("[data-si]").onclick = () => { r = h.cuerpo.querySelector("input").value.trim(); h.cerrar(); };
    });
}

// ---------------------------------------------------------------------
// Nueva venta
// ---------------------------------------------------------------------
export async function nuevaVenta(ctx, productoInicial = null) {
    const lineas = [];
    const h = abrirHoja({
        titulo: "Nueva venta",
        ancho: "hoja-ancha",
        cuerpo: `
            <form id="formVenta" class="form" novalidate>
                <div class="lineas" id="lineas"></div>
                <button type="button" class="btn btn-sec btn-bloque" data-agregar>${icono("plus")}Agregar producto</button>
                <hr class="separador">
                <div class="campo"><span>¿Cómo pagó?</span>${chips("metodo_pago", METODOS, "efectivo")}</div>
                <div class="campo"><span>¿Por dónde compró?</span>${chips("canal", CANALES, "tienda")}</div>
                <label class="campo"><span>Descuento (opcional)</span>
                    <div class="con-prefijo"><b>S/</b><input type="text" inputmode="decimal" name="descuento" placeholder="0.00"></div></label>
                <details class="mas-datos">
                    <summary class="enlace">+ Datos del cliente y otra fecha (opcional)</summary>
                    <div class="form mt">
                        <div class="fila">
                            <label class="campo"><span>Nombre del cliente</span><input type="text" name="cliente_nombre" maxlength="120" autocomplete="off"></label>
                            <label class="campo"><span>Celular</span><input type="tel" name="cliente_celular" maxlength="20" inputmode="tel" placeholder="9XX XXX XXX"></label>
                        </div>
                        <div class="fila">
                            <label class="campo"><span>Fecha de la venta</span><input type="date" name="fecha" value="${hoyLima()}" max="${hoyLima()}"></label>
                            <label class="campo"><span>Notas</span><input type="text" name="notas" maxlength="300"></label>
                        </div>
                    </div>
                </details>
                <div class="resumen-total"><span>Total a cobrar</span><strong id="totalVenta">S/ 0.00</strong></div>
                <p class="form-error" hidden></p>
            </form>`,
        pie: `<button class="btn btn-pri btn-grande" type="submit" form="formVenta">${icono("check")}Registrar venta</button>`
    });

    const form = h.hoja.querySelector("#formVenta");
    const cajaLineas = form.querySelector("#lineas");
    const err = form.querySelector(".form-error");

    const total = () => {
        const sub = lineas.reduce((a, l) => a + l.cantidad * l.precio, 0);
        const d = num(form.descuento.value) || 0;
        return { sub, desc: d, total: Math.max(sub - d, 0) };
    };
    const refrescarTotal = () => { form.querySelector("#totalVenta").textContent = soles(total().total); };

    const pintar = () => {
        cajaLineas.innerHTML = lineas.length ? lineas.map((l, i) => `
            <div class="linea" data-i="${i}">
                <div class="linea-cab">
                    ${fotoProducto(l.p.foto_url, l.p.nombre, "foto-chica")}
                    <div class="item-cuerpo"><span class="item-titulo">${esc(l.p.nombre)}</span>
                        <span class="item-sub">${l.p.stock} en stock</span></div>
                    <button type="button" class="btn-icono" data-quitar aria-label="Quitar">${icono("cerrar")}</button>
                </div>
                <div class="linea-controles">
                    <div class="campo"><span>Cantidad</span>${contador("cantidad", l.cantidad, 1, l.p.stock)}</div>
                    <label class="campo"><span>Precio c/u</span>
                        <div class="con-prefijo"><b>S/</b><input type="text" inputmode="decimal" name="precio" value="${l.precio.toFixed(2)}"></div></label>
                </div>
            </div>`).join("")
            : `<div class="caja-info">Toca “Agregar producto” para elegir lo que se vendió.</div>`;
        refrescarTotal();
    };

    const agregar = p => {
        if (!p) return;
        const ya = lineas.find(l => l.p.id === p.id);
        if (ya) ya.cantidad = Math.min(ya.cantidad + 1, p.stock);
        else lineas.push({ p, cantidad: 1, precio: Number(p.precio_venta) });
        pintar();
    };

    form.querySelector("[data-agregar]").addEventListener("click", async () => agregar(await elegirProducto({ soloConStock: true })));
    activarContadores(cajaLineas, input => {
        const i = Number(input.closest("[data-i]").dataset.i);
        lineas[i].cantidad = parseInt(input.value, 10) || 1;
        refrescarTotal();
    });
    cajaLineas.addEventListener("input", e => {
        const fila = e.target.closest("[data-i]");
        if (!fila) return;
        const l = lineas[Number(fila.dataset.i)];
        if (e.target.name === "cantidad") l.cantidad = Math.max(1, Math.min(l.p.stock, parseInt(e.target.value, 10) || 1));
        if (e.target.name === "precio") l.precio = Math.max(0, num(e.target.value) || 0);
        refrescarTotal();
    });
    cajaLineas.addEventListener("click", e => {
        if (!e.target.closest("[data-quitar]")) return;
        lineas.splice(Number(e.target.closest("[data-i]").dataset.i), 1);
        pintar();
    });
    form.descuento.addEventListener("input", refrescarTotal);

    form.addEventListener("submit", async e => {
        e.preventDefault();
        err.hidden = true;
        const t = total();
        const fallo = msg => { err.textContent = msg; err.hidden = false; err.scrollIntoView({ behavior: "smooth", block: "center" }); };
        if (!lineas.length) return fallo("Agrega al menos un producto.");
        if (lineas.some(l => l.cantidad > l.p.stock)) return fallo("Hay más unidades que el stock disponible.");
        if (t.desc < 0 || t.desc > t.sub) return fallo("El descuento no puede ser mayor que el total.");
        const fd = new FormData(form);
        const payload = {
            items: lineas.map(l => ({ producto_id: l.p.id, cantidad: l.cantidad, precio_unit: l.precio })),
            descuento: t.desc,
            metodo_pago: fd.get("metodo_pago"),
            canal: fd.get("canal"),
            cliente_nombre: fd.get("cliente_nombre"),
            cliente_celular: fd.get("cliente_celular"),
            fecha: fd.get("fecha"),
            notas: fd.get("notas")
        };
        await conCarga(h.pie.querySelector("button"), async () => {
            const { data: ventaId, error } = await sb.rpc("registrar_venta", { p: payload });
            if (error) return fallo(textoError(error));
            aviso(`Venta registrada · ${soles(t.total)}`, "ok", { deshacer: ventaId ? async () => {
                const { error: er } = await sb.rpc("anular_venta", { p_venta_id: ventaId, p_motivo: "Registrada por error" });
                if (er) throw er;
                aviso("Listo, la venta se anuló y el stock volvió.");
                window.dispatchEvent(new CustomEvent("emtri:cambio", { detail: { invalidar: ["productos"] } }));
            } : undefined });
            h.cerrar();
            window.dispatchEvent(new CustomEvent("emtri:cambio", { detail: { invalidar: ["productos"] } }));
        });
    });

    pintar();
    if (productoInicial) agregar(productoInicial);
    else agregar(await elegirProducto({ titulo: "¿Qué se vendió?", soloConStock: true }));
}
