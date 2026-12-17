// =====================================================================
// APP: pantallas y navegación
// Cada pestaña es una función que dibuja su contenido en <main>.
// =====================================================================
import qrcode from "./qrcode.mjs";
import { datos, MODO, hoy, sumarDias, diasEntre, estadoSocio, sha256hex, prepararDemo, numeroSocio } from "./datos.js";

const $ = (sel, raiz = document) => raiz.querySelector(sel);
const vista = $("#vista");
const dlg = $("#dlg");
const dlgCuerpo = $("#dlg-cuerpo");

// Frase chica abajo del nombre en la barra de arriba ("" para no mostrar nada).
// Está acá y no en config.js para que subir la web nueva no obligue a tocar config.js.
const LEMA = "desde 2021";
let CFG = null;       // configuración (gimnasio + técnica)
let SESION = null;    // la cuenta conectada: { id, nombre, rol, modo, apariencia }
let OPERADOR = null;  // el perfil elegido en "¿Quién anda ahí?" (Claudio, Lorena…), o null si la cuenta no tiene perfiles
// Quién está usando la app: el perfil elegido o, si no hay perfiles, la cuenta.
// De acá salen el nombre del saludo, el modo (simple/completo) y la apariencia.
const yo = () => OPERADOR || SESION;
// Firma de cobros y movimientos de caja (columna hecho_por, script 10)
const firma = () => OPERADOR ? { hecho_por: OPERADOR.nombre } : {};
let filtroSocios = "todos";
let mesCaja = hoy().slice(0, 7);
let busquedaSocios = "";   // se guarda para no perderla si la lista se actualiza sola
// Turno de dibujo: cada cambio de pestaña suma 1. Si una pantalla termina de
// cargar y su turno ya no es el actual (el usuario se fue a otra pestaña),
// no dibuja nada. Así una respuesta lenta no pisa la pestaña nueva.
let TURNO = 0;
const vigente = mio => mio === TURNO;

// ---------- utilidades ----------
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const pesos = n => "$" + Number(n || 0).toLocaleString("es-AR", { maximumFractionDigits: 0 });
const fechaCorta = iso => iso ? iso.slice(8, 10) + "/" + iso.slice(5, 7) : "—";
const minFechaCarga = () => sumarDias(hoy(), -(CFG.tec.dias_carga_atrasada ?? 7));   // carga atrasada: hasta N días
const fechaAR = ts => new Date(ts).toLocaleDateString("en-CA", { timeZone: "America/Argentina/Buenos_Aires" });   // timestamp → AAAA-MM-DD
const fechaLarga = iso => iso ? iso.slice(8, 10) + "/" + iso.slice(5, 7) + "/" + iso.slice(0, 4) : "—";
// Al día pero ya usó más clases de las que paga (se muestra en naranja)
const pasadoDeClases = s => s.clases_por_periodo != null && s.clases_usadas != null && s.clases_usadas > s.clases_por_periodo
  && ["al_dia", "por_vencer"].includes(estadoSocio(s, CFG.gym.dias_aviso_previo));
const MESES = ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"];
const ETIQUETA = { al_dia: "Al día", por_vencer: "Por vencer", vencido: "Vencidos", inactivo: "Inactivos" };
const RESULTADO = { ok: "Entró", pasado_clases: "Entró · pasado de clases", vencido: "Cuota vencida", limite_semanal: "Ya usó sus días", inactivo: "Socio inactivo", desconocido: "Tarjeta desconocida" };
const ENTRO = a => a.resultado === "ok" || a.resultado === "pasado_clases";   // cuenta como entrada

function aviso(texto) {
  const a = $("#aviso"); a.textContent = texto; a.classList.add("visible");
  clearTimeout(aviso.t); aviso.t = setTimeout(() => a.classList.remove("visible"), 2600);
}
// Guardar sin doble envío: mientras espera a la base, el botón queda
// bloqueado y dice "Guardando…". Si la PC se traba y tocan varias veces,
// los toques de más no mandan nada.
async function enviando(form, fn) {
  if (form.dataset.enviando) return;
  const b = form.querySelector("button:not([type=button])");
  const txt = b?.textContent;
  form.dataset.enviando = "1";
  if (b) { b.disabled = true; b.textContent = "Guardando…"; }
  try { await fn(); }
  finally { delete form.dataset.enviando; if (b?.isConnected) { b.disabled = false; b.textContent = txt; } }
}
function abrir(html) { dlgCuerpo.innerHTML = html; dlg.showModal(); if (typeof ubicarMusica === "function") ubicarMusica(); }
function cerrar() { dlg.close(); }
dlg.addEventListener("click", e => { if (e.target === dlg || e.target.closest("[data-cerrar]")) cerrar(); });

// Disco con los días que le quedan al socio
function disco(s) {
  const est = estadoSocio(s, CFG.gym.dias_aviso_previo);
  let txt = "–";
  if (s.vence_el && est !== "inactivo") { const d = diasEntre(hoy(), s.vence_el); txt = d < 0 ? "−" + Math.abs(d) : d; }
  return `<span class="disco ${est}" aria-hidden="true">${txt}</span>`;
}
function textoVence(s) {
  if (!s.activo) return "Inactivo";
  if (!s.vence_el) return "Nunca pagó";
  const d = diasEntre(hoy(), s.vence_el);
  if (d < 0) return `Venció el ${fechaCorta(s.vence_el)}`;
  if (d === 0) return "Vence hoy";
  return `Vence el ${fechaCorta(s.vence_el)}`;
}

// ---------- PIN = últimos números del DNI ----------
// Prueba con los últimos 4; si otro socio ya lo tiene, 5; si no, 6.
async function pinAutomatico(dni, socios, idActual) {
  const num = (dni || "").replace(/\D/g, "");
  for (const n of [4, 5, 6]) {
    if (num.length < n) break;
    const cand = num.slice(-n);
    const h = await sha256hex(cand);
    if (!socios.some(x => x.pin_hash === h && x.id !== idActual)) return cand;
  }
  return null;
}
// La base guarda solo la huella del PIN: para mostrarlo se prueba con los finales del DNI
async function textoPin(s) {
  if (!s.pin_hash) return "Sin PIN";
  const num = (s.dni || "").replace(/\D/g, "");
  for (const n of [4, 5, 6]) {
    if (num.length >= n && await sha256hex(num.slice(-n)) === s.pin_hash) return `${num.slice(-n)} (últimos ${n} del DNI)`;
  }
  return "PIN propio (elegido a mano)";
}

// Link de WhatsApp con el mensaje armado (wa.me)
function linkWhatsapp(s) {
  const tel = (s.telefono || "").replace(/\D/g, "");
  if (!tel) return null;
  const plantilla = s.vence_el && s.vence_el < hoy() ? CFG.gym.msg_vencido : CFG.gym.msg_vencimiento;
  const msg = plantilla.replaceAll("{nombre}", s.nombre).replaceAll("{vence}", fechaCorta(s.vence_el));
  return `https://wa.me/${tel}?text=${encodeURIComponent(msg)}`;
}

function aplicarMarca() {
  document.documentElement.style.setProperty("--marca", CFG.gym.color_principal || "#1F5FBF");
  $("#gym-nombre").textContent = CFG.gym.nombre;
  $("#gym-lema").textContent = LEMA || "";
  const logo = CFG.gym.logo_url || "logo-192.png";
  document.querySelectorAll("#gym-logo, .tabs-marca img").forEach(i => { i.src = logo; });
  document.title = CFG.gym.nombre;
}

// =====================================================================
// HOY
// =====================================================================
async function vistaHoy() {
  const mio = TURNO;
  const [socios, accesos, caja] = await Promise.all([datos.socios(), datos.accesosHoy(), datos.caja(hoy().slice(0, 7))]);
  if (!vigente(mio)) return;
  const cuenta = { vencido: 0, por_vencer: 0, al_dia: 0 };
  socios.forEach(s => { const e = estadoSocio(s, CFG.gym.dias_aviso_previo); if (e in cuenta) cuenta[e]++; });
  const delDia = vivos(caja).filter(m => m.fecha === hoy());
  const entra = delDia.filter(m => m.tipo === "ingreso" || m.tipo === "aporte").reduce((a, m) => a + Number(m.monto), 0);
  const sale = delDia.filter(m => m.tipo === "gasto" || m.tipo === "retiro").reduce((a, m) => a + Number(m.monto), 0);
  const entraron = accesos.filter(ENTRO).length;
  // Gente adentro (estimada): socios distintos que entraron dentro del tiempo de permanencia
  const desde = Date.now() - (CFG.gym.minutos_permanencia || 90) * 60000;
  const adentro = new Set(accesos.filter(a => ENTRO(a) && new Date(a.fecha_hora).getTime() >= desde).map(a => a.socio_id)).size;
  const fecha = new Date().toLocaleDateString("es-AR", { weekday: "long", day: "numeric", month: "long", timeZone: "America/Argentina/Buenos_Aires" });

  vista.innerHTML = `
    <section class="seccion">
      <div class="seccion-cab"><h1>${esc(fecha.charAt(0).toUpperCase() + fecha.slice(1))}</h1>
        <a class="btn primario" href="#entrada">Modo entrada</a></div>
      <p class="adentro"><strong>${adentro}</strong> ${adentro === 1 ? "persona entrenando ahora" : "personas entrenando ahora"} (estimado)</p>
      <div class="pesas">
        ${["vencido", "por_vencer", "al_dia"].map(e => `
          <a class="pesa" href="#socios" data-filtro="${e}">
            <span class="disco ${e}">${cuenta[e]}</span>
            <span class="rotulo">${ETIQUETA[e]}</span>
          </a>`).join("")}
      </div>
    </section>

    <section class="seccion">
      <div class="seccion-cab"><h2>Caja de hoy</h2><a href="#caja">Ver caja</a></div>
      <div class="balance">
        <div><span>Entró</span><strong>${pesos(entra)}</strong></div>
        <div><span>Salió</span><strong>${pesos(sale)}</strong></div>
        <div><span>Neto</span><strong>${pesos(entra - sale)}</strong></div>
      </div>
    </section>

    <section class="seccion">
      <div class="seccion-cab"><h2>Entradas de hoy</h2><small>${entraron} ${entraron === 1 ? "persona" : "personas"}</small></div>
      ${accesos.length ? `<ul class="lista">${accesos.map(a => `
        <li class="fila">
          <span class="hora">${new Date(a.fecha_hora).toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "America/Argentina/Buenos_Aires" })}</span>
          <span class="punto ${a.resultado}" aria-hidden="true"></span>
          <span class="info"><span class="nombre">${esc(a.nombre)}</span>
            ${a.resultado !== "ok" ? `<span class="sub"> · ${RESULTADO[a.resultado]}</span>` : ""}</span>
        </li>`).join("")}</ul>`
      : `<p class="vacio">Todavía no entró nadie. Las entradas aparecen acá apenas alguien pasa la tarjeta o pone su PIN.</p>`}
    </section>`;

  vista.classList.add("dos-col");
  vista.querySelectorAll("[data-filtro]").forEach(a => a.addEventListener("click", () => { filtroSocios = a.dataset.filtro; }));
}

// =====================================================================
// SOCIOS
// =====================================================================
async function vistaSocios() {
  const mio = TURNO;
  const socios = await datos.socios();
  if (!vigente(mio)) return;
  const filtros = ["todos", "vencido", "por_vencer", "al_dia", "inactivo"];

  vista.innerHTML = `
    <section class="seccion">
      <div class="seccion-cab"><h1>Socios</h1><button class="btn primario" id="nuevo">Nuevo socio</button></div>
      ${CFG.tec.carga_inicial ? `<p class="nota info">Carga inicial activa: al cargar un socio poné desde cuándo viene y hasta cuándo tiene pagado. Eso no pasa por caja.</p>` : ""}
      <input type="search" id="buscar" placeholder="Buscar por nombre, DNI o N.º de socio" aria-label="Buscar socio" value="${esc(busquedaSocios)}">
      <div class="filtros" role="group" aria-label="Filtrar">
        ${filtros.map(f => `<button data-f="${f}" aria-pressed="${f === filtroSocios}">${f === "todos" ? "Todos" : ETIQUETA[f]}</button>`).join("")}
      </div>
      <div id="lista-socios"></div>
    </section>`;

  const pintar = () => {
    busquedaSocios = $("#buscar").value;
    const q = busquedaSocios.trim().toLowerCase();
    const lista = socios
      .filter(s => filtroSocios === "todos" || estadoSocio(s, CFG.gym.dias_aviso_previo) === filtroSocios)
      .filter(s => !q || `${s.nombre} ${s.apellido} ${s.dni} ${numeroSocio(s.numero_socio) || ""}`.toLowerCase().includes(q))
      .sort((a, b) => (a.vence_el || "").localeCompare(b.vence_el || "") || a.apellido.localeCompare(b.apellido));
    $("#lista-socios").innerHTML = lista.length ? `<ul class="lista">${lista.map(s => `
      <li><button class="fila" data-id="${s.id}">
        ${disco(s)}
        <span class="info"><span class="nombre">${esc(s.apellido)}, ${esc(s.nombre)}</span><br>
          <span class="sub">${s.numero_socio ? `N.º ${numeroSocio(s.numero_socio)} · ` : ""}${textoVence(s)} · ${esc(s.plan_nombre || "Sin plan")}${pasadoDeClases(s) ? ` · <span class="naranja">${s.clases_usadas}/${s.clases_por_periodo} clases</span>` : ""}</span></span>
      </button></li>`).join("")}</ul>`
      : `<p class="vacio">${socios.length ? "Nadie coincide con la búsqueda." : "Todavía no hay socios. Tocá «Nuevo socio» para cargar el primero."}</p>`;
    $("#lista-socios").querySelectorAll("[data-id]").forEach(b =>
      b.addEventListener("click", () => fichaSocio(socios.find(s => s.id === Number(b.dataset.id)))));
  };

  $("#buscar").addEventListener("input", pintar);
  vista.querySelectorAll("[data-f]").forEach(b => b.addEventListener("click", () => {
    filtroSocios = b.dataset.f;
    vista.querySelectorAll("[data-f]").forEach(x => x.setAttribute("aria-pressed", x === b));
    pintar();
  }));
  $("#nuevo").addEventListener("click", () => formSocio());
  pintar();
}

async function fichaSocio(s) {
  const rutinas = await datos.rutinas(s.id);
  const actual = rutinas.find(r => r.activa) || null;          // la rutina vigente (una sola)
  const anteriores = rutinas.filter(r => r !== actual);
  const wsp = linkWhatsapp(s);
  const num = numeroSocio(s.numero_socio);
  abrir(`
    <div class="dlg-cab">${disco(s)}
      <div class="info"><h2>${esc(s.nombre)} ${esc(s.apellido)}</h2>
        <p class="sub">${num ? `Socio N.º ${num} · ` : ""}${textoVence(s)}</p></div>
      <button class="btn chico cerrar" data-cerrar aria-label="Cerrar">Cerrar</button>
    </div>
    ${pasadoDeClases(s) ? `<p class="nota naranja">Se pasó de clases: lleva ${s.clases_usadas} de ${s.clases_por_periodo} en este período.</p>` : ""}
    <div class="acciones">
      <button class="btn primario" id="cobrar">Cobrar cuota</button>
      ${wsp ? `<a class="btn wsp" href="${wsp}" target="_blank" rel="noopener">WhatsApp</a>` : ""}
      <button class="btn" id="editar">Editar</button>
      <button class="btn" id="carnet">Imprimir carnet</button>
    </div>
    <dl class="datos">
      <dt>N.º de socio</dt><dd>${num || "Se asigna al cerrar la carga inicial"}</dd>
      <dt>Socio desde</dt><dd>${s.socio_desde ? fechaLarga(s.socio_desde) : "—"}</dd>
      <dt>Plan</dt><dd>${esc(s.plan_nombre || "Sin plan")}${s.clases_por_periodo ? ` · ${s.clases_usadas ?? 0} de ${s.clases_por_periodo} clases usadas` : ""}</dd>
      <dt>DNI</dt><dd>${esc(s.dni || "—")}</dd>
      <dt>Teléfono</dt><dd>${esc(s.telefono || "—")}</dd>
      <dt>PIN</dt><dd id="pin-txt">…</dd>
      <dt>Llavero</dt><dd>${s.nfc_uid ? esc(s.nfc_uid) : "Sin llavero"}</dd>
      <dt>Apto médico</dt><dd>${s.apto_medico_vence ? "Vence " + fechaCorta(s.apto_medico_vence) : "No cargado"}</dd>
      ${s.notas ? `<dt>Notas</dt><dd>${esc(s.notas)}</dd>` : ""}
    </dl>
    <section class="seccion">
      <div class="seccion-cab"><h3>Rutina</h3>
        <div class="acciones">
          ${actual ? `<button class="btn chico" data-imprimir="${actual.id}">Imprimir</button>
            <button class="btn chico" data-rutina="${actual.id}">Editar</button>` : ""}
          <button class="btn chico" id="nueva-rutina">Nueva rutina</button>
        </div></div>
      ${actual ? resumenRutina(actual) : `<p class="vacio">Sin rutina cargada.</p>`}
      ${anteriores.length ? `<details class="anteriores"><summary>Rutinas anteriores (${anteriores.length})</summary>
        <ul class="lista">${anteriores.map(r => `<li class="fila"><span class="info"><span class="nombre">${esc(r.nombre)}</span><br>
          <span class="sub">${diasDe(r).length} ${diasDe(r).length === 1 ? "día" : "días"} · ${r.ejercicios.length} ejercicios${r.creado_el ? " · del " + fechaCorta(r.creado_el.slice(0, 10)) : ""}</span></span>
          <button class="btn chico" data-imprimir="${r.id}">Imprimir</button></li>`).join("")}</ul></details>` : ""}
    </section>
    <div class="acciones baja">
      <button class="btn" id="baja">${s.activo ? "Dar de baja" : "Reactivar socio"}</button>
      <button class="btn peligro" id="borrar-socio">Borrar socio</button>
      ${SESION?.rol === "tecnico" ? `<button class="btn peligro" id="eliminar-def">Eliminar definitivamente (técnico)</button>` : ""}
    </div>
    <p class="ayuda">Dar de baja: deja de entrar y no aparece en el semáforo, pero se guarda todo (pagos, caja, N.º de socio). Borrar: solo para socios cargados por error, sin pagos ni entradas.</p>`);
  textoPin(s).then(t => { const d = $("#pin-txt"); if (d) d.textContent = t; });
  $("#cobrar").onclick = () => formPago(s);
  $("#editar").onclick = () => formSocio(s);
  $("#carnet").onclick = () => imprimirCarnet(s);
  $("#baja").onclick = async () => {
    const nuevo = !s.activo;
    if (!nuevo && !confirm(`¿Dar de baja a ${s.nombre} ${s.apellido}? No se borra nada: queda en «Inactivos» y se lo puede reactivar.`)) return;
    try { await datos.cambiarActivo(s.id, nuevo); cerrar(); aviso(nuevo ? "Socio reactivado" : "Socio dado de baja"); render(); }
    catch (err) { aviso(err.message); }
  };
  $("#borrar-socio").onclick = async () => {
    try {
      const h = await datos.historialSocio(s.id);
      if (h.pagos || h.entradas) {
        const partes = [h.pagos && `${h.pagos} ${h.pagos === 1 ? "pago" : "pagos"}`, h.entradas && `${h.entradas} ${h.entradas === 1 ? "entrada" : "entradas"}`].filter(Boolean).join(" y ");
        alert(`${s.nombre} tiene ${partes}. Si se borrara, se perdería ${h.pagos ? "esa plata de la caja" : "su historial de entradas"}.\n\nUsá «Dar de baja»: deja de figurar como activo y se guarda todo.`);
        return;
      }
      if (!confirm(`¿Borrar a ${s.nombre} ${s.apellido} para siempre? También se borran sus rutinas. No se puede deshacer.`)) return;
      await datos.borrarSocio(s.id); cerrar(); aviso("Socio borrado"); render();
    } catch (err) { aviso(err.message); }
  };
  if ($("#eliminar-def")) $("#eliminar-def").onclick = () => formEliminarSocio(s);
  $("#nueva-rutina").onclick = () => {
    if (actual && !confirm("La rutina actual queda guardada como «anterior» y el socio pasa a tener la nueva. ¿Seguir?")) return;
    abrir(`
      <div class="dlg-cab"><h2>Nueva rutina para ${esc(s.nombre)}</h2>
        <button class="btn chico cerrar" data-cerrar type="button">Cancelar</button></div>
      <div class="botonera">
        <button class="boton-grande" id="nr-cero"><span class="ico">＋</span>Empezar de cero</button>
        <button class="boton-grande" id="nr-copiar"><span class="ico">⧉</span>Copiar de otro socio</button>
      </div>`);
    $("#nr-cero").onclick = () => formRutina({ socio_id: s.id, nombre: "Rutina", ejercicios: [] }, s);
    $("#nr-copiar").onclick = () => copiarRutina(s);
  };
  dlgCuerpo.querySelectorAll("[data-rutina]").forEach(b =>
    b.onclick = () => formRutina(structuredClone(rutinas.find(r => r.id === Number(b.dataset.rutina))), s));
  dlgCuerpo.querySelectorAll("[data-imprimir]").forEach(b =>
    b.onclick = () => imprimirRutinas(s, rutinas.filter(r => r.id === Number(b.dataset.imprimir))));
}

// Copiar la rutina de otro socio: se elige el socio, después la rutina, y se
// abre el armado con una COPIA (se puede ajustar antes de guardar). La rutina
// del otro socio no se toca: se guarda una nueva a nombre de este socio.
// Solo técnico: borra el socio con TODO lo suyo (cobros, caja, entradas, rutinas).
// Para socios de prueba. Se confirma escribiendo el nombre completo.
async function formEliminarSocio(s) {
  const nombre = `${s.nombre} ${s.apellido}`.trim();
  const h = await datos.historialSocio(s.id).catch(() => ({ pagos: "?", entradas: "?" }));
  abrir(`
    <div class="dlg-cab"><h2>Eliminar definitivamente</h2>
      <button class="btn chico cerrar" data-cerrar type="button">Cancelar</button></div>
    <form id="f">
      <p class="nota naranja">Se borra <strong>${esc(nombre)}</strong> con todo lo suyo: ${h.pagos} ${h.pagos === 1 ? "cobro" : "cobros"} (y su plata en la caja), ${h.entradas} ${h.entradas === 1 ? "entrada" : "entradas"} y sus rutinas. No queda rastro y no se puede deshacer.</p>
      <p class="ayuda">Usalo solo para socios de prueba o cargados mal. Si es un socio real que dejó de venir, usá «Dar de baja».</p>
      <div class="campo"><label for="conf">Para confirmar, escribí: <strong>${esc(nombre)}</strong></label>
        <input id="conf" autocomplete="off" required></div>
      <button class="btn peligro" disabled>Eliminar para siempre</button>
    </form>`);
  const b = $("#f button.peligro");
  $("#conf").oninput = e => { b.disabled = e.target.value.trim().toLowerCase() !== nombre.toLowerCase(); };
  $("#conf").focus();
  $("#f").onsubmit = e => {
    e.preventDefault();
    if (b.disabled) return;
    enviando(e.target, async () => {
      try { await datos.eliminarSocioDefinitivo(s.id, $("#conf").value.trim()); cerrar(); aviso("Socio eliminado"); render(); }
      catch (err) { aviso(err.message); }
    });
  };
}

async function copiarRutina(destino) {
  const socios = (await datos.socios()).filter(x => x.id !== destino.id);
  abrir(`
    <div class="dlg-cab"><h2>¿De quién copiás la rutina?</h2><button class="btn chico cerrar" data-cerrar type="button">Cancelar</button></div>
    <input type="search" id="cq" placeholder="Nombre, DNI o N.º de socio" aria-label="Buscar socio">
    <ul class="lista" id="cres"></ul>`);
  const pintar = () => {
    const q = $("#cq").value.trim().toLowerCase();
    const res = socios.filter(x => !q || `${x.nombre} ${x.apellido} ${x.dni} ${numeroSocio(x.numero_socio) || ""}`.toLowerCase().includes(q))
      .sort((a, b) => a.apellido.localeCompare(b.apellido)).slice(0, 30);
    $("#cres").innerHTML = res.map(x => `<li><button class="fila" data-id="${x.id}">${disco(x)}
      <span class="info"><span class="nombre">${esc(x.apellido)}, ${esc(x.nombre)}</span></span></button></li>`).join("")
      || `<li class="fila"><span class="sub">Nadie coincide.</span></li>`;
  };
  $("#cq").oninput = pintar;
  $("#cres").onclick = async e => {
    const b = e.target.closest("[data-id]"); if (!b) return;
    const origen = socios.find(x => x.id === Number(b.dataset.id));
    const rutinas = (await datos.rutinas(origen.id)).filter(r => r.ejercicios.length);
    // la vigente primero, después las anteriores (más nuevas arriba)
    rutinas.sort((a, b) => (b.activa ? 1 : 0) - (a.activa ? 1 : 0));
    abrir(`
      <div class="dlg-cab"><h2>Rutinas de ${esc(origen.nombre)} ${esc(origen.apellido)}</h2>
        <button class="btn chico cerrar" data-cerrar type="button">Cancelar</button></div>
      ${rutinas.length ? `<ul class="lista">${rutinas.map(r => `<li><button class="fila" data-r="${r.id}">
        <span class="info"><span class="nombre">${esc(r.nombre)}${r.activa ? " · vigente" : ""}</span><br>
        <span class="sub">${diasDe(r).length} ${diasDe(r).length === 1 ? "día" : "días"} · ${r.ejercicios.length} ejercicios${r.creado_el ? " · del " + fechaCorta(r.creado_el.slice(0, 10)) : ""}</span></span></button></li>`).join("")}</ul>`
      : `<p class="vacio">${esc(origen.nombre)} no tiene rutinas cargadas.</p>`}
      <button class="btn" id="cvolver" type="button">← Elegir otro socio</button>`);
    $("#cvolver").onclick = () => copiarRutina(destino);
    dlgCuerpo.querySelectorAll("[data-r]").forEach(x => x.onclick = () => {
      const r = rutinas.find(y => y.id === Number(x.dataset.r));
      const ejercicios = r.ejercicios.map(({ ejercicio, series, repeticiones, peso, ejercicio_ref, dia }) =>
        ({ ejercicio, series, repeticiones, peso, ejercicio_ref, dia: dia || 1 }));
      formRutina({ socio_id: destino.id, nombre: r.nombre, ejercicios }, destino);
      aviso(`Copia de la rutina de ${origen.nombre}: ajustala y tocá «Guardar rutina»`);
    });
  };
  pintar(); $("#cq").focus();
}

// Días que tiene cargados una rutina (ej: [1, 2, 3])
const diasDe = r => [...new Set(r.ejercicios.map(e => e.dia || 1))].sort((a, b) => a - b);
// Vista corta de la rutina en la ficha: un bloque por día
function resumenRutina(r) {
  return `<div class="rutina-dias">${diasDe(r).map(d => `
    <div class="rutina"><strong>Día ${d}</strong>
      <ul class="mini-ejs">${r.ejercicios.filter(e => (e.dia || 1) === d).map(e => `
        <li>${fotoEj(e.ejercicio_ref, "mini")}<span>${esc(e.ejercicio)}<br><small>${detalleEj(e)}</small></span></li>`).join("")}
      </ul></div>`).join("")}</div>`;
}

async function formSocio(s = { activo: true }) {
  const planes = (await datos.planes()).filter(p => p.activo);
  abrir(`
    <div class="dlg-cab"><h2>${s.id ? "Editar socio" : "Nuevo socio"}</h2>
      <button class="btn chico cerrar" data-cerrar type="button">Cancelar</button></div>
    <form id="f">
      <div class="dos">
        <div class="campo"><label for="nombre">Nombre</label><input id="nombre" required value="${esc(s.nombre)}"></div>
        <div class="campo"><label for="apellido">Apellido</label><input id="apellido" required value="${esc(s.apellido)}"></div>
      </div>
      <div class="dos">
        <div class="campo"><label for="dni">DNI</label><input id="dni" inputmode="numeric" value="${esc(s.dni)}"></div>
        <div class="campo"><label for="telefono">Celular</label><input id="telefono" type="tel" placeholder="+549266..." value="${esc(s.telefono)}"></div>
      </div>
      <div class="campo"><label for="plan">Plan</label>
        <select id="plan">${planes.map(p => `<option value="${p.id}" ${p.id === s.plan_id ? "selected" : ""}>${esc(p.nombre)} – ${pesos(p.precio)}</option>`).join("")}</select></div>
      <div class="dos">
        <div class="campo"><label for="nfc">Llavero NFC</label><input id="nfc" value="${esc(s.nfc_uid)}" placeholder="04A1B2C3">
          <button type="button" class="btn chico" id="ultimo-llavero">Usar el último llavero pasado</button>
          <span class="ayuda">Pasá el llavero nuevo por la puerta y tocá el botón.</span></div>
        <div class="campo"><label for="pin">PIN de entrada</label><input id="pin" inputmode="numeric" pattern="[0-9]{4,6}" placeholder="${s.id ? "Sin cambios" : "Automático"}">
          <span class="ayuda">${s.id ? "Vacío = queda el que tiene." : "Vacío = últimos 4 números del DNI."}</span></div>
      </div>
      <div class="dos">
        <div class="campo"><label for="desde">Socio desde</label>
          <input id="desde" type="date" value="${esc(s.socio_desde || hoy())}" max="${hoy()}" ${CFG.tec.carga_inicial ? "" : `min="${minFechaCarga()}"`}>
          <span class="ayuda">${CFG.tec.carga_inicial ? "Fecha en que empezó a venir (sirve para el número de socio)." : "Si lo cargás después, poné el día real del alta."}</span></div>
        ${CFG.tec.carga_inicial ? `<div class="campo"><label for="vence">Vence el (carga inicial)</label>
          <input id="vence" type="date" value="${esc(s.vence_el || "")}">
          <span class="ayuda">Hasta cuándo tiene pagado. No pasa por caja.</span></div>` : ""}
      </div>
      <div class="dos">
        <div class="campo"><label for="apto">Apto médico vence</label><input id="apto" type="date" value="${esc(s.apto_medico_vence)}"></div>
        <div class="campo"><label for="emerg">Contacto de emergencia</label><input id="emerg" value="${esc(s.contacto_emergencia)}"></div>
      </div>
      <div class="campo"><label for="notas">Notas</label><textarea id="notas">${esc(s.notas)}</textarea></div>
      ${s.id ? `<label><input type="checkbox" id="activo" ${s.activo ? "checked" : ""} style="width:auto;min-height:0"> Socio activo</label>` : ""}
      <button class="btn primario">${s.id ? "Guardar cambios" : "Guardar socio"}</button>
    </form>`);
  $("#ultimo-llavero").onclick = async () => {
    try {
      const u = await datos.ultimoLlaveroNuevo();
      if (!u) return aviso("No pasó ningún llavero nuevo por la puerta en los últimos 10 minutos");
      $("#nfc").value = u.credencial;
      aviso(`Llavero ${u.credencial} cargado. Tocá Guardar para asignarlo.`);
    } catch (err) { aviso(err.message); }
  };
  $("#f").onsubmit = e => {
    e.preventDefault();
    enviando(e.target, async () => {
      const tel = $("#telefono").value.trim();
      const nuevo = {
        ...s, nombre: $("#nombre").value.trim(), apellido: $("#apellido").value.trim(),
        dni: $("#dni").value.trim() || null,
        telefono: tel && !tel.startsWith("+") ? "+549" + tel.replace(/\D/g, "") : tel || null,
        plan_id: Number($("#plan").value), nfc_uid: $("#nfc").value.trim().toUpperCase() || null,
        apto_medico_vence: $("#apto").value || null, contacto_emergencia: $("#emerg").value.trim(),
        notas: $("#notas").value.trim(), activo: s.id ? $("#activo").checked : true,
        socio_desde: $("#desde").value || hoy(),
      };
      try {
        datos.olvidar("socios");                 // lista fresca (por si cargaron desde el celular)
        const todos = await datos.socios();
        // socio nuevo con el mismo nombre y apellido que otro: puede ser una carga repetida
        if (!s.id) {
          const norm = t => (t || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, " ").trim();
          const igual = todos.find(o => norm(o.nombre) === norm(nuevo.nombre) && norm(o.apellido) === norm(nuevo.apellido));
          if (igual && !confirm(`Ya existe ${igual.apellido} ${igual.nombre}` +
              (igual.numero_socio ? ` (N.º ${numeroSocio(igual.numero_socio)})` : "") +
              (igual.dni ? `, DNI ${igual.dni}` : ", sin DNI") +
              ".\n\n¿Es OTRA persona con el mismo nombre?\nAceptar = cargarlo igual · Cancelar = no cargar")) return;
        }
        let pin = $("#pin").value.trim();
        let auto = false;
        if (!pin && nuevo.dni && !s.pin_hash) {   // socio nuevo o sin PIN: se genera con el DNI
          pin = await pinAutomatico(nuevo.dni, todos, s.id);
          auto = !!pin;
        }
        const id = await datos.guardarSocio(nuevo, pin);
        // carga inicial: el vencimiento se pone a mano (sin cobro, sin caja)
        if (CFG.tec.carga_inicial && $("#vence").value && $("#vence").value !== (s.vence_el || ""))
          await datos.cargarVencimiento(id, $("#vence").value);
        cerrar(); aviso((s.id ? "Cambios guardados" : "Socio guardado") + (auto ? ` · PIN ${pin}` : "")); render();
      } catch (err) { aviso(err.message); }
    });
  };
}

async function formPago(s) {
  const planes = (await datos.planes()).filter(p => p.activo);
  const plan0 = planes.find(p => p.id === s.plan_id) || planes[0];
  abrir(`
    <div class="dlg-cab"><h2>Cobrar a ${esc(s.nombre)}</h2>
      <button class="btn chico cerrar" data-cerrar type="button">Cancelar</button></div>
    <form id="f">
      <div class="campo"><label for="plan">Plan</label>
        <select id="plan">${planes.map(p => `<option value="${p.id}" data-precio="${p.precio}" ${p.id === plan0?.id ? "selected" : ""}>${esc(p.nombre)}</option>`).join("")}</select></div>
      <div class="dos">
        <div class="campo"><label for="monto">Monto</label><input id="monto" type="number" min="0" step="1" required value="${plan0?.precio ?? ""}"></div>
        <div class="campo"><label for="medio">Medio de pago</label>
          <select id="medio"><option value="efectivo">Efectivo</option><option value="transferencia">Transferencia</option>
            <option value="mercadopago">Mercado Pago</option><option value="tarjeta">Tarjeta</option><option value="otro">Otro</option></select></div>
      </div>
      <div class="dos">
        <div class="campo"><label for="comp">Comprobante</label>
          <select id="comp"><option value="interno">Recibo interno</option><option value="factura_arca">Factura ARCA</option></select></div>
        <div class="campo"><label for="nro">N.º de factura</label><input id="nro" placeholder="Opcional"></div>
      </div>
      <div class="campo"><label for="fpago">Fecha del cobro</label>
        <input id="fpago" type="date" value="${hoy()}" max="${hoy()}" min="${sumarDias(hoy(), -(CFG.tec.dias_carga_atrasada ?? 7))}">
        <span class="ayuda">Si lo anotaron en papel, poné el día en que se cobró (hasta ${CFG.tec.dias_carga_atrasada ?? 7} días atrás).</span></div>
      <p class="ayuda" id="nuevo-vence"></p>
      <button class="btn primario">Registrar pago</button>
    </form>`);
  const calc = () => {
    const p = planes.find(x => x.id === Number($("#plan").value));
    const f = $("#fpago").value || hoy();
    const desde = s.vence_el && s.vence_el >= f ? sumarDias(s.vence_el, 1) : f;
    $("#nuevo-vence").textContent = `Va a quedar al día hasta el ${fechaCorta(sumarDias(desde, p.duracion_dias - 1))}.`;
  };
  $("#plan").onchange = e => { $("#monto").value = e.target.selectedOptions[0].dataset.precio; calc(); };
  $("#fpago").onchange = calc;
  calc();
  $("#f").onsubmit = e => {
    e.preventDefault();
    enviando(e.target, async () => {
      const pago = { socio_id: s.id, plan_id: Number($("#plan").value), monto: Number($("#monto").value),
        medio: $("#medio").value, comprobante: $("#comp").value, nro_comprobante: $("#nro").value.trim() || null,
        fecha: $("#fpago").value || hoy(), ...firma() };
      try {
        try { await datos.registrarPago(pago); }
        catch (err) {
          // la base frena un segundo cobro al mismo socio en menos de 2 minutos
          if (err.codigo !== "COBRO_REPETIDO") throw err;
          if (!confirm(`A ${s.nombre} ya se le cobró hace un momento.\n\nSi la pantalla se trabó, el cobro anterior YA QUEDÓ GUARDADO: tocá «Cancelar».\n¿Cobrarle otra cuota más?`)) {
            cerrar(); aviso("No se cobró de nuevo"); render(); return;
          }
          await datos.registrarPago({ ...pago, repetido_ok: true });
        }
        cerrar(); aviso("Pago registrado"); render();
      } catch (err) { aviso(err.message); }
    });
  };
}

// ---------- catálogo de ejercicios (archivos fijos de la web) ----------
let CATALOGO = null, POR_ID = {};
// Catálogo de la web + los nombres/ocultos que cambió el gimnasio (guardados en la base)
async function catalogo(recargar = false) {
  if (!CATALOGO || recargar) {
    const [base, pers] = await Promise.all([
      CATALOGO && !recargar ? CATALOGO : fetch("ejercicios/catalogo.json").then(r => r.json()),
      datos.ejerciciosPersonalizados().catch(() => []),
    ]);
    const mapa = Object.fromEntries(pers.map(p => [p.ref, p]));
    CATALOGO = base.map(e => {
      const p = mapa[refDe(e)];
      return { ...e, original: e.original || e.n, n: p?.nombre || e.original || e.n, oculto: !!p?.oculto, propio: !!p?.nombre };
    });
    POR_ID = {}; CATALOGO.forEach(e => { POR_ID[e.id] = e; });
  }
  return CATALOGO;
}
// Dibujo de líneas en dos posiciones (inicio y fin), uno al lado del otro
// Las refs de ejercicios con FOTO empiezan con "f:" (ej: "f:Barbell_Squat"); las de dibujo no.
const dibujoEj = ref => ref.startsWith("f:")
  ? `<img class="foto" src="ejercicios/fotos/${encodeURIComponent(ref.slice(2))}.jpg" alt="" loading="lazy">`
  : `<img src="ejercicios/img/${encodeURIComponent(ref)}-1.svg" alt="" loading="lazy"><img src="ejercicios/img/${encodeURIComponent(ref)}-2.svg" alt="" loading="lazy">`;
const refDe = e => e.t === "f" ? "f:" + e.id : e.id;
const fotoEj = (ref, clase) => ref
  ? `<span class="par ${clase}">${dibujoEj(ref)}</span>`
  : `<span class="${clase} sin-foto" aria-hidden="true"></span>`;
const CREDITO = "Ilustraciones: Everkinetic (everkinetic.com), licencia CC BY-SA 4.0";
const detalleEj = e => esc(e.series ? `${e.series} × ${e.repeticiones || "–"}` : e.repeticiones || "");

// Armado de la rutina: primero se elige el DÍA y después se le cargan los ejercicios
async function formRutina(r, s, diaInicial = 1) {
  await catalogo();
  const ejs = r.ejercicios.map(e => ({ ...e, dia: e.dia || 1 }));
  let dia = diaInicial;
  // Días de entrada: los del plan del socio (3 veces por semana = 3 días); "+ Día" suma más, hasta 6
  const planSocio = await datos.planes().then(ps => ps.find(p => p.id === s.plan_id)).catch(() => null);
  let diasVisibles = Math.min(6, Math.max(planSocio?.dias_por_semana || 1, dia, ...ejs.map(e => e.dia)));
  abrir(`
    <div class="dlg-cab"><h2>Rutina de ${esc(s.nombre)}</h2>
      <button class="btn chico cerrar" data-cerrar type="button">Cancelar</button></div>
    <form id="f">
      <div class="campo"><label for="rn">Nombre</label><input id="rn" required placeholder="Rutina" value="${esc(r.nombre || "Rutina")}"></div>
      <div class="filtros dias" role="group" aria-label="Día" id="dias"></div>
      <ul id="ejs" class="ej-lista"></ul>
      <div class="acciones">
        <button type="button" class="btn" id="elegir">Elegir del catálogo</button>
        <button type="button" class="btn" id="manual">Escribir uno a mano</button>
        ${r.id ? `<button type="button" class="btn peligro" id="borrar">Borrar rutina</button>` : ""}
      </div>
      <button class="btn primario">Guardar rutina</button>
    </form>`);

  const lista = $("#ejs");
  const pintarDias = () => {
    diasVisibles = Math.min(6, Math.max(diasVisibles, dia, ...ejs.map(e => e.dia)));
    $("#dias").innerHTML = Array.from({ length: diasVisibles }, (_, i) => i + 1).map(d => {
      const n = ejs.filter(e => e.dia === d).length;
      return `<button type="button" data-dia="${d}" aria-pressed="${d === dia}">Día ${d}${n ? ` <small>(${n})</small>` : ""}</button>`;
    }).join("") + (diasVisibles < 6 ? `<button type="button" data-mas-dia title="Agregar otro día">+ Día</button>` : "");
  };
  const pintar = () => {
    pintarDias();
    const delDia = ejs.map((e, i) => [e, i]).filter(([e]) => e.dia === dia);
    lista.innerHTML = delDia.length ? delDia.map(([e, i]) => `
      <li class="ej-item" data-i="${i}">
        ${fotoEj(e.ejercicio_ref, "ej-foto")}
        <div class="ej-datos">
          <input data-k="ejercicio" value="${esc(e.ejercicio)}" aria-label="Ejercicio" placeholder="Ejercicio">
          <div class="ej-nums dos-nums">
            <input data-k="series" inputmode="numeric" value="${esc(e.series)}" placeholder="Series" aria-label="Series">
            <input data-k="repeticiones" value="${esc(e.repeticiones)}" placeholder="Repeticiones" aria-label="Repeticiones">
          </div>
        </div>
        <div class="ej-mover">
          <button type="button" class="btn chico" data-subir aria-label="Subir">↑</button>
          <button type="button" class="btn chico" data-quitar aria-label="Quitar">×</button>
        </div>
      </li>`).join("") : `<li class="vacio">Día ${dia} sin ejercicios. Tocá «Elegir del catálogo» para sumarle.</li>`;
  };
  $("#dias").onclick = e => {
    if (e.target.closest("[data-mas-dia]")) { diasVisibles++; dia = diasVisibles; pintar(); return; }
    const b = e.target.closest("[data-dia]"); if (b) { dia = Number(b.dataset.dia); pintar(); }
  };
  lista.addEventListener("input", e => {
    const li = e.target.closest("[data-i]"); if (!li) return;
    const k = e.target.dataset.k; ejs[li.dataset.i][k] = k === "series" ? (e.target.value ? Number(e.target.value) : null) : e.target.value;
  });
  lista.addEventListener("click", e => {
    const li = e.target.closest("[data-i]"); if (!li) return;
    const i = Number(li.dataset.i);
    if (e.target.closest("[data-quitar]")) { ejs.splice(i, 1); pintar(); }
    if (e.target.closest("[data-subir]")) {
      // sube dentro del mismo día: se intercambia con el ejercicio anterior de ese día
      const ant = ejs.map((x, k) => [x, k]).filter(([x, k]) => x.dia === dia && k < i).pop();
      if (ant) { const k = ant[1]; [ejs[k], ejs[i]] = [ejs[i], ejs[k]]; pintar(); }
    }
  });
  pintar();

  $("#manual").onclick = () => { ejs.push({ ejercicio: "", series: 3, repeticiones: "12", dia }); pintar(); lista.lastElementChild.querySelector("input").focus(); };
  $("#elegir").onclick = () => elegirEjercicios(r, s, ejs, $("#rn").value, dia);
  if (r.id) $("#borrar").onclick = async () => {
    if (!confirm("¿Borrar esta rutina?")) return;
    await datos.borrarRutina(r.id); aviso("Rutina borrada"); fichaSocio(s);
  };
  $("#f").onsubmit = e => {
    e.preventDefault();
    enviando(e.target, async () => {
      r.nombre = $("#rn").value.trim() || "Rutina";
      // se guarda ordenada por día, respetando el orden dentro de cada día
      r.ejercicios = ejs.filter(x => (x.ejercicio || "").trim())
        .map((x, k) => [x, k]).sort((a, b) => a[0].dia - b[0].dia || a[1] - b[1]).map(([x]) => x)
        .map(({ ejercicio, series, repeticiones, ejercicio_ref, dia }) =>
          ({ ejercicio: ejercicio.trim(), series, repeticiones, ejercicio_ref: ejercicio_ref || null, dia }));
      try { await datos.guardarRutina(r); aviso("Rutina guardada"); fichaSocio(s); }
      catch (err) { aviso(err.message); }
    });
  };
}

// Grilla de fotos para elegir ejercicios (se pueden tocar varios seguidos)
async function elegirEjercicios(r, s, ejs, nombreRutina, dia = 1) {
  const cat = await catalogo();
  const grupos = ["Todos", ...new Set(cat.map(e => e.g)), "Ocultos"];
  let grupo = elegirEjercicios.grupo || "Todos";
  abrir(`
    <div class="dlg-cab"><h2>Ejercicios para el día ${dia}</h2>
      <button class="btn primario chico cerrar" id="listo" type="button">Listo (<span id="cuenta">0</span>)</button></div>
    <input type="search" id="q" placeholder="Buscar: sentadilla, curl, press, bíceps…" aria-label="Buscar ejercicio">
    <div class="filtros" role="group" aria-label="Grupo muscular">
      ${grupos.map(g => `<button type="button" data-g="${esc(g)}" aria-pressed="${g === grupo}">${esc(g)}</button>`).join("")}
    </div>
    <div id="grilla" class="grilla-ej"></div>`);
  let sumados = 0;
  const norm = t => t.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  const pintar = () => {
    const q = norm($("#q").value.trim());
    const res = cat.filter(e => (grupo === "Ocultos" ? e.oculto : !e.oculto && (grupo === "Todos" || e.g === grupo)) &&
      (!q || norm(`${e.n} ${e.original} ${e.en} ${e.m.join(" ")} ${e.e}`).includes(q)))
      // primero los que EMPIEZAN con lo buscado, después los que lo tienen en el nombre, después el resto
      .map(e => [e, !q ? 0 : norm(e.n).startsWith(q) ? 0 : norm(e.n).includes(q) ? 1 : norm(e.en).includes(q) ? 2 : 3])
      .sort((a, b) => a[1] - b[1] || (b[0].p || 0) - (a[0].p || 0)).map(x => x[0]).slice(0, 120);
    $("#grilla").innerHTML = res.length ? res.map(e => `
      <div class="tarjeta-ej" data-id="${esc(e.id)}" role="button" tabindex="0" aria-label="Agregar ${esc(e.n)}">
        <button type="button" class="editar-ej" data-editar="${esc(e.id)}" aria-label="Cambiar nombre de ${esc(e.n)}">✎</button>
        <span class="par">${dibujoEj(refDe(e))}</span>
        <span class="nombre">${esc(e.n)}</span>
        <span class="sub">${esc(e.e)}${e.t === "f" ? ` · <span class="marca-foto">foto</span>` : ""}</span>
      </div>`).join("") : `<p class="vacio">${grupo === "Ocultos" ? "No hay ejercicios ocultos." : "No hay ejercicios con esa búsqueda."}</p>`;
  };
  $("#q").addEventListener("input", pintar);
  dlgCuerpo.querySelectorAll("[data-g]").forEach(b => b.onclick = () => {
    grupo = elegirEjercicios.grupo = b.dataset.g; dlgCuerpo.querySelectorAll("[data-g]").forEach(x => x.setAttribute("aria-pressed", x === b)); pintar();
  });
  const agregar = t => {
    const ej = POR_ID[t.dataset.id];
    ejs.push({ ejercicio: ej.n, series: 3, repeticiones: "12", ejercicio_ref: refDe(ej), dia });
    sumados++; $("#cuenta").textContent = sumados;
    t.classList.add("sumado"); setTimeout(() => t.classList.remove("sumado"), 600);
  };
  $("#grilla").addEventListener("click", e => {
    const ed = e.target.closest("[data-editar]");
    if (ed) return editarEjercicio(POR_ID[ed.dataset.editar], () => elegirEjercicios(r, s, ejs, nombreRutina, dia));
    const t = e.target.closest("[data-id]"); if (t) agregar(t);
  });
  $("#grilla").addEventListener("keydown", e => {
    const t = e.target.closest(".tarjeta-ej");
    if (t && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); agregar(t); }
  });
  $("#listo").onclick = () => formRutina({ ...r, nombre: nombreRutina, ejercicios: ejs }, s, dia);
  pintar();
}

// Renombrar u ocultar un ejercicio del catálogo (para todo el gimnasio)
function editarEjercicio(e, volver) {
  const ref = refDe(e);
  abrir(`
    <div class="dlg-cab"><h2>Ejercicio del catálogo</h2>
      <button class="btn chico cerrar" type="button" id="volver">Volver</button></div>
    <span class="par grande">${dibujoEj(ref)}</span>
    <form id="fe">
      <div class="campo"><label for="en">Nombre en el gimnasio</label>
        <input id="en" value="${esc(e.n)}" required>
        <span class="ayuda">Nombre original: ${esc(e.original)}${e.en !== e.original ? ` (${esc(e.en)})` : ""}. El cambio vale para todo el gimnasio; las rutinas ya armadas no cambian.</span></div>
      <label><input type="checkbox" id="eo" ${e.oculto ? "checked" : ""} style="width:auto;min-height:0"> Ocultar del catálogo (el dibujo no corresponde o no se usa)</label>
      <div class="acciones">
        <button class="btn primario">Guardar</button>
        ${e.propio ? `<button type="button" class="btn" id="restaurar">Volver al nombre original</button>` : ""}
      </div>
    </form>`);
  $("#volver").onclick = volver;
  if (e.propio) $("#restaurar").onclick = async () => {
    await datos.guardarEjercicioPersonalizado(ref, null, $("#eo").checked);
    await catalogo(true); aviso("Nombre original restaurado"); volver();
  };
  $("#fe").onsubmit = ev => {
    ev.preventDefault();
    enviando(ev.target, async () => {
      const nombre = $("#en").value.trim();
      try {
        await datos.guardarEjercicioPersonalizado(ref, nombre === e.original ? null : nombre, $("#eo").checked);
        await catalogo(true); aviso($("#eo").checked ? "Ejercicio ocultado" : "Nombre guardado"); volver();
      } catch (err) { aviso(err.message); }
    });
  };
}

// ---------- impresión de rutinas (impresora o "Guardar como PDF") ----------
// Una hoja A4 por rutina, con UNA COLUMNA POR DÍA y los ejercicios agrupados
// por músculo. Con 1 a 3 días la hoja va vertical; con 4 o más, apaisada.
async function imprimirRutinas(s, rutinas) {
  await catalogo().catch(() => {});
  const fecha = new Date().toLocaleDateString("es-AR", { timeZone: "America/Argentina/Buenos_Aires" });
  const grupoDe = e => (e.ejercicio_ref && POR_ID[e.ejercicio_ref.replace(/^f:/, "")]?.g) || "Otros";
  const num = numeroSocio(s.numero_socio);

  const hoja = hojaImpresion();
  hoja.innerHTML = rutinas.map(r => {
    const dias = diasDe(r);
    const apaisada = dias.length >= 4;
    return `
    <section class="imp-hoja ${apaisada ? "apaisada" : ""}" style="--dias:${dias.length};--img:26mm;--letra:10pt">
     <div class="imp-contenido">
      <header class="imp-cab">
        <img src="${esc(CFG.gym.logo_url || "logo-192.png")}" alt="">
        <div><h1>${esc(s.nombre)} ${esc(s.apellido)}</h1><p>${esc(CFG.gym.nombre)}${num ? ` · Socio N.º ${num}` : ""} · ${fecha}</p></div>
        <h2>${esc(r.nombre)}</h2>
      </header>
      <div class="imp-dias">${dias.map(d => {
        const porGrupo = {};
        r.ejercicios.filter(e => (e.dia || 1) === d).forEach(e => { (porGrupo[grupoDe(e)] ||= []).push(e); });
        const grupos = Object.entries(porGrupo);   // en el orden en que se cargaron (el primero de cada músculo manda)
        return `
        <div class="imp-dia">
          <h2 class="imp-dia-tit">Día ${d}</h2>
          <div class="imp-flujo">${grupos.map(([g, lista]) => `
            <h3 class="imp-grupo">${esc(g)}</h3>${lista.map(e => `
            <div class="imp-ej">
              ${e.ejercicio_ref ? `<div class="par">${dibujoEj(e.ejercicio_ref).replaceAll(' loading="lazy"', "")}</div>` : ""}
              <strong>${esc(e.ejercicio)}</strong>
              ${detalleEj(e) ? `<span>${detalleEj(e)}</span>` : ""}
            </div>`).join("")}`).join("")}
          </div>
        </div>`;
      }).join("")}
      </div>
     </div>
      <footer class="imp-pie">${CREDITO}</footer>
    </section>`;
  }).join("");
  await esperarImagenes(hoja);

  // Medir fuera de pantalla y achicar dibujos y letra hasta que entre en la hoja
  hoja.classList.add("midiendo");
  const mm = 96 / 25.4;   // px por mm
  for (const h of hoja.querySelectorAll(".imp-hoja")) {
    const apaisada = h.classList.contains("apaisada");
    h.style.width = (apaisada ? 273 : 186) + "mm";
    const alto = (apaisada ? 176 : 262) * mm;
    let img = 26, letra = 10;
    for (let k = 0; k < 60 && h.querySelector(".imp-contenido").scrollHeight > alto; k++) {
      if (img > 12) img -= 1.5;
      else if (letra > 7) letra -= .5;
      else break;
      h.style.setProperty("--img", img + "mm");
      h.style.setProperty("--letra", letra + "pt");
    }
    h.style.width = "";
  }
  hoja.classList.remove("midiendo");
  imprimirHoja();
}

// Contenedor de impresión (rutinas y carnets usan el mismo)
function hojaImpresion() {
  let hoja = document.getElementById("impresion");
  if (!hoja) { hoja = document.createElement("div"); hoja.id = "impresion"; document.body.appendChild(hoja); }
  return hoja;
}
const esperarImagenes = raiz => Promise.all([...raiz.querySelectorAll("img")].map(i => i.complete ? null : new Promise(ok => { i.onload = i.onerror = ok; })));
function imprimirHoja() {
  if (window.Android && window.Android.imprimir) window.Android.imprimir();   // dentro de la APK
  else window.print();
}

// ---------- carnet del socio (A4, tamaño tarjeta para recortar) ----------
async function imprimirCarnet(s) {
  const pin = await textoPin(s);
  const num = numeroSocio(s.numero_socio);
  const hoja = hojaImpresion();
  hoja.innerHTML = `
    <section class="imp-hoja carnet-hoja">
      <div class="carnet">
        <div class="carnet-cab"><img src="${esc(CFG.gym.logo_url || "logo-192.png")}" alt=""><strong>${esc(CFG.gym.nombre)}</strong></div>
        <div class="carnet-nombre">${esc(s.nombre)} ${esc(s.apellido)}</div>
        <div class="carnet-num">${num ? `Socio N.º ${num}` : "Socio"}</div>
        <dl>
          <dt>PIN de entrada</dt><dd>${/^\d/.test(pin) ? esc(pin.split(" ")[0]) : "Pedilo en recepción"}</dd>
          <dt>Plan</dt><dd>${esc(s.plan_nombre || "—")}</dd>
          <dt>Vence el</dt><dd>${s.vence_el ? fechaLarga(s.vence_el) : "—"}</dd>
          ${s.socio_desde ? `<dt>Socio desde</dt><dd>${new Date(s.socio_desde + "T12:00:00").getFullYear()}</dd>` : ""}
        </dl>
        <div class="carnet-pie">Guardalo · Ingresá con tu PIN o tu llavero</div>
      </div>
      <p class="carnet-ayuda">✂ Recortar por la línea punteada</p>
    </section>`;
  await esperarImagenes(hoja);
  imprimirHoja();
}

// =====================================================================
// CAJA
// =====================================================================
// Porciones de la torta: lo grande separado y lo chico junto
const PORCIONES = [
  { k: "cuotas",  nombre: "Cuotas",          color: "#2E9E5B", es: m => m.tipo === "ingreso" && m.categoria === "Cuota" },
  { k: "otros",   nombre: "Otros ingresos",  color: "#1F5FBF", es: m => m.tipo === "ingreso" && m.categoria !== "Cuota" },
  { k: "gastos",  nombre: "Gastos",          color: "#D7263D", es: m => m.tipo === "gasto" },
  { k: "socios",  nombre: "Aportes y retiros", color: "#8A6FB0", es: m => m.tipo === "aporte" || m.tipo === "retiro" },
];
// Ajustes de caja: cuando se cuenta la plata y no da lo que dice el sistema
const AJUSTE = { sobra: "Sobrante de caja", falta: "Faltante de caja" };
const esAjuste = cat => cat === AJUSTE.sobra || cat === AJUSTE.falta;
// Lo anulado se sigue mostrando (tachado) pero no suma en ningún lado
const vivos = movs => movs.filter(m => !m.anulado_el);
let filtroCaja = null;   // porción tocada en la torta (filtra la lista)
let diaCaja = null;      // día tocado en las barras o en la tabla por día (filtra la lista)

// Resumen por día: una fila por cada día con movimientos (los aportes y
// retiros no cuentan: no son plata que genera el gimnasio).
// Devuelve [{ fecha, cuotas, otros, ingresos, gastos, neto, cobros, quienes }] del más nuevo al más viejo.
function porDia(movs) {
  const dias = {};
  vivos(movs).forEach(m => {
    if (m.tipo !== "ingreso" && m.tipo !== "gasto") return;
    const d = dias[m.fecha] || (dias[m.fecha] = { fecha: m.fecha, cuotas: 0, otros: 0, gastos: 0, cobros: 0, quienes: new Set() });
    const v = Number(m.monto);
    if (m.tipo === "gasto") d.gastos += v;
    else { m.categoria === "Cuota" ? d.cuotas += v : d.otros += v; if (!esAjuste(m.categoria)) d.cobros++; }
    if (m.hecho_por) d.quienes.add(m.hecho_por);
  });
  return Object.values(dias)
    .map(d => ({ ...d, ingresos: d.cuotas + d.otros, neto: d.cuotas + d.otros - d.gastos, quienes: [...d.quienes].join(", ") }))
    .sort((a, b) => b.fecha.localeCompare(a.fecha));
}

// Lo que entró hoy (para la tarjeta "Hoy" de la caja y del modo simple)
function cajaDeHoy(movs) {
  const d = porDia(movs.filter(m => m.fecha === hoy()))[0];
  return { ingresos: d?.ingresos || 0, cobros: d?.cobros || 0 };
}

// Barras de ingresos por día del mes: una barra por día (hasta hoy si es el mes actual).
// Cada barra se toca para ver los movimientos de ese día.
function barrasDias(dias, anio, mes) {
  const ultimo = new Date(Date.UTC(anio, mes, 0)).getUTCDate();
  const esEste = `${anio}-${String(mes).padStart(2, "0")}` === hoy().slice(0, 7);
  const hasta = esEste ? Number(hoy().slice(8, 10)) : ultimo;
  const porFecha = Object.fromEntries(dias.map(d => [d.fecha, d]));
  const max = Math.max(0, ...dias.map(d => d.ingresos));
  if (!max) return `<p class="vacio">Todavía no hay ingresos este mes.</p>`;
  const AN = 12, ALTO = 60, BASE = ALTO + 4;   // ancho de cada día, alto máximo de barra
  const barras = [];
  for (let n = 1; n <= ultimo; n++) {
    const fecha = `${anio}-${String(mes).padStart(2, "0")}-${String(n).padStart(2, "0")}`;
    const d = porFecha[fecha], monto = d?.ingresos || 0;
    const h = monto ? Math.max(3, monto / max * ALTO) : 0;
    const x = (n - 1) * AN;
    const clase = diaCaja && diaCaja !== fecha ? "apagada" : "";
    if (monto) barras.push(`<rect x="${x + 2}" y="${BASE - h}" width="${AN - 4}" height="${h}" rx="2" class="${clase}${fecha === hoy() ? " hoy" : ""}"
      data-dia="${fecha}" tabindex="0" role="button" aria-label="${fechaCorta(fecha)}: ${pesos(monto)}"><title>${fechaCorta(fecha)}: ${pesos(monto)} · ${d.cobros} ${d.cobros === 1 ? "cobro" : "cobros"}</title></rect>`);
    if (n === 1 || n % 5 === 0 || n === hasta) barras.push(`<text x="${x + AN / 2}" y="${BASE + 10}" text-anchor="middle" class="barras-dia">${n}</text>`);
  }
  return `<svg viewBox="0 0 ${ultimo * AN} ${BASE + 13}" class="barras" aria-label="Ingresos de cada día del mes">
    <line x1="0" x2="${ultimo * AN}" y1="${BASE}" y2="${BASE}" class="barras-base"/>${barras.join("")}</svg>
    <p class="ayuda">Barra más alta: ${pesos(max)}. Tocá una barra o una fila para ver los movimientos de ese día.</p>`;
}

// Torta en SVG: cada porción es un arco; se toca para filtrar
function torta(partes) {
  const total = partes.reduce((a, p) => a + p.monto, 0);
  if (!total) return `<div class="torta-vacia">Sin movimientos</div>`;
  const R = 90, r = 52, C = 100;   // radio externo, hueco del medio, centro
  let ang = -Math.PI / 2;
  const punto = (rad, a) => `${(C + rad * Math.cos(a)).toFixed(2)} ${(C + rad * Math.sin(a)).toFixed(2)}`;
  const arcos = partes.filter(p => p.monto > 0).map(p => {
    const a0 = ang, a1 = ang + (p.monto / total) * Math.PI * 2; ang = a1;
    const grande = a1 - a0 > Math.PI ? 1 : 0;
    const d = a1 - a0 >= Math.PI * 2 - 1e-6
      ? `M ${punto(R, a0)} A ${R} ${R} 0 1 1 ${punto(R, a0 + Math.PI)} A ${R} ${R} 0 1 1 ${punto(R, a0)} M ${punto(r, a0)} A ${r} ${r} 0 1 0 ${punto(r, a0 + Math.PI)} A ${r} ${r} 0 1 0 ${punto(r, a0)} Z`
      : `M ${punto(R, a0)} A ${R} ${R} 0 ${grande} 1 ${punto(R, a1)} L ${punto(r, a1)} A ${r} ${r} 0 ${grande} 0 ${punto(r, a0)} Z`;
    const pct = Math.round(p.monto / total * 100);
    return `<path d="${d}" fill="${p.color}" data-porcion="${p.k}" class="${filtroCaja && filtroCaja !== p.k ? "apagada" : ""}"
      fill-rule="evenodd" tabindex="0" role="button" aria-label="${p.nombre}: ${pesos(p.monto)} (${pct}%)"><title>${p.nombre}: ${pesos(p.monto)} (${pct}%)</title></path>`;
  }).join("");
  return `<svg viewBox="0 0 200 200" class="torta" aria-label="Cómo se movió la plata en el mes">${arcos}
    <text x="100" y="96" text-anchor="middle" class="torta-centro-txt">Movimiento</text>
    <text x="100" y="116" text-anchor="middle" class="torta-centro-num">${pesos(total)}</text></svg>`;
}

// Flecha comparando con el mes anterior
function comparar(actual, anterior, subirEsBueno = true) {
  if (!anterior) return `<small class="var">sin datos del mes anterior</small>`;
  const dif = actual - anterior, pct = Math.round(Math.abs(dif) / Math.abs(anterior) * 100);
  if (!dif) return `<small class="var">igual que el mes anterior</small>`;
  const bueno = (dif > 0) === subirEsBueno;
  return `<small class="var ${bueno ? "bien" : "mal"}">${dif > 0 ? "▲" : "▼"} ${pct}% vs. mes anterior</small>`;
}

async function vistaCaja() {
  const mio = TURNO;
  const [anio, mes] = mesCaja.split("-").map(Number);
  const mesAnt = new Date(Date.UTC(anio, mes - 2, 1)).toISOString().slice(0, 7);
  const [todos, todosAnt] = await Promise.all([datos.caja(mesCaja), datos.caja(mesAnt).catch(() => [])]);
  if (!vigente(mio)) return;
  const movs = vivos(todos), movsAnt = vivos(todosAnt);   // para las cuentas: sin lo anulado
  const suma = (lista, f) => lista.filter(f).reduce((a, m) => a + Number(m.monto), 0);
  const ingresos = suma(movs, m => m.tipo === "ingreso"), gastos = suma(movs, m => m.tipo === "gasto");
  const ingAnt = suma(movsAnt, m => m.tipo === "ingreso"), gasAnt = suma(movsAnt, m => m.tipo === "gasto");
  const facturado = suma(movs, m => m.tipo === "ingreso" && m.comprobante === "factura_arca");
  const partes = PORCIONES.map(p => ({ ...p, monto: suma(movs, p.es) }));
  const total = partes.reduce((a, p) => a + p.monto, 0);
  const signo = { ingreso: "+", aporte: "+", gasto: "−", retiro: "−" };
  const resultado = ingresos - gastos;
  const lista = todos.filter(m => (!filtroCaja || PORCIONES.find(p => p.k === filtroCaja).es(m)) && (!diaCaja || m.fecha === diaCaja));
  const dias = porDia(movs);
  const esEsteMes = mesCaja === hoy().slice(0, 7);
  const deHoy = cajaDeHoy(movs);
  const anulados = todos.length - movs.length;

  vista.innerHTML = `
    <section class="seccion">
      <div class="seccion-cab"><h1>Caja</h1>
        <div class="acciones">
          <button class="btn" id="excel">Descargar Excel</button>
          ${CFG.gym.link_planilla ? `<a class="btn" href="${esc(CFG.gym.link_planilla)}" target="_blank" rel="noopener">Planilla de Google</a>` : ""}
          <button class="btn primario" id="anotar">Anotar movimiento</button>
        </div></div>
      <div class="mes">
        <button class="btn chico" id="ant" aria-label="Mes anterior">‹</button>
        <h2>${MESES[mes - 1]} ${anio}</h2>
        <button class="btn chico" id="sig" aria-label="Mes siguiente" ${mesCaja >= hoy().slice(0, 7) ? "disabled" : ""}>›</button>
      </div>
      ${esEsteMes ? `<p class="hoy-caja">Hoy entraron <strong>${pesos(deHoy.ingresos)}</strong> en ${deHoy.cobros} ${deHoy.cobros === 1 ? "cobro" : "cobros"}</p>` : ""}
      <div class="balance">
        <div><span>Ingresos</span><strong>${pesos(ingresos)}</strong>${comparar(ingresos, ingAnt, true)}</div>
        <div><span>Gastos</span><strong>${pesos(gastos)}</strong>${comparar(gastos, gasAnt, false)}</div>
        <div><span>Resultado</span><strong class="${resultado < 0 ? "negativo" : "positivo"}">${pesos(resultado)}</strong>${comparar(resultado, ingAnt - gasAnt, true)}</div>
      </div>
      <div class="torta-caja">
        ${torta(partes)}
        <ul class="leyenda">${partes.map(p => `
          <li><button data-porcion="${p.k}" aria-pressed="${filtroCaja === p.k}" ${p.monto ? "" : "disabled"}>
            <span class="muestra" style="background:${p.color}"></span>
            <span class="ley-nombre">${p.nombre}</span>
            <span class="ley-monto">${pesos(p.monto)}</span>
            <span class="ley-pct">${total ? Math.round(p.monto / total * 100) : 0}%</span>
          </button></li>`).join("")}</ul>
      </div>
      <p class="desglose">Con factura ARCA: ${pesos(facturado)} · Con recibo interno: ${pesos(ingresos - facturado)}</p>
    </section>
    <section class="seccion">
      <div class="seccion-cab"><h2>Ingresos por día</h2></div>
      <div class="caja-dias">${barrasDias(dias, anio, mes)}</div>
      ${dias.length ? `<div class="tabla-scroll"><table class="tabla-dias">
        <thead><tr><th>Día</th><th>Cuotas</th><th>Otros ingresos</th><th>Gastos</th><th>Neto</th><th>Cobros</th><th>Cargó</th></tr></thead>
        <tbody>${dias.map(d => `<tr data-dia="${d.fecha}" tabindex="0" class="${diaCaja === d.fecha ? "elegido" : ""}">
          <td>${fechaCorta(d.fecha)}</td><td>${pesos(d.cuotas)}</td><td>${pesos(d.otros)}</td>
          <td>${d.gastos ? "−" + pesos(d.gastos) : pesos(0)}</td>
          <td class="${d.neto < 0 ? "negativo" : ""}"><strong>${d.neto < 0 ? "−" + pesos(-d.neto) : pesos(d.neto)}</strong></td>
          <td>${d.cobros}</td><td>${esc(d.quienes || "—")}</td></tr>`).join("")}</tbody>
      </table></div>` : ""}
    </section>
    <section class="seccion">
      <div class="seccion-cab"><h2>Movimientos${filtroCaja ? `: ${PORCIONES.find(p => p.k === filtroCaja).nombre}` : ""}${diaCaja ? ` del ${fechaCorta(diaCaja)}` : ""}</h2>
        ${filtroCaja || diaCaja ? `<button class="btn chico" id="ver-todos">Ver todos</button>` : ""}</div>
      ${lista.length ? `<ul class="lista">${lista.map(m => {
        const cargado = m.creado_el ? new Date(m.creado_el).toLocaleDateString("en-CA", { timeZone: "America/Argentina/Buenos_Aires" }) : m.fecha;
        return `
        <li class="fila${m.anulado_el ? " anulado" : ""}">
          <span class="hora">${fechaCorta(m.fecha)}</span>
          <span class="info"><span class="nombre">${esc(m.categoria)}${m.anulado_el ? ` <span class="etiqueta-anulado">ANULADO</span>` : ""}</span><br>
            <span class="sub">${esc(m.descripcion || "")}${m.comprobante === "factura_arca" ? " · Factura" : ""}${cargado !== m.fecha ? ` · cargado el ${fechaCorta(cargado)}` : ""}${m.hecho_por ? ` · ${esc(m.hecho_por)}` : ""}</span>
            ${m.anulado_el ? `<br><span class="sub motivo">Anulado${m.anulado_por ? ` por ${esc(m.anulado_por)}` : ""} el ${fechaCorta(fechaAR(m.anulado_el))}: ${esc(m.motivo_anulacion || "")}</span>` : ""}</span>
          <span class="monto ${m.tipo}">${signo[m.tipo]}${pesos(m.monto)}</span>
          ${m.anulado_el ? "" : `<button class="btn chico" data-anular="${m.id}" aria-label="Anular movimiento">Anular</button>`}
        </li>`; }).join("")}</ul>
      ${anulados ? `<p class="ayuda">${anulados} ${anulados === 1 ? "movimiento anulado" : "movimientos anulados"} este mes: se ven tachados y no suman.</p>` : ""}`
      : `<p class="vacio">No hay movimientos ${filtroCaja ? "de este tipo " : ""}este mes. Las cuotas cobradas se anotan solas; los gastos y otras ventas se cargan con «Anotar movimiento».</p>`}
    </section>`;

  const mover = n => { const d = new Date(Date.UTC(anio, mes - 1 + n, 1)); mesCaja = d.toISOString().slice(0, 7); filtroCaja = null; diaCaja = null; vistaCaja(); };
  $("#ant").onclick = () => mover(-1);
  $("#sig").onclick = () => mover(1);
  $("#anotar").onclick = formMovimiento;
  $("#excel").onclick = () => descargarExcel(todos, `${MESES[mes - 1]} ${anio}`).catch(err => aviso(err.message));
  // tocar una porción (o su fila en la leyenda) filtra la lista; tocarla otra vez la saca
  const elegir = k => { filtroCaja = filtroCaja === k ? null : k; vistaCaja(); };
  vista.querySelectorAll("[data-porcion]").forEach(el => {
    el.addEventListener("click", () => elegir(el.dataset.porcion));
    el.addEventListener("keydown", e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); elegir(el.dataset.porcion); } });
  });
  if (filtroCaja || diaCaja) $("#ver-todos").onclick = () => { filtroCaja = null; diaCaja = null; vistaCaja(); };
  // tocar un día (barra o fila) filtra la lista; tocarlo otra vez lo saca
  const elegirDia = f => { diaCaja = diaCaja === f ? null : f; vistaCaja(); };
  vista.querySelectorAll("[data-dia]").forEach(el => {
    el.addEventListener("click", () => elegirDia(el.dataset.dia));
    el.addEventListener("keydown", e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); elegirDia(el.dataset.dia); } });
  });
  vista.querySelectorAll("[data-anular]").forEach(b => b.onclick = () => formAnular(todos.find(m => m.id === Number(b.dataset.anular))));
}

// Excel del mes: hojas "Resumen", "Movimientos" y "Por día" (librería SheetJS)
async function descargarExcel(todos, titulo) {
  aviso("Armando el Excel…");
  const movs = vivos(todos);   // los totales, sin lo anulado
  const XLSX = await import("https://cdn.jsdelivr.net/npm/xlsx@0.18.5/+esm");
  const TIPO = { ingreso: "Ingreso", gasto: "Gasto", aporte: "Aporte", retiro: "Retiro" };
  const filas = [...todos].sort((a, b) => a.fecha.localeCompare(b.fecha) || a.id - b.id).map(m => ({
    "Fecha": m.fecha.split("-").reverse().join("/"),
    "Tipo": TIPO[m.tipo], "Categoría": m.categoria, "Detalle": m.descripcion || "",
    "Medio": m.medio || "", "Comprobante": m.comprobante === "factura_arca" ? "Factura ARCA" : "Interno",
    "Monto": (m.tipo === "gasto" || m.tipo === "retiro" ? -1 : 1) * Number(m.monto),
    "Cargado el": m.creado_el ? new Date(m.creado_el).toLocaleString("es-AR", { timeZone: "America/Argentina/Buenos_Aires" }) : "",
    "Cargó": m.hecho_por || "",
    "Anulado": m.anulado_el ? `Sí${m.anulado_por ? `, por ${m.anulado_por}` : ""}: ${m.motivo_anulacion || ""}` : "",
  }));
  const suma = f => movs.filter(f).reduce((a, m) => a + Number(m.monto), 0);
  const resumen = [
    ["Caja de " + titulo, ""], ["", ""],
    ...PORCIONES.map(p => [p.nombre, suma(p.es)]),
    ["", ""],
    ["Ingresos", suma(m => m.tipo === "ingreso")], ["Gastos", suma(m => m.tipo === "gasto")],
    ["Resultado (ingresos − gastos)", suma(m => m.tipo === "ingreso") - suma(m => m.tipo === "gasto")],
    ["Con factura ARCA", suma(m => m.tipo === "ingreso" && m.comprobante === "factura_arca")],
  ];
  const libro = XLSX.utils.book_new();
  const h1 = XLSX.utils.aoa_to_sheet(resumen); h1["!cols"] = [{ wch: 30 }, { wch: 14 }];
  const h2 = XLSX.utils.json_to_sheet(filas);
  h2["!cols"] = [{ wch: 11 }, { wch: 9 }, { wch: 16 }, { wch: 34 }, { wch: 13 }, { wch: 13 }, { wch: 12 }, { wch: 20 }, { wch: 12 }, { wch: 40 }];
  XLSX.utils.book_append_sheet(libro, h1, "Resumen");
  XLSX.utils.book_append_sheet(libro, h2, "Movimientos");
  const h3 = XLSX.utils.json_to_sheet(porDia(movs).reverse().map(d => ({
    "Día": d.fecha.split("-").reverse().join("/"), "Cuotas": d.cuotas, "Otros ingresos": d.otros, "Ingresos": d.ingresos,
    "Gastos": -d.gastos, "Neto": d.neto, "Cobros": d.cobros, "Cargó": d.quienes,
  })));
  h3["!cols"] = [{ wch: 11 }, { wch: 12 }, { wch: 14 }, { wch: 12 }, { wch: 12 }, { wch: 12 }, { wch: 8 }, { wch: 18 }];
  XLSX.utils.book_append_sheet(libro, h3, "Por día");
  XLSX.writeFile(libro, `caja-${CFG.gym.nombre.replace(/\W+/g, "-").toLowerCase()}-${titulo.replace(" ", "-").toLowerCase()}.xlsx`);
}

// Anular un movimiento: no se borra, queda tachado con motivo y firma.
// Si es una cuota, también se anula el cobro y el socio pierde esos días.
function formAnular(m) {
  if (!m) return;
  const cuota = !!m.pago_id;
  abrir(`
    <div class="dlg-cab"><h2>Anular movimiento</h2>
      <button class="btn chico cerrar" data-cerrar type="button">Cancelar</button></div>
    <form id="f">
      <p><strong>${esc(m.categoria)}</strong> del ${fechaCorta(m.fecha)} · ${pesos(m.monto)}<br>
        <span class="sub">${esc(m.descripcion || "")}${m.hecho_por ? ` · cargó ${esc(m.hecho_por)}` : ""}</span></p>
      ${cuota ? `<p class="nota naranja">Es una cuota: al anularla también se anula el cobro y al socio se le descuentan esos días del vencimiento.</p>` : ""}
      <div class="campo"><label for="motivo">Motivo</label>
        <input id="motivo" required placeholder="${cuota ? "Ej.: cobro repetido, la PC se trabó" : "Ej.: cargado dos veces, monto equivocado"}">
        <span class="ayuda">No se borra: queda tachado en la caja con el motivo y quién lo anuló. Si estaba mal el monto, anulalo y cargalo de nuevo bien.</span></div>
      <button class="btn peligro">Anular</button>
    </form>`);
  $("#motivo").focus();
  $("#f").onsubmit = e => {
    e.preventDefault();
    enviando(e.target, async () => {
      try {
        await datos.anularMovimiento(m.id, $("#motivo").value.trim(), firma().hecho_por || yo()?.nombre);
        cerrar(); aviso(cuota ? "Cuota anulada: se le devolvió el vencimiento" : "Movimiento anulado"); vistaCaja();
      } catch (err) { aviso(err.message); }
    });
  };
}

function formMovimiento() {
  const cats = { ingreso: ["Venta", "Clase suelta", "Otro ingreso", AJUSTE.sobra], gasto: ["Alquiler", "Luz", "Agua", "Internet", "Limpieza", "Mantenimiento", "Equipamiento", "Sueldos", "Impuestos", "Otro gasto", AJUSTE.falta],
    aporte: ["Aporte de los dueños"], retiro: ["Retiro de los dueños"] };
  abrir(`
    <div class="dlg-cab"><h2>Anotar movimiento</h2>
      <button class="btn chico cerrar" data-cerrar type="button">Cancelar</button></div>
    <form id="f">
      <div class="filtros" role="group" aria-label="Tipo">
        ${Object.keys(cats).map((t, i) => `<button type="button" data-t="${t}" aria-pressed="${i === 1}">${{ ingreso: "Ingreso", gasto: "Gasto", aporte: "Aporte", retiro: "Retiro" }[t]}</button>`).join("")}
      </div>
      <div class="dos">
        <div class="campo"><label for="cat">Categoría</label><select id="cat"></select></div>
        <div class="campo"><label for="monto">Monto</label><input id="monto" type="number" min="1" step="1" required></div>
      </div>
      <div class="dos">
        <div class="campo"><label for="fecha">Fecha</label><input id="fecha" type="date" value="${hoy()}" max="${hoy()}" ${CFG.tec.carga_inicial ? "" : `min="${minFechaCarga()}"`}></div>
        <div class="campo"><label for="medio">Medio</label>
          <select id="medio"><option value="efectivo">Efectivo</option><option value="transferencia">Transferencia</option><option value="mercadopago">Mercado Pago</option><option value="tarjeta">Tarjeta</option></select></div>
      </div>
      <div class="campo"><label for="desc">Detalle</label><input id="desc" placeholder="Factura de luz de octubre"></div>
      <div class="campo"><label for="comp">Comprobante</label>
        <select id="comp"><option value="interno">Interno</option><option value="factura_arca">Factura ARCA</option></select></div>
      <button class="btn primario">Guardar movimiento</button>
    </form>`);
  let tipo = "gasto";
  const llenar = () => { $("#cat").innerHTML = cats[tipo].map(c => `<option>${c}</option>`).join(""); $("#cat").onchange?.(); };
  dlgCuerpo.querySelectorAll("[data-t]").forEach(b => b.onclick = () => {
    tipo = b.dataset.t; dlgCuerpo.querySelectorAll("[data-t]").forEach(x => x.setAttribute("aria-pressed", x === b)); llenar();
  });
  llenar();
  // ajuste (sobrante/faltante): el detalle es obligatorio, para saber de dónde salió
  $("#cat").onchange = () => {
    const aj = esAjuste($("#cat").value);
    $("#desc").required = aj;
    $("#desc").placeholder = aj ? "Obligatorio: por qué no cerró (ej.: contamos la plata y faltaban $2.000)" : "Factura de luz de octubre";
  };
  $("#f").onsubmit = e => {
    e.preventDefault();
    enviando(e.target, async () => {
      try {
        await datos.agregarMovimiento({ tipo, categoria: $("#cat").value, monto: Number($("#monto").value), fecha: $("#fecha").value,
          medio: $("#medio").value, descripcion: $("#desc").value.trim(), comprobante: $("#comp").value, ...firma() });
        cerrar(); aviso("Movimiento guardado"); vistaCaja();
      } catch (err) { aviso(err.message); }
    });
  };
}

// =====================================================================
// AJUSTES
// =====================================================================
async function vistaAjustes() {
  const mio = TURNO;
  const planes = await datos.planes();
  if (!vigente(mio)) return;
  const g = CFG.gym, t = CFG.tec;
  const esTecnico = SESION.rol === "tecnico";

  vista.innerHTML = `
    <section class="seccion">
      <h1>Ajustes</h1>
      <form id="fg">
        <h2>El gimnasio</h2>
        <div class="dos">
          <div class="campo"><label for="gn">Nombre</label><input id="gn" required value="${esc(g.nombre)}"></div>
          <div class="campo"><label for="gc">Color</label><input id="gc" type="color" value="${esc(g.color_principal)}"></div>
        </div>
        <div class="campo"><label for="gm1">Mensaje para cuotas por vencer</label><textarea id="gm1">${esc(g.msg_vencimiento)}</textarea>
          <span class="ayuda">{nombre} y {vence} se reemplazan por los datos de cada socio.</span></div>
        <div class="campo"><label for="gm2">Mensaje para cuotas vencidas</label><textarea id="gm2">${esc(g.msg_vencido)}</textarea></div>
        <div class="dos">
          <div class="campo"><label for="gd">Avisar vencimientos con (días)</label><input id="gd" type="number" min="0" max="15" value="${g.dias_aviso_previo}"></div>
          <div class="campo"><label for="gp">Tiempo promedio de entrenamiento (min)</label><input id="gp" type="number" min="15" max="300" step="5" value="${g.minutos_permanencia ?? 90}">
            <span class="ayuda">Se usa para estimar cuánta gente hay adentro.</span></div>
        </div>
        <button class="btn primario">Guardar datos del gimnasio</button>
      </form>
    </section>

    <section class="seccion">
      <div class="seccion-cab"><h2>Planes</h2><button class="btn chico" id="nuevo-plan">Nuevo plan</button></div>
      <ul class="lista">${planes.map(p => `
        <li><button class="fila" data-plan="${p.id}">
          <span class="info"><span class="nombre">${esc(p.nombre)}</span>${p.activo ? "" : " (no se ofrece)"}<br>
            <span class="sub">${p.duracion_dias} días${p.clases_por_periodo ? ` · ${p.clases_por_periodo} clases` : " · libre"} · ${p.link_pago ? "con link de pago" : "sin link de pago"}</span></span>
          <span class="monto">${pesos(p.precio)}</span>
        </button></li>`).join("")}</ul>
    </section>

    <section class="seccion">
      <h2>Instalación</h2>
      <p class="ayuda">${esTecnico ? "Estos datos dependen del equipo instalado en la puerta." : "Los configura el técnico según el equipo instalado. Si necesitás cambiar algo, consultale."}</p>
      <form id="ft">
        <label><input type="checkbox" id="tr" ${t.rele_habilitado ? "checked" : ""} ${esTecnico ? "" : "disabled"} style="width:auto;min-height:0"> La puerta se abre sola (relé instalado)</label>
        <label><input type="checkbox" id="tf" ${t.facturacion_arca ? "checked" : ""} ${esTecnico ? "" : "disabled"} style="width:auto;min-height:0"> Facturación electrónica conectada a ARCA</label>
        <div class="dos">
          <div class="campo"><label for="tg">Días de gracia al vencer</label><input id="tg" type="number" min="0" max="10" value="${t.dias_gracia}" ${esTecnico ? "" : "disabled"}></div>
          <div class="campo"><label for="tm">Tiempo de apertura (ms)</label><input id="tm" type="number" min="500" step="500" value="${t.rele_tiempo_ms}" ${esTecnico ? "" : "disabled"}></div>
        </div>
        ${esTecnico ? `<button class="btn">Guardar instalación</button>` : ""}
      </form>
    </section>

    ${esTecnico ? `
    <section class="seccion">
      <h2>Carga inicial</h2>
      ${t.carga_inicial ? `<p class="nota info">Está ACTIVA: al cargar un socio se puede poner su fecha de alta y hasta cuándo tiene pagado, sin pasar por caja. Los números de socio se asignan al cerrarla.</p>
        <p class="ayuda">Cuando la dueña termine de cargar a todos los socios que ya venían, cerrala: se numeran por antigüedad (el más viejo = N.º 0001) y desde ahí cada socio nuevo toma el siguiente número.</p>
        <div class="acciones"><button class="btn primario" id="cerrar-carga">Cerrar carga inicial y numerar socios</button></div>`
      : `<p class="ayuda">Cerrada. Los cobros y movimientos se pueden cargar hasta ${t.dias_carga_atrasada ?? 7} días atrás.</p>`}
    </section>

    <section class="seccion">
      <h2>Usuarios</h2>
      <p class="ayuda">Modo simple: botones grandes (nuevo socio, cobrar, quién entró). Modo completo: todo, con caja y ajustes.</p>
      <ul class="lista" id="usuarios"><li class="fila"><span class="sub">Cargando…</span></li></ul>
    </section>

    <section class="seccion">
      <div class="seccion-cab"><h2>Perfiles de la PC</h2><button class="btn chico" id="nuevo-perfil">Nuevo perfil</button></div>
      <p class="ayuda">Varias personas con un mismo mail (por ejemplo Claudio y Lorena con la cuenta del gimnasio). Al abrir la app aparece «¿Quién anda ahí?» y cada uno entra con su modo y su apariencia. Cobros y movimientos quedan firmados con el nombre.</p>
      <ul class="lista" id="perfiles-pc"><li class="fila"><span class="sub">Cargando…</span></li></ul>
    </section>

    <section class="seccion">
      <h2>Planilla de Google</h2>
      <p class="ayuda">La planilla del Gmail del gimnasio trae la caja todas las noches con una clave de solo lectura. Los pasos están en el repo, en <strong>planilla-google/LEEME.md</strong>.</p>
      <div class="acciones"><button class="btn" id="clave-planilla">${t.clave_planilla_hash ? "Generar clave nueva" : "Generar clave"}</button></div>
      <div id="clave-mostrar"></div>
      <form id="fpl">
        <div class="campo"><label for="lpl">Link de la planilla</label><input id="lpl" type="url" value="${esc(g.link_planilla)}" placeholder="https://docs.google.com/spreadsheets/...">
          <span class="ayuda">Con el link cargado aparece el botón «Planilla de Google» en la Caja.</span></div>
        <button class="btn">Guardar link</button>
      </form>
    </section>` : ""}

    ${hayMusica() ? `
    <section class="seccion">
      <h2>Programa de Windows</h2>
      <label><input type="checkbox" id="inicio-win" ${PROGRAMA?.inicioWindows ? "checked" : ""} style="width:auto;min-height:0"> Abrir Mutar Gym al prender la PC</label>
      <div class="acciones"><button class="btn" id="pantalla-completa">Pantalla completa (F11)</button></div>
      ${PROGRAMA?.version ? `<p class="ayuda">Versión ${esc(PROGRAMA.version)}</p>` : ""}
    </section>` : ""}

    <section class="seccion">
      <h2>Apariencia</h2>
      <p class="ayuda">${OPERADOR ? `Se guarda para ${esc(OPERADOR.nombre)}.` : "Se guarda para este usuario."} También se cambia tocando el logo.</p>
      <div class="apariencia">
        <button class="btn" data-apariencia="oscuro" aria-pressed="false">Oscura</button>
        <button class="btn" data-apariencia="claro" aria-pressed="false">Clara</button>
      </div>
    </section>

    <section class="seccion">
      <h2>Respaldo</h2>
      <p class="ayuda">Descarga una copia de todos los datos. Guardala en el Drive o en un pendrive.</p>
      <p class="ayuda">${CREDITO}.</p>
      <div class="acciones">
        <button class="btn" id="exportar">Descargar copia</button>
        ${MODO === "demo" ? `<button class="btn peligro" id="reiniciar">Volver a los datos de prueba</button>`
          : `<button class="btn" id="salir">Cerrar sesión</button>`}
      </div>
    </section>`;

  $("#fg").onsubmit = e => {
    e.preventDefault();
    enviando(e.target, async () => {
      try {
        await datos.guardarConfigGym({ nombre: $("#gn").value.trim(), color_principal: $("#gc").value,
          msg_vencimiento: $("#gm1").value, msg_vencido: $("#gm2").value, dias_aviso_previo: Number($("#gd").value),
          minutos_permanencia: Number($("#gp").value) });
        CFG = await datos.config(); aplicarMarca(); aviso("Datos del gimnasio guardados");
      } catch (err) { aviso(err.message); }
    });
  };
  $("#ft").onsubmit = e => {
    e.preventDefault();
    enviando(e.target, async () => {
      try {
        await datos.guardarConfigTec({ rele_habilitado: $("#tr").checked, facturacion_arca: $("#tf").checked,
          dias_gracia: Number($("#tg").value), rele_tiempo_ms: Number($("#tm").value) });
        CFG = await datos.config(); aviso("Instalación guardada");
      } catch (err) { aviso(err.message); }
    });
  };
  $("#nuevo-plan").onclick = () => formPlan();
  aplicarApariencia(document.documentElement.dataset.tema);   // marca el botón de la apariencia actual
  vista.querySelectorAll("[data-apariencia]").forEach(b => b.onclick = () => cambiarApariencia(b.dataset.apariencia));
  if (esTecnico) ajustesTecnico(t);
  if (hayMusica()) {
    $("#inicio-win").onchange = e => alPrograma({ tipo: "inicio_windows", activo: e.target.checked });
    $("#pantalla-completa").onclick = () => alPrograma({ tipo: "pantalla_completa" });
  }
  vista.querySelectorAll("[data-plan]").forEach(b => b.onclick = () => formPlan(planes.find(p => p.id === Number(b.dataset.plan))));
  $("#exportar").onclick = async () => {
    const blob = new Blob([JSON.stringify(await datos.exportar(), null, 2)], { type: "application/json" });
    const a = document.createElement("a"); a.href = URL.createObjectURL(blob);
    a.download = `respaldo-${CFG.gym.nombre.replace(/\W+/g, "-").toLowerCase()}-${hoy()}.json`; a.click();
    aviso("Copia descargada");
  };
  if (MODO === "demo") $("#reiniciar").onclick = async () => {
    if (!confirm("Se borra todo lo cargado y vuelven los datos de ejemplo. ¿Seguir?")) return;
    await datos.reiniciar(); CFG = await datos.config(); aplicarMarca(); aviso("Datos de prueba restaurados"); render();
  };
  else $("#salir").onclick = async () => { await datos.logout(); location.reload(); };
}

// Ajustes → Perfiles de la PC (solo el técnico)
async function perfilesPC() {
  const ul = $("#perfiles-pc"); if (!ul) return;
  let ops, cuentas;
  try { [ops, cuentas] = await Promise.all([datos.todosOperadores(), datos.perfiles()]); }
  catch (err) {
    ul.innerHTML = `<li class="fila"><span class="sub">${/operadores/.test(err.message) ? "Falta correr el script 10 en Supabase." : esc(err.message)}</span></li>`;
    $("#nuevo-perfil").hidden = true; return;
  }
  cuentas = cuentas.filter(c => c.rol !== "tecnico");
  ul.innerHTML = ops.length ? ops.map(o => `<li class="fila">
      <span class="info"><span class="nombre">${esc(o.nombre)}</span><br><span class="sub">Cuenta: ${esc(o.cuenta)} · apariencia ${o.apariencia === "claro" ? "clara" : "oscura"}</span></span>
      <select data-op-modo="${esc(o.id)}" aria-label="Modo de ${esc(o.nombre)}" style="width:auto">
        <option value="completo" ${o.modo !== "simple" ? "selected" : ""}>Completo</option>
        <option value="simple" ${o.modo === "simple" ? "selected" : ""}>Simple</option></select>
      <button class="btn chico" data-op-editar="${esc(o.id)}">Editar</button></li>`).join("")
    : `<li class="fila"><span class="sub">Todavía no hay perfiles: la cuenta entra directo, sin preguntar quién es.</span></li>`;
  ul.querySelectorAll("[data-op-modo]").forEach(sel => sel.onchange = async () => {
    try { await datos.ajustarOperador(sel.dataset.opModo, { modo: sel.value }); aviso("Modo guardado"); }
    catch (err) { aviso(err.message); }
  });
  ul.querySelectorAll("[data-op-editar]").forEach(b => b.onclick = () => formPerfil(ops.find(o => o.id === b.dataset.opEditar), cuentas));
  $("#nuevo-perfil").onclick = () => formPerfil({ modo: "completo", orden: ops.length + 1 }, cuentas);
}
function formPerfil(o, cuentas) {
  if (!cuentas.length) return aviso("Primero tiene que existir la cuenta del gimnasio (usuario dueño)");
  abrir(`
    <div class="dlg-cab"><h2>${o.id ? "Editar perfil" : "Nuevo perfil"}</h2><button class="btn chico cerrar" data-cerrar type="button">Cancelar</button></div>
    <form id="fpf">
      <div class="campo"><label for="pf-nombre">Nombre</label><input id="pf-nombre" required maxlength="30" value="${esc(o.nombre || "")}" placeholder="Lorena"></div>
      <div class="campo"><label for="pf-cuenta">Cuenta (mail con el que entra)</label>
        <select id="pf-cuenta">${cuentas.map(c => `<option value="${esc(c.id)}" ${c.id === o.cuenta_id ? "selected" : ""}>${esc(c.nombre)} (${esc(c.rol)})</option>`).join("")}</select></div>
      <div class="dos">
        <div class="campo"><label for="pf-modo">Modo</label>
          <select id="pf-modo"><option value="completo" ${o.modo !== "simple" ? "selected" : ""}>Completo</option><option value="simple" ${o.modo === "simple" ? "selected" : ""}>Simple</option></select></div>
        <div class="campo"><label for="pf-orden">Orden en la pantalla</label><input id="pf-orden" type="number" min="0" max="99" value="${o.orden ?? 0}"></div>
      </div>
      <div class="acciones"><button class="btn primario">Guardar</button>
        ${o.id ? `<button class="btn peligro" type="button" id="pf-borrar">Borrar perfil</button>` : ""}</div>
    </form>`);
  $("#fpf").onsubmit = e => {
    e.preventDefault();
    enviando(e.target, async () => {
      try {
        await datos.guardarOperador({ id: o.id, nombre: $("#pf-nombre").value.trim(), cuenta_id: $("#pf-cuenta").value,
          modo: $("#pf-modo").value, orden: Number($("#pf-orden").value) || 0 });
        cerrar(); aviso("Perfil guardado"); perfilesPC();
      } catch (err) { aviso(err.message); }
    });
  };
  if (o.id) $("#pf-borrar").onclick = async () => {
    if (!confirm(`¿Borrar el perfil de ${o.nombre}? Lo que ya cargó queda firmado con su nombre.`)) return;
    try { await datos.borrarOperador(o.id); cerrar(); aviso("Perfil borrado"); perfilesPC(); }
    catch (err) { aviso(err.message); }
  };
}

// Partes de Ajustes que solo ve el técnico
async function ajustesTecnico(t) {
  if (t.carga_inicial) $("#cerrar-carga").onclick = async () => {
    if (!confirm("Se numeran todos los socios por antigüedad y se cierra la carga inicial. Los números quedan para siempre. ¿Seguir?")) return;
    try { const n = await datos.cerrarCargaInicial(); CFG = await datos.config(); aviso(`Listo: ${n} socios numerados`); vistaAjustes(); }
    catch (err) { aviso(err.message); }
  };
  // usuarios y su modo
  try {
    const usuarios = await datos.perfiles();
    const ul = $("#usuarios"); if (!ul) return;
    ul.innerHTML = usuarios.map(u => `<li class="fila"><span class="info"><span class="nombre">${esc(u.nombre)}</span><br><span class="sub">${esc(u.rol)}</span></span>
      <select data-usuario="${esc(u.id)}" aria-label="Modo de ${esc(u.nombre)}" style="width:auto">
        <option value="completo" ${u.modo !== "simple" ? "selected" : ""}>Completo</option>
        <option value="simple" ${u.modo === "simple" ? "selected" : ""}>Simple</option></select></li>`).join("");
    ul.querySelectorAll("[data-usuario]").forEach(sel => sel.onchange = async () => {
      try { await datos.guardarModo(sel.dataset.usuario, sel.value); aviso("Modo guardado: se aplica al volver a entrar");
        if (sel.dataset.usuario === SESION.id) { SESION.modo = sel.value; render(); } }
      catch (err) { aviso(err.message); }
    });
  } catch (err) { $("#usuarios").innerHTML = `<li class="fila"><span class="sub">${esc(err.message)}</span></li>`; }
  // perfiles de la PC ("¿Quién anda ahí?")
  perfilesPC();
  // clave de la planilla: se muestra UNA vez (la base guarda solo su huella)
  $("#clave-planilla").onclick = async () => {
    if (t.clave_planilla_hash && !confirm("La clave anterior deja de funcionar y hay que pegar la nueva en la planilla. ¿Seguir?")) return;
    const bytes = crypto.getRandomValues(new Uint8Array(18));
    const clave = btoa(String.fromCharCode(...bytes)).replace(/[+/=]/g, "").slice(0, 24);
    try {
      await datos.setClavePlanilla(clave);
      $("#clave-mostrar").innerHTML = `<p class="nota info">Clave nueva: <strong style="user-select:all;font-family:monospace">${clave}</strong><br>
        Copiala ahora en la planilla (Configuración del proyecto → Propiedades del script → CLAVE). No se vuelve a mostrar.</p>`;
      CFG = await datos.config();
    } catch (err) { aviso(err.message); }
  };
  $("#fpl").onsubmit = e => {
    e.preventDefault();
    enviando(e.target, async () => {
      try { await datos.guardarConfigGym({ link_planilla: $("#lpl").value.trim() || null }); CFG = await datos.config(); aviso("Link guardado"); }
      catch (err) { aviso(err.message); }
    });
  };
}

function formPlan(p = { activo: true, duracion_dias: 30 }) {
  abrir(`
    <div class="dlg-cab"><h2>${p.id ? "Editar plan" : "Nuevo plan"}</h2>
      <button class="btn chico cerrar" data-cerrar type="button">Cancelar</button></div>
    <form id="f">
      <div class="campo"><label for="pn">Nombre</label><input id="pn" required value="${esc(p.nombre)}" placeholder="3 veces por semana"></div>
      <div class="dos">
        <div class="campo"><label for="pp">Precio</label><input id="pp" type="number" min="0" required value="${esc(p.precio)}"></div>
        <div class="campo"><label for="pd">Dura (días)</label><input id="pd" type="number" min="1" required value="${esc(p.duracion_dias)}"></div>
      </div>
      <div class="campo"><label for="ps">Clases incluidas en el período</label><input id="ps" type="number" min="1" max="99" value="${esc(p.clases_por_periodo)}" placeholder="Vacío = libre">
        <span class="ayuda">Ej: 3 veces por semana en 30 días = 12 clases. Si se pasa, entra igual pero se avisa en naranja.</span></div>
      <div class="campo"><label for="pl">Link de pago</label><input id="pl" type="url" value="${esc(p.link_pago)}" placeholder="https://mpago.la/...">
        <span class="ayuda">Opcional. Link de Mercado Pago por el monto de este plan: si está cargado, la puerta muestra un QR cuando la cuota está vencida. Vacío = la puerta dice «pasá por caja».</span></div>
      ${p.id ? `<label><input type="checkbox" id="pa" ${p.activo ? "checked" : ""} style="width:auto;min-height:0"> Se ofrece a socios nuevos</label>` : ""}
      <button class="btn primario">Guardar plan</button>
    </form>`);
  $("#f").onsubmit = e => {
    e.preventDefault();
    enviando(e.target, async () => {
      try {
        const precio = Number($("#pp").value), link = $("#pl").value.trim() || null;
        await datos.guardarPlan({ id: p.id, nombre: $("#pn").value.trim(), precio, duracion_dias: Number($("#pd").value),
          clases_por_periodo: $("#ps").value ? Number($("#ps").value) : null, activo: p.id ? $("#pa").checked : true, link_pago: link });
        cerrar(); vistaAjustes();
        // si cambió el precio y el link sigue siendo el mismo, el link cobra el monto viejo
        if (p.id && p.precio != null && Number(p.precio) !== precio && link && link === (p.link_pago || null))
          alert("Cambiaste el precio del plan. Acordate de crear un link de pago nuevo en Mercado Pago con el monto nuevo y pegarlo en el plan: el link actual cobra el precio anterior.");
        else aviso("Plan guardado");
      } catch (err) { aviso(err.message); }
    });
  };
}

// =====================================================================
// MODO ENTRADA (recepción): el socio escribe su PIN y Enter
// =====================================================================
let sonido = null;
function pitido(ok) {
  try {
    sonido ||= new (window.AudioContext || window.webkitAudioContext)();
    const tonos = ok ? [[1320, 0, .12]] : [[330, 0, .18], [330, .25, .18]];
    tonos.forEach(([f, t, d]) => {
      const o = sonido.createOscillator(), g = sonido.createGain();
      o.frequency.value = f; o.connect(g); g.connect(sonido.destination);
      g.gain.setValueAtTime(.25, sonido.currentTime + t);
      o.start(sonido.currentTime + t); o.stop(sonido.currentTime + t + d);
    });
  } catch {}
}

// Código QR como SVG (librería qrcode-generator, licencia MIT)
function qrSvg(texto) {
  const q = qrcode(0, "M"); q.addData(texto); q.make();
  return q.createSvgTag({ cellSize: 8, margin: 2, scalable: true });
}

function vistaEntrada() {
  vista.innerHTML = `
    <section class="kiosco">
      <a class="btn chico kiosco-salir" href="#hoy">Salir</a>
      <img class="kiosco-logo" src="${esc(CFG.gym.logo_url || "logo-512.png")}" alt="">
      <div id="k-estado" class="kiosco-estado">
        <h1>Bienvenido a ${esc(CFG.gym.nombre)}</h1>
        <p>Ingresá tu PIN y apretá Enter</p>
      </div>
      <form id="k-form" autocomplete="off">
        <input id="k-pin" type="password" inputmode="numeric" pattern="[0-9]*" maxlength="6" aria-label="PIN" autofocus>
        <button class="btn primario">Entrar</button>
      </form>
    </section>`;
  const inp = $("#k-pin"), est = $("#k-estado");
  const enfocar = () => inp.focus();
  enfocar();
  vista.onclick = e => { if (!e.target.closest("a")) enfocar(); };
  let t = null;
  const reposo = () => {
    est.className = "kiosco-estado";
    est.innerHTML = `<h1>Bienvenido a ${esc(CFG.gym.nombre)}</h1><p>Ingresá tu PIN y apretá Enter</p>`;
  };
  $("#k-form").onsubmit = async e => {
    e.preventDefault();
    const pin = inp.value.trim(); inp.value = "";
    if (!/^\d{4,6}$/.test(pin)) { est.className = "kiosco-estado no"; est.innerHTML = "<h1>PIN inválido</h1><p>Son 4 a 6 números</p>"; pitido(false); }
    else {
      try {
        const r = await datos.validarRecepcion(await sha256hex(pin));
        // "pasado_clases" entra igual: pantalla naranja y un aviso chico
        const ok = r.resultado === "ok" || r.resultado === "pasado_clases";
        const n = r.numero ? ` · Socio N.º ${numeroSocio(r.numero)}` : "";
        const msj = {
          ok: [`¡Bienvenido, ${r.nombre}!`, `Cuota al día hasta el ${fechaCorta(r.vence)}${n}`],
          pasado_clases: [`¡Bienvenido, ${r.nombre}!`, `Cuota al día hasta el ${fechaCorta(r.vence)}${n}`, "Pasaste tus clases del período: consultá en recepción"],
          vencido: [`${r.nombre}: cuota vencida`, `Venció el ${fechaCorta(r.vence)}`, r.link_pago ? "" : "Pasá por caja para pagar"],
          limite_semanal: [`${r.nombre}: ya usaste tus días`, "de esta semana"],
          inactivo: [`${r.nombre}: socio inactivo`, "Consultá en recepción"],
          desconocido: ["PIN no registrado", "Revisá el número o consultá en recepción"],
        }[r.resultado] || ["Error", ""];
        const color = r.resultado === "ok" ? "si" : r.resultado === "pasado_clases" ? "naranja" : "no";
        est.className = "kiosco-estado " + color + (r.link_pago ? " con-qr" : "");
        est.innerHTML = `<div><h1>${esc(msj[0])}</h1><p>${esc(msj[1])}</p>${msj[2] ? `<p class="chico">${esc(msj[2])}</p>` : ""}
          ${r.link_pago ? `<p class="qr-ayuda">Escaneá el código con el celular para pagar${r.plan ? ` tu ${esc(r.plan)}` : ""}</p>` : ""}</div>
          ${r.link_pago ? `<div class="qr">${qrSvg(r.link_pago)}</div>` : ""}`;
        pitido(ok);
      } catch (err) { est.className = "kiosco-estado no"; est.innerHTML = `<h1>Sin conexión</h1><p>${esc(err.message)}</p>`; pitido(false); }
    }
    // con QR se deja más tiempo en pantalla para que lo puedan escanear
    clearTimeout(t); t = setTimeout(reposo, est.classList.contains("con-qr") ? 20000 : 3500); enfocar();
  };
}

// =====================================================================
// AVISOS EN VIVO EN LA PC
// Cuando alguien ficha (en la puerta o en el modo entrada), la base avisa
// al instante. Si tiene la cuota vencida o se pasó de clases, aparece un
// cartel en la PC. En la puerta solo se ve el color: el aviso fuerte es acá.
// =====================================================================
const enEspera = [];   // avisos que llegan mientras la PC está en modo entrada
function iniciarAvisos() {
  if (!["dueno", "tecnico"].includes(SESION.rol)) return;
  Promise.resolve(datos.escucharEntradas(async a => {
    // cualquier entrada nueva: la pestaña Hoy se actualiza sola
    datos.olvidar("accesosHoy", "socios");
    window.dispatchEvent(new CustomEvent("datos-nuevos"));
    if (!a.socio_id || !["vencido", "pasado_clases"].includes(a.resultado)) return;
    const s = (await datos.socios()).find(x => x.id === a.socio_id);
    if (!s) return;
    if ((location.hash.slice(1) || "hoy") === "entrada") enEspera.push([a, s]);   // no mostrar en la pantalla del socio
    else mostrarAlerta(a, s);
  })).catch(() => {});
}
function mostrarAlerta(a, s) {
  const caja = $("#alertas");
  const vencido = a.resultado === "vencido";
  const num = numeroSocio(s.numero_socio);
  const el = document.createElement("div");
  el.className = "alerta " + (vencido ? "roja" : "naranja");
  el.innerHTML = `
    <div class="alerta-txt"><strong>${esc(s.nombre)} ${esc(s.apellido)}</strong>${num ? ` <small>N.º ${num}</small>` : ""}<br>
      <span>${vencido ? `Cuota vencida${s.vence_el ? " desde el " + fechaCorta(s.vence_el) : ""}`
        : `Se pasó de clases: ${s.clases_usadas ?? "?"} de ${s.clases_por_periodo}`}</span></div>
    <div class="acciones">
      ${vencido ? `<button class="btn chico primario" data-a="cobrar">Cobrar</button>` : ""}
      <button class="btn chico" data-a="ficha">Ver ficha</button>
      <button class="btn chico" data-a="cerrar" aria-label="Cerrar aviso">×</button>
    </div>`;
  el.onclick = e => {
    const b = e.target.closest("[data-a]"); if (!b) return;
    if (b.dataset.a === "cobrar") formPago(s);
    if (b.dataset.a === "ficha") fichaSocio(s);
    el.remove();
  };
  caja.prepend(el);
  while (caja.children.length > 5) caja.lastElementChild.remove();
  pitidoSuave();
}
function pitidoSuave() {
  try {
    sonido ||= new (window.AudioContext || window.webkitAudioContext)();
    [[660, 0], [880, .16]].forEach(([f, t]) => {
      const o = sonido.createOscillator(), g = sonido.createGain();
      o.frequency.value = f; o.connect(g); g.connect(sonido.destination);
      g.gain.setValueAtTime(.12, sonido.currentTime + t);
      o.start(sonido.currentTime + t); o.stop(sonido.currentTime + t + .14);
    });
  } catch {}
}

// =====================================================================
// LOGIN (solo en modo nube)
// =====================================================================
function vistaLogin() {
  document.querySelector(".tabs").hidden = true;
  vista.innerHTML = `
    <section class="seccion">
      <h1>Entrar</h1>
      <form id="fl">
        <div class="campo"><label for="le">Mail</label><input id="le" type="email" autocomplete="username" required></div>
        <div class="campo"><label for="lp">Contraseña</label><input id="lp" type="password" autocomplete="current-password" required></div>
        <button class="btn primario">Entrar</button>
      </form>
    </section>`;
  $("#fl").onsubmit = e => {
    e.preventDefault();
    enviando(e.target, async () => {
      try { await datos.login($("#le").value, $("#lp").value); location.reload(); }
      catch { aviso("Mail o contraseña incorrectos"); }
    });
  };
}

// =====================================================================
// MODO SIMPLE: botones grandes para el que no usa mucho la PC
// (sin caja, sin ajustes; se elige por usuario en Ajustes → Usuarios)
// =====================================================================
async function vistaSimple() {
  const mio = TURNO;
  const [accesos, socios, caja] = await Promise.all([datos.accesosHoy(), datos.socios(), datos.caja(hoy().slice(0, 7))]);
  if (!vigente(mio)) return;
  const deHoy = cajaDeHoy(caja);
  const cuenta = { vencido: 0, por_vencer: 0, al_dia: 0 };
  socios.forEach(s => { const e = estadoSocio(s, CFG.gym.dias_aviso_previo); if (e in cuenta) cuenta[e]++; });
  const activos = socios.filter(s => s.activo).length;
  const desde = Date.now() - (CFG.gym.minutos_permanencia || 90) * 60000;
  const adentro = new Set(accesos.filter(a => ENTRO(a) && new Date(a.fecha_hora).getTime() >= desde).map(a => a.socio_id)).size;
  const fecha = new Date().toLocaleDateString("es-AR", { weekday: "long", day: "numeric", month: "long", timeZone: "America/Argentina/Buenos_Aires" });
  vista.innerHTML = `
    <section class="seccion simple">
      <h1>Hola, ${esc(yo().nombre)}</h1>
      <p class="adentro">${esc(fecha.charAt(0).toUpperCase() + fecha.slice(1))} · <strong>${adentro}</strong> ${adentro === 1 ? "persona entrenando" : "personas entrenando"}</p>
      <div class="hoy-simple">
        <div class="hoy-plata"><span>Hoy entró</span><strong>${pesos(deHoy.ingresos)}</strong>
          <small>${deHoy.cobros} ${deHoy.cobros === 1 ? "cobro" : "cobros"}</small></div>
        <div class="pesas">
          ${["vencido", "por_vencer", "al_dia"].map(e => `
            <button class="pesa" data-estado="${e}">
              <span class="disco ${e}">${cuenta[e]}</span>
              <span class="rotulo">${ETIQUETA[e]}</span>
            </button>`).join("")}
        </div>
      </div>
      <div class="botonera">
        <button class="boton-grande" id="s-nuevo"><span class="ico">＋</span>Nuevo socio</button>
        <button class="boton-grande" id="s-cobrar"><span class="ico">$</span>Cobrar cuota</button>
        <button class="boton-grande" id="s-socios"><span class="ico">☺</span>Socios<small>${activos} activos</small></button>
        <button class="boton-grande" id="s-entraron"><span class="ico">☰</span>Quién entró hoy<small>${accesos.filter(ENTRO).length} entradas</small></button>
        ${hayMusica() ? `<a class="boton-grande" href="#musica"><span class="ico">♪</span>Música</a>` : ""}
        <a class="boton-grande" href="#entrada"><span class="ico">⏎</span>Modo entrada</a>
      </div>
      ${MODO === "demo" ? "" : `<button class="btn chico" id="s-salir" style="justify-self:start">Cerrar sesión</button>`}
    </section>`;
  $("#s-nuevo").onclick = () => formSocio();
  $("#s-cobrar").onclick = buscarParaCobrar;
  $("#s-socios").onclick = () => listaSociosSimple(socios, "todos");
  vista.querySelectorAll("[data-estado]").forEach(b => b.onclick = () => listaSociosSimple(socios, b.dataset.estado));
  $("#s-entraron").onclick = () => abrir(`
    <div class="dlg-cab"><h2>Entradas de hoy</h2><button class="btn chico cerrar" data-cerrar>Cerrar</button></div>
    ${accesos.length ? `<ul class="lista">${accesos.map(a => `<li class="fila">
      <span class="hora">${new Date(a.fecha_hora).toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "America/Argentina/Buenos_Aires" })}</span>
      <span class="punto ${a.resultado}" aria-hidden="true"></span>
      <span class="info"><span class="nombre">${esc(a.nombre)}</span>${a.resultado !== "ok" ? `<span class="sub"> · ${RESULTADO[a.resultado]}</span>` : ""}</span></li>`).join("")}</ul>`
      : `<p class="vacio">Todavía no entró nadie hoy.</p>`}`);
  if (MODO !== "demo") $("#s-salir").onclick = async () => { await datos.logout(); location.reload(); };
}

// Lista de socios del modo simple (en una ventana): todos o los de un color del semáforo.
// Tocando un socio se abre su ficha (desde ahí se cobra, se manda WhatsApp, etc.).
function listaSociosSimple(socios, estado) {
  const filtros = ["todos", "vencido", "por_vencer", "al_dia", "inactivo"];
  abrir(`
    <div class="dlg-cab"><h2>Socios</h2><button class="btn chico cerrar" data-cerrar type="button">Cerrar</button></div>
    <input type="search" id="ls-q" placeholder="Nombre, DNI o N.º de socio" aria-label="Buscar socio">
    <div class="filtros" role="group" aria-label="Filtrar">
      ${filtros.map(f => `<button type="button" data-f="${f}" aria-pressed="${f === estado}">${f === "todos" ? "Todos" : ETIQUETA[f]}</button>`).join("")}
    </div>
    <p class="sub" id="ls-total"></p>
    <ul class="lista" id="ls-res"></ul>`);
  const pintar = () => {
    const q = $("#ls-q").value.trim().toLowerCase();
    const res = socios
      .filter(s => estado === "todos" || estadoSocio(s, CFG.gym.dias_aviso_previo) === estado)
      .filter(s => !q || `${s.nombre} ${s.apellido} ${s.dni} ${numeroSocio(s.numero_socio) || ""}`.toLowerCase().includes(q))
      .sort((a, b) => a.apellido.localeCompare(b.apellido));
    $("#ls-total").textContent = `${res.length} ${res.length === 1 ? "socio" : "socios"}`;
    $("#ls-res").innerHTML = res.map(s => `<li><button class="fila" data-id="${s.id}">${disco(s)}
      <span class="info"><span class="nombre">${esc(s.apellido)}, ${esc(s.nombre)}</span><br>
      <span class="sub">${s.numero_socio ? `N.º ${numeroSocio(s.numero_socio)} · ` : ""}${textoVence(s)}${pasadoDeClases(s) ? ` · <span class="naranja">pasado de clases</span>` : ""}</span></span></button></li>`).join("")
      || `<li class="fila"><span class="sub">Nadie en esta lista.</span></li>`;
  };
  $("#ls-q").oninput = pintar;
  dlgCuerpo.querySelectorAll("[data-f]").forEach(b => b.onclick = () => {
    estado = b.dataset.f; dlgCuerpo.querySelectorAll("[data-f]").forEach(x => x.setAttribute("aria-pressed", x === b)); pintar();
  });
  $("#ls-res").onclick = e => { const b = e.target.closest("[data-id]"); if (b) fichaSocio(socios.find(s => s.id === Number(b.dataset.id))); };
  pintar();
}

// Buscar un socio por nombre, DNI o número y cobrarle
async function buscarParaCobrar() {
  const socios = await datos.socios();
  abrir(`
    <div class="dlg-cab"><h2>¿A quién le cobrás?</h2><button class="btn chico cerrar" data-cerrar type="button">Cancelar</button></div>
    <input type="search" id="bq" placeholder="Nombre, DNI o N.º de socio" aria-label="Buscar socio" autofocus>
    <ul class="lista" id="bres"></ul>`);
  const pintar = () => {
    const q = $("#bq").value.trim().toLowerCase();
    const res = socios.filter(s => s.activo && (!q || `${s.nombre} ${s.apellido} ${s.dni} ${numeroSocio(s.numero_socio) || ""}`.toLowerCase().includes(q)))
      .sort((a, b) => a.apellido.localeCompare(b.apellido)).slice(0, 30);
    $("#bres").innerHTML = res.map(s => `<li><button class="fila" data-id="${s.id}">${disco(s)}
      <span class="info"><span class="nombre">${esc(s.apellido)}, ${esc(s.nombre)}</span><br><span class="sub">${textoVence(s)}</span></span></button></li>`).join("")
      || `<li class="fila"><span class="sub">Nadie coincide.</span></li>`;
  };
  $("#bq").oninput = pintar;
  $("#bres").onclick = e => { const b = e.target.closest("[data-id]"); if (b) formPago(socios.find(s => s.id === Number(b.dataset.id))); };
  pintar(); $("#bq").focus();
}

// =====================================================================
// MÚSICA (solo dentro del programa de Windows)
// El programa (.exe) dibuja YouTube Music arriba de esta página, en el
// rectángulo #musica-area. Esta página le dice dónde y le pide play/pausa;
// el programa le cuenta qué está sonando (también si suena en Spotify u
// otro reproductor de la PC).
// =====================================================================
let TEMA = null, PROGRAMA = null;
const alPrograma = msj => { try { window.chrome?.webview?.postMessage(msj); } catch {} };
const fmtTiempo = s => s ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}` : "0:00";

function iniciarPrograma() {
  if (!hayMusica()) return;
  document.body.classList.add("en-programa");
  window.chrome.webview.addEventListener("message", e => {
    const m = e.data;
    if (m.tipo === "tema") { TEMA = m.tema; pintarTema(); }
    if (m.tipo === "programa") { PROGRAMA = m; const c = $("#inicio-win"); if (c) c.checked = m.inicioWindows; }
  });
  // F11: pantalla completa
  window.addEventListener("keydown", e => { if (e.key === "F11") { e.preventDefault(); alPrograma({ tipo: "pantalla_completa" }); } });
  // reproductor chiquito, visible en todas las pestañas
  const mini = document.createElement("div");
  mini.id = "mini-musica"; mini.hidden = true;
  document.body.appendChild(mini);
  mini.addEventListener("click", e => {
    const b = e.target.closest("[data-control]");
    if (b) alPrograma({ tipo: "control", accion: b.dataset.control });
    else if (e.target.closest(".mini-info")) location.hash = "#musica";
  });
  // link "Música" en la barra de pestañas
  const a = document.createElement("a"); a.href = "#musica"; a.dataset.tab = "musica"; a.textContent = "Música";
  $(".tabs").insertBefore(a, $('.tabs a[href="#ajustes"]'));
  new ResizeObserver(() => ubicarMusica()).observe(document.body);
  window.addEventListener("scroll", ubicarMusica, { passive: true });
}

// Botones de control (los usan el mini reproductor y la pestaña Música).
// IMPORTANTE: el programa manda el tema cada 1 segundo (avanza el tiempo).
// Si cada vez se rearmaran los botones, el clic se perdería (el botón que
// apretaste deja de existir antes de soltar el mouse). Por eso los botones
// se crean UNA vez y después solo se actualizan los textos.
const botonesMusica = (grande = false) => `
  <button class="btn ${grande ? "" : "chico"}" data-control="prev" aria-label="Anterior">⏮</button>
  <button class="btn ${grande ? "primario" : "chico"}" data-control="toggle" aria-label="Reproducir o pausar">▶</button>
  <button class="btn ${grande ? "" : "chico"}" data-control="next" aria-label="Siguiente">⏭</button>`;

// Actualiza tapa, textos, progreso y el ícono play/pausa dentro de un contenedor ya armado
function actualizarTema(raiz) {
  const t = TEMA;
  const tapa = raiz.querySelector("[data-tapa]");
  if (tapa) {
    const src = t?.tapa || "";
    if (tapa.dataset.src !== src) {
      tapa.dataset.src = src;
      tapa.innerHTML = src ? `<img src="${esc(src)}" alt="">` : "♪";
      tapa.classList.toggle("sin-tapa", !src);
    }
  }
  const poner = (sel, txt) => { const el = raiz.querySelector(sel); if (el && el.textContent !== txt) el.textContent = txt; };
  poner("[data-titulo]", t?.titulo || "");
  poner("[data-artista]", t?.artista || "");
  poner("[data-tiempo]", t?.dur ? `${fmtTiempo(t.pos)} / ${fmtTiempo(t.dur)}${t.origen && t.origen !== "YouTube Music" ? " · " + t.origen : ""}` : "");
  const barra = raiz.querySelector("[data-progreso]");
  if (barra) { barra.parentElement.hidden = !t?.dur; barra.style.width = t?.dur ? Math.min(100, t.pos / t.dur * 100) + "%" : "0"; }
  const tg = raiz.querySelector('[data-control="toggle"]');
  if (tg) { const txt = t?.sonando ? "⏸" : "▶"; if (tg.textContent !== txt) tg.textContent = txt; tg.setAttribute("aria-label", t?.sonando ? "Pausa" : "Reproducir"); }
}

function pintarTema() {
  const mini = $("#mini-musica");
  if (mini) {
    const tab = vistaActual()[0];
    mini.hidden = !TEMA || tab === "musica" || tab === "entrada";
    if (!mini.dataset.armado) {   // se arma una sola vez
      mini.dataset.armado = "1";
      mini.innerHTML = `
        <span class="mini-info" title="Ir a Música"><span class="mini-tapa" data-tapa></span>
          <span class="mini-txt"><strong data-titulo></strong><small data-artista></small></span></span>
        <span class="acciones">${botonesMusica()}</span>`;
    }
    actualizarTema(mini);
  }
  const barra = $("#suena");
  if (barra) {
    const quiere = TEMA ? "tema" : "nada";
    if (barra.dataset.armado !== quiere) {
      barra.dataset.armado = quiere;
      barra.innerHTML = TEMA ? `
        <span class="tapa" data-tapa></span>
        <div class="suena-txt"><strong data-titulo></strong><span data-artista></span>
          <div class="progreso"><span data-progreso></span></div><small data-tiempo></small></div>
        <div class="acciones">${botonesMusica(true)}</div>`
        : `<p class="sub">No está sonando nada. Buscá un tema o una playlist abajo y dale play.</p>`;
    }
    actualizarTema(barra);
  }
}

function vistaMusica() {
  vista.innerHTML = `
    <section class="seccion musica">
      ${yo()?.modo === "simple" ? `<a class="btn volver" href="#inicio">← Volver al inicio</a>` : ""}
      <div id="suena" class="suena"></div>
      <div id="musica-area" class="musica-area"><p class="vacio">Cargando YouTube Music…</p></div>
    </section>`;
  vista.classList.add("ancho");
  $("#suena").onclick = e => { const b = e.target.closest("[data-control]"); if (b) alPrograma({ tipo: "control", accion: b.dataset.control }); };
  pintarTema();
  requestAnimationFrame(ubicarMusica);
}

// Le dice al programa dónde dibujar YouTube Music (o que lo esconda)
function ubicarMusica() {
  if (!hayMusica()) return;
  const area = $("#musica-area");
  if (vistaActual()[0] !== "musica" || !area || dlg.open) return alPrograma({ tipo: "musica_ocultar" });
  const r = area.getBoundingClientRect();
  alPrograma({ tipo: "musica_zona", x: r.left, y: r.top, w: r.width, h: r.height, escala: window.devicePixelRatio || 1 });
}

// =====================================================================
// NAVEGACIÓN
// =====================================================================
const VISTAS = { hoy: vistaHoy, socios: vistaSocios, caja: vistaCaja, ajustes: vistaAjustes, entrada: vistaEntrada, musica: vistaMusica };

// =====================================================================
// APARIENCIA: oscura o clara. Se cambia tocando el logo o desde Ajustes.
// Queda guardada en el perfil (o en la cuenta si no hay perfiles) y además
// en este equipo, para que la próxima vez arranque sin parpadear.
// =====================================================================
function aplicarApariencia(a) {
  const tema = a === "claro" ? "claro" : "oscuro";
  document.documentElement.dataset.tema = tema;
  try { localStorage.setItem("apariencia", tema); } catch { /* sin almacenamiento: no pasa nada */ }
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.content = tema === "claro" ? "#151617" : "#0A0B0D";
  const titulo = tema === "oscuro" ? "Pasar a apariencia clara" : "Pasar a apariencia oscura";
  document.querySelectorAll(".logo-tema").forEach(l => { l.title = titulo; if (l.id === "gym-logo") l.alt = titulo; });
  document.querySelectorAll("[data-apariencia]").forEach(b => b.setAttribute("aria-pressed", b.dataset.apariencia === tema));
}
async function cambiarApariencia(a) {
  const quien = yo();
  if (!quien) return;
  quien.apariencia = a;
  aplicarApariencia(a);
  try {
    if (OPERADOR) await datos.ajustarOperador(OPERADOR.id, { apariencia: a });
    else await datos.guardarApariencia(SESION.id, a);
  } catch { /* si no se pudo guardar en la base, igual queda en este equipo */ }
}
function ligarLogos() {
  document.querySelectorAll(".logo-tema").forEach(l => {
    const alternar = () => {
      if (document.body.classList.contains("eligiendo")) return;
      const nuevo = document.documentElement.dataset.tema === "oscuro" ? "claro" : "oscuro";
      cambiarApariencia(nuevo);
      aviso(nuevo === "oscuro" ? "Apariencia oscura" : "Apariencia clara");
    };
    l.addEventListener("click", alternar);
    l.addEventListener("keydown", e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); alternar(); } });
  });
}
// La primera vez en este equipo se avisa que el logo cambia la apariencia
function pistaLogo() {
  try {
    if (localStorage.getItem("pista-logo")) return;
    localStorage.setItem("pista-logo", "1");
  } catch { return; }
  setTimeout(() => aviso("Tip: tocá el logo para cambiar entre oscuro y claro"), 1200);
}

// =====================================================================
// ¿QUIÉN ANDA AHÍ? Una cuenta (el mail del gimnasio), varios perfiles.
// Se pregunta cada vez que se abre la app; el elegido queda hasta cerrarla
// (sessionStorage). Cada perfil tiene su modo y su apariencia.
// =====================================================================
let PERFILES = [];
function vistaQuien(alElegir) {
  TURNO++;
  document.body.classList.add("eligiendo");
  document.body.classList.remove("modo-simple", "modo-kiosco");
  if (dlg.open) dlg.close();
  vista.className = "";
  vista.innerHTML = `
    <section class="quien">
      <img class="quien-logo" src="${esc(CFG.gym.logo_url || "logo-192.png")}" alt="" width="120" height="120">
      <h1>¿Quién anda ahí?</h1>
      <div class="quien-lista">${PERFILES.map(o => `
        <button class="quien-perfil" data-op="${esc(o.id)}">
          <span class="avatar" aria-hidden="true">${esc(o.nombre.trim().charAt(0).toUpperCase())}</span>
          <strong>${esc(o.nombre)}</strong>
          <small>Modo ${o.modo === "simple" ? "simple" : "completo"}</small>
        </button>`).join("")}</div>
      ${MODO === "demo" ? "" : `<div class="quien-pie"><button class="btn chico" id="q-salir">Cerrar sesión</button></div>`}
    </section>`;
  vista.querySelectorAll("[data-op]").forEach(b => b.onclick = () => {
    OPERADOR = PERFILES.find(o => o.id === b.dataset.op);
    try { sessionStorage.setItem("operador", OPERADOR.id); } catch { /* sin almacenamiento */ }
    document.body.classList.remove("eligiendo");
    aplicarApariencia(OPERADOR.apariencia);
    alElegir();
  });
  if (MODO !== "demo") $("#q-salir").onclick = async () => { try { sessionStorage.removeItem("operador"); } catch {} await datos.logout(); location.reload(); };
}
// Botón con el nombre del perfil arriba a la derecha: tocarlo vuelve a "¿Quién anda ahí?"
function botonQuien() {
  const b = $("#quien-btn");
  if (!b) return;
  b.hidden = !OPERADOR || PERFILES.length < 2;
  if (b.hidden) return;
  b.innerHTML = `<span class="avatar-mini" aria-hidden="true">${esc(OPERADOR.nombre.trim().charAt(0).toUpperCase())}</span><span class="largo">${esc(OPERADOR.nombre)} · cambiar</span>`;
  b.setAttribute("aria-label", `Usando como ${OPERADOR.nombre}. Cambiar de perfil`);
  b.onclick = () => {
    OPERADOR = null;
    try { sessionStorage.removeItem("operador"); } catch {}
    vistaQuien(() => { location.hash = yo().modo === "simple" ? "#inicio" : "#hoy"; render(); });
  };
}

// Qué pantalla corresponde a la dirección (#hoy, #socios...) según el modo del usuario
function vistaActual() {
  const simple = yo()?.modo === "simple";
  let tab = location.hash.slice(1) || (simple ? "inicio" : "hoy");
  if (simple && !["inicio", "entrada", "musica"].includes(tab)) tab = "inicio";
  if (tab === "musica" && !hayMusica()) tab = simple ? "inicio" : "hoy";
  const fn = tab === "inicio" ? vistaSimple : VISTAS[tab] || vistaHoy;
  return [tab, fn];
}
const hayMusica = () => !!window.chrome?.webview;   // la pestaña Música solo existe dentro del programa de Windows (.exe)

// Botón de arriba a la derecha para pasar de modo simple a completo y al revés.
// Queda guardado en el perfil (Claudio, Lorena) o, si no hay perfiles, en la
// cuenta. La próxima vez entra igual.
function botonModo() {
  const b = $("#cambiar-modo");
  if (!SESION || !b) return;
  const simple = yo().modo === "simple";
  b.hidden = false;
  b.innerHTML = `<span class="largo">Pasar a </span>modo ${simple ? "completo" : "simple"}`;
  b.onclick = async () => {
    const nuevo = simple ? "completo" : "simple";
    try {
      if (OPERADOR) await datos.ajustarOperador(OPERADOR.id, { modo: nuevo });
      else await datos.guardarModo(SESION.id, nuevo);
      yo().modo = nuevo;
      location.hash = nuevo === "simple" ? "#inicio" : "#hoy";
      render();
      aviso(nuevo === "simple" ? "Modo simple: botones grandes" : "Modo completo: todas las pestañas");
    } catch (err) {
      aviso(/policy|permission|row-level/i.test(err.message) ? "Falta correr el script 09 en Supabase para poder cambiar el modo" : err.message);
    }
  };
}

async function render() {
  TURNO++;
  const [tab, fn] = vistaActual();
  document.body.classList.toggle("modo-simple", yo()?.modo === "simple");
  botonModo();
  botonQuien();
  document.querySelectorAll(".tabs a").forEach(a => a.dataset.tab === tab ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current"));
  if (dlg.open) dlg.close();   // al cambiar de pestaña no queda una ficha abierta encima
  vista.className = "";
  vista.onclick = null;
  document.body.classList.toggle("modo-kiosco", tab === "entrada");
  if (tab !== "entrada") while (enEspera.length) mostrarAlerta(...enEspera.shift());   // avisos que esperaban
  if (hayMusica()) {
    // el modo entrada va a pantalla completa (y al salir vuelve a la ventana normal)
    if ((tab === "entrada") !== (render.anterior === "entrada")) alPrograma({ tipo: "pantalla_completa", activo: tab === "entrada" });
    render.anterior = tab;
    if (tab !== "musica") alPrograma({ tipo: "musica_ocultar" });
    pintarTema();
  }
  try { await fn(); } catch (err) { vista.innerHTML = `<p class="vacio">No se pudo cargar: ${esc(err.message)}. Revisá la conexión y volvé a intentar.</p>`; }
}

window.addEventListener("hashchange", () => { if (document.body.classList.contains("eligiendo")) return; render(); vista.focus(); });

// Llegaron datos nuevos de la base (actualización por detrás): se redibuja
// la pestaña actual, salvo que el usuario esté escribiendo o con una ficha
// abierta (en ese caso se redibuja cuando cierre).
let redibujoPendiente = false, redibujoT = null;
function redibujarSiSePuede() {
  const [tab, fn] = vistaActual();
  const escribiendo = document.activeElement && vista.contains(document.activeElement) && /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName);
  if (!SESION || tab === "entrada" || document.body.classList.contains("eligiendo")) return;
  if (dlg.open || escribiendo) { redibujoPendiente = true; return; }
  redibujoPendiente = false;
  const y = window.scrollY;
  TURNO++;
  Promise.resolve(fn()).then(() => window.scrollTo(0, y)).catch(() => {});
}
window.addEventListener("datos-nuevos", () => { clearTimeout(redibujoT); redibujoT = setTimeout(redibujarSiSePuede, 80); });
dlg.addEventListener("close", () => { if (redibujoPendiente) setTimeout(redibujarSiSePuede, 50); ubicarMusica(); });
vista.addEventListener("focusout", () => { if (redibujoPendiente) setTimeout(redibujarSiSePuede, 300); });

(async function iniciar() {
  if (MODO === "demo") $("#modo-demo").hidden = false;
  await prepararDemo();
  SESION = await datos.sesion();
  if (!SESION) return vistaLogin();
  CFG = await datos.config();
  aplicarMarca();
  aplicarApariencia(SESION.apariencia);
  ligarLogos();
  datos.precargar();   // pide por detrás los datos de todas las pestañas
  iniciarPrograma();
  // Perfiles de la cuenta (si no hay, o falta el script 10, se entra directo como siempre)
  PERFILES = await datos.operadores().catch(() => []);
  const arrancar = () => { render(); pistaLogo(); };
  if (PERFILES.length) {
    let guardado = null;
    try { guardado = sessionStorage.getItem("operador"); } catch {}
    OPERADOR = PERFILES.find(o => o.id === guardado) || (PERFILES.length === 1 ? PERFILES[0] : null);
    if (OPERADOR) { aplicarApariencia(OPERADOR.apariencia); arrancar(); }
    else vistaQuien(arrancar);
  } else arrancar();
  iniciarAvisos();
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
})();
