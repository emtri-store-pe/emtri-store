// Gráficos ligeros (SVG y HTML) para el panel: sin librerías externas.
import { esc, soles, solesHtml, pct, fechaCorta } from "./util.js";

let contador = 0;
const nuevoId = p => `${p}-${++contador}`;
const r2 = n => Math.round(n * 100) / 100;
const MESES_INI = ["E", "F", "M", "A", "M", "J", "J", "A", "S", "O", "N", "D"];
const MESES = ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Setiembre", "Octubre", "Noviembre", "Diciembre"];

// ---------------------------------------------------------------------
// Barras de los últimos meses (widget azul). El mes actual muestra lo
// vendido (sólido) y lo que falta para la proyección (rayado).
// ---------------------------------------------------------------------
export function barrasMeses(meses, proyeccion) {
    const proy = Number(proyeccion) || 0;
    const max = Math.max(1, proy, ...meses.map(m => Number(m.total) || 0));
    return `<div class="barras-mes" style="--n:${meses.length}" role="img" aria-label="Ventas de los últimos ${meses.length} meses">
        ${meses.map((m, i) => {
            const actual = i === meses.length - 1;
            const total = Number(m.total) || 0;
            const real = total / max * 100;
            const alto = actual ? Math.max(real, proy / max * 100) : real;
            const n = Number(String(m.mes).slice(5, 7)) || 1;
            const valor = actual && proy > total ? `${soles(total)} · va a ${soles(proy)}` : soles(total);
            return `<div class="bm ${actual ? "actual" : ""}" style="--i:${i}" data-tip="${esc(MESES[n - 1])}${actual ? " (este mes)" : ""}" data-tip-valor="${esc(valor)}">
                <div class="bm-zona">
                    ${actual && alto > real ? `<i class="bm-proy" style="--p:${r2(alto)}%"></i><i class="bm-punto" style="--p:${r2(alto)}%"></i>` : ""}
                    <i class="bm-real" style="--p:${r2(real)}%;--i:${i}"></i>
                </div>
                <span>${MESES_INI[n - 1]}</span>
            </div>`;
        }).join("")}
    </div>`;
}

// ---------------------------------------------------------------------
// Línea suave (interpolación monótona: no inventa picos entre puntos)
// ---------------------------------------------------------------------
function trazoSuave(p) {
    const n = p.length;
    const f = v => r2(v);
    if (n < 2) return n ? `M${f(p[0][0])},${f(p[0][1])}` : "";
    const dx = [], m = [];
    for (let i = 0; i < n - 1; i++) {
        dx[i] = p[i + 1][0] - p[i][0];
        m[i] = (p[i + 1][1] - p[i][1]) / (dx[i] || 1);
    }
    const t = [m[0]];
    for (let i = 1; i < n - 1; i++) t[i] = m[i - 1] * m[i] <= 0 ? 0 : (m[i - 1] + m[i]) / 2;
    t[n - 1] = m[n - 2];
    for (let i = 0; i < n - 1; i++) {
        if (m[i] === 0) { t[i] = 0; t[i + 1] = 0; continue; }
        const a = t[i] / m[i], b = t[i + 1] / m[i], s = a * a + b * b;
        if (s > 9) { const k = 3 / Math.sqrt(s); t[i] = k * a * m[i]; t[i + 1] = k * b * m[i]; }
    }
    let d = `M${f(p[0][0])},${f(p[0][1])}`;
    for (let i = 0; i < n - 1; i++) {
        const h = dx[i] / 3;
        d += ` C${f(p[i][0] + h)},${f(p[i][1] + t[i] * h)} ${f(p[i + 1][0] - h)},${f(p[i + 1][1] - t[i + 1] * h)} ${f(p[i + 1][0])},${f(p[i + 1][1])}`;
    }
    return d;
}

export function lineaSaldo(valores, color = "#fff") {
    const W = 300, H = 100, arriba = 12, abajo = 84;
    const v = valores.length ? valores.map(Number) : [0];
    if (v.length === 1) v.unshift(v[0]);
    let min = Math.min(...v), max = Math.max(...v);
    if (max - min < 1) { min -= 1; max += 1; }
    const pts = v.map((y, i) => [i / (v.length - 1) * W, abajo - (y - min) / (max - min) * (abajo - arriba)]);
    const d = trazoSuave(pts);
    const g = nuevoId("degradado");
    const [ux, uy] = pts[pts.length - 1];
    return `<div class="graf-linea" aria-hidden="true">
        <svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">
            <defs><linearGradient id="${g}" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" stop-color="${color}" stop-opacity=".28"/><stop offset="1" stop-color="${color}" stop-opacity="0"/>
            </linearGradient></defs>
            <path d="${d} L${W},${H} L0,${H} Z" fill="url(#${g})"/>
            <path class="gl-trazo" d="${d}" style="stroke:${color}"/>
        </svg>
        <i class="gl-punto" style="left:${r2(ux / W * 100)}%;top:${r2(uy / H * 100)}%"></i>
    </div>`;
}

// ---------------------------------------------------------------------
// Dona con segmentos redondeados y separados
// segmentos: [{ valor, color, nombre }]
// ---------------------------------------------------------------------
export function dona(segmentos, centroHtml = "") {
    const validos = segmentos.filter(s => Number(s.valor) > 0);
    const total = validos.reduce((a, s) => a + Number(s.valor), 0);
    const r = 50, grosor = 11, C = 2 * Math.PI * r;
    const tapa = grosor / 2 / C * 100;          // lo que agrega cada punta redondeada
    const hueco = 2.6 / C * 100;                // separación visible entre segmentos
    let acum = 0;
    const segs = validos.map((s, i) => {
        const p = Number(s.valor) / total * 100;
        const unico = validos.length === 1;
        const largo = unico ? 100 : Math.max(0.01, p - 2 * tapa - hueco);
        const inicio = unico ? 0 : acum + tapa + hueco / 2;
        acum += p;
        return `<circle class="dona-seg" r="${r}" cx="60" cy="60" pathLength="100" style="--d:${r2(largo)};--o:${r2(-inicio)};--c:${s.color};--i:${i}"/>`;
    }).join("");
    return `<div class="dona">
        <svg viewBox="0 0 120 120" aria-hidden="true"><g transform="rotate(-90 60 60)">
            <circle class="dona-pista" r="${r}" cx="60" cy="60"/>${segs}
        </g></svg>
        <div class="dona-centro">${centroHtml}</div>
    </div>`;
}

// ---------------------------------------------------------------------
// Ventas por día del mes (píldoras; días que faltan, rayados)
// ---------------------------------------------------------------------
export function barrasDias(serie, diasMes, hoy, promedio = 0) {
    const max = Math.max(1, promedio, ...serie.map(s => Number(s.total) || 0));
    const altoProm = r2(Math.max(4, promedio / max * 100));
    const prefijo = String(hoy).slice(0, 8);
    const celdas = [];
    for (let d = 1; d <= diasMes; d++) {
        const s = serie[d - 1];
        if (!s) {
            const dia = `${prefijo}${String(d).padStart(2, "0")}`;
            const tip = promedio > 0 ? `data-tip="${esc(fechaCorta(dia))} · si sigues así" data-tip-valor="≈ ${esc(soles(promedio))}"` : "";
            celdas.push(`<div class="bd futuro" ${tip}><i style="--h:${altoProm}%;--i:${d}"></i></div>`);
            continue;
        }
        const v = Number(s.total) || 0;
        const esHoy = s.dia === hoy;
        celdas.push(`<div class="bd ${v > 0 ? "con" : ""} ${esHoy ? "hoy" : ""}" data-tip="${esc(fechaCorta(s.dia))}${esHoy ? " · hoy" : ""}" data-tip-valor="${esc(soles(v))}">
            <i style="--h:${r2(v / max * 100)}%;--i:${d}"></i></div>`);
    }
    return `<div class="barras-dia" style="--n:${diasMes}" role="img" aria-label="Ventas de cada día del mes">${celdas.join("")}</div>`;
}

// ---------------------------------------------------------------------
// Cifras que "cuentan" hasta su valor al aparecer
// Elementos con data-cifra="123.45" y data-formato="soles|pct|entero"
// ---------------------------------------------------------------------
export function animarCifras(raiz) {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    raiz.querySelectorAll("[data-cifra]").forEach(el => {
        const fin = Number(el.dataset.cifra);
        if (!Number.isFinite(fin) || fin === 0) return;
        const final = el.innerHTML;
        const formato = el.dataset.formato || "soles";
        const conDec = !!el.querySelector(".dec");
        const pinta = v => formato === "pct" ? pct(v)
            : formato === "entero" ? Math.round(v).toLocaleString("es-PE")
            : solesHtml(v, { decimales: conDec });
        el.innerHTML = pinta(0);
        cuandoSeVea(el, () => {
            const t0 = performance.now();
            const dur = 1000;
            const paso = t => {
                const k = Math.min(1, Math.max(0, (t - t0) / dur));
                const e = 1 - Math.pow(1 - k, 4);
                if (k < 1) { el.innerHTML = pinta(fin * e); requestAnimationFrame(paso); }
                else el.innerHTML = final;
            };
            requestAnimationFrame(paso);
        });
    });
}

// ---------------------------------------------------------------------
// Animaciones al aparecer en pantalla: las tarjetas que están más abajo
// (sobre todo en celular) esperan a que la persona llegue a ellas.
// ---------------------------------------------------------------------
const esperando = new Map();   // elemento -> funciones que corren cuando se ve
let observador = null;

function cuandoSeVea(el, fn) {
    if (!("IntersectionObserver" in window) || el.getBoundingClientRect().top < window.innerHeight) return fn();
    if (!observador) {
        observador = new IntersectionObserver((entradas, obs) => {
            for (const e of entradas) {
                if (!e.isIntersecting) continue;
                obs.unobserve(e.target);
                const lista = esperando.get(e.target) || [];
                esperando.delete(e.target);
                lista.forEach(f => f());
            }
        }, { threshold: 0.12 });
    }
    const lista = esperando.get(el) || [];
    lista.push(fn);
    esperando.set(el, lista);
    observador.observe(el);
}

// Al cambiar de pantalla: lo que ya no está en la página se olvida y
// lo que sigue en pantalla (p. ej. los widgets) se muestra de inmediato.
export function olvidarEsperas() {
    if (observador) observador.disconnect();
    observador = null;
    const pendientes = [...esperando];
    esperando.clear();
    for (const [el, lista] of pendientes) if (el.isConnected) lista.forEach(f => f());
}

export function animarAlVer(raiz) {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    raiz.querySelectorAll(":scope > *, .rejilla-2 > *, .rejilla-graficos > *, .kpis > *, .widgets-en-linea > *").forEach(el => {
        if (el.getBoundingClientRect().top < window.innerHeight) return;
        el.classList.add("en-espera");
        cuandoSeVea(el, () => el.classList.remove("en-espera"));
    });
}

// ---------------------------------------------------------------------
// Tooltip de vidrio para cualquier elemento con data-tip / data-tip-valor
// ---------------------------------------------------------------------
export function activarTooltips() {
    const tip = document.createElement("div");
    tip.className = "tip";
    tip.setAttribute("role", "tooltip");
    document.body.append(tip);
    let actual = null;

    const mostrar = el => {
        actual = el;
        const valor = el.dataset.tipValor;
        tip.innerHTML = `<span>${esc(el.dataset.tip)}</span>${valor ? `<strong>${esc(valor)}</strong>` : ""}`;
        const ref = (el.querySelector("i:last-child") || el).getBoundingClientRect();
        const x = Math.min(window.innerWidth - 90, Math.max(90, ref.left + ref.width / 2));
        tip.style.left = `${x}px`;
        tip.style.top = `${Math.max(64, ref.top)}px`;
        tip.classList.add("visible");
    };
    const ocultar = () => {
        if (!actual) return;
        actual = null;
        tip.classList.remove("visible");
    };

    document.addEventListener("pointerover", e => {
        const el = e.target.closest?.("[data-tip]");
        if (el) { if (el !== actual) mostrar(el); }
        else ocultar();
    });
    document.addEventListener("pointerdown", e => { if (!e.target.closest?.("[data-tip]")) ocultar(); });
    document.addEventListener("scroll", ocultar, true);
    window.addEventListener("blur", ocultar);
}
