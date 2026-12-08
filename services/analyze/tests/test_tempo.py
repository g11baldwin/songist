import unittest

import numpy as np

from songist_analyze.modules import tempo


def _clicks(sr: int, bpm: float, duration: float = 8.0, subdiv: int = 1) -> np.ndarray:
    y = np.zeros(int(sr * duration), dtype=np.float32)
    step = 60.0 / (bpm * subdiv)
    click = (0.95 * np.exp(-np.linspace(0, 12, int(0.01 * sr)))).astype(np.float32)
    t = 0.0
    while t < duration - 0.02:
        n = int(t * sr)
        y[n : n + click.size] += click
        t += step
    return y


class TempoEstimateTests(unittest.TestCase):
    def test_120_click_track(self) -> None:
        y = _clicks(22050, 120)
        result = tempo.analyze(y, 22050)
        self.assertEqual(result["status"], "complete")
        self.assertAlmostEqual(result["payload"]["bpm"], 120, delta=3)

    def test_does_not_halve_fast_quarters(self) -> None:
        y = _clicks(22050, 166)
        result = tempo.analyze(y, 22050)
        bpm = result["payload"]["bpm"]
        self.assertGreater(bpm, 140)
        self.assertLess(bpm, 185)

    def test_does_not_double_slow_quarters(self) -> None:
        y = _clicks(22050, 80)
        result = tempo.analyze(y, 22050)
        bpm = result["payload"]["bpm"]
        self.assertGreater(bpm, 70)
        self.assertLess(bpm, 95)

    def test_ninety_stays_ninety(self) -> None:
        y = _clicks(22050, 90)
        result = tempo.analyze(y, 22050)
        self.assertAlmostEqual(result["payload"]["bpm"], 90, delta=4)

    def test_ignores_quiet_intro(self) -> None:
        sr = 22050
        y = np.concatenate([np.zeros(int(sr * 5), dtype=np.float32), _clicks(sr, 120, 8.0)])
        result = tempo.analyze(y, sr)
        self.assertAlmostEqual(result["payload"]["bpm"], 120, delta=4)

    def test_drums_override_unrelated_mix_bpm(self) -> None:
        mix = tempo.analyze(_clicks(22050, 100), 22050)
        drums = _clicks(22050, 128)
        result = tempo.refine_with_drums(mix, drums, 22050)
        self.assertAlmostEqual(result["payload"]["bpm"], 128, delta=5)
        self.assertEqual(result["payload"]["source"], "drums")

    def test_busy_83_stays_in_the_groove(self) -> None:
        """Kicks at 83 plus 16th hats — librosa often reports 166 or 112."""
        y = _clicks(22050, 83) + 0.5 * _clicks(22050, 83, subdiv=4)
        bpm = tempo.analyze(y, 22050)["payload"]["bpm"]
        self.assertGreater(bpm, 75)
        self.assertLess(bpm, 95)

    def test_120_with_8ths_stays_120(self) -> None:
        y = _clicks(22050, 120, subdiv=2)
        bpm = tempo.analyze(y, 22050)["payload"]["bpm"]
        self.assertGreater(bpm, 110)
        self.assertLess(bpm, 135)

    def test_drums_do_not_octave_flip_mix(self) -> None:
        mix = tempo.analyze(_clicks(22050, 80), 22050)
        drums = _clicks(22050, 160)
        result = tempo.refine_with_drums(mix, drums, 22050)
        self.assertGreater(result["payload"]["bpm"], 70)
        self.assertLess(result["payload"]["bpm"], 95)


if __name__ == "__main__":
    unittest.main()
