/**
 * demo.js
 * Muestra el pipeline completo con nombres abreviados de SoftRestaurant.
 * Ejecutar: node demo.js
 */

'use strict';

const { expandAbbreviations, extractFeatures, adaptSoftRestaurantRow } = require('./src/extract');
const { computeScore, generateExplanation } = require('./src/scorer');
const { buildIndex, getCandidates, makeDecision } = require('./src/matcher');

// ─── Catálogo interno simulado (formato crudo de SoftRestaurant) ──────────────

const internalRaw = [
  { idproducto: 680, 'Nombre producto': 'E. CAPRESE',         'descripcion grupo': 'BARCAS DE QUESO',    precio: '127,00' },
  { idproducto: 681, 'Nombre producto': 'E. CEB. Q.',          'descripcion grupo': 'BARCAS DE QUESO',    precio: '127,00' },
  { idproducto: 682, 'Nombre producto': 'E. 4 QUESOS',         'descripcion grupo': 'BARCAS DE QUESO',    precio: '127,00' },
  { idproducto: 683, 'Nombre producto': 'E. LIBANESA',         'descripcion grupo': 'BARCAS DE VERDURA',  precio: '127,00' },
  { idproducto: 684, 'Nombre producto': 'E. NAP.',              'descripcion grupo': 'BARCAS DE CARNE',    precio: '127,00' },
  { idproducto: 685, 'Nombre producto': 'E. Q. C/ JAM.',        'descripcion grupo': 'BARCAS DE QUESO',    precio: '127,00' },
  { idproducto: 686, 'Nombre producto': 'E. Q. C/ MORR.',       'descripcion grupo': 'BARCAS DE QUESO',    precio: '127,00' },
  { idproducto: 687, 'Nombre producto': 'E. CRIOLLA',           'descripcion grupo': 'BARCAS DE CARNE',    precio: '127,00' },
  { idproducto: 688, 'Nombre producto': 'E. CARNE X2 S/GLUTEN', 'descripcion grupo': 'ALIMENTOS SIN GLUTEN', precio: '265,00' },
  { idproducto: 689, 'Nombre producto': 'E. HUMITA',            'descripcion grupo': 'BARCAS DE VERDURA',  precio: '127,00' },
  { idproducto: 690, 'Nombre producto': 'Empanada de carne asadita','descripcion grupo': 'BARCAS DE CARNE', precio: '127,00' },
  { idproducto: 691, 'Nombre producto': 'Empanada Olivia',       'descripcion grupo': 'BARCAS DE QUESO',   precio: '127,00' },
  { idproducto: 692, 'Nombre producto': 'COCA 1L',               'descripcion grupo': 'BEBIDAS',           precio: '1200,00' },
  { idproducto: 693, 'Nombre producto': 'COCA 500ML',            'descripcion grupo': 'BEBIDAS',           precio: '800,00' },
  { idproducto: 694, 'Nombre producto': 'AGUA MIN. 500ML',       'descripcion grupo': 'BEBIDAS',           precio: '500,00' },
];

// ─── Productos externos de eDelivery (tal como vienen del Excel) ──────────────

const externalRows = [
  { Nombre: '21 - Empanada caprese',           Sección: 'Barcas de queso (120 g.)', Precio: 127 },
  { Nombre: '11 - Empanada de cebolla y queso',Sección: 'Barcas de queso (120 g.)', Precio: 127 },
  { Nombre: '18 - Empanada cuatro quesos',     Sección: 'Barcas de queso (120 g.)', Precio: 127 },
  { Nombre: '20 - Empanada napolitana',        Sección: 'Barcas de carne (120 g.)', Precio: 127 },
  { Nombre: '40 - Empanada asadita',           Sección: 'Barcas de carne (120 g.)', Precio: 127 },
  { Nombre: 'Empanada de queso con jamón',     Sección: 'Barcas de queso (120 g.)', Precio: 127 },
  { Nombre: 'Empanada carne sin gluten x2',    Sección: 'Nuevo! Alimentos sin gluten', Precio: 265 },
  { Nombre: 'Coca Cola 1L',                    Sección: 'Bebidas',                  Precio: 1200 },
  { Nombre: 'Agua mineral 500ml',              Sección: 'Bebidas',                  Precio: 500 },
];

// ─── Adaptar y construir índice interno ───────────────────────────────────────

const internalProducts = internalRaw.map(adaptSoftRestaurantRow);
const index = buildIndex(internalProducts);

// ─── Mostrar expansión de abreviaciones ───────────────────────────────────────

console.log('='.repeat(80));
console.log('EXPANSIÓN DE ABREVIACIONES (SoftRestaurant → texto legible)');
console.log('='.repeat(80));
for (const p of internalProducts) {
  const expanded = expandAbbreviations(p.name);
  if (expanded !== p.name.toLowerCase()) {
    console.log(`  [${p.id}] "${p.name}"  →  "${expanded}"`);
  } else {
    console.log(`  [${p.id}] "${p.name}"  (sin cambios)`);
  }
}

// ─── Mostrar matching ────────────────────────────────────────────────────────

console.log('\n' + '='.repeat(80));
console.log('MATCHING: eDelivery  →  SoftRestaurant');
console.log('='.repeat(80));

for (const row of externalRows) {
  const extFeatures = extractFeatures({
    name:    row.Nombre,
    section: row.Sección,
    price:   row.Precio,
  });

  const candidates = getCandidates(extFeatures, index);
  const scored = candidates
    .map((item) => {
      const sr = computeScore(extFeatures, item.features);
      return {
        id:          item.id,
        name:        item.name,
        expanded:    item.features.expandedName,
        scoreTotal:  sr.scoreTotal,
        breakdown:   sr.breakdown,
        productType: sr.productType,
        weights:     sr.weights,
        explanation: generateExplanation(extFeatures, item.features, sr),
      };
    })
    .sort((a, b) => b.scoreTotal - a.scoreTotal)
    .slice(0, 3);

  const decision = makeDecision(scored);
  const gap = scored[0] && scored[1] ? scored[0].scoreTotal - scored[1].scoreTotal : 0;

  console.log(`\n▶ eDelivery : "${row.Nombre}"`);
  console.log(`  Sección   : ${row.Sección} | Precio: $${row.Precio}`);
  console.log(`  Tipo      : ${extFeatures.productType.toUpperCase()} | Expanded: "${extFeatures.expandedName}"`);
  console.log(`  Variantes : [${extFeatures.variantKeys.join(', ') || 'ninguna'}]`);
  console.log(`  Top candidatos SR:`);

  for (let i = 0; i < scored.length; i++) {
    const c = scored[i];
    const bd = c.breakdown;
    console.log(`    ${i + 1}. [idproducto=${c.id}] "${c.name}"  →  expanded: "${c.expanded}"`);
    console.log(`       Score: ${pct(c.scoreTotal)}  |  nombre:${pct(bd.name)} tamaño:${pct(bd.size)} variante:${pct(bd.variant)} cat:${pct(bd.cat)}`);
  }

  const sku = decision === 'AUTO' ? `SKU = ${scored[0].id}  ✅` : '(no se completa)';
  console.log(`  → DECISIÓN: ${decision} (gap: ${pct(gap)})  |  ${sku}`);
}

console.log('\n' + '='.repeat(80));
console.log('Fin del demo');
console.log('='.repeat(80));

function pct(v) { return Math.round((v || 0) * 100) + '%'; }
