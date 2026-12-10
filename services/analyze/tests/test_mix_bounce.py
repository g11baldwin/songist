from __future__ import annotations

import unittest

import numpy as np

from songist_analyze.modules import mix_bounce


class MixBounceTests(unittest.TestCase):
    def _tone(self, n: int, sr: int = 44100, freq: float = 440.0) -> np.ndarray:
        t = np.arange(n) / sr
        return (0.2 * np.sin(2 * np.pi * freq * t)).astype(np.float32)

    def test_unity_leaves_image(self) -> None:
        y = self._tone(44100)
        samples = np.stack([y, 0.85 * y], axis=1)
        out, info = mix_bounce.apply_stereo(samples, 1.0, 0.0)
        np.testing.assert_allclose(out, samples, atol=1e-5)
        self.assertFalse(info["peakScaled"])
        self.assertEqual(info["widthGain"], 1.0)
        self.assertEqual(info["lrBalance"], 0.0)

    def test_zero_width_is_dual_mono(self) -> None:
        rng = np.random.default_rng(0)
        left = rng.standard_normal(8000).astype(np.float32) * 0.2
        right = rng.standard_normal(8000).astype(np.float32) * 0.2
        samples = np.stack([left, right], axis=1)
        out, _ = mix_bounce.apply_stereo(samples, 0.0, 0.0)
        np.testing.assert_allclose(out[:, 0], out[:, 1], atol=1e-6)
        snap = mix_bounce.snapshot(out)
        self.assertEqual(snap["width"], 0.0)
        self.assertEqual(snap["phaseCorrelation"], 1.0)

    def test_double_side_increases_width(self) -> None:
        rng = np.random.default_rng(1)
        n = 44100
        mid = rng.standard_normal(n).astype(np.float32)
        side = 0.14 * rng.standard_normal(n).astype(np.float32)
        samples = np.stack([mid + side, mid - side], axis=1)
        before = mix_bounce.snapshot(samples)["width"]
        out, _ = mix_bounce.apply_stereo(samples, 2.0, 0.0, peak_protect=False)
        after = mix_bounce.snapshot(out)["width"]
        self.assertGreater(after, before * 1.5)

    def test_lean_left_mutes_right(self) -> None:
        y = self._tone(22050)
        samples = np.stack([y, y], axis=1)
        out, _ = mix_bounce.apply_stereo(samples, 1.0, -1.0)
        self.assertLess(float(np.max(np.abs(out[:, 1]))), 1e-6)
        self.assertGreater(float(np.max(np.abs(out[:, 0]))), 0.05)
        snap = mix_bounce.snapshot(out)
        self.assertLess(snap["lrBalance"], -0.95)

    def test_lean_right_mutes_left(self) -> None:
        y = self._tone(22050)
        samples = np.stack([y, y], axis=1)
        out, _ = mix_bounce.apply_stereo(samples, 1.0, 1.0)
        self.assertLess(float(np.max(np.abs(out[:, 0]))), 1e-6)
        snap = mix_bounce.snapshot(out)
        self.assertGreater(snap["lrBalance"], 0.95)

    def test_peak_protect_scales_hot_widen(self) -> None:
        t = np.arange(8000) / 44100
        y = (0.9 * np.sin(2 * np.pi * 440.0 * t)).astype(np.float32)
        samples = np.stack([y, -y], axis=1)
        out, info = mix_bounce.apply_stereo(samples, 2.0, 0.0, peak_protect=True)
        self.assertTrue(info["peakScaled"])
        self.assertLessEqual(float(np.max(np.abs(out))), 1.0 + 1e-5)

    def test_mono_snapshot_is_null(self) -> None:
        y = self._tone(1000).reshape(-1, 1)
        snap = mix_bounce.snapshot(y)
        self.assertIsNone(snap["width"])
        self.assertEqual(snap["channels"], 1)

    def test_apply_rejects_mono(self) -> None:
        y = self._tone(1000).reshape(-1, 1)
        with self.assertRaises(ValueError):
            mix_bounce.apply_stereo(y, 1.0, 0.0)

    def test_clamp_range(self) -> None:
        self.assertEqual(mix_bounce.clamp_width_gain(-1), 0.0)
        self.assertEqual(mix_bounce.clamp_width_gain(9), 3.0)
        self.assertEqual(mix_bounce.clamp_lr_balance(-2), -1.0)
        self.assertEqual(mix_bounce.clamp_lr_balance(2), 1.0)


if __name__ == "__main__":
    unittest.main()
