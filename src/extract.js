/**
 * extract.js
 * Extracción de features estructurados desde el nombre de un producto.
 *
 * Flujo para nombres de SoftRestaurant:
 *   rawName  →  expandAbbreviations()  →  normalize()  →  tokenize()  →  features
 *
 * Ejemplo:
 *   "E. CARNE X2 S/GLUTEN"
 *   → expandAbbreviations → "empanada CARNE X2 sin gluten"
 *   → normalize           → "empanada carne x2 sin gluten"
 *   → tokens              → ["empanada","carne","x2","sin","gluten"]
 *   → variantKeys         → ["sin_gluten"]
 */

'use strict';

const { normalize, tokenize } = require('./normalize');
const config = require('./config');

// ─── Expansión de abreviaciones ───────────────────────────────────────────────

/**
 * Expande abreviaciones de SoftRestaurant en el nombre del producto.
 *
 * Estrategia:
 *  1. Convierte el texto a UPPERCASE para comparar de forma uniforme.
 *  2. Ordena las abreviaturas de mayor a menor longitud para que
 *     "S/GLUTEN" se procese antes que "S/", evitando sustituciones parciales.
 *  3. Reemplaza palabra-completa usando \b donde aplica, o literal para
 *     patrones con caracteres especiales (slash, punto al final).
 *
 * @param {string} rawName
 * @returns {string}  nombre con abreviaciones expandidas, ya en minúsculas
 */
function expandAbbreviations(rawName) {
  if (!rawName) return '';

  let text = String(rawName).toUpperCase().trim();

  // Ordenar de más largo a más corto para evitar sustituciones parciales
  const entries = Object.entries(config.abbreviations || {})
    .sort((a, b) => b[0].length - a[0].length);

  for (const [abbr, expansion] of entries) {
    const abbrUpper = abbr.toUpperCase();
    const exp = expansion.toLowerCase();

    // Patrones con caracteres especiales (/ o .) no soportan \b estándar:
    // usar indexOf + replace literal con boundary manual
    if (/[\/\.]/.test(abbrUpper)) {
      // Reemplazar todas las ocurrencias, con espacios como delimitadores implícitos
      text = text.split(abbrUpper).join(' ' + exp.toUpperCase() + ' ');
    } else {
      // Palabra completa con \b
      const re = new RegExp(`\\b${escapeRegex(abbrUpper)}\\b`, 'g');
      text = text.replace(re, ' ' + exp.toUpperCase() + ' ');
    }
  }

  // Normalizar espacios y convertir a minúsculas para el pipeline siguiente
  return text.replace(/\s+/g, ' ').trim().toLowerCase();
}

function escapeRegex(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// ─── Parseo de tamaños ───────────────────────────────────────────────────────

const SIZE_PATTERNS = [
  { re: /(\d+(?:[.,]\d+)?)\s*litros?/gi,          toMl: (v) => parseFloat(v.replace(',', '.')) * 1000 },
  { re: /(\d+(?:[.,]\d+)?)\s*l(?:ts?)?(?!\w)/gi,  toMl: (v) => parseFloat(v.replace(',', '.')) * 1000 },
  { re: /(\d+(?:[.,]\d+)?)\s*ml/gi,               toMl: (v) => parseFloat(v.replace(',', '.')) },
  { re: /(\d+(?:[.,]\d+)?)\s*cc/gi,               toMl: (v) => parseFloat(v.replace(',', '.')) },
  { re: /(\d+(?:[.,]\d+)?)\s*cl/gi,               toMl: (v) => parseFloat(v.replace(',', '.')) * 10 },
  { re: /(\d+(?:[.,]\d+)?)\s*(?:fl\.?\s*)?oz/gi,  toMl: (v) => parseFloat(v.replace(',', '.')) * 29.5735 },
];

/**
 * Extrae el tamaño de un nombre de producto y lo retorna en mililitros.
 * @param {string} text  nombre crudo o expandido
 * @returns {{ valueMl: number, raw: string } | null}
 */
function extractSize(text) {
  if (!text) return null;
  for (const { re, toMl } of SIZE_PATTERNS) {
    re.lastIndex = 0;
    const match = re.exec(text);
    if (match) {
      const ml = toMl(match[1]);
      if (!isNaN(ml) && ml > 0) {
        return { valueMl: Math.round(ml), raw: match[0].trim() };
      }
    }
  }
  return null;
}

// ─── Detección de marcas ─────────────────────────────────────────────────────

/**
 * Detecta la primera marca conocida dentro del texto normalizado.
 * @param {string} normName
 * @returns {string | null}
 */
function extractBrand(normName) {
  const sorted = [...config.brands].sort((a, b) => b.length - a.length);
  for (const brand of sorted) {
    const normBrand = normalize(brand);
    if (normName.includes(normBrand)) return normBrand;
  }
  return null;
}

// ─── Detección de variantes ──────────────────────────────────────────────────

/**
 * Detecta variantes presentes en el texto normalizado.
 * @param {string} normName
 * @returns {string[]}  lista de variant keys
 */
function extractVariants(normName) {
  const found = [];
  for (const { key, tokens } of config.variants) {
    for (const token of tokens) {
      if (normName.includes(normalize(token))) {
        found.push(key);
        break;
      }
    }
  }
  return [...new Set(found)];
}

// ─── Detección de packaging ──────────────────────────────────────────────────

/**
 * Detecta tipo de packaging en el texto normalizado.
 * @param {string} normName
 * @returns {string | null}
 */
function extractPackaging(normName) {
  for (const [type, keywords] of Object.entries(config.packagingKeywords)) {
    for (const kw of keywords) {
      if (normName.includes(normalize(kw))) return type;
    }
  }
  return null;
}

// ─── Clasificación beverage / food ───────────────────────────────────────────

/**
 * Clasifica el tipo del producto: "beverage" | "food" | "other"
 * @param {{ brand: string|null, tokens: string[], section: string|null }} features
 * @returns {"beverage"|"food"|"other"}
 */
function classifyType(features) {
  if (features.brand) {
    const beverageBrands = config.brands.map(normalize);
    if (beverageBrands.includes(features.brand)) return 'beverage';
  }

  const bkw = config.beverageKeywords.map(normalize);
  for (const token of features.tokens) {
    // Coincidencia exacta
    if (bkw.includes(token)) return 'beverage';
    // Substring: solo si el token tiene >= 4 chars para evitar que
    // tokens cortos como "de" matcheen dentro de "gatorade" o "powerade"
    if (token.length >= 4) {
      for (const kw of bkw) {
        if (kw.length >= 4 && token.includes(kw)) return 'beverage';
      }
    }
  }

  if (features.size && features.size.valueMl >= 200) {
    const foodTokens = ['empanada', 'pizza', 'hamburguesa', 'salsa', 'pure', 'sopa', 'ensalada', 'barca', 'tarta', 'pasta'];
    const hasFoodToken = features.tokens.some((t) => foodTokens.some((ft) => t.includes(ft)));
    if (!hasFoodToken) return 'beverage';
  }

  return 'food';
}

// ─── Feature extractor principal ─────────────────────────────────────────────

/**
 * Extrae todas las features de un producto.
 * Acepta tanto productos ya mapeados {id, name, section, price}
 * como filas crudas de SoftRestaurant (usa softRestaurantColumns de config).
 *
 * @param {{ name: string, section?: string, price?: number }} product
 * @returns {object} features
 */
function extractFeatures(product) {
  const rawName = String(product.name || '');

  // 1. Expandir abreviaciones (si las hay, no pasa nada si el nombre ya está completo)
  const expandedName = expandAbbreviations(rawName);

  // 2. Normalizar el nombre expandido
  const normName = normalize(expandedName);
  const tokens = tokenize(normName);

  const brand      = extractBrand(normName);
  const variantKeys = extractVariants(normName);

  // El tamaño se busca sobre el texto expandido (antes de quitar puntuación)
  const size       = extractSize(expandedName) || extractSize(rawName);
  const packaging  = extractPackaging(normName);
  const section    = product.section ? normalize(String(product.section)) : null;
  const price      = typeof product.price === 'number' ? product.price : null;

  const features = {
    rawName,
    expandedName,
    normName,
    tokens,
    brand,
    variantKeys,
    size,
    packaging,
    section,
    price,
  };

  features.productType = classifyType(features);
  return features;
}

// ─── Adaptador de filas de SoftRestaurant ────────────────────────────────────

/**
 * Convierte una fila cruda de SoftRestaurant al formato interno del matcher.
 *
 * Maneja:
 *  - Dos columnas llamadas igual ("descripcion") → se usa el mapeo de config
 *  - Precio con coma decimal ("265,00") → número
 *  - idproducto como id (el valor que irá en la columna SKU del Excel)
 *
 * @param {object} row  fila cruda de BD/JSON de SoftRestaurant
 * @returns {{ id: string|number, name: string, section: string, price: number|null }}
 */
function adaptSoftRestaurantRow(row) {
  const cols = config.softRestaurantColumns;

  const id      = row[cols.id];
  const name    = row[cols.name] || '';
  const section = row[cols.section] || '';
  const rawPrice = row[cols.price];

  // Parsear precio: puede ser número, "265,00" o "265.00"
  let price = null;
  if (rawPrice !== null && rawPrice !== undefined && rawPrice !== '') {
    const parsed = parseFloat(String(rawPrice).replace(',', '.'));
    if (!isNaN(parsed)) price = parsed;
  }

  return { id, name, section, price };
}

module.exports = {
  expandAbbreviations,
  extractFeatures,
  adaptSoftRestaurantRow,
  extractSize,
  extractBrand,
  extractVariants,
  extractPackaging,
  classifyType,
};
