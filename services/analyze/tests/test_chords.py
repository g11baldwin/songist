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


def _sounding_labels(result: dict) -> list[str]:
    return [seg["label"] for seg in result["payload"]["segments"] if seg["quality"] != "none"]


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
        labels = _sounding_labels(result)
        self.assertTrue(labels, "expected at least one triad")
        self.assertEqual(labels[0], "C")
        self.assertIn("G", labels)
        self.assertNotIn("G7", labels)

    def test_g7_and_gm7_are_not_collapsed_to_triads(self) -> None:
        sr = 22050
        # G3 B3 D4 F4, then G3 Bb3 D4 F4.
        g7 = _tone_chord([196.00, 246.94, 293.66, 349.23], sr, 2.0)
        gm7 = _tone_chord([196.00, 233.08, 293.66, 349.23], sr, 2.0)
        y = np.concatenate([g7, gm7])
        result = chords.analyze(y, sr)
        labels = _sounding_labels(result)
        self.assertIn("G7", labels)
        self.assertIn("Gm7", labels)
        self.assertEqual(labels[0], "G7")
        self.assertIn("Gm7", labels)
        in_g = _sounding_labels(chords.analyze(y, sr, key_tonic="G", key_scale="major"))
        self.assertIn("G7", in_g)
        self.assertIn("Gm7", in_g)

    def test_plain_g_is_not_promoted_to_g7(self) -> None:
        sr = 22050
        y = _tone_chord([196.00, 246.94, 293.66], sr, 2.0)
        result = chords.analyze(y, sr)
        labels = _sounding_labels(result)
        self.assertEqual(labels, ["G"])

    def test_gmaj7_when_major_seventh_is_clear(self) -> None:
        sr = 22050
        y = _tone_chord([196.00, 246.94, 293.66, 369.99], sr, 2.0)
        result = chords.analyze(y, sr)
        self.assertIn("Gmaj7", _sounding_labels(result))
        # In G major the F# is the leading tone — do not guess Imaj7 from mix chroma.
        in_g = _sounding_labels(chords.analyze(y, sr, key_tonic="G", key_scale="major"))
        self.assertEqual(in_g, ["G"])

    def test_tonic_pedal_does_not_fake_ii7(self) -> None:
        # Isolated Am7 is Am7. In G major the extra G is the tonic pedal, so stay Am.
        sr = 22050
        y = _tone_chord([220.00, 261.63, 329.63, 392.00], sr, 2.0)
        isolated = _sounding_labels(chords.analyze(y, sr))
        in_g = _sounding_labels(chords.analyze(y, sr, key_tonic="G", key_scale="major"))
        self.assertIn("Am7", isolated)
        self.assertEqual(in_g, ["Am"])

    def test_disclaimer_always_present(self) -> None:
        sr = 22050
        y = np.zeros(sr, dtype=np.float32)
        result = chords.analyze(y, sr)
        self.assertEqual(result["payload"]["disclaimer"], chords.DISCLAIMER)
        self.assertIn("G7", result["payload"]["disclaimer"])


if __name__ == "__main__":
    unittest.main()
