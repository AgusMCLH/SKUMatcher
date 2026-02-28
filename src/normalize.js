/**
 * normalize.js
 * Utilidades de normalización de texto.
 * Trabaja en UPPERCASE para consistencia con los datos de SoftRestaurant.
 * NO elimina tamaños ni variantes, solo limpia para comparación.
 */

'use strict';

// Mapa de caracteres con tilde → sin tilde (versión uppercase)
const ACCENT_MAP = {
  Á: 'A', À: 'A', Â: 'A', Ä: 'A', Ã: 'A',
  É: 'E', È: 'E', Ê: 'E', Ë: 'E',
  Í: 'I', Ì: 'I', Î: 'I', Ï: 'I',
  Ó: 'O', Ò: 'O', Ô: 'O', Ö: 'O', Õ: 'O',
  Ú: 'U', Ù: 'U', Û: 'U', Ü: 'U',
  Ñ: 'N', Ç: 'C',
  // también minúsculas por si el texto viene mixto
  á: 'A', à: 'A', â: 'A', ä: 'A', ã: 'A',
  é: 'E', è: 'E', ê: 'E', ë: 'E',
  í: 'I', ì: 'I', î: 'I', ï: 'I',
  ó: 'O', ò: 'O', ô: 'O', ö: 'O', õ: 'O',
  ú: 'U', ù: 'U', û: 'U', ü: 'U',
  ñ: 'N', ç: 'C',
};

/**
 * Elimina tildes y convierte a UPPERCASE.
 * @param {string} str
 * @returns {string}
 */
function removeAccents(str) {
  return str
    .toUpperCase()
    .replace(/[ÁÀÂÄÃÉÈÊËÍÌÎÏÓÒÔÖÕÚÙÛÜÑÇáàâäãéèêëíìîïóòôöõúùûüñç]/g, (char) => {
      return ACCENT_MAP[char] || char;
    });
}

/**
 * Normaliza un string para comparación:
 * 1. Uppercase
 * 2. Quita tildes
 * 3. Reemplaza puntuación (conserva dígitos, letras y espacios)
 * 4. Colapsa espacios
 *
 * NO elimina números ni unidades de medida (1L, 500ML, X2, etc.)
 *
 * @param {string} str
 * @returns {string}  texto normalizado en UPPERCASE
 */
function normalize(str) {
  if (!str || typeof str !== 'string') return '';
  return removeAccents(str)
    .replace(/[^A-Z0-9\s]/g, ' ')  // quitar puntuación, conservar letras, dígitos y espacios
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Tokeniza un string normalizado en palabras individuales.
 * @param {string} normStr  string ya normalizado (UPPERCASE)
 * @returns {string[]}
 */
function tokenize(normStr) {
  return normStr.split(/\s+/).filter((t) => t.length > 0);
}

/**
 * Similitud de Jaccard entre dos conjuntos de tokens.
 * @param {string[]} a
 * @param {string[]} b
 * @returns {number}  0..1
 */
function jaccardSimilarity(a, b) {
  if (a.length === 0 && b.length === 0) return 1;
  const setA = new Set(a);
  const setB = new Set(b);
  let intersection = 0;
  for (const t of setA) {
    if (setB.has(t)) intersection++;
  }
  const union = setA.size + setB.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

/**
 * Distancia de Levenshtein (sin dependencias externas).
 * @param {string} a
 * @param {string} b
 * @returns {number}
 */
function levenshtein(a, b) {
  const m = a.length, n = b.length;
  const dp = Array.from({ length: m + 1 }, (_, i) =>
    Array.from({ length: n + 1 }, (_, j) => (i === 0 ? j : j === 0 ? i : 0))
  );
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      if (a[i - 1] === b[j - 1]) {
        dp[i][j] = dp[i - 1][j - 1];
      } else {
        dp[i][j] = 1 + Math.min(dp[i - 1][j - 1], dp[i - 1][j], dp[i][j - 1]);
      }
    }
  }
  return dp[m][n];
}

/**
 * Similitud normalizada de Levenshtein (0..1, donde 1 = idéntico).
 * @param {string} a
 * @param {string} b
 * @returns {number}
 */
function levenshteinSimilarity(a, b) {
  if (a === b) return 1;
  const maxLen = Math.max(a.length, b.length);
  if (maxLen === 0) return 1;
  return 1 - levenshtein(a, b) / maxLen;
}

module.exports = {
  normalize,
  tokenize,
  removeAccents,
  jaccardSimilarity,
  levenshtein,
  levenshteinSimilarity,
};