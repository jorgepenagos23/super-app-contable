// Cliente del proxy /api/frog/[reporte] (ERP FROG). El token se toma del
// que el usuario guardó en "Credenciales API" o, si no hay, del servidor (env).

import type { DocAbierto } from './cartera-docs';

export type Fila = Record<string, any>;
export type Empresa = 'PARAL' | 'DCMV';

const TOKEN_KEY = 'grupomv_api_token';
const esperar = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function consultarReporte(reporte: string, body: Record<string, unknown>, empresa: Empresa = 'PARAL'): Promise<Fila[]> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json', 'x-empresa': empresa };
  try {
    const token = localStorage.getItem(TOKEN_KEY);
    if (token) headers.Authorization = `Bearer ${token}`;
  } catch {
    // localStorage no disponible
  }

  const res = await fetch(`/api/frog/${reporte}`, { method: 'POST', headers, body: JSON.stringify(body) });
  const json = await res.json().catch(() => null);
  if (!res.ok) throw new Error(json?.error || `Error en la solicitud (${res.status})`);
  return json?.data ?? [];
}

// El ERP a veces responde "No tiene sesión activa" de forma intermitente:
// se reintenta hasta 2 veces más con pausa creciente.
export async function consultarConReintento(reporte: string, body: Record<string, unknown>, empresa: Empresa = 'PARAL'): Promise<Fila[]> {
  let ultimo: unknown;
  for (let intento = 0; intento < 3; intento++) {
    if (intento > 0) await esperar(600 * intento);
    try {
      return await consultarReporte(reporte, body, empresa);
    } catch (err) {
      ultimo = err;
    }
  }
  throw ultimo;
}

export { esperar };

export interface ClienteResumen {
  codigo: string;
  nombre: string;
  saldo: number;
  vencido: number;
  docs: number;
  diasMax: number;
  udns: string[];
  anios: Record<string, { f: number; n: number; v: number }>;
}

// Catálogo de clientes con saldo (lo arma y cachea el servidor; la primera vez tarda ~10 s).
export async function consultarClientes(empresa: Empresa, refresh = false): Promise<{ data: ClienteResumen[]; docs: DocAbierto[]; actualizado: number }> {
  const res = await fetch(`/api/frog/clientes?empresa=${empresa}${refresh ? '&refresh=1' : ''}`);
  const json = await res.json().catch(() => null);
  if (!res.ok) throw new Error(json?.error || `Error en la solicitud (${res.status})`);
  return { data: json?.data ?? [], docs: json?.docs ?? [], actualizado: json?.actualizado ?? Date.now() };
}

// Persistencia de la última consulta para que sobreviva a navegar entre módulos.
export const loadState = <T,>(key: string): T | null => {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
};

export const saveState = (key: string, value: unknown) => {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // lleno o no disponible
  }
};
