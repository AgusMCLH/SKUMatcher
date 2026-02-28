/**
 * excel.js
 * Lectura y escritura de Excel.
 *
 * readExternalExcel  → lee el Excel de eDelivery
 * writeOutputExcel   → escribe el Excel de salida con SKU = idproducto
 * readInternalJson   → lee el JSON de SoftRestaurant (con adaptación de columnas)
 */

'use strict';

const XLSX = require('xlsx');
const fs   = require('fs');
const path = require('path');
const config = require('./config');
const { adaptSoftRestaurantRow } = require('./extract');

// ─── Lectura del Excel externo (eDelivery) ────────────────────────────────────

/**
 * Lee el Excel externo de eDelivery y valida columnas requeridas.
 * @param {string} filePath
 * @returns {{ rows: object[], sheetName: string }}
 */
function readExternalExcel(filePath) {
  let workbook;
  try {
    workbook = XLSX.readFile(filePath);
  } catch (err) {
    throw new Error(`No se pudo leer el Excel: ${filePath}. ${err.message}`);
  }

  const sheetName = workbook.SheetNames[0];
  if (!sheetName) throw new Error('El Excel no tiene hojas.');

  const rows = XLSX.utils.sheet_to_json(workbook.Sheets[sheetName], { defval: null });
  if (rows.length === 0) throw new Error('El Excel está vacío.');

  const cols = Object.keys(rows[0] || {});
  for (const required of config.requiredExternalColumns) {
    if (!cols.includes(required)) {
      throw new Error(`Columna requerida faltante: "${required}". Columnas encontradas: ${cols.join(', ')}`);
    }
  }

  // Convertir Precio a número
  const processed = rows.map((row) => {
    const p = parseFloat(String(row['Precio'] || '').replace(',', '.'));
    return { ...row, Precio: isNaN(p) ? null : p };
  });

  console.log(`[excel] ${processed.length} filas leídas de "${sheetName}" (${path.basename(filePath)})`);
  return { rows: processed, sheetName };
}

// ─── Lectura de productos internos de SoftRestaurant (JSON) ──────────────────

/**
 * Lee el JSON de productos de SoftRestaurant.
 *
 * El JSON puede venir en dos formatos:
 *
 * A) Ya mapeado (para testing rápido):
 *    [{ "id": "2702", "name": "Empanada de carne", "section": "Empanadas", "price": 265 }]
 *
 * B) Crudo tal como sale de la BD (con columnas originales de SR):
 *    [{ "idproducto": 2702, "Nombre producto": "E. CARNE X2 S/GLUTEN",
 *       "descripcion grupo": "ALIMENTOS SIN GLUTEN", "precio": "265,00" }]
 *
 * El código detecta automáticamente cuál formato es.
 *
 * @param {string} jsonPath
 * @returns {Array<{ id: any, name: string, section: string, price: number|null }>}
 */
function readInternalJson(jsonPath) {
  let raw;
  try {
    raw = fs.readFileSync(jsonPath, 'utf-8');
  } catch (err) {
    throw new Error(`No se pudo leer el JSON interno: ${jsonPath}. ${err.message}`);
  }

  let products;
  try {
    products = JSON.parse(raw);
  } catch (err) {
    throw new Error(`JSON inválido: ${jsonPath}`);
  }

  if (!Array.isArray(products) || products.length === 0) {
    throw new Error(`JSON vacío o no es un array: ${jsonPath}`);
  }

  const cols = config.softRestaurantColumns;

  // Detectar si viene en formato crudo de SR (tiene la columna idproducto)
  const firstRow = products[0];
  const isRawSR = cols.id in firstRow;

  const adapted = products.map((row, i) => {
    let item;
    if (isRawSR) {
      item = adaptSoftRestaurantRow(row);
    } else {
      // Formato ya mapeado: { id, name, section, price }
      item = {
        id:      row.id,
        name:    row.name,
        section: row.section || '',
        price:   typeof row.price === 'number' ? row.price : null,
      };
    }

    // Validaciones mínimas
    if (item.id === undefined || item.id === null) {
      throw new Error(`Producto en posición ${i} sin id (idproducto)`);
    }
    if (!item.name) {
      throw new Error(`Producto en posición ${i} (id=${item.id}) sin nombre`);
    }

    return item;
  });

  console.log(`[excel] ${adapted.length} productos internos cargados de ${path.basename(jsonPath)} (formato: ${isRawSR ? 'SoftRestaurant crudo' : 'mapeado'})`);
  return adapted;
}

// ─── Escritura del Excel de salida ────────────────────────────────────────────

/**
 * Escribe el Excel de salida.
 *
 * - Columna SKU: se completa con idproducto SOLO cuando match_decision = AUTO
 * - Columnas de auditoría añadidas al final de cada fila
 * - Hoja "Resumen" con estadísticas
 *
 * @param {string}   outPath
 * @param {object[]} matchResults   resultado de processAll()
 * @param {string}   sheetName      nombre de hoja original
 */
function writeOutputExcel(outPath, matchResults, sheetName = 'Productos') {
  const outputRows = matchResults.map(({ externalRow, candidates, matchDecision, ambiguous, extFeatures }) => {
    const top1 = candidates[0];
    const top2 = candidates[1];

    const out = { ...externalRow };

    out['_decision'] = matchDecision; // usado para ordenar, se elimina antes de escribir

    if (matchDecision === 'AUTO') {
      // AUTO: solo escribir el SKU, sin columnas de auditoría
      out['SKU'] = top1 ? top1.internal_id : '';

    } else if (matchDecision === 'NO_MATCH') {
      // NO_MATCH: marcar SKU y nada más
      out['SKU'] = 'NO_MATCH';

    } else {
      // REVIEW: comportamiento completo con auditoría y sugerencias
      out['MATCH_DECISION'] = ambiguous ? matchDecision + '_AMBIGUOUS' : matchDecision;
      out['TOP1_ID']        = top1 ? top1.internal_id   : '';
      out['TOP1_NAME']      = top1 ? top1.internal_name : '';
      out['TOP1_SCORE']     = top1 ? Number(top1.scoreTotal.toFixed(4)) : '';
      out['TOP2_ID']        = top2 ? top2.internal_id   : '';
      out['TOP2_NAME']      = top2 ? top2.internal_name : '';
      out['TOP2_SCORE']     = top2 ? Number(top2.scoreTotal.toFixed(4)) : '';
      out['PRODUCT_TYPE']   = extFeatures?.productType || '';
      out['EXPANDED_NAME']  = extFeatures?.expandedName || '';
      out['EXPLANATION']    = top1 ? top1.explanation : 'Sin candidatos';
      out['SUGGESTIONS']    = candidates.slice(0, 3)
        .map((c) => `[${c.internal_id}] ${c.internal_name} (${Math.round(c.scoreTotal * 100)}%)`)
        .join(' | ');
    }

    return out;
  });

  // Ordenar: AUTO primero, luego REVIEW, luego NO_MATCH
  const DECISION_ORDER = { AUTO: 0, REVIEW: 1, NO_MATCH: 2 };
  outputRows.sort((a, b) => (DECISION_ORDER[a._decision] ?? 1) - (DECISION_ORDER[b._decision] ?? 1));
  outputRows.forEach((r) => delete r._decision);

  const ws = XLSX.utils.json_to_sheet(outputRows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, sheetName);

  // Hoja de resumen
  const total = matchResults.length;
  const count = (d) => matchResults.filter((r) => r.matchDecision === d).length;
  const pct   = (n) => total ? Math.round(n / total * 100) + '%' : '0%';
  const A = count('AUTO'), R = count('REVIEW'), N = count('NO_MATCH');
  const summaryWs = XLSX.utils.json_to_sheet([
    { Métrica: 'Total filas',   Valor: total },
    { Métrica: 'AUTO',          Valor: A,   Porcentaje: pct(A) },
    { Métrica: 'REVIEW',        Valor: R,   Porcentaje: pct(R) },
    { Métrica: 'NO_MATCH',      Valor: N,   Porcentaje: pct(N) },
    { Métrica: 'Fecha proceso', Valor: new Date().toISOString() },
  ]);
  XLSX.utils.book_append_sheet(wb, summaryWs, 'Resumen');

  XLSX.writeFile(wb, outPath);
  console.log(`[excel] Salida escrita: ${outPath}`);
  console.log(`[excel] AUTO=${A} (${pct(A)}) | REVIEW=${R} (${pct(R)}) | NO_MATCH=${N} (${pct(N)})`);
}

module.exports = { readExternalExcel, writeOutputExcel, readInternalJson };