# SKU Matcher

Motor de matching automático de productos en Node.js. Sincroniza el catálogo de **SoftRestaurant** con plataformas de delivery externas (PedidosYa, Rappi, etc.) resolviendo el problema de nombres inconsistentes entre sistemas.

```
"E. CARNE X2 S/GLUTEN"  ←→  "empanada de carne x2 sin gluten"  →  ✅ AUTO
```

---

## ¿Qué hace?

Lee un Excel de la plataforma de delivery, lo compara contra el JSON de productos internos de SoftRestaurant y genera un Excel de salida con el SKU asignado según el nivel de confianza del match:

| Decisión   | Qué escribe en el Excel                          |
|------------|--------------------------------------------------|
| `AUTO`     | Solo el SKU. Fila limpia, sin columnas extra     |
| `REVIEW`   | Candidatos sugeridos + métricas de auditoría     |
| `NO_MATCH` | Literal `"NO_MATCH"` en la columna SKU           |

El archivo de salida viene **ordenado**: primero todos los AUTO, luego REVIEW, luego NO_MATCH.

---

## Estructura

```
sku-matcher/
├── index.js              # Punto de entrada CLI
├── demo.js               # Demo con ejemplos de scoring en consola
├── src/
│   ├── config.js         # Umbrales, pesos, marcas y variantes configurables
│   ├── normalize.js      # Normalización UPPERCASE + Jaccard + Levenshtein
│   ├── extract.js        # Feature extraction: tamaño, variante, marca, tipo
│   ├── scorer.js         # Componentes de scoring (name, size, variant, cat, price)
│   └── matcher.js        # Motor principal: índices, candidatos, decisión
├── data/
│   ├── internal.json     # Productos internos de SoftRestaurant
│   └── output.xlsx       # Generado al ejecutar
└── tests/
    └── scorer.test.js    # 62 pruebas unitarias (node:test, Node >= 18)
```

---

## Instalación

```bash
npm install
```

Solo requiere `xlsx` (SheetJS). Sin dependencias externas raras.

---

## Uso

```bash
node index.js \
  --internal data/internal.json \
  --external productos.xlsx \
  --out productos_con_sku.xlsx
```

**Con reporte JSON** (para integraciones o UI):

```bash
node index.js \
  --internal data/internal.json \
  --external productos.xlsx \
  --out productos_con_sku.xlsx \
  --report reporte.json
```

**Demo en consola:**

```bash
node demo.js
```

**Tests:**

```bash
npm test
```

---

## Formatos de entrada

### internal.json (SoftRestaurant)

Acepta dos formatos. El sistema detecta automáticamente cuál es:

**Formato crudo de BD** (columnas originales de SR):
```json
[
  {
    "idproducto": 2702,
    "Nombre producto": "E. CARNE X2 S/GLUTEN",
    "descripcion grupo": "ALIMENTOS SIN GLUTEN",
    "precio": "265,00"
  }
]
```

**Formato mapeado** (para testing):
```json
[
  {
    "id": "2702",
    "name": "E. CARNE X2 S/GLUTEN",
    "section": "ALIMENTOS SIN GLUTEN",
    "price": 265
  }
]
```

### Excel externo (eDelivery)

Columnas requeridas: `Sección`, `Nombre`, `Precio`, `SKU`

---

## Formato de salida

### Filas AUTO
Solo se completa la columna `SKU` con el `idproducto`. El resto de la fila queda igual que el original.

### Filas REVIEW
Se agregan columnas de auditoría para facilitar la revisión manual:

| Columna          | Descripción                                        |
|------------------|----------------------------------------------------|
| `MATCH_DECISION` | `REVIEW` o `REVIEW_AMBIGUOUS`                      |
| `TOP1_ID`        | ID del mejor candidato                             |
| `TOP1_NAME`      | Nombre del mejor candidato                         |
| `TOP1_SCORE`     | Score 0..1 del mejor candidato                     |
| `TOP2_ID`        | ID del segundo candidato                           |
| `TOP2_NAME`      | Nombre del segundo candidato                       |
| `TOP2_SCORE`     | Score del segundo candidato                        |
| `PRODUCT_TYPE`   | `beverage`, `food` o `other`                       |
| `EXPANDED_NAME`  | Nombre tras expansión de abreviaciones             |
| `EXPLANATION`    | Explicación textual del match                      |
| `SUGGESTIONS`    | Top 3 candidatos formateados como texto            |

### Filas NO_MATCH
Solo se escribe `"NO_MATCH"` en la columna `SKU`.

---

## Sistema de scoring

Todos los componentes devuelven un valor entre 0 y 1.

### Componentes

| Componente  | Cómo se calcula                                              |
|-------------|--------------------------------------------------------------|
| `S_name`    | Jaccard de tokens + Levenshtein + token sort + bonus substring. **Early return de 1.0 si los nombres son idénticos tras normalizar** (cubre diferencias de mayúsculas/minúsculas y tildes) |
| `S_size`    | `1 - abs(a - b) / max(a, b)` en ml. Neutral (0.5) si falta info |
| `S_variant` | Overlap de variantes con penalización fuerte por conflictos (zero vs light, doble vs simple, etc.) |
| `S_cat`     | Jaccard de tokens de sección                                 |
| `S_price`   | Diferencia relativa de precio. Neutral (0.6) si falta info   |

### Pesos por tipo de producto

| Tipo       | name | size | variant | cat  | price |
|------------|------|------|---------|------|-------|
| `beverage` | 0.49 | 0.35 | 0.10    | 0.02 | 0.04  |
| `food`     | 0.63 | 0.10 | 0.15    | 0.04 | 0.08  |
| `other`    | 0.63 | 0.10 | 0.15    | 0.04 | 0.08  |

El tipo se detecta automáticamente por marca (`coca cola`, `pepsi`…) o palabras clave (`agua`, `cerveza`…).

### Lógica de decisión

Las reglas se evalúan en orden. La primera que se cumple gana:

```
1. nombre S_name == 1.0          → AUTO     (nombre idéntico tras normalizar)
2. score >= 0.92 y gap >= 0.08   → AUTO     (match claro con ventaja sobre el 2do)
3. score >= 0.75                 → REVIEW
4. S_name >= 0.85                → REVIEW   (nombre muy similar aunque el score total sea bajo)
5. todo lo demás                 → NO_MATCH
```

---

## Normalización de nombres

El sistema trabaja siempre en **UPPERCASE** para evitar falsos negativos por diferencias de casing. El pipeline de normalización es:

```
rawName → expandAbbreviations() → normalize() → tokenize() → features
```

**Expansión de abreviaciones** (ejemplos):

| Abreviación SR | Expansión        |
|----------------|------------------|
| `E.`           | `empanada`       |
| `S/GLUTEN`     | `sin gluten`     |
| `C/`           | `con`            |
| `JAM.`         | `jamon`          |
| `MUZZA`        | `muzzarella`     |
| `NAP.`         | `napolitana`     |

Las abreviaciones se configuran en `src/config.js`.

---

## Configuración

Todo se controla desde `src/config.js`:

```js
thresholds: {
  AUTO_MIN_SCORE:  0.92,  // score mínimo para AUTO (vía score total)
  AUTO_MIN_GAP:    0.08,  // ventaja mínima sobre el 2do candidato
  REVIEW_MIN:      0.75,  // score mínimo para REVIEW
  NAME_REVIEW_MIN: 0.85,  // S_name mínimo para forzar REVIEW
  TOP_N:           5,     // cantidad de candidatos a evaluar
}
```

También se pueden ajustar: marcas conocidas (`brands`), palabras clave de bebidas (`beverageKeywords`), variantes (`variants`), pares en conflicto (`conflictingVariantPairs`) y abreviaciones (`abbreviations`).

---

## Conectar a la BD real

Cuando quieras reemplazar el JSON por una consulta real a SoftRestaurant:

```js
// En index.js, reemplazar readInternalJson() por:
const internalProducts = await fetchFromDB();
// fetchFromDB() debe retornar:
// [{ id, name, section?, price? }, ...]

const results = processAll(externalRows, internalProducts);
```

La interfaz del motor no cambia.

---

## Tests

62 pruebas unitarias cubriendo normalización, extracción de features, scoring y lógica de decisión.

```bash
npm test
# pass 62 / fail 0
```