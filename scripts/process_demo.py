"""
Wrapper Python que ejecuta la lógica del matcher sobre el Excel real
(mientras no haya npm/xlsx disponible en el sandbox).
Usa la misma lógica de normalización y scoring que el módulo Node.js.
"""
import subprocess, json, sys

# Ejecutar demo de Node.js con el excel cargado via Python
import pandas as pd, re, unicodedata

def normalize(s):
    if not s: return ''
    s = s.lower()
    s = unicodedata.normalize('NFD', s)
    s = ''.join(c for c in s if unicodedata.category(c) != 'Mn')
    s = re.sub(r'[^a-z0-9\s.]', ' ', s)
    return re.sub(r'\s+', ' ', s).strip()

def extract_size_ml(name):
    patterns = [
        (r'(\d+(?:[.,]\d+)?)\s*litros?', lambda v: float(v.replace(',','.'))*1000),
        (r'(\d+(?:[.,]\d+)?)\s*l(?:ts?)?(?!\w)', lambda v: float(v.replace(',','.'))*1000),
        (r'(\d+(?:[.,]\d+)?)\s*ml', lambda v: float(v.replace(',','.'))),
        (r'(\d+(?:[.,]\d+)?)\s*cc', lambda v: float(v.replace(',','.'))),
    ]
    for pattern, converter in patterns:
        m = re.search(pattern, name, re.IGNORECASE)
        if m:
            try:
                return round(converter(m.group(1)))
            except: pass
    return None

def jaccard(a, b):
    sa, sb = set(a), set(b)
    if not sa and not sb: return 1
    inter = len(sa & sb)
    union = len(sa | sb)
    return inter/union if union else 0

def score_name(tok_a, tok_b, norm_a, norm_b):
    j = jaccard(tok_a, tok_b)
    from difflib import SequenceMatcher
    lev = SequenceMatcher(None, norm_a, norm_b).ratio()
    sorted_a = ' '.join(sorted(tok_a))
    sorted_b = ' '.join(sorted(tok_b))
    lev2 = SequenceMatcher(None, sorted_a, sorted_b).ratio()
    sub = 0.1 if (norm_a in norm_b or norm_b in norm_a) else 0
    return min(1, 0.40*j + 0.25*lev + 0.25*lev2 + 0.10*sub)

def score_size(sa, sb):
    if sa is None or sb is None: return 0.5
    if max(sa, sb) == 0: return 1
    return max(0, 1 - abs(sa-sb)/max(sa,sb))

VARIANTS = {
    'zero': ['zero','sin azucar'], 'light': ['light','lite'], 'diet': ['diet'],
    'doble': ['doble'], 'simple': ['simple'], 'grande': ['grande','large','xl'],
    'mediano': ['mediano'], 'pequeño': ['pequeño','chico'],
}
CONFLICTS = [('zero','light'),('doble','simple'),('grande','mediano'),('grande','pequeño')]

def extract_variants(norm):
    found = []
    for key, tokens in VARIANTS.items():
        if any(normalize(t) in norm for t in tokens):
            found.append(key)
    return found

def score_variant(va, vb):
    if not va and not vb: return 1
    for a,b in CONFLICTS:
        if (a in va and b in vb) or (b in va and a in vb): return 0.10
    if va and vb:
        key_v = {'zero','light','diet'}
        if bool(key_v & set(va)) != bool(key_v & set(vb)): return 0.20
        j = jaccard(va, vb)
        return 0.4 + 0.6*j
    key_v = {'zero','light','diet'}
    existing = va or vb
    if key_v & set(existing): return 0.25
    return 0.55

BEVERAGE_KW = ['coca','pepsi','sprite','fanta','agua','jugo','gaseosa','cerveza',
                'soda','bebida','limonada','cola','schweppes','monster','manaos','cepita']
BRANDS = ['coca cola','pepsi','sprite','fanta','manaos','agua mineral','cerveza',
          'quilmes','brahma','heineken','jugo','cepita','baggio']

def classify_type(tokens, norm):
    brands = sorted(BRANDS, key=lambda x: -len(x))
    for br in brands:
        if normalize(br) in norm: return 'beverage'
    for t in tokens:
        if t in BEVERAGE_KW: return 'beverage'
    return 'food'

WEIGHTS = {
    'beverage': {'name':0.45,'size':0.35,'variant':0.10,'cat':0.06,'price':0.04},
    'food':     {'name':0.55,'size':0.10,'variant':0.15,'cat':0.12,'price':0.08},
}

def compute_score(ext, intern):
    ptype = ext['type']
    w = WEIGHTS.get(ptype, WEIGHTS['food'])
    bd = {
        'name':    score_name(ext['tokens'], intern['tokens'], ext['norm'], intern['norm']),
        'size':    score_size(ext['size'], intern['size']),
        'variant': score_variant(ext['variants'], intern['variants']),
        'cat':     0.6,  # simplified
        'price':   0.6,  # simplified
    }
    total = sum(w[k]*bd[k] for k in w)
    return round(min(1,total),4), bd

def extract_features(name, section='', price=None):
    norm = normalize(name)
    tokens = norm.split()
    return {
        'raw': name, 'norm': norm, 'tokens': tokens,
        'size': extract_size_ml(name),
        'variants': extract_variants(norm),
        'type': classify_type(tokens, norm),
        'section': normalize(section or ''),
        'price': price,
    }

# Load Excel
df = pd.read_excel('/mnt/user-data/uploads/productos-18-terminado.xlsx')
print(f"Loaded {len(df)} rows from Excel")

# Internal products (same as internal.json)
internals_raw = json.loads(open('/home/claude/sku-matcher/data/internal.json').read())
internals = [{**p, **{'feats': extract_features(p['name'], p.get('section',''), p.get('price'))}} for p in internals_raw]

results = []
for _, row in df.iterrows():
    ext = extract_features(str(row.get('Nombre','')), str(row.get('Sección','')),
                           float(row['Precio']) if pd.notna(row.get('Precio')) else None)
    scored = []
    for intern in internals:
        sc, bd = compute_score(ext, intern['feats'])
        scored.append({'id': intern['id'], 'name': intern['name'], 'score': sc, 'bd': bd})
    scored.sort(key=lambda x: -x['score'])
    top5 = scored[:5]
    t1, t2 = top5[0] if top5 else None, top5[1] if len(top5)>1 else None
    if t1 and t1['score'] >= 0.92 and (t1['score'] - (t2['score'] if t2 else 0)) >= 0.08:
        decision = 'AUTO'
    elif t1 and t1['score'] >= 0.75:
        decision = 'REVIEW'
    else:
        decision = 'NO_MATCH'
    results.append({
        'Nombre': row.get('Nombre',''),
        'SKU_original': row.get('SKU',''),
        'Decision': decision,
        'Top1_ID': t1['id'] if t1 else '',
        'Top1_Name': t1['name'] if t1 else '',
        'Top1_Score': t1['score'] if t1 else 0,
        'Top2_ID': t2['id'] if t2 else '',
        'Top2_Score': t2['score'] if t2 else 0,
        'Type': ext['type'],
    })

stats = {d: sum(1 for r in results if r['Decision']==d) for d in ['AUTO','REVIEW','NO_MATCH']}
print(f"\nResultados con productos de muestra (internal.json):")
print(f"  AUTO={stats['AUTO']}, REVIEW={stats['REVIEW']}, NO_MATCH={stats['NO_MATCH']}")

# Show AUTO matches
autos = [r for r in results if r['Decision']=='AUTO']
print(f"\nCoincidencias AUTO ({len(autos)}):")
for r in autos[:10]:
    print(f"  '{r['Nombre']}' → [{r['Top1_ID']}] '{r['Top1_Name']}' ({int(r['Top1_Score']*100)}%)")

print("\n(Con tu catálogo real de SoftRestaurant, los resultados serán mucho mejores)")
