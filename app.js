/* Academia Blackstars · app de gestión (PWA)
   Una sola página: el contenido cambia según la dirección (#/alumnas, #/caja...). */
'use strict';

// "Ver como": la administración mira la app con la sesión de otra persona del equipo, solo para mirar.
// Se guarda la sesión de la administración para volver a ella al salir.
let VER_COMO = null;
try { VER_COMO = JSON.parse(localStorage.getItem('bs-ver-como') || 'null'); } catch (e) { /* sin almacenamiento */ }
const guardarVerComo = (vc) => { VER_COMO = vc; try { if (vc) localStorage.setItem('bs-ver-como', JSON.stringify(vc)); else localStorage.removeItem('bs-ver-como'); } catch (e) { /* sin almacenamiento */ } };
// Lo único que se deja pasar mientras tanto, además de leer: la sesión, abrir documentos y consultas que no cambian nada
const VER_COMO_PASA = /\/auth\/v1\/(token|verify|logout\?scope=local)|\/storage\/v1\/object\/sign\/|rpc\/(destinatarias|equipo_sin_ficha|formulario_publico|escuela_registro_publico|mi_profesora|nombres_evento|es_caja_pilates|objetivo_codigo)/;

// Medidor de velocidad: se apunta cuánto tarda cada consulta a Supabase (Más › Velocidad, solo admin)
const TIEMPOS = [], PANTALLAS = [];   // consultas sueltas y pantallas completas (desde el toque hasta que se ve)
const medirFetch = async (url, opts) => {
  const t0 = performance.now();
  if (VER_COMO && opts && opts.method && !/^(GET|HEAD)$/i.test(opts.method) && !VER_COMO_PASA.test(String(url)))
    return new Response(JSON.stringify({ message: `Estás viendo la app como ${VER_COMO.nombre}: solo para mirar, no se puede cambiar nada.` }), { status: 403, headers: { 'Content-Type': 'application/json' } });
  // Si se cambia algo (guardar, cobrar, borrar), las vistas guardadas ya no valen
  if (opts && opts.method && !/^(GET|HEAD)$/i.test(opts.method) && !/\/auth\/v1\/token|rpc\/(destinatarias|equipo_sin_ficha|formulario_publico|escuela_registro_publico|mi_profesora|nombres_evento|es_caja_pilates|objetivo_codigo)/.test(String(url))) VISTAS.clear();
  // Ninguna consulta se queda esperando sin fin: a los 20 s se corta y sale "La conexión va muy lenta" (las subidas de archivos, no)
  const subida = /\/storage\/v1\/object\/(?!sign\/)/.test(String(url)) && opts && opts.method && !/^(GET|HEAD)$/i.test(opts.method);
  const corte = subida ? null : new AbortController(), reloj = corte && setTimeout(() => corte.abort(), 20000);
  if (corte && opts && opts.signal) opts.signal.addEventListener('abort', () => corte.abort());
  try { return await fetch(url, corte ? { ...opts, signal: corte.signal } : opts); }
  finally {
    clearTimeout(reloj);
    const u = new URL(typeof url === 'string' ? url : url.url, location.href);
    TIEMPOS.push({ que: u.pathname.replace(/^\/(rest|auth|storage|functions)\/v1\//, ''), ms: Math.round(performance.now() - t0), en: Date.now() });
    if (TIEMPOS.length > 80) TIEMPOS.shift();
  }
};
// Candado de la sesión dentro de la app (una cosa detrás de otra). El de la librería usa el del navegador y, al volver
// el móvil del segundo plano, podía quedarse cogido y dejar todas las consultas esperando sin fin. Este se suelta a los 25 s pase lo que pase.
let colaSesion = Promise.resolve();
function candadoSesion(nombre, espera, fn) {
  const antes = colaSesion, r = antes.then(() => fn());
  colaSesion = antes.then(() => Promise.race([r.catch(() => {}), new Promise((ok) => setTimeout(ok, 25000))]));
  return r;
}
const sb = supabase.createClient(window.BS_CONFIG.url, window.BS_CONFIG.key, {
  auth: { persistSession: true, autoRefreshToken: true, lock: candadoSesion }, global: { fetch: medirFetch }
});

const $app = document.getElementById('app');
const S = { usuario: null, perfil: null, permisos: {}, admin: false, nombres: {}, noLeidas: 0 };

const MODULOS = [
  ['alumnas', 'Alumnas'], ['profesoras', 'Profesoras'], ['clases', 'Clases'],
  ['inscripciones', 'Inscripciones'], ['incidencias', 'Incidencias'], ['normas', 'Normas'],
  ['caja', 'Caja'], ['eventos', 'Eventos'], ['formularios', 'Formularios'],
  ['escuelas_amigas', 'Escuelas amigas'], ['logros', 'Logros'], ['iniciativas', 'Iniciativas'], ['documentos', 'Documentos'], ['pilates', 'Pilates (clase privada)'], ['contabilidad', 'Contabilidad (pagos al equipo)'], ['limpieza', 'Limpieza (lista e inventario)'], ['limpieza_informe', 'Limpieza: recibir el informe'], ['agenda', 'Agenda (temas importantes)'], ['sorteos', 'Sorteo de entradas: apuntar'], ['sorteos_sortear', 'Sorteo de entradas: cerrar y sortear'], ['cuotas', 'Cuotas profesoras (precio por hora)'], ['escaleta', 'Escaleta de la gala'], ['entrada_gala', 'Entrada a la gala (check en la puerta)']
];
const DIAS = ['', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'];
const DIAS_C = ['L', 'M', 'X', 'J', 'V', 'S', 'D'];
const DIAS_ABR = ['', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];
const SEL_HOR = 'clase_horarios(dia_semana,hora_inicio,hora_fin)';
const METODOS = [['efectivo', 'Efectivo'], ['tarjeta', 'Tarjeta'], ['bizum', 'Bizum'], ['transferencia', 'Transferencia']];

/* ---------- utilidades ---------- */
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// Texto con formato sencillo: **negrita**, *cursiva* y __subrayado__ (primero se escapa, así no cuela HTML)
const conFormato = (v) => esc(v).replace(/\*\*([^\n]+?)\*\*/g, '<b>$1</b>').replace(/__([^\n]+?)__/g, '<u>$1</u>').replace(/\*([^\n*]+?)\*/g, '<i>$1</i>');
const eur = (v) => (Number(v) || 0).toLocaleString('es-ES', { minimumFractionDigits: 0, maximumFractionDigits: 2 }) + ' €';
const pad = (n) => String(n).padStart(2, '0');
const hoyISO = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const aFecha = (iso) => { const [y, m, d] = iso.split('-').map(Number); return new Date(y, m - 1, d); };
const fechaLarga = (iso) => aFecha(iso).toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long' });
const fechaCorta = (iso) => iso ? aFecha(iso.slice(0, 10)).toLocaleDateString('es-ES', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
const hora = (t) => t ? t.slice(0, 5) : '';
const diaISO = (d = new Date()) => ((d.getDay() + 6) % 7) + 1;
const iniciales = (n) => String(n || '?').trim().split(/\s+/).filter((w) => /^\p{L}/u.test(w)).slice(0, 2).map((w) => w[0]).join('').toUpperCase() || '?';
const edad = (iso) => { if (!iso) return null; const n = aFecha(iso), h = new Date(); let e = h.getFullYear() - n.getFullYear(); if (h < new Date(h.getFullYear(), n.getMonth(), n.getDate())) e--; return e; };
const toMin = (h) => { const [a, b] = String(h || '0:0').split(':').map(Number); return a * 60 + b; };
const horariosDe = (c) => (c.clase_horarios || []).slice().sort((a, b) => a.dia_semana - b.dia_semana || toMin(a.hora_inicio) - toMin(b.hora_inicio));
const ordenClase = (c) => { const h = horariosDe(c)[0]; return h ? h.dia_semana * 1440 + toMin(h.hora_inicio) : 99999; };
// "Lun y Mié · 17:00–18:00" (agrupa los días que comparten horario)
function textoHorario(c, largo = false) {
  const g = {};
  horariosDe(c).forEach((h) => { const k = `${hora(h.hora_inicio)}–${hora(h.hora_fin)}`; (g[k] = g[k] || []).push(h.dia_semana); });
  const n = largo ? DIAS : DIAS_ABR;
  const lista = (ds) => ds.length === 1 ? n[ds[0]] : ds.slice(0, -1).map((d) => n[d]).join(', ') + ' y ' + n[ds[ds.length - 1]];
  return Object.entries(g).map(([k, ds]) => `${lista(ds)} · ${k}`).join(' / ') || 'Sin horario';
}
const capital = (s) => s.charAt(0).toUpperCase() + s.slice(1);

function ico(nombre, t = 20) {
  const p = {
    coche: '<path d="M5 16V11l2-5h10l2 5v5H5z"/><path d="M3 16h18v2H3z"/><circle cx="8" cy="13.5" r="1"/><circle cx="16" cy="13.5" r="1"/>',
    ticket: '<path d="M3 8a2 2 0 0 0 0 4v0a2 2 0 0 0 0 4v2h18v-2a2 2 0 0 1 0-4 2 2 0 0 1 0-4V6H3z"/><path d="M14 6v2M14 11v2M14 16v2"/>',
    agenda: '<rect x="5" y="4" width="14" height="17" rx="2.5"/><path d="M9 4V3h6v1M9 10h6M9 14h6M9 18h3"/>',
    etiqueta: '<path d="M3 12V4h8l10 10-8 8z"/><circle cx="7.5" cy="8.5" r="1.3"/>',
    arriba: '<path d="M6 15l6-6 6 6"/>', abajo: '<path d="M6 9l6 6 6-6"/>',
    doc: '<path d="M7 3h7l5 5v13H7z"/><path d="M14 3v5h5M10 13h6M10 17h6"/>',
    subir: '<path d="M12 16V4M7 9l5-5 5 5"/><path d="M4 16v4h16v-4"/>',
    bajar: '<path d="M12 4v12M7 11l5 5 5-5"/><path d="M4 16v4h16v-4"/>',
    campana: '<path d="M6 16V11a6 6 0 0 1 12 0v5l2 2H4z"/><path d="M10 20a2 2 0 0 0 4 0"/>',
    idea: '<path d="M9 18h6M10 21h4"/><path d="M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2V16h5v-.1c0-.8.4-1.5 1-2A6 6 0 0 0 12 3z"/>',
    volver: '<path d="M15 5l-7 7 7 7"/>', sig: '<path d="M9 5l7 7-7 7"/>', mas: '<path d="M12 5v14M5 12h14"/>',
    casa: '<path d="M3 11l9-7 9 7"/><path d="M5 10v10h14V10"/>', clases: '<rect x="3" y="4" width="18" height="17" rx="3"/><path d="M3 9h18M8 2v4M16 2v4"/>',
    alumnas: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><circle cx="17.5" cy="9" r="2.5"/><path d="M16 14.2a5 5 0 0 1 6 4.8"/>',
    papelera: '<path d="M4 7h16M10 11v6M14 11v6"/><path d="M6 7l1 13h10l1-13M9 7V4h6v3"/>',
    candado: '<rect x="5" y="11" width="14" height="10" rx="2.5"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
    caja: '<rect x="2.5" y="6" width="19" height="13" rx="3"/><path d="M2.5 10h19"/><circle cx="16.5" cy="14.5" r="1.4"/>',
    puntos: '<circle cx="5" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="19" cy="12" r="1.6"/>',
    ojo: '<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
    lapiz: '<path d="M4 20l1-4L16.5 4.5a2.1 2.1 0 0 1 3 3L8 19z"/><path d="M14 7l3 3"/>',
    buscar: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/>', alerta: '<path d="M12 3l10 18H2z"/><path d="M12 10v5M12 18v.5"/>',
    evento: '<path d="M12 2l2.9 6.6 7.1.7-5.4 4.7 1.6 7-6.2-3.7-6.2 3.7 1.6-7L2 9.3l7.1-.7z"/>',
    normas: '<path d="M6 3h9l4 4v14H6z"/><path d="M9 11h7M9 15h7"/>', form: '<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 8h8M8 12h8M8 16h5"/>',
    escuela: '<path d="M3 21h18M5 21V9l7-5 7 5v12"/><path d="M10 21v-5h4v5"/>', llave: '<circle cx="8" cy="15" r="4"/><path d="M11 12l9-9M17 6l3 3"/>',
    insc: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M19 8v6M16 11h6"/>',
    profe: '<circle cx="12" cy="7" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>', salir: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="M16 17l5-5-5-5M21 12H9"/>',
    wa: '<path d="M3 21l1.7-5A8.5 8.5 0 1 1 8 19.4z"/>', copiar: '<rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h10"/>',
    trofeo: '<path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0z"/><path d="M7 6H4a3 3 0 0 0 3 4M17 6h3a3 3 0 0 1-3 4"/>',
    nota: '<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>', reloj: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    play: '<path d="M8 5v14l11-7z" fill="currentColor"/>', pausa: '<path d="M8 5v14M16 5v14"/>',
    euro: '<path d="M17 6.5A7 7 0 1 0 17 17.5"/><path d="M4 10h9M4 14h9"/>', check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
    limpia: '<path d="M5 9h14l-1.6 11H6.6z"/><path d="M8 9a4 4 0 0 1 8 0"/><path d="M18 3l.6 1.4L20 5l-1.4.6L18 7l-.6-1.4L16 5l1.4-.6z"/>'
  }[nombre] || '';
  return `<svg width="${t}" height="${t}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p}</svg>`;
}

function aviso(msg, error = false) {
  const el = document.getElementById('aviso');
  el.textContent = msg; el.className = 'ver' + (error ? ' error' : '');
  clearTimeout(aviso.t); aviso.t = setTimeout(() => { el.className = ''; }, error ? 4500 : 2200);
}
function traducirError(e) {
  const m = (e && (e.message || e.error_description)) || String(e);
  if (/coerce the result to a single JSON object|PGRST116/i.test(m)) return 'Esto ya no existe o no tienes acceso a ello.';
  if (/exclusion|conflicting key value violates exclusion/i.test(m)) return 'La sala ya está ocupada ese día a esa hora por otra clase.';
  if (/row-level security|permission denied/i.test(m)) return 'No tienes permiso para hacer esto.';
  if (/evento_coordinadoras/i.test(m) && /duplicate key/i.test(m)) return 'Esa persona ya coordina este evento.';
  if (/inscripcion_activa_unica|duplicate key/i.test(m)) return 'Ese registro ya existe.';
  if (/Invalid login credentials/i.test(m)) return 'Correo o contraseña incorrectos.';
  if (/hora_fin|check constraint/i.test(m)) return 'Revisa los datos: hay algún valor no válido (por ejemplo, la hora de fin antes que la de inicio).';
  if (/foreign key/i.test(m)) return 'No se puede: hay otros datos que dependen de este registro.';
  if (/PGRST205|Could not find the table|relation .* does not exist/i.test(m)) return 'Esta parte aún no está activada en la base de datos.';
  if (/Failed to fetch|NetworkError/i.test(m)) return 'Sin conexión. Inténtalo de nuevo.';
  if (/abort/i.test(m) || (e && e.name === 'AbortError')) return 'La conexión va muy lenta. Inténtalo de nuevo.';
  return m;
}
async function q(promesa) {
  const { data, error } = await promesa;
  if (error) throw error;
  return data;
}

/* ---------- permisos ---------- */
// La profesora de Pilates solo ve la caja de Pilates, aunque tenga encendido el permiso Caja (la base de datos tampoco le da la otra)
const soloCajaPilates = () => !S.admin && !!(S.permisos.pilates && S.permisos.pilates.puede_ver)
  && (S.cajaPilates === true || esProfesora(S.permisos) || !!S.permisos.pilates.solo_propias);
const puedeVer = (m) => S.admin || (!(m === 'caja' && soloCajaPilates()) && !!(S.permisos[m] && S.permisos[m].puede_ver));
// Las profesoras nunca dan altas ni bajas en clases (eso es de recepción y administración), aunque se les marque por error
const puedeEditar = (m) => S.admin || (!(m === 'inscripciones' && esProfesora(S.permisos)) && !(m === 'caja' && soloCajaPilates()) && !!(S.permisos[m] && S.permisos[m].puede_escribir));
// Dos cajas: la general (permiso Caja) y la de Pilates (permiso Pilates); la administración ve las dos
const veCajaPilates = () => S.admin || puedeVer('pilates');
const escribeCajaPilates = () => S.admin || puedeEditar('pilates');
const veAlgunaCaja = () => puedeVer('caja') || veCajaPilates();

async function cargarSesion() {
  const { data } = await sb.auth.getSession();
  S.usuario = data.session ? data.session.user : null;
  if (VER_COMO && (!S.usuario || S.usuario.id !== VER_COMO.perfil)) guardarVerComo(null);
  if (!S.usuario) return;
  // Las tres consultas a la vez (los nombres del equipo solo se usan si es la administración)
  const [perfil, permisos, ps, cajaPil] = await Promise.all([
    q(sb.from('perfiles').select('*').eq('id', S.usuario.id).maybeSingle()),
    q(sb.from('permisos').select('*').eq('perfil_id', S.usuario.id)),
    S.admin || !S.perfil ? intentar(() => q(sb.from('perfiles').select('id,nombre'))) : [],
    S.admin ? false : intentar(() => q(sb.rpc('es_caja_pilates')))   // ¿es la profesora de Pilates? (sin la 026, se deduce de sus permisos)
  ]);
  // Una persona borrada del equipo ya no puede entrar
  if (perfil && perfil.borrado_en) { await sb.auth.signOut(); S.usuario = null; S.perfil = null; S.permisos = {}; S.admin = false; return; }
  S.perfil = perfil; S.admin = !!(perfil && perfil.rol === 'admin' && perfil.activo);
  S.permisos = {}; (permisos || []).forEach((p) => { S.permisos[p.modulo] = p; });
  S.cajaPilates = cajaPil === true;
  S.cargadoEn = Date.now();
  S.nombres = {}; if (S.admin) ps.forEach((p) => { S.nombres[p.id] = p.nombre; });
  // Se guarda en el móvil para que la próxima vez la app abra sin esperar a Supabase
  try { localStorage.setItem('bs-sesion', JSON.stringify({ uid: S.usuario.id, perfil: S.perfil, permisos: S.permisos, nombres: S.nombres, cajaPilates: S.cajaPilates })); } catch (e) { /* sin almacenamiento */ }
}
// Abrir la app con lo guardado la última vez (permisos, nombre…); luego se comprueba por detrás
async function sesionGuardada() {
  try {
    const g = JSON.parse(localStorage.getItem('bs-sesion') || 'null'), { data } = await sb.auth.getSession();
    if (!g || !data.session || data.session.user.id !== g.uid || !g.perfil) return false;
    if (VER_COMO && data.session.user.id !== VER_COMO.perfil) guardarVerComo(null);
    S.usuario = data.session.user; S.perfil = g.perfil; S.permisos = g.permisos || {}; S.nombres = g.nombres || {}; S.cajaPilates = g.cajaPilates === true;
    S.admin = !!(g.perfil.rol === 'admin' && g.perfil.activo);
    return true;
  } catch (e) { return false; }
}

/* ---------- plantilla de pantalla ---------- */
function cabecera(titulo, { sub = '', volver = null, insignia = null } = {}) {
  const izq = volver
    ? `<button class="volver" data-volver="${esc(volver)}" aria-label="Volver">${ico('volver')}</button>`
    : `<img class="logo" src="icons/logo.png" alt="Blackstars">`;
  // Insignia: el papel (Admin, Gestión, Profesora…) arriba y el nombre de pila debajo (dos líneas cortas)
  const nombrePila = S.perfil ? esc(String(S.perfil.nombre).trim().split(/\s+/)[0]) : '';
  const rol = insignia != null ? esc(insignia) : !nombrePila ? (S.admin ? 'Admin' : '')
    : `<small>${S.admin ? 'Admin' : papel(S.permisos)}</small>${nombrePila}`;
  // En "Ver como…" la campana solo se enseña (no abre tus avisos)
  const campana = !S.usuario ? '' : insignia == null ? `<a class="campana ${S.noLeidas ? 'con' : ''}" id="campana" href="#/avisos" aria-label="Avisos">${ico('campana', 22)}<i></i></a>`
    : `<span class="campana" aria-hidden="true">${ico('campana', 22)}<i></i></span>`;
  return `<header class="cab">${izq}<div class="t"><div class="sup">Academia Blackstars</div><h1>${esc(titulo)}</h1>${sub ? `<div class="sub">${sub}</div>` : ''}</div><div class="cab-der">${campana}${rol && !(volver && campana && insignia == null) ? `<span class="insignia${insignia == null && nombrePila ? ' dos' : ''}">${rol}</span>` : ''}</div></header>`;
}
function navegacion(activa, ver = puedeVer) {
  const items = [['inicio', 'Inicio', 'casa', null], ['clases', 'Clases', 'clases', 'clases'], ['alumnas', 'Alumnas', 'alumnas', 'alumnas'], ['caja', 'Caja', 'caja', 'caja'], ['mas', 'Más', 'puntos', null]];
  return `<nav class="nav" aria-label="Navegación">${items.filter((i) => !i[3] || (i[0] === 'caja' && ver === puedeVer ? veAlgunaCaja() : ver(i[3]))).map((i) => `<a href="#/${i[0]}" class="${activa === i[0] ? 'on' : ''}">${ico(i[2], 22)}${i[1]}</a>`).join('')}</nav>`;
}
// Ojito en las contraseñas: mientras se mantiene pulsado se ve lo escrito; al soltar se oculta otra vez
function ojoClaves() {
  $app.querySelectorAll('input[type="password"]:not([data-ojo])').forEach((inp) => {
    inp.dataset.ojo = '1';
    const caja = document.createElement('div'); caja.className = 'clave-ojo';
    inp.parentNode.insertBefore(caja, inp); caja.appendChild(inp);
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'ojo-btn'; b.setAttribute('aria-label', 'Mantén pulsado para ver la contraseña'); b.innerHTML = ico('ojo', 22);
    caja.appendChild(b);
    const ver = (si) => { inp.type = si ? 'text' : 'password'; b.classList.toggle('on', si); };
    b.addEventListener('pointerdown', (ev) => { ev.preventDefault(); ver(true); });
    ['pointerup', 'pointerleave', 'pointercancel', 'blur'].forEach((t) => b.addEventListener(t, () => ver(false)));
    b.addEventListener('keydown', (ev) => { if (ev.key === ' ' || ev.key === 'Enter') { ev.preventDefault(); ver(true); } });
    b.addEventListener('keyup', () => ver(false));
    b.addEventListener('contextmenu', (ev) => ev.preventDefault());
  });
}
// Última vista de cada pantalla: al volver a ella se enseña al momento y se pone al día por detrás
const VISTAS = new Map();
function pintar(html, nav = null, botonMas = null) {
  // Si mientras cargaba se ha tocado otra pantalla, esta ya no se pinta (si no, taparía la nueva)
  if (S.rutaActual != null && location.hash !== S.rutaActual) return;
  $app.classList.remove('previa');
  $app.innerHTML = (VER_COMO ? `<div class="banda-vista">${ico('ojo', 18)}<span>Viendo como <b>${esc(VER_COMO.nombre)}</b> · solo mirar</span><button data-salir-ver-como>Salir</button></div>` : '') + html + (botonMas ? `<button class="mas-flotante" aria-label="Añadir" data-ir="${esc(botonMas)}">${ico('mas', 26)}</button>` : '') + (nav !== false ? navegacion(nav) : '');
  window.scrollTo(0, 0);
  if (/<form/.test(html)) FORMULARIOS.add(location.hash);
  ojoClaves();
  if (document.getElementById('campana')) actualizarCampana();
  if (nav !== false && !/<form|<input|<textarea|<select/.test(html)) { VISTAS.delete(location.hash); VISTAS.set(location.hash, $app.innerHTML); if (VISTAS.size > 30) VISTAS.delete(VISTAS.keys().next().value); }
}
// Punto de la campana: hay avisos sin leer
async function actualizarCampana() {
  try {
    const { count } = await sb.from('notificaciones').select('id', { count: 'exact', head: true }).is('leida_en', null);
    S.noLeidas = count || 0;
    const c = document.getElementById('campana'); if (c) c.classList.toggle('con', S.noLeidas > 0);
  } catch (e) { /* sin avisos todavía */ }
}
function fila({ href, ini, tit, det = '', der = '', iconoHtml = '' }) {
  return `<a class="fila" href="${esc(href)}">${iconoHtml || `<span class="ini">${esc(ini ?? iniciales(tit))}</span>`}<span class="txt"><div class="tit">${esc(tit)}</div>${det ? `<div class="det">${det}</div>` : ''}</span>${der}</a>`;
}
const vacio = (t) => `<div class="vacio">${t}</div>`;
const autorDe = (r) => S.admin && r && r.creado_por ? `<div class="autor">Registrado por ${esc(S.nombres[r.creado_por] || '¿?')} · ${fechaCorta(r.creado_en)}${r.modificado_por ? ` · Modificado por ${esc(S.nombres[r.modificado_por] || '¿?')} · ${fechaCorta(r.modificado_en)}` : ''}</div>` : '';
function sinPermiso() {
  pintar(cabecera('Sin acceso', { volver: '#/inicio' }) + `<main class="cont">${vacio('No tienes permiso para ver esta sección. Pídeselo a la administración.')}</main>`, 'mas');
}

/* ---------- formularios genéricos ---------- */
function campoHtml(c, valor) {
  if (c.tipo === 'html') return c.html;
  const id = 'f_' + c.k, v = valor ?? c.def ?? '';
  if (c.tipo === 'oculto') return `<input type="hidden" id="${id}" name="${c.k}" value="${esc(v)}">`;
  const req = c.req ? 'required' : '';
  let input;
  if (c.tipo === 'textarea') input = `<textarea id="${id}" name="${c.k}" ${req} ${c.formato ? 'data-con-formato' : ''} placeholder="${esc(c.ph || '')}">${esc(v)}</textarea>`
    + (c.formato ? '<div class="ayuda">Para negrita, cursiva o subrayado: selecciona las palabras y usa los botones que salen debajo.</div>' : '');
  else if (c.tipo === 'select') input = `<select id="${id}" name="${c.k}" ${req}>${c.vacio !== false ? `<option value="">${esc(c.vacio || '—')}</option>` : ''}${(c.opciones || []).map(([val, txt]) => `<option value="${esc(val)}" ${String(val) === String(v) ? 'selected' : ''}>${esc(txt)}</option>`).join('')}</select>`;
  else if (c.tipo === 'bool') return `<label class="check"><input type="checkbox" name="${c.k}" ${v === true || v === 'true' ? 'checked' : ''}><span>${esc(c.label)}</span></label>`;
  else {
    const tipo = { fecha: 'date', hora: 'time', numero: 'number', dinero: 'number', email: 'email', tel: 'tel' }[c.tipo] || 'text';
    const extra = c.tipo === 'dinero' ? 'step="0.01" min="0" inputmode="decimal"' : c.tipo === 'numero' ? 'step="any" inputmode="decimal"' : '';
    input = `<input id="${id}" name="${c.k}" type="${tipo}" value="${esc(tipo === 'time' ? hora(v) : v)}" ${req} ${extra} placeholder="${esc(c.ph || '')}">`;
  }
  return `<div class="campo"><label for="${id}">${esc(c.label)}${c.req ? ' *' : ''}</label>${input}${c.ayuda ? `<div class="ayuda">${esc(c.ayuda)}</div>` : ''}</div>`;
}
// Barra B I U justo debajo de lo seleccionado en un campo con formato (el menú de copiar y pegar del móvil sale encima)
const barraFormato = document.createElement('div');
barraFormato.className = 'barra-formato'; barraFormato.hidden = true; barraFormato.setAttribute('role', 'toolbar');
barraFormato.innerHTML = '<button type="button" class="b" data-formato="**" title="Negrita">B</button><button type="button" class="i" data-formato="*" title="Cursiva">I</button><button type="button" class="u" data-formato="__" title="Subrayado">U</button>';
document.body.appendChild(barraFormato);
let campoFormato = null;
// Dónde acaba la selección dentro del cuadro: se copia el texto en una caja invisible igual y se mide
function finSeleccion(ta) {
  const cs = getComputedStyle(ta), espejo = document.createElement('div');
  ['boxSizing', 'width', 'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft', 'borderTopWidth', 'borderRightWidth', 'borderBottomWidth', 'borderLeftWidth',
    'fontFamily', 'fontSize', 'fontWeight', 'lineHeight', 'letterSpacing', 'wordSpacing', 'textIndent'].forEach((k) => { espejo.style[k] = cs[k]; });
  Object.assign(espejo.style, { position: 'absolute', visibility: 'hidden', whiteSpace: 'pre-wrap', overflowWrap: 'break-word', top: '0', left: '-9999px' });
  espejo.textContent = ta.value.slice(0, ta.selectionEnd);
  const marca = document.createElement('span'); marca.textContent = '\u200b'; espejo.appendChild(marca);
  document.body.appendChild(espejo);
  const r = { top: marca.offsetTop + marca.offsetHeight - ta.scrollTop, left: marca.offsetLeft };
  espejo.remove(); return r;
}
const mirarFormato = () => {
  const ta = document.activeElement;
  if (ta && ta.matches && ta.matches('textarea[data-con-formato]')) campoFormato = ta;
  const hay = ta === campoFormato && ta && ta.selectionEnd > ta.selectionStart;
  barraFormato.hidden = !hay; if (!hay) return;
  const caja = ta.getBoundingClientRect(), p = finSeleccion(ta);
  const y = Math.min(Math.max(p.top, 0), caja.height) + 30;   // un poco más abajo, para dejar sitio a los tiradores azules
  const x = Math.max(caja.left, Math.min(caja.left + p.left - 80, caja.right - barraFormato.offsetWidth));
  barraFormato.style.top = (caja.top + window.scrollY + y) + 'px';
  barraFormato.style.left = (x + window.scrollX) + 'px';
};
document.addEventListener('selectionchange', mirarFormato);
document.addEventListener('scroll', (ev) => { if (ev.target === campoFormato) mirarFormato(); }, true);
window.addEventListener('resize', mirarFormato);
document.addEventListener('focusout', () => setTimeout(mirarFormato, 150));
barraFormato.addEventListener('pointerdown', (ev) => ev.preventDefault());   // que no se pierda la selección
barraFormato.addEventListener('click', (ev) => {
  const b = ev.target.closest('[data-formato]'), ta = campoFormato; if (!b || !ta) return;
  const m = b.dataset.formato, a = ta.selectionStart, z = ta.selectionEnd; if (z <= a) return;
  const sel = ta.value.slice(a, z);
  ta.setRangeText(m + sel + m, a, z);
  ta.focus(); ta.setSelectionRange(a + m.length, a + m.length + sel.length); mirarFormato();
});
function leerForm(form, campos) {
  const fd = new FormData(form), out = {};
  campos.forEach((c) => {
    if (c.tipo === 'html') return;
    if (c.tipo === 'bool') { out[c.k] = form.elements[c.k].checked; return; }
    let v = fd.get(c.k); v = v == null ? '' : String(v).trim();
    if (v === '') out[c.k] = null;
    else if (c.tipo === 'numero' || c.tipo === 'dinero') out[c.k] = Number(v.replace(',', '.'));
    else out[c.k] = v;
  });
  return out;
}

/* Pantalla de alta / edición reutilizable */
async function pantallaForm({ titulo, tabla, modulo, campos, id = null, volver, despues, valoresIniciales = {}, transformar = (d) => d, alGuardar = null }) {
  if (!puedeEditar(modulo)) return sinPermiso();
  let reg = null;
  if (id) reg = await q(sb.from(tabla).select('*').eq('id', id).single());
  const vals = Object.assign({}, valoresIniciales, reg || {});
  pintar(cabecera(titulo, { volver }) + `<main class="cont"><form class="form tarjeta" id="frm">${campos.map((c) => campoHtml(c, vals[c.k])).join('')}
    <button class="btn pri ancho" type="submit">Guardar</button>
    ${id && S.admin ? '<button class="btn peligro ancho" type="button" id="borrar">Borrar definitivamente</button>' : ''}
  </form>${autorDe(reg)}</main>`, false);
  const form = document.getElementById('frm');
  form.onsubmit = async (ev) => {
    ev.preventDefault();
    const btn = form.querySelector('[type=submit]'); btn.disabled = true;
    try {
      const datos = transformar(leerForm(form, campos), reg);
      const r = id
        ? await q(sb.from(tabla).update(datos).eq('id', id).select().single())
        : await q(sb.from(tabla).insert(datos).select().single());
      if (alGuardar) { try { await alGuardar(r); } catch (e2) { aviso(traducirError(e2), true); } }
      aviso('Guardado');
      location.hash = despues ? despues(r) : volver;
    } catch (e) { aviso(traducirError(e), true); btn.disabled = false; }
  };
  const b = document.getElementById('borrar');
  if (b) b.onclick = async () => {
    if (!confirm('¿Borrar definitivamente? No se puede deshacer.')) return;
    try { await q(sb.from(tabla).delete().eq('id', id)); aviso('Borrado'); location.hash = volver.replace(/\/[^/]+$/, '') || volver; }
    catch (e) { aviso(traducirError(e), true); }
  };
}

/* Opciones para desplegables */
async function opcionesProfesoras() { return (await q(sb.from('profesoras').select('id,nombre').eq('activa', true).order('nombre'))).map((p) => [p.id, p.nombre]); }
async function opcionesAlumnas() { return (await q(sb.from('alumnas').select('id,nombre,apellidos').eq('estado', 'activa').order('nombre'))).map((a) => [a.id, `${a.nombre} ${a.apellidos || ''}`.trim()]); }
async function opcionesClases(propias = true) {
  let r = sb.from('clases').select('id,nombre,' + SEL_HOR).eq('activa', true);
  if (propias) r = r.is('escuela_amiga_id', null);
  return (await q(r)).sort((a, b) => ordenClase(a) - ordenClase(b)).map((c) => [c.id, `${c.nombre} · ${textoHorario(c)}`]);
}
async function opcionesEscuelas() { return (await q(sb.from('escuelas_amigas').select('id,nombre').order('nombre'))).map((e) => [e.id, e.nombre]); }
const intentar = async (f) => { try { return await f(); } catch (e) { return []; } };

/* ======================================================================
   PANTALLAS
   ====================================================================== */

/* ---------- login ---------- */
function pantallaLogin() {
  $app.innerHTML = `<div class="login"><img class="logo-g" src="icons/logo.png" alt="Blackstars"><h1>Academia Blackstars</h1><p>Entra con tu correo y tu contraseña</p>
  <form class="form tarjeta" id="frm">
    <div class="campo"><label for="em">Correo</label><input id="em" type="email" autocomplete="username" required></div>
    <div class="campo"><label for="pw">Contraseña</label><input id="pw" type="password" autocomplete="current-password" required></div>
    <button class="btn pri ancho" type="submit">Entrar</button>
    <button class="btn sec ancho" type="button" id="olvido">He olvidado la contraseña</button>
  </form></div>`;
  ojoClaves();
  const form = document.getElementById('frm');
  form.onsubmit = async (ev) => {
    ev.preventDefault();
    const btn = form.querySelector('[type=submit]'); btn.disabled = true; btn.textContent = 'Entrando…';
    const { error } = await sb.auth.signInWithPassword({ email: form.em.value.trim(), password: form.pw.value });
    if (error) { aviso(traducirError(error), true); btn.disabled = false; btn.textContent = 'Entrar'; return; }
    await cargarSesion(); location.hash = '#/inicio'; router();
  };
  document.getElementById('olvido').onclick = async () => {
    const email = form.em.value.trim();
    if (!email) { aviso('Escribe primero tu correo', true); return; }
    const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: location.origin + location.pathname + '#/nueva-clave' });
    aviso(error ? traducirError(error) : 'Te hemos enviado un correo para cambiarla', !!error);
  };
}
function pantallaNuevaClave() {
  // Primera vez que entra con la contraseña que le dio la administración: tiene que poner la suya
  const primera = !!(S.usuario.user_metadata && S.usuario.user_metadata.cambiar_clave);
  pintar(cabecera(primera ? 'Crea tu contraseña' : 'Nueva contraseña', primera ? { sub: '¡Bienvenida a Blackstars!' } : { volver: '#/inicio' }) + `<main class="cont">
    ${primera ? '<div class="tarjeta"><p style="margin:0">Es tu primera vez en la app. Elige una contraseña tuya, que solo sepas tú. A partir de ahora entrarás con tu email y esta contraseña.</p></div>' : ''}
    <form class="form tarjeta" id="frm">
    <div class="campo"><label for="pw">Nueva contraseña</label><input id="pw" type="password" minlength="8" autocomplete="new-password" required><div class="ayuda">Mínimo 8 caracteres.</div></div>
    <button class="btn pri ancho">Guardar</button></form></main>`, false);
  document.getElementById('frm').onsubmit = async (ev) => {
    ev.preventDefault();
    const { data, error } = await sb.auth.updateUser({ password: ev.target.pw.value, data: { cambiar_clave: false } });
    if (error) aviso(traducirError(error), true); else { if (data && data.user) S.usuario = data.user; aviso('Contraseña guardada'); location.hash = '#/inicio'; router(); }
  };
}

/* ---------- inicio ---------- */
async function pantallaInicio(vista = null) {
  const hoy = hoyISO(), dia = diaISO();
  // vista = { profesora, permisos }: la administración ve el Inicio tal como lo vería esa profesora
  const ver = vista ? (m) => !!(vista.permisos[m] && vista.permisos[m].puede_ver) : puedeVer;
  const editar = vista ? (m) => !!(vista.permisos[m] && vista.permisos[m].puede_escribir) : puedeEditar;
  const profesora = vista ? esProfesora(vista.permisos) : !S.admin && esProfesora(S.permisos);
  // Todas las clases activas propias (a una profesora con "solo lo suyo" la base de datos solo le da las suyas).
  let consulta = sb.from('clases')
    .select('id,nombre,profesoras(nombre),inscripciones(count),' + SEL_HOR)
    .eq('activa', true).is('escuela_amiga_id', null).is('inscripciones.fecha_baja', null);   // solo cuenta las alumnas sin baja, igual que la lista de la clase
  if (vista && profesora) consulta = consulta.eq('profesora_id', vista.profesora.id);
  // Clases, Logros y Documentos se piden a la vez (antes iban una detrás de otra)
  const pLogros = profesora && ver('logros') ? (async () => {
    const yo = vista ? vista.profesora : await miProfesora();
    if (!yo) return null;
    const mes = mesDe();
    // Retos del mes con lo cumplido por ella, en una sola consulta
    const retos = await intentar(() => q(sb.from('logros_retos').select('id,logros_cumplidos(reto_id)').eq('mes', mes).eq('logros_cumplidos.profesora_id', yo.id)));
    const hechos = retos.flatMap((r) => r.logros_cumplidos || []);
    return { yo, mes, retos, hechos };
  })().catch(() => null) : null;
  const pAgenda = !vista && !profesora && ver('agenda') ? intentar(async () => { const { count } = await sb.from('agenda_temas').select('id', { count: 'exact', head: true }).eq('hecho', false); return count || 0; }) : null;
  const pDocs = vista ? null : intentar(async () => { const { count } = await sb.from('documentos').select('id', { count: 'exact', head: true }).eq('para_perfil', S.usuario.id).eq('estado', 'pendiente'); return count || 0; });
  const clases = ver('clases') ? await intentar(() => q(consulta)) : [];
  // Orden: empezando por la próxima clase de la semana (o la que está en curso).
  const ahora = new Date().toTimeString().slice(0, 5);
  const minutos = (h) => { const d = (h.dia_semana - dia + 7) % 7; return (d === 0 && hora(h.hora_fin) <= ahora ? 7 : d) * 1440 + toMin(hora(h.hora_inicio)); };
  // Cada clase se coloca según su próximo horario de la semana
  clases.forEach((c) => { c._h = horariosDe(c).sort((a, b) => minutos(a) - minutos(b))[0]; c._m = c._h ? minutos(c._h) : 1e9; });
  clases.sort((x, y) => x._m - y._m);
  const cuando = (c) => {
    const h = c._h; if (!h) return 'Sin horario';
    if (h.dia_semana === dia && hora(h.hora_fin) > ahora) return hora(h.hora_inicio) <= ahora ? 'Ahora' : 'Hoy';
    if (h.dia_semana === (dia % 7) + 1) return 'Mañana';
    return DIAS[h.dia_semana];
  };
  const n = clases.length;
  const tarjetas = clases.map((c, i) => {
    const alumnas = c.inscripciones && c.inscripciones[0] ? c.inscripciones[0].count : 0;
    const dias = [...new Set(horariosDe(c).map((h) => h.dia_semana))];
    const textoDias = dias.length ? (dias.length === 1 ? DIAS[dias[0]] : dias.slice(0, -1).map((d) => DIAS[d]).join(', ') + ' y ' + DIAS[dias[dias.length - 1]]) : 'Sin horario';
    return `<a class="clase-hero" href="${profesora && !vista ? `#/clases?abrir=${c.id}` : `#/clase/${c.id}`}">
    <div class="k"><span>${i === 0 ? 'Próxima clase · ' : ''}${cuando(c)}</span><span class="hora">${c._h ? hora(c._h.hora_inicio) : ''}</span></div>
    <h2>${esc(c.nombre)}</h2>
    <div class="ch-pie"><div class="ch-izq"><div class="ch-dias">${esc(textoDias)}</div><div class="ch-prof">Profesora ${esc(c.profesoras ? c.profesoras.nombre : 'sin asignar')}</div></div>
      <div class="ch-num"><span>Alumnas</span><b>${alumnas}</b></div></div></a>`;
  }).join('');
  const bloqueClases = !ver('clases') ? '' : n
    ? `<div class="slider"><div class="carrusel uno" id="carrusel">${tarjetas}</div>${n > 1 ? `<div class="puntos-slider" id="puntos">${clases.map((c, i) => `<i class="${i === 0 ? 'on' : ''}"></i>`).join('')}</div>` : ''}</div>`
    : `<div class="clase-hero vacia"><div class="k"><span>Clases</span></div><h2>Aún no hay clases</h2><div class="d">${editar('clases') ? 'Crea la primera y aparecerá aquí.' : 'Cuando tengas clases asignadas aparecerán aquí.'}</div>
       ${editar('clases') ? `<a class="btn-hero" href="#/clase/nueva">${ico('mas', 16)} Crear clase</a>` : ''}</div>`;
  // Barra de Logros de la profesora (su progreso del mes)
  let barraLogros = '';
  const lg = pLogros && await pLogros;
  if (lg) {
    const { yo, mes, retos, hechos } = lg, v = pct(hechos.length, retos.length * SEMANAS);
    barraLogros = `<a class="tarjeta logros-inicio" href="#/logros/profesora/${yo.id}"><div class="li-cab"><span><b>Mis logros</b> · ${nombreMes(mes)}</span><span class="li-pct">${v}%</span></div>${barra(v)}
      <div class="nota">${retos.length ? `${hechos.length} de ${retos.length * SEMANAS} conseguidos` : 'Aún no hay retos este mes'}</div></a>`;
  }
  // Tarjeta de Documentos: lo pendiente de firmar o leer, y el historial
  let tarjetaDocs = '';
  if (!vista) {
    const pend = await pDocs;
    tarjetaDocs = `<a class="mini-docs" href="#/documentos"><span class="ico-caja">${ico('doc', 22)}</span><b>Documentos</b><span>${pend ? `${pend} pendiente${pend === 1 ? '' : 's'}` : 'Subir y firmar'}</span>${pend ? `<span class="nv-n">${pend}</span>` : ''}</a>`;
  } else tarjetaDocs = `<span class="mini-docs"><span class="ico-caja">${ico('doc', 22)}</span><b>Documentos</b><span>Subir y firmar</span></span>`;
  // Estrellas: la profesora puntúa a sus alumnas desde el Inicio, sin pasar por la clase
  const tarjetaEstrellas = profesora && ver('logros') && editar('logros') ? `<${vista ? 'span' : 'a href="#/estrellas"'} class="mini-estrellas"><span class="ico-caja">${ico('evento', 22)}</span><b>Estrellas</b><span>Puntuar alumnas</span></${vista ? 'span' : 'a'}>` : '';
  // Pasar lista: la profesora marca quién vino a cada clase
  const tarjetaLista = profesora && ver('clases') ? `<${vista ? 'span' : 'a href="#/lista"'} class="mini-lista"><span class="ico-caja">${ico('check', 22)}</span><span class="ml-t"><b>Pasar lista</b><span>Marca quién vino a cada clase</span></span>${ico('sig', 18)}</${vista ? 'span' : 'a'}>` : '';
  // Bajas o sustitución de profesoras: atajo al formulario "Falta o cambio" (Horas del mes), solo administración y quien tenga Contabilidad (Adela); María no
  const tarjetaFaltas = !vista && puedeEditar('caja') && (S.admin || puedeVer('contabilidad')) ? `<div class="mini-lista mini-faltas"><div class="mf-cab"><span class="ico-caja">${ico('profe', 22)}</span><span class="ml-t"><b>Bajas o sustitución de profesoras</b><span>Quién falta, quién la cubre y sus horas</span></span></div>
    <div class="mf-bot"><a href="#/caja/cambio?desde=inicio">${ico('mas', 16)} Apuntar falta o cambio</a><a href="#/horas?desde=inicio">${ico('reloj', 16)} Horas de las profesoras</a></div></div>` : '';
  // Cuotas profesoras: precio por hora según las alumnas de la clase. Solo quien tenga el permiso (Raúl elige qué profesoras)
  const tarjetaCuotas = ver('cuotas') || (!vista && esProfePilates()) ? `<${vista ? 'span' : 'a href="#/cuotas?desde=inicio"'} class="mini-lista mini-cuotas"><span class="ico-caja">${ico('euro', 22)}</span><span class="ml-t"><b>${!vista && esProfePilates() ? 'Mi cuantía' : 'Cuotas profesoras'}</b><span>${!vista && esProfePilates() ? 'Lo que cobras por clase y la gasolina' : 'Lo que se cobra por hora según alumnas'}</span></span>${ico('sig', 18)}</${vista ? 'span' : 'a'}>` : '';
  const soloPil = !vista && !puedeVer('caja') && veCajaPilates();
  const tarjetaCaja = (vista ? ver('caja') : veAlgunaCaja()) ? `<a class="mini-caja" href="#/caja"><span class="ico-caja">${ico('caja', 22)}</span><b>${soloPil ? 'Caja de Pilates' : 'Caja'}</b><span>${soloPil ? 'Cobros y gastos' : 'Ingresos y gastos'}</span></a>` : '';
  const accesos = (profesora ? [
    ['iniciativas', '#/iniciativas', 'idea', 'Iniciativas', 'Propón una idea', false],
    ['alumnas', '#/alumnas', 'alumnas', 'Mis alumnas', 'Fichas y contacto', false],
    ['logros', '#/logros', 'trofeo', 'Logros', 'Mis retos y estrellas', false],
    ['incidencias', '#/incidencias', 'alerta', 'Incidencias', 'Ver y apuntar', false],
    ['eventos', '#/eventos', 'evento', 'Mis eventos', 'Próximos', false],
    ['normas', '#/normas', 'normas', 'Normas', 'Reglas de la escuela', false]
  ] : [
    ['agenda', '#/agenda', 'agenda', 'Agenda', 'Temas importantes', false],
    ['entrada_gala', '#/entrada', 'check', 'Entrada a la gala', 'Check en la puerta', false],
    ['sorteos', '#/sorteos', 'ticket', 'Sorteo de entradas', 'Orden y butacas', false],
    ['alumnas', '#/alumna/nueva', 'insc', 'Nueva alumna', 'Dar de alta', true],
    ['inscripciones', '#/inscripciones', 'clases', 'Inscripciones', 'Altas y bajas en clases', false],
    ['caja', `#/caja/nuevo?fecha=${hoy}`, 'euro', 'Movimiento', 'Ingreso o gasto', true],
    ['incidencias', '#/incidencias', 'alerta', 'Incidencias', 'Ver y apuntar', false],
    ['profesoras', '#/profesoras', 'profe', 'Profesoras', 'Equipo y clases', false],
    ['eventos', '#/eventos', 'evento', 'Eventos', 'Próximos', false],
    ['logros', '#/logros', 'trofeo', 'Logros', 'Retos y estrellas', false],
    ['iniciativas', '#/iniciativas', 'idea', 'Iniciativas', 'Ideas y propuestas', false],
    ['normas', '#/normas', 'normas', 'Normas', 'Reglas de la escuela', false],
    ['formularios', '#/formularios', 'form', 'Formularios', 'Enlaces por WhatsApp', false],
    ['escuelas_amigas', '#/escuelas', 'escuela', 'Escuela amiga', 'Clases y cuota', false],
    ['limpieza', '#/limpieza', 'limpia', 'Limpieza', 'Viernes, diario e inventario', false]
  ]).filter((x) => x[0] === '*' || (x[0] === 'sorteos' ? ver('sorteos') || ver('sorteos_sortear') : x[5] ? editar(x[0]) : ver(x[0])));
  const nAgenda = pAgenda ? +(await pAgenda) || 0 : 0;
  pintar((vista ? `<div class="banda-vista">${ico('ojo', 18)}<span>Vista de <b>${esc(vista.profesora.nombre)}</b>${vista.recomendada ? ' · permisos recomendados' : ''}</span><button data-ir="${vista.salir || '#/vista'}">Salir</button></div>` : '') + cabecera('Inicio', { sub: capital(fechaLarga(hoy)), insignia: vista ? (profesora ? 'Profesora' : vista.profesora.nombre.split(' ')[0]) : null }) + `<main class="cont">
    ${bloqueClases}
    ${barraLogros}
    ${tarjetaLista}
    ${tarjetaCuotas}
    ${tarjetaFaltas}
    <div class="minis">${tarjetaCaja}${tarjetaEstrellas}${tarjetaDocs}</div>
    ${accesos.length ? `<div class="seccion">Accesos rápidos</div><div class="accesos">${accesos.map((x) => `<a class="acceso${x[0] === 'agenda' ? ' acc-agenda' : ''}" href="${x[1]}"><span class="ico">${ico(x[2])}</span><b>${x[3]}</b><span>${x[4]}</span>${x[0] === 'agenda' && nAgenda ? `<span class="nv-n">${nAgenda}</span>` : ''}</a>`).join('')}</div>` : ''}
    ${(vista ? !Object.values(vista.permisos).some((p) => p.puede_ver) : !S.admin && !Object.values(S.permisos).some((p) => p.puede_ver)) ? vacio('Aún no tienes ningún módulo asignado. La administración te dará acceso.') : ''}
  </main>` + (vista ? navegacion('inicio', ver) : ''), vista ? false : 'inicio');
  const car = document.getElementById('carrusel'), puntos = document.getElementById('puntos');
  if (car && puntos) {
    const paso = () => car.clientWidth + 14;   // ancho de tarjeta + separación
    const actual = () => Math.round(car.scrollLeft / paso());
    car.addEventListener('scroll', () => { const k = actual(); puntos.querySelectorAll('i').forEach((p, j) => p.classList.toggle('on', j === k)); }, { passive: true });
    // Tocar un punto lleva a esa tarjeta
    puntos.querySelectorAll('i').forEach((p, j) => p.onclick = () => car.scrollTo({ left: j * paso(), behavior: 'smooth' }));
  }
}

/* Vista previa: la administración ve el Inicio como una profesora */
const PERMISOS_PROFE = { clases: 1, alumnas: 1, inscripciones: 1, incidencias: 2, normas: 1, eventos: 1, logros: 2, iniciativas: 2 };
async function pantallaVista(id) {
  if (!S.admin) return sinPermiso();
  if (!id) {
    const ps = await q(sb.from('profesoras').select('id,nombre,perfil_id').eq('activa', true).order('nombre'));
    return pintar(cabecera('Ver como profesora', { volver: '#/mas', sub: 'Así verá el Inicio cada una' }) + `<main class="cont">
      <div class="lista">${ps.map((p) => fila({ href: p.perfil_id ? `#/vista/p/${p.perfil_id}` : `#/vista/${p.id}`, tit: p.nombre, det: p.perfil_id ? 'Con usuario: ves toda la app como ella, solo para mirar' : 'Sin usuario aún: solo su Inicio, con los permisos recomendados', der: ico('sig') })).join('') || vacio('Aún no hay profesoras. Créalas en Más › Profesoras.')}</div>
      <p class="nota">Los permisos recomendados para una profesora son: ver sus clases, sus alumnas, normas y eventos; apuntar incidencias; Logros (dar estrellas) e Iniciativas (proponer ideas). Nunca Caja.</p>
    </main>`, 'mas');
  }
  if (id === 'p') return vistaPersona(location.hash.split('/')[3]);
  const profesora = await q(sb.from('profesoras').select('id,nombre,perfil_id').eq('id', id).single());
  const filas = profesora.perfil_id ? await q(sb.from('permisos').select('*').eq('perfil_id', profesora.perfil_id)) : [];
  const permisos = {}; filas.forEach((f) => { permisos[f.modulo] = f; });
  const recomendada = !filas.length;
  if (recomendada) Object.entries(PERMISOS_PROFE).forEach(([m, n]) => { permisos[m] = { puede_ver: true, puede_escribir: n > 1, solo_propias: true }; });
  return pantallaInicio({ profesora, permisos, recomendada });
}

// "Ver como": recorrer toda la app con la sesión de otra persona del equipo, sin poder cambiar nada
async function vistaPersona(perfilId) {
  if (!S.admin) return sinPermiso();
  const p = await q(sb.from('perfiles').select('id,nombre,rol,activo,borrado_en').eq('id', perfilId).single());
  const pila = String(p.nombre).trim().split(/\s+/)[0];
  const puede = p.activo && !p.borrado_en && p.rol !== 'admin' && p.id !== S.usuario.id;
  pintar(cabecera(`Ver como ${pila}`, { volver: `#/permisos?p=${p.id}` }) + `<main class="cont"><div class="tarjeta">
    <h2>${esc(p.nombre)}</h2>
    ${puede ? `<p class="nota" style="margin:8px 0 0">Vas a ver la app exactamente como la ve en su móvil: su Inicio, sus clases, sus alumnas, el menú Más… con sus permisos.</p>
    <p class="nota" style="margin:8px 0 0">Es solo para mirar: no podrás guardar, cobrar ni borrar nada en su nombre. Para volver a tu cuenta, toca <b>Salir</b> en la barra oscura de arriba.</p>` : `<p class="nota" style="margin:8px 0 0">${p.rol === 'admin' ? 'Tiene acceso completo: ve lo mismo que tú.' : 'Ahora no puede entrar en la app (está de baja).'}</p>`}</div>
    ${puede ? `<button class="btn pri ancho" id="entrar-vc">${ico('ojo')} Ver la app como ${esc(pila)}</button>` : ''}</main>`, false);
  const b = document.getElementById('entrar-vc');
  if (b) b.onclick = async () => {
    b.disabled = true; b.textContent = 'Entrando…';
    try { await entrarVerComo(p); }
    catch (e) { aviso(e.message || traducirError(e), true); b.disabled = false; b.textContent = `Ver la app como ${pila}`; }
  };
}
async function entrarVerComo(p) {
  const { data: s } = await sb.auth.getSession();
  if (!s.session) throw new Error('Vuelve a entrar en la app');
  const { data, error } = await sb.functions.invoke('ver-como', { body: { perfil_id: p.id } });
  if (error || !data || !data.ok) {
    let msg = 'No se pudo abrir su vista'; try { msg = (await error.context.json()).error || msg; } catch (e) { if (data && data.error) msg = data.error; }
    if (error && error.context && error.context.status === 404) msg = 'Falta activar esta opción en Supabase.';
    throw new Error(msg);
  }
  guardarVerComo({ perfil: p.id, nombre: String(p.nombre).trim().split(/\s+/)[0], volver: { access_token: s.session.access_token, refresh_token: s.session.refresh_token } });
  const { error: e2 } = await sb.auth.verifyOtp({ token_hash: data.token_hash, type: 'magiclink' });
  if (e2) { guardarVerComo(null); throw e2; }
  VISTAS.clear();
  await cargarSesion();
  if (location.hash === '#/inicio') router(); else location.hash = '#/inicio';
}
// Volver a la cuenta de la administración: se cierra solo esta sesión de la otra persona (en su móvil sigue dentro)
async function salirVerComo() {
  const vc = VER_COMO; if (!vc) return;
  try { await sb.auth.signOut({ scope: 'local' }); } catch (e) { /* da igual */ }
  guardarVerComo(null); VISTAS.clear();
  const { error } = await sb.auth.setSession(vc.volver);
  if (error) { S.usuario = null; aviso('Vuelve a entrar con tu correo y contraseña', true); location.hash = ''; return router(); }
  await cargarSesion();
  const h = `#/permisos?p=${vc.perfil}`;
  if (location.hash === h) router(); else location.hash = h;
}

/* ---------- equipo ---------- */
// Plantillas de permisos de un toque: [ver=1 / editar=2, solo lo suyo]
// "Solo lo suyo" en Iniciativas no hace a nadie profesora: recepción propone ideas y ve las suyas
// Papel que se enseña en la insignia: Profesora, Gestión (casi todo editable, o recepción con la caja abierta) o Equipo
const papel = (per) => esProfesora(per) ? 'Profesora'
  : MODULOS.filter(([m]) => !['documentos', 'pilates', 'contabilidad', 'limpieza', 'limpieza_informe', 'agenda', 'sorteos', 'sorteos_sortear', 'cuotas', 'escaleta', 'entrada_gala'].includes(m)).every(([m]) => per[m] && per[m].puede_escribir) ? 'Gestión'
  : per.caja && per.caja.puede_escribir ? 'Gestión' : 'Equipo';
const esProfesora = (permisos) => Object.entries(permisos).some(([m, p]) => p && p.solo_propias && m !== 'iniciativas');
const PLANTILLAS = {
  profesora: { nombre: 'Profesora', solo: true, mods: PERMISOS_PROFE },
  caja: { nombre: 'Caja y recepción', solo: false, soloEn: ['iniciativas'], mods: { caja: 2, alumnas: 2, inscripciones: 2, clases: 1, formularios: 1, normas: 1, eventos: 1, iniciativas: 2 } },
  // Documentos, Pilates, Contabilidad y Limpieza no van en ninguna plantilla: solo los da la administración a mano
  gestion: { nombre: 'Gestión', solo: false, mods: Object.fromEntries(MODULOS.filter(([m]) => !['documentos', 'pilates', 'contabilidad', 'limpieza', 'limpieza_informe', 'agenda', 'sorteos', 'sorteos_sortear', 'cuotas', 'escaleta', 'entrada_gala'].includes(m)).map(([m]) => [m, 2])) }
};
const filasPlantilla = (t, perfil_id) => Object.entries(t.mods).map(([m, n]) => ({ ...(perfil_id ? { perfil_id } : {}), modulo: m, puede_ver: true, puede_escribir: n > 1, solo_propias: t.solo || (t.soloEn || []).includes(m) }));
function resumenPersona(p, filas) {
  if (p.rol === 'admin') return { tipo: 'Administración total', chip: '<span class="chip oro">Todo</span>' };
  if (!p.activo) return { tipo: 'De baja · no puede entrar', chip: '<span class="chip no">De baja</span>' };
  if (!filas.length) return { tipo: 'Sin permisos todavía', chip: '<span class="chip gris">Nada</span>' };
  const ver = filas.filter((f) => f.puede_ver).length, ed = filas.filter((f) => f.puede_escribir).length;
  const caja = filas.find((f) => f.modulo === 'caja');
  const tipo = esProfesora(Object.fromEntries(filas.map((f) => [f.modulo, f]))) ? 'Profesora · solo lo suyo' : `Gestión · ${ver} de ${MODULOS.length} secciones`;
  return { tipo, chip: caja ? `<span class="chip ${caja.puede_escribir ? 'ok' : 'mor'}">Caja ${caja.puede_escribir ? 'abierta' : 'solo ver'}</span>` : ed ? '' : '<span class="chip gris">Solo ver</span>' };
}
async function pantallaEquipo() {
  if (!S.admin) return sinPermiso();
  const [todos, per, profs] = await Promise.all([q(sb.from('perfiles').select('*').order('nombre')), q(sb.from('permisos').select('*')),
    intentar(() => q(sb.from('profesoras').select('id,nombre,perfil_id').eq('activa', true).is('perfil_id', null).order('nombre')))]);
  const de = (id) => per.filter((f) => f.perfil_id === id);
  const ps = todos.filter((p) => !p.borrado_en);   // las personas borradas ya no salen (su nombre sigue en lo que apuntaron)
  ps.sort((a, b) => (b.rol === 'admin') - (a.rol === 'admin') || a.nombre.localeCompare(b.nombre, 'es'));
  pintar(cabecera('Equipo', { volver: '#/mas', sub: 'Todas las personas con acceso' }) + `<main class="cont">
    <div class="lista">${ps.map((p) => { const r = resumenPersona(p, de(p.id)), yo = p.id === S.usuario.id;
      return fila({ href: yo ? '#/equipo' : `#/permisos?p=${p.id}`, tit: p.nombre + (yo ? ' (tú)' : ''), det: esc(r.tipo), der: `<span class="chips">${r.chip}</span>` }); }).join('')}</div>
    ${profs.length ? `<div class="seccion">Profesoras sin acceso a la app</div>
    <div class="lista">${profs.map((x) => fila({ href: `#/acceso?prof=${x.id}`, tit: x.nombre, det: 'Aún no puede entrar', der: '<span class="chip oro">Darle acceso</span>' })).join('')}</div>` : ''}
    <button class="btn pri ancho" data-ir="#/acceso">${ico('mas')} Añadir persona</button>
  </main>`, 'mas');
}

// Dar acceso a una persona: se crea su usuario desde la app (servicio crear-acceso)
async function formAcceso(params) {
  if (!S.admin) return sinPermiso();
  const prof = params.get('prof') ? await q(sb.from('profesoras').select('id,nombre,email,telefono').eq('id', params.get('prof')).single()) : null;
  const clave = 'Blackstars-' + String(Math.floor(1000 + Math.random() * 9000));
  pintar(cabecera(prof ? 'Darle acceso' : 'Añadir persona', { volver: '#/equipo', sub: prof ? esc(prof.nombre) : 'Entrará con su email y contraseña' }) + `<main class="cont"><form class="form tarjeta" id="frm">
    ${campoHtml({ k: 'nombre', label: 'Nombre', req: true }, prof ? prof.nombre : '')}
    ${campoHtml({ k: 'email', label: 'Email', tipo: 'email', req: true, ph: 'nombre@gmail.com' }, prof ? prof.email : '')}
    ${campoHtml({ k: 'clave', label: 'Contraseña provisional', req: true, ayuda: 'Solo sirve para la primera vez: al entrar, la app le pide crear la suya.' }, clave)}
    ${campoHtml({ k: 'plantilla', label: 'Permisos', tipo: 'select', req: true, opciones: Object.entries(PLANTILLAS).map(([k, t]) => [k, t.nombre]) }, prof ? 'profesora' : 'gestion')}
    ${prof ? `<button class="btn sec ancho" type="button" id="guardar-ficha">Guardar cambios sin dar acceso</button>` : ''}
    <button class="btn pri ancho" type="submit">Dar acceso</button></form>
    ${prof ? `<button class="btn peligro ancho" type="button" id="borrar-ficha">${ico('papelera', 18)} Borrar esta profesora</button>
    <p class="nota">Si sobra (por ejemplo, una de prueba). Sus clases se quedan, sin profesora.</p>` : ''}</main>`, false);
  const bf = document.getElementById('borrar-ficha');
  if (bf) bf.onclick = async () => {
    if (!confirm(`¿Borrar a ${prof.nombre} de Profesoras?\n\nNo se puede deshacer.`)) return;
    bf.disabled = true;
    try { await q(sb.from('profesoras').delete().eq('id', prof.id)); aviso('Profesora borrada'); location.hash = '#/equipo'; }
    catch (e) { aviso(traducirError(e), true); bf.disabled = false; }
  };
  const form = document.getElementById('frm');
  // Guarda nombre y email en su ficha de profesora, para darle acceso más adelante
  const gf = document.getElementById('guardar-ficha');
  if (gf) gf.onclick = async () => {
    const fn = form.elements.nombre, fe = form.elements.email;
    if (!fn.reportValidity() || !fe.reportValidity()) return;
    gf.disabled = true;
    try {
      await q(sb.from('profesoras').update({ nombre: fn.value.trim(), email: fe.value.trim() || null }).eq('id', prof.id));
      prof.nombre = fn.value.trim(); prof.email = fe.value.trim();
      aviso('Datos guardados. Puedes darle acceso cuando quieras.');
    } catch (e) { aviso(traducirError(e), true); }
    gf.disabled = false;
  };
  form.onsubmit = async (ev) => {
    ev.preventDefault();
    const d = leerForm(form, [{ k: 'nombre' }, { k: 'email' }, { k: 'clave' }, { k: 'plantilla' }]), t = PLANTILLAS[d.plantilla];
    const btn = form.querySelector('[type=submit]'); btn.disabled = true; btn.textContent = 'Creando…';
    try {
      const { data, error } = await sb.functions.invoke('crear-acceso', { body: { nombre: d.nombre, email: d.email, clave: d.clave, profesora_id: prof ? prof.id : null,
        permisos: filasPlantilla(t) } });
      if (error || !data || !data.ok) {
        let msg = 'No se pudo dar acceso'; try { msg = (await error.context.json()).error || msg; } catch (e) { if (data && data.error) msg = data.error; }
        throw new Error(msg);
      }
      const url = location.origin + location.pathname;
      const texto = `Hola ${d.nombre.split(' ')[0]}, ya tienes acceso a la app de Academia Blackstars.\n\nEntra en: ${url}\nEmail: ${d.email}\nContraseña provisional: ${d.clave}\n\nAl entrar la primera vez te pedirá crear tu propia contraseña. Te recomiendo añadirla a la pantalla de inicio del móvil y activar los avisos en la campana.`;
      const tel = prof && prof.telefono ? prof.telefono.replace(/\D/g, '') : '';
      pintar(cabecera('¡Acceso creado!', { volver: '#/equipo' }) + `<main class="cont"><div class="tarjeta"><h2>${esc(d.nombre)} ya puede entrar</h2>
        <p class="nota" style="margin:8px 0 0">Mándale estos datos. Tiene los permisos de "${esc(t.nombre)}"; puedes cambiarlos en Equipo.</p>
        <pre class="msj-acceso">${esc(texto)}</pre></div>
        <a class="btn verde ancho" href="https://wa.me/${tel ? (tel.length === 9 ? '34' + tel : tel) : ''}?text=${encodeURIComponent(texto)}" target="_blank" rel="noopener">Enviar por WhatsApp</a>
        <button class="btn sec ancho" id="copiar">Copiar mensaje</button>
        <button class="btn sec ancho" data-ir="#/permisos?p=${data.id}">Ver sus permisos</button></main>`, 'mas');
      document.getElementById('copiar').onclick = async () => { try { await navigator.clipboard.writeText(texto); aviso('Copiado'); } catch (e) { aviso('No se pudo copiar', true); } };
    } catch (e) { aviso(e.message || traducirError(e), true); btn.disabled = false; btn.textContent = 'Dar acceso'; }
  };
}

/* ---------- cuotas profesoras ---------- */
// Tramos de precio por hora según las alumnas de la clase (nota de Raúl, diciembre 2026)
const CUOTAS = [
  { de: 6, a: 9, eur: 8 },
  { de: 10, a: 10, eur: 10 },
  { de: 11, a: 14, eur: 12 },
  { de: 15, a: null, eur: 15 }
];
// Cuantía de Pilates (Arantxa): por clase según alumnas, sin contar clases con grupos unidos, + gasolina por día
const CUOTA_PILATES = { minimo: 13, alto: 15, normal: 12, gasolina: 4 };
// La profesora de Pilates ve su cuantía sin necesitar el permiso de cuotas
const esProfePilates = () => !S.admin && S.cajaPilates === true;
async function pantallaCuotas(params) {
  if (!puedeVer('cuotas') && !esProfePilates()) return sinPermiso();
  const esPil = esProfePilates(), verPil = S.admin || esPil || puedeVer('pilates'), verGen = !esPil;
  const P = CUOTA_PILATES;
  const bloquePil = !verPil ? '' : `${verGen ? '<div class="seccion">Pilates · Arantxa</div>' : ''}
    <div class="cu-hero cu-pil"><span class="cu-k">${ico('euro', 16)} Pilates</span><h2>Lo que cobras por cada clase, según las alumnas que vienen</h2></div>
    <div class="cu-lista">
      <div class="cu-fila"><span class="cu-izq"><span class="cu-num">≤${P.minimo - 1}</span><span class="cu-txt"><b>Hasta ${P.minimo - 1} alumnas</b><span class="cu-barra"><i style="width:${Math.round(P.normal / P.alto * 100)}%"></i></span></span></span>
        <span class="cu-eur"><b>${P.normal} €</b><small>/ clase</small></span></div>
      <div class="cu-fila n4"><span class="cu-izq"><span class="cu-num">${P.minimo}+</span><span class="cu-txt"><b>${P.minimo} alumnas o más</b><span class="cu-barra"><i style="width:100%"></i></span></span></span>
        <span class="cu-eur"><b>${P.alto} €</b><small>/ clase</small></span></div>
    </div>
    <div class="cu-aviso">${ico('alerta', 20)}<span><b>Grupos unidos no cuentan</b>Si se juntan dos grupos en una misma clase, las alumnas no se suman para llegar a ${P.minimo}.</span></div>
    <div class="cu-gas"><span class="cu-gas-i">${ico('coche', 22)}</span><span class="cu-txt"><b>Extra de gasolina</b><span>Por cada día que vengas a dar clase</span></span><span class="cu-eur"><b>${P.gasolina} €</b><small>/ día</small></span></div>`;
  const volver = params && params.get('desde') === 'inicio' ? '#/inicio' : volverDe('cuotas');
  const max = CUOTAS[CUOTAS.length - 1].eur;
  const tramo = (t) => t.a == null ? `${t.de} alumnas o más` : t.a === t.de ? `${t.de} alumnas` : `De ${t.de} a ${t.a} alumnas`;
  // La administración ve quién tiene el acceso (se cambia en Equipo y permisos)
  let quien = '';
  if (S.admin) {
    const filas = await intentar(() => q(sb.from('permisos').select('perfil_id').eq('modulo', 'cuotas').eq('puede_ver', true))) || [];
    const ids = filas.map((f) => f.perfil_id);
    const ps = ids.length ? await intentar(() => q(sb.from('perfiles').select('id,nombre').in('id', ids).order('nombre'))) || [] : [];
    quien = `<div class="seccion">Quién lo ve</div>
    <div class="tarjeta cu-quien"><p class="cu-pie" style="margin:0 0 10px">Tú siempre. Además:</p>
      ${ps.length ? `<div class="cu-chips">${ps.map((p) => `<a class="chip mor" href="#/permisos?p=${p.id}">${esc(p.nombre)}</a>`).join('')}</div>` : '<p class="cu-pie" style="margin:0">Nadie más todavía.</p>'}
      <a class="btn sec ancho" href="#/equipo" style="margin-top:12px">${ico('alumnas', 18)} Dar o quitar en Equipo y permisos</a>
      <p class="cu-pie" style="margin:8px 0 0">En la ficha de cada persona, enciende el ojo de "Cuotas profesoras".</p></div>`;
  }
  pintar(cabecera(esPil ? 'Mi cuantía' : 'Cuotas profesoras', { volver }) + `<main class="cont">
    ${esPil ? bloquePil : ''}
    ${verGen ? `<div class="cu-hero"><span class="cu-k">${ico('euro', 16)} Nuevas cuotas</span><h2>Lo que se cobra por hora según las alumnas de la clase</h2></div>
    <div class="cu-lista">${CUOTAS.map((t, i) => `<div class="cu-fila n${i + 1}">
      <span class="cu-izq"><span class="cu-num">${t.a == null ? `${t.de}+` : t.a === t.de ? t.de : `${t.de}–${t.a}`}</span><span class="cu-txt"><b>${tramo(t)}</b><span class="cu-barra"><i style="width:${Math.round(t.eur / max * 100)}%"></i></span></span></span>
      <span class="cu-eur"><b>${t.eur} €</b><small>/ hora</small></span></div>`).join('')}</div>
    <p class="cu-pie">Cuentan las alumnas apuntadas a la clase.</p>` : ''}
    ${!esPil ? bloquePil : ''}
    ${quien}
  </main>`, 'inicio');
}

/* ---------- más ---------- */
// Recepción y gestión tienen todo en los accesos del Inicio: en Más solo queda su ficha y la contraseña
const EN_INICIO = ['*', 'cuotas', 'agenda', 'sorteos', 'limpieza', 'logros', 'eventos', 'profesoras', 'incidencias', 'inscripciones', 'formularios', 'escuelas_amigas'];
// Las profesoras tienen Documentos, Logros, Eventos e Incidencias en el Inicio; Inscripciones no lo ven
const EN_INICIO_PROFE = ['*', 'cuotas', 'logros', 'eventos', 'incidencias', 'inscripciones'];
// La administración también: en Más solo su ficha, Ver como profesora, Equipo y permisos y la contraseña
const enMas = (m) => !(!S.admin && esProfesora(S.permisos) ? EN_INICIO_PROFE : EN_INICIO).includes(m);
const volverDe = (m) => enMas(m) ? '#/mas' : '#/inicio';
// Velocidad: lo que han tardado las últimas consultas (para saber si el freno está en Supabase o en el móvil)
function pantallaVelocidad() {
  if (!S.admin) return sinPermiso();
  const l = TIEMPOS.filter((t) => !/notificaciones/.test(t.que)), ms = l.map((t) => t.ms).sort((a, b) => a - b);
  const media = ms.length ? Math.round(ms.reduce((a, b) => a + b, 0) / ms.length) : 0, mediana = ms.length ? ms[Math.floor(ms.length / 2)] : 0;
  const lentas = l.slice().sort((a, b) => b.ms - a.ms).slice(0, 12);
  const pms = PANTALLAS.map((p) => p.ms).sort((a, b) => a - b), pMed = pms.length ? pms[Math.floor(pms.length / 2)] : 0;
  const pLentas = PANTALLAS.slice().sort((a, b) => b.ms - a.ms).slice(0, 8);
  pintar(cabecera('Velocidad', { volver: '#/mas', sub: 'Últimas consultas a Supabase' }) + `<main class="cont">
    <div class="mens-total"><span><small>Tiempo normal por pantalla</small><b>${pMed} ms</b><em>Desde que tocas hasta que se ve · ${pms.length} pantallas</em></span><b class="mens-eur">${(pMed / 1000).toFixed(2)} s</b></div>
    <div class="mens-total"><span><small>Tiempo normal por consulta</small><b>${mediana} ms</b><em>Media ${media} ms · ${ms.length} consultas</em></span><b class="mens-eur">${(mediana / 1000).toFixed(2)} s</b></div>
    <p class="nota">Usa la app un rato (Clases, Caja, Alumnas…) y vuelve aquí. Por debajo de 300 ms va bien; si pasa de 1000 ms, el freno está en Supabase o en la conexión.</p>
    <div class="seccion">Pantallas más lentas</div>
    <div class="tarjeta">${pLentas.map((t) => `<div class="mov"><span class="txt"><span class="tit">${esc(t.que)}</span><span class="det">${new Date(t.en).toLocaleTimeString('es-ES')}</span></span><b class="${t.ms > 2000 ? 'out' : t.ms > 700 ? '' : 'in'}">${t.ms} ms</b></div>`).join('') || vacio('Todavía no hay pantallas medidas.')}</div>
    <div class="seccion">Consultas más lentas</div>
    <div class="tarjeta">${lentas.map((t) => `<div class="mov"><span class="txt"><span class="tit">${esc(t.que.split('?')[0])}</span><span class="det">${new Date(t.en).toLocaleTimeString('es-ES')}</span></span><b class="${t.ms > 1000 ? 'out' : t.ms > 300 ? '' : 'in'}">${t.ms} ms</b></div>`).join('') || vacio('Todavía no hay consultas. Muévete por la app y vuelve.')}</div>
  </main>`, 'mas');
}
function pantallaMas() {
  const items = [
    ['logros', '#/logros', 'trofeo', 'Logros', 'Retos del mes y estrellas de alumnas'],
    // Iniciativas y Normas están en los accesos rápidos del Inicio
    ['*', '#/documentos', 'doc', 'Documentos', 'Enviar, firmar y devolver'],
    ['eventos', '#/eventos', 'evento', 'Eventos', 'Talleres, shows y fiestas'],
    ['profesoras', '#/profesoras', 'profe', 'Profesoras', 'Equipo y clases asignadas'],
    ['incidencias', '#/incidencias', 'alerta', 'Incidencias', 'Lo que pasa en clase'],
    ['inscripciones', '#/inscripciones', 'insc', 'Inscripciones', 'Altas y bajas en clases'],
    ['formularios', '#/formularios', 'form', 'Formularios', 'Enlaces para alumnas y respuestas'],
    ['escuelas_amigas', '#/escuelas', 'escuela', 'Escuelas amigas', 'Clases externas, cuota y coincidencias']
  ].filter((i) => (i[0] === '*' || puedeVer(i[0])) && enMas(i[0]));
  const ic = (n) => `<span class="ini">${ico(n)}</span>`;
  // Tu ficha: al pulsar, tus datos personales (DNI, cuenta, tallas...), que solo ves tú y la administración
  pintar(cabecera('Más', { sub: 'Todo lo demás, a un toque' }) + `<main class="cont">
    <a class="tarjeta mi-ficha" href="#/mis-datos"><span class="ini-g">${esc(iniciales(S.perfil && S.perfil.nombre))}</span>
      <span class="txt"><b>${esc(S.perfil ? S.perfil.nombre : '')}</b><span>${S.admin ? 'Administración · acceso completo' : esc(S.usuario.email)}</span><span class="mf-pie">${ico('llave', 14)} Mi ficha · DNI, cuenta y tallas</span></span>${ico('sig', 22)}</a>
    <div class="lista">${items.map((i) => fila({ href: i[1], tit: i[3], det: i[4], iconoHtml: ic(i[2]), der: ico('sig') })).join('')}
    ${S.admin ? fila({ href: '#/vista', tit: 'Ver como profesora', det: 'Mira la app tal como la ve cada profesora', iconoHtml: ic('ojo'), der: '<span class="chip oro">Solo admin</span>' }) : ''}
    ${S.admin ? fila({ href: '#/velocidad', tit: 'Velocidad', det: 'Cuánto tarda la app en traer los datos', iconoHtml: ic('idea'), der: '<span class="chip oro">Solo admin</span>' }) : ''}
    ${S.admin ? fila({ href: '#/equipo', tit: 'Equipo y permisos', det: 'Todas las personas y lo que puede ver cada una', iconoHtml: ic('alumnas'), der: '<span class="chip oro">Solo admin</span>' }) : ''}
    ${fila({ href: '#/nueva-clave', tit: 'Cambiar mi contraseña', iconoHtml: ic('llave'), der: ico('sig') })}
    </div>
    <button class="btn sec ancho" id="salir">${ico('salir')} Cerrar sesión</button>
  </main>`, 'mas');
  document.getElementById('salir').onclick = async () => { if (VER_COMO) return salirVerComo(); await sb.auth.signOut(); S.usuario = null; location.hash = ''; router(); };
}

/* ---------- clases ---------- */
/* Editor de horarios: cada fila = días (L M X J V S D) + hora de inicio y fin. */
function editorHorarios(horarios) {
  // Agrupa los horarios guardados por franja horaria para mostrarlos como filas con varios días
  const g = {};
  (horarios || []).forEach((h) => { const k = hora(h.hora_inicio) + '-' + hora(h.hora_fin); (g[k] = g[k] || { ini: hora(h.hora_inicio), fin: hora(h.hora_fin), dias: [] }).dias.push(h.dia_semana); });
  const filas = Object.values(g);
  if (!filas.length) filas.push({ ini: '', fin: '', dias: [] });
  return `<div class="campo"><label>Días y horario *</label><div id="horarios" class="horarios">${filas.map(filaHorario).join('')}</div>
    <button type="button" class="btn sec" id="otroHorario">${ico('mas')} Añadir otro horario</button>
    <div class="ayuda">Marca todos los días que tienen el mismo horario. Si un día tiene otra hora, añade otro horario. Si son grupos distintos (con otras alumnas), crea otra clase.</div></div>`;
}
function filaHorario(f) {
  return `<div class="horario"><div class="dias-sel">${DIAS_C.map((d, i) => `<button type="button" data-dia="${i + 1}" class="${f.dias.includes(i + 1) ? 'on' : ''}" aria-pressed="${f.dias.includes(i + 1)}" aria-label="${DIAS[i + 1]}">${d}</button>`).join('')}</div>
    <div class="horas"><label>De<input type="time" class="h-ini" value="${esc(f.ini)}"></label><label>a<input type="time" class="h-fin" value="${esc(f.fin)}"></label></div>
    <button type="button" class="quitar-h">Quitar este horario</button></div>`;
}
function activarEditorHorarios() {
  const cont = document.getElementById('horarios');
  cont.addEventListener('click', (ev) => {
    const d = ev.target.closest('[data-dia]');
    if (d) { d.classList.toggle('on'); d.setAttribute('aria-pressed', d.classList.contains('on')); return; }
    const x = ev.target.closest('.quitar-h');
    if (x && cont.children.length > 1) x.closest('.horario').remove();
  });
  document.getElementById('otroHorario').onclick = () => cont.insertAdjacentHTML('beforeend', filaHorario({ ini: '', fin: '', dias: [] }));
}
function leerHorarios() {
  const out = [];
  for (const el of document.querySelectorAll('#horarios .horario')) {
    const dias = [...el.querySelectorAll('[data-dia].on')].map((b) => +b.dataset.dia);
    const ini = el.querySelector('.h-ini').value, fin = el.querySelector('.h-fin').value;
    if (!dias.length && !ini && !fin) continue;
    if (!dias.length) throw new Error('Marca al menos un día en cada horario.');
    if (!ini || !fin) throw new Error('Pon la hora de inicio y de fin de cada horario.');
    if (fin <= ini) throw new Error('La hora de fin tiene que ser después de la de inicio.');
    dias.forEach((d) => out.push({ dia_semana: d, hora_inicio: ini, hora_fin: fin }));
  }
  if (!out.length) throw new Error('Marca al menos un día y su horario.');
  return out;
}

/* Alta / edición de una clase (propia o de escuela amiga) */
async function formClase(id, escuela = null) {
  if (!puedeEditar('clases')) return sinPermiso();
  const reg = id ? await q(sb.from('clases').select('*,' + SEL_HOR).eq('id', id).single()) : null;
  escuela = escuela || (reg && reg.escuela_amiga_id);
  const profes = escuela ? [] : await intentar(opcionesProfesoras);
  const conPrivada = !escuela && S.admin && (await clasesPrivadas(), S.privadasOk);
  const campos = escuela
    ? [{ k: 'nombre', label: 'Nombre de la clase', req: true }, { k: 'profesora_externa', label: 'Su profesora' }, { k: 'alumnas_externas', label: 'Número de alumnas', tipo: 'numero' }, { k: 'activa', label: 'Clase activa', tipo: 'bool', def: true }]
    : [{ k: 'nombre', label: 'Nombre de la clase', req: true, ph: 'STARSDANCE' }, { k: 'nivel', label: 'Nivel', ph: 'Iniciación' },
       { k: 'profesora_id', label: 'Profesora', tipo: 'select', opciones: profes, vacio: profes.length ? 'Sin asignar' : 'Aún no hay profesoras',
         ayuda: profes.length ? '' : 'Primero da de alta a las profesoras en Más › Profesoras.' },
       ...(conPrivada ? [{ k: 'privada', label: 'Clase privada (Pilates): solo la veis tú, quien tenga el permiso Pilates y su profesora', tipo: 'bool' }] : []),
       { k: 'activa', label: 'Clase activa', tipo: 'bool', def: true }];
  const volver = id ? `#/clase/${id}` : escuela ? `#/escuela/${escuela}` : '#/clases';
  const vals = Object.assign({}, reg || {});
  pintar(cabecera(id ? 'Editar clase' : escuela ? 'Nueva clase externa' : 'Nueva clase', { volver }) + `<main class="cont"><form class="form tarjeta" id="frm">
    ${campoHtml(campos[0], vals.nombre)}
    ${editorHorarios(reg ? reg.clase_horarios : [])}
    ${campos.slice(1).map((c) => campoHtml(c, vals[c.k])).join('')}
    ${!escuela && !profes.length && puedeEditar('profesoras') ? `<a class="btn sec" href="#/profesora/nueva">${ico('mas')} Añadir profesora</a>` : ''}
    <button class="btn pri ancho" type="submit">Guardar</button>
    ${id && S.admin ? `<a class="btn peligro ancho" href="#/clase/${id}/borrar">Borrar clase</a>` : ''}
  </form>${autorDe(reg)}</main>`, false);
  activarEditorHorarios();
  const form = document.getElementById('frm');
  form.onsubmit = async (ev) => {
    ev.preventDefault();
    const btn = form.querySelector('[type=submit]');
    let horarios;
    try { horarios = leerHorarios(); } catch (e) { aviso(e.message, true); return; }
    btn.disabled = true;
    const datos = leerForm(form, campos);
    if (escuela) Object.assign(datos, { escuela_amiga_id: escuela, profesora_id: null });
    // Copia del primer horario en la clase (columnas antiguas); la sala ya no se usa: hay una sola.
    Object.assign(datos, { dia_semana: horarios[0].dia_semana, hora_inicio: horarios[0].hora_inicio, hora_fin: horarios[0].hora_fin, sala: null });
    let claseId = id;
    try {
      if (id) await q(sb.from('clases').update(datos).eq('id', id));
      else claseId = (await q(sb.from('clases').insert(datos).select('id').single())).id;
      try { await guardarHorarios(claseId, horarios); }
      catch (e) { if (!id) await sb.from('clases').delete().eq('id', claseId); throw e; }
      aviso('Guardado'); location.hash = escuela && !id ? `#/escuela/${escuela}` : `#/clase/${claseId}`;
    } catch (e) { aviso(traducirError(e), true); btn.disabled = false; }
  };
}

// Cambia los horarios de una clase; si alguno choca con otra clase, deja los que tenía
async function guardarHorarios(claseId, horarios) {
  const antes = await q(sb.from('clase_horarios').select('dia_semana,hora_inicio,hora_fin').eq('clase_id', claseId));
  await q(sb.from('clase_horarios').delete().eq('clase_id', claseId));
  try { await q(sb.from('clase_horarios').insert(horarios.map((h) => ({ clase_id: claseId, ...h })))); }
  catch (e) { if (antes.length) await sb.from('clase_horarios').insert(antes.map((h) => ({ clase_id: claseId, ...h }))); throw e; }
}

async function pantallaClases(params) {
  if (!puedeVer('clases')) return sinPermiso();
  if (!S.admin && esProfesora(S.permisos)) return pantallaMisClases(params);
  const f = params.get('f') || 'propias';
  // Horas de este mes de cada clase (quien lleva la caja): las da su profesora, salvo faltas y cambios. Todo a la vez.
  const mesH = hoyISO().slice(0, 7), [ym, mm] = mesH.split('-').map(Number), finH = `${mm === 12 ? ym + 1 : ym}-${pad(mm === 12 ? 1 : mm + 1)}-01`;
  const [clases, privadas, horas, cobros] = await Promise.all([q(sb.from('clases').select('id,nombre,activa,escuela_amiga_id,profesora_externa,profesoras(nombre),escuelas_amigas(nombre),inscripciones(count),' + SEL_HOR).is('inscripciones.fecha_baja', null)), clasesPrivadas(),
    f === 'propias' && puedeVer('caja') ? intentar(async () => horasPorClase(calcularHoras(mesH, await datosHoras(mesH)))) : {},
    // Lo cobrado este mes en las clases privadas (Pilates); la base de datos solo deja verlo a quien le toca
    f === 'propias' ? intentar(() => q(sb.from('caja').select('clase_id,importe').eq('tipo', 'ingreso').gte('fecha', mesH + '-01').lt('fecha', finH).not('clase_id', 'is', null))) : []]);
  const lista = clases.filter((c) => f === 'propias' ? !c.escuela_amiga_id && c.activa : f === 'amigas' ? c.escuela_amiga_id && c.activa : !c.activa)
    .sort((a, b) => ordenClase(a) - ordenClase(b));
  const cobrado = {}; cobros.forEach((x) => { if (privadas.has(x.clase_id)) cobrado[x.clase_id] = (cobrado[x.clase_id] || 0) + +x.importe; });
  const veCobros = S.admin || puedeVer('pilates');
  const tarjeta = (c) => {
    const n = c.inscripciones && c.inscripciones[0] ? c.inscripciones[0].count : 0;
    const quien = c.escuela_amiga_id ? `${esc(c.escuelas_amigas ? c.escuelas_amigas.nombre : '')}${c.profesora_externa ? ' · ' + esc(c.profesora_externa) : ''}` : (c.profesoras ? 'Prof. ' + esc(c.profesoras.nombre) : 'Sin profesora');
    return `<a class="tarjeta-clase ${c.escuela_amiga_id ? 'externa' : ''}" href="#/clase/${c.id}">
      <div class="tc-cab"><h2>${esc(c.nombre)}${privadas.has(c.id) ? ` <span class="candado" title="Clase privada">${ico('candado', 16)}</span>` : ''}</h2>${c.escuela_amiga_id ? '<span class="chip oro">Externa</span>' : `<span class="chip mor">${n} ${n === 1 ? 'alumna' : 'alumnas'}</span>`}</div>
      <div class="tc-hor">${ico('clases', 16)} ${esc(textoHorario(c))}</div>
      <div class="tc-pie"><span>${quien}</span>${privadas.has(c.id) && veCobros ? `<b class="tc-cobrado">${eur(cobrado[c.id] || 0)}</b>` : ''}${horas[c.id] ? `<span class="tc-horas">${horasTxt(horas[c.id].min)} este mes</span>` : ''}${ico('sig', 18)}</div>
      ${horas[c.id] && horas[c.id].otras.length ? `<div class="tc-cubre">${horas[c.id].otras.map((o) => esc(o)).join(' · ')}</div>` : ''}</a>`;
  };
  // Las clases privadas (Pilates) van juntas en una tarjeta: al pulsarla se abren sus clases; arriba, la suma de lo cobrado este mes
  const priv = lista.filter((c) => privadas.has(c.id)), nPriv = priv.reduce((t, c) => t + (c.inscripciones && c.inscripciones[0] ? c.inscripciones[0].count : 0), 0);
  const tarjetas = lista.filter((c) => !privadas.has(c.id)).map(tarjeta).join('') + (priv.length ? `<details class="grupo-clases"${lista.length === priv.length ? ' open' : ''}><summary class="tarjeta-clase privada">
      <div class="tc-cab"><h2>Pilates <span class="candado" title="Clases privadas">${ico('candado', 16)}</span></h2><span class="chip mor">${nPriv} ${nPriv === 1 ? 'alumna' : 'alumnas'}</span></div>
      <div class="tc-pie"><span>${priv.length} clase${priv.length === 1 ? '' : 's'}</span>${veCobros ? `<b class="tc-cobrado">${eur(priv.reduce((t, c) => t + (cobrado[c.id] || 0), 0))} este mes</b>` : ''}<span class="gc-flecha">${ico('sig', 18)}</span></div></summary>
      <div class="gc-clases">${priv.map(tarjeta).join('')}</div></details>` : '');
  const titulo = S.admin || !(S.permisos.clases && S.permisos.clases.solo_propias) ? 'Clases' : 'Mis clases';
  pintar(cabecera(titulo, { sub: `${lista.length} ${f === 'inactivas' ? 'inactivas' : (lista.length === 1 ? 'activa' : 'activas')}` }) + `<main class="cont">
    ${titulo === 'Clases' ? `<div class="filtros">${[['propias', 'Nuestras'], ['amigas', 'Escuela amiga'], ['inactivas', 'Inactivas']].map(([k, t]) => `<button data-ir="#/clases?f=${k}" class="${f === k ? 'on' : ''}">${t}</button>`).join('')}</div>` : ''}
    ${f === 'propias' && puedeVer('caja') ? `<a class="tarjeta horas-enlace" href="#/horas?mes=${mesH}"><span><small>Horas de las profesoras · ${nombreMes(mesH + '-01')}</small><b>${horasTxt(Object.values(horas).reduce((t, h) => t + h.min, 0))}</b></span><span class="he-mas">Faltas, cambios y festivos ${ico('sig', 16)}</span></a>` : ''}
    <div class="lista">${tarjetas || vacio(titulo === 'Mis clases' ? 'Todavía no tienes clases asignadas.' : 'No hay clases todavía.' + (puedeEditar('clases') ? ' Pulsa + para crear la primera.' : ''))}</div></main>`,
    'clases', puedeEditar('clases') && f === 'propias' ? '#/clase/nueva' : null);
}
// Una profesora ve sus clases desplegadas en la misma pantalla de Clases (sin pantalla aparte)
async function pantallaMisClases(params) {
  const abrir = params.get('abrir'), mes = mesDe();
  const [clases, est, inc] = await Promise.all([
    q(sb.from('clases').select('id,nombre,nivel,sala,activa,escuela_amiga_id,privada,profesoras(nombre),inscripciones(count),' + SEL_HOR).eq('activa', true).is('escuela_amiga_id', null).is('inscripciones.fecha_baja', null)),
    puedeVer('logros') ? intentar(() => q(sb.from('logros_estrellas').select('clase_id,esfuerzo,tareas,actitud').eq('mes', mes))) : [],
    puedeVer('incidencias') ? intentar(() => q(sb.from('incidencias').select('id,fecha,descripcion,clase_id,alumnas(nombre,apellidos)').not('clase_id', 'is', null).order('fecha', { ascending: false }).limit(60))) : []
  ]);
  clases.sort((a, b) => ordenClase(a) - ordenClase(b));
  // Pilates (clase privada) tiene su propia pantalla, con los cobros
  if (abrir && clases.some((c) => c.id === abrir && c.privada)) return cambiarSinApilar(`#/clase/${abrir}`);
  const tarjeta = (c) => {
    const n = c.inscripciones && c.inscripciones[0] ? c.inscripciones[0].count : 0;
    if (c.privada) return `<a class="tarjeta-clase" href="#/clase/${c.id}"><div class="tc-cab"><h2>${esc(c.nombre)} <span class="candado">${ico('candado', 16)}</span></h2><span class="chip mor">${n} ${n === 1 ? 'alumna' : 'alumnas'}</span></div>
      <div class="tc-hor">${ico('clases', 16)} ${esc(textoHorario(c))}</div><div class="tc-pie"><span>Alumnas y cobros</span>${ico('sig', 18)}</div></a>`;
    const media = pct(est.filter((e) => e.clase_id === c.id).reduce((t, e) => t + totalEstrellas(e), 0), n * MAX_ALUMNA);
    const suyas = inc.filter((x) => x.clase_id === c.id).slice(0, 3);
    return `<details class="clase-plegable" id="cl-${c.id}"${abrir === c.id || clases.length === 1 ? ' open' : ''}><summary class="tarjeta-clase">
      <div class="tc-cab"><h2>${esc(c.nombre)}</h2><span class="chip mor">${n} ${n === 1 ? 'alumna' : 'alumnas'}</span></div>
      <div class="tc-hor">${ico('clases', 16)} ${esc(textoHorario(c))}</div>
      <div class="tc-pie"><span>${c.profesoras ? 'Prof. ' + esc(c.profesoras.nombre) : 'Sin profesora'}</span><span class="cp-flecha">${ico('abajo', 18)}</span></div></summary>
      <div class="cp-cuerpo">
        <dl class="datos">
          <dt>Horario</dt><dd>${horariosDe(c).map((h) => `${DIAS[h.dia_semana]} ${hora(h.hora_inicio)}–${hora(h.hora_fin)}`).join('<br>') || '—'}</dd>
          <dt>Nivel</dt><dd>${esc(c.nivel || '—')}</dd>${c.sala ? `<dt>Sala</dt><dd>${esc(c.sala)}</dd>` : ''}
          <dt>Alumnas</dt><dd>${n}</dd>
        </dl>
        ${puedeVer('logros') ? `<div class="cp-bloque"><div class="cp-tit"><span>Estrellas de ${esc(nombreMes(mes))}</span><b>${media}%</b></div>${barra(media)}</div>` : ''}
        ${puedeVer('incidencias') ? `<div class="cp-bloque"><div class="cp-tit"><span>Últimas incidencias</span></div>
          ${suyas.map((x) => `<div class="cp-inc"><small>${fechaCorta(x.fecha)}${x.alumnas ? ' · ' + esc(x.alumnas.nombre + ' ' + (x.alumnas.apellidos || '')) : ''}</small>${esc(x.descripcion)}</div>`).join('') || '<div class="nota">Ninguna apuntada.</div>'}</div>` : ''}
        ${c.privada ? '' : `<a class="btn pri" href="#/lista?c=${c.id}">${ico('check')} Pasar lista</a>`}
      </div></details>`;
  };
  pintar(cabecera('Mis clases', { sub: `${clases.length} ${clases.length === 1 ? 'clase' : 'clases'} · toca una para ver su información` }) + `<main class="cont">
    <div class="lista">${clases.map(tarjeta).join('') || vacio('Todavía no tienes clases asignadas.')}</div></main>`, 'clases');
  // Al abrir una, se cierran las demás
  $app.querySelectorAll('details.clase-plegable').forEach((d) => d.addEventListener('toggle', () => {
    if (d.open) $app.querySelectorAll('details.clase-plegable[open]').forEach((o) => { if (o !== d) o.open = false; });
  }));
  if (abrir) { const d = document.getElementById('cl-' + abrir); if (d) d.scrollIntoView({ block: 'start' }); }
}
async function pantallaClase(id) {
  if (!puedeVer('clases')) return sinPermiso();

  // Una profesora solo ve la información de la clase: sus alumnas ya están en la pestaña Alumnas
  const soloInfo = !S.admin && esProfesora(S.permisos);
  // La clase y sus alumnas a la vez (si resulta ser privada, la lista se descarta y va en su bloque)
  const [c, ins0] = await Promise.all([q(sb.from('clases').select('*,profesoras(nombre),escuelas_amigas(id,nombre),inscripciones(count),' + SEL_HOR).eq('id', id).is('inscripciones.fecha_baja', null).single()),
    puedeVer('inscripciones') && !soloInfo ? intentar(() => q(sb.from('inscripciones').select('id,fecha_alta,alumnas(id,nombre,apellidos,telefono,cuota)').eq('clase_id', id).is('fecha_baja', null))) : []]);
  if (soloInfo && !c.privada) return cambiarSinApilar(`#/clases?abrir=${id}`);   // la profesora la ve desplegada en Clases
  const nAlumnas = c.inscripciones && c.inscripciones[0] ? c.inscripciones[0].count : 0;
  const ins = c.privada ? [] : ins0;
  const privada = c.privada ? await bloquePrivada(c) : null;
  ins.sort((a, b) => (a.alumnas.nombre || '').localeCompare(b.alumnas.nombre || '', 'es'));
  pintar(cabecera(c.nombre, { volver: c.escuela_amiga_id ? `#/escuela/${c.escuela_amiga_id}` : '#/clases', sub: esc(textoHorario(c, true)) }) + `<main class="cont">
    <div class="tarjeta"><dl class="datos">
      <dt>Horario</dt><dd>${horariosDe(c).map((h) => `${DIAS[h.dia_semana]} ${hora(h.hora_inicio)}–${hora(h.hora_fin)}`).join('<br>') || '—'}</dd>
      ${c.escuela_amiga_id ? `<dt>Escuela</dt><dd>${esc(c.escuelas_amigas.nombre)}</dd><dt>Profesora</dt><dd>${esc(c.profesora_externa || '—')}</dd><dt>Alumnas</dt><dd>${c.alumnas_externas ?? '—'}</dd>`
        : `<dt>Profesora</dt><dd>${esc(c.profesoras ? c.profesoras.nombre : 'Sin asignar')}</dd><dt>Nivel</dt><dd>${esc(c.nivel || '—')}</dd>${soloInfo && !c.privada ? `<dt>Alumnas</dt><dd>${nAlumnas}</dd>` : ''}`}
      <dt>Estado</dt><dd>${c.activa ? '<span class="chip ok">Activa</span>' : '<span class="chip gris">Inactiva</span>'}${c.privada ? ` <span class="chip oro">${ico('candado', 14)} Privada</span>` : ''}</dd>
    </dl></div>
    ${puedeEditar('clases') ? `<a class="btn sec" href="#/clase/${id}/editar">${ico('lapiz')} Editar clase</a>` : ''}
    ${!c.escuela_amiga_id ? `<a class="btn sec" href="#/lista?c=${id}">${ico('check')} Pasar lista</a>` : ''}
    ${!c.escuela_amiga_id && puedeVer('logros') ? `<a class="btn ${soloInfo ? 'pri' : 'sec'}" href="#/logros/clase/${id}">${ico('trofeo')} ${puedeEditar('logros') ? 'Dar estrellas' : 'Ver estrellas'}</a>` : ''}
    ${privada ? privada.html : ''}
    ${!c.escuela_amiga_id && !c.privada && !soloInfo && puedeVer('inscripciones') ? `<div class="seccion">Alumnas (${ins.length})</div>
      <div class="lista">${ins.map((i) => fila({ href: `#/alumna/${i.alumnas.id}`, tit: `${i.alumnas.nombre} ${i.alumnas.apellidos || ''}`, det: 'Desde ' + fechaCorta(i.fecha_alta), der: (i.alumnas.cuota === 'media' ? '<span class="chip oro">½ mes</span>' : '') + (puedeEditar('inscripciones') ? `<button class="ins-editar" data-ir="#/inscripcion/${i.id}?clase=${id}" aria-label="Corregir fechas">${ico('lapiz', 18)}</button>` : '') })).join('') || vacio('Nadie inscrita todavía.')}</div>
      ${puedeEditar('inscripciones') ? `<a class="btn pri" href="#/inscripcion/nueva?clase=${id}">${ico('mas')} Inscribir alumna</a>` : ''}` : ''}
    ${S.admin ? `<a class="btn peligro" href="#/clase/${id}/borrar">${ico('papelera', 18)} Borrar clase</a>` : ''}
    ${autorDe(c)}
  </main>`, 'clases', c.privada && gestionaPrivada() ? `#/clase/${id}/apuntar` : null);
  if (privada) privada.activar();
}

/* ---------- clase privada (Pilates) ---------- */
// Su profesora (con el permiso Pilates) apunta alumnas con ficha corta y cobra el mes en efectivo; el cobro entra en la caja.
// La clase, sus alumnas y sus cobros solo los ven la administración, quien tenga el permiso Pilates y su profesora (migración 020).
const CUOTA_MES = 30;   // mensualidad de baile, mes completo (para el cupón del objetivo extra)
const PRECIOS_PRIVADA = [['completo', 'Completo', 30], ['medio', 'Medio', 20]];
// "Otro": la profesora escribe a mano lo que ha cobrado si no es ninguna de las dos tarifas
const tipoCobroPrivada = (p) => /medio mes/i.test(p.concepto) ? 'Medio' : +p.importe === PRECIOS_PRIVADA[0][2] ? 'Completo' : 'Otra cantidad';
const importeValido = (txt) => { const n = +String(txt).replace(',', '.'); return txt !== '' && n > 0 && n < 10000 ? Math.round(n * 100) / 100 : null; };
async function clasesPrivadas() {   // ids de las clases privadas que se ven; sin la 020, ninguna
  const { data, error } = await sb.from('clases').select('id').eq('privada', true);
  S.privadasOk = !error;
  return new Set(error ? [] : data.map((c) => c.id));
}
const gestionaPrivada = () => S.admin || puedeEditar('pilates');
// "Nueva alumna" con clases de Pilates a la vista: la ficha corta de su clase.
// La profesora que solo da Pilates va directa (si tiene varias clases, elige cuál); quien también apunta alumnas de baile (la administración incluida) elige entre las dos fichas.
async function pantallaNuevaAlumna(params) {
  const completa = () => pantallaForm({ titulo: 'Nueva alumna', tabla: 'alumnas', modulo: 'alumnas', campos: CAMPOS_ALUMNA, volver: '#/alumnas', despues: (r) => `#/alumna/${r.id}` });
  if (params.get('completa')) return await completa();
  const pil = await intentar(() => q(sb.from('clases').select('id,nombre').eq('privada', true).eq('activa', true).order('nombre'))) || [];
  if (!pil.length) return await completa();
  let baile = puedeEditar('alumnas');
  if (baile && !S.admin && esProfesora(S.permisos)) {   // profesora: solo si da alguna clase que no sea de Pilates
    const yo = await intentar(async () => q(sb.rpc('mi_profesora')));
    const suyas = yo ? await intentar(() => q(sb.from('clases').select('id').eq('profesora_id', yo).eq('activa', true).eq('privada', false).is('escuela_amiga_id', null))) : null;
    baile = !!(suyas && suyas.length);
  }
  if (!baile && pil.length === 1) { location.replace(`#/clase/${pil[0].id}/apuntar`); return; }
  pintar(cabecera('Nueva alumna', { volver: '#/alumnas', sub: '¿Dónde la apuntas?' }) + `<main class="cont"><div class="lista">
    ${baile ? fila({ href: '#/alumna/nueva?completa=1', tit: 'Alumna de baile', det: 'Ficha completa, con tutor si es menor', der: ico('sig') }) : ''}
    ${pil.map((c) => fila({ href: `#/clase/${c.id}/apuntar`, tit: c.nombre, det: 'Pilates · adulta: nombre, apellidos, email, teléfono y edad', der: ico('sig') })).join('')}</div></main>`, 'alumnas');
}
async function bloquePrivada(c) {
  const qs = new URLSearchParams(location.hash.split('?')[1] || ''), hoy = hoyISO();
  const mes = /^\d{4}-\d{2}$/.test(qs.get('mes') || '') ? qs.get('mes') : hoy.slice(0, 7);
  const [y, m] = mes.split('-').map(Number), ini = `${mes}-01`, fin = `${m === 12 ? y + 1 : y}-${pad(m === 12 ? 1 : m + 1)}-01`;
  const prev = m === 1 ? `${y - 1}-12` : `${y}-${pad(m - 1)}`, next = m === 12 ? `${y + 1}-01` : `${y}-${pad(m + 1)}`;
  const gest = gestionaPrivada(), verCobros = S.admin || puedeVer('pilates');
  const [ins, cobros] = await Promise.all([
    intentar(() => q(sb.from('inscripciones').select('id,alumna_id,fecha_alta,alumnas(id,nombre,apellidos,telefono,email,edad)').eq('clase_id', c.id).is('fecha_baja', null).lt('fecha_alta', fin))),
    verCobros ? intentar(() => q(sb.from('caja').select('id,alumna_id,importe,concepto,fecha').eq('clase_id', c.id).eq('tipo', 'ingreso').gte('fecha', ini).lt('fecha', fin))) : []
  ]);
  const pago = Object.fromEntries(cobros.filter((x) => x.alumna_id).map((x) => [x.alumna_id, x]));
  const nom = (a) => `${a.nombre} ${a.apellidos || ''}`.trim(), nMes = nombreMes(ini);
  const lista = ins.filter((i) => i.alumnas).sort((a, b) => !pago[a.alumna_id] - !pago[b.alumna_id] || nom(a.alumnas).localeCompare(nom(b.alumnas), 'es'));
  const nPag = lista.filter((i) => pago[i.alumna_id]).length, total = cobros.reduce((t, x) => t + +x.importe, 0);
  const fila = (i) => {
    const a = i.alumnas, p = pago[a.id];
    const det = [a.edad ? a.edad + ' años' : '', verCobros ? (p ? tipoCobroPrivada(p) : 'Pendiente') : ''].filter(Boolean).join(' · ');
    const der = !verCobros ? '' : p ? `<b class="in">${eur(p.importe)}</b>${gest ? `<button class="vt-borrar" data-pv-deshacer="${p.id}" data-quien="${esc(nom(a))}" data-importe="${p.importe}" aria-label="Borrar el cobro">${ico('papelera', 18)}</button>` : ''}`
      : gest ? `<button class="vt-cobrar" data-pv-cobrar="${a.id}">Cobrar</button>` : '<span class="chip gris">Pendiente</span>';
    return `<div class="reserva ${p ? 'pagada' : ''}"><button type="button" class="txt pv-abrir" data-pv="${a.id}" aria-expanded="false"><span class="tit">${esc(nom(a))}</span>${det ? `<span class="det">${esc(det)}</span>` : ''}</button>${der}
      ${!p && gest ? `<div class="vt-metodos pv-precios" id="m-${a.id}" hidden>${PRECIOS_PRIVADA.map(([k, t, imp]) => `<button data-pv-pagar="${a.id}" data-medio="${k === 'medio'}" data-imp="${imp}">${t}<small>${imp} €</small></button>`).join('')}<button data-pv-otro="${a.id}">Otro</button>
        <div class="pv-otro" id="o-${a.id}" hidden><input type="text" inputmode="decimal" placeholder="Cantidad en €" aria-label="Otra cantidad en euros"><button data-pv-pagar="${a.id}" data-medio="false" data-imp="">Cobrar</button></div></div>` : ''}
      <div class="pv-mas" id="pv-${a.id}" hidden><span>${esc([a.telefono, a.email].filter(Boolean).join(' · ') || 'Sin teléfono ni email')}</span>
        ${gest ? `<a class="btn sec" href="#/clase/${c.id}/alumna/${a.id}">${ico('lapiz', 18)} Editar sus datos</a><button class="btn peligro" data-pv-borrar="${a.id}" data-quien="${esc(nom(a))}">${ico('papelera', 18)} Borrar alumna</button>` : ''}</div></div>`;
  };
  const html = `<div class="seccion">Alumnas y cobros</div>
    ${verCobros ? `<div class="mes"><button data-ir="#/clase/${c.id}?mes=${prev}" aria-label="Mes anterior">${ico('volver')}</button><h2>${capital(new Date(y, m - 1, 1).toLocaleDateString('es-ES', { month: 'long', year: 'numeric' }))}</h2><button data-ir="#/clase/${c.id}?mes=${next}" aria-label="Mes siguiente">${ico('sig')}</button></div>
    <div class="mens-total"><span><small>Cobrado en ${esc(nMes)}</small><b>${nPag} de ${lista.length} alumna${lista.length === 1 ? '' : 's'}</b>${lista.length - nPag ? `<em>Faltan ${lista.length - nPag}</em>` : ''}</span><b class="mens-eur">${eur(total)}</b></div>` : ''}
    <div class="tarjeta reservas">${lista.map(fila).join('') || `<div class="vacio">Todavía no hay alumnas.${gest ? ' Pulsa "Apuntar alumna".' : ''}</div>`}</div>
    ${gest ? `<a class="btn pri" href="#/clase/${c.id}/apuntar">${ico('mas')} Apuntar alumna</a><p class="nota">Pulsa el nombre de una alumna para ver su teléfono, editar sus datos o borrarla si se apuntó por error. La papelera roja quita un cobro.</p>`
      : verCobros ? '' : '<p class="nota">Para apuntar alumnas y cobrar hace falta el permiso Pilates, que da la administración en Equipo.</p>'}`;
  const activar = () => {
    $app.querySelectorAll('[data-pv]').forEach((b) => b.onclick = () => { const d = document.getElementById('pv-' + b.dataset.pv); d.hidden = !d.hidden; b.setAttribute('aria-expanded', String(!d.hidden)); });
    $app.querySelectorAll('[data-pv-cobrar]').forEach((b) => b.onclick = () => { const d = document.getElementById('m-' + b.dataset.pvCobrar); d.hidden = !d.hidden; });
    $app.querySelectorAll('[data-pv-otro]').forEach((b) => b.onclick = () => { const d = document.getElementById('o-' + b.dataset.pvOtro); d.hidden = !d.hidden; b.classList.toggle('activo', !d.hidden); if (!d.hidden) d.querySelector('input').focus(); });
    $app.querySelectorAll('[data-pv-pagar]').forEach((b) => b.onclick = async () => {
      const otro = b.closest('.pv-otro'), imp = otro ? importeValido(otro.querySelector('input').value.trim()) : +b.dataset.imp;
      if (!imp) { aviso('Escribe la cantidad que ha pagado, en euros', true); otro.querySelector('input').focus(); return; }
      const grupo = b.closest('.vt-metodos').querySelectorAll('button'); grupo.forEach((x) => { x.disabled = true; });
      try { await q(sb.rpc('cobrar_privada', { p_clase: c.id, p_alumna: b.dataset.pvPagar, p_importe: imp, p_medio: b.dataset.medio === 'true', p_mes: ini })); aviso('Cobrado: ya está en la caja'); router(); }
      catch (e) { aviso(traducirError(e), true); grupo.forEach((x) => { x.disabled = false; }); }
    });
    $app.querySelectorAll('[data-pv-deshacer]').forEach((b) => b.onclick = async () => {
      if (!confirm(`¿Borrar el cobro de ${b.dataset.quien} (${eur(b.dataset.importe)}) de ${nMes}?\n\nSe quita de la caja y vuelve a salir "Cobrar".`)) return;
      b.disabled = true;
      try { await q(sb.rpc('borrar_cobro_privada', { p_caja: b.dataset.pvDeshacer })); aviso('Cobro borrado'); router(); }
      catch (e) { aviso(traducirError(e), true); b.disabled = false; }
    });
    $app.querySelectorAll('[data-pv-borrar]').forEach((b) => b.onclick = async () => {
      if (!confirm(`¿Borrar a ${b.dataset.quien}?\n\nSe quita de ${c.nombre} junto con sus cobros de esta clase. No se puede deshacer.`)) return;
      b.disabled = true;
      try { await q(sb.rpc('borrar_alumna_privada', { p_alumna: b.dataset.pvBorrar, p_clase: c.id })); aviso('Alumna borrada'); router(); }
      catch (e) { aviso(traducirError(e), true); b.disabled = false; }
    });
  };
  return { html, activar };
}
// Apuntar alumna en una clase privada: ficha corta y, si ya ha pagado, el cobro del mes. Con aid, corregir sus datos.
async function formApuntarPrivada(id, aid) {
  const [c, a] = await Promise.all([q(sb.from('clases').select('id,nombre,privada').eq('id', id).single()),
    aid ? q(sb.from('alumnas').select('id,nombre,apellidos,email,telefono,edad').eq('id', aid).maybeSingle()) : null]);
  if (c.privada && !gestionaPrivada()) {
    pintar(cabecera('Apuntar alumna', { volver: `#/clase/${id}`, sub: esc(c.nombre) }) + `<main class="cont">${vacio('Para apuntar alumnas en Pilates hace falta el permiso <b>Pilates</b> (con Editar). Lo da la administración en Más › Equipo.')}</main>`, false);
    return;
  }
  if (!c.privada || (aid && !a)) return sinPermiso();
  const volver = `#/clase/${id}`, al = a || {};
  pintar(cabecera(aid ? 'Editar alumna' : 'Apuntar alumna', { volver, sub: esc(c.nombre) }) + `<main class="cont"><form class="form tarjeta" id="frm">
    <div class="dos-campos">${campoHtml({ k: 'nombre', label: 'Nombre', req: true }, al.nombre)}${campoHtml({ k: 'apellidos', label: 'Apellidos' }, al.apellidos)}</div>
    ${campoHtml({ k: 'email', label: 'Email', tipo: 'email', ph: 'nombre@gmail.com' }, al.email)}
    <div class="dos-campos">${campoHtml({ k: 'telefono', label: 'Teléfono', tipo: 'tel' }, al.telefono)}
      <div class="campo"><label for="f_edad">Edad</label><input id="f_edad" name="edad" type="number" min="1" max="120" step="1" inputmode="numeric" value="${esc(al.edad ?? '')}"></div></div>
    ${aid ? '' : `<label class="check"><input type="checkbox" id="pagado"><span>Ha pagado este mes (en efectivo)</span></label>
    <div class="campo" id="campo-cuota" hidden><label for="f_cuota">¿Cuánto ha pagado?</label><select id="f_cuota">${PRECIOS_PRIVADA.map(([k, t, imp]) => `<option value="${k}">${t} · ${imp} €</option>`).join('')}<option value="otro">Otro</option></select></div>
    <div class="campo" id="campo-otro" hidden><label for="f_otro">Cantidad (€)</label><input id="f_otro" type="text" inputmode="decimal" placeholder="Por ejemplo 25"></div>`}
    <button class="btn pri ancho" type="submit">Guardar</button></form></main>`, false);
  const $ = (x) => document.getElementById(x), form = $('frm');
  const verOtro = () => { $('campo-otro').hidden = !$('pagado').checked || $('f_cuota').value !== 'otro'; };
  if (!aid) { $('pagado').onchange = () => { $('campo-cuota').hidden = !$('pagado').checked; verOtro(); }; $('f_cuota').onchange = verOtro; }
  form.onsubmit = async (ev) => {
    ev.preventDefault();
    const v = (k) => (form.elements[k].value || '').trim(), edadTxt = v('edad');
    if (edadTxt && !(/^\d{1,3}$/.test(edadTxt) && +edadTxt >= 1 && +edadTxt <= 120)) { aviso('La edad tiene que ser un número de años', true); return; }
    if (aid) {
      const btn = form.querySelector('[type=submit]'); if (btn.disabled) return; btn.disabled = true;
      try {
        await q(sb.rpc('editar_alumna_privada', { p_alumna: aid, p_clase: id, p_nombre: v('nombre'), p_apellidos: v('apellidos'), p_email: v('email'), p_telefono: v('telefono'), p_edad: edadTxt ? +edadTxt : null }));
        aviso('Datos guardados'); location.hash = volver;
      } catch (e) { aviso(/editar_alumna_privada/.test(e.message || '') ? 'Falta un paso en Supabase (023). Avisa a la administración.' : traducirError(e), true); btn.disabled = false; }
      return;
    }
    const pagado = $('pagado').checked, otro = $('f_cuota').value === 'otro';
    const precio = otro ? ['otro', 'Otro', importeValido($('f_otro').value.trim())] : PRECIOS_PRIVADA.find(([k]) => k === $('f_cuota').value) || PRECIOS_PRIVADA[0];
    if (pagado && !precio[2]) { aviso('Escribe la cantidad que ha pagado, en euros', true); $('f_otro').focus(); return; }
    const btn = form.querySelector('[type=submit]'); if (btn.disabled) return; btn.disabled = true;
    try {
      await q(sb.rpc('apuntar_alumna_privada', { p_clase: id, p_nombre: v('nombre'), p_apellidos: v('apellidos'), p_email: v('email'), p_telefono: v('telefono'),
        p_edad: edadTxt ? +edadTxt : null, p_importe: pagado ? precio[2] : null, p_medio: pagado && precio[0] === 'medio' }));
      aviso(pagado ? 'Apuntada y cobrada' : 'Apuntada'); location.hash = volver;
    } catch (e) { aviso(traducirError(e), true); btn.disabled = false; }
  };
}

// Antes de borrar una clase se cuenta lo que tiene, para decir qué se pierde y qué se queda
async function pantallaBorrarClase(id) {
  if (!S.admin) return sinPermiso();
  const c = await q(sb.from('clases').select('id,nombre,activa,escuela_amiga_id').eq('id', id).single());
  const contar = (tabla, filtro) => intentar(async () => { let r = sb.from(tabla).select('id', { count: 'exact', head: true }).eq('clase_id', id); if (filtro) r = filtro(r); const { count } = await r; return count || 0; });
  const [ahora, antes, cobros, estrellas, cambios] = await Promise.all([
    contar('inscripciones', (r) => r.is('fecha_baja', null)), contar('inscripciones', (r) => r.not('fecha_baja', 'is', null)),
    contar('caja'), contar('logros_estrellas'), contar('clases_cambios')
  ]);
  const volver = `#/clase/${id}`;
  const linea = (n, uno, varios, que) => n ? `<li><b>${n} ${n === 1 ? uno : varios}</b> · ${que}</li>` : '';
  const lista = [
    linea(ahora, 'alumna inscrita ahora', 'alumnas inscritas ahora', 'se quitan de la clase (sus fichas no se tocan)'),
    linea(antes, 'alumna que estuvo antes', 'alumnas que estuvieron antes', 'se borra ese historial'),
    linea(cobros, 'movimiento de caja', 'movimientos de caja', 'el dinero se queda en Caja, pero pasa a "Otros"'),
    linea(estrellas, 'estrella de logros', 'estrellas de logros', 'se borran'),
    linea(cambios, 'cambio o falta apuntada', 'cambios o faltas apuntadas', 'se borran, y sus horas dejan de contar en Horas del mes')
  ].join('');
  const conHistoria = ahora + antes + cobros + estrellas + cambios > 0;
  pintar(cabecera('Borrar clase', { volver, sub: esc(c.nombre) }) + `<main class="cont">
    <div class="tarjeta borrar-clase">
      ${conHistoria ? `<p><b>Esta clase tiene datos guardados:</b></p><ul>${lista}</ul>` : '<p><b>Esta clase no tiene alumnas, cobros ni historial.</b> Se puede borrar sin perder nada.</p>'}
      <p class="nota">Borrar no se puede deshacer.${conHistoria && c.activa ? ' Si la clase solo ha dejado de darse, mejor déjala inactiva: desaparece del Inicio y de las listas, pero se guarda todo lo anterior.' : ''}</p>
    </div>
    ${conHistoria && c.activa ? '<button class="btn pri" id="inactiva">Dejarla inactiva</button>' : ''}
    <button class="btn peligro" id="borrar">${ico('papelera', 18)} Borrar para siempre</button>
    <a class="btn sec" href="${volver}">Cancelar</a>
  </main>`, 'clases');
  const ir = c.escuela_amiga_id ? `#/escuela/${c.escuela_amiga_id}` : '#/clases';
  const bi = document.getElementById('inactiva');
  if (bi) bi.onclick = async () => {
    bi.disabled = true;
    try { await q(sb.from('clases').update({ activa: false }).eq('id', id)); aviso('Clase inactiva'); location.hash = volver; } catch (e) { aviso(traducirError(e), true); bi.disabled = false; }
  };
  const b = document.getElementById('borrar');
  b.onclick = async () => {
    if (!confirm(`¿Seguro? "${c.nombre}" se borrará para siempre.`)) return;
    b.disabled = true;
    try { await q(sb.from('clases').delete().eq('id', id)); aviso('Clase borrada'); location.hash = ir; } catch (e) { aviso(traducirError(e), true); b.disabled = false; }
  };
}

/* ---------- alumnas ---------- */
const CAMPOS_ALUMNA = [
  { k: 'nombre', label: 'Nombre', req: true }, { k: 'apellidos', label: 'Apellidos' },
  { k: 'fecha_nacimiento', label: 'Fecha de nacimiento', tipo: 'fecha' },
  { k: 'telefono', label: 'Teléfono', tipo: 'tel' }, { k: 'email', label: 'Correo', tipo: 'email' },
  { k: 'tutor_nombre', label: 'Madre / padre / tutor (si es menor)' }, { k: 'tutor_telefono', label: 'Teléfono del tutor', tipo: 'tel' },
  { k: 'cuota', label: 'Mensualidad', tipo: 'select', vacio: false, opciones: [['completa', 'Mes completo'], ['media', 'Medio mes']] },
  { k: 'fecha_alta', label: 'Fecha de alta', tipo: 'fecha', def: hoyISO() },
  { k: 'notas', label: 'Notas', tipo: 'textarea' }
];
async function pantallaAlumnas(params) {
  if (!puedeVer('alumnas')) return sinPermiso();
  const f = params.get('f') || 'activa';
  let claseSel = params.get('clase');
  const [todas, clases] = await Promise.all([
    q(sb.from('alumnas').select('id,nombre,apellidos,estado,telefono,cuota,inscripciones(clase_id,fecha_baja,clases(nombre))').order('nombre')),
    puedeVer('clases') ? intentar(() => q(sb.from('clases').select('id,nombre,activa,escuela_amiga_id,' + SEL_HOR).is('escuela_amiga_id', null))) : []
  ]);
  // Alumnas de cada clase: activas = inscripción en curso; bajas = estuvo en la clase y ya no.
  const enClase = (a, cid) => (a.inscripciones || []).some((i) => i.clase_id === cid && !i.fecha_baja);
  const bajaDeClase = (a, cid) => (a.inscripciones || []).some((i) => i.clase_id === cid && i.fecha_baja) && !enClase(a, cid);
  const sinClase = (a) => !(a.inscripciones || []).some((i) => !i.fecha_baja);
  const deClase = (cid) => todas.filter((a) => cid === 'sin'
    ? (f === 'activa' ? a.estado === 'activa' && sinClase(a) : a.estado === 'baja' && !(a.inscripciones || []).length)
    : (f === 'activa' ? a.estado === 'activa' && enClase(a, cid) : bajaDeClase(a, cid) || (a.estado === 'baja' && enClase(a, cid))));
  const nActivas = todas.filter((a) => a.estado === 'activa').length;
  // Con una sola clase (lo normal en una profesora) se va directo a la lista de sus alumnas
  const unica = !claseSel && f !== 'todas' && clases.filter((c) => c.activa).length === 1 && !deClase('sin').length ? clases.find((c) => c.activa) : null;
  if (unica) claseSel = unica.id;
  const claseObj = clases.find((c) => c.id === claseSel);
  // Dentro de una clase de Pilates, el botón + abre su ficha corta
  const privadas = await clasesPrivadas(), hayPilates = !S.admin && privadas.size > 0;
  const privadaSel = claseSel && claseSel !== 'sin' && privadas.has(claseSel);
  // Estrellas del mes de cada alumna de la clase (barra de progreso) y orden de la lista
  const enUnaClase = claseSel && claseSel !== 'sin';
  const est = enUnaClase && puedeVer('logros') ? await intentar(() => q(sb.from('logros_estrellas').select('alumna_id,esfuerzo,tareas,actitud').eq('clase_id', claseSel).eq('mes', mesDe()))) : null;
  const pctAlumna = (a) => est ? pct(est.filter((e) => e.alumna_id === a.id).reduce((t, e) => t + totalEstrellas(e), 0), MAX_ALUMNA) : 0;
  let orden = 'az';
  try { orden = localStorage.getItem('bs-orden-alumnas') === 'nota' ? 'nota' : 'az'; } catch (e) { /* sin almacenamiento */ }
  const titulo = unica ? 'Alumnas' : claseSel ? (claseSel === 'sin' ? 'Sin clase' : claseObj ? claseObj.nombre : 'Clase') : 'Alumnas';
  const sub = claseSel ? `${unica ? esc(unica.nombre) + ' · ' : ''}${deClase(claseSel).length} ${f === 'activa' ? 'activas' : 'de baja'}` : `${nActivas} activas · ${todas.length - nActivas} de baja`;
  pintar(cabecera(titulo, { sub, volver: claseSel && !unica ? `#/alumnas?f=${f}` : null }) + `<main class="cont">
    <div class="buscar">${ico('buscar')}<input id="buscar" type="search" placeholder="${claseSel && !unica ? 'Buscar en esta clase' : 'Buscar alumna'}" autocomplete="off"></div>
    ${est ? `<div class="filtros" id="orden">${[['az', 'A–Z'], ['nota', 'Más estrellas']].map(([k, t]) => `<button type="button" data-orden="${k}" class="${orden === k ? 'on' : ''}">${t}</button>`).join('')}</div>` : ''}
    ${claseSel && !unica ? '' : `<div class="filtros">${[['activa', 'Activas'], ['baja', 'Bajas'], ['todas', 'Todas']].map(([k, t]) => `<button data-ir="#/alumnas?f=${k}" class="${f === k ? 'on' : ''}">${t}</button>`).join('')}</div>`}
    <div class="lista" id="lista"></div></main>`, 'alumnas', privadaSel ? `#/clase/${claseSel}/apuntar` : puedeEditar('alumnas') || hayPilates ? '#/alumna/nueva' : null);
  const quitarTildes = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const filaAlumna = (a) => {
    const cls = (a.inscripciones || []).filter((i) => !i.fecha_baja && i.clases).map((i) => i.clases.nombre).join(' · ');
    const chips = (a.estado === 'activa' ? '<span class="chip ok">Activa</span>' : '<span class="chip gris">Baja</span>') + (a.cuota === 'media' ? '<span class="chip oro">½ mes</span>' : '');
    if (est) {
      const v = pctAlumna(a);
      return fila({ href: `#/alumna/${a.id}`, tit: `${a.nombre} ${a.apellidos || ''}`, det: `<span class="estr-alumna">${barra(v)}<b>${v}%</b></span>`, der: `<span class="chips">${chips}</span>` });
    }
    return fila({ href: `#/alumna/${a.id}`, tit: `${a.nombre} ${a.apellidos || ''}`, det: esc(cls || 'Sin clase'), der: `<span class="chips">${chips}</span>` });
  };
  const ordenar = (l) => l.slice().sort((x, y) => (orden === 'nota' ? pctAlumna(y) - pctAlumna(x) : 0) || `${x.nombre} ${x.apellidos || ''}`.localeCompare(`${y.nombre} ${y.apellidos || ''}`, 'es'));
  const tarjetaClase = (id, nombre, horario, n) => `<a class="tarjeta-clase" href="#/alumnas?f=${f}&clase=${id}">
    <div class="tc-cab"><h2>${esc(nombre)}</h2><span class="contador ${f === 'baja' ? 'gris' : ''}">${n}</span></div>
    ${horario ? `<div class="tc-hor">${ico('clases', 16)} ${esc(horario)}</div>` : ''}
    <div class="tc-pie"><span>${n === 1 ? '1 alumna' : n + ' alumnas'} ${f === 'activa' ? (n === 1 ? 'activa' : 'activas') : 'de baja'}</span>${ico('sig', 18)}</div></a>`;
  const dibujar = () => {
    const t = quitarTildes(document.getElementById('buscar').value.trim());
    const coincide = (a) => quitarTildes(`${a.nombre} ${a.apellidos || ''} ${a.telefono || ''}`).includes(t);
    let html;
    if (claseSel) html = ordenar(deClase(claseSel).filter((a) => !t || coincide(a))).map(filaAlumna).join('') || vacio(t ? 'No hay coincidencias.' : 'No hay alumnas aquí.');
    else if (t || f === 'todas') html = todas.filter((a) => (f === 'todas' || a.estado === f) && (!t || coincide(a))).map(filaAlumna).join('') || vacio(todas.length ? 'No hay coincidencias.' : 'Aún no hay alumnas. Pulsa + para dar de alta la primera.');
    else {
      const visibles = clases.filter((c) => f === 'activa' ? c.activa : true).sort((a, b) => ordenClase(a) - ordenClase(b));
      html = visibles.map((c) => ({ c, n: deClase(c.id).length })).filter((x) => f === 'activa' || x.n > 0)
        .map((x) => tarjetaClase(x.c.id, x.c.nombre, textoHorario(x.c), x.n)).join('');
      const ns = deClase('sin').length;
      if (ns) html += tarjetaClase('sin', 'Sin clase', '', ns);
      html = html || vacio(f === 'activa' ? 'Aún no hay clases ni alumnas.' : 'No hay alumnas de baja.');
    }
    document.getElementById('lista').innerHTML = html;
  };
  document.getElementById('buscar').oninput = dibujar;
  $app.querySelectorAll('[data-orden]').forEach((b) => b.onclick = () => {
    orden = b.dataset.orden; try { localStorage.setItem('bs-orden-alumnas', orden); } catch (e) { /* nada */ }
    $app.querySelectorAll('[data-orden]').forEach((x) => x.classList.toggle('on', x === b)); dibujar();
  });
  dibujar();
}
async function pantallaAlumna(id) {
  if (!puedeVer('alumnas')) return sinPermiso();
  const [a, ins, notas] = await Promise.all([   // las tres a la vez
    q(sb.from('alumnas').select('*').eq('id', id).single()),
    puedeVer('inscripciones') ? intentar(() => q(sb.from('inscripciones').select('id,fecha_alta,fecha_baja,clases(id,nombre,' + SEL_HOR + ')').eq('alumna_id', id).order('fecha_alta', { ascending: false }))) : [],
    intentar(() => q(sb.from('alumnas_notas').select('*').eq('alumna_id', id).order('creado_en', { ascending: false })))
  ]);
  const e = a.fecha_nacimiento ? edad(a.fecha_nacimiento) : a.edad ?? null;
  const tel = (t) => t ? `<a href="tel:${esc(t)}" style="color:var(--morado3)">${esc(t)}</a> · <a href="https://wa.me/${esc(t.replace(/\D/g, '').replace(/^(?!34)(\d{9})$/, '34$1'))}" target="_blank" rel="noopener" style="color:#1FA855">WhatsApp</a>` : '—';
  pintar(cabecera(`${a.nombre} ${a.apellidos || ''}`, { volver: '#/alumnas', sub: (a.estado === 'activa' ? 'Activa desde ' + fechaCorta(a.fecha_alta) : 'De baja') + (a.cuota === 'media' ? ' · Medio mes' : '') }) + `<main class="cont">
    <div class="tarjeta"><dl class="datos">
      <dt>Mensualidad</dt><dd>${a.cuota === 'media' ? '<span class="chip oro">Medio mes</span>' : 'Mes completo'}</dd>
      <dt>Edad</dt><dd>${e != null ? e + ' años' : '—'}</dd>
      <dt>Teléfono</dt><dd>${tel(a.telefono)}</dd><dt>Correo</dt><dd>${esc(a.email || '—')}</dd>
      ${a.tutor_nombre || (e != null && e < 18) ? `<dt>Tutor</dt><dd>${esc(a.tutor_nombre || '—')}</dd><dt>Tel. tutor</dt><dd>${tel(a.tutor_telefono)}</dd>` : ''}
      ${a.notas ? `<dt>Notas</dt><dd>${esc(a.notas)}</dd>` : ''}
    </dl></div>
    ${bloqueNotas(notas)}
    ${puedeVer('inscripciones') ? `<div class="seccion">Clases</div><div class="lista">${ins.filter((i) => !i.fecha_baja).map((i) => fila({ href: `#/clase/${i.clases.id}`, tit: i.clases.nombre, det: `${esc(textoHorario(i.clases))} · desde ${fechaCorta(i.fecha_alta)}`, der: puedeEditar('inscripciones') ? `<button class="ins-editar" data-ir="#/inscripcion/${i.id}?alumna=${id}" aria-label="Corregir fechas">${ico('lapiz', 18)}</button>` + `<button class="chip no" data-baja-ins="${i.id}" style="border:0;cursor:pointer;min-height:32px">Quitar</button>` : '' })).join('') || vacio('No está en ninguna clase.')}</div>
      ${ins.some((i) => i.fecha_baja) ? `<div class="seccion">Clases anteriores</div><div class="lista">${ins.filter((i) => i.fecha_baja).map((i) => fila({ href: `#/clase/${i.clases.id}`, tit: i.clases.nombre, det: `${fechaCorta(i.fecha_alta)} – ${fechaCorta(i.fecha_baja)}`, der: puedeEditar('inscripciones') ? `<button class="ins-editar" data-ir="#/inscripcion/${i.id}?alumna=${id}" aria-label="Corregir fechas">${ico('lapiz', 18)}</button>` : '' })).join('')}</div>` : ''}
      ${puedeEditar('inscripciones') && a.estado === 'activa' ? `<a class="btn sec" href="#/inscripcion/nueva?alumna=${id}">${ico('mas')} Añadir a una clase</a>` : ''}` : ''}
    ${puedeEditar('alumnas') ? `<div class="botones"><a class="btn sec" href="#/alumna/${id}/editar">${ico('lapiz')} Editar</a>
      ${a.estado === 'activa' ? `<button class="btn peligro" id="baja">Dar de baja</button>` : `<button class="btn sec" id="alta">Volver a dar de alta</button>`}</div>` : ''}
    ${autorDe(a)}
  </main>`, 'alumnas');
  activarNotas(id);
  $app.querySelectorAll('[data-baja-ins]').forEach((b) => b.onclick = async (ev) => {
    ev.preventDefault(); ev.stopPropagation();
    if (!confirm('¿Quitar de esta clase? Se guarda en el historial.')) return;
    try { await q(sb.from('inscripciones').update({ fecha_baja: hoyISO() }).eq('id', b.dataset.bajaIns)); aviso('Quitada de la clase'); router(); } catch (e) { aviso(traducirError(e), true); }
  });
  const bb = document.getElementById('baja');
  if (bb) bb.onclick = async () => {
    if (!confirm('¿Dar de baja a esta alumna? Se la quitará de todas sus clases (queda en el historial).')) return;
    try {
      await q(sb.from('alumnas').update({ estado: 'baja' }).eq('id', id));
      if (puedeEditar('inscripciones')) await q(sb.from('inscripciones').update({ fecha_baja: hoyISO() }).eq('alumna_id', id).is('fecha_baja', null));
      aviso('Alumna dada de baja'); router();
    } catch (e) { aviso(traducirError(e), true); }
  };
  const ba = document.getElementById('alta');
  if (ba) ba.onclick = async () => { try { await q(sb.from('alumnas').update({ estado: 'activa' }).eq('id', id)); aviso('Alumna activa de nuevo'); router(); } catch (e) { aviso(traducirError(e), true); } };
}

/* Notas de la profesora (desplegable en la ficha de la alumna) */
const TIPOS_NOTA = [['avance', 'Avance', 'ok'], ['esfuerzo', 'Esfuerzo', 'mor'], ['incidencia', 'Incidencia', 'no'], ['familia', 'Familia', 'oro'], ['otra', 'Otra', 'gris']];
function bloqueNotas(notas) {
  const tipo = (k) => TIPOS_NOTA.find((t) => t[0] === k) || TIPOS_NOTA[4];
  const mia = (n) => S.admin || n.creado_por === S.usuario.id;
  const nota = (n) => `<div class="nota"><div class="nota-cab"><span class="chip ${tipo(n.tipo)[2]}">${tipo(n.tipo)[1]}</span>
      <small>${esc(n.autor_nombre || 'Administración')} · ${fechaCorta(n.creado_en)}</small>
      ${mia(n) ? `<button class="nota-borrar" data-borrar-nota="${n.id}" aria-label="Borrar nota">Borrar</button>` : ''}</div>
    <p>${esc(n.texto)}</p></div>`;
  return `<details class="caja-clase notas-alumna"><summary class="cc-cab"><span><h3>Notas de la profesora</h3>
      <small>${notas.length ? `${notas.length} nota${notas.length === 1 ? '' : 's'} · última el ${fechaCorta(notas[0].creado_en)}` : 'Avances, esfuerzo, algo a tener en cuenta…'}</small></span>
      <span class="cc-flecha">${ico('sig', 18)}</span></summary>
    <div class="notas-cuerpo">
      <div class="nota-tipos" role="radiogroup" aria-label="Tipo de nota">${TIPOS_NOTA.map(([k, t]) => `<button type="button" data-tipo="${k}" class="${k === 'otra' ? 'on' : ''}">${t}</button>`).join('')}</div>
      <textarea id="nota-texto" rows="3" maxlength="2000" placeholder="Escribe aquí… (por ejemplo: ha avanzado mucho en los giros)"></textarea>
      <button class="btn pri" id="nota-guardar">Guardar nota</button>
      ${porMes(notas).map(([m, l]) => `<details class="nota-mes"><summary><span>${capital(nombreMes(m + '-01'))}</span><span class="chip mor">${l.length} nota${l.length === 1 ? '' : 's'}</span><span class="cc-flecha">${ico('sig', 16)}</span></summary>
        ${l.map(nota).join('')}</details>`).join('')}
    </div></details>`;
}
// [['2026-10', [notas...]], ...] de la más reciente a la más antigua
function porMes(notas) {
  const g = new Map();
  notas.forEach((n) => { const m = n.creado_en.slice(0, 7); if (!g.has(m)) g.set(m, []); g.get(m).push(n); });
  return [...g];
}
function activarNotas(alumnaId) {
  const caja = $app.querySelector('.notas-alumna'); if (!caja) return;
  let tipo = 'otra';
  caja.querySelectorAll('[data-tipo]').forEach((b) => b.onclick = () => {
    tipo = b.dataset.tipo; caja.querySelectorAll('[data-tipo]').forEach((x) => x.classList.toggle('on', x === b));
  });
  document.getElementById('nota-guardar').onclick = async (ev) => {
    const txt = document.getElementById('nota-texto').value.trim();
    if (!txt) return aviso('Escribe algo antes de guardar', true);
    ev.target.disabled = true;
    try { await q(sb.from('alumnas_notas').insert({ alumna_id: alumnaId, tipo, texto: txt })); aviso('Nota guardada'); router(); }
    catch (e) { ev.target.disabled = false; aviso(traducirError(e), true); }
  };
  caja.querySelectorAll('[data-borrar-nota]').forEach((b) => b.onclick = async () => {
    if (!confirm('¿Borrar esta nota?')) return;
    try { await q(sb.from('alumnas_notas').delete().eq('id', b.dataset.borrarNota)); aviso('Nota borrada'); router(); } catch (e) { aviso(traducirError(e), true); }
  });
}

/* ---------- inscripciones ---------- */
async function pantallaInscripciones() {
  if (!puedeVer('inscripciones') || (!S.admin && esProfesora(S.permisos))) return sinPermiso();
  const l = await q(sb.from('inscripciones').select('id,fecha_alta,fecha_baja,alumnas(id,nombre,apellidos),clases(nombre)').order('creado_en', { ascending: false }).limit(100));
  pintar(cabecera('Inscripciones', { volver: volverDe('inscripciones'), sub: 'Últimos movimientos en clases' }) + `<main class="cont"><div class="lista">${l.map((i) => fila({
    href: `#/alumna/${i.alumnas.id}`, tit: `${i.alumnas.nombre} ${i.alumnas.apellidos || ''}`, det: `${esc(i.clases.nombre)} · ${i.fecha_baja ? 'baja ' + fechaCorta(i.fecha_baja) : 'alta ' + fechaCorta(i.fecha_alta)}`,
    der: i.fecha_baja ? '<span class="chip gris">Baja</span>' : '<span class="chip ok">Alta</span>' })).join('') || vacio('Sin inscripciones todavía.')}</div></main>`, 'mas', puedeEditar('inscripciones') ? '#/inscripcion/nueva' : null);
}
async function formInscripcion(params) {
  const clase = params.get('clase'), alumna = params.get('alumna'), origen = params.get('volver');
  // Objetivo extra: si la familia dice el código de una profesora, la niña cuenta para ella (migración 028)
  const conCodigo = await hayObjetivo();
  const campoCodigo = { k: '_codigo', tipo: 'html', html: `<div class="campo"><label for="f_codigo">¿Viene de un evento? Código de profesora (opcional)</label>
    <input id="f_codigo" maxlength="20" autocapitalize="characters" autocomplete="off" placeholder="Solo si lo dice la familia" class="obj-input">
    <div class="obj-ok" id="cod-ok" hidden></div>
    <div class="ayuda">Si la profesora ya la apuntó en el evento con el mismo teléfono, cuenta sola aunque no digan el código.</div></div>` };
  await pantallaForm({
    titulo: 'Inscribir en clase', tabla: 'inscripciones', modulo: 'inscripciones',
    volver: origen && origen.startsWith('#/') ? origen : clase ? `#/clase/${clase}` : alumna ? `#/alumna/${alumna}` : '#/inscripciones',
    valoresIniciales: { clase_id: clase, alumna_id: alumna },
    campos: [
      { k: 'alumna_id', label: 'Alumna', tipo: 'select', req: true, opciones: await intentar(opcionesAlumnas) },
      { k: 'clase_id', label: 'Clase', tipo: 'select', req: true, opciones: await intentar(() => opcionesClases(true)) },
      { k: 'fecha_alta', label: 'Desde', tipo: 'fecha', def: hoyISO() },
      ...(conCodigo ? [campoCodigo] : [])
    ],
    alGuardar: async (r) => {
      const cod = document.getElementById('f_codigo'), c = cod ? cod.value.trim() : '';
      if (!c) return;
      const res = await q(sb.rpc('objetivo_aplicar_codigo', { p_alumna: r.alumna_id, p_codigo: c }));
      if (res === 'codigo') aviso('Ese código no es de ninguna profesora: la inscripción sí se ha guardado', true);
      else if (res === 'ya') aviso('Inscrita. Esta alumna ya contaba para el objetivo de una profesora.');
    }
  });
  const cod = document.getElementById('f_codigo'), ok = document.getElementById('cod-ok');
  if (!cod) return;
  let t = null;
  cod.oninput = () => {
    clearTimeout(t);
    const c = cod.value.trim();
    if (!c) { ok.hidden = true; return; }
    t = setTimeout(async () => {
      const r = await intentar(async () => q(sb.rpc('objetivo_codigo', { p_codigo: c })));
      if (cod.value.trim() !== c) return;
      const x = r && r[0];
      ok.hidden = false; ok.classList.toggle('mal', !x);
      ok.innerHTML = x ? `${ico('check', 18)} <span>Cuenta para ${esc(x.profesora)} (+${eur(x.euros)}) · ${esc(x.evento)}${+x.cupon_euros > 0 && x.cupon_mes ? `<br>Cupón para la niña: ${eur(x.cupon_euros)} de descuento en la cuota de ${mesCupon(x)} si empieza en ${mesCupon(x)}.` : ''}</span>` : `${ico('alerta', 18)} <span>Ese código no es de ninguna profesora</span>`;
    }, 350);
  };
}

// Corregir las fechas de una alumna en una clase (si se puso mal al inscribirla)
async function formFechasInscripcion(id, params) {
  if (!puedeEditar('inscripciones')) return sinPermiso();
  const i = await q(sb.from('inscripciones').select('id,alumna_id,clase_id,fecha_alta,fecha_baja,alumnas(nombre,apellidos),clases(nombre)').eq('id', id).single());
  const volver = params.get('clase') ? `#/clase/${params.get('clase')}` : `#/alumna/${i.alumna_id}`;
  pintar(cabecera('Corregir fechas', { volver, sub: `${nomAlumna(i.alumnas)} · ${i.clases.nombre}` }) + `<main class="cont"><form class="form tarjeta" id="frm">
    <div class="campo"><label for="f_alta">En la clase desde</label><input id="f_alta" type="date" required value="${esc(i.fecha_alta)}"></div>
    ${i.fecha_baja ? `<div class="campo"><label for="f_baja">Hasta (día que la dejó)</label><input id="f_baja" type="date" required value="${esc(i.fecha_baja)}"></div>` : ''}
    <p class="nota">Esta fecha cuenta para saber en qué meses tiene que pagar la mensualidad de esta clase.</p>
    <button class="btn pri ancho" type="submit">Guardar</button>
  </form></main>`, false);
  document.getElementById('frm').onsubmit = async (ev) => {
    ev.preventDefault();
    const alta = document.getElementById('f_alta').value, fb = document.getElementById('f_baja'), baja = fb ? fb.value : null;
    if (baja && baja < alta) { aviso('La fecha de salida no puede ser antes de la de entrada', true); return; }
    try { await q(sb.from('inscripciones').update(baja ? { fecha_alta: alta, fecha_baja: baja } : { fecha_alta: alta }).eq('id', id)); aviso('Fechas corregidas'); location.hash = volver; }
    catch (e) { aviso(traducirError(e), true); }
  };
}

/* ---------- caja ---------- */
const SEL_CAJA = '*,clases(nombre),alumnas(nombre,apellidos),escuelas_amigas(nombre),eventos(titulo)';
// Mientras no esté hecha en la base de datos la migración 014 (apartados y evento), la caja funciona como antes
let cajaSinApartados = false;
const faltaApartado = (e) => /evento|apartado|PGRST200|PGRST204|42703|schema cache/i.test((e && (e.message || e.details || e.hint)) || '');
async function leerCaja(filtrar) {
  const tabla = S.admin ? 'caja_con_autor' : 'caja', viejo = SEL_CAJA.replace(',eventos(titulo)', '');
  if (!cajaSinApartados) {
    try { return await q(filtrar(sb.from(tabla).select(SEL_CAJA))); } catch (e) { if (!faltaApartado(e)) throw e; cajaSinApartados = true; }
  }
  return q(filtrar(sb.from(tabla).select(viejo)));
}
// Apartados de la caja: de dónde viene cada ingreso y en qué se va cada gasto
const APARTADOS = {
  ingreso: [['mensualidad', 'Mensualidad'], ['evento', 'Evento'], ['ventas', 'Ventas sueltas (antiguas)'], ['escuela_amiga', 'Escuela amiga'], ['otro', 'Otro ingreso']],
  gasto: [['limpieza', 'Limpieza'], ['papeleria', 'Papelería'], ['decoracion', 'Decoración'], ['material', 'Material y vestuario'], ['local', 'Local (alquiler, luz, agua)'], ['evento', 'Evento'], ['cambio', 'Cambio (se devuelve)'], ['equipo', 'Pago al equipo'], ['escuela_amiga', 'Escuela amiga'], ['otro', 'Otro gasto']]
};
// Los movimientos antiguos no tienen apartado: se deduce (con clase = mensualidad; con escuela = escuela amiga)
const apartadoDe = (x) => x.apartado || (x.escuela_amiga_id ? 'escuela_amiga' : x.tipo === 'ingreso' && x.clase_id ? 'mensualidad' : 'otro');
const nombreApartado = (tipo, a) => ((APARTADOS[tipo] || []).find(([k]) => k === a) || [0, 'Otros'])[1];
// El cambio (dinero que se saca para tener cambio y se repone) no es un gasto: no cuenta en los totales
const esCambio = (x) => x.tipo === 'gasto' && x.apartado === 'cambio';
const sumaCaja = (l) => { let i = 0, o = 0; l.forEach((x) => { if (esCambio(x)) return; if (x.tipo === 'ingreso') i += +x.importe; else o += +x.importe; }); return [i, o]; };
// Efectivo (lo que hay en la caja) y Banco (transferencia, tarjeta, Bizum). Sin forma de pago cuenta como efectivo
const esBanco = (x) => ['transferencia', 'tarjeta', 'bizum'].includes(x.metodo);
const sumaBolsas = (l) => ({ efectivo: sumaCaja(l.filter((x) => !esBanco(x))), banco: sumaCaja(l.filter(esBanco)) });
// "Efectivo 360 € · Banco 100 €" de un grupo de movimientos (solo lo que no es cero)
const lineaBolsas = (l, k = 0) => { const b = sumaBolsas(l); return [['Efectivo', b.efectivo[k]], ['Banco', b.banco[k]]].filter(([, v]) => v).map(([t, v]) => `${t} ${eur(v)}`).join(' · '); };
function bolsasCaja(movs) {
  const b = sumaBolsas(movs), neto = (v) => (v < 0 ? '−' : '') + eur(Math.abs(v));
  const bolsa = (cl, ic, t, [i, o]) => `<div class="bolsa ${cl}"><span class="bolsa-t">${ic} ${t}</span><b class="bolsa-eur">${neto(i - o)}</b><span class="bolsa-d">Entra ${eur(i)} · sale ${eur(o)}</span></div>`;
  return `<div class="bolsas">${bolsa('efectivo', '💶', 'Efectivo', b.efectivo)}${bolsa('banco', '🏦', 'Banco', b.banco)}</div>`;
}
// Ingresos en tres montones: mensualidades (cuotas de clase), eventos (actuaciones, festivales, camisetas…) y extras (escuela amiga, otros)
// Gasto de escuela amiga: se resta de lo que nos paga esa escuela (va en su cajón, no en Gastos)
const esGastoAmiga = (x) => x.tipo === 'gasto' && apartadoDe(x) === 'escuela_amiga';
const grupoIngreso = (x) => { const a = apartadoDe(x); return a === 'mensualidad' ? 'mensualidad' : a === 'evento' || a === 'ventas' ? 'eventos' : a === 'escuela_amiga' ? 'amiga' : 'extras'; };
// Las tres tarjetas de arriba son también el filtro: Ingresos (solo ingresos), Gastos (solo gastos), Balance (todo)
const TIPOS_CAJA = ['ingreso', 'gasto', 'todo'];
const tipoCaja = (params) => TIPOS_CAJA.includes(params.get('t')) ? params.get('t') : 'todo';
const filtrarTipo = (movs, t) => t === 'todo' ? movs : movs.filter((x) => x.tipo === t);
const totalesCaja = (i, o, base, t, ingresos = 'Ingresos') => `<div class="totales filtro">${[['ingreso', ingresos, 'in', i], ['gasto', 'Gastos', 'out', o], ['todo', 'Balance', '', i - o]]
  .map(([k, txt, c, v]) => `<button type="button" data-ir="${base}t=${k}" class="${t === k ? 'on' : ''}" aria-pressed="${t === k}"><small>${txt}</small><b class="${c}">${eur(v)}</b></button>`).join('')}</div>`;
const ordenRegistro = (a, b) => a.fecha.localeCompare(b.fecha) || String(a.creado_en || '').localeCompare(String(b.creado_en || ''));
// Un movimiento dentro de una tarjeta (o suelto en "Todas")
function movCaja(x, { conFecha = false, conClase = false, volver }) {
  const met = Object.fromEntries(METODOS), d = aFecha(x.fecha);
  const det = [conClase ? (x.clases ? x.clases.nombre : x.escuelas_amigas ? x.escuelas_amigas.nombre : '') : '', x.alumnas ? `${x.alumnas.nombre} ${x.alumnas.apellidos || ''}`.trim() : '',
    x.metodo ? met[x.metodo] : '', x.registrado_por ? 'por ' + x.registrado_por : ''].filter(Boolean).join(' · ');
  const href = editaMov(x) ? `#/caja/${x.id}/editar${volver ? '?volver=' + encodeURIComponent(volver) : ''}` : volver;
  return `<a class="mov" href="${esc(href)}">${conFecha ? `<span class="mov-dia"><b>${d.getDate()}</b>${DIAS_ABR[diaISO(d)]}</span>` : `<span class="mov-tipo ${x.tipo === 'ingreso' ? 'bg-in' : 'bg-out'}"></span>`}
    <span class="txt"><span class="tit">${esc(x.concepto)}</span>${det ? `<span class="det">${esc(det)}</span>` : ''}</span>
    ${x.tipo === 'gasto' && !esCambio(x) ? `<span class="chip-pago ${esBanco(x) ? 'banco' : 'efectivo'}">${esBanco(x) ? 'Banco' : 'Efectivo'}</span>` : ''}<b class="${x.tipo === 'ingreso' ? 'in' : 'out'}">${x.tipo === 'ingreso' ? '+' : '−'}${eur(x.importe)}</b>${S.admin ? `<span class="vt-borrar mov-borrar" role="button" data-borrar-mov="${x.id}" data-concepto="${esc(x.concepto)}" data-importe="${x.importe}" aria-label="Borrar este movimiento">${ico('papelera', 16)}</span>` : ''}</a>`;
}
// Tarjetas por apartado: cada clase (mensualidades), cada evento, ventas, limpieza…; lo que no encaja va en "Otros"
function cajaPorClase(movs, { conFecha, volver, juntarPilates = true }) {
  const grupos = new Map();
  movs.slice().sort(ordenRegistro).forEach((x) => {
    const a = apartadoDe(x);
    const [k, nombre, orden, estilo] = juntarPilates && esPilatesMov(x) ? ['pilates', 'Pilates', 0, '']
      : a === 'mensualidad' && x.clase_id ? ['c' + x.clase_id, x.clases ? x.clases.nombre : 'Clase', 0, '']
      : a === 'evento' && x.evento_id ? ['v' + x.evento_id, 'Evento · ' + (x.eventos ? x.eventos.titulo : ''), 1, 'externa']
      : a === 'escuela_amiga' && x.escuela_amiga_id ? ['e' + x.escuela_amiga_id, x.escuelas_amigas ? x.escuelas_amigas.nombre : 'Escuela amiga', 2, 'externa']
      : a === 'otro' || a === 'mensualidad' || a === 'evento' ? ['otros', 'Otros', 9, 'otros'] : ['a' + a, nombreApartado(x.tipo, a), 3, 'apart'];
    if (!grupos.has(k)) grupos.set(k, { nombre, orden, estilo, amiga: a === 'escuela_amiga', privada: k === 'pilates', l: [] });
    grupos.get(k).l.push(x);
  });
  return [...grupos.values()].sort((a, b) => a.orden - b.orden || a.nombre.localeCompare(b.nombre, 'es')).map((g) => {
    const [i, o] = sumaCaja(g.l);
    return `<details class="caja-clase ${g.estilo}${g.privada ? ' privada' : ''}"><summary class="cc-cab"><span><h3>${esc(g.nombre)}${g.privada ? candadoCaja : ''}</h3><small>${g.l.length} movimiento${g.l.length === 1 ? '' : 's'}${g.amiga ? ' · Escuela amiga' : ''}</small></span>
      <span class="cc-tot">${i ? `<b class="in">+${eur(i)}</b>` : ''}${o ? `<b class="out">−${eur(o)}</b>` : ''}</span><span class="cc-flecha">${ico('sig', 20)}</span></summary>
      <div class="cc-movs">${g.l.map((x) => movCaja(x, { conFecha, volver })).join('')}</div></details>`;
  }).join('');
}
// Un pago de mensualidad: abre el movimiento; la administración tiene la papelera al lado
function movMens(x, titulo, clase, volver) {
  const met = Object.fromEntries(METODOS), det = [x.metodo ? met[x.metodo] : '', x.registrado_por ? 'por ' + x.registrado_por : ''].filter(Boolean).join(' · ');
  const href = editaMov(x) ? `#/caja/${x.id}/editar${volver ? '?volver=' + encodeURIComponent(volver) : ''}` : '';
  return `<${href ? `a href="${esc(href)}"` : 'div'} class="mov ${clase}"><span class="mov-tipo bg-in"></span><span class="txt"><span class="tit">${titulo}</span>${det ? `<span class="det">${esc(det)}</span>` : ''}</span>
    <b class="in">${eur(x.importe)}</b>${S.admin ? `<span class="vt-borrar mov-borrar" role="button" data-borrar-mov="${x.id}" data-concepto="${esc(x.concepto)}" data-importe="${x.importe}" aria-label="Borrar este pago">${ico('papelera', 16)}</span>` : ''}</${href ? 'a' : 'div'}>`;
}
// Clases privadas (Pilates) en la caja: salen con candado (María no las ve: se lo impide la base de datos)
const esPrivada = (claseId) => !!(S.privadas && S.privadas.has(claseId));
// ¿Es de la caja de Pilates? Con la 026 lo dice el propio movimiento; sin ella, los cobros de las clases privadas
const esPilatesMov = (x) => x.pilates === true || (x.pilates === undefined && !!x.clase_id && esPrivada(x.clase_id));
const editaMov = (x) => esPilatesMov(x) ? escribeCajaPilates() : puedeEditar('caja');
// Qué caja se ve: quien ve las dos (la administración, Adela) elige Todo, General o Pilates; el resto ve la suya
const eligeCaja = () => puedeVer('caja') && veCajaPilates();
const vistaCaja = (params) => !puedeVer('caja') ? 'pilates' : !veCajaPilates() ? 'general'
  : ['general', 'pilates'].includes(params.get('c')) ? params.get('c') : 'todo';
const deVistaCaja = (movs, c) => c === 'todo' ? movs : movs.filter((x) => esPilatesMov(x) === (c === 'pilates'));
const botonesCaja = (c, ir) => eligeCaja() ? `<div class="filtros cajas">${[['todo', 'Todo'], ['general', 'General'], ['pilates', 'Pilates']]
  .map(([k, txt]) => `<button data-ir="${ir(k)}" class="${c === k ? 'on' : ''}" aria-pressed="${c === k}">${txt}</button>`).join('')}</div>` : '';
const candadoCaja = ` <span class="candado" title="Clase privada: solo la ven la administración, quien tenga el permiso Pilates y su profesora">${ico('candado', 14)}</span>`;
// Mensualidad: por clase, alumnas que han pagado (y las que faltan) y lo cobrado; arriba el total de todas las clases
// Cobro rápido de la mensualidad: las alumnas que siguen en la clase salen ya cargadas como "Pendiente";
// al tocarlas se elige cuánto (completo, medio u otra cantidad) y queda cobrada en efectivo (las mensualidades se cobran siempre en efectivo). Desde ahí también se da de baja.
const PRECIOS_MES = [['completo', 'Completo', CUOTA_MES], ['medio', 'Medio', 20]];
function filaPendiente(f, g) {
  const a = f.ins.alumnas || {}, media = a.cuota === 'media';
  if (!S.cajaCobro || g.privada || !puedeEditar('caja')) return `<div class="mov falta"><span class="mov-tipo"></span><span class="txt"><span class="tit">${esc(f.nombre)}</span></span><b>Pendiente</b></div>`;
  const defecto = media ? 'medio' : 'completo';
  return `<div class="reserva mens-pend" data-clase="${g.id}" data-alumna="${f.ins.alumna_id}" data-ins="${f.ins.id || ''}" data-alta="${f.ins.fecha_alta || ''}" data-nombre="${esc(f.nombre)}" data-nclase="${esc(g.nombre)}">
    <button type="button" class="txt mp-abrir"><span class="tit">${esc(f.nombre)}</span><span class="det">Pendiente${media ? ' · ½ mes' : ''}</span></button>
    <button type="button" class="vt-cobrar mp-abrir">Cobrar</button>
    <div class="mp-panel" hidden>
      <small class="mp-et">¿Cuánto?</small>
      <div class="vt-metodos pv-precios">${PRECIOS_MES.map(([k, t, imp]) => `<button type="button" data-mp-precio="${k}" data-imp="${imp}" class="${k === defecto ? 'activo' : ''}">${t}<small>${imp} €</small></button>`).join('')}<button type="button" data-mp-precio="otro">Otro</button>
        <div class="pv-otro mp-otro" hidden><input type="text" inputmode="decimal" placeholder="Cantidad en €" aria-label="Otra cantidad en euros"></div></div>
      <div class="obj-cupon mp-cupon" hidden></div>
      <button type="button" class="btn pri ancho" data-mp-pagar="efectivo">${ico('euro', 18)} Cobrar en efectivo</button>
      ${puedeEditar('inscripciones') && f.ins.id ? `<button type="button" class="mp-baja">${ico('papelera', 16)} Dar de baja de la clase</button>` : ''}
    </div></div>`;
}
function activarCobroRapido() {
  const cc = S.cajaCobro; if (!cc) return;
  S.ccAbiertas = S.ccAbiertas || new Set();
  $app.querySelectorAll('details[data-cc]').forEach((d) => d.addEventListener('toggle', () => { if (d.dataset.cc) S.ccAbiertas[d.open ? 'add' : 'delete'](d.dataset.cc); }));
  const recargar = async () => { const y = window.scrollY; await router(); window.scrollTo(0, y); };
  $app.querySelectorAll('.mens-pend').forEach((fila) => {
    const panel = fila.querySelector('.mp-panel'), otro = fila.querySelector('.mp-otro'), cup = fila.querySelector('.mp-cupon');
    let precio = fila.querySelector('[data-mp-precio].activo').dataset.mpPrecio, cupon = null, mirado = false;
    const base = () => { const b = fila.querySelector(`[data-mp-precio="${precio}"]`); return precio === 'otro' ? importeValido(otro.querySelector('input').value.trim()) : +b.dataset.imp; };
    fila.querySelectorAll('.mp-abrir').forEach((b) => b.onclick = async () => {
      panel.hidden = !panel.hidden;
      if (panel.hidden || mirado) return;
      mirado = true;   // Cupón del objetivo extra (029): si lo tiene para este mes, se resta solo
      const r = await intentar(async () => q(sb.rpc('cupon_alumna', { p_alumna: fila.dataset.alumna, p_fecha: cc.fecha })));
      const x = r && r[0]; if (!x) return;
      cupon = x; cup.innerHTML = `<div class="obj-et">${ico('euro', 16)} Tiene cupón ${esc(x.codigo || '')}</div><b>−${eur(x.euros)} en esta cuota</b>`; cup.hidden = false;
    });
    fila.querySelectorAll('[data-mp-precio]').forEach((b) => b.onclick = () => {
      precio = b.dataset.mpPrecio; fila.querySelectorAll('[data-mp-precio]').forEach((x) => x.classList.toggle('activo', x === b));
      otro.hidden = precio !== 'otro'; if (!otro.hidden) otro.querySelector('input').focus();
    });
    fila.querySelectorAll('[data-mp-pagar]').forEach((b) => b.onclick = async () => {
      const imp0 = base();
      if (!imp0) { aviso('Escribe la cantidad que ha pagado, en euros', true); otro.querySelector('input').focus(); return; }
      const imp = cupon ? Math.max(0, Math.round((imp0 - cupon.euros) * 100) / 100) : imp0;
      if (!(imp > 0)) { aviso('Con el cupón no queda nada que cobrar', true); return; }
      const botones = fila.querySelectorAll('button'); botones.forEach((x) => { x.disabled = true; });
      const concepto = `Mensualidad de ${cc.mes}${precio === 'medio' ? ' · medio mes' : ''}${cupon ? ` (cupón ${cupon.codigo || ''} −${eur(cupon.euros)})` : ''}`;
      try {
        const nuevo = await q(sb.from('caja').insert({ fecha: cc.fecha, tipo: 'ingreso', apartado: 'mensualidad', clase_id: fila.dataset.clase, alumna_id: fila.dataset.alumna, importe: imp, concepto, metodo: b.dataset.mpPagar }).select('id').single());
        if (cupon && nuevo && nuevo.id) { try { await q(sb.rpc('usar_cupon', { p_interesada: cupon.interesada_id, p_caja: nuevo.id })); } catch (e) { aviso('Cobrado, pero no se pudo marcar el cupón como usado', true); } }
        S.ccAbiertas.add(fila.dataset.clase); aviso(`Cobrado: ${fila.dataset.nombre} · ${eur(imp)}`); await recargar();
      } catch (e) { aviso(traducirError(e), true); botones.forEach((x) => { x.disabled = false; }); }
    });
    const bj = fila.querySelector('.mp-baja');
    if (bj) bj.onclick = async () => {
      // Deja de salir desde este mes: la baja se pone el último día del mes anterior (lo de antes se queda como estaba)
      const d = new Date(aFecha(cc.ini)); d.setDate(d.getDate() - 1);
      const baja = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
      if (fila.dataset.alta > baja) { aviso('Se apuntó este mismo mes: corrige sus fechas desde la clase', true); location.hash = `#/inscripcion/${fila.dataset.ins}?clase=${fila.dataset.clase}`; return; }
      if (!confirm(`¿Dar de baja a ${fila.dataset.nombre} de ${fila.dataset.nclase}?\n\nDeja de salir en la caja desde ${cc.mes}. Su ficha y lo que ya pagó se quedan.`)) return;
      bj.disabled = true;
      try { await q(sb.from('inscripciones').update({ fecha_baja: baja }).eq('id', fila.dataset.ins)); S.ccAbiertas.add(fila.dataset.clase); aviso(`${fila.dataset.nombre} ya no sale en ${fila.dataset.nclase}`); await recargar(); }
      catch (e) { aviso(traducirError(e), true); bj.disabled = false; }
    };
  });
}
// En el balance: cuántas alumnas de las clases (sin Pilates) faltan por pagar este mes
const faltanMens = (men, ins) => {
  if (!ins) return '';
  const pag = new Set(men.filter(esCuota).map((x) => x.clase_id + '|' + x.alumna_id));
  const n = new Set(ins.filter((x) => !esPrivada(x.clase_id)).map((x) => x.clase_id + '|' + x.alumna_id).filter((k) => !pag.has(k))).size;
  return n ? `Faltan ${n} por cobrar` : '';
};
const esCuota = (x) => x.tipo === 'ingreso' && apartadoDe(x) === 'mensualidad' && x.alumna_id && x.clase_id;
function cajaMensualidad(movs, ins, volver, { juntarPilates = true, titulo = 'Total mensualidades' } = {}) {
  const grupos = new Map(), nom = (al) => al ? `${al.nombre} ${al.apellidos || ''}`.trim() : 'Alumna';
  const grupo = (id, nombre) => { if (!grupos.has(id)) grupos.set(id, { id, nombre, privada: esPrivada(id), al: new Map(), faltan: new Map(), total: 0 }); return grupos.get(id); };
  movs.filter(esCuota).forEach((x) => {
    const g = grupo(x.clase_id, x.clases ? x.clases.nombre : 'Clase'), a = g.al.get(x.alumna_id) || { nombre: nom(x.alumnas), importe: 0, n: 0, movs: [] };
    a.importe += +x.importe; a.n++; a.movs.push(x); g.al.set(x.alumna_id, a); g.total += +x.importe;
  });
  (ins || []).forEach((x) => { const g = grupo(x.clase_id, x.clases ? x.clases.nombre : 'Clase'); if (!g.al.has(x.alumna_id)) g.faltan.set(x.alumna_id, { nombre: nom(x.alumnas), ins: x }); });
  const lista = [...grupos.values()].sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
  const nAl = lista.reduce((t, g) => t + g.al.size, 0), nFal = lista.reduce((t, g) => t + g.faltan.size, 0), total = lista.reduce((t, g) => t + g.total, 0);
  const porNombre = (a, b) => a.localeCompare(b, 'es');
  const tarjeta = (g) => {
    const n = g.al.size, de = ins ? ` de ${n + g.faltan.size}` : '';
    // Cada pago se abre para corregirlo; con dos o más pagos salen uno a uno debajo (así se ve y se borra un cobro repetido)
    const pagadas = [...g.al.values()].sort((a, b) => porNombre(a.nombre, b.nombre)).map((a) => a.n === 1
      ? movMens(a.movs[0], esc(a.nombre), '', volver)
      : `<div class="mov"><span class="mov-tipo bg-in"></span><span class="txt"><span class="tit">${esc(a.nombre)}</span><span class="det">${a.n} pagos</span></span><b class="in">${eur(a.importe)}</b></div>`
        + a.movs.map((x) => movMens(x, `Pago del ${fechaCorta(x.fecha)}`, 'mov-sub', volver)).join('')).join('');
    const faltan = [...g.faltan.values()].sort((a, b) => porNombre(a.nombre, b.nombre)).map((f) => filaPendiente(f, g)).join('');
    const nueva = S.cajaCobro && !g.privada && puedeEditar('inscripciones') && g.id ? `<a class="mp-nueva" href="#/inscripcion/nueva?clase=${g.id}&volver=${encodeURIComponent(volver || '#/caja')}">${ico('mas', 18)} Apuntar otra alumna en esta clase</a>` : '';
    return `<details class="caja-clase${g.privada ? ' privada' : ''}" data-cc="${g.id || ''}"${S.ccAbiertas && S.ccAbiertas.has(g.id) ? ' open' : ''}><summary class="cc-cab"><span><h3>${esc(g.nombre)}${g.privada ? candadoCaja : ''}</h3><small>${n}${de} alumna${n === 1 && !de ? '' : 's'} pagada${n === 1 && !de ? '' : 's'}${g.faltan.size ? ` · faltan ${g.faltan.size}` : ''}</small></span>
      <span class="cc-tot"><b class="in">${eur(g.total)}</b></span><span class="cc-flecha">${ico('sig', 20)}</span></summary>
      <div class="cc-movs">${pagadas}${faltan}${nueva}</div></details>`;
  };
  // Las clases privadas (Pilates) van juntas en una sola tarjeta con la suma de todas; dentro, cada clase con lo suyo
  const privadas = juntarPilates ? lista.filter((g) => g.privada) : [], pn = privadas.reduce((t, g) => t + g.al.size, 0), pf = privadas.reduce((t, g) => t + g.faltan.size, 0);
  const tarjetas = lista.filter((g) => !privadas.includes(g)).map(tarjeta).join('') + (privadas.length ? `<details class="caja-clase privada cc-grupo"><summary class="cc-cab"><span><h3>Pilates${candadoCaja}</h3><small>${privadas.length} clase${privadas.length === 1 ? '' : 's'} · ${pn}${ins ? ` de ${pn + pf}` : ''} pagada${pn === 1 && !ins ? '' : 's'}${pf ? ` · faltan ${pf}` : ''}</small></span>
      <span class="cc-tot"><b class="in">${eur(privadas.reduce((t, g) => t + g.total, 0))}</b></span><span class="cc-flecha">${ico('sig', 20)}</span></summary>
      <div class="cc-sub">${privadas.map(tarjeta).join('')}</div></details>` : '');
  return totalCaja('', titulo, `${nAl} alumna${nAl === 1 ? '' : 's'} pagada${nAl === 1 ? '' : 's'}`, ins && nFal ? `Faltan ${nFal}` : '', total) + tarjetas;
}
const totalCaja = (clase, titulo, linea, extra, importe) => `<div class="mens-total ${clase}"><span><small>${titulo}</small>${linea ? `<b>${linea}</b>` : ''}${extra ? `<em>${extra}</em>` : ''}</span><b class="mens-eur">${eur(importe)}</b></div>`;
// Movimientos del mes según la tarjeta pulsada arriba (Ingresos, Gastos o Balance), agrupados por clase
// Cajón de eventos y ventas: lo cobrado este mes en cada evento y lo que falta por cobrar de sus reservas
const esDeEvento = (x) => x.tipo === 'ingreso' && apartadoDe(x) === 'evento' && x.evento_id;
function cajaVentas(movs, pendientes, { conFecha, volver } = {}) {
  const sueltos = movs.filter((x) => x.tipo === 'ingreso' && grupoIngreso(x) === 'eventos' && !esDeEvento(x)), [ts] = sumaCaja(sueltos);
  const grupos = new Map(), grupo = (id, titulo) => { if (!grupos.has(id)) grupos.set(id, { titulo, cob: [], pen: [] }); return grupos.get(id); };
  movs.filter(esDeEvento).forEach((x) => grupo(x.evento_id, x.eventos ? x.eventos.titulo : 'Evento').cob.push(x));
  (pendientes || []).forEach((r) => grupo(r.evento_id, r.eventos ? r.eventos.titulo : 'Evento').pen.push(r));
  if (!grupos.size && !sueltos.length) return vacio('Sin eventos ni ventas este mes.');
  const lista = [...grupos.entries()].sort((a, b) => a[1].titulo.localeCompare(b[1].titulo, 'es'));
  const total = lista.reduce((t, [, g]) => t + g.cob.reduce((u, x) => u + +x.importe, 0), 0);
  const nCob = lista.reduce((t, [, g]) => t + g.cob.length, 0), nPen = lista.reduce((t, [, g]) => t + g.pen.length, 0);
  const tarjetas = lista.map(([id, g]) => {
    const cob = g.cob.reduce((t, x) => t + +x.importe, 0), falta = g.pen.reduce((t, r) => t + +r.importe, 0);
    return `<a class="caja-clase externa enlace-ev" href="#/evento/${id}"><span class="cc-cab"><span><h3>${esc(g.titulo)}</h3><small>${g.cob.length} cobro${g.cob.length === 1 ? '' : 's'}${g.pen.length ? ` · faltan ${g.pen.length} (${eur(falta)})` : ''}</small></span>
      <span class="cc-tot"><b class="in">${eur(cob)}</b></span><span class="cc-flecha">${ico('sig', 20)}</span></span></a>`;
  }).join('');
  const n = nCob + sueltos.length;
  return totalCaja('ventas', 'Total eventos', `${n} cobro${n === 1 ? '' : 's'}`, nPen ? `Faltan ${nPen} por cobrar` : '', total + ts) + tarjetas + (sueltos.length ? cajaPorClase(sueltos, { conFecha, volver }) : '');
}
// Lo que se ve debajo del calendario según la tarjeta de arriba y el botón elegido
const SUBCAJA = { ingreso: [['mensualidad', 'Mensualidad'], ['amiga', 'Amiga'], ['eventos', 'Eventos'], ['total', 'Total']], gasto: [['extras', 'Extras'], ['cambio', 'Cambio']] };
const subCaja = (params, t) => { const l = SUBCAJA[t] || [], s = params.get('s'); return l.some(([k]) => k === s) ? s : l.length ? l[0][0] : ''; };
const filtrosCaja = (base, t, s) => SUBCAJA[t] ? `<div class="filtros">${SUBCAJA[t].map(([k, txt]) => `<button data-ir="${base}&t=${t}&s=${k}" class="${s === k ? 'on' : ''}">${txt}</button>`).join('')}</div>` : '';
// Resumen en filas: Mensualidades 400 € ›, Eventos 90 € ›…
const filaResumen = (txt, det, imp, href, clase = 'in', fila = '') => `<a class="mov ${fila}" href="${href}"><span class="txt"><span class="tit">${txt}</span>${det ? `<span class="det">${det}</span>` : ''}</span><b class="${clase}">${imp}</b>${ico('sig', 16)}</a>`;
function cajaCambio(cambios, editar) {
  const fuera = cambios.filter((x) => !x.devuelto_en), tf = fuera.reduce((t, x) => t + +x.importe, 0);
  const dia = (f) => aFecha(f).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' });
  const filas = cambios.slice().sort((a, b) => (!!a.devuelto_en - !!b.devuelto_en) || a.fecha.localeCompare(b.fecha)).map((x) => `<div class="reserva ${x.devuelto_en ? 'pagada' : ''}">
    <span class="txt"><span class="tit">${esc(x.concepto || 'Cambio')}</span><span class="det">${esc(['Sacado el ' + dia(x.fecha), x.registrado_por ? 'por ' + x.registrado_por : ''].filter(Boolean).join(' · '))}</span>${x.devuelto_en ? `<span class="det devuelto">Devuelto el ${esc(dia(x.devuelto_en))}</span>` : '<span class="det">Aún sin devolver</span>'}</span>
    <b>${eur(x.importe)}</b>${x.devuelto_en ? `<span class="vt-ok">${ico('check', 16)} Devuelto</span>` : editar ? `<button class="vt-cobrar" data-devuelto="${x.id}">Devuelto</button>` : '<span class="chip gris">Fuera</span>'}</div>`).join('');
  return totalCaja('cambio', 'Cambio fuera de la caja', fuera.length ? `${fuera.length} sin devolver` : 'Todo devuelto', 'No cuenta como gasto', tf)
    + (filas ? `<div class="tarjeta reservas">${filas}</div>` : vacio('No se ha sacado cambio este mes.'));
}
function cajaMes(movs, t, s, ins, { conFecha = true, volver, pendientes = [], cambios = [], base, c, amiga = null }) {
  const [i, o] = sumaCaja(movs), ing = movs.filter((x) => x.tipo === 'ingreso'), gas = movs.filter((x) => x.tipo === 'gasto' && !esCambio(x));
  // En "Todo", el resumen enseña la caja general por apartados y Pilates en una fila aparte
  const pil = c === 'todo' ? movs.filter(esPilatesMov) : [], gen = c === 'todo' ? movs.filter((x) => !esPilatesMov(x)) : movs;
  const por = (g) => gen.filter((x) => x.tipo === 'ingreso' && grupoIngreso(x) === g), suma = (l) => sumaCaja(l)[0];
  const [men, evs, ext, ami] = ['mensualidad', 'eventos', 'extras', 'amiga'].map(por), fuera = cambios.filter((x) => !x.devuelto_en).reduce((t, x) => t + +x.importe, 0);
  const ir = (tt, ss) => `${base}&t=${tt}&s=${ss}`;
  if (t === 'ingreso' && s === 'mensualidad') {
    const men = ing.filter((x) => grupoIngreso(x) === 'mensualidad'), sueltas = men.filter((x) => !esCuota(x));
    return `<div class="lista">${cajaMensualidad(men, ins, volver)}${sueltas.length ? `<div class="seccion">Otras mensualidades</div>${cajaPorClase(sueltas, { conFecha, volver })}` : ''}</div>`;
  }
  if (t === 'ingreso' && s === 'amiga') return `<div class="lista">${cajaAmiga(ing.filter((x) => grupoIngreso(x) === 'amiga'), amiga, { conFecha, volver, gastos: gas.filter((x) => esGastoAmiga(x) && !esPilatesMov(x)) })}</div>`;
  if (t === 'ingreso' && s === 'eventos') return `<div class="lista">${cajaVentas(ing.filter((x) => grupoIngreso(x) === 'eventos'), pendientes, { conFecha, volver })}${puedeEditar('eventos') ? `<a class="btn pri" href="#/evento/nuevo?venta=1">${ico('mas')} Nueva venta o evento</a>` : ''}</div>`;
  if (t === 'ingreso') {
    const [mt, et, xt, at] = ['mensualidad', 'eventos', 'extras', 'amiga'].map((g) => ing.filter((x) => grupoIngreso(x) === g));
    return `<div class="lista">${totalCaja('solo', 'Total ingresos del mes', lineaBolsas(ing), '', i)}
    <div class="tarjeta reservas">${filaResumen('Mensualidades', `${mt.length} cobro${mt.length === 1 ? '' : 's'}`, eur(suma(mt)), ir('ingreso', 'mensualidad'))}${at.length ? filaResumen('Escuela amiga', `${at.length} cobro${at.length === 1 ? '' : 's'}`, eur(suma(at)), ir('ingreso', 'amiga')) : ''}${filaResumen('Eventos', `${et.length} cobro${et.length === 1 ? '' : 's'}`, eur(suma(et)), ir('ingreso', 'eventos'))}</div>
    ${xt.length ? `<div class="seccion">Extras · ${eur(suma(xt))}</div>${cajaPorClase(xt, { conFecha, volver })}` : ''}</div>`;
  }
  if (t === 'gasto' && s === 'cambio') return `<div class="lista">${cajaCambio(cambios, puedeEditar('caja'))}</div>`;
  if (t === 'gasto') return `<div class="lista">${totalCaja('gasto', 'Total gastos', `${gas.length} gasto${gas.length === 1 ? '' : 's'}`, lineaBolsas(gas, 1), o)}${gas.length ? cajaPorClase(gas, { conFecha, volver }) : vacio('Sin gastos este mes.')}</div>`;
  // Balance: todo junto
  // Los gastos del día a día (limpieza, papelería, local…) se restan solos de las mensualidades; los de un evento, de Eventos;
  // los de la escuela amiga, de lo que nos paga. Arriba sale grande lo que queda de mensualidades.
  const cont = gen.filter(esContab), [, co] = sumaCaja(cont), [gi, go] = sumaCaja(gen), [pi, po] = sumaCaja(pil), neto = (v) => (v < 0 ? '−' : '+') + eur(Math.abs(v));
  const amiG = gen.filter((x) => esGastoAmiga(x) && !esContab(x)), [, ag] = sumaCaja(amiG), ai = suma(ami);
  const evG = gen.filter((x) => x.tipo === 'gasto' && apartadoDe(x) === 'evento' && !esContab(x)), [, eg] = sumaCaja(evG), ei = suma(evs);
  const diaG = gen.filter((x) => x.tipo === 'gasto' && !esCambio(x) && !esContab(x) && !amiG.includes(x) && !evG.includes(x)), [, dg] = sumaCaja(diaG), mi = suma(men);
  const queda = netoMensualidades(mi, dg, faltanMens(men, ins), ir('ingreso', 'mensualidad'));
  return `<div class="lista">${totalCaja('balance', 'Balance del mes', c === 'todo' ? `General ${eur(gi - go)} · Pilates ${eur(pi - po)}` : `Ingresos ${eur(i)} · Gastos ${eur(o)}`, fuera ? `Cambio fuera: ${eur(fuera)} (no cuenta)` : '', i - o)}${queda}${bolsasCaja(movs)}
    <div class="tarjeta reservas">${filaResumen('Mensualidades', ['Cobrado', lineaBolsas(men)].filter(Boolean).join(' · '), '+' + eur(mi), ir('ingreso', 'mensualidad'))}${filaResumen('Gastos', 'Ya restados de las mensualidades', '−' + eur(dg), c === 'todo' ? `${base.replace('c=todo', 'c=general')}&t=gasto&s=extras` : ir('gasto', 'extras'), 'out', 'mov-resta')}${c === 'todo' ? filaResumen(`Pilates${candadoCaja}`, `Cobros ${eur(pi)} · gastos ${eur(po)}`, neto(pi - po), base.replace('c=todo', 'c=pilates'), pi - po < 0 ? 'out' : 'in') : ''}${ami.length || amiG.length ? filaResumen('Escuela amiga', amiG.length ? `Nos pagan ${eur(ai)} · gastos ${eur(ag)}` : ['Lo que nos pagan', lineaBolsas(ami)].filter(Boolean).join(' · '), neto(ai - ag), ir('ingreso', 'amiga'), ai - ag < 0 ? 'out' : 'in') : ''}${filaResumen('Eventos', evG.length ? `Cobrado ${eur(ei)} · gastos ${eur(eg)}` : lineaBolsas(evs), evG.length ? neto(ei - eg) : '+' + eur(ei), ir('ingreso', 'eventos'), ei - eg < 0 ? 'out' : 'in')}${filaResumen('Extras', ['Otros ingresos', lineaBolsas(ext)].filter(Boolean).join(' · '), '+' + eur(suma(ext)), ir('ingreso', 'total'))}${cont.length || veContab() ? filaResumen(`Contabilidad${candadoCaja}`, ['Pagos al equipo y compras', lineaBolsas(cont, 1)].filter(Boolean).join(' · '), '−' + eur(co), `#/contabilidad?mes=${(base.match(/mes=([\d-]+)/) || [0, hoyISO().slice(0, 7)])[1]}`, 'out') : ''}${fuera ? filaResumen('Cambio fuera', 'Se repone a fin de mes', eur(fuera), ir('gasto', 'cambio'), '') : ''}</div></div>`;
}
// Tarjeta morada del balance: lo que queda de las mensualidades después de restar los gastos del día a día
const netoMensualidades = (mi, dg, faltan, href) => `<a class="neto-mens" href="${href}"><span class="nm-t">Te quedan de mensualidades</span><b class="nm-eur">${mi - dg < 0 ? '−' : ''}${eur(Math.abs(mi - dg))}</b>
  <span class="nm-cuenta"><span>Cobrado <b>${eur(mi)}</b></span><span class="nm-menos">−</span><span>Gastos <b>${eur(dg)}</b></span></span>${faltan ? `<span class="nm-falta">${faltan}</span>` : ''}</a>`;
// Cajón Escuela amiga: una tarjeta por escuela con lo que nos ha pagado; si lleva lista, cada alumna con su cuota
// (mes completo o medio mes) o pendiente, el total de alumnas y lo cobrado a todas. La lista solo la ve quien ve la contabilidad.
function cajaAmiga(movs, info, { conFecha, volver, gastos = [] }) {
  const { pagos = [], clases = [], escuelas = [] } = info || {};
  const ids = [...new Set([...movs.map((x) => x.escuela_amiga_id), ...gastos.map((x) => x.escuela_amiga_id), ...pagos.map((p) => p.persona.slice(2))].filter(Boolean))];
  const nombreDe = (id) => { const cl = clases.filter((c) => c.escuela_amiga_id === id && c.activa), e = escuelas.find((x) => x.id === id);
    return cl.length === 1 ? cl[0].nombre : e ? e.nombre : (movs.find((x) => x.escuela_amiga_id === id && x.escuelas_amigas) || { escuelas_amigas: { nombre: 'Escuela amiga' } }).escuelas_amigas.nombre; };
  const tg = sumaCaja(gastos)[1], total = suma0(movs) - tg;
  const tarjetas = ids.map((id) => {
    const l = movs.filter((x) => x.escuela_amiga_id === id), g = gastos.filter((x) => x.escuela_amiga_id === id), sg = sumaCaja(g)[1], p = pagos.find((x) => x.persona === 'a:' + id), e = escuelas.find((x) => x.id === id) || {};
    const det = (p && p.detalle) || [], pag = det.filter((x) => x.pagado), cobradoAl = redondeo(pag.reduce((a, x) => a + +x.importe, 0)), nuestro = suma0(l);
    const sub = (det.length ? `${det.length} alumnas · ${pag.length} pagadas · cobrado a alumnas ${eur(cobradoAl)}` : `${l.length} cobro${l.length === 1 ? '' : 's'}`) + (g.length ? ` · ${g.length} gasto${g.length === 1 ? '' : 's'}` : '');
    // Lo que nos paga menos los gastos que se le restan = lo que nos queda
    const resta = g.length ? `<div class="amiga-mov">Gastos que se restan</div>${g.map((x) => movCaja(x, { conFecha, volver })).join('')}
      <div class="amiga-pie amiga-neto"><span>Nos paga</span><b>${eur(nuestro)}</b><span>Gastos que se restan</span><b class="out">−${eur(sg)}</b><span>Nos queda</span><b class="${nuestro - sg < 0 ? 'out' : 'in'}">${eur(nuestro - sg)}</b></div>` : '';
    const anadir = puedeEditar('caja') ? `<a class="mp-nueva" href="#/caja/nuevo?tipo=gasto&apartado=escuela_amiga&escuela=${id}&volver=${encodeURIComponent(volver || '#/caja')}">${ico('mas', 18)} Apuntar un gasto que se resta</a>` : '';
    const filas = det.slice().sort((a, b) => (b.pagado - a.pagado) || a.nombre.localeCompare(b.nombre, 'es')).map((x) => `<div class="mov ${x.pagado ? '' : 'falta'}"><span class="mov-tipo ${x.pagado ? 'bg-in' : ''}"></span>
      <span class="txt"><span class="tit">${esc(x.nombre)}</span><span class="det">${x.tipo === 'medio' ? 'Medio mes' : 'Mes completo'}${x.telefono ? ' · ' + esc(x.telefono) : ''}</span></span><b class="${x.pagado ? 'in' : ''}">${x.pagado ? eur(x.importe) : 'Pendiente'}</b></div>`).join('');
    const pie = det.length ? `<div class="amiga-pie"><span>Cobrado a ${pag.length} de ${det.length} alumnas</span><b>${eur(cobradoAl)}</b>
        <span>Para Blackstars · ${pctTxt(e.porcentaje_nuestro)}</span><b class="in">${eur(redondeo(cobradoAl * (+e.porcentaje_nuestro || 0) / 100))}</b>
        <span>Para la escuela amiga</span><b>${eur(redondeo(cobradoAl - cobradoAl * (+e.porcentaje_nuestro || 0) / 100))}</b></div>` : '';
    return `<details class="caja-clase externa"><summary class="cc-cab"><span><h3>${esc(nombreDe(id))}</h3><small>${sub}</small></span>
      <span class="cc-tot">${nuestro || sg ? `<b class="${nuestro - sg < 0 ? 'out' : 'in'}">${nuestro - sg < 0 ? '−' : '+'}${eur(Math.abs(nuestro - sg))}</b>` : '<b class="gris">Sin cobrar</b>'}</span><span class="cc-flecha">${ico('sig', 20)}</span></summary>
      <div class="cc-movs">${filas}${pie}${l.length ? `<div class="amiga-mov">Entrada en caja</div>${l.map((x) => movCaja(x, { conFecha, volver })).join('')}` : ''}${resta}${anadir}</div></details>`;
  }).join('');
  return totalCaja('solo', 'Escuela amiga', tg ? `Nos pagan ${eur(suma0(movs))} · gastos −${eur(tg)}` : 'Lo que nos pagan las escuelas amigas', tg ? 'Lo que nos queda' : lineaBolsas(movs), total) + (tarjetas || vacio('Este mes no hay cobros de escuela amiga.'));
}
// Caja de Pilates: lo cobrado en sus clases y sus gastos, sin nada de la caja general
function cajaMesPilates(movs, t, ins, { conFecha = true, volver, base }) {
  const [i, o] = sumaCaja(movs), ing = movs.filter((x) => x.tipo === 'ingreso'), gas = movs.filter((x) => x.tipo === 'gasto');
  const cuotas = ing.filter(esCuota), otros = ing.filter((x) => !esCuota(x));
  const pagadas = new Set(cuotas.map((x) => x.clase_id + '|' + x.alumna_id)), faltan = ins ? ins.filter((x) => !pagadas.has(x.clase_id + '|' + x.alumna_id)).length : 0;
  const gastos = gas.length ? cajaPorClase(gas, { conFecha, volver, juntarPilates: false }) : vacio('Sin gastos de Pilates este mes.');
  if (t === 'ingreso') return `<div class="lista">${cajaMensualidad(cuotas, ins, volver, { juntarPilates: false, titulo: 'Mensualidades de Pilates' })}${otros.length ? `<div class="seccion">Otros ingresos</div>${cajaPorClase(otros, { conFecha, volver, juntarPilates: false })}` : ''}</div>`;
  if (t === 'gasto') return `<div class="lista">${totalCaja('gasto', 'Gastos de Pilates', `${gas.length} gasto${gas.length === 1 ? '' : 's'}`, '', o)}${gastos}</div>`;
  const nPag = pagadas.size;
  return `<div class="lista">${totalCaja('balance pilates', 'Balance de Pilates', `Cobrado ${eur(i)} · Gastos ${eur(o)}`, '', i - o)}
    <div class="tarjeta reservas">${filaResumen('Mensualidades de Pilates', `${nPag} pagada${nPag === 1 ? '' : 's'}${faltan ? ` · faltan ${faltan}` : ''}`, '+' + eur(suma0(cuotas)), `${base}&t=ingreso`)}${otros.length ? filaResumen('Otros ingresos', '', '+' + eur(suma0(otros)), `${base}&t=ingreso`) : ''}${filaResumen('Gastos de Pilates', `${gas.length} gasto${gas.length === 1 ? '' : 's'}`, '−' + eur(o), `${base}&t=gasto`, 'out')}</div></div>`;
}
const suma0 = (l) => sumaCaja(l)[0];
async function pantallaCaja(params) {
  if (!veAlgunaCaja()) return sinPermiso();
  if (params.get('v') === 'horas') return await pantallaHoras(params);
  const hoy = hoyISO();
  const c = vistaCaja(params), pilates = c === 'pilates';
  // Quien cobra en recepción (no la administración) entra directa a Ingresos › Mensualidad, con las alumnas pendientes ya cargadas
  const mes = params.get('mes') || hoy.slice(0, 7), t = params.get('t') || S.admin || pilates || !puedeEditar('caja') ? tipoCaja(params) : 'ingreso', sc = pilates ? '' : subCaja(params, t);
  const [y, m] = mes.split('-').map(Number);
  const ini = `${mes}-01`, fin = `${m === 12 ? y + 1 : y}-${pad(m === 12 ? 1 : m + 1)}-01`;
  // Las direcciones llevan la caja elegida (Todo, General o Pilates) para no perderla al cambiar de mes o de pestaña
  const conC = (mm) => `#/caja?mes=${mm}${eligeCaja() ? '&c=' + c : ''}`, base = conC(mes);
  const necesitaIns = (pilates ? t !== 'gasto' : (t === 'ingreso' && sc === 'mensualidad') || t === 'todo') && puedeVer('inscripciones');
  // Ojo: una profesora no ve las fichas de alumnas de otras clases, así que i.alumnas / r.alumnas pueden venir vacías
  // Todo a la vez (antes iba una consulta detrás de otra)
  // Cambio: el de este mes y el que siga fuera de meses anteriores
  // Reservas de eventos aún sin cobrar (para el cajón de eventos y ventas)
  // Alumnas inscritas en algún momento del mes (para saber quién falta por pagar)
  const [todos, privadas, cambios, pendientes, amiga, ins0] = await Promise.all([
    leerCaja((r) => r.gte('fecha', ini).lt('fecha', fin).order('fecha').order('creado_en')), clasesPrivadas(),
    !pilates && t !== 'ingreso' && !cajaSinApartados ? intentar(() => q(sb.from(S.admin ? 'caja_con_autor' : 'caja').select('*').eq('apartado', 'cambio').or(`devuelto_en.is.null,fecha.gte.${ini}`).lt('fecha', fin).order('fecha'))) : [],
    !pilates && t === 'ingreso' && sc === 'eventos' ? intentar(() => q(sb.from('evento_reservas').select('id,evento_id,cantidad,importe,comprador,alumnas(nombre,apellidos),evento_articulos(nombre),eventos(titulo)').eq('estado', 'reservada'))) : [],
    !pilates && t === 'ingreso' && sc === 'amiga' ? Promise.all([veContab() ? intentar(() => q(sb.from('pagos_equipo').select('*').eq('mes', mes).like('persona', 'a:%'))) : [],
      intentar(() => q(sb.from('clases').select('id,nombre,escuela_amiga_id,activa').not('escuela_amiga_id', 'is', null))), intentar(() => q(sb.from('escuelas_amigas').select('*')))])
      .then(([pagos, clases, escuelas]) => ({ pagos, clases, escuelas })) : null,
    necesitaIns ? intentar(() => q(sb.from('inscripciones').select('id,fecha_alta,clase_id,alumna_id,alumnas(nombre,apellidos,cuota),clases(nombre)').lt('fecha_alta', fin).or(`fecha_baja.is.null,fecha_baja.gte.${ini}`))) : null]);
  S.privadas = privadas;
  // Para cobrar desde la lista de pendientes: este mes, con fecha de hoy; otro mes, el día 1 de ese mes
  S.cajaCobro = !pilates && t === 'ingreso' && sc === 'mensualidad' ? { fecha: mes === hoy.slice(0, 7) ? hoy : ini, ini, mes: new Date(y, m - 1, 1).toLocaleDateString('es-ES', { month: 'long' }) } : null;
  const movs = deVistaCaja(todos, c);
  const ins = ins0 && c !== 'todo' ? ins0.filter((x) => privadas.has(x.clase_id) === pilates) : ins0;
  const porDia = {}; movs.forEach((x) => { (porDia[x.fecha] = porDia[x.fecha] || []).push(x); });
  const [tIn, tOut] = sumaCaja(movs);
  const prev = m === 1 ? `${y - 1}-12` : `${y}-${pad(m - 1)}`, next = m === 12 ? `${y + 1}-01` : `${y}-${pad(m + 1)}`;
  const primero = (new Date(y, m - 1, 1).getDay() + 6) % 7, nDias = new Date(y, m, 0).getDate();
  // Plegado: solo la semana de hoy (o la primera del mes si es otro mes); al pulsar se ve el mes entero
  const filaDe = (d) => Math.floor((primero + d - 1) / 7);
  const semana = mes === hoy.slice(0, 7) ? filaDe(+hoy.slice(8, 10)) : 0;
  let cal = DIAS_C.map((d) => `<div class="dow">${d}</div>`).join('') + `<div class="${semana === 0 ? 'sem' : ''}"></div>`.repeat(primero);
  for (let d = 1; d <= nDias; d++) {
    const f = `${mes}-${pad(d)}`, l = porDia[f] || [];
    const pi = t !== 'gasto' && l.some((x) => x.tipo === 'ingreso'), po = t !== 'ingreso' && l.some((x) => x.tipo === 'gasto');
    cal += `<button data-ir="#/caja/dia/${f}?t=${t}${eligeCaja() ? '&c=' + c : ''}" class="${f === hoy ? 'hoy' : ''} ${pi || po ? 'con' : ''} ${filaDe(d) === semana ? 'sem' : ''}">${d}<span class="puntos">${pi ? '<i class="bg-in"></i>' : ''}${po ? '<i class="bg-out"></i>' : ''}</span></button>`;
  }
  const titulo = capital(new Date(y, m - 1, 1).toLocaleDateString('es-ES', { month: 'long', year: 'numeric' }));
  const volver = `${base}&t=${t}${sc ? '&s=' + sc : ''}`;
  // El + apunta en la caja que se está viendo: en la de Pilates, un gasto de Pilates
  const mas = pilates ? (escribeCajaPilates() ? `#/caja/nuevo?caja=pilates&tipo=${t === 'ingreso' && S.admin ? 'ingreso' : 'gasto'}&fecha=${mes === hoy.slice(0, 7) ? hoy : ini}&volver=${encodeURIComponent(volver)}` : null)
    : puedeEditar('caja') ? `#/caja/nuevo?fecha=${mes === hoy.slice(0, 7) ? hoy : ini}${t !== 'todo' ? '&tipo=' + t : ''}${sc === 'cambio' ? '&apartado=cambio' : sc === 'eventos' ? '&apartado=evento' : ''}&volver=${encodeURIComponent(volver)}` : null;
  pintar(cabecera(pilates && !eligeCaja() ? 'Caja de Pilates' : 'Caja', { volver: '#/inicio', sub: pilates ? 'Cobros y gastos de Pilates' : 'Ingresos y gastos del mes' }) + `<main class="cont">
    ${botonesCaja(c, (k) => `#/caja?mes=${mes}&c=${k}`)}
    <div class="mes"><button data-ir="${conC(prev)}&t=${t}" aria-label="Mes anterior">${ico('volver')}</button><h2>${titulo}</h2><button data-ir="${conC(next)}&t=${t}" aria-label="Mes siguiente">${ico('sig')}</button></div>
    ${totalesCaja(tIn, tOut, `${base}&`, t, pilates ? 'Cobrado' : 'Ingresos')}
    <div class="tarjeta"><div class="calendario plegado" id="cal">${cal}</div>
      <button class="cal-mas" id="cal-mas" type="button" aria-expanded="false"><span>Ver el mes entero</span>${ico('abajo', 18)}</button></div>
    ${!pilates && veContab() ? `<a class="contab-enlace" href="#/contabilidad?mes=${mes}"><span>${ico('candado', 18)}</span><span class="txt"><b>Contabilidad mensual</b><small>Pagos al equipo y compras</small></span>${ico('sig', 18)}</a>` : ''}
    <div class="seccion">Movimientos del mes</div>
    ${pilates ? cajaMesPilates(movs, t, ins, { volver, base })
    : `${filtrosCaja(base, t, sc)}${cajaMes(movs, t, sc, ins, { volver, pendientes, cambios, base, c, amiga })}`}
  </main>`, 'caja', mas);
  activarCobroRapido();
  $app.querySelectorAll('[data-devuelto]').forEach((b) => b.onclick = async () => {
    b.disabled = true;
    try { await q(sb.from('caja').update({ devuelto_en: hoy }).eq('id', b.dataset.devuelto)); aviso('Apuntado: el cambio ya está devuelto'); router(); }
    catch (e) { aviso(traducirError(e), true); b.disabled = false; }
  });
  document.getElementById('cal-mas').onclick = (ev) => {
    const b = ev.currentTarget, abierto = document.getElementById('cal').classList.toggle('plegado') === false;
    b.setAttribute('aria-expanded', abierto); b.querySelector('span').textContent = abierto ? 'Ver solo esta semana' : 'Ver el mes entero';
  };
}
/* ---------- Caja › Horas de las profesoras ----------
   Se calculan con el horario de cada clase y los días del mes; las faltas, cambios y días sin clase
   se apuntan aparte (tablas clases_cambios y dias_sin_clase). */
const horasTxt = (min) => (min / 60).toLocaleString('es-ES', { maximumFractionDigits: 2 }) + ' h';
const diasDelMes = (mes) => { const [y, m] = mes.split('-').map(Number), n = new Date(y, m, 0).getDate(); return Array.from({ length: n }, (_, i) => `${mes}-${pad(i + 1)}`); };
async function datosHoras(mes) {
  const dias = diasDelMes(mes), ini = dias[0], fin = dias[dias.length - 1];
  const [clases, profes, equipo, cambios, festivos] = await Promise.all([
    q(sb.from('clases').select('id,nombre,activa,privada,profesora_id,escuela_amiga_id,inscripciones(count),' + SEL_HOR).eq('activa', true).is('escuela_amiga_id', null).is('inscripciones.fecha_baja', null)),
    q(sb.from('profesoras').select('id,nombre,activa').order('nombre')),
    intentar(() => q(sb.rpc('equipo_sin_ficha'))),
    q(sb.from('clases_cambios').select('*').gte('fecha', ini).lte('fecha', fin).order('fecha')),
    q(sb.from('dias_sin_clase').select('*').gte('fecha', ini).lte('fecha', fin).order('fecha'))
  ]);
  return { dias, clases, profes, equipo, cambios, festivos };
}
function calcularHoras(mes, { dias, clases, profes, equipo, cambios, festivos }) {
  const nombre = {}; profes.forEach((p) => { nombre['p:' + p.id] = p.nombre; }); equipo.forEach((e) => { nombre['e:' + e.id] = e.nombre; });
  const sinClase = new Set(festivos.map((f) => f.fecha));
  const cambio = {}; cambios.forEach((c) => { cambio[c.fecha + '|' + c.clase_id] = c; });
  const P = {}; // persona → { min, clases: {claseId: {nombre, min, n, txt}}, extra: [], faltas: [] }
  const de = (k) => (P[k] = P[k] || { k, nombre: nombre[k] || 'Sin profesora', min: 0, n: 0, clases: {}, extra: [], faltas: [], diasPil: new Set() });
  dias.forEach((f) => {
    if (sinClase.has(f)) return;
    const ds = diaISO(aFecha(f));
    clases.forEach((c) => {
      const hs = (c.clase_horarios || []).filter((h) => h.dia_semana === ds); if (!hs.length) return;
      const min = hs.reduce((t, h) => t + toMin(h.hora_fin) - toMin(h.hora_inicio), 0);
      const titular = c.profesora_id ? 'p:' + c.profesora_id : 'sin', cb = cambio[f + '|' + c.id];
      if (cb) {
        const quien = cb.anulada ? null : cb.cubre_profesora_id ? 'p:' + cb.cubre_profesora_id : 'e:' + cb.cubre_perfil_id;
        if (quien === titular) { /* sin cambio real */ } else {
          if (quien) { const x = de(quien); x.min += min; x.n++; x.extra.push({ f, c, min, por: nombre[titular], cb }); if (c.privada) x.diasPil.add(f); }
          de(titular).faltas.push({ f, c, min, cubre: quien ? nombre[quien] || '¿?' : null, cb });
          return;
        }
      }
      const x = de(titular); x.min += min; x.n++; if (c.privada) x.diasPil.add(f);
      const g = (x.clases[c.id] = x.clases[c.id] || { c, min: 0, n: 0, dur: min }); g.min += min; g.n++;
    });
  });
  const lista = Object.values(P).sort((a, b) => (a.k === 'sin') - (b.k === 'sin') || a.nombre.localeCompare(b.nombre));
  const semanas = Math.ceil((dias.length + ((aFecha(dias[0]).getDay() + 6) % 7)) / 7);
  return { lista, total: lista.filter((x) => x.k !== 'sin').reduce((t, x) => t + x.min, 0), semanas };
}
// Horas de cada clase en el mes: las de su profesora y las que cubrió otra persona
function horasPorClase(r) {
  const h = {}, de = (id) => (h[id] = h[id] || { min: 0, otras: [] });
  r.lista.forEach((x) => {
    Object.entries(x.clases).forEach(([id, g]) => { de(id).min += g.min; });
    x.extra.forEach((e) => { de(e.c.id).min += e.min; de(e.c.id).otras.push(`${x.nombre.split(' ')[0]} cubrió ${horasTxt(e.min)}`); });
    x.faltas.filter((e) => !e.cubre).forEach((e) => { de(e.c.id).otras.push(`Anulada ${aFecha(e.f).getDate()}/${aFecha(e.f).getMonth() + 1}`); });
  });
  return h;
}
async function pantallaHoras(params) {
  if (!puedeVer('caja')) return sinPermiso();
  const hoy = hoyISO(), mes = params.get('mes') || hoy.slice(0, 7), desde = params.get('desde') === 'inicio' ? '&desde=inicio' : '';
  const d = await datosHoras(mes), r = calcularHoras(mes, d), ed = puedeEditar('caja');
  const [y, m] = mes.split('-').map(Number);
  const prev = m === 1 ? `${y - 1}-12` : `${y}-${pad(m - 1)}`, next = m === 12 ? `${y + 1}-01` : `${y}-${pad(m + 1)}`;
  const diaC = (f) => capital(aFecha(f).toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'short' }));
  // Cada falta o cambio se puede tocar para corregirlo o borrarlo (quien edita la caja)
  const movCambio = (cb, cuerpo) => ed ? `<a class="mov mov-edit" href="#/caja/cambio?mes=${mes}&id=${cb.id}">${cuerpo}<span class="mov-lapiz" aria-label="Corregir">${ico('lapiz', 16)}</span></a>` : `<div class="mov">${cuerpo}</div>`;
  const tarjeta = (x) => {
    const filas = Object.values(x.clases).sort((a, b) => ordenClase(a.c) - ordenClase(b.c)).map((g) => `<div class="mov"><span class="txt"><span class="tit">${esc(g.c.nombre)}</span><span class="det">${esc(textoHorario(g.c))} · ${g.n} clase${g.n === 1 ? '' : 's'}</span></span><b>${horasTxt(g.min)}</b></div>`)
      .concat(x.extra.map((e) => movCambio(e.cb, `<span class="txt"><span class="tit">Cubrió${e.por ? ' a ' + esc(e.por.split(' ')[0]) : ''} · ${esc(e.c.nombre)}</span><span class="det">${diaC(e.f)}</span></span><b class="in">+${horasTxt(e.min)}</b>`)))
      .concat(x.faltas.map((e) => movCambio(e.cb, `<span class="txt"><span class="tit">${e.cubre ? 'Faltó · la cubrió ' + esc(e.cubre.split(' ')[0]) : 'Clase anulada'} · ${esc(e.c.nombre)}</span><span class="det">${diaC(e.f)}${e.cb.nota ? ' · ' + esc(e.cb.nota) : ''}</span></span><b class="out">−${horasTxt(e.min)}</b>`)));
    const det = [`${x.n} clase${x.n === 1 ? '' : 's'}`, x.extra.length ? `cubrió ${x.extra.length}` : '', x.faltas.length ? `faltó ${x.faltas.length}` : ''].filter(Boolean).join(' · ');
    // Por defecto (las de sus clases), restadas (faltó), sumadas (cubrió a otra) y final
    const menos = x.faltas.reduce((t, e) => t + e.min, 0), mas = x.extra.reduce((t, e) => t + e.min, 0);
    const desglose = x.k === 'sin' ? '' : `<span class="hd-grid"><span><small>Por defecto</small><b>${horasTxt(x.min - mas + menos)}</b></span><span><small>Restadas</small><b class="${menos ? 'out' : 'cero'}">${menos ? '−' + horasTxt(menos) : '0 h'}</b></span><span><small>Sumadas</small><b class="${mas ? 'in' : 'cero'}">${mas ? '+' + horasTxt(mas) : '0 h'}</b></span><span class="hd-fin"><small>Final</small><b>${horasTxt(x.min)}</b></span></span>`;
    return `<details class="caja-clase horas-persona ${x.k === 'sin' ? 'otros' : ''}"><summary class="cc-cab"><span><h3>${esc(x.nombre)}</h3><small>${det}</small></span><span class="cc-tot"><b style="color:var(--morado3)">${horasTxt(x.min)}</b></span><span class="cc-flecha">${ico('sig', 18)}</span>${desglose}</summary>
      <div class="cc-movs">${filas.join('')}</div></details>`;
  };
  const cambiosTxt = d.cambios.length + d.festivos.length;
  pintar(cabecera('Horas del mes', { volver: desde ? '#/inicio' : '#/clases', sub: 'Horas de las profesoras' }) + `<main class="cont">
    <div class="mes"><button data-ir="#/horas?mes=${prev}${desde}" aria-label="Mes anterior">${ico('volver')}</button><h2>${nombreMes(mes + '-01')}</h2><button data-ir="#/horas?mes=${next}${desde}" aria-label="Mes siguiente">${ico('sig')}</button></div>
    <div class="tarjeta horas-total"><div class="ht-sup">Horas del mes · ${r.semanas} semanas</div><div class="ht-num">${horasTxt(r.total)}</div>
      <div class="ht-det">${r.lista.filter((x) => x.k !== 'sin').length} persona${r.lista.filter((x) => x.k !== 'sin').length === 1 ? '' : 's'}${cambiosTxt ? ` · ${d.cambios.length} cambio${d.cambios.length === 1 ? '' : 's'} · ${d.festivos.length} día${d.festivos.length === 1 ? '' : 's'} sin clase` : ''}</div></div>
    <div class="lista">${r.lista.map(tarjeta).join('') || vacio('No hay clases con horario este mes.')}</div>
    ${ed ? `<a class="btn sec" href="#/caja/cambio?mes=${mes}">${ico('mas')} Apuntar una falta o un cambio</a>` : ''}
    <div class="seccion">Faltas y cambios del mes</div>
    ${ed && d.cambios.length ? '<div class="ayuda" style="margin:-4px 4px 8px">Toca una para corregirla o borrarla.</div>' : ''}
    <div class="lista">${d.cambios.map((c) => { const cl = d.clases.find((x) => x.id === c.clase_id); const quien = c.anulada ? 'Anulada' : 'La da ' + ((c.cubre_profesora_id ? (d.profes.find((p) => p.id === c.cubre_profesora_id) || {}).nombre : (d.equipo.find((e) => e.id === c.cubre_perfil_id) || {}).nombre) || '¿?');
      return fila({ iconoHtml: `<span class="ini">${ico('profe', 18)}</span>`, href: ed ? `#/caja/cambio?mes=${mes}&id=${c.id}` : `#/horas?mes=${mes}`, tit: `${diaC(c.fecha)} · ${cl ? cl.nombre : 'Clase'}`, det: esc(quien + (c.nota ? ' · ' + c.nota : '')) }); }).join('') || vacio('Ninguna falta apuntada.')}</div>
    <div class="seccion">Días sin clase</div>
    <div class="lista">${d.festivos.map((f) => fila({ iconoHtml: `<span class="ini" style="color:#9A6326;background:rgba(242,196,141,0.25)">${ico('clases', 18)}</span>`, href: ed ? `#/caja/festivo?mes=${mes}&fecha=${f.fecha}` : `#/horas?mes=${mes}`, tit: diaC(f.fecha), det: esc(f.motivo || 'Sin clase para nadie') })).join('') || vacio('Ningún festivo este mes.')}</div>
    ${ed ? `<a class="btn sec" href="#/caja/festivo?mes=${mes}">${ico('mas')} Marcar un día sin clase</a>` : ''}
  </main>`, 'clases');
}
/* ---------- Caja › Contabilidad mensual (migración 031) ----------
   Solo la administración y quien tenga el permiso Contabilidad (p. ej. Adela). María no la ve.
   · Profesoras: precio por hora del mes × horas del mes (las calcula calcularHoras, como en Horas del mes).
   · Cuota fija (María): la cuota del mes; cada día que falta resta cuota ÷ (días a la semana × 4). Va por mes.
   · Plus o extra para cualquiera. Pagar = gasto en Caja marcado como contabilidad (efectivo o banco). */
const veContab = () => S.admin || puedeVer('contabilidad');
const editaContab = () => S.admin || puedeEditar('contabilidad');
const TARIFAS = [8, 10, 12, 12.5, 15];
const TARIFA_PILATES = 12;   // precio por hora por defecto de quien da Pilates
const esContab = (x) => !!x.contabilidad;
const mesContab = (params) => { const m = params.get('mes'); return /^\d{4}-\d{2}$/.test(m || '') ? m : hoyISO().slice(0, 7); };
const esAmigaK = (k) => String(k || '').startsWith('a:');
const sumaPlus = (r) => (r.pluses || []).reduce((t, p) => t + (+p.importe || 0), 0);
/* Pago por cuotas (diciembre 2026): cada clase según sus alumnas apuntadas (sin bajas), como en "Cuotas profesoras".
   · Baile: horas de esa clase en el mes × precio del tramo (CUOTAS).
   · Pilates: por cada clase dada, 12 € (hasta 12 alumnas) o 15 € (13 o más).
   · Gasolina de Pilates aparte de la cuota: 4 € por cada día que viene a dar clase.
   Se guarda en pluses con tipo 'clase' o 'gasolina' (sin SQL); los pluses a mano no llevan tipo. */
const alumnasDe = (c) => +((c.inscripciones && c.inscripciones[0] && c.inscripciones[0].count) || 0);
const precioHora = (n) => (CUOTAS.find((t) => n >= t.de && (t.a == null || n <= t.a)) || CUOTAS[0]).eur;
const precioPilates = (n) => (n >= CUOTA_PILATES.minimo ? CUOTA_PILATES.alto : CUOTA_PILATES.normal);
// Cada línea guarda los días calculados (n_auto) y los que se pagan (n): Raúl puede cambiar n a mano (p. ej. 10 → 7)
function cuotasDe(x) {
  const G = {}, de = (c) => (G[c.id] = G[c.id] || { c, min: 0, n: 0 });
  Object.values(x.clases).forEach((g) => { const t = de(g.c); t.min += g.min; t.n += g.n; });
  x.extra.forEach((e) => { const t = de(e.c); t.min += e.min; t.n++; });
  const lineas = Object.values(G).sort((a, b) => ordenClase(a.c) - ordenClase(b.c)).map(({ c, min, n }) => {
    const al = alumnasDe(c), pil = !!c.privada;
    return lineaCuota({ tipo: 'clase', clase_id: c.id, nombre: c.nombre, alumnas: al, pil, precio: pil ? precioPilates(al) : precioHora(al), dur: n ? Math.round(min / n) : 0, n_auto: n, n });
  });
  const dias = x.diasPil ? x.diasPil.size : 0;
  if (dias) lineas.push(lineaCuota({ tipo: 'gasolina', precio: CUOTA_PILATES.gasolina, n_auto: dias, n: dias }));
  return lineas;
}
// Recalcula el texto y el importe de una línea con sus días
function lineaCuota(l) {
  const n = Math.max(0, +l.n || 0), dd = `${n} día${n === 1 ? '' : 's'}`;
  if (l.tipo === 'gasolina') return { ...l, n, importe: n * l.precio, concepto: `Gasolina · ${dd} × ${eur(l.precio)}` };
  const txtAl = `${l.alumnas} alumna${l.alumnas === 1 ? '' : 's'}`;
  if (l.pil) return { ...l, n, importe: n * l.precio, concepto: `${l.nombre} · ${txtAl} · ${dd} × ${eur(l.precio)}` };
  const min = n * (+l.dur || 0);
  return { ...l, n, importe: Math.round(min / 60 * l.precio * 100) / 100, concepto: `${l.nombre} · ${txtAl} · ${dd} · ${horasTxt(min)} × ${eur(l.precio)}/h` };
}
// Días cambiados a mano y guardados: se respetan al volver a calcular
const aplicarDiasGuardados = (vivas, guardadas) => vivas.map((l) => {
  const g = (guardadas || []).find((x) => x.tipo === l.tipo && (l.tipo === 'gasolina' || x.clase_id === l.clase_id));
  return g && g.n != null && g.n !== g.n_auto ? lineaCuota({ ...l, n: g.n }) : l;
});
const sumaCuotas = (r, tipo) => (r.cuotas || []).filter((l) => !tipo || l.tipo === tipo).reduce((t, l) => t + (+l.importe || 0), 0);
// Lo guardado mezcla en pluses las líneas automáticas (con tipo) y los pluses a mano: se separan al leer
const separarCuotas = (r) => { const all = r.pluses || []; r.cuotas = all.filter((p) => p.tipo); r.pluses = all.filter((p) => !p.tipo); return r; };
const diasRef = (r) => (+r.dias_semana || 4) * 4;   // días de un mes "normal" (4 semanas), para restar las faltas
const descuentoFija = (r) => Math.round((+r.cuota || 0) * (+r.dias_falta || 0) / diasRef(r) * 100) / 100;
const totalPago = (r) => Math.round(((r.tipo === 'fija' ? (+r.cuota || 0) - descuentoFija(r) : r.auto ? sumaCuotas(r) : (+r.tarifa || 0) * (+r.horas || 0)) + sumaPlus(r)) * 100) / 100;
const faltaContab = (e) => /pagos_equipo|contabilidad/i.test((e && (e.message || e.details || e.hint || e.code)) || '') || (e && (e.code === '42P01' || e.code === 'PGRST205'));
// Personas del mes: las de Horas del mes (por horas), las guardadas este mes y las de cuota fija de meses anteriores
async function datosContab(mes) {
  const [y, m] = mes.split('-').map(Number), ini = `${mes}-01`, fin = `${m === 12 ? y + 1 : y}-${pad(m === 12 ? 1 : m + 1)}-01`;
  const [filas, antes, horas, gastos] = await Promise.all([
    q(sb.from('pagos_equipo').select('*').eq('mes', mes)),
    q(sb.from('pagos_equipo').select('*').lt('mes', mes).order('mes', { ascending: false }).limit(300)),
    intentar(async () => calcularHoras(mes, await datosHoras(mes))),
    q(sb.from(S.admin ? 'caja_con_autor' : 'caja').select(SEL_CAJA).eq('contabilidad', true).gte('fecha', ini).lt('fecha', fin).order('fecha'))
  ]);
  const previa = {}; antes.forEach((r) => { if (!previa[r.persona]) previa[r.persona] = r; });
  const actual = Object.fromEntries(filas.map((r) => [r.persona, r]));
  const P = new Map();
  const base = (k, nombre, tipo) => {
    const g = actual[k], pv = previa[k];
    if (g) return separarCuotas({ ...g, guardada: true });
    const t = pv ? pv.tipo : tipo;
    return { mes, persona: k, nombre: pv ? pv.nombre : nombre, tipo: t, tarifa: pv ? pv.tarifa : null, cuota: pv ? pv.cuota : null,
      horas_semana: pv ? pv.horas_semana : null, dias_semana: pv ? pv.dias_semana : null, dias_falta: 0, pluses: [], guardada: false };
  };
  ((horas && horas.lista) || []).filter((x) => x.k !== 'sin').forEach((x) => {
    const r = base(x.k, x.nombre, 'horas'); r.horasMes = x.min / 60;
    // Quien da Pilates: 12 €/h por defecto si aún no tiene precio
    r.pilates = Object.values(x.clases).some((g) => g.c.privada) || x.extra.some((e) => e.c.privada);
    if (r.pilates && r.tipo === 'horas' && !r.guardada && r.tarifa == null) r.tarifa = TARIFA_PILATES;
    // Por cuotas (según alumnas) salvo que se guardara un precio por hora a mano; lo pagado se queda como se pagó
    r.lineasAuto = cuotasDe(x);
    if (r.tipo === 'horas') {
      if (r.caja_id) r.auto = r.cuotas.length > 0;
      else if (r.guardada && r.tarifa != null) r.auto = false;
      else { r.auto = true; r.cuotas = aplicarDiasGuardados(r.lineasAuto, r.guardada ? r.cuotas : []); }
    }
    P.set(x.k, r);
  });
  filas.forEach((r) => { if (!P.has(r.persona)) P.set(r.persona, base(r.persona, r.nombre, r.tipo)); });
  Object.values(previa).filter((r) => r.tipo === 'fija').forEach((r) => { if (!P.has(r.persona)) P.set(r.persona, base(r.persona, r.nombre, 'fija')); });
  // Escuela amiga (a:<id>): lo que nos paga; la cantidad se escribe cada mes (se recuerda la del mes pasado)
  P.forEach((r, k) => { if (esAmigaK(k)) { r.anterior = previa[k] ? +previa[k].cuota || 0 : null; if (!r.guardada) r.cuota = null; } });
  // Horas: las del mes (si aún no está pagado) o las que se guardaron al pagar
  P.forEach((r) => { if (r.tipo === 'horas') r.horas = r.caja_id ? +r.horas || 0 : r.horasMes != null ? Math.round(r.horasMes * 100) / 100 : +r.horas || 0; r.total = totalPago(r); });
  const todas = [...P.values()].sort((a, b) => (a.tipo === 'fija') - (b.tipo === 'fija') || a.nombre.localeCompare(b.nombre, 'es'));
  const lista = todas.filter((r) => !esAmigaK(r.persona)), amigas = todas.filter((r) => esAmigaK(r.persona));
  // Lo pagado se busca por su gasto, aunque se pagara en otro mes
  const ids = filas.map((r) => r.caja_id).filter(Boolean);
  const pagados = ids.length ? await q(sb.from(S.admin ? 'caja_con_autor' : 'caja').select('*').in('id', ids)) : [];
  const pagos = Object.fromEntries(pagados.map((x) => [x.id, x]));
  return { lista, amigas, compras: gastos.filter((x) => x.apartado !== 'equipo' && x.tipo === 'gasto'), pagos, horas };
}
const detallePago = (r) => r.tipo === 'fija'
  ? [`Cuota ${eur(r.cuota)}`, r.dias_falta ? `− ${r.dias_falta} día${r.dias_falta === 1 ? '' : 's'}` : '', sumaPlus(r) ? `+ plus ${eur(sumaPlus(r))}` : ''].filter(Boolean).join(' ')
  : r.auto ? [`Clases ${eur(sumaCuotas(r, 'clase'))}`, sumaCuotas(r, 'gasolina') ? `+ gasolina ${eur(sumaCuotas(r, 'gasolina'))}` : '', sumaPlus(r) ? `+ plus ${eur(sumaPlus(r))}` : ''].filter(Boolean).join(' ')
  : [r.tarifa ? `${horasTxt((+r.horas || 0) * 60)} × ${eur(r.tarifa)}/h` : `${horasTxt((+r.horas || 0) * 60)} · falta el precio`, sumaPlus(r) ? `+ plus ${eur(sumaPlus(r))}` : ''].filter(Boolean).join(' ');
async function pantallaContab(params) {
  if (!veContab()) return sinPermiso();
  const mes = mesContab(params), [y, m] = mes.split('-').map(Number), ed = editaContab();
  const prev = m === 1 ? `${y - 1}-12` : `${y}-${pad(m - 1)}`, next = m === 12 ? `${y + 1}-01` : `${y}-${pad(m + 1)}`;
  const cab = cabecera('Contabilidad mensual', { volver: `#/caja?mes=${mes}`, sub: 'Pagos al equipo y compras' });
  let d;
  try { d = await datosContab(mes); } catch (e) {
    if (!faltaContab(e)) throw e;
    return pintar(cab + `<main class="cont">${vacio('Falta un paso en Supabase (031) para activar la contabilidad. Avisa a la administración.')}</main>`, 'caja');
  }
  const volver = `#/contabilidad?mes=${mes}`;
  const pagado = (r) => r.caja_id && d.pagos[r.caja_id];
  const tEq = d.lista.reduce((t, r) => t + r.total, 0), tCo = d.compras.reduce((t, x) => t + +x.importe, 0);
  const tPag = d.lista.filter(pagado).reduce((t, r) => t + +d.pagos[r.caja_id].importe, 0) + tCo, tFal = d.lista.filter((r) => !pagado(r)).reduce((t, r) => t + r.total, 0);
  const fila = (r) => {
    const p = pagado(r);
    return `<a class="mov" href="#/contabilidad/persona?mes=${mes}&k=${encodeURIComponent(r.persona)}"><span class="txt"><span class="tit">${esc(r.nombre)}</span><span class="det">${esc(detallePago(r))}</span></span>
      ${p ? `<span class="chip-pago ${esBanco(p) ? 'banco' : 'efectivo'}">Pagado</span>` : '<span class="chip gris">Falta</span>'}<b>${eur(p ? p.importe : r.total)}</b>${ico('sig', 16)}</a>`;
  };
  const filaAmiga = (r) => {
    const p = pagado(r);
    return `<a class="mov" href="#/contabilidad/amiga?mes=${mes}&k=${encodeURIComponent(r.persona)}"><span class="txt"><span class="tit">${esc(r.nombre)}</span><span class="det">${r.cuota ? `Cantidad de ${nombreMes(mes + '-01').split(' ')[0].toLowerCase()}` : 'Falta poner la cantidad'}${r.anterior != null ? ` · el mes pasado ${eur(r.anterior)}` : ''}</span></span>
      ${p ? `<span class="chip-pago ${esBanco(p) ? 'banco' : 'efectivo'}">Cobrado</span>` : '<span class="chip gris">Por cobrar</span>'}<b class="in">${p || r.cuota ? '+' + eur(p ? p.importe : r.cuota) : '—'}</b>${ico('sig', 16)}</a>`;
  };
  const tAm = d.amigas.reduce((t, r) => t + (pagado(r) ? +d.pagos[r.caja_id].importe : +r.cuota || 0), 0);
  pintar(cab + `<main class="cont">
    <div class="contab-candado">${ico('candado', 14)} Solo lo ve la administración${S.admin ? ' y quien tenga el permiso Contabilidad' : ''}</div>
    <div class="mes"><button data-ir="#/contabilidad?mes=${prev}" aria-label="Mes anterior">${ico('volver')}</button><h2>${nombreMes(mes + '-01')}</h2><button data-ir="#/contabilidad?mes=${next}" aria-label="Mes siguiente">${ico('sig')}</button></div>
    <div class="lista">${totalCaja('', `Total a pagar en ${nombreMes(mes + '-01').split(' ')[0].toLowerCase()}`, `Equipo ${eur(tEq)} · Compras ${eur(tCo)}`, '', tEq + tCo)}
    <div class="bolsas"><div class="bolsa pagado"><span class="bolsa-t">Pagado</span><b class="bolsa-eur">${eur(tPag)}</b></div><div class="bolsa falta"><span class="bolsa-t">Falta por pagar</span><b class="bolsa-eur">${eur(tFal)}</b></div></div>
    ${tAm ? `<div class="contab-cobrar">${ico('escuela', 16)} Escuela amiga este mes <b>+${eur(tAm)}</b></div>` : ''}
    <div class="seccion">Equipo</div>
    ${d.lista.length ? `<div class="tarjeta reservas">${d.lista.map(fila).join('')}</div>` : vacio('Este mes no hay horas de clase. Añade a alguien con el botón de abajo.')}
    ${!d.horas ? '<div class="ayuda">No se han podido leer las horas del mes.</div>' : ''}
    ${ed ? `<a class="btn sec" href="#/contabilidad/persona?mes=${mes}&nueva=1">${ico('mas')} Añadir persona</a>` : ''}
    <div class="seccion">Escuela amiga · lo que nos paga</div>
    ${d.amigas.length ? `<div class="tarjeta reservas contab-amiga">${d.amigas.map(filaAmiga).join('')}</div>` : ''}
    ${ed ? `<a class="btn sec" href="#/contabilidad/amiga?mes=${mes}">${ico('mas')} Añadir escuela amiga</a>` : !d.amigas.length ? vacio('Sin escuela amiga este mes.') : ''}
    <div class="seccion">Compras y otros gastos</div>
    ${d.compras.length ? `<div class="tarjeta reservas">${d.compras.map((x) => movCaja(x, { conFecha: true, volver })).join('')}</div>` : vacio('Sin compras este mes.')}
    ${ed ? `<a class="btn sec" href="#/caja/nuevo?tipo=gasto&apartado=material&contab=1&fecha=${mes === hoyISO().slice(0, 7) ? hoyISO() : mes + '-01'}&volver=${encodeURIComponent(volver)}">${ico('mas')} Añadir compra</a>` : ''}
    </div></main>`, 'caja');
}
async function formPagoEquipo(params) {
  if (!veContab()) return sinPermiso();
  const mes = mesContab(params), volver = `#/contabilidad?mes=${mes}`, ed = editaContab(), nueva = params.get('nueva') === '1';
  let r;
  if (nueva) {
    if (!ed) return sinPermiso();
    r = { mes, persona: '', nombre: '', tipo: 'fija', tarifa: null, cuota: 200, horas_semana: 8, dias_semana: 4, dias_falta: 0, pluses: [], horas: 0 };
  } else {
    const d = await datosContab(mes);
    r = d.lista.find((x) => x.persona === params.get('k'));
    if (!r) { aviso('No encuentro a esa persona en este mes', true); location.hash = volver; return; }
    r.pago = r.caja_id ? d.pagos[r.caja_id] : null;
  }
  r.pluses = (r.pluses || []).map((p) => ({ concepto: p.concepto || '', importe: +p.importe || 0 }));
  const manual = nueva || r.persona.startsWith('n:');   // sin horas automáticas: se escriben a mano
  const bloqueado = !ed || !!r.pago;
  const dis = bloqueado ? 'disabled' : '';
  // − días + de cada clase (y de la gasolina); se ve cuántos salían solos
  const stepDias = (i, l) => `<button type="button" data-ldias="${i}" data-d="-1" ${dis} aria-label="Un día menos">−</button><b>${l.n}</b><span>día${l.n === 1 ? '' : 's'}</span><button type="button" data-ldias="${i}" data-d="1" ${dis} aria-label="Un día más">+</button>${l.n !== l.n_auto ? `<em>Salían ${l.n_auto}${bloqueado ? '' : ` · <a href="#" data-lreset="${i}">volver a ${l.n_auto}</a>`}</em>` : ''}`;
  const pintarForm = () => {
    r.total = totalPago(r);
    const horasAuto = r.tipo === 'horas' && !manual;
    pintar(cabecera(nueva ? 'Añadir persona' : r.nombre, { volver, sub: `Contabilidad · ${nombreMes(mes + '-01')}` }) + `<main class="cont"><form class="form tarjeta" id="frm">
      ${nueva ? `<div class="campo"><label for="c_nombre">Nombre *</label><input id="c_nombre" value="${esc(r.nombre)}" placeholder="María, monitor de verano…" required></div>` : ''}
      ${nueva || (manual && !r.pago) ? `<div class="campo"><label>¿Cómo cobra?</label><div class="filtros tipos-ini">${[['fija', 'Cuota fija al mes'], ['horas', 'Por horas']].map(([k, t]) => `<button type="button" data-tipo="${k}" class="${r.tipo === k ? 'on' : ''}">${t}</button>`).join('')}</div></div>` : ''}
      ${r.tipo === 'horas' && r.auto ? `<div class="campo"><label>Según las alumnas de cada clase</label>
          <div class="contab-clases">${r.cuotas.map((l, i) => l.tipo !== 'clase' ? '' : l.n_auto == null ? (() => { const [cl, ...resto] = l.concepto.split(' · '); return `<div class="cc-l"><span><b>${esc(cl)}</b><small>${esc(resto.join(' · '))}</small></span><b>${eur(l.importe)}</b></div>`; })()
            : `<div class="cc-l"><span><b>${esc(l.nombre)}</b><small>${l.alumnas} alumna${l.alumnas === 1 ? '' : 's'} · ${l.pil ? eur(l.precio) + ' por clase' : eur(l.precio) + '/h · ' + horasTxt(l.n * l.dur)}</small>
                <span class="cc-dias">${stepDias(i, l)}</span></span><b>${eur(l.importe)}</b></div>`).join('') || '<div class="ayuda">Sin clases este mes.</div>'}</div>
          <div class="contab-cuenta"><span>Cuota por sus clases</span><b>${eur(sumaCuotas(r, 'clase'))}</b></div></div>
        ${r.cuotas.map((l, i) => l.tipo !== 'gasolina' ? '' : `<div class="contab-gas">${ico('coche', 18)}<span><b>Gasolina, aparte de la cuota</b><small>${eur(l.precio)} por día</small>${l.n_auto != null ? `<span class="cc-dias">${stepDias(i, l)}</span>` : `<small>${esc(l.concepto.split(' · ').slice(1).join(' · '))}</small>`}</span><b>${eur(l.importe)}</b></div>`).join('')}
        <div class="contab-auto">${ico('alumnas', 14)} Cuentan las alumnas apuntadas (sin bajas). Los días salen de <a href="#/horas?mes=${mes}">Horas del mes</a>; cámbialos con − y + si este mes son menos. <a href="#/cuotas">Ver cuotas</a></div>
        ${bloqueado ? '' : '<button type="button" class="btn sec" data-modo="mano">Poner un precio por hora a mano</button>'}`
      : r.tipo === 'horas' ? `${!bloqueado && (r.lineasAuto || []).length ? '<button type="button" class="btn sec" data-modo="auto">Calcular según las alumnas</button>' : ''}<div class="campo"><label>Precio por hora este mes</label><div class="tarifas">${TARIFAS.map((t) => `<button type="button" data-tarifa="${t}" class="${+r.tarifa === t ? 'on' : ''}" ${dis}>${eur(t)}<small>/hora</small></button>`).join('')}</div>${r.pilates ? `<div class="ayuda">Da Pilates: ${eur(TARIFA_PILATES)}/hora por defecto.</div>` : ''}</div>
        ${horasAuto ? `<div class="contab-auto">${ico('clases', 14)} ${horasTxt((+r.horas || 0) * 60)} este mes, sacadas de <a href="#/horas?mes=${mes}">Horas del mes</a></div>`
          : `<div class="campo"><label for="c_horas">Horas de este mes</label><input id="c_horas" type="number" step="0.25" min="0" inputmode="decimal" value="${esc(r.horas || '')}" ${dis}></div>`}
        <div class="contab-cuenta"><span>${horasTxt((+r.horas || 0) * 60)} × ${r.tarifa ? eur(r.tarifa) : '—'}</span><b>${eur((+r.tarifa || 0) * (+r.horas || 0))}</b></div>`
      : `<div class="campo"><label for="c_cuota">Cuota fija del mes (€)</label><input id="c_cuota" type="number" step="0.01" min="0" inputmode="decimal" value="${esc(r.cuota ?? '')}" ${dis}></div>
        <div class="contab-dos"><div class="campo"><label for="c_hs">Horas a la semana</label><input id="c_hs" type="number" step="0.5" min="0" inputmode="decimal" value="${esc(r.horas_semana ?? '')}" ${dis}></div>
          <div class="campo"><label for="c_ds">Días a la semana</label><input id="c_ds" type="number" step="1" min="1" max="7" inputmode="numeric" value="${esc(r.dias_semana ?? 4)}" ${dis}></div></div>
        <div class="contab-auto">La cuota es la misma tenga el mes 4 o 5 semanas. Cada día que falta resta ${eur((+r.cuota || 0) / diasRef(r))} (${eur(r.cuota)} ÷ ${diasRef(r)} días).</div>
        <div class="campo"><label>Días que no ha venido</label><div class="contab-dias"><button type="button" data-dias="-1" ${dis} aria-label="Uno menos">−</button><b>${r.dias_falta || 0}</b><button type="button" data-dias="1" ${dis} aria-label="Uno más">+</button></div></div>
        ${r.dias_falta ? `<div class="contab-cuenta"><span>${r.dias_falta} día${r.dias_falta === 1 ? '' : 's'} × ${eur((+r.cuota || 0) / diasRef(r))}</span><b class="out">−${eur(descuentoFija(r))}</b></div>` : ''}`}
      <div class="campo"><label>Plus o extra</label>
        ${r.pluses.map((p, i) => `<div class="contab-plus"><input data-pc="${i}" value="${esc(p.concepto)}" placeholder="Horas extra, ensayo…" ${dis} aria-label="Concepto del plus"><input data-pi="${i}" type="number" step="0.01" min="0" inputmode="decimal" value="${esc(p.importe || '')}" placeholder="€" ${dis} aria-label="Importe del plus">${bloqueado ? '' : `<button type="button" data-quitar="${i}" aria-label="Quitar plus">${ico('papelera', 16)}</button>`}</div>`).join('')}
        ${bloqueado ? (r.pluses.length ? '' : '<div class="ayuda">Sin plus.</div>') : `<button type="button" class="btn sec" id="mas-plus">${ico('mas')} Añadir plus</button>`}</div>
      <div class="contab-cuenta grande"><span>Total a pagar</span><b>${eur(r.total)}</b></div>
      ${r.pago ? `<div class="contab-pagado ${esBanco(r.pago) ? 'banco' : 'efectivo'}">${ico('check', 16)} Pagado el ${esc(fechaCorta(r.pago.fecha))} · ${esBanco(r.pago) ? 'Banco' : 'Efectivo'} · ${eur(r.pago.importe)}</div>
          ${ed ? '<button type="button" class="btn sec ancho" id="deshacer">Deshacer el pago</button><div class="ayuda">Para cambiar algo, deshaz antes el pago: se quita el gasto de la Caja.</div>' : ''}`
        : ed ? `<button type="submit" class="btn pri ancho">Guardar</button>
          <div class="contab-pagar"><button type="button" data-pagar="efectivo" class="efectivo">💶 Pagar en efectivo</button><button type="button" data-pagar="transferencia" class="banco">🏦 Pagar por banco</button></div>
          <div class="ayuda">Al pagar, queda apuntado como gasto en la Caja (solo lo ve quien ve la contabilidad).</div>` : ''}
      ${!nueva && r.guardada && ed && !r.pago ? `<button type="button" class="btn peligro ancho" id="quitar">${ico('papelera', 18)} Quitar de este mes</button>` : ''}
    </form></main>`, 'caja');
    enlazar();
  };
  // Lo escrito se guarda en r antes de volver a pintar
  const leer = () => {
    const v = (id) => { const el = document.getElementById(id); return el ? el.value : undefined; }, n = (x) => (x === undefined || x === '' ? null : Number(String(x).replace(',', '.')));
    if (v('c_nombre') !== undefined) r.nombre = v('c_nombre').trim();
    if (v('c_horas') !== undefined) r.horas = n(v('c_horas')) || 0;
    if (v('c_cuota') !== undefined) r.cuota = n(v('c_cuota'));
    if (v('c_hs') !== undefined) r.horas_semana = n(v('c_hs'));
    if (v('c_ds') !== undefined) r.dias_semana = Math.min(7, Math.max(1, n(v('c_ds')) || 4));
    $app.querySelectorAll('[data-pc]').forEach((el) => { r.pluses[+el.dataset.pc].concepto = el.value.trim(); });
    $app.querySelectorAll('[data-pi]').forEach((el) => { r.pluses[+el.dataset.pi].importe = n(el.value) || 0; });
  };
  const fila = () => {
    const pl = r.pluses.filter((p) => p.importe > 0).map((p) => ({ concepto: p.concepto || 'Plus', importe: p.importe }));
    const auto = r.tipo === 'horas' && r.auto ? r.cuotas.map((l) => ({ ...l })) : [];
    return { mes, persona: r.persona, nombre: r.nombre, tipo: r.tipo, tarifa: r.tipo === 'horas' && !r.auto ? r.tarifa : null, horas: r.tipo === 'horas' ? r.horas : null,
      cuota: r.tipo === 'fija' ? r.cuota : null, horas_semana: r.tipo === 'fija' ? r.horas_semana : null, dias_semana: r.tipo === 'fija' ? r.dias_semana : null,
      dias_falta: r.tipo === 'fija' ? r.dias_falta || 0 : 0, pluses: auto.concat(pl), total: totalPago({ ...r, pluses: pl }) };
  };
  const guardar = async () => {
    leer();
    if (nueva) { if (!r.nombre) throw new Error('Escribe el nombre'); r.persona = 'n:' + r.nombre.toLowerCase().replace(/\s+/g, ' ').slice(0, 120); }
    if (r.tipo === 'horas' && !r.auto && !r.tarifa) throw new Error('Elige el precio por hora');
    if (r.tipo === 'fija' && !(r.cuota > 0)) throw new Error('Escribe la cuota del mes');
    const datos = fila();
    const g = await q(sb.from('pagos_equipo').upsert(datos, { onConflict: 'mes,persona' }).select('*').single());
    Object.assign(r, g, { guardada: true }); separarCuotas(r); return g;
  };
  const enlazar = () => {
    const form = document.getElementById('frm');
    const ocupado = (b) => { if (b.disabled) return true; b.disabled = true; return false; };
    $app.querySelectorAll('[data-tipo]').forEach((b) => b.onclick = () => { leer(); r.tipo = b.dataset.tipo; if (r.tipo === 'fija') { r.cuota = r.cuota ?? 200; r.horas_semana = r.horas_semana ?? 8; r.dias_semana = r.dias_semana ?? 4; } pintarForm(); });
    $app.querySelectorAll('[data-tarifa]').forEach((b) => b.onclick = () => { leer(); r.tarifa = +b.dataset.tarifa; pintarForm(); });
    $app.querySelectorAll('[data-ldias]').forEach((b) => b.onclick = () => { leer(); const i = +b.dataset.ldias, l = r.cuotas[i]; r.cuotas[i] = lineaCuota({ ...l, n: Math.min(31, Math.max(0, l.n + +b.dataset.d)) }); pintarForm(); });
    $app.querySelectorAll('[data-lreset]').forEach((a) => a.onclick = (ev) => { ev.preventDefault(); leer(); const i = +a.dataset.lreset, l = r.cuotas[i]; r.cuotas[i] = lineaCuota({ ...l, n: l.n_auto }); pintarForm(); });
    $app.querySelectorAll('[data-modo]').forEach((b) => b.onclick = () => { leer(); r.auto = b.dataset.modo === 'auto'; if (r.auto) r.cuotas = r.lineasAuto || []; else if (r.tarifa == null && r.pilates) r.tarifa = TARIFA_PILATES; pintarForm(); });
    $app.querySelectorAll('[data-dias]').forEach((b) => b.onclick = () => { leer(); r.dias_falta = Math.min(31, Math.max(0, (r.dias_falta || 0) + +b.dataset.dias)); pintarForm(); });
    $app.querySelectorAll('[data-quitar]').forEach((b) => b.onclick = () => { leer(); r.pluses.splice(+b.dataset.quitar, 1); pintarForm(); });
    ['c_horas', 'c_cuota', 'c_hs', 'c_ds'].forEach((id) => { const el = document.getElementById(id); if (el) el.onchange = () => { leer(); pintarForm(); }; });
    $app.querySelectorAll('[data-pi]').forEach((el) => { el.onchange = () => { leer(); pintarForm(); }; });
    const mp = document.getElementById('mas-plus'); if (mp) mp.onclick = () => { leer(); r.pluses.push({ concepto: '', importe: 0 }); pintarForm(); const ult = $app.querySelectorAll('[data-pc]'); if (ult.length) ult[ult.length - 1].focus(); };
    form.onsubmit = async (ev) => {
      ev.preventDefault(); const b = form.querySelector('[type=submit]'); if (ocupado(b)) return;
      try { await guardar(); aviso('Guardado'); location.hash = volver; } catch (e) { aviso(traducirError(e), true); b.disabled = false; }
    };
    $app.querySelectorAll('[data-pagar]').forEach((b) => b.onclick = async () => {
      if (ocupado(b)) return;
      try {
        const g = await guardar();
        if (!(g.total > 0)) throw new Error('El total tiene que ser mayor que 0');
        const hoy = hoyISO();
        const mov = await q(sb.from('caja').insert({ fecha: hoy, tipo: 'gasto', apartado: 'equipo', contabilidad: true, metodo: b.dataset.pagar,
          concepto: `Pago ${nombreMes(mes + '-01').toLowerCase()} · ${g.nombre}`, importe: g.total }).select('id').single());
        try { await q(sb.from('pagos_equipo').update({ caja_id: mov.id }).eq('id', g.id)); }
        catch (e) { await q(sb.from('caja').delete().eq('id', mov.id)).catch(() => {}); throw e; }
        aviso(`Pagado: ${eur(g.total)} ${b.dataset.pagar === 'efectivo' ? 'en efectivo' : 'por banco'}`); location.hash = volver;
      } catch (e) { aviso(traducirError(e), true); b.disabled = false; }
    });
    const dh = document.getElementById('deshacer');
    if (dh) dh.onclick = async () => {
      if (!confirm(`¿Deshacer el pago de ${r.nombre}? Se quita el gasto de ${eur(r.pago.importe)} de la Caja.`)) return;
      if (ocupado(dh)) return;
      try { await q(sb.from('pagos_equipo').update({ caja_id: null }).eq('id', r.id)); await q(sb.from('caja').delete().eq('id', r.pago.id)); aviso('Pago deshecho'); router(); }
      catch (e) { aviso(traducirError(e), true); dh.disabled = false; }
    };
    const qt = document.getElementById('quitar');
    if (qt) qt.onclick = async () => {
      if (!confirm(`¿Quitar a ${r.nombre} de este mes? Si cobra por horas y tiene clases, volverá a salir sola.`)) return;
      if (ocupado(qt)) return;
      try { await q(sb.from('pagos_equipo').delete().eq('id', r.id)); aviso('Quitado'); location.hash = volver; } catch (e) { aviso(traducirError(e), true); qt.disabled = false; }
    };
  };
  pintarForm();
}
// Escuela amiga en la contabilidad: elige la escuela y escribe a mano lo que paga este mes; al cobrar entra como ingreso en Caja
async function formCobroAmiga(params) {
  if (!veContab()) return sinPermiso();
  let listaAl = [], clasesExt = [];
  const mes = mesContab(params), volver = `#/contabilidad?mes=${mes}`, ed = editaContab(), k0 = params.get('k');
  const [d, escuelas, resumenes] = await Promise.all([datosContab(mes), intentar(opcionesEscuelas), intentar(() => q(sb.from('escuela_amiga_resumen').select('*'))), intentar(() => q(sb.from('escuelas_amigas').select('*'))), intentar(() => q(sb.from('escuela_alumnas').select('*').eq('activa', true).order('nombre'))),
    intentar(() => q(sb.from('clases').select('id,nombre,escuela_amiga_id,activa').not('escuela_amiga_id', 'is', null)))])
    .then(([a, b, c, ea, al, cl]) => { listaAl = al; clasesExt = cl; return [a, b, c.map((x) => Object.assign({}, ea.find((y) => y.id === x.id) || {}, x))]; });
  let r = k0 ? d.amigas.find((x) => x.persona === k0) : null;
  if (!r && params.get('esc')) r = d.amigas.find((x) => x.persona === 'a:' + params.get('esc')) || null;
  if (k0 && !r) { aviso('No encuentro esa escuela en este mes', true); location.hash = volver; return; }
  if (!r && !ed) return sinPermiso();
  const pago = r && r.caja_id ? d.pagos[r.caja_id] : null, bloqueado = !ed || !!pago, dis = bloqueado ? 'disabled' : '';
  const ya = new Set(d.amigas.map((x) => x.persona));
  const libres = escuelas.filter(([id]) => !ya.has('a:' + id));
  const mesTxt = nombreMes(mes + '-01').split(' ')[0].toLowerCase();
  pintar(cabecera(r ? r.nombre : 'Añadir escuela amiga', { volver, sub: `Contabilidad · ${nombreMes(mes + '-01')}` }) + `<main class="cont"><form class="form tarjeta" id="frm">
    ${r ? '' : libres.length ? `<div class="campo"><label for="c_esc">Escuela *</label><select id="c_esc" required>${libres.map(([id, n]) => `<option value="${esc(id)}" ${id === params.get('esc') ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select></div>`
      : `${vacio('No hay escuelas amigas libres. Créala antes en Más › Escuelas amigas.')}`}
    <div class="campo"><label for="c_cant">Cantidad de ${mesTxt} (€) *</label><input id="c_cant" class="contab-grande" type="number" step="0.01" min="0" inputmode="decimal" value="${esc(pago ? pago.importe : r && r.cuota != null ? r.cuota : '')}" ${dis} required></div>
    <div class="campo" id="c_pct_box" hidden><label>Sus alumnas este mes</label>
      <div class="rep-alumnas"><label><span>Mes completo<small id="c_pc"></small></span><input id="c_ncomp" type="number" step="1" min="0" inputmode="numeric" ${dis}></label>
        <label><span>Medio mes<small id="c_pm"></small></span><input id="c_nmed" type="number" step="1" min="0" inputmode="numeric" ${dis}></label></div>
      <div class="ayuda" id="c_pct_ayuda"></div></div>
    <div id="c_lista_box" hidden></div>
    ${r && r.anterior != null ? `<div class="contab-auto">El mes pasado fueron ${eur(r.anterior)}</div>` : ''}
    ${pago ? `<div class="contab-pagado ${esBanco(pago) ? 'banco' : 'efectivo'}">${ico('check', 16)} Cobrado el ${esc(fechaCorta(pago.fecha))} · ${esBanco(pago) ? 'Banco' : 'Efectivo'} · ${eur(pago.importe)}</div>
        ${ed ? '<button type="button" class="btn sec ancho" id="deshacer">Deshacer el cobro</button><div class="ayuda">Para cambiar la cantidad, deshaz antes el cobro: se quita el ingreso de la Caja.</div>' : ''}`
      : ed && (r || libres.length) ? `<button type="submit" class="btn pri ancho">Guardar</button>
        <div class="contab-pagar"><button type="button" data-cobrar="efectivo" class="efectivo">💶 Cobrado en efectivo</button><button type="button" data-cobrar="transferencia" class="banco">🏦 Cobrado por banco</button></div>
        <div class="ayuda">Al cobrar, entra como ingreso en tu Caja (solo lo ve quien ve la contabilidad).</div>` : ''}
    ${r && r.guardada && ed && !pago ? `<button type="button" class="btn peligro ancho" id="quitar">${ico('papelera', 18)} Quitar de la contabilidad</button>` : ''}
  </form></main>`, 'caja');
  const form = document.getElementById('frm');
  // Escuela "por porcentaje": se ponen cuántas alumnas pagaron mes completo y cuántas medio mes, y nuestra parte sale sola
  const escuelaSel = () => r ? r.persona.slice(2) : (document.getElementById('c_esc') || {}).value;
  const pctBox = document.getElementById('c_pct_box'), cComp = document.getElementById('c_ncomp'), cMed = document.getElementById('c_nmed'), cCant = document.getElementById('c_cant');
  // Escuela con lista de nombres: cada alumna tiene su nombre, teléfono y cuota (mes completo o medio mes);
  // cada mes se marca quién ha pagado. La lista va en una tarjeta plegada con pagadas y pendientes.
  const listaBox = document.getElementById('c_lista_box'), pagadas = new Set(((r && r.detalle) || []).filter((x) => x.pagado).map((x) => x.id));
  let listaAbierta = false;
  const conLista = () => { const e = resumenes.find((x) => x.id === escuelaSel()); return esPorcentaje(e) && e.con_lista ? e : null; };
  const cuotaDe = (e, a) => a.tipo_cuota === 'medio' ? +e.precio_medio_alumna || 0 : +e.precio_alumna || 0;
  const detalleLista = () => { const e = conLista(); if (!e) return [];
    return listaAl.filter((a) => a.escuela_amiga_id === e.id).map((a) => ({ id: a.id, nombre: a.nombre, telefono: a.telefono || '', tipo: a.tipo_cuota || 'completo', importe: cuotaDe(e, a), pagado: pagadas.has(a.id) })); };
  const pintarLista = (tocar = true) => {
    const e = conLista(); listaBox.hidden = !e; if (!e) return;
    const det = detalleLista().sort((x, y) => (x.pagado - y.pagado) || x.nombre.localeCompare(y.nombre, 'es'));
    const pag = det.filter((x) => x.pagado), p = +e.porcentaje_nuestro || 0;
    const t = redondeo(pag.reduce((s2, x) => s2 + x.importe, 0)), nos = redondeo(t * p / 100);
    const nc = pag.filter((x) => x.tipo !== 'medio').length, nm = pag.length - nc;
    const nombreClase = (clasesExt.find((c) => c.escuela_amiga_id === e.id && c.activa) || {}).nombre || e.nombre;
    listaBox.innerHTML = `<details class="lista-card" ${listaAbierta ? 'open' : ''}><summary>
        <span class="lc-tit"><b>Alumnas de ${esc(nombreClase)}</b><small>${det.length} en la lista · toca para ver</small></span>
        <span class="lc-chips"><span class="chip verde">${pag.length} pagadas</span><span class="chip gris">${det.length - pag.length} pendientes</span></span>${ico('sig', 18)}</summary>
      <div class="lc-cuerpo">
        ${det.map((x) => `<div class="lista-ext ${x.pagado ? 'pagada' : ''}"><span class="nom"><b>${esc(x.nombre)}</b><small>${esc(x.telefono || 'sin teléfono')} · ${x.tipo === 'medio' ? 'Medio' : 'Completo'} ${eur(x.importe)}</small></span>
          <button type="button" class="lc-pago" data-pago="${x.id}" ${dis}>${x.pagado ? `${ico('check', 14)} Pagado` : 'Pendiente'}</button>
          ${!bloqueado ? `<button type="button" class="ins-editar" data-quitar-al="${x.id}" aria-label="Quitar a ${esc(x.nombre)}">${ico('papelera', 16)}</button>` : ''}</div>`).join('') || vacio('Aún no hay alumnas en la lista.')}
        ${!bloqueado ? `<div class="lista-ext-nueva"><b>Añadir alumna</b><input id="al_nom" placeholder="Nombre y apellidos" autocomplete="off"><input id="al_tel" type="tel" placeholder="Teléfono" autocomplete="off">
          <select id="al_cuota" aria-label="Cuota mensual"><option value="completo">Completo ${eur(+e.precio_alumna || 0)}</option><option value="medio">Medio ${eur(+e.precio_medio_alumna || 0)}</option></select>
          <button type="button" class="btn sec" id="al_add">${ico('mas', 18)} Añadir</button></div>` : ''}
      </div></details>
      <div class="tarjeta reparto lista-ext-total">
        <div class="rep-cuenta">Pagado: ${[nc ? `${nc} × ${eur(+e.precio_alumna || 0)}` : '', nm ? `${nm} × ${eur(+e.precio_medio_alumna || 0)}` : ''].filter(Boolean).join(' + ') || 'nadie aún'} = <b>${eur(t)}</b></div>
        <div class="rep-barra" aria-hidden="true"><span style="width:${p}%"></span></div>
        <div class="rep-filas"><div class="rep-nos"><small>Blackstars · ${pctTxt(p)}</small><b>${eur(nos)}</b></div><div class="rep-ella"><small>Escuela amiga · ${pctTxt(100 - p)}</small><b>${eur(redondeo(t - nos))}</b></div></div>
      </div>`;
    if (tocar && !bloqueado) cCant.value = nos || '';
    listaBox.querySelector('details').addEventListener('toggle', (ev) => { listaAbierta = ev.target.open; });
    listaBox.querySelectorAll('[data-pago]').forEach((b) => b.onclick = () => { const k = b.dataset.pago; if (pagadas.has(k)) pagadas.delete(k); else pagadas.add(k); pintarLista(); });
    listaBox.querySelectorAll('[data-quitar-al]').forEach((b) => b.onclick = async () => {
      const al = listaAl.find((x) => x.id === b.dataset.quitarAl); if (!confirm(`¿Quitar a ${al.nombre} de la lista? Lo de meses anteriores se queda guardado.`)) return;
      try { await q(sb.from('escuela_alumnas').update({ activa: false }).eq('id', al.id)); listaAl = listaAl.filter((x) => x.id !== al.id); pagadas.delete(al.id); await contarLista(e); pintarLista(); }
      catch (er) { aviso(traducirError(er), true); }
    });
    const ba = document.getElementById('al_add');
    if (ba) ba.onclick = async () => {
      const nom = document.getElementById('al_nom').value.trim(); if (!nom) { aviso('Escribe el nombre', true); return; }
      ba.disabled = true;
      try { const n = await q(sb.from('escuela_alumnas').insert({ escuela_amiga_id: e.id, nombre: nom, telefono: document.getElementById('al_tel').value.trim() || null, tipo_cuota: document.getElementById('al_cuota').value }).select('*').single());
        listaAl.push(n); await contarLista(e); pintarLista(); aviso(`${nom} añadida`); }
      catch (er) { aviso(traducirError(er), true); ba.disabled = false; }
    };
  };
  // Si la escuela tiene una sola clase, su número de alumnas sigue a la lista (para que la ficha cuadre)
  const contarLista = async (e) => { const cl = clasesExt.filter((c) => c.escuela_amiga_id === e.id && c.activa); if (cl.length !== 1) return;
    await intentar(() => q(sb.from('clases').update({ alumnas_externas: listaAl.filter((a) => a.escuela_amiga_id === e.id).length }).eq('id', cl[0].id))); };
  const calcular = (tocar = true) => {
    const e = resumenes.find((x) => x.id === escuelaSel()) || {}, p = +e.porcentaje_nuestro || 0;
    const pc = +e.precio_alumna || 0, pm = +e.precio_medio_alumna || 0, nc = Math.max(0, +cComp.value || 0), nm = Math.max(0, +cMed.value || 0);
    const t = redondeo(nc * pc + nm * pm), nos = redondeo(t * p / 100);
    document.getElementById('c_pct_ayuda').innerHTML = `${[nc ? `${nc} × ${eur(pc)}` : '', nm ? `${nm} × ${eur(pm)}` : ''].filter(Boolean).join(' + ') || '0 alumnas'} = <b>${eur(t)}</b><br>${pctTxt(p)} para Blackstars = <b>${eur(nos)}</b> · el resto (${eur(redondeo(t - nos))}) para la escuela amiga.`;
    if (tocar && !bloqueado) cCant.value = nos || '';
  };
  const mirarModo = (inicio) => {
    const e = resumenes.find((x) => x.id === escuelaSel());
    pintarLista(!(inicio && Number(cCant.value) > 0));
    pctBox.hidden = !esPorcentaje(e) || !!e.con_lista; if (pctBox.hidden) return;
    document.getElementById('c_pc').textContent = ` · ${eur(+e.precio_alumna || 0)}`;
    document.getElementById('c_pm').textContent = ` · ${eur(+e.precio_medio_alumna || 0)}`;
    cComp.value = +e.n_alumnas || 0; cMed.value = 0;
    calcular(!(inicio && Number(cCant.value) > 0));   // si ya había una cantidad guardada, no se cambia hasta que se toquen las alumnas
  };
  if (cComp) { [cComp, cMed].forEach((x) => x.addEventListener('input', () => calcular())); const se = document.getElementById('c_esc'); if (se) se.addEventListener('change', () => mirarModo(false)); mirarModo(true); }
  const guardar = async () => {
    const cant = Number(String(document.getElementById('c_cant').value).replace(',', '.'));
    if (!(cant > 0)) throw new Error('Escribe la cantidad del mes');
    let persona = r && r.persona, nombre = r && r.nombre;
    if (!r) { const sel = document.getElementById('c_esc'); persona = 'a:' + sel.value; nombre = sel.options[sel.selectedIndex].text; }
    const fila = { mes, persona, nombre, tipo: 'fija', cuota: cant, dias_falta: 0, pluses: [], total: cant };
    if (conLista()) fila.detalle = detalleLista();
    return q(sb.from('pagos_equipo').upsert(fila, { onConflict: 'mes,persona' }).select('*').single());
  };
  const ocupado = (b) => { if (b.disabled) return true; b.disabled = true; return false; };
  form.onsubmit = async (ev) => {
    ev.preventDefault(); const b = form.querySelector('[type=submit]'); if (!b || ocupado(b)) return;
    try { await guardar(); aviso('Guardado'); location.hash = volver; } catch (e) { aviso(traducirError(e), true); b.disabled = false; }
  };
  $app.querySelectorAll('[data-cobrar]').forEach((b) => b.onclick = async () => {
    if (ocupado(b)) return;
    try {
      const g = await guardar();
      const mov = await q(sb.from('caja').insert({ fecha: hoyISO(), tipo: 'ingreso', apartado: 'escuela_amiga', escuela_amiga_id: g.persona.slice(2), contabilidad: true, metodo: b.dataset.cobrar,
        concepto: `Cuota ${mesTxt} · ${g.nombre}`, importe: g.total }).select('id').single());
      try { await q(sb.from('pagos_equipo').update({ caja_id: mov.id }).eq('id', g.id)); }
      catch (e) { await q(sb.from('caja').delete().eq('id', mov.id)).catch(() => {}); throw e; }
      aviso(`Cobrado: ${eur(g.total)} ${b.dataset.cobrar === 'efectivo' ? 'en efectivo' : 'por banco'}`); location.hash = volver;
    } catch (e) { aviso(traducirError(e), true); b.disabled = false; }
  });
  const dh = document.getElementById('deshacer');
  if (dh) dh.onclick = async () => {
    if (!confirm(`¿Deshacer el cobro de ${r.nombre}? Se quita el ingreso de ${eur(pago.importe)} de la Caja.`) || ocupado(dh)) return;
    try { await q(sb.from('pagos_equipo').update({ caja_id: null }).eq('id', r.id)); await q(sb.from('caja').delete().eq('id', pago.id)); aviso('Cobro deshecho'); router(); }
    catch (e) { aviso(traducirError(e), true); dh.disabled = false; }
  };
  const qt = document.getElementById('quitar');
  if (qt) qt.onclick = async () => {
    if (!confirm(`¿Quitar ${r.nombre} de la contabilidad de este mes?`) || ocupado(qt)) return;
    try { await q(sb.from('pagos_equipo').delete().eq('id', r.id)); aviso('Quitada'); location.hash = volver; } catch (e) { aviso(traducirError(e), true); qt.disabled = false; }
  };
}
async function formCambio(params) {
  if (!puedeEditar('caja')) return sinPermiso();
  const id = params.get('id'), mes = params.get('mes') || hoyISO().slice(0, 7), desdeInicio = params.get('desde') === 'inicio', volver = desdeInicio ? '#/inicio' : `#/horas?mes=${mes}`;
  let reg = id ? await q(sb.from('clases_cambios').select('*').eq('id', id).single()) : null;
  const original = reg;
  const d = await datosHoras((reg ? reg.fecha : mes + '-01').slice(0, 7));
  const fechaCambio = params.get('fecha');
  const fecha0 = reg ? reg.fecha : fechaCambio || (mes === hoyISO().slice(0, 7) ? hoyISO() : mes + '-01');
  const profeDe = (c) => d.profes.find((p) => p.id === c.profesora_id);
  pintar(cabecera(id ? 'Corregir falta o cambio' : 'Falta o cambio', { volver, sub: 'Horas de las profesoras' }) + `<main class="cont">
  <div class="cambio-ya" id="ya" hidden></div><form class="form tarjeta" id="frm">
    <div class="campo"><label for="f_fecha">Día *</label><input id="f_fecha" type="date" value="${fecha0}" required></div>
    <div class="campo"><label for="f_clase">Clase *</label><select id="f_clase" required></select></div>
    <div class="campo"><label for="f_quien">¿Quién la da ese día? *</label><select id="f_quien" required></select>
      <div class="ayuda">Si la da otra persona, se le suma la hora. Si nadie, la clase no cuenta para nadie.</div></div>
    <div class="campo"><label for="f_nota">Nota (opcional)</label><input id="f_nota" value="${esc(reg ? reg.nota || '' : '')}" placeholder="Por ejemplo: de médico"></div>
  </form>
  <div class="resumen-cambio" id="resumen"></div>
  <button class="btn pri" id="guardar">Guardar</button>
  <button class="btn peligro" id="borrar" ${reg ? '' : 'hidden'}>Borrar este cambio</button></main>`, 'caja');
  const $f = document.getElementById('f_fecha'), $c = document.getElementById('f_clase'), $q = document.getElementById('f_quien'), $r = document.getElementById('resumen');
  const clasesDia = () => { const ds = $f.value ? diaISO(aFecha($f.value)) : 0; return d.clases.filter((c) => (c.clase_horarios || []).some((h) => h.dia_semana === ds)).sort((a, b) => ordenClase(a) - ordenClase(b)); };
  const pintarClases = (sel) => {
    const l = clasesDia();
    $c.innerHTML = l.length ? l.map((c) => { const h = c.clase_horarios.filter((x) => x.dia_semana === diaISO(aFecha($f.value)))[0]; const p = profeDe(c);
      return `<option value="${c.id}" ${c.id === sel ? 'selected' : ''}>${esc(c.nombre)} · ${hora(h.hora_inicio)}–${hora(h.hora_fin)}${p ? ' (' + esc(p.nombre) + ')' : ''}</option>`; }).join('') : '<option value="">Ese día no hay clases</option>';
  };
  const pintarQuien = (sel) => {
    const c = d.clases.find((x) => x.id === $c.value);
    const otras = d.profes.filter((p) => p.activa && (!c || p.id !== c.profesora_id));
    $q.innerHTML = (otras.length ? `<optgroup label="Profesoras">${otras.map((p) => `<option value="p:${p.id}" ${sel === 'p:' + p.id ? 'selected' : ''}>${esc(p.nombre)}</option>`).join('')}</optgroup>` : '')
      + (d.equipo.length ? `<optgroup label="Resto del equipo">${d.equipo.map((e) => `<option value="e:${e.id}" ${sel === 'e:' + e.id ? 'selected' : ''}>${esc(e.nombre)}</option>`).join('')}</optgroup>` : '')
      + `<option value="nadie" ${sel === 'nadie' ? 'selected' : ''}>Nadie (festivo o clase anulada)</option>`;
    resumen();
  };
  const resumen = () => {
    const c = d.clases.find((x) => x.id === $c.value); if (!c) { $r.innerHTML = ''; return; }
    const h = c.clase_horarios.filter((x) => x.dia_semana === diaISO(aFecha($f.value))).reduce((t, x) => t + toMin(x.hora_fin) - toMin(x.hora_inicio), 0);
    const p = profeDe(c), txt = $q.options[$q.selectedIndex] ? $q.options[$q.selectedIndex].text : '';
    $r.innerHTML = `${p ? `Se quita ${horasTxt(h)} a <b>${esc(p.nombre)}</b>` : 'Esta clase no tiene profesora'}${$q.value === 'nadie' ? ' y no se suma a nadie.' : ` y se suma ${horasTxt(h)} a <b>${esc(txt)}</b>.`}`;
  };
  const quienDe = (r) => r.anulada ? 'nadie' : r.cubre_profesora_id ? 'p:' + r.cubre_profesora_id : 'e:' + r.cubre_perfil_id;
  const nombreQuien = (r) => r.anulada ? 'nadie (anulada)' : ((r.cubre_profesora_id ? (d.profes.find((p) => p.id === r.cubre_profesora_id) || {}).nombre : (d.equipo.find((e) => e.id === r.cubre_perfil_id) || {}).nombre) || '¿?');
  const $ya = document.getElementById('ya'), $bb = document.getElementById('borrar');
  // Si ese día y esa clase ya tienen un cambio apuntado, se abre para corregirlo en vez de dar error
  const buscarYa = () => {
    const r = d.cambios.find((x) => x.fecha === $f.value && x.clase_id === $c.value) || original;
    reg = r; $bb.hidden = !r; $ya.hidden = !r || r === original;
    if (r) { $ya.innerHTML = `${ico('lapiz', 16)} <span>Este día ya está apuntado: la da <b>${esc(nombreQuien(r))}</b>. Cambia lo que haga falta y pulsa Guardar, o bórralo.</span>`; if ($q.querySelector(`option[value="${quienDe(r)}"]`)) $q.value = quienDe(r); document.getElementById('f_nota').value = r.nota || ''; resumen(); }
  };
  pintarClases(reg && reg.clase_id);
  pintarQuien(reg ? quienDe(reg) : null);
  if (!id) buscarYa();
  $f.onchange = () => { if ($f.value.slice(0, 7) !== d.dias[0].slice(0, 7)) { location.hash = `#/caja/cambio?mes=${$f.value.slice(0, 7)}&fecha=${$f.value}${desdeInicio ? '&desde=inicio' : ''}`; return; } pintarClases(); pintarQuien(); buscarYa(); };
  $c.onchange = () => { pintarQuien($q.value); buscarYa(); }; $q.onchange = resumen;
  document.getElementById('guardar').onclick = async (ev) => {
    const c = d.clases.find((x) => x.id === $c.value); if (!c) return aviso('Elige una clase', true);
    const v = $q.value, datos = { fecha: $f.value, clase_id: c.id, falta_profesora_id: c.profesora_id || null, anulada: v === 'nadie',
      cubre_profesora_id: v.startsWith('p:') ? v.slice(2) : null, cubre_perfil_id: v.startsWith('e:') ? v.slice(2) : null, nota: document.getElementById('f_nota').value.trim() || null };
    ev.target.disabled = true;
    try {
      await q(reg ? sb.from('clases_cambios').update(datos).eq('id', reg.id) : sb.from('clases_cambios').insert(datos));
      aviso('Guardado'); location.hash = `#/horas?mes=${datos.fecha.slice(0, 7)}`;
    } catch (e) { ev.target.disabled = false; aviso(/duplicate key/i.test(e.message || '') ? 'Esa clase ya tiene un cambio apuntado ese día. Ábrelo desde la lista para cambiarlo.' : traducirError(e), true); }
  };
  $bb.onclick = async () => { if (!reg || !confirm('¿Borrar este cambio? La clase vuelve a contar para su profesora y a la otra persona se le quita la hora.')) return;
    try { await q(sb.from('clases_cambios').delete().eq('id', reg.id)); aviso('Borrado'); location.hash = volver; } catch (e) { aviso(traducirError(e), true); } };
}
async function formFestivo(params) {
  if (!puedeEditar('caja')) return sinPermiso();
  const mes = params.get('mes') || hoyISO().slice(0, 7), f0 = params.get('fecha'), volver = `#/horas?mes=${mes}`;
  const reg = f0 ? await q(sb.from('dias_sin_clase').select('*').eq('fecha', f0).maybeSingle()) : null;
  pintar(cabecera(reg ? 'Día sin clase' : 'Marcar día sin clase', { volver, sub: 'No cuenta horas para nadie' }) + `<main class="cont"><form class="form tarjeta" id="frm">
    <div class="campo"><label for="f_fecha">Día *</label><input id="f_fecha" type="date" value="${reg ? reg.fecha : (mes === hoyISO().slice(0, 7) ? hoyISO() : mes + '-01')}" required ${reg ? 'disabled' : ''}></div>
    <div class="campo"><label for="f_motivo">Motivo</label><input id="f_motivo" value="${esc(reg ? reg.motivo || '' : '')}" placeholder="Por ejemplo: Navidad, festivo local"></div>
  </form>
  <button class="btn pri" id="guardar">Guardar</button>
  ${reg ? '<button class="btn peligro" id="borrar">Quitar: ese día sí hay clase</button>' : ''}</main>`, 'caja');
  document.getElementById('guardar').onclick = async (ev) => {
    const fecha = document.getElementById('f_fecha').value, motivo = document.getElementById('f_motivo').value.trim() || null;
    if (!fecha) return aviso('Elige el día', true);
    ev.target.disabled = true;
    try {
      await q(reg ? sb.from('dias_sin_clase').update({ motivo }).eq('fecha', reg.fecha) : sb.from('dias_sin_clase').insert({ fecha, motivo }));
      aviso('Guardado'); location.hash = `#/horas?mes=${fecha.slice(0, 7)}`;
    } catch (e) { ev.target.disabled = false; aviso(traducirError(e), true); }
  };
  const bb = document.getElementById('borrar');
  if (bb) bb.onclick = async () => { try { await q(sb.from('dias_sin_clase').delete().eq('fecha', reg.fecha)); aviso('Quitado'); location.hash = volver; } catch (e) { aviso(traducirError(e), true); } };
}
async function pantallaCajaDia(fecha, params) {
  if (!veAlgunaCaja()) return sinPermiso();
  const t = tipoCaja(params), c = vistaCaja(params), pilates = c === 'pilates', cc = eligeCaja() ? '&c=' + c : '';
  const [todos, privadas] = await Promise.all([leerCaja((r) => r.eq('fecha', fecha).order('creado_en')), clasesPrivadas()]);
  S.privadas = privadas;
  const movs = deVistaCaja(todos, c), [i, o] = sumaCaja(movs), l = filtrarTipo(movs, t), volver = `#/caja/dia/${fecha}?t=${t}${cc}`;
  const mas = pilates ? (escribeCajaPilates() ? `#/caja/nuevo?caja=pilates&fecha=${fecha}&tipo=${t === 'ingreso' && S.admin ? 'ingreso' : 'gasto'}&volver=${encodeURIComponent(volver)}` : null)
    : puedeEditar('caja') ? `#/caja/nuevo?fecha=${fecha}${t !== 'todo' ? '&tipo=' + t : ''}` : null;
  pintar(cabecera(capital(fechaLarga(fecha)), { volver: `#/caja?mes=${fecha.slice(0, 7)}&t=${t}${cc}`, sub: pilates ? 'Caja de Pilates del día' : 'Caja del día' }) + `<main class="cont">
    ${totalesCaja(i, o, `#/caja/dia/${fecha}?${cc.slice(1)}&`, t, pilates ? 'Cobrado' : 'Ingresos')}
    ${l.length ? `<div class="lista">${cajaPorClase(l, { conFecha: false, volver, juntarPilates: !pilates })}</div>` : vacio(t === 'ingreso' ? 'No hay ingresos este día.' : t === 'gasto' ? 'No hay gastos este día.' : 'No hay movimientos este día.')}
  </main>`, 'caja', mas);
}
async function formCaja(params, id = null) {
  if (!puedeEditar('caja') && !escribeCajaPilates()) return sinPermiso();
  const reg = id ? await q(sb.from('caja').select('*').eq('id', id).single()) : null;
  // ¿En qué caja va? Quien puede apuntar en las dos lo elige; María, siempre en la general; la profesora de Pilates, en la de Pilates
  // Compra de la contabilidad (031): solo la ve quien ve la contabilidad
  const contab = reg ? !!reg.contabilidad : params.get('contab') === '1' && editaContab();
  const soloPil = !puedeEditar('caja'), ambas = !soloPil && !contab && escribeCajaPilates();
  let caja = contab ? 'general' : soloPil ? 'pilates' : !ambas ? 'general' : reg ? (reg.pilates === true || (reg.pilates === undefined && reg.clase_id && esPrivada(reg.clase_id)) ? 'pilates' : 'general') : params.get('caja') === 'pilates' ? 'pilates' : 'general';
  const ini = reg || { fecha: params.get('fecha') || hoyISO(), tipo: params.get('tipo') || 'ingreso', importe: params.get('importe'), concepto: params.get('concepto'),
    escuela_amiga_id: params.get('escuela'), evento_id: params.get('evento'), apartado: params.get('apartado') || (params.get('escuela') ? 'escuela_amiga' : null) };
  if (soloPil && !reg) ini.tipo = 'gasto';   // la profesora de Pilates cobra con "Ha pagado" en la clase; aquí apunta gastos
  let tipo = ini.tipo, apartado = reg ? apartadoDe(reg) : ini.apartado || (tipo === 'ingreso' ? 'mensualidad' : 'limpieza');
  const [clases, alumnas, escuelas, eventos] = await Promise.all([
    puedeVer('clases') ? intentar(() => opcionesClases(true)) : [], puedeVer('alumnas') ? intentar(opcionesAlumnas) : [], puedeVer('escuelas_amigas') ? intentar(opcionesEscuelas) : [],
    puedeVer('eventos') ? intentar(async () => (await q(sb.from('eventos').select('id,titulo,fecha').order('fecha', { ascending: false }).limit(50))).map((e) => [e.id, `${e.titulo} · ${fechaCorta(e.fecha)}`])) : []
  ]);
  // Cada campo extra solo se enseña en su apartado
  const campos = [
    { k: 'fecha', label: 'Fecha', tipo: 'fecha', req: true },
    ...(clases.length ? [{ k: 'clase_id', label: 'Clase', tipo: 'select', opciones: clases, solo: ['mensualidad'] }] : []),
    ...(alumnas.length ? [{ k: 'alumna_id', label: 'Alumna', tipo: 'select', opciones: alumnas, solo: ['mensualidad'] }] : []),
    ...(alumnas.length && !id ? [{ k: '_cupon', tipo: 'html', html: '<div id="cupon-caja" class="obj-cupon" hidden></div>', solo: ['mensualidad'] }] : []),
    ...(eventos.length ? [{ k: 'evento_id', label: 'Evento', tipo: 'select', opciones: eventos, solo: ['evento'] }] : []),
    ...(escuelas.length ? [{ k: 'escuela_amiga_id', label: 'Escuela amiga', tipo: 'select', opciones: escuelas, solo: ['escuela_amiga'] }] : []),
    { k: '_resta', tipo: 'html', html: `<div class="ayuda resta-amiga" id="resta-amiga" hidden></div>` },
    { k: 'concepto', label: 'Concepto', ph: 'Lo que quieras apuntar' },
    { k: 'importe', label: 'Importe (€)', tipo: 'dinero', req: true },
    { k: '_pago', tipo: 'html', html: `<div class="campo"><label>¿Cómo se ha pagado?</label><div class="pago-btns" id="pago">${METODOS.map(([k, t]) => `<button type="button" data-pago="${k}">${t}<small>${k === 'efectivo' ? 'de la caja' : 'banco'}</small></button>`).join('')}</div><div class="ayuda pago-aviso" id="pago-aviso"></div></div>` }
  ];
  const PH = { mensualidad: 'Mensualidad de octubre', evento: 'Entradas, inscripción…', ventas: 'Camiseta talla M, sudadera…', escuela_amiga: 'Cuota de octubre', limpieza: 'Lejía, bayetas…', papeleria: 'Folios, tinta…', material: 'Altavoz, vestuario…', local: 'Alquiler, luz, agua…', decoracion: 'Globos, guirnaldas…', cambio: 'Cambio para la caja', otro: '' };
  const desdeEvento = params.get('evento');
  // Al volver o guardar se regresa a la pantalla desde la que se abrió (la Caja del mes, el día, el evento…)
  const origen = params.get('volver'), volver = origen && origen.startsWith('#/') ? origen : desdeEvento ? `#/evento/${desdeEvento}` : `#/caja/dia/${ini.fecha}`;
  pintar(cabecera(id ? 'Editar movimiento' : soloPil ? 'Gasto de Pilates' : contab ? 'Nueva compra' : 'Nuevo movimiento', { volver, sub: soloPil ? 'Caja de Pilates' : contab ? 'Contabilidad mensual' : '' }) + `<main class="cont"><form class="form tarjeta" id="frm">
    <div class="tipo"${soloPil ? ' hidden' : ''}><button type="button" data-t="ingreso" class="in">Ingreso</button><button type="button" data-t="gasto" class="out">Gasto</button></div>
    ${ambas ? `<div class="campo"><label>¿De qué caja?</label><div class="filtros tipos-ini" id="cajas"><button type="button" data-caja="general">General</button><button type="button" data-caja="pilates">Pilates ${ico('candado', 14)}</button></div></div>` : ''}
    <div class="campo"><label>¿De qué es?</label><div class="filtros tipos-ini" id="apartados"></div></div>
    ${campos.map((c) => c.solo ? `<div data-solo="${c.solo.join(' ')}">${campoHtml(c, ini[c.k])}</div>` : campoHtml(c, ini[c.k])).join('')}
    <button class="btn pri ancho" type="submit">Guardar</button>
    ${id && S.admin ? `<button class="btn peligro ancho" type="button" id="borrar">${ico('papelera', 18)} Borrar este movimiento</button>` : ''}
  </form>${autorDe(reg)}</main>`, false);
  // Cupón del objetivo extra (migración 029): si la alumna lo tiene para la cuota de este mes, se resta solo
  let cupon = null;
  const mirarCupon = async () => {
    const box = document.getElementById('cupon-caja'), f = document.getElementById('frm'); if (!box || !f) return;
    const alu = f.elements.alumna_id ? f.elements.alumna_id.value : '', fecha = f.elements.fecha.value;
    cupon = null; box.hidden = true;
    if (tipo !== 'ingreso' || apartado !== 'mensualidad' || caja === 'pilates' || !alu || !fecha) return;
    const r = await intentar(async () => q(sb.rpc('cupon_alumna', { p_alumna: alu, p_fecha: fecha })));
    const x = r && r[0];
    if (!x || f.elements.alumna_id.value !== alu || f.elements.fecha.value !== fecha) return;
    cupon = { ...x, alumna: alu };
    if (!f.elements.importe.value) f.elements.importe.value = Math.max(0, CUOTA_MES - x.euros);
    box.innerHTML = `<div class="obj-et">${ico('euro', 16)} Tiene cupón ${esc(x.codigo || '')}</div><b>−${eur(x.euros)} en esta cuota</b><span>Por apuntarse con el código de ${esc(String(x.profesora).split(' ')[0])} (${esc(x.evento)}). Mes completo: ${eur(CUOTA_MES)} − ${eur(x.euros)} = ${eur(CUOTA_MES - x.euros)}.</span>`;
    box.hidden = false;
  };
  const pintarApartados = () => {
    // Las camisetas y entradas se venden desde el evento; "Ventas" solo sale al editar un movimiento antiguo
    // En la caja de Pilates no hay eventos, escuela amiga ni cambio
    const dePilates = { ingreso: ['mensualidad', 'otro'], gasto: ['limpieza', 'papeleria', 'decoracion', 'material', 'local', 'otro'] };
    const opciones = APARTADOS[tipo].filter(([k]) => (k !== 'ventas' || (reg && apartadoDe(reg) === 'ventas'))
      && (k !== 'equipo' || (reg && apartadoDe(reg) === 'equipo'))
      && (caja !== 'pilates' || dePilates[tipo].includes(k) || (reg && apartadoDe(reg) === k)));
    if (!opciones.some(([k]) => k === apartado)) apartado = opciones[0][0];
    document.getElementById('apartados').innerHTML = opciones.map(([k, t]) => `<button type="button" data-ap="${k}" class="${k === apartado ? 'on' : ''}">${t}</button>`).join('');
    $app.querySelectorAll('[data-solo]').forEach((d) => { d.hidden = !d.dataset.solo.split(' ').includes(apartado); });
    document.getElementById('f_concepto').placeholder = tipo === 'gasto' && apartado === 'escuela_amiga' ? 'Material de su clase, luz…' : PH[apartado] || '';
    // De qué se resta el gasto (solo, sin elegir nada): escuela amiga → lo que nos paga; evento → Eventos; el resto → mensualidades
    const ra = document.getElementById('resta-amiga'), resta = tipo !== 'gasto' || caja === 'pilates' || contab || ['cambio', 'equipo'].includes(apartado) ? ''
      : apartado === 'escuela_amiga' ? [ico('escuela', 16), 'Este gasto se resta de lo que nos paga la escuela amiga este mes. Lo verás en Caja › Ingresos › Amiga.']
      : apartado === 'evento' ? [ico('evento', 16), 'Este gasto se resta de lo cobrado en Eventos. Lo verás en Caja › Balance.']
      : [ico('euro', 16), 'Este gasto se resta solo de las mensualidades del mes. Lo verás en Caja › Balance.'];
    if (ra) { ra.hidden = !resta; if (resta) ra.innerHTML = `${resta[0]} <span>${resta[1]}</span>`; }
    // Las mensualidades se cobran siempre en efectivo: no se pregunta cómo ha pagado (salvo un cobro antiguo hecho de otra forma)
    const pg = document.getElementById('pago'); if (pg) pg.closest('.campo').hidden = soloEfectivo();
    mirarCupon();
  };
  // Forma de pago: efectivo si no se elige otra. Transferencia, tarjeta y Bizum van al banco y no restan del efectivo
  let metodo = (reg && reg.metodo) || 'efectivo';
  const soloEfectivo = () => tipo === 'ingreso' && apartado === 'mensualidad' && (!reg || !reg.metodo || reg.metodo === 'efectivo');
  const pintarPago = () => {
    $app.querySelectorAll('[data-pago]').forEach((b) => b.classList.toggle('on', b.dataset.pago === metodo));
    const banco = metodo !== 'efectivo', av = document.getElementById('pago-aviso');
    av.className = 'ayuda pago-aviso ' + (banco ? 'banco' : 'efectivo');
    av.textContent = tipo === 'gasto' ? (banco ? 'Este gasto sale del banco: no resta del efectivo.' : 'Este gasto sale del efectivo de la caja.') : (banco ? 'Este ingreso va al banco.' : 'Este ingreso entra en el efectivo de la caja.');
  };
  document.getElementById('pago').onclick = (ev) => { const b = ev.target.closest('[data-pago]'); if (b) { metodo = b.dataset.pago; pintarPago(); } };
  const marcar = () => { pintarPago(); $app.querySelectorAll('[data-t]').forEach((b) => b.classList.toggle('on', b.dataset.t === tipo));
    $app.querySelectorAll('[data-caja]').forEach((b) => b.classList.toggle('on', b.dataset.caja === caja)); pintarApartados(); };
  $app.querySelectorAll('[data-caja]').forEach((b) => b.onclick = () => { caja = b.dataset.caja; marcar(); });
  $app.querySelectorAll('[data-t]').forEach((b) => b.onclick = () => { tipo = b.dataset.t; marcar(); }); marcar();
  document.getElementById('apartados').onclick = (ev) => { const b = ev.target.closest('[data-ap]'); if (b) { apartado = b.dataset.ap; pintarApartados(); } };
  const form = document.getElementById('frm');
  ['f_alumna_id', 'f_fecha'].forEach((k) => { const el = document.getElementById(k); if (el) el.addEventListener('change', mirarCupon); });
  form.onsubmit = async (ev) => {
    ev.preventDefault();
    const datos = Object.assign(leerForm(form, campos), { tipo, apartado });
    campos.filter((c) => c.solo && !c.solo.includes(apartado)).forEach((c) => { datos[c.k] = null; });
    delete datos._cupon; delete datos._pago; delete datos._resta; datos.metodo = soloEfectivo() ? 'efectivo' : metodo;
    const conCupon = cupon && !id && apartado === 'mensualidad' && datos.alumna_id === cupon.alumna;
    if (!(datos.importe > 0)) { aviso('El importe tiene que ser mayor que 0', true); return; }
    if (apartado === 'evento' && !datos.evento_id) { aviso('Elige el evento', true); return; }
    if (apartado === 'escuela_amiga' && tipo === 'gasto' && !datos.escuela_amiga_id) { aviso('Elige la escuela amiga', true); return; }
    // Sin la 026 no existe la columna: solo se manda cuando hace falta
    if (caja === 'pilates' || (reg && 'pilates' in reg)) datos.pilates = caja === 'pilates';
    if (contab) datos.contabilidad = true;
    if (!datos.concepto) datos.concepto = apartado === 'evento' ? 'Evento · ' + ((eventos.find(([v]) => v === datos.evento_id) || [0, ''])[1].split(' · ')[0]) : nombreApartado(tipo, apartado);
    if (conCupon) datos.concepto += ` (cupón ${cupon.codigo || ''} −${eur(cupon.euros)})`;
    // Se bloquea Guardar mientras guarda: un doble toque apuntaba el mismo cobro dos veces
    const btn = form.querySelector('[type=submit]'); if (btn.disabled) return; btn.disabled = true;
    try {
      const guardar = (d) => id ? q(sb.from('caja').update(d).eq('id', id)) : q(sb.from('caja').insert(d).select('id').single());
      let nuevo = null;
      try { nuevo = await guardar(datos); } catch (e) {
        if ('pilates' in datos && /pilates/i.test((e && (e.message || e.details || e.hint)) || '')) throw new Error('Falta un paso en Supabase (026) para la caja de Pilates. Avisa a la administración.');
        if (!faltaApartado(e)) throw e;
        if (apartado === 'cambio' || apartado === 'decoracion') throw new Error('Esta parte aún no está activada en la base de datos.');
        const { apartado: _a, evento_id: _e, ...sinApartado } = datos; nuevo = await guardar(sinApartado);
      }
      // El cupón queda usado en este cobro (si luego se borra el cobro, el cupón vuelve a quedar libre)
      if (conCupon && nuevo && nuevo.id) { try { await q(sb.rpc('usar_cupon', { p_interesada: cupon.interesada_id, p_caja: nuevo.id })); } catch (e) { aviso('Cobrado, pero no se pudo marcar el cupón como usado', true); } }
      aviso('Guardado'); location.hash = origen || desdeEvento ? volver : `#/caja/dia/${datos.fecha}${caja === 'pilates' && eligeCaja() ? '?c=pilates' : ''}`;
    } catch (e) { aviso(traducirError(e), true); btn.disabled = false; }
  };
  const b = document.getElementById('borrar');
  if (b) b.onclick = async () => { if (await borrarMovCaja(id, reg)) location.hash = volver; };
}
// Borrar un movimiento de caja (solo administración). Si es el cobro de una reserva de evento, se deshace el pago (la reserva vuelve a "Cobrar")
async function borrarMovCaja(id, reg) {
  const res = await intentar(() => q(sb.from('evento_reservas').select('id').eq('caja_id', id).limit(1)));
  const que = reg ? `\n\n${reg.concepto} · ${eur(reg.importe)}` : '';
  if (!confirm((res.length ? '¿Borrar este cobro? Se quita de la caja y la reserva del evento vuelve a "Cobrar".' : '¿Borrar este movimiento? No se puede deshacer.') + que)) return false;
  try {
    await (res.length ? q(sb.rpc('deshacer_pago', { p_id: res[0].id })) : q(sb.from('caja').delete().eq('id', id)));
    aviso('Borrado'); return true;
  } catch (e) { aviso(traducirError(e), true); return false; }
}

/* ---------- incidencias ---------- */
async function pantallaIncidencias(params) {
  if (!puedeVer('incidencias')) return sinPermiso();
  const f = params.get('f') || 'todas';
  let r = sb.from(S.admin ? 'incidencias_con_autor' : 'incidencias').select('*,clases(nombre),alumnas(nombre,apellidos)').order('fecha', { ascending: false }).limit(200);
  if (f === 'semana') { const d = new Date(); d.setDate(d.getDate() - 7); r = r.gte('fecha', `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`); }
  const l = await q(r);
  pintar(cabecera('Incidencias', { volver: volverDe('incidencias'), sub: 'Lo que pasa en clase' }) + `<main class="cont">
    <div class="filtros">${[['todas', 'Todas'], ['semana', 'Últimos 7 días']].map(([k, t]) => `<button data-ir="#/incidencias?f=${k}" class="${f === k ? 'on' : ''}">${t}</button>`).join('')}</div>
    <div class="lista">${l.map((x) => fila({ href: puedeEditar('incidencias') ? `#/incidencia/${x.id}` : '#/incidencias', iconoHtml: `<span class="ini" style="color:var(--gasto);background:rgba(209,47,59,0.10)">${ico('alerta', 18)}</span>`,
      tit: x.descripcion, det: esc([fechaCorta(x.fecha), x.clases ? x.clases.nombre : '', x.alumnas ? x.alumnas.nombre : '', x.registrado_por ? 'por ' + x.registrado_por : ''].filter(Boolean).join(' · ')) })).join('') || vacio('Sin incidencias. ¡Bien!')}</div>
  </main>`, 'mas', puedeEditar('incidencias') ? '#/incidencia/nueva' : null);
}
async function formIncidencia(id) {
  await pantallaForm({
    titulo: id ? 'Editar incidencia' : 'Nueva incidencia', tabla: 'incidencias', modulo: 'incidencias', id, volver: '#/incidencias',
    campos: [
      { k: 'fecha', label: 'Fecha', tipo: 'fecha', req: true, def: hoyISO() },
      { k: 'descripcion', label: '¿Qué ha pasado?', tipo: 'textarea', req: true },
      { k: 'clase_id', label: 'Clase', tipo: 'select', opciones: puedeVer('clases') ? await intentar(() => opcionesClases(false)) : [] },
      { k: 'alumna_id', label: 'Alumna', tipo: 'select', opciones: puedeVer('alumnas') ? await intentar(opcionesAlumnas) : [] }
    ]
  });
}

/* ---------- iniciativas ---------- */
const TIPOS_INI = [['clase', 'Clase nueva'], ['cambio', 'Un cambio'], ['evento', 'Evento'], ['otra', 'Otra idea']];
const ESTADOS_INI = { nueva: ['Nueva', 'oro'], estudio: ['En estudio', 'mor'], aprobada: ['Aprobada', 'ok'], descartada: ['Descartada', 'gris'] };
const chipIni = (e) => `<span class="chip ${ESTADOS_INI[e][1]}">${ESTADOS_INI[e][0]}</span>`;
const gestionaIni = () => puedeEditar('iniciativas') && (S.admin || !(S.permisos.iniciativas && S.permisos.iniciativas.solo_propias));
async function pantallaIniciativas(params) {
  if (!puedeVer('iniciativas')) return sinPermiso();
  const f = params.get('f') === 'cerradas' ? 'cerradas' : 'abiertas';
  const l = await q(sb.from(S.admin ? 'iniciativas_con_autor' : 'iniciativas').select('*').in('estado', f === 'abiertas' ? ['nueva', 'estudio'] : ['aprobada', 'descartada']).order('creado_en', { ascending: false }).limit(200));
  const tipos = Object.fromEntries(TIPOS_INI);
  pintar(cabecera('Iniciativas', { volver: gestionaIni() ? '#/mas' : '#/inicio', sub: gestionaIni() ? 'Propuestas de las profesoras' : 'Tus propuestas para la escuela' }) + `<main class="cont">
    ${puedeEditar('iniciativas') ? `<a class="tarjeta-caja ini-nueva" href="#/iniciativa/nueva"><span class="ico-caja">${ico('idea', 26)}</span><span class="txt"><b>Proponer una idea</b><span>Una clase, un cambio, un evento…</span></span>${ico('mas', 22)}</a>` : ''}
    <div class="filtros">${[['abiertas', 'Abiertas'], ['cerradas', 'Respondidas']].map(([k, t]) => `<button data-ir="#/iniciativas?f=${k}" class="${f === k ? 'on' : ''}">${t}</button>`).join('')}</div>
    <div class="lista">${l.map((x) => fila({ href: `#/iniciativa/${x.id}`, iconoHtml: `<span class="ini">${ico('idea', 18)}</span>`, tit: x.titulo,
      det: esc([tipos[x.tipo], fechaCorta(x.creado_en), x.registrado_por ? 'de ' + x.registrado_por : ''].filter(Boolean).join(' · ')), der: chipIni(x.estado) })).join('')
      || vacio(f === 'abiertas' ? 'No hay propuestas abiertas.' : 'Aún no hay propuestas respondidas.')}</div>
  </main>`, gestionaIni() ? 'mas' : 'inicio');
}
async function formIniciativa(params) {
  if (!puedeEditar('iniciativas')) return sinPermiso();
  let tipo = TIPOS_INI.some(([k]) => k === params.get('tipo')) ? params.get('tipo') : 'clase';
  pintar(cabecera('Nueva iniciativa', { volver: '#/iniciativas', sub: 'Cuéntanos tu idea' }) + `<main class="cont"><form class="form tarjeta" id="frm">
    <div class="campo"><label>¿De qué se trata?</label><div class="filtros tipos-ini">${TIPOS_INI.map(([k, t]) => `<button type="button" data-tipo="${k}">${t}</button>`).join('')}</div></div>
    ${campoHtml({ k: 'titulo', label: 'Título', req: true, ph: 'Ej.: clase de heels los viernes' })}
    ${campoHtml({ k: 'descripcion', label: 'Explícalo', tipo: 'textarea', ph: 'Qué propones, para quién, cuándo…' })}
    <button class="btn pri ancho" type="submit">Enviar propuesta</button>
  </form></main>`, false);
  const marcar = () => $app.querySelectorAll('[data-tipo]').forEach((b) => b.classList.toggle('on', b.dataset.tipo === tipo));
  $app.querySelectorAll('[data-tipo]').forEach((b) => b.onclick = () => { tipo = b.dataset.tipo; marcar(); }); marcar();
  const form = document.getElementById('frm');
  form.onsubmit = async (ev) => {
    ev.preventDefault();
    const btn = form.querySelector('[type=submit]'); btn.disabled = true;
    try {
      await q(sb.from('iniciativas').insert({ tipo, titulo: form.titulo.value.trim(), descripcion: form.descripcion.value.trim() || null }));
      aviso('Propuesta enviada'); location.hash = '#/iniciativas';
    } catch (e) { aviso(traducirError(e), true); btn.disabled = false; }
  };
}
async function pantallaIniciativa(id) {
  if (!puedeVer('iniciativas')) return sinPermiso();
  const x = await q(sb.from(S.admin ? 'iniciativas_con_autor' : 'iniciativas').select('*').eq('id', id).single());
  const tipos = Object.fromEntries(TIPOS_INI), ges = gestionaIni();
  let estado = x.estado;
  pintar(cabecera('Iniciativa', { volver: '#/iniciativas' }) + `<main class="cont">
    <div class="tarjeta"><div style="display:flex;justify-content:space-between;gap:10px;align-items:start"><span class="chip mor">${tipos[x.tipo]}</span>${chipIni(x.estado)}</div>
      <h2 style="margin-top:10px">${esc(x.titulo)}</h2>
      ${x.descripcion ? `<p style="margin:8px 0 0;white-space:pre-wrap;color:var(--texto2)">${esc(x.descripcion)}</p>` : ''}
      <div class="nota" style="margin-top:10px">${x.registrado_por ? `Propuesta de ${esc(x.registrado_por)} · ` : ''}${fechaCorta(x.creado_en)}</div></div>
    ${ges ? `<form class="form tarjeta" id="frm"><h3>Respuesta</h3>
      <div class="filtros tipos-ini">${Object.entries(ESTADOS_INI).map(([k, [t]]) => `<button type="button" data-est="${k}">${t}</button>`).join('')}</div>
      ${campoHtml({ k: 'respuesta', label: 'Mensaje para la profesora', tipo: 'textarea', ph: 'Opcional' }, x.respuesta)}
      <button class="btn pri ancho" type="submit">Guardar</button>
      ${S.admin ? '<button class="btn peligro ancho" type="button" id="borrar">Borrar definitivamente</button>' : ''}</form>`
    : x.respuesta ? `<div class="tarjeta"><h3>Respuesta de la escuela</h3><p style="margin:8px 0 0;white-space:pre-wrap">${esc(x.respuesta)}</p></div>`
    : `<div class="nota">La escuela aún no ha respondido. Aquí verás la respuesta.</div>`}
  </main>`, ges ? 'mas' : 'inicio');
  if (!ges) return;
  const marcar = () => $app.querySelectorAll('[data-est]').forEach((b) => b.classList.toggle('on', b.dataset.est === estado));
  $app.querySelectorAll('[data-est]').forEach((b) => b.onclick = () => { estado = b.dataset.est; marcar(); }); marcar();
  const form = document.getElementById('frm');
  form.onsubmit = async (ev) => {
    ev.preventDefault();
    try { await q(sb.from('iniciativas').update({ estado, respuesta: form.respuesta.value.trim() || null }).eq('id', id)); aviso('Guardado'); location.hash = '#/iniciativas'; }
    catch (e) { aviso(traducirError(e), true); }
  };
  const b = document.getElementById('borrar');
  if (b) b.onclick = async () => {
    if (!confirm('¿Borrar esta iniciativa? No se puede deshacer.')) return;
    try { await q(sb.from('iniciativas').delete().eq('id', id)); aviso('Borrado'); location.hash = '#/iniciativas'; } catch (e) { aviso(traducirError(e), true); }
  };
}

/* ---------- avisos (campana) ---------- */
const ICO_AVISO = { aviso: 'campana', norma: 'normas', evento: 'evento', iniciativa: 'idea', documento: 'doc' };
const pushPosible = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window && !!window.BS_CONFIG.vapid;
const b64aBytes = (b) => { const p = '='.repeat((4 - b.length % 4) % 4), r = atob((b + p).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from(r, (c) => c.charCodeAt(0)); };
async function activarPush() {
  if (await Notification.requestPermission() !== 'granted') throw new Error('Has dicho que no a los avisos. Puedes cambiarlo en los ajustes del móvil.');
  const reg = await navigator.serviceWorker.ready;
  const sub = (await reg.pushManager.getSubscription()) || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64aBytes(window.BS_CONFIG.vapid) });
  const j = sub.toJSON();
  await sb.from('push_suscripciones').delete().eq('endpoint', j.endpoint);
  await q(sb.from('push_suscripciones').insert({ endpoint: j.endpoint, p256dh: j.keys.p256dh, auth: j.keys.auth }));
}
async function pantallaAvisos() {
  const l = await q(sb.from('notificaciones').select('*').order('creado_en', { ascending: false }).limit(100));
  let pushActivo = false;
  if (pushPosible() && Notification.permission === 'granted') { try { pushActivo = !!(await (await navigator.serviceWorker.ready).pushManager.getSubscription()); } catch (e) {} }
  const instalada = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  const tarjetaPush = pushActivo ? '' : pushPosible()
    ? `<button class="tarjeta-caja ini-nueva" id="activar-push" style="width:100%;text-align:left;cursor:pointer"><span class="ico-caja">${ico('campana', 26)}</span><span class="txt"><b>Avisos en el móvil</b><span>Actívalos para enterarte al momento</span></span>${ico('sig', 22)}</button>`
    : `<div class="nota">${/iPhone|iPad/.test(navigator.userAgent) && !instalada ? 'Para recibir avisos en el iPhone, primero añade la app a la pantalla de inicio (Compartir › Añadir a pantalla de inicio) y ábrela desde ahí.' : 'Este móvil no permite avisos de la app.'}</div>`;
  pintar(cabecera('Avisos', { volver: '#/inicio', sub: 'Lo nuevo para ti' }) + `<main class="cont">
    ${tarjetaPush}
    <div class="lista">${l.map((n) => `<a class="aviso-fila ${n.leida_en ? '' : 'nueva'}" href="${esc(n.enlace || '#/avisos')}" data-aviso="${n.id}">
      <span class="ico">${ico(ICO_AVISO[n.tipo] || 'campana', 18)}</span><span class="txt"><b>${esc(n.titulo)}</b>${n.texto ? `<span class="det">${esc(n.texto)}</span>` : ''}<small>${fechaCorta(n.creado_en)}</small></span>${n.leida_en ? '' : '<i class="punto"></i>'}</a>`).join('') || vacio('No tienes avisos.')}</div>
  </main>`, 'inicio', S.admin ? '#/aviso' : null);
  const b = document.getElementById('activar-push');
  if (b) b.onclick = async () => { try { await activarPush(); aviso('Avisos activados en este móvil'); router(); } catch (e) { aviso(e.message || traducirError(e), true); } };
  // Al entrar en un aviso, deja de estar sin leer
  $app.querySelectorAll('[data-aviso]').forEach((a) => a.addEventListener('click', () => {
    if (a.classList.contains('nueva')) sb.from('notificaciones').update({ leida_en: new Date().toISOString() }).eq('id', a.dataset.aviso).then(() => actualizarCampana());
  }));
}
async function formAviso() {
  if (!S.admin) return sinPermiso();
  const ps = (await q(sb.from('perfiles').select('id,nombre').eq('activo', true).order('nombre'))).filter((p) => p.id !== S.usuario.id);
  pintar(cabecera('Enviar aviso', { volver: '#/avisos', sub: 'Les llega a la campana y al móvil' }) + `<main class="cont"><form class="form tarjeta" id="frm">
    ${campoHtml({ k: 'titulo', label: 'Título', req: true, ph: 'Ej.: Ya está subido el calendario de diciembre' })}
    ${campoHtml({ k: 'texto', label: 'Mensaje', tipo: 'textarea', ph: 'Opcional' })}
    <div class="campo"><label>Para</label><label class="check"><input type="checkbox" id="todas" checked><span><b>Todo el equipo</b></span></label>
      ${ps.map((p) => `<label class="check"><input type="checkbox" name="para" value="${p.id}" checked><span>${esc(p.nombre)}</span></label>`).join('')}</div>
    <button class="btn pri ancho" type="submit">Enviar aviso</button></form></main>`, false);
  const form = document.getElementById('frm'), todas = document.getElementById('todas');
  todas.onchange = () => form.querySelectorAll('[name=para]').forEach((c) => { c.checked = todas.checked; });
  form.onsubmit = async (ev) => {
    ev.preventDefault();
    const para = [...form.querySelectorAll('[name=para]:checked')].map((c) => c.value);
    if (!para.length) { aviso('Elige al menos una persona', true); return; }
    try {
      await q(sb.from('notificaciones').insert(para.map((id) => ({ perfil_id: id, tipo: 'aviso', titulo: form.titulo.value.trim(), texto: form.texto.value.trim() || null }))));
      aviso('Aviso enviado'); location.hash = '#/avisos';
    } catch (e) { aviso(traducirError(e), true); }
  };
}

/* ---------- documentos ---------- */
const gestionaDocs = () => S.admin || !!(S.permisos.documentos && S.permisos.documentos.puede_escribir && !S.permisos.documentos.solo_propias);
const EST_DOC = { pendiente: ['Pendiente', 'oro'], firmado: ['Firmado', 'ok'], visto: ['Visto', 'mor'] };
const extDe = (f) => (f.name.split('.').pop() || 'pdf').toLowerCase().replace(/[^a-z0-9]/g, '');
async function abrirArchivo(ruta) {
  const v = window.open('', '_blank');
  try { const { data, error } = await sb.storage.from('documentos').createSignedUrl(ruta, 300); if (error) throw error; if (v) v.location = data.signedUrl; else location.href = data.signedUrl; }
  catch (e) { if (v) v.close(); aviso(traducirError(e), true); }
}
// Visor dentro de la app: descarga el archivo (privado) y lo enseña a pantalla completa. El lector de PDF solo se carga la primera vez.
let cargaPdf = null;
const cargarPdf = () => cargaPdf || (cargaPdf = new Promise((ok, mal) => {
  const s = document.createElement('script'); s.src = 'vendor/pdf.min.js';
  s.onload = () => { window.pdfjsLib.GlobalWorkerOptions.workerSrc = 'vendor/pdf.worker.min.js'; ok(window.pdfjsLib); };
  s.onerror = () => { cargaPdf = null; mal(new Error('No se pudo abrir el visor. Revisa la conexión.')); };
  document.head.appendChild(s);
}));
async function verArchivo(ruta, titulo) {
  const capa = document.createElement('div'); capa.className = 'visor';
  capa.innerHTML = `<div class="visor-barra"><b></b><button class="btn sec" data-bajar>${ico('bajar', 18)}</button><button class="btn sec" data-cerrar>Cerrar</button></div><div class="visor-hojas"><div class="visor-msg">Abriendo…</div></div>`;
  capa.querySelector('b').textContent = titulo;
  document.body.appendChild(capa); document.body.classList.add('sin-scroll');
  let url = null;
  const cerrar = () => { capa.remove(); document.body.classList.remove('sin-scroll'); if (url) URL.revokeObjectURL(url); removeEventListener('hashchange', cerrar); };
  addEventListener('hashchange', cerrar);
  capa.querySelector('[data-cerrar]').onclick = cerrar;
  capa.querySelector('[data-bajar]').onclick = () => abrirArchivo(ruta);
  const hojas = capa.querySelector('.visor-hojas');
  const fallo = (t) => { hojas.innerHTML = `<div class="visor-msg">${esc(t)}<br><button class="btn sec" data-bajar2>${ico('bajar', 18)} Descargar documento</button></div>`; hojas.querySelector('[data-bajar2]').onclick = () => abrirArchivo(ruta); };
  try {
    const { data: blob, error } = await sb.storage.from('documentos').download(ruta);
    if (error) throw error;
    const ext = ruta.split('.').pop().toLowerCase();
    if (blob.type === 'application/pdf' || ext === 'pdf') {
      const pdfjs = await cargarPdf();
      const pdf = await pdfjs.getDocument({ data: new Uint8Array(await blob.arrayBuffer()) }).promise;
      hojas.innerHTML = '';
      const ancho = Math.min(hojas.clientWidth - 20, 900) * Math.min(devicePixelRatio || 1, 2);
      for (let n = 1; n <= pdf.numPages && capa.isConnected; n++) {
        const pag = await pdf.getPage(n), vp = pag.getViewport({ scale: ancho / pag.getViewport({ scale: 1 }).width });
        const c = document.createElement('canvas'); c.width = vp.width; c.height = vp.height;
        hojas.appendChild(c);
        await pag.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise;
      }
    } else {
      url = URL.createObjectURL(blob);
      const img = new Image(); img.alt = titulo;
      await new Promise((ok, mal) => { img.onload = ok; img.onerror = mal; img.src = url; });
      hojas.innerHTML = ''; hojas.appendChild(img);
    }
  } catch (e) {
    if (capa.isConnected) fallo(e && e.message && !/^\[object/.test(e.message) && !(e instanceof Event) ? traducirError(e) : 'Este archivo no se puede ver en este móvil.');
  }
}
async function pantallaDocumentos(params) {
  const ges = gestionaDocs(), yo = S.usuario.id;
  const tabs = ges ? [['pendiente', 'Pendientes'], ['firmado', 'Devueltos'], ['todos', 'Todos']] : [['pendiente', 'Pendientes'], ['todos', 'Historial']];
  const f = tabs.some(([k]) => k === params.get('f')) ? params.get('f') : 'pendiente';
  let r = sb.from(S.admin ? 'documentos_con_autor' : 'documentos').select('*').order('creado_en', { ascending: false }).limit(200);
  if (!ges) r = f === 'pendiente' ? r.eq('para_perfil', yo).eq('estado', 'pendiente') : r.or(`para_perfil.eq.${yo},creado_por.eq.${yo}`);
  else if (f !== 'todos') r = f === 'pendiente' ? r.eq('estado', 'pendiente') : r.neq('estado', 'pendiente');
  const [l, dest] = await Promise.all([q(r), intentar(async () => q(sb.rpc('destinatarias')))]);
  const nombre = Object.fromEntries((dest || []).map((d) => [d.id, d.nombre]));
  const quien = (d) => d.para_perfil === yo ? 'De ' + (d.registrado_por || nombre[d.creado_por] || 'administración') : (d.creado_por === yo ? 'Enviado a ' : 'Para ') + (nombre[d.para_perfil] || '¿?');
  const estado = (d) => d.estado === 'pendiente' && !d.pide_firma ? (d.para_perfil === yo ? 'Nuevo' : 'Sin abrir') : EST_DOC[d.estado][0];
  const miFicha = S.admin ? null : await intentar(async () => q(sb.rpc('mi_profesora')));
  const datos = S.admin ? fila({ href: '#/datos', tit: 'Datos del equipo', det: 'DNI, cuenta y tallas', iconoHtml: `<span class="ini">${ico('llave', 18)}</span>`, der: '<span class="chip oro">Solo admin</span>' })
    : miFicha && typeof miFicha === 'string' ? fila({ href: `#/datos/${miFicha}`, tit: 'Mis datos', det: 'DNI, cuenta y talla · privados', iconoHtml: `<span class="ini">${ico('llave', 18)}</span>`, der: ico('sig') }) : '';
  pintar(cabecera('Documentos', { volver: ges ? volverDe('*') : '#/inicio', sub: ges ? 'Enviados y recibidos' : 'Recibidos y enviados' }) + `<main class="cont">
    ${datos ? `<div class="lista">${datos}</div>` : ''}
    <div class="filtros">${tabs.map(([k, t]) => `<button data-ir="#/documentos?f=${k}" class="${f === k ? 'on' : ''}">${t}</button>`).join('')}</div>
    <div class="lista">${l.map((d) => fila({ href: `#/documento/${d.id}`, iconoHtml: `<span class="ini">${ico('doc', 18)}</span>`, tit: d.titulo,
      det: esc([quien(d), fechaCorta(d.creado_en)].join(' · ')),
      der: `<span class="chip ${EST_DOC[d.estado][1]}">${estado(d)}</span>` })).join('') || vacio(f === 'pendiente' ? 'No tienes nada pendiente.' : 'Aún no hay documentos.')}</div>
  </main>`, ges ? 'mas' : 'inicio', '#/documento/nuevo');
}
async function formDocumento() {
  const ges = gestionaDocs();
  const dest = (await q(sb.rpc('destinatarias'))).filter((d) => d.id !== S.usuario.id);
  if (!dest.length) { aviso('Ahora mismo no hay nadie a quien enviarlo', true); location.hash = '#/documentos'; return; }
  pintar(cabecera(ges ? 'Enviar documento' : 'Subir documento', { volver: '#/documentos', sub: 'PDF o foto, máx. 50 MB' }) + `<main class="cont"><form class="form tarjeta" id="frm">
    ${campoHtml({ k: 'titulo', label: 'Título', req: true, ph: ges ? 'Ej.: Acuerdo de colaboración 2026' : 'Ej.: Justificante médico' })}
    ${ges ? `<div class="campo"><label>Para (una, varias o todas)</label><label class="check"><input type="checkbox" id="todas"><span><b>Todas</b></span></label>
      ${dest.map((d) => `<label class="check"><input type="checkbox" name="para" value="${d.id}"><span>${esc(d.nombre)}</span></label>`).join('')}</div>`
    : campoHtml({ k: 'para', label: 'Para (administración)', tipo: 'select', req: true, opciones: dest.map((d) => [d.id, d.nombre]) }, dest[0].id)}
    ${campoHtml({ k: 'nota', label: 'Nota', tipo: 'textarea', ph: ges ? 'Opcional: qué tiene que hacer con él' : 'Opcional: de qué se trata' })}
    <div class="campo"><label for="f_archivo">Archivo *</label><label class="subir-archivo">${ico('subir', 20)}<span id="nom-archivo">Elegir PDF o foto</span><input id="f_archivo" type="file" accept="application/pdf,image/*" required hidden></label></div>
    ${ges ? '<label class="check"><input type="checkbox" name="pide_firma" checked><span>Tiene que devolverlo firmado</span></label>' : ''}
    <button class="btn pri ancho" type="submit">Enviar</button></form></main>`, false);
  const form = document.getElementById('frm'), inp = document.getElementById('f_archivo');
  inp.onchange = () => { document.getElementById('nom-archivo').textContent = inp.files[0] ? inp.files[0].name : 'Elegir PDF o foto'; };
  const todas = document.getElementById('todas'), marcas = [...form.querySelectorAll('[name=para]')];
  if (todas) {
    todas.onchange = () => marcas.forEach((c) => { c.checked = todas.checked; });
    marcas.forEach((c) => { c.onchange = () => { todas.checked = marcas.every((m) => m.checked); }; });
  }
  form.onsubmit = async (ev) => {
    ev.preventDefault();
    const para = ges ? marcas.filter((c) => c.checked).map((c) => c.value) : [form.para.value];
    if (!para.length) { aviso('Elige al menos una persona', true); return; }
    const file = inp.files[0]; if (!file) { aviso('Elige el archivo', true); return; }
    if (file.size > 52428800) { aviso('El archivo pasa de 50 MB', true); return; }
    const btn = form.querySelector('[type=submit]'); btn.disabled = true; btn.textContent = 'Subiendo…';
    // Una ficha por persona (cada una lo lee o lo firma por su cuenta), con su copia del archivo en su carpeta
    const filas = para.map((p) => { const id = crypto.randomUUID(); return { id, titulo: form.titulo.value.trim(), para_perfil: p, nota: form.nota.value.trim() || null, archivo: `${id}/original.${extDe(file)}`, pide_firma: ges ? form.pide_firma.checked : false }; });
    const subidas = [];
    try {
      const { error } = await sb.storage.from('documentos').upload(filas[0].archivo, file, { contentType: file.type });
      if (error) throw error;
      subidas.push(filas[0].archivo);
      for (const f of filas.slice(1)) {
        const { error: e2 } = await sb.storage.from('documentos').copy(filas[0].archivo, f.archivo);
        if (e2) throw e2;
        subidas.push(f.archivo);
      }
      await q(sb.from('documentos').insert(filas));
      aviso(filas.length > 1 ? `Documento enviado a ${filas.length} personas` : 'Documento enviado'); location.hash = '#/documentos?f=todos';
    } catch (e) {
      if (subidas.length) sb.storage.from('documentos').remove(subidas).catch(() => {});
      aviso(traducirError(e), true); btn.disabled = false; btn.textContent = 'Enviar';
    }
  };
}
async function pantallaDocumento(id) {
  const d = await q(sb.from(S.admin ? 'documentos_con_autor' : 'documentos').select('*').eq('id', id).single());
  const ges = gestionaDocs(), mio = d.para_perfil === S.usuario.id;
  const dest = await intentar(async () => q(sb.rpc('destinatarias'))) || [];
  const para = d.para_perfil === S.usuario.id ? 'ti' : (dest.find((x) => x.id === d.para_perfil) || {}).nombre;
  if (!d.registrado_por) d.registrado_por = d.creado_por === S.usuario.id ? 'ti' : (dest.find((x) => x.id === d.creado_por) || {}).nombre;
  pintar(cabecera('Documento', { volver: '#/documentos' }) + `<main class="cont">
    <div class="tarjeta"><div style="display:flex;justify-content:space-between;gap:10px;align-items:start"><span class="chip mor">${d.pide_firma ? 'Para firmar' : 'Para leer'}</span><span class="chip ${EST_DOC[d.estado][1]}">${EST_DOC[d.estado][0]}</span></div>
      <h2 style="margin-top:10px">${esc(d.titulo)}</h2>
      ${d.nota ? `<p style="margin:8px 0 0;white-space:pre-wrap;color:var(--texto2)">${esc(d.nota)}</p>` : ''}
      <div class="nota" style="margin-top:10px">${[d.registrado_por ? 'Enviado por ' + esc(d.registrado_por) : '', para ? 'para ' + esc(para) : '', fechaCorta(d.creado_en)].filter(Boolean).join(' · ')}</div></div>
    <div class="doc-botones"><button class="btn pri" id="ver-original">${ico('ojo')} Ver documento</button><button class="btn sec" id="bajar-original">${ico('bajar')} Descargar</button></div>
    ${d.archivo_firmado ? `<div class="tarjeta doc-firmado"><b>${ico('doc', 18)} Devuelto firmado</b><div class="nota">${fechaCorta(d.devuelto_en)}</div><div class="doc-botones"><button class="btn pri" id="ver-firmado">${ico('ojo')} Ver firmado</button><button class="btn sec" id="bajar-firmado">${ico('bajar')} Descargar</button></div></div>` : ''}
    ${mio && d.pide_firma ? `<div class="tarjeta"><h3>${d.archivo_firmado ? '¿Te has equivocado?' : 'Devolverlo firmado'}</h3>
      <p class="nota" style="margin:6px 0 12px">1. Descárgalo. 2. Fírmalo en el móvil (en el iPhone: Archivos › Marcación; en Android: con tu app de PDF) o imprímelo, fírmalo y hazle una foto. 3. Súbelo aquí.</p>
      <label class="subir-archivo">${ico('subir', 20)}<span>${d.archivo_firmado ? 'Subir otra vez' : 'Subir firmado'}</span><input id="subir-firmado" type="file" accept="application/pdf,image/*" hidden></label></div>` : ''}
    ${mio && !d.pide_firma && d.estado === 'pendiente' ? '<button class="btn pri ancho" id="visto">Ya lo he leído</button>' : ''}
    ${S.admin ? '<button class="btn peligro ancho" id="borrar">Borrar definitivamente</button>' : ''}
  </main>`, ges ? 'mas' : 'inicio');
  document.getElementById('ver-original').onclick = () => verArchivo(d.archivo, d.titulo);
  document.getElementById('bajar-original').onclick = () => abrirArchivo(d.archivo);
  const vf = document.getElementById('ver-firmado'); if (vf) vf.onclick = () => verArchivo(d.archivo_firmado, d.titulo + ' (firmado)');
  const bf = document.getElementById('bajar-firmado'); if (bf) bf.onclick = () => abrirArchivo(d.archivo_firmado);
  const sf = document.getElementById('subir-firmado');
  if (sf) sf.onchange = async () => {
    const file = sf.files[0]; if (!file) return;
    if (file.size > 52428800) { aviso('El archivo pasa de 50 MB', true); return; }
    aviso('Subiendo…');
    try {
      const ruta = `${d.id}/firmado.${extDe(file)}`;
      const { error } = await sb.storage.from('documentos').upload(ruta, file, { contentType: file.type, upsert: true });
      if (error) throw error;
      await q(sb.from('documentos').update({ archivo_firmado: ruta, estado: 'firmado' }).eq('id', d.id));
      aviso('¡Enviado firmado!'); router();
    } catch (e) { aviso(traducirError(e), true); }
  };
  const vi = document.getElementById('visto');
  if (vi) vi.onclick = async () => { try { await q(sb.from('documentos').update({ estado: 'visto' }).eq('id', d.id)); aviso('Hecho'); router(); } catch (e) { aviso(traducirError(e), true); } };
  const b = document.getElementById('borrar');
  if (b) b.onclick = async () => {
    if (!confirm('¿Borrar este documento y sus archivos? No se puede deshacer.')) return;
    try { await sb.storage.from('documentos').remove([d.archivo, d.archivo_firmado].filter(Boolean)); await q(sb.from('documentos').delete().eq('id', d.id)); aviso('Borrado'); location.hash = '#/documentos'; }
    catch (e) { aviso(traducirError(e), true); }
  };
}

/* ---------- datos personales (solo admin y la propia profesora) ---------- */
const TALLAS = ['XS', 'S', 'M', 'L', 'XL', 'XXL'];
const CAMPOS_DATOS = [
  { k: 'dni', label: 'DNI / NIE', ph: '12345678A' },
  { k: 'fecha_nacimiento', label: 'Fecha de nacimiento', tipo: 'fecha' },
  { k: 'direccion', label: 'Dirección', ph: 'Calle, número, CP y ciudad' },
  { k: 'seguridad_social', label: 'Nº de la Seguridad Social' },
  { k: 'iban', label: 'Cuenta bancaria (IBAN)', ph: 'ES00 0000 0000 0000 0000 0000' },
  { k: 'talla_camiseta', label: 'Talla de camiseta', tipo: 'select', opciones: TALLAS.map((t) => [t, t]), vacio: 'Sin indicar' },
  { k: 'talla_pantalon', label: 'Talla de pantalón', ph: 'Ej.: 38 o M' },
  { k: 'emergencia_nombre', label: 'Contacto de emergencia', ph: 'Nombre y parentesco' },
  { k: 'emergencia_telefono', label: 'Teléfono de emergencia', tipo: 'tel' },
  { k: 'notas', label: 'Otros datos', tipo: 'textarea', ph: 'Lo que quieras tener a mano' }
];
const ibanBonito = (v) => String(v || '').replace(/\s+/g, '').toUpperCase().replace(/(.{4})/g, '$1 ').trim();
const CAMPOS_CUENTAN = CAMPOS_DATOS.filter((c) => c.k !== 'notas');
const datosRellenos = (d) => d ? CAMPOS_CUENTAN.filter((c) => d[c.k]).length : 0;
async function pantallaDatosEquipo() {
  if (!S.admin) return sinPermiso();
  const [profes, datos, equipo, datosEq] = await Promise.all([
    q(sb.from('profesoras').select('id,nombre,activa').order('activa', { ascending: false }).order('nombre')),
    q(sb.from('profesoras_datos').select('*')),
    intentar(() => q(sb.rpc('equipo_sin_ficha'))),
    intentar(() => q(sb.from('perfiles_datos').select('*')))
  ]);
  const por = Object.fromEntries(datos.map((d) => [d.profesora_id, d]));
  const porEq = Object.fromEntries(datosEq.map((d) => [d.perfil_id, d]));
  const chipDatos = (n) => n === CAMPOS_CUENTAN.length ? '<span class="chip ok">Completo</span>' : n ? '<span class="chip oro">A medias</span>' : '<span class="chip gris">Vacío</span>';
  const resto = equipo.filter((e) => e.id !== S.usuario.id).map((e) => { const d = porEq[e.id], n = datosRellenos(d);
    return fila({ href: `#/datos/e/${e.id}`, tit: e.nombre, det: n ? `${n} de ${CAMPOS_CUENTAN.length} datos${d.talla_camiseta ? ' · Talla ' + d.talla_camiseta : ''}` : 'Sin datos todavía', der: chipDatos(n) }); }).join('');
  const tallas = {}; profes.filter((p) => p.activa).forEach((p) => { const t = (por[p.id] || {}).talla_camiseta || 'Sin talla'; tallas[t] = (tallas[t] || 0) + 1; });
  const orden = [...TALLAS, 'Sin talla'].filter((t) => tallas[t]);
  pintar(cabecera('Datos del equipo', { volver: '#/documentos', sub: 'Solo los ves tú y cada persona los suyos' }) + `<main class="cont">
    <div class="tarjeta"><h3>${ico('profe', 18)} Camisetas</h3><p class="nota" style="margin:4px 0 10px">Para hacer el pedido (profesoras en activo)</p>
      <div class="tallas">${orden.map((t) => `<span class="chip ${t === 'Sin talla' ? 'gris' : 'mor'}">${t} × ${tallas[t]}</span>`).join('') || '<span class="nota">Aún no hay profesoras.</span>'}</div></div>
    <div class="lista">${profes.map((p) => { const n = datosRellenos(por[p.id]); return fila({ href: `#/datos/${p.id}`, tit: p.nombre, det: n ? `${n} de ${CAMPOS_CUENTAN.length} datos${por[p.id].talla_camiseta ? ' · Talla ' + por[p.id].talla_camiseta : ''}` : 'Sin datos todavía',
      der: !p.activa ? '<span class="chip gris">Inactiva</span>' : n === CAMPOS_CUENTAN.length ? '<span class="chip ok">Completo</span>' : n ? '<span class="chip oro">A medias</span>' : '<span class="chip gris">Vacío</span>' }); }).join('') || vacio('Aún no hay profesoras.')}</div>
    ${resto ? `<div class="seccion">Resto del equipo</div><div class="lista">${resto}</div>` : ''}
  </main>`, 'mas');
}
// De quién son los datos: una profesora (por su ficha) o una persona del equipo sin ficha (por su usuario)
async function fuenteDatos(id, perfilId) {
  if (perfilId) return { tabla: 'perfiles_datos', col: 'perfil_id', val: perfilId, ruta: `#/datos/e/${perfilId}`, mio: perfilId === S.usuario.id,
    nombre: async () => perfilId === S.usuario.id ? S.perfil.nombre : S.nombres[perfilId] || '' };
  const mia = S.admin ? null : await intentar(async () => q(sb.rpc('mi_profesora')));
  return { tabla: 'profesoras_datos', col: 'profesora_id', val: id, ruta: `#/datos/${id}`, mio: mia === id,
    nombre: async () => S.admin ? ((await q(sb.from('profesoras').select('nombre').eq('id', id).maybeSingle())) || {}).nombre || '' : S.perfil.nombre };
}
// "Mi ficha" (desde Más): la de profesora si la tiene; si no, la del equipo
async function pantallaMisDatos() {
  const mia = S.admin ? null : await intentar(async () => q(sb.rpc('mi_profesora')));
  location.replace(mia && typeof mia === 'string' ? `#/datos/${mia}` : `#/datos/e/${S.usuario.id}`);
}
async function pantallaDatos(id, perfilId) {
  const f = await fuenteDatos(id, perfilId);
  if (!S.admin && !f.mio) return sinPermiso();
  const [d, nombre] = await Promise.all([q(sb.from(f.tabla).select('*').eq(f.col, f.val).maybeSingle()), f.nombre()]);
  const ajeno = S.admin && !f.mio;
  const filas = CAMPOS_DATOS.filter((c) => d && d[c.k]).map((c) => {
    const v = c.k === 'iban' ? ibanBonito(d[c.k]) : c.tipo === 'fecha' ? fechaCorta(d[c.k]) + (edad(d[c.k]) != null ? ` (${edad(d[c.k])} años)` : '') : d[c.k];
    const copia = ['dni', 'iban', 'seguridad_social', 'emergencia_telefono'].includes(c.k);
    return `<div class="dato-p"><span class="txt"><small>${esc(c.label)}</small><b>${esc(v)}</b></span>${copia ? `<button class="copiar-dato" data-copiar="${esc(c.k === 'iban' ? String(d[c.k]).replace(/\s+/g, '').toUpperCase() : d[c.k])}" aria-label="Copiar ${esc(c.label)}">${ico('copiar', 18)}</button>` : ''}</div>`;
  }).join('');
  pintar(cabecera(ajeno ? nombre : 'Mi ficha', { volver: ajeno ? '#/datos' : '#/mas', sub: ajeno ? 'Datos personales · privados' : esc(nombre) + ' · datos privados' }) + `<main class="cont">
    <div class="tarjeta">${filas ? `<div class="datos-p">${filas}</div>` : vacio(ajeno ? 'Aún no hay datos de ' + esc(nombre.split(' ')[0]) + '. Rellénalos tú o pídele que lo haga desde su app (Más › su nombre).' : 'Aún no has rellenado tus datos: DNI, cuenta bancaria, tallas y a quién avisar si pasa algo.')}</div>
    <div class="nota" style="display:flex;gap:8px;align-items:center">${ico('ojo', 16)} ${ajeno ? 'Solo los ves tú y ' + esc(nombre.split(' ')[0]) : S.admin ? 'Solo los ves tú' : 'Solo los ves tú y la administración'}.</div>
    <button class="btn pri ancho" data-ir="${f.ruta}/editar">${ico('lapiz')} ${filas ? 'Editar datos' : 'Rellenar datos'}</button>
    ${d ? autorDe(d) : ''}
  </main>`, 'mas');
  document.querySelectorAll('[data-copiar]').forEach((b) => { b.onclick = async () => { try { await navigator.clipboard.writeText(b.dataset.copiar); aviso('Copiado'); } catch (e) { aviso('No se pudo copiar', true); } }; });
}
async function formDatos(id, perfilId) {
  const f = await fuenteDatos(id, perfilId);
  if (!S.admin && !f.mio) return sinPermiso();
  const d = await q(sb.from(f.tabla).select('*').eq(f.col, f.val).maybeSingle());
  pintar(cabecera(d ? 'Editar datos' : 'Rellenar datos', { volver: f.ruta, sub: S.admin && !f.mio ? 'Privados: solo tú y esa persona' : 'Solo los ves tú y la administración' }) + `<main class="cont"><form class="form tarjeta" id="frm">
    ${CAMPOS_DATOS.map((c) => campoHtml(c, d && d[c.k])).join('')}
    <button class="btn pri ancho" type="submit">Guardar</button></form></main>`, false);
  const form = document.getElementById('frm');
  form.onsubmit = async (ev) => {
    ev.preventDefault();
    const btn = form.querySelector('[type=submit]'); btn.disabled = true;
    try {
      const datos = leerForm(form, CAMPOS_DATOS);
      if (datos.iban) datos.iban = ibanBonito(datos.iban);
      if (datos.dni) datos.dni = datos.dni.replace(/[\s-]+/g, '').toUpperCase();
      await q(sb.from(f.tabla).upsert({ [f.col]: f.val, ...datos }));
      aviso('Guardado'); location.hash = f.ruta;
    } catch (e) { aviso(traducirError(e), true); btn.disabled = false; }
  };
}

/* ---------- normas ---------- */
async function pantallaNormas(params) {
  if (!puedeVer('normas')) return sinPermiso();
  const l = await q(sb.from('normas').select('*').order('activa', { ascending: false }).order('orden').order('creado_en'));
  const ed = puedeEditar('normas'), ordenar = ed && params.get('ordenar') === '1';
  if (ordenar) {
    const act = l.filter((n) => n.activa);
    pintar(cabecera('Ordenar normas', { volver: '#/normas', sub: 'Sube o baja cada norma' }) + `<main class="cont">
      <div class="lista" id="orden">${act.map((n, i) => `<div class="fila orden-fila"><span class="ini">${i + 1}</span><span class="txt"><b>${esc(n.titulo)}</b></span>
        <span class="flechas"><button data-sube="${i}" ${i === 0 ? 'disabled' : ''} aria-label="Subir">${ico('arriba', 22)}</button><button data-baja="${i}" ${i === act.length - 1 ? 'disabled' : ''} aria-label="Bajar">${ico('abajo', 22)}</button></span></div>`).join('')}</div>
      <button class="btn pri ancho" data-ir="#/normas">Listo</button></main>`, 'mas');
    const mover = async (i, j) => {
      const a = act[i], b = act[j];
      // Se intercambian sus posiciones; si coinciden, se separan
      const oa = a.orden, ob = b.orden === a.orden ? a.orden + (j > i ? 1 : -1) : b.orden;
      try {
        await q(sb.from('normas').update({ orden: ob }).eq('id', a.id));
        await q(sb.from('normas').update({ orden: oa }).eq('id', b.id));
        router();
      } catch (e) { aviso(traducirError(e), true); }
    };
    $app.querySelectorAll('[data-sube]').forEach((x) => x.onclick = () => { x.disabled = true; mover(+x.dataset.sube, +x.dataset.sube - 1); });
    $app.querySelectorAll('[data-baja]').forEach((x) => x.onclick = () => { x.disabled = true; mover(+x.dataset.baja, +x.dataset.baja + 1); });
    return;
  }
  pintar(cabecera('Normas', { volver: '#/inicio', sub: 'Reglas de la escuela' }) + `<main class="cont">
    ${ed && l.filter((n) => n.activa).length > 1 ? `<button class="btn sec ancho" data-ir="#/normas?ordenar=1">${ico('arriba', 18)}${ico('abajo', 18)} Cambiar el orden</button>` : ''}
    ${l.map((n) => `<div class="tarjeta" ${n.activa ? '' : 'style="opacity:.55"'}>
    <div style="display:flex;justify-content:space-between;gap:10px;align-items:start"><h2>${esc(n.titulo)}</h2>${ed ? `<a href="#/norma/${n.id}" aria-label="Editar" style="color:var(--morado3)">${ico('lapiz')}</a>` : ''}</div>
    <p style="margin:8px 0 0;white-space:pre-wrap;color:var(--texto2)">${esc(n.contenido)}</p></div>`).join('') || vacio('Aún no hay normas.')}</main>`, 'mas', ed ? '#/norma/nueva' : null);
}
const formNorma = (id) => pantallaForm({
  titulo: id ? 'Editar norma' : 'Nueva norma', tabla: 'normas', modulo: 'normas', id, volver: '#/normas',
  campos: [{ k: 'titulo', label: 'Título', req: true }, { k: 'contenido', label: 'Texto', tipo: 'textarea', req: true }, { k: 'activa', label: 'Norma en vigor', tipo: 'bool', def: true }]
});

/* ---------- agenda (temas importantes) ---------- */
// Lista por prioridad (flechas), con tipo, etiquetas libres, descripción y fecha opcional. Lo resuelto pasa a "Hechos".
const TIPOS_AGENDA = [['sustitucion', 'Sustitución de profesora'], ['horario', 'Cambio de horario o turnos'], ['conflicto', 'Conflicto'], ['otro', 'Otro']];
const ETIQUETAS_BASE = ['Pilates', 'Local', 'Nuevas clases', 'Nuevas profesoras'];
const etiquetaHtml = (t, cls = '') => `<span class="etq ${cls}">${ico('etiqueta', 12)}${esc(t)}</span>`;
const fechaAgenda = (iso) => aFecha(iso).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' });
// Todas las etiquetas: las de siempre y las que se han ido creando (sin repetir, sin mirar mayúsculas)
function etiquetasDe(temas) {
  const vistas = new Map();
  [...ETIQUETAS_BASE, ...temas.flatMap((t) => t.etiquetas || [])].forEach((e) => { const k = e.trim().toLowerCase(); if (k && !vistas.has(k)) vistas.set(k, e.trim()); });
  return [...vistas.values()];
}
let AGENDA_ABIERTO = null;
// Puntos a tratar: [{ t: texto, ok: hecho }]
const puntosDe = (t) => Array.isArray(t && t.puntos) ? t.puntos.filter((x) => x && x.t) : [];
const cuentaPuntos = (l) => `${l.filter((x) => x.ok).length} de ${l.length}`;
const CHK = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12l5 5 9-10"/></svg>';
// Lista de puntos con casillas. borrar = muestra la × de cada punto (en Editar)
function puntosHtml(l, { ed, borrar = false } = {}) {
  return l.map((x, i) => `<div class="punto${x.ok ? ' ok' : ''}">${ed ? `<button type="button" class="cb" data-punto="${i}" aria-pressed="${!!x.ok}" aria-label="${x.ok ? 'Marcar como pendiente' : 'Marcar como hablado'}">${x.ok ? CHK : ''}</button>` : `<span class="cb">${x.ok ? CHK : ''}</span>`}<span class="pt-t">${esc(x.t)}</span>${borrar ? `<button type="button" class="pt-x" data-quitar="${i}" aria-label="Quitar este punto">${ico('papelera', 16)}</button>` : ''}</div>`).join('')
    + (ed ? `<div class="pt-nuevo"><input maxlength="300" placeholder="Añadir otro punto…" data-pt-nuevo aria-label="Añadir otro punto"><button type="button" data-pt-anadir aria-label="Añadir punto">${ico('mas', 20)}</button></div>` : '');
}
const cabPuntos = (l) => l.length ? `<div class="pt-cab"><span>Puntos a tratar</span><span>${l.filter((x) => x.ok).length} de ${l.length} hechos</span></div><div class="pt-barra"><i style="width:${Math.round(100 * l.filter((x) => x.ok).length / l.length)}%"></i></div>` : '<div class="pt-cab"><span>Puntos a tratar</span><span></span></div>';
async function pantallaAgenda(params) {
  if (!puedeVer('agenda')) return sinPermiso();
  const ed = puedeEditar('agenda'), hechos = params.get('t') === 'hechos', filtro = params.get('e') || '';
  const todos = await q(sb.from('agenda_temas').select('*').order('orden').order('creado_en'));
  const pend = todos.filter((t) => !t.hecho), hech = todos.filter((t) => t.hecho).sort((a, b) => String(b.hecho_en).localeCompare(String(a.hecho_en)));
  const conFiltro = (l) => filtro ? l.filter((t) => (t.etiquetas || []).some((e) => e.toLowerCase() === filtro.toLowerCase())) : l;
  const lista = conFiltro(hechos ? hech : pend);
  const usadas = etiquetasDe(todos).filter((e) => todos.some((t) => (t.etiquetas || []).some((x) => x.toLowerCase() === e.toLowerCase())));
  const url = (o) => { const u = new URLSearchParams(); const t = 'hechos' in o ? o.hechos : hechos, e = 'e' in o ? o.e : filtro; if (t) u.set('t', 'hechos'); if (e) u.set('e', e); const s = u.toString(); return '#/agenda' + (s ? '?' + s : ''); };
  const chipsTema = (t) => `<span class="tema-chips"><span class="chip ag-${t.tipo}">${esc((TIPOS_AGENDA.find((x) => x[0] === t.tipo) || TIPOS_AGENDA[3])[1])}</span>${t.fecha && !t.hecho ? `<span class="chip ag-fecha">${t.fecha < hoyISO() ? 'Vencido · ' : ''}${fechaAgenda(t.fecha)}</span>` : ''}${(t.etiquetas || []).map((e) => etiquetaHtml(e)).join('')}${puntosDe(t).length ? `<span class="chip ag-pts" data-pts-chip>${cuentaPuntos(puntosDe(t))}</span>` : ''}</span>`;
  const quien = (t) => [t.creado_nombre ? `Apuntado por ${esc(t.creado_nombre.split(' ')[0])}` : 'Apuntado', fechaAgenda(t.creado_en.slice(0, 10))].join(' · ');
  const filaPend = (t, i) => `<div class="tema${i === 0 && !filtro ? ' primero' : ''}${AGENDA_ABIERTO === t.id ? ' abierto' : ''}" data-id="${t.id}">
    <div class="tema-cab"><button class="tema-toque" data-abrir="${t.id}" aria-expanded="${AGENDA_ABIERTO === t.id}"><span class="num">${i + 1}</span><span class="txt"><b>${esc(t.titulo)}</b>${chipsTema(t)}</span></button>
      ${ed ? `<span class="fl"><button data-sube="${i}" ${i === 0 ? 'disabled' : ''} aria-label="Subir">${ico('arriba', 20)}</button><button data-baja="${i}" ${i === lista.length - 1 ? 'disabled' : ''} aria-label="Bajar">${ico('abajo', 20)}</button></span>` : ''}</div>
    <div class="tema-cuerpo">${t.descripcion ? `<p class="desc">${conFormato(t.descripcion)}</p>` : puntosDe(t).length ? '' : '<p class="desc vacia">Sin descripción.</p>'}
      ${puntosDe(t).length || ed ? `<div class="puntos" data-puntos="${t.id}">${cabPuntos(puntosDe(t))}<div class="pt-lista">${puntosHtml(puntosDe(t), { ed })}</div></div>` : ''}<div class="meta">${quien(t)}</div>
      ${ed ? `<div class="acc"><a class="btn sec" href="#/agenda/${t.id}">${ico('lapiz', 18)} Editar</a><button class="btn verde" data-hecho="${t.id}">${ico('check', 18)} Hecho</button></div>` : ''}</div></div>`;
  const filaHecho = (t) => `<div class="tema hecho"><div class="tema-cab"><span class="tema-toque"><span class="num">${ico('check', 16)}</span><span class="txt"><b>${esc(t.titulo)}</b>${chipsTema(t)}</span></span></div>
    ${t.descripcion ? `<p class="desc">${conFormato(t.descripcion)}</p>` : ''}${puntosDe(t).length ? `<div class="puntos"><div class="pt-lista">${puntosHtml(puntosDe(t), { ed: false })}</div></div>` : ''}<div class="meta">Hecho${t.hecho_nombre ? ` por ${esc(t.hecho_nombre.split(' ')[0])}` : ''}${t.hecho_en ? ` · ${fechaAgenda(t.hecho_en.slice(0, 10))}` : ''}</div>
    ${ed ? `<div class="acc"><button class="btn sec" data-volver-pend="${t.id}">Volver a pendientes</button><a class="btn sec" href="#/agenda/${t.id}">${ico('lapiz', 18)} Editar</a></div>` : ''}</div>`;
  pintar(cabecera('Agenda', { volver: '#/inicio', sub: 'Temas importantes' }) + `<main class="cont">
    <div class="pestanas-ag"><a class="${hechos ? '' : 'on'}" href="${url({ hechos: false })}">Pendientes <small>${pend.length}</small></a><a class="${hechos ? 'on' : ''}" href="${url({ hechos: true })}">Hechos <small>${hech.length}</small></a></div>
    ${usadas.length ? `<div class="filtro-ag">${[['', 'Todas'], ...usadas.map((e) => [e, e])].map(([v, n]) => `<a href="${url({ e: v })}">${etiquetaHtml(n, v.toLowerCase() === filtro.toLowerCase() ? 'on' : '')}</a>`).join('')}</div>` : ''}
    ${!hechos && lista.length ? `<p class="ayuda-ag">Toca un tema para verlo.${ed ? ' Las flechas lo suben o bajan.' : ''}</p>` : ''}
    <div class="lista">${lista.map((t, i) => hechos ? filaHecho(t) : filaPend(t, i)).join('') || vacio(hechos ? 'Aún no hay temas hechos.' : filtro ? `No hay temas pendientes con la etiqueta «${esc(filtro)}».` : `No hay temas pendientes.${ed ? ' Pulsa + para apuntar el primero.' : ''}`)}</div>
  </main>`, 'inicio', ed ? '#/agenda/nuevo' : null);
  $app.querySelectorAll('[data-abrir]').forEach((b) => b.onclick = () => {
    const card = b.closest('.tema'), abrir = !card.classList.contains('abierto');
    $app.querySelectorAll('.tema.abierto').forEach((c) => { c.classList.remove('abierto'); c.querySelector('[data-abrir]').setAttribute('aria-expanded', 'false'); });
    card.classList.toggle('abierto', abrir); b.setAttribute('aria-expanded', String(abrir)); AGENDA_ABIERTO = abrir ? b.dataset.abrir : null;
  });
  const mover = async (i, j) => {
    const a = lista[i], b = lista[j];
    // Se intercambian sus puestos; si coinciden, se separan
    const oa = a.orden, ob = b.orden === a.orden ? a.orden + (j > i ? 1 : -1) : b.orden;
    try {
      await q(sb.from('agenda_temas').update({ orden: ob }).eq('id', a.id));
      await q(sb.from('agenda_temas').update({ orden: oa }).eq('id', b.id));
      router();
    } catch (e) { aviso(traducirError(e), true); router(); }
  };
  $app.querySelectorAll('[data-sube]').forEach((x) => x.onclick = () => { x.disabled = true; mover(+x.dataset.sube, +x.dataset.sube - 1); });
  $app.querySelectorAll('[data-baja]').forEach((x) => x.onclick = () => { x.disabled = true; mover(+x.dataset.baja, +x.dataset.baja + 1); });
  const marcar = (id, hecho, msg) => async (ev) => {
    ev.currentTarget.disabled = true;
    try { await q(sb.from('agenda_temas').update({ hecho }).eq('id', id)); AGENDA_ABIERTO = null; aviso(msg); router(); } catch (e) { aviso(traducirError(e), true); ev.currentTarget.disabled = false; }
  };
  $app.querySelectorAll('[data-hecho]').forEach((b) => b.onclick = marcar(b.dataset.hecho, true, 'Hecho. Lo tienes en la pestaña Hechos'));
  // Puntos a tratar: se marcan y se añaden ahí mismo (sin recargar, para no perder el sitio)
  $app.querySelectorAll('[data-puntos]').forEach((caja) => {
    const tema = todos.find((x) => x.id === caja.dataset.puntos); if (!tema) return;
    const card = caja.closest('.tema');
    const pintarPts = () => {
      const l = puntosDe(tema);
      caja.innerHTML = `${cabPuntos(l)}<div class="pt-lista">${puntosHtml(l, { ed })}</div>`;
      let chip = card.querySelector('[data-pts-chip]');
      if (l.length && !chip) { card.querySelector('.tema-chips').insertAdjacentHTML('beforeend', '<span class="chip ag-pts" data-pts-chip></span>'); chip = card.querySelector('[data-pts-chip]'); }
      if (chip) { if (l.length) chip.textContent = cuentaPuntos(l); else chip.remove(); }
      atar();
    };
    const guardar = async (nuevos, antes) => {
      tema.puntos = nuevos; pintarPts();
      try { await q(sb.from('agenda_temas').update({ puntos: nuevos }).eq('id', tema.id)); }
      catch (e) { tema.puntos = antes; pintarPts(); aviso(traducirError(e), true); }
    };
    const atar = () => {
      caja.querySelectorAll('[data-punto]').forEach((b) => b.onclick = () => {
        const antes = puntosDe(tema), i = +b.dataset.punto;
        guardar(antes.map((x, j) => j === i ? { ...x, ok: !x.ok } : x), antes);
      });
      const inp = caja.querySelector('[data-pt-nuevo]'), mas = caja.querySelector('[data-pt-anadir]');
      if (!inp) return;
      const anadir = () => {
        const txt = inp.value.trim(); if (!txt) { inp.focus(); return; }
        const antes = puntosDe(tema);
        guardar([...antes, { t: txt.slice(0, 300), ok: false }], antes).then(() => { const n = caja.querySelector('[data-pt-nuevo]'); if (n) n.focus(); });
      };
      mas.onclick = anadir;
      inp.onkeydown = (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); anadir(); } };
    };
    atar();
  });
  $app.querySelectorAll('[data-volver-pend]').forEach((b) => b.onclick = marcar(b.dataset.volverPend, false, 'Vuelve a estar pendiente'));
}
async function formTemaAgenda(id) {
  if (!puedeEditar('agenda')) return sinPermiso();
  const [t, todos] = await Promise.all([
    id ? q(sb.from('agenda_temas').select('*').eq('id', id).single()) : null,
    intentar(() => q(sb.from('agenda_temas').select('etiquetas')))
  ]);
  const v = t || { titulo: '', tipo: 'otro', etiquetas: [], descripcion: '', fecha: null };
  let marcadas = [...(v.etiquetas || [])], todas = etiquetasDe([...(todos || []), { etiquetas: marcadas }]), tipo = v.tipo, puntos = puntosDe(v).map((x) => ({ ...x }));
  const volver = '#/agenda';
  pintar(cabecera(id ? 'Editar tema' : 'Nuevo tema', { volver }) + `<main class="cont"><form class="form tarjeta" id="frm">
    <div class="campo"><label for="ag_tit">Título</label><input id="ag_tit" maxlength="200" required value="${esc(v.titulo)}" placeholder="Ej.: Solucionar conflicto profesora de Pilates"></div>
    <div class="desp" id="dsp_tipo"><button type="button" class="d-cab" aria-expanded="false"><span class="lab">Tipo</span><span class="val" id="ag_tipo_val"></span>${ico('abajo', 20)}</button>
      <div class="d-cuerpo" hidden><div class="tipos-pq">${TIPOS_AGENDA.map(([k, n]) => `<button type="button" data-tipo="${k}" class="tipo-pq ${k === tipo ? 'on' : ''}" aria-pressed="${k === tipo}">${n}</button>`).join('')}</div></div></div>
    <div class="desp" id="dsp_etq"><button type="button" class="d-cab" aria-expanded="false"><span class="lab">Etiquetas</span><span class="val" id="ag_etq_val"></span>${ico('abajo', 20)}</button>
      <div class="d-cuerpo" hidden><div class="etqs-ag" id="ag_etqs"></div>
      <div class="etq-nueva" id="ag_nueva" hidden><input id="ag_nueva_txt" maxlength="40" placeholder="Nombre de la etiqueta"><button type="button" class="btn sec" id="ag_nueva_ok">Añadir</button></div>
      <span class="ayuda">Marca las que quieras. Con "Nueva etiqueta" creas otra y ya queda para la próxima vez.</span></div></div>
    <div class="campo"><label for="ag_desc">Descripción</label><textarea id="ag_desc" maxlength="4000" placeholder="Qué hay que hacer, con quién, detalles…">${esc(v.descripcion || '')}</textarea></div>
    <div class="campo"><label>Puntos a tratar</label><div class="puntos form" id="ag_puntos"></div><span class="ayuda">Toca la casilla cuando ya lo hayáis hablado: se pone gris y tachado.</span></div>
    <div class="campo"><label for="ag_fecha">Para cuándo (si corre prisa)</label><input id="ag_fecha" type="date" value="${esc(v.fecha || '')}"><span class="ayuda">Opcional. Se ve en la lista junto al tipo.</span></div>
    <button class="btn pri ancho" type="submit">Guardar</button>
    ${id ? `<button class="btn peligro ancho" type="button" id="ag_borrar">${ico('papelera', 18)} Borrar este tema</button>` : '<span class="ayuda" style="text-align:center">Los temas nuevos entran al final. Luego lo subes con las flechas.</span>'}
  </form></main>`, false);
  const caja = document.getElementById('ag_etqs');
  const pintarEtqs = () => {
    document.getElementById('ag_etq_val').innerHTML = marcadas.length ? marcadas.map((e) => etiquetaHtml(e, 'on')).join('') : '<span class="d-nada">Ninguna</span>';
    caja.innerHTML = todas.map((e) => { const on = marcadas.some((m) => m.toLowerCase() === e.toLowerCase()); return `<button type="button" class="etq ${on ? 'on' : ''}" data-etq="${esc(e)}" aria-pressed="${on}">${ico('etiqueta', 12)}${esc(e)}</button>`; }).join('')
      + `<button type="button" class="etq nueva" id="ag_mas">${ico('mas', 12)}Nueva etiqueta</button>`;
    caja.querySelectorAll('[data-etq]').forEach((b) => b.onclick = () => {
      const e = b.dataset.etq, k = e.toLowerCase();
      marcadas = marcadas.some((m) => m.toLowerCase() === k) ? marcadas.filter((m) => m.toLowerCase() !== k) : [...marcadas, e];
      pintarEtqs();
    });
    document.getElementById('ag_mas').onclick = () => { const n = document.getElementById('ag_nueva'); n.hidden = false; document.getElementById('ag_nueva_txt').focus(); };
  };
  pintarEtqs();
  const anadir = () => {
    const inp = document.getElementById('ag_nueva_txt'), e = inp.value.trim().replace(/\s+/g, ' ');
    if (!e) { aviso('Escribe el nombre de la etiqueta', true); return; }
    const ya = todas.find((x) => x.toLowerCase() === e.toLowerCase());
    if (!ya) todas.push(e);
    if (!marcadas.some((m) => m.toLowerCase() === e.toLowerCase())) marcadas.push(ya || e);
    inp.value = ''; document.getElementById('ag_nueva').hidden = true; pintarEtqs();
  };
  document.getElementById('ag_nueva_ok').onclick = anadir;
  document.getElementById('ag_nueva_txt').onkeydown = (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); anadir(); } };
  const valTipo = () => { document.getElementById('ag_tipo_val').innerHTML = `<span class="tipo-pq on">${esc((TIPOS_AGENDA.find((x) => x[0] === tipo) || TIPOS_AGENDA[3])[1])}</span>`; };
  valTipo();
  document.querySelectorAll('[data-tipo]').forEach((b) => b.onclick = () => {
    tipo = b.dataset.tipo; valTipo();
    document.querySelectorAll('[data-tipo]').forEach((x) => { x.classList.toggle('on', x === b); x.setAttribute('aria-pressed', String(x === b)); });
  });
  // Desplegables (Tipo y Etiquetas): se abren y cierran al tocar la fila
  document.querySelectorAll('.desp .d-cab').forEach((c) => c.onclick = () => {
    const cuerpo = c.nextElementSibling, abrir = cuerpo.hidden;
    cuerpo.hidden = !abrir; c.setAttribute('aria-expanded', String(abrir)); c.parentElement.classList.toggle('abierto', abrir);
  });
  // Puntos a tratar en el formulario (se guardan con "Guardar")
  const cajaPts = document.getElementById('ag_puntos');
  const pintarPts = () => {
    cajaPts.innerHTML = puntosHtml(puntos, { ed: true, borrar: true });
    cajaPts.querySelectorAll('[data-punto]').forEach((b) => b.onclick = () => { const i = +b.dataset.punto; puntos[i].ok = !puntos[i].ok; pintarPts(); });
    cajaPts.querySelectorAll('[data-quitar]').forEach((b) => b.onclick = () => { puntos.splice(+b.dataset.quitar, 1); pintarPts(); });
    const inp = cajaPts.querySelector('[data-pt-nuevo]');
    const anadir = () => { const txt = inp.value.trim(); if (!txt) { inp.focus(); return; } puntos.push({ t: txt.slice(0, 300), ok: false }); pintarPts(); cajaPts.querySelector('[data-pt-nuevo]').focus(); };
    cajaPts.querySelector('[data-pt-anadir]').onclick = anadir;
    inp.onkeydown = (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); anadir(); } };
  };
  pintarPts();
  const form = document.getElementById('frm');
  form.onsubmit = async (ev) => {
    ev.preventDefault();
    const btn = form.querySelector('[type=submit]'); btn.disabled = true; btn.textContent = 'Guardando…';
    const pendiente = cajaPts.querySelector('[data-pt-nuevo]').value.trim();
    if (pendiente) puntos.push({ t: pendiente.slice(0, 300), ok: false });
    const datos = { titulo: form.ag_tit.value.trim(), tipo, etiquetas: marcadas, descripcion: form.ag_desc.value.trim() || null, fecha: form.ag_fecha.value || null, puntos };
    try {
      const enviar = (d) => id ? q(sb.from('agenda_temas').update(d).eq('id', id)) : q(sb.from('agenda_temas').insert(d));
      // Sin la 043 todavía no existe la columna de puntos: se guarda lo demás
      try { await enviar(datos); } catch (e) { if (!/puntos/.test(e.message || '')) throw e; const { puntos: _, ...resto } = datos; await enviar(resto); if (puntos.length) aviso('Guardado, pero los puntos a tratar necesitan el SQL 043', true); }
      aviso('Guardado'); location.hash = volver;
    } catch (e) { aviso(traducirError(e), true); btn.disabled = false; btn.textContent = 'Guardar'; }
  };
  const borrar = document.getElementById('ag_borrar');
  if (borrar) borrar.onclick = async () => {
    // Primer toque avisa; el segundo borra (sin ventanas del navegador)
    if (!borrar.dataset.seguro) { borrar.dataset.seguro = '1'; borrar.innerHTML = `${ico('papelera', 18)} Pulsa otra vez para borrarlo para siempre`; return; }
    borrar.disabled = true;
    try { await q(sb.from('agenda_temas').delete().eq('id', id)); AGENDA_ABIERTO = null; aviso('Borrado'); location.hash = volver; }
    catch (e) { aviso(traducirError(e), true); borrar.disabled = false; }
  };
}

/* ---------- sorteo de entradas ---------- */
// Cada alumna se apunta con sus entradas y recibe un número (1, 2, 3…). Se cierra la lista (queda un código),
// se sortea el número de inicio en el servidor y desde ahí se sigue en orden (tras el último, el 1).
// Las butacas se reparten seguidas (1, 2, 3…) y en el plano van en S desde la fila pegada al escenario.
const puedeSortear = () => S.admin || puedeEditar('sorteos_sortear');
const veSorteos = () => puedeVer('sorteos') || puedeSortear();
const apuntaSorteo = () => puedeEditar('sorteos') || puedeSortear();
const fechaHoraSeg = (ts) => ts ? new Date(ts).toLocaleString('es-ES', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '';
const fechaHoraCorta = (ts) => ts ? new Date(ts).toLocaleString('es-ES', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';
const rangoBut = (d, h) => d === h ? `${d}` : `${d}–${h}`;
// Orden de compra y butacas. Lo que ya no cabe pasa a lista de espera (en el mismo orden).
function repartoSorteo(s, parts) {
  const n = parts.length, porNum = new Map(parts.map((p) => [p.numero, p]));
  const turnos = []; let libre = 1;
  if (!s.numero_inicio || !n) return { turnos, sobran: Math.max(0, s.butacas - 0), enEspera: 0 };
  for (let k = 0; k < n; k++) {
    const num = ((s.numero_inicio - 1 + k) % n) + 1, p = porNum.get(num);
    if (!p) continue;
    const caben = Math.max(0, Math.min(p.entradas, s.butacas - libre + 1));
    turnos.push({ k: k + 1, p, desde: caben ? libre : null, hasta: caben ? libre + caben - 1 : null, caben, espera: p.entradas - caben });
    libre += caben;
  }
  return { turnos, sobran: s.butacas - libre + 1, enEspera: turnos.reduce((t, x) => t + x.espera, 0) };
}
// Butaca → columna en el plano (filas en S: la 1 de izquierda a derecha, la 2 de derecha a izquierda…)
const posButaca = (b, f) => { const r = Math.floor((b - 1) / f), i = (b - 1) % f; return { r, c: r % 2 === 0 ? i : f - 1 - i }; };
const TONOS_SORTEO = [['#E4DAFB', '#4A2FA8'], ['#D6E8FB', '#1F5590'], ['#D5F1E6', '#17664A'], ['#FBDDE9', '#9A2456'], ['#E0E3FA', '#363F9A'], ['#D8F0F3', '#16606B']];
function planoSorteo(s, rep, { imprimir = false } = {}) {
  const f = s.por_fila, filas = Math.ceil(s.butacas / f), dueno = new Map();
  rep.turnos.forEach((t) => { for (let b = t.desde; t.caben && b <= t.hasta; b++) dueno.set(b, t); });
  const celdas = Array.from({ length: filas }, () => Array(f).fill(null));
  for (let b = 1; b <= s.butacas; b++) { const { r, c } = posButaca(b, f); celdas[r][c] = b; }
  return `<div class="${imprimir ? 'im-plano' : 'so-plano'}" style="--cols:${f}"><div class="so-esc">ESCENARIO</div>${celdas.map((fila, r) => `<div class="so-fila"><span class="so-fl">${r + 1}</span>${fila.map((b) => {
    if (b == null) return '<span class="so-but hueco"></span>';
    const t = dueno.get(b);
    if (!t) return `<span class="so-but libre"><small>${b}</small></span>`;
    const [fo, tx] = TONOS_SORTEO[(t.k - 1) % TONOS_SORTEO.length];
    return `<${imprimir ? 'span' : 'button type="button"'} class="so-but" data-num="${t.p.numero}" style="background:${fo};color:${tx}"><small>${b}</small>${t.p.numero}</${imprimir ? 'span' : 'button'}>`;
  }).join('')}<span class="so-dir">${r % 2 === 0 ? '→' : '←'}</span></div>`).join('')}</div>`;
}
function textoSorteo(s, rep) {
  return [`*Sorteo de entradas · ${s.titulo}*`, `Sorteo hecho el ${fechaHoraSeg(s.sorteado_en)} por ${s.sorteado_nombre || '—'}`,
    `Número de inicio: *${s.numero_inicio}* (de ${s.alumnas_n})`, `Código de la lista: ${s.huella}`, '',
    ...rep.turnos.map((t) => `${t.k}º · nº ${t.p.numero} ${t.p.nombre} (${t.p.entradas}): ${t.caben ? `butacas ${rangoBut(t.desde, t.hasta)}` : 'lista de espera'}${t.caben && t.espera ? ` · ${t.espera} en espera` : ''}`),
    '', `Se empieza por el número sorteado y se sigue en orden; tras el último se vuelve al 1.`].join('\n');
}
function actaSorteo(s, parts, rep, ev) {
  const div = document.createElement('div'); div.id = 'impresion';
  div.innerHTML = `<header class="im-cab"><img src="icons/logo.png" alt=""><div class="im-t"><div class="im-k">Academia Blackstars</div><h1>Acta del sorteo de entradas</h1><div class="im-s">${esc(s.titulo)}${ev ? ' · ' + esc(ev.titulo) : ''}</div><div class="im-s">Sacada de la app el ${new Date().toLocaleString('es-ES')}</div></div></header>
    <table class="im-datos"><tbody>
      <tr><td>Lista cerrada</td><td>${fechaHoraSeg(s.cerrado_en)} · ${esc(s.cerrado_nombre || '—')}</td></tr>
      <tr><td>Alumnas apuntadas</td><td>${s.alumnas_n} (números del 1 al ${s.alumnas_n})</td></tr>
      <tr><td>Entradas pedidas</td><td>${s.entradas_n} · ${s.butacas} butacas</td></tr>
      <tr><td>Código de la lista</td><td><b>${esc(s.huella)}</b></td></tr>
      <tr><td>Sorteo</td><td>${fechaHoraSeg(s.sorteado_en)} · ${esc(s.sorteado_nombre || '—')}</td></tr>
      <tr><td>Número de inicio</td><td><b class="im-ini">${s.numero_inicio}</b></td></tr></tbody></table>
    <p class="im-regla"><b>Regla:</b> el número de inicio lo saca la base de datos al azar entre el 1 y el ${s.alumnas_n}, una sola vez. Se empieza por ese número y se sigue en orden; al llegar al último se vuelve al 1. Cada alumna recibe sus butacas seguidas. Si no caben todas, las que faltan quedan en lista de espera.</p>
    <h2>Orden de compra y butacas</h2>
    <table><thead><tr><th>Turno</th><th>Nº</th><th>Alumna</th><th class="r">Entradas</th><th class="r">Butacas</th></tr></thead><tbody>
    ${rep.turnos.map((t) => `<tr><td>${t.k}º</td><td>${t.p.numero}</td><td>${esc(t.p.nombre)}</td><td class="r">${t.p.entradas}</td><td class="r">${t.caben ? rangoBut(t.desde, t.hasta) : '—'}${t.espera ? ` <small>(${t.espera} en espera)</small>` : ''}</td></tr>`).join('')}</tbody></table>
    <h2 class="im-salto">Plano de butacas</h2>
    <p class="im-regla">En cada butaca: el número grande es el de la alumna y el pequeño el de la butaca. Fila 1 pegada al escenario; se empieza a la izquierda mirando al escenario y se sigue en S.</p>
    ${planoSorteo(s, rep, { imprimir: true })}
    <h2>Lista cerrada (antes del sorteo)</h2>
    <table><thead><tr><th>Nº</th><th>Alumna</th><th class="r">Entradas</th></tr></thead><tbody>${parts.map((p) => `<tr><td>${p.numero}</td><td>${esc(p.nombre)}</td><td class="r">${p.entradas}</td></tr>`).join('')}</tbody></table>
    <footer>Código de la lista ${esc(s.huella)} · generado por la app Blackstars</footer>`;
  document.getElementById('impresion')?.remove(); document.body.appendChild(div);
  const titulo = document.title; document.title = `Acta sorteo - ${s.titulo}`;
  const fin = () => { document.title = titulo; div.remove(); window.removeEventListener('afterprint', fin); };
  window.addEventListener('afterprint', fin);
  const img = div.querySelector('img'), ir = () => setTimeout(() => window.print(), 50);
  img.complete ? ir() : (img.onload = img.onerror = ir);
}
const ESTADO_SORTEO = { abierto: ['mor', 'Lista abierta'], cerrado: ['gris', 'Lista cerrada'], sorteado: ['ok', 'Sorteado'] };
async function pantallaSorteos() {
  if (!veSorteos()) return sinPermiso();
  const l = await q(sb.from('sorteos').select('id,titulo,estado,butacas,numero_inicio,sorteado_en,creado_en,eventos(titulo),sorteo_participantes(entradas)').order('creado_en', { ascending: false }));
  pintar(cabecera('Sorteo de entradas', { volver: '#/inicio', sub: 'Orden de compra y butacas' }) + `<main class="cont">
    <div class="lista">${l.map((s) => { const ped = (s.sorteo_participantes || []).reduce((t, p) => t + p.entradas, 0), [c, n] = ESTADO_SORTEO[s.estado];
      return fila({ href: `#/sorteo/${s.id}`, tit: s.titulo, det: `${(s.sorteo_participantes || []).length} apuntadas · ${ped} de ${s.butacas} entradas${s.eventos ? ' · ' + esc(s.eventos.titulo) : ''}`, iconoHtml: `<span class="ini">${ico('ticket')}</span>`, der: `<span class="chip ${c}">${n}</span>` }); }).join('')
      || vacio(`Aún no hay ningún sorteo.${apuntaSorteo() ? ' Pulsa + para crear el primero (por ejemplo, «Gala de Navidad»).' : ''}`)}</div>
  </main>`, 'inicio', apuntaSorteo() ? '#/sorteos/nuevo' : null);
}
async function formSorteo(id) {
  if (!apuntaSorteo()) return sinPermiso();
  const [s, evs] = await Promise.all([
    id ? q(sb.from('sorteos').select('*').eq('id', id).single()) : null,
    puedeVer('eventos') ? intentar(() => q(sb.from('eventos').select('id,titulo,fecha').order('fecha', { ascending: false }).limit(40))) : []
  ]);
  const v = s || { titulo: '', evento_id: null, butacas: 140, por_fila: 10, estado: 'abierto', precio_entrada: 8 }, bloq = v.estado !== 'abierto';
  const conPrecio = !s || 'precio_entrada' in s;   // sin la 045 aún no hay precio
  const volver = id ? `#/sorteo/${id}` : '#/sorteos';
  pintar(cabecera(id ? 'Editar sorteo' : 'Nuevo sorteo', { volver }) + `<main class="cont"><form class="form tarjeta" id="frm">
    <div class="campo"><label for="so_tit">Nombre</label><input id="so_tit" maxlength="200" required value="${esc(v.titulo)}" placeholder="Ej.: Gala de Navidad"></div>
    ${evs.length ? `<div class="campo"><label for="so_ev">Evento</label><select id="so_ev"><option value="">—</option>${evs.map((e) => `<option value="${e.id}" ${e.id === v.evento_id ? 'selected' : ''}>${esc(e.titulo)}${e.fecha ? ' · ' + fechaCorta(e.fecha) : ''}</option>`).join('')}</select></div>` : ''}
    ${conPrecio ? `<div class="campo"><label for="so_precio">Precio de cada entrada (€)</label><input id="so_precio" type="number" inputmode="decimal" min="0" step="0.5" value="${v.precio_entrada ?? (bloq ? '' : 8)}" ${bloq ? 'disabled' : ''}><span class="ayuda">Con evento y precio, cada alumna apuntada sale sola en Caja como venta de entradas pendiente de pago. Déjalo vacío si no se cobra.</span></div>` : ''}
    <div class="campo"><label for="so_but">Butacas</label><input id="so_but" type="number" inputmode="numeric" min="1" max="2000" required value="${v.butacas}" ${bloq ? 'disabled' : ''}></div>
    <div class="campo"><label for="so_fila">Butacas por fila</label><input id="so_fila" type="number" inputmode="numeric" min="1" max="60" required value="${v.por_fila}" ${bloq ? 'disabled' : ''}><span class="ayuda">${bloq ? 'La lista ya está cerrada: las butacas no se pueden cambiar.' : 'Para dibujar el plano. 140 butacas en filas de 10 = 14 filas.'}</span></div>
    <button class="btn pri ancho" type="submit">Guardar</button>
    ${id && S.admin ? `<button class="btn peligro ancho" type="button" id="so_borrar">${ico('papelera', 18)} Borrar este sorteo</button>` : ''}
  </form></main>`, false);
  const form = document.getElementById('frm');
  form.onsubmit = async (e) => {
    e.preventDefault();
    const btn = form.querySelector('[type=submit]'); btn.disabled = true;
    const d = { titulo: form.so_tit.value.trim(), evento_id: form.so_ev ? form.so_ev.value || null : v.evento_id };
    if (!bloq) { d.butacas = +form.so_but.value; d.por_fila = +form.so_fila.value; }
    if (!bloq && form.so_precio) {
      d.precio_entrada = form.so_precio.value === '' ? null : +form.so_precio.value;
      if (d.precio_entrada != null && !d.evento_id) { aviso('Elige el evento para que las entradas salgan en Caja', true); btn.disabled = false; return; }
    }
    try {
      if (id) { await q(sb.from('sorteos').update(d).eq('id', id)); aviso('Guardado'); location.hash = volver; }
      else { const n = await q(sb.from('sorteos').insert(d).select('id').single()); aviso('Creado. Ahora apunta a las alumnas'); location.hash = `#/sorteo/${n.id}`; }
    } catch (er) { aviso(traducirError(er), true); btn.disabled = false; }
  };
  const borrar = document.getElementById('so_borrar');
  if (borrar) borrar.onclick = async () => {
    if (!borrar.dataset.seguro) { borrar.dataset.seguro = '1'; borrar.innerHTML = `${ico('papelera', 18)} Pulsa otra vez: se borra con su lista${v.estado === 'sorteado' ? ' y su resultado' : ''}`; return; }
    borrar.disabled = true;
    try { await q(sb.from('sorteos').delete().eq('id', id)); aviso('Borrado'); location.hash = '#/sorteos'; }
    catch (er) { aviso(traducirError(er), true); borrar.disabled = false; }
  };
}
let SORTEO_SEL = null;
async function pantallaSorteo(id, params) {
  if (!veSorteos()) return sinPermiso();
  const [s, parts] = await Promise.all([
    q(sb.from('sorteos').select('*,eventos(id,titulo,fecha)').eq('id', id).single()),
    q(sb.from('sorteo_participantes').select('*').eq('sorteo_id', id).order('numero'))
  ]);
  // Cobros (045): la venta de entradas de cada una en el evento
  const cobra = s.precio_entrada != null && !!s.evento_id;
  const idsRes = parts.map((p) => p.reserva_id).filter(Boolean);
  const res = cobra && idsRes.length ? await intentar(() => q(sb.from('evento_reservas').select('id,estado,metodo,importe,pagado_en').in('id', idsRes))) : [];
  const resDe = (p) => res.find((r) => r.id === p.reserva_id) || null;
  const pagada = (p) => { const r = resDe(p); return !!(r && r.estado === 'pagada'); };
  const sinPagar = cobra ? parts.filter((p) => !pagada(p)) : [];
  const puedeCobrar = puedeEditar('caja');
  const ab = s.estado === 'abierto', sorteado = s.estado === 'sorteado', ed = ab && apuntaSorteo();
  const vista = sorteado ? (params.get('v') || 'orden') : 'lista';
  const ped = parts.reduce((t, p) => t + p.entradas, 0), rep = repartoSorteo(s, parts);
  const url = (v) => `#/sorteo/${id}?v=${v}`;
  const stats = `<div class="so-stats"><div><b>${s.butacas}</b><span>Butacas</span></div><div><b>${ped}</b><span>Pedidas</span></div><div><b>${parts.length}</b><span>Apuntadas</span></div></div>
    <div class="tarjeta so-ocup"><div><span>Butacas pedidas</span><span class="${ped > s.butacas ? 'so-pasa' : ''}">${ped} de ${s.butacas} · ${ped > s.butacas ? `${ped - s.butacas} irán a lista de espera` : `quedan ${s.butacas - ped}`}</span></div><div class="so-barra"><i style="width:${Math.min(100, ped / s.butacas * 100)}%"></i></div></div>`
    + (cobra ? (() => {
      const eCob = parts.filter(pagada).reduce((t, p) => t + p.entradas, 0), eFal = ped - eCob;
      const cob = parts.filter(pagada).reduce((t, p) => t + +(resDe(p).importe || 0), 0), fal = sinPagar.reduce((t, p) => t + p.entradas * s.precio_entrada, 0);
      return `<div class="so-dinero"><div class="in"><b>${eur(cob)}</b><span>Cobrado · ${eCob} entr.</span></div><div class="pe"><b>${eur(fal)}</b><span>Falta · ${eFal} entr.</span></div></div>
      <div class="tarjeta so-ocup"><div><span>Pagadas</span><span>${parts.length - sinPagar.length} de ${parts.length} alumnas · ${eur(s.precio_entrada)} la entrada</span></div><div class="so-barra pag"><i style="width:${parts.length ? (parts.length - sinPagar.length) / parts.length * 100 : 0}%"></i></div></div>`;
    })() : '');
  const cierre = s.estado !== 'abierto' ? `<div class="tarjeta so-cierre"><span class="so-candado">${ico('candado', 20)}</span><div><b>Lista cerrada</b><span class="so-ayuda">Ya no se puede añadir, quitar ni cambiar entradas.</span>
    <dl><dt>Cerrada</dt><dd>${fechaHoraSeg(s.cerrado_en)}</dd><dt>Por</dt><dd>${esc(s.cerrado_nombre || '—')}</dd><dt>Alumnas</dt><dd>${s.alumnas_n} (nº 1 al ${s.alumnas_n})</dd><dt>Código de la lista</dt><dd class="so-cod">${esc(s.huella || '')}</dd></dl></div></div>` : '';
  const primero = sorteado && rep.turnos[0];
  const bola = sorteado ? `<div class="tarjeta so-res"><span class="so-k">Número de inicio</span><div class="so-bola">${s.numero_inicio}</div><b>Empieza ${esc(primero ? primero.p.nombre : '')}</b>
    <span class="chip ok">${ico('check', 14)} Sorteo hecho · ${fechaHoraSeg(s.sorteado_en)}</span><span class="so-ayuda">Sorteado por ${esc(s.sorteado_nombre || '—')}, al azar entre el 1 y el ${s.alumnas_n}. Queda guardado y no se puede repetir.</span>
    <div class="so-dos"><button class="btn pri" id="so_pdf">${ico('doc', 18)} Acta PDF</button><button class="btn sec" id="so_wa">${ico('copiar', 18)} Copiar para WhatsApp</button></div></div>` : '';
  const btnCobrar = (p) => puedeCobrar && resDe(p) ? `<button type="button" class="so-cobrar" data-cobrar="${p.id}">Cobrar</button>` : '';
  const bloqueoPago = ab && cobra && sinPagar.length && !s.cerrar_sin_pagar;
  const avisoPagos = ab && cobra && sinPagar.length ? (s.cerrar_sin_pagar
    ? `<div class="tarjeta so-autoriz"><b>${ico('check', 16)} Autorizado cerrar sin estar todas pagadas</b><span class="so-ayuda">Lo autorizó ${esc(s.autorizado_nombre || 'la administración')} · ${fechaHoraSeg(s.autorizado_en)}. Faltan ${sinPagar.length} por pagar.</span>${S.admin ? '<button class="btn sec ancho" id="so_desautorizar">Quitar la autorización</button>' : ''}</div>`
    : `<div class="so-aviso"><h3>Faltan ${sinPagar.length} ${sinPagar.length === 1 ? 'alumna' : 'alumnas'} por pagar</h3><span class="so-ayuda">${S.admin ? 'Puedes sortear ya y cobrar después: pulsa el botón morado. Las entradas se siguen cobrando igual después del sorteo.' : 'Para cerrar la lista y sortear, todas tienen que estar pagadas o Raúl tiene que autorizarlo.'}</span>
      ${S.admin ? '<button class="btn pri ancho" id="so_autorizar">Autorizar cierre sin cobrar</button>' : ''}
      <details class="so-pend"><summary>Ver las ${sinPagar.length} que faltan por pagar</summary>
      ${sinPagar.map((p) => `<div class="so-row"><span class="so-num">${p.numero}</span><span class="so-who"><b>${esc(p.nombre)}</b><span>${p.entradas} × ${eur(s.precio_entrada)} = ${eur(p.entradas * s.precio_entrada)}</span></span>${btnCobrar(p)}</div><div class="so-metodos" id="m-${p.id}" hidden></div>`).join('')}</details></div>`)
    : !ab && cobra && sinPagar.length ? `<a class="tarjeta so-autoriz" href="${url('lista')}"><b>${ico('euro', 16)} Faltan ${sinPagar.length} por cobrar</b><span class="so-ayuda">Se cobran igual que antes: toca aquí y pulsa Cobrar junto a cada alumna.</span></a>` : '';
  const acciones = ab ? (puedeSortear() ? (parts.length ? bloqueoPago ? `<button class="btn ancho so-cerrar" disabled>${ico('candado', 18)} Cerrar lista para sortear</button><span class="so-ayuda c">El botón se activa cuando están todas pagadas${S.admin ? ' o si lo autorizas' : ''}.</span>` : `<button class="btn ancho so-cerrar" id="so_cerrar">${ico('candado', 18)} Cerrar lista para sortear</button><span class="so-ayuda c">Al cerrar, nadie podrá tocar la lista. Antes de sortear se puede volver a abrir.</span>` : '') : `<span class="so-ayuda c">Cuando estén todas, Raúl o Adela cierran la lista y hacen el sorteo.</span>`)
    : s.estado === 'cerrado' ? (puedeSortear() ? `<button class="btn pri ancho so-sortear" id="so_sortear">🎲 Sortear</button><span class="so-ayuda c">Sale un número al azar entre el 1 y el ${s.alumnas_n}. Solo se puede hacer una vez.</span><button class="btn sec ancho" id="so_abrir">Volver a abrir la lista</button>` : `<span class="so-ayuda c">La lista está cerrada. Falta que Raúl o Adela hagan el sorteo.</span>`) : '';
  const estadoPago = (p) => { if (!cobra) return ''; const r = resDe(p); return r && r.estado === 'pagada' ? `<span class="chip ok">${ico('check', 12)} Pagado${r.metodo ? ' · ' + esc((METODOS.find((m) => m[0] === r.metodo) || [0, r.metodo])[1]) : ''}</span>` : `<span class="chip gris">Pendiente · ${eur(p.entradas * s.precio_entrada)}</span>`; };
  const filaLista = (p) => { const pag = cobra && pagada(p);
    return `<div class="so-row${cobra ? ' con-pago' : ''}"><span class="so-num">${p.numero}</span><span class="so-who"><b>${esc(p.nombre)}</b>${p.clase ? `<span>${esc(p.clase)}</span>` : ''}${cobra ? `<span class="so-pago">${estadoPago(p)}${!pag ? btnCobrar(p) : ''}</span>` : ''}</span>
    ${ed && !pag ? `<span class="so-qty"><button type="button" data-menos="${p.id}" aria-label="Una entrada menos" ${p.entradas <= 1 ? 'disabled' : ''}>−</button><b>${p.entradas}</b><button type="button" data-mas="${p.id}" aria-label="Una entrada más">+</button></span><a class="so-ed" href="#/sorteo/${id}/apuntar?p=${p.id}" aria-label="Editar">${ico('lapiz', 18)}</a>` : `<span class="so-ent"><b>${p.entradas}</b> entr.</span>`}</div>${cobra && !pag ? `<div class="so-metodos" id="m-${p.id}" hidden></div>` : ''}`; };
  const filaTurno = (t, i) => `${i > 0 && t.p.numero === 1 ? '<div class="so-vuelta">vuelve al nº 1</div>' : ''}<div class="so-row${i === 0 ? ' prim' : ''}"><span class="so-t">${t.k}º</span><span class="so-num">${t.p.numero}</span><span class="so-who"><b>${esc(t.p.nombre)}</b><span>${t.p.entradas} entrada${t.p.entradas === 1 ? '' : 's'}${t.espera ? ` · <em>${t.espera} en espera</em>` : ''}</span></span>
    <span class="so-seats">${t.caben ? `<b>${rangoBut(t.desde, t.hasta)}</b><span>butaca${t.caben === 1 ? '' : 's'}</span>` : '<em>Lista de espera</em>'}</span></div>`;
  const cuerpo = vista === 'plano' ? `<div class="tarjeta">${planoSorteo(s, rep)}<p class="so-ayuda c">Fila 1 pegada al escenario. Se empieza a la izquierda (mirando al escenario) y se sigue en S.</p></div>
      <div class="tarjeta so-sel" id="so_sel"><span class="so-ayuda">Toca una butaca para ver de quién es. El número grande es el de la alumna; el pequeño, el de la butaca.</span></div>`
    : vista === 'orden' ? `<div class="tarjeta">${rep.turnos.map(filaTurno).join('')}</div>${rep.enEspera ? `<p class="so-ayuda c">${rep.enEspera} entrada${rep.enEspera === 1 ? '' : 's'} en lista de espera (no caben en las ${s.butacas} butacas).</p>` : ''}`
    : `${ed ? `<a class="btn sec ancho" href="#/sorteo/${id}/apuntar">${ico('mas', 18)} Apuntar alumna</a>` : ''}
      <div class="tarjeta">${parts.map(filaLista).join('') || vacio('Aún no hay nadie apuntado.')}</div>
      ${ab ? `<p class="so-ayuda c">Cada alumna recibe su número al apuntarse (1, 2, 3…). Si se quita a alguien, las de detrás corren un puesto.${cobra ? ' Una vez pagada, sus entradas ya no se pueden cambiar (solo la administración puede deshacer el pago desde el evento).' : ''}</p>` : ''}`;
  pintar(cabecera('Sorteo de entradas', { volver: '#/sorteos', sub: esc(s.titulo) + (s.eventos && s.eventos.titulo !== s.titulo ? ' · ' + esc(s.eventos.titulo) : '') }) + `<main class="cont">
    ${stats}${cierre}${bola}${!cobra && ab && 'precio_entrada' in s && apuntaSorteo() ? `<a class="so-falta-evento" href="#/sorteos/${id}"><b>${ico('euro', 20)} Falta unir el sorteo a su evento</b><span>Para que las entradas salgan en Caja y se puedan cobrar, toca aquí, elige el evento y el precio (8 €) y guarda.</span></a>` : ''}${avisoPagos}${acciones}
    ${sorteado ? `<div class="pestanas-ag so-tabs${veEntrada() ? ' eg-tabs' : ''}"><a class="${vista === 'orden' ? 'on' : ''}" href="${url('orden')}">Orden</a><a class="${vista === 'plano' ? 'on' : ''}" href="${url('plano')}">Plano</a><a class="${vista === 'lista' ? 'on' : ''}" href="${url('lista')}">Lista</a>${veEntrada() ? `<a href="#/sorteo/${id}/entrada">Entrada</a>` : ''}</div>` : ''}
    ${cuerpo}
    ${apuntaSorteo() ? `<a class="btn sec ancho" href="#/sorteos/${id}">${ico('lapiz', 18)} Nombre, evento, precio y butacas</a>` : ''}
  </main>`, 'inicio');
  const $ = (x) => document.getElementById(x);
  const rpc = (fn, msg) => async (e) => {
    const b = e.currentTarget;
    if (!b.dataset.seguro && fn !== 'reabrir_lista_sorteo') { b.dataset.seguro = '1'; b.dataset.txt = b.innerHTML; b.innerHTML = fn === 'hacer_sorteo' ? '🎲 Pulsa otra vez para sortear' : `${ico('candado', 18)} Pulsa otra vez para cerrarla`; return; }
    b.disabled = true;
    try { await q(sb.rpc(fn, { p_id: id })); aviso(msg); router(); } catch (er) { aviso(traducirError(er), true); b.disabled = false; if (b.dataset.txt) { b.innerHTML = b.dataset.txt; delete b.dataset.seguro; } }
  };
  if ($('so_cerrar')) $('so_cerrar').onclick = rpc('cerrar_lista_sorteo', 'Lista cerrada');
  if ($('so_sortear')) $('so_sortear').onclick = rpc('hacer_sorteo', 'Sorteo hecho');
  if ($('so_abrir')) $('so_abrir').onclick = rpc('reabrir_lista_sorteo', 'Lista abierta otra vez');
  if ($('so_pdf')) $('so_pdf').onclick = () => actaSorteo(s, parts, rep, s.eventos);
  // Cobrar: se abre la forma de pago debajo de la alumna; al elegirla, el cobro entra en Caja
  $app.querySelectorAll('[data-cobrar]').forEach((b) => b.onclick = () => {
    const p = parts.find((x) => x.id === b.dataset.cobrar), cajas = $app.querySelectorAll(`[id="m-${p.id}"]`);
    const caja = [...cajas].find((c) => c.previousElementSibling && c.previousElementSibling.contains(b)) || cajas[0];
    if (!caja.hidden) { caja.hidden = true; return; }
    caja.innerHTML = `<span class="so-ayuda">${esc(p.nombre)} · ${p.entradas} × ${eur(s.precio_entrada)} = <b>${eur(p.entradas * s.precio_entrada)}</b>. ¿Cómo paga?</span><div class="so-met">${METODOS.map(([k, t]) => `<button type="button" data-met="${k}">${t}</button>`).join('')}</div>`;
    caja.hidden = false;
    caja.querySelectorAll('[data-met]').forEach((m) => m.onclick = async () => {
      caja.querySelectorAll('button').forEach((x) => { x.disabled = true; });
      try { await q(sb.rpc('pagar_reserva', { p_id: p.reserva_id, p_metodo: m.dataset.met })); aviso(`Cobrado: ${eur(p.entradas * s.precio_entrada)} entra en Caja`); router(); }
      catch (er) { aviso(traducirError(er), true); caja.querySelectorAll('button').forEach((x) => { x.disabled = false; }); }
    });
  });
  const autorizar = (si) => async (e) => {
    const b = e.currentTarget;
    if (si && !b.dataset.seguro) { b.dataset.seguro = '1'; b.textContent = '¿Seguro? Pulsa otra vez para autorizar'; return; }
    b.disabled = true;
    try { await q(sb.rpc('autorizar_cierre_sin_pagar', { p_id: id, p_si: si })); aviso(si ? 'Autorizado: ya se puede cerrar la lista' : 'Autorización quitada'); router(); }
    catch (er) { aviso(traducirError(er), true); b.disabled = false; }
  };
  if ($('so_autorizar')) $('so_autorizar').onclick = autorizar(true);
  if ($('so_desautorizar')) $('so_desautorizar').onclick = autorizar(false);
  if ($('so_wa')) $('so_wa').onclick = async () => { const t = textoSorteo(s, rep); try { await navigator.clipboard.writeText(t); aviso('Copiado: pégalo en WhatsApp'); } catch (er) { prompt('Copia el resultado:', t); } };
  const cambiar = (pid, d) => async (e) => {
    const p = parts.find((x) => x.id === pid); e.currentTarget.disabled = true;
    try { await q(sb.from('sorteo_participantes').update({ entradas: Math.max(1, p.entradas + d) }).eq('id', pid)); router(); } catch (er) { aviso(traducirError(er), true); router(); }
  };
  $app.querySelectorAll('[data-menos]').forEach((b) => b.onclick = cambiar(b.dataset.menos, -1));
  $app.querySelectorAll('[data-mas]').forEach((b) => b.onclick = cambiar(b.dataset.mas, 1));
  const plano = $app.querySelector('.so-plano');
  if (plano) {
    const elegir = (num) => {
      SORTEO_SEL = num;
      plano.querySelectorAll('.so-but[data-num]').forEach((x) => { const m = num != null && +x.dataset.num === num; x.classList.toggle('on', m); x.classList.toggle('dim', num != null && !m); });
      const t = rep.turnos.find((x) => x.p.numero === num);
      if (!t) { $('so_sel').innerHTML = '<span class="so-ayuda">Toca una butaca para ver de quién es. El número grande es el de la alumna; el pequeño, el de la butaca.</span>'; return; }
      const filas = [...new Set(Array.from({ length: t.caben }, (_, j) => posButaca(t.desde + j, s.por_fila).r + 1))].join(' y ');
      $('so_sel').innerHTML = `<span class="so-num">${t.p.numero}</span><span class="so-who"><b>${esc(t.p.nombre)}</b><span>${t.p.entradas} entradas · butacas ${rangoBut(t.desde, t.hasta)} · fila ${filas}${t.espera ? ` · ${t.espera} en espera` : ''}</span></span>`;
    };
    plano.onclick = (e) => { const b = e.target.closest('.so-but[data-num]'); if (b) elegir(+b.dataset.num === SORTEO_SEL ? null : +b.dataset.num); };
    if (SORTEO_SEL != null && rep.turnos.some((x) => x.p.numero === SORTEO_SEL)) elegir(SORTEO_SEL); else SORTEO_SEL = null;
  }
}
/* Entrada a la gala: en la puerta del teatro se marca quién ya ha entrado, butaca a butaca (048).
   Las butacas salen del reparto del sorteo. Quién marca y a qué hora lo pone el servidor. */
const veEntrada = () => puedeVer('entrada_gala') || veSorteos();
const marcaEntrada = () => S.admin || puedeEditar('entrada_gala');
const ENTRADA_UI = { q: '', filtro: 'faltan', timer: null };
async function pantallaEntrada(id) {
  if (!veEntrada()) return sinPermiso();
  clearInterval(ENTRADA_UI.timer);
  if (!id) {
    const l = await q(sb.from('sorteos').select('id').eq('estado', 'sorteado').order('sorteado_en', { ascending: false }).limit(1));
    if (!l.length) return pintar(cabecera('Entrada a la gala', { volver: '#/inicio' }) + `<main class="cont">${vacio('Aún no hay ningún sorteo de entradas hecho. Cuando se sortee, aquí saldrá la lista para la puerta.')}</main>`, 'inicio');
    id = l[0].id;
  }
  const [s, parts] = await Promise.all([
    q(sb.from('sorteos').select('*,eventos(id,titulo,fecha)').eq('id', id).single()),
    q(sb.from('sorteo_participantes').select('*').eq('sorteo_id', id).order('numero'))
  ]);
  let marcas = await q(sb.from('sorteo_entradas_puerta').select('*').eq('sorteo_id', id));
  const cobra = s.precio_entrada != null && !!s.evento_id;
  const idsRes = parts.map((p) => p.reserva_id).filter(Boolean);
  let res = cobra && idsRes.length ? await intentar(() => q(sb.from('evento_reservas').select('id,estado,importe').in('id', idsRes))) : [];
  const resDe = (p) => res.find((r) => r.id === p.reserva_id) || null;
  const sinPagar = (p) => { const r = resDe(p); return !!(cobra && r && r.estado !== 'pagada'); };
  const rep = repartoSorteo(s, parts);
  const ed = marcaEntrada(), cobrar = puedeEditar('caja');
  // Cada alumna con sus butacas (las de lista de espera no tienen butaca)
  const gente = rep.turnos.map((t) => ({ p: t.p, but: t.caben ? Array.from({ length: t.caben }, (_, j) => t.desde + j) : [], espera: t.espera }));
  const filaDe = (b) => posButaca(b, s.por_fila).r + 1;
  const filasTxt = (a) => { const f = [...new Set(a.map(filaDe))].sort((x, y) => x - y); return f.length === 1 ? `fila ${f[0]}` : `filas ${f[0]}–${f[f.length - 1]}`; };
  const butTxt = (a) => a.length === 1 ? `butaca ${a[0]}` : `butacas ${rangoBut(a[0], a[a.length - 1])}`;
  const marcaDe = (b) => marcas.find((m) => m.butaca === b) || null;
  const dentro = (g) => g.but.filter(marcaDe).length;
  const hora = (ts) => new Date(ts).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
  const ultima = (g) => g.but.map(marcaDe).filter(Boolean).sort((a, b) => a.entro_en < b.entro_en ? 1 : -1)[0];
  const sub = esc(s.eventos ? s.eventos.titulo : s.titulo);
  if (s.estado !== 'sorteado') return pintar(cabecera('Entrada a la gala', { volver: `#/sorteo/${id}`, sub }) + `<main class="cont">${vacio('Este sorteo aún no está hecho: las butacas se reparten al sortear.')}</main>`, 'inicio');
  pintar(cabecera('Entrada a la gala', { volver: veSorteos() ? `#/sorteo/${id}` : '#/inicio', sub }) + `<main class="cont">
    ${veSorteos() ? `<div class="pestanas-ag so-tabs eg-tabs"><a href="#/sorteo/${id}?v=orden">Orden</a><a href="#/sorteo/${id}?v=plano">Plano</a><a href="#/sorteo/${id}?v=lista">Lista</a><a class="on" href="#/sorteo/${id}/entrada">Entrada</a></div>` : ''}
    <section class="eg-cont" aria-live="polite"><span class="eg-k">Entradas ya dentro del teatro</span>
      <div class="eg-g"><b id="eg_den">0</b><span id="eg_tot"></span></div><div class="eg-barra"><i id="eg_bar"></i></div>
      <div class="eg-tres"><div><b id="eg_fam"></b>familias dentro</div><div><b id="eg_fal"></b>entradas faltan</div><div><b id="eg_pen"></b>sin pagar</div></div></section>
    <div class="eg-buscar"><label class="eg-campo">${ico('buscar', 20)}<input id="eg_q" type="text" inputmode="search" autocomplete="off" placeholder="Nombre, nº de alumna o de butaca" aria-label="Buscar"><button type="button" class="eg-x" id="eg_x" aria-label="Borrar búsqueda" hidden>×</button></label>
      <div class="eg-filtros">${[['faltan', 'Faltan'], ['dentro', 'Dentro'], ['todas', 'Todas']].map(([k, t]) => `<button type="button" data-f="${k}">${t}</button>`).join('')}</div></div>
    <div class="eg-lista" id="eg_lista"></div>
    ${ed ? '' : '<p class="so-ayuda c">Puedes ver la lista, pero no marcar. Para marcar hace falta el permiso "Entrada a la gala".</p>'}
  </main>`, 'inicio');
  const $ = (x) => document.getElementById(x), lista = $('eg_lista');
  if (!lista) return;
  const qIn = $('eg_q'); qIn.value = ENTRADA_UI.q; $('eg_x').hidden = !ENTRADA_UI.q;
  const CHK = ico('check', 28);
  function contar() {
    const tot = gente.reduce((t, g) => t + g.but.length, 0), den = gente.reduce((t, g) => t + dentro(g), 0);
    $('eg_den').textContent = den; $('eg_tot').textContent = `de ${tot} entradas`; $('eg_bar').style.width = (tot ? den / tot * 100 : 0) + '%';
    $('eg_fam').textContent = `${gente.filter((g) => g.but.length && dentro(g) === g.but.length).length}/${gente.filter((g) => g.but.length).length}`;
    $('eg_fal').textContent = tot - den; $('eg_pen').textContent = gente.filter((g) => sinPagar(g.p)).length;
  }
  function repintar() {
    const t = ENTRADA_UI.q.trim().toLowerCase(), nq = /^\d+$/.test(t) ? +t : null, f = ENTRADA_UI.filtro;
    document.querySelectorAll('.eg-filtros [data-f]').forEach((b) => b.classList.toggle('on', b.dataset.f === f));
    let l = gente.filter((g) => !t || g.p.nombre.toLowerCase().includes(t) || (nq != null && (g.p.numero === nq || g.but.includes(nq))));
    if (!t && f === 'faltan') l = l.filter((g) => g.but.length && dentro(g) < g.but.length);
    if (!t && f === 'dentro') l = l.filter((g) => dentro(g) > 0);
    l.sort((a, b) => a.p.numero - b.p.numero);
    lista.innerHTML = l.map((g) => {
      const d = dentro(g), n = g.but.length, todo = n && d === n, u = ultima(g), pend = sinPagar(g.p);
      return `<div class="eg-fila${todo ? ' dentro' : ''}" data-p="${g.p.id}" role="button" tabindex="0">
        <span class="eg-num">${g.p.numero}</span>
        <span class="eg-quien"><b>${esc(g.p.nombre)}</b>${g.p.clase ? `<span class="eg-c">${esc(g.p.clase)}</span>` : ''}
          <span class="eg-dat"><span class="eg-chip ent">${g.p.entradas} entrada${g.p.entradas === 1 ? '' : 's'}</span>${n ? `<span class="eg-chip but">${filasTxt(g.but)} · ${butTxt(g.but)}</span>` : ''}${g.espera ? `<span class="eg-chip esp">${n ? `+${g.espera} ` : ''}en lista de espera</span>` : ''}${pend ? `<span class="eg-chip nop">Sin pagar · ${eur(g.p.entradas * s.precio_entrada)}</span>` : ''}</span>
          ${todo ? `<span class="eg-hora">${ico('check', 14)} Entraron ${hora(u.entro_en)}${u.entro_nombre ? ' · ' + esc(u.entro_nombre) : ''}</span>` : d ? `<span class="eg-parc">${d} de ${n} dentro</span>` : ''}</span>
        ${n ? `<button type="button" class="eg-chk${todo ? ' si' : d ? ' medio' : ''}" data-chk="${g.p.id}" aria-pressed="${!!todo}" aria-label="${todo ? 'Ver' : 'Marcar que ha entrado'} ${esc(g.p.nombre)}" ${ed ? '' : 'disabled'}>${d && !todo ? `${d}/${n}` : CHK}</button>` : ''}</div>`;
    }).join('') || vacio(t ? 'No sale nadie con esa búsqueda.' : f === 'faltan' ? '¡Ya han entrado todas! 🎉' : 'Aún no ha entrado nadie.');
    contar();
  }
  const recargar = async () => { marcas = await q(sb.from('sorteo_entradas_puerta').select('*').eq('sorteo_id', id)); };
  const marcar = async (g, buts) => {
    const faltan = buts.filter((b) => !marcaDe(b));
    if (!faltan.length) return [];
    const nuevas = await q(sb.from('sorteo_entradas_puerta').insert(faltan.map((b) => ({ sorteo_id: id, participante_id: g.p.id, butaca: b }))).select('*'));
    marcas = marcas.concat(nuevas); return nuevas;
  };
  const quitar = async (ms) => { if (!ms.length) return; await q(sb.from('sorteo_entradas_puerta').delete().in('id', ms.map((m) => m.id))); const ids = new Set(ms.map((m) => m.id)); marcas = marcas.filter((m) => !ids.has(m.id)); };
  const deshacer = (txt, ms) => avisoDeshacer(txt, async () => { try { await quitar(ms); repintar(); } catch (er) { aviso(traducirError(er), true); } });
  async function todas(g) {
    try { const n = await marcar(g, g.but); repintar(); deshacer(`${g.p.nombre}: ${g.but.length} dentro`, n); }
    catch (er) { aviso(traducirError(er), true); await recargar().catch(() => {}); repintar(); }
  }
  function hoja(g) {
    cerrarHoja(); const tt = document.getElementById('eg_toast'); if (tt) tt.classList.remove('ver');
    const capa = document.createElement('div'); capa.className = 'eg-velo'; capa.id = 'eg_velo';
    document.body.appendChild(capa); document.body.classList.add('sin-scroll');
    const pintarHoja = () => {
      const d = dentro(g), n = g.but.length, todo = d === n, u = ultima(g), pend = sinPagar(g.p), imp = eur(g.p.entradas * s.precio_entrada);
      capa.innerHTML = `<div class="eg-hoja" role="dialog" aria-modal="true" aria-labelledby="eg_ht"><div class="eg-asa"></div>
        <div class="eg-hcab"><span class="eg-num">${g.p.numero}</span><div><h2 id="eg_ht">${esc(g.p.nombre)}</h2><p>${g.p.clase ? esc(g.p.clase) + ' · ' : ''}${g.p.entradas} entrada${g.p.entradas === 1 ? '' : 's'} · ${filasTxt(g.but)}</p></div></div>
        ${pend ? `<div class="eg-alerta"><b>Falta pagar ${imp}</b>${g.p.entradas} × ${eur(s.precio_entrada)}. ${cobrar ? 'Cobra antes de dejar pasar, o deja pasar y se queda pendiente en Caja.' : 'Avisa a quien lleve la caja, o deja pasar y se queda pendiente.'}</div>` : ''}
        ${g.espera ? `<div class="eg-alerta esp"><b>${g.espera} entrada${g.espera === 1 ? '' : 's'} en lista de espera</b>No tienen butaca asignada.</div>` : ''}
        <div class="eg-sec">Toca cada butaca según vayan entrando · ${d} de ${n} dentro</div>
        <div class="eg-asientos">${g.but.map((b) => { const m = marcaDe(b); return `<button type="button" class="eg-asi${m ? ' si' : ''}" data-b="${b}" aria-pressed="${!!m}" ${ed ? '' : 'disabled'}><b>${b}</b><span>fila ${filaDe(b)}${m ? ' · ' + hora(m.entro_en) : ''}</span></button>`; }).join('')}</div>
        <div class="eg-btns">
          ${ed && pend && cobrar ? `<div class="eg-sec">Cobrar ${imp} y que entren:</div><div class="eg-met">${METODOS.map(([k, t]) => `<button type="button" class="btn ${k === 'efectivo' ? 'pri' : 'sec'}" data-met="${k}">${t}</button>`).join('')}</div>` : ''}
          ${ed && !todo ? `<button type="button" class="btn ${pend ? 'sec' : 'pri eg-ok'} ancho" data-acc="todas">${pend ? 'Dejar pasar sin cobrar' : `Entran ${n === 1 ? 'la 1' : `las ${n}`}`}</button>` : ''}
          ${ed && d ? '<button type="button" class="btn sec ancho eg-rojo" data-acc="quitar">Quitar el check (no han entrado)</button>' : ''}
          <button type="button" class="btn sec ancho" data-acc="cerrar">Cerrar</button></div>
        ${u ? `<p class="eg-quienm">Último check: ${hora(u.entro_en)}${u.entro_nombre ? ' · ' + esc(u.entro_nombre) : ''}</p>` : ''}</div>`;
    };
    pintarHoja();
    capa.onclick = async (e) => {
      if (e.target === capa) return cerrarHoja();
      const a = e.target.closest('[data-b]'), b = e.target.closest('[data-acc]'), m = e.target.closest('[data-met]');
      if (!a && !b && !m) return;
      const el = a || b || m; el.disabled = true;
      try {
        if (a) { const bu = +a.dataset.b, mk = marcaDe(bu); if (mk) await quitar([mk]); else await marcar(g, [bu]); repintar(); return pintarHoja(); }
        if (m) { await q(sb.rpc('pagar_reserva', { p_id: g.p.reserva_id, p_metodo: m.dataset.met })); res = res.map((r) => r.id === g.p.reserva_id ? { ...r, estado: 'pagada' } : r); await marcar(g, g.but); aviso(`Cobrado ${eur(g.p.entradas * s.precio_entrada)} · ${g.p.nombre} dentro`); }
        else if (b.dataset.acc === 'todas') { const n = await marcar(g, g.but); deshacer(`${g.p.nombre}: ${g.but.length} dentro`, n); }
        else if (b.dataset.acc === 'quitar') { const ms = g.but.map(marcaDe).filter(Boolean); await quitar(ms); avisoDeshacer(`Quitado el check de ${g.p.nombre}`, async () => { try { await marcar(g, ms.map((x) => x.butaca)); repintar(); } catch (er) { aviso(traducirError(er), true); } }); }
        cerrarHoja(); repintar();
      } catch (er) { aviso(traducirError(er), true); el.disabled = false; await recargar().catch(() => {}); repintar(); pintarHoja(); }
    };
    const f = capa.querySelector('.btn'); if (f) f.focus();
  }
  lista.onclick = (e) => {
    const c = e.target.closest('[data-chk]'), fi = e.target.closest('.eg-fila');
    const g = fi && gente.find((x) => x.p.id === fi.dataset.p); if (!g) return;
    if (c && ed && dentro(g) < g.but.length && !sinPagar(g.p)) return todas(g);
    hoja(g);
  };
  lista.onkeydown = (e) => { if ((e.key === 'Enter' || e.key === ' ') && e.target.classList.contains('eg-fila')) { e.preventDefault(); e.target.click(); } };
  qIn.oninput = () => { ENTRADA_UI.q = qIn.value; $('eg_x').hidden = !qIn.value; repintar(); };
  $('eg_x').onclick = () => { qIn.value = ''; ENTRADA_UI.q = ''; $('eg_x').hidden = true; repintar(); qIn.focus(); };
  document.querySelector('.eg-filtros').onclick = (e) => { const b = e.target.closest('[data-f]'); if (b) { ENTRADA_UI.filtro = b.dataset.f; repintar(); } };
  repintar();
  // Varias personas en la puerta: cada 10 s se trae lo que han marcado las demás
  const ruta = location.hash;
  ENTRADA_UI.timer = setInterval(async () => {
    if (location.hash !== ruta) return clearInterval(ENTRADA_UI.timer);
    if (document.hidden || document.getElementById('eg_velo')) return;
    try { await recargar(); repintar(); } catch (er) { /* sin conexión: se reintenta */ }
  }, 10000);
}
function cerrarHoja() { const c = document.getElementById('eg_velo'); if (c) { c.remove(); document.body.classList.remove('sin-scroll'); } }
addEventListener('hashchange', cerrarHoja);
addEventListener('keydown', (e) => { if (e.key === 'Escape') cerrarHoja(); });
// Aviso abajo con botón Deshacer (unos segundos)
function avisoDeshacer(txt, fn) {
  let t = document.getElementById('eg_toast');
  if (!t) { t = document.createElement('div'); t.id = 'eg_toast'; t.className = 'eg-toast'; t.setAttribute('role', 'status'); document.body.appendChild(t); }
  t.innerHTML = '<span></span><button type="button">Deshacer</button>'; t.querySelector('span').textContent = txt;
  t.classList.add('ver'); clearTimeout(avisoDeshacer.t); avisoDeshacer.t = setTimeout(() => t.classList.remove('ver'), 6000);
  t.querySelector('button').onclick = () => { t.classList.remove('ver'); fn(); };
}
async function formApuntarSorteo(id, params) {
  if (!apuntaSorteo()) return sinPermiso();
  const pid = params.get('p');
  const [s, p, alumnas, clases, ins] = await Promise.all([
    q(sb.from('sorteos').select('id,titulo,estado').eq('id', id).single()),
    pid ? q(sb.from('sorteo_participantes').select('*').eq('id', pid).single()) : null,
    puedeVer('alumnas') ? intentar(opcionesAlumnas) : [],
    puedeVer('clases') ? intentar(() => q(sb.from('clases').select('id,nombre').eq('activa', true).is('escuela_amiga_id', null).order('nombre'))) : [],
    puedeVer('inscripciones') ? intentar(() => q(sb.from('inscripciones').select('clase_id,alumna_id').is('fecha_baja', null))) : []
  ]);
  const volver = `#/sorteo/${id}`;
  if (s.estado !== 'abierto') { aviso('La lista ya está cerrada', true); location.hash = volver; return; }
  let cant = p ? p.entradas : 1;
  const conAlumna = !!(p && p.alumna_id && alumnas.some(([v]) => v === p.alumna_id));
  pintar(cabecera(p ? `Nº ${p.numero}` : 'Apuntar alumna', { volver, sub: esc(s.titulo) }) + `<main class="cont"><form class="form tarjeta" id="frm">
    ${clases.length ? `<div class="campo"><label for="f_clase">Clase (para buscar más rápido)</label><select id="f_clase"><option value="">Todas las clases</option>${clases.map((c) => `<option value="${c.id}">${esc(c.nombre)}</option>`).join('')}</select></div>` : ''}
    ${alumnas.length ? `<div class="campo"><label for="f_alumna">Alumna</label><select id="f_alumna"></select></div>` : ''}
    <div class="campo"><label for="f_nombre">${alumnas.length ? 'O si no está en la lista, nombre' : 'Nombre'}</label><input id="f_nombre" maxlength="200" value="${p && !conAlumna ? esc(p.nombre) : ''}" placeholder="Nombre y apellidos"></div>
    <div class="campo"><label>Entradas</label><div class="contador-ud"><button type="button" id="menos" aria-label="Una menos">−</button><b id="cant">${cant}</b><button type="button" id="mas" aria-label="Una más">+</button></div></div>
    <button class="btn pri ancho" type="submit">${p ? 'Guardar' : 'Apuntar'}</button>
    ${p ? `<button class="btn peligro ancho" type="button" id="quitar">${ico('papelera', 18)} Quitar de la lista</button>` : '<span class="ayuda" style="text-align:center">Recibe el siguiente número libre.</span>'}
  </form></main>`, false);
  const $ = (x) => document.getElementById(x);
  const clasesDe = (aid) => { const ids = new Set(ins.filter((i) => i.alumna_id === aid).map((i) => i.clase_id)); return clases.filter((c) => ids.has(c.id)).map((c) => c.nombre).join(', '); };
  const pintarAlumnas = () => {
    if (!$('f_alumna')) return;
    const c = $('f_clase') ? $('f_clase').value : '', dentro = new Set(ins.filter((i) => i.clase_id === c).map((i) => i.alumna_id));
    $('f_alumna').innerHTML = '<option value="">—</option>' + alumnas.filter(([v]) => !c || dentro.has(v)).map(([v, t]) => `<option value="${v}" ${conAlumna && v === p.alumna_id ? 'selected' : ''}>${esc(t)}</option>`).join('');
  };
  if ($('f_clase')) $('f_clase').onchange = pintarAlumnas;
  pintarAlumnas();
  $('menos').onclick = () => { if (cant > 1) cant--; $('cant').textContent = cant; };
  $('mas').onclick = () => { if (cant < 50) cant++; $('cant').textContent = cant; };
  $('frm').onsubmit = async (e) => {
    e.preventDefault();
    const aid = $('f_alumna') ? $('f_alumna').value || null : null, libre = $('f_nombre').value.trim();
    if (!aid && !libre) { aviso('Elige la alumna o escribe un nombre', true); return; }
    const nombre = aid ? alumnas.find(([v]) => v === aid)[1] : libre;
    const d = { alumna_id: aid, nombre, clase: aid ? clasesDe(aid) || null : null, entradas: cant };
    const btn = $('frm').querySelector('[type=submit]'); btn.disabled = true;
    try {
      if (p) { await q(sb.from('sorteo_participantes').update(d).eq('id', p.id)); aviso('Guardado'); }
      else { const n = await q(sb.from('sorteo_participantes').insert({ ...d, sorteo_id: id, numero: 0 }).select('numero').single()); aviso(`Apuntada con el número ${n.numero}`); }
      location.hash = volver;
    } catch (er) { aviso(traducirError(er), true); btn.disabled = false; }
  };
  if ($('quitar')) $('quitar').onclick = async (e) => {
    const b = e.currentTarget;
    if (!b.dataset.seguro) { b.dataset.seguro = '1'; b.innerHTML = `${ico('papelera', 18)} Pulsa otra vez: las de detrás corren un puesto`; return; }
    b.disabled = true;
    try { await q(sb.from('sorteo_participantes').delete().eq('id', p.id)); aviso('Quitada de la lista'); location.hash = volver; } catch (er) { aviso(traducirError(er), true); b.disabled = false; }
  };
}

/* ---------- profesoras ---------- */
async function pantallaProfesoras() {
  if (!puedeVer('profesoras')) return sinPermiso();
  const l = await q(sb.from('profesoras').select('*,clases(count)').order('activa', { ascending: false }).order('nombre'));
  pintar(cabecera('Profesoras', { volver: volverDe('profesoras'), sub: 'Equipo y clases asignadas' }) + `<main class="cont"><div class="lista">${l.map((p) => fila({
    href: puedeEditar('profesoras') ? `#/profesora/${p.id}` : '#/profesoras', tit: p.nombre, det: esc([p.telefono, p.email].filter(Boolean).join(' · ')),
    der: p.activa ? `<span class="chip mor">${p.clases && p.clases[0] ? p.clases[0].count : 0} clases</span>` : '<span class="chip gris">Inactiva</span>' })).join('') || vacio('Aún no hay profesoras.')}</div></main>`, 'mas', puedeEditar('profesoras') ? '#/profesora/nueva' : null);
}
async function formProfesora(id) {
  const perfiles = S.admin ? await intentar(async () => (await q(sb.from('perfiles').select('id,nombre').order('nombre'))).map((p) => [p.id, p.nombre])) : [];
  await pantallaForm({
    titulo: id ? 'Editar profesora' : 'Nueva profesora', tabla: 'profesoras', modulo: 'profesoras', id, volver: '#/profesoras',
    campos: [
      { k: 'nombre', label: 'Nombre', req: true }, { k: 'telefono', label: 'Teléfono', tipo: 'tel' }, { k: 'email', label: 'Correo', tipo: 'email' },
      { k: 'notas', label: 'Notas', tipo: 'textarea' }, { k: 'activa', label: 'En activo', tipo: 'bool', def: true },
      ...(S.admin ? [{ k: 'perfil_id', label: 'Su usuario en la app (si tiene)', tipo: 'select', opciones: perfiles, vacio: 'Sin acceso', ayuda: 'Enlázalo para que, con "solo lo suyo", vea únicamente sus clases.' }] : [])
    ]
  });
  // Acceso a sus datos personales (DNI, cuenta, tallas…), solo para la administración
  const frm = document.getElementById('frm');
  if (S.admin && id && frm) frm.insertAdjacentHTML('beforebegin', `<div class="lista">${fila({ href: `#/datos/${id}`, tit: 'Datos personales', det: 'DNI, cuenta, tallas, emergencia', iconoHtml: `<span class="ini">${ico('llave', 18)}</span>`, der: '<span class="chip oro">Solo admin</span>' })}</div>`);
}

/* ---------- eventos ---------- */
/* ---------- Escaleta de la gala de Navidad (orden de salida) ----------
   Solo la ven la administración y quien tenga el permiso "Escaleta de la gala" (Equipo y permisos).
   Los números son los de cada pista (no hay 7 y el 11 sale antes que el 10). Entre número y número hay
   unos 10 s de cruce: no salen en la lista, pero se suman al total de arriba. */
const ESCALETA = {
  titulo: 'Escaleta gala de Navidad', cruce: 10,
  numeros: [
    { n: 1, voz: 1, p: ['Voz en off', '*Opening', ''], d: '1:06', a: ['Sala a oscuras, cenital azul al centro', 'Pista 1 entera', 'Telón cerrado'] },
    { n: 2, p: ['Conchy', '*Sia', 'Actuación'], d: '2:48', a: ['Foco blanco solo a Conchy', 'Micro inalámbrico abierto', 'Conchy entra por la izquierda'] },
    { n: 3, voz: 1, p: ['Voz en off', '*Duende', 'Polvo mágico'], d: '0:46', a: ['Luces apagadas y un foco que juega con el público o el escenario', 'Pista de la voz en off', 'Escenario vacío'] },
    { n: 4, p: ['Mixdance', '*Oh Santa', 'Navidad'], d: '3:32', a: ['Luces cálidas', 'Pista entera', 'Entran con la música'] },
    { n: 5, p: ['Comercial', '*She did it again', 'Silvia'], d: '3:03', a: ['Luces de colores (música movida)', 'Pista 5', 'Entran al escenario y se lanza la música'] },
    { n: 6, p: ['Ana', '*Law Hobna Ghalta', 'Actuación'], d: '3:07', a: ['Luces rojas y blancas', 'Pista entera', 'Se coloca y entra la música'] },
    { n: 8, voz: 1, p: ['Voz en off', '*Duende', 'Regalos'], d: '0:45', a: ['Luces apagadas y un foco que juega con el público o el escenario', 'Pista de la voz en off', 'Escenario vacío'] },
    { n: 9, p: ['Stardance', '*Navidad', 'Conchy'], d: '2:03', a: ['Luces cálidas: blanco, rojo y amarillo', 'Pista 9', 'Entran las niñas y, cuando están colocadas, se lanza la música'] },
    { n: 11, p: ['Mixdance', '*Pa ti toa', 'Ana'], d: '2:26', a: ['Luces de colores', 'Pista entera', 'Se colocan y entra la música'] },
    { n: 10, p: ['Silvia', '*Baila', 'Actuación'], d: '1:13', a: ['Luces de colores', 'Pista 10', 'Entra Silvia y, cuando está colocada, se lanza la música'] },
    { n: 12, voz: 1, p: ['Voz en off', '*Duende', 'Estrella mágica'], d: '1:02', a: ['Luces apagadas y un foco que juega con el público o el escenario', 'Pista de la voz en off', 'Escenario vacío'] },
    { n: 13, p: ['Comercial', '*Last Christmas', 'Navidad'], d: '3:24', a: ['Luces cálidas: amarillo, rojo y blanco', 'Pista 13', 'Entran al escenario y se lanza la música'] },
    { n: 14, p: ['Stardance', '*No Navidad', 'Conchy'], d: '3:16', a: ['Luces de colores (música movida)', 'Pista 14', 'Entran las niñas y, cuando están colocadas, se lanza la música'] },
    // Cierre: tiempo estimado (≈5 + 5 min, lo dijo Raúl el 18-dic). No se suma al show: sale aparte
    { n: 15, fin: 1, p: ['Final show', '*Entrega de premios', 'Todos al escenario'], d: '5:00', a: ['Luces todas encendidas', 'Música ambiente de fondo', 'Todos en el escenario'] },
    { n: 16, fin: 1, p: ['Despedida', '*Foto final', 'Recogida alumnas/os'], d: '5:00', a: ['Luces todas encendidas', 'Música ambiente de fondo', 'Todos en el escenario'] }
  ]
};
function datosEscaleta() {
  const seg = (t) => { const [m, x] = t.split(':').map(Number); return m * 60 + x; };
  const mmss = (t) => Math.floor(t / 60) + ':' + pad(t % 60);
  const minSeg = (t) => `${Math.floor(t / 60)} min` + (t % 60 ? ` ${t % 60} s` : '');
  let acc = 0;
  const l = ESCALETA.numeros;
  const filas = l.map((x, k) => { const r = { ...x, entra: x.d || !(l[k - 1] && l[k - 1].fin) ? mmss(acc) : '—' }; if (x.d) acc += seg(x.d); return r; });
  const con = filas.filter((x) => !x.fin), cruces = (con.length - 1) * ESCALETA.cruce;
  const show = con.reduce((a, x) => a + seg(x.d), 0), fin = filas.filter((x) => x.fin).reduce((a, x) => a + seg(x.d), 0);
  const voces = con.filter((x) => x.voz).length;
  return { filas, total: minSeg(show + cruces), musica: minSeg(show), cruces: minSeg(cruces), cierre: minSeg(fin), nCruces: con.length - 1, voces, actuaciones: con.length - voces, nNumeros: con.length };
}
function htmlFilasEscaleta(d, notas = false) {
  // Cada parte con su punto pegado detrás (así el punto nunca empieza una línea en el móvil)
  const ult = (p) => p.reduce((k, t, i) => t !== '' ? i : k, -1);
  const parte = (t, i, p) => t === '' ? '<u class="vacia"></u>' : `<u>${t[0] === '*' ? `<b>${esc(t.slice(1))}</b>` : esc(t)}${i < ult(p) ? '<i> ·</i>' : ''}</u>`;
  return `<div class="esc-cols"><span>Nº</span><span>Número</span><span>Entra</span><span>Dura</span></div>
    <ol class="esc-lista">${d.filas.map((x) => `<li class="${x.voz ? 'voz' : x.fin ? 'fin' : ''}"><span class="esc-n">${x.n}</span><span class="esc-txt">${x.p.map(parte).join(' ')}</span><span class="esc-t esc-ini">${x.entra}</span><span class="esc-t esc-dur">${x.fin ? '≈' : ''}${x.d || '—'}</span></li>${notas ? `<li class="esc-notas">${['Luces', 'Sonido', 'Escenario'].map((t, i) => `<div><b>${t}</b><span>${esc((x.a || [])[i] || '—')}</span></div>`).join('')}</li>` : ''}`).join('')}</ol>
    <div class="esc-ley"><span><i class="esc-sw l"></i>Voz en off</span><span><i class="esc-sw"></i>Actuación</span><span><i class="esc-sw f"></i>Cierre (tiempo estimado)</span><span>Entra = minuto en que empieza, desde el Opening y sin los cruces</span></div>`;
}
async function pantallaEscaleta(params) {
  if (!puedeVer('escaleta')) return sinPermiso();
  const d = datosEscaleta(), notas = params && params.get('v') === 'notas';
  pintar(cabecera('Escaleta', { volver: '#/eventos', sub: 'Gala de Navidad · orden de salida' }) + `<main class="cont esc">
    <div class="filtros">${[['', 'Solo el orden'], ['notas', 'Con anotaciones']].map(([k, t]) => `<button data-ir="#/escaleta${k ? '?v=' + k : ''}" class="${(k === 'notas') === notas ? 'on' : ''}">${t}</button>`).join('')}</div>
    <div class="esc-tot"><div><b>${d.total}</b><span>el show</span><em>+ ≈${d.cierre} final y despedida (estimado)</em></div><p>${d.nNumeros} números · ${d.actuaciones} actuaciones · ${d.voces} voces en off · final y despedida aparte<br>Show: ${d.musica} de números + ${d.cruces} de cruces (${d.nCruces} × ${ESCALETA.cruce} s)</p></div>
    ${htmlFilasEscaleta(d, notas)}
    <button class="btn pri ancho" id="esc-pdf">${ico('bajar')} Descargar PDF</button>
  </main>`, 'mas');
  document.getElementById('esc-pdf').onclick = () => imprimirEscaleta(d, notas);
}
function imprimirEscaleta(d, notas = false) {
  const div = document.createElement('div'); div.id = 'impresion'; div.className = 'esc-print';
  div.innerHTML = `<header class="im-cab"><img src="icons/logo.png" alt=""><div class="im-t"><div class="im-k">Academia Blackstars · Gala de Navidad</div><h1>${notas ? 'Escaleta con anotaciones' : 'Escaleta de la gala'}</h1><div class="im-s">${d.nNumeros} números · ${d.actuaciones} actuaciones · ${d.voces} voces en off · final y despedida aparte · ${d.musica} de números + ${d.cruces} de cruces (${d.nCruces} × ${ESCALETA.cruce} s)</div></div><div class="esc-im-tot"><b>${d.total}</b><span>el show</span><em>+ ≈${d.cierre} final y despedida</em></div></header>
    <div class="esc">${htmlFilasEscaleta(d, notas)}</div>`;
  document.getElementById('impresion')?.remove(); document.body.appendChild(div);
  const titulo = document.title; document.title = ESCALETA.titulo + (notas ? ' - con anotaciones' : '');   // nombre del PDF al guardarlo
  const fin = () => { document.title = titulo; div.remove(); window.removeEventListener('afterprint', fin); };
  window.addEventListener('afterprint', fin);
  const img = div.querySelector('img');
  const ir = () => setTimeout(() => window.print(), 50);
  img.complete ? ir() : (img.onload = img.onerror = ir);
}
async function pantallaEventos(params) {
  if (!puedeVer('eventos')) return sinPermiso();
  const f = params.get('f') || 'proximos', hoy = hoyISO();
  let r = sb.from('eventos').select('id,titulo,fecha,hora,lugar,inscripciones_evento(count)');
  r = f === 'proximos' ? r.gte('fecha', hoy).order('fecha') : r.lt('fecha', hoy).order('fecha', { ascending: false });
  const l = await q(r);
  pintar(cabecera('Eventos', { volver: volverDe('eventos'), sub: 'Talleres, shows y fiestas' }) + `<main class="cont">
    ${puedeVer('escaleta') ? `<a href="#/escaleta" class="mini-lista mini-cuotas esc-acceso"><span class="ico-caja">${ico('evento', 22)}</span><span class="ml-t"><b>Escaleta gala de Navidad</b><span>Orden de salida y tiempos</span></span>${ico('sig', 18)}</a>` : ''}
    <div class="filtros">${[['proximos', 'Próximos'], ['pasados', 'Pasados']].map(([k, t]) => `<button data-ir="#/eventos?f=${k}" class="${f === k ? 'on' : ''}">${t}</button>`).join('')}</div>
    <div class="lista">${l.map((e) => fila({ href: `#/evento/${e.id}`, ini: aFecha(e.fecha).getDate(), tit: e.titulo, det: esc([fechaCorta(e.fecha), hora(e.hora), e.lugar].filter(Boolean).join(' · ')),
      der: `<span class="chip mor">${e.inscripciones_evento && e.inscripciones_evento[0] ? e.inscripciones_evento[0].count : 0}</span>` })).join('') || vacio(f === 'proximos' ? 'No hay eventos próximos.' : 'No hay eventos pasados.')}</div>
  </main>`, 'mas', puedeEditar('eventos') ? '#/evento/nuevo' : null);
}
async function pantallaEvento(id) {
  if (!puedeVer('eventos')) return sinPermiso();
  const ed = puedeEditar('eventos'), ventas = {};
  // Todo a la vez (antes iba una cosa detrás de otra y el evento tardaba más de 2 s)
  const [e, ins, profs, coords0, optCoord, htmlVentas, movs, optProfs, optAlus, nombres, ob] = await Promise.all([
    // De la tabla, también la administración: la vista eventos_con_autor se hizo antes de añadir columnas (objetivo, cupón…)
    // y no las tiene. Quién lo registró sale igual con autorDe (usa los nombres del equipo).
    q(sb.from('eventos').select('*').eq('id', id).maybeSingle()),
    q(sb.from('inscripciones_evento').select('id,estado,alumnas(id,nombre,apellidos)').eq('evento_id', id)),
    q(sb.from('evento_profesoras').select('profesora_id,profesoras(nombre)').eq('evento_id', id)),
    hayCoordinadoras().then((ok) => ok ? leerCoordinadoras({ id }) : null),
    ed ? hayCoordinadoras().then((ok) => ok ? opcionesCoordinadoras() : []) : [],
    bloqueVentas(id, ventas),
    puedeVer('caja') ? intentar(() => leerCaja((r) => r.eq('evento_id', id).order('fecha').order('creado_en'))) : [],
    ed && puedeVer('profesoras') ? intentar(opcionesProfesoras) : [],
    ed && puedeVer('alumnas') ? intentar(opcionesAlumnas) : [],
    // Nombres de sus profesoras para quien no puede leer todas las fichas (migración 025; también en "Ver como")
    S.admin ? [] : intentar(() => q(sb.rpc('nombres_evento', { p_evento: id }))),
    leerObjetivo(id)   // objetivo extra (migración 028)
  ]);
  // Una profesora solo abre los eventos en los que está (como profesora o coordinadora)
  if (!e) return pintar(cabecera('Evento', { volver: '#/eventos' }) + `<main class="cont">${vacio('Este evento no es tuyo: solo lo ven quienes lo coordinan o dan clase en él, y la administración.')}</main>`, 'mas');
  const [coords, conTabla, cs] = await Promise.all([coords0 || leerCoordinadoras(e), hayCoordinadoras(), leerCanciones(e)]);   // cs: canciones (033)
  const nomProf = new Map((nombres || []).map((n) => [n.profesora_id, n.nombre]));
  [...coords, ...profs].forEach((x) => { if (!x.profesoras && nomProf.has(x.profesora_id)) x.profesoras = { nombre: nomProf.get(x.profesora_id) }; });
  [...coords, ...profs].forEach((x) => { if (x.profesora_id && x.profesoras) nomProf.set(x.profesora_id, x.profesoras.nombre); });
  const htmlCoord = `<div class="seccion">Coordinación${coords.length > 1 ? ` (${coords.length})` : ''}</div>
    <div class="lista">${coords.map((c) => fila({ href: `#/evento/${id}`, tit: nomCoord(c), det: c.principal ? 'Coordinadora principal' : 'También coordina',
      der: `<span class="chips">${c.principal ? '<span class="chip oro">Principal</span>' : ''}${ed && conTabla && !c.principal ? `<button class="chip mor" data-principal="${c.id}" style="border:0;cursor:pointer;min-height:32px">Hacer principal</button>` : ''}${ed && conTabla ? `<button class="chip no" data-quitar-coord="${c.id}" style="border:0;cursor:pointer;min-height:32px">Quitar</button>` : ''}</span>` })).join('') || vacio('Nadie coordina este evento todavía.')}</div>
    ${ed && conTabla ? `<div class="campo"><select id="addCoord">${opcionesCoordHtml(optCoord, '', coords, coords.length ? '+ Añadir otra coordinadora…' : '+ Elegir coordinadora principal…')}</select></div>` : ''}`;
  // Caja del evento: lo que se ha cobrado y gastado en él (quien ve la Caja), por clase
  let cajaEv = '';
  if (puedeVer('caja')) {
    const [i, o] = sumaCaja(movs);
    cajaEv = `<div class="seccion">Caja del evento</div>
      <div class="totales"><div><small>Ingresos</small><b class="in">${eur(i)}</b></div><div><small>Gastos</small><b class="out">${eur(o)}</b></div><div><small>Balance</small><b>${eur(i - o)}</b></div></div>
      ${movs.length ? (() => {
        const deCaja = new Map((ventas.res || []).filter((r) => r.caja_id).map((r) => [r.caja_id, r]));
        const ing = movs.filter((x) => x.tipo === 'ingreso'), gas = movs.filter((x) => x.tipo === 'gasto' && !esCambio(x));
        const tarjeta = (nombre, l, clase = '') => { const [a, b] = sumaCaja(l); return `<details class="caja-clase ${clase}"><summary class="cc-cab"><span><h3>${esc(nombre)}</h3><small>${l.length} movimiento${l.length === 1 ? '' : 's'}</small></span>
          <span class="cc-tot">${a ? `<b class="in">+${eur(a)}</b>` : ''}${b ? `<b class="out">−${eur(b)}</b>` : ''}</span><span class="cc-flecha">${ico('sig', 20)}</span></summary>
          <div class="cc-movs">${l.map((x) => movCaja(x, { conFecha: true, volver: `#/evento/${id}` })).join('')}</div></details>`; };
        return `<div class="lista">${porClase(ing, (x) => { const r = deCaja.get(x.id); return r ? claseDe(r.alumnas) : ''; }).map(([cl, l]) => tarjeta(cl, l)).join('')}${gas.length ? tarjeta('Gastos del evento', gas, 'apart') : ''}</div>`;
      })() : vacio('Aún no hay cobros ni gastos de este evento.')}
      ${puedeEditar('caja') ? `<a class="btn sec" href="#/caja/nuevo?tipo=gasto&apartado=evento&evento=${id}">${ico('mas')} Apuntar un gasto del evento</a>` : ''}`;
  }
  pintar(cabecera(e.titulo, { volver: '#/eventos', sub: capital(fechaLarga(e.fecha)) + (e.hora ? ' · ' + hora(e.hora) : '') }) + `<main class="cont">
    <div class="tarjeta"><dl class="datos-ev">
      <div><dt>Lugar</dt><dd>${esc(e.lugar || '—')}</dd></div><div><dt>Coordina</dt><dd>${esc(coords.length ? coords.map(nomCoord).join(', ') : '—')}</dd></div>
      ${e.precio_alumna != null ? `<div><dt>Precio</dt><dd>${eur(e.precio_alumna)}</dd></div>` : ''}${e.inscripcion_hasta ? `<div><dt>Inscripción hasta</dt><dd>${fechaCorta(e.inscripcion_hasta)}</dd></div>` : ''}
      ${e.descripcion ? `<div class="largo"><dt>Descripción</dt><dd>${conFormato(e.descripcion)}</dd></div>` : ''}${e.normas ? `<div class="largo"><dt>Normas</dt><dd>${conFormato(e.normas)}</dd></div>` : ''}${e.condiciones ? `<div class="largo"><dt>Condiciones</dt><dd>${conFormato(e.condiciones)}</dd></div>` : ''}
    </dl></div>
    ${ed ? `<a class="btn sec" href="#/evento/${id}/editar">${ico('lapiz')} Editar evento</a>` : ''}
    ${bloqueCanciones(e, cs, nomProf, [...profs, ...coords].map((x) => x.profesora_id).filter(Boolean))}
    ${bloqueObjetivo(e, ob, nomProf)}
    ${htmlCoord}
    ${e.con_ventas === false ? '' : htmlVentas}
    ${cajaEv}
    <div class="seccion">Profesoras (${profs.length})</div>
    <div class="lista">${profs.map((p) => fila({ href: `#/evento/${id}`, tit: p.profesoras ? p.profesoras.nombre : '—', der: ed ? `<button class="chip no" data-quitar-prof="${p.profesora_id}" style="border:0;cursor:pointer;min-height:32px">Quitar</button>` : '' })).join('') || vacio('Sin profesoras asignadas.')}</div>
    ${ed && puedeVer('profesoras') ? `<div class="campo"><select id="addProf"><option value="">+ Añadir profesora…</option>${optProfs.filter(([pid]) => !profs.some((p) => p.profesora_id === pid)).map(([v, t]) => `<option value="${v}">${esc(t)}</option>`).join('')}</select></div>` : ''}
    <div class="seccion">Alumnas inscritas (${ins.filter((i) => i.estado === 'inscrita').length})</div>
    <div class="lista">${ins.map((i) => fila({ href: i.alumnas ? `#/alumna/${i.alumnas.id}` : `#/evento/${id}`, tit: i.alumnas ? nomAlumna(i.alumnas) : 'Alumna de otra clase', der: i.estado === 'inscrita' ? (ed ? `<button class="chip ok" data-cancelar="${i.id}" style="border:0;cursor:pointer;min-height:32px">Inscrita</button>` : '<span class="chip ok">Inscrita</span>') : '<span class="chip gris">Cancelada</span>' })).join('') || vacio('Nadie inscrita todavía.')}</div>
    ${ed && puedeVer('alumnas') ? `<div class="campo"><select id="addAlu"><option value="">+ Inscribir alumna…</option>${optAlus.filter(([aid]) => !ins.some((i) => i.alumnas && i.alumnas.id === aid)).map(([v, t]) => `<option value="${v}">${esc(t)}</option>`).join('')}</select></div>` : ''}
    ${autorDe(e)}
  </main>`, 'mas');
  activarCobros(); activarListasVenta(e, ventas); activarObjetivo(id); activarCanciones(e, cs, nomProf);
  const sp = document.getElementById('addProf');
  if (sp) sp.onchange = async () => { if (!sp.value) return; try { await q(sb.from('evento_profesoras').insert({ evento_id: id, profesora_id: sp.value })); router(); } catch (er) { aviso(traducirError(er), true); } };
  const sc = document.getElementById('addCoord');
  if (sc) sc.onchange = async () => {
    const quien = elegidaCoord(sc.value); sc.value = '';
    if (!quien) return;
    try { await q(sb.from('evento_coordinadoras').insert({ evento_id: id, ...quien, principal: !coords.some((c) => c.principal) })); router(); } catch (er) { aviso(traducirError(er), true); }
  };
  $app.querySelectorAll('[data-principal]').forEach((b) => b.onclick = async (ev) => { ev.preventDefault(); ev.stopPropagation();
    try { await q(sb.from('evento_coordinadoras').update({ principal: false }).eq('evento_id', id).eq('principal', true));
      await q(sb.from('evento_coordinadoras').update({ principal: true }).eq('id', b.dataset.principal)); router(); } catch (er) { aviso(traducirError(er), true); } });
  $app.querySelectorAll('[data-quitar-coord]').forEach((b) => b.onclick = async (ev) => { ev.preventDefault(); ev.stopPropagation();
    const c = coords.find((x) => x.id === b.dataset.quitarCoord);
    if (!confirm(`¿Quitar a ${c ? nomCoord(c) : 'esta persona'} de la coordinación?`)) return;
    try {
      await q(sb.from('evento_coordinadoras').delete().eq('id', b.dataset.quitarCoord));
      // Si se quita la principal, pasa a serlo la siguiente
      const sig = c && c.principal ? coords.find((x) => x.id !== c.id) : null;
      if (sig) await q(sb.from('evento_coordinadoras').update({ principal: true }).eq('id', sig.id));
      router();
    } catch (er) { aviso(traducirError(er), true); } });
  const sa = document.getElementById('addAlu');
  if (sa) sa.onchange = async () => { if (!sa.value) return; try { await q(sb.from('inscripciones_evento').insert({ evento_id: id, alumna_id: sa.value })); router(); } catch (er) { aviso(traducirError(er), true); } };
  $app.querySelectorAll('[data-quitar-prof]').forEach((b) => b.onclick = async (ev) => { ev.preventDefault(); ev.stopPropagation();
    try { await q(sb.from('evento_profesoras').delete().eq('evento_id', id).eq('profesora_id', b.dataset.quitarProf)); router(); } catch (er) { aviso(traducirError(er), true); } });
  $app.querySelectorAll('[data-cancelar]').forEach((b) => b.onclick = async (ev) => { ev.preventDefault(); ev.stopPropagation();
    if (!confirm('¿Cancelar la inscripción de esta alumna?')) return;
    try { await q(sb.from('inscripciones_evento').update({ estado: 'cancelada' }).eq('id', b.dataset.cancelar)); router(); } catch (er) { aviso(traducirError(er), true); } });
}
/* ---------- objetivo extra de un evento ----------
   Las profesoras apuntan en el evento a las niñas interesadas (nombre, tutor/a y teléfono). Si una se inscribe después
   en una clase, cuenta para su profesora, que gana el plus del evento. Lo valida el servidor al inscribirla (migración 028). */
async function hayObjetivo() {   // ¿está pegada la migración 028?
  if (S.objetivoOk == null) { const { error } = await sb.from('evento_codigos').select('evento_id').limit(1); S.objetivoOk = !error; }
  return S.objetivoOk;
}
// Cupón de la familia (migración 029): «5 € de descuento en la cuota de noviembre»
const mesCupon = (e) => e.cupon_mes ? aFecha(e.cupon_mes).toLocaleDateString('es-ES', { month: 'long' }) : '';
const hayCupon = (e) => +e.cupon_euros > 0 && !!e.cupon_mes;
const gestionaObjetivo = () => S.admin || (puedeEditar('eventos') && !(S.permisos.eventos && S.permisos.eventos.solo_propias));
// Código a partir del nombre de pila: CONCHY, ANA… (sin tildes ni espacios)
const codigoDe = (nombre) => String(nombre || '').trim().split(/\s+/)[0].normalize('NFD').replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, 16) || 'PROFE';
async function leerObjetivo(id) {
  if (!(await hayObjetivo())) return null;
  const [codigos, ints, yo] = await Promise.all([
    intentar(() => q(sb.from('evento_codigos').select('profesora_id,codigo').eq('evento_id', id))),
    intentar(() => q(sb.from('evento_interesadas').select('*').eq('evento_id', id).order('creado_en'))),
    S.admin ? null : miProfesora()
  ]);
  return { codigos, ints, yo: yo && yo.id };
}
function bloqueObjetivo(e, ob, nomProf) {
  if (!ob) return '';
  const id = e.id, gest = gestionaObjetivo(), euros = +e.objetivo_euros || 0;
  if (!euros) return gest ? `<a class="btn sec" href="#/evento/${id}/objetivo">${ico('trofeo')} Añadir objetivo extra para las profesoras</a>` : '';
  const nom = (pid) => nomProf.get(pid) || '—';
  const deProf = (pid) => ob.ints.filter((i) => i.profesora_id === pid);
  const enClase = (l) => l.filter((i) => i.validada_en);
  const tel = (i) => [i.tutor_nombre, i.telefono].filter(Boolean).join(' · ');
  const chip = (i) => i.caja_id ? `<span class="chip ok">Pagado · ${eur(euros)}</span>` : i.validada_en ? `<span class="chip ok">En clase · +${eur(euros)}</span>` : '<span class="chip gris">Pendiente</span>';
  // Mensaje de WhatsApp con el código de la profesora (y el cupón, si lo hay)
  const mensaje = (pid, codigo) => { const pila = nom(pid).split(' ')[0]; return hayCupon(e)
    ? `¡Hola! Soy ${pila}, profesora de la Academia Blackstars. Si tu peque se apunta a clase en ${mesCupon(e)}, di este código en la escuela y tendrá ${eur(e.cupon_euros)} de descuento en la cuota de ${mesCupon(e)}: ${codigo}`
    : `¡Hola! Soy ${pila}, profesora de la Academia Blackstars. Si tu peque se apunta a clase, di este código en la escuela: ${codigo}`; };
  // Invitación a clase de prueba gratis, de parte de la academia, con el nombre de la niña y el código de su profesora
  const invitacion = (i, codigo) => { const pila = nom(i.profesora_id).split(' ')[0], nina = String(i.nombre || '').trim().split(/\s+/)[0];
    return `¡Muy buenas! Somos la Academia Blackstars y estamos encantados de saludarte ⭐\n\nComo estuviste hablando con nuestra profesora ${pila}, te hemos guardado un código exclusivo solo para ${nina ? '*' + nina + '*' : 'ti'}: *${codigo}*\n\nVen a probar una clase GRATIS y, si te apuntas, di el código en la escuela ${hayCupon(e) ? `para canjear tu descuento de ${eur(e.cupon_euros)} en la cuota` : 'para que sepamos que vienes de su parte'}.\n\n¡Te esperamos! Únete a Blackstars 💜`; };
  const codDe = (pid) => (ob.codigos.find((c) => c.profesora_id === pid) || {}).codigo;
  // Botón para mandar el código por WhatsApp al teléfono de esa interesada
  const waInt = (i) => { const t = String(i.telefono || '').replace(/\D/g, '').replace(/^(?!34)(\d{9})$/, '34$1'), cod = codDe(i.profesora_id);
    return !i.validada_en && t && cod ? `<button class="obj-wa-btn" data-wa="https://wa.me/${t}?text=${encodeURIComponent(invitacion(i, cod))}" aria-label="Enviar invitación a clase gratis por WhatsApp a ${esc(i.tutor_nombre || i.nombre)}">${ico('wa', 18)} Invitar</button>` : ''; };
  const filaInt = (i, editable) => fila({ href: editable && !i.validada_en ? `#/interesada/${i.id}` : `#/evento/${id}`, tit: i.nombre, det: esc(tel(i) + (i.nota ? ' · ' + i.nota : '') + (i.cupon_caja_id ? ` · cupón usado (−${eur(e.cupon_euros)})` : '')), der: `<span class="obj-der">${chip(i)}${waInt(i)}</span>` });
  const mio = ob.yo && ob.codigos.find((c) => c.profesora_id === ob.yo);
  // Lo que ve cada profesora: su código, el cupón de la familia, el WhatsApp y lo que lleva (la administración lo ve igual dentro de cada profesora)
  const tarjetaProfe = (pid, codigo, suya) => {
    const l = deProf(pid), v = enClase(l), pila = nom(pid).split(' ')[0], msg = mensaje(pid, codigo);
    return `<div class="obj-ev"><div class="obj-et">${ico('trofeo', 18)} ${suya ? 'Tu objetivo extra' : 'Lo que ve ' + esc(pila)}</div><h3>${eur(euros)} por cada alumna que se apunte a clase</h3>
      ${suya ? `<p>Apunta a las niñas interesadas. Cuando una se inscriba en una clase de la escuela, se valida sola y ganas ${eur(euros)}.</p>` : ''}
      <div class="obj-codigo"><small>${suya ? 'Tu código' : 'Su código'}</small><b style="font-size:${Math.min(32, Math.floor(230 / (String(codigo).length * 0.9)))}px">${esc(codigo)}</b></div>
      ${hayCupon(e) ? `<div class="obj-cupon"><div class="obj-et">${ico('euro', 16)} Regalo para la familia</div><b>${eur(e.cupon_euros)} de descuento en la cuota de ${mesCupon(e)}</b><span>Si la niña se apunta a clase en ${mesCupon(e)} diciendo ${suya ? 'tu' : 'su'} código.</span></div>` : ''}
      ${suya ? `<a class="btn verde ancho" target="_blank" rel="noopener" href="https://wa.me/?text=${encodeURIComponent(msg)}">${ico('wa')} Enviar mi código por WhatsApp</a>`
        : `<details class="obj-wa"><summary>${ico('wa', 18)} Mensaje de WhatsApp que manda</summary><p>${esc(msg)}</p></details>`}
      <div class="totales"><div><small>Interesadas</small><b>${l.length}</b></div><div><small>En clase</small><b>${v.length}</b></div><div><small>${suya ? 'Ganado' : 'Ha ganado'}</small><b class="in">${eur(v.length * euros)}</b></div></div></div>`;
  };
  // La profesora: su código, lo que lleva y sus interesadas
  if (mio && !gest) {
    const l = deProf(ob.yo);
    return `${tarjetaProfe(ob.yo, mio.codigo, true)}
      <a class="btn pri" href="#/interesada/nueva?evento=${id}">${ico('mas')} Apuntar niña interesada</a>
      <div class="seccion">Tus interesadas (${l.length})</div>
      <div class="lista">${l.map((i) => filaInt(i, true)).join('') || vacio('Todavía no has apuntado a nadie.')}</div>
      ${l.some((i) => !i.validada_en) ? '<p class="nota">Pulsa una pendiente para corregir sus datos o borrarla.</p>' : ''}`;
  }
  if (!gest && !(S.permisos.eventos && !S.permisos.eventos.solo_propias)) return '';
  // Administración y gestión: todas las profesoras con código
  const v = enClase(ob.ints), porPagar = v.filter((i) => !i.caja_id).length;
  const pagaCaja = gest && puedeEditar('caja');
  const tarjetas = ob.codigos.slice().sort((a, b) => enClase(deProf(b.profesora_id)).length - enClase(deProf(a.profesora_id)).length || nom(a.profesora_id).localeCompare(nom(b.profesora_id), 'es')).map((c) => {
    const l = deProf(c.profesora_id), vc = enClase(l), debe = vc.filter((i) => !i.caja_id).length;
    return `<details class="caja-clase obj-prof"><summary class="cc-cab"><span><h3>${esc(nom(c.profesora_id))}</h3><small><span class="obj-chip">${esc(c.codigo)}</span> · ${l.length} interesada${l.length === 1 ? '' : 's'} · ${vc.length} en clase</small></span>
      <span class="cc-tot"><b class="${debe ? 'out' : ''}">${eur(vc.length * euros)}</b></span><span class="cc-flecha">${ico('sig', 20)}</span></summary>
      <div class="cc-movs obj-dentro">${tarjetaProfe(c.profesora_id, c.codigo, false)}
      <details class="obj-sub"${l.length ? ' open' : ''}><summary>Sus interesadas (${l.length})<span class="cc-flecha">${ico('sig', 18)}</span></summary><div class="lista">${l.map((i) => filaInt(i, gest)).join('') || vacio('Aún no ha apuntado a nadie.')}</div></details>
      ${debe && pagaCaja ? `<div class="obj-pagar"><button class="vt-cobrar" data-obj-pagar="${c.profesora_id}">Pagar ${eur(debe * euros)} a ${esc(nom(c.profesora_id).split(' ')[0])}</button>
        <div class="vt-metodos" id="op-${c.profesora_id}" hidden>${METODOS.map(([k, t]) => `<button data-obj-metodo="${k}" data-prof="${c.profesora_id}">${t}</button>`).join('')}</div></div>` : ''}</div></details>`;
  }).join('');
  return `<div class="obj-ev"><div class="obj-et">${ico('trofeo', 18)} Objetivo extra</div><h3>${eur(euros)} por cada alumna que se apunte a clase</h3>
      <p>Cuentan las niñas interesadas que apuntan las profesoras en el evento y que luego se inscriben en una clase.</p>
      ${hayCupon(e) ? (() => { const usados = ob.ints.filter((i) => i.cupon_caja_id).length; return `<div class="obj-cupon"><div class="obj-et">${ico('euro', 16)} Cupón para la familia</div><b>${eur(e.cupon_euros)} de descuento en la cuota de ${mesCupon(e)}</b><span>Usados: ${usados} · descontado: ${eur(usados * e.cupon_euros)}</span></div>`; })() : ''}
      <div class="totales"><div><small>Interesadas</small><b>${ob.ints.length}</b></div><div><small>En clase</small><b>${v.length}</b></div><div><small>Por pagar</small><b class="${porPagar ? 'out' : ''}">${eur(porPagar * euros)}</b></div></div></div>
    <div class="lista">${tarjetas || vacio('Ninguna profesora tiene código todavía.')}</div>
    ${gest ? `<a class="btn sec" href="#/interesada/nueva?evento=${id}">${ico('mas')} Apuntar niña interesada</a><a class="btn sec" href="#/evento/${id}/objetivo">${ico('lapiz')} Cambiar objetivo o códigos</a>` : ''}`;
}
function activarObjetivo(id) {
  // El botón de WhatsApp va dentro de la fila (que es un enlace): abre WhatsApp sin abrir la ficha
  $app.querySelectorAll('[data-wa]').forEach((b) => b.onclick = (ev) => { ev.preventDefault(); ev.stopPropagation(); window.open(b.dataset.wa, '_blank', 'noopener'); });
  $app.querySelectorAll('[data-obj-pagar]').forEach((b) => b.onclick = () => { const m = document.getElementById('op-' + b.dataset.objPagar); m.hidden = !m.hidden; });
  $app.querySelectorAll('[data-obj-metodo]').forEach((b) => b.onclick = async () => {
    b.disabled = true;
    try { await q(sb.rpc('pagar_objetivo', { p_evento: id, p_profesora: b.dataset.prof, p_metodo: b.dataset.objMetodo })); aviso('Pagado: está en la caja del evento como gasto'); router(); }
    catch (e) { aviso(traducirError(e), true); b.disabled = false; }
  });
}
/* ---------- canciones de las profesoras en un evento (migración 033) ----------
   En los eventos con la casilla «Las profesoras ponen sus canciones», cada profesora apunta las suyas: título, artista,
   duración, su orden de preferencia (1, 2, 3…) y el archivo de música. Ella ve y cambia solo las suyas;
   la administración ve las de todas, las escucha y las descarga (una a una o todas en un ZIP). */
async function hayCanciones() {   // ¿está pegada la migración 033?
  if (S.cancionesOk == null) { const { error } = await sb.from('evento_canciones').select('id').limit(1); S.cancionesOk = !error; }
  return S.cancionesOk;
}
const gestionaCanciones = () => S.admin || (puedeEditar('eventos') && !(S.permisos.eventos && S.permisos.eventos.solo_propias));
const durTxt = (s) => s == null ? '—' : `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;
const mbTxt = (b) => (b / 1048576).toLocaleString('es-ES', { maximumFractionDigits: b < 10485760 ? 1 : 0 }) + ' MB';
const sumaDur = (l) => l.reduce((t, c) => t + (+c.duracion_seg || 0), 0);
// Nombre con el que se guarda en el móvil: «Conchy 1 - Star Music.mp3»
const nombreCancion = (c, nom) => `${String(nom || '').trim().split(/\s+/)[0]} ${c.orden} - ${c.titulo}`.replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim()
  + '.' + ((c.archivo_nombre || c.archivo || '').split('.').pop() || 'mp3').toLowerCase().replace(/[^a-z0-9]/g, '');
async function leerCanciones(e) {
  if (!e.con_canciones || !(await hayCanciones())) return null;
  const [l, yo] = await Promise.all([
    intentar(() => q(sb.from('evento_canciones').select('*').eq('evento_id', e.id).order('orden').order('creado_en'))),
    gestionaCanciones() ? null : miProfesora()
  ]);
  return { l, yo: yo && yo.id };
}
function bloqueCanciones(e, cs, nomProf, profsEv) {
  if (!('con_canciones' in e)) return '';
  const gest = gestionaCanciones();
  if (!cs) return gest && S.cancionesOk !== false ? `<button class="btn sec" data-can-activar>${ico('nota')} Pedir canciones a las profesoras</button>` : '';
  const nom = (pid) => nomProf.get(pid) || '—';
  const de = (pid) => cs.l.filter((c) => c.profesora_id === pid).sort((a, b) => a.orden - b.orden);
  const filaCan = (c, i, n, modo) => `<div class="can">${modo === 'suya' ? `<a class="can-ir" href="#/cancion/${c.id}" aria-label="Cambiar ${esc(c.titulo)}">` : '<span class="can-ir">'}
      <span class="num">${c.orden}</span><span class="txt"><span class="tit">${esc(c.titulo)}</span><span class="det">${c.archivo ? esc(c.artista || 'Archivo subido') : '<span class="can-sin">Sin archivo todavía</span>'}</span></span>
      <span class="dur">${durTxt(c.duracion_seg)}</span>${modo === 'suya' ? '</a>' : '</span>'}
    ${c.archivo ? `<button class="can-play" data-can-play="${c.id}" aria-label="Escuchar ${esc(c.titulo)}">${ico('play', 18)}</button>` : ''}
    ${modo === 'todas' && c.archivo ? `<button class="can-bajar" data-can-bajar="${c.id}" aria-label="Descargar ${esc(c.titulo)}">${ico('bajar', 20)}</button>` : ''}
    ${modo === 'suya' ? `<span class="can-flechas"><button data-can-mover="${c.id}" data-dir="-1" ${i === 0 ? 'disabled' : ''} aria-label="Subir">${ico('arriba', 18)}</button><button data-can-mover="${c.id}" data-dir="1" ${i === n - 1 ? 'disabled' : ''} aria-label="Bajar">${ico('abajo', 18)}</button></span>` : ''}</div>`;
  // La profesora: solo las suyas
  if (!gest) {
    if (!cs.yo) return '';
    const l = de(cs.yo);
    return `<div class="can-ev"><div class="can-et">${ico('nota', 18)} Tus canciones para ${esc(e.titulo)}</div>
      <p>Sube el archivo de cada canción y ponlas en el orden en que te gustaría que salieran. El 1 es la que más quieres.</p>
      ${l.length ? `<div class="lista">${l.map((c, i) => filaCan(c, i, l.length, 'suya')).join('')}</div>
      <div class="can-tot"><span>${ico('reloj', 18)} ${l.length} canci${l.length === 1 ? 'ón' : 'ones'}</span><b>${durTxt(sumaDur(l))}</b></div>` : vacio('Todavía no has puesto ninguna canción.')}
      <a class="btn pri ancho" href="#/cancion/nueva?evento=${e.id}">${ico('mas')} Añadir canción</a>
      ${l.length ? '<p class="can-ayuda">▶ para escucharla. Con las flechas cambias el orden. Toca una canción para cambiarla o borrarla.</p>' : ''}</div>`;
  }
  // La administración: las de todas las profesoras del evento (y las de quien ya no esté en él pero las puso)
  const pids = [];
  [...profsEv, ...cs.l.map((c) => c.profesora_id)].forEach((pid) => { if (pid && !pids.includes(pid)) pids.push(pid); });
  const faltan = pids.filter((pid) => !de(pid).length);
  const conArchivo = cs.l.filter((c) => c.archivo), bytes = cs.l.reduce((t, c) => t + (+c.archivo_bytes || 0), 0);
  const cajon = (pid) => {
    const l = de(pid), sin = l.filter((c) => !c.archivo).length;
    if (!l.length) return `<div class="caja-clase otros"><div class="cc-cab"><span><h3>${esc(nom(pid))}</h3><small>Aún no ha puesto canciones</small></span><span class="chip no">Falta</span></div></div>`;
    return `<details class="caja-clase can-prof" open><summary class="cc-cab"><span><h3>${esc(nom(pid))}</h3><small>${l.length} canci${l.length === 1 ? 'ón' : 'ones'} · ${durTxt(sumaDur(l))}${sin ? ` · ${sin} sin archivo` : ''}</small></span><span class="cc-flecha">${ico('sig', 20)}</span></summary>
      <div class="cc-movs"><div class="lista">${l.map((c, i) => filaCan(c, i, l.length, 'todas')).join('')}</div></div></details>`;
  };
  return `<div class="can-ev"><div class="can-et">${ico('nota', 18)} Canciones de las profesoras</div>
      <div class="totales"><div><small>Canciones</small><b>${cs.l.length}</b></div><div><small>Duración</small><b>${durTxt(sumaDur(cs.l))}</b></div><div><small>Faltan</small><b class="${faltan.length ? 'out' : 'in'}">${faltan.length}</b></div></div>
      ${conArchivo.length ? `<button class="btn verde ancho" data-can-todas>${ico('bajar')} Descargar todas (${conArchivo.length} archivo${conArchivo.length === 1 ? '' : 's'})</button>` : ''}
      <div class="lista">${pids.map(cajon).join('') || vacio('Este evento no tiene profesoras. Añádelas abajo, en Profesoras.')}</div>
      ${bytes ? `<div class="can-espacio"><span>Las canciones ocupan ${mbTxt(bytes)}. El plan gratis tiene 1 GB para todos los archivos de la app.</span><div class="can-barra"><i style="width:${Math.min(100, Math.max(2, bytes / 10737418.24)).toFixed(1)}%"></i></div></div>` : ''}
    </div>
    ${cs.l.length ? `<button class="btn sec" data-can-copiar>${ico('copiar')} Copiar la lista para WhatsApp</button>` : ''}
    ${conArchivo.length && S.admin ? `<button class="btn peligro" data-can-borrar-archivos>${ico('papelera')} Borrar los archivos de música (tras la gala)</button>` : ''}`;
}
// Reproductor: uno solo para toda la app; tocar la misma canción la para
let audioCan = null;
async function tocarCancion(b, c) {
  if (audioCan && audioCan.dataset.id === c.id) { audioCan.pause(); audioCan = null; b.innerHTML = ico('play', 18); b.classList.remove('on'); return; }
  if (audioCan) { audioCan.pause(); document.querySelectorAll('[data-can-play].on').forEach((x) => { x.classList.remove('on'); x.innerHTML = ico('play', 18); }); }
  try {
    const { data, error } = await sb.storage.from('canciones').createSignedUrl(c.archivo, 3600); if (error) throw error;
    audioCan = new Audio(data.signedUrl); audioCan.dataset.id = c.id;
    const fin = () => { b.classList.remove('on'); b.innerHTML = ico('play', 18); if (audioCan && audioCan.dataset.id === c.id) audioCan = null; };
    audioCan.onended = fin; audioCan.onerror = () => { fin(); aviso('No se pudo reproducir este archivo. Prueba a descargarlo.', true); };
    b.classList.add('on'); b.innerHTML = ico('pausa', 18);
    await audioCan.play();
  } catch (e) { b.classList.remove('on'); b.innerHTML = ico('play', 18); aviso(traducirError(e), true); }
}
addEventListener('hashchange', () => { if (audioCan) { audioCan.pause(); audioCan = null; } });
// Guardar un archivo en el móvil con su nombre
function guardarArchivo(blob, nombre) {
  const url = URL.createObjectURL(blob), a = document.createElement('a');
  a.href = url; a.download = nombre; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
let cargaZip = null;
const cargarZip = () => cargaZip || (cargaZip = new Promise((ok, mal) => {
  const s = document.createElement('script'); s.src = 'vendor/jszip.min.js';
  s.onload = () => ok(window.JSZip); s.onerror = () => { cargaZip = null; mal(new Error('No se pudo preparar la descarga. Revisa la conexión.')); };
  document.head.appendChild(s);
}));
// Vuelve a numerar 1, 2, 3… las canciones de una profesora en el orden dado (solo guarda las que cambian)
async function renumerarCanciones(lista) {
  await Promise.all(lista.map((c, i) => c.orden === i + 1 ? null : q(sb.from('evento_canciones').update({ orden: i + 1 }).eq('id', c.id))));
}
function activarCanciones(e, cs, nomProf) {
  const id = e.id, porId = (cid) => cs && cs.l.find((c) => c.id === cid);
  const act = $app.querySelector('[data-can-activar]');
  if (act) act.onclick = async () => {
    if (!confirm('¿Pedir canciones a las profesoras de este evento? Cada una podrá subir las suyas y ponerlas en orden.')) return;
    try { await q(sb.from('eventos').update({ con_canciones: true }).eq('id', id)); aviso('Listo: ya pueden poner sus canciones'); router(); } catch (er) { aviso(traducirError(er), true); }
  };
  if (!cs) return;
  $app.querySelectorAll('[data-can-play]').forEach((b) => b.onclick = (ev) => { ev.preventDefault(); ev.stopPropagation(); const c = porId(b.dataset.canPlay); if (c) tocarCancion(b, c); });
  $app.querySelectorAll('[data-can-bajar]').forEach((b) => b.onclick = async () => {
    const c = porId(b.dataset.canBajar); if (!c) return;
    b.disabled = true;
    try { const { data, error } = await sb.storage.from('canciones').download(c.archivo); if (error) throw error; guardarArchivo(data, nombreCancion(c, nomProf.get(c.profesora_id))); }
    catch (er) { aviso(traducirError(er), true); }
    b.disabled = false;
  });
  const todas = $app.querySelector('[data-can-todas]');
  if (todas) todas.onclick = async () => {
    const l = cs.l.filter((c) => c.archivo), txt = todas.innerHTML;
    todas.disabled = true;
    try {
      const JSZip = await cargarZip(), zip = new JSZip();
      for (let i = 0; i < l.length; i++) {
        todas.textContent = `Descargando ${i + 1} de ${l.length}…`;
        const { data, error } = await sb.storage.from('canciones').download(l[i].archivo); if (error) throw error;
        zip.file(nombreCancion(l[i], nomProf.get(l[i].profesora_id)), data);
      }
      todas.textContent = 'Preparando el archivo…';
      // Sin comprimir: la música ya va comprimida y así tarda menos
      guardarArchivo(await zip.generateAsync({ type: 'blob', compression: 'STORE' }), `Canciones ${e.titulo}.zip`.replace(/[\\/:*?"<>|]+/g, ' '));
      aviso('Descargadas: están en un archivo ZIP');
    } catch (er) { aviso(traducirError(er), true); }
    todas.disabled = false; todas.innerHTML = txt;
  };
  const copiar = $app.querySelector('[data-can-copiar]');
  if (copiar) copiar.onclick = async () => {
    const pids = [...new Set(cs.l.map((c) => c.profesora_id))];
    const texto = `🎵 Canciones · ${e.titulo}\n` + pids.map((pid) => {
      const l = cs.l.filter((c) => c.profesora_id === pid).sort((a, b) => a.orden - b.orden);
      return `\n*${nomProf.get(pid) || '—'}* (${durTxt(sumaDur(l))})\n` + l.map((c) => `${c.orden}. ${c.titulo}${c.artista ? ' – ' + c.artista : ''} (${durTxt(c.duracion_seg)})`).join('\n');
    }).join('\n') + `\n\nTotal: ${cs.l.length} canciones · ${durTxt(sumaDur(cs.l))}`;
    try { await navigator.clipboard.writeText(texto); aviso('Copiada: pégala en WhatsApp'); }
    catch (er) { window.open('https://wa.me/?text=' + encodeURIComponent(texto), '_blank', 'noopener'); }
  };
  const borrar = $app.querySelector('[data-can-borrar-archivos]');
  if (borrar) borrar.onclick = async () => {
    if (!confirm('¿Borrar todos los archivos de música de este evento? La lista de canciones (títulos, duración y orden) se queda. Descárgalas antes si las quieres guardar.')) return;
    borrar.disabled = true;
    try {
      const rutas = cs.l.filter((c) => c.archivo).map((c) => c.archivo);
      const { error } = await sb.storage.from('canciones').remove(rutas); if (error) throw error;
      await q(sb.from('evento_canciones').update({ archivo: null, archivo_nombre: null, archivo_bytes: null }).eq('evento_id', id).not('archivo', 'is', null));
      aviso('Archivos borrados'); router();
    } catch (er) { aviso(traducirError(er), true); borrar.disabled = false; }
  };
  $app.querySelectorAll('[data-can-mover]').forEach((b) => b.onclick = async (ev) => {
    ev.preventDefault(); ev.stopPropagation();
    const c = porId(b.dataset.canMover); if (!c) return;
    const l = cs.l.filter((x) => x.profesora_id === c.profesora_id).sort((a, x) => a.orden - x.orden);
    const i = l.indexOf(c), j = i + +b.dataset.dir;
    if (j < 0 || j >= l.length) return;
    [l[i], l[j]] = [l[j], l[i]];
    $app.querySelectorAll('[data-can-mover]').forEach((x) => { x.disabled = true; });
    try { await renumerarCanciones(l); router(); } catch (er) { aviso(traducirError(er), true); router(); }
  });
}
// Añadir o cambiar una canción
const MIME_AUDIO = { mp3: 'audio/mpeg', m4a: 'audio/mp4', mp4: 'audio/mp4', aac: 'audio/aac', wav: 'audio/wav', ogg: 'audio/ogg', oga: 'audio/ogg', opus: 'audio/ogg', webm: 'audio/webm', flac: 'audio/flac' };
function duracionArchivo(file) {   // segundos, o null si el móvil no la sabe leer
  return new Promise((ok) => {
    const url = URL.createObjectURL(file), a = new Audio();
    const fin = (v) => { URL.revokeObjectURL(url); ok(v); };
    a.preload = 'metadata'; a.onloadedmetadata = () => fin(isFinite(a.duration) && a.duration > 0 ? Math.round(a.duration) : null);
    a.onerror = () => fin(null); setTimeout(() => fin(null), 8000); a.src = url;
  });
}
async function formCancion(params, cid) {
  if (!(await hayCanciones())) return pintar(cabecera('Canción', { volver: '#/eventos' }) + `<main class="cont">${vacio('Falta pegar en Supabase el paso 033 (canciones). Cuando esté, ya se puede usar.')}</main>`, false);
  const c = cid ? await q(sb.from('evento_canciones').select('*').eq('id', cid).maybeSingle()) : null;
  if (cid && !c) return pintar(cabecera('Canción', { volver: '#/eventos' }) + `<main class="cont">${vacio('Esta canción ya no existe o no es tuya.')}</main>`, false);
  const evId = c ? c.evento_id : params.get('evento');
  const yo = c ? { id: c.profesora_id } : await miProfesora();
  if (!yo) return pintar(cabecera('Nueva canción', { volver: `#/evento/${evId}` }) + `<main class="cont">${vacio('Las canciones las pone cada profesora desde su usuario.')}</main>`, false);
  const [e, suyas] = await Promise.all([
    q(sb.from('eventos').select('id,titulo').eq('id', evId).single()),
    q(sb.from('evento_canciones').select('id,orden').eq('evento_id', evId).eq('profesora_id', yo.id).order('orden'))
  ]);
  const n = suyas.filter((x) => !c || x.id !== c.id).length + 1;   // puestos posibles (contando esta)
  let orden = c ? Math.min(c.orden, n) : n, file = null, dur = c ? c.duracion_seg : null;
  const volver = `#/evento/${evId}`;
  pintar(cabecera(c ? 'Cambiar canción' : 'Nueva canción', { volver, sub: esc(e.titulo) }) + `<main class="cont"><form class="form tarjeta" id="frm">
    <div class="campo"><label for="f_archivo">Archivo de la canción</label>
      <label class="can-subir" for="f_archivo"><span class="can-subir-ico">${ico('nota', 22)}</span><span class="txt"><b id="arch-nom">${c && c.archivo ? esc(c.archivo_nombre || 'Archivo subido') : 'Elegir la canción del móvil'}</b><small id="arch-det">${c && c.archivo ? (c.archivo_bytes ? mbTxt(c.archivo_bytes) + ' · ' : '') + 'toca para cambiarlo' : 'MP3 o m4a, hasta 50 MB'}</small></span>${ico('subir', 20)}</label>
      <input id="f_archivo" type="file" accept="audio/*,.mp3,.m4a,.aac,.wav" hidden>
      <div class="ayuda">Si aún no la tienes, puedes guardar solo el título y subirla más tarde.</div></div>
    <div class="campo"><label for="f_titulo">Título de la canción</label><input id="f_titulo" required maxlength="120" value="${esc(c ? c.titulo : '')}"></div>
    <div class="campo"><label for="f_artista">Artista (si quieres)</label><input id="f_artista" maxlength="120" value="${esc(c ? c.artista || '' : '')}"></div>
    <div class="campo"><label for="f_min">Duración <span class="can-auto" id="dur-auto" hidden>${ico('check', 12)} sacada del archivo</span></label>
      <div class="can-dur"><input id="f_min" inputmode="numeric" maxlength="2" value="${dur != null ? Math.floor(dur / 60) : ''}" aria-label="Minutos"><small>min</small><span>:</span><input id="f_seg" inputmode="numeric" maxlength="2" value="${dur != null ? String(dur % 60).padStart(2, '0') : ''}" aria-label="Segundos"><small>seg</small></div>
      <div class="ayuda">Si la vais a cortar para el evento, pon aquí lo que durará.</div></div>
    <div class="campo"><label>Orden de preferencia</label><div class="can-orden" id="orden">${Array.from({ length: n }, (_, i) => `<button type="button" data-o="${i + 1}" class="${i + 1 === orden ? 'on' : ''}">${i + 1}</button>`).join('')}</div>
      <div class="ayuda">En qué lugar te gustaría que saliera. Si ya hay otra en ese número, las demás se mueven un puesto solas.</div></div>
    <button class="btn pri ancho" type="submit">Guardar canción</button>
    ${c ? '<button class="btn peligro ancho" type="button" id="borrar">Borrar canción</button>' : ''}</form></main>`, false);
  const $ = (x) => document.getElementById(x);
  $('orden').onclick = (ev) => { const b = ev.target.closest('[data-o]'); if (!b) return; orden = +b.dataset.o; $('orden').querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b)); };
  $('f_archivo').onchange = async () => {
    const f = $('f_archivo').files[0]; if (!f) return;
    if (f.size > 52428800) { aviso('El archivo pasa de 50 MB', true); $('f_archivo').value = ''; return; }
    file = f;
    $('arch-nom').textContent = f.name; $('arch-det').textContent = mbTxt(f.size) + ' · se sube al guardar';
    // Título y artista a partir del nombre («Lolita - Sarandonga.mp3»), solo si están vacíos
    const base = f.name.replace(/\.[^.]+$/, '').replace(/_/g, ' ').trim(), partes = base.split(/\s+-\s+/);
    if (!$('f_titulo').value.trim()) $('f_titulo').value = partes.length === 2 ? partes[1] : base;
    if (!$('f_artista').value.trim() && partes.length === 2) $('f_artista').value = partes[0];
    const s = await duracionArchivo(f);
    if (s != null) { $('f_min').value = Math.floor(s / 60); $('f_seg').value = String(s % 60).padStart(2, '0'); $('dur-auto').hidden = false; }
  };
  $('frm').onsubmit = async (ev) => {
    ev.preventDefault();
    const titulo = $('f_titulo').value.trim(); if (!titulo) { aviso('Pon el título de la canción', true); return; }
    const m = $('f_min').value.trim(), s = $('f_seg').value.trim();
    if ((m && !/^\d+$/.test(m)) || (s && (!/^\d+$/.test(s) || +s > 59))) { aviso('Revisa la duración: minutos y segundos (de 0 a 59)', true); return; }
    const btn = ev.target.querySelector('[type=submit]'); btn.disabled = true;
    let subida = null;
    try {
      const datos = { titulo, artista: $('f_artista').value.trim() || null, duracion_seg: m || s ? (+m || 0) * 60 + (+s || 0) : null };
      if (file) {
        btn.textContent = 'Subiendo la canción…';
        const ext = (file.name.split('.').pop() || 'mp3').toLowerCase().replace(/[^a-z0-9]/g, '') || 'mp3';
        subida = `${evId}/${yo.id}/${Date.now()}.${ext}`;
        const { error } = await sb.storage.from('canciones').upload(subida, file, { contentType: file.type || MIME_AUDIO[ext] || 'audio/mpeg' });
        if (error) throw error;
        Object.assign(datos, { archivo: subida, archivo_nombre: file.name, archivo_bytes: file.size });
      }
      let fila;
      if (c) fila = await q(sb.from('evento_canciones').update(datos).eq('id', c.id).select('id').single());
      else fila = await q(sb.from('evento_canciones').insert({ ...datos, evento_id: evId, profesora_id: yo.id, orden: n }).select('id').single());
      if (file && c && c.archivo) sb.storage.from('canciones').remove([c.archivo]).catch(() => {});   // el archivo de antes ya no hace falta
      // Se coloca en el puesto elegido y las demás se mueven
      const resto = suyas.filter((x) => x.id !== fila.id);
      resto.splice(orden - 1, 0, { id: fila.id, orden: c ? c.orden : n });
      await renumerarCanciones(resto);
      aviso('Canción guardada'); location.hash = volver;
    } catch (er) {
      if (subida) sb.storage.from('canciones').remove([subida]).catch(() => {});
      aviso(/mime|type|not supported/i.test(String(er && er.message)) ? 'Ese archivo no es de música (MP3 o m4a)' : traducirError(er), true);
      btn.disabled = false; btn.textContent = 'Guardar canción';
    }
  };
  if (c) $('borrar').onclick = async () => {
    if (!confirm(`¿Borrar «${c.titulo}»?`)) return;
    try {
      if (c.archivo) await sb.storage.from('canciones').remove([c.archivo]);
      await q(sb.from('evento_canciones').delete().eq('id', c.id));
      await renumerarCanciones(suyas.filter((x) => x.id !== c.id));
      aviso('Borrada'); location.hash = volver;
    } catch (er) { aviso(traducirError(er), true); }
  };
}
// Activar el objetivo en un evento: cuánto por alumna y el código de cada profesora
async function formObjetivo(id) {
  if (!gestionaObjetivo()) return sinPermiso();
  if (!(await hayObjetivo())) return pintar(cabecera('Objetivo extra', { volver: `#/evento/${id}` }) + `<main class="cont">${vacio('Falta pegar en Supabase el paso 028 (objetivo extra). Cuando esté, ya se puede usar.')}</main>`, 'mas');
  const [e, profs, coords, codigos] = await Promise.all([
    q(sb.from('eventos').select('*').eq('id', id).single()),
    q(sb.from('evento_profesoras').select('profesora_id,profesoras(nombre)').eq('evento_id', id)),
    hayCoordinadoras().then((ok) => ok ? intentar(() => q(sb.from('evento_coordinadoras').select('profesora_id,profesoras(nombre)').eq('evento_id', id).not('profesora_id', 'is', null))) : []),
    q(sb.from('evento_codigos').select('profesora_id,codigo').eq('evento_id', id))
  ]);
  // Profesoras del evento (y coordinadoras que son profesoras), sin repetir
  const lista = [];
  [...profs, ...coords].forEach((p) => { if (p.profesora_id && !lista.some((x) => x.id === p.profesora_id)) lista.push({ id: p.profesora_id, nombre: p.profesoras ? p.profesoras.nombre : '—' }); });
  const usados = new Set(codigos.map((c) => c.codigo));
  lista.forEach((p) => {
    const ya = codigos.find((c) => c.profesora_id === p.id);
    if (ya) { p.codigo = ya.codigo; return; }
    let c = codigoDe(p.nombre), n = 2; while (usados.has(c)) c = codigoDe(p.nombre).slice(0, 14) + n++;
    usados.add(c); p.codigo = c;
  });
  pintar(cabecera('Objetivo extra', { volver: `#/evento/${id}`, sub: esc(e.titulo) }) + `<main class="cont"><form class="form tarjeta" id="frm">
    <label class="check"><input type="checkbox" id="activo" ${e.objetivo_euros || !codigos.length ? 'checked' : ''}><span>Este evento tiene objetivo extra para las profesoras</span></label>
    <div class="campo"><label for="f_euros">Cuánto gana por cada alumna conseguida (€)</label><input id="f_euros" type="number" step="0.01" min="0" inputmode="decimal" value="${esc(e.objetivo_euros != null ? +e.objetivo_euros : 10)}">
      <div class="ayuda">Por cada niña interesada que apunte en el evento y que luego se inscriba en una clase de la escuela.</div></div>
    ${'cupon_euros' in e ? `<div class="seccion">Descuento para la familia</div>
    <label class="check"><input type="checkbox" id="cupon" ${hayCupon(e) || !e.objetivo_euros ? 'checked' : ''}><span>El código también es un cupón de descuento para la niña</span></label>
    <div id="campos-cupon"><div class="campo"><label for="f_cupon">Descuento (€)</label><input id="f_cupon" type="number" step="0.01" min="0" inputmode="decimal" value="${esc(e.cupon_euros != null ? +e.cupon_euros : 5)}"></div>
    <div class="campo"><label for="f_mes">En la cuota de</label><select id="f_mes">${[1, 2, 3, 4, 5, 6, 0].map((n) => otroMes(e.fecha, n)).map((m) => `<option value="${m}" ${m === (e.cupon_mes || otroMes(e.fecha, 1)) ? 'selected' : ''}>${nombreMes(m)}</option>`).join('')}</select>
      <div class="ayuda">Solo si la niña se apunta a una clase en ese mes. Se descuenta una vez, al cobrar esa cuota en Caja.</div></div></div>` : ''}
    <div class="campo"><label>Código de cada profesora del evento</label>
      ${lista.map((p) => `<div class="obj-codfila"><span>${esc(p.nombre)}</span><input data-cod="${p.id}" value="${esc(p.codigo)}" maxlength="20" autocapitalize="characters" aria-label="Código de ${esc(p.nombre)}"></div>`).join('') || '<div class="ayuda">Este evento no tiene profesoras. Añádelas en la ficha del evento (Profesoras) y vuelve aquí.</div>'}
      <div class="ayuda">Salen solos con su nombre; puedes cambiarlos por otro más fácil de decir (solo letras y números). La familia lo dice al apuntar a la niña en clase si la profesora no la apuntó antes.</div></div>
    <button class="btn pri ancho" type="submit">Guardar</button></form></main>`, false);
  const cc = document.getElementById('cupon');
  if (cc) (cc.onchange = () => { document.getElementById('campos-cupon').hidden = !cc.checked; })();
  document.getElementById('frm').onsubmit = async (ev) => {
    ev.preventDefault();
    const activo = document.getElementById('activo').checked, euros = Number(String(document.getElementById('f_euros').value).replace(',', '.'));
    if (activo && !(euros > 0)) { aviso('Pon cuántos euros por alumna', true); return; }
    const filas = [...$app.querySelectorAll('[data-cod]')].map((i) => ({ evento_id: id, profesora_id: i.dataset.cod, codigo: i.value.normalize('NFD').replace(/[^A-Za-z0-9]/g, '').toUpperCase() }));
    if (filas.some((f) => f.codigo.length < 2)) { aviso('Cada código necesita al menos 2 letras o números', true); return; }
    if (new Set(filas.map((f) => f.codigo)).size < filas.length) { aviso('Hay dos profesoras con el mismo código', true); return; }
    const btn = ev.target.querySelector('[type=submit]'); btn.disabled = true;
    try {
      const cambios = { objetivo_euros: activo ? euros : null };
      const cc = document.getElementById('cupon');
      if (cc) {
        const dto = Number(String(document.getElementById('f_cupon').value).replace(',', '.'));
        if (activo && cc.checked && !(dto > 0)) { aviso('Pon cuántos euros de descuento', true); btn.disabled = false; return; }
        Object.assign(cambios, activo && cc.checked ? { cupon_euros: dto, cupon_mes: document.getElementById('f_mes').value } : { cupon_euros: null, cupon_mes: null });
      }
      await q(sb.from('eventos').update(cambios).eq('id', id));
      if (activo && filas.length) {
        // Primero se quitan los que cambian (si no, dos profesoras podrían chocar al intercambiar códigos)
        const cambian = filas.filter((f) => codigos.some((c) => c.profesora_id === f.profesora_id && c.codigo !== f.codigo)).map((f) => f.profesora_id);
        if (cambian.length) await q(sb.from('evento_codigos').delete().eq('evento_id', id).in('profesora_id', cambian));
        await q(sb.from('evento_codigos').upsert(filas, { onConflict: 'evento_id,profesora_id' }));
      }
      aviso('Guardado'); location.hash = `#/evento/${id}`;
    } catch (e2) { aviso(traducirError(e2), true); btn.disabled = false; }
  };
}
// Apuntar (o corregir) a una niña interesada
async function formInteresada(params, iid) {
  if (!(await hayObjetivo())) return sinPermiso();
  const gest = gestionaObjetivo();
  const reg = iid ? await q(sb.from('evento_interesadas').select('*').eq('id', iid).single()) : null;
  const ev = reg ? reg.evento_id : params.get('evento');
  const [e, codigos, yo, nombres] = await Promise.all([
    q(sb.from('eventos').select('id,titulo').eq('id', ev).single()),
    q(sb.from('evento_codigos').select('profesora_id,codigo').eq('evento_id', ev)),
    S.admin ? null : miProfesora(),
    gest ? intentar(() => q(sb.rpc('nombres_evento', { p_evento: ev }))) : []
  ]);
  if (!gest && !(yo && codigos.some((c) => c.profesora_id === yo.id))) return sinPermiso();
  if (reg && reg.validada_en && !gest) return sinPermiso();
  const nomP = new Map((nombres || []).map((n) => [n.profesora_id, n.nombre]));
  const volver = `#/evento/${ev}`, v = reg || {};
  pintar(cabecera(iid ? 'Corregir interesada' : 'Nueva interesada', { volver, sub: esc(e.titulo) }) + `<main class="cont"><form class="form tarjeta" id="frm">
    ${gest ? `<div class="campo"><label for="f_prof">Profesora que la ha conseguido *</label><select id="f_prof" required><option value="">—</option>${codigos.map((c) => `<option value="${c.profesora_id}" ${c.profesora_id === v.profesora_id ? 'selected' : ''}>${esc(nomP.get(c.profesora_id) || c.codigo)}</option>`).join('')}</select></div>` : ''}
    <div class="campo"><label for="f_nombre">Nombre de la niña *</label><input id="f_nombre" required maxlength="120" value="${esc(v.nombre || '')}"></div>
    <div class="campo"><label for="f_tutor">Nombre de la madre, padre o tutor/a *</label><input id="f_tutor" required maxlength="120" value="${esc(v.tutor_nombre || '')}"></div>
    <div class="campo"><label for="f_tel">Teléfono de contacto *</label><input id="f_tel" type="tel" required value="${esc(v.telefono || '')}"><div class="ayuda">Con este teléfono la escuela la reconoce sola cuando se apunte a una clase.</div></div>
    <div class="campo"><label for="f_nota">Qué le interesa (opcional)</label><input id="f_nota" maxlength="300" placeholder="Urbano, 8 años…" value="${esc(v.nota || '')}"></div>
    ${gest ? '' : `<div class="obj-ok">${ico('check', 18)} Queda a tu nombre. Si se apunta a una clase, ganas el plus.</div>`}
    <button class="btn pri ancho" type="submit">Guardar interesada</button>
    ${iid && !v.validada_en ? '<button class="btn peligro ancho" type="button" id="borrar">Borrar</button>' : ''}</form>${autorDe(reg)}</main>`, false);
  const $ = (x) => document.getElementById(x);
  $('frm').onsubmit = async (ev2) => {
    ev2.preventDefault();
    const tel = $('f_tel').value.trim();
    if (tel.replace(/\D/g, '').length < 9) { aviso('El teléfono necesita al menos 9 números', true); return; }
    const d = { nombre: $('f_nombre').value.trim(), tutor_nombre: $('f_tutor').value.trim() || null, telefono: tel, nota: $('f_nota').value.trim() || null };
    if (gest) d.profesora_id = $('f_prof').value; else if (!iid) d.profesora_id = yo.id;
    const btn = $('frm').querySelector('[type=submit]'); btn.disabled = true;
    try {
      if (iid) await q(sb.from('evento_interesadas').update(d).eq('id', iid));
      else await q(sb.from('evento_interesadas').insert({ evento_id: ev, ...d }));
      aviso('Guardado'); location.hash = volver;
    } catch (e2) { aviso(traducirError(e2), true); btn.disabled = false; }
  };
  if ($('borrar')) $('borrar').onclick = async () => {
    if (!confirm(`¿Borrar a ${v.nombre} de las interesadas?`)) return;
    try { await q(sb.from('evento_interesadas').delete().eq('id', iid)); aviso('Borrada'); location.hash = volver; } catch (e2) { aviso(traducirError(e2), true); }
  };
}
/* ---------- coordinación de un evento: una principal y las que se quieran añadir ----------
   Puede coordinar una profesora o cualquier persona del equipo (Adela, María…), aunque aún no tenga usuario. */
const nomCoord = (c) => (c.profesoras && c.profesoras.nombre) || c.nombre || '—';
async function hayCoordinadoras() {   // ¿está pegada la migración 018?
  if (S.coordOk == null) { const { error } = await sb.from('evento_coordinadoras').select('id').limit(1); S.coordOk = !error; }
  return S.coordOk;
}
async function leerCoordinadoras(e) {
  if (await hayCoordinadoras()) return intentar(() => q(sb.from('evento_coordinadoras').select('id,profesora_id,nombre,principal,profesoras(nombre)').eq('evento_id', e.id).order('principal', { ascending: false }).order('creado_en')));
  // Sin la 018: la coordinadora de antes
  if (!e.coordinadora_id || !puedeVer('profesoras')) return [];
  const p = await intentar(() => q(sb.from('profesoras').select('nombre').eq('id', e.coordinadora_id).single()));
  return p && p.nombre ? [{ id: '', profesora_id: e.coordinadora_id, nombre: p.nombre, principal: true }] : [];
}
async function opcionesCoordinadoras() {
  const [profes, equipo, usados] = await Promise.all([
    puedeVer('profesoras') ? intentar(opcionesProfesoras) : [],
    intentar(() => q(sb.rpc('equipo_sin_ficha'))),
    intentar(() => q(sb.from('evento_coordinadoras').select('nombre').is('profesora_id', null)))
  ]);
  const vistos = new Set(), nombres = [];
  [...equipo.map((p) => p.nombre), ...usados.map((u) => u.nombre)].forEach((n) => { const t = String(n || '').trim(); if (t && !vistos.has(t.toLowerCase())) { vistos.add(t.toLowerCase()); nombres.push(t); } });
  return { profes, equipo: nombres.sort((a, b) => a.localeCompare(b, 'es')) };
}
function opcionesCoordHtml({ profes, equipo }, sel, quitar = [], primera = '—') {
  const ya = (v) => quitar.some((c) => v === (c.profesora_id ? 'p:' + c.profesora_id : 'n:' + String(c.nombre || '').trim().toLowerCase()));
  const pr = profes.filter(([pid]) => !ya('p:' + pid)), eq = equipo.filter((n) => !ya('n:' + n.toLowerCase()));
  const op = (v, t) => `<option value="${esc(v)}" data-nombre="${esc(t)}" ${v === sel ? 'selected' : ''}>${esc(t)}</option>`;
  return `<option value="">${esc(primera)}</option>`
    + (pr.length ? `<optgroup label="Profesoras">${pr.map(([v, t]) => op('p:' + v, t)).join('')}</optgroup>` : '')
    + (eq.length ? `<optgroup label="Resto del equipo">${eq.map((n) => op('n:' + n, n)).join('')}</optgroup>` : '')
    + '<option value="otra">Otra persona (escribir su nombre)…</option>';
}
// Lo elegido en el desplegable → fila para guardar ({ profesora_id, nombre } o { nombre })
function elegidaCoord(v, otra = null) {
  if (!v) return null;
  if (v.startsWith('p:')) { const o = document.querySelector(`option[value="${CSS.escape(v)}"]`); return { profesora_id: v.slice(2), nombre: o ? o.dataset.nombre : null }; }
  if (v.startsWith('n:')) return { nombre: v.slice(2) };
  const n = String(otra != null ? otra : prompt('Nombre de la persona que coordina (por ejemplo, Adela o María):') || '').trim();
  return n ? { nombre: n } : null;
}
// Formulario del evento: deja en la tabla exactamente la lista del formulario (la primera es la principal)
async function guardarCoordinadoras(evento, lista) {
  const misma = (a, b) => a.profesora_id ? a.profesora_id === b.profesora_id : !b.profesora_id && String(a.nombre || '').trim().toLowerCase() === String(b.nombre || '').trim().toLowerCase();
  const antes = await q(sb.from('evento_coordinadoras').select('id,profesora_id,nombre,principal').eq('evento_id', evento));
  const sigue = (c) => lista.some((x) => misma(x, c));
  const quitar = antes.filter((c) => !sigue(c)).map((c) => c.id);
  if (quitar.length) await q(sb.from('evento_coordinadoras').delete().in('id', quitar));
  // Solo puede haber una principal: primero se quita la marca a la que deja de serlo
  const prin = antes.find((c) => c.principal && sigue(c) && !(lista[0] && misma(lista[0], c)));
  if (prin) await q(sb.from('evento_coordinadoras').update({ principal: false }).eq('id', prin.id));
  for (const [i, x] of lista.entries()) {
    const ya = antes.find((c) => misma(x, c));
    if (!ya) await q(sb.from('evento_coordinadoras').insert({ evento_id: evento, profesora_id: x.profesora_id, nombre: x.profesora_id ? null : x.nombre, principal: i === 0 }));
    else if (i === 0 && !ya.principal) await q(sb.from('evento_coordinadoras').update({ principal: true }).eq('id', ya.id));
  }
}

/* ---------- ventas y reservas de un evento (camisetas, entradas...) ----------
   Artículos con precio; cada reserva: quién, cuántas, talla y si está pagada. Al cobrar entra en la caja. */
const gestionaVentas = () => puedeEditar('eventos') || puedeEditar('caja');
const nomAlumna = (a) => a ? `${a.nombre} ${a.apellidos || ''}`.trim() : '';
const claseDe = (a) => { const i = ((a && a.inscripciones) || []).find((x) => !x.fecha_baja && x.clases); return i ? i.clases.nombre : ''; };
// Tallas de venta: de niña a adulta. Cada artículo puede tener su propia lista (editable)
const TALLAS_VENTA = ['3-4 años', '5-6 años', '7-8 años', '9-10 años', '11-12 años', '13-14 años', 'XS', 'S', 'M', 'L', 'XL', 'XXL'];
const tallasDe = (a) => (a && a.tallas && a.tallas.length) ? a.tallas : TALLAS_VENTA;
// Una reserva puede llevar varias tallas: se guarda "3-4 años ×1 · S ×1" (o solo "M" si es una)
const tallasReserva = (r) => {
  if (!r.talla) return {};
  if (!/ ×\d+$/.test(r.talla)) return { [r.talla]: r.cantidad };
  const m = {}; r.talla.split(' · ').forEach((x) => { const k = x.match(/^(.*) ×(\d+)$/); if (k) m[k[1]] = (m[k[1]] || 0) + +k[2]; }); return m;
};
const textoTallas = (m) => { const l = Object.entries(m).filter(([, n]) => n > 0); return l.length === 1 ? l[0][0] : l.map(([t, n]) => `${t} ×${n}`).join(' · '); };
// Las ventas de un evento se agrupan por la clase de la alumna; quien no es alumna va en "Familias y público"
const SIN_CLASE = 'Familias y público';
const porClase = (l, claseDe_) => {
  const g = new Map(); l.forEach((x) => { const k = claseDe_(x) || SIN_CLASE; if (!g.has(k)) g.set(k, []); g.get(k).push(x); });
  return [...g.entries()].sort((a, b) => (a[0] === SIN_CLASE) - (b[0] === SIN_CLASE) || a[0].localeCompare(b[0], 'es'));
};
const SEL_RESERVA = '*,evento_articulos(nombre,precio,con_talla,tallas),alumnas(nombre,apellidos,inscripciones(fecha_baja,clases(nombre)))';
async function bloqueVentas(id, guardar = {}) {
  const ges = gestionaVentas(), cobra = puedeEditar('caja');
  const [arts, res] = await Promise.all([
    intentar(() => q(sb.from('evento_articulos').select('*').eq('evento_id', id).order('creado_en'))),
    intentar(() => q(sb.from('evento_reservas').select(SEL_RESERVA).eq('evento_id', id).neq('estado', 'cancelada').order('creado_en')))
  ]);
  guardar.res = res; guardar.arts = arts;
  if (!arts.length && !ges) return '';
  const f = new URLSearchParams(location.hash.split('?')[1] || '').get('r') || 'pendientes';
  const pend = res.filter((r) => r.estado === 'reservada'), pag = res.filter((r) => r.estado === 'pagada');
  const suma = (l) => l.reduce((t, r) => t + +r.importe, 0), uds = (l) => l.reduce((t, r) => t + r.cantidad, 0);
  // Resumen por artículo, con las tallas para hacer el pedido
  const resumen = arts.map((a) => {
    const l = res.filter((r) => r.articulo_id === a.id), tallas = {};
    if (a.con_talla) l.forEach((r) => { const m = tallasReserva(r); if (!Object.keys(m).length) m['Sin talla'] = r.cantidad; Object.entries(m).forEach(([t, n]) => { tallas[t] = (tallas[t] || 0) + n; }); });
    const orden = [...new Set([...tallasDe(a), ...Object.keys(tallas).filter((t) => t !== 'Sin talla'), 'Sin talla'])].filter((t) => tallas[t]);
    return `<div class="vt-art"><div class="vt-art-cab"><b>${esc(a.nombre)}</b><span>${eur(a.precio)} / ud.${ges ? ` <a class="vt-editar" href="#/articulo/${a.id}?evento=${id}" aria-label="Editar ${esc(a.nombre)}">${ico('lapiz', 16)}</a>` : ''}</span></div>
      <div class="nota" style="margin:2px 0 0">${uds(l)} reservad${uds(l) === 1 ? 'a' : 'as'} · ${uds(l.filter((r) => r.estado === 'pagada'))} pagad${uds(l.filter((r) => r.estado === 'pagada')) === 1 ? 'a' : 'as'}</div>
      ${orden.length ? `<div class="tallas">${orden.map((t) => `<span class="chip mor">${t} × ${tallas[t]}</span>`).join('')}</div>` : ''}
      ${l.length ? `<div class="vt-listas"><button class="btn sec" data-lista-pdf="${a.id}">${ico('doc', 18)} Descargar PDF</button><button class="btn sec" data-lista-copiar="${a.id}">${ico('copiar', 18)} Copiar lista</button></div>` : ''}</div>`;
  }).join('');
  const lista = (f === 'pagadas' ? pag : f === 'todas' ? res : pend);
  const fila = (r) => {
    const a = r.evento_articulos || {}, quien = r.alumnas ? nomAlumna(r.alumnas) : r.comprador, cl = claseDe(r.alumnas);
    const det = [`${r.cantidad} × ${a.nombre || ''}`, r.talla ? (Object.keys(tallasReserva(r)).length > 1 ? 'tallas ' : 'talla ') + textoTallas(tallasReserva(r)) : ''].filter(Boolean).join(' · ');
    // Papelera (solo administración): en una pagada quita el cobro de la caja; en una pendiente borra la reserva
    const papelera = S.admin ? `<button class="vt-borrar" data-${r.estado === 'pagada' ? 'deshacer' : 'borrar-res'}="${r.id}" data-quien="${esc(quien || '')}" data-importe="${r.importe}" aria-label="${r.estado === 'pagada' ? 'Borrar el cobro' : 'Borrar la reserva'}">${ico('papelera', 18)}</button>` : '';
    const der = (r.estado === 'pagada' ? `<span class="vt-ok">${ico('check', 16)} Pagado</span>`
      : cobra ? `<button class="vt-cobrar" data-cobrar="${r.id}">Cobrar</button>` : '<span class="chip gris">Pendiente</span>') + papelera;
    return `<div class="reserva ${r.estado}"><span class="txt"><span class="tit">${esc(quien || '—')}</span><span class="det">${esc(det)}</span></span>
      <b class="${r.estado === 'pagada' ? 'in' : ''}">${eur(r.importe)}</b>${der}
      ${r.estado === 'reservada' && cobra ? `<div class="vt-metodos" id="m-${r.id}" hidden>${METODOS.map(([k, t]) => `<button data-pagar="${r.id}" data-metodo="${k}">${t}</button>`).join('')}</div>` : ''}</div>`;
  };
  return `<div class="seccion">Ventas y reservas</div>
    ${arts.length ? `<div class="tarjeta vt-resumen">${resumen}
      <div class="vt-totales"><div><small>Cobrado</small><b class="in">${eur(suma(pag))}</b></div><div><small>Falta cobrar</small><b>${eur(suma(pend))}</b></div></div></div>
    <div class="filtros">${[['pendientes', `Pendientes (${pend.length})`], ['pagadas', `Pagadas (${pag.length})`], ['todas', 'Todas']].map(([k, t]) => `<button data-ir="#/evento/${id}?r=${k}" class="${f === k ? 'on' : ''}">${t}</button>`).join('')}</div>
    ${lista.length ? porClase(lista, (r) => claseDe(r.alumnas)).map(([cl, l0]) => {
      // En cada clase: primero las que han pagado y luego las que faltan, por nombre
      const nom = (r) => r.alumnas ? nomAlumna(r.alumnas) : r.comprador || '';
      const l = l0.slice().sort((a, b) => (a.estado !== 'pagada') - (b.estado !== 'pagada') || nom(a).localeCompare(nom(b), 'es'));
      const cob = suma(l.filter((r) => r.estado === 'pagada')), falta = suma(l.filter((r) => r.estado === 'reservada'));
      return `<details class="caja-clase vt-clase" open><summary class="cc-cab"><span><h3>${esc(cl)}</h3><small>${l.length} reserva${l.length === 1 ? '' : 's'} · ${uds(l)} ud.${falta ? ` · falta ${eur(falta)}` : ''}</small></span>
        <span class="cc-tot"><b class="in">${eur(cob)}</b></span><span class="cc-flecha">${ico('sig', 20)}</span></summary><div class="reservas">${l.map(fila).join('')}</div></details>`;
    }).join('') : `<div class="tarjeta vacio" style="border:0">${f === 'pendientes' ? 'No hay nada pendiente de cobrar.' : 'Todavía no hay nada aquí.'}</div>`}` : vacio('Añade lo que vendes en este evento (camisetas, entradas…) con su precio.')}
    ${ges ? (arts.length ? `<div class="dos-btn"><a class="btn pri" href="#/reserva/nueva?evento=${id}">${ico('mas')} Reserva</a><a class="btn sec" href="#/articulo/nuevo?evento=${id}">${ico('mas')} Artículo</a></div>`
      : `<a class="btn pri" href="#/articulo/nuevo?evento=${id}">${ico('mas')} Añadir camisetas, entradas…</a>`) : ''}`;
}
/* Lista de un artículo (camisetas…) para imprimir o pegar en WhatsApp/Instagram:
   quién ha pedido qué talla, por clase, y al final el total de cada talla para hacer el pedido */
function datosLista(a, res) {
  const nom = (r) => r.alumnas ? nomAlumna(r.alumnas) : (r.comprador || '—');
  const l = res.filter((r) => r.articulo_id === a.id), tot = {};
  const tallasDeR = (r) => { const m = a.con_talla ? tallasReserva(r) : {}; return Object.keys(m).length ? m : { [a.con_talla ? 'Sin talla' : '']: r.cantidad }; };
  l.forEach((r) => Object.entries(tallasDeR(r)).forEach(([t, n]) => { tot[t] = (tot[t] || 0) + n; }));
  const orden = [...new Set([...tallasDe(a), ...Object.keys(tot).filter((t) => t !== 'Sin talla'), 'Sin talla'])].filter((t) => tot[t]);
  const grupos = porClase(l, (r) => claseDe(r.alumnas)).map(([cl, g]) => [cl, g.slice().sort((x, y) => nom(x).localeCompare(nom(y), 'es')).map((r) => {
    const m = tallasDeR(r);
    return { nombre: nom(r), talla: Object.entries(m).map(([t, n]) => t ? t + (n > 1 ? ` ×${n}` : '') : `${n} ud.`).join(', '), cantidad: r.cantidad, tallas: m };
  })]);
  return { grupos, orden, tot, total: l.reduce((t, r) => t + r.cantidad, 0), personas: l.length };
}
function textoLista(e, a) {
  const d = datosLista(a, e._res);
  return [`*${a.nombre}* · ${e.titulo}`, `${d.personas} persona${d.personas === 1 ? '' : 's'} · ${d.total} en total`, '',
    ...d.grupos.flatMap(([cl, l]) => [`*${cl}*`, ...l.map((x) => `• ${x.nombre}: ${x.talla}`), '']),
    ...(a.con_talla ? ['*Total por talla*', ...d.orden.map((t) => `${t}: ${d.tot[t]}`), ''] : []),
    `*Total: ${d.total}*`].join('\n');
}
function imprimirLista(e, a) {
  const d = datosLista(a, e._res);
  const fecha = capital(fechaLarga(e.fecha)) + (e.hora ? ' · ' + hora(e.hora) : '') + (e.lugar ? ' · ' + e.lugar : '');
  const hoy = new Date().toLocaleDateString('es-ES');
  const div = document.createElement('div'); div.id = 'impresion';
  div.innerHTML = `<header class="im-cab"><img src="icons/logo.png" alt=""><div class="im-t"><div class="im-k">Academia Blackstars</div><h1>${esc(a.nombre)}</h1><div class="im-s">${esc(e.titulo)} · ${esc(fecha)}</div><div class="im-s">Lista sacada de la app el ${hoy}</div></div></header>
    <div class="im-res"><div><b>${d.personas}</b><span>personas han pedido</span></div><div><b>${d.total}</b><span>en total</span></div>${a.con_talla ? `<div><b>${d.orden.length}</b><span>tallas distintas</span></div>` : ''}</div>
    <h2>Quién ha pedido qué</h2>
    ${d.grupos.map(([cl, l]) => `<div class="im-bloque"><div class="im-bh"><b>${esc(cl)}</b><span>${l.length} persona${l.length === 1 ? '' : 's'}</span></div>
      <table><thead><tr><th>Nombre</th><th class="r">${a.con_talla ? 'Talla' : ''}</th><th class="r c">Cant.</th></tr></thead><tbody>
      ${l.map((x) => `<tr><td>${esc(x.nombre)}</td><td class="r">${a.con_talla ? Object.keys(x.tallas).map((t) => `<span class="im-talla">${esc(t)}${x.tallas[t] > 1 && Object.keys(x.tallas).length > 1 ? ' ×' + x.tallas[t] : ''}</span>`).join(' ') : ''}</td><td class="r c">${x.cantidad}</td></tr>`).join('')}</tbody></table></div>`).join('')}
    ${a.con_talla ? `<h2>Total por talla (para hacer el pedido)</h2><div class="im-tot"><table><thead><tr><th>Talla</th><th class="r">Cantidad</th></tr></thead><tbody>
      ${d.orden.map((t) => `<tr><td><span class="im-talla">${esc(t)}</span></td><td class="r big">${d.tot[t]}</td></tr>`).join('')}</tbody><tfoot><tr><td>Total</td><td class="r">${d.total}</td></tr></tfoot></table></div>` : `<div class="im-tot"><table><tfoot><tr><td>Total</td><td class="r">${d.total}</td></tr></tfoot></table></div>`}`;
  document.getElementById('impresion')?.remove(); document.body.appendChild(div);
  const titulo = document.title; document.title = `${a.nombre} - ${e.titulo}`;   // nombre del PDF al guardarlo
  const fin = () => { document.title = titulo; div.remove(); window.removeEventListener('afterprint', fin); };
  window.addEventListener('afterprint', fin);
  const img = div.querySelector('img');
  const ir = () => setTimeout(() => window.print(), 50);
  img.complete ? ir() : (img.onload = img.onerror = ir);
}
function activarListasVenta(e, ventas) {
  e._res = ventas.res || [];
  const art = (id) => (ventas.arts || []).find((a) => a.id === id);
  $app.querySelectorAll('[data-lista-pdf]').forEach((b) => b.onclick = () => imprimirLista(e, art(b.dataset.listaPdf)));
  $app.querySelectorAll('[data-lista-copiar]').forEach((b) => b.onclick = async () => {
    const t = textoLista(e, art(b.dataset.listaCopiar));
    try { await navigator.clipboard.writeText(t); aviso('Lista copiada: pégala en WhatsApp o Instagram'); } catch (er) { prompt('Copia la lista:', t); }
  });
}
// Botones "Cobrar" de la ficha del evento: se elige la forma de pago y entra en caja
function activarCobros() {
  $app.querySelectorAll('[data-cobrar]').forEach((b) => b.onclick = () => { const m = document.getElementById('m-' + b.dataset.cobrar); m.hidden = !m.hidden; });
  $app.querySelectorAll('[data-pagar]').forEach((b) => b.onclick = async () => {
    b.disabled = true;
    try { await q(sb.rpc('pagar_reserva', { p_id: b.dataset.pagar, p_metodo: b.dataset.metodo })); aviso('Cobrado: ya está en la caja'); router(); }
    catch (e) { aviso(traducirError(e), true); b.disabled = false; }
  });
  $app.querySelectorAll('[data-deshacer]').forEach((b) => b.onclick = async () => {
    if (!confirm(`¿Borrar el cobro de ${b.dataset.quien} (${eur(b.dataset.importe)})?\n\nSe quita de la caja y la reserva vuelve a "Cobrar".`)) return;
    b.disabled = true;
    try { await q(sb.rpc('deshacer_pago', { p_id: b.dataset.deshacer })); aviso('Cobro borrado: ya no está en la caja'); router(); }
    catch (e) { aviso(traducirError(e), true); b.disabled = false; }
  });
  $app.querySelectorAll('[data-borrar-res]').forEach((b) => b.onclick = async () => {
    if (!confirm(`¿Borrar la reserva de ${b.dataset.quien}?\n\nNo se ha cobrado, así que la caja no cambia.`)) return;
    b.disabled = true;
    try { await q(sb.from('evento_reservas').delete().eq('id', b.dataset.borrarRes)); aviso('Reserva borrada'); router(); }
    catch (e) { aviso(traducirError(e), true); b.disabled = false; }
  });
}
async function formArticulo(params, id) {
  if (!gestionaVentas()) return sinPermiso();
  const ev = params.get('evento');
  const [reg, ultimo, usado] = await Promise.all([
    id ? q(sb.from('evento_articulos').select('*').eq('id', id).single()) : null,
    // Un artículo nuevo copia las tallas del último que se hizo (así, si cambian, se cambian una vez)
    id ? [] : intentar(() => q(sb.from('evento_articulos').select('tallas').not('tallas', 'is', null).order('creado_en', { ascending: false }).limit(1))),
    id ? intentar(() => q(sb.from('evento_reservas').select('id').eq('articulo_id', id).limit(1))) : []
  ]);
  const a = reg || { nombre: '', precio: '', con_talla: false };
  let tallas = [...(reg ? tallasDe(reg) : (ultimo[0] && ultimo[0].tallas) || TALLAS_VENTA)];
  pintar(cabecera(id ? 'Editar artículo' : 'Nuevo artículo', { volver: `#/evento/${ev}` }) + `<main class="cont"><form class="form tarjeta" id="frm">
    <div class="campo"><label for="f_nombre">Qué se vende</label><input id="f_nombre" required value="${esc(a.nombre)}" placeholder="Camiseta, Entrada, Sudadera…"></div>
    <div class="campo"><label for="f_precio">Precio por unidad (€)</label><input id="f_precio" type="number" inputmode="decimal" step="0.01" min="0" required value="${a.precio}"></div>
    <label class="check"><input type="checkbox" id="f_talla" ${a.con_talla ? 'checked' : ''}><span>Lleva talla (al marcarlo salen las tallas, de niña y de adulta)</span></label>
    <div class="campo" id="campo-tallas"><label>Tallas (toca la × para quitar una)</label><div class="tallas" id="lista-tallas"></div>
      <div class="vt-add-talla"><input id="f_nueva" placeholder="Añadir talla: 2 años, XXXL…"><button type="button" class="btn sec" id="add">Añadir</button></div>
      <button type="button" class="enlace" id="defecto">Volver a las tallas de siempre</button></div>
    <button class="btn pri ancho" type="submit">Guardar</button>
    ${id && !usado.length ? '<button class="btn peligro ancho" type="button" id="borrar">Borrar artículo</button>' : ''}
  </form>${id && usado.length ? '<p class="nota">Tiene reservas, por eso no se puede borrar.</p>' : ''}</main>`, false);
  const $ = (x) => document.getElementById(x);
  const pintarTallas = () => {
    $('campo-tallas').hidden = !$('f_talla').checked;
    $('lista-tallas').innerHTML = tallas.map((t, i) => `<span class="chip mor talla-ed">${esc(t)}<button type="button" data-quitar="${i}" aria-label="Quitar ${esc(t)}">×</button></span>`).join('') || '<span class="nota">Sin tallas</span>';
  };
  $('f_talla').onchange = pintarTallas;
  $('lista-tallas').onclick = (e) => { const b = e.target.closest('[data-quitar]'); if (b) { tallas.splice(+b.dataset.quitar, 1); pintarTallas(); } };
  const anadir = () => { const t = $('f_nueva').value.trim(); if (t && !tallas.includes(t)) tallas.push(t); $('f_nueva').value = ''; pintarTallas(); };
  $('add').onclick = anadir;
  $('f_nueva').onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); anadir(); } };
  $('defecto').onclick = () => { tallas = [...TALLAS_VENTA]; pintarTallas(); };
  pintarTallas();
  $('frm').onsubmit = async (e) => {
    e.preventDefault();
    const con = $('f_talla').checked;
    if (con && !tallas.length) { aviso('Añade al menos una talla', true); return; }
    const btn = $('frm').querySelector('[type=submit]'); btn.disabled = true;
    const datos = { evento_id: ev, nombre: $('f_nombre').value.trim(), precio: +$('f_precio').value, con_talla: con, tallas: con ? tallas : null };
    const guardar = (d) => id ? q(sb.from('evento_articulos').update(d).eq('id', id)) : q(sb.from('evento_articulos').insert(d));
    try {
      try { await guardar(datos); }
      catch (er) { if (!/tallas/.test(er.message || '')) throw er; const { tallas: _, ...sin } = datos; await guardar(sin); } // falta la 016: se guarda sin lista propia
      aviso('Guardado'); location.hash = `#/evento/${ev}`;
    } catch (er) { aviso(traducirError(er), true); btn.disabled = false; }
  };
  if ($('borrar')) $('borrar').onclick = async () => {
    if (!confirm('¿Borrar este artículo?')) return;
    try { await q(sb.from('evento_articulos').delete().eq('id', id)); aviso('Borrado'); location.hash = `#/evento/${ev}`; }
    catch (er) { aviso(traducirError(er), true); }
  };
}
async function formReserva(params) {
  if (!gestionaVentas()) return sinPermiso();
  const ev = params.get('evento');
  const [e, arts, alumnas, clases, ins] = await Promise.all([
    q(sb.from('eventos').select('id,titulo').eq('id', ev).single()),
    q(sb.from('evento_articulos').select('*').eq('evento_id', ev).order('creado_en')),
    puedeVer('alumnas') ? intentar(opcionesAlumnas) : [],
    puedeVer('clases') ? intentar(() => opcionesClases(true)) : [],
    puedeVer('inscripciones') ? intentar(() => q(sb.from('inscripciones').select('clase_id,alumna_id').is('fecha_baja', null))) : []
  ]);
  if (!arts.length) { location.hash = `#/articulo/nuevo?evento=${ev}`; return; }
  let art = arts[0], cant = 1, porTalla = {};
  const total = () => art.con_talla ? Object.values(porTalla).reduce((t, n) => t + n, 0) : cant;
  pintar(cabecera('Nueva reserva', { volver: `#/evento/${ev}`, sub: esc(e.titulo) }) + `<main class="cont"><form class="form tarjeta" id="frm">
    <div class="campo"><label>Qué se lleva</label><div class="filtros tipos-ini" id="arts">${arts.map((a, i) => `<button type="button" data-art="${i}">${esc(a.nombre)} · ${eur(a.precio)}</button>`).join('')}</div></div>
    ${clases.length ? `<div class="campo"><label for="f_clase">Clase (para buscar más rápido)</label><select id="f_clase"><option value="">Todas las clases</option>${clases.map(([v, t]) => `<option value="${v}">${esc(t)}</option>`).join('')}</select></div>` : ''}
    <div class="campo"><label for="f_alumna">Alumna</label><select id="f_alumna" name="alumna_id"></select></div>
    <div class="campo"><label for="f_comprador">O si no es alumna, nombre</label><input id="f_comprador" name="comprador" placeholder="Madre de…, público…"></div>
    <div class="campo" id="campo-cant"><label>Cantidad</label><div class="contador-ud"><button type="button" id="menos" aria-label="Una menos">−</button><b id="cant">1</b><button type="button" id="mas" aria-label="Una más">+</button></div></div>
    <div class="campo" id="campo-talla"><label>Tallas (puedes poner varias: una de niña y otra de adulta)</label><div class="por-talla" id="tallas"></div></div>
    <div class="vt-total"><span>Total</span><b id="total"></b></div>
    ${puedeEditar('caja') ? `<label class="check"><input type="checkbox" id="pagado"><span>Ya ha pagado (entra ahora en la caja)</span></label>
    <div class="campo" id="campo-metodo" hidden><label for="f_metodo">Forma de pago</label><select id="f_metodo">${METODOS.map(([k, t]) => `<option value="${k}">${t}</option>`).join('')}</select></div>` : ''}
    <button class="btn pri ancho" type="submit">Guardar reserva</button></form></main>`, false);
  const $ = (x) => document.getElementById(x);
  const pintarAlumnas = () => {
    const c = $('f_clase') ? $('f_clase').value : '', dentro = new Set(ins.filter((i) => i.clase_id === c).map((i) => i.alumna_id));
    $('f_alumna').innerHTML = '<option value="">—</option>' + alumnas.filter(([v]) => !c || dentro.has(v)).map(([v, t]) => `<option value="${v}">${esc(t)}</option>`).join('');
  };
  const pintar2 = () => {
    $app.querySelectorAll('[data-art]').forEach((b) => b.classList.toggle('on', arts[+b.dataset.art] === art));
    $('campo-talla').hidden = !art.con_talla; $('campo-cant').hidden = !!art.con_talla; $('cant').textContent = cant;
    if (art.con_talla) $('tallas').innerHTML = tallasDe(art).map((t) => `<div class="pt ${porTalla[t] ? 'on' : ''}"><span>${esc(t)}</span><button type="button" data-t="${esc(t)}" data-d="-1" aria-label="Una menos de ${esc(t)}">−</button><b>${porTalla[t] || 0}</b><button type="button" data-t="${esc(t)}" data-d="1" aria-label="Una más de ${esc(t)}">+</button></div>`).join('');
    $('total').textContent = `${total()} × ${eur(art.precio)} = ${eur(total() * art.precio)}`;
  };
  if ($('f_clase')) $('f_clase').onchange = pintarAlumnas;
  $('arts').onclick = (ev2) => { const b = ev2.target.closest('[data-art]'); if (b) { art = arts[+b.dataset.art]; porTalla = {}; pintar2(); } };
  $('tallas').onclick = (ev2) => { const b = ev2.target.closest('[data-t]'); if (b) { const t = b.dataset.t; porTalla[t] = Math.max(0, (porTalla[t] || 0) + +b.dataset.d); pintar2(); } };
  $('menos').onclick = () => { if (cant > 1) cant--; pintar2(); };
  $('mas').onclick = () => { cant++; pintar2(); };
  if ($('pagado')) $('pagado').onchange = () => { $('campo-metodo').hidden = !$('pagado').checked; };
  pintarAlumnas(); pintar2();
  $('frm').onsubmit = async (ev2) => {
    ev2.preventDefault();
    const alumna_id = $('f_alumna').value || null, comprador = $('f_comprador').value.trim() || null;
    if (!alumna_id && !comprador) { aviso('Elige la alumna o escribe un nombre', true); return; }
    if (!total()) { aviso(art.con_talla ? 'Pon cuántas de cada talla' : 'Pon la cantidad', true); return; }
    const btn = $('frm').querySelector('[type=submit]'); btn.disabled = true;
    try {
      const r = await q(sb.from('evento_reservas').insert({ evento_id: ev, articulo_id: art.id, alumna_id, comprador, cantidad: total(), talla: art.con_talla ? textoTallas(porTalla) : null, importe: total() * art.precio }).select().single());
      if ($('pagado') && $('pagado').checked) await q(sb.rpc('pagar_reserva', { p_id: r.id, p_metodo: $('f_metodo').value }));
      aviso('Guardado'); location.hash = `#/evento/${ev}`;
    } catch (e2) { aviso(traducirError(e2), true); btn.disabled = false; }
  };
}
async function formEvento(id, params) {
  // Al crear: si se va a vender algo (camisetas, entradas…), al guardar se pasa directo a poner qué se vende, precio y tallas
  let vender = false, coords = null;
  const venta = !id && params && params.get('venta') === '1';
  const conTabla = await hayCoordinadoras();
  const conVentas = !!id && !(await sb.from('eventos').select('con_ventas').limit(1)).error;   // ¿está pegada la 030?
  const conCanciones = await hayCanciones();   // ¿está pegada la 033?
  let campoCoord = { k: 'coordinadora_id', label: 'Coordina', tipo: 'select', opciones: puedeVer('profesoras') ? await intentar(opcionesProfesoras) : [] };
  let opc = null;
  if (conTabla) {
    // Todas las que coordinan, la principal la primera; se pueden añadir, quitar y cambiar la principal aquí mismo
    // (sin intentar(): si no se pudiera leer, mejor no abrir que guardar la lista vacía y borrar a todas)
    const [l, o] = await Promise.all([id ? q(sb.from('evento_coordinadoras').select('id,profesora_id,nombre,principal,profesoras(nombre)').eq('evento_id', id).order('principal', { ascending: false }).order('creado_en')) : [], opcionesCoordinadoras()]);
    coords = l.map((c) => ({ id: c.id, profesora_id: c.profesora_id || null, nombre: nomCoord(c) }));
    opc = o;
    campoCoord = { k: '_coord', tipo: 'html', html: `<div class="campo"><label for="f__coord">Coordina</label><div id="coords-ev" class="coords-ev"></div>
      <select id="f__coord"></select>
      <div class="ayuda">La primera es la coordinadora principal y las demás ayudan. Puede ser una profesora o alguien del equipo (Adela, María…).</div></div>` };
  }
  await pantallaForm({
    titulo: id ? 'Editar evento' : venta ? 'Nueva venta' : 'Nuevo evento', tabla: 'eventos', modulo: 'eventos', id, volver: id ? `#/evento/${id}` : venta ? '#/caja?t=ingreso&s=eventos' : '#/eventos',
    despues: (r) => vender ? `#/articulo/nuevo?evento=${r.id}` : `#/evento/${r.id}`, valoresIniciales: venta ? { _vender: true } : {},
    transformar: (d) => {
      vender = !!d._vender; delete d._vender;
      if (conTabla) {
        d.coordinadora_id = null;   // la coordinación va ahora en evento_coordinadoras (la 018 ya copió la de antes)
      }
      return d;
    },
    alGuardar: (r) => conTabla ? guardarCoordinadoras(r.id, coords) : null,
    campos: [
      { k: 'titulo', label: 'Título', req: true, ph: venta ? 'Camisetas Navidad, Entradas fin de curso…' : 'Halloween, Gala de Navidad…' },
      ...(id ? [] : [{ k: '_vender', label: 'Se vende algo (camisetas, entradas…). Al guardar te pido qué, el precio y las tallas.', tipo: 'bool' }]),
      // Con la casilla quitada, el apartado de ventas y reservas no sale en el evento (migración 030)
      ...(id && conVentas ? [{ k: 'con_ventas', label: 'En este evento se venden cosas (camisetas, entradas…). Si la quitas, nadie ve las ventas y reservas de este evento.', tipo: 'bool' }] : []),
      // Cada profesora del evento apunta sus canciones y su orden (migración 033)
      ...(conCanciones ? [{ k: 'con_canciones', label: 'Las profesoras ponen sus canciones (título, duración, orden y el archivo de música). Tú ves las de todas.', tipo: 'bool' }] : []),
      { k: 'fecha', label: 'Fecha', tipo: 'fecha', req: true }, { k: 'hora', label: 'Hora', tipo: 'hora' },
      { k: 'lugar', label: 'Lugar' }, campoCoord,
      { k: 'descripcion', label: 'Descripción', tipo: 'textarea', formato: true }, { k: 'precio_alumna', label: 'Precio por alumna (€)', tipo: 'dinero' },
      { k: 'inscripcion_hasta', label: 'Inscripción hasta', tipo: 'fecha' }, { k: 'normas', label: 'Normas del evento', tipo: 'textarea', formato: true },
      { k: 'condiciones', label: 'Condiciones (plazos, vestuario…)', tipo: 'textarea', formato: true }
    ]
  });
  const caja = document.getElementById('coords-ev'), sc = document.getElementById('f__coord');
  if (!caja) return;
  const pintarCoords = () => {
    caja.innerHTML = coords.map((c, i) => `<div class="coord-ev"><b>${esc(c.nombre)}</b>${i === 0 ? '<span class="chip oro">Principal</span>'
      : `<button type="button" class="chip mor" data-pr="${i}">Hacer principal</button>`}<button type="button" class="chip no" data-q="${i}">Quitar</button></div>`).join('')
      || '<div class="ayuda">Nadie coordina todavía.</div>';
    sc.innerHTML = opcionesCoordHtml(opc, '', coords, coords.length ? '+ Añadir otra persona…' : '+ Elegir coordinadora principal…');
  };
  caja.onclick = (ev) => {
    const b = ev.target.closest('button'); if (!b) return;
    if (b.dataset.pr) coords.unshift(...coords.splice(+b.dataset.pr, 1)); else if (b.dataset.q) coords.splice(+b.dataset.q, 1);
    pintarCoords();
  };
  sc.onchange = () => { const quien = elegidaCoord(sc.value); if (quien) coords.push({ profesora_id: quien.profesora_id || null, nombre: quien.nombre }); pintarCoords(); };
  pintarCoords();
}

/* ---------- escuelas amigas ---------- */
async function pantallaEscuelas() {
  if (!puedeVer('escuelas_amigas')) return sinPermiso();
  const l = await q(sb.from('escuela_amiga_resumen').select('*').order('nombre'));
  pintar(cabecera('Escuelas amigas', { volver: volverDe('escuelas_amigas'), sub: 'Clases externas, cuota y coincidencias' }) + `<main class="cont">
    <div class="lista">${l.map((e) => fila({ href: `#/escuela/${e.id}`, iconoHtml: `<span class="ini">${ico('escuela', 18)}</span>`, tit: e.nombre,
      det: esPorcentaje(e) ? `${pctTxt(e.porcentaje_nuestro)} para nosotros · ${e.n_alumnas} alumnas` : `${(+e.horas_semana).toLocaleString('es-ES')} h/semana · ${e.n_clases} clases · ${e.n_alumnas} alumnas`, der: `<span class="chip oro">${eur(e.cuota_mensual)}/mes</span>` })).join('') || vacio('Aún no hay escuelas amigas.')}</div>
    ${fila({ href: '#/coincidencias', tit: 'Coincidencias', det: 'Alumnas que van a las dos escuelas', iconoHtml: `<span class="ini">${ico('alumnas', 18)}</span>`, der: ico('sig') })}
  </main>`, 'mas', puedeEditar('escuelas_amigas') ? '#/escuela/nueva' : null);
}
async function pantallaEscuela(id) {
  if (!puedeVer('escuelas_amigas')) return sinPermiso();
  const [e, res, clases, notas, coinc, cod] = await Promise.all([
    q(sb.from('escuelas_amigas').select('*').eq('id', id).single()),
    q(sb.from('escuela_amiga_resumen').select('*').eq('id', id).single()),
    puedeVer('clases') ? intentar(() => q(sb.from('clases').select('*,' + SEL_HOR).eq('escuela_amiga_id', id))) : [],
    q(sb.from('notas_escuela_amiga').select('*').eq('escuela_amiga_id', id).order('fecha', { ascending: false })),
    q(sb.from('coincidencias_escuela_amiga').select('*').eq('escuela_amiga_id', id)),
    leerCodigoEscuela(id)
  ]);
  const ed = puedeEditar('escuelas_amigas');
  const mes = new Date().toLocaleDateString('es-ES', { month: 'long', year: 'numeric' });
  pintar(cabecera(e.nombre, { volver: '#/escuelas', sub: e.activa ? 'Activa' : 'Inactiva' }) + `<main class="cont">
    ${esPorcentaje(res) ? `<div class="totales"><div><small>Alumnas</small><b>${res.n_alumnas}</b></div><div><small>Total cobrado</small><b>${eur(res.total_alumnas)}</b></div><div><small>Para nosotros</small><b class="in">${eur(res.cuota_mensual)}</b></div></div>
      ${repartoHtml(res.n_alumnas, res.precio_alumna, res.porcentaje_nuestro)}
      <div class="ayuda" style="margin-top:-4px">Cuenta con todas a mes completo (${eur(+res.precio_alumna)}). Medio mes: ${eur(+e.precio_medio_alumna || 0)} por alumna; ${e.con_lista ? 'cada mes se marca en Contabilidad quién ha pagado.' : 'cuántas son se pone cada mes en Contabilidad.'}</div>
      ${e.con_lista && veContab() ? `<a class="btn sec" href="#/contabilidad/amiga?mes=${hoyISO().slice(0, 7)}&esc=${id}">${ico('alumnas', 18)} Sus alumnas y el cobro de este mes</a>` : ''}`
    : `<div class="totales"><div><small>Horas/sem.</small><b>${(+res.horas_semana).toLocaleString('es-ES')}</b></div><div><small>Tarifa</small><b>${eur(e.tarifa_hora_semana)}</b></div><div><small>Cuota/mes</small><b class="in">${eur(res.cuota_mensual)}</b></div></div>`}
    ${bloqueCodigoEscuela(e, cod, ed)}
    <div class="tarjeta"><dl class="datos"><dt>Contacto</dt><dd>${esc(e.contacto || '—')}</dd><dt>Teléfono</dt><dd>${esc(e.telefono || '—')}</dd><dt>Correo</dt><dd>${esc(e.email || '—')}</dd>${e.notas ? `<dt>Notas</dt><dd>${esc(e.notas)}</dd>` : ''}</dl></div>
    <div class="botones">${ed ? `<a class="btn sec" href="#/escuela/${id}/editar">${ico('lapiz')} Editar</a>` : ''}
      ${puedeEditar('caja') && +res.cuota_mensual > 0 && !e.con_lista ? `<a class="btn verde" href="#/caja/nuevo?tipo=ingreso&importe=${res.cuota_mensual}&escuela=${id}&concepto=${encodeURIComponent('Cuota ' + e.nombre + ' ' + mes + (esPorcentaje(res) ? ` (${pctTxt(res.porcentaje_nuestro)} de ${eur(res.total_alumnas)})` : ''))}">${ico('euro')} Cobrar cuota</a>` : ''}</div>
    ${puedeVer('clases') ? `<div class="seccion">Sus clases en nuestra sala</div>
      <div class="lista">${clases.sort((a, b) => ordenClase(a) - ordenClase(b)).map((c) => fila({ href: `#/clase/${c.id}`, ini: iniciales(c.nombre), tit: c.nombre, det: esc(`${textoHorario(c)} · ${c.profesora_externa || 'sin profesora'} · ${c.alumnas_externas ?? 0} alumnas`), der: (c.activa ? '' : '<span class="chip gris">Inactiva</span>') + (S.admin ? `<button class="ins-editar" data-ir="#/clase/${c.id}/borrar" aria-label="Borrar clase">${ico('papelera', 18)}</button>` : '') })).join('') || vacio('Sin clases registradas.')}</div>
      ${puedeEditar('clases') ? `<a class="btn sec" href="#/escuela/${id}/clase/nueva">${ico('mas')} Añadir clase externa</a>` : ''}` : ''}
    <div class="seccion">Coincidencias (${coinc.length})</div>
    <div class="lista">${coinc.map((c) => fila({ href: `#/alumna/${c.alumna_id}`, tit: `${c.nombre} ${c.apellidos || ''}`, det: esc([c.clase_externa, c.notas].filter(Boolean).join(' · ')) })).join('') || vacio('Ninguna alumna nuestra va a esta escuela.')}</div>
    ${ed ? `<a class="btn sec" href="#/coincidencia/nueva?escuela=${id}">${ico('mas')} Añadir coincidencia</a>` : ''}
    <div class="seccion">Notas</div>
    <div class="lista">${notas.map((n) => `<div class="tarjeta"><div style="font-size:12px;color:var(--texto2)">${fechaCorta(n.fecha)}${S.admin && n.creado_por ? ' · ' + esc(S.nombres[n.creado_por] || '') : ''}</div><div style="margin-top:4px;white-space:pre-wrap">${esc(n.texto)}</div></div>`).join('') || vacio('Sin notas.')}</div>
    ${ed ? `<a class="btn sec" href="#/escuela/${id}/nota">${ico('mas')} Añadir nota</a>` : ''}
    ${S.admin ? `<a class="btn peligro" href="#/escuela/${id}/borrar">${ico('papelera', 18)} Borrar escuela</a>` : ''}
    ${autorDe(e)}
  </main>`, 'mas');
  activarCodigoEscuela();
}
// Como al borrar una clase: se cuenta lo que tiene la escuela para decir qué se pierde y qué se queda
async function pantallaBorrarEscuela(id) {
  if (!S.admin) return sinPermiso();
  const e = await q(sb.from('escuelas_amigas').select('id,nombre,activa').eq('id', id).single());
  const contar = (tabla) => intentar(async () => { const { count } = await sb.from(tabla).select('id', { count: 'exact', head: true }).eq('escuela_amiga_id', id); return count || 0; });
  const [clases, coinc, notas, cobros] = await Promise.all([contar('clases'), contar('alumnas_escuela_amiga'), contar('notas_escuela_amiga'), contar('caja')]);
  const volver = `#/escuela/${id}`;
  const linea = (n, uno, varios, que) => n ? `<li><b>${n} ${n === 1 ? uno : varios}</b> · ${que}</li>` : '';
  const lista = [
    linea(clases, 'clase en nuestra sala', 'clases en nuestra sala', clases === 1 ? 'se borra también' : 'se borran también'),
    linea(coinc, 'coincidencia', 'coincidencias', `${coinc === 1 ? 'se borra' : 'se borran'} (las fichas de nuestras alumnas no se tocan)`),
    linea(notas, 'nota', 'notas', notas === 1 ? 'se borra' : 'se borran'),
    linea(cobros, 'cobro en caja', 'cobros en caja', 'el dinero se queda en Caja, pero sin el nombre de la escuela')
  ].join('');
  const conHistoria = clases + coinc + notas + cobros > 0;
  pintar(cabecera('Borrar escuela', { volver, sub: esc(e.nombre) }) + `<main class="cont">
    <div class="tarjeta borrar-clase">
      ${conHistoria ? `<p><b>Esta escuela tiene datos guardados:</b></p><ul>${lista}</ul>` : '<p><b>Esta escuela no tiene clases, notas ni cobros.</b> Se puede borrar sin perder nada.</p>'}
      <p class="nota">Borrar no se puede deshacer.${conHistoria && e.activa ? ' Si solo ha dejado de venir, mejor déjala inactiva: se guarda todo lo anterior.' : ''}</p>
    </div>
    ${conHistoria && e.activa ? '<button class="btn pri" id="inactiva">Dejarla inactiva</button>' : ''}
    <button class="btn peligro" id="borrar">${ico('papelera', 18)} Borrar para siempre</button>
    <a class="btn sec" href="${volver}">Cancelar</a>
  </main>`, 'mas');
  const bi = document.getElementById('inactiva');
  if (bi) bi.onclick = async () => {
    bi.disabled = true;
    try { await q(sb.from('escuelas_amigas').update({ activa: false }).eq('id', id)); aviso('Escuela inactiva'); location.hash = volver; } catch (er) { aviso(traducirError(er), true); bi.disabled = false; }
  };
  const b = document.getElementById('borrar');
  b.onclick = async () => {
    if (!confirm(`¿Seguro? "${e.nombre}" se borrará para siempre.`)) return;
    b.disabled = true;
    try {
      // Sus clases no dejan borrar la escuela: primero se borran ellas
      await q(sb.from('clases').delete().eq('escuela_amiga_id', id));
      await q(sb.from('escuelas_amigas').delete().eq('id', id));
      aviso('Escuela borrada'); location.hash = '#/escuelas';
    } catch (er) { aviso(traducirError(er), true); b.disabled = false; }
  };
}
// Cómo nos paga la escuela amiga: "por horas" (horas semanales × tarifa) o "por porcentaje" (de lo que cobran a sus alumnas)
const esPorcentaje = (e) => e && e.modo_cobro === 'porcentaje';
const pctTxt = (n) => `${(+n || 0).toLocaleString('es-ES', { maximumFractionDigits: 2 })} %`;
const redondeo = (n) => Math.round((+n || 0) * 100) / 100;
function repartoHtml(alumnas, precio, nuestro) {
  const total = redondeo((+alumnas || 0) * (+precio || 0)), p = Math.min(100, Math.max(0, +nuestro || 0));
  const para = redondeo(total * p / 100);
  return `<div class="tarjeta reparto">
    <div class="rep-cuenta">${+alumnas || 0} alumnas × ${eur(+precio || 0)} = <b>${eur(total)}</b></div>
    <div class="rep-barra" aria-hidden="true"><span style="width:${p}%"></span></div>
    <div class="rep-filas">
      <div class="rep-nos"><small>Blackstars · ${pctTxt(p)}</small><b>${eur(para)}</b></div>
      <div class="rep-ella"><small>Escuela amiga · ${pctTxt(100 - p)}</small><b>${eur(redondeo(total - para))}</b></div>
    </div></div>`;
}
async function formEscuela(id) {
  // Las alumnas de sus clases, para enseñar el reparto con números de verdad mientras se escribe
  const res = id ? await intentar(() => q(sb.from('escuela_amiga_resumen').select('n_alumnas').eq('id', id).single())) : null;
  const nAlumnas = res && !Array.isArray(res) ? +res.n_alumnas || 0 : 0;
  await pantallaForm({
    titulo: id ? 'Editar escuela' : 'Nueva escuela amiga', tabla: 'escuelas_amigas', modulo: 'escuelas_amigas', id, volver: id ? `#/escuela/${id}` : '#/escuelas', despues: (r) => `#/escuela/${r.id}`,
    campos: [
      { k: 'nombre', label: 'Nombre', req: true }, { k: 'contacto', label: 'Persona de contacto' }, { k: 'telefono', label: 'Teléfono', tipo: 'tel' }, { k: 'email', label: 'Correo', tipo: 'email' },
      { k: 'modo_html', tipo: 'html', html: `<div class="campo"><label>¿Cómo nos paga?</label><div class="modo-cobro"><button type="button" data-modo="horas">${ico('reloj', 18)} Por horas</button><button type="button" data-modo="porcentaje"><b>%</b> Por porcentaje</button></div></div>` },
      { k: 'modo_cobro', tipo: 'oculto', def: 'horas' },
      { k: 'tarifa_hora_semana', label: 'Tarifa (€ al mes por cada hora semanal)', tipo: 'dinero', def: 40, ayuda: 'Ejemplo: 2,5 h a la semana × 40 € = 100 € al mes.' },
      // Una sola caja: el desplegable elige mes completo o medio mes y el número es el precio de ese (los dos se guardan)
      { k: 'precio_html', tipo: 'html', html: `<div class="campo" id="caja-precio"><label for="p_valor">Lo que paga cada alumna</label>
        <div class="precio-desp"><select id="p_cual" aria-label="Mes completo o medio mes"><option value="precio_alumna">Mes completo</option><option value="precio_medio_alumna">Medio mes</option></select>
          <span class="precio-num"><input id="p_valor" type="number" step="0.01" min="0" inputmode="decimal"><i>€</i></span></div>
        <div class="ayuda">Para cambiar el precio de medio mes, elígelo en el desplegable y escribe el nuevo.</div></div>` },
      { k: 'precio_alumna', tipo: 'oculto', def: 35 }, { k: 'precio_medio_alumna', tipo: 'oculto', def: 20 },
      { k: 'porcentaje_nuestro', label: 'Porcentaje para Blackstars (%)', tipo: 'numero', def: 35, ayuda: 'El resto se lo queda la escuela amiga.' },
      { k: 'con_lista', label: 'Llevar lista de sus alumnas (nombre, teléfono y cuota; cada mes se marca quién ha pagado)', tipo: 'bool', def: false },
      { k: 'reparto_html', tipo: 'html', html: '<div id="reparto-vivo"></div>' },
      { k: 'activa', label: 'Activa', tipo: 'bool', def: true }, { k: 'notas', label: 'Notas', tipo: 'textarea' }
    ],
    transformar: (d) => {
      const p = d.modo_cobro === 'porcentaje';
      ['precio_alumna', 'precio_medio_alumna'].forEach((k) => { d[k] = d[k] == null || d[k] === '' ? null : Number(String(d[k]).replace(',', '.')); });
      if (p && !(d.precio_alumna > 0)) throw new Error('Escribe lo que paga cada alumna');
      if (p && !(d.porcentaje_nuestro >= 0 && d.porcentaje_nuestro <= 100)) throw new Error('El porcentaje tiene que estar entre 0 y 100');
      if (!p && d.tarifa_hora_semana == null) throw new Error('Escribe la tarifa por hora');
      return Object.assign(d, { con_lista: p && !!d.con_lista, modo_cobro: p ? 'porcentaje' : 'horas', tarifa_hora_semana: d.tarifa_hora_semana ?? 0, precio_alumna: d.precio_alumna ?? 0, precio_medio_alumna: d.precio_medio_alumna ?? 0, porcentaje_nuestro: d.porcentaje_nuestro ?? 0 });
    }
  });
  const form = document.getElementById('frm'); if (!form) return;
  const modo = form.elements.modo_cobro, caja = (k) => document.getElementById('f_' + k).closest('.campo');
  const pintarModo = () => {
    const p = modo.value === 'porcentaje';
    form.querySelectorAll('[data-modo]').forEach((b) => b.classList.toggle('on', b.dataset.modo === modo.value));
    caja('tarifa_hora_semana').hidden = p; document.getElementById('caja-precio').hidden = !p; form.elements.con_lista.closest('.check').hidden = !p; caja('porcentaje_nuestro').hidden = !p;
    const v = (k) => Number(String(form.elements[k].value).replace(',', '.')) || 0;
    document.getElementById('reparto-vivo').innerHTML = p ? `<div class="ayuda" style="margin:0 0 6px">${id ? 'Con las alumnas que tiene ahora:' : 'Ejemplo con 10 alumnas:'}</div>${repartoHtml(id ? nAlumnas : 10, v('precio_alumna'), v('porcentaje_nuestro'))}` : '';
  };
  form.querySelectorAll('[data-modo]').forEach((b) => b.onclick = () => { modo.value = b.dataset.modo; pintarModo(); });
  const pCual = document.getElementById('p_cual'), pValor = document.getElementById('p_valor');
  pCual.onchange = () => { pValor.value = form.elements[pCual.value].value; };
  pValor.addEventListener('input', () => { form.elements[pCual.value].value = pValor.value; pintarModo(); });
  pCual.onchange();
  form.elements.porcentaje_nuestro.addEventListener('input', pintarModo);
  pintarModo();
}
const formClaseExterna = (escuela, id) => formClase(id, escuela);
async function pantallaCoincidencias() {
  if (!puedeVer('escuelas_amigas')) return sinPermiso();
  const l = await q(sb.from('coincidencias_escuela_amiga').select('*').order('nombre'));
  pintar(cabecera('Coincidencias', { volver: '#/escuelas', sub: 'Alumnas que van a las dos escuelas' }) + `<main class="cont"><div class="lista">${l.map((c) => fila({
    href: `#/alumna/${c.alumna_id}`, tit: `${c.nombre} ${c.apellidos || ''}`, det: esc([c.escuela, c.clase_externa, c.notas].filter(Boolean).join(' · ')) })).join('') || vacio('No hay coincidencias registradas.')}</div></main>`, 'mas', puedeEditar('escuelas_amigas') ? '#/coincidencia/nueva' : null);
}
async function formCoincidencia(params) {
  if (!puedeEditar('escuelas_amigas')) return sinPermiso();
  const escuela = params.get('escuela');
  const campos = [
    { k: 'alumna_id', label: 'Alumna nuestra', tipo: 'select', req: true, opciones: puedeVer('alumnas') ? await intentar(opcionesAlumnas) : [] },
    { k: 'escuela_amiga_id', label: 'Escuela amiga', tipo: 'select', req: true, opciones: await intentar(opcionesEscuelas) },
    { k: 'clase_id', label: 'Clase de la escuela amiga', tipo: 'select', opciones: puedeVer('clases') ? (await intentar(() => q(sb.from('clases').select('id,nombre,' + SEL_HOR).not('escuela_amiga_id', 'is', null)))).map((c) => [c.id, `${c.nombre} · ${textoHorario(c)}`]) : [] },
    { k: 'notas', label: 'Notas', tipo: 'textarea' }
  ];
  const volver = escuela ? `#/escuela/${escuela}` : '#/coincidencias';
  pintar(cabecera('Nueva coincidencia', { volver }) + `<main class="cont"><form class="form tarjeta" id="frm">${campos.map((c) => campoHtml(c, c.k === 'escuela_amiga_id' ? escuela : null)).join('')}<button class="btn pri ancho">Guardar</button></form></main>`, false);
  document.getElementById('frm').onsubmit = async (ev) => {
    ev.preventDefault();
    try { await q(sb.from('alumnas_escuela_amiga').insert(leerForm(ev.target, campos))); aviso('Guardado'); location.hash = volver; } catch (e) { aviso(traducirError(e), true); }
  };
}
const formNotaEscuela = (escuela) => pantallaForm({
  titulo: 'Nueva nota', tabla: 'notas_escuela_amiga', modulo: 'escuelas_amigas', volver: `#/escuela/${escuela}`,
  transformar: (d) => Object.assign(d, { escuela_amiga_id: escuela }),
  campos: [{ k: 'fecha', label: 'Fecha', tipo: 'fecha', req: true, def: hoyISO() }, { k: 'texto', label: 'Nota', tipo: 'textarea', req: true }]
});

/* ---------- escuela amiga: código de descuento de bienvenida (migración 036) ----------
   Ej.: OLIVIA5 · 5 € de descuento en la cuota del mes para las 5 primeras inscripciones de "Ritmos latinos" con Olivia.
   Las interesadas se invitan por WhatsApp; al inscribirse se marcan y gastan una plaza (el servidor no deja pasar del límite). */
async function leerCodigoEscuela(id) {
  try {
    const [c, ints] = await Promise.all([
      q(sb.from('escuela_codigos').select('*').eq('escuela_amiga_id', id).maybeSingle()),
      q(sb.from('escuela_interesadas').select('*').eq('escuela_amiga_id', id).order('creado_en'))
    ]);
    return { c, ints };
  } catch (er) { return null; }   // falta pegar la 036
}
const telWa = (t) => String(t || '').replace(/\D/g, '').replace(/^(?!34)(\d{9})$/, '34$1');
function mensajeBienvenida(c, nombre, quedan) {
  const pila = String(nombre || '').trim().split(/\s+/)[0];
  return `¡Hola${pila ? ', *' + pila + '*' : ''}! 💃 Bienvenida a la familia *Blackstars* ⭐\n\n*Tu cuerpo ya sabe bailar. Solo falta que lo dejes salir.* 🔥\n\n`
    + `Te esperamos en nuestra clase de *${c.clase || 'baile'}*${c.profesora ? ` con la profesora *${c.profesora}*` : ''}: música, energía y buen rollo desde el primer paso. Aquí nadie viene sabiendo, todas venimos a disfrutar.\n\n`
    + `🎁 *Regalo de bienvenida:* si te inscribes, tienes *${eur(c.euros)} de descuento* en la cuota del mes con el código *${c.codigo}*\n\n`
    + `⏳ Solo para las *${c.plazas} primeras inscripciones*${quedan < c.plazas ? `… ¡y ya ${quedan === 1 ? 'queda *1*' : `quedan *${quedan}*`}!` : '.'}\n\n`
    + `No lo dejes para mañana: la mejor versión de ti empieza bailando 💜\n¡Nos vemos en la pista!`;
}
// Mensaje aprobado por Raúl (2026-11-08) para las que se apuntan desde el enlace de Instagram (migración 040)
function mensajeInformacion(c, nombre, quedan) {
  const pila = String(nombre || '').trim().split(/\s+/)[0];
  const yo = S.perfil ? String(S.perfil.nombre || '').trim().split(/\s+/)[0] : '';
  return `¡Hola${pila ? ' ' + pila : ''}! ${yo ? `Soy ${yo}, de` : 'Somos'} la Academia Blackstars ⭐\n\n`
    + `Gracias por apuntarte a *${c.clase || 'nuestra clase'}${c.profesora ? ' con ' + c.profesora : ''}* 💃\n\n`
    + `Estamos formando un *grupo nuevo* y las plazas son pocas. Es una clase divertida donde aprendes a bailar ritmos latinos y disfrutas de un ambiente distinguido y entretenido mientras haces deporte.\n\n`
    + (quedan > 0 ? `🎁 Las primeras inscripciones que se formalicen tendrán *${eur(c.euros)} de descuento en su primera cuota* con el código *${c.codigo}*.\n\n` : '')
    + `Si tienes cualquier duda, escríbeme por aquí y te cuento.\n\n`
    + `✨ _Tu cuerpo ya sabe bailar. Solo falta que lo dejes salir._ ✨\n¡Nos vemos en la pista! 💜`;
}
const enlaceEscuela = (c) => location.origin + location.pathname + '?r=' + encodeURIComponent(c.enlace);
function bloqueCodigoEscuela(e, cod, ed) {
  if (!cod) return '';
  const { c, ints } = cod, id = e.id;
  if (!c) return ed ? `<a class="btn sec" href="#/escuela/${id}/codigo">${ico('trofeo', 18)} Crear código de descuento</a>` : '';
  const usadas = ints.filter((i) => i.inscrita_en).length, quedan = Math.max(0, c.plazas - usadas);
  const plazas = Array.from({ length: c.plazas }, (_, n) => `<i class="${n < usadas ? 'usada' : ''}">${n < usadas ? '✓' : n + 1}</i>`).join('');
  const der = (i) => {
    if (i.inscrita_en) return `<span class="chip ok">Inscrita · −${eur(c.euros)}</span>`;
    if (i.origen === 'instagram') {
      const t = telWa(i.telefono), btn = t && c.activo && ed ? `<button class="obj-wa-btn" data-wa-int="${i.id}" data-wa-txt="Enviada" data-wa="https://wa.me/${t}?text=${encodeURIComponent(mensajeInformacion(c, i.nombre, quedan))}" aria-label="Enviar la información por WhatsApp a ${esc(i.nombre)}">${ico('wa', 18)} ${i.invitada_en ? 'Reenviar' : 'Enviar info'}</button>` : '';
      return `<span class="obj-der">${i.invitada_en ? '<span class="chip mor">Enviada</span>' : '<span class="chip gris">Pendiente</span>'}${btn}</span>`;
    }
    const t = telWa(i.telefono), btn = t && quedan > 0 && c.activo && ed ? `<button class="obj-wa-btn" data-wa-int="${i.id}" data-wa="https://wa.me/${t}?text=${encodeURIComponent(mensajeBienvenida(c, i.nombre, quedan))}" aria-label="Invitar por WhatsApp a ${esc(i.nombre)}">${ico('wa', 18)} Invitar</button>` : '';
    return `<span class="obj-der">${i.invitada_en ? '<span class="chip mor">Invitada</span>' : '<span class="chip gris">Pendiente</span>'}${btn}</span>`;
  };
  return `<div class="seccion">Código de descuento</div>
    <div class="obj-ev"><div class="obj-et">${ico('trofeo', 18)} Código de bienvenida${c.activo ? '' : ' · pausado'}</div>
      <h3>${eur(c.euros)} de descuento en la cuota del mes</h3>
      <p>Para las alumnas nuevas${c.clase ? ` de <b>${esc(c.clase)}</b>` : ''}${c.profesora ? ` con <b>${esc(c.profesora)}</b>` : ''}. Solo las <b>${c.plazas} primeras inscripciones</b> formalizadas.</p>
      <div class="obj-codigo"><small>Código</small><b style="font-size:${Math.min(32, Math.floor(230 / (String(c.codigo).length * 0.9)))}px">${esc(c.codigo)}</b></div>
      <div class="plazas" aria-hidden="true">${plazas}</div>
      <div class="plazas-txt">${quedan ? `Quedan ${quedan} de ${c.plazas} plazas con descuento` : `¡Agotado! Las ${c.plazas} plazas con descuento ya están cogidas`}</div>
      ${ed ? `<a class="btn sec" href="#/escuela/${id}/codigo">${ico('lapiz', 18)} Cambiar código</a>` : ''}</div>
    ${c.enlace && ed ? `<div class="seccion">Enlace para Instagram</div><div class="tarjeta ig-enlace"><b>${ico('form', 18)} Enlace para la historia de Instagram</b>
      <p>Ponlo con la pegatina «Enlace». Quien lo toque deja su nombre y su teléfono, ve la información y aparece aquí abajo con la etiqueta Instagram.</p>
      <div class="ig-url">${esc(enlaceEscuela(c))}</div>
      <div class="ig-bot"><button class="btn pri" type="button" data-copiar="${esc(enlaceEscuela(c))}">${ico('copiar', 18)} Copiar enlace</button><a class="btn sec" href="${esc(enlaceEscuela(c))}" target="_blank" rel="noopener">Ver la página</a></div></div>` : ''}
    <div class="seccion">Interesadas (${ints.length})</div>
    <div class="lista">${ints.map((i) => fila({ href: ed ? `#/escuela/${id}/interesada/${i.id}` : `#/escuela/${id}`, tit: i.nombre, det: (i.origen === 'instagram' ? '<span class="chip ig">Instagram</span> ' : '') + esc([i.telefono, i.nota].filter(Boolean).join(' · ')), der: der(i) })).join('') || vacio('Aún no hay interesadas.')}</div>
    ${ed ? `<a class="btn sec" href="#/escuela/${id}/interesada/nueva">${ico('mas')} Añadir interesada</a>
      <div class="ayuda" style="font-size:13px;color:var(--texto2)">Al tocar «Invitar» o «Enviar info» se abre WhatsApp con el mensaje ya escrito. Cuando se apunte, entra en su nombre y márcala como inscrita: se gasta una plaza.</div>` : ''}`;
}
function activarCodigoEscuela() {
  $app.querySelectorAll('[data-wa-int]').forEach((b) => b.onclick = (ev) => {
    ev.preventDefault(); ev.stopPropagation();
    window.open(b.dataset.wa, '_blank', 'noopener');
    sb.from('escuela_interesadas').update({ invitada_en: new Date().toISOString() }).eq('id', b.dataset.waInt).is('invitada_en', null).then(() => {});
    const chip = b.parentNode.querySelector('.chip.gris'); if (chip) { chip.className = 'chip mor'; chip.textContent = b.dataset.waTxt || 'Invitada'; }
  });
  $app.querySelectorAll('.ig-enlace [data-copiar]').forEach((b) => b.onclick = async () => { try { await navigator.clipboard.writeText(b.dataset.copiar); aviso('Enlace copiado: pégalo en la pegatina de Instagram'); } catch (er) { prompt('Copia el enlace:', b.dataset.copiar); } });
}
async function formCodigoEscuela(id) {
  if (!puedeEditar('escuelas_amigas')) return sinPermiso();
  const [e, cod, clases] = await Promise.all([
    q(sb.from('escuelas_amigas').select('id,nombre').eq('id', id).single()),
    leerCodigoEscuela(id),
    intentar(() => q(sb.from('clases').select('nombre,profesora_externa').eq('escuela_amiga_id', id).eq('activa', true)))
  ]);
  if (!cod) { aviso('Falta pegar el SQL 036 en Supabase', true); location.hash = `#/escuela/${id}`; return; }
  const c = cod.c || {}, cl = clases[0] || {};
  const prof = c.profesora ?? (cl.profesora_externa || ''), euros = c.euros ?? 5;
  const volver = `#/escuela/${id}`;
  pintar(cabecera('Código de descuento', { volver, sub: esc(e.nombre) }) + `<main class="cont"><form class="form tarjeta" id="frm">
    <div class="campo"><label for="f_prof">Profesora</label><input id="f_prof" maxlength="60" value="${esc(prof)}"></div>
    <div class="campo"><label for="f_clase">Clase</label><input id="f_clase" maxlength="80" value="${esc(c.clase ?? (cl.nombre || ''))}"></div>
    <div class="campo"><label for="f_euros">Descuento en la cuota del mes (€)</label><input id="f_euros" type="number" min="0" step="0.5" inputmode="decimal" required value="${+euros}"></div>
    <div class="campo"><label for="f_plazas">Solo para las primeras… (inscripciones)</label><input id="f_plazas" type="number" min="1" max="100" inputmode="numeric" required value="${c.plazas ?? 5}"></div>
    <div class="campo"><label for="f_cod">Código</label><input id="f_cod" class="obj-input" required maxlength="20" value="${esc(c.codigo || codigoDe(prof) + (+euros || ''))}"><div class="ayuda">Se crea solo con el nombre de la profesora y el descuento. Puedes cambiarlo.</div></div>
    ${cod.c ? `<label class="check"><input type="checkbox" id="f_activo" ${c.activo ? 'checked' : ''}> Código en marcha (si lo quitas, no salen botones de Invitar)</label>` : ''}
    <button class="btn pri ancho" type="submit">Guardar código</button>
    <a class="btn sec ancho" href="${volver}">Cancelar</a></form>${autorDe(cod.c)}</main>`, false);
  const $ = (x) => document.getElementById(x);
  let tocado = !!cod.c;   // mientras no se toque el código, sigue al nombre y al descuento
  $('f_cod').oninput = () => { tocado = true; };
  const auto = () => { if (!tocado) $('f_cod').value = codigoDe($('f_prof').value) + (+$('f_euros').value || ''); };
  $('f_prof').oninput = auto; $('f_euros').oninput = auto;
  $('frm').onsubmit = async (ev) => {
    ev.preventDefault();
    const d = { escuela_amiga_id: id, profesora: $('f_prof').value.trim() || null, clase: $('f_clase').value.trim() || null, euros: +$('f_euros').value || 0,
      plazas: Math.max(1, parseInt($('f_plazas').value, 10) || 5), codigo: $('f_cod').value.trim().toUpperCase().replace(/\s+/g, ''), activo: $('f_activo') ? $('f_activo').checked : true };
    const btn = $('frm').querySelector('[type=submit]'); btn.disabled = true;
    try {
      if (cod.c) await q(sb.from('escuela_codigos').update(d).eq('id', cod.c.id)); else await q(sb.from('escuela_codigos').insert(d));
      aviso('Código guardado'); location.hash = volver;
    } catch (er) { aviso(traducirError(er), true); btn.disabled = false; }
  };
}
async function formInteresadaEscuela(id, iid) {
  if (!puedeEditar('escuelas_amigas')) return sinPermiso();
  const [e, reg, cod] = await Promise.all([
    q(sb.from('escuelas_amigas').select('id,nombre').eq('id', id).single()),
    iid ? q(sb.from('escuela_interesadas').select('*').eq('id', iid).single()) : null,
    leerCodigoEscuela(id)
  ]);
  if (!cod) { aviso('Falta pegar el SQL 036 en Supabase', true); location.hash = `#/escuela/${id}`; return; }
  const v = reg || {}, c = cod.c, volver = `#/escuela/${id}`;
  const quedan = c ? Math.max(0, c.plazas - cod.ints.filter((i) => i.inscrita_en).length) : 0;
  pintar(cabecera(iid ? v.nombre : 'Nueva interesada', { volver, sub: esc(e.nombre) }) + `<main class="cont"><form class="form tarjeta" id="frm">
    <div class="campo"><label for="f_nombre">Nombre *</label><input id="f_nombre" required maxlength="120" value="${esc(v.nombre || '')}"></div>
    <div class="campo"><label for="f_tel">Teléfono (WhatsApp) *</label><input id="f_tel" type="tel" required value="${esc(v.telefono || '')}"></div>
    <div class="campo"><label for="f_nota">Nota (opcional)</label><input id="f_nota" maxlength="300" value="${esc(v.nota || '')}"></div>
    <button class="btn pri ancho" type="submit">Guardar</button>
    ${iid && c ? (v.inscrita_en ? `<div class="obj-ok">${ico('check', 18)} Inscrita el ${fechaCorta(v.inscrita_en)} · −${eur(c.euros)} en la cuota</div><button class="btn sec ancho" type="button" id="desmarcar">Quitar inscripción (devuelve la plaza)</button>`
      : quedan ? `<button class="btn verde ancho" type="button" id="inscrita">${ico('check', 18)} Se ha inscrito · usar 1 plaza (quedan ${quedan})</button>` : '<div class="obj-ok mal">Ya no quedan plazas con descuento.</div>') : ''}
    ${iid ? '<button class="btn peligro ancho" type="button" id="borrar">Borrar</button>' : ''}</form>${autorDe(reg)}</main>`, false);
  const $ = (x) => document.getElementById(x);
  const guardar = async (extra = {}) => {
    const tel = $('f_tel').value.trim();
    if (tel.replace(/\D/g, '').length < 9) { aviso('El teléfono necesita al menos 9 números', true); return; }
    const d = { nombre: $('f_nombre').value.trim(), telefono: tel, nota: $('f_nota').value.trim() || null, ...extra };
    try {
      if (iid) await q(sb.from('escuela_interesadas').update(d).eq('id', iid)); else await q(sb.from('escuela_interesadas').insert({ escuela_amiga_id: id, ...d }));
      aviso('Guardado'); location.hash = volver;
    } catch (er) { aviso(traducirError(er), true); }
  };
  $('frm').onsubmit = (ev) => { ev.preventDefault(); guardar(); };
  if ($('inscrita')) $('inscrita').onclick = () => guardar({ inscrita_en: new Date().toISOString() });
  if ($('desmarcar')) $('desmarcar').onclick = () => { if (confirm('¿Quitar la inscripción? Se devuelve la plaza con descuento.')) guardar({ inscrita_en: null }); };
  if ($('borrar')) $('borrar').onclick = async () => {
    if (!confirm(`¿Borrar a ${v.nombre} de las interesadas?`)) return;
    try { await q(sb.from('escuela_interesadas').delete().eq('id', iid)); aviso('Borrada'); location.hash = volver; } catch (er) { aviso(traducirError(er), true); }
  };
}

/* ---------- formularios (WhatsApp) ---------- */
const CAMPOS_TIPO = [
  ['nombre', 'Nombre', 'texto', true], ['apellidos', 'Apellidos', 'texto', false], ['fecha_nacimiento', 'Fecha de nacimiento', 'fecha', false],
  ['telefono', 'Teléfono', 'tel', false], ['email', 'Correo', 'email', false], ['clase', 'Clase que le interesa', 'texto', false],
  ['tutor', 'Datos de madre/padre/tutor (para menores)', 'tutor', false]
];
const PRIVACIDAD_PLANTILLA = 'PLANTILLA PENDIENTE DE REVISIÓN. Responsable: Academia Blackstars. Finalidad: gestionar tu inscripción y comunicarnos contigo sobre las clases. Legitimación: tu consentimiento. No cederemos tus datos a terceros salvo obligación legal. Puedes ejercer tus derechos de acceso, rectificación, supresión y demás escribiendo a la academia. Si la alumna es menor de 14 años, el consentimiento debe darlo su madre, padre o tutor legal.';
const enlaceForm = (slug) => location.origin + location.pathname + '?f=' + slug;

async function pantallaFormularios() {
  if (!puedeVer('formularios')) return sinPermiso();
  const l = await q(sb.from('formularios').select('id,titulo,estado,creado_en,respuestas_formulario(count)').order('creado_en', { ascending: false }));
  const est = { borrador: '<span class="chip gris">Borrador</span>', abierto: '<span class="chip ok">Abierto</span>', cerrado: '<span class="chip no">Cerrado</span>' };
  pintar(cabecera('Formularios', { volver: volverDe('formularios'), sub: 'Enlaces por WhatsApp y respuestas' }) + `<main class="cont"><div class="lista">${l.map((f) => fila({
    href: `#/formulario/${f.id}`, iconoHtml: `<span class="ini">${ico('form', 18)}</span>`, tit: f.titulo, det: `${f.respuestas_formulario && f.respuestas_formulario[0] ? f.respuestas_formulario[0].count : 0} respuestas · ${fechaCorta(f.creado_en)}`, der: est[f.estado] })).join('') || vacio('Aún no hay formularios.')}</div></main>`, 'mas', puedeEditar('formularios') ? '#/formulario/nuevo' : null);
}
async function formFormulario(id) {
  if (!puedeEditar('formularios')) return sinPermiso();
  const reg = id ? await q(sb.from('formularios').select('*').eq('id', id).single()) : null;
  const campos = reg ? reg.campos : CAMPOS_TIPO.filter((c) => ['nombre', 'apellidos', 'fecha_nacimiento', 'telefono', 'tutor'].includes(c[0])).map((c) => ({ id: c[0] }));
  const tiene = (k) => campos.some((c) => c.id === k);
  const extras = campos.filter((c) => c.tipo === 'pregunta');
  pintar(cabecera(id ? 'Editar formulario' : 'Nuevo formulario', { volver: id ? `#/formulario/${id}` : '#/formularios' }) + `<main class="cont"><form class="form tarjeta" id="frm">
    ${campoHtml({ k: 'titulo', label: 'Título', req: true, ph: 'Inscripción curso 2026-27' }, reg && reg.titulo)}
    ${campoHtml({ k: 'descripcion', label: 'Texto de presentación', tipo: 'textarea' }, reg && reg.descripcion)}
    <div class="seccion">Datos que se piden</div>
    ${CAMPOS_TIPO.map((c) => `<label class="check"><input type="checkbox" name="c_${c[0]}" ${tiene(c[0]) || c[3] ? 'checked' : ''} ${c[3] ? 'disabled' : ''}><span>${esc(c[1])}${c[3] ? ' (siempre)' : ''}</span></label>`).join('')}
    <div class="seccion">Preguntas extra (opcional)</div>
    ${[0, 1, 2].map((i) => `<div class="campo"><input name="extra${i}" placeholder="Pregunta ${i + 1}" value="${esc(extras[i] ? extras[i].etiqueta : '')}"></div>`).join('')}
    ${campoHtml({ k: 'texto_privacidad', label: 'Aviso de privacidad', tipo: 'textarea', req: true, ayuda: 'Es una plantilla: debe revisarla quien lleve la protección de datos antes de usarlo con alumnas reales.' }, reg ? reg.texto_privacidad : PRIVACIDAD_PLANTILLA)}
    ${campoHtml({ k: 'estado', label: 'Estado', tipo: 'select', vacio: false, opciones: [['borrador', 'Borrador (aún no se puede rellenar)'], ['abierto', 'Abierto'], ['cerrado', 'Cerrado']] }, reg ? reg.estado : 'borrador')}
    ${campoHtml({ k: 'abierto_hasta', label: 'Abierto hasta (opcional)', tipo: 'fecha' }, reg && reg.abierto_hasta ? reg.abierto_hasta.slice(0, 10) : '')}
    <button class="btn pri ancho">Guardar</button>
    ${id && S.admin ? '<button class="btn peligro ancho" type="button" id="borrar">Borrar formulario y respuestas</button>' : ''}
  </form></main>`, false);
  const form = document.getElementById('frm');
  form.onsubmit = async (ev) => {
    ev.preventDefault();
    const nuevos = CAMPOS_TIPO.filter((c) => c[3] || form.elements['c_' + c[0]].checked).map((c) => ({ id: c[0], tipo: c[2], etiqueta: c[1], obligatorio: c[3] }));
    [0, 1, 2].forEach((i) => { const t = form.elements['extra' + i].value.trim(); if (t) nuevos.push({ id: 'extra' + (i + 1), tipo: 'pregunta', etiqueta: t, obligatorio: false }); });
    const fin = form.abierto_hasta.value;
    const datos = { titulo: form.titulo.value.trim(), descripcion: form.descripcion.value.trim() || null, campos: nuevos, texto_privacidad: form.texto_privacidad.value.trim(), estado: form.estado.value, abierto_hasta: fin ? new Date(fin + 'T23:59:59').toISOString() : null };
    try {
      const r = id ? await q(sb.from('formularios').update(datos).eq('id', id).select().single()) : await q(sb.from('formularios').insert(datos).select().single());
      aviso('Guardado'); location.hash = `#/formulario/${r.id}`;
    } catch (e) { aviso(traducirError(e), true); }
  };
  const b = document.getElementById('borrar');
  if (b) b.onclick = async () => { if (!confirm('¿Borrar el formulario y TODAS sus respuestas?')) return; try { await q(sb.from('formularios').delete().eq('id', id)); location.hash = '#/formularios'; } catch (e) { aviso(traducirError(e), true); } };
}
async function pantallaFormulario(id) {
  if (!puedeVer('formularios')) return sinPermiso();
  const [f, resp] = await Promise.all([q(sb.from('formularios').select('*').eq('id', id).single()), q(sb.from('respuestas_formulario').select('*').eq('formulario_id', id).order('enviada_en', { ascending: false }))]);
  const url = enlaceForm(f.slug);
  const msg = `${f.titulo}\n${f.descripcion ? f.descripcion + '\n' : ''}Rellénalo aquí: ${url}`;
  pintar(cabecera(f.titulo, { volver: '#/formularios', sub: { borrador: 'Borrador', abierto: 'Abierto', cerrado: 'Cerrado' }[f.estado] }) + `<main class="cont">
    ${f.estado !== 'abierto' ? `<div class="vacio">Este formulario no está abierto: quien abra el enlace verá que no está disponible.${puedeEditar('formularios') ? ' Ábrelo desde Editar.' : ''}</div>` : ''}
    <div class="tarjeta" style="word-break:break-all;font-size:13px;color:var(--texto2)">${esc(url)}</div>
    <div class="botones"><a class="btn verde" target="_blank" rel="noopener" href="https://wa.me/?text=${encodeURIComponent(msg)}">${ico('wa')} Enviar por WhatsApp</a><button class="btn sec" id="copiar">${ico('copiar')} Copiar enlace</button></div>
    <div class="botones"><a class="btn sec" href="${esc(url)}" target="_blank" rel="noopener">Ver como alumna</a>${puedeEditar('formularios') ? `<a class="btn sec" href="#/formulario/${id}/editar">${ico('lapiz')} Editar</a>` : ''}</div>
    <div class="seccion">Respuestas (${resp.length})</div>
    <div class="lista">${resp.map((r) => fila({ href: `#/respuesta/${r.id}`, tit: `${r.datos.nombre || '—'} ${r.datos.apellidos || ''}`, det: new Date(r.enviada_en).toLocaleString('es-ES', { dateStyle: 'medium', timeStyle: 'short' }), der: r.revisada ? '<span class="chip gris">Revisada</span>' : '<span class="chip oro">Nueva</span>' })).join('') || vacio('Aún no hay respuestas.')}</div>
  </main>`, 'mas');
  document.getElementById('copiar').onclick = async () => { try { await navigator.clipboard.writeText(url); aviso('Enlace copiado'); } catch (e) { prompt('Copia el enlace:', url); } };
}
async function pantallaRespuesta(id) {
  if (!puedeVer('formularios')) return sinPermiso();
  const r = await q(sb.from('respuestas_formulario').select('*,formularios(id,titulo,campos)').eq('id', id).single());
  const d = r.datos, etiquetas = {};
  (r.formularios.campos || []).forEach((c) => { etiquetas[c.id] = c.etiqueta; });
  Object.assign(etiquetas, { tutor_nombre: 'Tutor', tutor_telefono: 'Teléfono del tutor', tutor_autoriza: 'Autorización del tutor' });
  const filas = Object.entries(d).map(([k, v]) => `<dt>${esc(etiquetas[k] || k)}</dt><dd>${esc(v === true ? 'Sí' : v === false ? 'No' : (k === 'fecha_nacimiento' && v ? fechaCorta(v) + ` (${edad(v)} años)` : v))}</dd>`).join('');
  const ed = puedeEditar('formularios');
  pintar(cabecera(`${d.nombre || 'Respuesta'} ${d.apellidos || ''}`, { volver: `#/formulario/${r.formularios.id}`, sub: r.formularios.titulo }) + `<main class="cont">
    <div class="tarjeta"><dl class="datos">${filas}<dt>Privacidad</dt><dd>${r.acepta_privacidad ? 'Aceptada' : 'No'}</dd><dt>Enviada</dt><dd>${new Date(r.enviada_en).toLocaleString('es-ES')}</dd></dl></div>
    ${ed ? `<div class="botones">${r.revisada ? '' : '<button class="btn sec" id="rev">Marcar revisada</button>'}${!r.alumna_id && puedeEditar('alumnas') ? '<button class="btn pri" id="crear">Crear alumna</button>' : ''}</div>` : ''}
    ${r.alumna_id ? `<a class="btn sec" href="#/alumna/${r.alumna_id}">Ver ficha de la alumna</a>` : ''}
  </main>`, 'mas');
  const rv = document.getElementById('rev');
  if (rv) rv.onclick = async () => { try { await q(sb.from('respuestas_formulario').update({ revisada: true }).eq('id', id)); router(); } catch (e) { aviso(traducirError(e), true); } };
  const cr = document.getElementById('crear');
  if (cr) cr.onclick = async () => {
    try {
      const a = await q(sb.from('alumnas').insert({ nombre: d.nombre || 'Sin nombre', apellidos: d.apellidos || null, fecha_nacimiento: d.fecha_nacimiento || null, telefono: d.telefono || null, email: d.email || null, tutor_nombre: d.tutor_nombre || null, tutor_telefono: d.tutor_telefono || null, notas: d.clase ? 'Interesada en: ' + d.clase : null }).select().single());
      await q(sb.from('respuestas_formulario').update({ alumna_id: a.id, revisada: true }).eq('id', id));
      aviso('Alumna creada'); location.hash = `#/alumna/${a.id}`;
    } catch (e) { aviso(traducirError(e), true); }
  };
}

/* Formulario público (sin cuenta): index.html?f=slug */
async function formularioPublico(slug) {
  $app.innerHTML = '<div class="cargando">Cargando…</div>';
  const { data, error } = await sb.rpc('formulario_publico', { p_slug: slug });
  const f = data && data[0];
  const marco = (cuerpo) => `<header class="cab"><img class="logo" src="icons/logo.png" alt="Blackstars"><div class="t"><div class="sup">Academia Blackstars</div><h1>${esc(f ? f.titulo : 'Formulario')}</h1></div></header><main class="cont">${cuerpo}</main>`;
  if (error || !f) { $app.innerHTML = marco(vacio('Este formulario no está disponible o ya se ha cerrado.')); return; }
  const campos = f.campos || [];
  const html = campos.map((c) => {
    if (c.tipo === 'tutor') return `<div id="bloqueTutor" class="form"><div class="seccion">Madre, padre o tutor</div>
      ${campoHtml({ k: 'tutor_nombre', label: 'Nombre del tutor' })}${campoHtml({ k: 'tutor_telefono', label: 'Teléfono del tutor', tipo: 'tel' })}
      <label class="check"><input type="checkbox" name="tutor_autoriza"><span>Soy la madre, el padre o el tutor legal y autorizo esta inscripción y el tratamiento de sus datos.</span></label></div>`;
    const t = { texto: 'texto', pregunta: 'textarea', fecha: 'fecha', tel: 'tel', email: 'email' }[c.tipo] || 'texto';
    return campoHtml({ k: c.id, label: c.etiqueta, tipo: t, req: c.obligatorio });
  }).join('');
  $app.innerHTML = marco(`${f.descripcion ? `<div class="tarjeta" style="white-space:pre-wrap">${esc(f.descripcion)}</div>` : ''}
    <form class="form tarjeta" id="frm">${html}
      <div class="tarjeta" style="font-size:13px;color:var(--texto2);white-space:pre-wrap;max-height:180px;overflow:auto;box-shadow:none">${esc(f.texto_privacidad || '')}</div>
      <label class="check"><input type="checkbox" name="acepta" required><span>He leído y acepto el aviso de privacidad *</span></label>
      <button class="btn pri ancho">Enviar</button></form>`);
  const form = document.getElementById('frm');
  form.onsubmit = async (ev) => {
    ev.preventDefault();
    const datos = {};
    campos.forEach((c) => {
      if (c.tipo === 'tutor') { datos.tutor_nombre = form.tutor_nombre.value.trim(); datos.tutor_telefono = form.tutor_telefono.value.trim(); datos.tutor_autoriza = form.tutor_autoriza.checked; }
      else datos[c.id] = (form.elements[c.id].value || '').trim();
    });
    const e = edad(datos.fecha_nacimiento);
    if (e != null && e < 18 && datos.tutor_nombre !== undefined && (!datos.tutor_nombre || !datos.tutor_telefono)) { aviso('Para menores hay que rellenar los datos del tutor', true); return; }
    if (e != null && e < 14 && !datos.tutor_autoriza) { aviso('Para menores de 14 años la madre, el padre o el tutor debe marcar la autorización', true); return; }
    const btn = form.querySelector('button'); btn.disabled = true; btn.textContent = 'Enviando…';
    const { error: er } = await sb.rpc('enviar_respuesta', { p_slug: slug, p_datos: datos, p_acepta: form.acepta.checked });
    if (er) { aviso(traducirError(er), true); btn.disabled = false; btn.textContent = 'Enviar'; return; }
    $app.innerHTML = marco(`<div class="tarjeta" style="text-align:center;padding:30px 20px"><div style="font-size:40px">⭐</div><h2 style="margin-top:8px">¡Gracias!</h2><p style="color:var(--texto2)">Hemos recibido tus datos. La academia se pondrá en contacto contigo.</p></div>`);
  };
}

/* Enlace de la historia de Instagram (sin cuenta): index.html?r=ritmo-latino  (migración 040)
   La chica deja nombre y teléfono, acepta la privacidad y ve la información. Le llega un aviso a quien ve Escuelas amigas. */
async function registroEscuela(enlace) {
  $app.innerHTML = '<div class="cargando">Cargando…</div>';
  const { data, error } = await sb.rpc('escuela_registro_publico', { p_enlace: enlace });
  const c = data && data[0];
  const marco = (cuerpo) => `<main class="cont ig-pag"><img class="ig-logo" src="icons/logo.png" alt="Academia Blackstars">${cuerpo}</main>`;
  if (error || !c) { $app.innerHTML = marco(`<h1>Academia Blackstars</h1>${vacio('Este enlace ya no está disponible.')}`); return; }
  const clase = esc(c.clase || 'Nueva clase');
  $app.innerHTML = marco(`<h1>${clase}</h1>${c.profesora ? `<div class="ig-sub">con ${esc(c.profesora)}</div>` : ''}
    <p class="ig-intro">Déjanos tu nombre y tu teléfono y te pasamos toda la información 💜</p>
    <form class="form tarjeta" id="frm" novalidate>
      ${campoHtml({ k: 'nombre', label: 'Nombre', req: true })}
      ${campoHtml({ k: 'telefono', label: 'Teléfono (WhatsApp)', tipo: 'tel', req: true })}
      <label class="check"><input type="checkbox" name="acepta" required><span>Acepto que la Academia Blackstars guarde mi nombre y mi teléfono para enviarme por WhatsApp información de esta clase. <a href="#" id="verPriv">Aviso de privacidad</a></span></label>
      <div class="ig-priv" id="priv" hidden>Responsable: Academia Blackstars. Finalidad: enviarte información de esta clase por WhatsApp. Tus datos no se ceden a nadie y solo los ve el equipo de la academia. Puedes pedir que los borremos en cualquier momento escribiéndonos por WhatsApp.</div>
      <button class="btn pri ancho">Quiero la información</button></form>`);
  const form = document.getElementById('frm');
  document.getElementById('verPriv').onclick = (ev) => { ev.preventDefault(); document.getElementById('priv').hidden = false; };
  form.onsubmit = async (ev) => {
    ev.preventDefault();
    const nombre = form.nombre.value.trim(), tel = form.telefono.value.trim();
    if (nombre.length < 2) { aviso('Escribe tu nombre', true); form.nombre.focus(); return; }
    if (tel.replace(/\D/g, '').length < 9) { aviso('Revisa el teléfono', true); form.telefono.focus(); return; }
    if (!form.acepta.checked) { aviso('Marca la casilla de privacidad para continuar', true); return; }
    const btn = form.querySelector('button'); btn.disabled = true; btn.textContent = 'Enviando…';
    const { error: er } = await sb.rpc('escuela_apuntarse', { p_enlace: enlace, p_nombre: nombre, p_telefono: tel, p_acepta: true });
    if (er) { aviso(traducirError(er), true); btn.disabled = false; btn.textContent = 'Quiero la información'; return; }
    const pila = esc(nombre.split(/\s+/)[0]);
    $app.innerHTML = marco(`<div class="ig-ok">✓</div><h1>¡Listo, ${pila}! Ya estás apuntada 💃</h1>
      <div class="tarjeta ig-info">
        <p>Estamos formando un <b>grupo nuevo de ${clase}${c.profesora ? ` con ${esc(c.profesora)}` : ''}</b> y hay pocas plazas.</p>
        ${c.quedan > 0 ? `<p>🎁 Las primeras inscripciones que se formalicen tendrán <b>${eur(c.euros)} de descuento en su primera cuota</b> con el código <b>${esc(c.codigo)}</b>.</p>` : ''}
      </div>
      <div class="tarjeta ig-wa">📲 <b>En breve recibirás toda la información por WhatsApp.</b></div>`);
  };
}

/* ---------- permisos (solo admin) ---------- */
// Borrar a una persona del equipo: no podrá volver a entrar y desaparece de Equipo; lo que apuntó sigue con su nombre
async function pantallaBorrarPersona(p) {
  const volver = `#/permisos?p=${p.id}`;
  const prof = await intentar(() => q(sb.from('profesoras').select('id,nombre').eq('perfil_id', p.id).maybeSingle()));
  pintar(cabecera('Borrar persona', { volver, sub: esc(p.nombre) }) + `<main class="cont">
    <div class="tarjeta borrar-clase"><p><b>Si la borras:</b></p><ul>
      <li>No podrá volver a entrar en la app con ese correo.</li>
      <li>Desaparece de Equipo y se borran sus permisos.</li>
      <li>Lo que apuntó (cobros, incidencias, notas…) <b>se queda</b>, con su nombre como autora.</li>
      ${prof ? `<li>Su ficha de profesora (<b>${esc(prof.nombre)}</b>) se queda en Profesoras, sin acceso a la app. Si también sobra, bórrala desde allí.</li>` : ''}
    </ul><p class="nota">Borrar no se puede deshacer.${p.activo ? ' Si solo deja de trabajar un tiempo, mejor dala de baja: podrás volver a darla de alta.' : ''}</p></div>
    ${p.activo ? '<button class="btn pri" id="baja">Mejor darla de baja</button>' : ''}
    <button class="btn peligro" id="borrar">${ico('papelera', 18)} Borrar para siempre</button>
    <a class="btn sec" href="${volver}">Cancelar</a>
  </main>`, 'mas');
  const bb = document.getElementById('baja');
  if (bb) bb.onclick = async () => {
    bb.disabled = true;
    try { await q(sb.from('perfiles').update({ activo: false }).eq('id', p.id)); aviso('Dada de baja'); location.hash = volver; } catch (e) { aviso(traducirError(e), true); bb.disabled = false; }
  };
  const b = document.getElementById('borrar');
  b.onclick = async () => {
    if (!confirm(`¿Seguro? ${p.nombre} se borrará para siempre.`)) return;
    b.disabled = true;
    try {
      // El perfil no se elimina (lo que apuntó sigue con su nombre): se marca como borrado y sin acceso
      await q(sb.from('perfiles').update({ activo: false, borrado_en: new Date().toISOString() }).eq('id', p.id));
      await q(sb.from('permisos').delete().eq('perfil_id', p.id));
      await q(sb.from('profesoras').update({ perfil_id: null }).eq('perfil_id', p.id));
      aviso('Persona borrada'); location.hash = '#/equipo';
    } catch (e) { aviso(e.message || traducirError(e), true); b.disabled = false; }
  };
}

async function pantallaPermisos(params) {
  if (!S.admin) return sinPermiso();
  const perfiles = await q(sb.from('perfiles').select('*').neq('id', S.usuario.id).order('nombre'));
  const sel = params.get('p');
  if (!sel) { location.hash = '#/equipo'; return; }
  const p = perfiles.find((x) => x.id === sel && !x.borrado_en);
  if (p && params.get('borrar')) return pantallaBorrarPersona(p);
  const filas = p ? await q(sb.from('permisos').select('*').eq('perfil_id', p.id)) : [];
  const per = {}; filas.forEach((f) => { per[f.modulo] = f; });
  const soloSuyo = esProfesora(per);
  // Correo y teléfono para el mensaje de acceso: salen de su ficha de profesora si la tiene (el correo de acceso no se guarda en la app)
  const ficha = p ? await intentar(() => q(sb.from('profesoras').select('email,telefono').eq('perfil_id', p.id).maybeSingle())) : null;
  const guia = soloSuyo ? 'profesora' : /adela/i.test(p ? p.nombre : '') || (per.documentos && per.documentos.puede_ver) ? 'adela' : 'maria';
  pintar(cabecera(p ? p.nombre : 'Permisos', { volver: '#/equipo', sub: p ? esc(resumenPersona(p, filas).tipo) : '' }) + `<main class="cont">
    ${p ? `${p.activo && p.rol !== 'admin' ? `<button class="btn sec ancho" data-ir="#/vista/p/${p.id}">${ico('ojo')} Ver la app como ${esc(String(p.nombre).trim().split(/\s+/)[0])}</button>` : ''}
    ${p.activo && p.rol !== 'admin' ? `<div class="tarjeta"><h3>Enviarle el acceso</h3><p class="nota" style="margin:4px 0 10px">Le manda por WhatsApp el enlace de la app, cómo instalarla y su guía. La contraseña no va: si no la recuerda, que pulse "He olvidado la contraseña".</p>
      <div class="campo"><label for="correo-acc">Su correo</label><input id="correo-acc" type="email" placeholder="el correo con el que entra" value="${esc(ficha && ficha.email ? ficha.email : '')}"></div>
      <button class="btn verde ancho" id="wa-acc">${ico('wa')} Enviar acceso por WhatsApp</button>
      <button class="btn sec ancho" id="copiar-acc">${ico('copiar')} Copiar mensaje</button></div>` : ''}
    <div class="tarjeta"><h3>Plantillas</h3><p class="nota" style="margin:4px 0 10px">Un toque pone los permisos típicos. Luego puedes cambiar los que quieras abajo.</p>
      <div class="filtros tipos-ini">${Object.entries(PLANTILLAS).map(([k, t]) => `<button data-plantilla="${k}">${t.nombre}</button>`).join('')}</div></div>
    <div class="tarjeta">
      <div class="perm"><span class="cab-p" style="text-align:left">Módulo</span><span class="cab-p">Ver</span><span class="cab-p">Editar</span></div>
      ${MODULOS.map(([m, t]) => { const v = per[m] && per[m].puede_ver, e = per[m] && per[m].puede_escribir;
        return `<div class="perm"><span style="font-weight:600">${t}${m === 'iniciativas' && per[m] && per[m].solo_propias && !soloSuyo ? '<br><small style="font-weight:400;color:var(--texto2)">Propone y ve las suyas</small>' : ''}</span><button class="${v ? 'on' : ''}" data-m="${m}" data-a="ver" aria-label="Ver ${t}" aria-pressed="${!!v}">${ico('ojo')}</button><button class="${e ? 'on' : ''}" data-m="${m}" data-a="editar" aria-label="Editar ${t}" aria-pressed="${!!e}">${ico('lapiz')}</button></div>`; }).join('')}
    </div>
    <label class="check"><input type="checkbox" id="solo" ${soloSuyo ? 'checked' : ''}><span><b>Solo ve lo suyo</b><br><span style="font-size:13px;color:var(--texto2)">Para profesoras: solo sus clases, sus alumnas, sus incidencias y sus eventos. Enlaza antes su ficha en Profesoras.</span></span></label>
    <div class="campo"><label for="nom">Nombre que se muestra</label><input id="nom" value="${esc(p.nombre)}"></div>
    <p style="font-size:13px;color:var(--texto2);margin:0">Ojo = puede ver. Lápiz = puede editar. Quien edita un módulo también lo ve. Borrar definitivamente es solo de la administración.</p>
    <div class="seccion">Dar de baja o borrar</div>
    <div class="tarjeta baja-persona">${p.activo
      ? `<p><b>Dar de baja</b><br><span class="sub-baja">Deja de poder entrar en la app. Se guardan sus permisos y puedes volver a darla de alta cuando quieras.</span></p>
        <button class="btn sec ancho" id="baja">Dar de baja</button>`
      : `<p><span class="chip no">De baja</span> <b>No puede entrar en la app.</b><br><span class="sub-baja">Sus permisos están guardados por si vuelve.</span></p>
        <button class="btn pri ancho" id="alta">Volver a dar de alta</button>`}</div>
    <a class="btn peligro ancho" href="#/permisos?p=${p.id}&borrar=1">${ico('papelera', 18)} Borrar para siempre</a>`
    : vacio('Todavía no hay más personas. Cuando quieras dar acceso a alguien, créale un usuario y aparecerá aquí sin ningún permiso.')}
  </main>`, 'mas');
  if (!p) return;
  const msjAcceso = () => {
    const url = new URL('./', location.href).href, correo = document.getElementById('correo-acc').value.trim();
    return `Hola ${p.nombre.split(' ')[0]}, aquí tienes la app de Academia Blackstars: ${url}\nÁbrela en el navegador del móvil y entra con ${correo ? `tu correo (${correo})` : 'tu correo'} y tu contraseña. Si no la recuerdas, pulsa "He olvidado la contraseña".\n\nPara tenerla como app: en Android pulsa los tres puntos de arriba y luego "Añadir a pantalla de inicio" o "Instalar app". En iPhone ábrela con Safari, pulsa el botón de compartir y luego "Añadir a pantalla de inicio".\n\nTu guía: ${url}guia/${guia}/`;
  };
  const bwa = document.getElementById('wa-acc');
  if (bwa) {
    const tel = ficha && ficha.telefono ? ficha.telefono.replace(/\D/g, '') : '';
    bwa.onclick = () => window.open(`https://wa.me/${tel ? (tel.length === 9 ? '34' + tel : tel) : ''}?text=${encodeURIComponent(msjAcceso())}`, '_blank', 'noopener');
    document.getElementById('copiar-acc').onclick = async () => { try { await navigator.clipboard.writeText(msjAcceso()); aviso('Copiado'); } catch (e) { aviso('No se pudo copiar', true); } };
  }
  $app.querySelectorAll('[data-plantilla]').forEach((b) => b.onclick = async () => {
    const t = PLANTILLAS[b.dataset.plantilla];
    if (!confirm(`¿Poner a ${p.nombre} los permisos de "${t.nombre}"? Se cambian los que tiene ahora.`)) return;
    try {
      await q(sb.from('permisos').delete().eq('perfil_id', p.id));
      await q(sb.from('permisos').insert(filasPlantilla(t, p.id)));
      aviso(`Permisos de ${t.nombre} puestos`); router();
    } catch (e) { aviso(traducirError(e), true); }
  });
  const guardar = async (m, ver, editar) => {
    // Iniciativas guarda su propio "solo las suyas" (recepción propone y ve las suyas)
    const solo = m === 'iniciativas' && per[m] ? !!per[m].solo_propias : document.getElementById('solo').checked;
    try {
      if (!ver && !editar) await q(sb.from('permisos').delete().eq('perfil_id', p.id).eq('modulo', m));
      else await q(sb.from('permisos').upsert({ perfil_id: p.id, modulo: m, puede_ver: ver, puede_escribir: editar, solo_propias: solo }));
      per[m] = ver || editar ? { puede_ver: ver, puede_escribir: editar, solo_propias: solo } : undefined;
      aviso('Permiso guardado');
    } catch (e) { aviso(traducirError(e), true); }
  };
  $app.querySelectorAll('.perm button').forEach((b) => b.onclick = async () => {
    const m = b.dataset.m, cur = per[m] || {};
    let ver = !!cur.puede_ver, ed = !!cur.puede_escribir;
    if (b.dataset.a === 'ver') { ver = !ver; if (!ver) ed = false; } else { ed = !ed; if (ed) ver = true; }
    await guardar(m, ver, ed);
    const fila = b.parentElement.querySelectorAll('button');
    fila[0].classList.toggle('on', ver); fila[1].classList.toggle('on', ed);
    fila[0].setAttribute('aria-pressed', ver); fila[1].setAttribute('aria-pressed', ed);
  });
  document.getElementById('solo').onchange = async (ev) => {
    let u = sb.from('permisos').update({ solo_propias: ev.target.checked }).eq('perfil_id', p.id);
    if (!ev.target.checked) u = u.neq('modulo', 'iniciativas');
    try { await q(u); aviso(ev.target.checked ? 'Ahora solo ve lo suyo' : 'Ahora ve todo lo de sus módulos'); } catch (e) { aviso(traducirError(e), true); }
  };
  const cambiarAlta = (activo) => async () => {
    if (!activo && !confirm(`¿Dar de baja a ${p.nombre}? No podrá entrar en la app hasta que la vuelvas a dar de alta.`)) return;
    try { await q(sb.from('perfiles').update({ activo }).eq('id', p.id)); aviso(activo ? 'Dada de alta otra vez' : 'Dada de baja'); router(); } catch (e) { aviso(traducirError(e), true); }
  };
  const bb = document.getElementById('baja'), ba = document.getElementById('alta');
  if (bb) bb.onclick = cambiarAlta(false);
  if (ba) ba.onclick = cambiarAlta(true);
  document.getElementById('nom').onchange = async (ev) => {
    const n = ev.target.value.trim(); if (!n) return;
    try { await q(sb.from('perfiles').update({ nombre: n }).eq('id', p.id)); S.nombres[p.id] = n; aviso('Nombre guardado'); } catch (e) { aviso(traducirError(e), true); }
  };
}

/* ======================================================================
   LOGROS: retos del mes para profesoras y estrellas semanales para alumnas
   ====================================================================== */
const MAX_RETOS = 5, SEMANAS = 4;
const CATEG = [['esfuerzo', 'Esfuerzo'], ['tareas', 'Tareas'], ['actitud', 'Actitud']];
const mesDe = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-01`;
const mesParam = (params) => /^\d{4}-\d{2}$/.test(params.get('mes') || '') ? params.get('mes') + '-01' : mesDe();
const mesCorto = (mes) => mes.slice(0, 7);
const nombreMes = (mes) => capital(aFecha(mes).toLocaleDateString('es-ES', { month: 'long', year: 'numeric' }));
const otroMes = (mes, n) => { const d = aFecha(mes); return mesDe(new Date(d.getFullYear(), d.getMonth() + n, 1)); };
const semanaHoy = (mes) => mes === mesDe() ? Math.min(SEMANAS, Math.ceil(new Date().getDate() / 7)) : 1;
const textoSemana = (mes, s) => { const fin = new Date(aFecha(mes).getFullYear(), aFecha(mes).getMonth() + 1, 0).getDate(); return `del ${(s - 1) * 7 + 1} al ${s === SEMANAS ? fin : s * 7}`; };
const gestionaLogros = () => S.admin || (puedeEditar('logros') && !(S.permisos.logros && S.permisos.logros.solo_propias));
const pct = (a, b) => b ? Math.round((a / b) * 100) : 0;
const barra = (p) => `<div class="barra"><i style="width:${Math.min(100, p)}%"></i></div>`;
const totalEstrellas = (e) => (+e.esfuerzo || 0) + (+e.tareas || 0) + (+e.actitud || 0);
const MAX_ALUMNA = CATEG.length * 3 * SEMANAS;
function selectorMes(mes, base) {
  return `<div class="mes"><button data-ir="${base}mes=${mesCorto(otroMes(mes, -1))}" aria-label="Mes anterior">${ico('volver')}</button><h2>${nombreMes(mes)}</h2><button data-ir="${base}mes=${mesCorto(otroMes(mes, 1))}" aria-label="Mes siguiente">${ico('sig')}</button></div>`;
}
// Su ficha de profesora: id por la función del servidor (no necesita permiso de Profesoras)
// Se pregunta una vez por sesión y se guarda (antes se preguntaba en cada pantalla)
async function miProfesora() {
  const uid = S.usuario && S.usuario.id;
  if (!S.miProf || S.miProf.uid !== uid) S.miProf = { uid, id: intentar(() => q(sb.rpc('mi_profesora'))) };
  const id = await S.miProf.id;
  if (!(id && typeof id === 'string')) S.miProf = null;   // si falló, se vuelve a preguntar la próxima vez
  return id && typeof id === 'string' ? { id, nombre: S.perfil ? S.perfil.nombre : '', perfil_id: S.usuario.id } : null;
}

async function pantallaLogros(params) {
  if (!puedeVer('logros')) return sinPermiso();
  const mes = mesParam(params), gestiona = gestionaLogros();
  // Todo a la vez: retos (con lo cumplido), recompensa, profesoras, clases y estrellas del mes
  const [retos, meses, yo, profes, clases, estrellas] = await Promise.all([
    q(sb.from('logros_retos').select('id,titulo,logros_cumplidos(reto_id,profesora_id,semana,marcado_por)').eq('mes', mes).order('creado_en')),
    q(sb.from('logros_meses').select('recompensa').eq('mes', mes)),
    gestiona ? null : miProfesora(),
    gestiona ? q(sb.from('profesoras').select('id,nombre').eq('activa', true).order('nombre')) : null,
    // Clases para puntuar a las alumnas (a una profesora con "solo lo suyo" solo le llegan las suyas)
    intentar(() => q(sb.from('clases').select('id,nombre,inscripciones(alumna_id,fecha_baja),' + SEL_HOR).eq('activa', true).is('escuela_amiga_id', null))),
    intentar(() => q(sb.from('logros_estrellas').select('clase_id,esfuerzo,tareas,actitud').eq('mes', mes)))
  ]);
  const recompensa = meses[0] ? meses[0].recompensa || '' : '';
  const cumplidos = retos.flatMap((r) => r.logros_cumplidos || []);
  // La profesora marca "Hecho" el reto de esta semana desde aquí (a la administración le llega el aviso)
  const marca = !gestiona && yo && puedeEditar('logros') && mes === mesDe(), sHoy = semanaHoy(mes);
  const hechoYo = (rid) => cumplidos.find((c) => c.reto_id === rid && c.profesora_id === (yo && yo.id) && c.semana === sHoy);
  const botonHecho = (r) => { const h = hechoYo(r.id), mio = h && h.marcado_por === S.usuario.id;
    return `<button class="btn-hecho ${h ? 'on' : ''}" data-hecho="${r.id}" ${h && !mio ? 'disabled' : ''} aria-pressed="${!!h}">${h ? '✓ Hecho' : 'Hecho'}</button>`; };
  const profesoras = gestiona ? profes : (yo ? [yo] : []);
  const posibles = retos.length * SEMANAS;
  const tarjetaProfe = (p) => {
    const n = cumplidos.filter((c) => c.profesora_id === p.id).length, v = pct(n, posibles);
    return `<a class="tarjeta-clase" href="#/logros/profesora/${p.id}?mes=${mesCorto(mes)}">
      <div class="tc-cab"><h2>${esc(p.nombre)}</h2><span class="contador ${v >= 100 ? 'oro' : ''}">${v}%</span></div>
      ${barra(v)}<div class="tc-pie"><span>${n} de ${posibles} conseguidos</span>${ico('sig', 18)}</div></a>`;
  };
  clases.sort((a, b) => ordenClase(a) - ordenClase(b));
  const tarjetaClase = (c) => {
    const n = (c.inscripciones || []).filter((i) => !i.fecha_baja).length;
    const v = pct(estrellas.filter((e) => e.clase_id === c.id).reduce((a, e) => a + totalEstrellas(e), 0), n * MAX_ALUMNA);
    return `<a class="tarjeta-clase" href="#/logros/clase/${c.id}?mes=${mesCorto(mes)}">
      <div class="tc-cab"><h2>${esc(c.nombre)}</h2><span class="contador">${n}</span></div>
      <div class="tc-hor">${ico('clases', 16)} ${esc(textoHorario(c))}</div>
      ${barra(v)}<div class="tc-pie"><span>Media de la clase: ${v}%</span>${ico('sig', 18)}</div></a>`;
  };
  pintar(cabecera('Logros', { volver: volverDe('logros'), sub: 'Retos de profesoras y estrellas de alumnas' }) + `<main class="cont">
    ${selectorMes(mes, '#/logros?')}
    <div class="tarjeta-caja"><span class="ico-caja">${ico('evento', 26)}</span><span class="txt"><b>Recompensa del mes</b>
      ${gestiona ? `<input id="recompensa" class="input-oro" placeholder="Ej.: entrada a un taller" value="${esc(recompensa)}">` : `<span>${esc(recompensa || 'Aún sin decidir')}</span>`}</span></div>
    <div class="seccion">Retos del mes (${retos.length}/${MAX_RETOS})</div>
    <div class="lista">${retos.map((r, i) => `<div class="fila"><span class="ini">${i + 1}</span><span class="txt"><div class="tit envolver">${esc(r.titulo)}</div></span>
      ${gestiona ? `<button class="quitar-r" data-quitar="${r.id}" aria-label="Quitar reto">Quitar</button>` : marca ? botonHecho(r) : ''}</div>`).join('') || vacio(gestiona ? 'Aún no hay retos este mes. Añade de 1 a 5.' : 'Aún no hay retos este mes.')}</div>
    ${gestiona && retos.length < MAX_RETOS ? `<a class="btn sec" href="#/logros/reto?mes=${mesCorto(mes)}">${ico('mas')} Añadir reto</a>` : ''}
    ${retos.length ? `<p class="nota">${marca ? `Toca <b>Hecho</b> cuando cumplas un reto esta semana (semana ${sHoy}, ${textoSemana(mes, sHoy)}). Se suma al momento y la administración lo revisa.` : 'Cada reto se marca por semana (4 semanas). Todos valen lo mismo.'}</p>` : ''}
    <div class="seccion">${gestiona ? 'Profesoras' : 'Mi progreso'}</div>
    <div class="lista">${profesoras.map(tarjetaProfe).join('') || vacio(gestiona ? 'No hay profesoras activas.' : 'Tu usuario aún no está enlazado con tu ficha de profesora. Pídeselo a la administración.')}</div>
    <div class="seccion">Estrellas de alumnas</div>
    <div class="lista">${clases.map(tarjetaClase).join('') || vacio('No hay clases.')}</div>
  </main>`, 'mas');
  const rec = document.getElementById('recompensa');
  if (rec) rec.onchange = async () => {
    try { await q(sb.from('logros_meses').upsert({ mes, recompensa: rec.value.trim() || null })); aviso('Recompensa guardada'); } catch (e) { aviso(traducirError(e), true); }
  };
  $app.querySelectorAll('[data-hecho]').forEach((b) => b.onclick = async () => {
    const on = b.classList.contains('on'); b.disabled = true;
    try {
      if (on) await q(sb.from('logros_cumplidos').delete().eq('reto_id', b.dataset.hecho).eq('profesora_id', yo.id).eq('semana', sHoy));
      else await q(sb.from('logros_cumplidos').insert({ reto_id: b.dataset.hecho, profesora_id: yo.id, semana: sHoy }));
      aviso(on ? 'Quitado' : '¡Hecho! 🎉'); router();
    } catch (e) { aviso(traducirError(e), true); b.disabled = false; }
  });
  $app.querySelectorAll('[data-quitar]').forEach((b) => b.onclick = async () => {
    if (!confirm('¿Quitar este reto del mes? Se perderá lo marcado en él.')) return;
    try { await q(sb.from('logros_retos').delete().eq('id', b.dataset.quitar)); aviso('Reto quitado'); router(); } catch (e) { aviso(traducirError(e), true); }
  });
}

async function formReto(params) {
  if (!gestionaLogros()) return sinPermiso();
  const mes = mesParam(params);
  const [plantillas, retos] = await Promise.all([
    q(sb.from('logros_plantillas').select('id,titulo').eq('activa', true).order('creado_en')),
    q(sb.from('logros_retos').select('titulo').eq('mes', mes))
  ]);
  const usados = new Set(retos.map((r) => r.titulo));
  const libres = plantillas.filter((p) => !usados.has(p.titulo));
  const volver = `#/logros?mes=${mesCorto(mes)}`;
  pintar(cabecera('Añadir reto', { volver, sub: nombreMes(mes) + ` · ${retos.length}/${MAX_RETOS}` }) + `<main class="cont">
    ${retos.length >= MAX_RETOS ? vacio('Este mes ya tiene 5 retos, que es el máximo.') : `
    ${libres.length ? `<div class="seccion">Retos fijos (un toque y listo)</div>
      <div class="lista">${libres.map((p) => `<button class="fila fila-btn" data-plantilla="${esc(p.titulo)}"><span class="ini">${ico('evento', 18)}</span><span class="txt"><div class="tit envolver">${esc(p.titulo)}</div></span>${ico('mas')}</button>`).join('')}</div>` : ''}
    <div class="seccion">O escribe uno nuevo</div>
    <form class="form" id="f">
      <div class="campo"><label for="titulo">Reto</label><input id="titulo" maxlength="120" placeholder="Ej.: Trae una idea de coreografía" required></div>
      <label class="check"><input type="checkbox" id="fijo"><span><b>Guardarlo también como reto fijo</b><br><span class="nota">Así lo tendrás a mano otros meses.</span></span></label>
      <button class="btn pri" type="submit">${ico('mas')} Añadir al mes</button>
    </form>`}
  </main>`, 'mas');
  const anadir = async (titulo, fijo) => {
    try {
      await q(sb.from('logros_retos').insert({ mes, titulo }));
      if (fijo && !plantillas.some((p) => p.titulo === titulo)) await intentar(() => q(sb.from('logros_plantillas').insert({ titulo })));
      aviso('Reto añadido'); location.hash = volver;
    } catch (e) { aviso(/Máximo 5/.test(e.message || '') ? 'Este mes ya tiene 5 retos, que es el máximo.' : traducirError(e), true); }
  };
  $app.querySelectorAll('[data-plantilla]').forEach((b) => b.onclick = () => { b.disabled = true; anadir(b.dataset.plantilla, false); });
  const f = document.getElementById('f');
  if (f) f.onsubmit = (ev) => { ev.preventDefault(); const t = document.getElementById('titulo').value.trim(); if (t) anadir(t, document.getElementById('fijo').checked); };
}

async function pantallaLogrosProfesora(id, params) {
  if (!puedeVer('logros')) return sinPermiso();
  const mes = mesParam(params), gestiona = gestionaLogros();
  const [p0, retos, yo] = await Promise.all([
    gestiona ? q(sb.from('profesoras').select('id,nombre,perfil_id').eq('id', id).single()) : null,
    q(sb.from('logros_retos').select('id,titulo').eq('mes', mes).order('creado_en')),
    gestiona ? null : miProfesora()
  ]);
  const prof = p0 || (yo && yo.id === id ? yo : null);
  if (!prof) return sinPermiso();
  const cumplidos = retos.length ? await q(sb.from('logros_cumplidos').select('reto_id,semana,marcado_por').eq('profesora_id', id).in('reto_id', retos.map((r) => r.id))) : [];
  const hecho = new Set(cumplidos.map((c) => c.reto_id + '|' + c.semana));
  // Lo que marcó ella misma (la administración lo ve con un punto para comprobarlo)
  const suyo = new Set(cumplidos.filter((c) => c.marcado_por && c.marcado_por === prof.perfil_id).map((c) => c.reto_id + '|' + c.semana));
  const propia = !gestiona && yo && yo.id === id && puedeEditar('logros');
  const posibles = retos.length * SEMANAS, sHoy = semanaHoy(mes), enCurso = mes === mesDe();
  // La profesora marca el mes en curso hasta la semana de hoy, y solo deshace lo que marcó ella
  const tocable = (r, s) => gestiona || (propia && enCurso && s <= sHoy && (!hecho.has(r + '|' + s) || suyo.has(r + '|' + s)));
  const pintarPct = () => { const v = pct(hecho.size, posibles); document.getElementById('pct').textContent = v + '%'; document.querySelector('.tarjeta .barra i').style.width = Math.min(100, v) + '%'; document.getElementById('cuenta').textContent = `${hecho.size} de ${posibles} conseguidos`; };
  pintar(cabecera(propia ? 'Mis logros' : prof.nombre, { volver: propia ? '#/inicio' : `#/logros?mes=${mesCorto(mes)}`, sub: 'Logros · ' + nombreMes(mes) }) + `<main class="cont">
    ${selectorMes(mes, `#/logros/profesora/${id}?`)}
    <div class="tarjeta"><div class="tc-cab" style="display:flex;justify-content:space-between;align-items:center"><h2>Progreso del mes</h2><span class="contador" id="pct">0%</span></div>
      ${barra(0)}<div class="nota" id="cuenta"></div></div>
    ${retos.length ? retos.map((r) => `<div class="tarjeta reto"><h3>${esc(r.titulo)}</h3>
      <div class="semanas">${[1, 2, 3, 4].map((s) => { const k = r.id + '|' + s; return `<button class="${hecho.has(k) ? 'on' : ''} ${s === sHoy ? 'hoy' : ''} ${gestiona && suyo.has(k) ? 'suyo' : ''}" data-reto="${r.id}" data-s="${s}" ${tocable(r.id, s) ? '' : 'disabled'} aria-pressed="${hecho.has(k)}" title="Semana ${s}: ${textoSemana(mes, s)}">${ico('evento', 16)}<span>Sem. ${s}</span></button>`; }).join('')}</div></div>`).join('')
      : vacio('Aún no hay retos este mes.')}
    ${gestiona && retos.length ? `<p class="nota">Toca una semana para marcarla como conseguida. Vuelve a tocar para quitarla.${suyo.size ? ' <span class="punto-suyo"></span> = lo marcó ella; compruébalo y quítalo si no es cierto.' : ''}</p>` : ''}
    ${propia && retos.length && enCurso ? '<p class="nota">¿Lo has hecho? Toca la semana y se suma al momento. La administración lo revisa. Si te equivocas, vuelve a tocar para quitarlo.</p>' : ''}
  </main>`, propia ? 'inicio' : 'mas');
  pintarPct();
  $app.querySelectorAll('[data-reto]').forEach((b) => b.onclick = async () => {
    const k = b.dataset.reto + '|' + b.dataset.s, on = hecho.has(k);
    b.disabled = true;
    try {
      if (on) await q(sb.from('logros_cumplidos').delete().eq('reto_id', b.dataset.reto).eq('profesora_id', id).eq('semana', b.dataset.s));
      else await q(sb.from('logros_cumplidos').insert({ reto_id: b.dataset.reto, profesora_id: id, semana: +b.dataset.s }));
      on ? (hecho.delete(k), suyo.delete(k)) : (hecho.add(k), !gestiona && suyo.add(k));
      b.classList.toggle('on', !on); b.classList.remove('suyo'); b.setAttribute('aria-pressed', !on); pintarPct();
      if (!on && !gestiona) aviso('¡Sumado! 🎉');
    } catch (e) { aviso(traducirError(e), true); }
    b.disabled = !tocable(b.dataset.reto, +b.dataset.s);
  });
}

async function pantallaEstrellas(params) {
  if (!puedeVer('logros')) return sinPermiso();
  const clases = await intentar(() => q(sb.from('clases').select('id,nombre,privada,' + SEL_HOR).eq('activa', true).is('escuela_amiga_id', null)));
  const mias = clases.filter((c) => !c.privada).sort((a, b) => ordenClase(a) - ordenClase(b));
  if (!mias.length) return pintar(cabecera('Estrellas', { volver: '#/inicio' }) + `<main class="cont">${vacio('Todavía no tienes clases para dar estrellas.')}</main>`, 'inicio');
  const id = mias.some((c) => c.id === params.get('c')) ? params.get('c') : mias[0].id;
  return pantallaLogrosClase(id, params, { clases: mias, base: '#/estrellas?' });
}
async function pantallaLogrosClase(id, params, desdeInicio = null) {
  if (!puedeVer('logros')) return sinPermiso();
  const mes = mesParam(params), semana = Math.min(SEMANAS, Math.max(1, +params.get('s') || semanaHoy(mes)));
  const puede = puedeEditar('logros');
  const [c, est] = await Promise.all([
    q(sb.from('clases').select('id,nombre,inscripciones(fecha_baja,alumnas(id,nombre,apellidos))').eq('id', id).single()),
    q(sb.from('logros_estrellas').select('alumna_id,semana,esfuerzo,tareas,actitud').eq('clase_id', id).eq('mes', mes))
  ]);
  const alumnas = (c.inscripciones || []).filter((i) => !i.fecha_baja && i.alumnas).map((i) => i.alumnas)
    .sort((a, b) => (a.nombre || '').localeCompare(b.nombre || '', 'es'));
  const de = (aid, s) => est.find((e) => e.alumna_id === aid && +e.semana === s) || { alumna_id: aid, semana: s, esfuerzo: 0, tareas: 0, actitud: 0 };
  const totalMes = (aid) => est.filter((e) => e.alumna_id === aid).reduce((a, e) => a + totalEstrellas(e), 0);
  const base = desdeInicio ? `#/estrellas?c=${id}&mes=${mesCorto(mes)}&` : `#/logros/clase/${id}?mes=${mesCorto(mes)}&`;
  const ranking = alumnas.map((a) => ({ a, t: totalMes(a.id) })).sort((x, y) => y.t - x.t).filter((x) => x.t > 0).slice(0, 3);
  const estrellasHtml = (a, k) => { const v = +de(a.id, semana)[k] || 0;
    return [1, 2, 3].map((n) => `<button class="est ${n <= v ? 'on' : ''}" data-a="${a.id}" data-k="${k}" data-n="${n}" ${puede ? '' : 'disabled'} aria-label="${n} estrella${n > 1 ? 's' : ''}"><svg width="26" height="26" viewBox="0 0 24 24"><polygon points="12,2 14.9,8.6 22,9.3 16.6,14 18.2,21 12,17.3 5.8,21 7.4,14 2,9.3 9.1,8.6"/></svg></button>`).join(''); };
  pintar(cabecera(desdeInicio ? 'Estrellas' : c.nombre, { volver: desdeInicio ? '#/inicio' : `#/logros?mes=${mesCorto(mes)}`, sub: (desdeInicio ? esc(c.nombre) + ' · ' : 'Estrellas · ') + nombreMes(mes) }) + `<main class="cont">
    ${desdeInicio && desdeInicio.clases.length > 1 ? `<div class="filtros">${desdeInicio.clases.map((x) => `<button data-ir="#/estrellas?c=${x.id}&mes=${mesCorto(mes)}" class="${x.id === id ? 'on' : ''}">${esc(x.nombre)}</button>`).join('')}</div>` : ''}
    <div class="filtros">${[1, 2, 3, 4].map((s) => `<button data-ir="${base}s=${s}" class="${s === semana ? 'on' : ''}">Sem. ${s}</button>`).join('')}</div>
    <p class="nota" style="margin:-4px 2px 0">Semana ${semana}: ${textoSemana(mes, semana)} de ${aFecha(mes).toLocaleDateString('es-ES', { month: 'long' })}. De 1 a 3 estrellas en cada apartado.</p>
    ${ranking.length ? `<div class="tarjeta"><h3>Las que más brillan este mes</h3><div class="podio">${ranking.map((x, i) => `<div><span class="medalla m${i + 1}">${i + 1}</span><b>${esc(x.a.nombre)}</b><span>${pct(x.t, MAX_ALUMNA)}%</span></div>`).join('')}</div></div>` : ''}
    ${alumnas.map((a) => `<div class="tarjeta puntuar" data-al="${a.id}">
      <div class="p-cab"><b>${esc(a.nombre)} ${esc(a.apellidos || '')}</b><span class="chip mor" data-pct="${a.id}">${pct(totalMes(a.id), MAX_ALUMNA)}% del mes</span></div>
      ${CATEG.map(([k, t]) => `<div class="p-fila"><span>${t}</span><div class="estrellas">${estrellasHtml(a, k)}</div></div>`).join('')}
    </div>`).join('') || vacio('No hay alumnas inscritas en esta clase.')}
  </main>`, desdeInicio ? 'inicio' : 'mas');
  $app.querySelectorAll('.est').forEach((b) => b.onclick = async () => {
    const aid = b.dataset.a, k = b.dataset.k, n = +b.dataset.n;
    const fila = de(aid, semana), nuevo = +fila[k] === n ? n - 1 : n;   // tocar la última estrella encendida la apaga
    const datos = { alumna_id: aid, clase_id: id, mes, semana, esfuerzo: +fila.esfuerzo || 0, tareas: +fila.tareas || 0, actitud: +fila.actitud || 0, [k]: nuevo, modificado_en: new Date().toISOString() };
    try {
      await q(sb.from('logros_estrellas').upsert(datos, { onConflict: 'alumna_id,clase_id,mes,semana' }));
      const i = est.indexOf(fila); if (i >= 0) est[i] = datos; else est.push(datos);
      b.parentElement.querySelectorAll('.est').forEach((x) => x.classList.toggle('on', +x.dataset.n <= nuevo));
      $app.querySelector(`[data-pct="${aid}"]`).textContent = pct(totalMes(aid), MAX_ALUMNA) + '% del mes';
    } catch (e) { aviso(traducirError(e), true); }
  });
}

/* ======================================================================
   PASAR LISTA: la profesora marca en cada día de clase quién vino y quién faltó (tabla asistencias, migración 032)
   ====================================================================== */
// Días de clase del mes: los del horario, sin festivos ni clases anuladas
function diasDeClase(c, mes, festivos, anuladas) {
  const ds = new Set((c.clase_horarios || []).map((h) => h.dia_semana));
  return diasDelMes(mesCorto(mes)).filter((f) => ds.has(diaISO(aFecha(f))) && !festivos.has(f) && !anuladas.has(f));
}
const nombreLista = (a) => `${a.nombre}${a.apellidos ? ' ' + a.apellidos.trim().charAt(0) + '.' : ''}`;
/* ---------- limpieza ---------- */
/* Lista de limpieza (una nueva cada día) con cajones y checks, e inventario de productos de limpieza.
   Solo la administración y quien tenga el permiso "Limpieza" (María). Quién marcó y a qué hora lo pone el servidor (037). */
const LIMPIEZA = [
  ['espejos', 'Espejos y cristaleras', ['Limpiar el espejo principal.', 'Limpiar cristales de ventanales, marcos y rieles donde se junta el polvo.']],
  ['material', 'Material deportivo', ['Limpiar material deportivo.']],
  ['muebles', 'Muebles y decoración', ['Quitar polvo de recepción, mesas, sillas, bancos y estanterías.', 'Despolvar plantas, macetas, cuadros, altavoces...', 'Desinfectar pomos, interruptores de luz y mandos a distancia.']],
  ['escaleras', 'Escaleras', ['Barrer y fregar los peldaños de arriba hacia abajo.', 'Quitar polvo de los rodapiés/zócalos.', 'Desinfectar a fondo todo el pasamanos y la barandilla.']],
  ['suelo', 'Suelo de la sala', ['Barrer minuciosamente (incluidas esquinas y bajo muebles). Mover todo para barrer.', 'Fregar, también debajo de muebles y decoración.']],
  ['banos', 'Baños', ['Desinfectar inodoros, lavabos y grifería.', 'Limpiar espejo del baño.', 'Limpiar salpicaduras en azulejos.', 'Vaciar papeleras y reponer papel higiénico y jabón.', 'Fregar el suelo con desinfectante.']]
];
const LIMPIEZA_SUPER = ['super', 'Superlimpieza', ['Revisar techos y esquinas superiores para quitar telarañas (de vez en cuando).', 'Quitar el polvo acumulado encima de los enchufes y zócalos (siempre).', 'Sacudir cortinas.']];
const LIMP_TOTAL = LIMPIEZA.reduce((s, c) => s + c[2].length, 0);
const limpClave = (c, j) => `${c}-${j + 1}`;
const horaDe = (ts) => { const d = new Date(ts); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const pila = (n) => String(n || '').trim().split(/\s+/)[0] || 'Alguien';
const LIMP_EST = { agotado: 0, poco: 1, hay: 2 };
const tabsLimpieza = (t, agot) => `<div class="lp-tabs tres"><button data-ir="#/limpieza?t=lista" class="${t === 'lista' ? 'on' : ''}">Viernes</button><button data-ir="#/limpieza?t=diario" class="${t === 'diario' ? 'on' : ''}">Diario</button><button data-ir="#/limpieza?t=inv" class="${t === 'inv' ? 'on' : ''}">Inventario${agot ? ` <span class="lp-pt">${agot}</span>` : ''}</button></div>`;

/* Días de limpieza: todos los viernes salen solos; limpieza_cambios (038) guarda los días movidos, quitados y extra */
const isoDe = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const sumaDias = (iso, n) => { const d = aFecha(iso); d.setDate(d.getDate() + n); return isoDe(d); };
function viernesDelMes(mes) {
  const d = aFecha(mes), m = d.getMonth(), r = [];
  while (d.getDay() !== 5) d.setDate(d.getDate() + 1);
  while (d.getMonth() === m) { r.push(isoDe(d)); d.setDate(d.getDate() + 7); }
  return r;
}
// Días del mes con limpieza: [{ fecha, viernes, id, tipo: 'viernes' | 'cambiado' | 'extra' }] y los viernes quitados
function diasLimpieza(mes, C) {
  const pm = mes.slice(0, 7), porV = {}; C.forEach((c) => { if (c.viernes) porV[c.viernes] = c; });
  const dias = [], quitados = [];
  viernesDelMes(mes).forEach((v) => { const c = porV[v]; if (!c) dias.push({ fecha: v, viernes: v, tipo: 'viernes' }); else if (!c.nueva) quitados.push({ viernes: v, id: c.id, c }); });
  C.forEach((c) => { if (c.nueva && c.nueva.slice(0, 7) === pm) dias.push({ fecha: c.nueva, viernes: c.viernes, id: c.id, tipo: c.viernes ? 'cambiado' : 'extra', c }); });
  dias.sort((a, b) => a.fecha.localeCompare(b.fecha));
  return { dias, quitados };
}
const cargarCambios = () => sb.from('limpieza_cambios').select('*').then(({ data, error }) => error ? null : data || []);
const diaCorto = (iso) => capital(aFecha(iso).toLocaleDateString('es-ES', { weekday: 'short' }).replace('.', ''));
const diaLargo = (iso) => aFecha(iso).toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long' }).replace(',', '');

// Pantalla "Días de limpieza" del mes, con Cambiar en cada día y Añadir un día extra
async function pantallaLimpiezaDias(params) {
  const mes = mesParam(params), ed = puedeEditar('limpieza'), hoy = hoyISO();
  const mesMas = (n) => { const x = aFecha(mes); x.setMonth(x.getMonth() + n); return mesCorto(mesDe(x)); };
  const d = aFecha(mes); d.setMonth(d.getMonth() + 1);
  const [C, chk] = await Promise.all([cargarCambios(), intentar(() => q(sb.from('limpieza_checks').select('fecha,tarea').not('tarea', 'like', 'dia-%').gte('fecha', mes).lt('fecha', mesDe(d))))]);
  if (!C) return pintar(cabecera('Días de limpieza', { volver: '#/limpieza?t=lista' }) + `<main class="cont">${vacio('Falta pegar el paso 038 en Supabase para poder cambiar los días.')}</main>`, 'inicio');
  const { dias, quitados } = diasLimpieza(mes, C), N = {};
  chk.forEach((c) => { if (!c.tarea.startsWith('super')) N[c.fecha] = (N[c.fecha] || 0) + 1; });
  const filas = [...dias.map((x) => ({ ...x, f: x.fecha })), ...quitados.map((x) => ({ ...x, f: x.viernes, quitado: true }))].sort((a, b) => a.f.localeCompare(b.f));
  const enlace = (x) => `#/limpieza?t=cambiar&${x.viernes ? 'v=' + x.viernes : 'id=' + x.id}`;
  const fila = (x) => {
    const fd = aFecha(x.f), n = N[x.f] || 0;
    const tit = x.quitado ? 'Viernes · sin limpieza' : x.tipo === 'viernes' ? capital(fd.toLocaleDateString('es-ES', { weekday: 'long' })) : capital(fd.toLocaleDateString('es-ES', { weekday: 'long' })) + (x.tipo === 'extra' ? ' · día extra' : ' · cambiado');
    const det = x.quitado ? 'Esta semana no hay limpieza' : n ? `${n} de ${LIMP_TOTAL} hechas` : x.f < hoy ? 'Sin terminar' : x.f === hoy ? 'Hoy toca limpieza' : x.tipo === 'cambiado' ? `Antes era el viernes ${aFecha(x.viernes).getDate()}` : 'Lista preparada, sin empezar';
    const tag = n >= LIMP_TOTAL ? '<span class="dl-tag t-ok">Hecha</span>' : '';
    const puede = ed && !n && (x.f >= hoy || x.quitado);
    return `<div class="tarjeta dl-fila ${x.quitado ? 'dl-quitado' : x.tipo !== 'viernes' ? 'dl-mov' : ''}"><span class="d"><small>${diaCorto(x.f)}</small><b>${fd.getDate()}</b><small>${fd.toLocaleDateString('es-ES', { month: 'short' }).replace('.', '')}</small></span>
      <span class="info"><b>${tit}</b><small class="${!n && x.f < hoy && !x.quitado ? 'lp-falta' : ''}">${det}${x.c && x.c.creado_nombre ? ` · lo cambió ${esc(pila(x.c.creado_nombre))}` : ''}</small>${x.quitado ? '' : `<span class="dl-prog"><i style="width:${Math.round(n / LIMP_TOTAL * 100)}%"></i></span>`}</span>
      <span class="dl-acc">${tag}${x.quitado ? '' : `<button class="dl-abrir" data-ir="#/limpieza?dia=${x.f}">Abrir lista</button>`}${puede ? `<button class="dl-cambiar" data-ir="${enlace(x)}">${x.quitado ? 'Cambiar' : 'Cambiar día'}</button>` : ''}</span></div>`;
  };
  pintar(cabecera('Días de limpieza', { volver: '#/limpieza?t=lista', sub: 'Todos los viernes, salvo cambios' }) + `<main class="cont">
    <div class="ls-mes"><button data-ir="#/limpieza?t=dias&mes=${mesMas(-1)}" aria-label="Mes anterior">${ico('volver', 18)}</button><b>${nombreMes(mes)}</b><button data-ir="#/limpieza?t=dias&mes=${mesMas(1)}" aria-label="Mes siguiente" class="gira">${ico('volver', 18)}</button></div>
    ${filas.map(fila).join('') || vacio('Este mes no hay días de limpieza.')}
    ${ed ? `<button class="btn sec ancho" data-ir="#/limpieza?t=cambiar&extra=${mesCorto(mes)}">${ico('mas')} Añadir un día extra</button>` : ''}
    <p class="nota-lp">Cada viernes tiene su lista preparada. Toca "Abrir lista" para marcarla.</p>
  </main>`, 'inicio');
}

// Cambiar el día de una limpieza (un viernes o un día extra), quitarla esa semana o añadir un día extra
async function pantallaLimpiezaCambiar(params) {
  if (!puedeEditar('limpieza')) return sinPermiso();
  const C = await cargarCambios();
  if (!C) return pintar(cabecera('Cambiar día', { volver: '#/limpieza?t=dias' }) + `<main class="cont">${vacio('Falta pegar el paso 038 en Supabase para poder cambiar los días.')}</main>`, false);
  const hoy = hoyISO(), v = /^\d{4}-\d{2}-\d{2}$/.test(params.get('v') || '') ? params.get('v') : null;
  const c = v ? C.find((x) => x.viernes === v) : C.find((x) => x.id === params.get('id'));
  const extraMes = params.get('extra'), esExtra = !v && !!(c || extraMes);
  if (!v && !c && !extraMes) return sinPermiso();
  const actual = v ? (c ? c.nueva : v) : c ? c.nueva : null;
  const base = actual || v || (extraMes && extraMes >= hoy.slice(0, 7) ? (extraMes === hoy.slice(0, 7) ? hoy : extraMes + '-01') : hoy);
  let sel = actual && actual >= hoy ? actual : null, mesVer = (sel || base).slice(0, 7) + '-01';
  const volver = `#/limpieza?t=dias&mes=${(v || actual || base).slice(0, 7)}`;
  const tit = v ? `Limpieza del viernes ${aFecha(v).getDate()} de ${aFecha(v).toLocaleDateString('es-ES', { month: 'long' })}` : c ? `Día extra del ${diaLargo(c.nueva)}` : 'Añadir un día extra';
  pintar(cabecera(esExtra && !c ? 'Día extra' : 'Cambiar día', { volver, sub: tit }) + `<main class="cont">
    <div class="tarjeta dl-calcaja"><b class="dl-cal-t">¿Qué día se hace?</b>
      <div class="ls-mes dl-mes"><button type="button" id="cal-ant" aria-label="Mes anterior">${ico('volver', 18)}</button><b id="cal-mes"></b><button type="button" id="cal-sig" aria-label="Mes siguiente" class="gira">${ico('volver', 18)}</button></div>
      <div class="cal" id="cal"></div>
      ${v ? `<div class="leyenda"><span><i class="lv"></i>Viernes de siempre</span><span><i class="ln"></i>Día elegido</span></div>` : ''}</div>
    <div class="tarjeta dl-resumen" id="dl-res"></div>
    <button class="btn pri ancho" id="dl-guardar">Guardar</button>
    ${v && (!c || c.nueva) ? '<button class="btn sec ancho" id="dl-quitar">Esta semana no hay limpieza</button>' : ''}
    ${v && c ? `<button class="btn sec ancho" id="dl-volver">Volver al viernes ${aFecha(v).getDate()}</button>` : ''}
    ${!v && c ? `<button class="btn peligro ancho" id="dl-borrar">${ico('papelera', 18)} Quitar este día extra</button>` : ''}
  </main>`, false);
  const cal = document.getElementById('cal');
  const pintarCal = () => {
    const d = aFecha(mesVer), m = d.getMonth(), hueco = (d.getDay() + 6) % 7, cel = [];
    for (let i = 0; i < hueco; i++) cel.push('<span></span>');
    while (d.getMonth() === m) { const iso = isoDe(d), cls = [d.getDay() === 5 ? 'vie' : '', iso === v ? 'orig' : '', iso === sel ? 'sel' : '', iso < hoy ? 'pasado' : '', iso === hoy ? 'hoy' : ''].filter(Boolean).join(' ');
      cel.push(`<button type="button" data-f="${iso}" class="${cls}" ${iso < hoy ? 'disabled' : ''}>${d.getDate()}</button>`); d.setDate(d.getDate() + 1); }
    cal.innerHTML = ['L', 'M', 'X', 'J', 'V', 'S', 'D'].map((x) => `<span class="dow">${x}</span>`).join('') + cel.join('');
    document.getElementById('cal-mes').textContent = nombreMes(mesVer);
    document.getElementById('dl-res').innerHTML = sel ? `<b>${v ? `Viernes ${aFecha(v).getDate()} → ` : ''}${diaLargo(sel)}</b><small>${v ? (sel === v ? 'Se queda en su viernes.' : 'Solo cambia esta semana. Los demás viernes siguen igual.') : 'Ese día también habrá limpieza.'}</small>` : '<small>Toca el día en el calendario.</small>';
    document.getElementById('dl-guardar').disabled = !sel;
  };
  const moverMes = (n) => { const d = aFecha(mesVer); d.setMonth(d.getMonth() + n); mesVer = mesDe(d); pintarCal(); };
  document.getElementById('cal-ant').onclick = () => moverMes(-1);
  document.getElementById('cal-sig').onclick = () => moverMes(1);
  cal.onclick = (ev) => { const b = ev.target.closest('[data-f]'); if (!b || b.disabled) return; sel = b.dataset.f; pintarCal(); };
  pintarCal();
  const hecho = (msg) => { VISTAS.clear(); aviso(msg); location.hash = volver; };
  const accion = async (btn, f) => { if (btn.disabled) return; btn.disabled = true; try { await f(); } catch (e) { aviso(traducirError(e), true); btn.disabled = false; } };
  const g = document.getElementById('dl-guardar');
  g.onclick = () => accion(g, async () => {
    if (v) {
      if (sel === v) { if (c) await q(sb.from('limpieza_cambios').delete().eq('id', c.id)); }
      else if (c) await q(sb.from('limpieza_cambios').update({ nueva: sel }).eq('id', c.id));
      else await q(sb.from('limpieza_cambios').insert({ viernes: v, nueva: sel }));
    } else if (c) await q(sb.from('limpieza_cambios').update({ nueva: sel }).eq('id', c.id));
    else await q(sb.from('limpieza_cambios').insert({ nueva: sel }));
    hecho('Día guardado');
  });
  const qu = document.getElementById('dl-quitar');
  if (qu) qu.onclick = () => accion(qu, async () => {
    if (c) await q(sb.from('limpieza_cambios').update({ nueva: null }).eq('id', c.id)); else await q(sb.from('limpieza_cambios').insert({ viernes: v, nueva: null }));
    hecho('Esta semana no hay limpieza');
  });
  const vu = document.getElementById('dl-volver');
  if (vu) vu.onclick = () => accion(vu, async () => { await q(sb.from('limpieza_cambios').delete().eq('id', c.id)); hecho('Vuelve a ser el viernes'); });
  const bo = document.getElementById('dl-borrar');
  if (bo) bo.onclick = () => { if (confirm('¿Quitar este día extra de limpieza?')) accion(bo, async () => { await q(sb.from('limpieza_cambios').delete().eq('id', c.id)); hecho('Día quitado'); }); };
}

// Lo hecho y lo que falta de una lista (M = { clave: check })
function cuentaLimpieza(M) {
  const hechas = LIMPIEZA.reduce((s, [k, , it]) => s + it.filter((_, j) => M[limpClave(k, j)]).length, 0);
  const faltan = LIMPIEZA.map(([k, nom, it]) => [nom, it.filter((_, j) => !M[limpClave(k, j)]).length]).filter((x) => x[1]);
  return { hechas, faltan, texto: `${hechas} de ${LIMP_TOTAL} hechas` + (faltan.length ? ' · Faltan: ' + faltan.map((x) => `${x[0]} (${x[1]})`).join(', ') : ' · Todo hecho') };
}
// El informe solo lo ven la administración y quien tenga el permiso "Limpieza: recibir el informe" (Adela); quien limpia (María) no sabe que existe
const veInformeLimp = () => S.admin || puedeVer('limpieza_informe');
const primeroMes = (iso, n = 0) => { const d = aFecha(iso.slice(0, 8) + '01'); d.setMonth(d.getMonth() + n); return isoDe(d); };

async function pantallaLimpieza(params) {
  // De lunes a jueves se abre directamente la lista diaria de María
  const t = params.get('t') || (params.get('dia') || !esDiaDiario(hoyISO()) ? 'lista' : 'diario');
  if (t === 'informe') return veInformeLimp() ? pantallaLimpiezaInforme(params) : sinPermiso();
  if (t === 'infdiario') return veInformeLimp() ? pantallaLimpiezaInformeDiario(params) : sinPermiso();
  if (!puedeVer('limpieza')) return sinPermiso();
  if (t === 'diario') return pantallaLimpiezaDiario(params);
  if (t === 'inv') return pantallaLimpiezaInventario();
  if (t === 'hist') return pantallaLimpiezaHistorial(params);
  if (t === 'dias') return pantallaLimpiezaDias(params);
  if (t === 'cambiar') return pantallaLimpiezaCambiar(params);
  const hoy = hoyISO(), pedido = /^\d{4}-\d{2}-\d{2}$/.test(params.get('dia') || '') ? params.get('dia') : null;
  const mesBase = primeroMes(pedido || hoy), antMes = primeroMes(mesBase, -1), sigMes = primeroMes(mesBase, 1), finRango = primeroMes(mesBase, 2);
  let agot, C, enRango, INF;
  try {
    [agot, C, enRango, INF] = await Promise.all([
      sb.from('limpieza_productos').select('id', { count: 'exact', head: true }).eq('estado', 'agotado').then((r) => r.count || 0),
      cargarCambios(),
      q(sb.from('limpieza_checks').select('fecha,tarea').not('tarea', 'like', 'dia-%').gte('fecha', antMes).lt('fecha', finRango)),
      sb.from('limpieza_informes').select('*').gte('fecha', antMes).lt('fecha', finRango).then(({ data, error }) => error ? null : data || [])
    ]);
  } catch (e) {
    return pintar(cabecera('Limpieza', { volver: '#/inicio' }) + `<main class="cont">${vacio(traducirError(e) + ' Falta pegar el paso 037 en Supabase.')}</main>`, 'inicio');
  }
  const N = {}; enRango.forEach((c) => { if (!c.tarea.startsWith('super')) N[c.fecha] = (N[c.fecha] || 0) + 1; });
  const I = {}; (INF || []).forEach((x) => { I[x.fecha] = x; });
  const diasMes = C ? diasLimpieza(mesBase, C).dias : [];
  const dias = C ? [...diasLimpieza(antMes, C).dias, ...diasMes, ...diasLimpieza(sigMes, C).dias] : [];
  // Qué lista se abre: la de hoy si toca; si no, la de la última semana si quedó sin terminar; si no, la próxima
  let dia = pedido;
  if (!dia) {
    if (!C || dias.some((x) => x.fecha === hoy)) dia = hoy;
    else {
      const pend = dias.filter((x) => x.fecha < hoy && x.fecha >= sumaDias(hoy, -6) && !I[x.fecha] && (N[x.fecha] || 0) < LIMP_TOTAL).pop();
      dia = pend ? pend.fecha : (dias.find((x) => x.fecha > hoy) || { fecha: hoy }).fecha;
    }
  }
  let checks;
  try { checks = await q(sb.from('limpieza_checks').select('tarea,hecho_nombre,hecho_en').not('tarea', 'like', 'dia-%').eq('fecha', dia).order('hecho_en')); }
  catch (e) { return pintar(cabecera('Limpieza', { volver: '#/inicio' }) + `<main class="cont">${vacio(traducirError(e))}</main>`, 'inicio'); }
  const M = {}; checks.forEach((c) => { M[c.tarea] = c; });
  const esLimp = !C || dias.some((x) => x.fecha === dia) || checks.length > 0, futuro = dia > hoy;
  const ed = puedeEditar('limpieza') && esLimp && !futuro, inf = I[dia];
  const abiertos = new Set();
  const cajon = (c, extra) => {
    const [k, nom, items] = c, n = items.filter((_, j) => M[limpClave(k, j)]).length, ok = n === items.length;
    return `<details class="lp-caj ${ok ? 'hecho' : ''} ${extra ? 'super' : ''}" data-c="${k}" ${abiertos.has(k) ? 'open' : ''}><summary>
      <span class="lp-n">${ok ? ico('check', 18) : extra ? ico('evento', 16) : LIMPIEZA.indexOf(c) + 1}</span>
      <span class="lp-t"><b>${nom}</b><small>${ok ? 'Todo hecho' : extra ? 'Extra, no cuenta en el total' : n ? `Faltan ${items.length - n}` : 'Sin empezar'}</small></span>
      <span class="lp-c">${n}/${items.length}</span><span class="lp-fl">${ico('abajo', 22)}</span></summary>
      <div class="lp-items">${items.map((txt, j) => { const h = M[limpClave(k, j)];
        return `<${ed ? 'button type="button"' : 'div'} class="lp-it ${h ? 'ok' : ''}" data-k="${limpClave(k, j)}"><span class="lp-box">${h ? ico('check', 18) : ''}</span><span class="lp-txt">${esc(txt)}${h ? `<small class="lp-quien">${esc(pila(h.hecho_nombre))} · ${horaDe(h.hecho_en)}</small>` : ''}</span></${ed ? 'button' : 'div'}>`; }).join('')}</div></details>`;
  };
  const cuerpo = () => {
    const { hechas } = cuentaLimpieza(M), pc = Math.round(hechas / LIMP_TOTAL * 100);
    return `<div class="tarjeta lp-res"><div class="lp-fila"><span class="num">${hechas}<small> de ${LIMP_TOTAL} hechas</small></span><b>${pc} %</b></div><div class="lp-barra ${hechas === LIMP_TOTAL ? 'ok' : ''}"><i style="width:${pc}%"></i></div></div>
      <div class="lp-sec">Tareas específicas</div>${LIMPIEZA.map((c) => cajon(c)).join('')}
      <div class="lp-sec">Detalles superlimpieza</div>${cajon(LIMPIEZA_SUPER, true)}`;
  };
  // Tarjeta con los días de limpieza del mes: cada día abre su lista
  let tarjetaDias = '';
  if (C) {
    const chip = (x) => { const n = N[x.fecha] || 0, fd = aFecha(x.fecha);
      const [cls, txt] = I[x.fecha] ? ['hecha', n >= LIMP_TOTAL ? 'Hecha' : 'Terminada'] : n >= LIMP_TOTAL ? ['hecha', 'Hecha'] : x.fecha === hoy ? ['hoy', 'Hoy'] : x.fecha < hoy ? ['nohecha', n ? 'A medias' : 'Sin terminar'] : x.tipo === 'cambiado' ? ['mov', 'Cambiado'] : x.tipo === 'extra' ? ['mov', 'Extra'] : ['', '&nbsp;'];
      return `<a class="dl-chip ${cls} ${x.fecha === dia ? 'sel' : ''}" href="#/limpieza?dia=${x.fecha}"><small>${diaCorto(x.fecha)}</small><b>${fd.getDate()}</b><i>${txt}</i></a>`; };
    tarjetaDias = `<div class="tarjeta dl-card"><span class="dl-cab"><b>Días de limpieza · ${aFecha(mesBase).toLocaleDateString('es-ES', { month: 'long' })}</b><a class="dl-link" href="#/limpieza?t=dias&mes=${mesBase.slice(0, 7)}">${puedeEditar('limpieza') ? 'Cambiar días' : 'Ver días'} ${ico('sig', 14)}</a></span>
      <span class="dl-chips" style="grid-template-columns:repeat(${Math.min(Math.max(diasMes.length, 1), 5)},minmax(0,1fr))">${diasMes.map(chip).join('') || '<small>Este mes no hay días de limpieza.</small>'}</span></div>`;
  }
  const estado = inf ? `<small class="ok">Terminada por ${esc(pila(inf.terminado_nombre))} el ${aFecha(inf.terminado_en.slice(0, 10)).getDate()}/${aFecha(inf.terminado_en.slice(0, 10)).getMonth() + 1} a las ${horaDe(inf.terminado_en)}.</small>`
    : !esLimp ? '<small>Este día no hay limpieza.</small>' : futuro ? '<small>Esta lista se podrá marcar ese día.</small>'
    : dia === hoy ? '<small>Hoy toca limpieza.</small>' : '<small class="no">Se quedó sin terminar. Se puede marcar ahora.</small>';
  pintar(cabecera('Limpieza', { volver: '#/inicio', sub: capital(fechaLarga(hoy)) }) + `<main class="cont">
    ${tabsLimpieza('lista', agot)}
    ${tarjetaDias}
    <div class="dl-tit">Lista del ${diaLargo(dia)}${estado}</div>
    <div id="lp-cuerpo" class="lp-cuerpo">${esLimp ? cuerpo() : ''}</div>
    ${ed && !inf ? `<button class="btn pri ancho" id="lp-terminar">${ico('check')} Terminar limpieza</button>` : ''}
    ${veInformeLimp() && (inf || checks.length) ? `<button class="btn sec ancho" data-ir="#/limpieza?t=informe&dia=${dia}">${ico('doc')} Ver informe</button>` : ''}
    <button class="btn sec ancho" data-ir="#/limpieza?t=hist">${ico('reloj')} Historial de días anteriores</button>
  </main>`, 'inicio');
  const caja = document.getElementById('lp-cuerpo');
  caja.addEventListener('toggle', (ev) => { const d = ev.target; if (d.dataset && d.dataset.c) { if (d.open) abiertos.add(d.dataset.c); else abiertos.delete(d.dataset.c); } }, true);
  if (!ed) return;
  const bt = document.getElementById('lp-terminar');
  if (bt) bt.onclick = async () => {
    const r = cuentaLimpieza(M);
    if (!confirm(`¿Terminar la limpieza del ${diaLargo(dia)}?\n\n${r.hechas} hechas · ${LIMP_TOTAL - r.hechas} sin hacer.`)) return;
    bt.disabled = true;
    try {
      const { data, error } = await sb.rpc('terminar_limpieza', { p_fecha: dia, p_hechas: r.hechas, p_total: LIMP_TOTAL, p_resumen: r.texto });
      if (error) throw /terminar_limpieza|PGRST202|42883/.test(error.message + error.code) ? new Error('Falta un paso en Supabase (039). Avisa a la administración.') : error;
      VISTAS.clear(); aviso('Limpieza terminada'); const h = `#/limpieza?dia=${dia}`; if (location.hash === h) router(); else location.hash = h;
    } catch (e) { aviso(e.message && /039/.test(e.message) ? e.message : traducirError(e), true); bt.disabled = false; }
  };
  let ocupada = false;
  caja.addEventListener('click', async (ev) => {
    const b = ev.target.closest('.lp-it[data-k]'); if (!b || ocupada) return;
    ocupada = true; const k = b.dataset.k;
    try {
      if (M[k]) { await q(sb.from('limpieza_checks').delete().eq('fecha', dia).eq('tarea', k)); delete M[k]; }
      else { const r = await q(sb.from('limpieza_checks').upsert({ fecha: dia, tarea: k }, { onConflict: 'fecha,tarea' }).select('tarea,hecho_nombre,hecho_en').single()); M[k] = r; }
      VISTAS.clear(); caja.innerHTML = cuerpo();
    } catch (e) { aviso(traducirError(e), true); }
    ocupada = false;
  });
}

// Informe de un día (se abre desde el aviso): tareas realizadas con su hora y no realizadas; se puede guardar en PDF
async function pantallaLimpiezaInforme(params) {
  const dia = /^\d{4}-\d{2}-\d{2}$/.test(params.get('dia') || '') ? params.get('dia') : hoyISO();
  let checks, inf;
  try {
    [checks, inf] = await Promise.all([
      q(sb.from('limpieza_checks').select('tarea,hecho_nombre,hecho_en').not('tarea', 'like', 'dia-%').eq('fecha', dia).order('hecho_en')),
      sb.from('limpieza_informes').select('*').eq('fecha', dia).maybeSingle().then(({ data }) => data || null)
    ]);
  } catch (e) { return pintar(cabecera('Informe de limpieza', { volver: '#/limpieza?t=lista' }) + `<main class="cont">${vacio(traducirError(e))}</main>`, 'inicio'); }
  const html = htmlInformeLimpieza(dia, checks, inf);
  pintar(cabecera('Informe de limpieza', { volver: `#/limpieza?dia=${dia}`, sub: capital(diaLargo(dia)) }) + `<main class="cont">
    <div class="tarjeta inf-hoja">${html}</div>
    <button class="btn pri ancho" id="inf-pdf">${ico('bajar')} Descargar PDF</button>
    <button class="btn sec ancho" data-ir="#/limpieza?dia=${dia}">Abrir la lista de ese día</button>
  </main>`, 'inicio');
  document.getElementById('inf-pdf').onclick = () => imprimirInforme(html, `Informe de limpieza ${dia}`);
}
// Guardar un informe en PDF (con el diálogo de imprimir del móvil)
function imprimirInforme(html, nombre) {
  const div = document.createElement('div'); div.id = 'impresion'; div.className = 'inf-print'; div.innerHTML = html;
  document.getElementById('impresion')?.remove(); document.body.appendChild(div);
  const titulo = document.title; document.title = nombre;
  const fin = () => { document.title = titulo; div.remove(); window.removeEventListener('afterprint', fin); };
  window.addEventListener('afterprint', fin);
  const img = div.querySelector('img'), ir = () => setTimeout(() => window.print(), 50);
  img.complete ? ir() : (img.onload = img.onerror = ir);
}
function htmlInformeLimpieza(dia, checks, inf) {
  const M = {}; checks.forEach((c) => { M[c.tarea] = c; });
  const { hechas } = cuentaLimpieza(M), quien = inf ? pila(inf.terminado_nombre) : [...new Set(checks.map((c) => pila(c.hecho_nombre)))].join(', ');
  const franja = checks.length ? ` · ${horaDe(checks[0].hecho_en)} a ${horaDe(checks[checks.length - 1].hecho_en)}` : '';
  const anio = aFecha(dia).getFullYear();
  const bloque = (ok) => LIMPIEZA.map(([k, nom, it]) => { const l = it.map((txt, j) => [txt, M[limpClave(k, j)]]).filter((x) => !!x[1] === ok);
    return l.length ? `<div class="inf-ap">${nom}</div>` + l.map(([txt, h]) => `<div class="inf-t ${ok ? 'ok' : 'no'}"><i>${ok ? '✓' : ''}</i><span>${esc(txt)}</span>${h ? `<small>${horaDe(h.hecho_en)}</small>` : ''}</div>`).join('') : ''; }).join('');
  const sup = LIMPIEZA_SUPER[2].filter((_, j) => M[limpClave('super', j)]);
  return `<div class="inf-top"><img src="icons/logo.png" alt=""><div><small>Academia Blackstars</small><h2>Informe de limpieza</h2><div class="inf-f">${capital(diaLargo(dia))} de ${anio}${quien ? ' · realizada por ' + esc(quien) : ''}${franja}</div></div></div>
    <div class="inf-res"><div><b class="v">${hechas}</b><span>Realizadas</span></div><div><b class="r">${LIMP_TOTAL - hechas}</b><span>No realizadas</span></div><div><b class="m">${Math.round(hechas / LIMP_TOTAL * 100)} %</b><span>Completado</span></div></div>
    ${hechas ? `<h3 class="inf-h ok">✓ Tareas realizadas</h3>${bloque(true)}` : ''}
    ${hechas < LIMP_TOTAL ? `<h3 class="inf-h no">Tareas no realizadas · pendientes para la próxima</h3>${bloque(false)}` : ''}
    <div class="inf-pie">Superlimpieza (extra): ${sup.length} de ${LIMPIEZA_SUPER[2].length}${sup.length ? ' · ' + sup.map(esc).join(' · ') : ''}${inf ? ` · Terminada el ${new Date(inf.terminado_en).toLocaleDateString('es-ES')} a las ${horaDe(inf.terminado_en)}` : ' · Todavía no se ha pulsado Terminar'}</div>`;
}

/* ---------- lista diaria de María (lunes a jueves): Barrer y Control de baño ----------
   Se guarda en limpieza_checks con claves "dia-…". Quién y a qué hora lo pone el servidor (037).
   Solo se marca el mismo día (lo comprueba también el servidor, 041). Con las dos hechas avisa a Raúl y Adela (041). */
const DIARIO = [['dia-barrer', 'Barrer', 'Barrer'], ['dia-bano', 'Control de baño', 'Baño']];
const esDiaDiario = (iso) => { const w = aFecha(iso).getDay(); return w >= 1 && w <= 4; };
function diasDiario(mes) {
  const d = aFecha(mes), m = d.getMonth(), r = [];
  while (d.getMonth() === m) { if (d.getDay() >= 1 && d.getDay() <= 4) r.push(isoDe(d)); d.setDate(d.getDate() + 1); }
  return r;
}
const cargarDiario = (ini, fin) => q(sb.from('limpieza_checks').select('fecha,tarea,hecho_nombre,hecho_en').like('tarea', 'dia-%').gte('fecha', ini).lt('fecha', fin));

async function pantallaLimpiezaDiario(params) {
  const mes = mesParam(params), hoy = hoyISO(), ed = puedeEditar('limpieza');
  const ir = (n) => `#/limpieza?t=diario&mes=${mesCorto(primeroMes(mes, n))}`;
  let agot, chk, chkHoy, C;
  try {
    [agot, chk, chkHoy, C] = await Promise.all([
      sb.from('limpieza_productos').select('id', { count: 'exact', head: true }).eq('estado', 'agotado').then((r) => r.count || 0),
      cargarDiario(mes, primeroMes(mes, 1)),
      cargarDiario(hoy, sumaDias(hoy, 1)),
      cargarCambios()
    ]);
  } catch (e) {
    return pintar(cabecera('Limpieza', { volver: '#/inicio' }) + `<main class="cont">${vacio(traducirError(e) + ' Falta pegar el paso 037 en Supabase.')}</main>`, 'inicio');
  }
  const M = {}; [...chk, ...chkHoy].forEach((c) => { M[c.fecha + '|' + c.tarea] = c; });
  const dias = diasDiario(mes), total = dias.length * DIARIO.length;
  const tocaViernes = C && diasLimpieza(primeroMes(hoy), C).dias.some((x) => x.fecha === hoy);
  const fd = aFecha(hoy), hoyTxt = `${fd.toLocaleDateString('es-ES', { weekday: 'long' })} ${fd.getDate()}`;
  const tarjetaHoy = () => {
    if (!esDiaDiario(hoy)) return `<div class="tarjeta dh"><div class="dh-cab"><b>Hoy · ${hoyTxt}</b></div><small class="dh-no">Hoy no toca. La lista diaria es de lunes a jueves.</small></div>`;
    const n = DIARIO.filter(([k]) => M[hoy + '|' + k]).length;
    return `<div class="tarjeta dh"><div class="dh-cab"><b>Hoy · ${hoyTxt}</b><small>${n} de ${DIARIO.length}</small></div><div class="dh-bts">${DIARIO.map(([k, nom]) => {
      const h = M[hoy + '|' + k], tag = ed ? 'button' : 'div';
      return `<${tag} ${ed ? 'type="button"' : ''} class="dh-b ${h ? 'ok' : ''}" data-f="${hoy}" data-k="${k}"><span class="c">${h ? ico('check', 18) : ''}</span>${nom}${h ? `<small>${esc(pila(h.hecho_nombre))} · ${horaDe(h.hecho_en)}</small>` : ''}</${tag}>`; }).join('')}</div></div>`;
  };
  const celda = (f, k, nom) => {
    const h = M[f + '|' + k], fut = f > hoy, cls = h ? 'ok' : fut ? 'fut' : f < hoy ? 'no' : '', tag = ed && f === hoy ? 'button' : 'span';
    const lab = `${nom} ${diaLargo(f)}: ${h ? `hecho por ${pila(h.hecho_nombre)} a las ${horaDe(h.hecho_en)}` : fut ? 'todavía no' : f < hoy ? 'no se hizo' : 'sin marcar'}`;
    return `<${tag} ${tag === 'button' ? 'type="button"' : ''} class="ck ${cls}" data-f="${f}" data-k="${k}" title="${esc(lab)}" aria-label="${esc(lab)}">${h ? ico('check', 18) : cls === 'no' ? '✕' : ''}</${tag}>`;
  };
  const tabla = () => {
    let filas = '', sem = '';
    dias.forEach((f) => {
      const d = aFecha(f), lunes = sumaDias(f, 1 - d.getDay());
      if (lunes !== sem) { sem = lunes; filas += `<div class="tf sem"><span>Semana del ${d.getDate()}</span></div>`; }
      filas += `<div class="tf ${f === hoy ? 'hoy' : ''}"><span class="d"><b>${diaCorto(f)} ${d.getDate()}</b>${f === hoy ? '<small>Hoy</small>' : ''}</span>${DIARIO.map(([k, , corto]) => celda(f, k, corto)).join('')}</div>`;
    });
    return `<div class="tabla-dia"><div class="tf cab"><span>Día</span>${DIARIO.map((x) => `<span>${x[2]}</span>`).join('')}</div>${filas}</div>`;
  };
  const cuerpo = () => {
    const hechas = Object.keys(M).filter((x) => x.startsWith(mes.slice(0, 8))).length;
    return `${tarjetaHoy()}
      <div class="ls-mes"><button data-ir="${ir(-1)}" aria-label="Mes anterior">${ico('volver', 18)}</button><b>${nombreMes(mes)}</b><button data-ir="${ir(1)}" aria-label="Mes siguiente" class="gira">${ico('volver', 18)}</button></div>
      <div class="tarjeta dm-res"><span class="num">${hechas}<small> de ${total} hechas este mes</small></span></div>
      ${tabla()}`;
  };
  pintar(cabecera('Limpieza', { volver: '#/inicio', sub: capital(fechaLarga(hoy)) }) + `<main class="cont">
    ${tabsLimpieza('diario', agot)}
    ${tocaViernes ? `<button class="btn sec ancho" data-ir="#/limpieza?t=lista">${ico('limpia')} Hoy también toca la limpieza grande · Abrir</button>` : ''}
    <div id="dd-cuerpo" class="lp-cuerpo">${cuerpo()}</div>
    <div class="ley"><span><i class="v"></i>Hecho</span><span><i class="r"></i>No se hizo</span><span><i class="p"></i>Todavía no</span></div>
    <p class="nota-lp">Lunes a jueves. Solo se puede marcar el mismo día.</p>
    ${veInformeLimp() ? `<button class="btn sec ancho" data-ir="#/limpieza?t=infdiario&mes=${mesCorto(mes)}">${ico('doc')} Informe del mes</button>` : ''}
  </main>`, 'inicio');
  if (!ed) return;
  const caja = document.getElementById('dd-cuerpo');
  let ocupada = false;
  caja.addEventListener('click', async (ev) => {
    const b = ev.target.closest('button[data-f][data-k]'); if (!b || ocupada) return;
    const f = b.dataset.f, k = b.dataset.k, clave = f + '|' + k;
    if (f !== hoy) return;
    ocupada = true;
    try {
      if (M[clave]) { await q(sb.from('limpieza_checks').delete().eq('fecha', f).eq('tarea', k)); delete M[clave]; }
      else { const r = await q(sb.from('limpieza_checks').upsert({ fecha: f, tarea: k }, { onConflict: 'fecha,tarea' }).select('fecha,tarea,hecho_nombre,hecho_en').single()); M[clave] = r; }
      VISTAS.clear(); caja.innerHTML = cuerpo();
      // Las dos hechas: aviso a la administración y a quien recibe el informe (solo una vez al día; sin el paso 041 no pasa nada)
      if (DIARIO.every(([x]) => M[hoy + '|' + x])) sb.rpc('aviso_limpieza_diaria', { p_fecha: hoy }).then(() => {}, () => {});
    } catch (e) { aviso(traducirError(e), true); }
    ocupada = false;
  });
}

// Informe del mes de la lista diaria: cuántos días se hizo cada tarea y qué días no (solo administración y quien recibe el informe)
async function pantallaLimpiezaInformeDiario(params) {
  const mes = mesParam(params), ir = (n) => `#/limpieza?t=infdiario&mes=${mesCorto(primeroMes(mes, n))}`;
  let chk;
  try { chk = await cargarDiario(mes, primeroMes(mes, 1)); }
  catch (e) { return pintar(cabecera('Informe diario', { volver: '#/limpieza?t=diario' }) + `<main class="cont">${vacio(traducirError(e))}</main>`, 'inicio'); }
  const html = htmlInformeDiario(mes, chk);
  pintar(cabecera('Informe diario', { volver: `#/limpieza?t=diario&mes=${mesCorto(mes)}`, sub: 'Barrer y Control de baño' }) + `<main class="cont">
    <div class="ls-mes"><button data-ir="${ir(-1)}" aria-label="Mes anterior">${ico('volver', 18)}</button><b>${nombreMes(mes)}</b><button data-ir="${ir(1)}" aria-label="Mes siguiente" class="gira">${ico('volver', 18)}</button></div>
    <div class="tarjeta inf-hoja">${html}</div>
    <button class="btn pri ancho" id="inf-pdf">${ico('bajar')} Descargar PDF</button>
  </main>`, 'inicio');
  document.getElementById('inf-pdf').onclick = () => imprimirInforme(html, `Limpieza diaria ${mesCorto(mes)}`);
}
function htmlInformeDiario(mes, chk) {
  const hoy = hoyISO(), dias = diasDiario(mes), M = {}; chk.forEach((c) => { M[c.fecha + '|' + c.tarea] = c; });
  // Cuentan los días que ya han pasado; hoy solo si ya está marcado (todavía se puede hacer)
  const R = DIARIO.map(([k, nom]) => {
    const cuentan = dias.filter((f) => f < hoy || (f === hoy && M[f + '|' + k]));
    const hechos = cuentan.filter((f) => M[f + '|' + k]).length, faltan = cuentan.filter((f) => !M[f + '|' + k]);
    return { nom, hechos, cuentan: cuentan.length, faltan };
  });
  const quien = [...new Set(chk.map((c) => pila(c.hecho_nombre)))].join(', '), porLlegar = dias.filter((f) => f > hoy).length;
  const fallos = R.reduce((s, r) => s + r.faltan.length, 0);
  const bloque = (r) => `<h3 class="inf-h ${r.faltan.length ? 'no' : 'ok'}">${esc(r.nom)} · ${r.hechos} ${r.hechos === 1 ? 'día hecho' : 'días hechos'} de ${r.cuentan}</h3>
    ${r.faltan.length ? `<div class="inf-ap">No se hizo ${r.faltan.length === 1 ? 'este día' : `estos ${r.faltan.length} días`}</div>` + r.faltan.map((f) => `<div class="inf-t no"><i></i><span>${capital(diaLargo(f))}</span></div>`).join('')
      : `<div class="inf-t ok"><i>✓</i><span>${r.cuentan ? 'Hecho todos los días' : 'Todavía no hay días que contar'}</span></div>`}`;
  return `<div class="inf-top"><img src="icons/logo.png" alt=""><div><small>Academia Blackstars</small><h2>Limpieza diaria</h2><div class="inf-f">${nombreMes(mes)} · lunes a jueves${quien ? ' · realizada por ' + esc(quien) : ''}</div></div></div>
    <div class="inf-res">${R.map((r) => `<div><b class="v">${r.hechos}</b><span>${esc(r.nom)}</span></div>`).join('')}<div><b class="${fallos ? 'r' : 'v'}">${fallos}</b><span>Sin hacer</span></div></div>
    ${R.map(bloque).join('')}
    <div class="inf-pie">Días de lunes a jueves en el mes: ${dias.length}${porLlegar ? ` · Faltan ${porLlegar} por llegar` : ''} · Sacado el ${new Date().toLocaleDateString('es-ES')} a las ${horaDe(new Date())}</div>`;
}

async function pantallaLimpiezaHistorial(params) {
  const mes = mesParam(params), ini = mes, d = aFecha(mes); d.setMonth(d.getMonth() + 1); const fin = mesDe(d);
  const mesMas = (n) => { const x = aFecha(mes); x.setMonth(x.getMonth() + n); return mesCorto(mesDe(x)); };
  let checks;
  try { checks = await q(sb.from('limpieza_checks').select('fecha,tarea,hecho_nombre,hecho_en').not('tarea', 'like', 'dia-%').gte('fecha', ini).lt('fecha', fin).order('hecho_en')); }
  catch (e) { return pintar(cabecera('Historial de limpieza', { volver: '#/limpieza?t=lista' }) + `<main class="cont">${vacio(traducirError(e))}</main>`, 'inicio'); }
  const D = {}; checks.forEach((c) => (D[c.fecha] = D[c.fecha] || []).push(c));
  const dias = Object.keys(D).sort().reverse(), hoy = hoyISO();
  const tarjeta = (f) => {
    const l = D[f], hechas = new Set(l.map((c) => c.tarea)), n = LIMPIEZA.reduce((s, [k, , it]) => s + it.filter((_, j) => hechas.has(limpClave(k, j))).length, 0), ok = n === LIMP_TOTAL;
    const quien = [...new Set(l.map((c) => pila(c.hecho_nombre)))].join(', ');
    const faltan = LIMPIEZA.map(([k, nom, it]) => [nom, it.filter((_, j) => !hechas.has(limpClave(k, j))).length]).filter((x) => x[1]).map((x) => `${x[0]} (${x[1]})`).join(', ');
    const fd = aFecha(f), dsem = f === hoy ? 'Hoy' : capital(fd.toLocaleDateString('es-ES', { weekday: 'short' }).replace('.', ''));
    return `<a class="tarjeta lp-dia" href="${f === hoy ? '#/limpieza?t=lista' : '#/limpieza?dia=' + f}"><span class="d"><small>${dsem}</small><b>${fd.getDate()}</b><small>${fd.toLocaleDateString('es-ES', { month: 'short' }).replace('.', '')}</small></span>
      <span class="info"><span class="lp-fila"><b>${ok ? 'Completa' : `${n} de ${LIMP_TOTAL} hechas`}</b><span class="lp-c ${ok ? 'ok' : ''}">${n}/${LIMP_TOTAL}</span></span>
      <span class="lp-barra ${ok ? 'ok' : ''}"><i style="width:${Math.round(n / LIMP_TOTAL * 100)}%"></i></span>
      <small>${esc(quien)} · ${horaDe(l[0].hecho_en)} a ${horaDe(l[l.length - 1].hecho_en)}</small>${faltan ? `<span class="lp-falta">Faltan: ${esc(faltan)}</span>` : ''}</span></a>`;
  };
  pintar(cabecera('Historial de limpieza', { volver: '#/limpieza?t=lista', sub: 'Lo que se ha hecho cada día' }) + `<main class="cont">
    <div class="ls-mes"><button data-ir="#/limpieza?t=hist&mes=${mesMas(-1)}" aria-label="Mes anterior">${ico('volver', 18)}</button><b>${nombreMes(mes)}</b><button data-ir="#/limpieza?t=hist&mes=${mesMas(1)}" aria-label="Mes siguiente" class="gira">${ico('volver', 18)}</button></div>
    ${dias.map(tarjeta).join('') || vacio('Este mes no se ha marcado ninguna limpieza.')}
    ${dias.length ? '<p class="nota-lp">Toca un día para ver su lista con la hora de cada check.</p>' : ''}
  </main>`, 'inicio');
}

async function pantallaLimpiezaInventario() {
  const ed = puedeEditar('limpieza');
  let P;
  try { P = await q(sb.from('limpieza_productos').select('*')); }
  catch (e) { return pintar(cabecera('Limpieza', { volver: '#/inicio' }) + `<main class="cont">${vacio(traducirError(e) + ' Falta pegar el paso 037 en Supabase.')}</main>`, 'inicio'); }
  const ordenar = () => P.sort((a, b) => LIMP_EST[a.estado] - LIMP_EST[b.estado] || a.nombre.localeCompare(b.nombre, 'es'));
  const cuando = (ts) => { const f = new Date(ts), hoy = hoyISO(), iso = `${f.getFullYear()}-${pad(f.getMonth() + 1)}-${pad(f.getDate())}`, ay = new Date(); ay.setDate(ay.getDate() - 1);
    const ayer = `${ay.getFullYear()}-${pad(ay.getMonth() + 1)}-${pad(ay.getDate())}`;
    return iso === hoy ? 'hoy ' + horaDe(ts) : iso === ayer ? 'ayer ' + horaDe(ts) : f.toLocaleDateString('es-ES', { day: 'numeric', month: 'short' }).replace('.', ''); };
  const botones = (e, id) => `<div class="iv-est"${id ? ` data-id="${id}"` : ''}>${[['hay', 'Hay'], ['poco', 'Queda poco'], ['agotado', 'Agotado']].map(([v, t]) => `<button type="button" class="${v} ${e === v ? 'on' : ''}" data-e="${v}" ${ed ? '' : 'disabled'}>${t}</button>`).join('')}</div>`;
  const cuerpo = () => {
    ordenar(); const c = (e) => P.filter((p) => p.estado === e).length;
    return `<div class="iv-res"><div><b class="r">${c('agotado')}</b><small>Agotados</small></div><div><b class="n">${c('poco')}</b><small>Queda poco</small></div><div><b class="v">${c('hay')}</b><small>Hay</small></div></div>
      ${P.map((p) => `<div class="tarjeta iv-p ${p.estado === 'agotado' ? 'ago' : p.estado === 'poco' ? 'poco' : ''}"><div class="iv-top"><b>${esc(p.nombre)}</b><small>${esc(pila(p.modificado_nombre))} · ${cuando(p.modificado_en)}</small>${ed ? `<button type="button" class="iv-borrar" data-borrar="${p.id}" aria-label="Borrar ${esc(p.nombre)}">${ico('papelera', 18)}</button>` : ''}</div>${botones(p.estado, p.id)}</div>`).join('') || vacio('Todavía no hay productos. Añade el primero con el botón de abajo.')}`;
  };
  pintar(cabecera('Limpieza', { volver: '#/inicio', sub: 'Productos de limpieza' }) + `<main class="cont">
    ${tabsLimpieza('inv', P.filter((p) => p.estado === 'agotado').length)}
    ${ed ? `<button class="btn sec ancho" id="iv-nuevo">${ico('mas')} Añadir producto</button>
    <form class="tarjeta iv-form" id="iv-form" hidden><div class="campo"><label for="iv-nom">Nombre del producto</label><input id="iv-nom" maxlength="80" placeholder="Por ejemplo: lejía, bayetas…" autocomplete="off"></div>
      <div class="campo"><label>¿Cómo está?</label>${botones('hay')}</div><button class="btn pri ancho">Guardar producto</button></form>` : ''}
    <div id="iv-cuerpo" class="lp-cuerpo">${cuerpo()}</div>
    <p class="nota-lp">Lo agotado sube arriba.</p>
  </main>`, 'inicio');
  if (!ed) return;
  const caja = document.getElementById('iv-cuerpo'), form = document.getElementById('iv-form');
  const repintar = () => { VISTAS.clear(); caja.innerHTML = cuerpo(); const n = P.filter((p) => p.estado === 'agotado').length; const tab = document.querySelector('.lp-tabs button:last-child'); if (tab) tab.innerHTML = 'Inventario' + (n ? ` <span class="lp-pt">${n}</span>` : ''); };
  document.getElementById('iv-nuevo').onclick = () => { form.hidden = !form.hidden; if (!form.hidden) document.getElementById('iv-nom').focus(); };
  form.querySelector('.iv-est').onclick = (ev) => { const b = ev.target.closest('[data-e]'); if (!b) return; form.querySelectorAll('.iv-est button').forEach((x) => x.classList.toggle('on', x === b)); };
  form.onsubmit = async (ev) => {
    ev.preventDefault(); const nom = document.getElementById('iv-nom').value.trim(); if (!nom) return aviso('Escribe el nombre del producto', true);
    const est = (form.querySelector('.iv-est .on') || {}).dataset?.e || 'hay', btn = form.querySelector('.btn.pri'); btn.disabled = true;
    try { P.push(await q(sb.from('limpieza_productos').insert({ nombre: nom, estado: est }).select('*').single())); form.reset(); form.hidden = true;
      form.querySelectorAll('.iv-est button').forEach((x) => x.classList.toggle('on', x.dataset.e === 'hay')); repintar(); aviso('Producto añadido'); }
    catch (e) { aviso(traducirError(e), true); }
    btn.disabled = false;
  };
  let ocupada = false;
  caja.addEventListener('click', async (ev) => {
    if (ocupada) return;
    const bo = ev.target.closest('[data-borrar]');
    if (bo) { const p = P.find((x) => x.id === bo.dataset.borrar); if (!p || !confirm(`¿Borrar "${p.nombre}" del inventario?`)) return;
      ocupada = true; try { await q(sb.from('limpieza_productos').delete().eq('id', p.id)); P = P.filter((x) => x !== p); repintar(); aviso('Borrado'); } catch (e) { aviso(traducirError(e), true); } ocupada = false; return; }
    const b = ev.target.closest('.iv-est[data-id] [data-e]'); if (!b) return;
    const p = P.find((x) => x.id === b.closest('.iv-est').dataset.id); if (!p || p.estado === b.dataset.e) return;
    ocupada = true;
    try { Object.assign(p, await q(sb.from('limpieza_productos').update({ estado: b.dataset.e }).eq('id', p.id).select('*').single())); repintar(); }
    catch (e) { aviso(traducirError(e), true); }
    ocupada = false;
  });
}

async function pantallaLista(params) {
  if (!puedeVer('clases')) return sinPermiso();
  const mes = mesParam(params), dias0 = diasDelMes(mesCorto(mes)), ini = dias0[0], fin = dias0[dias0.length - 1];
  const clases = (await q(sb.from('clases').select('id,nombre,' + SEL_HOR).eq('activa', true).is('escuela_amiga_id', null))).sort((a, b) => ordenClase(a) - ordenClase(b));
  if (!clases.length) return pintar(cabecera('Pasar lista', { volver: '#/inicio' }) + `<main class="cont">${vacio('Todavía no tienes clases.')}</main>`, 'inicio');
  const c = clases.find((x) => x.id === params.get('c')) || clases[0];
  const [ins, asis, fest, camb] = await Promise.all([
    q(sb.from('inscripciones').select('fecha_alta,fecha_baja,alumnas(id,nombre,apellidos)').eq('clase_id', c.id).lte('fecha_alta', fin).or(`fecha_baja.is.null,fecha_baja.gte.${ini}`)),
    q(sb.from('asistencias').select('alumna_id,fecha,presente').eq('clase_id', c.id).gte('fecha', ini).lte('fecha', fin)),
    intentar(() => q(sb.from('dias_sin_clase').select('fecha').gte('fecha', ini).lte('fecha', fin))),
    intentar(() => q(sb.from('clases_cambios').select('fecha,anulada').eq('clase_id', c.id).eq('anulada', true).gte('fecha', ini).lte('fecha', fin)))
  ]);
  const dias = diasDeClase(c, mes, new Set(fest.map((f) => f.fecha)), new Set(camb.map((x) => x.fecha)));
  // Una alumna puede tener varias inscripciones en la misma clase (baja y vuelta): se juntan sus periodos
  const A = {};
  ins.filter((i) => i.alumnas).forEach((i) => { const a = A[i.alumnas.id] = A[i.alumnas.id] || { ...i.alumnas, periodos: [] }; a.periodos.push([i.fecha_alta, i.fecha_baja]); });
  const alumnas = Object.values(A).sort((a, b) => (a.nombre || '').localeCompare(b.nombre || '', 'es'));
  const estaEn = (a, f) => a.periodos.some(([al, ba]) => al <= f && (!ba || ba >= f));
  const M = {}; asis.forEach((x) => { M[x.alumna_id + '|' + x.fecha] = x.presente; });
  const hoy = hoyISO(), dia = dias.includes(params.get('dia')) ? params.get('dia') : null;
  const base = `#/lista?c=${c.id}&mes=${mesCorto(mes)}`;
  const mesMas = (n) => { const d = aFecha(mes); d.setMonth(d.getMonth() + n); return mesCorto(mesDe(d)); };
  const cuenta = (a) => { let v = 0, f = 0; dias.forEach((d) => { const x = M[a.id + '|' + d]; if (x === true) v++; else if (x === false) f++; }); return { v, f }; };
  const resumen = (a) => { const { v, f } = cuenta(a); return `<span class="ls-v">vino ${v}</span>` + (f ? ` · <span class="ls-f">faltó ${f}</span>` : ''); };
  const celda = (x) => x === true ? ico('check', 18) : x === false ? '<b>✕</b>' : '';
  const clasesFiltro = clases.length > 1 ? `<div class="filtros">${clases.map((x) => `<button data-ir="#/lista?c=${x.id}&mes=${mesCorto(mes)}" class="${x.id === c.id ? 'on' : ''}">${esc(x.nombre)}</button>`).join('')}</div>` : '';
  const cab = cabecera('Pasar lista', { volver: dia ? base : '#/inicio', sub: esc(c.nombre) + ' · ' + (dia ? capital(fechaLarga(dia)) : nombreMes(mes)) });

  if (dia) {   // Lista de un día: botones grandes Vino / Faltó
    const de = alumnas.filter((a) => estaEn(a, dia));
    const cont = () => { const v = de.filter((a) => M[a.id + '|' + dia] === true).length, f = de.filter((a) => M[a.id + '|' + dia] === false).length; return `<b>${v}</b> ${v === 1 ? 'vino' : 'vinieron'} · <b>${f}</b> ${f === 1 ? 'faltó' : 'faltaron'} · <b>${de.length - v - f}</b> sin marcar`; };
    pintar(cab + `<main class="cont">
      <div class="tarjeta ls-dia-res" id="ls-res">${cont()}</div>
      <button class="btn sec" id="ls-todas">${ico('check')} Han venido todas</button>
      <div class="lista">${de.map((a) => { const x = M[a.id + '|' + dia]; return `<div class="tarjeta ls-fila" data-a="${a.id}">
        <b>${esc(a.nombre)} ${esc(a.apellidos || '')}</b>
        <div class="ls-botones"><button class="ls-si ${x === true ? 'on' : ''}" data-p="1">${ico('check', 18)} Vino</button><button class="ls-no ${x === false ? 'on' : ''}" data-p="0">✕ Faltó</button></div></div>`; }).join('') || vacio('No hay alumnas en esta clase ese día.')}</div>
    </main>`, 'inicio');
    const guardar = async (aid, p) => {
      const actual = M[aid + '|' + dia], nuevo = actual === p ? null : p;   // tocar el botón marcado lo quita
      if (nuevo === null) await q(sb.from('asistencias').delete().eq('clase_id', c.id).eq('alumna_id', aid).eq('fecha', dia));
      else await q(sb.from('asistencias').upsert({ clase_id: c.id, alumna_id: aid, fecha: dia, presente: nuevo, modificado_en: new Date().toISOString() }, { onConflict: 'clase_id,alumna_id,fecha' }));
      if (nuevo === null) delete M[aid + '|' + dia]; else M[aid + '|' + dia] = nuevo;
      const f = $app.querySelector(`.ls-fila[data-a="${aid}"]`);
      f.querySelector('.ls-si').classList.toggle('on', nuevo === true); f.querySelector('.ls-no').classList.toggle('on', nuevo === false);
      document.getElementById('ls-res').innerHTML = cont();
    };
    $app.querySelectorAll('.ls-fila button').forEach((b) => b.onclick = async () => {
      try { await guardar(b.closest('.ls-fila').dataset.a, b.dataset.p === '1'); } catch (e) { aviso(traducirError(e), true); }
    });
    document.getElementById('ls-todas').onclick = async () => {
      try { for (const a of de) if (M[a.id + '|' + dia] !== true) await guardar(a.id, true); aviso('Todas marcadas'); } catch (e) { aviso(traducirError(e), true); }
    };
    return;
  }

  // Cuadrante del mes: una fila por alumna y una columna por día de clase
  const proximo = dias.find((d) => d >= hoy);
  pintar(cab + `<main class="cont">
    ${clasesFiltro}
    <div class="ls-mes"><button data-ir="#/lista?c=${c.id}&mes=${mesMas(-1)}" aria-label="Mes anterior">${ico('volver', 18)}</button><b>${nombreMes(mes)}</b><button data-ir="#/lista?c=${c.id}&mes=${mesMas(1)}" aria-label="Mes siguiente" class="gira">${ico('volver', 18)}</button></div>
    ${dias.includes(hoy) ? `<a class="btn pri" href="${base}&dia=${hoy}">${ico('check')} Pasar lista de hoy</a>` : proximo ? `<p class="nota" style="margin:0 2px">Próxima clase: ${fechaLarga(proximo)}.</p>` : ''}
    ${!dias.length ? vacio('Este mes no hay días de clase.') : !alumnas.length ? vacio('No hay alumnas en esta clase.') : `<div class="tarjeta ls-cuadro"><div class="ls-scroll"><table class="ls-tabla">
      <thead><tr><th class="ls-nom">Alumna</th>${dias.map((d) => `<th class="${d === hoy ? 'hoy' : ''}"><a href="${base}&dia=${d}"><small>${DIAS_C[diaISO(aFecha(d)) - 1]}</small>${+d.slice(8)}</a></th>`).join('')}</tr></thead>
      <tbody>${alumnas.map((a) => `<tr><th class="ls-nom"><b>${esc(nombreLista(a))}</b><small data-res="${a.id}">${resumen(a)}</small></th>${dias.map((d) => { const x = M[a.id + '|' + d];
        return estaEn(a, d) ? `<td class="${d === hoy ? 'hoy' : ''}"><button class="ls-c ${x === true ? 'si' : x === false ? 'no' : ''}" data-a="${a.id}" data-d="${d}" aria-label="${esc(a.nombre)} ${d}">${celda(x)}</button></td>` : `<td class="fuera${d === hoy ? ' hoy' : ''}">·</td>`; }).join('')}</tr>`).join('')}</tbody>
    </table></div></div>
    <p class="nota ls-ley"><span class="ls-c si">${ico('check', 14)}</span> vino <span class="ls-c no"><b>✕</b></span> faltó <span class="ls-c"></span> sin marcar</p>
    <p class="nota ls-ayuda">Toca una casilla para cambiarla, o toca el día de arriba para pasar lista de ese día con botones grandes.</p>`}
  </main>`, 'inicio');
  const sc = $app.querySelector('.ls-scroll'), th = $app.querySelector('.ls-tabla thead th.hoy') || [...$app.querySelectorAll('.ls-tabla thead th')].find((t) => (t.querySelector('a') || {}).href && proximo && t.querySelector('a').href.endsWith(proximo));
  if (sc && th) sc.scrollLeft = Math.max(0, th.offsetLeft + th.offsetWidth * 2 - sc.clientWidth);   // se ve hoy, lo anterior y la próxima clase
  $app.querySelectorAll('button.ls-c').forEach((b) => b.onclick = async () => {
    const aid = b.dataset.a, d = b.dataset.d, k = aid + '|' + d, x = M[k];
    const nuevo = x === undefined ? true : x === true ? false : null;   // vacía → vino → faltó → vacía
    try {
      if (nuevo === null) await q(sb.from('asistencias').delete().eq('clase_id', c.id).eq('alumna_id', aid).eq('fecha', d));
      else await q(sb.from('asistencias').upsert({ clase_id: c.id, alumna_id: aid, fecha: d, presente: nuevo, modificado_en: new Date().toISOString() }, { onConflict: 'clase_id,alumna_id,fecha' }));
      if (nuevo === null) delete M[k]; else M[k] = nuevo;
      b.className = 'ls-c' + (nuevo === true ? ' si' : nuevo === false ? ' no' : ''); b.innerHTML = celda(nuevo);
      $app.querySelector(`[data-res="${aid}"]`).innerHTML = resumen(A[aid]);
    } catch (e) { aviso(traducirError(e), true); }
  });
}

/* ======================================================================
   ENRUTADOR
   ====================================================================== */
async function router() {
  const qs = new URLSearchParams(location.search);
  if (qs.get('f')) return formularioPublico(qs.get('f'));
  if (qs.get('r')) return registroEscuela(qs.get('r'));
  S.rutaActual = location.hash;
  if (!S.usuario) return pantallaLogin();
  // Si la administración cambia los permisos, se notan al moverse por la app (sin cerrar sesión)
  // Se comprueba por detrás, sin hacer esperar a la pantalla
  if (Date.now() - (S.cargadoEn || 0) > 120000) { S.cargadoEn = Date.now(); cargarSesion().then(() => { if (!S.usuario) pantallaLogin(); }).catch(console.error); }
  if (!VER_COMO && S.usuario.user_metadata && S.usuario.user_metadata.cambiar_clave) return pantallaNuevaClave();
  const [ruta, query] = (location.hash.replace(/^#\/?/, '') || 'inicio').split('?');
  const params = new URLSearchParams(query || '');
  const p = ruta.split('/');
  try {
    switch (p[0]) {
      case 'inicio': return await pantallaInicio();
      case 'mas': return pantallaMas();
      case 'velocidad': return pantallaVelocidad();
      case 'avisos': return await pantallaAvisos();
      case 'aviso': return await formAviso();
      case 'documentos': return await pantallaDocumentos(params);
      case 'documento': return p[1] === 'nuevo' ? await formDocumento() : await pantallaDocumento(p[1]);
      case 'mis-datos': return await pantallaMisDatos();
      case 'datos':
        if (!p[1]) return await pantallaDatosEquipo();
        if (p[1] === 'e') return p[3] === 'editar' ? await formDatos(null, p[2]) : await pantallaDatos(null, p[2]);
        return p[2] === 'editar' ? await formDatos(p[1]) : await pantallaDatos(p[1]);
      case 'nueva-clave': return pantallaNuevaClave();
      case 'clases': return await pantallaClases(params);
      case 'clase':
        if (p[1] === 'nueva') return await formClase(null);
        if (p[2] === 'editar') return await formClase(p[1]);
        if (p[2] === 'borrar') return await pantallaBorrarClase(p[1]);
        if (p[2] === 'apuntar') return await formApuntarPrivada(p[1]);
        if (p[2] === 'alumna' && p[3]) return await formApuntarPrivada(p[1], p[3]);
        return await pantallaClase(p[1]);
      case 'alumnas': return await pantallaAlumnas(params);
      case 'alumna':
        if (p[1] === 'nueva') return await pantallaNuevaAlumna(params);
        if (p[2] === 'editar') return await pantallaForm({ titulo: 'Editar alumna', tabla: 'alumnas', modulo: 'alumnas', id: p[1], campos: CAMPOS_ALUMNA, volver: `#/alumna/${p[1]}` });
        return await pantallaAlumna(p[1]);
      case 'inscripciones': return await pantallaInscripciones();
      case 'inscripcion': return p[1] && p[1] !== 'nueva' ? await formFechasInscripcion(p[1], params) : await formInscripcion(params);
      case 'horas': return await pantallaHoras(params);
      case 'contabilidad': return p[1] === 'persona' ? await formPagoEquipo(params) : p[1] === 'amiga' ? await formCobroAmiga(params) : await pantallaContab(params);
      case 'caja':
        if (p[1] === 'dia') return await pantallaCajaDia(p[2], params);
        if (p[1] === 'nuevo') return await formCaja(params);
        if (p[1] === 'cambio') return await formCambio(params);
        if (p[1] === 'festivo') return await formFestivo(params);
        if (p[2] === 'editar') return await formCaja(params, p[1]);
        return await pantallaCaja(params);
      case 'iniciativas': return await pantallaIniciativas(params);
      case 'iniciativa': return p[1] === 'nueva' ? await formIniciativa(params) : await pantallaIniciativa(p[1]);
      case 'incidencias': return await pantallaIncidencias(params);
      case 'incidencia': return await formIncidencia(p[1] === 'nueva' ? null : p[1]);
      case 'normas': return await pantallaNormas(params);
      case 'norma': return await formNorma(p[1] === 'nueva' ? null : p[1]);
      case 'profesoras': return await pantallaProfesoras();
      case 'profesora': return await formProfesora(p[1] === 'nueva' ? null : p[1]);
      case 'eventos': return await pantallaEventos(params);
      case 'escaleta': return await pantallaEscaleta(params);
      case 'reserva': return await formReserva(params);
      case 'articulo': return await formArticulo(params, p[1] === 'nuevo' ? null : p[1]);
      case 'evento':
        if (p[1] === 'nuevo') return await formEvento(null, params);
        if (p[2] === 'editar') return await formEvento(p[1]);
        if (p[2] === 'objetivo') return await formObjetivo(p[1]);
        return await pantallaEvento(p[1]);
      case 'cancion': return await formCancion(params, p[1] === 'nueva' ? null : p[1]);
      case 'interesada': return await formInteresada(params, p[1] === 'nueva' ? null : p[1]);
      case 'escuelas': return await pantallaEscuelas();
      case 'escuela':
        if (p[1] === 'nueva') return await formEscuela(null);
        if (p[2] === 'editar') return await formEscuela(p[1]);
        if (p[2] === 'borrar') return await pantallaBorrarEscuela(p[1]);
        if (p[2] === 'clase') return await formClaseExterna(p[1], p[3] === 'nueva' ? null : p[3]);
        if (p[2] === 'nota') return await formNotaEscuela(p[1]);
        if (p[2] === 'codigo') return await formCodigoEscuela(p[1]);
        if (p[2] === 'interesada') return await formInteresadaEscuela(p[1], p[3] === 'nueva' ? null : p[3]);
        return await pantallaEscuela(p[1]);
      case 'coincidencias': return await pantallaCoincidencias();
      case 'coincidencia': return await formCoincidencia(params);
      case 'formularios': return await pantallaFormularios();
      case 'formulario':
        if (p[1] === 'nuevo') return await formFormulario(null);
        if (p[2] === 'editar') return await formFormulario(p[1]);
        return await pantallaFormulario(p[1]);
      case 'respuesta': return await pantallaRespuesta(p[1]);
      case 'equipo': return await pantallaEquipo();
      case 'acceso': return await formAcceso(params);
      case 'permisos': return await pantallaPermisos(params);
      case 'vista': return await pantallaVista(p[1]);
      case 'estrellas': return await pantallaEstrellas(params);
      case 'lista': return await pantallaLista(params);
      case 'limpieza': return await pantallaLimpieza(params);
      case 'sorteos': return p[1] ? await formSorteo(p[1] === 'nuevo' ? null : p[1]) : await pantallaSorteos();
      case 'sorteo': return p[2] === 'apuntar' ? await formApuntarSorteo(p[1], params) : p[2] === 'entrada' ? await pantallaEntrada(p[1]) : await pantallaSorteo(p[1], params);
      case 'entrada': return await pantallaEntrada(null);
      case 'cuotas': return await pantallaCuotas(params);
      case 'agenda': return p[1] ? await formTemaAgenda(p[1] === 'nuevo' ? null : p[1]) : await pantallaAgenda(params);
      case 'logros':
        if (p[1] === 'reto') return await formReto(params);
        if (p[1] === 'profesora') return await pantallaLogrosProfesora(p[2], params);
        if (p[1] === 'clase') return await pantallaLogrosClase(p[2], params);
        return await pantallaLogros(params);
      default: location.hash = '#/inicio';
    }
  } catch (e) {
    console.error(e);
    pintar(cabecera('Algo ha fallado', { volver: '#/inicio' }) + `<main class="cont">${vacio(esc(traducirError(e)))}<button class="btn sec" data-ir="${esc(location.hash)}">Reintentar</button></main>`, 'inicio');
  }
}

// Mientras se enseña la copia guardada de una pantalla, sus botones aún no funcionan: se avisa en vez de no hacer nada
// (los enlaces, las pestañas y la flecha de volver sí funcionan)
document.addEventListener('click', (ev) => {
  if (!$app.classList.contains('previa')) return;
  const b = ev.target.closest('button, input, select, textarea, summary, label');
  if (!b || b.closest('[data-ir], [data-volver], [data-salir-ver-como]')) return;
  ev.preventDefault(); ev.stopPropagation(); aviso('Un momento, se está poniendo al día…');
}, true);
/* Clics en botones con data-ir / data-volver */
document.addEventListener('click', (ev) => {
  // Papelera de un movimiento en las listas de caja (va dentro del enlace: no debe abrirlo)
  const bm = ev.target.closest('[data-borrar-mov]');
  if (bm) { ev.preventDefault(); ev.stopPropagation(); borrarMovCaja(bm.dataset.borrarMov, { concepto: bm.dataset.concepto, importe: bm.dataset.importe }).then((ok) => ok && router()); return; }
  if (ev.target.closest('[data-salir-ver-como]')) { ev.preventDefault(); salirVerComo(); return; }
  const ir = ev.target.closest('[data-ir]');
  if (ir) { ev.preventDefault(); const h = ir.dataset.ir; if (location.hash === h) router(); else if (rutaDe(h) === rutaDe(hashActual())) cambiarSinApilar(h); else location.hash = h; return; }
  const v = ev.target.closest('[data-volver]');
  if (v) { ev.preventDefault(); atras(v.dataset.volver); }
});
// Al volver a la app (otra pestaña, móvil desbloqueado) se recargan los permisos por si han cambiado; la pantalla no se toca para no perder lo que se esté escribiendo
// Al volver a la app se comprueban los permisos; si han cambiado (p. ej. la administración ha dado uno nuevo), se vuelve a pintar
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible' || !S.usuario || Date.now() - (S.cargadoEn || 0) <= 120000) return;
  const antes = JSON.stringify([S.perfil, S.permisos]);
  cargarSesion().then(() => { if (S.usuario && JSON.stringify([S.perfil, S.permisos]) !== antes && !$app.querySelector('form')) router(); }).catch(console.error);
});
// Si una pantalla tarda, una barrita arriba avisa de que el toque ha llegado
/* ---------- atrás en escalera ----------
   Se apunta el camino de pantallas igual que el historial del móvil, para que atrás (la flecha de la app o la del móvil)
   vuelva siempre a la pantalla de antes: Clases › Clase › Estrellas › atrás › Clase › atrás › Clases › atrás › Inicio.
   - Cambiar de semana, mes o filtro no suma pasos (se cambia la pantalla, no se apila).
   - Ir a una pantalla que ya está en el camino (al guardar un formulario, por ejemplo) vuelve a ella en vez de apilarla otra vez.
   - Las pestañas de abajo cuelgan siempre de Inicio. */
const PESTANAS = ['#/inicio', '#/clases', '#/alumnas', '#/caja', '#/mas'];
const hashActual = () => location.hash && location.hash !== '#/' && location.hash !== '#' ? location.hash : '#/inicio';
const rutaDe = (h) => h.split('?')[0];
const FORMULARIOS = new Set();   // pantallas con formulario que se han visto
let CAMINO = [], PASO = 0, sinApilar = false, luegoIr = null, ultimaNav = '';
try { const g = JSON.parse(sessionStorage.getItem('bs-camino') || 'null'); if (g) { CAMINO = g.c; PASO = g.p; } } catch (e) { /* sin almacenamiento */ }
const guardarCamino = () => { try { sessionStorage.setItem('bs-camino', JSON.stringify({ c: CAMINO, p: PASO })); } catch (e) { /* sin almacenamiento */ } };
function cambiarSinApilar(h) { sinApilar = true; location.replace(h); }
function atras(porDefecto) {
  if (PASO > 0) history.back();
  else if (porDefecto && porDefecto !== hashActual()) cambiarSinApilar(porDefecto);
}
// Devuelve false si esta pantalla no hay que pintarla porque enseguida se salta a otra
function apuntarCamino() {
  const h = hashActual(), st = history.state, n0 = st && typeof st.bsPaso === 'number' ? st.bsPaso : null;
  const clave = h + '|' + n0;
  if (clave === ultimaNav) return null;   // el mismo cambio avisado dos veces (popstate y hashchange)
  if (n0 != null && CAMINO[n0] === h) {   // atrás o adelante a una pantalla ya apuntada
    PASO = n0; ultimaNav = clave; guardarCamino();
    if (luegoIr) { const d = luegoIr; luegoIr = null; location.hash = d; return false; }
    return true;
  }
  const n = sinApilar ? PASO : (CAMINO.length ? PASO + 1 : 0); sinApilar = false;
  CAMINO = CAMINO.slice(0, n).concat(h); PASO = n;
  history.replaceState({ ...(history.state || {}), bsPaso: n }, '');
  ultimaNav = h + '|' + n; guardarCamino();
  if (n === 0) return true;
  // Pestaña de abajo: se vuelve a Inicio y desde ahí se entra en la pestaña
  if (PESTANAS.includes(rutaDe(h)) && rutaDe(h) !== '#/inicio') {
    const j = CAMINO.slice(0, n).findIndex((x) => rutaDe(x) === '#/inicio');
    if (j >= 0 && j < n - 1) {
      if (rutaDe(CAMINO[j + 1]) === rutaDe(h)) { history.go(j + 1 - n); return false; }
      luegoIr = h; history.go(j - n); return false;
    }
    if (j === n - 1) return true;
  }
  // Pantalla que ya estaba en el camino: se vuelve a ella
  const i = CAMINO.slice(0, n).lastIndexOf(h);
  if (i >= 0) { history.go(i - n); return false; }
  // Al guardar un formulario y pasar a otra pantalla, el formulario sale del camino (atrás no vuelve a él)
  if (FORMULARIOS.has(CAMINO[n - 1]) && n >= 2) { luegoIr = h; history.go(-2); return false; }
  return true;
}
async function alNavegar() {
  const seguir = apuntarCamino();
  if (seguir !== true) return;
  document.getElementById('aviso').className = '';
  const previa = S.usuario && VISTAS.get(location.hash);
  if (previa) { $app.innerHTML = previa; $app.classList.add('previa'); window.scrollTo(0, 0); }
  const t = setTimeout(() => document.body.classList.add('navegando'), 120), t0 = performance.now(), h = location.hash;
  try { await router(); } finally {
    clearTimeout(t); document.body.classList.remove('navegando');
    if (location.hash === h) { PANTALLAS.push({ que: rutaDe(h).replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, '…'), ms: Math.round(performance.now() - t0), en: Date.now() }); if (PANTALLAS.length > 60) PANTALLAS.shift(); }
  }
}
window.addEventListener('hashchange', alNavegar);
window.addEventListener('popstate', alNavegar);

sb.auth.onAuthStateChange((evento) => {
  if (evento === 'PASSWORD_RECOVERY') { location.hash = '#/nueva-clave'; }
  if (evento === 'SIGNED_OUT') { try { localStorage.removeItem('bs-sesion'); } catch (e) { /* nada */ } S.usuario = null; S.perfil = null; S.permisos = {}; S.admin = false; }
});

(async () => {
  if (!history.state || typeof history.state.bsPaso !== 'number') CAMINO = [];   // pestaña nueva o recarga sin camino
  apuntarCamino();
  if (await sesionGuardada()) {
    S.cargadoEn = Date.now();   // la comprobación de abajo es la única al abrir (el enrutador no lanza otra)
    router();
    // Si al comprobar han cambiado los permisos, se vuelve a pintar la pantalla
    const antes = JSON.stringify([S.perfil, S.permisos]);
    cargarSesion().then(() => { if (!S.usuario || JSON.stringify([S.perfil, S.permisos]) !== antes) router(); }).catch(console.error);
    return;
  }
  try { await cargarSesion(); } catch (e) { console.error(e); }
  router();
})();

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
