import { sb, esc, aviso, textoError, abrirHoja, cerrarTodasLasHojas, conCarga, avatar, nombreRol } from "./util.js";
import { icono } from "./iconos.js";
import * as datos from "./datos.js";
import { activarTooltips, animarAlVer, animarCifras, olvidarEsperas } from "./graficos.js";
import { htmlWidgets, accionWidget } from "./widgets.js";
import { iniciarEquipo, detenerEquipo, alternarChat, cerrarChat } from "./equipo.js";

const SECCIONES = [
    { id: "inicio", nombre: "Inicio", icono: "inicio", sub: "Así va tu negocio", cargar: () => import("./vistas/inicio.js") },
    { id: "ventas", nombre: "Ventas", icono: "ventas", sub: "Registra y revisa todo lo que vendes", cargar: () => import("./vistas/ventas.js") },
    { id: "encargos", nombre: "Encargos", icono: "encargos", sub: "Pedidos de tus clientes, adelantos y cuotas", cargar: () => import("./vistas/encargos.js") },
    { id: "productos", nombre: "Productos", icono: "productos", sub: "Tu almacén: stock, costos y precios", cargar: () => import("./vistas/productos.js") },
    { id: "compras", nombre: "Compras", icono: "compras", sub: "Pedidos a proveedores y lo que viene en camino", cargar: () => import("./vistas/compras.js") },
    { id: "caja", nombre: "Caja", icono: "caja", sub: "Todo el dinero que entra y sale", cargar: () => import("./vistas/caja.js") },
    { id: "actividad", nombre: "Actividad", icono: "actividad", sub: "Quién hizo cada cambio y cuándo", cargar: () => import("./vistas/actividad.js") },
    { id: "usuarios", nombre: "Usuarios", icono: "usuario", sub: "Quién entra al panel y qué puede hacer", soloAdmin: true, cargar: () => import("./vistas/usuarios.js") },
    { id: "ajustes", nombre: "Ajustes", icono: "ajustes", sub: "Tu cuenta y avisos al celular", cargar: () => import("./vistas/ajustes.js") }
];
const EN_BARRA_MOVIL = ["inicio", "ventas", "encargos", "productos"];
const CON_INSIGNIA = ["encargos", "productos", "compras"];

const app = document.getElementById("app");
const estado = { sesion: null, miembro: null, seccion: null };
const visibles = () => SECCIONES.filter(s => !s.soloAdmin || estado.miembro?.es_admin);

activarTooltips();

// ---------------------------------------------------------------------
// Acceso
// ---------------------------------------------------------------------
function cajaAcceso(contenido, conFirma = true) {
    return `
    <main class="login">
        <section class="login-caja">
            <img class="login-logo" src="assets/logo-192.png" alt="EmTri Store" width="116" height="116">
            ${contenido}
        </section>
        ${conFirma ? `<p class="firma">Hecho por GRUPO TENNO</p>` : ""}
    </main>`;
}

function pantallaLogin() {
    app.innerHTML = cajaAcceso(`
        <p class="login-ceja">EmTri Store</p>
        <h1>Panel de gestión</h1>
        <p class="login-sub">Ingresa con tu correo del negocio.</p>
        <form id="formLogin" class="form" novalidate>
            <label class="campo"><span>Correo</span>
                <input type="email" name="email" autocomplete="username" inputmode="email" required></label>
            <label class="campo"><span>Contraseña</span>
                <input type="password" name="password" autocomplete="current-password" required></label>
            <p class="form-error" hidden></p>
            <button class="btn btn-pri btn-grande" type="submit">Entrar</button>
        </form>
        <p class="nota-login">¿Olvidaste tu contraseña? Pídele a un administrador que te ponga una nueva.</p>`);

    const form = document.getElementById("formLogin");
    const err = form.querySelector(".form-error");
    form.addEventListener("submit", async e => {
        e.preventDefault();
        err.hidden = true;
        const email = form.email.value.trim();
        const password = form.password.value;
        if (!email || !password) {
            err.textContent = "Escribe tu correo y tu contraseña.";
            err.hidden = false;
            return;
        }
        await conCarga(form.querySelector("button[type=submit]"), async () => {
            const { error } = await sb.auth.signInWithPassword({ email, password });
            if (error) {
                err.textContent = textoError(error);
                err.hidden = false;
            }
        });
    });
}

// Primera vez (o después de que un administrador le puso una contraseña nueva).
function pantallaNuevaClave() {
    app.innerHTML = cajaAcceso(`
        <p class="login-ceja">Bienvenido${estado.miembro?.nombre ? ", " + esc(estado.miembro.nombre) : ""}</p>
        <h1>Crea tu contraseña</h1>
        <p class="login-sub">Es tu primera vez con esta contraseña. Elige una que solo tú sepas.</p>
        <form id="formClave" class="form" novalidate>
            <label class="campo"><span>Contraseña nueva (mínimo 8)</span>
                <input type="password" name="p1" autocomplete="new-password" minlength="8" required></label>
            <label class="campo"><span>Repítela</span>
                <input type="password" name="p2" autocomplete="new-password" minlength="8" required></label>
            <p class="form-error" hidden></p>
            <button class="btn btn-pri btn-grande" type="submit">Guardar contraseña</button>
        </form>
        <button type="button" class="enlace" id="btnSalirClave">Salir</button>`, false);
    document.getElementById("btnSalirClave").onclick = () => sb.auth.signOut();
    const form = document.getElementById("formClave");
    const err = form.querySelector(".form-error");
    form.addEventListener("submit", async e => {
        e.preventDefault();
        err.hidden = true;
        if (form.p1.value.length < 8) { err.textContent = "Usa al menos 8 caracteres."; err.hidden = false; return; }
        if (form.p1.value !== form.p2.value) { err.textContent = "Las contraseñas no coinciden."; err.hidden = false; return; }
        await conCarga(form.querySelector("button"), async () => {
            const { error } = await sb.auth.updateUser({ password: form.p1.value });
            if (error) {
                err.textContent = /different from the old|same_password/i.test(error.message || "") ? "Usa una contraseña distinta a la que te dieron." : textoError(error);
                err.hidden = false;
                return;
            }
            aviso("Contraseña guardada. ¡Bienvenido!");
            estado.miembro = null;
            iniciarPanel();
        });
    });
}

function pantallaSinAcceso() {
    app.innerHTML = cajaAcceso(`
        <p class="login-ceja">EmTri Store</p>
        <h1>Sin acceso</h1>
        <p class="login-sub">Tu usuario existe, pero todavía no fue habilitado para este panel. Pide a un administrador que te agregue.</p>
        <button class="btn btn-sec btn-grande" id="btnSalir">Salir</button>`, false);
    document.getElementById("btnSalir").onclick = () => sb.auth.signOut();
}

// ---------------------------------------------------------------------
// Estructura del panel
// ---------------------------------------------------------------------
function pintarEstructura() {
    const m = estado.miembro;
    const enlace = s => `<a href="#${s.id}" class="nav-item" data-seccion="${s.id}">${icono(s.icono)}<span>${s.nombre}</span>${CON_INSIGNIA.includes(s.id) ? `<span class="insignia" data-insignia="${s.id}" hidden></span>` : ""}</a>`;
    const principales = visibles().filter(s => !["ajustes", "usuarios"].includes(s.id));
    const configuracion = visibles().filter(s => ["ajustes", "usuarios"].includes(s.id));
    app.innerHTML = `
    <div class="panel">
        <div class="ventana-col">
            <div class="ventana">
                <aside class="lateral">
                    <div class="marca">
                        <img src="assets/logo-64.png" alt="" width="42" height="42">
                        <div><strong>EmTri Store</strong><small>Panel de gestión</small></div>
                    </div>
                    <nav class="nav-lateral" aria-label="Secciones">${principales.map(enlace).join("")}</nav>
                    <div class="lateral-pie">
                        <nav class="nav-lateral" aria-label="Configuración">${configuracion.map(enlace).join("")}</nav>
                        <div class="quien">
                            ${avatar(m.nombre)}
                            <div><strong>${esc(m.nombre)}</strong><small>${nombreRol(m.rol)}</small></div>
                            <button class="btn-icono" data-accion="salir" aria-label="Salir" title="Salir">${icono("salir")}</button>
                        </div>
                        <p class="firma">Hecho por GRUPO TENNO</p>
                    </div>
                </aside>
                <div class="principal">
                    <header class="cabecera">
                        <img class="cabecera-logo" src="assets/logo-64.png" alt="" width="36" height="36">
                        <div class="cabecera-titulos">
                            <h1><span class="titulo-largo" id="tituloLargo">Inicio</span><span class="titulo-corto" id="tituloCorto">Inicio</span></h1>
                            <p class="cabecera-sub" id="subtituloSeccion"></p>
                        </div>
                        <div class="cabecera-acciones">
                            <button class="btn btn-sec btn-chat" data-accion="chat" aria-label="Chat del equipo" title="Chat del equipo">${icono("chat")}<span>Equipo</span><span class="insignia" data-chat-insignia hidden></span></button>
                            <button class="btn btn-pri btn-venta-rapida" data-accion="nueva-venta">${icono("plus")}<span>Nueva venta</span></button>
                            <a href="#ajustes" class="avatar-enlace" title="Mi cuenta" aria-label="Mi cuenta">${avatar(m.nombre)}</a>
                        </div>
                    </header>
                    <main id="vista" class="vista" tabindex="-1"></main>
                    <p class="firma firma-movil">Hecho por GRUPO TENNO</p>
                </div>
            </div>
            <div class="agarre" aria-hidden="true"><i></i><i></i></div>
        </div>
        <aside class="widgets" id="widgets" aria-label="Resumen rápido"></aside>
        <nav class="barra-movil" aria-label="Secciones">
            ${SECCIONES.filter(s => EN_BARRA_MOVIL.includes(s.id)).map(enlace).join("")}
            <button class="nav-item" data-accion="mas">${icono("mas")}<span>Más</span></button>
        </nav>
    </div>`;
}

// Un solo listener para los botones de la estructura (se registra una vez).
app.addEventListener("click", async e => {
    if (!estado.miembro) return;
    const w = e.target.closest("#widgets [data-widget]");
    if (w) return accionWidget(w);
    const b = e.target.closest("[data-accion]");
    if (!b) return;
    const accion = b.dataset.accion;
    if (accion === "salir") return salir();
    if (accion === "mas") return menuMas();
    if (accion === "chat") return alternarChat();
    if (accion === "nueva-venta") {
        cerrarChat();
        const m = await import("./vistas/ventas.js");
        m.nuevaVenta(ctx());
    }
});

function menuMas() {
    const otras = visibles().filter(s => !EN_BARRA_MOVIL.includes(s.id));
    const h = abrirHoja({
        titulo: "Más opciones",
        cuerpo: `<div class="menu-mas">
            ${otras.map(s => `<a href="#${s.id}" class="menu-mas-item">${icono(s.icono)}<span>${s.nombre}</span>${icono("flecha", "ico-fin")}</a>`).join("")}
            <button class="menu-mas-item" data-salir>${icono("salir")}<span>Salir</span></button>
        </div>
        <p class="nota-centro">Conectado como ${esc(estado.miembro.nombre)}</p>`
    });
    h.cuerpo.addEventListener("click", e => {
        if (e.target.closest("a")) h.cerrar();
        if (e.target.closest("[data-salir]")) { h.cerrar(); salir(); }
    });
}

async function salir() {
    await sb.auth.signOut();
}

// ---------------------------------------------------------------------
// Widgets y contadores del menú
// ---------------------------------------------------------------------
function actualizarInsignias(r) {
    const valores = {
        encargos: Number(r.por_cobrar?.por_entregar || 0) + Number(r.por_cobrar?.atrasados || 0),
        productos: Number(r.stock?.agotados || 0) + Number(r.stock?.bajos || 0),
        compras: Number(r.compras_atrasadas || 0)
    };
    document.querySelectorAll("[data-insignia]").forEach(el => {
        const n = valores[el.dataset.insignia] || 0;
        el.textContent = n > 9 ? "9+" : String(n);
        el.hidden = !n;
    });
}

let widgetsPintados = false;
function pintarWidgets(r) {
    const caja = document.getElementById("widgets");
    if (!caja) return;
    caja.classList.toggle("sin-entrada", widgetsPintados);
    caja.innerHTML = htmlWidgets(r);
    if (!widgetsPintados && getComputedStyle(caja).display !== "none") animarCifras(caja);
    widgetsPintados = true;
}

async function refrescarWidgets(forzar = false) {
    try {
        const r = await datos.resumen(forzar);
        if (!estado.miembro) return;
        actualizarInsignias(r);
        pintarWidgets(r);
    } catch {
        // Los widgets son un extra: si fallan, la sección principal ya muestra el error.
    }
}

function encabezado({ titulo, sub } = {}) {
    if (titulo !== undefined) document.getElementById("tituloLargo").textContent = titulo;
    if (sub !== undefined) document.getElementById("subtituloSeccion").textContent = sub;
}

function ctx() {
    return {
        miembro: estado.miembro,
        navegar: id => { location.hash = id; },
        recargar: () => mostrarSeccion(estado.seccion, true),
        encabezado,
        resumenListo: r => { actualizarInsignias(r); pintarWidgets(r); }
    };
}

let turno = 0;
async function mostrarSeccion(id, forzar = false) {
    const s = visibles().find(x => x.id === id) || SECCIONES[0];
    if (s.id === estado.seccion && !forzar) return;
    const cambioDeSeccion = s.id !== estado.seccion;
    estado.seccion = s.id;
    const mio = ++turno;

    document.querySelectorAll("[data-seccion]").forEach(a => {
        const activo = a.dataset.seccion === s.id;
        a.classList.toggle("activo", activo);
        if (activo) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current");
    });
    document.querySelector(".barra-movil [data-accion=mas]")?.classList.toggle("activo", !EN_BARRA_MOVIL.includes(s.id));
    if (cambioDeSeccion) {
        document.getElementById("tituloCorto").textContent = s.nombre;
        encabezado({ titulo: s.nombre, sub: s.sub });
    }
    document.body.dataset.seccion = s.id;
    document.title = `${s.nombre} · Panel EmTri Store`;

    const vista = document.getElementById("vista");
    if (!forzar) vista.innerHTML = `<div class="cargando-vista"><span class="giro"></span>Cargando…</div>`;
    try {
        const mod = await s.cargar();
        if (mio !== turno) return;
        const cont = document.createElement("div");
        cont.className = `seccion seccion-${s.id}${forzar ? " sin-entrada" : ""}`;
        await mod.mostrar(cont, ctx());
        if (mio !== turno) return;
        vista.replaceChildren(cont);
        olvidarEsperas();
        if (!forzar) {
            vista.scrollTop = 0;
            window.scrollTo(0, 0);
            animarCifras(cont);
            animarAlVer(cont);
        }
    } catch (err) {
        if (mio !== turno) return;
        vista.innerHTML = `<div class="vacio">${icono("alerta")}<h3>No pudimos cargar esta sección</h3><p>${esc(textoError(err))}</p>
            <button class="btn btn-sec" id="btnReintentar">Reintentar</button></div>`;
        document.getElementById("btnReintentar").onclick = () => mostrarSeccion(s.id, true);
    }
    if (s.id !== "inicio") refrescarWidgets();
}

window.addEventListener("hashchange", () => {
    if (!estado.miembro) return;
    cerrarTodasLasHojas();
    mostrarSeccion(location.hash.slice(1) || "inicio");
});

// Cuando otra pantalla guarda algo, se vuelve a pintar la sección actual.
window.addEventListener("emtri:cambio", e => {
    datos.invalidar(...(e.detail?.invalidar || []), "resumen");
    if (!estado.miembro) return;
    mostrarSeccion(estado.seccion, true);
    if (estado.seccion !== "inicio") refrescarWidgets(true);
});

// ---------------------------------------------------------------------
// Arranque
// ---------------------------------------------------------------------
async function iniciarPanel() {
    if (!estado.sesion) {
        delete document.body.dataset.rol;
        estado.miembro = null;
        estado.seccion = null;
        widgetsPintados = false;
        datos.invalidar();
        olvidarEsperas();
        cerrarTodasLasHojas();
        detenerEquipo();
        return pantallaLogin();
    }
    const { data, error } = await sb.from("miembros").select("user_id, nombre, es_admin, rol, activo, debe_cambiar_clave")
        .eq("user_id", estado.sesion.user.id).maybeSingle();
    if (error) {
        app.innerHTML = `<div class="vacio">${icono("alerta")}<h3>No pudimos conectar</h3><p>${esc(textoError(error))}</p>
            <button class="btn btn-sec" onclick="location.reload()">Reintentar</button></div>`;
        return;
    }
    if (!data || !data.activo) { detenerEquipo(); return pantallaSinAcceso(); }
    if (data.debe_cambiar_clave) {
        estado.miembro = data;
        return pantallaNuevaClave();
    }
    document.body.dataset.rol = data.rol;

    const yaPintado = estado.miembro?.user_id === data.user_id && estado.miembro?.rol === data.rol && document.getElementById("vista");
    estado.miembro = data;
    if (yaPintado) return;
    estado.seccion = null;
    widgetsPintados = false;
    pintarEstructura();
    iniciarEquipo(data);
    mostrarSeccion(location.hash.slice(1) || "inicio");
}

sb.auth.onAuthStateChange((evento, sesion) => {
    const antes = estado.sesion?.user?.id;
    estado.sesion = sesion;
    if (evento === "TOKEN_REFRESHED" || evento === "USER_UPDATED" || (evento === "SIGNED_IN" && antes === sesion?.user?.id && estado.miembro)) return;
    // Se difiere para no llamar a Supabase dentro del propio callback de auth.
    setTimeout(iniciarPanel, 0);
});
