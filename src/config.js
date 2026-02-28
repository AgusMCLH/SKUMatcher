/**
 * config.js
 * Diccionarios y umbrales configurables para el matcher de SKUs.
 */

'use strict';

module.exports = {

  // ─── Umbrales de decisión ──────────────────────────────────────────────────
  thresholds: {
    AUTO_MIN_SCORE:  0.92,
    AUTO_MIN_GAP:    0.08,
    REVIEW_MIN:      0.75,
    NAME_REVIEW_MIN: 0.85, // si el score de nombre >= 85%, forzar REVIEW aunque el score total sea bajo
    TOP_N:           5,
  },

  // ─── Mapeo de columnas de SoftRestaurant ─────────────────────────────────
  // Editar aquí si tu query devuelve columnas con nombres distintos.
  // El valor de `id` (idproducto) es lo que se escribe en la columna SKU del Excel.
  softRestaurantColumns: {
    id:      'idproducto',
    name:    'Nombre producto',
    section: 'descripcion grupo',
    price:   'precio',           // puede venir como "265,00" (string con coma)
  },

  // ─── Abreviaciones de SoftRestaurant ─────────────────────────────────────
  // Clave: token tal como aparece en el nombre (se compara en UPPERCASE)
  // Valor: expansión en minúsculas
  // El código ordena automáticamente de más largo a más corto para evitar
  // que "S/" reemplace antes que "S/GLUTEN".
  abbreviations: {
    // ── Tipos de producto ──
    'EMP.':     'empanada',
    'E.':       'empanada',
    'EMPAN.':   'empanada',
    'PIZZ.':    'pizza',
    'HAMB.':    'hamburguesa',
    'MIL.':     'milanesa',
    'MILAG.':   'milanesa',
    'TART.':    'tarta',
    'PAST.':    'pasta',
    'CALC.':    'calzone',
    'QUESAD.':  'quesadilla',
    'PIZZETA':  'pizzeta',
    'BARCA':    'barca',

    // ── Modificadores compuestos (procesar ANTES que los simples) ──
    'S/GLUTEN': 'sin gluten',
    'S/TACC':   'sin tacc',
    'S/SAL':    'sin sal',
    'C/CEBOLLA':'con cebolla',
    'C/QUESO':  'con queso',
    'C/JAMON':  'con jamon',
    'C/POLLO':  'con pollo',

    // ── Preposiciones / partículas ──
    'S/':       'sin',
    'C/':       'con',

    // ── Ingredientes ──
    'Q.':       'queso',
    'QUES.':    'queso',
    'CEB.':     'cebolla',
    'JAM.':     'jamon',
    'POLL.':    'pollo',
    'CARN.':    'carne',
    'VERD.':    'verdura',
    'MUZZA':    'muzzarella',
    'MUZZ.':    'muzzarella',
    'MOZ.':     'mozzarella',
    'MOZZ.':    'mozzarella',
    'ESP.':     'espinaca',
    'CHAMP.':   'champignon',
    'TOMAT.':   'tomate',
    'ROQU.':    'roquefort',
    'RIC.':     'ricotta',

    // ── Tamaño / presentación ──
    'DBL.':     'doble',
    'TRIP.':    'triple',
    'FAM.':     'familiar',
    'IND.':     'individual',
    'INDIV.':   'individual',
    'GOUR.':    'gourmet',
    'ESPEC.':   'especial',
    'CLAS.':    'clasico',
    'NAP.':     'napolitana',
    'NAPO.':    'napolitana',
    'GRAT.':    'gratinado',
    'VEG.':     'vegano',

    // ── Bebidas ──
    'GAR.':     'gaseosa',
    'LIM.':     'limon',
    'NAR.':     'naranja',
    'FRES.':    'frutilla',
    'MENT.':    'menta',
  },

  // ─── Marcas conocidas ─────────────────────────────────────────────────────
  brands: [
    'coca cola', 'pepsi', 'sprite', 'fanta', 'manaos', '7up', 'seven up',
    'schweppes', 'powerade', 'gatorade', 'monster', 'red bull', 'crush',
    'agua mineral', 'villavicencio', 'santa maria', 'ser', 'aquarius',
    'cerveza', 'quilmes', 'brahma', 'heineken', 'budweiser', 'stella artois',
    'corona', 'imperial', 'andes', 'schneider',
    'jugo', 'cepita', 'hit', 'baggio', 'tropicana',
  ],

  // ─── Keywords que identifican bebidas ────────────────────────────────────
  beverageKeywords: [
    'coca', 'pepsi', 'sprite', 'fanta', 'agua', 'jugo', 'gaseosa',
    'cerveza', 'soda', 'bebida', 'limonada', 'naranjada', 'te', 'cafe',
    'cola', 'schweppes', 'tonica', 'monster', 'energizante',
    'powerade', 'gatorade', 'manaos', 'cepita', 'baggio',
  ],

  // ─── Variantes ───────────────────────────────────────────────────────────
  variants: [
    { key: 'zero',       tokens: ['zero', 'sin azucar'] },
    { key: 'light',      tokens: ['light', 'lite'] },
    { key: 'diet',       tokens: ['diet'] },
    { key: 'sin_gluten', tokens: ['sin gluten', 'sin tacc'] },
    { key: 'vegano',     tokens: ['vegano', 'vegana'] },
    { key: 'limon',      tokens: ['limon', 'lemon'] },
    { key: 'naranja',    tokens: ['naranja', 'orange'] },
    { key: 'frutilla',   tokens: ['frutilla', 'strawberry'] },
    { key: 'doble',      tokens: ['doble', 'double'] },
    { key: 'simple',     tokens: ['simple'] },
    { key: 'triple',     tokens: ['triple'] },
    { key: 'grande',     tokens: ['grande', 'xl', 'familiar'] },
    { key: 'mediano',    tokens: ['mediano', 'medium'] },
    { key: 'pequeño',    tokens: ['pequeño', 'chico', 'small'] },
    { key: 'napolitana', tokens: ['napolitana'] },
    { key: 'gratinado',  tokens: ['gratinado'] },
  ],

  // ─── Pares de variantes en conflicto ─────────────────────────────────────
  conflictingVariantPairs: [
    ['zero',    'light'],
    ['doble',   'simple'],
    ['doble',   'triple'],
    ['simple',  'triple'],
    ['grande',  'mediano'],
    ['grande',  'pequeño'],
    ['mediano', 'pequeño'],
  ],

  // ─── Packaging ───────────────────────────────────────────────────────────
  packagingKeywords: {
    lata:    ['lata', 'can'],
    botella: ['botella', 'bottle', 'pet'],
    tetra:   ['tetra', 'caja', 'brick'],
    vaso:    ['vaso'],
    jarra:   ['jarra'],
  },

  // ─── Pesos de scoring ────────────────────────────────────────────────────
  weights: {
    // cat reducido al 30% de su valor original (0.06→0.02, 0.12→0.04).
    // La diferencia se suma a name para mantener el total en 1.
    beverage: { name: 0.49, size: 0.35, variant: 0.10, cat: 0.02, price: 0.04 },
    food:     { name: 0.63, size: 0.10, variant: 0.15, cat: 0.04, price: 0.08 },
    other:    { name: 0.63, size: 0.10, variant: 0.15, cat: 0.04, price: 0.08 },
  },

  // ─── Columnas requeridas del Excel externo (eDelivery) ───────────────────
  requiredExternalColumns: ['Sección', 'Nombre', 'Precio', 'SKU'],
};