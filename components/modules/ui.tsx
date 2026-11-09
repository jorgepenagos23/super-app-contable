'use client';

import React from 'react';
import { AlertCircle, ArrowLeft, Loader2, Search } from 'lucide-react';

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

export const BackButton: React.FC<{ onClick: () => void }> = ({ onClick }) => (
  <button
    onClick={onClick}
    className="px-3.5 py-1.5 rounded-xl bg-white border border-slate-200 hover:bg-slate-100 text-slate-700 text-xs font-medium transition-all cursor-pointer flex items-center gap-1.5 shadow-xs w-fit"
  >
    <ArrowLeft className="w-4 h-4" />
    <span>Menú Principal</span>
  </button>
);

export const Banner: React.FC<{ eyebrow: string; children: React.ReactNode }> = ({ eyebrow, children }) => (
  <div className="rounded-3xl bg-blue-900 p-5 text-white">
    <p className="text-[11px] font-medium uppercase tracking-widest text-brand-orange mb-2">{eyebrow}</p>
    {children}
  </div>
);

export const Kpi: React.FC<{ label: string; value: string; big?: boolean; tone?: 'good' | 'bad' }> = ({ label, value, big, tone }) => (
  <div>
    <p className="text-xs text-white/50 mb-0.5">{label}</p>
    <p
      className={cx(
        'font-mono tabular-nums',
        big ? 'text-2xl font-semibold' : 'text-base font-medium text-white/85',
        tone === 'good' && 'text-emerald-300',
        tone === 'bad' && 'text-brand-orange',
      )}
    >
      {value}
    </p>
  </div>
);

export const Panel: React.FC<{ title: string; subtitle?: string; children: React.ReactNode }> = ({ title, subtitle, children }) => (
  <div className="bg-white border border-slate-200 rounded-3xl p-5 shadow-xs">
    <h3 className="text-sm font-medium text-slate-900">{title}</h3>
    {subtitle && <p className="text-xs text-slate-500 mt-0.5">{subtitle}</p>}
    <div className="mt-4">{children}</div>
  </div>
);

export const Field: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
  <label className="flex-1 space-y-1.5 text-xs font-medium text-slate-600">
    <span>{label}</span>
    {children}
  </label>
);

export const inputCls =
  'w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-sm text-slate-900 focus:outline-none focus:border-blue-500 disabled:bg-slate-100 disabled:text-slate-400';

export const SubmitButton: React.FC<{ loading: boolean; children: React.ReactNode }> = ({ loading, children }) => (
  <button
    type="submit"
    disabled={loading}
    className="w-full sm:w-auto px-5 py-2 rounded-xl bg-blue-900 hover:bg-blue-950 disabled:opacity-60 text-white text-xs font-medium transition-all flex items-center justify-center gap-2 cursor-pointer"
  >
    {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
    {children}
  </button>
);

export const ErrorBox: React.FC<{ message: string | null }> = ({ message }) =>
  message ? (
    <div className="px-4 py-3 bg-red-50 text-red-700 border border-red-200 rounded-2xl flex items-center gap-3">
      <AlertCircle className="w-4 h-4 shrink-0" />
      <p className="text-sm">{message}</p>
    </div>
  ) : null;

export const Empty: React.FC<{ icon: React.ReactNode; text: string }> = ({ icon, text }) => (
  <div className="text-center py-16 text-slate-400 bg-white rounded-3xl border border-slate-200 text-sm">
    <div className="flex justify-center mb-2 opacity-60">{icon}</div>
    {text}
  </div>
);

export const Chip: React.FC<{ active: boolean; onClick: () => void; children: React.ReactNode }> = ({ active, onClick, children }) => (
  <button
    type="button"
    onClick={onClick}
    className={cx(
      'px-2.5 py-1 rounded-full text-[11px] font-medium border transition-colors cursor-pointer',
      active ? 'bg-blue-900 text-white border-blue-900' : 'bg-white text-slate-500 border-slate-200 hover:border-blue-300',
    )}
  >
    {children}
  </button>
);

export const Segmented: React.FC<{ options: { id: string; label: string }[]; value: string; onChange: (id: string) => void }> = ({ options, value, onChange }) => (
  <div className="inline-flex items-center gap-0.5 p-0.5 rounded-xl bg-slate-100 w-fit">
    {options.map((o) => (
      <button
        key={o.id}
        type="button"
        onClick={() => onChange(o.id)}
        className={cx(
          'px-3 py-1.5 rounded-xl text-xs font-medium transition-colors cursor-pointer',
          value === o.id ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500 hover:text-slate-900',
        )}
      >
        {o.label}
      </button>
    ))}
  </div>
);

export const TableWrap: React.FC<{ children: React.ReactNode; maxH?: string }> = ({ children, maxH }) => (
  <div className={cx('bg-white rounded-3xl border border-slate-200 overflow-auto', maxH)}>
    <table className="w-full text-xs">{children}</table>
  </div>
);

export const Th: React.FC<{ children?: React.ReactNode; right?: boolean }> = ({ children, right }) => (
  <th className={cx('px-3 py-2.5 font-medium text-slate-500 bg-slate-50 whitespace-nowrap sticky top-0', right ? 'text-right' : 'text-left')}>{children}</th>
);

export const Td: React.FC<{ children?: React.ReactNode; right?: boolean; mono?: boolean; className?: string; colSpan?: number }> = ({ children, right, mono, className, colSpan }) => (
  <td colSpan={colSpan} className={cx('px-3 py-2 border-t border-slate-100', right && 'text-right', mono && 'font-mono tabular-nums', className)}>{children}</td>
);
