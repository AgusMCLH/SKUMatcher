/**
 * scorer.js
 * Motor de scoring para matching de productos.
 *
 * Calcula un score total (0..1) entre un producto externo y uno interno,
 * con un breakdown explicable por componente.
 */

'use strict';

const { jaccardSimilarity, levenshteinSimilarity, tokenize } = require('./normalize');
const config = require('./config');

// ─── Componentes de scoring ──────────────────────────────────────────────────

/**
 * S_name: Similitud de nombre por tokens.
 * Combina Jaccard de tokens + bonus por substring + Levenshtein normalizado.
 *
 * @param {string[]} tokensA tokens del producto externo
 * @param {string[]} tokensB tokens del producto interno
 * @param {string} normA nombre normalizado del externo
 * @param {string} normB nombre normalizado del interno
 * @returns {number} 0..1
 */
function scoreNameSimilarity(tokensA, tokensB, normA, normB) {
  // Coincidencia exacta tras normalización (cubre diferencias de mayúsculas/minúsculas y tildes)
  if (normA && normB && normA === normB) return 1;

  // Jaccard base
  const jaccard = jaccardSimilarity(tokensA, tokensB);

  // Bonus por substring directo (uno contiene al otro)
  let substringBonus = 0;
  if (normA && normB) {
    if (normA.includes(normB) || normB.includes(normA)) {
      substringBonus = 0.1;
    }
  }

  // Levenshtein sobre el nombre completo normalizado
  const lev = levenshteinSimilarity(normA || '', normB || '');

  // Token overlap ponderado: dar más peso a tokens que aparecen en ambos
  // (versión "token sort": ordenar tokens y comparar el string resultante)
  const sortedA = [...tokensA].sort().join(' ');
  const sortedB = [...tokensB].sort().join(' ');
  const sortedLev = levenshteinSimilarity(sortedA, sortedB);

  // Combinar con pesos
  const combined = 0.40 * jaccard + 0.25 * lev + 0.25 * sortedLev + 0.10 * substringBonus;
  return Math.min(1, Math.max(0, combined));
}

/**
 * S_size: Similitud de tamaño en ml.
 * - Ambos tienen tamaño: 1 - abs(a-b)/max(a,b)
 * - Uno o ambos sin tamaño: 0.5 (neutral)
 *
 * @param {{ valueMl: number } | null} sizeA
 * @param {{ valueMl: number } | null} sizeB
 * @returns {number} 0..1
 */
function scoreSizeSimilarity(sizeA, sizeB) {
  if (!sizeA || !sizeB) return 0.5; // neutral si falta info
  const a = sizeA.valueMl, b = sizeB.valueMl;
  if (a === 0 && b === 0) return 1;
  const maxV = Math.max(a, b);
  if (maxV === 0) return 1;
  const diff = Math.abs(a - b) / maxV;
  return Math.max(0, 1 - diff);
}

/**
 * S_variant: Similitud de variantes.
 * - Ninguno tiene variante → 1
 * - Mismas variantes → 1
 * - Variantes en conflicto → penalización fuerte
 * - Variantes distintas sin conflicto → 0.5
 *
 * @param {string[]} varA
 * @param {string[]} varB
 * @returns {number} 0..1
 */
function scoreVariantSimilarity(varA, varB) {
  const hasA = varA.length > 0;
  const hasB = varB.length > 0;

  // Ninguno tiene variante
  if (!hasA && !hasB) return 1;

  // Chequear conflictos
  for (const [va, vb] of config.conflictingVariantPairs) {
    const aHasVa = varA.includes(va), aHasVb = varA.includes(vb);
    const bHasVa = varB.includes(va), bHasVb = varB.includes(vb);
    // Conflicto: A tiene va y B tiene vb (o viceversa)
    if ((aHasVa && bHasVb) || (aHasVb && bHasVa)) return 0.10;
  }

  // Si ambos tienen variantes, calcular overlap
  if (hasA && hasB) {
    const setA = new Set(varA);
    const setB = new Set(varB);
    let matches = 0;
    for (const v of setA) { if (setB.has(v)) matches++; }
    const union = setA.size + setB.size - matches;
    const jaccard = union > 0 ? matches / union : 0;
    // Si hay zero/light en uno pero no en otro: penalizar extra
    const keyVariants = ['zero', 'light', 'diet'];
    const aHasKey = keyVariants.some((k) => setA.has(k));
    const bHasKey = keyVariants.some((k) => setB.has(k));
    if (aHasKey !== bHasKey) return 0.20; // uno tiene cero/light, el otro no
    return 0.4 + 0.6 * jaccard;
  }

  // Uno tiene variante y el otro no: penalización moderada
  // Peor si la variante es "zero" (cambio de producto fundamental)
  const keyVariants = ['zero', 'light', 'diet'];
  const existing = hasA ? varA : varB;
  if (existing.some((v) => keyVariants.includes(v))) return 0.25;
  return 0.55; // variante no crítica, penalización suave
}

/**
 * S_cat: Similitud de categoría/sección.
 * @param {string | null} catA
 * @param {string | null} catB
 * @returns {number} 0..1
 */
function scoreCategorySimilarity(catA, catB) {
  if (!catA || !catB) return 0.6; // neutral si falta info
  if (catA === catB) return 1;

  // Overlap de tokens de sección
  const tokA = tokenize(catA);
  const tokB = tokenize(catB);
  const jaccard = jaccardSimilarity(tokA, tokB);
  if (jaccard > 0.5) return 0.8 + 0.2 * jaccard;
  if (jaccard > 0.2) return 0.6;
  return 0.3; // secciones muy diferentes
}

/**
 * S_price: Similitud de precio.
 * @param {number | null} priceA
 * @param {number | null} priceB
 * @returns {number} 0..1
 */
function scorePriceSimilarity(priceA, priceB) {
  if (priceA === null || priceB === null) return 0.6; // neutral
  if (priceA === 0 && priceB === 0) return 1;
  const maxP = Math.max(priceA, priceB);
  if (maxP === 0) return 1;
  const diff = Math.abs(priceA - priceB) / maxP;
  return Math.max(0, 1 - diff);
}

// ─── Score total con pesos dinámicos ─────────────────────────────────────────

/**
 * Calcula el score total y el breakdown para un par externo/interno.
 *
 * @param {object} extFeatures features del producto externo
 * @param {object} intFeatures features del producto interno
 * @returns {{ scoreTotal: number, breakdown: object }}
 */
function computeScore(extFeatures, intFeatures) {
  const breakdown = {
    name:    scoreNameSimilarity(extFeatures.tokens, intFeatures.tokens, extFeatures.normName, intFeatures.normName),
    size:    scoreSizeSimilarity(extFeatures.size, intFeatures.size),
    variant: scoreVariantSimilarity(extFeatures.variantKeys, intFeatures.variantKeys),
    cat:     scoreCategorySimilarity(extFeatures.section, intFeatures.section),
    price:   scorePriceSimilarity(extFeatures.price, intFeatures.price),
  };

  // Pesos dinámicos según tipo de producto (se usa el tipo del externo como referencia)
  const productType = extFeatures.productType || 'food';
  const weights = config.weights[productType] || config.weights.food;

  const scoreTotal =
    weights.name    * breakdown.name +
    weights.size    * breakdown.size +
    weights.variant * breakdown.variant +
    weights.cat     * breakdown.cat +
    weights.price   * breakdown.price;

  return {
    scoreTotal: Math.min(1, Math.max(0, scoreTotal)),
    breakdown,
    productType,
    weights,
  };
}

/**
 * Genera una explicación textual breve del match.
 *
 * @param {object} extFeatures
 * @param {object} intFeatures
 * @param {{ scoreTotal: number, breakdown: object, productType: string }} scoreResult
 * @returns {string}
 */
function generateExplanation(extFeatures, intFeatures, scoreResult) {
  const { breakdown, productType, scoreTotal } = scoreResult;
  const parts = [];

  if (breakdown.name >= 0.85) parts.push(`nombre muy similar (${pct(breakdown.name)})`);
  else if (breakdown.name >= 0.60) parts.push(`nombre similar (${pct(breakdown.name)})`);
  else parts.push(`nombre poco similar (${pct(breakdown.name)})`);

  if (productType === 'beverage') {
    if (!extFeatures.size && !intFeatures.size) {
      parts.push('sin info de tamaño');
    } else if (extFeatures.size && intFeatures.size) {
      if (extFeatures.size.valueMl === intFeatures.size.valueMl) {
        parts.push(`tamaño exacto (${intFeatures.size.valueMl}ml)`);
      } else {
        parts.push(`tamaño diferente (${extFeatures.size?.valueMl}ml vs ${intFeatures.size?.valueMl}ml)`);
      }
    } else {
      parts.push('tamaño parcial');
    }
  }

  if (breakdown.variant < 0.5) parts.push('variante en conflicto');
  else if (breakdown.variant >= 0.9 && extFeatures.variantKeys.length > 0) parts.push(`variante coincide (${extFeatures.variantKeys.join('+')})`);

  if (breakdown.cat >= 0.8) parts.push('misma sección');
  else if (breakdown.cat < 0.4) parts.push('secciones distintas');

  return `Score ${pct(scoreTotal)}. ${parts.join('; ')}.`;
}

function pct(v) { return Math.round(v * 100) + '%'; }

// ─── Exportar ─────────────────────────────────────────────────────────────────

module.exports = {
  computeScore,
  generateExplanation,
  scoreNameSimilarity,
  scoreSizeSimilarity,
  scoreVariantSimilarity,
  scoreCategorySimilarity,
  scorePriceSimilarity,
};