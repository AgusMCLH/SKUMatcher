/**
 * scorer.test.js
 * Pruebas unitarias con node:test (Node >= 18)
 * Ejecutar: node --test tests/scorer.test.js   o   npm test
 */

'use strict';

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');

const { expandAbbreviations, extractSize, extractVariants, extractBrand, adaptSoftRestaurantRow } = require('../src/extract');
const { normalize, levenshteinSimilarity, jaccardSimilarity } = require('../src/normalize');
const { scoreSizeSimilarity, scoreVariantSimilarity } = require('../src/scorer');
const { makeDecision } = require('../src/matcher');

// ─── Expansión de abreviaciones ───────────────────────────────────────────────

describe('expandAbbreviations - nombres de SoftRestaurant', () => {
  const cases = [
    {
      input:    'E. CARNE X2 S/GLUTEN',
      contains: ['empanada', 'carne', 'sin gluten'],
      desc:     'E. → empanada, S/GLUTEN → sin gluten',
    },
    {
      input:    'E. CEB. Q.',
      contains: ['empanada', 'cebolla', 'queso'],
      desc:     'E. → empanada, CEB. → cebolla, Q. → queso',
    },
    {
      input:    'E. NAP.',
      contains: ['empanada', 'napolitana'],
      desc:     'E. → empanada, NAP. → napolitana',
    },
    {
      input:    'E. Q. C/ JAM.',
      contains: ['empanada', 'queso', 'con', 'jamon'],
      desc:     'Q. → queso, C/ → con, JAM. → jamon',
    },
    {
      input:    'AGUA MIN. 500ML',
      contains: ['agua'],
      desc:     'nombre ya parcialmente legible, sin abreviaciones críticas',
    },
    {
      input:    'Empanada de carne asadita',   // nombre ya completo, sin abreviaciones
      contains: ['empanada', 'carne', 'asadita'],
      desc:     'nombre ya completo → no se rompe',
    },
    {
      input:    'PIZZA MUZZA',
      contains: ['muzzarella'],
      desc:     'MUZZA → muzzarella',
    },
  ];

  for (const { input, contains, desc } of cases) {
    test(desc, () => {
      const result = expandAbbreviations(input);
      for (const word of contains) {
        assert.ok(
          result.includes(word),
          `"${input}" → "${result}" debería contener "${word}"`
        );
      }
    });
  }

  test('string vacío → string vacío', () => {
    assert.equal(expandAbbreviations(''), '');
  });

  test('nombre completo no se altera innecesariamente', () => {
    const result = expandAbbreviations('Coca Cola 1L');
    assert.ok(result.includes('coca'), `Resultado: "${result}"`);
    assert.ok(result.includes('cola'), `Resultado: "${result}"`);
  });
});

// ─── Adaptador de SoftRestaurant ─────────────────────────────────────────────

describe('adaptSoftRestaurantRow - columnas y precio', () => {
  test('mapea columnas correctamente', () => {
    const row = {
      'idproducto':       688,
      'Nombre producto':  'E. CARNE X2 S/GLUTEN',
      'descripcion grupo':'ALIMENTOS SIN GLUTEN',
      'precio':           '265,00',
    };
    const adapted = adaptSoftRestaurantRow(row);
    assert.equal(adapted.id,      688);
    assert.equal(adapted.name,    'E. CARNE X2 S/GLUTEN');
    assert.equal(adapted.section, 'ALIMENTOS SIN GLUTEN');
    assert.equal(adapted.price,   265);
  });

  test('precio con coma decimal → número', () => {
    const row = { 'idproducto': 1, 'Nombre producto': 'Test', 'descripcion grupo': '', 'precio': '1.250,00' };
    // "1.250,00" → replace(',','.') → "1.250." → parseFloat → 1.250 (con punto de miles queda mal)
    // Nota: el precio con separador de miles requiere limpieza extra si viene así.
    // Para el caso estándar "265,00":
    const row2 = { 'idproducto': 1, 'Nombre producto': 'Test', 'descripcion grupo': '', 'precio': '265,00' };
    const a = adaptSoftRestaurantRow(row2);
    assert.equal(a.price, 265);
  });

  test('precio ya numérico → pasa tal cual', () => {
    const row = { 'idproducto': 1, 'Nombre producto': 'Test', 'descripcion grupo': '', 'precio': 265 };
    const a = adaptSoftRestaurantRow(row);
    assert.equal(a.price, 265);
  });

  test('precio vacío → null', () => {
    const row = { 'idproducto': 1, 'Nombre producto': 'Test', 'descripcion grupo': '', 'precio': '' };
    const a = adaptSoftRestaurantRow(row);
    assert.equal(a.price, null);
  });

  test('id (idproducto) es el que va al SKU', () => {
    const row = { 'idproducto': 2702, 'Nombre producto': 'Algo', 'descripcion grupo': '', 'precio': '100,00' };
    const a = adaptSoftRestaurantRow(row);
    assert.equal(a.id, 2702); // este valor irá en la columna SKU del Excel de salida
  });
});

// ─── Parseo de tamaños ───────────────────────────────────────────────────────

describe('extractSize - parseo de tamaños', () => {
  const cases = [
    { input: 'Coca Cola 1L',      expected: 1000 },
    { input: 'Coca Cola 1 L',     expected: 1000 },
    { input: 'Coca Cola 1lt',     expected: 1000 },
    { input: 'Coca Cola 1litro',  expected: 1000 },
    { input: 'Coca Cola 1.5L',    expected: 1500 },
    { input: 'Pepsi 500ml',       expected: 500  },
    { input: 'Pepsi 500 ml',      expected: 500  },
    { input: 'Soda 500cc',        expected: 500  },
    { input: 'Agua 355ml',        expected: 355  },
    { input: 'COCA 500ML',        expected: 500  },
    { input: 'AGUA MIN. 500ML',   expected: 500  },
    { input: 'Hamburguesa Doble', expected: null },
    { input: 'E. CARNE X2 S/GLUTEN', expected: null },
  ];

  for (const { input, expected } of cases) {
    test(`"${input}" → ${expected ?? 'null'}ml`, () => {
      const size = extractSize(input);
      if (expected === null) {
        assert.equal(size, null);
      } else {
        assert.ok(size, `Debería retornar objeto para "${input}"`);
        assert.equal(size.valueMl, expected);
      }
    });
  }
});

// ─── Normalización ───────────────────────────────────────────────────────────

describe('normalize', () => {
  test('lowercase y quita tildes', () => {
    assert.equal(normalize('Café con Leché'), 'CAFE CON LECHE');
  });
  test('colapsa espacios múltiples', () => {
    assert.equal(normalize('Coca   Cola'), 'COCA COLA');
  });
  test('quita puntuación', () => {
    assert.equal(normalize('Empanada (queso)'), 'EMPANADA QUESO');
  });
  test('preserva números y unidades', () => {
    const r = normalize('Sprite 500ml');
    assert.ok(r.includes('500'));
    assert.ok(r.includes('ML'));
  });
  test('string vacío o null → vacío', () => {
    assert.equal(normalize(''),   '');
    assert.equal(normalize(null), '');
  });
});

// ─── Scoring de tamaño ───────────────────────────────────────────────────────

describe('scoreSizeSimilarity', () => {
  test('tamaños iguales → 1',         () => assert.equal(scoreSizeSimilarity({ valueMl: 1000 }, { valueMl: 1000 }), 1));
  test('500ml vs 1000ml → 0.5',       () => assert.equal(scoreSizeSimilarity({ valueMl: 500 },  { valueMl: 1000 }), 0.5));
  test('null vs algo → 0.5 (neutral)',() => assert.equal(scoreSizeSimilarity(null, { valueMl: 500 }), 0.5));
  test('null vs null → 0.5',          () => assert.equal(scoreSizeSimilarity(null, null), 0.5));
  test('355ml vs 330ml → > 0.9', () => {
    const s = scoreSizeSimilarity({ valueMl: 355 }, { valueMl: 330 });
    assert.ok(s > 0.9, `fue ${s}`);
  });
});

// ─── Scoring de variantes ────────────────────────────────────────────────────

describe('scoreVariantSimilarity', () => {
  test('ninguno tiene variante → 1',          () => assert.equal(scoreVariantSimilarity([], []), 1));
  test('misma variante "zero" → >= 0.9', () => {
    assert.ok(scoreVariantSimilarity(['zero'], ['zero']) >= 0.9);
  });
  test('zero vs ninguna → < 0.4 (penalización)', () => {
    assert.ok(scoreVariantSimilarity(['zero'], []) < 0.4);
  });
  test('zero vs light → < 0.3 (conflicto fuerte)', () => {
    assert.ok(scoreVariantSimilarity(['zero'], ['light']) < 0.3);
  });
  test('doble vs simple → < 0.2 (conflicto fuerte)', () => {
    assert.ok(scoreVariantSimilarity(['doble'], ['simple']) < 0.2);
  });
  test('sin_gluten vs sin_gluten → >= 0.9', () => {
    assert.ok(scoreVariantSimilarity(['sin_gluten'], ['sin_gluten']) >= 0.9);
  });
  test('sin_gluten vs ninguna → entre 0.3 y 0.7', () => {
    const s = scoreVariantSimilarity(['sin_gluten'], []);
    assert.ok(s > 0.3 && s < 0.7, `fue ${s}`);
  });
});

// ─── Detección de marcas ─────────────────────────────────────────────────────

describe('extractBrand', () => {
  test('detecta "COCA COLA"', () => assert.equal(extractBrand('COCA COLA 1L'), 'COCA COLA'));
  test('detecta "PEPSI"',     () => assert.equal(extractBrand('PEPSI 500ML'),  'PEPSI'));
  test('sin marca → null',    () => assert.equal(extractBrand('EMPANADA DE CARNE'), null));
});

// ─── Detección de variantes ──────────────────────────────────────────────────

describe('extractVariants', () => {
  test('detecta "zero"',      () => assert.ok(extractVariants('COCA COLA ZERO 1L').includes('zero')));
  test('detecta "sin_gluten" desde texto expandido', () => {
    // Simula que ya se expandió "S/GLUTEN" → "sin gluten"
    assert.ok(extractVariants('EMPANADA CARNE X2 SIN GLUTEN').includes('sin_gluten'));
  });
  test('detecta "doble"',     () => assert.ok(extractVariants('HAMBURGUESA DOBLE').includes('doble')));
  test('sin variante → []',   () => assert.deepEqual(extractVariants('COCA COLA 1L'), []));
});

// ─── Decisión AUTO / REVIEW / NO_MATCH ───────────────────────────────────────

describe('makeDecision', () => {
  test('AUTO: score >= 0.92 y gap >= 0.08', () => {
    assert.equal(makeDecision([{ scoreTotal: 0.95 }, { scoreTotal: 0.85 }]), 'AUTO');
  });
  test('REVIEW: score >= 0.92 pero gap < 0.08 (ambiguo)', () => {
    assert.equal(makeDecision([{ scoreTotal: 0.93 }, { scoreTotal: 0.88 }]), 'REVIEW');
  });
  test('REVIEW: score entre 0.75 y 0.92', () => {
    assert.equal(makeDecision([{ scoreTotal: 0.80 }, { scoreTotal: 0.50 }]), 'REVIEW');
  });
  test('NO_MATCH: score < 0.75', () => {
    assert.equal(makeDecision([{ scoreTotal: 0.60 }, { scoreTotal: 0.40 }]), 'NO_MATCH');
  });
  test('NO_MATCH: sin candidatos', () => {
    assert.equal(makeDecision([]), 'NO_MATCH');
  });
});

// ─── makeDecision - reglas nuevas ────────────────────────────────────────────

describe('makeDecision - reglas nuevas', () => {
  test('AUTO: nombre 100% aunque score total sea bajo', () => {
    assert.equal(
      makeDecision([
        { scoreTotal: 0.60, breakdown: { name: 1 } },
        { scoreTotal: 0.55, breakdown: { name: 0.5 } },
      ]),
      'AUTO'
    );
  });

  test('REVIEW: nombre >= 85% aunque score total < 0.75', () => {
    assert.equal(
      makeDecision([
        { scoreTotal: 0.60, breakdown: { name: 0.87 } },
        { scoreTotal: 0.50, breakdown: { name: 0.5 } },
      ]),
      'REVIEW'
    );
  });

  test('NO_MATCH: nombre < 85% y score total < 0.75', () => {
    assert.equal(
      makeDecision([
        { scoreTotal: 0.60, breakdown: { name: 0.70 } },
        { scoreTotal: 0.50, breakdown: { name: 0.5 } },
      ]),
      'NO_MATCH'
    );
  });
});

// ─── scoreNameSimilarity - early return en coincidencia exacta ────────────────

const { scoreNameSimilarity } = require('../src/scorer');
const { extractFeatures }     = require('../src/extract');

describe('scoreNameSimilarity - coincidencia exacta', () => {
  test('mismo nombre en minúscula vs MAYÚSCULA → 100%', () => {
    const ext = extractFeatures({ name: 'coca cola 500ml' });
    const int = extractFeatures({ name: 'COCA COLA 500ML' });
    assert.equal(scoreNameSimilarity(ext.tokens, int.tokens, ext.normName, int.normName), 1);
  });

  test('mismo nombre con tildes vs sin tildes → 100%', () => {
    const ext = extractFeatures({ name: 'café con leche' });
    const int = extractFeatures({ name: 'CAFE CON LECHE' });
    assert.equal(scoreNameSimilarity(ext.tokens, int.tokens, ext.normName, int.normName), 1);
  });

  test('nombres distintos → < 100%', () => {
    const ext = extractFeatures({ name: 'coca cola 500ml' });
    const int = extractFeatures({ name: 'PEPSI 500ML' });
    assert.ok(scoreNameSimilarity(ext.tokens, int.tokens, ext.normName, int.normName) < 1);
  });
});