import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.49.4/+esm";
import { SUPABASE_URL, SUPABASE_KEY, BUCKET_FOTOS } from "./config.js";
import { icono } from "./iconos.js";

export const sb = createClient(SUPABASE_URL, SUPABASE_KEY, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
});

// ---------- Etiquetas en español ----------
export const ESTADO_ENCARGO = {
    cotizado: "Cotizado",
    comprado: "Comprado",
    en_transito: "En camino",
    llego: "Llegó",
    entregado: "Entregado",
    cancelado: "Cancelado"
};
export const ORDEN_ENCARGO = ["cotizado", "comprado", "en_transito", "llego", "entregado"];

export const ESTADO_COMPRA = {
    pedido: "Pedido",
    en_transito: "En camino",
    recibido: "Recibido",
    cancelado: "Cancelado"
};

export const METODOS = {
    efectivo: "Efectivo",
    yape: "Yape",
    plin: "Plin",
    transferencia: "Transferencia",
    tarjeta: "Tarjeta",
    otro: "Otro"
};

export const CANALES = {
    tienda: "En persona",
    whatsapp: "WhatsApp",
    instagram: "Instagram",
    facebook: "Facebook",
    tiktok: "TikTok",
    feria: "Feria / evento",
    otro: "Otro"
};

export const CONCEPTOS = {
    venta: "Venta",
    adelanto: "Adelanto de encargo",
    abono: "Pago de encargo",
    compra: "Compra a proveedor",
    envio: "Envío / courier",
    gasto: "Gasto",
    aporte: "Aporte de dinero",
    retiro: "Retiro",
    otro: "Otro"
};

export const MONEDAS = { PEN: "Soles (S/)", USD: "Dólares (US$)", JPY: "Yenes (¥)" };
export const SIMBOLO = { PEN: "S/", USD: "US$", JPY: "¥" };

// ---------- Formatos ----------
const fmtSoles = new Intl.NumberFormat("es-PE", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function soles(n) {
    return "S/ " + fmtSoles.format(Number(n) || 0);
}

// Monto para cifras grandes (letra con serifa): "S/" pequeño y céntimos atenuados.
// decimales: true = siempre, false = nunca, "auto" = solo si no son .00
export function solesHtml(n, { decimales = "auto" } = {}) {
    const v = Number(n) || 0;
    const [entero, cent] = fmtSoles.format(Math.abs(v)).split(".");
    const conDec = decimales === true || (decimales === "auto" && cent !== "00");
    return `${v < 0 ? "−" : ""}<span class="mon">S/</span>${entero}${conDec ? `<span class="dec">.${cent}</span>` : ""}`;
}

export function monto(n, moneda = "PEN") {
    const v = Number(n) || 0;
    if (moneda === "JPY") return "¥ " + new Intl.NumberFormat("es-PE", { maximumFractionDigits: 0 }).format(v);
    return (SIMBOLO[moneda] || "S/") + " " + fmtSoles.format(v);
}

export function pct(n) {
    if (n === null || n === undefined || !Number.isFinite(Number(n))) return "—";
    return new Intl.NumberFormat("es-PE", { maximumFractionDigits: 1 }).format(Number(n)) + "%";
}

export function hoyLima() {
    return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Lima", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}

export function fecha(d) {
    if (!d) return "—";
    const [y, m, dd] = String(d).slice(0, 10).split("-");
    return `${dd}/${m}/${y}`;
}

// Fecha (dd/mm/aaaa) de una marca de tiempo (timestamptz), en hora de Lima.
// Ojo: no usar fecha(ts.slice(0, 10)), que toma el día en UTC (después de las 7 p. m. sale el día siguiente).
const fmtFechaLima = new Intl.DateTimeFormat("es-PE", { timeZone: "America/Lima", day: "2-digit", month: "2-digit", year: "numeric" });
export function fechaLima(ts) {
    if (!ts) return "—";
    const d = new Date(ts);
    return Number.isNaN(d.getTime()) ? "—" : fmtFechaLima.format(d);
}

export function fechaCorta(d) {
    if (!d) return "—";
    const [, m, dd] = String(d).slice(0, 10).split("-");
    const meses = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "set", "oct", "nov", "dic"];
    return `${Number(dd)} ${meses[Number(m) - 1]}`;
}

export function nombreMes(d) {
    const [y, m] = String(d).slice(0, 7).split("-");
    const meses = ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Setiembre", "Octubre", "Noviembre", "Diciembre"];
    return `${meses[Number(m) - 1]} ${y}`;
}

export function hora(ts) {
    if (!ts) return "";
    return new Intl.DateTimeFormat("es-PE", { timeZone: "America/Lima", hour: "2-digit", minute: "2-digit" }).format(new Date(ts));
}

// Aritmética de fechas "AAAA-MM-DD" en UTC puro, para no depender de la zona del equipo.
export function sumarDias(d, n) {
    const x = new Date(String(d).slice(0, 10) + "T00:00:00Z");
    x.setUTCDate(x.getUTCDate() + n);
    return x.toISOString().slice(0, 10);
}

export function sumarMeses(d, n) {
    const x = new Date(String(d).slice(0, 10) + "T00:00:00Z");
    const dia = x.getUTCDate();
    x.setUTCDate(1);
    x.setUTCMonth(x.getUTCMonth() + n);
    const ultimo = new Date(Date.UTC(x.getUTCFullYear(), x.getUTCMonth() + 1, 0)).getUTCDate();
    x.setUTCDate(Math.min(dia, ultimo));
    return x.toISOString().slice(0, 10);
}

export function diaRelativo(d) {
    const hoy = hoyLima();
    if (d === hoy) return "Hoy";
    if (d === sumarDias(hoy, -1)) return "Ayer";
    return fecha(d);
}

export function diasEntre(desde, hasta) {
    const a = Date.parse(String(desde).slice(0, 10) + "T00:00:00Z");
    const b = Date.parse(String(hasta).slice(0, 10) + "T00:00:00Z");
    return Math.round((b - a) / 86400000);
}

export function esc(v) {
    return String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}

export function num(v) {
    if (v === null || v === undefined) return null;
    const t = String(v).trim().replace(/\s/g, "").replace(",", ".");
    if (t === "") return null;
    const n = Number(t);
    return Number.isFinite(n) ? n : null;
}

export function urlSegura(u) {
    try {
        const url = new URL(String(u || ""));
        return url.protocol === "https:" ? url.href : "";
    } catch {
        return "";
    }
}

// ---------- Errores en español simple ----------
export function textoError(err) {
    if (!err) return "Algo salió mal. Inténtalo otra vez.";
    if (err.hint === "mostrar" && err.message) return err.message;
    const msg = String(err.message || err);
    if (/Failed to fetch|NetworkError|network/i.test(msg)) return "No hay conexión a internet. Revisa tu señal e inténtalo otra vez.";
    if (err.code === "23503") return "No se puede borrar porque ya tiene ventas o compras registradas. Mejor desactívalo.";
    if (err.code === "23514") return "Revisa los datos: hay un valor que no es válido.";
    if (err.code === "42501" || /permission denied|row-level security/i.test(msg)) return "Tu usuario no tiene permiso para hacer esto.";
    if (/Invalid login credentials/i.test(msg)) return "Correo o contraseña incorrectos.";
    if (/Email not confirmed/i.test(msg)) return "Ese correo todavía no está confirmado.";
    if (/JWT|session/i.test(msg)) return "Tu sesión venció. Vuelve a entrar.";
    console.error(err);
    return "Algo salió mal. Inténtalo otra vez.";
}

// ---------- Roles ----------
export const ROLES = {
    admin: { nombre: "Administrador", detalle: "Hace todo, y además crea usuarios y configura los avisos." },
    editor: { nombre: "Puede editar", detalle: "Registra ventas, encargos, pagos, compras y productos." },
    lector: { nombre: "Solo ver", detalle: "Ve todo el panel, pero no puede cambiar nada." }
};
export const nombreRol = rol => ROLES[rol]?.nombre || "Sin rol";

// Llama a la función "usuarios" de Supabase y devuelve un mensaje claro si falla.
export async function llamarUsuarios(cuerpo) {
    const { data, error } = await sb.functions.invoke("usuarios", { body: cuerpo });
    if (!error) return { ok: true };
    let mensaje = "";
    try { mensaje = (await error.context?.json())?.error || ""; } catch { /* sin cuerpo */ }
    return { ok: false, mensaje: mensaje || textoError(error) };
}

// Contraseña inicial fácil de dictar: palabra + número (sin letras que se confunden).
export function claveSugerida() {
    const palabras = ["Goku", "Naruto", "Luffy", "Zoro", "Pikachu", "Totoro", "Sakura", "Vegeta", "Itachi", "Kirby"];
    const n = new Uint32Array(2);
    crypto.getRandomValues(n);
    return `${palabras[n[0] % palabras.length]}${1000 + (n[1] % 9000)}`;
}

// ---------- Avisos (toast) ----------
// Aviso corto. Con { deshacer } muestra un botón "Deshacer" por unos segundos,
// para corregir al instante un toque equivocado.
export function aviso(texto, tipo = "ok", { deshacer } = {}) {
    let caja = document.getElementById("avisos");
    if (!caja) {
        caja = document.createElement("div");
        caja.id = "avisos";
        caja.setAttribute("role", "status");
        caja.setAttribute("aria-live", "polite");
        document.body.append(caja);
    }
    const el = document.createElement("div");
    el.className = `aviso aviso-${tipo}${deshacer ? " con-accion" : ""}`;
    el.innerHTML = `${icono(tipo === "error" ? "alerta" : tipo === "chat" ? "chat" : "check")}<span>${esc(texto)}</span>${deshacer ? `<button type="button" class="aviso-deshacer">${icono("atras")}Deshacer</button>` : ""}`;
    caja.append(el);
    const dura = deshacer ? 7000 : tipo === "error" ? 5200 : 3000;
    const cerrar = () => { el.classList.add("salir"); setTimeout(() => el.remove(), 400); };
    let reloj = setTimeout(cerrar, dura);
    if (deshacer) {
        el.addEventListener("mouseenter", () => clearTimeout(reloj));
        el.addEventListener("mouseleave", () => { reloj = setTimeout(cerrar, 2500); });
        const b = el.querySelector(".aviso-deshacer");
        b.addEventListener("click", async () => {
            clearTimeout(reloj);
            b.disabled = true;
            b.classList.add("cargando");
            try {
                await deshacer();
            } catch (err) {
                aviso(textoError(err), "error");
            }
            cerrar();
        });
    }
}

// ---------- Hoja (modal en PC, panel desde abajo en celular) ----------
const pilaHojas = [];

export function abrirHoja({ titulo, cuerpo = "", pie = "", ancho = "", alCerrar } = {}) {
    const fondo = document.createElement("div");
    fondo.className = "hoja-fondo";
    fondo.innerHTML = `
        <section class="hoja ${ancho}" role="dialog" aria-modal="true" aria-label="${esc(titulo)}">
            <header class="hoja-cabecera">
                <h2>${esc(titulo)}</h2>
                <button type="button" class="btn-icono" data-cerrar aria-label="Cerrar">${icono("cerrar")}</button>
            </header>
            <div class="hoja-cuerpo">${cuerpo}</div>
            ${pie ? `<footer class="hoja-pie">${pie}</footer>` : ""}
        </section>`;
    document.body.append(fondo);
    document.body.classList.add("con-hoja");
    requestAnimationFrame(() => fondo.classList.add("abierta"));

    const hoja = fondo.querySelector(".hoja");
    const cerrar = () => {
        const i = pilaHojas.indexOf(registro);
        if (i >= 0) pilaHojas.splice(i, 1);
        fondo.classList.remove("abierta");
        setTimeout(() => {
            fondo.remove();
            if (!pilaHojas.length) document.body.classList.remove("con-hoja");
        }, 180);
        alCerrar?.();
    };
    const registro = { cerrar, fondo };
    pilaHojas.push(registro);

    fondo.addEventListener("click", e => {
        if (e.target === fondo || e.target.closest("[data-cerrar]")) cerrar();
    });
    const primero = hoja.querySelector("input:not([type=hidden]):not([type=file]), select, textarea");
    if (primero && window.matchMedia("(min-width: 900px)").matches) setTimeout(() => primero.focus(), 60);
    return { hoja, cerrar, cuerpo: hoja.querySelector(".hoja-cuerpo"), pie: hoja.querySelector(".hoja-pie") };
}

document.addEventListener("keydown", e => {
    if (e.key === "Escape" && pilaHojas.length) pilaHojas[pilaHojas.length - 1].cerrar();
});

export function cerrarTodasLasHojas() {
    [...pilaHojas].forEach(h => h.cerrar());
}

export function confirmar(texto, { titulo = "¿Seguro?", si = "Sí, continuar", no = "Volver", peligro = false } = {}) {
    return new Promise(resolve => {
        let respondido = false;
        const h = abrirHoja({
            titulo,
            ancho: "hoja-chica",
            cuerpo: `<p class="texto-confirmar">${esc(texto)}</p>`,
            pie: `<button type="button" class="btn btn-sec" data-no>${esc(no)}</button>
                  <button type="button" class="btn ${peligro ? "btn-peligro" : "btn-pri"}" data-si>${esc(si)}</button>`,
            alCerrar: () => { if (!respondido) resolve(false); }
        });
        h.pie.querySelector("[data-no]").onclick = () => { respondido = true; resolve(false); h.cerrar(); };
        h.pie.querySelector("[data-si]").onclick = () => { respondido = true; resolve(true); h.cerrar(); };
    });
}

// Pone un botón en modo "cargando" mientras se ejecuta una acción.
export async function conCarga(boton, fn) {
    if (!boton || boton.disabled) return;
    const original = boton.innerHTML;
    boton.disabled = true;
    boton.classList.add("cargando");
    try {
        return await fn();
    } finally {
        boton.disabled = false;
        boton.classList.remove("cargando");
        boton.innerHTML = original;
    }
}

// ---------- Fotos ----------
export async function comprimirImagen(archivo, max = 1200) {
    const bitmap = await createImageBitmap(archivo);
    const escala = Math.min(1, max / Math.max(bitmap.width, bitmap.height));
    const w = Math.round(bitmap.width * escala);
    const h = Math.round(bitmap.height * escala);
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    canvas.getContext("2d").drawImage(bitmap, 0, 0, w, h);
    const blob = await new Promise(r => canvas.toBlob(r, "image/webp", 0.85));
    if (blob) return blob;
    return await new Promise(r => canvas.toBlob(r, "image/jpeg", 0.85));
}

export async function subirFoto(archivo, carpeta = "productos") {
    if (!archivo.type.startsWith("image/")) throw { hint: "mostrar", message: "Elige una imagen (foto)." };
    const blob = await comprimirImagen(archivo);
    const ext = blob.type === "image/webp" ? "webp" : "jpg";
    const ruta = `${carpeta}/${crypto.randomUUID()}.${ext}`;
    const { error } = await sb.storage.from(BUCKET_FOTOS).upload(ruta, blob, { contentType: blob.type, cacheControl: "31536000" });
    if (error) throw error;
    return sb.storage.from(BUCKET_FOTOS).getPublicUrl(ruta).data.publicUrl;
}

// ---------- WhatsApp ----------
export function celularWa(cel) {
    let d = String(cel || "").replace(/\D/g, "");
    if (!d) return "";
    if (d.length === 9 && d.startsWith("9")) d = "51" + d;
    return d;
}

export function enlaceWa(cel, texto) {
    const n = celularWa(cel);
    if (!n) return "";
    return `https://wa.me/${n}?text=${encodeURIComponent(texto)}`;
}

// ---------- Varios ----------
export function vacio(iconoNombre, titulo, texto = "", accion = "") {
    return `<div class="vacio">${icono(iconoNombre)}<h3>${esc(titulo)}</h3>${texto ? `<p>${esc(texto)}</p>` : ""}${accion}</div>`;
}

// Tono de color estable según el texto (para avatares y fotos vacías).
const TONOS = [28, 212, 262, 152, 336, 190, 44, 6];
export function tono(texto) {
    let h = 0;
    for (const c of String(texto || "")) h = (h * 31 + c.codePointAt(0)) >>> 0;
    return TONOS[h % TONOS.length];
}

export function iniciales(nombre) {
    const partes = String(nombre || "").trim().split(/\s+/).filter(Boolean);
    if (!partes.length) return "?";
    return ((partes[0][0] || "") + (partes.length > 1 ? partes[partes.length - 1][0] : "")).toUpperCase();
}

export function avatar(nombre, clase = "") {
    return `<span class="avatar ${clase}" style="--h:${tono(nombre)}" aria-hidden="true">${esc(iniciales(nombre))}</span>`;
}

// Foto de un formulario: sube la que se elige y recuerda solo la última.
// Al guardar, usar `await foto.esperar()` y luego `foto.url()`, para no
// guardar mientras la foto todavía se está subiendo.
export function controlFoto({ input, previa, carpeta, inicial = "", nombre = "?" }) {
    let url = inicial || "";
    let enCurso = null;
    let turno = 0;
    input.addEventListener("change", () => {
        const f = input.files[0];
        if (!f) return;
        const mio = ++turno;
        previa.innerHTML = `<div class="foto foto-vacia"><span class="giro"></span></div>`;
        enCurso = subirFoto(f, carpeta)
            .then(u => {
                if (mio !== turno) return;
                url = u;
                previa.innerHTML = fotoProducto(u, nombre);
            })
            .catch(ex => {
                if (mio !== turno) return;
                previa.innerHTML = fotoProducto(url, nombre);
                aviso(textoError(ex), "error");
            })
            .finally(() => { if (mio === turno) enCurso = null; });
    });
    return { url: () => url, esperar: () => enCurso || Promise.resolve() };
}

export function fotoProducto(url, nombre = "", clase = "") {
    const u = urlSegura(url);
    if (u) return `<img class="foto ${clase}" src="${esc(u)}" alt="${esc(nombre)}" loading="lazy">`;
    const ini = String(nombre || "?").trim().charAt(0).toUpperCase() || "?";
    return `<div class="foto foto-vacia ${clase}" style="--h:${tono(nombre)}" aria-hidden="true">${esc(ini)}</div>`;
}

export function chips(nombre, opciones, valor) {
    return `<div class="chips" role="radiogroup">${Object.entries(opciones).map(([k, v]) => `
        <label class="chip"><input type="radio" name="${esc(nombre)}" value="${esc(k)}" ${k === valor ? "checked" : ""}><span>${esc(v)}</span></label>`).join("")}</div>`;
}

export function debounce(fn, ms = 200) {
    let t;
    return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
}
