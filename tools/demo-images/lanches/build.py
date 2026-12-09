"""Gera as fotos do Bendito Lanche (apps/api/db/demo/lanches/*.webp, manifest.json e credits.json).

As fotos saem das fotos do Unsplash já guardadas da Fumaça Burger (apps/api/db/demo/fumaca,
licença Unsplash: uso comercial livre), espelhadas, recortadas e com outro tom, para o Bendito
Lanche (restaurante de demonstração da landing) não parecer a Fumaça (que fica só para os testes).
Não baixa nada. A capa é uma montagem de três fotos. A logo sai de logo.svg com:
  node tools/demo-images/lanches/logo.mjs

Uso: python3 tools/demo-images/lanches/build.py   (precisa de Pillow: pip install pillow)
"""
import hashlib, json, os
from PIL import Image, ImageEnhance, ImageOps

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.join(HERE, '..', '..', '..', 'apps', 'api', 'db', 'demo')
SRC = os.path.join(ROOT, 'fumaca')
OUT = os.path.join(ROOT, 'lanches')
os.makedirs(OUT, exist_ok=True)
src_credits = json.load(open(os.path.join(SRC, 'credits.json'), encoding='utf-8'))

# nome no Bendito -> (foto da pasta da Fumaça, zoom, foco x, foco y)
PICKS = {
    'x-bendito': ('burger-fumaca-2', 0.9, 0.45, 0.5),
    'x-bendito-2': ('burger-fumaca', 0.92, 0.5, 0.5),
    'x-burger': ('burger-cheese', 0.9, 0.5, 0.55),
    'x-salada': ('burger-salad', 0.9, 0.5, 0.5),
    'x-bacon': ('burger-classico-2', 0.9, 0.5, 0.5),
    'x-bacon-2': ('burger-classico', 0.92, 0.5, 0.5),
    'x-egg': ('burger-egg', 0.9, 0.5, 0.5),
    'x-tudo': ('burger-triplo', 0.9, 0.5, 0.55),
    'smash': ('burger-smash-2', 0.9, 0.5, 0.5),
    'smash-2': ('burger-smash', 0.92, 0.5, 0.5),
    'x-frango': ('burger-crispy', 0.9, 0.5, 0.5),
    'veggie': ('burger-veggie-2', 0.9, 0.5, 0.5),
    'x-picanha': ('burger-picanha-2', 0.9, 0.5, 0.5),
    'x-costela': ('burger-costela', 0.9, 0.5, 0.5),
    'mini': ('burger-sliders', 0.9, 0.5, 0.5),
    'combo-bendito': ('combo-fumaca', 0.92, 0.5, 0.5),
    'combo-smash': ('combo-smash', 0.92, 0.5, 0.5),
    'combo-salada': ('combo-classico', 0.92, 0.5, 0.5),
    'batata': ('porcao-batata-2', 0.9, 0.5, 0.5),
    'batata-2': ('porcao-batata', 0.92, 0.5, 0.5),
    'batata-cheddar': ('porcao-cheddar-bacon', 0.9, 0.5, 0.5),
    'rustica': ('porcao-rustica', 0.9, 0.5, 0.5),
    'aneis': ('porcao-onion', 0.9, 0.5, 0.5),
    'iscas': ('porcao-iscas', 0.9, 0.5, 0.5),
    'asinhas': ('porcao-asinhas', 0.9, 0.5, 0.5),
    'shake-chocolate': ('shake-chocolate', 0.9, 0.5, 0.45),
    'shake-morango': ('shake-morango', 0.9, 0.5, 0.45),
    'shake-doce-leite': ('shake-doce-leite', 0.9, 0.5, 0.45),
    'shake-baunilha': ('shake-baunilha', 0.9, 0.5, 0.45),
    'limonada': ('bebida-limonada', 0.9, 0.5, 0.5),
    'limonada-suica': ('bebida-limonada-suica', 0.9, 0.5, 0.5),
    'agua-gas': ('bebida-agua-gas', 0.9, 0.5, 0.5),
    'chopp': ('bebida-chopp', 0.9, 0.5, 0.5),
    'cerveja': ('bebida-ipa', 0.9, 0.5, 0.5),
    'brownie': ('sobremesa-brownie', 0.9, 0.5, 0.5),
    'brownie-sorvete': ('sobremesa-brownie-sorvete', 0.9, 0.5, 0.5),
    'sundae': ('sobremesa-sundae', 0.9, 0.5, 0.5),
    'sundae-morango': ('sobremesa-sundae-morango', 0.9, 0.5, 0.5),
    'banner-combo': ('banner-combo', 0.9, 0.5, 0.5),
    'banner-smash': ('banner-smash', 0.9, 0.5, 0.5),
    'banner-shake': ('banner-shake', 0.9, 0.5, 0.5),
}
# Capa: três fotos lado a lado.
CAPA = ['x-bendito', 'batata', 'shake-chocolate']

manifest_path = os.path.join(OUT, 'manifest.json')
manifest = json.load(open(manifest_path)) if os.path.exists(manifest_path) else {}
previous_path = os.path.join(OUT, 'previous.json')
previous = json.load(open(previous_path)) if os.path.exists(previous_path) else {}
credits = {}


def tone(im):
    """Mais quente e um pouco mais claro que a Fumaça (que é escura, de brasa)."""
    im = ImageEnhance.Brightness(im).enhance(1.06)
    im = ImageEnhance.Color(im).enhance(1.12)
    r, g, b = im.split()
    r = r.point(lambda v: min(255, int(v * 1.04)))
    b = b.point(lambda v: int(v * 0.95))
    return Image.merge('RGB', (r, g, b))


def cut(im, tw, th, zoom, fx, fy):
    w, h = im.size
    cw, ch = int(w * zoom), int(h * zoom)
    if cw / ch > tw / th:
        cw = int(ch * tw / th)
    else:
        ch = int(cw * th / tw)
    x, y = int((w - cw) * fx), int((h - ch) * fy)
    return im.crop((x, y, x + cw, y + ch)).resize((tw, th), Image.LANCZOS)


def save(key, im):
    path = os.path.join(OUT, f'{key}.webp')
    if os.path.exists(path):
        previous[hashlib.sha256(open(path, 'rb').read()).hexdigest()] = key
    im.save(path, 'WEBP', quality=80, method=6)
    manifest[key] = {'width': im.size[0], 'height': im.size[1], 'bytes': os.path.getsize(path)}


for key, (src, zoom, fx, fy) in PICKS.items():
    im = Image.open(os.path.join(SRC, f'{src}.webp')).convert('RGB')
    wide = key.startswith('banner-')
    tw, th = (1440, 630) if wide else (1080, 810)
    save(key, tone(cut(ImageOps.mirror(im), tw, th, zoom, fx, fy)))
    credits[key] = dict(src_credits[src], note=f'espelhada e recortada de db/demo/fumaca/{src}.webp')
    print(key)

capa = Image.new('RGB', (1440, 630))
for i, key in enumerate(CAPA):
    im = Image.open(os.path.join(OUT, f'{key}.webp')).convert('RGB')
    capa.paste(cut(im, 480, 630, 1, 0.5, 0.5), (i * 480, 0))
save('capa', capa)
credits['capa'] = {'note': 'montagem de ' + ', '.join(CAPA), 'license': 'Unsplash License'}

json.dump(manifest, open(manifest_path, 'w'), indent=2, ensure_ascii=False)
for key in list(PICKS) + ['capa']:
    previous.pop(hashlib.sha256(open(os.path.join(OUT, f'{key}.webp'), 'rb').read()).hexdigest(), None)
json.dump(previous, open(previous_path, 'w'), indent=2, sort_keys=True)
json.dump(credits, open(os.path.join(OUT, 'credits.json'), 'w'), indent=2, ensure_ascii=False)
