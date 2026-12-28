import type { MixAttribute, MixAttributeKind } from "./mixLessons";
import {
  displayName,
  GENRE_ENVELOPES,
  keyLabel,
  seventhShare,
  type CompareGenre,
  type CompareSnapshot,
} from "./compareSnapshot.ts";

function inRange(value: number, lo: number, hi: number): boolean {
  return value >= lo && value <= hi;
}

function refName(ref: CompareSnapshot): string {
  return displayName(ref);
}

function push(
  out: MixAttribute[],
  id: string,
  title: string,
  verdict: string,
  detail: string,
  kind: MixAttributeKind,
): void {
  out.push({ id, title, verdict, detail, kind });
}

export function compareLessons(
  yours: CompareSnapshot,
  refs: CompareSnapshot[],
  genre: CompareGenre,
): MixAttribute[] {
  const out: MixAttribute[] = [];
  const env = GENRE_ENVELOPES[genre];
  const ref = refs[0] ?? null;
  const genreLabel = genre === "unspecified" ? "commercial mixes" : `${genre} records that get heard`;

  if (yours.bpm != null) {
    const [lo, hi] = env.bpm;
    if (ref?.bpm != null) {
      const delta = yours.bpm - ref.bpm;
      const abs = Math.abs(delta);
      push(
        out,
        "tempo",
        "Tempo",
        abs < 3
          ? `${yours.bpm.toFixed(1)} BPM · close to ${refName(ref)}`
          : `${yours.bpm.toFixed(1)} vs ${ref.bpm.toFixed(1)} BPM`,
        abs < 3
          ? `You and ${refName(ref)} sit in the same pocket. A songwriter can steal groove feel without fighting the click.`
          : `${delta > 0 ? "Faster" : "Slower"} than ${refName(ref)} by ${abs.toFixed(0)} BPM. That is a different body feel — ballad vs walk vs dance — more than a mix trick.`,
        abs < 8 ? "note" : "watch",
      );
    } else {
      push(
        out,
        "tempo",
        "Tempo",
        inRange(yours.bpm, lo, hi)
          ? `${yours.bpm.toFixed(1)} BPM · typical ${genre === "unspecified" ? "range" : genre}`
          : `${yours.bpm.toFixed(1)} BPM · outside typical ${genre === "unspecified" ? "radio" : genre}`,
        `Widely heard ${genreLabel} often sit about ${lo}–${hi} BPM. This is a lane, not a rule — a 72 BPM pop ballad can still be a hit.`,
        inRange(yours.bpm, lo, hi) ? "strength" : "note",
      );
    }
  }

  if (yours.key) {
    if (ref?.key) {
      const same = yours.key === ref.key && (yours.scale ?? "") === (ref.scale ?? "");
      push(
        out,
        "key",
        "Key",
        same ? `Both ${keyLabel(yours)}` : `${keyLabel(yours)} vs ${keyLabel(ref)}`,
        same
          ? "Same tonal center. Easy to A/B arrangement ideas and to sing along in the same range."
          : "Different keys. For a singer, that is range and guitar-friendly shapes, not a quality grade. Relatives (G major / E minor) can still share a palette.",
        "note",
      );
    } else {
      push(
        out,
        "key",
        "Key",
        keyLabel(yours),
        "Key is estimated from chroma and will swap relative major/minor sometimes. Use it to ask whether the singer is comfortable, not whether the song is “correct.”",
        "note",
      );
    }
  }

  if (yours.lufs != null) {
    const [lo, hi] = env.lufs;
    if (ref?.lufs != null) {
      const delta = yours.lufs - ref.lufs;
      push(
        out,
        "loudness",
        "Loudness",
        `${yours.lufs.toFixed(1)} vs ${ref.lufs.toFixed(1)} LUFS`,
        Math.abs(delta) < 1.5
          ? `Integrated loudness matches ${refName(ref)}. Crest ${yours.crestDb != null ? `${yours.crestDb.toFixed(0)} dB` : "—"}${ref.crestDb != null ? ` vs ${ref.crestDb.toFixed(0)} dB` : ""}.`
          : `${delta > 0 ? "Louder" : "Quieter"} than ${refName(ref)} by ${Math.abs(delta).toFixed(1)} LU. A quieter file can still be the better record; streaming will normalize. Punch lives in crest, not only LUFS.`,
        Math.abs(delta) > 4 ? "watch" : "note",
      );
    } else {
      const typical = inRange(yours.lufs, lo, hi);
      push(
        out,
        "loudness",
        "Loudness",
        typical
          ? `${yours.lufs.toFixed(1)} LUFS · typical ${genre === "unspecified" ? "streaming" : genre}`
          : `${yours.lufs.toFixed(1)} LUFS`,
        `Finished ${genreLabel} often land about ${lo} to ${hi} LUFS integrated. Below that is more dynamic (folk, jazz, a demo). Above that is a loud master — fine, but crest gets spent.`,
        typical ? "strength" : "note",
      );
    }
  }

  if (yours.width != null) {
    const [lo, hi] = env.width;
    if (ref?.width != null) {
      push(
        out,
        "stereo",
        "Stereo image",
        `${Math.round(yours.width * 100)}% vs ${Math.round(ref.width * 100)}% side`,
        `Phase ${yours.phase != null ? yours.phase.toFixed(2) : "—"} vs ${ref.phase != null ? ref.phase.toFixed(2) : "—"}. Small width on both is normal for kick/vocal-centered records. Learn whether the reference puts width in the highs, not whether the meter is bigger.`,
        "note",
      );
    } else {
      push(
        out,
        "stereo",
        "Stereo image",
        inRange(yours.width, lo, hi)
          ? `${Math.round(yours.width * 100)}% side · typical`
          : `${Math.round(yours.width * 100)}% side`,
        `Heard-on-the-radio ${genreLabel} often keep about ${Math.round(lo * 100)}–${Math.round(hi * 100)}% of energy on the sides, with phase above ~${env.phaseMin.toFixed(2)}. This is mix craft, not songwriting grade.`,
        inRange(yours.width, lo, hi) && (yours.phase == null || yours.phase >= env.phaseMin)
          ? "strength"
          : "note",
      );
    }
  }

  if (yours.chordLabels.length) {
    const yours7 = seventhShare(yours.chordLabels);
    if (ref?.chordLabels.length) {
      const ref7 = seventhShare(ref.chordLabels);
      push(
        out,
        "chords",
        "Chord language",
        `${yours.chordLabels.slice(0, 8).join(" · ")}${yours.chordLabels.length > 8 ? "…" : ""}`,
        ref7 > yours7 + 0.15
          ? `${refName(ref)} shows more sevenths (${ref.chordLabels.filter((l) => /7/.test(l)).slice(0, 4).join(", ") || "7ths"}). Your palette is more triad-like. That can be the song — or a place to try a V7.`
          : `Reference palette: ${ref.chordLabels.slice(0, 6).join(" · ")}. Chords are estimated from chroma; dense mixes smear.`,
        "note",
      );
    } else {
      push(
        out,
        "chords",
        "Chord language",
        yours.chordLabels.slice(0, 8).join(" · "),
        yours7 > 0.2
          ? "Sevenths are showing (G7 / Gm7 style). That is closer to a guitar chart than triad-only labels."
          : "Mostly triads. Fine for a lot of folk/rock. A widely heard pop or R&B record often leans on 7 and m7 on the dominant and ii.",
        "note",
      );
    }
  }

  if (yours.stemsPresent.length && ref?.stemsPresent.length) {
    const yoursOn = yours.stemsPresent.filter((s) => s.present).map((s) => s.id);
    const refOn = ref.stemsPresent.filter((s) => s.present).map((s) => s.id);
    push(
      out,
      "arrangement",
      "Arrangement",
      `Yours ${yoursOn.join(", ") || "none"} · ref ${refOn.join(", ") || "none"}`,
      "Stem presence is an energy guess after Demucs, not a credited player list. Use it to ask whether the reference has a vocal or drums you are missing, not as a session report.",
      "note",
    );
  } else if (yours.vocalPresent != null) {
    push(
      out,
      "arrangement",
      "Arrangement",
      yours.vocalPresent ? "Vocal energy present" : "Reads instrumental",
      "From the vocal stem, not a performance score. Separate stems on both songs if you want a fair arrangement compare.",
      "note",
    );
  }

  if (yours.melody && ref?.melody) {
    const yoursSpan = yours.melody.midiHigh - yours.melody.midiLow;
    const refSpan = ref.melody.midiHigh - ref.melody.midiLow;
    push(
      out,
      "melody",
      "Top line",
      `${yours.melody.noteCount} notes · ${yoursSpan} semitones vs ${refName(ref)} ${ref.melody.noteCount} · ${refSpan}`,
      "Pitch-track of the vocal (or guitar) stem, not a score. A much narrower range often feels less sung; a much busier note count can be hooky or cluttered — listen before you rewrite.",
      Math.abs(yoursSpan - refSpan) > 7 ? "watch" : "note",
    );
  } else if (yours.melody) {
    push(
      out,
      "melody",
      "Top line",
      `${yours.melody.noteCount} captured notes · ${yours.melody.midiHigh - yours.melody.midiLow} semitones`,
      "Calculate tab on both this mix and the chosen song to compare melody range and density.",
      "note",
    );
  }

  if (yours.lyricLines != null) {
    push(
      out,
      "lyrics",
      "Sung lines",
      ref?.lyricLines != null
        ? `${yours.lyricLines} vs ${ref.lyricLines} captured lines`
        : `${yours.lyricLines} captured line${yours.lyricLines === 1 ? "" : "s"}`,
      "This is how much singing Whisper caught on the vocal stem — not story value, and not a published lyric sheet. Story and hook are a later conversation over *your* words, never a hit’s official lyrics.",
      "note",
    );
  }

  if (!refs.length) {
    push(
      out,
      "how",
      "Pick a specific song",
      "Save a mix you have on this computer",
      "Compare against one song you choose — not a generic commercial average. Open that mix as a file, save it as a named reference, then turn it On. Typical ranges stay optional.",
      "note",
    );
  }

  return out;
}
