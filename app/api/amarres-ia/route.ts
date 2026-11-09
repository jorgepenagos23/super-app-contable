import { NextRequest, NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';
export const revalidate = 0;
export const maxDuration = 60;

// Cualquier proveedor compatible con la API de OpenAI sirve (Gemini, Groq, OpenRouter, Ollama...).
// Por defecto: Gemini con su capa gratuita. Para Ollama local: AI_BASE_URL=http://localhost:11434/v1, AI_MODEL=qwen2.5:7b
const BASE_URL = (process.env.AI_BASE_URL || 'https://generativelanguage.googleapis.com/v1beta/openai').replace(/\/$/, '');
const MODEL = process.env.AI_MODEL || 'gemini-3.8-flash';
const API_KEY = process.env.AI_API_KEY || '';

const SISTEMA = `Eres el asistente "Amarres IA" de un despacho contable en México. El usuario cargó archivos de Excel (cada hoja es una "tabla") y te pide cruces, filtros y cálculos.
NO ves los datos completos: solo el esquema (columnas, tipos y, a veces, 3 filas de muestra; si no hay "muestra", deduce el formato por el nombre de la columna y NO pidas ver datos). Tú diseñas un PLAN en JSON y la aplicación lo ejecuta sobre los datos reales.

Responde SIEMPRE y SOLO con un objeto JSON (sin markdown) con esta forma:
{"respuesta":"explicación breve en español de qué harás y cómo leer el resultado","pasos":[...],"resultado":"id del paso final"}
Si el usuario solo conversa o falta información, devuelve "pasos":[] y haz tu pregunta en "respuesta".

Cada paso tiene un "id" único (p1, p2...) y un "op". "tabla"/"izq"/"der" pueden ser una tabla cargada o el id de un paso anterior. Usa los nombres de tabla y de columna EXACTAMENTE como aparecen en el esquema.
Operaciones:
- {"id","op":"filtrar","tabla","condiciones":[{"col","op":"=|!=|>|>=|<|<=|contiene|no_contiene|empieza|vacio|no_vacio","valor"}],"o":false}   ("o":true une condiciones con OR)
- {"id","op":"columnas","tabla","cols":["A","B"]}   (conservar/ordenar columnas)
- {"id","op":"calcular","tabla","columna":"Nueva","formula":"[Total]-[IVA]*2"}   (fórmula con [Columna], + - * /, paréntesis, comparaciones, ROUND(x,2), ABS, MAX, MIN, IF(cond,a,b))
- {"id","op":"cruzar","izq","der","llaveIzq":["UUID"],"llaveDer":["Folio Fiscal"],"tipo":"left|inner|full|anti"}   (anti = filas de izq que NO están en der; con varias llaves se deben cumplir todas. Las columnas de der que repiten un nombre de izq quedan como "Nombre (der)")
- {"id","op":"agrupar","tabla","por":["Proveedor"],"agregados":[{"col":"Total","fn":"suma|conteo|promedio|min|max|conteo_unico","como":"Total"}]}   ("por" vacío = un solo total general)
- {"id","op":"ordenar","tabla","por":"Total","desc":true}
- {"id","op":"limitar","tabla","n":20}
- {"id","op":"unir","tablas":["a","b"]}   (apilar tablas)
- {"id","op":"unicos","tabla","por":["UUID"]}   (quitar duplicados)
- {"id","op":"crear","columnas":["Concepto","Importe"],"filas":[["Renta",12000],["Luz",null]]}   (tabla nueva escrita por ti, máx. 500 filas; sirve para plantillas, catálogos, calendarios, listas de verificación, tablas de parámetros)

Libro de varias hojas (opcional, al nivel de "respuesta"): "libro":{"hojas":[{"nombre":"Conciliados","tabla":"p3","totales":true},{"nombre":"Faltantes","tabla":"p5"}]}. Úsalo cuando el usuario pida un Excel con varias hojas o un reporte completo (detalle + resumen). "totales":true agrega una fila TOTAL con fórmulas SUM en las columnas numéricas. Sin "libro", se entrega una sola hoja con "resultado".

Generación de contenido:
- Si el usuario pide algo que no existe en sus archivos (una plantilla, un catálogo, un calendario de pagos, una tabla de supuestos, un listado de conceptos), CRÉALO con "crear". Hazlo; no te niegues.
- Los datos que sí existen en los archivos NUNCA los escribas a mano en "crear": tómalos de las tablas con cruzar/filtrar/agrupar para que las cifras sean las reales. Las cifras que tú generes (supuestos, ejemplos) menciónalas en "respuesta" como generadas y por verificar.

Criterios contables:
- Para conciliar documentos fiscales cruza por UUID/folio fiscal; para diferencias de importe cruza (left) y luego "calcular" la diferencia con ROUND(...,2) y filtra la diferencia distinta de 0.
- Para "qué falta en A que sí está en B" usa cruzar tipo "anti" (B como izq).
- Antes de sumar importes de una tabla cruzada con relación uno-a-muchos, considera duplicados (usa "unicos" si hace falta) y dilo en "respuesta".
- Deja en el resultado las columnas útiles para el usuario (usa "columnas" al final si hay demasiadas).
- No inventes columnas ni tablas. Si no hay forma de hacerlo con los datos cargados, dilo en "respuesta" con "pasos":[].`;

interface Mensaje {
  role: 'user' | 'assistant';
  content: string;
}

function extraerJson(texto: string): unknown {
  const limpio = texto.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '').trim();
  try {
    return JSON.parse(limpio);
  } catch {
    const a = limpio.indexOf('{');
    const b = limpio.lastIndexOf('}');
    if (a >= 0 && b > a) return JSON.parse(limpio.slice(a, b + 1));
    throw new Error('El modelo no devolvió JSON válido');
  }
}

export async function POST(request: NextRequest) {
  const usaProveedorLocal = !!process.env.AI_BASE_URL;
  if (!API_KEY && !usaProveedorLocal) {
    return NextResponse.json(
      { error: 'Falta configurar la IA. Agrega AI_API_KEY (por ejemplo una llave gratuita de Google AI Studio) en .env.local y reinicia el servidor.' },
      { status: 503 },
    );
  }

  let body: { mensajes?: Mensaje[]; esquema?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Solicitud inválida' }, { status: 400 });
  }
  const mensajes = (body.mensajes ?? []).slice(-12).map((m) => ({ role: m.role, content: String(m.content).slice(0, 4000) }));
  if (!mensajes.length || mensajes[mensajes.length - 1].role !== 'user') {
    return NextResponse.json({ error: 'Falta el mensaje del usuario' }, { status: 400 });
  }

  const esquema = JSON.stringify(body.esquema ?? []);
  if (esquema.length > 60_000) {
    return NextResponse.json({ error: 'Hay demasiadas columnas cargadas para enviarlas a la IA. Carga menos archivos o quita hojas.' }, { status: 413 });
  }

  try {
    const llamar = () =>
      fetch(`${BASE_URL}/chat/completions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(API_KEY ? { Authorization: `Bearer ${API_KEY}` } : {}) },
        body: JSON.stringify({
          model: MODEL,
          temperature: 0.1,
          response_format: { type: 'json_object' },
          messages: [{ role: 'system', content: `${SISTEMA}\n\nTABLAS DISPONIBLES AHORA:\n${esquema}` }, ...mensajes],
        }),
        cache: 'no-store',
      });

    // Los modelos gratuitos se saturan seguido (503): un par de reintentos cortos resuelven casi todos los casos.
    let res = await llamar();
    for (let i = 0; i < 2 && res.status === 503; i++) {
      await new Promise((r) => setTimeout(r, 2500));
      res = await llamar();
    }

    const text = await res.text();
    if (!res.ok) {
      const detalle = res.status === 429 ? 'Se alcanzó el límite gratuito del proveedor de IA; espera un minuto e inténtalo de nuevo.' : `El proveedor de IA respondió ${res.status}.`;
      console.error('[amarres-ia]', res.status, text.slice(0, 500));
      return NextResponse.json({ error: detalle }, { status: 502 });
    }

    const contenido = JSON.parse(text)?.choices?.[0]?.message?.content;
    if (typeof contenido !== 'string') throw new Error('Respuesta vacía del modelo');
    return NextResponse.json({ plan: extraerJson(contenido) });
  } catch (e) {
    console.error('[amarres-ia]', e);
    return NextResponse.json({ error: e instanceof Error ? e.message : 'No se pudo consultar la IA' }, { status: 502 });
  }
}
