/**
 * matcher.js
 * Motor principal de matching.
 *
 * Construye índices en memoria sobre los productos internos para
 * reducir el espacio de búsqueda, luego calcula scores y devuelve
 * los top N candidatos con su match_decision.
 */

'use strict';

const { extractFeatures } = require('./extract');
const { computeScore, generateExplanation } = require('./scorer');
const config = require('./config');

// ─── Construcción de índices ─────────────────────────────────────────────────

/**
 * Construye un índice de productos internos en memoria.
 * Índices:
 *   - byBrand: Map<brandKey, InternalProduct[]>
 *   - byToken: Map<token, InternalProduct[]>
 *   - all: InternalProduct[] (con features ya extraídos)
 *
 * @param {Array<{id: any, name: string, section?: string, price?: number}>} internalProducts
 * @returns {{ all: object[], byBrand: Map, byToken: Map }}
 */
function buildIndex(internalProducts) {
  const all = internalProducts.map((p) => ({
    ...p,
    features: extractFeatures(p),
  }));

  const byBrand = new Map();
  const byToken = new Map();

  for (const item of all) {
    const { brand, tokens } = item.features;

    // Índice por marca
    if (brand) {
      if (!byBrand.has(brand)) byBrand.set(brand, []);
      byBrand.get(brand).push(item);
    }

    // Índice por token (solo tokens significativos: longitud >= 3)
    for (const token of tokens) {
      if (token.length < 3) continue;
      if (!byToken.has(token)) byToken.set(token, []);
      byToken.get(token).push(item);
    }
  }

  return { all, byBrand, byToken };
}

// ─── Generación de candidatos ────────────────────────────────────────────────

/**
 * Obtiene candidatos del índice para un producto externo dado.
 * Estrategia:
 *  1. Si tiene marca → todos los internos de esa marca
 *  2. Unión de internos que comparten al menos 1 token significativo
 *  3. Fallback: todos (con límite para performance)
 *
 * @param {object} extFeatures features del producto externo
 * @param {{ all: object[], byBrand: Map, byToken: Map }} index
 * @param {number} [maxFallback=200] límite para fallback total
 * @returns {object[]} lista de items internos candidatos
 */
function getCandidates(extFeatures, index, maxFallback = 200) {
  const candidateSet = new Map(); // id -> item

  const addCandidate = (item) => {
    const key = String(item.id ?? item.features.rawName);
    if (!candidateSet.has(key)) candidateSet.set(key, item);
  };

  // 1. Por marca
  if (extFeatures.brand && index.byBrand.has(extFeatures.brand)) {
    for (const item of index.byBrand.get(extFeatures.brand)) addCandidate(item);
  }

  // 2. Por tokens (solo tokens de longitud >= 3)
  for (const token of extFeatures.tokens) {
    if (token.length < 3) continue;
    const byToken = index.byToken.get(token) || [];
    for (const item of byToken) addCandidate(item);
  }

  // 3. Fallback si no hay candidatos
  if (candidateSet.size === 0) {
    const slice = index.all.slice(0, maxFallback);
    for (const item of slice) addCandidate(item);
  }

  return [...candidateSet.values()];
}

// ─── Decisión de match ────────────────────────────────────────────────────────

/**
 * Determina el tipo de decisión: AUTO | REVIEW | NO_MATCH
 *
 * Regla adicional: si el score de nombre del top candidato es >= NAME_REVIEW_MIN (0.85),
 * el resultado pasa automáticamente a REVIEW (nunca queda en NO_MATCH por score total bajo).
 *
 * @param {Array<{scoreTotal: number, breakdown: object}>} sortedCandidates
 * @returns {"AUTO"|"REVIEW"|"NO_MATCH"}
 */
function makeDecision(sortedCandidates) {
  const { AUTO_MIN_SCORE, AUTO_MIN_GAP, REVIEW_MIN, NAME_REVIEW_MIN = 0.85 } = config.thresholds;
  if (sortedCandidates.length === 0) return 'NO_MATCH';

  const top1 = sortedCandidates[0];
  const top2 = sortedCandidates[1];

  const top1Score = top1.scoreTotal;
  const top2Score = top2 ? top2.scoreTotal : 0;
  const gap = top1Score - top2Score;

  // Nombre 100% identico → AUTO directo sin importar score total
  const nameScore = top1.breakdown?.name ?? 0;
  if (nameScore === 1) return 'AUTO';

  if (top1Score >= AUTO_MIN_SCORE && gap >= AUTO_MIN_GAP) return 'AUTO';
  if (top1Score >= REVIEW_MIN) return 'REVIEW';

  // Forzar REVIEW si el nombre matchea con >= 85% aunque el score total sea bajo
  if (nameScore >= NAME_REVIEW_MIN) return 'REVIEW';

  return 'NO_MATCH';
}

// ─── Motor principal ──────────────────────────────────────────────────────────

/**
 * Para cada fila externa, sugiere los top N candidatos internos.
 *
 * @param {object} extRow fila del Excel externo con al menos {name, section, price}
 * @param {{ all: object[], byBrand: Map, byToken: Map }} index índice pre-construido
 * @returns {{
 *   externalRow: object,
 *   extFeatures: object,
 *   candidates: object[],
 *   matchDecision: string,
 *   ambiguous: boolean,
 * }}
 */
function matchRow(extRow, index) {
  const extFeatures = extractFeatures({
    name: extRow['Nombre'] || '',
    section: extRow['Sección'] || '',
    price: typeof extRow['Precio'] === 'number' ? extRow['Precio'] : null,
  });

  const candidateItems = getCandidates(extFeatures, index);
  const { TOP_N } = config.thresholds;

  // Calcular score para cada candidato
  const scored = candidateItems.map((item) => {
    const scoreResult = computeScore(extFeatures, item.features);
    return {
      internal_id:   item.id,
      internal_name: item.name,
      scoreTotal:    scoreResult.scoreTotal,
      breakdown:     scoreResult.breakdown,
      productType:   scoreResult.productType,
      weights:       scoreResult.weights,
      explanation:   generateExplanation(extFeatures, item.features, scoreResult),
    };
  });

  // Ordenar por score desc
  scored.sort((a, b) => b.scoreTotal - a.scoreTotal);

  const topN = scored.slice(0, TOP_N);
  const matchDecision = makeDecision(topN);
  const top1Score = topN[0]?.scoreTotal || 0;
  const top2Score = topN[1]?.scoreTotal || 0;
  const ambiguous = top1Score >= config.thresholds.REVIEW_MIN &&
                    (top1Score - top2Score) < config.thresholds.AUTO_MIN_GAP &&
                    top2Score >= config.thresholds.REVIEW_MIN;

  return {
    externalRow:   extRow,
    extFeatures,
    candidates:    topN,
    matchDecision,
    ambiguous,
  };
}

/**
 * Procesa todas las filas externas del Excel.
 *
 * @param {object[]} externalRows filas del Excel externo (objetos planos)
 * @param {object[]} internalProducts productos internos de SoftRestaurant
 * @returns {object[]} resultados con candidatos y decisiones
 */
function processAll(externalRows, internalProducts) {
  if (!internalProducts || internalProducts.length === 0) {
    throw new Error('internalProducts está vacío. No hay productos internos para comparar.');
  }

  console.log(`[matcher] Construyendo índice con ${internalProducts.length} productos internos...`);
  const index = buildIndex(internalProducts);
  console.log(`[matcher] Índice listo. Procesando ${externalRows.length} filas externas...`);

  const results = externalRows.map((row, i) => {
    const result = matchRow(row, index);
    if ((i + 1) % 50 === 0 || i === externalRows.length - 1) {
      console.log(`[matcher] Procesadas ${i + 1}/${externalRows.length} filas...`);
    }
    return result;
  });

  // Resumen estadístico
  const stats = { AUTO: 0, REVIEW: 0, NO_MATCH: 0 };
  for (const r of results) stats[r.matchDecision]++;
  console.log(`[matcher] Resultado: AUTO=${stats.AUTO}, REVIEW=${stats.REVIEW}, NO_MATCH=${stats.NO_MATCH}`);

  return results;
}

module.exports = {
  buildIndex,
  getCandidates,
  makeDecision,
  matchRow,
  processAll,
};