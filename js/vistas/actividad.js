// Actividad: todo lo que hizo cada persona en el panel, del más nuevo al más antiguo.
import { sb, esc, hora, diaRelativo, avatar, vacio } from "../util.js";
import { icono } from "../iconos.js";
import { MODULOS, cargarEquipo, nombreDe } from "../equipo.js";

const POR_PAGINA = 60;
const fmtDia = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Lima", year: "numeric", month: "2-digit", day: "2-digit" });
const diaDe = ts => fmtDia.format(new Date(ts));

let persona = "";
let modulo = "";
let cantidad = POR_PAGINA;

export async function mostrar(cont, ctx) {
    let q = sb.from("historial").select("id, user_id, autor, modulo, registro_id, texto, creado")
        .order("id", { ascending: false }).limit(cantidad + 1);
    if (persona) q = q.eq("user_id", persona);
    if (modulo) q = q.eq("modulo", modulo);
    const [{ data, error }, equipo] = await Promise.all([q, cargarEquipo()]);
    if (error) throw error;

    const hayMas = data.length > cantidad;
    const filas = data.slice(0, cantidad);
    const dias = new Map();
    filas.forEach(h => {
        const d = diaDe(h.creado);
        if (!dias.has(d)) dias.set(d, []);
        dias.get(d).push(h);
    });
    const yo = ctx.miembro.user_id;

    cont.innerHTML = `
        <div class="filtros" aria-label="Persona">
            <button class="filtro ${!persona ? "activo" : ""}" data-persona="">Todos</button>
            ${[...equipo.entries()].sort((a, b) => a[1].localeCompare(b[1])).map(([id, nombre]) => `
                <button class="filtro ${persona === id ? "activo" : ""}" data-persona="${esc(id)}">${id === yo ? "Yo" : esc(nombre)}</button>`).join("")}
        </div>
        <div class="filtros" aria-label="Sección">
            <button class="filtro ${!modulo ? "activo" : ""}" data-modulo="">Todo</button>
            ${Object.entries(MODULOS).map(([k, m]) => `<button class="filtro ${modulo === k ? "activo" : ""}" data-modulo="${k}">${m.nombre}</button>`).join("")}
        </div>
        ${filas.length ? `<div class="lista">${[...dias.entries()].map(([d, lista]) => `
            <div class="grupo-dia"><span>${diaRelativo(d)}</span><span>${lista.length} ${lista.length === 1 ? "cambio" : "cambios"}</span></div>
            ${lista.map(h => {
                const quien = nombreDe(h.user_id) || h.autor || "Alguien";
                const m = MODULOS[h.modulo] || MODULOS.ventas;
                return `<a class="item item-actividad" href="#${h.modulo}">
                    ${avatar(quien)}
                    <div class="item-cuerpo"><span class="item-titulo-normal"><strong>${esc(h.user_id === yo ? "Tú" : quien)}</strong> ${esc(h.texto)}</span>
                        <span class="item-sub">${icono(m.icono, "ico-mini")} ${m.nombre} · ${hora(h.creado)}</span></div>
                </a>`;
            }).join("")}`).join("")}
        </div>
        ${hayMas ? `<button class="btn btn-sec ancho" data-mas>Ver más</button>` : ""}`
        : vacio("actividad", "Todavía no hay cambios", persona || modulo ? "Prueba con otro filtro." : "Aquí aparecerá cada venta, producto, compra o encargo que registre el equipo, con el nombre de quien lo hizo.")}`;

    cont.addEventListener("click", e => {
        const p = e.target.closest("[data-persona]");
        const m = e.target.closest("[data-modulo]");
        if (p) { persona = p.dataset.persona; cantidad = POR_PAGINA; }
        else if (m) { modulo = m.dataset.modulo; cantidad = POR_PAGINA; }
        else if (e.target.closest("[data-mas]")) cantidad += POR_PAGINA;
        else return;
        ctx.recargar();
    });
}
