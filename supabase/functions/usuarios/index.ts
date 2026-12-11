// Función "usuarios": un administrador del panel crea usuarios con correo y
// contraseña, o le pone una contraseña nueva a alguien que la olvidó.
// Usa la clave de servicio que Supabase pone sola en el entorno de la función;
// nunca llega al navegador.
import { createClient } from "npm:@supabase/supabase-js@2";

const CORS = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS"
};
const ROLES = ["admin", "editor", "lector"];

const responder = (cuerpo: unknown, estado = 200) =>
    new Response(JSON.stringify(cuerpo), { status: estado, headers: { ...CORS, "Content-Type": "application/json" } });
const fallo = (mensaje: string, estado = 400) => responder({ error: mensaje }, estado);

Deno.serve(async req => {
    if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
    if (req.method !== "POST") return fallo("Método no permitido.", 405);

    const url = Deno.env.get("SUPABASE_URL")!;
    const servicio = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const sb = createClient(url, servicio, { auth: { persistSession: false, autoRefreshToken: false } });

    // ¿Quién llama? Debe ser un administrador activo del panel.
    const jwt = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
    if (!jwt) return fallo("Vuelve a iniciar sesión.", 401);
    const { data: quien, error: errQuien } = await sb.auth.getUser(jwt);
    if (errQuien || !quien?.user) return fallo("Vuelve a iniciar sesión.", 401);
    const { data: yo } = await sb.from("miembros").select("nombre, rol, activo, debe_cambiar_clave").eq("user_id", quien.user.id).maybeSingle();
    if (!yo || !yo.activo || yo.debe_cambiar_clave || yo.rol !== "admin") return fallo("Solo un administrador puede hacer esto.", 403);

    // Deja constancia en el historial del panel (si falla, no detiene la acción).
    const anotar = async (texto: string) => {
        try {
            await sb.from("historial").insert({ user_id: quien.user.id, autor: yo.nombre, modulo: "usuarios", texto });
        } catch { /* solo es el historial */ }
    };
    const NOMBRE_ROL: Record<string, string> = { admin: "Administrador", editor: "Puede editar", lector: "Solo ver" };

    let p: Record<string, unknown>;
    try { p = await req.json(); } catch { return fallo("Datos no válidos."); }

    const clave = String(p.clave ?? "");
    if (clave.length < 8) return fallo("La contraseña debe tener al menos 8 caracteres.");
    if (clave.length > 72) return fallo("La contraseña es demasiado larga.");

    if (p.accion === "crear") {
        const email = String(p.email ?? "").trim().toLowerCase();
        const nombre = String(p.nombre ?? "").trim();
        const rol = String(p.rol ?? "");
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return fallo("Escribe un correo válido.");
        if (!nombre || nombre.length > 80) return fallo("Escribe el nombre (máximo 80 letras).");
        if (!ROLES.includes(rol)) return fallo("Elige qué puede hacer esta persona.");

        const { data: creado, error } = await sb.auth.admin.createUser({ email, password: clave, email_confirm: true });
        if (error || !creado?.user) {
            const yaExiste = /already|registered|exists/i.test(error?.message || "");
            return fallo(yaExiste ? "Ya hay un usuario con ese correo. Si le quitaste el acceso, actívalo de nuevo desde la lista." : "No se pudo crear el usuario: " + (error?.message || ""));
        }
        const { error: errMiembro } = await sb.from("miembros").insert({
            user_id: creado.user.id, nombre, rol, activo: true, debe_cambiar_clave: true
        });
        if (errMiembro) {
            await sb.auth.admin.deleteUser(creado.user.id);
            return fallo("No se pudo dar acceso al usuario. Inténtalo otra vez.");
        }
        await anotar(`creó el usuario ${nombre} («${NOMBRE_ROL[rol]}»)`);
        return responder({ ok: true });
    }

    if (p.accion === "nueva_clave") {
        const userId = String(p.user_id ?? "");
        if (userId === quien.user.id) return fallo("Para cambiar tu propia contraseña usa “Cambiar mi contraseña”.");
        const { data: m } = await sb.from("miembros").select("user_id, nombre").eq("user_id", userId).maybeSingle();
        if (!m) return fallo("No encontramos a esa persona.");
        const { error } = await sb.auth.admin.updateUserById(userId, { password: clave });
        if (error) return fallo("No se pudo cambiar la contraseña: " + error.message);
        // El cambio de contraseña quita la marca (trigger); aquí se vuelve a poner.
        const { error: errMarca } = await sb.from("miembros").update({ debe_cambiar_clave: true }).eq("user_id", userId);
        if (errMarca) return fallo("La contraseña cambió, pero no se pudo pedirle que la cambie al entrar. Inténtalo otra vez.");
        await anotar(`le puso una contraseña nueva a ${m.nombre}`);
        return responder({ ok: true });
    }

    return fallo("Acción no válida.");
});
