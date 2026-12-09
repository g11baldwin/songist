import unittest

import numpy as np

from songist_analyze.modules import stereo


class StereoMetricTests(unittest.TestCase):
    sr = 44100

    def _tone(self, n: int, freq: float = 440.0) -> np.ndarray:
        t = np.arange(n) / self.sr
        return (0.2 * np.sin(2 * np.pi * freq * t)).astype(np.float32)

    def test_mono_file_nulls_payload(self) -> None:
        samples = self._tone(self.sr).reshape(-1, 1)
        payload = stereo.analyze(samples, self.sr)["payload"]
        self.assertIsNone(payload["width"])
        self.assertIsNone(payload["lrBalance"])
        self.assertIsNone(payload["phaseCorrelation"])
        self.assertEqual(payload["channels"], 1)

    def test_identical_channels_are_zero_width(self) -> None:
        y = self._tone(self.sr)
        payload = stereo.analyze(np.stack([y, y], axis=1), self.sr)["payload"]
        self.assertAlmostEqual(payload["width"], 0.0, delta=0.002)
        self.assertAlmostEqual(payload["lrBalance"], 0.0, delta=0.002)
        self.assertAlmostEqual(payload["phaseCorrelation"], 1.0, delta=0.002)

    def test_anti_phase_is_full_width(self) -> None:
        y = self._tone(self.sr)
        payload = stereo.analyze(np.stack([y, -y], axis=1), self.sr)["payload"]
        self.assertAlmostEqual(payload["width"], 1.0, delta=0.002)
        self.assertAlmostEqual(payload["phaseCorrelation"], -1.0, delta=0.002)

    def test_uncorrelated_equal_level_is_half_width(self) -> None:
        rng = np.random.default_rng(0)
        n = self.sr * 2
        left = rng.standard_normal(n).astype(np.float32)
        right = rng.standard_normal(n).astype(np.float32)
        payload = stereo.analyze(np.stack([left, right], axis=1), self.sr)["payload"]
        self.assertAlmostEqual(payload["width"], 0.5, delta=0.03)
        self.assertAlmostEqual(payload["phaseCorrelation"], 0.0, delta=0.05)
        self.assertAlmostEqual(payload["lrBalance"], 0.0, delta=0.05)

    def test_highly_correlated_mix_is_near_zero_width(self) -> None:
        """Loud center plus a little side — the shape of a typical pop mix."""
        rng = np.random.default_rng(1)
        n = self.sr
        mid = rng.standard_normal(n).astype(np.float32)
        side = 0.14 * rng.standard_normal(n).astype(np.float32)
        left = mid + side
        right = mid - side
        payload = stereo.analyze(np.stack([left, right], axis=1), self.sr)["payload"]
        self.assertGreater(payload["width"], 0.01)
        self.assertLess(payload["width"], 0.05)
        self.assertGreater(payload["phaseCorrelation"], 0.9)

    def test_hard_pan_left_is_balance_minus_one(self) -> None:
        n = self.sr
        left = 0.2 * np.random.default_rng(0).standard_normal(n).astype(np.float32)
        right = np.zeros(n, dtype=np.float32)
        payload = stereo.analyze(np.stack([left, right], axis=1), self.sr)["payload"]
        self.assertLess(payload["lrBalance"], -0.95)
        # Hard-panned mono has |M| = |S|, so width is 0.5, not 0 or 1.
        self.assertAlmostEqual(payload["width"], 0.5, delta=0.02)


if __name__ == "__main__":
    unittest.main()
