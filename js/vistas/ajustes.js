import { sb, esc, fechaLima, aviso, textoError, abrirHoja, confirmar, conCarga } from "../util.js";
import { icono } from "../iconos.js";
import * as datos from "../datos.js";

const AVISOS = {
    avisar_venta: ["Cada venta", "Te llega el detalle y el monto."],
    avisar_abono: ["Pagos de encargos", "Adelantos y abonos, con el saldo que queda."],
    avisar_stock_bajo: ["Stock bajo o agotado", "Cuando un producto llega a su mínimo."],
    avisar_encargo_llego: ["Encargo que llegó", "Cuando marcas un encargo como “Llegó”."],
    avisar_atrasos: ["Resumen de atrasos", "Cada mañana a las 9:00 si hay encargos o compras atrasadas."]
};

export async function mostrar(cont, ctx) {
    const admin = ctx.miembro.es_admin;
    cont.innerHTML = `
        <section class="tarjeta">
            <div class="tarjeta-cab"><h3>Mi cuenta</h3></div>
            <div class="lista-simple">
                <div><span>Nombre</span><strong>${esc(ctx.miembro.nombre)}</strong></div>
                <div><span>Rol</span><strong>${admin ? "Administrador" : "Vendedor"}</strong></div>
            </div>
            <button class="btn btn-sec mt" data-clave>Cambiar mi contraseña</button>
        </section>
        ${admin ? `
        <section class="tarjeta" id="tarjetaTelegram"><div class="cargando-vista"><span class="giro"></span>Cargando avisos…</div></section>
        <section class="tarjeta" id="tarjetaUsuarios"><div class="cargando-vista"><span class="giro"></span>Cargando usuarios…</div></section>
        <section class="tarjeta" id="tarjetaCategorias"></section>
        <section class="tarjeta">
            <div class="tarjeta-cab"><h3>Datos de ejemplo</h3></div>
            <p class="texto-2">El panel trae algunos productos, ventas y encargos de ejemplo (con la etiqueta <span class="etq etq-ejemplo">Ejemplo</span>) para que veas cómo funciona. Cuando empieces con tus datos reales, bórralos aquí.</p>
            <button class="btn btn-peligro mt" data-borrar-ejemplo>${icono("basura")}Borrar datos de ejemplo</button>
        </section>` : `<p class="nota-centro">Los avisos de Telegram y los usuarios los configura un administrador.</p>`}`;

    cont.querySelector("[data-clave]").onclick = cambiarClave;
    if (!admin) return;

    cont.querySelector("[data-borrar-ejemplo]").onclick = async ev => {
        if (!await confirmar("Se borrarán todos los productos, ventas, encargos, compras y movimientos marcados como ejemplo. Tus datos reales no se tocan.", { titulo: "¿Borrar datos de ejemplo?", si: "Sí, borrar", peligro: true })) return;
        await conCarga(ev.target.closest("button"), async () => {
            const { error } = await sb.rpc("borrar_datos_ejemplo");
            if (error) return aviso(textoError(error), "error");
            aviso("Datos de ejemplo borrados.");
            datos.invalidar();
            window.dispatchEvent(new CustomEvent("emtri:cambio"));
        });
    };

    await Promise.all([pintarTelegram(cont.querySelector("#tarjetaTelegram")), pintarUsuarios(cont.querySelector("#tarjetaUsuarios"), ctx), pintarCategorias(cont.querySelector("#tarjetaCategorias"))]);
}

function cambiarClave() {
    const h = abrirHoja({
        titulo: "Cambiar contraseña",
        ancho: "hoja-chica",
        cuerpo: `<form class="form" id="formClave2" novalidate>
            <label class="campo"><span>Contraseña nueva (mínimo 8)</span><input type="password" name="p1" autocomplete="new-password" minlength="8"></label>
            <label class="campo"><span>Repítela</span><input type="password" name="p2" autocomplete="new-password" minlength="8"></label>
            <p class="form-error" hidden></p>
        </form>`,
        pie: `<button class="btn btn-pri" type="submit" form="formClave2">Guardar</button>`
    });
    const f = h.hoja.querySelector("#formClave2");
    f.addEventListener("submit", async e => {
        e.preventDefault();
        const err = f.querySelector(".form-error");
        if (f.p1.value.length < 8) { err.textContent = "Usa al menos 8 caracteres."; err.hidden = false; return; }
        if (f.p1.value !== f.p2.value) { err.textContent = "Las contraseñas no coinciden."; err.hidden = false; return; }
        await conCarga(h.pie.querySelector("button"), async () => {
            const { error } = await sb.auth.updateUser({ password: f.p1.value });
            if (error) { err.textContent = textoError(error); err.hidden = false; return; }
            aviso("Contraseña actualizada.");
            h.cerrar();
        });
    });
}

// ---------------------------------------------------------------------
// Telegram
// ---------------------------------------------------------------------
async function pintarTelegram(caja) {
    const { data: t, error } = await sb.rpc("telegram_estado");
    if (error) { caja.innerHTML = `<p class="texto-2">${esc(textoError(error))}</p>`; return; }
    const listo = t.token_listo && t.chat_listo;
    const a = t.ajustes || {};
    caja.innerHTML = `
        <div class="tarjeta-cab"><h3>${icono("telegram")} Avisos al celular (Telegram)</h3>
            <span class="etq ${listo ? (a.telegram_activo ? "etq-verde" : "etq-gris") : "etq-ambar"}">${listo ? (a.telegram_activo ? "Activo" : "En pausa") : "Sin configurar"}</span></div>
        ${listo ? `
            <label class="interruptor"><span><strong>Enviar avisos</strong></span><input type="checkbox" data-ajuste="telegram_activo" ${a.telegram_activo ? "checked" : ""}></label>
            ${Object.entries(AVISOS).map(([k, [tit, sub]]) => `
                <label class="interruptor"><span><strong>${tit}</strong><br><small class="ayuda">${sub}</small></span><input type="checkbox" data-ajuste="${k}" ${a[k] ? "checked" : ""}></label>`).join("")}
            <div class="flex mt">
                <button class="btn btn-sec" data-probar>Enviar mensaje de prueba</button>
                <button class="btn btn-sec" data-configurar>Cambiar bot o chat</button>
            </div>`
        : `
            <p class="texto-2">Recibe en Telegram un aviso cuando vendes, cuando un cliente paga, cuando se acaba el stock o llega un encargo.</p>
            <button class="btn btn-pri mt" data-configurar>Configurar Telegram</button>`}`;

    caja.onchange = async e => {
        const k = e.target.dataset.ajuste;
        if (!k) return;
        const { error: er } = await sb.rpc("telegram_ajustes", { p: { [k]: e.target.checked } });
        if (er) { e.target.checked = !e.target.checked; return aviso(textoError(er), "error"); }
        aviso("Guardado.");
    };
    caja.onclick = async e => {
        if (e.target.closest("[data-configurar]")) return asistenteTelegram(t, () => pintarTelegram(caja));
        const p = e.target.closest("[data-probar]");
        if (p) await conCarga(p, async () => {
            const { error: er } = await sb.rpc("telegram_probar");
            if (er) return aviso(textoError(er), "error");
            aviso("Mensaje enviado. Revisa Telegram.");
        });
    };
}

function asistenteTelegram(t, alTerminar) {
    const h = abrirHoja({
        titulo: "Configurar Telegram",
        cuerpo: `
            <form class="form" id="formTg" novalidate autocomplete="off">
                <div class="caja-info">Esto lo haces una sola vez. El token se guarda cifrado y nunca se vuelve a mostrar.</div>
                <p><strong>Paso 1.</strong> En Telegram busca <strong>@BotFather</strong>, escribe <code>/newbot</code> y sigue las instrucciones. Al final te da un <em>token</em>.</p>
                <label class="campo"><span>Pega aquí el token del bot ${t.token_listo ? "(ya hay uno guardado; deja vacío para mantenerlo)" : ""}</span>
                    <input type="password" name="token" placeholder="123456789:ABC…" autocomplete="off" spellcheck="false"></label>
                <p><strong>Paso 2.</strong> Abre tu bot en Telegram y escríbele “hola”. Si quieren recibir los avisos en grupo, agrega el bot al grupo y escriban algo ahí.</p>
                <button type="button" class="btn btn-sec" data-buscar>${icono("buscar")}Buscar mi chat</button>
                <div id="chatsTg"></div>
                <label class="campo"><span>Código del chat ${t.chat_listo ? "(ya hay uno guardado)" : ""}</span>
                    <input type="text" name="chat" inputmode="numeric" placeholder="Se llena solo al tocar un chat"></label>
                <p class="form-error" hidden></p>
            </form>`,
        pie: `<button class="btn btn-pri btn-grande" type="submit" form="formTg">Guardar y probar</button>`
    });
    const f = h.hoja.querySelector("#formTg");
    const err = f.querySelector(".form-error");
    const fallo = m => { err.textContent = m; err.hidden = false; };

    f.querySelector("[data-buscar]").addEventListener("click", async ev => {
        err.hidden = true;
        await conCarga(ev.target.closest("button"), async () => {
            if (f.token.value.trim()) {
                const { error } = await sb.rpc("telegram_guardar", { p_token: f.token.value.trim(), p_chat_id: null });
                if (error) return fallo(textoError(error));
                f.token.value = "";
                t.token_listo = true;
            }
            const { data: req, error } = await sb.rpc("telegram_buscar_chats");
            if (error) return fallo(textoError(error));
            let r = null;
            for (let i = 0; i < 10; i++) {
                await new Promise(ok => setTimeout(ok, 700));
                const { data } = await sb.rpc("telegram_leer_respuesta", { p_request_id: req });
                if (data?.listo) { r = data; break; }
            }
            const caja = f.querySelector("#chatsTg");
            if (!r) return fallo("Telegram no respondió. Inténtalo otra vez en unos segundos.");
            if (!r.ok) return fallo("Telegram rechazó el token. Revisa que lo copiaste completo.");
            if (!r.chats.length) return fallo("No encontramos mensajes. Escríbele “hola” a tu bot y vuelve a tocar “Buscar mi chat”.");
            caja.innerHTML = `<p class="etiqueta">Toca el chat donde quieres los avisos:</p><div class="chips">${r.chats.map(c => `
                <label class="chip"><input type="radio" name="chatElegido" value="${esc(c.id)}"><span>${esc(c.nombre || "Chat")} ${c.tipo !== "private" ? "(grupo)" : ""}</span></label>`).join("")}</div>`;
            caja.querySelectorAll("[name=chatElegido]").forEach(r2 => r2.addEventListener("change", () => { f.chat.value = r2.value; }));
        });
    });

    f.addEventListener("submit", async ev => {
        ev.preventDefault();
        err.hidden = true;
        const token = f.token.value.trim();
        const chat = f.chat.value.trim();
        if (!token && !t.token_listo) return fallo("Pega el token del bot.");
        if (!chat && !t.chat_listo) return fallo("Busca y elige el chat.");
        await conCarga(h.pie.querySelector("button"), async () => {
            const { data, error } = await sb.rpc("telegram_guardar", { p_token: token || null, p_chat_id: chat || null });
            if (error) return fallo(textoError(error));
            if (data.token_listo && data.chat_listo) {
                const { error: ep } = await sb.rpc("telegram_probar");
                if (ep) return fallo("Se guardó, pero no pudimos enviar el mensaje de prueba: " + textoError(ep));
            }
            aviso("Telegram configurado. Te enviamos un mensaje de prueba.");
            h.cerrar();
            alTerminar();
        });
    });
}

// ---------------------------------------------------------------------
// Usuarios
// ---------------------------------------------------------------------
async function pintarUsuarios(caja, ctx) {
    const { data, error } = await sb.rpc("listar_miembros");
    if (error) { caja.innerHTML = `<p class="texto-2">${esc(textoError(error))}</p>`; return; }
    caja.innerHTML = `
        <div class="tarjeta-cab"><h3>${icono("usuario")} Personas con acceso</h3><button class="enlace" data-agregar>+ Agregar</button></div>
        <div class="lista-simple">${data.map(u => `
            <div>
                <span><strong style="color:var(--texto)">${esc(u.nombre)}</strong> ${u.es_admin ? `<span class="etq etq-azul">Admin</span>` : ""} ${u.activo ? "" : `<span class="etq etq-gris">Sin acceso</span>`}<br>
                    <small>${esc(u.email)}${u.ultimo_ingreso ? " · último ingreso " + fechaLima(u.ultimo_ingreso) : ""}</small></span>
                ${u.user_id !== ctx.miembro.user_id && u.activo ? `<button class="btn btn-peligro btn-chico" data-quitar="${esc(u.user_id)}">Quitar</button>` : ""}
            </div>`).join("")}</div>`;
    caja.onclick = async e => {
        const q = e.target.closest("[data-quitar]");
        if (q) {
            if (!await confirmar("Esta persona ya no podrá entrar al panel.", { titulo: "¿Quitar acceso?", si: "Sí, quitar", peligro: true })) return;
            const { error: er } = await sb.rpc("quitar_miembro", { p_user_id: q.dataset.quitar });
            if (er) return aviso(textoError(er), "error");
            aviso("Acceso quitado.");
            return pintarUsuarios(caja, ctx);
        }
        if (e.target.closest("[data-agregar]")) agregarUsuario(() => pintarUsuarios(caja, ctx));
    };
}

function agregarUsuario(alTerminar) {
    const h = abrirHoja({
        titulo: "Dar acceso a una persona",
        cuerpo: `<form class="form" id="formUsr" novalidate>
            <div class="caja-info">Primero crea su usuario en Supabase → Authentication → Users → “Add user” (con su correo y una contraseña). Luego escribe aquí el mismo correo.</div>
            <label class="campo"><span>Correo</span><input type="email" name="email" required></label>
            <label class="campo"><span>Nombre para mostrar</span><input type="text" name="nombre" maxlength="80" required></label>
            <label class="interruptor"><span><strong>Es administrador</strong><br><small class="ayuda">Puede configurar Telegram y dar acceso a otros</small></span><input type="checkbox" name="admin"></label>
            <p class="form-error" hidden></p>
        </form>`,
        pie: `<button class="btn btn-pri btn-grande" type="submit" form="formUsr">Dar acceso</button>`
    });
    const f = h.hoja.querySelector("#formUsr");
    f.addEventListener("submit", async e => {
        e.preventDefault();
        const err = f.querySelector(".form-error");
        if (!f.email.value.trim() || !f.nombre.value.trim()) { err.textContent = "Completa correo y nombre."; err.hidden = false; return; }
        await conCarga(h.pie.querySelector("button"), async () => {
            const { error } = await sb.rpc("agregar_miembro", { p_email: f.email.value.trim(), p_nombre: f.nombre.value.trim(), p_es_admin: f.admin.checked });
            if (error) { err.textContent = textoError(error); err.hidden = false; return; }
            aviso("Acceso otorgado.");
            h.cerrar();
            alTerminar();
        });
    });
}

// ---------------------------------------------------------------------
// Categorías
// ---------------------------------------------------------------------
async function pintarCategorias(caja) {
    const cats = await datos.categorias(true);
    caja.innerHTML = `
        <div class="tarjeta-cab"><h3>${icono("productos")} Categorías de productos</h3><button class="enlace" data-nueva-cat>+ Agregar</button></div>
        <div class="chips">${cats.map(c => `<button class="filtro" data-cat="${c.id}">${esc(c.nombre)} ${icono("editar")}</button>`).join("")}</div>`;
    caja.onclick = async e => {
        const b = e.target.closest("[data-cat], [data-nueva-cat]");
        if (!b) return;
        const c = b.dataset.cat ? cats.find(x => String(x.id) === b.dataset.cat) : null;
        const h = abrirHoja({
            titulo: c ? "Editar categoría" : "Nueva categoría",
            ancho: "hoja-chica",
            cuerpo: `<form class="form" id="formCat"><label class="campo"><span>Nombre</span><input type="text" name="nombre" maxlength="60" value="${esc(c?.nombre || "")}" required></label><p class="form-error" hidden></p></form>`,
            pie: `${c ? `<button class="btn btn-peligro" data-borrar-cat>${icono("basura")}</button>` : ""}<button class="btn btn-pri" type="submit" form="formCat">Guardar</button>`
        });
        const f = h.hoja.querySelector("#formCat");
        f.addEventListener("submit", async ev => {
            ev.preventDefault();
            const nombre = f.nombre.value.trim();
            if (!nombre) return;
            const { error } = c ? await sb.from("categorias").update({ nombre }).eq("id", c.id) : await sb.from("categorias").insert({ nombre, orden: 5 });
            if (error) { const er = f.querySelector(".form-error"); er.textContent = error.code === "23505" ? "Ya existe una categoría con ese nombre." : textoError(error); er.hidden = false; return; }
            aviso("Categoría guardada.");
            h.cerrar();
            datos.invalidar("categorias", "productos");
            pintarCategorias(caja);
        });
        h.pie.querySelector("[data-borrar-cat]")?.addEventListener("click", async () => {
            if (!await confirmar(`Los productos de "${c.nombre}" quedarán sin categoría.`, { titulo: "¿Borrar categoría?", si: "Sí, borrar", peligro: true })) return;
            const { error } = await sb.from("categorias").delete().eq("id", c.id);
            if (error) return aviso(textoError(error), "error");
            aviso("Categoría borrada.");
            h.cerrar();
            datos.invalidar("categorias", "productos");
            pintarCategorias(caja);
        });
    };
}
