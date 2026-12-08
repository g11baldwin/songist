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

    def test_bass_g_is_low_e_fret_3(self) -> None:
        string, fret = tab.place_on_neck(31, tab.BASS_STRINGS)
        self.assertEqual(string, 3)
        self.assertEqual(tab.BASS_STRINGS[string]["label"], "E")
        self.assertEqual(fret, 3)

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
        self.assertGreaterEqual(main["voiced"], 0.4)
        self.assertGreater(main["rmsDb"], -40)

    def test_quiet_noise_has_no_notes(self) -> None:
        sr = 22050
        rng = np.random.default_rng(0)
        y = (0.002 * rng.normal(size=sr)).astype(np.float32)
        result = tab.analyze(y, sr, "vocals")
        self.assertEqual(result["status"], "complete")
        self.assertEqual(result["notes"], [])

    def test_vocals_are_sung_pitches_not_guitar(self) -> None:
        sr = 22050
        t = np.linspace(0.0, 1.2, int(sr * 1.2), endpoint=False)
        y = (0.25 * np.sin(2 * np.pi * 440.0 * t)).astype(np.float32)
        fade = int(0.02 * sr)
        y[:fade] *= np.linspace(0, 1, fade)
        y[-fade:] *= np.linspace(1, 0, fade)
        result = tab.analyze(y, sr, "vocals")
        self.assertEqual(result["status"], "complete")
        self.assertEqual(result["instrument"], "voice")
        self.assertEqual(result["strings"], [])
        self.assertTrue(result["notes"])
        main = max(result["notes"], key=lambda n: n["endSec"] - n["startSec"])
        self.assertTrue(main["name"].startswith("A"))
        self.assertNotIn("fret", main)
        self.assertNotIn("string", main)

    def test_quiet_tone_still_captured(self) -> None:
        sr = 22050
        t = np.linspace(0.0, 1.0, sr, endpoint=False)
        y = (0.04 * np.sin(2 * np.pi * 196.0 * t)).astype(np.float32)
        result = tab.analyze(y, sr, "other")
        self.assertTrue(result["notes"])

    def test_notes_carry_voiced_and_energy(self) -> None:
        hop = 0.01
        times = np.arange(0, 0.25, hop)
        midi = np.full(times.size, 55.0)
        mask = np.ones(times.size, dtype=bool)
        notes = tab._notes_from_mask(
            times,
            midi,
            mask,
            hop,
            np.full(times.size, 0.88),
            np.full(times.size, -12.0),
        )
        self.assertEqual(len(notes), 1)
        self.assertAlmostEqual(notes[0]["voiced"], 0.88)
        self.assertAlmostEqual(notes[0]["rmsDb"], -12.0)

    def test_silence_gap_does_not_bridge_notes(self) -> None:
        sr = 22050
        t = np.linspace(0.0, 0.55, int(sr * 0.55), endpoint=False)
        tone = (0.3 * np.sin(2 * np.pi * 196.0 * t)).astype(np.float32)
        gap = np.zeros(int(sr * 0.45), dtype=np.float32)
        y = np.concatenate([tone, gap, tone])
        result = tab.analyze(y, sr, "other")
        self.assertTrue(result["notes"])
        for note in result["notes"]:
            self.assertFalse(note["startSec"] < 0.4 and note["endSec"] > 1.15)


if __name__ == "__main__":
    unittest.main()
