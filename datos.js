// =====================================================================
// CAPA DE DATOS
// Es el ÚNICO archivo que sabe dónde se guardan las cosas.
// El resto de la app llama a estas funciones y no le importa si atrás
// hay Supabase o el modo prueba. Si un día cambia el proveedor, se
// reescribe este archivo y nada más.
// =====================================================================
import { SUPABASE_URL, SUPABASE_KEY } from "./config.js";

export const MODO = SUPABASE_URL && SUPABASE_KEY ? "nube" : "demo";

// ---------- utilidades de fecha (hora de Argentina) ----------
export function hoy() {
  return new Date().toLocaleDateString("en-CA", { timeZone: "America/Argentina/Buenos_Aires" });
}
export function sumarDias(fechaISO, n) {
  const d = new Date(fechaISO + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
export function diasEntre(desdeISO, hastaISO) {
  return Math.round((new Date(hastaISO + "T12:00:00Z") - new Date(desdeISO + "T12:00:00Z")) / 86400000);
}

// SHA-256 en hexa (igual que hace la base y el ESP): el PIN nunca se guarda en claro
export async function sha256hex(txt) {
  const h = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(txt));
  return [...new Uint8Array(h)].map(b => b.toString(16).padStart(2, "0")).join("");
}

// Número de socio con 4 dígitos (se agranda solo si pasa de 9999)
export const numeroSocio = n => n == null ? null : String(n).padStart(4, "0");

// Misma regla que la vista v_socios_estado de la base
export function estadoSocio(s, diasAviso) {
  if (!s.activo) return "inactivo";
  if (!s.vence_el || s.vence_el < hoy()) return "vencido";
  if (diasEntre(hoy(), s.vence_el) <= diasAviso) return "por_vencer";
  return "al_dia";
}

// =====================================================================
// MODO PRUEBA: todo en localStorage del navegador
// =====================================================================
const CLAVE = "gimnasio-demo-v7";

function semilla() {
  const h = hoy();
  const nombres = [
    ["Juan", "Pérez"], ["Ana", "Gómez"], ["Lucas", "Sosa"], ["Micaela", "Rojas"],
    ["Diego", "Fernández"], ["Sofía", "Quiroga"], ["Matías", "Lucero"], ["Valentina", "Ortiz"],
    ["Nicolás", "Funes"], ["Camila", "Arce"], ["Franco", "Domínguez"], ["Julieta", "Videla"],
  ];
  const vencen = [25, 2, -4, 14, 1, 30, -12, 8, 19, 3, -1, 22];
  const db = {
    seq: 100,
    config_gimnasio: {
      nombre: "Mutar Gym", color_principal: "#01BC60", telefono_whatsapp: "", logo_url: null,
      msg_vencimiento: "Hola {nombre}! Tu cuota vence el {vence}. Te esperamos 💪",
      msg_vencido: "Hola {nombre}, tu cuota venció el {vence}. Pasá a renovarla cuando puedas.",
      dias_aviso_previo: 3, minutos_permanencia: 90,
    },
    config_tecnica: { facturacion_arca: false, rele_habilitado: false, rele_tiempo_ms: 3000, dias_gracia: 0,
      carga_inicial: true, dias_carga_atrasada: 7 },
    planes: [
      { id: 1, nombre: "Mensual libre", precio: 25000, duracion_dias: 30, dias_por_semana: null, activo: true, link_pago: "https://mpago.la/ejemplo-mutar" },
      { id: 2, nombre: "3 veces por semana", precio: 18000, duracion_dias: 30, dias_por_semana: 3, clases_por_periodo: 12, activo: true },
      { id: 3, nombre: "Pase diario", precio: 3000, duracion_dias: 1, dias_por_semana: null, activo: true },
    ],
    socios: [], pagos: [], caja: [], rutinas: [], accesos: [],
  };
  nombres.forEach(([n, a], i) => {
    db.socios.push({
      id: i + 1, nombre: n, apellido: a, dni: String(30000000 + i * 137711),
      telefono: "+54926640" + String(10000 + i * 731).slice(0, 5), email: "",
      nfc_uid: "04" + (0xA1B2C3 + i * 4099).toString(16).toUpperCase(), pin: "",
      plan_id: i % 3 === 1 ? 2 : 1, vence_el: sumarDias(h, vencen[i]), activo: true,
      apto_medico_vence: null, contacto_emergencia: "", notas: "",
      socio_desde: sumarDias(h, -(400 - i * 31)), numero_socio: null,
    });
  });
  // entradas de hoy: una cada ~25 minutos hacia atrás desde ahora
  const horaAR = ms => new Date(ms).toLocaleString("sv-SE", { timeZone: "America/Argentina/Buenos_Aires" }).replace(" ", "T") + "-03:00";
  [7, 0, 4, 9, 1, 11, 2, 5].forEach((idx, k) => {
    const s = db.socios[idx];
    db.accesos.push({ id: k + 1, socio_id: s.id, metodo: "nfc",
      resultado: s.vence_el < h ? "vencido" : "ok", fecha_hora: horaAR(Date.now() - (k * 25 + 5) * 60000) });
  });
  // caja del mes
  const cuota = (dia, socio, monto, medio, comp) => db.caja.push({ id: ++db.seq, fecha: sumarDias(h, -dia), tipo: "ingreso",
    categoria: "Cuota", monto, medio, comprobante: comp, descripcion: "Cuota " + socio });
  cuota(0, "Pérez, Juan", 25000, "efectivo", "interno");
  cuota(1, "Rojas, Micaela", 25000, "transferencia", "factura_arca");
  cuota(3, "Ortiz, Valentina", 18000, "mercadopago", "interno");
  db.caja.push({ id: ++db.seq, fecha: sumarDias(h, -2), tipo: "gasto", categoria: "Luz", monto: 38000, medio: "transferencia", comprobante: "interno", descripcion: "Factura EDESAL" });
  db.caja.push({ id: ++db.seq, fecha: h, tipo: "ingreso", categoria: "Venta", monto: 2500, medio: "efectivo", comprobante: "interno", descripcion: "2 aguas" });
  // una rutina de ejemplo
  db.rutinas.push({ id: 1, socio_id: 1, nombre: "Rutina", activa: true, ejercicios: [
    { dia: 1, ejercicio: "Press banca con barra", series: 4, repeticiones: "10", ejercicio_ref: "bench-press" },
    { dia: 1, ejercicio: "Press inclinado con mancuernas", series: 3, repeticiones: "12", ejercicio_ref: "incline-dumbbell-press" },
    { dia: 1, ejercicio: "Fondos de tríceps", series: 3, repeticiones: "al fallo", ejercicio_ref: "tricep-dips-using-body-weight" },
    { dia: 1, ejercicio: "Tríceps en polea", series: 3, repeticiones: "12", ejercicio_ref: "triceps-pushdown-with-cable" },
  ]});
  return db;
}

function leer() {
  try { const t = localStorage.getItem(CLAVE); if (t) return JSON.parse(t); } catch {}
  const db = semilla(); escribir(db); return db;
}
// Datos de prueba: a los socios de ejemplo se les pone PIN = últimos 4 del DNI
export async function prepararDemo() {
  if (MODO !== "demo") return;
  const db = leer();
  if (db.pins_listos) return;
  for (const s of db.socios) if (s.dni && !s.pin_hash) s.pin_hash = await sha256hex(s.dni.slice(-4));
  db.pins_listos = true; escribir(db);
}
function escribir(db) { try { localStorage.setItem(CLAVE, JSON.stringify(db)); } catch {} }
// Cobro repetido (mismo socio, menos de 2 minutos): la app pregunta y, si
// confirman, vuelve a mandar el cobro con repetido_ok = true.
const errorRepetido = () => Object.assign(new Error("A este socio ya se le cobró hace menos de 2 minutos"), { codigo: "COBRO_REPETIDO" });

function cambiar(fn) { const db = leer(); const r = fn(db); escribir(db); return r; }

// Desde qué día corre el período pago de hoy (misma regla que _inicio_periodo)
function inicioPeriodo(db, s) {
  const h = hoy();
  const p = db.pagos.filter(x => x.socio_id === s.id && !x.anulado_el && x.periodo_desde <= h && x.periodo_hasta >= h).sort((a, b) => b.id - a.id)[0];
  if (p) return p.periodo_desde;
  const plan = db.planes.find(x => x.id === s.plan_id);
  return s.vence_el ? sumarDias(s.vence_el, -((plan?.duracion_dias || 30) - 1)) : h;
}
// Días distintos que vino en el período (hasta el día "hasta", incluido)
function clasesUsadas(db, s, hasta) {
  const desde = inicioPeriodo(db, s);
  return new Set(db.accesos.filter(a => a.socio_id === s.id && ["ok", "pasado_clases"].includes(a.resultado))
    .map(a => a.fecha_hora.slice(0, 10)).filter(d => d >= desde && d <= hasta)).size;
}
const ahoraAR = () => new Date().toLocaleString("sv-SE", { timeZone: "America/Argentina/Buenos_Aires" }).replace(" ", "T") + "-03:00";

// Perfiles de la PC en modo prueba (Claudio y Lorena de ejemplo)
const OPS_DEMO = "demo-operadores";
const opsDemo = () => {
  try { const v = JSON.parse(localStorage.getItem(OPS_DEMO)); if (Array.isArray(v)) return v; } catch { /* sin guardar todavía */ }
  return [
    { id: "op-1", cuenta_id: "demo", cuenta: "Prueba", nombre: "Claudio", modo: "simple", apariencia: "oscuro", orden: 1 },
    { id: "op-2", cuenta_id: "demo", cuenta: "Prueba", nombre: "Lorena", modo: "completo", apariencia: "oscuro", orden: 2 }];
};
const guardarOpsDemo = ops => localStorage.setItem(OPS_DEMO, JSON.stringify(ops));

const demo = {
  async sesion() { return { id: "demo", rol: "tecnico", nombre: "Prueba", modo: localStorage.getItem("demo-modo") || "completo", apariencia: localStorage.getItem("demo-apariencia") || "oscuro" }; },
  async perfiles() { return [{ id: "demo", nombre: "Prueba", rol: "tecnico", modo: localStorage.getItem("demo-modo") || "completo" }]; },
  async guardarModo(_id, modo) { localStorage.setItem("demo-modo", modo); },
  async guardarApariencia(_id, apariencia) { localStorage.setItem("demo-apariencia", apariencia); },
  async operadores() { return opsDemo().filter(o => o.activo !== false).sort((a, b) => a.orden - b.orden); },
  async todosOperadores() { return opsDemo().sort((a, b) => a.orden - b.orden); },
  async ajustarOperador(id, cambios) { guardarOpsDemo(opsDemo().map(o => o.id === id ? { ...o, ...cambios } : o)); },
  async guardarOperador(o) {
    const ops = opsDemo();
    if (o.id) guardarOpsDemo(ops.map(x => x.id === o.id ? { ...x, ...o } : x));
    else guardarOpsDemo([...ops, { apariencia: "oscuro", ...o, id: "op-" + Date.now(), cuenta: "Prueba", orden: ops.length + 1 }]);
  },
  async borrarOperador(id) { guardarOpsDemo(opsDemo().filter(o => o.id !== id)); },
  async login() {}, async logout() {},
  async reiniciar() { localStorage.removeItem(CLAVE); },

  async config() { const db = leer(); return { gym: db.config_gimnasio, tec: db.config_tecnica }; },
  async guardarConfigGym(c) { cambiar(db => Object.assign(db.config_gimnasio, c)); },
  async guardarConfigTec(c) { cambiar(db => Object.assign(db.config_tecnica, c)); },

  async planes() { return leer().planes; },
  async guardarPlan(p) {
    cambiar(db => {
      if (p.id) Object.assign(db.planes.find(x => x.id === p.id), p);
      else db.planes.push({ ...p, id: ++db.seq, activo: true });
    });
  },

  async socios() {
    const db = leer(); const h = hoy();
    return db.socios.map(s => {
      const plan = db.planes.find(p => p.id === s.plan_id);
      return { ...s, plan_nombre: plan?.nombre ?? "", clases_por_periodo: plan?.clases_por_periodo ?? null,
        clases_usadas: plan?.clases_por_periodo && s.vence_el >= h ? clasesUsadas(db, s, h) : null };
    });
  },
  // Dar de baja / reactivar (no borra nada)
  async cambiarActivo(id, activo) { cambiar(db => { db.socios.find(x => x.id === id).activo = activo; }); },
  // Cuántos pagos y entradas tiene (si tiene alguno, no se puede borrar)
  async historialSocio(id) {
    const db = leer();
    return { pagos: db.pagos.filter(x => x.socio_id === id).length, entradas: db.accesos.filter(x => x.socio_id === id).length };
  },
  // Borrar del todo (solo socios cargados por error, sin historial); se van también sus rutinas
  async borrarSocio(id) {
    cambiar(db => { db.socios = db.socios.filter(x => x.id !== id); db.rutinas = db.rutinas.filter(x => x.socio_id !== id); });
  },
  // Solo técnico: socio + cobros + caja + entradas + rutinas (para socios de prueba)
  async eliminarSocioDefinitivo(id, confirmacion) {
    cambiar(db => {
      const s = db.socios.find(x => x.id === id);
      if (!s) throw new Error("No existe ese socio");
      if ((confirmacion || "").trim().toLowerCase() !== `${s.nombre} ${s.apellido}`.trim().toLowerCase()) throw new Error("El nombre no coincide: no se eliminó nada");
      const pagos = new Set(db.pagos.filter(x => x.socio_id === id).map(x => x.id));
      db.caja = db.caja.filter(x => !pagos.has(x.pago_id));
      db.pagos = db.pagos.filter(x => x.socio_id !== id);
      db.accesos = db.accesos.filter(x => x.socio_id !== id);
      db.rutinas = db.rutinas.filter(x => x.socio_id !== id);
      db.socios = db.socios.filter(x => x.id !== id);
    });
  },
  async cargarVencimiento(id, fecha) {
    cambiar(db => {
      if (!db.config_tecnica.carga_inicial) throw new Error("La carga inicial ya está cerrada: el vencimiento se actualiza cobrando la cuota");
      db.socios.find(x => x.id === id).vence_el = fecha;
    });
  },
  async cerrarCargaInicial() {
    return cambiar(db => {
      let n = Math.max(0, ...db.socios.map(s => s.numero_socio || 0)), k = 0;
      [...db.socios].filter(s => !s.numero_socio).sort((a, b) => (a.socio_desde || "9").localeCompare(b.socio_desde || "9") || a.id - b.id)
        .forEach(s => { s.numero_socio = ++n; k++; });
      db.config_tecnica.carga_inicial = false; return k;
    });
  },
  async guardarSocio(s, pin) {
    const pin_hash = pin ? await sha256hex(pin) : null;
    return cambiar(db => {
      const dup = (campo, val) => val && db.socios.some(x => x[campo] === val && x.id !== s.id);
      if (dup("dni", s.dni)) throw new Error("Ya hay un socio con ese DNI");
      if (dup("nfc_uid", s.nfc_uid)) throw new Error("Esa tarjeta ya está asignada a otro socio");
      if (dup("pin_hash", pin_hash)) throw new Error("Ese PIN ya lo usa otro socio");
      const { clases_por_periodo, clases_usadas, plan_nombre, numero_socio, vence_el, ...resto } = s;
      if (s.id) { Object.assign(db.socios.find(x => x.id === s.id), resto, pin_hash ? { pin_hash } : {}); return s.id; }
      const id = ++db.seq;
      const num = db.config_tecnica.carga_inicial ? null : Math.max(0, ...db.socios.map(x => x.numero_socio || 0)) + 1;
      db.socios.push({ socio_desde: hoy(), ...resto, id, pin_hash, activo: true, vence_el: null, numero_socio: num }); return id;
    });
  },

  // Entrada desde la recepción (misma regla que _evaluar en la base)
  async validarRecepcion(pinHash) {
    return cambiar(db => {
      const s = db.socios.find(x => x.pin_hash === pinHash);
      const h = hoy();
      let res = "desconocido";
      const plan = s && db.planes.find(p => p.id === s.plan_id);
      if (s) {
        const gracia = db.config_tecnica.dias_gracia || 0;
        res = !s.activo ? "inactivo"
          : !s.vence_el || sumarDias(s.vence_el, gracia) < h ? "vencido"
          : plan?.clases_por_periodo && clasesUsadas(db, s, sumarDias(h, -1)) >= plan.clases_por_periodo ? "pasado_clases" : "ok";
      }
      const acceso = { id: ++db.seq, socio_id: s?.id ?? null, metodo: "pin", resultado: res, fecha_hora: ahoraAR() };
      db.accesos.push(acceso);
      setTimeout(() => window.dispatchEvent(new CustomEvent("entrada-demo", { detail: acceso })), 0);
      return { resultado: res, socio_id: s?.id ?? null, nombre: s?.nombre ?? null, numero: s?.numero_socio ?? null,
        vence: s?.vence_el ?? null, plan: plan?.nombre ?? null, clases: plan?.clases_por_periodo ?? null,
        link_pago: res === "vencido" ? plan?.link_pago || null : null };
    });
  },

  // Misma lógica que el trigger de la base: extiende vencimiento y anota en caja
  async registrarPago(p) {
    cambiar(db => {
      const s = db.socios.find(x => x.id === p.socio_id);
      const plan = db.planes.find(x => x.id === p.plan_id);
      const fecha = p.fecha || hoy();
      const max = db.config_tecnica.dias_carga_atrasada ?? 7;
      if (fecha > hoy()) throw new Error("La fecha del cobro no puede ser futura");
      if (fecha < sumarDias(hoy(), -max)) throw new Error(`Solo se pueden cargar cobros de hasta ${max} días atrás`);
      const hace2min = new Date(Date.now() - 120e3).toISOString();
      if (!p.repetido_ok && db.pagos.some(x => x.socio_id === s.id && !x.anulado_el && (x.creado_el || "") > hace2min)) throw errorRepetido();
      const desde = s.vence_el && s.vence_el >= fecha ? sumarDias(s.vence_el, 1) : fecha;
      const hasta = sumarDias(desde, plan.duracion_dias - 1);
      const vence_anterior = s.vence_el || null;
      s.vence_el = hasta; s.plan_id = plan.id;
      const id = ++db.seq;
      db.pagos.push({ ...p, id, fecha, periodo_desde: desde, periodo_hasta: hasta, vence_anterior, creado_el: new Date().toISOString() });
      db.caja.push({ id: ++db.seq, fecha, creado_el: new Date().toISOString(), tipo: "ingreso", categoria: "Cuota", monto: p.monto, medio: p.medio,
        comprobante: p.comprobante, descripcion: `Cuota ${s.apellido}, ${s.nombre}`, pago_id: id, hecho_por: p.hecho_por || null });
    });
  },

  async caja(mes) { return leer().caja.filter(m => m.fecha.startsWith(mes)).sort((a, b) => b.fecha.localeCompare(a.fecha) || b.id - a.id); },
  async agregarMovimiento(m) { cambiar(db => { db.caja.push({ ...m, id: ++db.seq, creado_el: new Date().toISOString() }); }); },
  // Misma lógica que anular_movimiento() de la base (script 11): no se borra, se marca
  async anularMovimiento(id, motivo, quien) {
    cambiar(db => {
      if (!motivo?.trim()) throw new Error("Poné el motivo de la anulación");
      const m = db.caja.find(x => x.id === id);
      if (!m) throw new Error("No existe ese movimiento");
      if (m.anulado_el) throw new Error("Ese movimiento ya estaba anulado");
      const marca = { anulado_el: new Date().toISOString(), anulado_por: quien || null, motivo_anulacion: motivo.trim() };
      if (!m.pago_id) { Object.assign(m, marca); return; }
      const p = db.pagos.find(x => x.id === m.pago_id);
      const s = db.socios.find(x => x.id === p.socio_id);
      const dias = diasEntre(p.periodo_desde, p.periodo_hasta) + 1;
      Object.assign(p, marca);
      db.caja.filter(x => x.pago_id === p.id && !x.anulado_el).forEach(x => Object.assign(x, marca));
      const despues = db.pagos.filter(x => x.socio_id === s.id && !x.anulado_el && x.periodo_desde > p.periodo_desde);
      if (despues.length) {
        despues.forEach(x => {
          x.periodo_desde = sumarDias(x.periodo_desde, -dias); x.periodo_hasta = sumarDias(x.periodo_hasta, -dias);
          if (x.vence_anterior) x.vence_anterior = sumarDias(x.vence_anterior, -dias);
        });
        s.vence_el = sumarDias(s.vence_el, -dias);
      } else if (s.vence_el === p.periodo_hasta) s.vence_el = p.vence_anterior ?? sumarDias(p.periodo_desde, -1);
      else s.vence_el = sumarDias(s.vence_el, -dias);
    });
  },

  async accesosHoy() {
    const db = leer(); const h = hoy();
    return db.accesos.filter(a => a.fecha_hora.startsWith(h))
      .sort((a, b) => b.fecha_hora.localeCompare(a.fecha_hora))
      .map(a => { const s = db.socios.find(x => x.id === a.socio_id); return { ...a, nombre: s ? `${s.nombre} ${s.apellido}` : "Tarjeta desconocida" }; });
  },

  async rutinas(socioId) { return leer().rutinas.filter(r => r.socio_id === socioId).sort((a, b) => b.id - a.id); },
  async guardarRutina(r) {
    cambiar(db => {
      if (r.id) Object.assign(db.rutinas.find(x => x.id === r.id), r);
      else {
        // rutina nueva: la anterior queda guardada como "anterior"
        db.rutinas.filter(x => x.socio_id === r.socio_id).forEach(x => { x.activa = false; });
        db.rutinas.push({ ...r, id: ++db.seq, activa: true, creado_el: new Date().toISOString() });
      }
    });
  },
  async borrarRutina(id) { cambiar(db => { db.rutinas = db.rutinas.filter(x => x.id !== id); }); },

  async ultimoLlaveroNuevo() {
    const desde = Date.now() - 10 * 60000;
    const a = leer().accesos.filter(x => x.resultado === "desconocido" && x.metodo === "nfc" && x.credencial && new Date(x.fecha_hora).getTime() >= desde)
      .sort((x, y) => y.fecha_hora.localeCompare(x.fecha_hora))[0];
    return a ? { credencial: a.credencial, fecha_hora: a.fecha_hora } : null;
  },
  async ejerciciosPersonalizados() { return Object.values(leer().ej_pers || {}); },
  async guardarEjercicioPersonalizado(ref, nombre, oculto) {
    cambiar(db => { db.ej_pers = db.ej_pers || {}; db.ej_pers[ref] = { ref, nombre: nombre || null, oculto: !!oculto }; });
  },

  async exportar() { return leer(); },
  async setClavePlanilla() {},
  // Avisos en vivo: en modo prueba las entradas vienen del modo entrada de esta misma PC
  escucharEntradas(cb) { window.addEventListener("entrada-demo", e => cb(e.detail)); },
};

// =====================================================================
// MODO NUBE: Supabase (mismas funciones, mismos resultados)
// =====================================================================
let sb = null;
async function cliente() {
  if (!sb) {
    const { createClient } = await import("https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm");
    sb = createClient(SUPABASE_URL, SUPABASE_KEY);
  }
  return sb;
}
function ok({ data, error }) {
  if (error) {
    const m = error.message || "";
    if (m.includes("socios_dni_key")) throw new Error("Ya hay un socio con ese DNI");
    if (m.includes("socios_nfc_uid_key")) throw new Error("Esa tarjeta ya está asignada a otro socio");
    if (m.includes("socios_pin_hash_key")) throw new Error("Ese PIN ya lo usa otro socio");
    if (m.includes("COBRO_REPETIDO")) throw errorRepetido();
    throw new Error(m);
  }
  return data;
}

const nube = {
  async sesion() {
    const c = await cliente();
    const { data: { session } } = await c.auth.getSession();
    if (!session) return null;
    let r = await c.from("perfiles").select("id, nombre, rol, modo, apariencia").eq("id", session.user.id).single();
    // si todavía no se corrieron los scripts 10 (apariencia) u 08 (modo), entra igual
    if (r.error) r = await c.from("perfiles").select("id, nombre, rol, modo").eq("id", session.user.id).single();
    if (r.error) r = await c.from("perfiles").select("id, nombre, rol").eq("id", session.user.id).single();
    return { modo: "completo", apariencia: "oscuro", ...ok(r) };
  },
  async perfiles() { const c = await cliente(); return ok(await c.from("perfiles").select("id, nombre, rol, modo").order("nombre")); },
  async guardarModo(id, modo) {
    const c = await cliente();
    // si la base no deja (falta el script 09), el update no da error: devuelve 0 filas
    const r = ok(await c.from("perfiles").update({ modo }).eq("id", id).select("id"));
    if (!r.length) throw new Error("Falta correr el script 09 en Supabase para poder cambiar el modo");
  },
  // Apariencia (oscuro/claro) de la cuenta, para las cuentas sin perfiles (el técnico).
  // Si falta el script 10 no hay dónde guardarla: queda solo en este equipo.
  async guardarApariencia(id, apariencia) {
    const c = await cliente();
    await c.from("perfiles").update({ apariencia }).eq("id", id);
  },
  // ---- Perfiles de la PC ("¿Quién anda ahí?", script 10) ----
  // Los de la cuenta conectada. Si falta el script 10 devuelve [] y la app sigue como antes.
  async operadores() {
    const c = await cliente();
    const r = await c.from("operadores").select("id, nombre, modo, apariencia, orden").eq("activo", true).order("orden").order("nombre");
    return r.error ? [] : r.data;
  },
  // Todos (solo el técnico), con el nombre de la cuenta a la que pertenecen
  async todosOperadores() {
    const c = await cliente();
    const filas = ok(await c.from("operadores").select("id, cuenta_id, nombre, modo, apariencia, orden, activo, perfiles(nombre)").order("orden").order("nombre"));
    return filas.map(({ perfiles, ...o }) => ({ ...o, cuenta: perfiles?.nombre || "" }));
  },
  async ajustarOperador(id, cambios) {
    const c = await cliente();
    const r = ok(await c.from("operadores").update(cambios).eq("id", id).select("id"));
    if (!r.length) throw new Error("No se pudo guardar el cambio del perfil");
  },
  async guardarOperador({ id, ...o }) {
    const c = await cliente();
    if (id) ok(await c.from("operadores").update(o).eq("id", id));
    else ok(await c.from("operadores").insert(o));
  },
  async borrarOperador(id) { const c = await cliente(); ok(await c.from("operadores").delete().eq("id", id)); },
  async eliminarSocioDefinitivo(id, confirmacion) {
    const c = await cliente();
    ok(await c.rpc("eliminar_socio_definitivo", { p_socio: id, p_confirmacion: confirmacion }));
  },
  async cambiarActivo(id, activo) { const c = await cliente(); ok(await c.from("socios").update({ activo }).eq("id", id)); },
  async historialSocio(id) {
    const c = await cliente();
    // count "exact" + head: la base devuelve solo la cantidad, sin traer las filas
    const contar = async t => { const r = await c.from(t).select("id", { count: "exact", head: true }).eq("socio_id", id); if (r.error) throw r.error; return r.count || 0; };
    const [pagos, entradas] = await Promise.all([contar("pagos"), contar("accesos")]);
    return { pagos, entradas };
  },
  // Las rutinas se van solas (on delete cascade). Si tuviera pagos o entradas la base
  // lo rechaza (clave foránea), así la caja nunca pierde movimientos.
  async borrarSocio(id) {
    const c = await cliente();
    const r = await c.from("socios").delete().eq("id", id);
    if (r.error) throw new Error(r.error.code === "23503" ? "Tiene pagos o entradas: dalo de baja en vez de borrarlo" : r.error.message);
  },
  async cargarVencimiento(id, fecha) { const c = await cliente(); ok(await c.rpc("cargar_vencimiento", { p_socio: id, p_vence: fecha })); },
  async cerrarCargaInicial() { const c = await cliente(); return ok(await c.rpc("cerrar_carga_inicial")); },
  async setClavePlanilla(clave) { const c = await cliente(); ok(await c.rpc("set_clave_planilla", { p_clave: clave })); },
  // Avisos en vivo: la base avisa cada entrada nueva (Supabase Realtime)
  async escucharEntradas(cb) {
    const c = await cliente();
    c.channel("entradas").on("postgres_changes", { event: "INSERT", schema: "public", table: "accesos" }, p => cb(p.new)).subscribe();
  },
  async login(email, password) { const c = await cliente(); ok(await c.auth.signInWithPassword({ email, password })); },
  async logout() { const c = await cliente(); await c.auth.signOut(); },
  async reiniciar() {},

  async config() {
    const c = await cliente();
    const gym = ok(await c.from("config_gimnasio").select("*").eq("id", 1).single());
    const tec = ok(await c.from("config_tecnica").select("*").eq("id", 1).single());
    return { gym, tec };
  },
  async guardarConfigGym(v) { const c = await cliente(); ok(await c.from("config_gimnasio").update(v).eq("id", 1)); },
  async guardarConfigTec(v) {
    const c = await cliente();
    const r = ok(await c.from("config_tecnica").update(v).eq("id", 1).select());
    if (!r.length) throw new Error("Solo el técnico puede cambiar esta configuración");
  },

  async planes() { const c = await cliente(); return ok(await c.from("planes").select("*").order("id")); },
  async guardarPlan(p) {
    const c = await cliente(); const { id, ...resto } = p;
    ok(id ? await c.from("planes").update(resto).eq("id", id) : await c.from("planes").insert(resto));
  },

  async socios() {
    const c = await cliente();
    return ok(await c.from("v_socios_estado").select("*").order("apellido"));
  },
  async guardarSocio(s, pin) {
    const c = await cliente();
    // se sacan los campos calculados por la vista y los que no se tocan desde acá
    // (el vencimiento solo cambia cobrando; el número de socio lo pone la base)
    const { id, estado, dias_restantes, plan_nombre, pin_hash, creado_el, pin: _p,
      clases_por_periodo, clases_usadas, numero_socio, vence_el, ...resto } = s;
    let socioId = id;
    if (id) ok(await c.from("socios").update(resto).eq("id", id));
    else socioId = ok(await c.from("socios").insert(resto).select("id").single()).id;
    if (pin) ok(await c.rpc("set_pin", { p_socio: socioId, p_pin: pin }));
    return socioId;
  },
  async registrarPago(p) { const c = await cliente(); ok(await c.from("pagos").insert(p)); },
  async validarRecepcion(pinHash) {
    const c = await cliente();
    return ok(await c.rpc("validar_recepcion", { p_metodo: "pin", p_credencial: pinHash }));
  },

  async caja(mes) {
    const c = await cliente();
    const desde = mes + "-01"; const hasta = sumarDias(sumarDias(desde, 32).slice(0, 8) + "01", -1);
    return ok(await c.from("caja").select("*").gte("fecha", desde).lte("fecha", hasta)
      .order("fecha", { ascending: false }).order("id", { ascending: false }));
  },
  async agregarMovimiento(m) { const c = await cliente(); ok(await c.from("caja").insert(m)); },
  // No se borra: se anula con motivo (script 11). Si es una cuota, la base
  // anula también el cobro y le devuelve los días al socio.
  async anularMovimiento(id, motivo, quien) {
    const c = await cliente();
    ok(await c.rpc("anular_movimiento", { p_id: id, p_motivo: motivo, p_quien: quien || null }));
  },

  async accesosHoy() {
    const c = await cliente();
    const inicio = new Date(hoy() + "T00:00:00-03:00").toISOString();
    const filas = ok(await c.from("accesos").select("*, socios(nombre, apellido)")
      .gte("fecha_hora", inicio).order("fecha_hora", { ascending: false }));
    return filas.map(a => ({ ...a, nombre: a.socios ? `${a.socios.nombre} ${a.socios.apellido}` : "Tarjeta desconocida" }));
  },

  async rutinas(socioId) {
    const c = await cliente();
    const r = ok(await c.from("rutinas").select("*, rutina_ejercicios(*)").eq("socio_id", socioId).order("id", { ascending: false }));
    return r.map(x => ({ ...x, ejercicios: (x.rutina_ejercicios || []).sort((a, b) => a.orden - b.orden) }));
  },
  async guardarRutina(r) {
    const c = await cliente();
    let id = r.id;
    if (id) ok(await c.from("rutinas").update({ nombre: r.nombre }).eq("id", id));
    else {
      id = ok(await c.from("rutinas").insert({ socio_id: r.socio_id, nombre: r.nombre, activa: true }).select("id").single()).id;
      // rutina nueva: las anteriores quedan guardadas como "anteriores"
      ok(await c.from("rutinas").update({ activa: false }).eq("socio_id", r.socio_id).neq("id", id));
    }
    ok(await c.from("rutina_ejercicios").delete().eq("rutina_id", id));
    if (r.ejercicios.length) ok(await c.from("rutina_ejercicios").insert(
      r.ejercicios.map((e, i) => ({ ejercicio: e.ejercicio, series: e.series ?? null, repeticiones: e.repeticiones ?? null,
        peso: e.peso ?? null, ejercicio_ref: e.ejercicio_ref ?? null, dia: e.dia || 1, rutina_id: id, orden: i + 1 }))));
  },
  async borrarRutina(id) { const c = await cliente(); ok(await c.from("rutinas").delete().eq("id", id)); },

  // Último llavero desconocido que pasó por la puerta en los últimos 10 minutos
  async ultimoLlaveroNuevo() {
    const c = await cliente();
    const desde = new Date(Date.now() - 10 * 60000).toISOString();
    const r = ok(await c.from("accesos").select("credencial, fecha_hora").eq("resultado", "desconocido").eq("metodo", "nfc")
      .not("credencial", "is", null).gte("fecha_hora", desde).order("fecha_hora", { ascending: false }).limit(1));
    return r[0] || null;
  },
  async ejerciciosPersonalizados() {
    const c = await cliente();
    return ok(await c.from("ejercicios_personalizados").select("ref, nombre, oculto"));
  },
  async guardarEjercicioPersonalizado(ref, nombre, oculto) {
    const c = await cliente();
    ok(await c.from("ejercicios_personalizados").upsert({ ref, nombre: nombre || null, oculto: !!oculto }));
  },

  async exportar() {
    const c = await cliente(); const out = { exportado: new Date().toISOString() };
    for (const t of ["config_gimnasio", "config_tecnica", "planes", "socios", "pagos", "caja", "rutinas", "rutina_ejercicios", "accesos", "ejercicios_personalizados"])
      out[t] = ok(await c.from(t).select("*"));
    return out;
  },
};

// =====================================================================
// MEMORIA (caché) para que las pestañas abran al instante
// Idea: "mostrar lo que ya tengo y actualizar por detrás".
// - Si un dato está en memoria, se devuelve YA (sin esperar a internet).
// - Si además está "viejo" (pasó su tiempo de vida), se pide de nuevo por
//   detrás; cuando llega y es distinto, se avisa con el evento
//   "datos-nuevos" y la pantalla se vuelve a dibujar sola.
// - Lo que se GUARDA (cobros, socios, caja) va directo a la base, nunca
//   queda esperando en memoria. Después de guardar se borra de memoria lo
//   que cambió, así la próxima lectura trae lo real.
// =====================================================================
const VIDA = {                 // cuánto tiempo (ms) se considera "fresco" cada dato
  config: 10 * 60e3, planes: 10 * 60e3, ejerciciosPersonalizados: 10 * 60e3,
  rutinas: 60e3,
  socios: 0, accesosHoy: 0, caja: 0,   // datos vivos: se muestran de memoria pero se actualizan siempre
};
// qué lecturas quedan desactualizadas después de cada escritura
const INVALIDA = {
  guardarConfigGym: ["config"], guardarConfigTec: ["config"],
  guardarPlan: ["planes", "socios"],
  guardarSocio: ["socios"], cambiarActivo: ["socios"], borrarSocio: ["socios", "rutinas"], eliminarSocioDefinitivo: ["socios", "rutinas", "caja", "accesosHoy"],
  registrarPago: ["socios", "caja"],
  agregarMovimiento: ["caja"], anularMovimiento: ["caja", "socios"],
  guardarRutina: ["rutinas"], borrarRutina: ["rutinas"],
  cargarVencimiento: ["socios"], cerrarCargaInicial: ["socios", "config"],
  guardarEjercicioPersonalizado: ["ejerciciosPersonalizados"],
  validarRecepcion: ["accesosHoy"],
  login: ["*"], logout: ["*"], reiniciar: ["*"],
};

function conMemoria(base) {
  const memo = new Map();      // clave -> { t: cuándo llegó, v: valor, json: para comparar }
  const enCurso = new Map();   // clave -> promesa (no pedir dos veces lo mismo a la vez)
  let generacion = 0;          // sube cada vez que se guarda algo: una respuesta pedida ANTES de guardar se descarta
  const pedir = (clave, fn, args) => {
    if (enCurso.has(clave)) return enCurso.get(clave);
    const gen = generacion;
    const p = fn(...args).then(v => {
      if (gen !== generacion) return v;          // llegó tarde: ya se guardó algo después, no la guardo
      const json = JSON.stringify(v);
      const antes = memo.get(clave);
      memo.set(clave, { t: Date.now(), v, json });
      if (antes && antes.json !== json) window.dispatchEvent(new CustomEvent("datos-nuevos", { detail: clave }));
      return v;
    }).finally(() => enCurso.delete(clave));
    enCurso.set(clave, p);
    return p;
  };
  const borrar = nombres => {
    generacion++; enCurso.clear();
    for (const k of [...memo.keys()]) if (nombres.includes("*") || nombres.includes(k.split("|")[0])) memo.delete(k);
  };
  const envuelto = {};
  for (const [nombre, fn] of Object.entries(base)) {
    if (nombre in VIDA) {
      envuelto[nombre] = (...args) => {
        const clave = [nombre, ...args].join("|");
        const m = memo.get(clave);
        if (!m) return pedir(clave, fn, args);                     // primera vez: hay que esperar
        if (Date.now() - m.t >= VIDA[nombre]) pedir(clave, fn, args).catch(() => {});   // viejo: actualizar por detrás
        return Promise.resolve(structuredClone(m.v));               // copia, para que nadie la modifique
      };
    } else if (nombre in INVALIDA) {
      envuelto[nombre] = async (...args) => { const r = await fn(...args); borrar(INVALIDA[nombre]); return r; };
    } else envuelto[nombre] = fn;
  }
  // Para avisos en vivo (Realtime): marcar algo como viejo desde afuera
  envuelto.olvidar = (...nombres) => borrar(nombres);
  // Precarga: al arrancar se piden por detrás los datos de las pestañas
  envuelto.precargar = () => {
    const mes = hoy().slice(0, 7);
    [["socios"], ["planes"], ["accesosHoy"], ["caja", mes], ["ejerciciosPersonalizados"]]
      .forEach(([n, ...a]) => envuelto[n](...a).catch(() => {}));
  };
  return envuelto;
}

// En modo prueba todo está en el navegador (ya es instantáneo): sin memoria extra
export const datos = MODO === "nube" ? conMemoria(nube) : { ...demo, olvidar() {}, precargar() {} };
