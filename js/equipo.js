// Trabajo en equipo: chat de apuntes en vivo, lo que va haciendo cada uno
// y "quién lo hizo" en cada detalle.
import { sb, esc, avatar, hora, diaRelativo, aviso, textoError, confirmar } from "./util.js";
import { icono } from "./iconos.js";

export const MODULOS = {
    ventas: { nombre: "Ventas", icono: "ventas" },
    encargos: { nombre: "Encargos", icono: "encargos" },
    productos: { nombre: "Productos", icono: "productos" },
    compras: { nombre: "Compras", icono: "compras" },
    caja: { nombre: "Caja", icono: "caja" },
    usuarios: { nombre: "Usuarios", icono: "usuario" }
};

const LIMITE = 80;
const fmtDia = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Lima", year: "numeric", month: "2-digit", day: "2-digit" });
const diaDe = ts => fmtDia.format(new Date(ts));

let yo = null;            // miembro conectado
let nombres = new Map();  // user_id -> nombre
let canal = null;
let feed = [];            // notas y eventos, del más antiguo al más nuevo
let soloMensajes = false;
let abierto = false;
let refrescoPendiente = null;

// ---------------------------------------------------------------------
// Nombres del equipo
// ---------------------------------------------------------------------
let cargaEquipo = null;
export function cargarEquipo() {
    cargaEquipo = sb.from("miembros").select("user_id, nombre").then(({ data }) => {
        nombres = new Map((data || []).map(m => [m.user_id, m.nombre]));
        return nombres;
    });
    return cargaEquipo;
}
// Espera a tener los nombres (sin volver a pedirlos si ya están).
export const equipoListo = () => (cargaEquipo || cargarEquipo()).catch(() => nombres);
export const nombreDe = id => (id && nombres.get(id)) || "";

// ---------------------------------------------------------------------
// "Quién lo hizo" dentro de un detalle
// ---------------------------------------------------------------------
export async function pintarQuien(contenedor, modulo, id) {
    if (!contenedor || !id) return;
    const { data, error } = await sb.from("historial").select("user_id, autor, texto, creado")
        .eq("modulo", modulo).eq("registro_id", id).order("id").limit(30);
    if (error || !data?.length || !contenedor.isConnected) return;
    contenedor.innerHTML = `<h3>Quién lo hizo</h3>
        <div class="quien-lo-hizo">${data.map(h => `
            <div class="qlh">
                ${avatar(nombreDe(h.user_id) || h.autor || "?", "avatar-chico")}
                <p><strong>${esc(nombreDe(h.user_id) || h.autor || "Alguien")}</strong> ${esc(h.texto)}
                <small>${diaRelativo(diaDe(h.creado))} · ${hora(h.creado)}</small></p>
            </div>`).join("")}</div>`;
}

// ---------------------------------------------------------------------
// Chat del equipo
// ---------------------------------------------------------------------
const claveVisto = () => `emtri_chat_visto_${yo?.user_id}`;
const visto = () => localStorage.getItem(claveVisto()) || "1970-01-01T00:00:00Z";

function sinLeer() {
    const desde = visto();
    return feed.filter(x => x.tipo === "nota" && x.user_id !== yo.user_id && x.creado > desde).length;
}

function pintarInsignia() {
    const n = abierto ? 0 : sinLeer();
    document.querySelectorAll("[data-chat-insignia]").forEach(el => {
        el.textContent = n > 9 ? "9+" : String(n);
        el.hidden = !n;
    });
}

function marcarVisto() {
    const ultimo = feed.length ? feed[feed.length - 1].creado : new Date().toISOString();
    if (ultimo > visto()) localStorage.setItem(claveVisto(), ultimo);
    pintarInsignia();
}

function htmlItem(x) {
    const quien = nombreDe(x.user_id) || x.autor || "Alguien";
    if (x.tipo === "evento") {
        const m = MODULOS[x.modulo] || MODULOS.ventas;
        return `<a class="chat-evento" href="#${x.modulo}" title="Ir a ${esc(m.nombre)}">
            <span class="chat-evento-ico">${icono(m.icono)}</span>
            <span><strong>${esc(x.user_id === yo.user_id ? "Tú" : quien)}</strong> ${esc(x.texto)} <small>${hora(x.creado)}</small></span></a>`;
    }
    const mia = x.user_id === yo.user_id;
    const puedeBorrar = mia || yo.rol === "admin";
    return `<div class="chat-msj ${mia ? "mia" : ""}" data-id="${x.id}">
        ${mia ? "" : avatar(quien, "avatar-chico")}
        <div class="chat-burbuja">
            ${mia ? "" : `<strong>${esc(quien)}</strong>`}
            <p>${esc(x.texto)}</p>
            <small>${hora(x.creado)}${puedeBorrar ? ` · <button type="button" class="chat-borrar" data-borrar="${x.id}">Borrar</button>` : ""}</small>
        </div>
    </div>`;
}

function pintarLista() {
    const lista = document.getElementById("chatLista");
    if (!lista) return;
    const items = soloMensajes ? feed.filter(x => x.tipo === "nota") : feed;
    if (!items.length) {
        lista.innerHTML = `<div class="chat-vacio">${icono("chat")}<p>${soloMensajes ? "Todavía no hay mensajes." : "Aquí verán sus apuntes y lo que va haciendo cada uno."}</p><small>Escribe el primero 👇</small></div>`;
        return;
    }
    let dia = "";
    lista.innerHTML = items.map(x => {
        const d = diaDe(x.creado);
        const sep = d !== dia ? `<div class="chat-dia"><span>${diaRelativo(d)}</span></div>` : "";
        dia = d;
        return sep + htmlItem(x);
    }).join("");
    lista.scrollTop = lista.scrollHeight;
}

function agregar(x) {
    if (feed.some(y => y.tipo === x.tipo && y.id === x.id)) return;
    feed.push(x);
    feed.sort((a, b) => a.creado < b.creado ? -1 : a.creado > b.creado ? 1 : 0);
    if (feed.length > LIMITE * 2) feed = feed.slice(-LIMITE * 2);
    if (abierto) { pintarLista(); marcarVisto(); } else pintarInsignia();
}

async function cargarFeed() {
    const [notas, eventos] = await Promise.all([
        sb.from("notas").select("id, user_id, texto, creado").order("id", { ascending: false }).limit(LIMITE),
        sb.from("historial").select("id, user_id, autor, modulo, texto, creado").order("id", { ascending: false }).limit(LIMITE)
    ]);
    feed = [
        ...(notas.data || []).map(n => ({ ...n, tipo: "nota" })),
        ...(eventos.data || []).map(h => ({ ...h, tipo: "evento" }))
    ].sort((a, b) => a.creado < b.creado ? -1 : a.creado > b.creado ? 1 : 0);
    if (abierto) pintarLista();
    pintarInsignia();
}

// Cuando otra persona cambia algo, la pantalla se actualiza sola
// (si no hay un formulario abierto, para no interrumpir).
function refrescarPorOtro(modulo) {
    clearTimeout(refrescoPendiente);
    refrescoPendiente = setTimeout(() => {
        if (document.body.classList.contains("con-hoja")) return refrescarPorOtro(modulo);
        window.dispatchEvent(new CustomEvent("emtri:cambio", { detail: { invalidar: modulo === "productos" || modulo === "ventas" || modulo === "compras" ? ["productos"] : [] } }));
    }, 1200);
}

function conectar() {
    canal = sb.channel("equipo-emtri")
        .on("postgres_changes", { event: "INSERT", schema: "public", table: "notas" }, ({ new: n }) => {
            agregar({ ...n, tipo: "nota" });
            if (!abierto && n.user_id !== yo.user_id) {
                aviso(`${nombreDe(n.user_id) || "Alguien"}: ${n.texto.length > 70 ? n.texto.slice(0, 70) + "…" : n.texto}`, "chat");
            }
        })
        .on("postgres_changes", { event: "DELETE", schema: "public", table: "notas" }, ({ old }) => {
            feed = feed.filter(x => !(x.tipo === "nota" && x.id === old.id));
            if (abierto) pintarLista(); else pintarInsignia();
        })
        .on("postgres_changes", { event: "INSERT", schema: "public", table: "historial" }, ({ new: h }) => {
            agregar({ ...h, tipo: "evento" });
            if (h.user_id !== yo.user_id) refrescarPorOtro(h.modulo);
        })
        .subscribe(estado => {
            // Al reconectar (celular que vuelve de segundo plano) se recupera lo que pasó.
            if (estado === "SUBSCRIBED") cargarFeed().catch(() => {});
        });
}

function pintarPanel() {
    document.getElementById("chatPanel")?.remove();
    const panel = document.createElement("section");
    panel.id = "chatPanel";
    panel.className = "chat-panel";
    panel.setAttribute("role", "dialog");
    panel.setAttribute("aria-label", "Chat del equipo");
    panel.hidden = true;
    panel.innerHTML = `
        <header class="chat-cabecera">
            <div><h2>Equipo</h2><small>Apuntes y lo que va haciendo cada uno</small></div>
            <button type="button" class="btn-icono" data-chat-cerrar aria-label="Cerrar">${icono("cerrar")}</button>
        </header>
        <div class="chat-filtro" role="radiogroup">
            <button type="button" class="activo" data-filtro="todo">Todo</button>
            <button type="button" data-filtro="mensajes">Solo mensajes</button>
        </div>
        <div class="chat-lista" id="chatLista" aria-live="polite"></div>
        <form class="chat-escribir" id="chatForm">
            <textarea name="texto" rows="1" maxlength="1000" placeholder="Escribe un apunte para el equipo…" aria-label="Mensaje"></textarea>
            <button type="submit" class="btn btn-pri chat-enviar" aria-label="Enviar">${icono("enviar")}</button>
        </form>`;
    document.body.append(panel);

    const form = panel.querySelector("#chatForm");
    const txt = form.texto;
    const ajustar = () => { txt.style.height = "auto"; txt.style.height = Math.min(txt.scrollHeight, 130) + "px"; };
    txt.addEventListener("input", ajustar);
    txt.addEventListener("keydown", e => {
        if (e.key === "Enter" && !e.shiftKey && window.matchMedia("(min-width: 900px)").matches) {
            e.preventDefault();
            form.requestSubmit();
        }
    });
    form.addEventListener("submit", async e => {
        e.preventDefault();
        const texto = txt.value.trim();
        if (!texto) return;
        const boton = form.querySelector("button");
        boton.disabled = true;
        const { data, error } = await sb.from("notas").insert({ texto }).select("id, user_id, texto, creado").single();
        boton.disabled = false;
        if (error) return aviso(textoError(error), "error");
        txt.value = "";
        ajustar();
        agregar({ ...data, tipo: "nota" });
        txt.focus();
    });

    panel.addEventListener("click", async e => {
        if (e.target.closest("[data-chat-cerrar]")) return cerrarChat();
        if (e.target.closest(".chat-evento")) {
            if (window.matchMedia("(max-width: 899px)").matches) cerrarChat();
            return;
        }
        const f = e.target.closest("[data-filtro]");
        if (f) {
            soloMensajes = f.dataset.filtro === "mensajes";
            panel.querySelectorAll("[data-filtro]").forEach(b => b.classList.toggle("activo", b === f));
            return pintarLista();
        }
        const b = e.target.closest("[data-borrar]");
        if (b) {
            if (!(await confirmar("Este mensaje se borrará para todos.", { titulo: "¿Borrar mensaje?", si: "Sí, borrar", peligro: true }))) return;
            const id = Number(b.dataset.borrar);
            const { error } = await sb.from("notas").delete().eq("id", id);
            if (error) return aviso(textoError(error), "error");
            feed = feed.filter(x => !(x.tipo === "nota" && x.id === id));
            pintarLista();
        }
    });
}

export function abrirChat() {
    const panel = document.getElementById("chatPanel");
    if (!panel) return;
    abierto = true;
    panel.hidden = false;
    document.body.classList.add("con-chat");
    requestAnimationFrame(() => panel.classList.add("abierto"));
    pintarLista();
    marcarVisto();
    if (window.matchMedia("(min-width: 900px)").matches) panel.querySelector("textarea").focus();
}

export function cerrarChat() {
    const panel = document.getElementById("chatPanel");
    abierto = false;
    document.body.classList.remove("con-chat");
    if (!panel) return;
    panel.classList.remove("abierto");
    setTimeout(() => { if (!abierto) panel.hidden = true; }, 200);
    pintarInsignia();
}

export const alternarChat = () => (abierto ? cerrarChat() : abrirChat());

document.addEventListener("keydown", e => {
    if (e.key === "Escape" && abierto && !document.body.classList.contains("con-hoja")) cerrarChat();
});

export async function iniciarEquipo(miembro) {
    detenerEquipo();
    yo = miembro;
    pintarPanel();
    await equipoListo();
    conectar();
}

export function detenerEquipo() {
    if (canal) sb.removeChannel(canal);
    canal = null;
    feed = [];
    abierto = false;
    cargaEquipo = null;
    document.body.classList.remove("con-chat");
    document.getElementById("chatPanel")?.remove();
    clearTimeout(refrescoPendiente);
}

