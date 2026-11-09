import * as XLSX from 'xlsx';

/**
 * Análisis de cartas invitación / requerimientos del SAT sobre IVA (ej. "Valor de Actos o Actividades
 * Pagados a la tasa del 16%"). Trabaja sobre los Excel de CFDI que se descargan del SAT
 * (emitidas, recibidas y complementos de pago) y NO inventa datos: lo que no se puede probar con los
 * archivos cargados se reporta como "no concluyente" o "pendiente".
 */

export type Fila = Record<string, unknown>;

export async function leerExcelCfdi(file: File): Promise<Fila[]> {
  const buf = await file.arrayBuffer();
  const wb = XLSX.read(buf, { type: 'array' });
  const ws = wb.Sheets[wb.SheetNames[0]];
  return XLSX.utils.sheet_to_json<Fila>(ws, { defval: '' });
}

const num = (v: unknown): number => {
  if (typeof v === 'number') return Number.isFinite(v) ? v : 0;
  const n = parseFloat(String(v ?? '').replace(/[^0-9.-]/g, ''));
  return Number.isFinite(n) ? n : 0;
};
const txt = (v: unknown) => String(v ?? '').trim();
const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

const mesDe = (f: Fila): string => {
  const y = txt(f['Año']);
  const m = txt(f['Mes']);
  if (y && m) return `${y}-${m.padStart(2, '0')}`;
  const fe = txt(f['Fecha Emision']); // dd/mm/yyyy
  const p = fe.split('/');
  return p.length === 3 ? `${p[2]}-${p[1].padStart(2, '0')}` : '';
};
const mesPago = (f: Fila) => txt(f['FechaPago']).slice(0, 7);
const metodoDe = (f: Fila) => txt(f['Metodo de Pago']).slice(0, 3).toUpperCase();
const uuidsDe = (v: unknown) =>
  txt(v)
    .split('|')
    .map((u) => u.trim().toUpperCase())
    .filter(Boolean);

export interface ParametrosRequerimiento {
  periodo: string; // 'YYYY-MM'
  declarado: number; // Valor de actos pagados a tasa 16% manifestado en la declaración
  rfc: string;
}

export interface DatosRequerimiento {
  emitidas: Fila[];
  recibidas: Fila[];
  pagosRecibidos: Fila[];
  pagosEmitidos: Fila[]; // complementos de pago que PARAL emitió por sus cobros (opcional pero clave)
  // Facturas emitidas en meses anteriores: permiten calcular con exactitud la base al 16% de la cobranza de PPD viejas.
  emitidasPrevias?: Fila[];
}

export interface Escenario {
  id: string;
  nombre: string;
  descripcion: string;
  valor: number | null; // null = no calculable con los archivos cargados
  diferencia: number | null; // declarado − valor
}

export interface Hallazgo {
  nivel: 'ok' | 'alerta' | 'critico' | 'info';
  titulo: string;
  detalle: string;
}

export interface FacturaPPD {
  fecha: string;
  serie: string;
  folio: string;
  uuid: string;
  receptor: string;
  base16: number;
  total: number;
}

export interface RepDetalle {
  fechaPago: string;
  fechaEmision: string;
  uuid: string;
  receptor: string;
  monto: number;
  facturasRelacionadas: number;
  base16: number;
  tipoBase: 'exacta' | 'estimada';
}

export type Veredicto = 'sustentado' | 'no_sustentado' | 'no_concluyente';

export interface AnalisisRequerimiento {
  parametros: ParametrosRequerimiento;
  emitidas: {
    documentos: number;
    fueraDePeriodo: number;
    pue: { n: number; base16: number; iva16: number; total: number };
    ppd: { n: number; base16: number; iva16: number; total: number };
    nc: { n: number; base16: number; iva16: number; total: number };
    traslados: number;
    tasa8: { n: number; base8: number; iva8: number };
    sinIva: { n: number; neto: number };
    pueFormaPorDefinir: { n: number; total: number };
    publicoGeneral: { n: number; base16: number };
    cancelados: number;
    duplicados: number;
  };
  repEmitidos: {
    cargados: boolean;
    n: number;
    monto: number; // total cobrado según los REP del periodo
    base16Estimada: number; // total (exacta + estimada)
    factor16: number; // proporción base 16% / total aplicada a la parte estimada
    montoExacto: number; // cobranza ligada a facturas PPD cuyo CFDI sí se tiene (base calculada con su composición real)
    baseExacta: number;
    montoEstimado: number; // cobranza ligada a facturas que NO se tienen (meses anteriores)
    baseEstimadaParte: number;
    flujoMaximo: number; // PUE neto + cobranza si TODAS las facturas no cargadas fueran 100% a tasa 16%
    factorNecesario: number | null; // % de base 16 que tendría que tener la cobranza no cargada para sustentar lo declarado
    previasCargadas: boolean;
    fueraDeMes: { n: number; monto: number }; // REP emitidos en el mes con fecha de pago de otro mes
  };
  repDetalle: RepDetalle[];
  escenarios: Escenario[];
  // Cobranza de PPD que habría sido necesaria para sustentar lo declarado
  requerido: {
    base16: number; // declarado − (PUE − NC)
    conIva: number; // aproximado (×1.16)
    maxPpdDelMes: number; // base 16% de las PPD emitidas en el periodo
    excedeElMes: number; // lo que tendría que venir de PPD de meses anteriores (0 si alcanza)
  };
  acreditable: {
    pueIva16: number;
    pueIva8: number;
    ncIva16: number;
    retencionIva: number;
    ppdPagadoIdentificado: number; // IVA de PPD pagadas en el mes cuyas facturas están en el archivo
    pagosNoIdentificados: number; // monto de REP cuyas facturas no están cargadas
    ppdEstimadoNoIdentificado: number; // estimación sobre ese monto (tasa promedio PPD recibidas)
    pagosDelMes: number;
    pagosFacturasMesesPrevios: number;
  };
  hallazgos: Hallazgo[];
  veredicto: Veredicto;
  veredictoTexto: string;
  ppdEmitidas: FacturaPPD[];
}

const a_factorNecesario = (declarado: number, pueNeto: number, baseExacta: number, montoEstimado: number) =>
  montoEstimado > 0 ? Math.max(0, (declarado - pueNeto - baseExacta) / montoEstimado) : 0;

const VACIO = () => ({ n: 0, base16: 0, iva16: 0, total: 0 });

export function analizarRequerimiento(datos: DatosRequerimiento, params: ParametrosRequerimiento): AnalisisRequerimiento {
  const { periodo, declarado } = params;

  // ---------------- EMITIDAS ----------------
  const pue = VACIO();
  const ppd = VACIO();
  const nc = VACIO();
  let traslados = 0, fueraDePeriodo = 0, cancelados = 0, duplicados = 0;
  const tasa8 = { n: 0, base8: 0, iva8: 0 };
  const sinIva = { n: 0, neto: 0 };
  const pueFormaPorDefinir = { n: 0, total: 0 };
  const publicoGeneral = { n: 0, base16: 0 };
  const vistos = new Set<string>();
  const ppdEmitidas: FacturaPPD[] = [];

  for (const f of datos.emitidas) {
    if (txt(f['Estado SAT']).toLowerCase() === 'cancelado') { cancelados++; continue; }
    const uuid = txt(f['UUID']).toUpperCase();
    if (uuid) {
      if (vistos.has(uuid)) { duplicados++; continue; }
      vistos.add(uuid);
    }
    if (mesDe(f) !== periodo) { fueraDePeriodo++; continue; }

    const tipo = txt(f['TipoComprobante']).toUpperCase();
    if (tipo === 'T') { traslados++; continue; }
    if (tipo !== 'I' && tipo !== 'E') continue;

    const iva16 = num(f['IVA 16%']);
    const iva8 = num(f['IVA 8%']);
    const base16 = iva16 / 0.16; // base gravada al 16% implícita en el IVA trasladado del CFDI
    const total = num(f['Total']);
    const metodo = metodoDe(f);

    if (tipo === 'E') {
      nc.n++; nc.base16 += base16; nc.iva16 += iva16; nc.total += total;
      continue;
    }

    const bucket = metodo === 'PPD' ? ppd : pue;
    bucket.n++; bucket.base16 += base16; bucket.iva16 += iva16; bucket.total += total;

    if (metodo === 'PPD') {
      ppdEmitidas.push({
        fecha: txt(f['Fecha Emision']), serie: txt(f['Serie']), folio: txt(f['Folio']), uuid,
        receptor: txt(f['Nombre Receptor']), base16: r2(base16), total,
      });
    }
    if (iva8 > 0) { tasa8.n++; tasa8.iva8 += iva8; tasa8.base8 += iva8 / 0.08; }
    if (iva16 === 0 && iva8 === 0) {
      sinIva.n++; sinIva.neto += num(f['SubTotal']) - num(f['Descuento']);
    }
    if (metodo === 'PUE' && txt(f['FormaDePago']).startsWith('99')) {
      pueFormaPorDefinir.n++; pueFormaPorDefinir.total += total;
    }
    if (txt(f['RFC Receptor']) === 'XAXX010101000') { publicoGeneral.n++; publicoGeneral.base16 += base16; }
  }

  // ---------------- REP EMITIDOS (cobranza de PPD) ----------------
  const totalPpdEmitidoMes = ppd.total;
  const factor16 = totalPpdEmitidoMes > 0 ? ppd.base16 / totalPpdEmitidoMes : 1 / 1.16;

  // Composición real (base 16% / total) de cada factura PPD conocida: las del mes y, si se cargaron, las de meses anteriores.
  const previas = datos.emitidasPrevias ?? [];
  const ppdConocidas = new Map<string, { base: number; total: number }>();
  for (const f of [...datos.emitidas, ...previas]) {
    if (txt(f['Estado SAT']).toLowerCase() === 'cancelado') continue;
    if (txt(f['TipoComprobante']).toUpperCase() !== 'I' || metodoDe(f) !== 'PPD') continue;
    ppdConocidas.set(txt(f['UUID']).toUpperCase(), { base: num(f['IVA 16%']) / 0.16, total: num(f['Total']) });
  }

  const repDetalle: RepDetalle[] = [];
  let repN = 0, repMonto = 0, montoExacto = 0, baseExacta = 0, montoEstimado = 0, fueraN = 0, fueraMonto = 0;
  for (const f of datos.pagosEmitidos) {
    if (txt(f['Estado SAT']).toLowerCase() === 'cancelado') continue;
    if (mesPago(f) !== periodo) { fueraN++; fueraMonto += num(f['Monto']); continue; }
    const monto = num(f['Monto']);
    repN++; repMonto += monto;
    const rel = uuidsDe(f['UUIDRel']);
    const conocidas = rel.filter((u) => ppdConocidas.has(u));
    if (rel.length > 0 && conocidas.length === rel.length) {
      const sb = conocidas.reduce((a, u) => a + ppdConocidas.get(u)!.base, 0);
      const st = conocidas.reduce((a, u) => a + ppdConocidas.get(u)!.total, 0);
      const b = st > 0 ? monto * (sb / st) : 0;
      montoExacto += monto;
      baseExacta += b;
      repDetalle.push({ fechaPago: txt(f['FechaPago']).slice(0, 10), fechaEmision: txt(f['Fecha Emision']), uuid: txt(f['UUID']), receptor: txt(f['Nombre Receptor']), monto, facturasRelacionadas: rel.length, base16: r2(b), tipoBase: 'exacta' });
    } else {
      montoEstimado += monto;
      repDetalle.push({ fechaPago: txt(f['FechaPago']).slice(0, 10), fechaEmision: txt(f['Fecha Emision']), uuid: txt(f['UUID']), receptor: txt(f['Nombre Receptor']), monto, facturasRelacionadas: rel.length, base16: r2(monto * factor16), tipoBase: 'estimada' });
    }
  }
  const repCargados = datos.pagosEmitidos.length > 0;
  const baseEstimadaParte = montoEstimado * factor16;
  const repBase = baseExacta + baseEstimadaParte;

  // ---------------- ESCENARIOS ----------------
  const pueNeto = pue.base16 - nc.base16;
  const dif = (v: number | null) => (v === null ? null : r2(declarado - v));
  const escenarios: Escenario[] = [
    {
      id: 'devengado',
      nombre: 'Todo lo emitido (PUE + PPD)',
      descripcion: 'Base al 16% de todas las facturas del mes, aunque no se hayan cobrado. No es la base de flujo de efectivo.',
      valor: r2(pue.base16 + ppd.base16),
      diferencia: dif(r2(pue.base16 + ppd.base16)),
    },
    {
      id: 'devengado_neto',
      nombre: 'Todo lo emitido, neto de notas de crédito',
      descripcion: 'Igual que el anterior restando las notas de crédito (Egreso) del mes.',
      valor: r2(pue.base16 + ppd.base16 - nc.base16),
      diferencia: dif(r2(pue.base16 + ppd.base16 - nc.base16)),
    },
    {
      id: 'pue_neto',
      nombre: 'Solo PUE, neto de notas de crédito',
      descripcion: 'Lo cobrado al emitir (pago en una sola exhibición). Es el piso que el SAT ve sin ningún complemento de pago.',
      valor: r2(pueNeto),
      diferencia: dif(r2(pueNeto)),
    },
    {
      id: 'flujo',
      nombre: 'Flujo de efectivo: PUE + cobranza de PPD (REP)',
      descripcion: repCargados
        ? 'PUE neto de notas de crédito más la base de los complementos de pago emitidos con fecha de pago en el mes (estimada con la proporción 16% de tus PPD).'
        : 'Requiere el Excel de complementos de pago EMITIDOS por PARAL en el mes. No se cargó, por eso no se puede calcular.',
      valor: repCargados ? r2(pueNeto + repBase) : null,
      diferencia: repCargados ? dif(r2(pueNeto + repBase)) : null,
    },
  ];

  const requeridoBase = Math.max(0, r2(declarado - pueNeto));
  const requerido = {
    base16: requeridoBase,
    conIva: r2(requeridoBase * 1.16),
    maxPpdDelMes: r2(ppd.base16),
    excedeElMes: Math.max(0, r2(requeridoBase - ppd.base16)),
  };

  // ---------------- IVA ACREDITABLE (recibidas) ----------------
  let pueIva16 = 0, pueIva8 = 0, ncIva16 = 0, retencionIva = 0;
  const facturasPpd = new Map<string, { iva: number; total: number }>();
  const ppdRecibidas = { iva: 0, total: 0 };
  for (const f of datos.recibidas) {
    if (txt(f['Estado SAT']).toLowerCase() === 'cancelado') continue;
    if (txt(f['RFC Emisor']).toUpperCase() === params.rfc.toUpperCase()) continue; // traslados propios
    const tipo = txt(f['TipoComprobante']).toUpperCase();
    const metodo = metodoDe(f);
    const iva = num(f['IVA 16%']) + num(f['IVA 8%']);
    if (tipo === 'E') { ncIva16 += num(f['IVA 16%']); continue; }
    if (tipo !== 'I') continue;
    retencionIva += num(f['Retenido IVA']);
    if (metodo === 'PUE') {
      if (mesDe(f) === periodo) { pueIva16 += num(f['IVA 16%']); pueIva8 += num(f['IVA 8%']); }
    } else if (metodo === 'PPD') {
      facturasPpd.set(txt(f['UUID']).toUpperCase(), { iva, total: num(f['Total']) });
      ppdRecibidas.iva += iva; ppdRecibidas.total += num(f['Total']);
    }
  }

  let ppdIdentificado = 0, noIdentificado = 0, pagosDelMes = 0, previos = 0;
  for (const f of datos.pagosRecibidos) {
    if (txt(f['Estado SAT']).toLowerCase() === 'cancelado') continue;
    if (mesPago(f) !== periodo) continue;
    const monto = num(f['Monto']);
    pagosDelMes += monto;
    const rel = uuidsDe(f['UUIDRel']);
    const conocidas = rel.filter((u) => facturasPpd.has(u));
    if (rel.length > 0 && conocidas.length === rel.length) {
      const totalFacturas = conocidas.reduce((a, u) => a + facturasPpd.get(u)!.total, 0);
      const ivaFacturas = conocidas.reduce((a, u) => a + facturasPpd.get(u)!.iva, 0);
      ppdIdentificado += totalFacturas > 0 ? ivaFacturas * Math.min(1, monto / totalFacturas) : 0;
    } else {
      noIdentificado += monto;
      previos += rel.length - conocidas.length;
    }
  }
  const tasaPpd = ppdRecibidas.total > 0 ? ppdRecibidas.iva / ppdRecibidas.total : 0;

  // ---------------- HALLAZGOS ----------------
  const hallazgos: Hallazgo[] = [];
  const exceso = r2(declarado - (pue.base16 + ppd.base16));
  hallazgos.push(
    exceso > 0
      ? {
          nivel: repCargados ? 'alerta' : 'critico',
          titulo: 'Lo declarado es mayor que TODO lo que emitiste en el mes',
          detalle: `Aun sumando todas las facturas emitidas (PUE + PPD) la base al 16% es ${fmt(pue.base16 + ppd.base16)}; declaraste ${fmt(declarado)} (${fmt(exceso)} de más). Solo se puede sustentar con cobranza de facturas PPD de meses anteriores (complementos de pago) u otros ingresos con CFDI fuera de este archivo.`,
        }
      : {
          nivel: 'ok',
          titulo: 'Lo declarado cabe dentro de lo emitido en el mes',
          detalle: `La base total emitida (${fmt(pue.base16 + ppd.base16)}) cubre lo declarado (${fmt(declarado)}).`,
        },
  );
  if (Math.abs(declarado % 100000) < 0.005) {
    hallazgos.push({
      nivel: 'alerta',
      titulo: 'La cifra declarada es un número redondo',
      detalle: `${fmt(declarado)} termina en ceros: sugiere una estimación y no una suma de CFDI. El SAT puede preguntar por la integración; conviene tener el papel de trabajo con la suma real.`,
    });
  }
  if (!repCargados) {
    hallazgos.push({
      nivel: 'critico',
      titulo: 'Falta el archivo clave: complementos de pago EMITIDOS por tu empresa',
      detalle: `El SAT toma como "pagado" lo cobrado: PUE al emitir y las PPD hasta que emites el complemento de pago. Sin ese Excel no se puede probar la cobranza. El archivo "Recibidas_Pagos" que cargaste son pagos que TÚ hiciste a proveedores: sirve para IVA acreditable, no para el valor de actos al 16%.`,
    });
  }
  if (repCargados) {
    hallazgos.push({
      nivel: 'info',
      titulo: `Cobranza del mes: ${fmt(repMonto)} en ${repN} complementos de pago`,
      detalle: `${fmt(montoExacto)} están ligados a facturas PPD cuyo CFDI sí tienes (base al 16% calculada con su composición real: ${fmt(baseExacta)}). ` +
        `${fmt(montoEstimado)} corresponden a facturas de meses anteriores que no están cargadas; su base al 16% se estimó con la proporción de tus PPD de julio (${(factor16 * 100).toFixed(1)}%).`,
    });
    if (montoEstimado > 0 && previas.length === 0) {
      hallazgos.push({
        nivel: 'alerta',
        titulo: 'Para dejar el cálculo exacto faltan las facturas emitidas de meses anteriores',
        detalle: `Hay ${fmt(montoEstimado)} de cobranza ligada a facturas PPD de meses anteriores. Descarga del SAT tus facturas EMITIDAS de esos meses y cárgalas en la tarjeta "Facturas emitidas de meses anteriores": con su composición real (16% / 8% / 0%) la base deja de ser una estimación.`,
      });
    }
    if (fueraN > 0) {
      hallazgos.push({
        nivel: 'alerta',
        titulo: `${fueraN} complementos de pago emitidos en el mes con fecha de pago de otro mes (${fmt(fueraMonto)})`,
        detalle: 'No se contaron como cobranza del periodo porque el pago es de otro mes. Si el SAT los toma por su fecha de emisión en lugar de la de pago, cambiaría la cifra; confírmalo con tu asesor.',
      });
    }
    hallazgos.push({
      nivel: 'alerta',
      titulo: 'Faltan los complementos de pago emitidos EN AGOSTO por cobros de julio',
      detalle: 'Un complemento de pago se emite en los primeros días del mes siguiente al cobro. El archivo cargado solo trae los emitidos en julio, así que la cobranza de los últimos días de julio puede estar en los emitidos de agosto. Descarga "Emitidas → Pagos" de agosto de 2026 y cárgalo junto con el de julio.',
    });
  }
  if (ppd.n > 0) {
    hallazgos.push({
      nivel: 'alerta',
      titulo: `${ppd.n.toLocaleString('es-MX')} facturas PPD emitidas en el mes (${fmt(ppd.base16)} de base al 16%)`,
      detalle: 'Una PPD causa IVA hasta que se cobra. Si en la declaración se incluyeron completas aunque no estuvieran cobradas, el valor declarado quedaría por encima de lo que el SAT ve.',
    });
  }
  if (tasa8.n > 0) {
    hallazgos.push({
      nivel: 'alerta',
      titulo: `${tasa8.n.toLocaleString('es-MX')} facturas con IVA al 8% (base ${fmt(tasa8.base8)})`,
      detalle: 'Esas operaciones van en el renglón de tasa 8%, no en el de 16%. Verifica que no se hayan sumado al valor declarado al 16%.',
    });
  }
  if (pueFormaPorDefinir.n > 0) {
    hallazgos.push({
      nivel: 'alerta',
      titulo: `${pueFormaPorDefinir.n} facturas PUE con forma de pago "99 Por definir"`,
      detalle: `Total ${fmt(pueFormaPorDefinir.total)}. Una PUE debería llevar una forma de pago real; el SAT puede no tomarlas como cobradas. Revísalas o corrige el CFDI.`,
    });
  }
  if (publicoGeneral.n > 0) {
    hallazgos.push({
      nivel: 'info',
      titulo: `${publicoGeneral.n} facturas a público en general (${fmt(publicoGeneral.base16)} de base al 16%)`,
      detalle: 'Forman parte de la base; ten a la mano su soporte (corte de caja / ventas de mostrador) por si lo piden.',
    });
  }
  if (sinIva.n > 0) {
    hallazgos.push({
      nivel: 'info',
      titulo: `${sinIva.n} facturas sin IVA trasladado (tasa 0% / exentas) por ${fmt(sinIva.neto)}`,
      detalle: 'No forman parte del 16%. Van en los renglones de tasa 0% / exento de la declaración.',
    });
  }
  if (duplicados > 0) {
    hallazgos.push({ nivel: 'alerta', titulo: `${duplicados} UUID duplicados`, detalle: 'Se contaron una sola vez.' });
  }
  if (fueraDePeriodo > 0) {
    hallazgos.push({ nivel: 'info', titulo: `${fueraDePeriodo} CFDI fuera del periodo ${periodo}`, detalle: 'No se incluyeron en el análisis.' });
  }

  // ---------------- VEREDICTO ----------------
  let veredicto: Veredicto;
  let veredictoTexto: string;
  if (!repCargados) {
    veredicto = 'no_concluyente';
    veredictoTexto =
      `Con estos archivos NO se puede afirmar que la declaración sea correcta ni incorrecta. ` +
      `Para llegar a ${fmt(declarado)}, la cobranza de PPD (base al 16%) tendría que haber sido de al menos ${fmt(requerido.base16)} ` +
      `(≈ ${fmt(requerido.conIva)} con IVA)` +
      (requerido.excedeElMes > 0
        ? `, y como en el mes solo se emitieron ${fmt(requerido.maxPpdDelMes)} de PPD, al menos ${fmt(requerido.excedeElMes)} tendrían que venir de facturas de meses anteriores cobradas en julio. `
        : '. ') +
      `Carga los complementos de pago emitidos para confirmarlo.`;
  } else {
    const flujo = pueNeto + repBase;
    const tol = Math.max(1000, declarado * 0.005);
    const completo = previas.length > 0 || montoEstimado === 0;
    if (Math.abs(declarado - flujo) <= tol) {
      veredicto = 'sustentado';
      veredictoTexto = `Lo declarado (${fmt(declarado)}) coincide con el flujo de efectivo calculado (${fmt(flujo)}) dentro de la tolerancia (${fmt(tol)}).`;
    } else if (declarado < flujo) {
      veredicto = 'no_sustentado';
      veredictoTexto = `Lo declarado (${fmt(declarado)}) es MENOR que el flujo de efectivo calculado (${fmt(flujo)}) por ${fmt(flujo - declarado)}: hay riesgo de omisión. Revisa antes de responder.`;
    } else if (!completo && declarado <= pueNeto + baseExacta + montoEstimado / 1.16 + tol) {
      veredicto = 'no_concluyente';
      veredictoTexto =
        `Con la cobranza actual el flujo calculado es ${fmt(flujo)} (${fmt(declarado - flujo)} menos que lo declarado). Aún no es definitivo porque ${fmt(montoEstimado)} de cobranza ` +
        `corresponde a facturas de meses anteriores que no están cargadas. Lo declarado solo se sostiene si esas facturas tenían, en promedio, al menos ` +
        `${((a_factorNecesario(declarado, pueNeto, baseExacta, montoEstimado)) * 100).toFixed(1)}% de base al 16% (las PPD de julio tuvieron ${(factor16 * 100).toFixed(1)}%). ` +
        `Carga las facturas emitidas de esos meses y los complementos de agosto para confirmarlo.`;
    } else {
      veredicto = 'no_sustentado';
      veredictoTexto =
        `Lo declarado (${fmt(declarado)}) EXCEDE el flujo de efectivo calculado (${fmt(flujo)}) por ${fmt(declarado - flujo)}` +
        (completo ? '. ' : `, y aun si toda la cobranza de meses anteriores fuera 100% a tasa 16% el máximo sería ${fmt(pueNeto + baseExacta + montoEstimado / 1.16)}. `) +
        `Probablemente se incluyeron facturas PPD no cobradas: procede revisar una declaración complementaria.`;
    }
  }

  return {
    parametros: params,
    emitidas: {
      documentos: pue.n + ppd.n + nc.n,
      fueraDePeriodo,
      pue: roundAll(pue), ppd: roundAll(ppd), nc: roundAll(nc),
      traslados, tasa8: { n: tasa8.n, base8: r2(tasa8.base8), iva8: r2(tasa8.iva8) },
      sinIva: { n: sinIva.n, neto: r2(sinIva.neto) },
      pueFormaPorDefinir: { n: pueFormaPorDefinir.n, total: r2(pueFormaPorDefinir.total) },
      publicoGeneral: { n: publicoGeneral.n, base16: r2(publicoGeneral.base16) },
      cancelados, duplicados,
    },
    repEmitidos: {
      cargados: repCargados, n: repN, monto: r2(repMonto), base16Estimada: r2(repBase), factor16,
      montoExacto: r2(montoExacto), baseExacta: r2(baseExacta), montoEstimado: r2(montoEstimado), baseEstimadaParte: r2(baseEstimadaParte),
      flujoMaximo: r2(pueNeto + baseExacta + montoEstimado / 1.16),
      factorNecesario: montoEstimado > 0 ? Math.max(0, (declarado - pueNeto - baseExacta) / montoEstimado) : null,
      previasCargadas: previas.length > 0,
      fueraDeMes: { n: fueraN, monto: r2(fueraMonto) },
    },
    repDetalle,
    escenarios,
    requerido,
    acreditable: {
      pueIva16: r2(pueIva16), pueIva8: r2(pueIva8), ncIva16: r2(ncIva16), retencionIva: r2(retencionIva),
      ppdPagadoIdentificado: r2(ppdIdentificado), pagosNoIdentificados: r2(noIdentificado),
      ppdEstimadoNoIdentificado: r2(noIdentificado * tasaPpd), pagosDelMes: r2(pagosDelMes), pagosFacturasMesesPrevios: previos,
    },
    hallazgos,
    veredicto,
    veredictoTexto,
    ppdEmitidas: ppdEmitidas.sort((a, b) => b.base16 - a.base16),
  };
}

const roundAll = (b: { n: number; base16: number; iva16: number; total: number }) => ({
  n: b.n, base16: r2(b.base16), iva16: r2(b.iva16), total: r2(b.total),
});

export const fmt = (n: number) => new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' }).format(n);

// ---------------------------------------------------------------------------------------------
// Borrador del escrito de respuesta
// ---------------------------------------------------------------------------------------------

export interface DatosOficio {
  oficio: string;
  fechaOficio: string;
  expediente: string;
  orden: string;
  folioSifen: string;
  razonSocial: string;
  rfc: string;
  autoridad: string;
  titular: string;
  domicilioAutoridad: string;
  correoAutoridad: string;
  domicilioContribuyente: string;
  representante: string;
}

export const OFICIO_PARAL: DatosOficio = {
  oficio: '500-65-2026-10706',
  fechaOficio: '09 de septiembre de 2026',
  expediente: 'SAT-7S.2-2026-685',
  orden: 'MCA2500586/26',
  folioSifen: '8895106',
  razonSocial: 'Paral Distribuidora de Refrescos, S.A. de C.V.',
  rfc: 'PDR011126692',
  autoridad: 'Administración Desconcentrada de Auditoría Fiscal de Veracruz "2"',
  titular: 'L.A.E. Virginia Hinojosa Cartas',
  domicilioAutoridad: 'Paseo de la Niña No. 150, Piso 18 (Torre 1519), Fracc. Las Américas, C.P. 94298, Boca del Río, Veracruz',
  correoAutoridad: 'adaf.veracruz2@sat.gob.mx',
  domicilioContribuyente: 'Camino a La Pita S/N, C.P. 30827, Cebadilla 1ra Sección, Tapachula, Chiapas',
  representante: '[NOMBRE DEL REPRESENTANTE LEGAL]',
};

/**
 * sustenta → los CFDI y complementos de pago respaldan lo declarado.
 * corrige  → se presenta declaración complementaria.
 * reserva  → se contesta en tiempo, SIN admitir diferencia, presentando la integración disponible y
 *            reservando la exhibición de los complementos de pago (postura prudente si aún no se tienen).
 */
export type Postura = 'sustenta' | 'corrige' | 'reserva';

export function redactarRespuesta(a: AnalisisRequerimiento, o: DatosOficio, postura: Postura): string {
  const p = a.parametros;
  const conRep = a.repEmitidos.cargados;
  const flujo = conRep ? a.escenarios.find((e) => e.id === 'flujo')?.valor ?? null : null;
  const e = a.emitidas;
  const pueNeto = r2(e.pue.base16 - e.nc.base16);

  const pendientes: string[] = [];
  if (!conRep) pendientes.push('complementos de pago EMITIDOS del periodo (cobranza de PPD)');
  if (a.acreditable.pagosNoIdentificados > 0) pendientes.push('CFDI de meses anteriores para el IVA acreditable de PPD pagadas');
  pendientes.push('nombre del representante, fecha de notificación y domicilio para oír notificaciones');

  const aviso =
    `*** BORRADOR — NO FIRMAR AÚN. Pendiente: ${pendientes.join('; ')}. Las partes entre [ ] deben llenarse o eliminarse. ***\n` +
    `*** Verificar HOY la fecha de notificación: el plazo es de 20 días hábiles a partir del día hábil siguiente a que surta efectos. ***\n\n`;

  const encabezado =
    `${o.titular}\nAdministradora de la ${o.autoridad}\nAdministración General de Auditoría Fiscal Federal\nServicio de Administración Tributaria\n${o.domicilioAutoridad}\n\n` +
    `ASUNTO: Se atiende la invitación para verificar o corregir la situación fiscal.\n` +
    `OFICIO: ${o.oficio}   ORDEN: ${o.orden}   EXPEDIENTE: ${o.expediente}   FOLIO SIFEN: ${o.folioSifen}   RFC: ${o.rfc}\n\n` +
    `${o.representante}, en mi carácter de representante legal de ${o.razonSocial}, personalidad que acredito con el instrumento ` +
    `notarial y la identificación oficial que se acompañan, señalando como domicilio para oír y recibir notificaciones ` +
    `[DOMICILIO / BUZÓN TRIBUTARIO] y autorizando para tales efectos a [AUTORIZADOS], ante esa Administración comparezco para exponer:\n\n`;

  const antecedentes =
    `PRIMERO. ANTECEDENTES. Mediante el oficio ${o.oficio} de fecha ${o.fechaOficio}, notificado el [FECHA DE NOTIFICACIÓN], esa autoridad ` +
    `invitó a mi representada a verificar o corregir su situación fiscal por el periodo del 01 al 31 de julio de 2026, al señalar que, ` +
    `respecto de la declaración presentada el 22 de agosto de 2026 (número de operación 266890022839), el Valor de Actos o ` +
    `Actividades Pagados a la tasa del 16% manifestado, por ${fmt(p.declarado)}, es superior al detectado en las bases de datos del ` +
    `Servicio de Administración Tributaria.\n\n`;

  const naturaleza =
    `SEGUNDO. NATURALEZA Y ALCANCE DE ESTA PROMOCIÓN. La invitación se emite con fundamento en el artículo 33, fracción IV del Código ` +
    `Fiscal de la Federación y, como la propia autoridad lo precisa, su envío no constituye el inicio de facultades de comprobación. ` +
    `Mi representada la atiende de manera voluntaria, oportuna y de buena fe, con la finalidad de aportar la información y documentación ` +
    `que permita aclarar la diferencia señalada, sin que ello implique reconocimiento de omisión, de diferencia de impuesto ni de crédito ` +
    `fiscal alguno, y reservándose expresamente todos sus derechos y defensas.\n\n`;

  const precision =
    `TERCERO. FALTA DE PRECISIÓN DEL MONTO DETECTADO. El oficio señala que se detectó un valor "en cantidad inferior", pero no precisa ` +
    `la cantidad detectada, los comprobantes fiscales considerados ni su fuente, información indispensable para poder conciliar las cifras. ` +
    `Con apoyo en los artículos 2, fracción I y 5 de la Ley Federal de los Derechos del Contribuyente, solicito respetuosamente que se me ` +
    `proporcione el detalle del monto detectado (relación de CFDI de ingresos, de egresos y de complementos de pago considerados), a fin de ` +
    `estar en aptitud de realizar la conciliación correspondiente.\n\n`;

  const marco =
    `CUARTO. MARCO JURÍDICO APLICABLE. El Valor de Actos o Actividades Pagados a la tasa del 16% es un concepto de flujo de efectivo: ` +
    `de conformidad con los artículos 1, 1-B y 11 de la Ley del Impuesto al Valor Agregado, el impuesto se causa y se traslada hasta que ` +
    `las contraprestaciones son efectivamente cobradas. En consecuencia, para su determinación concurren: a) los comprobantes de ` +
    `contado (método de pago PUE), en el momento de su emisión; b) la cobranza de comprobantes a crédito (método de pago PPD), que se ` +
    `acredita con el complemento de recepción de pagos y que puede corresponder a facturas de periodos anteriores; y c) las ` +
    `devoluciones, descuentos y bonificaciones documentadas con CFDI de egreso, que minoran el valor, conforme al artículo 7 de la ley. ` +
    `Un comprobante PPD emitido en el mes no integra el valor de actos pagados mientras no se cobre, y una cobranza de un periodo ` +
    `posterior o anterior se reconoce en el mes de su cobro.\n\n`;

  const filaRep = conRep
    ? `  (+) Cobranza de comprobantes PPD amparada con complementos de pago del mes ... ${fmt(a.repEmitidos.base16Estimada)}   (${a.repEmitidos.n} complementos)`
    : `  (+) Cobranza de comprobantes PPD amparada con complementos de pago del mes ... [IMPORTE SEGÚN COMPLEMENTOS DE PAGO — EN INTEGRACIÓN]`;
  const filaTotal = flujo !== null ? fmt(flujo) : '[SUMA — PENDIENTE]';
  const integracion =
    `QUINTO. INTEGRACIÓN. Con base en los CFDI emitidos por mi representada en el periodo, se elaboró la integración que se anexa en Excel ` +
    `(papel de trabajo con el detalle por comprobante). Importes en base al 16%:\n\n` +
    `  Comprobantes de contado (PUE) emitidos en el mes (${e.pue.n.toLocaleString('es-MX')} CFDI) .... ${fmt(e.pue.base16)}\n` +
    `  (−) Notas de crédito / egresos del mes (${e.nc.n.toLocaleString('es-MX')} CFDI) ............... ${fmt(-e.nc.base16)}\n` +
    `  = Contado neto de devoluciones, descuentos y bonificaciones ........ ${fmt(pueNeto)}\n` +
    `${filaRep}\n` +
    `  = Valor de actos pagados a la tasa del 16% (integración) ........... ${filaTotal}\n` +
    `  Valor manifestado en la declaración .................................. ${fmt(p.declarado)}\n\n` +
    `Para efectos informativos, en el mes se emitieron además ${e.ppd.n.toLocaleString('es-MX')} comprobantes PPD por una base de ${fmt(e.ppd.base16)}, ` +
    `que forman parte del valor únicamente en la medida en que fueron cobrados. Asimismo, las operaciones a tasa del 8% ` +
    `(${e.tasa8.n.toLocaleString('es-MX')} CFDI, base de ${fmt(e.tasa8.base8)}) y las de tasa 0% o exentas (${e.sinIva.n.toLocaleString('es-MX')} CFDI, ${fmt(e.sinIva.neto)}) ` +
    `se identifican por separado y no forman parte de la base a la tasa del 16%.\n\n`;

  let conclusion: string;
  if (postura === 'sustenta') {
    conclusion =
      `SEXTO. CONCLUSIÓN. De la integración y de los complementos de pago que se exhiben se desprende que el valor manifestado ` +
      `(${fmt(p.declarado)}) se encuentra soportado con los comprobantes fiscales digitales por internet correspondientes, razón por la cual ` +
      `no existe diferencia que corregir y la declaración presentada se ajusta a las disposiciones fiscales.\n\n`;
  } else if (postura === 'corrige') {
    const causa = conRep
      ? `se identificó que se consideraron operaciones que, conforme al artículo 1-B de la Ley del Impuesto al Valor Agregado, no se habían cobrado en el periodo`
      : `se identificó una diferencia entre el valor manifestado y el que resulta de la integración [CONFIRMAR CAUSA con los complementos de pago emitidos]`;
    conclusion =
      `SEXTO. CORRECCIÓN VOLUNTARIA. Derivado de la revisión efectuada, ${causa}. En consecuencia, y sin que implique reconocimiento ` +
      `de infracción alguna, mi representada presentó declaración complementaria del impuesto al valor agregado del periodo julio de ` +
      `2026 con un valor de actos o actividades pagados a la tasa del 16% de ${flujo !== null ? fmt(flujo) : '[VALOR CORREGIDO]'}, ` +
      `con número de operación [NÚMERO] de fecha [FECHA], cuyo acuse se anexa junto con la determinación del impuesto resultante.\n\n`;
  } else {
    conclusion =
      `SEXTO. RESERVA PARA EXHIBIR COMPLEMENTOS DE PAGO. La cobranza de comprobantes PPD del periodo, que incluye pagos de facturas ` +
      `emitidas en meses anteriores, se acredita con los complementos de recepción de pagos emitidos por mi representada, los cuales se ` +
      `encuentran en proceso de compilación y conciliación contra los depósitos bancarios [CONFIRMAR CON CONTABILIDAD ANTES DE FIRMAR: si PARAL no emitió complementos de pago por esa cobranza, NO usar este párrafo; la postura procedente sería la corrección]. Por ello, y a fin de no demorar la atención de ` +
      `la invitación, se presenta desde ahora la integración que antecede y se solicita que se tenga por ofrecida, para su exhibición en ` +
      `alcance dentro de los [10] días hábiles siguientes, la relación de complementos de pago y su conciliación bancaria, con lo cual se ` +
      `completará la integración del valor de actos pagados a la tasa del 16%. Si de dicha integración resultara la procedencia de ` +
      `corregir el valor manifestado, mi representada lo hará de manera voluntaria mediante declaración complementaria.\n\n`;
  }

  const ac = a.acreditable;
  const acreditable =
    `SÉPTIMO. IVA ACREDITABLE. En cumplimiento a la solicitud de integrar la determinación del impuesto, se informa que el IVA acreditable ` +
    `del periodo se integra con el IVA de los comprobantes recibidos de contado (16%: ${fmt(ac.pueIva16)}${ac.pueIva8 ? `; 8%: ${fmt(ac.pueIva8)}` : ''}), ` +
    `menos el de las notas de crédito recibidas (${fmt(ac.ncIva16)}), más el de los comprobantes a crédito efectivamente pagados en el ` +
    `mes conforme a los complementos de pago recibidos [COMPLETAR: importe, pendiente de relacionar con CFDI de periodos anteriores], ` +
    `y se anexa el detalle correspondiente. Por tratarse de IVA acreditable, el requisito de estar efectivamente pagado (artículo 5 de la ley) ` +
    `se acredita con los complementos de pago y estados de cuenta que se acompañan.\n\n`;

  const petitorios =
    `Por lo expuesto, A ESA ADMINISTRACIÓN DESCONCENTRADA DE AUDITORÍA FISCAL, atentamente SOLICITO:\n\n` +
    `PRIMERO. Tener por presentado en tiempo y forma este escrito, por atendida la invitación contenida en el oficio ${o.oficio} y por ` +
    `acreditada la personalidad del suscrito.\n` +
    `SEGUNDO. Tener por exhibida la integración del valor de actos o actividades pagados a la tasa del 16% y del IVA acreditable del periodo, ` +
    `así como sus anexos.\n` +
    `TERCERO. Proporcionar el detalle del monto detectado por esa autoridad y de los CFDI considerados, para su conciliación.\n` +
    (postura === 'reserva'
      ? `CUARTO. Tener por ofrecida la exhibición en alcance de los complementos de pago y su conciliación, y concederme el plazo señalado para ello.\n` +
        `QUINTO. En su oportunidad, tener por atendida la invitación y por concluido el asunto, sin necesidad de actos de molestia.\n\n`
      : `CUARTO. En su oportunidad, tener por atendida la invitación y por concluido el asunto, sin necesidad de actos de molestia.\n\n`);

  const cierre =
    `PROTESTO LO NECESARIO\n\n[LUGAR], a [FECHA].\n\n\n` +
    `______________________________\n${o.representante}\nRepresentante legal de ${o.razonSocial}\nRFC ${o.rfc}\n\n` +
    `ANEXOS: 1) Identificación oficial del representante. 2) Instrumento notarial que acredita la personalidad. 3) Integración del valor de actos ` +
    `pagados a la tasa del 16% y del IVA acreditable (Excel), con detalle por UUID. 4) CFDI emitidos de ingresos y egresos del periodo. ` +
    (postura === 'sustenta' || conRep ? `5) Complementos de pago emitidos y conciliación bancaria. ` : `5) [Complementos de pago y conciliación bancaria: se exhibirán en alcance]. `) +
    (postura === 'corrige' ? `6) Acuse de la declaración complementaria y determinación del impuesto.` : '');

  return aviso + encabezado + antecedentes + naturaleza + precision + marco + integracion + conclusion + acreditable + petitorios + cierre;
}

// ---------------------------------------------------------------------------------------------
// Excel de integración (papel de trabajo para anexar)
// ---------------------------------------------------------------------------------------------

export function exportarIntegracionExcel(a: AnalisisRequerimiento, o: DatosOficio) {
  const wb = XLSX.utils.book_new();
  const p = a.parametros;

  const resumen: (string | number)[][] = [
    ['Integración del Valor de Actos o Actividades Pagados a la tasa del 16%'],
    [`${o.razonSocial} · RFC ${o.rfc} · Periodo ${p.periodo}`],
    [`Oficio ${o.oficio} · Expediente ${o.expediente} · Orden ${o.orden}`],
    [],
    ['Concepto', 'Importe', 'CFDI'],
    ['PUE emitidas — base 16%', a.emitidas.pue.base16, a.emitidas.pue.n],
    ['PPD emitidas — base 16% (se causan al cobrar)', a.emitidas.ppd.base16, a.emitidas.ppd.n],
    ['Notas de crédito — base 16%', -a.emitidas.nc.base16, a.emitidas.nc.n],
    ['Cobranza de PPD ligada a facturas del mes — base 16% EXACTA', a.repEmitidos.cargados ? a.repEmitidos.baseExacta : 'PENDIENTE', ''],
    ['Cobranza de PPD ligada a facturas de meses anteriores — base 16% ESTIMADA (falta cargar esos CFDI)', a.repEmitidos.cargados ? a.repEmitidos.baseEstimadaParte : 'PENDIENTE', a.repEmitidos.n],
    ['Monto cobrado total según complementos de pago (con IVA)', a.repEmitidos.cargados ? a.repEmitidos.monto : 'PENDIENTE', a.repEmitidos.n],
    [],
    ['Valor declarado', p.declarado],
    [],
    ['Escenario', 'Valor', 'Declarado − Valor'],
    ...a.escenarios.map((e) => [e.nombre, e.valor ?? 'No calculable', e.diferencia ?? '']),
    [],
    ['Veredicto', a.veredictoTexto],
    [],
    ['Para sustentar lo declarado se necesitaría cobranza de PPD (base 16%) de', a.requerido.base16],
    ['Máximo de PPD emitidas en el mes (base 16%)', a.requerido.maxPpdDelMes],
    ['Faltante que tendría que venir de meses anteriores', a.requerido.excedeElMes],
  ];
  const ws1 = XLSX.utils.aoa_to_sheet(resumen);
  ws1['!cols'] = [{ wch: 70 }, { wch: 22 }, { wch: 20 }];
  XLSX.utils.book_append_sheet(wb, ws1, 'Integración');

  const ws2 = XLSX.utils.json_to_sheet(
    a.ppdEmitidas.map((f) => ({ Fecha: f.fecha, Serie: f.serie, Folio: f.folio, UUID: f.uuid, Receptor: f.receptor, 'Base 16%': f.base16, Total: f.total })),
  );
  ws2['!cols'] = [{ wch: 12 }, { wch: 8 }, { wch: 10 }, { wch: 38 }, { wch: 40 }, { wch: 14 }, { wch: 14 }];
  XLSX.utils.book_append_sheet(wb, ws2, 'PPD emitidas del mes');

  const ws2b = XLSX.utils.json_to_sheet(
    a.repDetalle.map((r) => ({
      'Fecha de pago': r.fechaPago, 'Fecha de emisión del complemento': r.fechaEmision, 'UUID del complemento': r.uuid, Receptor: r.receptor,
      'Monto cobrado (con IVA)': r.monto, 'Facturas relacionadas': r.facturasRelacionadas, 'Base 16%': r.base16,
      'Tipo de cálculo': r.tipoBase === 'exacta' ? 'Exacto (CFDI de origen conocido)' : 'Estimado (CFDI de meses anteriores sin cargar)',
    })),
  );
  ws2b['!cols'] = [{ wch: 13 }, { wch: 18 }, { wch: 38 }, { wch: 40 }, { wch: 20 }, { wch: 12 }, { wch: 16 }, { wch: 44 }];
  XLSX.utils.book_append_sheet(wb, ws2b, 'Complementos de pago');

  const ws3 = XLSX.utils.json_to_sheet(a.hallazgos.map((h) => ({ Nivel: h.nivel, Hallazgo: h.titulo, Detalle: h.detalle })));
  ws3['!cols'] = [{ wch: 10 }, { wch: 60 }, { wch: 110 }];
  XLSX.utils.book_append_sheet(wb, ws3, 'Hallazgos');

  const ac = a.acreditable;
  const ws4 = XLSX.utils.aoa_to_sheet([
    ['IVA acreditable — facturas y pagos recibidos'],
    [],
    ['IVA 16% facturas PUE recibidas', ac.pueIva16],
    ['IVA 8% facturas PUE recibidas', ac.pueIva8],
    ['(−) IVA 16% de notas de crédito recibidas', -ac.ncIva16],
    ['IVA de PPD pagadas en el mes (identificadas)', ac.ppdPagadoIdentificado],
    ['Pagos del mes (REP recibidos) — total', ac.pagosDelMes],
    ['Pagos cuyas facturas NO están en el archivo (meses anteriores)', ac.pagosNoIdentificados],
    ['IVA estimado sobre esos pagos (tasa promedio de PPD)', ac.ppdEstimadoNoIdentificado],
    ['IVA retenido a proveedores', ac.retencionIva],
  ]);
  ws4['!cols'] = [{ wch: 65 }, { wch: 20 }];
  XLSX.utils.book_append_sheet(wb, ws4, 'IVA acreditable');

  XLSX.writeFile(wb, `Integracion_IVA_${p.periodo}_${o.rfc}.xlsx`);
}
