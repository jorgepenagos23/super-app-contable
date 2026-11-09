import {
  FacturaSAT,
  FacturaERP,
  FacturaCompaq,
  ItemConciliado,
  ItemFaltanteERP,
  ItemSobranteERP,
  ItemSobranteCompaq,
  ItemServicioProveedor,
  ResultadoConciliacion,
  MetricasConciliacion,
  PosibleAmarreSAT,
  ResumenMensualFiscal,
  CuadreFuente,
  CuadreFuentes,
} from '@/types/reconciliation';

/**
 * Normaliza un folio para comparación: solo dígitos, sin ceros a la izquierda.
 * Permite comparar "000004087212" (SAT) contra 4087212 (CONPAQ).
 */
export function normalizeFolio(folio: string | number | undefined | null): string {
  if (folio === undefined || folio === null) return '';
  const digitsOnly = String(folio).replace(/[^0-9]/g, '');
  return digitsOnly.replace(/^0+/, '');
}

/**
 * Normaliza cadenas de texto para comparaciones insensibles a mayúsculas, minúsculas,
 * acentos, espacios, guiones, puntos o caracteres especiales.
 */
export function normalizeText(text: string): string {
  if (!text) return '';
  return String(text)
    .trim()
    .toUpperCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '') // Elimina acentos
    .replace(/S\.A\. DE C\.V\.|S\.A\.B\. DE C\.V\.|S\. DE R\.L\. DE C\.V\.|SA DE CV|SRL DE CV|S A DE C V/g, '')
    .replace(/[^A-Z0-9]/g, ''); // Deja únicamente caracteres alfanuméricos A-Z y 0-9
}

/**
 * Busca, entre las facturas del SAT que aún no lograron amarre en FROG (faltantesERP), la que
 * mejor pudiera corresponder a una recepción "sobrante" por importe cercano. Es solo una sugerencia
 * para revisión manual del contador (ej. cuando el UUID/folio se capturó mal en alguno de los dos
 * sistemas): con el MISMO proveedor se admite una tolerancia amplia (5% o $100, ya que puede haber
 * descuentos/IVA capturados distinto entre sistemas); entre proveedores DISTINTOS solo se sugiere si
 * el importe es prácticamente idéntico ($1 de tolerancia) — cualquier cosa más amplia genera cruces
 * al azar entre proveedores que no tienen ninguna relación real entre sí.
 */
function encontrarPosibleAmarreSAT(
  erpTotal: number,
  erpProveedorClean: string,
  candidatosSat: { uuid: string; nombreEmisor: string; total: number }[]
): PosibleAmarreSAT | undefined {
  let mejor: { candidato: { uuid: string; nombreEmisor: string; total: number }; diff: number; mismoProveedor: boolean } | null = null;

  for (const candidato of candidatosSat) {
    if (!(candidato.total > 0) || !(erpTotal > 0)) continue;

    const diff = Math.abs(candidato.total - erpTotal);
    const satProveedorClean = normalizeText(candidato.nombreEmisor);
    const mismoProveedor =
      erpProveedorClean.length >= 3 &&
      satProveedorClean.length >= 3 &&
      (erpProveedorClean.includes(satProveedorClean) || satProveedorClean.includes(erpProveedorClean));

    const tolerancia = mismoProveedor ? Math.max(100, erpTotal * 0.05) : 1.0;
    if (diff > tolerancia) continue;

    if (
      !mejor ||
      (mismoProveedor && !mejor.mismoProveedor) ||
      (mismoProveedor === mejor.mismoProveedor && diff < mejor.diff)
    ) {
      mejor = { candidato, diff, mismoProveedor };
    }
  }

  if (!mejor) return undefined;
  return {
    uuid: mejor.candidato.uuid,
    nombreEmisor: mejor.candidato.nombreEmisor,
    total: mejor.candidato.total,
    diferencia: Number(mejor.diff.toFixed(2)),
    mismoProveedor: mejor.mismoProveedor,
  };
}

/**
 * Busca de forma insensible a mayúsculas/minúsculas y espacios entre múltiples posibles llaves de un objeto.
 */
export function getPropInsensitive(obj: any, keys: string[], defaultVal: string = ''): string {
  if (!obj || typeof obj !== 'object') return defaultVal;

  // 1. Coincidencia directa exacta de llave
  for (const key of keys) {
    if (obj[key] !== undefined && obj[key] !== null && String(obj[key]).trim() !== '') {
      return String(obj[key]).trim();
    }
  }

  // 2. Coincidencia normalizada insensible a caso y caracteres especiales
  const objKeys = Object.keys(obj);
  const cleanKeys = keys.map(k => k.toUpperCase().replace(/[^A-Z0-9]/g, ''));

  for (const objKey of objKeys) {
    const cleanObjKey = objKey.toUpperCase().replace(/[^A-Z0-9]/g, '');
    for (const ck of cleanKeys) {
      if (cleanObjKey === ck || (ck.length >= 4 && cleanObjKey.includes(ck))) {
        const val = obj[objKey];
        if (val !== undefined && val !== null && String(val).trim() !== '') {
          return String(val).trim();
        }
      }
    }
  }

  return defaultVal;
}

/**
 * Normaliza respuestas de la API del ERP Grupo MV (Lista_Compras_773 / FROG API)
 * Extrae dinámicamente todos los campos disponibles sin asumir nombres de columna fijos.
 */
export function normalizeERPData(rawInput: any): FacturaERP[] {
  let rawErpList: any[] = [];

  if (Array.isArray(rawInput)) {
    rawErpList = rawInput;
  } else if (rawInput && typeof rawInput === 'object') {
    for (const key of ['data', 'compras', 'result', 'items', 'rows', 'table', 'LISTA', 'REPORTES_API', 'datos']) {
      if (Array.isArray(rawInput[key])) {
        rawErpList = rawInput[key];
        break;
      }
    }
    if (rawErpList.length === 0) {
      const possibleArr = Object.values(rawInput).find(val => Array.isArray(val));
      if (possibleArr) rawErpList = possibleArr as any[];
    }
  }

  if (!Array.isArray(rawErpList)) return [];

  const facturasErp: FacturaERP[] = [];

  for (let idx = 0; idx < rawErpList.length; idx++) {
    const item = rawErpList[idx];
    if (!item || typeof item !== 'object') continue;

    // Extracción inteligente de UUID / XML
    let rawXmlUuid = getPropInsensitive(item, [
      'XML / UUID', 'XML/UUID', 'XML', 'UUID', 'uuid', 'FolioFiscal', 'FOLIO_FISCAL', 'CLAVE_SAT', 'CFDI_UUID', 'FOLIOFISCAL', 'XML_UUID'
    ]);

    // Búsqueda de respaldo si no se encontró en llaves estándar: solo acepta valores con forma real de UUID
    // (32 caracteres hexadecimales, con o sin guiones). Evita tomar nombres de proveedor u otros códigos
    // alfanuméricos como si fueran el Folio Fiscal, lo que generaba amarres falsos entre documentos distintos.
    if (!rawXmlUuid) {
      for (const val of Object.values(item)) {
        if (typeof val === 'string') {
          const cleanVal = normalizeText(val);
          if (cleanVal.length === 32 && /^[0-9A-F]{32}$/.test(cleanVal)) {
            rawXmlUuid = val;
            break;
          }
        }
      }
    }

    // Extracción de Folio y Remisión
    const refFactura = getPropInsensitive(item, [
      'Ref. Factura', 'REF_FACTURA', 'RefFactura', 'FOLIO', 'Folio', 'folio', 'FACTURA', 'Factura', 'NO_FACTURA', 'FOLIO_FACTURA', 'DOCTO', 'DOCUMENTO'
    ]);

    const remision = getPropInsensitive(item, [
      'Remision', 'REMISION', 'DOCUMENTO', 'Documento', 'documento', 'ORDEN_COMPRA', 'REFERENCIA', 'RECIBO', 'NRO_DOCUMENTO', 'DOCUMENTO_ORIGEN'
    ]);

    // Extracción de Proveedor y RFC
    const proveedor = getPropInsensitive(item, [
      'proveedor', 'PROVEEDOR', 'NOMBRE_PROVEEDOR', 'NombreProveedor', 'RAZON_SOCIAL', 'RazonSocial', 'NOMBRE', 'Nombre', 'EMISOR', 'NombreEmisor', 'PROV_NOMBRE'
    ], 'PROVEEDOR GRUPO MV');

    const rfc = getPropInsensitive(item, [
      'RFC', 'Rfc', 'rfc', 'RFC_PROVEEDOR', 'RfcProveedor', 'RFC_EMISOR', 'RfcEmisor', 'RFC PROVEEDOR', 'RFCPROVEEDOR'
    ], '');

    // Extracción de Fecha
    const fecha = getPropInsensitive(item, [
      'fecha_recepcion', 'FECHA_RECEPCION', 'FECHA', 'Fecha', 'fecha', 'FECHA_COMPRA', 'FECHA_EMISION', 'FECHA_DOCTO', 'Fecha_Recepcion'
    ], '');

    // Extracción de Importes (Total, Subtotal, IVA)
    const rawTotalStr = getPropInsensitive(item, [
      'TOTAL FACTURA', 'TOTAL_FACTURA', 'Total Recibido (FROG)', 'TOTAL_RECIBIDO', 'TOTAL', 'Total', 'total', 'IMPORTE_TOTAL', 'MONTO_TOTAL', 'IMPORTE', 'MONTO'
    ], '0');

    const total = parseFloat(String(rawTotalStr).replace(/[^0-9.-]+/g, '')) || 0;

    const rawSubtotalStr = getPropInsensitive(item, ['SUBTOTAL', 'Subtotal', 'subtotal', 'IMPORTE_NETO', 'BASE', 'SUBTOTAL_COMPRA'], '');
    const subtotal = rawSubtotalStr ? parseFloat(String(rawSubtotalStr).replace(/[^0-9.-]+/g, '')) : undefined;

    const rawIvaStr = getPropInsensitive(item, ['IVA ', 'IVA', 'Iva', 'iva', 'IMPUESTO', 'IVA_TRASLADADO', 'MONTO_IVA'], '');
    const iva = rawIvaStr ? parseFloat(String(rawIvaStr).replace(/[^0-9.-]+/g, '')) : undefined;

    // UDN, Orden y Estado
    const udn = getPropInsensitive(item, ['UDN', 'Udn', 'udn', 'SUCURSAL', 'Sucursal', 'ALMACEN', 'EMPRESA'], '');
    const refOrden = getPropInsensitive(item, ['Referencia Orden', 'REFERENCIA_ORDEN', 'ORDEN_COMPRA', 'ORDEN', 'PEDIDO'], '');
    const estadoOrden = getPropInsensitive(item, ['Estado_Orden', 'ESTADO_ORDEN', 'ESTADO', 'ESTATUS', 'STATUS'], '');
    const serie = getPropInsensitive(item, ['Serie', 'SERIE', 'Serie Documento', 'SERIE_DOCUMENTO', 'Sigla', 'SIGLA'], '');

    const effectiveUuid = rawXmlUuid || refFactura || remision || `FROG-REG-${idx + 1}`;

    // Entradas automáticas de Envase (Serie/Folio/Sigla "JJ"): el ERP las genera solas al capturar la
    // compra por el envase/casco retornable, nunca se timbran ni se suben a CONPAQ, así que no deben
    // contarse como diferencia contra SAT ni CONPAQ.
    const jjPattern = /^JJ[-\s]?\d*$/i;
    const esEnvaseAutomatico = [serie, refFactura, remision].some(
      (val) => typeof val === 'string' && jjPattern.test(val.trim())
    );

    // Nota de Crédito en FROG: la Remisión/Ref. Factura trae prefijo "NC-" (ej. "NC-0748084").
    // Se confirmó cruzando contra el SAT: estas filas corresponden mayoritariamente a CFDI con
    // TipoComprobante "E" (Egreso = Nota de Crédito oficial ante el SAT).
    const ncPattern = /^NC[-\s]?\d+/i;
    const esNotaCreditoFROG = [refFactura, remision].some(
      (val) => typeof val === 'string' && ncPattern.test(val.trim())
    );

    facturasErp.push({
      uuid: effectiveUuid,
      cleanUuid: normalizeText(rawXmlUuid),
      cleanRef: normalizeText(refFactura),
      cleanRemision: normalizeText(remision),
      cleanProveedor: normalizeText(proveedor),
      proveedor,
      rfc,
      fecha,
      total,
      subtotal,
      iva,
      udn,
      refOrden,
      estadoOrden,
      serie,
      folio: refFactura || remision || effectiveUuid,
      documento: remision || refFactura || 'Remisión Registrada',
      esEnvaseAutomatico,
      esNotaCreditoFROG,
      raw: item,
    } as any);
  }

  return facturasErp;
}

/**
 * Motor de Conciliación Fiscal SAT vs ERP
 * Jerarquía estricta para evitar falsos positivos de folios con montos dispares.
 */
/**
 * Busca en el auxiliar de CONPAQ el registro que amarra con una factura del SAT.
 * Prioridad: UUID exacto > Folio de Factura (con resguardo de proveedor/monto) > Proveedor + Importe.
 */
function matchCompaqForSat(
  sat: FacturaSAT,
  satUuidClean: string,
  satProveedorClean: string,
  compaqData: FacturaCompaq[],
  compaqVisited: Set<number>
): { idx: number; matchType: string } | null {
  const satFolioNorm = normalizeFolio(sat.folio);
  const esDescuentoSAT = Boolean(sat.esNotaCredito || sat.esDevolucionBonificacion);

  // REGLA C1: Amarre por UUID exacto (el más confiable, CONPAQ guarda el UUID CFDI relacionado)
  if (satUuidClean.length >= 6) {
    for (let i = 0; i < compaqData.length; i++) {
      if (compaqVisited.has(i)) continue;
      const c = compaqData[i];
      if (c.cleanUuid && c.cleanUuid.length >= 6 && c.cleanUuid === satUuidClean) {
        return { idx: i, matchType: 'Amarre CONPAQ por UUID' };
      }
    }
  }

  // Notas de Crédito / Descuentos (Uso CFDI G02): solo UUID exacto (arriba) o Importe exacto (abajo, REGLA C4).
  // El "Folio" de CONPAQ es su propio consecutivo interno de póliza, no el folio fiscal del SAT, así que
  // amarrar por folio o por proveedor+tolerancia amplia puede confundir un descuento con otra factura distinta.
  if (!esDescuentoSAT) {
    // REGLA C2: Amarre por Folio de Factura (con resguardo de proveedor o monto razonable)
    if (satFolioNorm) {
      for (let i = 0; i < compaqData.length; i++) {
        if (compaqVisited.has(i)) continue;
        const c = compaqData[i];
        if (!c.cleanFolio || c.cleanFolio !== satFolioNorm) continue;

        const totalDiff = Math.abs(sat.total - c.total);
        const matchProveedor =
          satProveedorClean.length >= 3 &&
          c.cleanRazonSocial.length >= 3 &&
          (satProveedorClean.includes(c.cleanRazonSocial) || c.cleanRazonSocial.includes(satProveedorClean));

        if (matchProveedor || totalDiff <= 50.0) {
          return { idx: i, matchType: 'Amarre CONPAQ por Folio de Factura' };
        }
      }
    }

    // REGLA C3: Amarre por Proveedor + Importe exacto (respaldo si no hay folio ni UUID coincidentes)
    if (satProveedorClean.length >= 3 && sat.total > 0) {
      for (let i = 0; i < compaqData.length; i++) {
        if (compaqVisited.has(i)) continue;
        const c = compaqData[i];
        const totalDiff = Math.abs(sat.total - c.total);
        if (
          totalDiff <= 1.0 &&
          (satProveedorClean.includes(c.cleanRazonSocial) || c.cleanRazonSocial.includes(satProveedorClean))
        ) {
          return { idx: i, matchType: 'Amarre CONPAQ por Proveedor + Total ($)' };
        }
      }
    }
  }

  // REGLA C4: Importe Total exacto ($0.05 tolerancia, mismo proveedor). Aplica también a descuentos/NCR.
  if (satProveedorClean.length >= 3 && sat.total > 0) {
    for (let i = 0; i < compaqData.length; i++) {
      if (compaqVisited.has(i)) continue;
      const c = compaqData[i];
      const totalDiff = Math.abs(sat.total - c.total);
      if (
        totalDiff <= 0.05 &&
        (satProveedorClean.includes(c.cleanRazonSocial) || c.cleanRazonSocial.includes(satProveedorClean))
      ) {
        return { idx: i, matchType: 'Amarre CONPAQ por Importe Total ($)' };
      }
    }
  }

  return null;
}

interface ResumenFiscalGlobal {
  montoBrutoFiscal: number;
  montoNCRFiscal: number;
  countNCRFiscal: number;
  montoNetoFiscal: number;
  subtotalNetoFiscal: number;
  ivaAcreditableNetoFiscal: number;
  ivaOchoNetoFiscal: number;
  ivaTotalAcreditableNetoFiscal: number;
  resumenMensual: ResumenMensualFiscal[];
}

/**
 * Resumen fiscal para cuadre mensual/anual y declaraciones ante el SAT.
 *
 * A diferencia de la conciliación SAT-vs-FROG-vs-CONPAQ (que solo cruza mercancía), este resumen
 * corre sobre TODO el universo de CFDI del archivo del SAT que se cargó (mercancía + servicio),
 * porque para la declaración de IVA/ISR importa el total facturado por el proveedor, sin importar
 * si FROG o CONPAQ ya lo registraron.
 *
 * Reglas clave:
 * - Los CFDI Cancelados se excluyen por completo: nunca son deducibles ni acreditables.
 * - Las Notas de Crédito (Egreso) y CFDI de Devolución/Bonificación (Uso CFDI G02) se RESTAN del
 *   total de facturas normales, nunca se suman como si fueran otra compra más — de lo contrario el
 *   "Monto Total" y el IVA acreditable quedan sobreestimados frente a lo que realmente se declara.
 * - El desglose mensual (por Fecha de Emisión, "YYYY-MM") es la base de la declaración mensual de
 *   IVA/ISR; la suma de todos los meses del periodo cargado es el cuadre anual.
 */
function computeResumenFiscal(satData: FacturaSAT[]): ResumenFiscalGlobal {
  const vigentes = satData.filter((s) => s.estatus !== 'Cancelado');

  let montoBrutoFiscal = 0;
  let montoNCRFiscal = 0;
  let countNCRFiscal = 0;
  let subtotalBruto = 0;
  let subtotalNCR = 0;
  let ivaBruto = 0;
  let ivaNCR = 0;
  let ivaOchoBruto = 0;
  let ivaOchoNCR = 0;

  const porMes = new Map<
    string,
    {
      facturasCount: number; ncrCount: number; montoBruto: number; montoNCR: number;
      subtotalBruto: number; subtotalNCR: number; ivaBruto: number; ivaNCR: number;
      ivaOchoBruto: number; ivaOchoNCR: number;
    }
  >();

  for (const sat of vigentes) {
    const esNC = Boolean(sat.esNotaCredito || sat.esDevolucionBonificacion);
    const subtotalSat = sat.subtotal ?? 0;
    const ivaSat = sat.iva ?? 0;
    const ivaOchoSat = sat.ivaOcho ?? 0;

    const mesKey = sat.fecha && sat.fecha.length >= 7 ? sat.fecha.slice(0, 7) : 'SIN-FECHA';
    if (!porMes.has(mesKey)) {
      porMes.set(mesKey, {
        facturasCount: 0, ncrCount: 0, montoBruto: 0, montoNCR: 0,
        subtotalBruto: 0, subtotalNCR: 0, ivaBruto: 0, ivaNCR: 0,
        ivaOchoBruto: 0, ivaOchoNCR: 0,
      });
    }
    const mesAcc = porMes.get(mesKey)!;
    mesAcc.facturasCount++;

    if (esNC) {
      montoNCRFiscal += sat.total;
      countNCRFiscal++;
      subtotalNCR += subtotalSat;
      ivaNCR += ivaSat;
      ivaOchoNCR += ivaOchoSat;
      mesAcc.ncrCount++;
      mesAcc.montoNCR += sat.total;
      mesAcc.subtotalNCR += subtotalSat;
      mesAcc.ivaNCR += ivaSat;
      mesAcc.ivaOchoNCR += ivaOchoSat;
    } else {
      montoBrutoFiscal += sat.total;
      subtotalBruto += subtotalSat;
      ivaBruto += ivaSat;
      ivaOchoBruto += ivaOchoSat;
      mesAcc.montoBruto += sat.total;
      mesAcc.subtotalBruto += subtotalSat;
      mesAcc.ivaBruto += ivaSat;
      mesAcc.ivaOchoBruto += ivaOchoSat;
    }
  }

  const resumenMensual: ResumenMensualFiscal[] = Array.from(porMes.entries())
    .map(([mes, acc]) => ({
      mes,
      facturasCount: acc.facturasCount,
      ncrCount: acc.ncrCount,
      montoBruto: Number(acc.montoBruto.toFixed(2)),
      montoNCR: Number(acc.montoNCR.toFixed(2)),
      montoNeto: Number((acc.montoBruto - acc.montoNCR).toFixed(2)),
      subtotalNeto: Number((acc.subtotalBruto - acc.subtotalNCR).toFixed(2)),
      ivaNeto: Number((acc.ivaBruto - acc.ivaNCR).toFixed(2)),
      ivaOchoNeto: Number((acc.ivaOchoBruto - acc.ivaOchoNCR).toFixed(2)),
    }))
    .sort((a, b) => a.mes.localeCompare(b.mes));

  const ivaAcreditableNetoFiscal = Number((ivaBruto - ivaNCR).toFixed(2));
  const ivaOchoNetoFiscal = Number((ivaOchoBruto - ivaOchoNCR).toFixed(2));

  return {
    montoBrutoFiscal: Number(montoBrutoFiscal.toFixed(2)),
    montoNCRFiscal: Number(montoNCRFiscal.toFixed(2)),
    countNCRFiscal,
    montoNetoFiscal: Number((montoBrutoFiscal - montoNCRFiscal).toFixed(2)),
    subtotalNetoFiscal: Number((subtotalBruto - subtotalNCR).toFixed(2)),
    ivaAcreditableNetoFiscal,
    ivaOchoNetoFiscal,
    ivaTotalAcreditableNetoFiscal: Number((ivaAcreditableNetoFiscal + ivaOchoNetoFiscal).toFixed(2)),
    resumenMensual,
  };
}

export interface ProveedorEstricto {
  clave: string; // nombre normalizado (identificador estable)
  nombre: string;
  docs: number; // facturas/NC del SAT de ese proveedor
  neto: number; // neto SAT (facturas − notas de crédito)
  activo: boolean; // false si el usuario lo desmarcó
}

export interface EstrictoInfo {
  incluidos: number; // proveedores activos en el cuadre
  proveedores: ProveedorEstricto[]; // los que existen en SAT + FROG + CONPAQ (activos o no)
  excluidos: string[]; // proveedores que faltan en al menos una fuente
}

const mismoProveedor = (a: string, b: string) => a.length >= 4 && b.length >= 4 && (a === b || a.includes(b) || b.includes(a));

/**
 * Modo estricto: se queda solo con los proveedores que existen en las TRES fuentes (SAT, FROG y CONPAQ).
 * El nombre se compara normalizado (sin acentos/sufijos "SA DE CV") con coincidencia parcial, porque el
 * mismo proveedor se escribe distinto en cada sistema; en SAT↔FROG también cuenta el RFC si FROG lo trae.
 */
export function filtrarProveedoresEnLasTres(
  sat: FacturaSAT[],
  erp: FacturaERP[],
  compaq: FacturaCompaq[],
  desactivados: Set<string> = new Set() // claves (nombre normalizado) que el usuario sacó del cuadre
): { sat: FacturaSAT[]; erp: FacturaERP[]; compaq: FacturaCompaq[]; info: EstrictoInfo } {
  const unicos = (nombres: string[]) => {
    const m = new Map<string, string>(); // normalizado -> nombre a mostrar
    for (const n of nombres) {
      const k = normalizeText(n);
      if (k && !m.has(k)) m.set(k, n);
    }
    return m;
  };
  const satNombres = unicos(sat.map((s) => s.nombreEmisor));
  const erpNombres = unicos(erp.map((e) => e.proveedor));
  const compaqNombres = unicos(compaq.map((c) => c.razonSocial));

  const erpRfcs = new Set(erp.map((e) => (e.rfc || '').toUpperCase().trim()).filter(Boolean));
  const enLista = (k: string, lista: Map<string, string>) => Array.from(lista.keys()).some((o) => mismoProveedor(k, o));

  // Proveedores (nombre normalizado, tal como vienen del SAT) que están en las tres fuentes.
  const candidatos = new Set<string>();
  for (const [k] of satNombres) {
    const rfc = sat.find((s) => normalizeText(s.nombreEmisor) === k)?.rfcEmisor?.toUpperCase().trim() || '';
    const enFrog = enLista(k, erpNombres) || (rfc !== '' && erpRfcs.has(rfc));
    if (enFrog && enLista(k, compaqNombres)) candidatos.add(k);
  }
  const incluidos = new Set(Array.from(candidatos).filter((k) => !desactivados.has(k)));
  const candidatosArr = Array.from(candidatos);
  const incluidosArr = Array.from(incluidos);
  const esIncluido = (k: string) => incluidosArr.some((i) => mismoProveedor(k, i));
  const esCandidato = (k: string) => candidatosArr.some((i) => mismoProveedor(k, i));

  const satOk = sat.filter((s) => incluidos.has(normalizeText(s.nombreEmisor)));
  const erpOk = erp.filter((e) => {
    const rfc = (e.rfc || '').toUpperCase().trim();
    if (rfc && satOk.some((s) => (s.rfcEmisor || '').toUpperCase().trim() === rfc)) return true;
    return esIncluido(normalizeText(e.proveedor));
  });
  const compaqOk = compaq.filter((c) => esIncluido(normalizeText(c.razonSocial)));

  // Excluidos: nombres de cualquier fuente que no pertenecen a un proveedor incluido (sin duplicar).
  const excluidos: { k: string; nombre: string }[] = [];
  for (const lista of [satNombres, erpNombres, compaqNombres]) {
    for (const [k, nombre] of lista) {
      if (esCandidato(k)) continue;
      if (!excluidos.some((x) => mismoProveedor(x.k, k))) excluidos.push({ k, nombre });
    }
  }

  return {
    sat: satOk,
    erp: erpOk,
    compaq: compaqOk,
    info: {
      incluidos: incluidos.size,
      proveedores: candidatosArr
        .map((k) => {
          const docs = sat.filter((x) => normalizeText(x.nombreEmisor) === k);
          const neto = docs.reduce((acc, x) => acc + (x.esNotaCredito || x.esDevolucionBonificacion ? -Math.abs(x.total) : x.total), 0);
          return { clave: k, nombre: satNombres.get(k) || k, docs: docs.length, neto: Number(neto.toFixed(2)), activo: incluidos.has(k) };
        })
        .sort((a, b) => b.docs - a.docs),
      excluidos: excluidos.map((x) => x.nombre).sort((a, b) => a.localeCompare(b, 'es')),
    },
  };
}

export function reconcile(
  satData: FacturaSAT[],
  erpData: FacturaERP[],
  compaqData: FacturaCompaq[] = [],
  // Universo para el resumen fiscal (declaración). Por defecto es el mismo SAT que se cruza; en modo
  // estricto se pasa el SAT completo para que la declaración no dependa de qué proveedores se cruzaron.
  satUniversoFiscal?: FacturaSAT[]
): ResultadoConciliacion {
  // Las entradas automáticas de Envase (Serie/Folio "JJ") las genera el ERP solo al capturar la compra,
  // nunca se timbran ni suben a CONPAQ: se separan por completo del cruce para que no infríen "Sobrantes"
  // ni la Diferencia total SAT vs FROG.
  const erpList = erpData.filter((e) => !e.esEnvaseAutomatico);
  const erpDataEnvases = erpData.filter((e) => e.esEnvaseAutomatico);
  const erpVisited = new Set<number>();
  const compaqVisited = new Set<number>();

  // CONPAQ clasifica cada renglón por "Nombre del Concepto": "C ..." = Compra de mercancía terminada,
  // "G ..." = proveedor de Servicio (fletes, honorarios, arrendamiento...). Nunca se traslapan. Los
  // proveedores de Servicio jamás tendrán recepción de mercancía en FROG, así que su factura SAT no se
  // cruza contra FROG ni contra el universo de mercancía de CONPAQ.
  const compaqMercancia = compaqData.filter((c) => /^C\b/i.test(c.concepto));
  const compaqServicios = compaqData.filter((c) => /^G\b/i.test(c.concepto));
  const compaqServiciosVisited = new Set<number>();

  // Un mismo proveedor puede facturar mercancía ("C ...") Y servicio ("G ...", ej. fletes) a la vez
  // (ej. un proveedor de lubricantes que también cobra el flete de su propia entrega). Por eso la
  // clasificación se hace primero POR FACTURA: UUID exacto en CONPAQ si existe (el dato contable más
  // confiable), si no si el proveedor tiene al menos una recepción propia en FROG (ver más abajo).
  const compaqEsServicioPorUuid = new Map<string, boolean>();
  for (const c of compaqData) {
    if (c.cleanUuid && c.cleanUuid.length >= 6) {
      compaqEsServicioPorUuid.set(c.cleanUuid, /^G\b/i.test(c.concepto));
    }
  }

  // Universo de proveedores "conocidos" en FROG: cualquier proveedor con al menos una recepción de
  // mercancía registrada (excluyendo Envases automáticos, que no vienen de un proveedor facturado).
  // Es la señal autoritativa para el cuadre por indicación explícita del usuario: solo se cruza contra
  // FROG/CONPAQ a los proveedores que FROG ya conoce, nunca a proveedores de servicio.
  const proveedoresFrogSet = new Set<string>();
  for (const erp of erpList as any[]) {
    const clean = normalizeText(erp.proveedor);
    if (clean.length >= 4) proveedoresFrogSet.add(clean);
  }
  const proveedoresFrogList = Array.from(proveedoresFrogSet);

  function esProveedorConocidoEnFrog(nombreEmisor: string): boolean {
    const clean = normalizeText(nombreEmisor);
    if (clean.length < 4) return false;
    return proveedoresFrogList.some((p) => p.length >= 4 && (clean.includes(p) || p.includes(clean)));
  }

  const satServicios: FacturaSAT[] = [];
  const satMercancia: FacturaSAT[] = [];
  for (const sat of satData) {
    const satUuidClean = normalizeText(sat.uuid);
    const compaqTipoExacto = satUuidClean.length >= 6 ? compaqEsServicioPorUuid.get(satUuidClean) : undefined;

    let esServicio: boolean;

    if (compaqTipoExacto !== undefined) {
      // Amarre exacto por UUID en CONPAQ: el dato contable más confiable, tiene prioridad sobre el
      // historial de FROG (que a veces aún no tiene ninguna recepción de un proveedor que sí es de
      // mercancía, ej. su primera compra del periodo).
      esServicio = compaqTipoExacto;
    } else if (esProveedorConocidoEnFrog(sat.nombreEmisor)) {
      // El proveedor ya tiene al menos una recepción registrada en FROG: es un proveedor de mercancía.
      esServicio = false;
    } else {
      // Proveedor que FROG no conoce (ni siquiera es Nota de Crédito/Devolución de uno que sí conoce):
      // se trata como servicio/gasto y se excluye por completo del cuadre. FROG define estrictamente el
      // universo de proveedores de mercancía; no se hacen excepciones aunque el documento sea una NCR.
      esServicio = true;
    }

    if (esServicio) satServicios.push(sat);
    else satMercancia.push(sat);
  }

  const conciliadas: (ItemConciliado & { tipoCoincidencia?: string })[] = [];
  const faltantesERP: ItemFaltanteERP[] = [];
  const sobrantesERP: ItemSobranteERP[] = [];
  const sobrantesCompaq: ItemSobranteCompaq[] = [];
  const envasesAutomaticos: ItemSobranteERP[] = erpDataEnvases.map((erp) => ({
    uuid: erp.uuid,
    proveedor: erp.proveedor,
    rfc: erp.rfc,
    fecha: erp.fecha,
    total: erp.total,
    folio: erp.folio,
    serie: erp.serie,
    documento: erp.documento,
  }));

  let canceladasSATCount = 0;
  let montoCanceladasSAT = 0;
  let pueCount = 0;
  let ppdCount = 0;
  let conciliadasCompaqCount = 0;
  let montoConciliadasCompaq = 0;
  let montoFaltantesCompaq = 0;

  // Estatus/Método de pago se cuentan sobre TODO el SAT (mercancía y servicio), es información
  // descriptiva del archivo completo, independiente de contra qué universo se cruce cada factura.
  for (const sat of satData) {
    if (sat.estatus === 'Cancelado') {
      canceladasSATCount++;
      montoCanceladasSAT += sat.total;
    }
    if (sat.metodoPago === 'PUE') pueCount++;
    else if (sat.metodoPago === 'PPD') ppdCount++;
  }

  for (const sat of satMercancia) {
    const satUuidClean = normalizeText(sat.uuid);
    const satFolioClean = normalizeText(sat.folio || '');
    const satProveedorClean = normalizeText(sat.nombreEmisor);

    // Notas de Crédito (Egreso) y CFDI de Devoluciones/Descuentos/Bonificaciones (Uso CFDI G02):
    // se amarran únicamente por UUID exacto o Importe exacto, nunca por Proveedor+Total con tolerancia
    // amplia ni por Folio parcial, ya que esas reglas laxas pueden confundir un descuento pequeño
    // con una factura grande distinta del mismo proveedor.
    const esDescuentoSAT = Boolean(sat.esNotaCredito || sat.esDevolucionBonificacion);

    // Extracción de los primeros 3 y últimos 3 del UUID del SAT
    const satFirst3 = satUuidClean.length >= 6 ? satUuidClean.slice(0, 3) : '';
    const satLast3 = satUuidClean.length >= 6 ? satUuidClean.slice(-3) : '';
    const satAbbrevCombined = `${satFirst3}${satLast3}`;

    let matchIdx = -1;
    let matchType = '';

    // ========================================================
    // REGLA 1: AMARRE POR UUID (Completo o 3-3)
    // El Folio Fiscal UUID es el identificador oficial único del SAT.
    // ========================================================
    if (satFirst3 && satLast3 && satFirst3.length === 3 && satLast3.length === 3) {
      for (let i = 0; i < erpList.length; i++) {
        if (erpVisited.has(i)) continue;
        const erpItem = erpList[i] as any;
        const erpUuidClean = erpItem.cleanUuid || '';

        if (erpUuidClean.length >= 6) {
          const erpFirst3 = erpUuidClean.slice(0, 3);
          const erpLast3 = erpUuidClean.slice(-3);

          if (erpUuidClean === satUuidClean) {
            matchIdx = i;
            matchType = 'Amarre por UUID Exacto';
            break;
          }

          if (
            (satFirst3 === erpFirst3 && satLast3 === erpLast3 && satUuidClean.length === erpUuidClean.length) ||
            erpUuidClean === satAbbrevCombined
          ) {
            matchIdx = i;
            matchType = `Amarre UUID 3-3 (${satFirst3}-${satLast3})`;
            break;
          }
        }
      }
    }

    // ========================================================
    // REGLA 2: PROVEEDOR + TOTAL EXACTO (Tolerancia ≤ $1.00)
    // Si no hay UUID 3-3, priorizamos coincidencia de Proveedor e Importe Monetario.
    // No aplica a Notas de Crédito / Descuentos (ver REGLA 4, monto exacto).
    // ========================================================
    if (matchIdx === -1 && !esDescuentoSAT && satProveedorClean.length >= 3) {
      for (let i = 0; i < erpList.length; i++) {
        if (erpVisited.has(i)) continue;
        const erpItem = erpList[i] as any;
        const totalDiff = Math.abs(sat.total - erpItem.total);

        if (
          totalDiff <= 1.0 &&
          (satProveedorClean.includes(erpItem.cleanProveedor) || erpItem.cleanProveedor.includes(satProveedorClean))
        ) {
          matchIdx = i;
          matchType = 'Amarre por Proveedor + Total ($)';
          break;
        }
      }
    }

    // ========================================================
    // REGLA 3: REF. FACTURA / FOLIO (CON COINCIDENCIA DE PROVEEDOR E IMPORTE RAZONABLE)
    // Evita falsos positivos de folios parciales con montos dispares ($479k vs $88).
    // No aplica a Notas de Crédito / Descuentos (ver REGLA 4, monto exacto).
    // ========================================================
    if (matchIdx === -1 && !esDescuentoSAT && satFolioClean.length >= 3) {
      for (let i = 0; i < erpList.length; i++) {
        if (erpVisited.has(i)) continue;
        const erpItem = erpList[i] as any;
        const totalDiff = Math.abs(sat.total - erpItem.total);

        const matchFolio =
          (erpItem.cleanRef && (satFolioClean.includes(erpItem.cleanRef) || erpItem.cleanRef.includes(satFolioClean))) ||
          (erpItem.cleanRemision && (satFolioClean.includes(erpItem.cleanRemision) || erpItem.cleanRemision.includes(satFolioClean)));

        const matchProveedor =
          satProveedorClean.length >= 3 &&
          (satProveedorClean.includes(erpItem.cleanProveedor) || erpItem.cleanProveedor.includes(satProveedorClean));

        // Solo amarramos por Folio si el proveedor coincide Y el monto no difiere por cifras desproporcionadas
        if (matchFolio && (matchProveedor || totalDiff <= 50.0)) {
          matchIdx = i;
          matchType = 'Amarre por Ref. Factura / Folio';
          break;
        }
      }
    }

    // ========================================================
    // REGLA 4: IMPORTE TOTAL EXACTO ($0.05 Tolerancia entre mismo Proveedor)
    // ========================================================
    if (matchIdx === -1 && sat.total > 0) {
      for (let i = 0; i < erpList.length; i++) {
        if (erpVisited.has(i)) continue;
        const erpItem = erpList[i] as any;
        const totalDiff = Math.abs(sat.total - erpItem.total);

        if (
          totalDiff <= 0.05 &&
          (satProveedorClean.includes(erpItem.cleanProveedor) || erpItem.cleanProveedor.includes(satProveedorClean))
        ) {
          matchIdx = i;
          matchType = 'Amarre por Importe Total ($)';
          break;
        }
      }
    }

    // ========================================================
    // AMARRE CON CONPAQ (Tercer Origen): Independiente del resultado con FROG.
    // ========================================================
    const compaqMatchResult = matchCompaqForSat(sat, satUuidClean, satProveedorClean, compaqMercancia, compaqVisited);
    let compaqFields: {
      matchCompaq: boolean;
      totalCompaq?: number;
      folioCompaq?: string;
      diferenciaCompaq?: number;
      tipoCoincidenciaCompaq?: string;
      contabilizado?: boolean;
      estadoContable?: string;
      esNotaCreditoCompaq?: boolean;
    };

    if (compaqMatchResult) {
      compaqVisited.add(compaqMatchResult.idx);
      const compaqMatch = compaqMercancia[compaqMatchResult.idx];
      const rawDifCompaq = Math.abs(sat.total - compaqMatch.total);
      compaqFields = {
        matchCompaq: true,
        totalCompaq: compaqMatch.total,
        folioCompaq: compaqMatch.folio,
        diferenciaCompaq: rawDifCompaq <= 0.05 ? 0 : Number(rawDifCompaq.toFixed(2)),
        tipoCoincidenciaCompaq: compaqMatchResult.matchType,
        // "Estado contable info" (columna G del auxiliar CONPAQ): trae el número de póliza cuando la
        // compra ya está contabilizada; viene vacía si CONPAQ aún no la registra en una póliza.
        contabilizado: Boolean(compaqMatch.estadoContable && compaqMatch.estadoContable.trim() !== ''),
        estadoContable: compaqMatch.estadoContable,
        esNotaCreditoCompaq: compaqMatch.esNotaCreditoCompaq,
      };
      conciliadasCompaqCount++;
      montoConciliadasCompaq += sat.total;
    } else {
      compaqFields = { matchCompaq: false };
      montoFaltantesCompaq += sat.total;
    }

    if (matchIdx !== -1) {
      erpVisited.add(matchIdx);
      const erpMatch = erpList[matchIdx];
      const rawDif = Math.abs(sat.total - erpMatch.total);
      const dif = rawDif <= 0.05 ? 0 : Number(rawDif.toFixed(2));

      conciliadas.push({
        uuid: sat.uuid,
        rfcEmisor: sat.rfcEmisor,
        nombreEmisor: sat.nombreEmisor,
        fechaSAT: sat.fecha,
        fechaERP: erpMatch.fecha || sat.fecha,
        totalSAT: sat.total,
        totalERP: erpMatch.total,
        diferencia: dif,
        estatusSAT: sat.estatus,
        metodoPagoSAT: sat.metodoPago,
        tipoCoincidencia: matchType,
        folio: erpMatch.folio || sat.folio,
        documento: erpMatch.documento,
        raw: erpMatch.raw || erpMatch,
        esNotaCredito: sat.esNotaCredito,
        esDevolucionBonificacion: sat.esDevolucionBonificacion,
        esNotaCreditoFROG: (erpMatch as any).esNotaCreditoFROG,
        tipoComprobanteSAT: sat.tipoComprobante,
        usoCFDI: sat.usoCFDI,
        ...compaqFields,
      } as any);
    } else {
      faltantesERP.push({
        uuid: sat.uuid,
        rfcEmisor: sat.rfcEmisor,
        nombreEmisor: sat.nombreEmisor,
        fecha: sat.fecha,
        total: sat.total,
        estatusSAT: sat.estatus,
        metodoPagoSAT: sat.metodoPago,
        folio: sat.folio,
        serie: sat.serie,
        esNotaCredito: sat.esNotaCredito,
        esDevolucionBonificacion: sat.esDevolucionBonificacion,
        tipoComprobanteSAT: sat.tipoComprobante,
        usoCFDI: sat.usoCFDI,
        ...compaqFields,
      });
    }
  }

  for (let i = 0; i < erpList.length; i++) {
    if (!erpVisited.has(i)) {
      const erp = erpList[i] as any;
      const posibleAmarreSAT = encontrarPosibleAmarreSAT(
        erp.total,
        erp.cleanProveedor || normalizeText(erp.proveedor),
        faltantesERP
      );

      sobrantesERP.push({
        uuid: erp.uuid,
        proveedor: erp.proveedor,
        rfc: erp.rfc,
        fecha: erp.fecha,
        total: erp.total,
        folio: erp.folio,
        serie: erp.serie,
        documento: erp.documento,
        raw: erp.raw || erp,
        esNotaCreditoFROG: erp.esNotaCreditoFROG,
        posibleAmarreSAT,
      } as any);
    }
  }

  for (let i = 0; i < compaqMercancia.length; i++) {
    if (!compaqVisited.has(i)) {
      const c = compaqMercancia[i];
      sobrantesCompaq.push({
        uuid: c.uuid,
        razonSocial: c.razonSocial,
        fecha: c.fecha,
        total: c.total,
        folio: c.folio,
        serie: c.serie,
        referencia: c.referencia,
        esNotaCreditoCompaq: c.esNotaCreditoCompaq,
      });
    }
  }

  // ========================================================
  // PROVEEDORES DE SERVICIO (CONPAQ tipo "G"): jamás se cruzan contra FROG, solo se amarran contra
  // el propio universo de Servicio de CONPAQ, y únicamente por UUID exacto (el monto en CONPAQ suele
  // corresponder al mismo documento, no a una recepción de mercancía comparable con tolerancia laxa).
  // ========================================================
  const serviciosProveedor: ItemServicioProveedor[] = [];
  let serviciosConciliadosCount = 0;
  let montoServiciosConciliados = 0;

  for (const sat of satServicios) {
    const satUuidClean = normalizeText(sat.uuid);
    let matchIdx = -1;

    if (satUuidClean.length >= 6) {
      for (let i = 0; i < compaqServicios.length; i++) {
        if (compaqServiciosVisited.has(i)) continue;
        const c = compaqServicios[i];
        if (c.cleanUuid && c.cleanUuid.length >= 6 && c.cleanUuid === satUuidClean) {
          matchIdx = i;
          break;
        }
      }
    }

    if (matchIdx !== -1) {
      compaqServiciosVisited.add(matchIdx);
      const match = compaqServicios[matchIdx];
      const rawDif = Math.abs(sat.total - match.total);
      serviciosProveedor.push({
        uuid: sat.uuid,
        rfcEmisor: sat.rfcEmisor,
        nombreEmisor: sat.nombreEmisor,
        fechaSAT: sat.fecha,
        totalSAT: sat.total,
        estatusSAT: sat.estatus,
        metodoPagoSAT: sat.metodoPago,
        matchCompaqServicio: true,
        totalCompaqServicio: match.total,
        folioCompaqServicio: match.folio,
        diferenciaCompaqServicio: rawDif <= 0.05 ? 0 : Number(rawDif.toFixed(2)),
        esNotaCredito: sat.esNotaCredito,
        esDevolucionBonificacion: sat.esDevolucionBonificacion,
        tipoComprobanteSAT: sat.tipoComprobante,
        usoCFDI: sat.usoCFDI,
      });
      serviciosConciliadosCount++;
      montoServiciosConciliados += sat.total;
    } else {
      serviciosProveedor.push({
        uuid: sat.uuid,
        rfcEmisor: sat.rfcEmisor,
        nombreEmisor: sat.nombreEmisor,
        fechaSAT: sat.fecha,
        totalSAT: sat.total,
        estatusSAT: sat.estatus,
        metodoPagoSAT: sat.metodoPago,
        matchCompaqServicio: false,
        esNotaCredito: sat.esNotaCredito,
        esDevolucionBonificacion: sat.esDevolucionBonificacion,
        tipoComprobanteSAT: sat.tipoComprobante,
        usoCFDI: sat.usoCFDI,
      });
    }
  }

  serviciosProveedor.sort((a, b) => b.totalSAT - a.totalSAT);

  // Identificar Proveedores Habituales (aquellos que concilian o existen en el ERP)
  const proveedoresHabitualesSet = new Set<string>();
  for (const item of conciliadas) {
    if (item.rfcEmisor) proveedoresHabitualesSet.add(normalizeText(item.rfcEmisor));
    if (item.nombreEmisor) proveedoresHabitualesSet.add(normalizeText(item.nombreEmisor));
  }
  for (const erp of erpData) {
    if (erp.rfc) proveedoresHabitualesSet.add(normalizeText(erp.rfc));
    if (erp.proveedor) proveedoresHabitualesSet.add(normalizeText(erp.proveedor));
  }

  for (const f of faltantesERP) {
    const cleanRfc = normalizeText(f.rfcEmisor);
    const cleanNombre = normalizeText(f.nombreEmisor);
    const match =
      (cleanRfc && proveedoresHabitualesSet.has(cleanRfc)) ||
      (cleanNombre && proveedoresHabitualesSet.has(cleanNombre)) ||
      Array.from(proveedoresHabitualesSet).some(
        (p) => p.length >= 4 && (cleanNombre.includes(p) || p.includes(cleanNombre))
      );
    f.esProveedorHabitual = Boolean(match);
  }

  // Ordenar de mayor a menor importe / diferencia
  faltantesERP.sort((a, b) => b.total - a.total);
  sobrantesERP.sort((a, b) => b.total - a.total);
  sobrantesCompaq.sort((a, b) => b.total - a.total);
  envasesAutomaticos.sort((a, b) => b.total - a.total);
  conciliadas.sort((a, b) => {
    if (b.diferencia !== a.diferencia) {
      return b.diferencia - a.diferencia;
    }
    return b.totalSAT - a.totalSAT;
  });

  const montoTotalSAT = satMercancia.reduce((acc, i) => acc + i.total, 0);
  const montoTotalERP = erpList.reduce((acc, i) => acc + i.total, 0);
  const montoEnvasesAutomaticos = erpDataEnvases.reduce((acc, i) => acc + i.total, 0);
  const montoTotalCompaq = compaqMercancia.reduce((acc, i) => acc + i.total, 0);
  const montoServicios = satServicios.reduce((acc, i) => acc + i.total, 0);
  const montoConciliadas = conciliadas.reduce((acc, i) => acc + i.totalSAT, 0);
  const montoFaltantesERP = faltantesERP.reduce((acc, i) => acc + i.total, 0);
  const montoSobrantesERP = sobrantesERP.reduce((acc, i) => acc + i.total, 0);
  const montoSobrantesCompaq = sobrantesCompaq.reduce((acc, i) => acc + i.total, 0);

  const faltantesHabituales = faltantesERP.filter((f) => f.esProveedorHabitual);
  const faltantesERPCountHabituales = faltantesHabituales.length;
  const montoFaltantesERPHabituales = faltantesHabituales.reduce((acc, i) => acc + i.total, 0);

  const resumenFiscal = computeResumenFiscal(satUniversoFiscal ?? satData);

  // Cuadre por fuente (neto = facturas - notas de crédito) sobre el mismo universo de mercancía que se cruza.
  const acumulaFuente = <T,>(items: T[], total: (i: T) => number, esNC: (i: T) => boolean): CuadreFuente => {
    let facturas = 0, montoFacturas = 0, ncCount = 0, montoNC = 0;
    for (const i of items) {
      if (esNC(i)) { ncCount++; montoNC += Math.abs(total(i)); }
      else { facturas++; montoFacturas += total(i); }
    }
    return {
      documentos: items.length, facturas, ncCount,
      montoFacturas: Number(montoFacturas.toFixed(2)),
      montoNC: Number(montoNC.toFixed(2)),
      neto: Number((montoFacturas - montoNC).toFixed(2)),
    };
  };
  const cuadreFuentes: CuadreFuentes = {
    sat: acumulaFuente(satMercancia.filter((s) => s.estatus !== 'Cancelado'), (i) => i.total, (i) => Boolean(i.esNotaCredito || i.esDevolucionBonificacion)),
    frog: acumulaFuente(erpList, (i) => i.total, (i) => Boolean((i as any).esNotaCreditoFROG)),
    compaq: acumulaFuente(compaqMercancia, (i) => i.total, (i) => Boolean(i.esNotaCreditoCompaq)),
  };

  const metricas: MetricasConciliacion = {
    totalSAT: satMercancia.length,
    montoTotalSAT,
    totalERP: erpList.length,
    montoTotalERP,
    conciliadasCount: conciliadas.length,
    montoConciliadas,
    faltantesERPCount: faltantesERP.length,
    montoFaltantesERP,
    faltantesERPCountHabituales,
    montoFaltantesERPHabituales,
    sobrantesERPCount: sobrantesERP.length,
    montoSobrantesERP,
    canceladasSATCount,
    montoCanceladasSAT,
    pueCount,
    ppdCount,
    diferenciaTotalMonto: Number(Math.abs(montoTotalSAT - montoTotalERP).toFixed(2)),
    envasesAutomaticosCount: envasesAutomaticos.length,
    montoEnvasesAutomaticos,
    totalCompaq: compaqMercancia.length,
    montoTotalCompaq,
    conciliadasCompaqCount,
    montoConciliadasCompaq,
    faltantesCompaqCount: satMercancia.length - conciliadasCompaqCount,
    montoFaltantesCompaq,
    sobrantesCompaqCount: sobrantesCompaq.length,
    montoSobrantesCompaq,
    serviciosCount: satServicios.length,
    montoServicios,
    serviciosConciliadosCount,
    montoServiciosConciliados,
    montoBrutoFiscal: resumenFiscal.montoBrutoFiscal,
    montoNCRFiscal: resumenFiscal.montoNCRFiscal,
    countNCRFiscal: resumenFiscal.countNCRFiscal,
    montoNetoFiscal: resumenFiscal.montoNetoFiscal,
    subtotalNetoFiscal: resumenFiscal.subtotalNetoFiscal,
    ivaAcreditableNetoFiscal: resumenFiscal.ivaAcreditableNetoFiscal,
    ivaOchoNetoFiscal: resumenFiscal.ivaOchoNetoFiscal,
    ivaTotalAcreditableNetoFiscal: resumenFiscal.ivaTotalAcreditableNetoFiscal,
  };

  return {
    conciliadas,
    faltantesERP,
    sobrantesERP,
    serviciosProveedor,
    sobrantesCompaq,
    envasesAutomaticos,
    metricas,
    resumenMensual: resumenFiscal.resumenMensual,
    cuadreFuentes,
  };
}
