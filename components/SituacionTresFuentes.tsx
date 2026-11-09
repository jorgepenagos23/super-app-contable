'use client';

import React, { useMemo, useState } from 'react';
import { ResultadoConciliacion } from '@/types/reconciliation';
import { ReconciliationTable } from './ReconciliationTable';
import { InvoiceAuditModal } from './InvoiceAuditModal';
import { CheckCircle2, XCircle, Minus, GitCompareArrows, HelpCircle } from 'lucide-react';

// Cada documento vive en una o más de 3 fuentes:
//   SAT    = lo que el proveedor timbró (la factura oficial)
//   FROG   = lo que almacén/compras recibió (endpoint del ERP)
//   CONPAQ = lo que contabilidad registró (póliza)
// La "situación" resume en qué fuentes aparece y qué hay que hacer al respecto.
type SituacionId = 'completa' | 'montoDif' | 'sinPoliza' | 'sinContabilizar' | 'sinFrog' | 'soloSat' | 'soloFrog' | 'soloCompaq' | 'servicio';

interface SituacionDef {
  id: SituacionId;
  titulo: string;
  explicacion: string;
  accion: string;
  tono: string; // clases del borde/acento
  requiereCompaq?: boolean;
}

const SITUACIONES: SituacionDef[] = [
  {
    id: 'completa',
    titulo: 'Completas',
    explicacion: 'La factura está en SAT, se recibió en FROG y está contabilizada en CONPAQ.',
    accion: 'Nada que hacer.',
    tono: 'border-emerald-300 bg-emerald-50 text-emerald-900',
  },
  {
    id: 'montoDif',
    titulo: 'Monto no cuadra',
    explicacion: 'La factura sí está registrada (el UUID coincide), pero el importe es distinto entre fuentes. No debería variar ni en pesos.',
    accion: 'Revisar la captura del importe en FROG/CONPAQ, o una nota de crédito / descuento sin aplicar.',
    tono: 'border-red-400 bg-red-50 text-red-900',
  },
  {
    id: 'sinContabilizar',
    titulo: 'Falta contabilizar',
    explicacion: 'Está en SAT y se recibió en FROG, pero no aparece en CONPAQ.',
    accion: 'Contabilidad debe registrar la póliza.',
    tono: 'border-indigo-300 bg-indigo-50 text-indigo-900',
    requiereCompaq: true,
  },
  {
    id: 'sinPoliza',
    titulo: 'En CONPAQ sin póliza',
    explicacion: 'Está en las 3 fuentes, pero en CONPAQ aún no tiene número de póliza.',
    accion: 'Asignar la póliza en CONPAQ.',
    tono: 'border-sky-300 bg-sky-50 text-sky-900',
    requiereCompaq: true,
  },
  {
    id: 'sinFrog',
    titulo: 'Falta recepción en FROG',
    explicacion: 'Está en SAT y en CONPAQ, pero FROG no tiene la recepción de mercancía.',
    accion: 'Capturar la recepción en FROG (o confirmar que es un gasto sin recepción).',
    tono: 'border-rose-300 bg-rose-50 text-rose-900',
    requiereCompaq: true,
  },
  {
    id: 'soloSat',
    titulo: 'Solo en SAT',
    explicacion: 'El proveedor timbró la factura, pero no hay recepción en FROG ni registro contable.',
    accion: 'Confirmar si la mercancía llegó; si sí, capturarla y contabilizarla. Si no es nuestra, rechazarla.',
    tono: 'border-rose-300 bg-rose-50 text-rose-900',
  },
  {
    id: 'soloFrog',
    titulo: 'Solo en FROG',
    explicacion: 'Se recibió mercancía en FROG, pero no hay factura (CFDI) en el SAT.',
    accion: 'Pedir la factura al proveedor, o corregir el UUID mal capturado en FROG.',
    tono: 'border-amber-300 bg-amber-50 text-amber-900',
  },
  {
    id: 'soloCompaq',
    titulo: 'Solo en CONPAQ',
    explicacion: 'Hay póliza en CONPAQ, pero no se encontró el CFDI en el SAT.',
    accion: 'Revisar UUID capturado, factura faltante en el Excel del SAT, o póliza duplicada.',
    tono: 'border-amber-300 bg-amber-50 text-amber-900',
    requiereCompaq: true,
  },
  {
    id: 'servicio',
    titulo: 'Servicios (no pasan por FROG)',
    explicacion: 'Fletes, honorarios, rentas…: FROG solo registra mercancía, por eso no se cruzan con él.',
    accion: 'Solo se valida contra CONPAQ.',
    tono: 'border-slate-300 bg-slate-50 text-slate-700',
  },
];

// Tipo de comprobante según el CFDI: Ingreso (I) = factura, Egreso (E) = nota de crédito.
// Si el registro no viene del SAT (solo FROG / CONPAQ) se infiere por el folio "NC-".
type TipoDoc = 'factura' | 'nc';

const TIPOS: { id: TipoDoc; label: string; ayuda: string; cls: string }[] = [
  { id: 'factura', label: 'Facturas', ayuda: 'CFDI de Ingreso (I): compra normal.', cls: 'bg-slate-100 text-slate-700 border-slate-200' },
  { id: 'nc', label: 'Notas de crédito', ayuda: 'CFDI de Egreso (E) en el SAT, o folio "NC-" en FROG/CONPAQ.', cls: 'bg-rose-100 text-rose-700 border-rose-200' },
];

function clasificar(esNC: boolean): TipoDoc {
  return esNC ? 'nc' : 'factura';
}

// "G03 - Gastos en general" -> "G03"
const codigoUso = (uso?: string) => (uso || '').trim().split(/[\s-]/)[0].toUpperCase();

interface Fila {
  situacion: SituacionId;
  tipo: TipoDoc;
  usoCFDI: string; // texto completo del SAT, '' si el registro no viene del SAT
  nombre: string;
  uuid: string;
  fecha: string;
  enSAT: boolean;
  enFROG: boolean | null; // null = no aplica
  enCompaq: boolean | null; // null = no se cargó CONPAQ / no aplica
  totalSAT?: number;
  totalFROG?: number;
  totalCompaq?: number;
  // Diferencias de importe contra el SAT (SAT − fuente); undefined si esa fuente no aplica.
  difFrog?: number;
  difCompaq?: number;
  difMax: number; // mayor diferencia absoluta, para ordenar
  uuidDistinto?: boolean; // cruzó por importe/proveedor: el UUID de FROG no coincide con el del SAT
  // Registro original que entiende el modal de auditoría (null = esa fuente no tiene detalle SAT vs FROG).
  detalle: Record<string, any> | null;
}

const money = (n?: number) =>
  n === undefined || n === null ? '—' : new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' }).format(n);

const Marca: React.FC<{ valor: boolean | null; monto?: number }> = ({ valor, monto }) => {
  if (valor === null) return <Minus className="w-3.5 h-3.5 text-slate-300 mx-auto" aria-label="No aplica" />;
  return valor ? (
    <span className="inline-flex flex-col items-center gap-0.5">
      <CheckCircle2 className="w-4 h-4 text-emerald-600" />
      <span className="text-[10px] text-slate-500 font-normal">{money(monto)}</span>
    </span>
  ) : (
    <XCircle className="w-4 h-4 text-rose-400 mx-auto" aria-label="Falta" />
  );
};

export const SituacionTresFuentes: React.FC<{ resultado: ResultadoConciliacion; tolerancia?: number }> = ({ resultado, tolerancia = 1 }) => {
  const [filtro, setFiltro] = useState<SituacionId | 'todas'>('todas');
  const [tipoFiltro, setTipoFiltro] = useState<TipoDoc | 'todos'>('todos');
  const [usoFiltro, setUsoFiltro] = useState('');
  // Textos de ayuda ocultos por defecto: 'intro' o el id de una situación.
  const [ayuda, setAyuda] = useState<Set<string>>(new Set());
  const toggleAyuda = (id: string) =>
    setAyuda((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const [proveedorFiltro, setProveedorFiltro] = useState('');
  const [detalle, setDetalle] = useState<Record<string, any> | null>(null);
  const hayCompaq = resultado.metricas.totalCompaq > 0;

  const filas = useMemo<Fila[]>(() => {
    const out: Fila[] = [];
    const cp = (v: boolean) => (hayCompaq ? v : null);

    for (const c of resultado.conciliadas) {
      const enCompaq = Boolean(c.matchCompaq);
      const difFrog = Number((c.totalSAT - c.totalERP).toFixed(2));
      const difCompaq = hayCompaq && enCompaq ? Number((c.totalSAT - (c.totalCompaq ?? 0)).toFixed(2)) : undefined;
      const montoMal = Math.abs(difFrog) > tolerancia || (difCompaq !== undefined && Math.abs(difCompaq) > tolerancia);
      out.push({
        tipo: clasificar(Boolean(c.esNotaCredito || c.esDevolucionBonificacion || c.esNotaCreditoFROG || c.esNotaCreditoCompaq)),
        usoCFDI: c.usoCFDI || '',
        situacion: montoMal
          ? 'montoDif'
          : !hayCompaq || (enCompaq && c.contabilizado !== false)
          ? 'completa'
          : enCompaq
          ? 'sinPoliza'
          : 'sinContabilizar',
        nombre: c.nombreEmisor,
        uuid: c.uuid,
        fecha: c.fechaSAT,
        enSAT: true,
        enFROG: true,
        enCompaq: cp(enCompaq),
        totalSAT: c.totalSAT,
        totalFROG: c.totalERP,
        totalCompaq: c.totalCompaq,
        difFrog,
        difCompaq,
        difMax: Math.max(Math.abs(difFrog), Math.abs(difCompaq ?? 0)),
        uuidDistinto: !/UUID/i.test((c as any).tipoCoincidencia || ''),
        detalle: c as unknown as Record<string, any>,
      });
    }

    for (const f of resultado.faltantesERP) {
      const enCompaq = Boolean(f.matchCompaq);
      out.push({
        tipo: clasificar(Boolean(f.esNotaCredito || f.esDevolucionBonificacion || f.esNotaCreditoCompaq)),
        usoCFDI: f.usoCFDI || '',
        difMax: 0,
        situacion: hayCompaq && enCompaq ? 'sinFrog' : 'soloSat',
        nombre: f.nombreEmisor,
        uuid: f.uuid,
        fecha: f.fecha,
        enSAT: true,
        enFROG: false,
        enCompaq: cp(enCompaq),
        totalSAT: f.total,
        totalCompaq: f.totalCompaq,
        detalle: { ...f, totalSAT: f.total, totalERP: 0, fechaSAT: f.fecha, tipoCoincidencia: 'Sin recepción en FROG' },
      });
    }

    for (const s of resultado.serviciosProveedor) {
      out.push({
        tipo: clasificar(Boolean(s.esNotaCredito || s.esDevolucionBonificacion)),
        usoCFDI: s.usoCFDI || '',
        difMax: 0,
        situacion: 'servicio',
        nombre: s.nombreEmisor,
        uuid: s.uuid,
        fecha: s.fechaSAT,
        enSAT: true,
        enFROG: null,
        enCompaq: cp(Boolean(s.matchCompaqServicio)),
        totalSAT: s.totalSAT,
        totalCompaq: s.totalCompaqServicio,
        detalle: null,
      });
    }

    for (const s of resultado.sobrantesERP) {
      out.push({
        tipo: clasificar(Boolean(s.esNotaCreditoFROG)),
        usoCFDI: '',
        difMax: 0,
        situacion: 'soloFrog',
        nombre: s.proveedor,
        uuid: s.uuid,
        fecha: s.fecha,
        enSAT: false,
        enFROG: true,
        enCompaq: cp(false),
        totalFROG: s.total,
        detalle: {
          ...s,
          nombreEmisor: s.proveedor,
          rfcEmisor: s.rfc || '',
          totalSAT: 0,
          totalERP: s.total,
          fechaSAT: '—',
          estatusSAT: 'Sin CFDI en SAT',
          metodoPagoSAT: '—',
          tipoCoincidencia: 'Solo en FROG (sin CFDI en SAT)',
        },
      });
    }

    for (const s of resultado.sobrantesCompaq) {
      out.push({
        tipo: clasificar(Boolean(s.esNotaCreditoCompaq)),
        usoCFDI: '',
        difMax: 0,
        situacion: 'soloCompaq',
        nombre: s.razonSocial,
        uuid: s.uuid,
        fecha: s.fecha,
        enSAT: false,
        enFROG: false,
        enCompaq: true,
        totalCompaq: s.total,
        detalle: null,
      });
    }

    return out;
  }, [resultado, hayCompaq, tolerancia]);

  const resumen = useMemo(() => {
    const map = new Map<SituacionId, { count: number; monto: number }>();
    for (const f of filas) {
      const m = map.get(f.situacion) ?? { count: 0, monto: 0 };
      m.count += 1;
      m.monto += f.totalSAT ?? f.totalFROG ?? f.totalCompaq ?? 0;
      map.set(f.situacion, m);
    }
    return map;
  }, [filas]);

  const visibles = SITUACIONES.filter((s) => (!s.requiereCompaq || hayCompaq) && (resumen.get(s.id)?.count ?? 0) > 0);
  const proveedores = useMemo(() => Array.from(new Set(filas.map((f) => f.nombre))).sort((a, b) => a.localeCompare(b)), [filas]);
  const filasSituacion = filtro === 'todas' ? filas : filas.filter((f) => f.situacion === filtro);
  const filasProveedor = proveedorFiltro ? filasSituacion.filter((f) => f.nombre === proveedorFiltro) : filasSituacion;
  // Usos de CFDI presentes en los datos (solo existen para registros que vienen del SAT).
  const usosDisponibles = useMemo(() => {
    const m = new Map<string, string>();
    for (const f of filas) {
      const c = codigoUso(f.usoCFDI);
      if (c && !m.has(c)) m.set(c, f.usoCFDI.trim());
    }
    return Array.from(m.entries()).sort(([a], [b]) => a.localeCompare(b));
  }, [filas]);
  const filasUso = usoFiltro ? filasProveedor.filter((f) => codigoUso(f.usoCFDI) === usoFiltro) : filasProveedor;
  const conteoTipo = (t: TipoDoc) => filasUso.filter((f) => f.tipo === t).length;
  const filasFiltradas = tipoFiltro === 'todos' ? filasUso : filasUso.filter((f) => f.tipo === tipoFiltro);
  const activa = SITUACIONES.find((s) => s.id === filtro);

  const columnas = [
    { key: 'nombre', header: 'Proveedor', sortable: true },
    { key: 'uuid', header: 'UUID / Folio', sortable: true },
    { key: 'fecha', header: 'Fecha', sortable: true },
    {
      key: 'tipo',
      header: 'Tipo',
      sortable: true,
      filterValue: (f: Fila) => (f.tipo === 'nc' ? 'Nota de crédito' : 'Factura'),
      render: (f: Fila) => {
        const t = TIPOS.find((x) => x.id === f.tipo)!;
        return (
          <span title={t.ayuda} className={`inline-flex px-2 py-0.5 rounded text-[10px] font-medium border whitespace-nowrap ${t.cls}`}>
            {f.tipo === 'nc' ? 'Nota de crédito' : 'Factura'}
          </span>
        );
      },
    },
    {
      key: 'usoCFDI',
      header: 'Uso CFDI',
      sortable: true,
      filterValue: (f: Fila) => codigoUso(f.usoCFDI) || '(vacío)',
      render: (f: Fila) =>
        f.usoCFDI ? (
          <span title={f.usoCFDI} className="text-[11px] font-medium text-slate-700 whitespace-nowrap">{codigoUso(f.usoCFDI)}</span>
        ) : (
          <span className="text-slate-300">—</span>
        ),
    },
    { key: 'enSAT', header: 'SAT', align: 'center' as const, filterValue: (f: Fila) => (f.enSAT ? 'Sí está' : 'Falta'), render: (f: Fila) => <Marca valor={f.enSAT} monto={f.totalSAT} /> },
    { key: 'enFROG', header: 'FROG', align: 'center' as const, filterValue: (f: Fila) => (f.enFROG === null ? 'No aplica' : f.enFROG ? 'Sí está' : 'Falta'), render: (f: Fila) => <Marca valor={f.enFROG} monto={f.totalFROG} /> },
    ...(hayCompaq
      ? [{ key: 'enCompaq', header: 'CONPAQ', align: 'center' as const, filterValue: (f: Fila) => (f.enCompaq === null ? 'No aplica' : f.enCompaq ? 'Sí está' : 'Falta'), render: (f: Fila) => <Marca valor={f.enCompaq} monto={f.totalCompaq} /> }]
      : []),
    {
      key: 'difMax',
      header: 'Diferencia',
      sortable: true,
      filterType: 'number' as const,
      align: 'right' as const,
      render: (f: Fila) => {
        const filas: { etiqueta: string; v: number }[] = [];
        if (f.difFrog !== undefined && Math.abs(f.difFrog) > 0.005) filas.push({ etiqueta: 'FROG', v: f.difFrog });
        if (f.difCompaq !== undefined && Math.abs(f.difCompaq) > 0.005) filas.push({ etiqueta: 'CONPAQ', v: f.difCompaq });
        if (filas.length === 0 && !f.uuidDistinto) return <span className="text-slate-300">—</span>;
        return (
          <div className="flex flex-col items-end gap-0.5">
            {filas.map((x) => (
              <span
                key={x.etiqueta}
                title={`SAT − ${x.etiqueta}: ${money(x.v)}`}
                className={`text-[11px] tabular-nums ${Math.abs(x.v) > tolerancia ? 'text-red-700 font-semibold' : 'text-slate-500'}`}
              >
                {x.etiqueta} {x.v > 0 ? '+' : '−'}{money(Math.abs(x.v))}
              </span>
            ))}
            {f.uuidDistinto && (
              <span
                className="text-[10px] px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 border border-amber-200 whitespace-nowrap"
                title="Cruzó por importe/proveedor, no por UUID: el UUID capturado en FROG no coincide con el del SAT."
              >
                UUID distinto
              </span>
            )}
          </div>
        );
      },
    },
    {
      key: 'situacion',
      header: 'Qué pasa',
      sortable: true,
      filterValue: (f: Fila) => SITUACIONES.find((x) => x.id === f.situacion)?.titulo ?? f.situacion,
      render: (f: Fila) => <span className="text-[11px] font-medium text-slate-700">{SITUACIONES.find((s) => s.id === f.situacion)?.titulo}</span>,
    },
  ];

  return (
    <div className="bg-white border border-slate-200 rounded-3xl p-4 sm:p-6 shadow-2xs flex flex-col gap-4">
      <div>
        <h3 className="text-base font-medium text-slate-900 flex items-center gap-2">
          <GitCompareArrows className="w-5 h-5 text-blue-900" />
          ¿Qué pasó con cada factura?
          <button
            onClick={() => toggleAyuda('intro')}
            className="text-slate-400 hover:text-blue-900 cursor-pointer"
            aria-label="Cómo leer este resultado"
            aria-expanded={ayuda.has('intro')}
            title="Cómo leer este resultado"
          >
            <HelpCircle className="w-4 h-4" />
          </button>
        </h3>
        {ayuda.has('intro') && (
          <p className="text-xs text-slate-500 font-normal mt-1">
            Cada factura puede estar en <strong>SAT</strong> (la timbró el proveedor), en <strong>FROG</strong> (se recibió la mercancía)
            y en <strong>CONPAQ</strong> (contabilidad la registró). Aquí se agrupan por <em>dónde sí aparece y dónde falta</em>.
            {!hayCompaq && ' No cargaste CONPAQ, así que solo se compara SAT contra FROG.'}
          </p>
        )}
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
        {visibles.map((s) => {
          const r = resumen.get(s.id)!;
          const selected = filtro === s.id;
          const abierta = ayuda.has(s.id);
          return (
            <div key={s.id} className={`relative rounded-xl border transition-all ${s.tono} ${selected ? 'ring-2 ring-blue-900' : 'hover:shadow-sm'}`}>
              <button
                onClick={() => setFiltro(selected ? 'todas' : s.id)}
                className="w-full text-left px-3 py-2 pr-8 cursor-pointer"
              >
                <div className="text-[11px] font-semibold leading-tight">{s.titulo}</div>
                <div className="mt-0.5 flex items-baseline gap-2">
                  <span className="text-lg font-semibold leading-none">{r.count}</span>
                  <span className="text-[11px] font-medium">{money(r.monto)}</span>
                </div>
              </button>
              <button
                onClick={() => toggleAyuda(s.id)}
                className="absolute top-1.5 right-1.5 opacity-60 hover:opacity-100 cursor-pointer"
                aria-label={`Qué significa: ${s.titulo}`}
                aria-expanded={abierta}
                title="¿Qué significa y qué hacer?"
              >
                <HelpCircle className="w-3.5 h-3.5" />
              </button>
              {abierta && (
                <div className="px-3 pb-2 text-[11px] border-t border-current/10 pt-1.5">
                  <p className="font-normal opacity-90">{s.explicacion}</p>
                  <p className="font-medium mt-1">👉 {s.accion}</p>
                </div>
              )}
            </div>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
                <button
          onClick={() => setTipoFiltro('todos')}
          className={`px-2.5 py-0.5 rounded-lg text-xs font-medium cursor-pointer border ${tipoFiltro === 'todos' ? 'bg-blue-900 text-white border-blue-900' : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'}`}
        >
          Todos ({filasUso.length})
        </button>
        {TIPOS.map((t) => (
          <button
            key={t.id}
            title={t.ayuda}
            onClick={() => setTipoFiltro(tipoFiltro === t.id ? 'todos' : t.id)}
            className={`px-2.5 py-0.5 rounded-lg text-xs font-medium cursor-pointer border ${tipoFiltro === t.id ? 'bg-blue-900 text-white border-blue-900' : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'}`}
          >
            {t.label} ({conteoTipo(t.id)})
          </button>
        ))}
        <select
          value={usoFiltro}
          onChange={(e) => setUsoFiltro(e.target.value)}
          className="ml-auto max-w-[220px] bg-white border border-slate-300 rounded-lg px-2 py-1 text-xs text-slate-800"
          aria-label="Filtrar por Uso de CFDI"
        >
          <option value="">Todos los Usos de CFDI</option>
          {usosDisponibles.map(([codigo, texto]) => (
            <option key={codigo} value={codigo}>{texto}</option>
          ))}
        </select>
        <select
          value={proveedorFiltro}
          onChange={(e) => setProveedorFiltro(e.target.value)}
          className="max-w-[260px] bg-white border border-slate-300 rounded-lg px-2 py-1 text-xs text-slate-800"
          aria-label="Filtrar por proveedor"
        >
          <option value="">Todos los proveedores</option>
          {proveedores.map((p) => (
            <option key={p} value={p}>{p}</option>
          ))}
        </select>
      </div>

      <div className="flex items-center justify-between flex-wrap gap-2 text-xs">
        <span className="text-slate-600 font-normal">
          {activa ? <>Mostrando: <strong>{activa.titulo}</strong> ({filasFiltradas.length})</> : <>Mostrando todas ({filasFiltradas.length})</>}
        </span>
        {filtro !== 'todas' && (
          <button onClick={() => setFiltro('todas')} className="text-blue-900 font-medium hover:underline cursor-pointer">
            Ver todas
          </button>
        )}
      </div>

      <ReconciliationTable
        data={filasFiltradas as unknown as Record<string, any>[]}
        columns={columnas as any}
        accentColor="slate"
        showSatFilters={false}
        emptyMessage="No hay facturas en esta situación."
        onRowClick={(f) => setDetalle((f as unknown as Fila).detalle)}
      />

      <InvoiceAuditModal isOpen={Boolean(detalle)} onClose={() => setDetalle(null)} factura={detalle} />
    </div>
  );
};
