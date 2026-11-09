'use client';

import React, { useState, useMemo, useRef, useEffect } from 'react';
import { Search, ChevronDown, ChevronUp, Filter, Eye, MinusCircle, ListFilter, X } from 'lucide-react';
import { InvoiceAuditModal } from './InvoiceAuditModal';
import { ItemConciliado } from '@/types/reconciliation';

interface Column<T> {
  key: string;
  header: string;
  render?: (item: T) => React.ReactNode;
  sortable?: boolean;
  align?: 'left' | 'center' | 'right';
  // Filtro tipo Excel: texto con el que el valor de la fila aparece en la lista (por defecto, row[key]).
  filterValue?: (item: T) => string;
  filterType?: 'text' | 'number';
  filterable?: boolean;
}

// Filtro de una columna: `values` = valores marcados (null = todos); min/max solo en columnas numéricas.
interface ColFilter {
  values: Set<string> | null;
  min: string;
  max: string;
}

interface ReconciliationTableProps<T> {
  data: T[];
  columns: Column<T>[];
  accentColor?: 'emerald' | 'rose' | 'amber' | 'slate' | 'red' | 'yellow' | 'green';
  showSatFilters?: boolean;
  emptyMessage?: string;
  onRowClick?: (item: T) => void;
}

export function ReconciliationTable<T extends Record<string, any>>({
  data,
  columns,
  accentColor = 'slate',
  showSatFilters = true,
  emptyMessage = 'No se encontraron registros.',
  onRowClick,
}: ReconciliationTableProps<T>) {
  const [searchTerm, setSearchTerm] = useState('');
  const [estatusFilter, setEstatusFilter] = useState('ALL');
  const [metodoFilter, setMetodoFilter] = useState('ALL');
  const [soloNCR, setSoloNCR] = useState(false);
  const [sortColumn, setSortColumn] = useState<string | null>(null);
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('desc');
  const [selectedAuditInvoice, setSelectedAuditInvoice] = useState<ItemConciliado | null>(null);
  const [colFilters, setColFilters] = useState<Record<string, ColFilter>>({});
  const [popover, setPopover] = useState<{ key: string; top: number; left: number } | null>(null);
  const [popSearch, setPopSearch] = useState('');
  const popRef = useRef<HTMLDivElement>(null);

  // Cierra el menú de filtro al hacer clic fuera o al desplazar la página (no al desplazar su propia lista).
  useEffect(() => {
    if (!popover) return;
    const onDown = (e: MouseEvent) => {
      if (popRef.current && !popRef.current.contains(e.target as Node)) setPopover(null);
    };
    const onScroll = (e: Event) => {
      if (popRef.current && e.target instanceof Node && popRef.current.contains(e.target)) return;
      setPopover(null);
    };
    document.addEventListener('mousedown', onDown);
    window.addEventListener('scroll', onScroll, true);
    return () => {
      document.removeEventListener('mousedown', onDown);
      window.removeEventListener('scroll', onScroll, true);
    };
  }, [popover]);

  const isNumericCol = (col: Column<T>) =>
    col.filterType === 'number' ||
    (col.filterType !== 'text' && !col.filterValue && data.some((r) => typeof r[col.key] === 'number'));

  const cellText = (col: Column<T>, row: T): string => {
    if (col.filterValue) return col.filterValue(row);
    const v = row[col.key];
    if (v === null || v === undefined || v === '' || typeof v === 'object') return '(vacío)';
    if (typeof v === 'number') return v.toFixed(2);
    if (typeof v === 'boolean') return v ? 'Sí' : 'No';
    return String(v);
  };

  // ¿La fila pasa los filtros de columna? `skipKey` omite una columna (para listar sus valores como Excel).
  const passesColumnFilters = (row: T, skipKey?: string) => {
    for (const [key, f] of Object.entries(colFilters)) {
      if (key === skipKey) continue;
      const col = columns.find((c) => c.key === key);
      if (!col) continue;
      if (f.values && !f.values.has(cellText(col, row))) return false;
      if (isNumericCol(col)) {
        const n = Number(row[col.key]);
        if (f.min !== '' && !(n >= Number(f.min))) return false;
        if (f.max !== '' && !(n <= Number(f.max))) return false;
      }
    }
    return true;
  };

  const updateFilter = (key: string, patch: Partial<ColFilter>) => {
    setColFilters((prev) => {
      const base: ColFilter = prev[key] ?? { values: null, min: '', max: '' };
      const next = { ...prev, [key]: { ...base, ...patch } };
      const f = next[key];
      if (f.values === null && f.min === '' && f.max === '') delete next[key];
      return next;
    });
  };

  const esNCR = (item: Record<string, any>) =>
    Boolean(item.esNotaCredito || item.esDevolucionBonificacion || item.esNotaCreditoFROG || item.esNotaCreditoCompaq);

  // Solo se ofrece el filtro de NCR si al menos un registro trae alguno de esos indicadores
  // (evita mostrar un botón inútil en pestañas como Envases o Servicios que nunca los tienen).
  const hayNCR = useMemo(() => data.some(esNCR), [data]);

  const filteredData = useMemo(() => {
    return data.filter((item) => {
      const matchSearch =
        !searchTerm ||
        Object.values(item).some(
          (val) => val && String(val).toLowerCase().includes(searchTerm.toLowerCase())
        );

      const matchEstatus =
        estatusFilter === 'ALL' ||
        !item.estatusSAT ||
        item.estatusSAT.toLowerCase() === estatusFilter.toLowerCase();

      const matchMetodo =
        metodoFilter === 'ALL' ||
        !item.metodoPagoSAT ||
        item.metodoPagoSAT.toUpperCase() === metodoFilter.toUpperCase();

      const matchNCR = !soloNCR || esNCR(item);

      return matchSearch && matchEstatus && matchMetodo && matchNCR && passesColumnFilters(item);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, searchTerm, estatusFilter, metodoFilter, soloNCR, colFilters]);

  const sortedData = useMemo(() => {
    if (!sortColumn) return filteredData;

    return [...filteredData].sort((a, b) => {
      let valA = a[sortColumn];
      let valB = b[sortColumn];

      if (typeof valA === 'string') valA = valA.toLowerCase();
      if (typeof valB === 'string') valB = valB.toLowerCase();

      if (valA < valB) return sortDirection === 'asc' ? -1 : 1;
      if (valA > valB) return sortDirection === 'asc' ? 1 : -1;
      return 0;
    });
  }, [filteredData, sortColumn, sortDirection]);

  const handleSort = (key: string) => {
    if (sortColumn === key) {
      setSortDirection(sortDirection === 'asc' ? 'desc' : 'asc');
    } else {
      setSortColumn(key);
      setSortDirection('desc');
    }
  };

  const handleRowSelect = (item: T) => {
    if (onRowClick) {
      onRowClick(item);
    } else {
      setSelectedAuditInvoice(item as any);
    }
  };

  const formatCurrency = (val: number) => {
    return new Intl.NumberFormat('es-MX', {
      style: 'currency',
      currency: 'MXN',
    }).format(val);
  };

  return (
    <div className="w-full space-y-4">

      {/* Modal de Auditoría Crítica de Factura */}
      <InvoiceAuditModal
        isOpen={Boolean(selectedAuditInvoice)}
        onClose={() => setSelectedAuditInvoice(null)}
        factura={selectedAuditInvoice}
      />

      {/* Search & Filter Toolbar */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 bg-slate-50 p-3 rounded-2xl border border-slate-200">
        
        {/* Search Input */}
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
          <input
            type="text"
            placeholder="Buscar por RFC, Razón Social, Folio o UUID..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full bg-white border border-slate-300 rounded-xl pl-9 pr-4 py-1.5 text-xs font-medium text-slate-900 placeholder:text-slate-400 outline-none focus:border-emerald-500 shadow-2xs"
          />
        </div>

        {/* SAT Filters + NCR */}
        <div className="flex items-center gap-2">
          {showSatFilters && (
            <>
              <div className="flex items-center gap-1 bg-white border border-slate-300 rounded-xl px-2 py-1 shadow-2xs">
                <Filter className="w-3.5 h-3.5 text-slate-400" />
                <select
                  value={estatusFilter}
                  onChange={(e) => setEstatusFilter(e.target.value)}
                  className="bg-transparent text-xs font-medium text-slate-700 outline-none cursor-pointer"
                >
                  <option value="ALL">Todos Estatus</option>
                  <option value="Vigente">Vigentes</option>
                  <option value="Cancelado">Cancelados</option>
                </select>
              </div>

              <div className="flex items-center gap-1 bg-white border border-slate-300 rounded-xl px-2 py-1 shadow-2xs">
                <select
                  value={metodoFilter}
                  onChange={(e) => setMetodoFilter(e.target.value)}
                  className="bg-transparent text-xs font-medium text-slate-700 outline-none cursor-pointer"
                >
                  <option value="ALL">Todos Métodos</option>
                  <option value="PUE">PUE (Contado)</option>
                  <option value="PPD">PPD (Crédito)</option>
                </select>
              </div>
            </>
          )}

          {hayNCR && (
            <button
              onClick={() => setSoloNCR((v) => !v)}
              className={`flex items-center gap-1.5 px-2.5 py-1 rounded-xl text-xs font-medium border transition-all cursor-pointer shadow-2xs whitespace-nowrap ${
                soloNCR
                  ? 'bg-rose-600 text-white border-rose-600'
                  : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
              }`}
              title="Filtrar solo Notas de Crédito / Devoluciones (SAT, FROG o CONPAQ)"
            >
              <MinusCircle className="w-3.5 h-3.5" />
              Solo NCR
            </button>
          )}
        </div>
      </div>

      {/* Contador de registros (sin paginación: se muestran todos) */}
      <div className="text-[11px] text-slate-500 font-semibold px-1">
        Mostrando los {sortedData.length.toLocaleString('es-MX')} registro{sortedData.length !== 1 ? 's' : ''}
        {sortedData.length !== data.length ? ` (de ${data.length.toLocaleString('es-MX')} totales)` : ''}
        {Object.keys(colFilters).length > 0 && (
          <button
            onClick={() => setColFilters({})}
            className="ml-3 inline-flex items-center gap-1 text-blue-900 hover:underline cursor-pointer font-medium"
          >
            <X className="w-3 h-3" />
            Quitar filtros de columna ({Object.keys(colFilters).length})
          </button>
        )}
      </div>

      {/* Tabla Compacta tipo Matriz: encabezado fijo, scroll interno, sin paginación */}
      <div className="overflow-auto border border-slate-200 rounded-2xl bg-white shadow-xs max-h-[75vh]">
        <table className="w-full text-[11px] text-left text-slate-700 border-collapse">
          <thead className="bg-slate-100/95 text-slate-800 uppercase font-semibold text-[9.5px] tracking-wider sticky top-0 z-10 shadow-[0_1px_0_0_rgba(0,0,0,0.06)]">
            <tr>
              {columns.map((col) => (
                <th
                  key={col.key}
                  onClick={() => col.sortable && handleSort(col.key)}
                  className={`px-2 py-1.5 bg-slate-100/95 ${
                    col.sortable ? 'cursor-pointer hover:bg-slate-200/70 select-none' : ''
                  } ${col.align === 'right' ? 'text-right' : col.align === 'center' ? 'text-center' : 'text-left'}`}
                >
                  <div
                    className={`flex items-center gap-1 ${
                      col.align === 'right'
                        ? 'justify-end'
                        : col.align === 'center'
                        ? 'justify-center'
                        : 'justify-start'
                    }`}
                  >
                    <span>{col.header}</span>
                    {col.sortable && sortColumn === col.key && (
                      sortDirection === 'asc' ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />
                    )}
                    {col.filterable !== false && (
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          if (popover?.key === col.key) {
                            setPopover(null);
                            return;
                          }
                          const r = e.currentTarget.getBoundingClientRect();
                          setPopSearch('');
                          setPopover({ key: col.key, top: r.bottom + 4, left: Math.max(8, Math.min(r.left, window.innerWidth - 272)) });
                        }}
                        className={`p-0.5 rounded cursor-pointer ${colFilters[col.key] ? 'text-blue-700 bg-blue-100' : 'text-slate-400 hover:text-slate-700 hover:bg-slate-200'}`}
                        title={`Filtrar ${col.header}`}
                        aria-label={`Filtrar ${col.header}`}
                      >
                        <ListFilter className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                </th>
              ))}
              <th className="px-2 py-1.5 text-center bg-slate-100/95">Auditar</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {sortedData.length > 0 ? (
              sortedData.map((row, idx) => (
                <tr
                  key={idx}
                  onClick={() => handleRowSelect(row)}
                  className={`hover:bg-emerald-50/60 transition-colors cursor-pointer group ${
                    idx % 2 === 1 ? 'bg-slate-50/50' : ''
                  }`}
                >
                  {columns.map((col) => (
                    <td
                      key={col.key}
                      className={`px-2 py-1 leading-tight ${
                        col.align === 'right'
                          ? 'text-right font-medium'
                          : col.align === 'center'
                          ? 'text-center'
                          : 'text-left'
                      }`}
                    >
                      {col.render ? (
                        col.render(row)
                      ) : typeof row[col.key] === 'number' ? (
                        <span className="font-semibold text-slate-900">
                          {formatCurrency(row[col.key])}
                        </span>
                      ) : (
                        <span className="font-medium text-slate-800">{row[col.key] || '-'}</span>
                      )}
                    </td>
                  ))}

                  {/* Acciones de Auditoría */}
                  <td className="px-2 py-1 text-center">
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        handleRowSelect(row);
                      }}
                      className="p-1 rounded-xl bg-slate-100 group-hover:bg-blue-900 group-hover:text-white text-slate-600 transition-all cursor-pointer"
                      title="Auditar Factura SAT vs FROG"
                    >
                      <Eye className="w-3 h-3" />
                    </button>
                  </td>
                </tr>
              ))
            ) : (
              <tr>
                <td colSpan={columns.length + 1} className="px-4 py-8 text-center text-slate-400 font-medium">
                  {emptyMessage}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {/* Menú de filtro tipo Excel */}
      {popover && (() => {
        const col = columns.find((c) => c.key === popover.key);
        if (!col) return null;
        const numeric = isNumericCol(col);
        const f: ColFilter = colFilters[col.key] ?? { values: null, min: '', max: '' };

        // Valores disponibles: los de las filas que pasan los OTROS filtros (como Excel).
        const counts = new Map<string, number>();
        for (const r of data) {
          if (!passesColumnFilters(r, col.key)) continue;
          const t = cellText(col, r);
          counts.set(t, (counts.get(t) ?? 0) + 1);
        }
        const todos = Array.from(counts.keys()).sort((a, b) =>
          numeric ? Number(a) - Number(b) : a.localeCompare(b, 'es', { numeric: true })
        );
        const q = popSearch.trim().toLowerCase();
        const visibles = (q ? todos.filter((v) => v.toLowerCase().includes(q)) : todos).slice(0, 500);
        const marcado = (v: string) => (f.values ? f.values.has(v) : true);
        const todosMarcados = visibles.length > 0 && visibles.every(marcado);

        const aplicar = (set: Set<string>) =>
          updateFilter(col.key, { values: todos.every((v) => set.has(v)) ? null : set });

        return (
          <div
            ref={popRef}
            style={{ position: 'fixed', top: popover.top, left: popover.left, width: 264 }}
            className="z-50 bg-white border border-slate-300 rounded-xl shadow-xl p-2.5 text-xs text-slate-800"
          >
            <div className="flex items-center justify-between mb-2">
              <span className="font-semibold">{col.header}</span>
              <button onClick={() => setPopover(null)} className="text-slate-400 hover:text-slate-700 cursor-pointer" aria-label="Cerrar">
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            {numeric && (
              <div className="flex items-center gap-1.5 mb-2">
                <input
                  type="number"
                  placeholder="Mín"
                  value={f.min}
                  onChange={(e) => updateFilter(col.key, { min: e.target.value })}
                  className="w-full border border-slate-300 rounded-lg px-2 py-1 text-xs"
                />
                <span className="text-slate-400">–</span>
                <input
                  type="number"
                  placeholder="Máx"
                  value={f.max}
                  onChange={(e) => updateFilter(col.key, { max: e.target.value })}
                  className="w-full border border-slate-300 rounded-lg px-2 py-1 text-xs"
                />
              </div>
            )}

            <input
              type="text"
              autoFocus
              placeholder="Buscar valor…"
              value={popSearch}
              onChange={(e) => setPopSearch(e.target.value)}
              className="w-full border border-slate-300 rounded-lg px-2 py-1 text-xs mb-2"
            />

            <label className="flex items-center gap-2 px-1 py-1 font-medium border-b border-slate-100 cursor-pointer">
              <input
                type="checkbox"
                checked={todosMarcados}
                onChange={() => {
                  const actual = new Set(f.values ?? todos);
                  if (todosMarcados) visibles.forEach((v) => actual.delete(v));
                  else visibles.forEach((v) => actual.add(v));
                  aplicar(actual);
                }}
              />
              (Seleccionar todo{q ? ' lo encontrado' : ''})
            </label>

            <div className="max-h-56 overflow-y-auto py-1">
              {visibles.map((v) => (
                <label key={v} className="flex items-center gap-2 px-1 py-0.5 hover:bg-slate-50 rounded cursor-pointer">
                  <input
                    type="checkbox"
                    checked={marcado(v)}
                    onChange={() => {
                      const actual = new Set(f.values ?? todos);
                      if (actual.has(v)) actual.delete(v);
                      else actual.add(v);
                      aplicar(actual);
                    }}
                  />
                  <span className="truncate flex-1" title={v}>{v}</span>
                  <span className="text-slate-400 tabular-nums">{counts.get(v)}</span>
                </label>
              ))}
              {visibles.length === 0 && <div className="px-1 py-2 text-slate-400">Sin coincidencias</div>}
              {todos.length > visibles.length && !q && <div className="px-1 py-1 text-slate-400">Mostrando 500 de {todos.length}; usa el buscador.</div>}
            </div>

            <div className="flex justify-end pt-2 border-t border-slate-100">
              <button
                onClick={() => {
                  setColFilters((prev) => {
                    const next = { ...prev };
                    delete next[col.key];
                    return next;
                  });
                }}
                disabled={!colFilters[col.key]}
                className="px-2.5 py-1 rounded-lg text-xs font-medium border border-slate-300 text-slate-700 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
              >
                Borrar filtro
              </button>
            </div>
          </div>
        );
      })()}

    </div>
  );
}
