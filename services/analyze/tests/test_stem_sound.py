import unittest

import numpy as np

from songist_analyze.modules import stem_sound as ss


class StemSoundTests(unittest.TestCase):
    def test_cents_a440_is_in_tune(self) -> None:
        self.assertAlmostEqual(ss.cents_from_nearest(440.0), 0.0, places=5)

    def test_cents_sharp_is_positive(self) -> None:
        sharp = 440.0 * (2 ** (15 / 1200))
        self.assertGreater(ss.cents_from_nearest(sharp), 10)

    def test_harmonic_energy_second_partial(self) -> None:
        sr = 22050
        t = np.linspace(0, 0.8, int(sr * 0.8), endpoint=False)
        y = (np.sin(2 * np.pi * 220 * t) + 0.6 * np.sin(2 * np.pi * 440 * t)).astype(np.float32)
        mag = ss.harmonic_mags(y, sr, 220.0)
        self.assertEqual(len(mag), 12)
        self.assertGreater(mag[0], 0.2)
        self.assertGreater(mag[1], 0.15)
        self.assertGreater(mag[1], mag[4])

    def test_vibrato_rate_near_five_hz(self) -> None:
        hop = 0.003
        t = np.arange(0, 2.0, hop)
        cents = 25.0 * np.sin(2 * np.pi * 5.0 * t)
        vib = ss.vibrato_of(cents, hop)
        self.assertIsNotNone(vib["rateHz"])
        self.assertAlmostEqual(vib["rateHz"], 5.0, delta=1.0)
        self.assertGreater(vib["extentCents"], 10)

    def test_sine_pitch_near_g3(self) -> None:
        sr = 22050
        t = np.linspace(0.0, 1.0, int(sr * 1.0), endpoint=False)
        y = (0.3 * np.sin(2 * np.pi * 196.0 * t)).astype(np.float32)
        result = ss.analyze_array(y, sr, "vocals")
        self.assertTrue(result["pitched"])
        self.assertIsNotNone(result["f0Hz"])
        self.assertAlmostEqual(result["f0Hz"], 196.0, delta=8)
        self.assertEqual(result["note"][0], "G")
        self.assertEqual(len(result["harmonics"]), 12)
        sliced = ss.slice_window(result, 0.1, 0.4)
        self.assertIn("window", sliced)
        self.assertGreater(len(sliced["window"]["timesSec"]), 50)
        step = sliced["window"]["timesSec"][1] - sliced["window"]["timesSec"][0]
        self.assertAlmostEqual(step, 0.001, delta=1e-6)
        self.assertNotIn("timesSec", sliced)

    def test_drums_unpitched(self) -> None:
        y = np.zeros(4096, dtype=np.float32)
        result = ss.analyze_array(y, 22050, "drums")
        self.assertFalse(result["pitched"])
        self.assertIsNone(result["f0Hz"])

    def test_analyze_stem_file_window(self) -> None:
        import tempfile
        from pathlib import Path

        import soundfile as sf

        sr = 22050
        t = np.linspace(0.0, 1.2, int(sr * 1.2), endpoint=False)
        y = (0.3 * np.sin(2 * np.pi * 220.0 * t)).astype(np.float32)
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "vocals.wav"
            sf.write(path, y, sr)
            first = ss.analyze_stem_file(path, "vocals", start_sec=0.2, end_sec=0.8)
            second = ss.analyze_stem_file(path, "vocals", start_sec=0.2, end_sec=0.8)
            self.assertEqual(first["window"]["startSec"], second["window"]["startSec"])
            self.assertIn("window", first)
            self.assertNotIn("timesSec", first)
            self.assertGreater(first["f0Hz"], 200)
            self.assertLess(first["f0Hz"], 240)


if __name__ == "__main__":
    unittest.main()
