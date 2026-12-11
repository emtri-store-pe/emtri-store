import {
    sb, esc, soles, solesHtml, monto, pct, num, aviso, textoError, abrirHoja, confirmar, conCarga,
    vacio, fotoProducto, controlFoto, debounce, chips, MONEDAS, SIMBOLO
} from "../util.js";
import { icono } from "../iconos.js";
import { pintarQuien } from "../equipo.js";
import * as datos from "../datos.js";

let filtro = "todos";
let busqueda = "";

export async function mostrar(cont, ctx) {
    const [productos, categorias] = await Promise.all([datos.productos(true), datos.categorias()]);
    const activos = productos.filter(p => p.activo);
    const cuenta = {
        todos: activos.length,
        bajo: activos.filter(p => p.estado_stock === "bajo").length,
        agotado: activos.filter(p => p.estado_stock === "agotado").length,
        ocultos: productos.length - activos.length
    };
    const valor = activos.reduce((a, p) => a + p.stock * Number(p.costo_unit), 0);
    const unidades = activos.reduce((a, p) => a + p.stock, 0);

    cont.innerHTML = `
        <div class="barra-acciones">
            <label class="buscador">${icono("buscar")}
                <input type="search" id="buscarProducto" placeholder="Buscar producto o franquicia" value="${esc(busqueda)}" aria-label="Buscar"></label>
            <button class="btn btn-pri" data-nuevo>${icono("plus")}Agregar producto</button>
        </div>
        <div class="filtros" role="tablist">
            ${[["todos", "Todos"], ["bajo", "Stock bajo"], ["agotado", "Agotados"]].map(([k, t]) =>
                `<button class="filtro ${filtro === k ? "activo" : ""}" data-filtro="${k}">${t}<span class="n">${cuenta[k]}</span></button>`).join("")}
            ${categorias.map(c => `<button class="filtro ${filtro === "c" + c.id ? "activo" : ""}" data-filtro="c${c.id}">${esc(c.nombre)}</button>`).join("")}
            ${cuenta.ocultos ? `<button class="filtro ${filtro === "ocultos" ? "activo" : ""}" data-filtro="ocultos">Ocultos<span class="n">${cuenta.ocultos}</span></button>` : ""}
        </div>
        <p class="texto-2">${unidades} unidades en almacén · valorizado en <strong>${soles(valor)}</strong> (a costo)</p>
        <div id="gridProductos"></div>`;

    const grid = cont.querySelector("#gridProductos");
    const pintar = () => {
        const t = busqueda.trim().toLowerCase();
        const lista = productos.filter(p => {
            if (filtro === "ocultos") { if (p.activo) return false; }
            else if (!p.activo) return false;
            if (filtro === "bajo" && p.estado_stock !== "bajo") return false;
            if (filtro === "agotado" && p.estado_stock !== "agotado") return false;
            if (filtro.startsWith("c") && String(p.categoria_id) !== filtro.slice(1)) return false;
            return !t || `${p.nombre} ${p.franquicia || ""}`.toLowerCase().includes(t);
        });
        grid.innerHTML = lista.length ? `<div class="productos">${lista.map(tarjeta).join("")}</div>`
            : productos.length ? vacio("buscar", "No hay productos con ese filtro")
            : vacio("productos", "Aún no hay productos", "Agrega tu primer producto para empezar a controlar tu stock.",
                `<button class="btn btn-pri" data-nuevo>${icono("plus")}Agregar producto</button>`);
    };
    pintar();

    cont.querySelector("#buscarProducto").addEventListener("input", debounce(e => { busqueda = e.target.value; pintar(); }, 150));
    cont.addEventListener("click", e => {
        const f = e.target.closest("[data-filtro]");
        if (f) {
            filtro = f.dataset.filtro;
            cont.querySelectorAll("[data-filtro]").forEach(b => b.classList.toggle("activo", b === f));
            return pintar();
        }
        if (e.target.closest("[data-nuevo]")) return formularioProducto(null);
        const p = e.target.closest("[data-producto]");
        if (p) detalleProducto(productos.find(x => String(x.id) === p.dataset.producto), ctx);
    });
}

function etiquetaStock(p) {
    if (p.estado_stock === "agotado") return `<span class="etq etq-rojo">Agotado</span>`;
    if (p.estado_stock === "bajo") return `<span class="etq etq-ambar">Quedan ${p.stock}</span>`;
    return `<span class="etq etq-verde">${p.stock} en stock</span>`;
}

function tarjeta(p) {
    return `<button class="producto ${p.activo ? "" : "inactivo"}" data-producto="${p.id}">
        ${p.es_ejemplo ? `<span class="etq etq-ejemplo">Ejemplo</span>` : ""}
        ${fotoProducto(p.foto_url, p.nombre)}
        <div class="producto-info">
            <span class="producto-nombre">${esc(p.nombre)}</span>
            <span class="producto-precio">${solesHtml(p.precio_venta)}</span>
            <div class="producto-pie">${etiquetaStock(p)}${p.margen_pct !== null ? `<small class="texto-2">Margen ${pct(p.margen_pct)}</small>` : ""}</div>
        </div>
    </button>`;
}

function detalleProducto(p, ctx) {
    if (!p) return;
    const h = abrirHoja({
        titulo: p.nombre,
        cuerpo: `
            <div class="detalle-cab">
                ${fotoProducto(p.foto_url, p.nombre)}
                <div class="grid">
                    <h3>${soles(p.precio_venta)}</h3>
                    <div class="flex">${etiquetaStock(p)}${p.activo ? "" : `<span class="etq etq-gris">Oculto</span>`}${p.es_ejemplo ? `<span class="etq etq-ejemplo">Ejemplo</span>` : ""}</div>
                </div>
            </div>
            <div class="cifras">
                <div class="cifra"><small>Te cuesta</small><strong>${solesHtml(p.costo_unit)}</strong></div>
                <div class="cifra"><small>Ganas</small><strong class="${p.ganancia_unit < 0 ? "texto-rojo" : "texto-verde"}">${solesHtml(p.ganancia_unit)}</strong></div>
                <div class="cifra"><small>Margen</small><strong>${pct(p.margen_pct)}</strong></div>
            </div>
            <div class="lista-simple">
                <div><span>Categoría</span><strong>${esc(p.categoria || "—")}</strong></div>
                ${p.franquicia ? `<div><span>Franquicia</span><strong>${esc(p.franquicia)}</strong></div>` : ""}
                <div><span>Proveedor</span><strong>${esc(p.proveedor || "Local / propio")}</strong></div>
                <div><span>Costo de origen</span><strong>${monto(p.costo_origen, p.moneda_costo)}${p.moneda_costo !== "PEN" ? ` × ${Number(p.tipo_cambio)}` : ""}</strong></div>
                ${Number(p.envio_unit) > 0 ? `<div><span>Envío por unidad</span><strong>${soles(p.envio_unit)}</strong></div>` : ""}
                <div><span>Stock mínimo</span><strong>${p.stock_minimo}</strong></div>
                ${p.notas ? `<div><span>Notas</span><strong>${esc(p.notas)}</strong></div>` : ""}
            </div>
            <div class="acciones-detalle">
                <button class="btn btn-sec" data-stock>${icono("productos")}Ajustar stock</button>
                <button class="btn btn-sec" data-editar>${icono("editar")}Editar</button>
            </div>
            <div data-quien></div>`,
        pie: p.activo && p.stock > 0 ? `<button class="btn btn-pri btn-grande" data-vender>${icono("ventas")}Vender este producto</button>` : ""
    });
    pintarQuien(h.cuerpo.querySelector("[data-quien]"), "productos", p.id);
    h.hoja.addEventListener("click", async e => {
        if (e.target.closest("[data-editar]")) { h.cerrar(); formularioProducto(p); }
        if (e.target.closest("[data-stock]")) { h.cerrar(); ajustarStock(p); }
        if (e.target.closest("[data-vender]")) {
            h.cerrar();
            const m = await import("./ventas.js");
            m.nuevaVenta(ctx, p);
        }
    });
}

function ajustarStock(p) {
    const h = abrirHoja({
        titulo: "Ajustar stock",
        ancho: "hoja-chica",
        cuerpo: `<form class="form" id="formStock">
            <p class="texto-2">${esc(p.nombre)}</p>
            <div class="caja-info">Úsalo para corregir el conteo del almacén. Las ventas y compras ya mueven el stock solas.</div>
            <label class="campo"><span>Unidades que hay ahora</span><input type="number" name="stock" min="0" step="1" inputmode="numeric" value="${p.stock}" required></label>
        </form>`,
        pie: `<button class="btn btn-pri" type="submit" form="formStock">Guardar</button>`
    });
    h.hoja.querySelector("#formStock").addEventListener("submit", async e => {
        e.preventDefault();
        const v = parseInt(e.target.stock.value, 10);
        if (!Number.isInteger(v) || v < 0) return aviso("Escribe un número entero (0 o más).", "error");
        await conCarga(h.pie.querySelector("button"), async () => {
            const { error } = await sb.from("productos").update({ stock: v }).eq("id", p.id);
            if (error) return aviso(textoError(error), "error");
            aviso("Stock actualizado.");
            h.cerrar();
            window.dispatchEvent(new CustomEvent("emtri:cambio", { detail: { invalidar: ["productos"] } }));
        });
    });
}

export async function formularioProducto(p, alGuardar) {
    const [categorias, proveedores, productos] = await Promise.all([datos.categorias(), datos.proveedores(), datos.productos()]);
    const franquicias = [...new Set(productos.map(x => x.franquicia).filter(Boolean))].sort();
    const nuevo = !p;
    p = p || { moneda_costo: "PEN", tipo_cambio: 1, costo_origen: "", envio_unit: "", precio_venta: "", stock: 0, stock_minimo: 1, activo: true, categoria_id: categorias[0]?.id };
    const fotoUrl = p.foto_url || "";

    const h = abrirHoja({
        titulo: nuevo ? "Agregar producto" : "Editar producto",
        ancho: "hoja-ancha",
        cuerpo: `
        <form id="formProducto" class="form" novalidate>
            <label class="subir-foto">
                <span class="foto-previa">${fotoProducto(fotoUrl, p.nombre || "?")}</span>
                <span><strong>${icono("camara")} ${fotoUrl ? "Cambiar foto" : "Subir foto"}</strong><small class="ayuda">Desde la galería o la cámara</small></span>
                <input type="file" accept="image/*" name="foto">
            </label>
            <label class="campo"><span>Nombre del producto *</span>
                <input type="text" name="nombre" maxlength="160" required value="${esc(p.nombre || "")}" placeholder="Ej.: Figura Nezuko Kamado — Banpresto"></label>
            <div class="fila">
                <label class="campo"><span>Categoría</span>
                    <select name="categoria_id">${categorias.map(c => `<option value="${c.id}" ${c.id === p.categoria_id ? "selected" : ""}>${esc(c.nombre)}</option>`).join("")}</select></label>
                <label class="campo"><span>Franquicia / anime</span>
                    <input type="text" name="franquicia" list="listaFranquicias" maxlength="80" value="${esc(p.franquicia || "")}" placeholder="Ej.: Demon Slayer">
                    <datalist id="listaFranquicias">${franquicias.map(f => `<option value="${esc(f)}">`).join("")}</datalist></label>
            </div>
            <label class="campo"><span>Proveedor</span>
                <select name="proveedor_id">
                    <option value="">Local / propio</option>
                    ${proveedores.filter(x => x.activo || x.id === p.proveedor_id).map(x => `<option value="${x.id}" ${x.id === p.proveedor_id ? "selected" : ""}>${esc(x.nombre)}</option>`).join("")}
                    <option value="__nuevo">+ Agregar proveedor nuevo…</option>
                </select></label>
            <hr class="separador">
            <div class="campo"><span>¿En qué moneda lo pagaste?</span>${chips("moneda_costo", MONEDAS, p.moneda_costo)}</div>
            <div class="fila">
                <label class="campo"><span>Costo por unidad</span>
                    <div class="con-prefijo"><b data-simbolo>${SIMBOLO[p.moneda_costo]}</b><input type="text" inputmode="decimal" name="costo_origen" value="${p.costo_origen === "" ? "" : Number(p.costo_origen)}" placeholder="0"></div></label>
                <label class="campo" data-tc><span>Tipo de cambio a soles</span>
                    <input type="text" inputmode="decimal" name="tipo_cambio" value="${Number(p.tipo_cambio) || ""}" placeholder="Ej.: 3.75">
                    <small data-tc-ayuda></small></label>
            </div>
            <label class="campo"><span>Envío / aduana por unidad (en soles)</span>
                <div class="con-prefijo"><b>S/</b><input type="text" inputmode="decimal" name="envio_unit" value="${p.envio_unit === "" ? "" : Number(p.envio_unit)}" placeholder="0.00"></div></label>
            <label class="campo"><span>Precio de venta *</span>
                <div class="con-prefijo"><b>S/</b><input type="text" inputmode="decimal" name="precio_venta" value="${p.precio_venta === "" ? "" : Number(p.precio_venta)}" placeholder="0.00" required></div></label>
            <div class="cifras" id="calcMargen"></div>
            <hr class="separador">
            <div class="fila">
                ${nuevo ? `<label class="campo"><span>Stock actual</span><input type="number" name="stock" min="0" step="1" inputmode="numeric" value="${p.stock}"></label>` : ""}
                <label class="campo"><span>Avisarme cuando queden</span><input type="number" name="stock_minimo" min="0" step="1" inputmode="numeric" value="${p.stock_minimo}"><small>Alerta de stock bajo</small></label>
            </div>
            <label class="campo"><span>Notas (opcional)</span><textarea name="notas" maxlength="500">${esc(p.notas || "")}</textarea></label>
            ${nuevo ? "" : `<label class="interruptor"><span><strong>Producto visible</strong><br><small class="ayuda">Apágalo para ocultarlo sin borrarlo</small></span><input type="checkbox" name="activo" ${p.activo ? "checked" : ""}></label>`}
            <p class="form-error" hidden></p>
        </form>`,
        pie: `${nuevo ? "" : `<button class="btn btn-peligro" data-borrar>${icono("basura")}</button>`}
              <button class="btn btn-pri btn-grande" type="submit" form="formProducto">${nuevo ? "Guardar producto" : "Guardar cambios"}</button>`
    });

    const form = h.hoja.querySelector("#formProducto");
    const err = form.querySelector(".form-error");
    const moneda = () => form.querySelector("[name=moneda_costo]:checked")?.value || "PEN";

    const calcular = () => {
        const m = moneda();
        form.querySelector("[data-simbolo]").textContent = SIMBOLO[m];
        const tcCampo = form.querySelector("[data-tc]");
        tcCampo.hidden = m === "PEN";
        form.querySelector("[data-tc-ayuda]").textContent = m === "USD" ? "1 dólar = ? soles" : m === "JPY" ? "1 yen = ? soles (ej.: 0.025)" : "";
        const tc = m === "PEN" ? 1 : (num(form.tipo_cambio.value) || 0);
        const costo = (num(form.costo_origen.value) || 0) * tc + (num(form.envio_unit.value) || 0);
        const precio = num(form.precio_venta.value) || 0;
        const gan = precio - costo;
        form.querySelector("#calcMargen").innerHTML = `
            <div class="cifra"><small>Te cuesta</small><strong>${solesHtml(costo)}</strong></div>
            <div class="cifra"><small>Ganas</small><strong class="${gan < 0 ? "texto-rojo" : "texto-verde"}">${solesHtml(gan)}</strong></div>
            <div class="cifra"><small>Margen</small><strong>${precio > 0 ? pct(gan / precio * 100) : "—"}</strong></div>`;
    };
    form.addEventListener("input", calcular);
    form.addEventListener("change", calcular);
    calcular();

    const foto = controlFoto({ input: form.foto, previa: form.querySelector(".foto-previa"), carpeta: "productos", inicial: fotoUrl, nombre: p.nombre || "?" });

    form.proveedor_id.addEventListener("change", async () => {
        if (form.proveedor_id.value !== "__nuevo") return;
        const { formularioProveedor } = await import("./compras.js");
        const nuevoProv = await formularioProveedor(null);
        if (nuevoProv) {
            const opt = new Option(nuevoProv.nombre, nuevoProv.id, true, true);
            form.proveedor_id.insertBefore(opt, form.proveedor_id.lastElementChild);
        } else {
            form.proveedor_id.value = p.proveedor_id || "";
        }
    });

    form.addEventListener("submit", async e => {
        e.preventDefault();
        err.hidden = true;
        const fallo = msg => { err.textContent = msg; err.hidden = false; err.scrollIntoView({ behavior: "smooth", block: "center" }); };
        const m = moneda();
        const fila = {
            nombre: form.nombre.value.trim(),
            categoria_id: Number(form.categoria_id.value) || null,
            franquicia: form.franquicia.value.trim() || null,
            proveedor_id: form.proveedor_id.value && form.proveedor_id.value !== "__nuevo" ? Number(form.proveedor_id.value) : null,
            moneda_costo: m,
            costo_origen: num(form.costo_origen.value) ?? 0,
            tipo_cambio: m === "PEN" ? 1 : num(form.tipo_cambio.value),
            envio_unit: num(form.envio_unit.value) ?? 0,
            precio_venta: num(form.precio_venta.value),
            stock_minimo: parseInt(form.stock_minimo.value, 10),
            notas: form.notas.value.trim() || null
        };
        if (nuevo) fila.stock = parseInt(form.stock.value, 10) || 0;
        else fila.activo = form.activo.checked;

        if (!fila.nombre) return fallo("Escribe el nombre del producto.");
        if (fila.precio_venta === null || fila.precio_venta < 0) return fallo("Escribe el precio de venta.");
        if (fila.costo_origen < 0 || fila.envio_unit < 0) return fallo("Los costos no pueden ser negativos.");
        if (!fila.tipo_cambio || fila.tipo_cambio <= 0) return fallo("Escribe el tipo de cambio (cuántos soles vale 1 unidad de esa moneda).");
        if (!Number.isInteger(fila.stock_minimo) || fila.stock_minimo < 0) fila.stock_minimo = 0;
        if (nuevo && fila.stock < 0) return fallo("El stock no puede ser negativo.");

        await conCarga(h.pie.querySelector("[type=submit]"), async () => {
            await foto.esperar();
            fila.foto_url = foto.url() || null;
            const q = nuevo ? sb.from("productos").insert(fila).select().single() : sb.from("productos").update(fila).eq("id", p.id).select().single();
            const { data, error } = await q;
            if (error) return fallo(textoError(error));
            aviso(nuevo ? "Producto agregado." : "Cambios guardados.");
            h.cerrar();
            datos.invalidar("productos");
            if (alGuardar) alGuardar(data);
            else window.dispatchEvent(new CustomEvent("emtri:cambio", { detail: { invalidar: ["productos"] } }));
        });
    });

    h.pie.querySelector("[data-borrar]")?.addEventListener("click", async () => {
        if (!await confirmar(`Se borrará "${p.nombre}". Si ya tiene ventas o compras, mejor ocúltalo con el interruptor.`, { titulo: "¿Borrar producto?", si: "Sí, borrar", peligro: true })) return;
        const { error } = await sb.from("productos").delete().eq("id", p.id);
        if (error) return aviso(textoError(error), "error");
        aviso("Producto borrado.");
        h.cerrar();
        window.dispatchEvent(new CustomEvent("emtri:cambio", { detail: { invalidar: ["productos"] } }));
    });
}
