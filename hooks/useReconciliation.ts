'use client';

import { useState, useEffect, useMemo, useRef } from 'react';
import { FacturaSAT, FacturaERP, FacturaCompaq, ResultadoConciliacion } from '@/types/reconciliation';
import { parseExcelSAT } from '@/lib/excel-parser';
import { parseExcelCompaq } from '@/lib/compaq-parser';
import { parseExcelERPReport } from '@/lib/erp-report-parser';
import { reconcile, normalizeERPData, normalizeText, filtrarProveedoresEnLasTres, EstrictoInfo } from '@/lib/reconciliation';
import { MOCK_ERP_PURCHASES } from '@/lib/mock-erp';

export interface SupplierOption {
  nombre: string;
  rfc: string;
  count: number;
}

export interface SupplierWhitelistEntry {
  nombre: string;
  rfc: string;
}

export type Empresa = 'PARAL' | 'DCMV';

// Determina si un proveedor (por RFC o Nombre) forma parte de la lista de proveedores configurados
// para la empresa activa. RFC exacto tiene prioridad; si el proveedor de la lista no tiene RFC, se
// compara por nombre normalizado (sin acentos/mayúsculas) permitiendo coincidencia parcial.
function matchesSupplierWhitelist(rfc: string | undefined, nombre: string, whitelist: SupplierWhitelistEntry[]): boolean {
  const rfcClean = (rfc || '').toUpperCase().trim();
  const nombreClean = normalizeText(nombre || '');

  return whitelist.some((w) => {
    const wRfc = (w.rfc || '').toUpperCase().trim();
    if (wRfc && rfcClean && wRfc === rfcClean) return true;

    const wNombre = normalizeText(w.nombre || '');
    if (wNombre && nombreClean && (nombreClean.includes(wNombre) || wNombre.includes(nombreClean))) return true;

    return false;
  });
}

const EMPRESA_STORAGE_KEY = 'paral_empresa_activa_v1';

// Insumos ya filtrados (proveedores configurados / filtro manual) de la última conciliación: permiten
// alternar el modo estricto sin volver a consultar FROG ni releer los Excel.
interface InsumosConciliacion {
  sat: FacturaSAT[];
  erp: FacturaERP[];
  compaq: FacturaCompaq[];
}

interface Workspace {
  desmarcados: Set<string>;
  modoEstricto: boolean;
  estrictoInfo: EstrictoInfo | null;
  insumos: InsumosConciliacion | null;
  satFile: File | null;
  satData: FacturaSAT[];
  erpData: FacturaERP[];
  fileName: string;
  erpReportFileName: string;
  erpReportFileError: string | null;
  compaqFile: File | null;
  compaqData: FacturaCompaq[];
  compaqFileName: string;
  compaqFileError: string | null;
  resultado: ResultadoConciliacion | null;
  fileError: string | null;
  erpError: string | null;
  is401Error: boolean;
  lastFetchInfo: string | null;
  fechaInicial: string;
  fechaFinal: string;
}

const emptyWorkspace = (): Workspace => ({
  desmarcados: new Set<string>(), modoEstricto: false, estrictoInfo: null, insumos: null,
  satFile: null, satData: [], erpData: [], fileName: '',
  erpReportFileName: '', erpReportFileError: null,
  compaqFile: null, compaqData: [], compaqFileName: '', compaqFileError: null,
  resultado: null, fileError: null, erpError: null, is401Error: false, lastFetchInfo: null,
  fechaInicial: '2026-01-01', fechaFinal: '2026-01-31',
});

export function useReconciliation() {
  // Espacio de trabajo guardado de cada empresa mientras no es la activa.
  const workspaces = useRef<Partial<Record<Empresa, Workspace>>>({});

  // PARAL tiene el endpoint del ERP (FROG API) conectado; DCMV aún no, así que su ERP
  // se carga subiendo un Excel con el mismo formato del reporte Lista_Compras_773.
  const [empresa, setEmpresaState] = useState<Empresa>('PARAL');

  // Recuerda la empresa activa entre recargas: sin esto, refrescar la página regresaba
  // siempre a PARAL y el usuario terminaba viendo/editando la lista de proveedores equivocada.
  useEffect(() => {
    if (typeof window !== 'undefined') {
      const saved = localStorage.getItem(EMPRESA_STORAGE_KEY);
      if (saved === 'PARAL' || saved === 'DCMV') {
        setEmpresaState(saved);
      }
    }
  }, []);

  const empresaRef = useRef<Empresa>(empresa);
  empresaRef.current = empresa;

  const [satFile, setSatFile] = useState<File | null>(null);
  const [satData, setSatData] = useState<FacturaSAT[]>([]);
  const [erpData, setErpData] = useState<FacturaERP[]>([]);
  const [fileName, setFileName] = useState<string>('');

  const [erpReportFileName, setErpReportFileName] = useState<string>('');
  const [erpReportFileError, setErpReportFileError] = useState<string | null>(null);

  const [compaqFile, setCompaqFile] = useState<File | null>(null);
  const [compaqData, setCompaqData] = useState<FacturaCompaq[]>([]);
  const [compaqFileName, setCompaqFileName] = useState<string>('');
  const [compaqFileError, setCompaqFileError] = useState<string | null>(null);

  const [resultado, setResultado] = useState<ResultadoConciliacion | null>(null);

  // Modo estricto: solo se cruzan proveedores que existen en SAT, FROG y CONPAQ.
  const [modoEstricto, setModoEstrictoState] = useState(false);
  const [estrictoInfo, setEstrictoInfo] = useState<EstrictoInfo | null>(null);
  const modoEstrictoRef = useRef(false);
  modoEstrictoRef.current = modoEstricto;
  const insumos = useRef<InsumosConciliacion | null>(null);
  // Proveedores que el usuario sacó del cuadre estricto (claves = nombre normalizado).
  const [desmarcados, setDesmarcados] = useState<Set<string>>(new Set());
  const desmarcadosRef = useRef<Set<string>>(new Set());
  desmarcadosRef.current = desmarcados;

  const calcularResultado = (inp: InsumosConciliacion, estricto: boolean) => {
    if (estricto && inp.compaq.length > 0) {
      const f = filtrarProveedoresEnLasTres(inp.sat, inp.erp, inp.compaq, desmarcadosRef.current);
      // El resumen fiscal (declaración) sigue usando todo el SAT: no depende de qué proveedores se cruzaron.
      return { resultado: reconcile(f.sat, f.erp, f.compaq, inp.sat), info: f.info };
    }
    return { resultado: reconcile(inp.sat, inp.erp, inp.compaq), info: null as EstrictoInfo | null };
  };

  // Recalcula con los mismos archivos cargados (sin volver a consultar FROG).
  const recalcular = (estricto: boolean) => {
    if (insumos.current && resultado) {
      const r = calcularResultado(insumos.current, estricto);
      setResultado(r.resultado);
      setEstrictoInfo(r.info);
    }
  };

  const aplicarDesmarcados = (next: Set<string>) => {
    desmarcadosRef.current = next; // el recálculo de abajo lee el valor nuevo de inmediato
    setDesmarcados(next);
    recalcular(modoEstrictoRef.current);
  };

  const toggleProveedorEstricto = (clave: string) => {
    const next = new Set(desmarcadosRef.current);
    if (next.has(clave)) next.delete(clave);
    else next.add(clave);
    aplicarDesmarcados(next);
  };

  const setTodosProveedoresEstricto = (activar: boolean) => {
    const claves = (estrictoInfo?.proveedores ?? []).map((p) => p.clave);
    aplicarDesmarcados(activar ? new Set() : new Set(claves));
  };

  // Alterna el modo y, si ya hay resultado, lo recalcula al instante con los mismos datos cargados.
  const setModoEstricto = (activo: boolean) => {
    setModoEstrictoState(activo);
    if (insumos.current && resultado) {
      const r = calcularResultado(insumos.current, activo);
      setResultado(r.resultado);
      setEstrictoInfo(r.info);
    }
  };

  const [isLoading, setIsLoading] = useState(false);
  const [erpError, setErpError] = useState<string | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [is401Error, setIs401Error] = useState(false);
  const [lastFetchInfo, setLastFetchInfo] = useState<string | null>(null);

  // Rango de fechas por defecto: Enero 2026 (2026-01-01 a 2026-01-31)
  const [fechaInicial, setFechaInicial] = useState<string>('2026-01-01');
  const [fechaFinal, setFechaFinal] = useState<string>('2026-01-31');
  const [apiToken, setApiToken] = useState<string>('');

  const [isDemoMode, setIsDemoMode] = useState(false);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const savedToken = localStorage.getItem('grupomv_api_token');
      if (savedToken) setApiToken(savedToken);
    }
  }, []);

  const toYYYYMMDD = (dateStr: string) => {
    if (!dateStr) return '';
    return dateStr.replace(/[^0-9]/g, '');
  };

  const formatFechaHuman = (f: string) => {
    if (f && f.length === 8) {
      return `${f.slice(6, 8)}/${f.slice(4, 6)}/${f.slice(0, 4)}`;
    }
    return f;
  };

  // Auto-carga inicial de Compras y Proveedores Principales del Endpoint ERP (FROG API) al montar la app.
  // Solo aplica a PARAL: DCMV no tiene endpoint conectado y su ERP se carga vía Excel (uploadErpReportFile).
  useEffect(() => {
    // Si se restauró el espacio de trabajo de la empresa (ya trae ERP), no se vuelve a consultar ni se pisa el progreso.
    if (erpData.length > 0) return;

    const fetchInitialERP = async () => {
      try {
        setIsLoading(true);
        const payload = {
          fechaInicial: toYYYYMMDD(fechaInicial),
          fechaFinal: toYYYYMMDD(fechaFinal),
        };

        const response = await fetch(`/api/compras/${empresa.toLowerCase()}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });

        if (response.ok) {
          const json = await response.json();
          // Si el usuario cambió de empresa mientras respondía la API, no se contamina el espacio de DCMV.
          if (empresaRef.current !== empresa) return;
          const rawItems = json.data ? (Array.isArray(json.data) ? json.data : (json.data.data || [])) : [];
          const normalized = normalizeERPData(rawItems);
          setErpData(normalized);
          setLastFetchInfo(`API ERP Conectado: ${normalized.length} compras cargadas automáticamente.`);
        }
      } catch (err) {
        console.warn('Auto-carga inicial ERP (Reintentar si requiere auth):', err);
      } finally {
        setIsLoading(false);
      }
    };

    fetchInitialERP();
  }, [empresa]);

  // Cambia de empresa activa SIN perder el progreso de la otra.
  // Cada empresa (PARAL / DCMV) tiene su propio SAT, su propio auxiliar CONPAQ y su propio ERP, así que
  // el espacio de trabajo completo (archivos, resultado, fechas, errores) se guarda en memoria al salir
  // y se restaura al volver. Así nunca se mezclan datos fiscales entre razones sociales, y tampoco se
  // pierde lo ya cargado/conciliado al alternar.
  const setEmpresa = (nuevaEmpresa: Empresa) => {
    if (nuevaEmpresa === empresa) return;

    // Guarda el espacio de trabajo de la empresa que se abandona
    workspaces.current[empresa] = {
      desmarcados, modoEstricto, estrictoInfo, insumos: insumos.current,
      satFile, satData, erpData, fileName,
      erpReportFileName, erpReportFileError,
      compaqFile, compaqData, compaqFileName, compaqFileError,
      resultado, fileError, erpError, is401Error, lastFetchInfo,
      fechaInicial, fechaFinal,
    };

    // Restaura el de la empresa destino (o uno vacío si es la primera vez)
    const ws = workspaces.current[nuevaEmpresa] ?? emptyWorkspace();
    setSatFile(ws.satFile);
    setSatData(ws.satData);
    setErpData(ws.erpData);
    setFileName(ws.fileName);
    setErpReportFileName(ws.erpReportFileName);
    setErpReportFileError(ws.erpReportFileError);
    setCompaqFile(ws.compaqFile);
    setCompaqData(ws.compaqData);
    setCompaqFileName(ws.compaqFileName);
    setCompaqFileError(ws.compaqFileError);
    setResultado(ws.resultado);
    setFileError(ws.fileError);
    setErpError(ws.erpError);
    setIs401Error(ws.is401Error);
    setLastFetchInfo(ws.lastFetchInfo);
    setFechaInicial(ws.fechaInicial);
    setFechaFinal(ws.fechaFinal);
    setModoEstrictoState(ws.modoEstricto);
    desmarcadosRef.current = ws.desmarcados;
    setDesmarcados(ws.desmarcados);
    setEstrictoInfo(ws.estrictoInfo);
    insumos.current = ws.insumos;

    setEmpresaState(nuevaEmpresa);
    if (typeof window !== 'undefined') {
      localStorage.setItem(EMPRESA_STORAGE_KEY, nuevaEmpresa);
    }
  };

  // Carga y parsea el Excel de "Papel de Compras" (mismo formato del reporte FROG) para empresas sin endpoint, ej. DCMV
  const uploadErpReportFile = async (file: File) => {
    try {
      setIsLoading(true);
      setErpReportFileError(null);
      setErpError(null);
      setResultado(null);

      const parseResult = await parseExcelERPReport(file);
      setErpData(parseResult.registros);
      setErpReportFileName(file.name);
      setLastFetchInfo(`Papel de Compras DCMV cargado: ${parseResult.registros.length} registros ERP.`);
    } catch (err: any) {
      setErpReportFileError(err.message || 'Error al procesar el Excel de Papel de Compras.');
    } finally {
      setIsLoading(false);
    }
  };

  // Carga y parsea el archivo Excel del SAT dejando el estado como "Por conciliar"
  const uploadSatFile = async (file: File) => {
    try {
      setIsLoading(true);
      setFileError(null);
      setResultado(null); // Resetea cualquier resultado previo para que diga "Por conciliar"

      const parseResult = await parseExcelSAT(file);
      setSatFile(file);
      setSatData(parseResult.facturas);
      setFileName(file.name);

      if (parseResult.detectedMinDate && parseResult.detectedMaxDate) {
        setFechaInicial(parseResult.detectedMinDate);
        setFechaFinal(parseResult.detectedMaxDate);
      }
    } catch (err: any) {
      setFileError(err.message || 'Error al procesar el archivo Excel del SAT.');
    } finally {
      setIsLoading(false);
    }
  };

  // Carga y parsea el auxiliar de compras de CONPAQ
  const uploadCompaqFile = async (file: File) => {
    try {
      setIsLoading(true);
      setCompaqFileError(null);
      setResultado(null);

      const parseResult = await parseExcelCompaq(file);
      setCompaqFile(file);
      setCompaqData(parseResult.registros);
      setCompaqFileName(file.name);
    } catch (err: any) {
      setCompaqFileError(err.message || 'Error al procesar el archivo Excel de CONPAQ.');
    } finally {
      setIsLoading(false);
    }
  };

  // Extraer lista única de proveedores disponibles TANTO en el ERP (FROG API / Papel de Compras) COMO en el SAT (Excel).
  // El reporte FROG casi nunca trae RFC, así que agrupar solo por RFC-o-nombre generaba DOS filas para el
  // mismo proveedor real (una con RFC desde SAT, otra sin RFC desde ERP), lo que confundía la selección de
  // proveedores a cruzar (marcar solo una dejaba la otra fuente fuera). Aquí se fusionan por RFC o, si falta,
  // por nombre normalizado (sin acentos/sufijos "SA DE CV"), igual que la coincidencia de la whitelist.
  const availableSuppliers = useMemo(() => {
    const list: SupplierOption[] = [];

    const findExisting = (rfc: string, nombre: string): SupplierOption | undefined => {
      const rfcClean = (rfc || '').toUpperCase().trim();
      if (rfcClean) {
        const byRfc = list.find((p) => p.rfc && p.rfc.toUpperCase().trim() === rfcClean);
        if (byRfc) return byRfc;
      }
      const nombreClean = normalizeText(nombre);
      if (nombreClean.length >= 4) {
        const byNombre = list.find((p) => {
          const pClean = normalizeText(p.nombre);
          return pClean.length >= 4 && (pClean === nombreClean || pClean.includes(nombreClean) || nombreClean.includes(pClean));
        });
        if (byNombre) return byNombre;
      }
      return undefined;
    };

    const merge = (nombre: string, rfc: string) => {
      const key = (rfc || nombre).toUpperCase().trim();
      if (!key) return;

      const existing = findExisting(rfc, nombre);
      if (existing) {
        existing.count += 1;
        if (!existing.rfc && rfc) existing.rfc = rfc;
        if (nombre.length > existing.nombre.length) existing.nombre = nombre;
      } else {
        list.push({ nombre, rfc, count: 1 });
      }
    };

    // 1. Extraer proveedores devueltos por el ERP (API FROG o Papel de Compras subido)
    for (const erp of erpData) {
      merge(erp.proveedor, erp.rfc || '');
    }

    // 2. Extraer proveedores del archivo Excel cargado del SAT
    for (const sat of satData) {
      merge(sat.nombreEmisor, sat.rfcEmisor || '');
    }

    list.sort((a, b) => b.count - a.count);
    return list;
  }, [erpData, satData]);

  // Función Principal: Ejecuta la consulta y conciliación
  const startReconciliation = async (
    customFile?: File,
    targetSupplierFilter?: string,
    supplierWhitelist?: SupplierWhitelistEntry[]
  ) => {
    const fileToProcess = customFile || satFile;

    if (!fileToProcess && satData.length === 0 && !isDemoMode) {
      setFileError('Por favor seleccione primero su archivo Excel del SAT antes de ejecutar la conciliación.');
      return;
    }

    setIsLoading(true);
    setFileError(null);
    setErpError(null);
    setIs401Error(false);

    const startStr = fechaInicial;
    const endStr = fechaFinal;
    const pFechaInicial = toYYYYMMDD(startStr);
    const pFechaFinal = toYYYYMMDD(endStr);

    try {
      // 1. Leer y parsear el archivo del SAT si existe
      let parsedSat: FacturaSAT[] = satData;
      if (fileToProcess) {
        const parseResult = await parseExcelSAT(fileToProcess);
        parsedSat = parseResult.facturas;
        setSatData(parsedSat);
        setFileName(fileToProcess.name);

        if (parseResult.detectedMinDate && parseResult.detectedMaxDate) {
          setFechaInicial(parseResult.detectedMinDate);
          setFechaFinal(parseResult.detectedMaxDate);
        }
      }

      // 2. Realizar la consulta a la API del ERP o usar datos precargados
      let currentErpList: FacturaERP[] = erpData;

      if (isDemoMode) {
        currentErpList = MOCK_ERP_PURCHASES;
        setErpData(MOCK_ERP_PURCHASES);
        setLastFetchInfo(`Modo Prueba: Se cargaron ${MOCK_ERP_PURCHASES.length} compras de ejemplo.`);
      } else {
        const payload = {
          fechaInicial: pFechaInicial,
          fechaFinal: pFechaFinal,
        };

        const headers: Record<string, string> = {
          'Content-Type': 'application/json',
        };
        if (apiToken) {
          headers['Authorization'] = `Bearer ${apiToken}`;
        }

        const response = await fetch(`/api/compras/${empresa.toLowerCase()}`, {
          method: 'POST',
          headers,
          body: JSON.stringify(payload),
        });

        const json = await response.json();

        if (!response.ok) {
          if (response.status === 401) setIs401Error(true);
          throw new Error(json.details || json.error || 'Error al conectar con el ERP.');
        }

        const rawItems = json.data ? (Array.isArray(json.data) ? json.data : (json.data.data || [])) : [];
        currentErpList = normalizeERPData(rawItems);
        setErpData(currentErpList);

        const fechaIniFormateada = formatFechaHuman(pFechaInicial);
        const fechaFinFormateada = formatFechaHuman(pFechaFinal);

        setLastFetchInfo(
          `Conexión Exitosa con Grupo MV (${empresa}): Se obtuvieron ${currentErpList.length} compras en el ERP (Del ${fechaIniFormateada} al ${fechaFinFormateada}).`
        );
      }

      // 3. Filtrar por la lista de proveedores configurados para la empresa activa (PARAL/DCMV), si existe.
      // Cada empresa tiene proveedores distintos, así que solo se cruzan los que el usuario configuró.
      let filteredSat = parsedSat;
      let filteredErp = currentErpList;
      let filteredCompaq = compaqData;

      if (supplierWhitelist && supplierWhitelist.length > 0) {
        filteredSat = filteredSat.filter((sat) => matchesSupplierWhitelist(sat.rfcEmisor, sat.nombreEmisor, supplierWhitelist));
        filteredErp = filteredErp.filter((erp) => matchesSupplierWhitelist(erp.rfc, erp.proveedor, supplierWhitelist));
        filteredCompaq = filteredCompaq.filter((c) => matchesSupplierWhitelist(undefined, c.razonSocial, supplierWhitelist));

        setLastFetchInfo(
          `🏷️ Proveedores configurados (${empresa}): ${filteredSat.length} facturas SAT y ${filteredErp.length} compras ERP dentro de la lista de ${supplierWhitelist.length} proveedor(es).`
        );
      }

      // 3b. Filtro rápido manual por Proveedor / RFC (búsqueda puntual, independiente de la lista configurada)
      if (targetSupplierFilter && targetSupplierFilter.trim() !== '' && targetSupplierFilter !== 'ALL') {
        const query = targetSupplierFilter.trim().toLowerCase();
        filteredSat = filteredSat.filter(
          (sat) =>
            sat.nombreEmisor.toLowerCase().includes(query) ||
            sat.rfcEmisor.toLowerCase().includes(query)
        );
        filteredErp = filteredErp.filter(
          (erp) =>
            erp.proveedor.toLowerCase().includes(query) ||
            (erp.rfc && erp.rfc.toLowerCase().includes(query)) ||
            (erp.uuid && erp.uuid.toLowerCase().includes(query))
        );

        setLastFetchInfo(
          `🎯 Conciliación dirigida para "${targetSupplierFilter}": ${filteredSat.length} facturas SAT y ${filteredErp.length} compras ERP filtradas.`
        );
      }

      // 4. Ejecutar la conciliación de 3 vías: SAT vs FROG (ERP) vs CONPAQ
      const inp: InsumosConciliacion = { sat: filteredSat, erp: filteredErp, compaq: filteredCompaq };
      insumos.current = inp;
      const calculo = calcularResultado(inp, modoEstrictoRef.current);
      setResultado(calculo.resultado);
      setEstrictoInfo(calculo.info);

    } catch (err: any) {
      console.error('Error en conciliación:', err);
      if (!isDemoMode && String(err.message).includes('401')) {
        setIs401Error(true);
      }
      setErpError(err.message || 'Error al ejecutar la conciliación.');
    } finally {
      setIsLoading(false);
    }
  };

  const loadDemoERPData = () => {
    setIsDemoMode(true);
    setErpData(MOCK_ERP_PURCHASES);
    setErpError(null);
  };

  const resetAll = () => {
    setSatFile(null);
    setSatData([]);
    setFileName('');
    setErpData([]);
    setErpReportFileName('');
    setErpReportFileError(null);
    setCompaqFile(null);
    setCompaqData([]);
    setCompaqFileName('');
    setCompaqFileError(null);
    setResultado(null);
    setEstrictoInfo(null);
    insumos.current = null;
    setFileError(null);
    setErpError(null);
    setIs401Error(false);
    setLastFetchInfo(null);
  };

  const saveApiToken = (token: string) => {
    setApiToken(token);
    if (typeof window !== 'undefined') {
      localStorage.setItem('grupomv_api_token', token);
    }
  };

  return {
    empresa,
    setEmpresa,
    satFile,
    setSatFile,
    satData,
    erpData,
    fileName,
    erpReportFileName,
    erpReportFileError,
    compaqFile,
    compaqData,
    compaqFileName,
    compaqFileError,
    resultado,
    modoEstricto,
    setModoEstricto,
    toggleProveedorEstricto,
    setTodosProveedoresEstricto,
    estrictoInfo,
    isLoading,
    fileError,
    erpError,
    is401Error,
    isDemoMode,
    apiToken,
    fechaInicial,
    fechaFinal,
    lastFetchInfo,
    availableSuppliers,
    setFechaInicial,
    setFechaFinal,
    saveApiToken,
    loadDemoERPData,
    uploadSatFile,
    uploadCompaqFile,
    uploadErpReportFile,
    startReconciliation,
    resetAll,
  };
}
