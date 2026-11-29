'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check, Copy, Loader2, RefreshCw, Search, Send, X } from 'lucide-react';
import { consultarConReintento, consultarClientes, ClienteResumen, Empresa, Fila } from '@/lib/frog-client';
import { currencyFmt, dateFmt, numberFmt } from '@/lib/format';
import { saldoNeto, tipoDe, TipoDoc } from '@/lib/cartera-docs';
import { HistorialCliente } from './HistorialCliente';
import { ErrorBox, Panel, TableWrap, Td, Th, cx } from './ui';

const DAY = 24 * 60 * 60 * 1000;
// Búsqueda sin acentos ni mayúsculas.
const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const fechaLocal = (iso: string) => new Date(`${iso.slice(0, 10)}T00:00:00`).getTime();
const inicioHoy = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d.getTime(); };
const horaFmt = (t: number) => new Date(t).toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' });

const BUCKETS = [
  { id: 'porVencer', label: 'Por vencer', min: -Infinity, max: 0, barra: 'bg-emerald-500' },
  { id: 'b30', label: '1–30 días', min: 1, max: 30, barra: 'bg-amber-400' },
  { id: 'b60', label: '31–60 días', min: 31, max: 60, barra: 'bg-orange-500' },
  { id: 'b90', label: '61–90 días', min: 61, max: 90, barra: 'bg-red-500' },
  { id: 'm90', label: 'Más de 90', min: 91, max: Infinity, barra: 'bg-red-800' },
] as const;

interface Doc { tipo: TipoDoc; origen: string | null; ref: string; cliente: string; udn: string; fecha: string; vence: string; dias: number; original: number; saldo: number }

const referenciaCorta = (r: string) => (r.includes('/') ? r.split('/').pop()! : r);

// Resalta cada palabra buscada dentro del texto.
const Resaltado: React.FC<{ texto: string; tokens: string[] }> = ({ texto, tokens }) => {
  const validos = tokens.filter(Boolean).map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  if (!validos.length) return <>{texto}</>;
  return (
    <>
      {texto.split(new RegExp(`(${validos.join('|')})`, 'i')).map((p, i) =>
        i % 2 === 1 ? <mark key={i} className="bg-transparent font-semibold text-blue-900">{p}</mark> : <React.Fragment key={i}>{p}</React.Fragment>,
      )}
    </>
  );
};

export const BuscadorSaldos: React.FC<{ empresa: Empresa; inicial?: ClienteResumen | null }> = ({ empresa, inicial }) => {
  const [catalogo, setCatalogo] = useState<ClienteResumen[] | null>(null);
  const [actualizado, setActualizado] = useState(0);
  const [cargandoCat, setCargandoCat] = useState(false);
  const [errorCat, setErrorCat] = useState<string | null>(null);

  const [q, setQ] = useState('');
  const [abierto, setAbierto] = useState(false);
  const [activo, setActivo] = useState(0);
  const [seleccionados, setSeleccionados] = useState<ClienteResumen[]>([]);
  const [filasPorCod, setFilasPorCod] = useState<Record<string, Fila[]>>({});
  const [pendientes, setPendientes] = useState(0);
  const [errorDet, setErrorDet] = useState<string | null>(null);
  const [copiado, setCopiado] = useState(false);
  const caja = useRef<HTMLDivElement>(null);

  const cargarCatalogo = useCallback(async (refresh = false) => {
    setCargandoCat(true);
    setErrorCat(null);
    try {
      const r = await consultarClientes(empresa, refresh);
      setCatalogo(r.data);
      setActualizado(r.actualizado);
    } catch (e) {
      setErrorCat(e instanceof Error ? e.message : 'Error desconocido');
    } finally {
      setCargandoCat(false);
    }
  }, [empresa]);

  useEffect(() => { cargarCatalogo(); }, [cargarCatalogo]);

  useEffect(() => {
    const cerrar = (e: MouseEvent) => { if (caja.current && !caja.current.contains(e.target as Node)) setAbierto(false); };
    document.addEventListener('mousedown', cerrar);
    return () => document.removeEventListener('mousedown', cerrar);
  }, []);

  const tokens = useMemo(() => norm(q).split(/\s+/).filter(Boolean), [q]);

  const sugerencias = useMemo(() => {
    if (!catalogo) return [];
    const yaElegidos = new Set(seleccionados.map((s) => s.codigo));
    const libres = catalogo.filter((c) => !yaElegidos.has(c.codigo));
    if (!tokens.length) return libres.filter((c) => c.vencido > 0).sort((a, b) => b.vencido - a.vencido).slice(0, 8);
    const empieza = (c: ClienteResumen) => (norm(c.nombre).startsWith(tokens[0]) || c.codigo.startsWith(tokens[0]) ? 0 : 1);
    return libres
      .filter((c) => { const t = `${norm(c.nombre)} ${c.codigo}`; return tokens.every((k) => t.includes(k)); })
      .sort((a, b) => empieza(a) - empieza(b) || b.saldo - a.saldo)
      .slice(0, 8);
  }, [catalogo, tokens, seleccionados]);

  // Agrega un cliente a la consulta; los ya elegidos conservan sus datos.
  const elegir = async (c: ClienteResumen) => {
    if (seleccionados.some((s) => s.codigo === c.codigo)) return;
    setSeleccionados((prev) => [...prev, c]);
    setQ(''); setAbierto(false); setErrorDet(null);
    if (filasPorCod[c.codigo]) return;
    setPendientes((n) => n + 1);
    try {
      const r = await consultarConReintento('B_Cliente_Saldo', { cteCodigoIni: c.codigo, cteCodigoFin: c.codigo }, empresa);
      setFilasPorCod((prev) => ({ ...prev, [c.codigo]: r }));
    } catch (e) {
      setErrorDet(`${c.nombre}: ${e instanceof Error ? e.message : 'Error desconocido'}`);
      setSeleccionados((prev) => prev.filter((s) => s.codigo !== c.codigo));
    } finally {
      setPendientes((n) => n - 1);
    }
  };

  const quitar = (codigo: string) => setSeleccionados((prev) => prev.filter((s) => s.codigo !== codigo));

  // Si se llega desde la vista de todos los saldos, abre directo el cliente elegido.
  useEffect(() => {
    if (inicial) elegir(inicial);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const limpiar = () => { setQ(''); setSeleccionados([]); setErrorDet(null); setAbierto(true); };

  const cliente = seleccionados.length === 1 ? seleccionados[0] : null;
  const varios = seleccionados.length > 1;
  const filas = useMemo<Fila[] | null>(() => {
    if (!seleccionados.length || seleccionados.some((s) => !filasPorCod[s.codigo])) return null;
    return seleccionados.flatMap((s) => filasPorCod[s.codigo]);
  }, [seleccionados, filasPorCod]);

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setAbierto(true); setActivo((i) => Math.min(i + 1, sugerencias.length - 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActivo((i) => Math.max(i - 1, 0)); }
    else if (e.key === 'Enter' && sugerencias[activo]) { e.preventDefault(); elegir(sugerencias[activo]); }
    else if (e.key === 'Escape') setAbierto(false);
  };

  const analisis = useMemo(() => {
    if (!filas) return null;
    const hoy = inicioHoy();
    const docs: Doc[] = [];
    const notas: Doc[] = [];
    for (const f of filas) {
      const saldo = saldoNeto(f);
      if (Math.abs(saldo) <= 0.005) continue;
      const doc: Doc = {
        tipo: tipoDe(f),
        origen: f.FACDOC_REFERENCIANCR ? referenciaCorta(f.FACDOC_REFERENCIANCR) : null,
        ref: referenciaCorta(f.FACDOC_REFERENCIA || f.CXCSLD_REFERENCIA || ''),
        cliente: f.CTECLI_CODIGO_K,
        udn: f.SYSUDN_CODIGO_K,
        fecha: f.CXCSLD_FECHA,
        vence: f.CXCSLD_FECHAVEN,
        dias: Math.floor((hoy - fechaLocal(f.CXCSLD_FECHAVEN)) / DAY),
        original: Number(f.CXCSLD_VALORINI) || 0,
        saldo: Math.abs(saldo),
      };
      (saldo > 0 ? docs : notas).push(doc);
    }
    const aFavor = notas.reduce((s, d) => s + d.saldo, 0);
    docs.sort((a, b) => b.dias - a.dias);
    notas.sort((a, b) => b.saldo - a.saldo);
    const facturas = docs.reduce((s, d) => s + d.saldo, 0);
    const total = Math.max(facturas - aFavor, 0);
    const buckets = BUCKETS.map((b) => ({ ...b, monto: docs.filter((d) => d.dias >= b.min && d.dias <= b.max).reduce((s, d) => s + d.saldo, 0) }));
    const vencido = docs.filter((d) => d.dias > 0).reduce((s, d) => s + d.saldo, 0);
    return { docs, notas, facturas, total, vencido, aFavor, buckets, atrasoMax: docs.length ? Math.max(...docs.map((d) => d.dias)) : 0 };
  }, [filas]);

  const mensaje = useMemo(() => {
    if (!cliente || !analisis || !analisis.docs.length) return '';
    const vencidos = analisis.docs.filter((d) => d.dias > 0);
    const lineas = (vencidos.length ? vencidos : analisis.docs).slice(0, 15).map((d) => `• Factura ${d.ref} — vence ${dateFmt(d.vence)} — ${currencyFmt.format(d.saldo)}`);
    return [
      `Estimado cliente ${cliente.nombre}:`,
      '',
      vencidos.length
        ? `Le recordamos que a la fecha mantiene ${vencidos.length} documento${vencidos.length > 1 ? 's' : ''} vencido${vencidos.length > 1 ? 's' : ''} por ${currencyFmt.format(analisis.vencido)} (saldo total: ${currencyFmt.format(analisis.total)}).`
        : `Le informamos que su saldo pendiente es de ${currencyFmt.format(analisis.total)}, sin documentos vencidos.`,
      '',
      ...lineas,
      '',
      ...(analisis.aFavor > 0 ? [`Notas de crédito pendientes de aplicar a su favor: ${currencyFmt.format(analisis.aFavor)}.`, ''] : []),
      'Le agradeceremos indicarnos la fecha en que realizará su pago. Si ya lo realizó, por favor envíenos su comprobante.',
      '',
      'Grupo MV',
    ].join('\n');
  }, [cliente, analisis]);

  const copiar = async () => {
    try { await navigator.clipboard.writeText(mensaje); setCopiado(true); setTimeout(() => setCopiado(false), 2000); } catch { /* sin permiso de portapapeles */ }
  };

  return (
    <div className="flex flex-col gap-5">
      <div ref={caja} className={cx('relative mx-auto w-full max-w-2xl', !seleccionados.length && 'mt-6')}>
        {!seleccionados.length && (
          <div className="text-center mb-4">
            <h2 className="text-xl font-normal tracking-tight text-slate-900">Consulta de cuentas por cobrar</h2>
            <p className="text-xs text-slate-500 mt-1">Busca por razón social o código de cliente; puedes agregar varios · {empresa}</p>
          </div>
        )}
        <div className={cx('flex items-center gap-3 bg-white border rounded-full px-5 py-3 shadow-xs transition-shadow', abierto ? 'border-blue-500 shadow-md' : 'border-slate-200 hover:shadow-md')}>
          {cargandoCat ? <Loader2 className="w-4 h-4 text-slate-400 animate-spin shrink-0" /> : <Search className="w-4 h-4 text-slate-400 shrink-0" />}
          <input
            value={q}
            onChange={(e) => { setQ(e.target.value); setActivo(0); setAbierto(true); }}
            onFocus={() => setAbierto(true)}
            onKeyDown={onKey}
            disabled={!catalogo}
            placeholder={cargandoCat ? 'Cargando clientes (la primera vez tarda unos segundos)…' : seleccionados.length ? 'Agregar otro cliente…' : 'Buscar por razón social o código de cliente'}
            className="flex-1 bg-transparent text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none"
            role="combobox" aria-expanded={abierto} aria-controls="lista-clientes" aria-autocomplete="list"
          />
          {(q || seleccionados.length > 0) && <button onClick={limpiar} aria-label="Limpiar todo" title="Quitar todos" className="text-slate-400 hover:text-slate-700 cursor-pointer"><X className="w-4 h-4" /></button>}
        </div>

        {seleccionados.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-2">
            {seleccionados.map((s) => (
              <span key={s.codigo} className="inline-flex items-center gap-1.5 rounded-full bg-blue-50 text-blue-900 pl-3 pr-1.5 py-1 text-xs font-medium">
                <span className="max-w-56 truncate">{s.nombre}</span>
                <span className="text-blue-900/50">{s.codigo}</span>
                <button onClick={() => quitar(s.codigo)} aria-label={`Quitar ${s.nombre}`} className="rounded-full p-0.5 hover:bg-blue-100 cursor-pointer"><X className="w-3 h-3" /></button>
              </span>
            ))}
          </div>
        )}

        {abierto && catalogo && (
          <ul id="lista-clientes" role="listbox" className="absolute z-30 mt-2 w-full overflow-hidden rounded-3xl border border-slate-200 bg-white py-2 shadow-lg">
            {!tokens.length && sugerencias.length > 0 && <li className="px-5 pb-1 pt-1 text-[10px] font-medium uppercase tracking-widest text-slate-400">Mayor cartera vencida</li>}
            {sugerencias.length === 0 && <li className="px-5 py-3 text-sm text-slate-500">Ningún cliente coincide con “{q}”.</li>}
            {sugerencias.map((c, i) => (
              <li key={c.codigo} role="option" aria-selected={i === activo}>
                <button
                  onMouseEnter={() => setActivo(i)}
                  onClick={() => elegir(c)}
                  className={cx('w-full flex items-center gap-3 px-5 py-2 text-left cursor-pointer', i === activo && 'bg-slate-50')}
                >
                  <Search className="w-3.5 h-3.5 text-slate-300 shrink-0" />
                  <span className="flex-1 min-w-0">
                    <span className="block truncate text-sm text-slate-900"><Resaltado texto={c.nombre} tokens={tokens} /></span>
                    <span className="block text-[11px] text-slate-400"><Resaltado texto={c.codigo} tokens={tokens} /> · {c.udns.join(', ') || 'sin saldo abierto'}</span>
                  </span>
                  <span className="text-right shrink-0">
                    <span className="block font-mono text-xs tabular-nums text-slate-700">{c.saldo > 0 ? currencyFmt.format(c.saldo) : 'Al corriente'}</span>
                    {c.vencido > 0 && <span className="block text-[11px] text-red-600">{numberFmt.format(c.diasMax)} días de mora</span>}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}

        {catalogo && (
          <p className="mt-2 text-center text-[11px] text-slate-400">
            {numberFmt.format(catalogo.length)} clientes · saldos al {horaFmt(actualizado)}{' '}
            <button onClick={() => cargarCatalogo(true)} disabled={cargandoCat} className="inline-flex items-center gap-1 text-blue-900 hover:underline cursor-pointer disabled:opacity-50">
              <RefreshCw className="w-3 h-3" />Actualizar
            </button>
          </p>
        )}
      </div>

      <ErrorBox message={errorCat} />
      <ErrorBox message={errorDet} />
      {pendientes > 0 && <p className="text-center text-sm text-slate-500"><Loader2 className="inline w-4 h-4 animate-spin mr-2" />Consultando saldo de {pendientes} cliente{pendientes > 1 ? 's' : ''}…</p>}

      {seleccionados.length > 0 && analisis && (
        <>
          <div className="rounded-3xl bg-blue-900 p-5 text-white">
            <p className="text-[11px] font-medium uppercase tracking-widest text-brand-orange mb-2">{varios ? `${seleccionados.length} clientes` : `Cliente ${seleccionados[0].codigo}`} · {empresa}</p>
            <h2 className="text-lg font-normal tracking-tight">{varios ? 'Consolidado de clientes seleccionados' : seleccionados[0].nombre}</h2>
            <div className="mt-3 flex flex-wrap items-baseline gap-x-8 gap-y-2">
              <div><p className="text-xs text-white/50 mb-0.5">{analisis.aFavor > 0 ? 'Saldo por cobrar neto' : 'Saldo por cobrar'}</p><p className="font-mono tabular-nums text-2xl font-semibold">{currencyFmt.format(analisis.total)}</p></div>
              <div><p className="text-xs text-white/50 mb-0.5">Cartera vencida</p><p className={cx('font-mono tabular-nums text-base', analisis.vencido > 0 ? 'text-brand-orange' : 'text-emerald-300')}>{currencyFmt.format(analisis.vencido)}</p></div>
              <div><p className="text-xs text-white/50 mb-0.5">Facturas pendientes</p><p className="font-mono tabular-nums text-base text-white/85">{analisis.docs.length}</p></div>
              <div><p className="text-xs text-white/50 mb-0.5">Mora máxima</p><p className="font-mono tabular-nums text-base text-white/85">{analisis.atrasoMax > 0 ? `${analisis.atrasoMax} días` : '—'}</p></div>
              {analisis.aFavor > 0 && <div><p className="text-xs text-white/50 mb-0.5">Notas de crédito por aplicar</p><p className="font-mono tabular-nums text-base text-emerald-300">{currencyFmt.format(analisis.aFavor)}</p></div>}
            </div>
          </div>

          {analisis.docs.length === 0 ? (
            <div className="rounded-3xl border border-emerald-200 bg-emerald-50 p-6 text-center text-sm text-emerald-800">Cliente al corriente: sin facturas pendientes de pago.</div>
          ) : (
            <>
              <Panel title="Antigüedad de cartera (aging)" subtitle="Distribución del saldo por días de mora.">
                <div className="flex h-3 overflow-hidden rounded-full bg-slate-100">
                  {analisis.buckets.filter((b) => b.monto > 0).map((b) => <div key={b.id} className={b.barra} style={{ width: `${(b.monto / analisis.facturas) * 100}%` }} title={`${b.label}: ${currencyFmt.format(b.monto)}`} />)}
                </div>
                <div className="mt-3 grid grid-cols-2 sm:grid-cols-5 gap-3">
                  {analisis.buckets.map((b) => (
                    <div key={b.id}>
                      <p className="flex items-center gap-1.5 text-[11px] text-slate-500"><span className={cx('h-2 w-2 rounded-full', b.barra)} />{b.label}</p>
                      <p className={cx('font-mono tabular-nums text-sm mt-0.5', b.monto === 0 && 'text-slate-300')}>{currencyFmt.format(b.monto)}</p>
                    </div>
                  ))}
                </div>
              </Panel>

              {varios && (
                <div>
                  <h3 className="text-sm font-medium text-slate-900 mb-2">Resumen por cliente</h3>
                  <TableWrap maxH="max-h-72">
                    <thead><tr><Th>Cliente</Th><Th right>Facturas</Th><Th right>Mora máx.</Th><Th right>Vencido</Th><Th right>Saldo</Th></tr></thead>
                    <tbody>
                      {seleccionados.map((s) => {
                        const ds = analisis.docs.filter((d) => d.cliente === s.codigo);
                        const nc = analisis.notas.filter((d) => d.cliente === s.codigo).reduce((t, d) => t + d.saldo, 0);
                        const saldo = Math.max(ds.reduce((t, d) => t + d.saldo, 0) - nc, 0);
                        const venc = ds.filter((d) => d.dias > 0).reduce((t, d) => t + d.saldo, 0);
                        const mora = ds.length ? Math.max(...ds.map((d) => d.dias)) : 0;
                        return (
                          <tr key={s.codigo} className="hover:bg-slate-50">
                            <Td><span className="font-medium">{s.nombre}</span> <span className="text-[11px] text-slate-400">{s.codigo}</span></Td>
                            <Td right mono>{ds.length}</Td>
                            <Td right mono className={mora > 0 ? 'text-orange-600' : 'text-slate-300'}>{mora > 0 ? `${mora} d` : '–'}</Td>
                            <Td right mono className={venc > 0 ? 'text-red-600' : 'text-slate-300'}>{venc > 0 ? currencyFmt.format(venc) : '–'}</Td>
                            <Td right mono className="font-semibold">{currencyFmt.format(saldo)}</Td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </TableWrap>
                </div>
              )}

              <div>
                <h3 className="text-sm font-medium text-slate-900 mb-2">Detalle de facturas pendientes</h3>
                <TableWrap maxH="max-h-96">
                  <thead><tr><Th>Folio</Th>{varios && <Th>Cliente</Th>}<Th>Unidad</Th><Th>Emisión</Th><Th>Vence</Th><Th right>Mora</Th><Th right>Importe</Th><Th right>Ya abonado</Th><Th right>Saldo</Th></tr></thead>
                  <tbody>
                    {analisis.docs.map((d, i) => (
                      <tr key={`${d.ref}-${i}`} className="hover:bg-slate-50">
                        <Td className="font-medium whitespace-nowrap">
                          {d.ref}
                          {d.tipo === 'REFACTURA' && <span className="ml-2 rounded-full bg-violet-50 px-2 py-0.5 text-[10px] font-medium text-violet-700" title={d.origen ? `Sustituye a ${d.origen}` : 'Refactura'}>Refactura{d.origen ? ` de ${d.origen}` : ''}</span>}
                        </Td>
                        {varios && <Td className="text-slate-600">{seleccionados.find((s) => s.codigo === d.cliente)?.nombre ?? d.cliente}</Td>}
                        <Td className="text-slate-500">{d.udn}</Td>
                        <Td className="whitespace-nowrap text-slate-500">{dateFmt(d.fecha)}</Td>
                        <Td className="whitespace-nowrap text-slate-500">{dateFmt(d.vence)}</Td>
                        <Td right mono className={d.dias > 60 ? 'text-red-700 font-semibold' : d.dias > 0 ? 'text-orange-600' : 'text-emerald-700'}>{d.dias > 0 ? `${d.dias} d` : 'Vigente'}</Td>
                        <Td right mono className="text-slate-500">{currencyFmt.format(d.original)}</Td>
                        <Td right mono className={d.original - d.saldo > 0.005 ? 'text-emerald-700' : 'text-slate-300'}>{d.original - d.saldo > 0.005 ? currencyFmt.format(d.original - d.saldo) : '–'}</Td>
                        <Td right mono className="font-semibold">{currencyFmt.format(d.saldo)}</Td>
                      </tr>
                    ))}
                  </tbody>
                </TableWrap>
              </div>

              {analisis.notas.length > 0 && (
                <div>
                  <h3 className="text-sm font-medium text-slate-900 mb-0.5">Notas de crédito por aplicar</h3>
                  <p className="text-xs text-slate-500 mb-2">Le restan al cliente: {currencyFmt.format(analisis.aFavor)} en {analisis.notas.length} nota{analisis.notas.length > 1 ? 's' : ''}.</p>
                  <TableWrap maxH="max-h-64">
                    <thead><tr><Th>Nota de crédito</Th><Th>Unidad</Th><Th>Fecha</Th><Th right>Importe</Th><Th right>Pendiente de aplicar</Th></tr></thead>
                    <tbody>
                      {analisis.notas.map((d, i) => (
                        <tr key={`${d.ref}-${i}`} className="hover:bg-slate-50">
                          <Td className="font-medium whitespace-nowrap">{d.ref}</Td>
                          <Td className="text-slate-500">{d.udn}</Td>
                          <Td className="whitespace-nowrap text-slate-500">{dateFmt(d.fecha)}</Td>
                          <Td right mono className="text-slate-500">{currencyFmt.format(d.original)}</Td>
                          <Td right mono className="font-semibold text-emerald-700">{currencyFmt.format(d.saldo)}</Td>
                        </tr>
                      ))}
                    </tbody>
                  </TableWrap>
                </div>
              )}

              {cliente && <Panel title="Gestión de cobranza" subtitle="Recordatorio de pago listo para enviar, con las facturas vencidas del cliente.">
                <textarea readOnly value={mensaje} rows={Math.min(14, mensaje.split('\n').length + 1)} className="w-full resize-none rounded-2xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700 focus:outline-none" />
                <div className="mt-3 flex flex-wrap gap-2">
                  <button onClick={copiar} className="inline-flex items-center gap-2 rounded-xl bg-blue-900 hover:bg-blue-950 px-4 py-2 text-xs font-medium text-white cursor-pointer">
                    {copiado ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}{copiado ? 'Copiado' : 'Copiar recordatorio'}
                  </button>
                  <a href={`https://wa.me/?text=${encodeURIComponent(mensaje)}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-100 px-4 py-2 text-xs font-medium text-slate-700">
                    <Send className="w-4 h-4" />Abrir en WhatsApp
                  </a>
                </div>
              </Panel>}
            </>
          )}

          {cliente && filas && filas.length > 0 && <HistorialCliente key={cliente.codigo} filas={filas} />}
        </>
      )}
    </div>
  );
};
