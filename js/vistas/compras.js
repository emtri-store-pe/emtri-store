import {
    sb, esc, soles, monto, fecha, fechaCorta, hoyLima, num, aviso, textoError, abrirHoja, confirmar,
    conCarga, cerrarTodasLasHojas, chips, vacio, fotoProducto, sumarMeses, ESTADO_COMPRA, MONEDAS, SIMBOLO, METODOS
} from "../util.js";
import { icono } from "../iconos.js";
import { pintarQuien } from "../equipo.js";
import * as datos from "../datos.js";
import { elegirProducto, contador, activarContadores } from "../selector.js";

let pestana = "abiertas";
const COLOR = { pedido: "gris", en_transito: "naranja", recibido: "verde", cancelado: "rojo" };

export async function mostrar(cont, ctx) {
    const [{ data: compras, error }, proveedores] = await Promise.all([
        sb.from("compras").select("*, proveedores(nombre), compra_items(cantidad, costo_unit, productos(nombre, foto_url))")
            .order("fecha", { ascending: false }).order("creado", { ascending: false }).limit(500),
        datos.proveedores(true)
    ]);
    if (error) throw error;
    const hoy = hoyLima();
    const abiertas = compras.filter(c => ["pedido", "en_transito"].includes(c.estado));
    const cerradas = compras.filter(c => !["pedido", "en_transito"].includes(c.estado));
    const enCamino = abiertas.reduce((a, c) => a + Number(c.total_pen), 0);

    cont.innerHTML = `
        <div class="barra-acciones entre">
            <div class="filtros" style="margin:0;padding:0">
                <button class="filtro ${pestana === "abiertas" ? "activo" : ""}" data-pestana="abiertas">Por llegar<span class="n">${abiertas.length}</span></button>
                <button class="filtro ${pestana === "cerradas" ? "activo" : ""}" data-pestana="cerradas">Historial</button>
                <button class="filtro ${pestana === "proveedores" ? "activo" : ""}" data-pestana="proveedores">Proveedores<span class="n">${proveedores.length}</span></button>
            </div>
            ${pestana === "proveedores"
                ? `<button class="btn btn-pri" data-nuevo-prov>${icono("plus")}Nuevo proveedor</button>`
                : `<button class="btn btn-pri" data-nueva>${icono("plus")}Nueva compra</button>`}
        </div>
        <div id="contenido"></div>`;

    const c = cont.querySelector("#contenido");
    if (pestana === "proveedores") {
        c.innerHTML = proveedores.length ? `<div class="lista">${proveedores.map(p => `
            <button class="item" data-prov="${p.id}">
                <div class="foto foto-vacia foto-chica">${esc(p.nombre.charAt(0).toUpperCase())}</div>
                <div class="item-cuerpo"><span class="item-titulo">${esc(p.nombre)}</span>
                    <span class="item-sub">${esc([p.pais, p.contacto].filter(Boolean).join(" · ") || "Sin datos de contacto")}</span></div>
                <div class="item-fin">${p.activo ? "" : `<span class="etq etq-gris">Inactivo</span>`}${p.es_ejemplo ? `<span class="etq etq-ejemplo">Ejemplo</span>` : ""}</div>
            </button>`).join("")}</div>`
            : vacio("compras", "Sin proveedores", "Agrega a quién le compras (tiendas de Japón, mayoristas, etc.).");
    } else {
        const lista = pestana === "abiertas" ? abiertas : cerradas;
        c.innerHTML = `
            ${pestana === "abiertas" && abiertas.length ? `<p class="texto-2">Mercadería en camino por <strong>${soles(enCamino)}</strong>.</p>` : ""}
            ${lista.length ? `<div class="lista">${lista.map(x => itemCompra(x, hoy)).join("")}</div>`
                : vacio("compras", pestana === "abiertas" ? "No hay compras por llegar" : "Aún no hay compras cerradas",
                    pestana === "abiertas" ? "Registra lo que pides a tus proveedores para seguir el envío y sumar stock al recibirlo." : "")}`;
    }

    cont.addEventListener("click", async e => {
        const p = e.target.closest("[data-pestana]");
        if (p) { pestana = p.dataset.pestana; return ctx.recargar(); }
        if (e.target.closest("[data-nueva]")) return nuevaCompra();
        if (e.target.closest("[data-nuevo-prov]")) { if (await formularioProveedor(null)) ctx.recargar(); return; }
        const pv = e.target.closest("[data-prov]");
        if (pv) { if (await formularioProveedor(proveedores.find(x => String(x.id) === pv.dataset.prov))) ctx.recargar(); return; }
        const it = e.target.closest("[data-compra]");
        if (it) detalleCompra(compras.find(x => String(x.id) === it.dataset.compra));
    });
}

function titulo(c) {
    const items = c.compra_items || [];
    const n = items.reduce((a, i) => a + i.cantidad, 0);
    const primero = items[0]?.productos?.nombre || "Productos";
    return items.length > 1 ? `${primero} y ${items.length - 1} más` : `${n > 1 ? n + " × " : ""}${primero}`;
}

function atrasada(c, hoy) {
    return ["pedido", "en_transito"].includes(c.estado) && c.fecha_estimada && c.fecha_estimada < hoy;
}

function itemCompra(c, hoy) {
    const primero = c.compra_items?.[0]?.productos;
    const atr = atrasada(c, hoy);
    return `<button class="item" data-compra="${c.id}">
        ${fotoProducto(primero?.foto_url, primero?.nombre, "foto-chica")}
        <div class="item-cuerpo">
            <span class="item-titulo">${esc(titulo(c))}</span>
            <span class="item-sub">${esc(c.proveedores?.nombre || "Proveedor")} · pedido ${fechaCorta(c.fecha)}${c.fecha_estimada && ["pedido", "en_transito"].includes(c.estado) ? ` · llega ${fechaCorta(c.fecha_estimada)}` : ""}</span>
        </div>
        <div class="item-fin">
            <span class="item-monto">${soles(c.total_pen)}</span>
            ${atr ? `<span class="etq etq-rojo">Atrasada</span>` : `<span class="etq etq-${COLOR[c.estado]}">${ESTADO_COMPRA[c.estado]}</span>`}
            ${c.es_ejemplo ? `<span class="etq etq-ejemplo">Ejemplo</span>` : ""}
        </div>
    </button>`;
}

function detalleCompra(c) {
    if (!c) return;
    const abierta = ["pedido", "en_transito"].includes(c.estado);
    const unidades = (c.compra_items || []).reduce((a, i) => a + i.cantidad, 0);
    const h = abrirHoja({
        titulo: "Compra a proveedor",
        cuerpo: `
            <div class="flex entre"><h3>${esc(c.proveedores?.nombre || "Proveedor")}</h3>
                ${atrasada(c, hoyLima()) ? `<span class="etq etq-rojo">Atrasada</span>` : `<span class="etq etq-${COLOR[c.estado]}">${ESTADO_COMPRA[c.estado]}</span>`}</div>
            <div class="lista">
                ${(c.compra_items || []).map(i => `
                    <div class="item">
                        ${fotoProducto(i.productos?.foto_url, i.productos?.nombre, "foto-chica")}
                        <div class="item-cuerpo"><span class="item-titulo">${esc(i.productos?.nombre || "Producto")}</span>
                            <span class="item-sub">${i.cantidad} × ${monto(i.costo_unit, c.moneda)}</span></div>
                    </div>`).join("")}
            </div>
            <div class="lista-simple">
                <div><span>Total en soles</span><strong class="negrita">${soles(c.total_pen)}</strong></div>
                ${c.moneda !== "PEN" ? `<div><span>Tipo de cambio</span><strong>1 ${SIMBOLO[c.moneda]} = S/ ${Number(c.tipo_cambio)}</strong></div>` : ""}
                ${Number(c.envio_total) > 0 ? `<div><span>Envío / aduana</span><strong>${soles(c.envio_total)}</strong></div>` : ""}
                <div><span>Fecha del pedido</span><strong>${fecha(c.fecha)}</strong></div>
                <div><span>Llegada estimada</span><strong>${fecha(c.fecha_estimada)}</strong></div>
                ${c.recibido_el ? `<div><span>Recibido</span><strong>${fecha(c.recibido_el)}</strong></div>` : ""}
                <div><span>Tracking</span><strong>${esc(c.tracking || "—")}</strong></div>
                ${c.notas ? `<div><span>Notas</span><strong>${esc(c.notas)}</strong></div>` : ""}
            </div>
            ${abierta ? `<div class="acciones-detalle">
                <button class="btn btn-sec" data-editar>${icono("editar")}Tracking y fecha</button>
                ${c.estado === "en_transito" ? `<button class="btn btn-sec" data-volver>${icono("atras")}Volver a “Pedido”</button>` : ""}
                <button class="btn btn-peligro" data-cancelar>Cancelar compra</button>
            </div>` : ""}
            ${c.estado === "recibido" ? `<div class="acciones-detalle">
                <button class="btn btn-sec ancho" data-deshacer-recepcion>${icono("atras")}Me equivoqué: aún no llegó</button>
            </div>` : ""}
            <div data-quien></div>`,
        pie: abierta ? `
            ${c.estado === "pedido" ? `<button class="btn btn-sec" data-transito>${icono("compras")}Ya está en camino</button>` : ""}
            <button class="btn btn-pri" data-recibir>${icono("check")}Ya llegó: recibir</button>`
            : c.estado === "cancelado" ? `<button class="btn btn-pri btn-grande" data-reabrir>${icono("atras")}Reabrir compra</button>` : ""
    });
    pintarQuien(h.cuerpo.querySelector("[data-quien]"), "compras", c.id);

    const avisar = () => window.dispatchEvent(new CustomEvent("emtri:cambio", { detail: { invalidar: ["productos"] } }));
    const listo = (msg, deshacer) => { aviso(msg, "ok", { deshacer }); h.cerrar(); avisar(); };
    // Cada deshacer corre la acción contraria y vuelve a pintar.
    const contraria = (fn, msg) => async () => {
        const { error } = await fn();
        if (error) throw error;
        aviso(msg);
        cerrarTodasLasHojas();
        avisar();
    };
    const aEnCamino = contraria(() => sb.from("compras").update({ estado: "en_transito" }).eq("id", c.id), "Listo, la compra volvió a “En camino”.");
    const aPedido = contraria(() => sb.from("compras").update({ estado: "pedido" }).eq("id", c.id), "Listo, la compra volvió a “Pedido”.");
    h.hoja.addEventListener("click", async e => {
        const b = e.target.closest("button");
        if (!b) return;
        if (b.matches("[data-transito]")) {
            await conCarga(b, async () => {
                const { error } = await sb.from("compras").update({ estado: "en_transito" }).eq("id", c.id);
                if (error) return aviso(textoError(error), "error");
                listo("Compra marcada en camino.", aPedido);
            });
        }
        if (b.matches("[data-recibir]")) {
            if (!await confirmar(`Se sumarán ${unidades} unidades al stock y se actualizará el costo de cada producto.`, { titulo: "¿Recibir la compra?", si: "Sí, recibir" })) return;
            const { error } = await sb.rpc("recibir_compra", { p_compra_id: c.id });
            if (error) return aviso(textoError(error), "error");
            listo(`Compra recibida. Se sumaron ${unidades} unidades al stock.`,
                contraria(() => sb.rpc("deshacer_recepcion", { p_compra_id: c.id }), "Listo, se quitó del stock y la compra volvió a “En camino”."));
        }
        if (b.matches("[data-cancelar]")) {
            if (!await confirmar("La compra se cancelará y su pago se quitará de la caja.", { titulo: "¿Cancelar compra?", si: "Sí, cancelar", peligro: true })) return;
            const { error } = await sb.rpc("cancelar_compra", { p_compra_id: c.id });
            if (error) return aviso(textoError(error), "error");
            listo("Compra cancelada.", contraria(() => sb.rpc("reabrir_compra", { p_compra_id: c.id }), "Listo, la compra se reabrió."));
        }
        if (b.matches("[data-volver]")) {
            await conCarga(b, async () => {
                const { error } = await sb.from("compras").update({ estado: "pedido" }).eq("id", c.id);
                if (error) return aviso(textoError(error), "error");
                listo("La compra volvió a “Pedido”.", aEnCamino);
            });
        }
        if (b.matches("[data-deshacer-recepcion]")) {
            if (!await confirmar(`Se quitarán del stock las ${unidades} unidades que sumó esta compra y el costo de cada producto volverá al anterior. La compra quedará “En camino”.`,
                { titulo: "¿Deshacer la recepción?", si: "Sí, deshacer" })) return;
            const { error } = await sb.rpc("deshacer_recepcion", { p_compra_id: c.id });
            if (error) return aviso(textoError(error), "error");
            listo("Listo. La compra volvió a “En camino” y el stock se corrigió.");
        }
        if (b.matches("[data-reabrir]")) {
            await conCarga(b, async () => {
                const { data, error } = await sb.rpc("reabrir_compra", { p_compra_id: c.id });
                if (error) return aviso(textoError(error), "error");
                listo(`Compra reabierta: “${ESTADO_COMPRA[data] || data}”. Su pago volvió a la caja.`);
            });
        }
        if (b.matches("[data-editar]")) { h.cerrar(); editarSeguimiento(c); }
    });
}

function editarSeguimiento(c) {
    const h = abrirHoja({
        titulo: "Seguimiento del envío",
        ancho: "hoja-chica",
        cuerpo: `<form class="form" id="formSeg">
            <label class="campo"><span>Código de tracking</span><input type="text" name="tracking" maxlength="80" value="${esc(c.tracking || "")}"></label>
            <label class="campo"><span>Llegada estimada</span><input type="date" name="fecha_estimada" value="${esc(c.fecha_estimada || "")}"></label>
            <label class="campo"><span>Notas</span><textarea name="notas" maxlength="500">${esc(c.notas || "")}</textarea></label>
        </form>`,
        pie: `<button class="btn btn-pri" type="submit" form="formSeg">Guardar</button>`
    });
    h.hoja.querySelector("#formSeg").addEventListener("submit", async e => {
        e.preventDefault();
        const f = e.target;
        await conCarga(h.pie.querySelector("button"), async () => {
            const { error } = await sb.from("compras").update({
                tracking: f.tracking.value.trim() || null, fecha_estimada: f.fecha_estimada.value || null, notas: f.notas.value.trim() || null
            }).eq("id", c.id);
            if (error) return aviso(textoError(error), "error");
            aviso("Guardado.");
            h.cerrar();
            window.dispatchEvent(new CustomEvent("emtri:cambio"));
        });
    });
}

// ---------------------------------------------------------------------
// Nueva compra
// ---------------------------------------------------------------------
async function nuevaCompra() {
    const proveedores = (await datos.proveedores()).filter(p => p.activo);
    const lineas = [];
    const estimada = sumarMeses(hoyLima(), 3);
    const h = abrirHoja({
        titulo: "Nueva compra a proveedor",
        ancho: "hoja-ancha",
        cuerpo: `<form class="form" id="formCompra" novalidate>
            <label class="campo"><span>Proveedor</span>
                <select name="proveedor_id">
                    <option value="">Sin especificar</option>
                    ${proveedores.map(p => `<option value="${p.id}">${esc(p.nombre)}</option>`).join("")}
                    <option value="__nuevo">+ Agregar proveedor nuevo…</option>
                </select></label>
            <div class="campo"><span>Moneda de la compra</span>${chips("moneda", MONEDAS, "JPY")}</div>
            <label class="campo" data-tc><span>Tipo de cambio a soles</span>
                <input type="text" inputmode="decimal" name="tipo_cambio" placeholder="Ej.: 0.025"><small data-tc-ayuda></small></label>
            <div class="lineas" id="lineasCompra"></div>
            <div class="flex">
                <button type="button" class="btn btn-sec" data-agregar>${icono("plus")}Agregar producto</button>
                <button type="button" class="btn btn-sec" data-crear>${icono("productos")}Crear producto nuevo</button>
            </div>
            <label class="campo"><span>Envío / courier / aduana total (en soles)</span>
                <div class="con-prefijo"><b>S/</b><input type="text" inputmode="decimal" name="envio_total" placeholder="0.00"></div>
                <small>Se reparte entre todas las unidades para calcular el costo real.</small></label>
            <div class="fila">
                <label class="campo"><span>Fecha del pedido</span><input type="date" name="fecha" value="${hoyLima()}" max="${hoyLima()}"></label>
                <label class="campo"><span>Llegada estimada</span><input type="date" name="fecha_estimada" value="${estimada}"></label>
            </div>
            <div class="fila">
                <label class="campo"><span>Tracking (si ya lo tienes)</span><input type="text" name="tracking" maxlength="80"></label>
                <label class="campo"><span>¿Cómo pagaste?</span>
                    <select name="metodo_pago">${Object.entries(METODOS).map(([k, v]) => `<option value="${k}" ${k === "transferencia" ? "selected" : ""}>${v}</option>`).join("")}</select></label>
            </div>
            <label class="interruptor"><span><strong>Ya lo pagué</strong><br><small class="ayuda">Se registra como salida de dinero en Caja</small></span><input type="checkbox" name="registrar_pago" checked></label>
            <label class="campo"><span>Notas</span><input type="text" name="notas" maxlength="300"></label>
            <div class="resumen-total"><span>Total en soles</span><strong id="totalCompra">S/ 0.00</strong></div>
            <p class="form-error" hidden></p>
        </form>`,
        pie: `<button class="btn btn-pri btn-grande" type="submit" form="formCompra">Guardar compra</button>`
    });
    const form = h.hoja.querySelector("#formCompra");
    const caja = form.querySelector("#lineasCompra");
    const err = form.querySelector(".form-error");
    const moneda = () => form.querySelector("[name=moneda]:checked").value;
    const tc = () => moneda() === "PEN" ? 1 : (num(form.tipo_cambio.value) || 0);

    const totalPen = () => lineas.reduce((a, l) => a + l.cantidad * l.costo * tc(), 0) + (num(form.envio_total.value) || 0);
    const refrescar = () => {
        const m = moneda();
        form.querySelector("[data-tc]").hidden = m === "PEN";
        form.querySelector("[data-tc-ayuda]").textContent = m === "USD" ? "1 dólar = ? soles" : "1 yen = ? soles (ej.: 0.025)";
        caja.querySelectorAll("[data-simbolo]").forEach(b => { b.textContent = SIMBOLO[m]; });
        form.querySelector("#totalCompra").textContent = soles(totalPen());
    };
    const pintar = () => {
        caja.innerHTML = lineas.length ? lineas.map((l, i) => `
            <div class="linea" data-i="${i}">
                <div class="linea-cab">
                    ${fotoProducto(l.p.foto_url, l.p.nombre, "foto-chica")}
                    <div class="item-cuerpo"><span class="item-titulo">${esc(l.p.nombre)}</span><span class="item-sub">Ahora hay ${l.p.stock}</span></div>
                    <button type="button" class="btn-icono" data-quitar aria-label="Quitar">${icono("cerrar")}</button>
                </div>
                <div class="linea-controles">
                    <div class="campo"><span>Cantidad</span>${contador("cantidad", l.cantidad, 1, 9999)}</div>
                    <label class="campo"><span>Costo c/u</span>
                        <div class="con-prefijo"><b data-simbolo>${SIMBOLO[moneda()]}</b><input type="text" inputmode="decimal" name="costo" value="${l.costo || ""}" placeholder="0"></div></label>
                </div>
            </div>`).join("") : `<div class="caja-info">Agrega los productos que pediste. Si es un producto nuevo, créalo primero con “Crear producto nuevo”.</div>`;
        refrescar();
    };
    const agregar = p => {
        if (!p || lineas.some(l => l.p.id === p.id)) return;
        lineas.push({ p, cantidad: 1, costo: p.moneda_costo === moneda() ? Number(p.costo_origen) : 0 });
        pintar();
    };

    form.querySelector("[data-agregar]").onclick = async () => agregar(await elegirProducto({ titulo: "¿Qué producto pediste?" }));
    form.querySelector("[data-crear]").onclick = async () => {
        const { formularioProducto } = await import("./productos.js");
        formularioProducto(null, async creado => {
            const lista = await datos.productos(true);
            agregar(lista.find(p => p.id === creado.id) || creado);
        });
    };
    activarContadores(caja, input => { lineas[Number(input.closest("[data-i]").dataset.i)].cantidad = parseInt(input.value, 10) || 1; refrescar(); });
    caja.addEventListener("input", e => {
        const f = e.target.closest("[data-i]");
        if (!f) return;
        const l = lineas[Number(f.dataset.i)];
        if (e.target.name === "cantidad") l.cantidad = Math.max(1, parseInt(e.target.value, 10) || 1);
        if (e.target.name === "costo") l.costo = Math.max(0, num(e.target.value) || 0);
        refrescar();
    });
    caja.addEventListener("click", e => {
        if (!e.target.closest("[data-quitar]")) return;
        lineas.splice(Number(e.target.closest("[data-i]").dataset.i), 1);
        pintar();
    });
    form.addEventListener("input", e => { if (!caja.contains(e.target)) refrescar(); });
    form.addEventListener("change", refrescar);
    form.proveedor_id.addEventListener("change", async () => {
        if (form.proveedor_id.value !== "__nuevo") return;
        const nuevo = await formularioProveedor(null);
        if (nuevo) form.proveedor_id.insertBefore(new Option(nuevo.nombre, nuevo.id, true, true), form.proveedor_id.lastElementChild);
        else form.proveedor_id.value = "";
    });

    form.addEventListener("submit", async e => {
        e.preventDefault();
        err.hidden = true;
        const fallo = msg => { err.textContent = msg; err.hidden = false; err.scrollIntoView({ behavior: "smooth", block: "center" }); };
        if (!lineas.length) return fallo("Agrega al menos un producto.");
        if (moneda() !== "PEN" && !(num(form.tipo_cambio.value) > 0)) return fallo("Escribe el tipo de cambio.");
        const prov = form.proveedor_id.value;
        const payload = {
            proveedor_id: prov && prov !== "__nuevo" ? Number(prov) : null,
            moneda: moneda(),
            tipo_cambio: tc(),
            envio_total: num(form.envio_total.value) || 0,
            fecha: form.fecha.value,
            fecha_estimada: form.fecha_estimada.value || null,
            tracking: form.tracking.value,
            estado: form.tracking.value.trim() ? "en_transito" : "pedido",
            metodo_pago: form.metodo_pago.value,
            registrar_pago: form.registrar_pago.checked,
            notas: form.notas.value,
            items: lineas.map(l => ({ producto_id: l.p.id, cantidad: l.cantidad, costo_unit: l.costo }))
        };
        await conCarga(h.pie.querySelector("button"), async () => {
            const { error } = await sb.rpc("registrar_compra", { p: payload });
            if (error) return fallo(textoError(error));
            aviso("Compra guardada. Cuando llegue, toca “Ya llegó: recibir”.");
            h.cerrar();
            pestana = "abiertas";
            window.dispatchEvent(new CustomEvent("emtri:cambio"));
        });
    });
    pintar();
}

// ---------------------------------------------------------------------
// Proveedores
// ---------------------------------------------------------------------
export function formularioProveedor(p) {
    const nuevo = !p;
    p = p || { activo: true };
    return new Promise(resolve => {
        let resultado = null;
        const h = abrirHoja({
            titulo: nuevo ? "Nuevo proveedor" : "Editar proveedor",
            cuerpo: `<form class="form" id="formProv" novalidate>
                <label class="campo"><span>Nombre *</span><input type="text" name="nombre" maxlength="120" required value="${esc(p.nombre || "")}" placeholder="Ej.: AmiAmi, Mandarake, mayorista Lima"></label>
                <div class="fila">
                    <label class="campo"><span>País</span><input type="text" name="pais" maxlength="60" value="${esc(p.pais || "")}" placeholder="Japón"></label>
                    <label class="campo"><span>Contacto</span><input type="text" name="contacto" maxlength="120" value="${esc(p.contacto || "")}" placeholder="Web, correo o celular"></label>
                </div>
                <label class="campo"><span>Notas</span><textarea name="notas" maxlength="500">${esc(p.notas || "")}</textarea></label>
                ${nuevo ? "" : `<label class="interruptor"><span><strong>Proveedor activo</strong></span><input type="checkbox" name="activo" ${p.activo ? "checked" : ""}></label>`}
                <p class="form-error" hidden></p>
            </form>`,
            pie: `<button class="btn btn-pri btn-grande" type="submit" form="formProv">Guardar</button>`,
            alCerrar: () => resolve(resultado)
        });
        const form = h.hoja.querySelector("#formProv");
        form.addEventListener("submit", async e => {
            e.preventDefault();
            const err = form.querySelector(".form-error");
            const fila = { nombre: form.nombre.value.trim(), pais: form.pais.value.trim() || null, contacto: form.contacto.value.trim() || null, notas: form.notas.value.trim() || null };
            if (!nuevo) fila.activo = form.activo.checked;
            if (!fila.nombre) { err.textContent = "Escribe el nombre."; err.hidden = false; return; }
            await conCarga(h.pie.querySelector("button"), async () => {
                const q = nuevo ? sb.from("proveedores").insert(fila).select().single() : sb.from("proveedores").update(fila).eq("id", p.id).select().single();
                const { data, error } = await q;
                if (error) { err.textContent = textoError(error); err.hidden = false; return; }
                datos.invalidar("proveedores", "productos");
                aviso("Proveedor guardado.");
                resultado = data;
                h.cerrar();
            });
        });
    });
}
