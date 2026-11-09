'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Bot, ChevronDown, FileDown, FileSpreadsheet, Loader2, Send, Sparkles, Table2, Trash2, Upload, User, Zap } from 'lucide-react';
import { Plan, SugerenciaCruce, Tabla, cruceRapido, ejecutarPlan, esquemaParaIA, exportarTabla, leerLibro, llavesRepetidas, sugerirCruce } from '@/lib/amarres-engine';
import { Banner, Chip, ErrorBox, Field, Panel, TableWrap, Td, Th, cx, inputCls } from './ui';

interface Entrada {
  rol: 'user' | 'ia';
  texto: string;
  plan?: Plan;
  resultado?: Tabla;
  error?: string;
}

// Se conserva al salir y volver al módulo (el componente se desmonta al cambiar de pantalla).
let cache: { tablas: Tabla[]; chat: Entrada[]; contador: number; sinMuestras: boolean } = { tablas: [], chat: [], contador: 0, sinMuestras: true };

const MAX_FILAS_VISTA = 300;
const SUGERENCIAS = [
  'Cruza la hoja de facturas con la de pagos por UUID y dime cuáles no tienen pago',
  'Suma el total por proveedor y ordénalo de mayor a menor',
  'Compara los importes de ambos archivos y muéstrame solo las diferencias',
  'Arma un Excel con una hoja de conciliados, otra de faltantes y otra de resumen por proveedor',
  'Créame una plantilla de calendario de pagos mensual con columnas de concepto, fecha y monto',
];

const fmtCelda = (v: unknown) => {
  if (v === null || v === undefined || v === '') return '';
  if (typeof v === 'number') return Number.isInteger(v) ? v.toLocaleString('es-MX') : v.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 4 });
  return String(v);
};

async function pedirPlan(mensajes: { role: 'user' | 'assistant'; content: string }[], tablas: Tabla[], conMuestra: boolean): Promise<Plan> {
  const res = await fetch('/api/amarres-ia', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ mensajes, esquema: esquemaParaIA(tablas, conMuestra) }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Error ${res.status}`);
  return data.plan as Plan;
}

const ResultadoView: React.FC<{ resultado: Tabla }> = ({ resultado }) => {
  const hojas = resultado.hojas;
  const [sel, setSel] = useState(0);
  const t = hojas?.length ? hojas[Math.min(sel, hojas.length - 1)].tabla : resultado;

  return (
    <div className="space-y-2">
      {hojas && hojas.length > 1 && (
        <div className="flex flex-wrap gap-1.5">
          {hojas.map((h, i) => (
            <Chip key={h.nombre + i} active={i === sel} onClick={() => setSel(i)}>
              {h.nombre} · {h.tabla.filas.length.toLocaleString('es-MX')}
            </Chip>
          ))}
        </div>
      )}
      <div className="flex items-center gap-3 text-xs text-slate-500">
        <span>
          {t.filas.length.toLocaleString('es-MX')} fila(s)
          {t.filas.length > MAX_FILAS_VISTA && ` · mostrando ${MAX_FILAS_VISTA}`} · guardado como <b>{resultado.nombre}</b>
        </span>
        <button
          onClick={() => exportarTabla(resultado, `${resultado.nombre}.xlsx`)}
          className="ml-auto flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white border border-slate-200 hover:bg-slate-100 text-slate-700 font-medium cursor-pointer"
        >
          <FileDown className="w-3.5 h-3.5" /> {hojas && hojas.length > 1 ? `Excel (${hojas.length} hojas)` : 'Excel'}
        </button>
      </div>
      {t.filas.length === 0 ? (
        <p className="text-xs text-slate-400 px-1">El resultado no tiene filas.</p>
      ) : (
        <TableWrap maxH="max-h-96">
          <thead>
            <tr>{t.columnas.map((c) => <Th key={c}>{c}</Th>)}</tr>
          </thead>
          <tbody>
            {t.filas.slice(0, MAX_FILAS_VISTA).map((f, r) => (
              <tr key={r}>
                {t.columnas.map((c) => (
                  <Td key={c} right={typeof f[c] === 'number'} mono={typeof f[c] === 'number'} className="whitespace-nowrap">{fmtCelda(f[c])}</Td>
                ))}
              </tr>
            ))}
          </tbody>
        </TableWrap>
      )}
    </div>
  );
};

export const AmarresIaModule: React.FC = () => {
  const [tablas, setTablas] = useState<Tabla[]>(cache.tablas);
  const [chat, setChat] = useState<Entrada[]>(cache.chat);
  const [texto, setTexto] = useState('');
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Por privacidad arranca activado: a la IA solo llegan nombres de columnas, nunca valores de tus datos.
  const [sinMuestras, setSinMuestras] = useState(cache.sinMuestras);
  const [arrastrando, setArrastrando] = useState(false);
  const [sel, setSel] = useState<({ a: string; b: string } & SugerenciaCruce) | null>(null);
  const finRef = useRef<HTMLDivElement>(null);
  const contador = useRef(cache.contador);

  // Cruce rápido: por defecto los dos primeros archivos con la llave que más coincide; lo que elijas manda sobre eso.
  const cruce = useMemo(() => {
    const A = tablas.find((t) => t.nombre === sel?.a) ?? tablas[0];
    const B = tablas.find((t) => t.nombre === sel?.b) ?? tablas.find((t) => t !== A);
    if (!A || !B) return null;
    const valido = sel && sel.a === A.nombre && sel.b === B.nombre;
    return { A, B, s: valido ? sel : { a: A.nombre, b: B.nombre, ...sugerirCruce(A, B) } };
  }, [tablas, sel]);

  // Aviso previo: una llave repetida multiplica las coincidencias del cruce.
  const repetidas = useMemo(() => {
    if (!cruce) return null;
    return { a: llavesRepetidas(cruce.A, cruce.s.llaveA), b: llavesRepetidas(cruce.B, cruce.s.llaveB) };
  }, [cruce]);

  useEffect(() => {
    cache = { tablas, chat, contador: contador.current, sinMuestras };
  }, [tablas, chat, sinMuestras]);

  useEffect(() => {
    finRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [chat, cargando]);

  const cargarArchivos = async (files: FileList | null) => {
    if (!files?.length) return;
    setError(null);
    try {
      const usados = new Set(tablas.map((t) => t.nombre));
      const nuevas: Tabla[] = [];
      for (const f of Array.from(files)) nuevas.push(...(await leerLibro(f, usados)));
      if (!nuevas.length) throw new Error('No encontré hojas con datos en esos archivos.');
      setTablas((t) => [...t, ...nuevas]);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo leer el archivo');
    }
  };

  const soltar = (ev: React.DragEvent) => {
    ev.preventDefault();
    setArrastrando(false);
    void cargarArchivos(ev.dataTransfer.files);
  };

  const elegirTabla = (lado: 'a' | 'b', nombre: string) => {
    if (!cruce) return;
    const a = lado === 'a' ? nombre : cruce.s.a;
    const b = lado === 'b' ? nombre : cruce.s.b;
    const A = tablas.find((t) => t.nombre === a);
    const B = tablas.find((t) => t.nombre === b);
    if (A && B) setSel({ a, b, ...sugerirCruce(A, B) });
  };

  const ejecutarCruceRapido = () => {
    if (!cruce) return;
    setError(null);
    try {
      const { tabla, texto } = cruceRapido(cruce.A, cruce.B, cruce.s);
      contador.current += 1;
      const r = { ...tabla, nombre: `Resultado_${contador.current}` };
      setTablas((t) => [...t, r]);
      setChat((c) => [...c, { rol: 'user', texto: `Cruce rápido: ${cruce.A.nombre} vs ${cruce.B.nombre}` }, { rol: 'ia', texto, resultado: r }]);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo hacer el cruce');
    }
  };

  const enviar = async (pregunta: string) => {
    const q = pregunta.trim();
    if (!q || cargando) return;
    setError(null);
    setTexto('');
    setCargando(true);

    const historial = [...chat, { rol: 'user', texto: q } as Entrada];
    setChat(historial);

    // Contexto para la IA: lo dicho y, si hubo resultado, el nombre de la tabla donde quedó.
    const mensajes: { role: 'user' | 'assistant'; content: string }[] = historial.map((e) => ({
      role: e.rol === 'user' ? 'user' : 'assistant',
      content: e.rol === 'ia' && e.resultado ? `${e.texto} (resultado guardado como tabla "${e.resultado.nombre}")` : e.texto,
    }));

    try {
      let plan = await pedirPlan(mensajes, tablas, !sinMuestras);
      let resultado: Tabla | undefined;
      let fallo = '';

      // Si el plan no se puede ejecutar, se le devuelve el error a la IA para que lo corrija (hasta 2 veces).
      for (let intento = 0; intento < 3; intento++) {
        if (!plan.pasos?.length) break;
        try {
          resultado = ejecutarPlan(plan, tablas);
          fallo = '';
          break;
        } catch (e) {
          fallo = e instanceof Error ? e.message : String(e);
          if (intento === 2) break;
          plan = await pedirPlan([...mensajes, { role: 'assistant', content: JSON.stringify(plan) }, { role: 'user', content: `Error al ejecutar el plan: ${fallo}. Corrige el plan y devuélvelo completo.` }], tablas, !sinMuestras);
        }
      }

      if (resultado) {
        contador.current += 1;
        resultado = { ...resultado, nombre: `Resultado_${contador.current}` };
        const r = resultado;
        setTablas((t) => [...t, r]);
      }
      setChat((c) => [...c, { rol: 'ia', texto: plan.respuesta || 'Listo.', plan, resultado, error: fallo || undefined }]);
    } catch (e) {
      setChat((c) => [...c, { rol: 'ia', texto: 'No pude completar la solicitud.', error: e instanceof Error ? e.message : 'Error desconocido' }]);
    } finally {
      setCargando(false);
    }
  };

  const limpiar = () => {
    setTablas([]);
    setChat([]);
    setError(null);
    contador.current = 0;
  };

  return (
    <div className="flex flex-col gap-5">
      <Banner eyebrow="Asistente">
        <div className="flex items-center gap-2">
          <Sparkles className="w-5 h-5 text-brand-orange" />
          <h2 className="text-xl font-semibold">Amarres IA</h2>
        </div>
        <p className="text-sm text-white/70 mt-1 max-w-2xl">
          Carga tus Excel y pídele cruces, filtros y cálculos en lenguaje natural. La IA solo ve encabezados y unas filas de muestra; las operaciones se calculan en tu navegador.
        </p>
      </Banner>

      <ErrorBox message={error} />

      <div className="grid lg:grid-cols-[320px_1fr] gap-5 items-start">
        <Panel title="Archivos de trabajo" subtitle="Cada hoja se vuelve una tabla que puedes cruzar con las demás.">
          <label
            onDragOver={(ev) => { ev.preventDefault(); setArrastrando(true); }}
            onDragLeave={() => setArrastrando(false)}
            onDrop={soltar}
            className={cx(
              'flex flex-col items-center justify-center gap-2 px-4 py-6 rounded-2xl border-2 border-dashed text-slate-500 text-xs cursor-pointer transition-colors',
              arrastrando ? 'border-blue-500 bg-blue-50' : 'border-slate-200 hover:border-blue-400 hover:bg-blue-50/40',
            )}
          >
            <Upload className="w-5 h-5" />
            <span className="font-medium">Arrastra varios Excel o haz clic para elegirlos</span>
            <input type="file" multiple accept=".xlsx,.xls,.csv" className="hidden" onChange={(e) => { void cargarArchivos(e.target.files); e.target.value = ''; }} />
          </label>

          {tablas.length > 0 && (
            <ul className="mt-4 space-y-1.5">
              {tablas.map((t) => (
                <li key={t.nombre} className="group">
                  <details className="rounded-xl border border-slate-100 bg-slate-50/60 px-3 py-2">
                    <summary className="flex items-center gap-2 text-xs cursor-pointer list-none">
                      {t.nombre.startsWith('Resultado_') ? <Table2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" /> : <FileSpreadsheet className="w-3.5 h-3.5 text-blue-700 shrink-0" />}
                      <span className="truncate font-medium text-slate-800" title={t.nombre}>{t.nombre}</span>
                      <span className="ml-auto text-slate-400 tabular-nums shrink-0">{t.filas.length.toLocaleString('es-MX')}</span>
                      <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    </summary>
                    <p className="mt-2 text-[11px] leading-relaxed text-slate-500">{t.columnas.join(' · ')}</p>
                  </details>
                </li>
              ))}
            </ul>
          )}

          <label className="mt-4 flex items-start gap-2.5 p-3 rounded-xl bg-slate-50 border border-slate-100 cursor-pointer">
            <input type="checkbox" checked={sinMuestras} onChange={(ev) => setSinMuestras(ev.target.checked)} className="mt-0.5 accent-blue-900" />
            <span className="text-[11px] leading-relaxed text-slate-600">
              <b className="text-slate-800">No enviar filas de muestra</b>
              <br />
              {sinMuestras
                ? 'A la IA solo llegan nombres de columnas y tu mensaje. Ningún dato de tus archivos sale del navegador.'
                : 'Se envían 3 filas reales por tabla a Google (RFC, importes, etc.) para que la IA entienda mejor el formato.'}
            </span>
          </label>

          {(tablas.length > 0 || chat.length > 0) && (
            <button onClick={limpiar} className="mt-4 flex items-center gap-1.5 text-xs text-slate-500 hover:text-red-600 cursor-pointer">
              <Trash2 className="w-3.5 h-3.5" /> Empezar de cero
            </button>
          )}
        </Panel>

        <div className="flex flex-col gap-4 min-w-0">
          {cruce && (
            <Panel title="Cruce rápido" subtitle="Sin IA: se calcula en tu navegador. Detecta solo la llave y el importe; corrígelos si hace falta.">
              <div className="grid sm:grid-cols-2 gap-3">
                <Field label="Archivo A">
                  <select className={inputCls} value={cruce.A.nombre} onChange={(ev) => elegirTabla('a', ev.target.value)}>
                    {tablas.map((t) => <option key={t.nombre} value={t.nombre}>{t.nombre}</option>)}
                  </select>
                </Field>
                <Field label="Archivo B">
                  <select className={inputCls} value={cruce.B.nombre} onChange={(ev) => elegirTabla('b', ev.target.value)}>
                    {tablas.map((t) => <option key={t.nombre} value={t.nombre}>{t.nombre}</option>)}
                  </select>
                </Field>
                <Field label="Llave en A (UUID, folio…)">
                  <select className={inputCls} value={cruce.s.llaveA} onChange={(ev) => setSel({ ...cruce.s, llaveA: ev.target.value })}>
                    {cruce.A.columnas.map((c) => <option key={c} value={c}>{c}</option>)}
                  </select>
                </Field>
                <Field label="Llave en B">
                  <select className={inputCls} value={cruce.s.llaveB} onChange={(ev) => setSel({ ...cruce.s, llaveB: ev.target.value })}>
                    {cruce.B.columnas.map((c) => <option key={c} value={c}>{c}</option>)}
                  </select>
                </Field>
                <Field label="Importe en A (opcional)">
                  <select className={inputCls} value={cruce.s.montoA} onChange={(ev) => setSel({ ...cruce.s, montoA: ev.target.value })}>
                    <option value="">— sin comparar importes —</option>
                    {cruce.A.columnas.map((c) => <option key={c} value={c}>{c}</option>)}
                  </select>
                </Field>
                <Field label="Importe en B (opcional)">
                  <select className={inputCls} value={cruce.s.montoB} onChange={(ev) => setSel({ ...cruce.s, montoB: ev.target.value })}>
                    <option value="">— sin comparar importes —</option>
                    {cruce.B.columnas.map((c) => <option key={c} value={c}>{c}</option>)}
                  </select>
                </Field>
              </div>
              {repetidas && (repetidas.a.claves > 0 || repetidas.b.claves > 0) && (
                <div className="mt-4 px-4 py-3 rounded-2xl bg-amber-50 border border-amber-200 text-amber-900 text-xs leading-relaxed">
                  <p className="font-medium">⚠ Hay llaves repetidas: el cruce multiplicará esas coincidencias.</p>
                  {([['A', cruce!.A, cruce!.s.llaveA, repetidas.a], ['B', cruce!.B, cruce!.s.llaveB, repetidas.b]] as const).map(
                    ([lado, t, col, r]) =>
                      r.claves > 0 && (
                        <p key={lado} className="mt-1">
                          <b>{lado}</b> ({t.nombre}, {col}): {r.claves} llave(s) repetida(s), {r.filasExtra} fila(s) de más. Ej.:{' '}
                          <span className="font-mono">{r.detalle.slice(0, 3).map((e) => `${e.llave.slice(0, 36)} ×${e.veces}`).join(' · ')}</span>
                        </p>
                      ),
                  )}
                  <p className="mt-1 text-amber-800">Si son facturas duplicadas por error, pídele a la IA &quot;quita duplicados por {cruce!.s.llaveA}&quot; antes de cruzar. Si es normal (varias partidas por factura), ignora este aviso.</p>
                </div>
              )}

              <button onClick={ejecutarCruceRapido} className="mt-4 px-5 py-2 rounded-xl bg-blue-900 hover:bg-blue-950 text-white text-xs font-medium flex items-center gap-2 cursor-pointer">
                <Zap className="w-4 h-4" /> Cruzar ahora
              </button>
            </Panel>
          )}

          {chat.length === 0 && (
            <Panel title="¿Qué quieres hacer?" subtitle="Ejemplos para empezar:">
              <div className="flex flex-col gap-2">
                {SUGERENCIAS.map((s) => (
                  <button key={s} onClick={() => setTexto(s)} className="text-left text-xs px-3 py-2 rounded-xl border border-slate-200 hover:border-blue-300 hover:bg-blue-50/40 text-slate-600 cursor-pointer">
                    {s}
                  </button>
                ))}
              </div>
            </Panel>
          )}

          {chat.map((e, i) => (
            <div key={i} className={cx('flex gap-3', e.rol === 'user' && 'justify-end')}>
              {e.rol === 'ia' && (
                <div className="w-7 h-7 rounded-full bg-blue-900 text-white flex items-center justify-center shrink-0 mt-0.5">
                  <Bot className="w-4 h-4" />
                </div>
              )}
              <div className={cx('min-w-0 max-w-full', e.rol === 'user' ? 'bg-blue-900 text-white rounded-2xl px-4 py-2.5 text-sm' : 'flex-1 space-y-3')}>
                {e.rol === 'user' ? (
                  e.texto
                ) : (
                  <>
                    <p className="text-sm text-slate-800 whitespace-pre-wrap">{e.texto}</p>
                    <ErrorBox message={e.error ?? null} />
                    {e.plan && e.plan.pasos?.length > 0 && (
                      <details className="text-xs text-slate-500">
                        <summary className="cursor-pointer hover:text-slate-800">Ver los pasos que ejecuté ({e.plan.pasos.length})</summary>
                        <pre className="mt-2 p-3 rounded-xl bg-slate-50 border border-slate-100 overflow-auto text-[11px] leading-relaxed">{JSON.stringify(e.plan.pasos, null, 2)}</pre>
                      </details>
                    )}
                    {e.resultado && <ResultadoView resultado={e.resultado} />}
                  </>
                )}
              </div>
              {e.rol === 'user' && (
                <div className="w-7 h-7 rounded-full bg-slate-200 text-slate-600 flex items-center justify-center shrink-0 mt-0.5">
                  <User className="w-4 h-4" />
                </div>
              )}
            </div>
          ))}

          {cargando && (
            <div className="flex items-center gap-2 text-xs text-slate-500 px-1">
              <Loader2 className="w-4 h-4 animate-spin" /> Analizando y calculando…
            </div>
          )}
          <div ref={finRef} />

          <form
            onSubmit={(ev) => {
              ev.preventDefault();
              void enviar(texto);
            }}
            className="sticky bottom-3 flex items-end gap-2 bg-white border border-slate-200 rounded-2xl p-2 shadow-sm"
          >
            <textarea
              value={texto}
              onChange={(ev) => setTexto(ev.target.value)}
              onKeyDown={(ev) => {
                if (ev.key === 'Enter' && !ev.shiftKey) {
                  ev.preventDefault();
                  void enviar(texto);
                }
              }}
              rows={1}
              placeholder={tablas.length ? 'Pídeme un cruce, un cálculo o un Excel nuevo…' : 'Carga un Excel o pídeme crear uno desde cero'}
              className="flex-1 resize-none px-3 py-2 text-sm bg-transparent focus:outline-none max-h-32"
            />
            <button type="submit" disabled={cargando || !texto.trim()} className="p-2.5 rounded-xl bg-blue-900 hover:bg-blue-950 disabled:opacity-40 text-white cursor-pointer" aria-label="Enviar">
              <Send className="w-4 h-4" />
            </button>
          </form>
        </div>
      </div>
    </div>
  );
};
