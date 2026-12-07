import unittest

import numpy as np

from songist_analyze.modules import chords


def _tone_chord(freqs: list[float], sr: int, seconds: float) -> np.ndarray:
    t = np.linspace(0.0, seconds, int(sr * seconds), endpoint=False)
    y = np.zeros_like(t)
    for freq in freqs:
        y += 0.25 * np.sin(2 * np.pi * freq * t)
        y += 0.08 * np.sin(2 * np.pi * freq * 2 * t)
    fade = int(0.02 * sr)
    y[:fade] *= np.linspace(0, 1, fade)
    y[-fade:] *= np.linspace(1, 0, fade)
    return y.astype(np.float32)


class ChordEstimateTests(unittest.TestCase):
    def test_c_major_then_g_major(self) -> None:
        sr = 22050
        c_maj = _tone_chord([261.63, 329.63, 392.00], sr, 2.0)
        g_maj = _tone_chord([392.00, 493.88, 587.33], sr, 2.0)
        y = np.concatenate([c_maj, g_maj])
        result = chords.analyze(y, sr, beat_times_sec=[0.5, 1.0, 1.5, 2.5, 3.0, 3.5], key_tonic="C", key_scale="major")
        self.assertEqual(result["status"], "complete")
        payload = result["payload"]
        self.assertTrue(payload["disclaimer"])
        labels = [seg["label"] for seg in payload["segments"] if seg["quality"] != "none"]
        self.assertTrue(labels, "expected at least one triad")
        self.assertEqual(labels[0], "C")
        self.assertIn("G", labels)

    def test_disclaimer_always_present(self) -> None:
        sr = 22050
        y = np.zeros(sr, dtype=np.float32)
        result = chords.analyze(y, sr)
        self.assertEqual(result["payload"]["disclaimer"], chords.DISCLAIMER)


if __name__ == "__main__":
    unittest.main()
