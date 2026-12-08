"""
Acabamento de cinema da cena padrão da tela de entrada (0.372): desfoque leve (foco raso),
brilho em volta das luzes (bloom), um toque quente e grão. Uso:

    python3 pos.py entrada.png saida.webp
"""
import sys

import numpy as np
from PIL import Image, ImageFilter

src, out = sys.argv[1], sys.argv[2]
im = Image.open(src).convert('RGB')
w, h = im.size
k = max(w, h) / 1920

# Foco raso: a cena toda um pouco fora de foco (os personagens 3D ficam nítidos por cima).
soft = im.filter(ImageFilter.GaussianBlur(5 * k))
a = np.asarray(soft).astype(np.float32) / 255.0
lin = a ** 2.2

# Bloom: o que passa do limiar vaza em volta, em dois tamanhos.
lum = lin @ np.array([0.2126, 0.7152, 0.0722], dtype=np.float32)
mask = np.clip((lum - 0.2) / 0.8, 0, 1)[..., None] * lin
glow_img = Image.fromarray((np.clip(mask, 0, 1) ** (1 / 2.2) * 255).astype(np.uint8))
g1 = np.asarray(glow_img.filter(ImageFilter.GaussianBlur(22 * k))).astype(np.float32) / 255.0
g2 = np.asarray(glow_img.filter(ImageFilter.GaussianBlur(70 * k))).astype(np.float32) / 255.0
lin = lin + (g1 ** 2.2) * 1.3 + (g2 ** 2.2) * 1.1

# Toque quente e contraste suave.
lin *= np.array([1.06, 0.98, 0.88], dtype=np.float32)
res = np.clip(lin, 0, 1) ** (1 / 2.2)
res = np.clip((res - 0.5) * 1.06 + 0.5, 0, 1)

# Grão fininho (sem faixas no degradê do escuro).
rng = np.random.default_rng(7)
res = np.clip(res + rng.normal(0, 0.012, res.shape).astype(np.float32), 0, 1)

Image.fromarray((res * 255).astype(np.uint8)).save(out, 'WEBP', quality=72, method=6)
print(out, w, h)
