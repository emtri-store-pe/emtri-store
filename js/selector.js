import { abrirHoja, esc, soles, fotoProducto, debounce } from "./util.js";
import { icono } from "./iconos.js";
import * as datos from "./datos.js";

// Abre una lista para elegir un producto. Devuelve el producto o null.
export async function elegirProducto({ titulo = "Elige un producto", soloConStock = false } = {}) {
    const lista = (await datos.productos()).filter(p => p.activo);
    return new Promise(resolve => {
        let elegido = null;
        const h = abrirHoja({
            titulo,
            cuerpo: `
                <label class="buscador">${icono("buscar")}
                    <input type="search" placeholder="Buscar por nombre o franquicia" aria-label="Buscar producto" autocomplete="off"></label>
                <div class="selector-productos"></div>`,
            alCerrar: () => resolve(elegido)
        });
        const caja = h.cuerpo.querySelector(".selector-productos");
        const buscar = h.cuerpo.querySelector("input");

        const pintar = () => {
            const t = buscar.value.trim().toLowerCase();
            const filtrados = lista.filter(p => !t || `${p.nombre} ${p.franquicia || ""} ${p.categoria || ""}`.toLowerCase().includes(t)).slice(0, 80);
            if (!filtrados.length) {
                caja.innerHTML = `<p class="nota-centro">${lista.length ? "No encontramos productos con ese nombre." : "Todavía no hay productos. Agrégalos en la sección Productos."}</p>`;
                return;
            }
            caja.innerHTML = filtrados.map(p => {
                const sinStock = soloConStock && p.stock <= 0;
                return `<button type="button" class="item" data-id="${p.id}" ${sinStock ? "disabled" : ""}>
                    ${fotoProducto(p.foto_url, p.nombre, "foto-chica")}
                    <div class="item-cuerpo">
                        <span class="item-titulo">${esc(p.nombre)}</span>
                        <span class="item-sub">${p.franquicia ? esc(p.franquicia) + " · " : ""}${p.stock > 0 ? `${p.stock} en stock` : "Agotado"}</span>
                    </div>
                    <div class="item-fin"><span class="item-monto">${soles(p.precio_venta)}</span></div>
                </button>`;
            }).join("");
        };
        pintar();
        buscar.addEventListener("input", debounce(pintar, 120));
        caja.addEventListener("click", e => {
            const b = e.target.closest("[data-id]");
            if (!b || b.disabled) return;
            elegido = lista.find(p => String(p.id) === b.dataset.id) || null;
            h.cerrar();
        });
        setTimeout(() => buscar.focus(), 80);
    });
}

// Control de cantidad con botones − y +.
export function contador(nombre, valor = 1, min = 1, max = 9999) {
    return `<div class="contador" data-min="${min}" data-max="${max}">
        <button type="button" data-paso="-1" aria-label="Uno menos">${icono("menos")}</button>
        <input type="number" inputmode="numeric" name="${esc(nombre)}" value="${valor}" min="${min}" max="${max}" aria-label="Cantidad">
        <button type="button" data-paso="1" aria-label="Uno más">${icono("plus")}</button>
    </div>`;
}

export function activarContadores(raiz, alCambiar) {
    raiz.addEventListener("click", e => {
        const b = e.target.closest(".contador [data-paso]");
        if (!b) return;
        const c = b.closest(".contador");
        const input = c.querySelector("input");
        const min = Number(c.dataset.min);
        const max = Number(c.dataset.max);
        const v = Math.min(max, Math.max(min, (parseInt(input.value, 10) || 0) + Number(b.dataset.paso)));
        input.value = v;
        alCambiar?.(input);
    });
}
