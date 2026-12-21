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
            self.assertEqual(len(bass_grid), 128)
            self.assertEqual(len(bass_grid[0]), 160)
            n = len(bass_grid)
            low_bass = max(max(row) for row in bass_grid[: n // 4])
            high_bass = max(max(row) for row in bass_grid[n // 2 :])
            low_air = max(max(row) for row in air_grid[: n // 4])
            high_air = max(max(row) for row in air_grid[n // 2 :])
            self.assertGreater(low_bass, high_bass)
            self.assertGreater(high_air, low_air)
            self.assertEqual(payloads["bass"]["surface"]["freqAxis"], "linear")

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

    def test_surface_window_resolves_a_tone(self) -> None:
        sr = 22050
        t = np.linspace(0, 1.0, sr, endpoint=False)
        y = (0.5 * np.sin(2 * np.pi * 1000 * t)).astype(np.float32)
        grid = frequency.surface_window(y, sr, 0.2, 0.8)
        self.assertEqual(len(grid["db"]), frequency.display_rows(2048, sr, None))
        self.assertEqual(len(grid["db"][0]), 72)
        nyquist = sr / 2.0
        peak_row = int(round(1000 / nyquist * (len(grid["db"]) - 1)))
        col_peak = [max(row) for row in grid["db"]]
        self.assertGreater(col_peak[peak_row], max(col_peak[: peak_row // 3] or [grid["dbMin"]]))

    def test_surface_window_max_hz_spreads_the_low_band(self) -> None:
        sr = 22050
        t = np.linspace(0, 1.0, sr, endpoint=False)
        y = (0.5 * np.sin(2 * np.pi * 200 * t)).astype(np.float32)
        full = frequency.surface_window(y, sr, 0.2, 0.8)
        low = frequency.surface_window(y, sr, 0.2, 0.8, max_hz=1000)
        self.assertEqual(low["freqMaxHz"], 1000)
        self.assertGreater(full["freqMaxHz"], 8000)
        full_peak = int(np.argmax([max(row) for row in full["db"]]))
        low_peak = int(np.argmax([max(row) for row in low["db"]]))
        self.assertGreater(low_peak, full_peak)
        self.assertLess(low_peak, len(low["db"]) * 0.5)

    def test_clamp_fft_size_snaps_to_allowed(self) -> None:
        self.assertEqual(frequency.clamp_fft_size(None), 2048)
        self.assertEqual(frequency.clamp_fft_size(8192), 8192)
        self.assertEqual(frequency.clamp_fft_size(9000), 8192)
        self.assertEqual(frequency.clamp_fft_size(14000), 16384)

    def test_hop_for_caps_long_mixes(self) -> None:
        hop = frequency.hop_for(16384, 44100 * 240)
        self.assertGreaterEqual(hop, 512)
        self.assertLessEqual(44100 * 240 / hop, frequency.MAX_STFT_FRAMES + 1)

    def test_surface_window_high_fft_adds_low_band_rows(self) -> None:
        sr = 44100
        t = np.linspace(0, 1.0, sr, endpoint=False)
        y = (0.5 * np.sin(2 * np.pi * 200 * t)).astype(np.float32)
        coarse = frequency.surface_window(y, sr, 0.2, 0.8, max_hz=1000, n_fft=2048)
        fine = frequency.surface_window(y, sr, 0.2, 0.8, max_hz=1000, n_fft=8192)
        self.assertEqual(coarse["fftSize"], 2048)
        self.assertEqual(fine["fftSize"], 8192)
        self.assertAlmostEqual(coarse["binHz"], sr / 2048, places=1)
        self.assertAlmostEqual(fine["binHz"], sr / 8192, places=1)
        self.assertGreater(len(fine["db"]), len(coarse["db"]))
        self.assertEqual(len(coarse["db"]), frequency.band_bins(2048, sr, 1000))
        self.assertEqual(len(fine["db"]), frequency.band_bins(8192, sr, 1000))
        mid = frequency.surface_window(y, sr, 0.2, 0.8, max_hz=1000, n_fft=4096)
        self.assertGreater(len(fine["db"]), len(mid["db"]))
        self.assertGreater(len(mid["db"]), len(coarse["db"]))
        fine_peak = int(np.argmax([max(row) for row in fine["db"]]))
        self.assertLess(fine_peak, len(fine["db"]) * 0.4)

    def test_long_window_uses_overview_grid(self) -> None:
        sr = 22050
        y = np.zeros(sr * 20, dtype=np.float32)
        grid = frequency.surface_window(y, sr, 0.0, 20.0, n_fft=2048)
        self.assertEqual(len(grid["db"]), frequency.display_rows(2048, sr, None))
        self.assertEqual(len(grid["db"][0]), 160)
