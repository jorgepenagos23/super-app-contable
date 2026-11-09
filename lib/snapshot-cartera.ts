import type { DocAbierto } from './cartera-docs';

// FROG no entrega fecha ni historial de pagos. Para saber qué se cobró entre dos consultas se guarda
// en este navegador una "foto" de los saldos de cada día y se compara con la consulta actual.
// prev = última foto de un día anterior; cur = la consulta más reciente (se reemplaza en cada carga).

interface Foto { dia: string; s: Record<string, number>; c: Record<string, string> }
interface Almacen { prev: Foto | null; cur: Foto }

const clave = (e: string) => `cartera:fotos:${e}`;
const idDoc = (d: DocAbierto) => `${d.u}|${d.ref}`;
const hoyISO = () => new Date().toLocaleDateString('sv-SE');

export interface CambioCliente { codigo: string; monto: number }
export interface Cambios {
  desde: string; // fecha de la foto con la que se compara
  cobrado: number; // liquidado + abonos
  liquidadas: { n: number; monto: number };
  abonos: { n: number; monto: number };
  nuevas: { n: number; monto: number };
  porCliente: CambioCliente[]; // quién bajó más su saldo
}

const facturas = (docs: DocAbierto[]) => docs.filter((d) => d.t !== 'NOTA_CREDITO');

// Guarda la consulta actual y devuelve las diferencias contra la última foto de un día anterior.
export function registrarYComparar(empresa: string, docs: DocAbierto[]): Cambios | null {
  const fs = facturas(docs);
  const ahora: Foto = { dia: hoyISO(), s: {}, c: {} };
  for (const d of fs) { ahora.s[idDoc(d)] = d.s; ahora.c[idDoc(d)] = d.c; }

  let alm: Almacen | null = null;
  try { alm = JSON.parse(localStorage.getItem(clave(empresa)) || 'null'); } catch { /* sin datos previos */ }

  const prev = !alm ? null : alm.cur.dia !== ahora.dia ? alm.cur : alm.prev;
  try { localStorage.setItem(clave(empresa), JSON.stringify({ prev, cur: ahora } satisfies Almacen)); } catch { /* almacenamiento lleno */ }
  if (!prev) return null;

  const porCliente = new Map<string, number>();
  const suma = (c: string, m: number) => porCliente.set(c, (porCliente.get(c) ?? 0) + m);
  const liq = { n: 0, monto: 0 }, abo = { n: 0, monto: 0 }, nue = { n: 0, monto: 0 };

  for (const [id, antes] of Object.entries(prev.s)) {
    const despues = ahora.s[id];
    if (despues === undefined) { liq.n++; liq.monto += antes; suma(prev.c[id], antes); }
    else if (despues < antes - 0.005) { abo.n++; abo.monto += antes - despues; suma(prev.c[id], antes - despues); }
  }
  for (const [id, s] of Object.entries(ahora.s)) {
    if (prev.s[id] === undefined) { nue.n++; nue.monto += s; }
  }

  return {
    desde: prev.dia,
    cobrado: liq.monto + abo.monto,
    liquidadas: liq,
    abonos: abo,
    nuevas: nue,
    porCliente: [...porCliente.entries()].map(([codigo, monto]) => ({ codigo, monto })).sort((a, b) => b.monto - a.monto),
  };
}
