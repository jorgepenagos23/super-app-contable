import * as XLSX from 'xlsx';

/**
 * Motor de "Amarres IA".
 * La IA solo devuelve un plan (JSON con pasos); este motor lo ejecuta localmente sobre los Excel cargados,
 * así los datos completos nunca salen del navegador: a la IA solo viajan encabezados y unas filas de muestra.
 */

export type Celda = string | number | null;
export type Fila = Record<string, Celda>;

export interface HojaLibro {
  nombre: string;
  tabla: Tabla;
  totales?: boolean;
}

export interface Tabla {
  nombre: string;
  columnas: string[];
  filas: Fila[];
  /** Si el plan pidió un libro con varias hojas, el resultado las trae aquí. */
  hojas?: HojaLibro[];
}

export type OpCond = '=' | '!=' | '>' | '>=' | '<' | '<=' | 'contiene' | 'no_contiene' | 'empieza' | 'vacio' | 'no_vacio';
export interface Condicion {
  col: string;
  op: OpCond;
  valor?: Celda;
}

export type Fn = 'suma' | 'conteo' | 'promedio' | 'min' | 'max' | 'conteo_unico';

export type Paso =
  | { id: string; op: 'filtrar'; tabla: string; condiciones: Condicion[]; o?: boolean }
  | { id: string; op: 'columnas'; tabla: string; cols: string[] }
  | { id: string; op: 'calcular'; tabla: string; columna: string; formula: string }
  | { id: string; op: 'cruzar'; izq: string; der: string; llaveIzq: string[]; llaveDer: string[]; tipo: 'left' | 'inner' | 'full' | 'anti' }
  | { id: string; op: 'agrupar'; tabla: string; por?: string[]; agregados: { col?: string; fn: Fn; como: string }[] }
  | { id: string; op: 'ordenar'; tabla: string; por: string; desc?: boolean }
  | { id: string; op: 'limitar'; tabla: string; n: number }
  | { id: string; op: 'unir'; tablas: string[] }
  | { id: string; op: 'unicos'; tabla: string; por?: string[] }
  | { id: string; op: 'crear'; columnas: string[]; filas: Celda[][] };

export interface Plan {
  respuesta: string;
  pasos: Paso[];
  resultado: string;
  /** Libro de varias hojas: cada hoja apunta a una tabla o a un paso. */
  libro?: { hojas: { nombre: string; tabla: string; totales?: boolean }[] };
}

const MAX_FILAS_CREADAS = 500;

// ───────────── Lectura de Excel ─────────────

export function aNumero(v: Celda | undefined): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v !== 'string') return null;
  let s = v.trim();
  if (!s) return null;
  let neg = false;
  if (/^\(.*\)$/.test(s)) {
    neg = true;
    s = s.slice(1, -1);
  }
  s = s.replace(/[$\s]/g, '').replace(/,/g, '');
  if (s.endsWith('-')) {
    neg = true;
    s = s.slice(0, -1);
  }
  if (!/^-?\d+(\.\d+)?$/.test(s)) return null;
  const n = Number(s);
  return neg ? -n : n;
}

const vacia = (v: Celda | undefined) => v === null || v === undefined || (typeof v === 'string' && v.trim() === '');

/** Los reportes de ERP/SAT traen títulos arriba: se toma como encabezado la primera fila "ancha" de texto. */
function filaEncabezado(matriz: unknown[][]): number {
  const limite = Math.min(matriz.length, 25);
  const llenas = (r: unknown[]) => r.filter((c) => c !== null && c !== undefined && String(c).trim() !== '').length;
  let max = 0;
  for (let i = 0; i < limite; i++) max = Math.max(max, llenas(matriz[i] ?? []));
  for (let i = 0; i < limite; i++) {
    const r = matriz[i] ?? [];
    const textos = r.filter((c) => typeof c === 'string' && c.trim() !== '').length;
    if (llenas(r) >= Math.max(2, Math.ceil(max * 0.8)) && textos >= llenas(r) * 0.6) return i;
  }
  return 0;
}

function limpiarNombre(s: string) {
  return s.replace(/\.[^.]+$/, '').replace(/[^\p{L}\p{N}]+/gu, '_').replace(/^_+|_+$/g, '') || 'Archivo';
}

export async function leerLibro(archivo: File, usados: Set<string>): Promise<Tabla[]> {
  const wb = XLSX.read(await archivo.arrayBuffer(), { type: 'array', cellDates: false });
  const base = limpiarNombre(archivo.name);
  const tablas: Tabla[] = [];

  for (const hoja of wb.SheetNames) {
    const matriz = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[hoja], { header: 1, defval: null, raw: true, blankrows: false });
    if (matriz.length < 2) continue;

    const h = filaEncabezado(matriz);
    const vistos = new Map<string, number>();
    const columnas: string[] = [];
    (matriz[h] ?? []).forEach((c, i) => {
      let n = c === null || c === undefined || String(c).trim() === '' ? `Columna ${i + 1}` : String(c).trim().replace(/\s+/g, ' ');
      const k = vistos.get(n) ?? 0;
      vistos.set(n, k + 1);
      if (k > 0) n = `${n} (${k + 1})`;
      columnas.push(n);
    });

    const filas: Fila[] = [];
    for (const r of matriz.slice(h + 1)) {
      const f: Fila = {};
      let alguna = false;
      columnas.forEach((c, i) => {
        const v = r[i];
        const celda: Celda = v === undefined || v === null ? null : typeof v === 'number' ? v : String(v);
        if (!vacia(celda)) alguna = true;
        f[c] = celda;
      });
      if (alguna) filas.push(f);
    }
    if (!filas.length) continue;

    let nombre = wb.SheetNames.length > 1 ? `${base}__${limpiarNombre(hoja)}` : base;
    for (let i = 2; usados.has(nombre); i++) nombre = `${nombre.replace(/_\d+$/, '')}_${i}`;
    usados.add(nombre);
    tablas.push({ nombre, columnas, filas });
  }
  return tablas;
}

// ───────────── Evaluador de fórmulas (sin eval) ─────────────

type Tok = { t: 'num'; v: number } | { t: 'col'; v: string } | { t: 'id'; v: string } | { t: 'op'; v: string };

function tokenizar(src: string): Tok[] {
  const out: Tok[] = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (/\s/.test(c)) {
      i++;
    } else if (c === '[') {
      const j = src.indexOf(']', i);
      if (j < 0) throw new Error(`Fórmula inválida: falta "]" en ${src}`);
      out.push({ t: 'col', v: src.slice(i + 1, j) });
      i = j + 1;
    } else if (/[0-9.]/.test(c)) {
      const m = /^\d*\.?\d+/.exec(src.slice(i));
      if (!m) throw new Error(`Fórmula inválida: ${src}`);
      out.push({ t: 'num', v: Number(m[0]) });
      i += m[0].length;
    } else if (/[A-Za-z_]/.test(c)) {
      const m = /^[A-Za-z_]+/.exec(src.slice(i))!;
      out.push({ t: 'id', v: m[0].toUpperCase() });
      i += m[0].length;
    } else {
      const dos = src.slice(i, i + 2);
      if (['>=', '<=', '<>', '!=', '=='].includes(dos)) {
        out.push({ t: 'op', v: dos });
        i += 2;
      } else if ('+-*/(),<>='.includes(c)) {
        out.push({ t: 'op', v: c });
        i++;
      } else throw new Error(`Carácter no permitido en la fórmula: "${c}"`);
    }
  }
  return out;
}

/** Compila "[Total]-[IVA]*1.16" a una función de fila. Soporta + - * / ( ), comparaciones y ROUND, ABS, MAX, MIN, IF. */
export function compilarFormula(src: string): (f: Fila) => number {
  const toks = tokenizar(src);
  let p = 0;
  const peek = () => toks[p];
  const isOp = (v: string) => peek()?.t === 'op' && peek().v === v;
  type Ev = (f: Fila) => number;

  const comparacion = (): Ev => {
    let izq = suma();
    while (peek()?.t === 'op' && ['>', '<', '>=', '<=', '=', '==', '<>', '!='].includes(String(peek().v))) {
      const op = (toks[p++] as { v: string }).v;
      const der = suma();
      const a = izq;
      izq = (f) => {
        const x = a(f);
        const y = der(f);
        const r =
          op === '>' ? x > y : op === '<' ? x < y : op === '>=' ? x >= y : op === '<=' ? x <= y : op === '=' || op === '==' ? Math.abs(x - y) < 0.005 : Math.abs(x - y) >= 0.005;
        return r ? 1 : 0;
      };
    }
    return izq;
  };
  const suma = (): Ev => {
    let izq = producto();
    while (isOp('+') || isOp('-')) {
      const op = (toks[p++] as { v: string }).v;
      const der = producto();
      const a = izq;
      izq = op === '+' ? (f) => a(f) + der(f) : (f) => a(f) - der(f);
    }
    return izq;
  };
  const producto = (): Ev => {
    let izq = unario();
    while (isOp('*') || isOp('/')) {
      const op = (toks[p++] as { v: string }).v;
      const der = unario();
      const a = izq;
      izq = op === '*' ? (f) => a(f) * der(f) : (f) => (der(f) === 0 ? 0 : a(f) / der(f));
    }
    return izq;
  };
  const unario = (): Ev => {
    if (isOp('-')) {
      p++;
      const e = unario();
      return (f) => -e(f);
    }
    return atomo();
  };
  const atomo = (): Ev => {
    const t = toks[p++];
    if (!t) throw new Error(`Fórmula incompleta: ${src}`);
    if (t.t === 'num') return () => t.v;
    if (t.t === 'col') return (f) => {
      if (!(t.v in f)) throw new Error(`La columna "${t.v}" no existe`);
      return aNumero(f[t.v]) ?? 0;
    };
    if (t.t === 'op' && t.v === '(') {
      const e = comparacion();
      if (!isOp(')')) throw new Error(`Falta ")" en ${src}`);
      p++;
      return e;
    }
    if (t.t === 'id') {
      if (!isOp('(')) throw new Error(`Función mal escrita: ${t.v}`);
      p++;
      const args: Ev[] = [];
      if (!isOp(')')) {
        args.push(comparacion());
        while (isOp(',')) {
          p++;
          args.push(comparacion());
        }
      }
      if (!isOp(')')) throw new Error(`Falta ")" en ${t.v}(...)`);
      p++;
      switch (t.v) {
        case 'ROUND':
          return (f) => {
            const m = 10 ** (args[1] ? args[1](f) : 0);
            return Math.round((args[0](f) + Number.EPSILON) * m) / m;
          };
        case 'ABS':
          return (f) => Math.abs(args[0](f));
        case 'MAX':
          return (f) => Math.max(...args.map((a) => a(f)));
        case 'MIN':
          return (f) => Math.min(...args.map((a) => a(f)));
        case 'IF':
          return (f) => (args[0](f) ? args[1](f) : args[2] ? args[2](f) : 0);
        default:
          throw new Error(`Función no soportada: ${t.v}`);
      }
    }
    throw new Error(`Fórmula inválida cerca de "${(t as { v: string }).v}"`);
  };

  const raiz = comparacion();
  if (p < toks.length) throw new Error(`Fórmula inválida: sobra texto en ${src}`);
  return raiz;
}

// ───────────── Ejecución del plan ─────────────

const norm = (v: Celda | undefined) => {
  if (vacia(v)) return '';
  if (typeof v === 'number') return String(v);
  const n = aNumero(v);
  const s = String(v).trim().toUpperCase();
  // "00123" y "123" se tratan igual cuando la llave es numérica; los UUID/folios con letras no se tocan.
  return n !== null && /^[\d.,\s$-]+$/.test(s) ? String(n) : s;
};

function exigirCols(t: Tabla, cols: string[]) {
  for (const c of cols) {
    if (!t.columnas.includes(c)) {
      throw new Error(`La tabla "${t.nombre}" no tiene la columna "${c}". Columnas disponibles: ${t.columnas.join(', ')}`);
    }
  }
}

function cumple(f: Fila, c: Condicion): boolean {
  const v = f[c.col];
  switch (c.op) {
    case 'vacio':
      return vacia(v);
    case 'no_vacio':
      return !vacia(v);
  }
  const txt = String(v ?? '').toLowerCase();
  const obj = String(c.valor ?? '').toLowerCase();
  switch (c.op) {
    case 'contiene':
      return txt.includes(obj);
    case 'no_contiene':
      return !txt.includes(obj);
    case 'empieza':
      return txt.startsWith(obj);
  }
  const a = aNumero(v);
  const b = aNumero(c.valor ?? null);
  if (a !== null && b !== null) {
    switch (c.op) {
      case '=': return Math.abs(a - b) < 0.005;
      case '!=': return Math.abs(a - b) >= 0.005;
      case '>': return a > b;
      case '>=': return a >= b;
      case '<': return a < b;
      case '<=': return a <= b;
    }
  }
  switch (c.op) {
    case '=': return txt.trim() === obj.trim();
    case '!=': return txt.trim() !== obj.trim();
    case '>': return txt > obj;
    case '>=': return txt >= obj;
    case '<': return txt < obj;
    case '<=': return txt <= obj;
  }
  return false;
}

function ejecutarPaso(p: Paso, get: (n: string) => Tabla): Tabla {
  switch (p.op) {
    case 'filtrar': {
      const t = get(p.tabla);
      exigirCols(t, p.condiciones.map((c) => c.col));
      const filas = t.filas.filter((f) => (p.o ? p.condiciones.some((c) => cumple(f, c)) : p.condiciones.every((c) => cumple(f, c))));
      return { nombre: p.id, columnas: t.columnas, filas };
    }
    case 'columnas': {
      const t = get(p.tabla);
      exigirCols(t, p.cols);
      return { nombre: p.id, columnas: p.cols, filas: t.filas.map((f) => Object.fromEntries(p.cols.map((c) => [c, f[c]]))) };
    }
    case 'calcular': {
      const t = get(p.tabla);
      const fn = compilarFormula(p.formula);
      const columnas = t.columnas.includes(p.columna) ? t.columnas : [...t.columnas, p.columna];
      return { nombre: p.id, columnas, filas: t.filas.map((f) => ({ ...f, [p.columna]: Math.round(fn(f) * 1e6) / 1e6 })) };
    }
    case 'cruzar': {
      const L = get(p.izq);
      const R = get(p.der);
      if (!p.llaveIzq?.length || p.llaveIzq.length !== p.llaveDer?.length) throw new Error('El cruce necesita el mismo número de llaves de cada lado');
      exigirCols(L, p.llaveIzq);
      exigirCols(R, p.llaveDer);
      const llave = (f: Fila, cols: string[]) => cols.map((c) => norm(f[c])).join('¦');
      const idx = new Map<string, Fila[]>();
      for (const f of R.filas) {
        const k = llave(f, p.llaveDer);
        if (cols_vacia(k)) continue;
        (idx.get(k) ?? idx.set(k, []).get(k)!).push(f);
      }
      // Columnas del lado derecho que chocan con el izquierdo se marcan "(der)".
      const renombre = new Map<string, string>();
      for (const c of R.columnas) renombre.set(c, L.columnas.includes(c) ? `${c} (der)` : c);
      const colsR = R.columnas.map((c) => renombre.get(c)!);
      const vaciaR = Object.fromEntries(colsR.map((c) => [c, null])) as Fila;
      const vaciaL = Object.fromEntries(L.columnas.map((c) => [c, null])) as Fila;
      const mapR = (f: Fila) => Object.fromEntries(R.columnas.map((c) => [renombre.get(c)!, f[c]])) as Fila;

      const filas: Fila[] = [];
      const usadas = new Set<Fila>();
      for (const f of L.filas) {
        const k = llave(f, p.llaveIzq);
        const hits = cols_vacia(k) ? undefined : idx.get(k);
        if (p.tipo === 'anti') {
          if (!hits) filas.push(f);
          continue;
        }
        if (hits) {
          for (const h of hits) {
            usadas.add(h);
            filas.push({ ...f, ...mapR(h) });
          }
        } else if (p.tipo === 'left' || p.tipo === 'full') {
          filas.push({ ...f, ...vaciaR });
        }
      }
      if (p.tipo === 'full') for (const f of R.filas) if (!usadas.has(f)) filas.push({ ...vaciaL, ...mapR(f) });
      return { nombre: p.id, columnas: p.tipo === 'anti' ? L.columnas : [...L.columnas, ...colsR], filas };
    }
    case 'agrupar': {
      const t = get(p.tabla);
      const por = p.por ?? [];
      exigirCols(t, por);
      exigirCols(t, p.agregados.filter((a) => a.col).map((a) => a.col!));
      const grupos = new Map<string, Fila[]>();
      for (const f of t.filas) {
        const k = por.map((c) => String(f[c] ?? '')).join('¦');
        (grupos.get(k) ?? grupos.set(k, []).get(k)!).push(f);
      }
      if (!por.length && !grupos.size) grupos.set('', []);
      const filas: Fila[] = [];
      for (const fs of grupos.values()) {
        const r: Fila = {};
        por.forEach((c) => (r[c] = fs[0]?.[c] ?? null));
        for (const a of p.agregados) {
          const nums = a.col ? fs.map((f) => aNumero(f[a.col!])).filter((n): n is number => n !== null) : [];
          const v =
            a.fn === 'conteo' ? (a.col ? fs.filter((f) => !vacia(f[a.col!])).length : fs.length)
            : a.fn === 'conteo_unico' ? new Set(fs.map((f) => norm(f[a.col!])).filter(Boolean)).size
            : a.fn === 'suma' ? nums.reduce((s, n) => s + n, 0)
            : a.fn === 'promedio' ? (nums.length ? nums.reduce((s, n) => s + n, 0) / nums.length : 0)
            : a.fn === 'min' ? (nums.length ? Math.min(...nums) : null)
            : nums.length ? Math.max(...nums) : null;
          r[a.como] = v === null ? null : Math.round(v * 1e6) / 1e6;
        }
        filas.push(r);
      }
      return { nombre: p.id, columnas: [...por, ...p.agregados.map((a) => a.como)], filas };
    }
    case 'ordenar': {
      const t = get(p.tabla);
      exigirCols(t, [p.por]);
      const dir = p.desc ? -1 : 1;
      const filas = [...t.filas].sort((a, b) => {
        const x = aNumero(a[p.por]);
        const y = aNumero(b[p.por]);
        if (x !== null && y !== null) return (x - y) * dir;
        return String(a[p.por] ?? '').localeCompare(String(b[p.por] ?? ''), 'es') * dir;
      });
      return { nombre: p.id, columnas: t.columnas, filas };
    }
    case 'limitar': {
      const t = get(p.tabla);
      return { nombre: p.id, columnas: t.columnas, filas: t.filas.slice(0, Math.max(0, Math.floor(p.n))) };
    }
    case 'unir': {
      const ts = p.tablas.map(get);
      const columnas = [...new Set(ts.flatMap((t) => t.columnas))];
      const filas = ts.flatMap((t) => t.filas.map((f) => Object.fromEntries(columnas.map((c) => [c, f[c] ?? null])) as Fila));
      return { nombre: p.id, columnas, filas };
    }
    case 'unicos': {
      const t = get(p.tabla);
      const por = p.por?.length ? p.por : t.columnas;
      exigirCols(t, por);
      const vistos = new Set<string>();
      const filas = t.filas.filter((f) => {
        const k = por.map((c) => norm(f[c])).join('¦');
        if (vistos.has(k)) return false;
        vistos.add(k);
        return true;
      });
      return { nombre: p.id, columnas: t.columnas, filas };
    }
    case 'crear': {
      if (!Array.isArray(p.columnas) || !p.columnas.length) throw new Error('"crear" necesita la lista de columnas');
      if (!Array.isArray(p.filas)) throw new Error('"crear" necesita "filas" como lista de listas');
      if (p.filas.length > MAX_FILAS_CREADAS) throw new Error(`"crear" admite máximo ${MAX_FILAS_CREADAS} filas`);
      const filas = p.filas.map((r) => Object.fromEntries(p.columnas.map((c, i) => [c, r?.[i] === undefined ? null : r[i]])) as Fila);
      return { nombre: p.id, columnas: p.columnas, filas };
    }
    default:
      throw new Error(`Operación no soportada: ${(p as { op: string }).op}`);
  }
}

const cols_vacia = (k: string) => k.split('¦').every((s) => s === '');

/** Ejecuta el plan; devuelve la tabla resultado. Lanza Error con un mensaje que la IA puede usar para corregirse. */
export function ejecutarPlan(plan: Plan, tablas: Tabla[]): Tabla {
  if (!Array.isArray(plan.pasos) || !plan.pasos.length) throw new Error('El plan no trae pasos');
  const mem = new Map<string, Tabla>(tablas.map((t) => [t.nombre, t]));
  const get = (n: string) => {
    const t = mem.get(n);
    if (!t) throw new Error(`No existe la tabla "${n}". Tablas disponibles: ${[...mem.keys()].join(', ')}`);
    return t;
  };
  for (const paso of plan.pasos) {
    if (!paso.id) throw new Error('Cada paso necesita un "id"');
    mem.set(paso.id, ejecutarPaso(paso, get));
  }
  const salida: Tabla = { ...get(plan.resultado || plan.pasos[plan.pasos.length - 1].id) };
  if (plan.libro?.hojas?.length) {
    salida.hojas = plan.libro.hojas.map((h) => ({ nombre: h.nombre, tabla: get(h.tabla), totales: h.totales }));
  }
  return salida;
}

// ───────────── Resumen del esquema para la IA y exportación ─────────────

/** Con conMuestra=false solo salen nombres de tabla/columna, tipo y conteo de filas: ningún valor de tus datos. */
export function esquemaParaIA(tablas: Tabla[], conMuestra = false) {
  return tablas.map((t) => ({
    tabla: t.nombre,
    filas: t.filas.length,
    columnas: t.columnas.map((c) => {
      const muestra = t.filas.slice(0, 40).map((f) => f[c]).filter((v) => !vacia(v));
      const numerica = muestra.length > 0 && muestra.every((v) => aNumero(v) !== null);
      return { nombre: c, tipo: numerica ? 'numero' : 'texto' };
    }),
    ...(conMuestra
      ? { muestra: t.filas.slice(0, 3).map((f) => Object.fromEntries(t.columnas.map((c) => [c, typeof f[c] === 'string' ? (f[c] as string).slice(0, 40) : f[c]]))) }
      : {}),
  }));
}

const COL_DINERO = /total|importe|monto|saldo|iva|subtotal|precio|costo|dif|pago|abono|cargo|venta|compra|impuesto|isr/i;
const MONEY = '"$"#,##0.00';

/** Hoja con anchos, filtro, formato de dinero/decimales y, si se pide, fila de TOTAL con fórmulas SUM reales. */
function hojaDeTabla(t: Tabla, totales?: boolean): XLSX.WorkSheet {
  const ws = XLSX.utils.json_to_sheet(t.filas, { header: t.columnas });
  const n = t.filas.length;

  ws['!cols'] = t.columnas.map((c) => {
    const largo = t.filas.slice(0, 200).reduce((m, f) => Math.max(m, fmtLargo(f[c])), c.length);
    return { wch: Math.min(Math.max(largo + 2, 8), 50) };
  });

  const colsNum = t.columnas.map((c, i) => ({ c, i })).filter(({ c }) => {
    const v = t.filas.slice(0, 200).map((f) => f[c]).filter((x) => x !== null && x !== undefined && x !== '');
    return v.length > 0 && v.every((x) => typeof x === 'number');
  });

  for (const { c, i } of colsNum) {
    const decimales = t.filas.some((f) => typeof f[c] === 'number' && !Number.isInteger(f[c]));
    const fmt = COL_DINERO.test(c) ? MONEY : decimales ? '#,##0.00' : '#,##0';
    for (let r = 1; r <= n; r++) {
      const cell = ws[XLSX.utils.encode_cell({ r, c: i })];
      if (cell && cell.t === 'n') cell.z = fmt;
    }
  }

  if (totales && n > 0 && colsNum.length) {
    const fila = n + 1;
    ws[XLSX.utils.encode_cell({ r: fila, c: 0 })] = { t: 's', v: 'TOTAL' };
    for (const { c, i } of colsNum) {
      const col = XLSX.utils.encode_col(i);
      const suma = t.filas.reduce((s, f) => s + (typeof f[c] === 'number' ? (f[c] as number) : 0), 0);
      ws[XLSX.utils.encode_cell({ r: fila, c: i })] = { t: 'n', f: `SUM(${col}2:${col}${n + 1})`, v: suma, z: COL_DINERO.test(c) ? MONEY : '#,##0.00' };
    }
    ws['!ref'] = XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: fila, c: t.columnas.length - 1 } });
  }

  if (n > 0) ws['!autofilter'] = { ref: XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: n, c: t.columnas.length - 1 } }) };
  return ws;
}

const fmtLargo = (v: Celda | undefined) => (v === null || v === undefined ? 0 : typeof v === 'number' ? String(v.toFixed(2)).length : String(v).length);

const nombreHoja = (s: string, usados: Set<string>) => {
  const base = (s.replace(/[\[\]:*?/\\]/g, ' ').trim() || 'Hoja').slice(0, 31);
  let n = base;
  for (let i = 2; usados.has(n.toLowerCase()); i++) n = `${base.slice(0, 28)} ${i}`;
  usados.add(n.toLowerCase());
  return n;
};

export function exportarTabla(t: Tabla, nombreArchivo: string) {
  const wb = XLSX.utils.book_new();
  const usados = new Set<string>();
  if (t.hojas?.length) {
    for (const h of t.hojas) XLSX.utils.book_append_sheet(wb, hojaDeTabla(h.tabla, h.totales), nombreHoja(h.nombre, usados));
  } else {
    XLSX.utils.book_append_sheet(wb, hojaDeTabla(t), nombreHoja('Resultado', usados));
  }
  XLSX.writeFile(wb, nombreArchivo);
}

// ───────────── Cruce rápido (sin IA) ─────────────

export interface SugerenciaCruce {
  llaveA: string;
  llaveB: string;
  montoA: string;
  montoB: string;
}

const esColDinero = (t: Tabla, c: string) => {
  const v = t.filas.slice(0, 200).map((f) => f[c]).filter((x) => !vacia(x));
  return COL_DINERO.test(c) && v.length > 0 && v.every((x) => aNumero(x) !== null);
};

/** Busca la pareja de columnas con más valores en común (UUID, folio, RFC...) y las columnas de importe. */
export function sugerirCruce(a: Tabla, b: Tabla): SugerenciaCruce {
  const valores = (t: Tabla, c: string, tope: number) => t.filas.slice(0, tope).map((f) => norm(f[c])).filter(Boolean);
  const setsB = new Map<string, Set<string>>();
  for (const cb of b.columnas) if (!esColDinero(b, cb)) setsB.set(cb, new Set(valores(b, cb, 50000)));

  let mejor = { llaveA: a.columnas[0] ?? '', llaveB: b.columnas[0] ?? '', score: -1 };
  for (const ca of a.columnas) {
    if (esColDinero(a, ca)) continue;
    const va = valores(a, ca, 500);
    // Una llave útil casi no se repite: descarta columnas tipo "Estatus" o "Tipo".
    if (va.length < 1 || new Set(va).size / va.length < 0.5) continue;
    for (const [cb, sb] of setsB) {
      const hits = va.filter((v) => sb.has(v)).length;
      let score = hits / va.length;
      if (score === 0) continue;
      if (norm(ca) === norm(cb) || (/uuid|folio/i.test(ca) && /uuid|folio/i.test(cb))) score += 0.05;
      if (score > mejor.score) mejor = { llaveA: ca, llaveB: cb, score };
    }
  }

  const dineroA = a.columnas.filter((c) => esColDinero(a, c));
  const dineroB = b.columnas.filter((c) => esColDinero(b, c));
  const montoA = dineroA.find((c) => dineroB.includes(c)) ?? dineroA[0] ?? '';
  const montoB = dineroB.find((c) => c === montoA) ?? dineroB[0] ?? '';
  return { llaveA: mejor.llaveA, llaveB: mejor.llaveB, montoA, montoB };
}

export interface LlavesRepetidas {
  /** Claves distintas que aparecen más de una vez. */
  claves: number;
  /** Filas que sobran respecto a tener una sola por clave. */
  filasExtra: number;
  detalle: { llave: string; veces: number }[];
}

/** Detecta llaves duplicadas: en un cruce multiplican las coincidencias e inflan los totales. */
export function llavesRepetidas(t: Tabla, col: string): LlavesRepetidas {
  const cuenta = new Map<string, { llave: string; veces: number }>();
  if (col && t.columnas.includes(col)) {
    for (const f of t.filas) {
      const k = norm(f[col]);
      if (!k) continue;
      const e = cuenta.get(k);
      if (e) e.veces++;
      else cuenta.set(k, { llave: String(f[col]).trim(), veces: 1 });
    }
  }
  const detalle = [...cuenta.values()].filter((e) => e.veces > 1).sort((x, y) => y.veces - x.veces);
  return { claves: detalle.length, filasExtra: detalle.reduce((n, e) => n + e.veces - 1, 0), detalle };
}

const sumaCol = (t: Tabla, c: string) => (c ? Math.round(t.filas.reduce((s, f) => s + (aNumero(f[c]) ?? 0), 0) * 100) / 100 : null);

/** Cruza A contra B y entrega un libro: Resumen, Coinciden, Con diferencia (si hay importes), Solo en A y Solo en B. */
export function cruceRapido(a: Tabla, b: Tabla, s: SugerenciaCruce): { tabla: Tabla; texto: string } {
  if (!s.llaveA || !s.llaveB) throw new Error('Elige la columna llave de cada archivo');
  const conMontos = !!s.montoA && !!s.montoB;
  const montoBEnCruce = a.columnas.includes(s.montoB) ? `${s.montoB} (der)` : s.montoB;

  const pasos: Paso[] = [
    { id: 'c1', op: 'cruzar', izq: a.nombre, der: b.nombre, llaveIzq: [s.llaveA], llaveDer: [s.llaveB], tipo: 'inner' },
    { id: 'c4', op: 'cruzar', izq: a.nombre, der: b.nombre, llaveIzq: [s.llaveA], llaveDer: [s.llaveB], tipo: 'anti' },
    { id: 'c5', op: 'cruzar', izq: b.nombre, der: a.nombre, llaveIzq: [s.llaveB], llaveDer: [s.llaveA], tipo: 'anti' },
  ];
  if (conMontos) {
    pasos.push(
      { id: 'c2', op: 'calcular', tabla: 'c1', columna: 'Diferencia', formula: `ROUND([${s.montoA}]-[${montoBEnCruce}],2)` },
      { id: 'c3', op: 'filtrar', tabla: 'c2', condiciones: [{ col: 'Diferencia', op: '!=', valor: 0 }] },
    );
  }

  const base = ejecutarPlan(
    {
      respuesta: '',
      pasos,
      resultado: 'c1',
      libro: {
        hojas: [
          { nombre: 'Coinciden', tabla: conMontos ? 'c2' : 'c1', totales: true },
          ...(conMontos ? [{ nombre: 'Con diferencia', tabla: 'c3', totales: true }] : []),
          { nombre: 'Solo en A', tabla: 'c4', totales: true },
          { nombre: 'Solo en B', tabla: 'c5', totales: true },
        ],
      },
    },
    [a, b],
  );

  const h = Object.fromEntries((base.hojas ?? []).map((x) => [x.nombre, x.tabla]));
  const coinciden = h['Coinciden'];
  const conDif = h['Con diferencia'];
  const soloA = h['Solo en A'];
  const soloB = h['Solo en B'];

  const repA = llavesRepetidas(a, s.llaveA);
  const repB = llavesRepetidas(b, s.llaveB);
  const hayRep = repA.claves > 0 || repB.claves > 0;

  const resumen: Tabla = {
    nombre: 'Resumen',
    columnas: ['Concepto', 'Registros', 'Importe'],
    filas: [
      { Concepto: `A = ${a.nombre} (llave: ${s.llaveA})`, Registros: a.filas.length, Importe: sumaCol(a, s.montoA) },
      { Concepto: `B = ${b.nombre} (llave: ${s.llaveB})`, Registros: b.filas.length, Importe: sumaCol(b, s.montoB) },
      { Concepto: 'Coinciden en A y B', Registros: coinciden.filas.length, Importe: sumaCol(coinciden, s.montoA) },
      ...(conMontos ? [{ Concepto: 'Coinciden pero con diferencia de importe', Registros: conDif.filas.length, Importe: sumaCol(conDif, 'Diferencia') }] : []),
      { Concepto: 'Solo en A (no están en B)', Registros: soloA.filas.length, Importe: sumaCol(soloA, s.montoA) },
      { Concepto: 'Solo en B (no están en A)', Registros: soloB.filas.length, Importe: sumaCol(soloB, s.montoB) },
      ...(repA.claves ? [{ Concepto: `⚠ Llaves repetidas en A (${repA.claves}): ${repA.filasExtra} fila(s) de más`, Registros: repA.filasExtra, Importe: null }] : []),
      ...(repB.claves ? [{ Concepto: `⚠ Llaves repetidas en B (${repB.claves}): ${repB.filasExtra} fila(s) de más`, Registros: repB.filasExtra, Importe: null }] : []),
    ],
  };

  const hojaRepetidas: HojaLibro[] = hayRep
    ? [{
        nombre: 'Llaves repetidas',
        tabla: {
          nombre: 'Llaves repetidas',
          columnas: ['Archivo', 'Llave', 'Veces'],
          filas: [
            ...repA.detalle.slice(0, 2500).map((e) => ({ Archivo: `A = ${a.nombre}`, Llave: e.llave, Veces: e.veces })),
            ...repB.detalle.slice(0, 2500).map((e) => ({ Archivo: `B = ${b.nombre}`, Llave: e.llave, Veces: e.veces })),
          ],
        },
      }]
    : [];

  const tabla: Tabla = {
    ...resumen,
    hojas: [{ nombre: 'Resumen', tabla: resumen }, ...(base.hojas ?? []), ...hojaRepetidas],
  };
  const texto =
    `Cruce de "${a.nombre}" (A) contra "${b.nombre}" (B) por ${s.llaveA} = ${s.llaveB}: ` +
    `${coinciden.filas.length} coinciden${conMontos ? ` (${conDif.filas.length} con diferencia de importe)` : ''}, ` +
    `${soloA.filas.length} solo en A y ${soloB.filas.length} solo en B. ` +
    (hayRep
      ? `⚠ Hay llaves repetidas (${repA.claves} en A, ${repB.claves} en B): sus coincidencias se multiplican y los totales pueden inflarse. Revisa la hoja "Llaves repetidas".`
      : 'No hay llaves repetidas en ninguno de los dos archivos.');
  return { tabla, texto };
}
