// Usuarios: solo el administrador. Crea personas con correo y contraseña,
// elige qué pueden hacer y les pone una contraseña nueva si la olvidan.
import { sb, esc, fechaLima, aviso, textoError, abrirHoja, conCarga, avatar, vacio,
    ROLES, nombreRol, llamarUsuarios, claveSugerida } from "../util.js";
import { icono } from "../iconos.js";

const COLOR_ROL = { admin: "etq-naranja", editor: "etq-azul", lector: "etq-gris" };

export async function mostrar(cont, ctx) {
    if (!ctx.miembro.es_admin) {
        cont.innerHTML = vacio("usuario", "Solo para administradores", "Pide a un administrador que te ayude con los usuarios.");
        return;
    }
    const { data, error } = await sb.rpc("listar_miembros");
    if (error) throw error;
    const activos = data.filter(u => u.activo);
    const sinAcceso = data.filter(u => !u.activo);

    cont.innerHTML = `
        <div class="barra-acciones">
            <p class="texto-2 flex-1">Crea el usuario aquí y compártele su correo y contraseña. La primera vez que entre, el panel le pedirá cambiarla.</p>
            <button class="btn btn-pri" data-nuevo>${icono("plus")}Nuevo usuario</button>
        </div>
        <section class="tarjeta">
            <div class="tarjeta-cab"><h3>${icono("usuario")} Con acceso</h3><span class="etq etq-gris">${activos.length}</span></div>
            <div class="lista">${activos.map(u => fila(u, ctx)).join("")}</div>
        </section>
        ${sinAcceso.length ? `
        <section class="tarjeta">
            <div class="tarjeta-cab"><h3>Sin acceso</h3><span class="etq etq-gris">${sinAcceso.length}</span></div>
            <div class="lista">${sinAcceso.map(u => fila(u, ctx)).join("")}</div>
        </section>` : ""}
        <section class="tarjeta">
            <div class="tarjeta-cab"><h3>Qué puede hacer cada uno</h3></div>
            <div class="lista-simple">${Object.values(ROLES).map(r => `<div><span>${r.detalle}</span><strong>${r.nombre}</strong></div>`).join("")}</div>
        </section>`;

    cont.onclick = e => {
        if (e.target.closest("[data-nuevo]")) return nuevoUsuario(ctx);
        const f = e.target.closest("[data-usuario]");
        if (f) editarUsuario(data.find(u => u.user_id === f.dataset.usuario), ctx);
    };
}

function fila(u, ctx) {
    const yo = u.user_id === ctx.miembro.user_id;
    return `<button class="item" data-usuario="${esc(u.user_id)}">
        ${avatar(u.nombre)}
        <div class="item-cuerpo">
            <span class="item-titulo">${esc(u.nombre)}${yo ? " (tú)" : ""}</span>
            <span class="item-sub">${esc(u.email)}</span>
            <span class="item-sub">${u.debe_cambiar_clave ? "Aún no entra por primera vez" : u.ultimo_ingreso ? "Último ingreso " + fechaLima(u.ultimo_ingreso) : "Nunca entró"}</span>
        </div>
        <div class="item-fin">
            <span class="etq ${u.activo ? COLOR_ROL[u.rol] : "etq-gris"}">${u.activo ? nombreRol(u.rol) : "Sin acceso"}</span>
        </div>
    </button>`;
}

function opcionesRol(actual, bloqueado = false) {
    return `<div class="opciones-rol" role="radiogroup" aria-label="Qué puede hacer">
        ${Object.entries(ROLES).map(([k, r]) => `
            <label class="opcion-rol">
                <input type="radio" name="rol" value="${k}" ${k === actual ? "checked" : ""} ${bloqueado ? "disabled" : ""}>
                <span><strong>${r.nombre}</strong><small>${r.detalle}</small></span>
            </label>`).join("")}
    </div>`;
}

function campoClave(valor) {
    return `<label class="campo"><span>Contraseña (mínimo 8)</span>
        <span class="campo-con-boton">
            <input type="text" name="clave" value="${esc(valor)}" autocomplete="off" spellcheck="false" minlength="8" maxlength="72">
            <button type="button" class="btn btn-sec btn-chico" data-generar>Otra</button>
        </span></label>`;
}

// ---------------------------------------------------------------------
// Nuevo usuario
// ---------------------------------------------------------------------
function nuevoUsuario(ctx) {
    const h = abrirHoja({
        titulo: "Nuevo usuario",
        cuerpo: `<form class="form" id="formNuevoUsr" novalidate autocomplete="off">
            <label class="campo"><span>Nombre</span><input type="text" name="nombre" maxlength="80" placeholder="Ej.: Carla" required></label>
            <label class="campo"><span>Correo con el que entrará</span><input type="email" name="email" inputmode="email" autocomplete="off" required></label>
            ${campoClave(claveSugerida())}
            <p class="etiqueta">¿Qué puede hacer?</p>
            ${opcionesRol("editor")}
            <p class="form-error" hidden></p>
        </form>`,
        pie: `<button class="btn btn-pri btn-grande" type="submit" form="formNuevoUsr">${icono("check")}Crear usuario</button>`
    });
    const f = h.hoja.querySelector("#formNuevoUsr");
    const err = f.querySelector(".form-error");
    const fallo = m => { err.textContent = m; err.hidden = false; };
    f.querySelector("[data-generar]").onclick = () => { f.clave.value = claveSugerida(); };

    f.addEventListener("submit", async e => {
        e.preventDefault();
        err.hidden = true;
        const datos = {
            accion: "crear",
            nombre: f.nombre.value.trim(),
            email: f.email.value.trim().toLowerCase(),
            clave: f.clave.value.trim(),
            rol: f.rol.value
        };
        if (!datos.nombre) return fallo("Escribe el nombre.");
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(datos.email)) return fallo("Escribe un correo válido.");
        if (datos.clave.length < 8) return fallo("La contraseña debe tener al menos 8 caracteres.");
        await conCarga(h.pie.querySelector("button"), async () => {
            const r = await llamarUsuarios(datos);
            if (!r.ok) return fallo(r.mensaje);
            h.cerrar();
            mostrarDatosDeAcceso(datos);
            ctx.recargar();
        });
    });
}

// Después de crear (o cambiar la contraseña), se muestran los datos para compartir.
function mostrarDatosDeAcceso({ nombre, email, clave }, titulo = "Usuario creado") {
    const enlace = location.origin + location.pathname;
    const texto = `Hola ${nombre}, ya tienes acceso al panel de EmTri Store.\n\nEntra aquí: ${enlace}\nCorreo: ${email}\nContraseña: ${clave}\n\nLa primera vez te pedirá crear tu propia contraseña.`;
    const h = abrirHoja({
        titulo,
        ancho: "hoja-chica",
        cuerpo: `<div class="form">
            <div class="caja-info">Compártele estos datos. Cuando entre por primera vez, el panel le pedirá cambiar la contraseña.</div>
            <div class="lista-simple datos-acceso">
                <div><span>Enlace</span><strong>${esc(enlace)}</strong></div>
                <div><span>Correo</span><strong>${esc(email)}</strong></div>
                <div><span>Contraseña</span><strong>${esc(clave)}</strong></div>
            </div>
        </div>`,
        pie: `<button class="btn btn-sec" data-copiar>Copiar</button>
              <a class="btn btn-verde" target="_blank" rel="noopener" href="https://wa.me/?text=${encodeURIComponent(texto)}">${icono("whatsapp")}Enviar por WhatsApp</a>`
    });
    h.pie.querySelector("[data-copiar]").onclick = async () => {
        try { await navigator.clipboard.writeText(texto); aviso("Copiado. Pégalo en el chat."); }
        catch { aviso("No se pudo copiar. Toma nota de los datos.", "error"); }
    };
}

// ---------------------------------------------------------------------
// Editar usuario
// ---------------------------------------------------------------------
function editarUsuario(u, ctx) {
    if (!u) return;
    const yo = u.user_id === ctx.miembro.user_id;
    const h = abrirHoja({
        titulo: u.nombre,
        cuerpo: `<form class="form" id="formEditarUsr" novalidate autocomplete="off">
            <div class="lista-simple"><div><span>Correo</span><strong>${esc(u.email)}</strong></div></div>
            <label class="campo"><span>Nombre</span><input type="text" name="nombre" maxlength="80" value="${esc(u.nombre)}" required></label>
            <p class="etiqueta">¿Qué puede hacer?</p>
            ${opcionesRol(u.rol, yo)}
            ${yo ? `<p class="ayuda">No puedes cambiar tu propio permiso.</p>` : `
            <label class="interruptor"><span><strong>Puede entrar al panel</strong><br><small class="ayuda">Si lo apagas, ya no podrá entrar. Sus ventas y registros se mantienen.</small></span>
                <input type="checkbox" name="activo" ${u.activo ? "checked" : ""}></label>
            <button type="button" class="btn btn-sec" data-nueva-clave>${icono("editar")}Ponerle una contraseña nueva</button>`}
            <p class="form-error" hidden></p>
        </form>`,
        pie: `<button class="btn btn-pri btn-grande" type="submit" form="formEditarUsr">Guardar cambios</button>`
    });
    const f = h.hoja.querySelector("#formEditarUsr");
    const err = f.querySelector(".form-error");
    const fallo = m => { err.textContent = m; err.hidden = false; };

    f.querySelector("[data-nueva-clave]")?.addEventListener("click", () => { h.cerrar(); nuevaClave(u, ctx); });

    f.addEventListener("submit", async e => {
        e.preventDefault();
        err.hidden = true;
        const nombre = f.nombre.value.trim();
        if (!nombre) return fallo("Escribe el nombre.");
        await conCarga(h.pie.querySelector("button"), async () => {
            const { error } = await sb.rpc("editar_miembro", {
                p_user_id: u.user_id, p_nombre: nombre,
                p_rol: yo ? u.rol : f.rol.value,
                p_activo: yo ? true : f.activo.checked
            });
            if (error) return fallo(textoError(error));
            aviso("Cambios guardados.");
            h.cerrar();
            ctx.recargar();
        });
    });
}

function nuevaClave(u, ctx) {
    const h = abrirHoja({
        titulo: "Contraseña nueva",
        ancho: "hoja-chica",
        cuerpo: `<form class="form" id="formNuevaClaveUsr" novalidate autocomplete="off">
            <p class="texto-2">Para <strong>${esc(u.nombre)}</strong>. Cuando entre con esta contraseña, el panel le pedirá crear la suya.</p>
            ${campoClave(claveSugerida())}
            <p class="form-error" hidden></p>
        </form>`,
        pie: `<button class="btn btn-pri btn-grande" type="submit" form="formNuevaClaveUsr">Guardar contraseña</button>`
    });
    const f = h.hoja.querySelector("#formNuevaClaveUsr");
    const err = f.querySelector(".form-error");
    f.querySelector("[data-generar]").onclick = () => { f.clave.value = claveSugerida(); };
    f.addEventListener("submit", async e => {
        e.preventDefault();
        err.hidden = true;
        const clave = f.clave.value.trim();
        if (clave.length < 8) { err.textContent = "La contraseña debe tener al menos 8 caracteres."; err.hidden = false; return; }
        await conCarga(h.pie.querySelector("button"), async () => {
            const r = await llamarUsuarios({ accion: "nueva_clave", user_id: u.user_id, clave });
            if (!r.ok) { err.textContent = r.mensaje; err.hidden = false; return; }
            h.cerrar();
            mostrarDatosDeAcceso({ nombre: u.nombre, email: u.email, clave }, "Contraseña cambiada");
            ctx.recargar();
        });
    });
}
