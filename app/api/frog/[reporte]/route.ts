import { NextRequest, NextResponse } from 'next/server';
import { EMPRESAS, empresaDe, headersFrog } from '@/lib/frog-server';

export const dynamic = 'force-dynamic';
export const revalidate = 0;
export const maxDuration = 60;

export async function POST(request: NextRequest, ctx: { params: Promise<{ reporte: string }> }) {
  const { reporte } = await ctx.params;

  const empresa = empresaDe(request.headers.get('x-empresa'));
  const { baseUrl, reportes } = EMPRESAS[empresa];

  if (!(reportes as Set<string>).has(reporte)) {
    return NextResponse.json({ error: `${empresa} aún no tiene el reporte ${reporte} en FROG.` }, { status: 400 });
  }

  let payload: Record<string, unknown> = {};
  try {
    payload = await request.json();
  } catch {
    // sin body: se envía objeto vacío
  }

  const headers = headersFrog(request, empresa);

  try {
    const res = await fetch(`${baseUrl}/${reporte}`, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
      cache: 'no-store',
    });

    const text = await res.text();
    let data: unknown = text;
    try {
      data = JSON.parse(text);
    } catch {
      // respuesta no JSON
    }

    // El SP responde 404 cuando no hay registros: no es un error real.
    if (res.status === 404) {
      return NextResponse.json({ success: true, empty: true, data: [] });
    }

    if (res.status === 501) {
      return NextResponse.json({ error: `${empresa} todavía no tiene el reporte ${reporte} publicado en FROG.`, status: 501 }, { status: 501 });
    }

    if (!res.ok) {
      const d = data as { details?: { message?: string }; mensaje?: string; message?: string } | string;
      const apiMessage = typeof d === 'object' && d ? d.details?.message || d.mensaje || d.message : undefined;
      return NextResponse.json(
        {
          error: apiMessage || (res.status === 401 ? 'Token no autorizado o expirado (HTTP 401).' : `Error del ERP (HTTP ${res.status}).`),
          status: res.status,
        },
        { status: res.status },
      );
    }

    const rows = Array.isArray(data) ? data : (data as { data?: unknown[] })?.data ?? [];
    return NextResponse.json({ success: true, data: rows });
  } catch (error) {
    console.error(`API Proxy Error [${reporte}]:`, error);
    return NextResponse.json(
      { error: 'No se pudo establecer comunicación con el servidor ERP de Grupo MV.', message: error instanceof Error ? error.message : 'Error desconocido' },
      { status: 502 },
    );
  }
}
