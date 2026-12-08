import unittest

import numpy as np

from songist_analyze.modules import tab


class TabEstimateTests(unittest.TestCase):
    def test_guitar_g_open(self) -> None:
        string, fret = tab.place_on_neck(55, tab.GUITAR_STRINGS)
        self.assertEqual(tab.GUITAR_STRINGS[string]["label"], "G")
        self.assertEqual(fret, 0)

    def test_bass_e_open(self) -> None:
        string, fret = tab.place_on_neck(28, tab.BASS_STRINGS)
        self.assertEqual(tab.BASS_STRINGS[string]["label"], "E")
        self.assertEqual(fret, 0)

    def test_drums_skipped(self) -> None:
        y = np.zeros(22050, dtype=np.float32)
        result = tab.analyze(y, 22050, "drums")
        self.assertEqual(result["status"], "skipped")
        self.assertFalse(result["notes"])

    def test_sine_g3_tabs_on_g_string(self) -> None:
        sr = 22050
        t = np.linspace(0.0, 1.2, int(sr * 1.2), endpoint=False)
        y = (0.3 * np.sin(2 * np.pi * 196.0 * t)).astype(np.float32)
        fade = int(0.02 * sr)
        y[:fade] *= np.linspace(0, 1, fade)
        y[-fade:] *= np.linspace(1, 0, fade)
        result = tab.analyze(y, sr, "other")
        self.assertEqual(result["status"], "complete")
        self.assertTrue(result["notes"])
        main = max(result["notes"], key=lambda n: n["endSec"] - n["startSec"])
        self.assertEqual(main["name"][0], "G")
        self.assertEqual(result["strings"][main["string"]]["label"], "G")
        self.assertLessEqual(main["fret"], 2)


if __name__ == "__main__":
    unittest.main()
