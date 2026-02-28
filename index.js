#!/usr/bin/env node
/**
 * index.js
 * Punto de entrada CLI del matcher de SKUs.
 *
 * Uso:
 *   node index.js --internal data/internal.json --external products.xlsx --out products_coded.xlsx [--report report.json]
 *
 * Argumentos:
 *   --internal  Ruta al JSON de productos internos de SoftRestaurant
 *   --external  Ruta al Excel de eDelivery (entrada)
 *   --out       Ruta de salida del Excel procesado
 *   --report    (opcional) Ruta al JSON de reporte completo
 */

'use strict';

const fs = require('fs');
const path = require('path');
const { readExternalExcel, writeOutputExcel, readInternalJson } = require('./src/excel');
const { processAll } = require('./src/matcher');

// ─── Parseo de argumentos CLI ─────────────────────────────────────────────────

function parseArgs(argv) {
  const args = {};
  for (let i = 2; i < argv.length; i++) {
    const arg = argv[i];
    if (arg.startsWith('--')) {
      const key = arg.slice(2);
      const val = argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[++i] : 'true';
      args[key] = val;
    }
  }
  return args;
}

// ─── Función principal ────────────────────────────────────────────────────────

async function main() {
  const args = parseArgs(process.argv);

  // Validar argumentos requeridos
  if (!args.internal || !args.external || !args.out) {
    console.error([
      'Error: faltan argumentos requeridos.',
      '',
      'Uso:',
      '  node index.js --internal data/internal.json --external products.xlsx --out products_coded.xlsx',
      '',
      'Opciones adicionales:',
      '  --report report.json    Exporta el reporte completo en JSON',
    ].join('\n'));
    process.exit(1);
  }

  // Verificar que los archivos de entrada existen
  for (const [argName, filePath] of [['--internal', args.internal], ['--external', args.external]]) {
    if (!fs.existsSync(filePath)) {
      console.error(`Error: el archivo ${argName} no existe: ${filePath}`);
      process.exit(1);
    }
  }

  try {
    // 1. Cargar productos internos
    console.log('\n=== SKU Matcher ===\n');
    const internalProducts = readInternalJson(args.internal);

    // 2. Leer Excel externo
    const { rows: externalRows, sheetName } = readExternalExcel(args.external);

    // 3. Procesar y matchear
    console.log('');
    const results = processAll(externalRows, internalProducts);

    // 4. Escribir Excel de salida
    console.log('');
    writeOutputExcel(args.out, results, sheetName);

    // 5. (Opcional) Exportar reporte JSON
    if (args.report) {
      const report = results.map((r) => ({
        rowIndex:      r.externalRow['Indice'] ?? null,
        externalName:  r.externalRow['Nombre'],
        externalSKU:   r.externalRow['SKU'],
        section:       r.externalRow['Sección'],
        price:         r.externalRow['Precio'],
        matchDecision: r.matchDecision,
        ambiguous:     r.ambiguous,
        productType:   r.extFeatures.productType,
        topCandidates: r.candidates.map((c) => ({
          internal_id:   c.internal_id,
          internal_name: c.internal_name,
          score:         Number(c.scoreTotal.toFixed(4)),
          breakdown:     {
            name:    Number(c.breakdown.name.toFixed(4)),
            size:    Number(c.breakdown.size.toFixed(4)),
            variant: Number(c.breakdown.variant.toFixed(4)),
            cat:     Number(c.breakdown.cat.toFixed(4)),
            price:   Number(c.breakdown.price.toFixed(4)),
          },
          explanation: c.explanation,
        })),
      }));

      const reportPath = args.report;
      fs.writeFileSync(reportPath, JSON.stringify(report, null, 2), 'utf-8');
      console.log(`[report] Reporte JSON exportado: ${reportPath}`);
    }

    console.log('\n✓ Proceso completado exitosamente.\n');

  } catch (err) {
    console.error('\nError fatal:', err.message);
    if (process.env.DEBUG) console.error(err.stack);
    process.exit(1);
  }
}

main();
