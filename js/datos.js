import { sb } from "./util.js";

// Pequeña caché compartida para listas que se usan en varias pantallas.
const cache = { productos: null, categorias: null, proveedores: null };

// El resumen del panel se comparte entre el inicio y los widgets por 30 segundos.
const VIDA_RESUMEN = 30000;
let cacheResumen = null;

async function q(promesa) {
    const { data, error } = await promesa;
    if (error) throw error;
    return data;
}

export async function productos(forzar = false) {
    if (!cache.productos || forzar) {
        cache.productos = await q(sb.from("v_productos").select("*").order("nombre").limit(2000));
    }
    return cache.productos;
}

export async function categorias(forzar = false) {
    if (!cache.categorias || forzar) {
        cache.categorias = await q(sb.from("categorias").select("id, nombre, orden").order("orden").order("nombre"));
    }
    return cache.categorias;
}

export async function proveedores(forzar = false) {
    if (!cache.proveedores || forzar) {
        cache.proveedores = await q(sb.from("proveedores").select("*").order("nombre"));
    }
    return cache.proveedores;
}

export function resumen(forzar = false) {
    if (!forzar && cacheResumen && Date.now() - cacheResumen.t < VIDA_RESUMEN) return cacheResumen.promesa;
    const promesa = q(sb.rpc("resumen_panel"));
    const entrada = { t: Date.now(), promesa };
    cacheResumen = entrada;
    promesa.catch(() => { if (cacheResumen === entrada) cacheResumen = null; });
    return promesa;
}

export function invalidar(...claves) {
    const todas = !claves.length;
    (todas ? Object.keys(cache) : claves).forEach(k => { if (k in cache) cache[k] = null; });
    if (todas || claves.includes("resumen")) cacheResumen = null;
}

export { q };
