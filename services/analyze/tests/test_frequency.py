import tempfile
import unittest
from pathlib import Path

import numpy as np

from songist_analyze.modules import frequency


class StemSpectrogramTests(unittest.TestCase):
    def test_stem_spectrograms_are_independent(self) -> None:
        sr = 22050
        t = np.linspace(0, 0.6, int(sr * 0.6), endpoint=False)
        bass = (0.4 * np.sin(2 * np.pi * 80 * t)).astype(np.float32)
        air = (0.4 * np.sin(2 * np.pi * 8000 * t)).astype(np.float32)
        arrays = {
            "bass": np.stack([bass, bass], axis=1),
            "other": np.stack([air, air], axis=1),
        }
        with tempfile.TemporaryDirectory() as tmp:
            out = Path(tmp)
            payloads = frequency.spectrograms_for_stems(arrays, sr, out)
            self.assertTrue((out / "bass.spectrogram.png").exists())
            self.assertTrue((out / "other.spectrogram.png").exists())
            self.assertEqual(payloads["bass"]["image"]["path"], "stems/bass.spectrogram.png")
            bass_bands = {b["name"]: b["dbOverTime"] for b in payloads["bass"]["bands"]}
            air_bands = {b["name"]: b["dbOverTime"] for b in payloads["other"]["bands"]}
            self.assertGreater(max(bass_bands["bass"]), max(bass_bands["air"]))
            self.assertGreater(max(air_bands["air"]), max(air_bands["bass"]))
            bass_grid = payloads["bass"]["surface"]["db"]
            air_grid = payloads["other"]["surface"]["db"]
            self.assertEqual(len(bass_grid), 36)
            self.assertEqual(len(bass_grid[0]), 96)
            low_bass = max(max(row) for row in bass_grid[:8])
            high_bass = max(max(row) for row in bass_grid[-8:])
            low_air = max(max(row) for row in air_grid[:8])
            high_air = max(max(row) for row in air_grid[-8:])
            self.assertGreater(low_bass, high_bass)
            self.assertGreater(high_air, low_air)

    def test_silent_stem_does_not_crash(self) -> None:
        sr = 22050
        y = np.zeros((sr // 4, 2), dtype=np.float32)
        with tempfile.TemporaryDirectory() as tmp:
            payloads = frequency.spectrograms_for_stems({"vocals": y}, sr, Path(tmp))
            self.assertIn("vocals", payloads)
            self.assertTrue(payloads["vocals"]["bands"])
            png = Path(tmp) / "vocals.spectrogram.png"
            self.assertTrue(png.exists())
            self.assertGreater(png.stat().st_size, 0)

    def test_merge_stem_payloads_keeps_mix_bands(self) -> None:
        mix = {
            "status": "complete",
            "payload": {"bands": [{"name": "mix"}], "stems": {}},
        }
        merged = frequency.merge_stem_payloads(mix, {"vocals": {"bands": [{"name": "vocals"}]}})
        self.assertEqual(merged["payload"]["bands"][0]["name"], "mix")
        self.assertEqual(merged["payload"]["stems"]["vocals"]["bands"][0]["name"], "vocals")
