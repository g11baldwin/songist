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

    def test_stereo_series_and_goniometer_present(self) -> None:
        y = self._tone(self.sr)
        payload = stereo.analyze(np.stack([y, y], axis=1), self.sr)["payload"]
        self.assertGreater(len(payload["widthOverTime"]), 8)
        self.assertEqual(len(payload["widthOverTime"]), len(payload["panOverTime"]))
        self.assertEqual(len(payload["phaseOverTime"]), len(payload["panOverTime"]))
        self.assertEqual(len(payload["levelDbOverTime"]), len(payload["panOverTime"]))
        self.assertGreater(payload["timeHopSec"], 0)
        self.assertEqual(payload["goniometer"]["axis"], "mid-side")
        self.assertEqual(len(payload["goniometer"]["density"]), payload["goniometer"]["size"])
        names = [band["name"] for band in payload["bands"]]
        self.assertEqual(names[0], "sub")
        self.assertEqual(names[-1], "air")
        for band in payload["bands"]:
            self.assertLess(band["width"], 0.05)

    def test_highs_are_wider_than_bass(self) -> None:
        """Identical low tone plus out-of-phase air — the usual great-mix shape."""
        n = self.sr * 2
        t = np.arange(n) / self.sr
        low = (0.28 * np.sin(2 * np.pi * 80.0 * t)).astype(np.float32)
        air = (0.12 * np.sin(2 * np.pi * 8000.0 * t)).astype(np.float32)
        left = low + air
        right = low - air
        payload = stereo.analyze(np.stack([left, right], axis=1), self.sr)["payload"]
        by_name = {band["name"]: band["width"] for band in payload["bands"]}
        self.assertLess(by_name["bass"], 0.08)
        self.assertGreater(by_name["air"], 0.35)
        self.assertGreater(by_name["air"], by_name["bass"] + 0.2)
        air_t = next(band["widthOverTime"] for band in payload["bands"] if band["name"] == "air")
        self.assertGreater(air_t[0], 0.1)


if __name__ == "__main__":
    unittest.main()
