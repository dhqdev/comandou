#!/usr/bin/env python3
"""
Nota de voz com som de estúdio (0.386, pedido do David: "usar as bibliotecas python que melhoram
o áudio... e ficar bem profissional").

A API chama este programa para cada áudio gravado na caixa do WhatsApp e no Suporte
(`apps/api/src/common/voice-enhance.ts`). Entra o áudio do navegador (OGG/Opus do Chrome e do
Firefox, WebM, ou MP4/AAC do Safari) pelo stdin; sai a nota de voz em OGG/Opus pelo stdout e, na
última linha do stderr, `@@stats {json}` com o que foi feito. Qualquer falha sai com código
diferente de 0 e a API manda o áudio original (o áudio nunca deixa de ir).

A cadeia, na ordem de um estúdio de podcast:

  1. Decodifica com o ffmpeg (formato fixo pelo tipo que a API conferiu no conteúdo; só arquivo
     local, nada de rede nem listas de reprodução) para mono 48 kHz.
  2. Tira o zumbido grave (passa-altas de 80 Hz: mão no celular, vento, geladeira, motor).
  3. Mede o ruído de fundo nos trechos em silêncio e tira o ruído com o noisereduce (filtro
     espectral), mais forte quanto pior a gravação: gravação limpa só recebe um polimento leve
     (o navegador já tira parte do ruído e tirar de novo deixa a voz "de lata").
  4. Corta o silêncio do começo e do fim (o toque no botão de gravar e o tempo até começar a
     falar), sempre com uma folga para não comer sílaba.
  5. Equaliza a voz: menos "som de caixa" em 300 Hz, mais presença em 3 kHz e corte do chiado
     acima de 14 kHz (scipy.signal).
  6. Compressor suave (3:1) com expansor nos intervalos: a voz fica sempre no mesmo volume, sem
     subir o ruído entre as palavras.
  7. Volume padrão de -16 LUFS (filtros K do pyloudnorm, ITU-R BS.1770, o padrão dos podcasts
     no celular) e limitador em -1,5 dB: todo áudio sai com a mesma altura, sem estourar.
  8. Codifica em Opus 48 kb/s (ffmpeg), o formato da nota de voz do WhatsApp.

Memória: o programa roda dentro do contêiner da API (limite de 512 MB), então o áudio fica em
arquivos temporários (np.memmap) e cada etapa trabalha em pedaços (10 s; 3 s no filtro de ruído).
Um áudio de 5 minutos usa o mesmo que um de 10 segundos (uns 110 MB, o teste confere).

Uso: voice_enhance.py --format ogg|webm|mp4|mp3 < entrada > saida.ogg
     voice_enhance.py --selftest (confere bibliotecas e ffmpeg; roda no build da imagem)
"""

from __future__ import annotations

import argparse
import json
import os
import subprocess
import sys
import tempfile

import numpy as np
from scipy import signal

RATE = 48000
FRAME = 960  # 20 ms
CHUNK = 10 * RATE  # pedaço de trabalho: múltiplo de FRAME, de 240 e de 120 amostras
TARGET_LUFS = -16.0
CEILING_DB = -1.5
MAX_SECONDS = 600
MAX_INPUT_BYTES = 20 * 1024 * 1024
OPUS_BITRATE = "48k"
FFMPEG = os.environ.get("VOICE_ENHANCE_FFMPEG", "ffmpeg")
# Tipo que a API conferiu no conteúdo -> demuxer do ffmpeg (nunca a detecção automática).
FORMATS = {"ogg": "ogg", "webm": "matroska", "mp4": "mov", "mp3": "mp3", "wav": "wav"}
FFMPEG_BASE = ["-nostdin", "-hide_banner", "-loglevel", "error", "-threads", "1"]


# ------------------------------------------------------------------ ffmpeg


def run_ffmpeg(args: list[str], data: bytes | None = None, timeout: float = 120) -> bytes:
    r = subprocess.run(
        [FFMPEG, *FFMPEG_BASE, *args],
        input=data,
        capture_output=True,
        timeout=timeout,
        check=False,
    )
    if r.returncode != 0:
        raise RuntimeError(f"ffmpeg: {r.stderr.decode(errors='replace')[-300:]}")
    return r.stdout


def decode_to(src: str, dst: str, fmt: str) -> None:
    demuxer = FORMATS.get(fmt)
    if not demuxer:
        raise ValueError(f"formato não aceito: {fmt}")
    run_ffmpeg(
        [
            "-protocol_whitelist", "file",
            "-f", demuxer,
            "-i", src,
            "-map", "0:a:0", "-vn", "-sn", "-dn",
            "-t", str(MAX_SECONDS),
            "-ac", "1", "-ar", str(RATE),
            "-f", "f32le", "-y", dst,
        ]
    )


ENCODE_ARGS = [
    "-c:a", "libopus", "-b:a", OPUS_BITRATE, "-vbr", "on",
    "-application", "audio", "-frame_duration", "20", "-compression_level", "8",
    "-map_metadata", "-1", "-f", "ogg",
]


def encode_file(src: str, dst: str) -> None:
    run_ffmpeg(["-f", "f32le", "-ar", str(RATE), "-ac", "1", "-i", src, *ENCODE_ARGS, "-y", dst])


# ------------------------------------------------------------------ medidas


def db_to_gain(db):
    return np.power(10.0, np.asarray(db) / 20.0)


def block_db(x: np.ndarray, n: int) -> np.ndarray:
    """Nível (dBFS) de cada pedaço de `n` amostras; o último, incompleto, conta o que tem."""
    if not len(x):
        return np.zeros(0)
    count = -(-len(x) // n)
    sq = np.zeros(count * n)
    sq[: len(x)] = np.square(np.asarray(x, dtype=np.float64))
    sizes = np.full(count, n, dtype=np.float64)
    sizes[-1] = len(x) - (count - 1) * n
    return 10 * np.log10(sq.reshape(count, n).sum(axis=1) / sizes + 1e-18)


def block_peak(x: np.ndarray, n: int) -> np.ndarray:
    count = -(-len(x) // n)
    a = np.zeros(count * n)
    a[: len(x)] = np.abs(x)
    return a.reshape(count, n).max(axis=1)


class Loudness:
    """
    LUFS integrado (ITU-R BS.1770) medido aos pedaços: os filtros K do pyloudnorm com o estado
    passando de um pedaço para o outro e o mesmo cálculo de blocos de 400 ms (75% de sobreposição)
    e portas (-70 LUFS e -10 LU) do `pyloudnorm.Meter.integrated_loudness`, sem copiar o áudio
    inteiro na memória. O teste confere que dá o mesmo número do pyloudnorm.
    """

    BIN = RATE // 10  # 100 ms

    def __init__(self) -> None:
        import pyloudnorm as pyln

        meter = pyln.Meter(RATE)
        self.stages = []
        for f in meter._filters.values():  # noqa: SLF001 (pyloudnorm fixo em 0.2.0)
            b = np.asarray(f.b, dtype=np.float64) * f.passband_gain
            a = np.asarray(f.a, dtype=np.float64)
            self.stages.append([b, a, np.zeros(max(len(a), len(b)) - 1)])
        self.bins: list[float] = []
        self.partial = 0.0
        self.partial_n = 0
        self.samples = 0

    def feed(self, x: np.ndarray) -> None:
        y = np.asarray(x, dtype=np.float64)
        for st in self.stages:
            y, st[2] = signal.lfilter(st[0], st[1], y, zi=st[2])
        sq = np.square(y)
        self.samples += len(sq)
        i = 0
        if self.partial_n:
            take = min(self.BIN - self.partial_n, len(sq))
            self.partial += float(sq[:take].sum())
            self.partial_n += take
            i = take
            if self.partial_n == self.BIN:
                self.bins.append(self.partial)
                self.partial, self.partial_n = 0.0, 0
        rest = sq[i:]
        whole = len(rest) // self.BIN
        if whole:
            self.bins.extend(rest[: whole * self.BIN].reshape(whole, self.BIN).sum(axis=1).tolist())
        tail = rest[whole * self.BIN :]
        if len(tail):
            self.partial += float(tail.sum())
            self.partial_n += len(tail)

    def integrated(self) -> float | None:
        if self.samples < int(0.5 * RATE):
            return None
        bins = np.array(self.bins + ([self.partial] if self.partial_n else []))
        blocks = int(np.round((self.samples / RATE - 0.4) / 0.1)) + 1
        z = np.array([bins[j : j + 4].sum() for j in range(blocks)]) / (0.4 * RATE)
        with np.errstate(divide="ignore"):
            lj = -0.691 + 10 * np.log10(z)
        gated = z[lj >= -70.0]
        if not len(gated):
            return None
        rel = -0.691 + 10 * np.log10(gated.mean()) - 10.0
        final = z[(lj > rel) & (lj > -70.0)]
        if not len(final):
            return None
        value = -0.691 + 10 * np.log10(final.mean())
        return float(value) if np.isfinite(value) else None


def loudness(x: np.ndarray) -> float | None:
    m = Loudness()
    for a in range(0, len(x), CHUNK):
        m.feed(x[a : a + CHUNK])
    return m.integrated()


class Sos:
    """Filtro em seções de 2ª ordem com o estado passando de um pedaço para o outro."""

    def __init__(self, sos: np.ndarray) -> None:
        self.sos = sos
        self.zi = np.zeros((sos.shape[0], 2))

    def __call__(self, x: np.ndarray) -> np.ndarray:
        y, self.zi = signal.sosfilt(self.sos, np.asarray(x, dtype=np.float64), zi=self.zi)
        return y


def peaking(freq: float, gain_db: float, q: float) -> np.ndarray:
    """Filtro de pico (RBJ) em seções de 2ª ordem."""
    a = 10 ** (gain_db / 40)
    w = 2 * np.pi * freq / RATE
    alpha = np.sin(w) / (2 * q)
    b0, b1, b2 = 1 + alpha * a, -2 * np.cos(w), 1 - alpha * a
    a0, a1, a2 = 1 + alpha / a, -2 * np.cos(w), 1 - alpha / a
    return np.array([[b0 / a0, b1 / a0, b2 / a0, 1.0, a1 / a0, a2 / a0]])


HIGHPASS = signal.butter(4, 80, btype="highpass", fs=RATE, output="sos")
EQ = np.vstack(
    [
        peaking(300, -2.5, 1.0),  # menos "som de caixa" / voz abafada
        peaking(3000, 2.0, 1.0),  # presença: a voz na frente, fácil de entender
        signal.butter(2, 14000, btype="lowpass", fs=RATE, output="sos"),  # chiado
    ]
)


# ------------------------------------------------------------------ regras


def denoise_strength(noise_db: float, snr_db: float) -> float:
    """Quanto do ruído tirar (prop_decrease do noisereduce), pela qualidade da gravação."""
    if noise_db < -72:
        return 0.0  # silêncio digital: o navegador já limpou, nada a tirar
    if snr_db >= 45:
        return 0.35
    if snr_db >= 30:
        return float(np.interp(snr_db, [30, 45], [0.75, 0.35]))
    if snr_db >= 15:
        return float(np.interp(snr_db, [15, 30], [0.9, 0.75]))
    return 0.9


def speech_bounds(levels: np.ndarray, noise_db: float) -> tuple[int, int] | None:
    """Primeira e última fala (pedaços de 20 ms), ignorando estalos menores que 100 ms."""
    gate = max(noise_db + 10, -55.0)
    loud = np.concatenate([[False], levels > gate, [False]])
    edges = np.flatnonzero(np.diff(loud.astype(np.int8)))
    runs = [(s, e) for s, e in zip(edges[::2], edges[1::2]) if e - s >= 5]
    if not runs:
        return None
    return int(runs[0][0]), int(runs[-1][1])


def trim_points(n: int, levels: np.ndarray, noise_db: float) -> tuple[int, int]:
    """Amostras a cortar no começo e no fim (só silêncio, com folga)."""
    bounds = speech_bounds(levels, noise_db)
    if not bounds or n < RATE:
        return 0, 0
    a = max(0, bounds[0] * FRAME - int(0.25 * RATE))
    b = min(n, bounds[1] * FRAME + int(0.35 * RATE))
    if b - a < int(0.5 * RATE):
        return 0, 0
    head = a if a >= int(0.15 * RATE) else 0
    tail = n - b if n - b >= int(0.15 * RATE) else 0
    return head, tail


def smooth_gain(target_db: np.ndarray, block_s: float, attack_s: float, release_s: float) -> np.ndarray:
    """Suaviza o ganho bloco a bloco: desce rápido (ataque) e volta devagar (soltura)."""
    att = np.exp(-block_s / attack_s)
    rel = np.exp(-block_s / release_s)
    out = np.empty(len(target_db))
    g = 0.0
    for i, t in enumerate(target_db.tolist()):
        coef = att if t < g else rel
        g = coef * g + (1 - coef) * t
        out[i] = g
    return out


def compressor_db(level: np.ndarray, noise_db: float) -> np.ndarray:
    """Compressor 3:1 (joelho de 6 dB em -20 dBFS) + expansor 1:2 abaixo da voz (até -9 dB)."""
    threshold, ratio, knee = -20.0, 3.0, 6.0
    over = level - threshold
    comp = np.where(
        over <= -knee / 2,
        0.0,
        np.where(
            over >= knee / 2,
            -over * (1 - 1 / ratio),
            -((over + knee / 2) ** 2) / (2 * knee) * (1 - 1 / ratio),
        ),
    )
    open_at = max(noise_db + 8, -60.0)
    expand = np.clip(level - open_at, -9.0, 0.0)
    return smooth_gain(comp + expand, 240 / RATE, 0.008, 0.15)


def limiter_db(peak: np.ndarray, gain_db: float) -> np.ndarray:
    """Ganho do limitador por bloco de 2,5 ms, olhando 5 ms à frente: nenhum pico passa do teto."""
    need = np.minimum(0.0, CEILING_DB - (20 * np.log10(np.maximum(peak, 1e-9)) + gain_db))
    ahead = need.copy()
    for k in (1, 2):
        ahead[:-k] = np.minimum(ahead[:-k], need[k:])
    ahead[1:] = np.minimum(ahead[1:], need[:-1])
    return np.minimum(smooth_gain(ahead, 120 / RATE, 0.0005, 0.06), ahead)


def at_samples(gain_db: np.ndarray, n: int, a: int, b: int) -> np.ndarray:
    """Ganho por amostra entre `a` e `b`, a partir do ganho de cada bloco de `n` amostras."""
    first = max(0, a // n - 1)
    last = min(len(gain_db), b // n + 2)
    centers = (np.arange(first, last) + 0.5) * n
    return np.interp(np.arange(a, b), centers, gain_db[first:last])


def spans(n: int, size: int = CHUNK):
    for a in range(0, n, size):
        yield a, min(n, a + size)


# ------------------------------------------------------------------ cadeia


def enhance_file(raw: str, out: str, work: str) -> dict:
    """`raw` e `out`: amostras float32 de 48 kHz. `work`: arquivo de trabalho do mesmo tamanho."""
    import noisereduce as nr

    a_buf = np.memmap(raw, dtype="<f4", mode="r+")
    n = len(a_buf)
    if not n:
        raise ValueError("áudio vazio")
    stats: dict = {"inSeconds": round(n / RATE, 2)}

    # 1. passa-altas (no lugar) e o nível de cada 20 ms
    hp = Sos(HIGHPASS)
    levels = []
    for a, b in spans(n):
        y = hp(np.nan_to_num(a_buf[a:b], nan=0.0, posinf=0.0, neginf=0.0))
        a_buf[a:b] = y
        levels.append(block_db(y, FRAME))
    a_buf.flush()
    levels = np.concatenate(levels)
    noise_db = float(np.percentile(levels, 10))
    snr = float(np.percentile(levels, 95)) - noise_db
    strength = denoise_strength(noise_db, snr)
    stats.update(noiseDb=round(noise_db, 1), snrDb=round(snr, 1), denoise=round(strength, 2))

    # 2. ruído: perfil tirado dos silêncios deste áudio, aplicado em pedaços de 3 s (o filtro do
    #    noisereduce usa uns 12 MB por segundo de áudio; o pedaço leva uma folga de cada lado)
    b_buf = np.memmap(work, dtype="<f4", mode="w+", shape=(n,))
    quiet = np.flatnonzero(levels <= noise_db + 3)
    mode = "nenhum"
    noise = None
    if strength > 0 and len(quiet) >= 15:
        pick = quiet[np.linspace(0, len(quiet) - 1, min(len(quiet), 150)).astype(int)]
        noise = np.concatenate(
            [np.asarray(a_buf[i * FRAME : (i + 1) * FRAME], dtype=np.float64) for i in pick]
        )
        mode = "perfil"
    elif strength > 0:
        mode = "adaptativo"
    seg, pad = 3 * RATE, int((0.25 if mode == "perfil" else 1.0) * RATE)
    clean = []
    for a, b in spans(n, seg):
        if mode == "nenhum":
            y = np.asarray(a_buf[a:b], dtype=np.float64)
        else:
            lo, hi = max(0, a - pad), min(n, b + pad)
            piece = np.asarray(a_buf[lo:hi], dtype=np.float64)
            common = dict(
                y=piece,
                sr=RATE,
                prop_decrease=strength,
                n_fft=2048,
                freq_mask_smooth_hz=400,
                time_mask_smooth_ms=60,
                chunk_size=len(piece) + 1,
                padding=4096,
                n_jobs=1,
            )
            if mode == "perfil":
                y = nr.reduce_noise(
                    y_noise=noise, stationary=True, n_std_thresh_stationary=1.5, **common
                )
            else:
                y = nr.reduce_noise(stationary=False, time_constant_s=1.0, **common)
            y = np.asarray(y, dtype=np.float64)[a - lo : a - lo + (b - a)]
        b_buf[a:b] = y
        clean.append(block_db(y, FRAME))
    b_buf.flush()
    stats["denoiseMode"] = mode
    clean = np.concatenate(clean)
    clean_noise = float(np.percentile(clean, 10))

    # 3. silêncio do começo e do fim
    head, tail = trim_points(n, clean, clean_noise)
    start, m = head, n - head - tail
    stats.update(trimStart=round(head / RATE, 2), trimEnd=round(tail / RATE, 2))

    # 4. equalização (no arquivo de entrada, já lido) + volume e nível de cada 5 ms
    eq = Sos(EQ)
    meter = Loudness()
    blocks = []
    for a, b in spans(m):
        y = eq(b_buf[start + a : start + b])
        a_buf[a:b] = y
        meter.feed(y)
        blocks.append(block_db(y, 240))
    a_buf.flush()
    blocks = np.concatenate(blocks)
    now = meter.integrated()
    if now is None:  # curto demais para medir: pelo nível da fala
        now = float(np.percentile(blocks, 90)) - 3
    pre = float(np.clip(-20.0 - now, -20, 30))  # leva a voz para perto do compressor

    # 5. compressor e expansor
    dyn = pre + compressor_db(blocks + pre, clean_noise + pre)
    meter = Loudness()
    peaks = []
    for a, b in spans(m):
        y = np.asarray(a_buf[a:b], dtype=np.float64) * db_to_gain(at_samples(dyn, 240, a, b))
        b_buf[a:b] = y
        meter.feed(y)
        peaks.append(block_peak(y, 120))
    b_buf.flush()
    now = meter.integrated()
    if now is None:
        now = float(np.percentile(block_db(np.asarray(b_buf[:m]), FRAME), 90)) - 3
    post = float(np.clip(TARGET_LUFS - now, -20, 30))

    # 6. volume padrão + limitador + entrada e saída suaves -> arquivo final. O limitador come
    #    um pouco do volume quando a voz tem picos fortes: mede de novo e compensa (até +4 dB).
    peaks = np.concatenate(peaks)
    ceiling = float(db_to_gain(CEILING_DB))
    fade_in, fade_out = min(m // 4, int(0.015 * RATE)), min(m // 4, int(0.04 * RATE))

    def render(gain: float, f=None) -> float | None:
        lim = gain + limiter_db(peaks, gain)
        meter = Loudness()
        for a, b in spans(m):
            y = np.asarray(b_buf[a:b], dtype=np.float64) * db_to_gain(at_samples(lim, 120, a, b))
            if fade_in and a < fade_in:
                k = min(b, fade_in) - a
                y[:k] *= np.linspace(0, 1, fade_in)[a : a + k]
            if fade_out and b > m - fade_out:
                s = max(a, m - fade_out)
                y[s - a :] *= np.linspace(1, 0, fade_out)[s - (m - fade_out) : b - (m - fade_out)]
            y = np.clip(y, -ceiling, ceiling)
            meter.feed(y)
            if f is not None:
                f.write(y.astype("<f4").tobytes())
        return meter.integrated()

    gain = post
    for _ in range(2):
        got = render(gain)
        if got is None or got >= TARGET_LUFS - 0.5:
            break
        gain = min(post + 4.0, gain + (TARGET_LUFS - got))
    with open(out, "wb") as f:
        lufs = render(gain, f)
    stats["outLufs"] = round(lufs, 1) if lufs is not None else None
    stats["seconds"] = round(m / RATE, 2)
    del a_buf, b_buf
    return stats


def enhance(x: np.ndarray) -> tuple[np.ndarray, dict]:
    """A mesma cadeia para um áudio já na memória (testes)."""
    with tempfile.TemporaryDirectory(prefix="voz-") as tmp:
        raw, out, work = (os.path.join(tmp, k) for k in ("entrada.f32", "saida.f32", "trabalho.f32"))
        np.asarray(x, dtype="<f4").tofile(raw)
        stats = enhance_file(raw, out, work)
        return np.fromfile(out, dtype="<f4").astype(np.float64), stats


def process(data: bytes, fmt: str) -> tuple[bytes, dict]:
    """Áudio do navegador -> nota de voz OGG/Opus tratada."""
    with tempfile.TemporaryDirectory(prefix="voz-") as tmp:
        src, raw, out, work, ogg = (
            os.path.join(tmp, k)
            for k in ("entrada", "entrada.f32", "saida.f32", "trabalho.f32", "saida.ogg")
        )
        with open(src, "wb") as f:
            f.write(data)
        decode_to(src, raw, fmt)
        os.remove(src)
        stats = enhance_file(raw, out, work)
        os.remove(work)
        os.remove(raw)
        encode_file(out, ogg)
        with open(ogg, "rb") as f:
            return f.read(), stats


def selftest() -> None:
    import noisereduce  # noqa: F401
    import pyloudnorm  # noqa: F401

    t = np.arange(int(2.5 * RATE)) / RATE
    rng = np.random.default_rng(7)
    voice = sum(np.sin(2 * np.pi * f * t) / (k + 1) for k, f in enumerate((140, 280, 420, 700, 1400)))
    voice *= (0.5 + 0.5 * np.sin(2 * np.pi * 3 * t)) * (t > 0.6) * (t < 2.1) * 0.05
    noisy = voice + rng.normal(0, 0.003, t.size)
    wav = run_ffmpeg(
        ["-f", "f32le", "-ar", str(RATE), "-ac", "1", "-i", "pipe:0", "-f", "wav", "pipe:1"],
        data=noisy.astype("<f4").tobytes(),
    )
    ogg, stats = process(wav, "wav")
    assert ogg[:4] == b"OggS", "ffmpeg não gerou OGG"
    assert stats["outLufs"] is not None and abs(stats["outLufs"] - TARGET_LUFS) < 1.5, stats
    print(json.dumps({"ok": True, **stats}))


def main() -> int:
    p = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    p.add_argument("--format", choices=sorted(FORMATS), default="ogg")
    p.add_argument("--selftest", action="store_true")
    args = p.parse_args()
    if args.selftest:
        selftest()
        return 0
    raw = sys.stdin.buffer.read(MAX_INPUT_BYTES + 1)
    if not raw or len(raw) > MAX_INPUT_BYTES:
        raise ValueError("áudio vazio ou grande demais")
    ogg, stats = process(raw, args.format)
    if ogg[:4] != b"OggS":
        raise RuntimeError("saída não é OGG")
    sys.stdout.buffer.write(ogg)
    sys.stdout.buffer.flush()
    sys.stderr.write("@@stats " + json.dumps({"ok": True, **stats}) + "\n")
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except Exception as e:  # a API manda o original
        sys.stderr.write("@@stats " + json.dumps({"ok": False, "error": str(e)[:300]}) + "\n")
        sys.exit(1)
