import {
    sb, esc, soles, solesHtml, fecha, fechaLima, fechaCorta, hoyLima, diasEntre, num, aviso, textoError, abrirHoja, confirmar,
    conCarga, cerrarTodasLasHojas, chips, vacio, fotoProducto, avatar, controlFoto, enlaceWa, debounce, sumarMeses, ESTADO_ENCARGO, ORDEN_ENCARGO, METODOS
} from "../util.js";
import { icono } from "../iconos.js";
import { pintarQuien } from "../equipo.js";

let filtro = "activos";
let busqueda = "";

const COLOR = { cotizado: "gris", comprado: "azul", en_transito: "naranja", llego: "verde", entregado: "verde", cancelado: "rojo" };

export async function mostrar(cont, ctx) {
    const { data: encargos, error } = await sb.from("v_encargos").select("*").order("creado", { ascending: false }).limit(1000);
    if (error) throw error;

    const grupos = {
        activos: e => ["cotizado", "comprado", "en_transito", "llego"].includes(e.estado),
        llego: e => e.estado === "llego",
        cobrar: e => e.estado !== "cancelado" && Number(e.saldo) > 0,
        atrasados: e => e.atrasado,
        entregado: e => e.estado === "entregado",
        cancelado: e => e.estado === "cancelado",
        todos: () => true
    };
    const nombres = { activos: "En curso", llego: "Para entregar", cobrar: "Por cobrar", atrasados: "Atrasados", entregado: "Entregados", cancelado: "Cancelados", todos: "Todos" };
    const porCobrar = encargos.filter(grupos.cobrar).reduce((a, e) => a + Number(e.saldo), 0);

    cont.innerHTML = `
        <div class="barra-acciones">
            <label class="buscador">${icono("buscar")}
                <input type="search" id="buscarEncargo" placeholder="Buscar cliente o figura" value="${esc(busqueda)}" aria-label="Buscar"></label>
            <button class="btn btn-pri" data-nuevo>${icono("plus")}Nuevo encargo</button>
        </div>
        <div class="filtros">
            ${Object.keys(grupos).map(k => {
                const n = encargos.filter(grupos[k]).length;
                if ((k === "atrasados" || k === "llego") && !n && filtro !== k) return "";
                return `<button class="filtro ${filtro === k ? "activo" : ""}" data-filtro="${k}">${nombres[k]}<span class="n">${n}</span></button>`;
            }).join("")}
        </div>
        <p class="texto-2">Te deben en total <strong>${soles(porCobrar)}</strong> por encargos.</p>
        <div class="lista" id="listaEncargos"></div>`;

    const caja = cont.querySelector("#listaEncargos");
    const pintar = () => {
        const t = busqueda.trim().toLowerCase();
        const lista = encargos.filter(grupos[filtro] || grupos.todos)
            .filter(e => !t || `${e.cliente_nombre} ${e.figura} ${e.franquicia || ""}`.toLowerCase().includes(t));
        caja.innerHTML = lista.length ? lista.map(itemEncargo).join("")
            : encargos.length ? vacio("encargos", "No hay encargos aquí")
            : vacio("encargos", "Aún no hay encargos", "Cuando un cliente te pida una figura, regístrala aquí con su adelanto.",
                `<button class="btn btn-pri" data-nuevo>${icono("plus")}Nuevo encargo</button>`);
    };
    pintar();

    cont.querySelector("#buscarEncargo").addEventListener("input", debounce(e => { busqueda = e.target.value; pintar(); }, 150));
    cont.addEventListener("click", e => {
        const f = e.target.closest("[data-filtro]");
        if (f) {
            filtro = f.dataset.filtro;
            cont.querySelectorAll("[data-filtro]").forEach(b => b.classList.toggle("activo", b === f));
            return pintar();
        }
        if (e.target.closest("[data-nuevo]")) return formularioEncargo(null);
        const it = e.target.closest("[data-encargo]");
        if (it) detalleEncargo(Number(it.dataset.encargo));
    });
}

function etiquetaEstado(e) {
    if (e.atrasado) return `<span class="etq etq-rojo">${icono("reloj")}Atrasado</span>`;
    return `<span class="etq etq-${COLOR[e.estado]}">${ESTADO_ENCARGO[e.estado]}</span>`;
}

function itemEncargo(e) {
    const pagado = Number(e.pagado);
    const precio = Number(e.precio_pactado);
    const porc = precio > 0 ? Math.min(100, Math.round(pagado / precio * 100)) : 100;
    return `<button class="item" data-encargo="${e.id}">
        ${fotoProducto(e.foto_url, e.figura, "foto-chica")}
        <div class="item-cuerpo">
            <span class="item-titulo">${esc(e.figura)}</span>
            <span class="item-sub">${esc(e.cliente_nombre)}${e.fecha_estimada && !["entregado", "cancelado"].includes(e.estado) ? ` · llega ${fechaCorta(e.fecha_estimada)}` : ""}</span>
            ${e.estado !== "cancelado" ? `<div class="progreso" title="Pagado ${porc}%"><i style="width:${porc}%"></i></div>` : ""}
        </div>
        <div class="item-fin">
            ${etiquetaEstado(e)}
            ${e.estado === "cancelado" ? "" : Number(e.saldo) > 0 ? `<span class="item-sub">Debe <strong>${soles(e.saldo)}</strong></span>` : `<span class="item-sub texto-verde"><strong>Pagado</strong></span>`}
            ${e.es_ejemplo ? `<span class="etq etq-ejemplo">Ejemplo</span>` : ""}
        </div>
    </button>`;
}

// ---------------------------------------------------------------------
// Mensajes de WhatsApp según el estado
// ---------------------------------------------------------------------
function mensajeWa(e) {
    const nombre = String(e.cliente_nombre || "").split(" ")[0];
    const fig = `*${e.figura}*`;
    const saldo = Number(e.saldo);
    const llega = e.fecha_estimada ? ` Llegaría aproximadamente el ${fecha(e.fecha_estimada)}.` : "";
    const deuda = saldo > 0 ? ` Saldo pendiente: ${soles(saldo)}.` : "";
    const base = `Hola ${nombre} 👋, te escribimos de EmTri Store.`;
    switch (e.estado) {
        case "cotizado":
            return `${base} Tu encargo de ${fig} tiene un precio de ${soles(e.precio_pactado)}. Para separarlo y hacer el pedido solo necesitamos un adelanto. ¿Te lo confirmamos? 🙌`;
        case "comprado":
            return `${base} ¡Ya compramos tu ${fig}! 🎉${llega}${deuda} Te avisaremos cuando esté en camino.`;
        case "en_transito":
            return `${base} Tu ${fig} ya está en camino ✈️.${llega}${deuda}`;
        case "llego":
            return `${base} ¡Llegó tu ${fig}! 📦${deuda} ¿Cuándo te queda bien para coordinar la entrega?`;
        case "entregado":
            return `${base} ¡Gracias por confiar en nosotros! Esperamos que disfrutes tu ${fig} ⭐. Si buscas otra figura, aquí estamos.`;
        case "cancelado":
            return `${base} Te escribimos sobre tu encargo de ${fig}, que quedó cancelado. Cualquier consulta, aquí estamos.`;
        default:
            return base;
    }
}

function mensajeCobro(e) {
    const nombre = String(e.cliente_nombre || "").split(" ")[0];
    return `Hola ${nombre} 👋, te escribimos de EmTri Store. Te recordamos que tu encargo de *${e.figura}* tiene un saldo pendiente de ${soles(e.saldo)}. Puedes abonar por Yape, Plin o transferencia. ¡Gracias! 🧡`;
}

// ---------------------------------------------------------------------
// Detalle
// ---------------------------------------------------------------------
async function detalleEncargo(id) {
    const [{ data: e, error }, { data: abonos, error: e2 }] = await Promise.all([
        sb.from("v_encargos").select("*").eq("id", id).single(),
        sb.from("abonos").select("*").eq("encargo_id", id).order("fecha").order("creado")
    ]);
    if (error || e2) return aviso(textoError(error || e2), "error");

    const paso = ORDEN_ENCARGO.indexOf(e.estado);
    const siguiente = e.estado !== "cancelado" && paso >= 0 && paso < ORDEN_ENCARGO.length - 1 ? ORDEN_ENCARGO[paso + 1] : null;
    const textoSiguiente = { comprado: "Ya lo compré", en_transito: "Ya está en camino", llego: "Ya llegó", entregado: "Ya lo entregué" };
    const anterior = e.estado !== "cancelado" && paso > 0 ? ORDEN_ENCARGO[paso - 1] : null;
    const wa = enlaceWa(e.cliente_celular, mensajeWa(e));
    const waCobro = Number(e.saldo) > 0 && e.estado !== "cancelado" ? enlaceWa(e.cliente_celular, mensajeCobro(e)) : "";
    const cuota = e.cuotas && Number(e.saldo) > 0 ? Number(e.saldo) / Math.max(1, e.cuotas - abonos.filter(a => !a.anulado && a.tipo === "abono").length) : null;
    const diasPara = e.fecha_estimada ? diasEntre(hoyLima(), e.fecha_estimada) : null;

    const h = abrirHoja({
        titulo: "Encargo",
        cuerpo: `
            <div class="detalle-cab">
                ${fotoProducto(e.foto_url, e.figura)}
                <div class="grid">
                    <h3>${esc(e.figura)}</h3>
                    <span class="texto-2">${esc(e.cliente_nombre)}${e.cliente_celular ? " · " + esc(e.cliente_celular) : ""}</span>
                    <div class="flex">${etiquetaEstado(e)}${e.es_ejemplo ? `<span class="etq etq-ejemplo">Ejemplo</span>` : ""}</div>
                </div>
            </div>
            ${e.estado !== "cancelado" ? `
            <div>
                <div class="pasos">${ORDEN_ENCARGO.map((s, i) => `<i class="${i <= paso ? "hecho" : ""}"></i>`).join("")}</div>
                <div class="pasos-texto">${ORDEN_ENCARGO.map(s => `<span>${ESTADO_ENCARGO[s]}</span>`).join("")}</div>
            </div>` : ""}
            <div class="cifras">
                <div class="cifra"><small>Precio</small><strong>${solesHtml(e.precio_pactado)}</strong></div>
                <div class="cifra"><small>Pagó</small><strong class="texto-verde">${solesHtml(e.pagado)}</strong></div>
                <div class="cifra"><small>Debe</small><strong class="${Number(e.saldo) > 0 ? "texto-rojo" : ""}">${solesHtml(e.saldo)}</strong></div>
            </div>
            ${e.atrasado ? `<div class="caja-alerta">La fecha estimada (${fecha(e.fecha_estimada)}) ya pasó. Actualiza la fecha o el estado.</div>` : ""}
            <div class="lista-simple">
                ${e.fecha_estimada ? `<div><span>Llegada estimada</span><strong>${fecha(e.fecha_estimada)}${diasPara !== null && diasPara > 0 && !["llego", "entregado", "cancelado"].includes(e.estado) ? ` (en ${diasPara} días)` : ""}</strong></div>` : ""}
                ${e.cuotas ? `<div><span>Cuotas pactadas</span><strong>${e.cuotas}${cuota ? ` · sugerido ${soles(cuota)} c/u` : ""}</strong></div>` : ""}
                ${e.franquicia ? `<div><span>Franquicia</span><strong>${esc(e.franquicia)}</strong></div>` : ""}
                ${e.costo_real != null ? `<div><span>Lo que nos costó</span><strong>${soles(e.costo_real)} · ganancia ${soles(e.precio_pactado - e.costo_real)}</strong></div>` : ""}
                ${e.detalle ? `<div><span>Detalle</span><strong>${esc(e.detalle)}</strong></div>` : ""}
                ${e.notas ? `<div><span>Notas</span><strong>${esc(e.notas)}</strong></div>` : ""}
                <div><span>Registrado</span><strong>${fechaLima(e.creado)}</strong></div>
                ${e.entregado_el ? `<div><span>Entregado</span><strong>${fecha(e.entregado_el)}</strong></div>` : ""}
            </div>
            <h3>Pagos del cliente</h3>
            <div class="lista-simple">
                ${abonos.length ? abonos.map(a => `
                    <div>
                        <span class="${a.anulado ? "tachado" : ""}">${fecha(a.fecha)} · ${a.tipo === "adelanto" ? "Adelanto" : "Abono"} · ${esc(METODOS[a.metodo_pago] || a.metodo_pago)}</span>
                        <span class="flex"><strong class="${a.anulado ? "tachado" : ""}">${soles(a.monto)}</strong>
                        ${a.anulado ? "" : `<button class="btn-icono" data-anular-abono="${a.id}" aria-label="Anular este pago">${icono("basura")}</button>`}</span>
                    </div>`).join("") : `<div><span>Todavía no hay pagos.</span></div>`}
            </div>
            <div class="acciones-detalle">
                ${wa ? `<a class="btn btn-wa ${waCobro ? "" : "ancho"}" href="${esc(wa)}" target="_blank" rel="noopener">${icono("whatsapp")}Avisar al cliente</a>` : ""}
                ${waCobro ? `<a class="btn btn-sec" href="${esc(waCobro)}" target="_blank" rel="noopener">${icono("dinero")}Recordar pago</a>` : ""}
                <button class="btn btn-sec" data-editar>${icono("editar")}Editar</button>
                ${anterior ? `<button class="btn btn-sec" data-volver="${anterior}">${icono("atras")}Volver a “${ESTADO_ENCARGO[anterior]}”</button>` : ""}
                ${e.estado !== "cancelado" && e.estado !== "entregado" ? `<button class="btn btn-peligro" data-cancelar>Cancelar encargo</button>` : ""}
            </div>
            ${!wa && e.estado !== "cancelado" ? `<p class="ayuda">Agrega el celular del cliente para poder escribirle por WhatsApp.</p>` : ""}
            <div data-quien></div>`,
        pie: e.estado === "cancelado" ? `<button class="btn btn-pri btn-grande" data-reabrir>${icono("atras")}Reabrir encargo</button>` : `
            ${Number(e.saldo) > 0 ? `<button class="btn btn-verde" data-pago>${icono("dinero")}Registrar pago</button>` : ""}
            ${siguiente ? `<button class="btn btn-pri" data-siguiente="${siguiente}">${icono("check")}${textoSiguiente[siguiente]}</button>` : ""}`
    });
    pintarQuien(h.cuerpo.querySelector("[data-quien]"), "encargos", e.id);

    const refrescar = () => { h.cerrar(); window.dispatchEvent(new CustomEvent("emtri:cambio")); setTimeout(() => detalleEncargo(id), 220); };

    h.hoja.addEventListener("click", async ev => {
        if (ev.target.closest("[data-pago]")) return registrarPago(e, refrescar);
        if (ev.target.closest("[data-editar]")) { h.cerrar(); return formularioEncargo(e); }
        const sig = ev.target.closest("[data-siguiente]");
        if (sig) {
            const nuevo = sig.dataset.siguiente;
            if (nuevo === "entregado" && Number(e.saldo) > 0 &&
                !await confirmar(`El cliente todavía debe ${soles(e.saldo)}. ¿Igual marcarlo como entregado? El saldo seguirá en "Por cobrar".`, { si: "Sí, entregado" })) return;
            await conCarga(sig, async () => {
                const cambios = { estado: nuevo };
                if (nuevo === "comprado" && !e.fecha_estimada) cambios.fecha_estimada = sumarMeses(hoyLima(), 3);
                const { error } = await sb.from("encargos").update(cambios).eq("id", e.id);
                if (error) return aviso(textoError(error), "error");
                const antes = { estado: e.estado };
                if ("fecha_estimada" in cambios) antes.fecha_estimada = e.fecha_estimada;
                aviso(`Encargo: ${ESTADO_ENCARGO[nuevo]}.`, "ok", { deshacer: () => cambiarEncargo(e.id, antes, `Listo, volvió a “${ESTADO_ENCARGO[e.estado]}”.`) });
                refrescar();
            });
            return;
        }
        const vol = ev.target.closest("[data-volver]");
        if (vol) {
            const destino = vol.dataset.volver;
            await conCarga(vol, async () => {
                const { error } = await sb.from("encargos").update({ estado: destino }).eq("id", e.id);
                if (error) return aviso(textoError(error), "error");
                aviso(`Encargo regresó a “${ESTADO_ENCARGO[destino]}”.`, "ok", { deshacer: () => cambiarEncargo(e.id, { estado: e.estado, entregado_el: e.entregado_el }, `Listo, volvió a “${ESTADO_ENCARGO[e.estado]}”.`) });
                refrescar();
            });
            return;
        }
        const reab = ev.target.closest("[data-reabrir]");
        if (reab) {
            await conCarga(reab, async () => {
                const { data, error } = await sb.rpc("reabrir_encargo", { p_encargo_id: e.id });
                if (error) return aviso(textoError(error), "error");
                aviso(`Encargo reabierto: “${ESTADO_ENCARGO[data] || data}”.`);
                refrescar();
            });
            return;
        }
        if (ev.target.closest("[data-cancelar]")) {
            const pagado = Number(e.pagado);
            const ok = await confirmar(pagado > 0
                ? `El cliente pagó ${soles(pagado)}. Si le devuelves el dinero, regístralo después en Caja como egreso ("Otro"). ¿Cancelar el encargo?`
                : "¿Cancelar este encargo? Si te equivocas, podrás reabrirlo.", { titulo: "¿Cancelar encargo?", si: "Sí, cancelar", peligro: true });
            if (!ok) return;
            const { error } = await sb.from("encargos").update({ estado: "cancelado" }).eq("id", e.id);
            if (error) return aviso(textoError(error), "error");
            aviso("Encargo cancelado.", "ok", { deshacer: async () => {
                const { error: er } = await sb.rpc("reabrir_encargo", { p_encargo_id: e.id });
                if (er) throw er;
                aviso("Listo, el encargo se reabrió.");
                avisarCambio(e.id);
            } });
            return refrescar();
        }
        const an = ev.target.closest("[data-anular-abono]");
        if (an) {
            if (!await confirmar("Este pago se quitará del encargo y de la caja. Úsalo solo si lo registraste por error.", { titulo: "¿Anular pago?", si: "Sí, anular", peligro: true })) return;
            const { error } = await sb.rpc("anular_abono", { p_abono_id: Number(an.dataset.anularAbono) });
            if (error) return aviso(textoError(error), "error");
            aviso("Pago anulado.");
            refrescar();
        }
    });
}

export function registrarPago(e, alTerminar) {
    const h = abrirHoja({
        titulo: "Registrar pago",
        ancho: "hoja-chica",
        cuerpo: `<form class="form" id="formPago" novalidate>
            <p class="texto-2">${esc(e.figura)} · ${esc(e.cliente_nombre)}</p>
            <div class="caja-info">Saldo pendiente: ${soles(e.saldo)}</div>
            <label class="campo"><span>Monto que pagó</span>
                <div class="con-prefijo"><b>S/</b><input type="text" inputmode="decimal" name="monto" placeholder="0.00" required></div></label>
            <button type="button" class="enlace" data-todo style="justify-self:start">Pagó todo el saldo (${soles(e.saldo)})</button>
            <div class="campo"><span>¿Cómo pagó?</span>${chips("metodo", METODOS, "yape")}</div>
            <label class="campo"><span>Fecha</span><input type="date" name="fecha" value="${hoyLima()}" max="${hoyLima()}"></label>
            <label class="campo"><span>Nota (opcional)</span><input type="text" name="nota" maxlength="200"></label>
            <p class="form-error" hidden></p>
        </form>`,
        pie: `<button class="btn btn-verde btn-grande" type="submit" form="formPago">${icono("check")}Guardar pago</button>`
    });
    const form = h.hoja.querySelector("#formPago");
    form.querySelector("[data-todo]").onclick = () => { form.monto.value = Number(e.saldo).toFixed(2); };
    form.addEventListener("submit", async ev => {
        ev.preventDefault();
        const err = form.querySelector(".form-error");
        err.hidden = true;
        const m = num(form.monto.value);
        if (!m || m <= 0) { err.textContent = "Escribe el monto."; err.hidden = false; return; }
        if (m > Number(e.saldo) + 0.001) { err.textContent = `El monto es mayor que el saldo (${soles(e.saldo)}).`; err.hidden = false; return; }
        await conCarga(h.pie.querySelector("button"), async () => {
            const { data, error } = await sb.rpc("registrar_abono", {
                p_encargo_id: e.id, p_monto: m,
                p_metodo: form.querySelector("[name=metodo]:checked")?.value || "efectivo",
                p_nota: form.nota.value, p_fecha: form.fecha.value || null, p_tipo: "abono"
            });
            if (error) { err.textContent = textoError(error); err.hidden = false; return; }
            aviso(Number(data?.saldo) > 0 ? `Pago guardado. Ahora debe ${soles(data.saldo)}.` : "¡Pago guardado! El encargo quedó pagado completo.", "ok", {
                deshacer: data?.abono_id ? async () => {
                    const { error: er } = await sb.rpc("anular_abono", { p_abono_id: data.abono_id });
                    if (er) throw er;
                    aviso("Listo, el pago se quitó.");
                    avisarCambio(e.id);
                } : undefined
            });
            h.cerrar();
            alTerminar?.();
        });
    });
}

// ---------------------------------------------------------------------
// Crear / editar
// ---------------------------------------------------------------------
export function formularioEncargo(e) {
    const nuevo = !e;
    e = e || { estado: "cotizado" };
    const fotoUrl = e.foto_url || "";
    const h = abrirHoja({
        titulo: nuevo ? "Nuevo encargo" : "Editar encargo",
        ancho: "hoja-ancha",
        cuerpo: `<form class="form" id="formEncargo" novalidate>
            <div class="fila">
                <label class="campo"><span>Cliente *</span><input type="text" name="cliente_nombre" maxlength="120" required value="${esc(e.cliente_nombre || "")}" autocomplete="off"></label>
                <label class="campo"><span>Celular (WhatsApp)</span><input type="tel" name="cliente_celular" maxlength="20" inputmode="tel" value="${esc(e.cliente_celular || "")}" placeholder="9XX XXX XXX"></label>
            </div>
            <label class="campo"><span>¿Qué figura pidió? *</span><input type="text" name="figura" maxlength="200" required value="${esc(e.figura || "")}" placeholder="Ej.: Figura Gojo Satoru — Good Smile"></label>
            <div class="fila">
                <label class="campo"><span>Franquicia / anime</span><input type="text" name="franquicia" maxlength="80" value="${esc(e.franquicia || "")}"></label>
                <label class="campo"><span>Llegada estimada</span><input type="date" name="fecha_estimada" value="${esc(e.fecha_estimada || "")}"><small>La importación demora ~3 meses</small></label>
            </div>
            <label class="subir-foto">
                <span class="foto-previa">${fotoProducto(fotoUrl, e.figura || "?")}</span>
                <span><strong>${icono("camara")} Foto de referencia (opcional)</strong><small class="ayuda">La imagen que te mandó el cliente</small></span>
                <input type="file" accept="image/*" name="foto">
            </label>
            <hr class="separador">
            <div class="fila">
                <label class="campo"><span>Precio pactado *</span>
                    <div class="con-prefijo"><b>S/</b><input type="text" inputmode="decimal" name="precio_pactado" required value="${e.precio_pactado ?? ""}" placeholder="0.00"></div></label>
                <label class="campo"><span>Cuotas (opcional)</span><input type="number" name="cuotas" min="1" max="24" inputmode="numeric" value="${e.cuotas ?? ""}" placeholder="Ej.: 3"></label>
            </div>
            ${nuevo ? `
            <div class="fila">
                <label class="campo"><span>Adelanto recibido</span>
                    <div class="con-prefijo"><b>S/</b><input type="text" inputmode="decimal" name="adelanto" placeholder="0.00"></div></label>
                <label class="campo"><span>¿Cómo pagó el adelanto?</span>
                    <select name="metodo_pago">${Object.entries(METODOS).map(([k, v]) => `<option value="${k}" ${k === "yape" ? "selected" : ""}>${v}</option>`).join("")}</select></label>
            </div>
            <div class="caja-info" id="calcCuotas">Escribe el precio y el adelanto para ver el saldo.</div>` : ""}
            <details class="mas-datos" ${e.costo_real != null || e.detalle || e.notas ? "open" : ""}>
                <summary class="enlace">+ Más datos (opcional)</summary>
                <div class="form mt">
                    <label class="campo"><span>Lo que nos costó traerla (para calcular ganancia)</span>
                        <div class="con-prefijo"><b>S/</b><input type="text" inputmode="decimal" name="costo_real" value="${e.costo_real ?? ""}" placeholder="0.00"></div></label>
                    <label class="campo"><span>Detalle (versión, tamaño, color…)</span><input type="text" name="detalle" maxlength="300" value="${esc(e.detalle || "")}"></label>
                    <label class="campo"><span>Notas</span><textarea name="notas" maxlength="500">${esc(e.notas || "")}</textarea></label>
                </div>
            </details>
            <p class="form-error" hidden></p>
        </form>`,
        pie: `<button class="btn btn-pri btn-grande" type="submit" form="formEncargo">${nuevo ? "Guardar encargo" : "Guardar cambios"}</button>`
    });
    const form = h.hoja.querySelector("#formEncargo");
    const err = form.querySelector(".form-error");

    if (nuevo) {
        const calc = () => {
            const p = num(form.precio_pactado.value) || 0;
            const a = num(form.adelanto.value) || 0;
            const c = parseInt(form.cuotas.value, 10);
            const s = Math.max(p - a, 0);
            form.querySelector("#calcCuotas").textContent = p > 0
                ? `Saldo: ${soles(s)}${c > 0 && s > 0 ? ` · ${c} cuota${c > 1 ? "s" : ""} de ${soles(s / c)}` : ""}`
                : "Escribe el precio y el adelanto para ver el saldo.";
        };
        form.addEventListener("input", calc);
    }

    const foto = controlFoto({ input: form.foto, previa: form.querySelector(".foto-previa"), carpeta: "encargos", inicial: fotoUrl, nombre: e.figura || "?" });

    form.addEventListener("submit", async ev => {
        ev.preventDefault();
        err.hidden = true;
        const fallo = msg => { err.textContent = msg; err.hidden = false; err.scrollIntoView({ behavior: "smooth", block: "center" }); };
        const datos = {
            cliente_nombre: form.cliente_nombre.value.trim(),
            cliente_celular: form.cliente_celular.value.trim() || null,
            figura: form.figura.value.trim(),
            franquicia: form.franquicia.value.trim() || null,
            fecha_estimada: form.fecha_estimada.value || null,
            precio_pactado: num(form.precio_pactado.value),
            cuotas: parseInt(form.cuotas.value, 10) || null,
            costo_real: num(form.costo_real.value),
            detalle: form.detalle.value.trim() || null,
            notas: form.notas.value.trim() || null
        };
        if (!datos.cliente_nombre) return fallo("Escribe el nombre del cliente.");
        if (!datos.figura) return fallo("Escribe qué figura pidió.");
        if (datos.precio_pactado === null || datos.precio_pactado < 0) return fallo("Escribe el precio pactado.");
        if (datos.cuotas !== null && (datos.cuotas < 1 || datos.cuotas > 24)) return fallo("Las cuotas deben ser entre 1 y 24.");
        if (datos.costo_real !== null && datos.costo_real < 0) return fallo("El costo no puede ser negativo.");

        await conCarga(h.pie.querySelector("button"), async () => {
            await foto.esperar();
            datos.foto_url = foto.url() || null;
            let error;
            if (nuevo) {
                const adelanto = num(form.adelanto.value) || 0;
                if (adelanto < 0 || adelanto > datos.precio_pactado) return fallo("El adelanto no puede ser mayor que el precio.");
                ({ error } = await sb.rpc("crear_encargo", { p: { ...datos, adelanto, metodo_pago: form.metodo_pago.value } }));
            } else {
                ({ error } = await sb.from("encargos").update(datos).eq("id", e.id));
            }
            if (error) return fallo(textoError(error));
            aviso(nuevo ? "Encargo guardado." : "Cambios guardados.");
            h.cerrar();
            window.dispatchEvent(new CustomEvent("emtri:cambio"));
        });
    });
}

// ---------------------------------------------------------------------
// "¿Quién pagó?": elegir el encargo al que se le registra un pago
// (se usa desde el inicio y desde el widget "Te deben").
// ---------------------------------------------------------------------
export async function elegirEncargoParaPago() {
    const { data, error } = await sb.from("v_encargos").select("*").neq("estado", "cancelado").gt("saldo", 0).order("cliente_nombre");
    if (error) return aviso(textoError(error), "error");
    const h = abrirHoja({
        titulo: "¿Quién pagó?",
        cuerpo: data.length ? `<div class="lista">${data.map(e => `
            <button class="item" data-id="${e.id}">
                ${avatar(e.cliente_nombre)}
                <div class="item-cuerpo"><span class="item-titulo">${esc(e.cliente_nombre)}</span><span class="item-sub">${esc(e.figura)}</span></div>
                <div class="item-fin"><span class="item-sub">Debe</span><span class="item-monto">${soles(e.saldo)}</span></div>
            </button>`).join("")}</div>` : vacio("check", "Nadie tiene saldo pendiente")
    });
    h.cuerpo.addEventListener("click", ev => {
        const it = ev.target.closest("[data-id]");
        if (!it) return;
        const enc = data.find(x => String(x.id) === it.dataset.id);
        h.cerrar();
        registrarPago(enc, () => window.dispatchEvent(new CustomEvent("emtri:cambio")));
    });
}

// ---------------------------------------------------------------------
// Deshacer
// ---------------------------------------------------------------------
// Vuelve a pintar todo y, si se indica, reabre la ficha del encargo ya corregida.
function avisarCambio(id) {
    const habiaHoja = !!document.querySelector(".hoja");
    cerrarTodasLasHojas();
    window.dispatchEvent(new CustomEvent("emtri:cambio"));
    if (id && habiaHoja) setTimeout(() => detalleEncargo(id), 220);
}

async function cambiarEncargo(id, cambios, mensaje) {
    const { error } = await sb.from("encargos").update(cambios).eq("id", id);
    if (error) throw error;
    aviso(mensaje);
    avisarCambio(id);
}
