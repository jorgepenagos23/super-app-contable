'use client';

import React, { useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, ClipboardCopy, FileDown, FileText, HelpCircle, Info, ShieldAlert, XCircle } from 'lucide-react';
import { FileUploadZone } from '@/components/FileUploadZone';
import {
  AnalisisRequerimiento,
  DatosOficio,
  Fila,
  OFICIO_PARAL,
  Postura,
  analizarRequerimiento,
  exportarIntegracionExcel,
  fmt,
  leerExcelCfdi,
  redactarRespuesta,
} from '@/lib/requerimiento-sat';
import { Banner, Field, Panel, cx, inputCls } from './ui';

// Se conserva al salir y volver al módulo (el componente se desmonta al cambiar de pantalla).
interface Cache {
  emitidas: { nombre: string; filas: Fila[] } | null;
  recibidas: { nombre: string; filas: Fila[] } | null;
  pagosRecibidos: { nombre: string; filas: Fila[] } | null;
  pagosEmitidos: { nombre: string; filas: Fila[] } | null;
  emitidasPrevias: { nombre: string; filas: Fila[] } | null;
  declarado: string;
  periodo: string;
  oficio: DatosOficio;
}
let cache: Cache = {
  emitidas: null,
  recibidas: null,
  pagosRecibidos: null,
  pagosEmitidos: null,
  emitidasPrevias: null,
  declarado: '31700000',
  periodo: '2026-07',
  oficio: OFICIO_PARAL,
};

type Slot = 'emitidas' | 'recibidas' | 'pagosRecibidos' | 'pagosEmitidos' | 'emitidasPrevias';

const VEREDICTO_UI = {
  sustentado: { cls: 'border-emerald-300 bg-emerald-50 text-emerald-900', Icon: CheckCircle2, titulo: 'Lo declarado está sustentado' },
  no_sustentado: { cls: 'border-red-300 bg-red-50 text-red-900', Icon: XCircle, titulo: 'Lo declarado NO está sustentado' },
  no_concluyente: { cls: 'border-amber-300 bg-amber-50 text-amber-900', Icon: AlertTriangle, titulo: 'Todavía no se puede concluir' },
} as const;

const NIVEL_UI = {
  critico: { cls: 'border-red-200 bg-red-50 text-red-900', Icon: ShieldAlert },
  alerta: { cls: 'border-amber-200 bg-amber-50 text-amber-900', Icon: AlertTriangle },
  info: { cls: 'border-slate-200 bg-slate-50 text-slate-700', Icon: Info },
  ok: { cls: 'border-emerald-200 bg-emerald-50 text-emerald-900', Icon: CheckCircle2 },
} as const;

export const RequerimientosSatModule: React.FC = () => {
  const [archivos, setArchivos] = useState({
    emitidas: cache.emitidas,
    recibidas: cache.recibidas,
    pagosRecibidos: cache.pagosRecibidos,
    pagosEmitidos: cache.pagosEmitidos,
    emitidasPrevias: cache.emitidasPrevias,
  });
  const [errores, setErrores] = useState<Partial<Record<Slot, string>>>({});
  const [cargando, setCargando] = useState<Slot | null>(null);
  const [declarado, setDeclarado] = useState(cache.declarado);
  const [periodo, setPeriodo] = useState(cache.periodo);
  const [oficio, setOficio] = useState<DatosOficio>(cache.oficio);
  const [postura, setPostura] = useState<Postura | null>(null);
  const [borrador, setBorrador] = useState<string | null>(null);
  const [copiado, setCopiado] = useState(false);
  const [ayuda, setAyuda] = useState<Set<string>>(new Set());
  const toggleAyuda = (k: string) =>
    setAyuda((p) => {
      const n = new Set(p);
      if (n.has(k)) n.delete(k);
      else n.add(k);
      return n;
    });

  const cargar = async (slot: Slot, file: File) => {
    setCargando(slot);
    setErrores((e) => ({ ...e, [slot]: undefined }));
    try {
      const filas = await leerExcelCfdi(file);
      if (filas.length === 0 || !('UUID' in filas[0])) throw new Error('El archivo no parece un Excel de CFDI del SAT (no trae la columna UUID).');
      // Las facturas de meses anteriores se acumulan (un Excel por mes).
      const previo = slot === 'emitidasPrevias' ? archivos.emitidasPrevias : null;
      const nuevo = {
        ...archivos,
        [slot]: previo ? { nombre: `${previo.nombre} + ${file.name}`, filas: [...previo.filas, ...filas] } : { nombre: file.name, filas },
      };
      cache = { ...cache, [slot]: nuevo[slot] };
      setArchivos(nuevo);
      setBorrador(null);
    } catch (err) {
      setErrores((e) => ({ ...e, [slot]: err instanceof Error ? err.message : 'No se pudo leer el archivo.' }));
    } finally {
      setCargando(null);
    }
  };

  const guardar = (parche: Partial<Cache>) => {
    cache = { ...cache, ...parche };
  };

  const declaradoNum = parseFloat(declarado.replace(/[^0-9.]/g, '')) || 0;

  const analisis: AnalisisRequerimiento | null = useMemo(() => {
    if (!archivos.emitidas || declaradoNum <= 0) return null;
    return analizarRequerimiento(
      {
        emitidas: archivos.emitidas.filas,
        recibidas: archivos.recibidas?.filas ?? [],
        pagosRecibidos: archivos.pagosRecibidos?.filas ?? [],
        pagosEmitidos: archivos.pagosEmitidos?.filas ?? [],
        emitidasPrevias: archivos.emitidasPrevias?.filas ?? [],
      },
      { periodo, declarado: declaradoNum, rfc: oficio.rfc },
    );
  }, [archivos, periodo, declaradoNum, oficio.rfc]);

  // Postura sugerida según lo que prueban los datos (el usuario la puede cambiar).
  const posturaSugerida: Postura =
    analisis?.veredicto === 'sustentado' ? 'sustenta' : analisis?.veredicto === 'no_sustentado' ? 'corrige' : 'reserva';
  const posturaActiva = postura ?? posturaSugerida;

  const generar = () => {
    if (!analisis) return;
    setBorrador(redactarRespuesta(analisis, oficio, posturaActiva));
  };

  const copiar = async () => {
    if (!borrador) return;
    await navigator.clipboard.writeText(borrador);
    setCopiado(true);
    setTimeout(() => setCopiado(false), 1800);
  };

  const descargarTxt = () => {
    if (!borrador) return;
    const url = URL.createObjectURL(new Blob([borrador], { type: 'text/plain;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `Respuesta_${oficio.oficio}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const ZONAS: { slot: Slot; titulo: string; nota: string; obligatorio?: boolean; clave?: boolean; color: 'emerald' | 'indigo' | 'amber' }[] = [
    { slot: 'emitidas', titulo: 'Facturas emitidas', nota: 'CFDI de ingresos, egresos y traslados que tú emitiste (SAT → Emitidas).', obligatorio: true, color: 'emerald' },
    { slot: 'pagosEmitidos', titulo: 'Complementos de pago emitidos', nota: 'Los REP que TÚ emitiste al cobrar facturas PPD. Es la prueba de lo cobrado.', clave: true, color: 'amber' },
    { slot: 'emitidasPrevias', titulo: 'Facturas emitidas de meses anteriores', nota: 'Las PPD de meses anteriores que cobraste este mes. Sirven para calcular con exactitud la base al 16% de esa cobranza (solo se usan las facturas PPD).', color: 'amber' },
    { slot: 'recibidas', titulo: 'Facturas recibidas', nota: 'CFDI de tus proveedores (IVA acreditable).', color: 'indigo' },
    { slot: 'pagosRecibidos', titulo: 'Pagos recibidos', nota: 'REP de tus proveedores por lo que tú pagaste (IVA acreditable).', color: 'indigo' },
  ];

  return (
    <div className="flex flex-col gap-5">
      <Banner eyebrow="Requerimientos del SAT">
        <h2 className="text-lg font-medium">Responder una carta invitación de IVA</h2>
        <p className="text-sm text-white/70 mt-1">
          Carga tus CFDI, captura lo que declaraste y el módulo te dice si se puede sustentar, qué falta y te deja un borrador del escrito.
        </p>
      </Banner>

      {/* Datos del oficio */}
      <Panel title="Datos del oficio y de la declaración">
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
          <Field label="Periodo (AAAA-MM)">
            <input value={periodo} onChange={(e) => { setPeriodo(e.target.value); guardar({ periodo: e.target.value }); }} className={inputCls} placeholder="2026-07" />
          </Field>
          <Field label="Valor de actos pagados al 16% declarado">
            <input
              value={declarado}
              onChange={(e) => { setDeclarado(e.target.value); guardar({ declarado: e.target.value }); }}
              className={inputCls}
              inputMode="decimal"
            />
          </Field>
          <Field label="Oficio">
            <input value={oficio.oficio} onChange={(e) => { const o = { ...oficio, oficio: e.target.value }; setOficio(o); guardar({ oficio: o }); }} className={inputCls} />
          </Field>
          <Field label="RFC">
            <input value={oficio.rfc} onChange={(e) => { const o = { ...oficio, rfc: e.target.value.toUpperCase() }; setOficio(o); guardar({ oficio: o }); }} className={inputCls} />
          </Field>
        </div>
      </Panel>

      {/* Archivos */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3">
        {ZONAS.map((z) => (
          <div key={z.slot} className={cx('bg-white border rounded-2xl p-3 flex flex-col gap-2', z.clave ? 'border-amber-300' : 'border-slate-200')}>
            <div className="flex items-center gap-2">
              <span className="text-xs font-medium text-slate-800">{z.titulo}</span>
              {z.obligatorio && <span className="text-[10px] text-red-600 font-medium">obligatorio</span>}
              {z.clave && <span className="text-[10px] text-amber-700 font-medium">clave</span>}
              <button onClick={() => toggleAyuda(z.slot)} className="ml-auto text-slate-400 hover:text-blue-900 cursor-pointer" aria-label={`Qué es: ${z.titulo}`}>
                <HelpCircle className="w-3.5 h-3.5" />
              </button>
            </div>
            {ayuda.has(z.slot) && <p className="text-[11px] text-slate-500 font-normal">{z.nota}</p>}
            <FileUploadZone
              onFileSelect={(f) => cargar(z.slot, f)}
              isLoading={cargando === z.slot}
              fileName={archivos[z.slot]?.nombre}
              fileError={errores[z.slot]}
              totalParsedRows={archivos[z.slot]?.filas.length ?? 0}
              label="Cargar Excel (.xlsx)"
              accentColor={z.color}
            />
          </div>
        ))}
      </div>

      {!analisis && (
        <div className="text-center text-sm text-slate-400 bg-white border border-slate-200 rounded-3xl py-12">
          Carga al menos el Excel de <strong>facturas emitidas</strong> para ver el análisis.
        </div>
      )}

      {analisis && (
        <>
          {/* Veredicto */}
          {(() => {
            const v = VEREDICTO_UI[analisis.veredicto];
            return (
              <div className={cx('rounded-3xl border p-4 sm:p-5 flex gap-3', v.cls)}>
                <v.Icon className="w-5 h-5 shrink-0 mt-0.5" />
                <div>
                  <h3 className="text-sm font-semibold">{v.titulo}</h3>
                  <p className="text-sm font-normal mt-1">{analisis.veredictoTexto}</p>
                </div>
              </div>
            );
          })()}

          {/* Escenarios */}
          <Panel title="¿De dónde puede salir lo declarado?" subtitle={`Declaraste ${fmt(declaradoNum)}. Así se compara contra lo que dicen tus CFDI.`}>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="text-[10px] uppercase text-slate-500">
                  <tr className="border-b border-slate-200">
                    <th className="text-left font-medium py-1.5">Forma de calcularlo</th>
                    <th className="text-right font-medium py-1.5">Base al 16%</th>
                    <th className="text-right font-medium py-1.5">Declarado − esto</th>
                  </tr>
                </thead>
                <tbody>
                  {analisis.escenarios.map((e) => (
                    <tr key={e.id} className="border-b border-slate-100 align-top">
                      <td className="py-2 pr-3">
                        <div className="font-medium text-slate-800">{e.nombre}</div>
                        <div className="text-[11px] text-slate-500 font-normal">{e.descripcion}</div>
                      </td>
                      <td className="py-2 text-right tabular-nums font-medium text-slate-800">{e.valor === null ? '—' : fmt(e.valor)}</td>
                      <td className={cx('py-2 text-right tabular-nums font-medium', e.diferencia === null ? 'text-slate-300' : Math.abs(e.diferencia) < 1000 ? 'text-emerald-700' : 'text-red-700')}>
                        {e.diferencia === null ? '—' : fmt(e.diferencia)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="mt-4 grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
              <div className="rounded-xl bg-slate-50 border border-slate-200 p-3">
                <div className="text-[10px] uppercase text-slate-500">Cobranza de PPD necesaria</div>
                <div className="text-base font-semibold text-slate-900">{fmt(analisis.requerido.base16)}</div>
                <div className="text-[11px] text-slate-500 font-normal">base al 16% (≈ {fmt(analisis.requerido.conIva)} con IVA)</div>
              </div>
              <div className="rounded-xl bg-slate-50 border border-slate-200 p-3">
                <div className="text-[10px] uppercase text-slate-500">PPD emitidas en el mes</div>
                <div className="text-base font-semibold text-slate-900">{fmt(analisis.requerido.maxPpdDelMes)}</div>
                <div className="text-[11px] text-slate-500 font-normal">lo máximo que se pudo cobrar de este mes</div>
              </div>
              <div className={cx('rounded-xl border p-3', analisis.requerido.excedeElMes > 0 ? 'bg-red-50 border-red-200' : 'bg-emerald-50 border-emerald-200')}>
                <div className="text-[10px] uppercase text-slate-500">Tendría que venir de meses anteriores</div>
                <div className="text-base font-semibold text-slate-900">{fmt(analisis.requerido.excedeElMes)}</div>
                <div className="text-[11px] text-slate-500 font-normal">cobranza de PPD de otros meses</div>
              </div>
            </div>
          </Panel>

          {/* Hallazgos */}
          <Panel title="Lo que encontré en tus facturas">
            <div className="flex flex-col gap-2">
              {analisis.hallazgos.map((h, i) => {
                const n = NIVEL_UI[h.nivel];
                return (
                  <div key={i} className={cx('rounded-xl border px-3 py-2 flex gap-2', n.cls)}>
                    <n.Icon className="w-4 h-4 shrink-0 mt-0.5" />
                    <div>
                      <div className="text-xs font-semibold">{h.titulo}</div>
                      <div className="text-[11px] font-normal mt-0.5">{h.detalle}</div>
                    </div>
                  </div>
                );
              })}
            </div>
          </Panel>

          {/* IVA acreditable */}
          {archivos.recibidas && (
            <Panel title="IVA acreditable del mes" subtitle="Integración con tus facturas y pagos recibidos. Lo que no se puede identificar se indica aparte.">
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-2 text-xs">
                {[
                  ['IVA 16% facturas PUE', analisis.acreditable.pueIva16],
                  ['(−) IVA de notas de crédito', -analisis.acreditable.ncIva16],
                  ['IVA de PPD pagadas (identificado)', analisis.acreditable.ppdPagadoIdentificado],
                  ['IVA retenido a proveedores', analisis.acreditable.retencionIva],
                ].map(([l, v]) => (
                  <div key={l as string} className="rounded-xl border border-slate-200 p-3">
                    <div className="text-[10px] uppercase text-slate-500">{l}</div>
                    <div className="text-base font-semibold text-slate-900 tabular-nums">{fmt(v as number)}</div>
                  </div>
                ))}
              </div>
              {analisis.acreditable.pagosNoIdentificados > 0 && (
                <p className="mt-3 text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2 font-normal">
                  Pagaste {fmt(analisis.acreditable.pagosDelMes)} en el mes con complementos de pago; {fmt(analisis.acreditable.pagosNoIdentificados)} corresponden a
                  facturas de meses anteriores que no están en el archivo ({analisis.acreditable.pagosFacturasMesesPrevios} CFDI). Para acreditar ese IVA hay que cargar esas
                  facturas; como referencia, al promedio de tus PPD serían ≈ {fmt(analisis.acreditable.ppdEstimadoNoIdentificado)}.
                </p>
              )}
            </Panel>
          )}

          {/* Respuesta */}
          <Panel title="Escrito de respuesta" subtitle="Borrador editable. Revísalo con tu asesor fiscal antes de firmar y presentar.">
            <div className="flex flex-wrap items-center gap-2 mb-3 text-xs">
              <span className="font-medium text-slate-700">Postura:</span>
              {(
                [
                  ['reserva', 'Contestar en tiempo y reservar los complementos'],
                  ['sustenta', 'Sustentar lo declarado'],
                  ['corrige', 'Corregir con declaración complementaria'],
                ] as [Postura, string][]
              ).map(([k, l]) => (
                <button
                  key={k}
                  onClick={() => { setPostura(k); setBorrador(null); }}
                  className={cx(
                    'px-3 py-1 rounded-xl border font-medium cursor-pointer',
                    posturaActiva === k ? 'bg-blue-900 text-white border-blue-900' : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50',
                  )}
                >
                  {l}
                  {k === posturaSugerida && ' ✓'}
                </button>
              ))}
              <span className="text-[11px] text-slate-400 font-normal">✓ = la que respaldan los datos hoy</span>
            </div>

            {posturaActiva === 'sustenta' && analisis.veredicto !== 'sustentado' && (
              <p className="mb-3 text-[11px] text-red-800 bg-red-50 border border-red-200 rounded-xl px-3 py-2 font-normal">
                Con los datos cargados no se puede sustentar lo declarado. Si eliges esta postura, el escrito afirmaría algo que tus CFDI no prueban.
              </p>
            )}

            <div className="flex flex-wrap gap-2">
              <button onClick={generar} className="px-4 py-2 rounded-xl bg-blue-900 hover:bg-blue-950 text-white text-xs font-medium cursor-pointer flex items-center gap-2">
                <FileText className="w-4 h-4" />
                Generar borrador
              </button>
              <button
                onClick={() => exportarIntegracionExcel(analisis, oficio)}
                className="px-4 py-2 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-slate-800 text-xs font-medium cursor-pointer flex items-center gap-2"
              >
                <FileDown className="w-4 h-4" />
                Descargar integración (Excel)
              </button>
            </div>

            {borrador !== null && (
              <div className="mt-4">
                <textarea
                  value={borrador}
                  onChange={(e) => setBorrador(e.target.value)}
                  rows={22}
                  className="w-full font-mono text-[11px] leading-relaxed border border-slate-200 rounded-2xl p-3 focus:outline-none focus:border-blue-500"
                />
                <div className="flex gap-2 mt-2">
                  <button onClick={copiar} className="px-3 py-1.5 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-xs font-medium cursor-pointer flex items-center gap-1.5">
                    <ClipboardCopy className="w-3.5 h-3.5" />
                    {copiado ? 'Copiado' : 'Copiar'}
                  </button>
                  <button onClick={descargarTxt} className="px-3 py-1.5 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-xs font-medium cursor-pointer flex items-center gap-1.5">
                    <FileDown className="w-3.5 h-3.5" />
                    Descargar .txt
                  </button>
                </div>
              </div>
            )}
          </Panel>
        </>
      )}
    </div>
  );
};
