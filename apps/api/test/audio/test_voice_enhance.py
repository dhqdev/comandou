"""
Testes do tratamento da nota de voz (assets/audio/voice_enhance.py), com voz sintética: dá para
medir o ruído antes e depois sem depender de gravação. No CI roda com o numpy/scipy do sistema e
as bibliotecas fixas do requirements.txt (passo "Tratamento de áudio (Python)" do ci.yml):

  python3 -m unittest discover -s apps/api/test/audio -v
"""

from __future__ import annotations

import importlib.util
import json
import pathlib
import shutil
import os
import subprocess
import sys
import threading
import time
import unittest

import numpy as np

SCRIPT = pathlib.Path(__file__).resolve().parents[2] / "assets" / "audio" / "voice_enhance.py"
spec = importlib.util.spec_from_file_location("voice_enhance", SCRIPT)
ve = importlib.util.module_from_spec(spec)
spec.loader.exec_module(ve)  # type: ignore[union-attr]

RATE = ve.RATE
HAS_FFMPEG = shutil.which(ve.FFMPEG) is not None


def voice(seconds: float, start: float, end: float, level: float = 0.05) -> np.ndarray:
    """Vogal com harmônicos (fases soltas, como na voz) e sílabas (3 por segundo)."""
    t = np.arange(int(seconds * RATE)) / RATE
    f0 = 150 + 20 * np.sin(2 * np.pi * 0.7 * t)
    phase = 2 * np.pi * np.cumsum(f0) / RATE
    shift = np.random.default_rng(11).uniform(0, 2 * np.pi, 12)
    v = sum(np.sin(k * phase + shift[k]) / k for k in range(1, 12))
    syllables = np.clip(np.sin(2 * np.pi * 3 * t), 0, None) ** 0.5
    return v * syllables * ((t >= start) & (t < end)) * level


def level_db(x: np.ndarray) -> float:
    return float(20 * np.log10(np.sqrt(np.mean(x**2)) + 1e-12))


class Chain(unittest.TestCase):
    def setUp(self) -> None:
        self.rng = np.random.default_rng(42)

    def test_tira_ruido_e_deixa_no_volume_padrao(self) -> None:
        clean = voice(6, 1.0, 5.0)
        noise = self.rng.normal(0, 0.004, clean.size)
        out, stats = ve.enhance(clean + noise)
        # Trecho só com ruído (antes da fala) e trecho com fala, no áudio já cortado.
        head = int((1.0 - stats["trimStart"]) * RATE)
        gap = out[int(0.02 * RATE) : max(int(0.03 * RATE), head - int(0.05 * RATE))]
        speech = out[head + RATE : head + 3 * RATE]
        snr_in = level_db(clean[RATE : 3 * RATE]) - level_db(noise[: RATE // 2])
        snr_out = level_db(speech) - level_db(gap)
        self.assertGreater(snr_out - snr_in, 10, stats)
        self.assertAlmostEqual(stats["outLufs"], ve.TARGET_LUFS, delta=1.0)
        self.assertLessEqual(np.max(np.abs(out)), ve.db_to_gain(ve.CEILING_DB) + 1e-9)
        self.assertGreater(stats["denoise"], 0.3)

    def test_corta_o_silencio_e_o_toque_do_botao(self) -> None:
        x = voice(7, 2.0, 5.0)
        x[int(0.3 * RATE) : int(0.33 * RATE)] += 0.4  # o toque no botão de gravar (30 ms)
        x += self.rng.normal(0, 0.0005, x.size)
        out, stats = ve.enhance(x)
        self.assertGreater(stats["trimStart"], 1.4)
        self.assertLess(stats["trimStart"], 1.9)
        self.assertGreater(stats["trimEnd"], 1.3)
        # A fala inteira continua: 3 s de voz + as folgas.
        self.assertGreater(stats["seconds"], 3.3)
        self.assertAlmostEqual(stats["seconds"], len(out) / RATE, delta=0.01)

    def test_gravacao_ja_limpa_so_recebe_polimento(self) -> None:
        self.assertEqual(ve.denoise_strength(-90, 60), 0.0)
        self.assertLess(ve.denoise_strength(-60, 50), 0.4)
        self.assertGreater(ve.denoise_strength(-35, 12), 0.85)

    def test_voz_baixa_sobe_e_voz_alta_desce(self) -> None:
        quiet, _ = ve.enhance(voice(4, 0.5, 3.5, level=0.004))
        loud, _ = ve.enhance(np.clip(voice(4, 0.5, 3.5, level=0.6), -1, 1))
        for out in (quiet, loud):
            self.assertAlmostEqual(ve.loudness(out), ve.TARGET_LUFS, delta=1.0)

    def test_volume_igual_ao_do_pyloudnorm(self) -> None:
        import pyloudnorm as pyln

        rng = np.random.default_rng(3)
        for secs in (0.7, 3.3, 12.05, 25.0):  # pedaços inteiros e quebrados
            x = rng.normal(0, 0.05, int(secs * RATE)) * np.sin(np.linspace(0, 30, int(secs * RATE)))
            self.assertAlmostEqual(
                ve.loudness(x), pyln.Meter(RATE).integrated_loudness(x), delta=0.01, msg=secs
            )

    def test_audio_curto_nao_quebra(self) -> None:
        out, stats = ve.enhance(voice(0.4, 0.05, 0.35))
        self.assertTrue(np.all(np.isfinite(out)))
        self.assertGreater(len(out), 0)
        self.assertEqual(stats["trimStart"], 0.0)


@unittest.skipUnless(HAS_FFMPEG, "sem ffmpeg")
class Program(unittest.TestCase):
    def run_cli(self, data: bytes, fmt: str):
        return subprocess.run(
            [sys.executable, "-I", str(SCRIPT), "--format", fmt],
            input=data,
            capture_output=True,
            timeout=120,
            check=False,
        )

    def test_selftest(self) -> None:
        r = subprocess.run([sys.executable, "-I", str(SCRIPT), "--selftest"], capture_output=True)
        self.assertEqual(r.returncode, 0, r.stderr.decode())

    def test_ogg_e_mp4_do_navegador_viram_nota_de_voz(self) -> None:
        x = voice(3, 0.5, 2.5) + np.random.default_rng(1).normal(0, 0.003, 3 * RATE)
        pcm = x.astype("<f4").tobytes()
        for fmt, args in (
            ("ogg", ["-c:a", "libopus", "-b:a", "32k", "-f", "ogg"]),
            ("mp4", ["-c:a", "aac", "-movflags", "+frag_keyframe+empty_moov", "-f", "mp4"]),
        ):
            src = ve.run_ffmpeg(
                ["-f", "f32le", "-ar", str(RATE), "-ac", "1", "-i", "pipe:0", *args, "pipe:1"],
                data=pcm,
            )
            r = self.run_cli(src, fmt)
            self.assertEqual(r.returncode, 0, r.stderr.decode())
            self.assertEqual(r.stdout[:4], b"OggS")
            stats = json.loads(r.stderr.decode().strip().splitlines()[-1].removeprefix("@@stats "))
            self.assertTrue(stats["ok"])
            self.assertGreater(stats["seconds"], 1.5)

    @unittest.skipUnless(os.path.exists("/proc/self/status"), "só no Linux")
    def test_memoria_nao_cresce_com_a_duracao(self) -> None:
        # O programa roda no contêiner da API (512 MB): 90 s de áudio usam o mesmo que 10 s.
        def peak(seconds: int) -> int:
            x = voice(seconds, 0.5, seconds - 0.5) + np.random.default_rng(2).normal(
                0, 0.003, seconds * RATE
            )
            src = ve.run_ffmpeg(
                ["-f", "f32le", "-ar", str(RATE), "-ac", "1", "-i", "pipe:0", "-c:a", "libopus",
                 "-b:a", "32k", "-f", "ogg", "pipe:1"],
                data=x.astype("<f4").tobytes(),
            )
            p = subprocess.Popen(
                [sys.executable, "-I", str(SCRIPT), "--format", "ogg"],
                stdin=subprocess.PIPE,
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE,
                env={"PATH": os.environ.get("PATH", ""), "OPENBLAS_NUM_THREADS": "1"},
            )
            box: list = []
            t = threading.Thread(target=lambda: box.append(p.communicate(src)))
            t.start()
            top = 0
            while t.is_alive():
                try:
                    with open(f"/proc/{p.pid}/status") as f:
                        for line in f:
                            if line.startswith("RssAnon:"):
                                top = max(top, int(line.split()[1]) // 1024)
                except (FileNotFoundError, ProcessLookupError):
                    pass
                time.sleep(0.02)
            self.assertEqual(p.returncode, 0, box[0][1].decode())
            return top

        short, long = peak(10), peak(90)
        self.assertLess(long, 200)
        self.assertLess(long - short, 30, (short, long))

    def test_arquivo_que_nao_e_audio_sai_com_erro(self) -> None:
        r = self.run_cli(b"#EXTM3U\nhttp://127.0.0.1/segredo\n", "ogg")
        self.assertNotEqual(r.returncode, 0)
        self.assertEqual(r.stdout, b"")
        stats = json.loads(r.stderr.decode().strip().splitlines()[-1].removeprefix("@@stats "))
        self.assertFalse(stats["ok"])


if __name__ == "__main__":
    unittest.main()
