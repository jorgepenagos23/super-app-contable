import { NextRequest, NextResponse } from 'next/server';
import { DocAbierto, referenciaCorta, saldoNeto, tipoDe } from '@/lib/cartera-docs';
import { EMPRESAS, EmpresaId, empresaDe, headersFrog } from '@/lib/frog-server';

export const dynamic = 'force-dynamic';
export const revalidate = 0;
export const maxDuration = 60;

// FROG no tiene catálogo de clientes: se obtiene pidiendo B_Cliente_Saldo de todo el rango de códigos
// (~70 MB). Se resume aquí en el servidor y se guarda en memoria para no repetir la descarga.
const TTL_MS = 15 * 60 * 1000;
const DAY = 24 * 60 * 60 * 1000;

export interface ClienteResumen {
  codigo: string;
  nombre: string;
  saldo: number; // facturas abiertas menos notas de crédito sin aplicar (nunca negativo)
  vencido: number;
  docs: number;
  diasMax: number; // días del documento vencido más antiguo
  udns: string[];
  // Por año de emisión: f = facturas abiertas, n = notas de crédito sin aplicar, v = facturas vencidas.
  anios: Record<string, { f: number; n: number; v: number }>;
}

interface Resultado { data: ClienteResumen[]; docs: DocAbierto[] }

const cache = new Map<EmpresaId, { at: number } & Resultado>();

interface FilaSaldo { SYSUDN_CODIGO_K: string; CTECLI_CODIGO_K: string; CTECLI_RAZONSOCIAL: string; CXCSLD_SALDO: number; CXCSLD_VALORINI: number; CXCSLD_FECHA: string; CXCSLD_FECHAVEN: string; FACDOC_REFERENCIA: string | null; FACDOC_REFERENCIANCR: string | null }

const round = (n: number) => Math.round(n * 100) / 100;

function resumir(filas: FilaSaldo[]): Resultado {
  const hoy = Date.now();
  const docs: DocAbierto[] = [];
  const porCliente = new Map<string, ClienteResumen & { udnSet: Set<string>; facturas: number; aFavor: number }>();
  for (const f of filas) {
    let c = porCliente.get(f.CTECLI_CODIGO_K);
    if (!c) {
      c = { codigo: f.CTECLI_CODIGO_K, nombre: (f.CTECLI_RAZONSOCIAL || '').trim(), saldo: 0, facturas: 0, aFavor: 0, vencido: 0, docs: 0, diasMax: 0, udns: [], udnSet: new Set(), anios: {} };
      porCliente.set(f.CTECLI_CODIGO_K, c);
    }
    const saldo = saldoNeto(f);
    if (Math.abs(saldo) > 0.005) {
      docs.push({
        c: f.CTECLI_CODIGO_K,
        u: f.SYSUDN_CODIGO_K,
        ref: referenciaCorta(f.FACDOC_REFERENCIA || ''),
        t: tipoDe(f),
        origen: f.FACDOC_REFERENCIANCR ? referenciaCorta(f.FACDOC_REFERENCIANCR) : null,
        em: (f.CXCSLD_FECHA || '').slice(0, 10),
        ve: (f.CXCSLD_FECHAVEN || '').slice(0, 10),
        o: round(Number(f.CXCSLD_VALORINI) || 0),
        s: round(Math.abs(saldo)),
      });
    }
    const anio = (f.CXCSLD_FECHA || '').slice(0, 4) || 'S/F';
    const a = (c.anios[anio] ??= { f: 0, n: 0, v: 0 });
    if (saldo > 0.005) {
      c.facturas += saldo;
      c.docs += 1;
      c.udnSet.add(f.SYSUDN_CODIGO_K);
      const dias = Math.floor((hoy - new Date(f.CXCSLD_FECHAVEN).getTime()) / DAY);
      a.f += saldo;
      if (dias > 0) {
        a.v += saldo;
        c.vencido += saldo;
        c.diasMax = Math.max(c.diasMax, dias);
      }
    } else if (saldo < -0.005) {
      c.aFavor += -saldo;
      a.n += -saldo;
    }
  }
  const data = [...porCliente.values()].map(({ udnSet, facturas, aFavor, ...c }) => ({
    ...c,
    saldo: round(Math.max(facturas - aFavor, 0)),
    vencido: round(c.vencido),
    udns: [...udnSet].sort(),
    anios: Object.fromEntries(Object.entries(c.anios).map(([y, v]) => [y, { f: round(v.f), n: round(v.n), v: round(v.v) }])),
  }));
  return { data, docs };
}

export async function GET(request: NextRequest) {
  const empresa = empresaDe(request.nextUrl.searchParams.get('empresa'));
  const refresh = request.nextUrl.searchParams.get('refresh') === '1';

  const hit = cache.get(empresa);
  if (hit && !refresh && Date.now() - hit.at < TTL_MS) {
    return NextResponse.json({ success: true, data: hit.data, docs: hit.docs, actualizado: hit.at });
  }

  try {
    // La descarga es grande y el ERP corta la conexión de forma intermitente: hasta 3 intentos.
    let res: Response | undefined;
    let filas: FilaSaldo[] = [];
    for (let intento = 1; intento <= 3 && !res; intento++) {
      try {
        res = await fetch(`${EMPRESAS[empresa].baseUrl}/B_Cliente_Saldo`, {
          method: 'POST',
          headers: headersFrog(request, empresa),
          body: JSON.stringify({ cteCodigoIni: '0', cteCodigoFin: '99999999' }),
          cache: 'no-store',
        });
        if (res.ok) filas = (await res.json()) as FilaSaldo[];
      } catch (err) {
        res = undefined;
        if (intento === 3) throw err;
        await new Promise((r) => setTimeout(r, 1500 * intento));
      }
    }
    if (!res) throw new Error('Sin respuesta del ERP');

    if (res.status === 501) {
      return NextResponse.json({ error: `${empresa} todavía no tiene el reporte de saldos de clientes publicado en FROG.` }, { status: 501 });
    }
    if (res.status === 404) return NextResponse.json({ success: true, data: [], docs: [], actualizado: Date.now() });
    if (!res.ok) {
      return NextResponse.json(
        { error: res.status === 401 ? 'Token no autorizado o expirado (HTTP 401).' : `Error del ERP (HTTP ${res.status}).` },
        { status: res.status },
      );
    }

    const r = resumir(Array.isArray(filas) ? filas : []);
    const at = Date.now();
    cache.set(empresa, { at, ...r });
    return NextResponse.json({ success: true, ...r, actualizado: at });
  } catch (error) {
    console.error('API Clientes Error:', error);
    return NextResponse.json({ error: 'No se pudo establecer comunicación con el servidor ERP de Grupo MV.' }, { status: 502 });
  }
}
