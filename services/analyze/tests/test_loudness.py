import unittest

import numpy as np

from songist_analyze.modules import loudness


class LoudnessMetricTests(unittest.TestCase):
    sr = 44100

    def test_sine_has_positive_crest(self) -> None:
        t = np.arange(self.sr) / self.sr
        y = (0.5 * np.sin(2 * np.pi * 440.0 * t)).astype(np.float64)
        stereo = np.stack([y, y], axis=1)
        payload = loudness.analyze(stereo, self.sr)["payload"]
        self.assertIsNotNone(payload["integratedLufs"])
        self.assertIsNotNone(payload["truePeakDbtp"])
        self.assertIsNotNone(payload["rmsDb"])
        self.assertGreater(payload["crestDb"], 2.0)
        self.assertLess(payload["crestDb"], 6.0)

    def test_sparse_clicks_have_higher_crest_than_dense_noise(self) -> None:
        clicks = np.zeros(self.sr, dtype=np.float64)
        clicks[::2048] = 0.9
        noise = (0.2 * np.random.default_rng(0).standard_normal(self.sr)).astype(np.float64)
        punch = loudness.analyze(np.stack([clicks, clicks], axis=1), self.sr)["payload"]
        dense = loudness.analyze(np.stack([noise, noise], axis=1), self.sr)["payload"]
        self.assertGreater(punch["crestDb"], dense["crestDb"] + 6.0)


if __name__ == "__main__":
    unittest.main()
