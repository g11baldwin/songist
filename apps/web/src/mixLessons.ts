import type { Band, LoudnessPayload, StereoBand, StereoPayload } from "./types";

export type MixAttributeKind = "strength" | "watch" | "note";

export type MixAttribute = {
  id: string;
  title: string;
  verdict: string;
  detail: string;
  kind: MixAttributeKind;
};

export type MixLessonInput = {
  width: number | null;
  lrBalance: number | null;
  phaseCorrelation: number | null;
  widthByBand: { name: string; width: number }[] | null;
  integratedLufs: number | null;
  truePeakDbtp: number | null;
  crestDb: number | null;
  bandDb: { name: string; db: number }[] | null;
};

export function seriesIndex(values: number[] | null | undefined, time: number, duration: number): number {
  if (!values?.length || !(duration > 0)) return 0;
  const t = Math.min(1, Math.max(0, time / duration));
  return Math.min(values.length - 1, Math.round(t * (values.length - 1)));
}

export function meanDb(values: number[] | undefined): number {
  if (!values?.length) return -80;
  return values.reduce((sum, v) => sum + v, 0) / values.length;
}

export function lessonInputFrom(
  stereo: StereoPayload | null | undefined,
  loudness: LoudnessPayload | null | undefined,
  bands: Band[] | null | undefined,
): MixLessonInput {
  return {
    width: stereo?.width ?? null,
    lrBalance: stereo?.lrBalance ?? null,
    phaseCorrelation: stereo?.phaseCorrelation ?? null,
    widthByBand: stereo?.bands?.map((band: StereoBand) => ({ name: band.name, width: band.width })) ?? null,
    integratedLufs: loudness?.integratedLufs ?? null,
    truePeakDbtp: loudness?.truePeakDbtp ?? null,
    crestDb: loudness?.crestDb ?? null,
    bandDb: bands?.map((band) => ({ name: band.name, db: meanDb(band.dbOverTime) })) ?? null,
  };
}

function bandWidth(bands: { name: string; width: number }[] | null, name: string): number | null {
  const hit = bands?.find((band) => band.name === name);
  return hit ? hit.width : null;
}

function bandEnergy(bands: { name: string; db: number }[] | null, name: string): number | null {
  const hit = bands?.find((band) => band.name === name);
  return hit ? hit.db : null;
}

export function mixAttributes(input: MixLessonInput): MixAttribute[] {
  const out: MixAttribute[] = [];
  const { width, lrBalance, phaseCorrelation, widthByBand, integratedLufs, truePeakDbtp, crestDb, bandDb } = input;

  if (width != null) {
    if (width < 0.005) {
      out.push({
        id: "foundation",
        title: "Centered foundation",
        verdict: "Dual-mono",
        detail:
          "Left and right are the same. Fine for a sketch or a vinyl-era fold-down. A finished stereo mix usually keeps kick, bass, and vocal in the mid, then lets something live on the sides.",
        kind: "note",
      });
    } else if (width < 0.15) {
      out.push({
        id: "foundation",
        title: "Centered foundation",
        verdict: `${Math.round(width * 100)}% side · typical`,
        detail:
          "Most energy is in the mid. That is how a mix stays punchy on a phone speaker: kick, bass, and the sung line sit in the center, and the sides are decoration. Small width here is a feature, not a broken meter.",
        kind: "strength",
      });
    } else if (width < 0.4) {
      out.push({
        id: "foundation",
        title: "Centered foundation",
        verdict: `${Math.round(width * 100)}% side · wide`,
        detail:
          "More of the mix lives off-center than a typical pop/rock record. That can be the point (pads, doubles, a wide acoustic). Check that the vocal and kick still read in the middle when you fold to mono.",
        kind: "note",
      });
    } else {
      out.push({
        id: "foundation",
        title: "Centered foundation",
        verdict: `${Math.round(width * 100)}% side · very wide`,
        detail:
          "Left and right barely share energy. Hard-panned sources and out-of-phase content both look like this. Listen in mono: if the vocal or kick dips, the sides are doing work the center should own.",
        kind: "watch",
      });
    }
  }

  const bassW = bandWidth(widthByBand, "bass") ?? bandWidth(widthByBand, "sub");
  const airW = bandWidth(widthByBand, "air") ?? bandWidth(widthByBand, "presence");
  if (bassW != null && airW != null) {
    if (airW > bassW + 0.04 && bassW < 0.12) {
      out.push({
        id: "width-bands",
        title: "Width where it belongs",
        verdict: `Bass ${Math.round(bassW * 100)}% side · air ${Math.round(airW * 100)}%`,
        detail:
          "The bottom stays centered; the top is allowed to bloom. That is a classic engineering move: mono bass for punch and vinyl/club playback, stereo cymbals, doubles, and verb for size. Songwriting-wise, the hook can sit in the middle while the arrangement opens around it.",
        kind: "strength",
      });
    } else if (bassW > airW + 0.05) {
      out.push({
        id: "width-bands",
        title: "Width where it belongs",
        verdict: "Bass is wider than the air",
        detail:
          "Low end on the sides fights small speakers and mono fold-down. Try thinking of kick and bass as center characters, and put width in hats, verb, and doubles instead.",
        kind: "watch",
      });
    } else {
      out.push({
        id: "width-bands",
        title: "Width where it belongs",
        verdict: `Bass ${Math.round(bassW * 100)}% · air ${Math.round(airW * 100)}% side`,
        detail:
          "Stereo width is similar across the spectrum. Some great mixes are like that (hard-panned guitars with a centered vocal). The usual production lesson still holds: if the mix feels small, add side in the highs before you widen the bass.",
        kind: "note",
      });
    }
  }

  if (phaseCorrelation != null) {
    if (phaseCorrelation > 0.8) {
      out.push({
        id: "mono",
        title: "Mono compatible",
        verdict: `Phase ${phaseCorrelation.toFixed(2)}`,
        detail:
          "Left and right move together. This mix will survive a phone, a club, and a Bluetooth speaker. High phase and low width usually travel together — that is a solid, centered record, not a lack of stereo.",
        kind: "strength",
      });
    } else if (phaseCorrelation > 0.3) {
      out.push({
        id: "mono",
        title: "Mono compatible",
        verdict: `Phase ${phaseCorrelation.toFixed(2)} · some decorrelation`,
        detail:
          "The speakers still agree most of the time. Doubles, chorus, and room verb lower this number on purpose. If a chorus feels huge but the vocal thins in mono, the sides are carrying too much of the song.",
        kind: "note",
      });
    } else {
      out.push({
        id: "mono",
        title: "Mono compatible",
        verdict: `Phase ${phaseCorrelation.toFixed(2)} · weak fold-down`,
        detail:
          "Left and right are unrelated or inverted. That can be a creative wide effect; it can also punch holes in the mix when one speaker drops out. Check the vocal and kick in mono before you copy this.",
        kind: "watch",
      });
    }
  }

  if (lrBalance != null) {
    if (Math.abs(lrBalance) < 0.05) {
      out.push({
        id: "stage",
        title: "Even stage",
        verdict: "L/R loudness even",
        detail:
          "Neither speaker is louder overall. Instruments can still be hard-panned — this meter is whole-mix loudness, not “where the guitar is.” An even stage lets panned parts feel like placement, not a lean.",
        kind: "strength",
      });
    } else {
      out.push({
        id: "stage",
        title: "Even stage",
        verdict: lrBalance < 0 ? "Louder on the left" : "Louder on the right",
        detail:
          "One side of the file is heavier. That might be a featured hard-pan, or it might be an un-checked bus. For a song you want to learn from, notice whether the lean is a part or the whole mix drifting.",
        kind: "watch",
      });
    }
  }

  if (integratedLufs != null || crestDb != null) {
    const bits: string[] = [];
    let kind: MixAttributeKind = "note";
    let verdict = "Loudness";
    if (integratedLufs != null) {
      bits.push(`${integratedLufs.toFixed(1)} LUFS integrated`);
      if (integratedLufs > -8) {
        verdict = "Very loud master";
        kind = "watch";
      } else if (integratedLufs > -11) {
        verdict = "Loud master";
      } else if (integratedLufs > -16) {
        verdict = "Streaming-level loudness";
        kind = "strength";
      } else {
        verdict = "Quiet / dynamic";
      }
    }
    if (crestDb != null) {
      bits.push(`crest ${crestDb.toFixed(1)} dB`);
      if (crestDb < 8 && kind !== "watch") kind = "watch";
      if (crestDb >= 12 && kind === "note") kind = "strength";
    }
    if (truePeakDbtp != null && truePeakDbtp > -0.1) {
      bits.push(`true peak ${truePeakDbtp.toFixed(1)} dBTP`);
      kind = "watch";
    }
    const punch =
      crestDb != null && crestDb >= 12
        ? "Peaks still stand above the body of the mix — drums and consonants can punch."
        : crestDb != null && crestDb < 8
          ? "Peaks sit close to the average level. That is the loudness-war trade: more density, less hit. Useful to study, easy to over-copy."
          : "Crest is the gap between peaks and average level. More gap usually means more punch; less gap means a denser, louder feel.";
    const lufsHint =
      integratedLufs != null && integratedLufs > -11
        ? " Streaming and Apple/Spotify often land near −14 LUFS; this file is louder than that."
        : integratedLufs != null && integratedLufs <= -16
          ? " Plenty of headroom — a mix you can still ride and limit later."
          : "";
    out.push({
      id: "loudness",
      title: "Loudness and punch",
      verdict,
      detail: `${bits.join(" · ")}. ${punch}${lufsHint} Songwriting takeaway: arrangement density and compression both raise loudness; a sparse verse will read quieter even at the same fader.`,
      kind,
    });
  }

  const bassDb = bandEnergy(bandDb, "bass");
  const lowMidDb = bandEnergy(bandDb, "low-mid");
  const midDb = bandEnergy(bandDb, "mid");
  const presenceDb = bandEnergy(bandDb, "presence");
  if (bassDb != null && midDb != null) {
    const mud = lowMidDb != null ? lowMidDb - midDb : 0;
    const thin = midDb - bassDb;
    const harsh = presenceDb != null ? presenceDb - midDb : -99;
    if (mud > 4) {
      out.push({
        id: "tone",
        title: "Tonal balance",
        verdict: "Low-mids sit on top of the mids",
        detail:
          "Energy around 250–500 Hz is hotter than the singing range. That can be warmth; it can also be boxy. Production move: high-pass clutter, not the vocal. Songwriting move: leave space in the arrangement instead of stacking more midrange parts.",
        kind: "watch",
      });
    } else if (thin > 10) {
      out.push({
        id: "tone",
        title: "Tonal balance",
        verdict: "Lean bottom",
        detail:
          "Mids outweigh the bass band. Fine for a demo or a bright indie record. If you want weight, add it in the writing (bass motion, kick pattern) before you boost 60–100 Hz on the master.",
        kind: "note",
      });
    } else if (harsh > 6) {
      out.push({
        id: "tone",
        title: "Tonal balance",
        verdict: "Presence is forward",
        detail:
          "4–6 kHz is hotter than the mids. Vocals and snares cut, but stacks of grit add up. A great mix often has presence you can point to, not presence everywhere.",
        kind: "note",
      });
    } else {
      out.push({
        id: "tone",
        title: "Tonal balance",
        verdict: "Bass, mids, and presence in a usable shape",
        detail:
          "No one band is sitting on the others. That is the boring virtue of a mix you can learn from: the vocal range is clear, the bottom supports it, and the air is seasoning. Copy the balance of parts, not a EQ curve.",
        kind: "strength",
      });
    }
  }

  return out;
}

export type MixHats = {
  write: string;
  engineer: string;
  produce: string;
};

export function hatsFor(attr: MixAttribute): MixHats {
  const id = attr.id;
  const watch = attr.kind === "watch";
  if (id === "foundation") {
    return {
      write: watch
        ? "Keep the hook in one place the listener can point to — usually the center — even if the bed is wide."
        : "Write the sung line and the kick as center characters. Sides can decorate; they should not carry the song.",
      engineer: watch
        ? "Check the vocal and kick in mono. If they dip, the sides are doing work the mid should own."
        : "Small width is punch on a phone. Do not chase a full meter.",
      produce: watch
        ? "A wide bed can be the point. Decide that on purpose, then still leave a center for the story."
        : "Arrangement: doubles, pads, and verb on the sides; lead and groove in the middle.",
    };
  }
  if (id === "width-bands") {
    return {
      write: "Leave low-end motion (bass notes, kick pattern) in the middle of the song, not as a stereo idea.",
      engineer: watch
        ? "Mono the bass/kick before you widen hats and verb."
        : "Classic move: near-mono sub/bass, side in presence and air.",
      produce: "Size lives in cymbals, doubles, and room — not in the foundation.",
    };
  }
  if (id === "mono") {
    return {
      write: "If the chorus only works in stereo headphones, the lyric is living on the sides.",
      engineer: watch
        ? "Fold to mono. If the vocal thins, pull the effect off the lead."
        : "High phase survives a phone, a club, and a Bluetooth speaker.",
      produce: "Decorrelation is a chorus/room choice, not a default.",
    };
  }
  if (id === "stage") {
    return {
      write: "A featured hard-pan is a character. A whole mix leaning is a mistake you can copy by accident.",
      engineer: watch
        ? "Check bus balance. This meter is whole-mix loudness, not where the guitar is."
        : "Even L/R lets panned parts feel like placement, not a lean.",
      produce: "Place parts; do not let the bed drift.",
    };
  }
  if (id === "loudness") {
    return {
      write: "A sparse verse will read quieter at the same fader. Density is an arrangement choice.",
      engineer: watch
        ? "More density, less hit. Do not copy a smashed crest unless that is the record."
        : "Crest is punch. Leave gap for drums and consonants.",
      produce: "Loudness is arrangement plus compression, not only a limiter.",
    };
  }
  return {
    write: watch
      ? "Leave space in the midrange for the vocal instead of stacking more parts."
      : "Copy the balance of parts, not an EQ curve.",
    engineer: watch
      ? "High-pass clutter, not the vocal. Presence is a pointer, not a blanket."
      : "Vocal range clear, bottom supporting, air as seasoning.",
    produce: "Tone is how many things speak at once as much as it is EQ.",
  };
}

export type NowCallout = {
  title: string;
  detail: string;
};

export function nowCallout(input: {
  nowWidth: number;
  meanWidth: number;
  nowLevel: number | null;
  meanLevel: number | null;
  nowPhase: number;
}): NowCallout | null {
  const { nowWidth, meanWidth, nowLevel, meanLevel, nowPhase } = input;
  if (nowLevel != null && meanLevel != null && nowLevel >= meanLevel + 3) {
    return {
      title: "This is a lift",
      detail: `Now is ${Math.round(nowLevel - meanLevel)} dB above the body of the mix. Records often get louder here — and sometimes a little wider. Notice what the arrangement added, not only the fader.`,
    };
  }
  if (nowLevel != null && meanLevel != null && nowLevel <= meanLevel - 4) {
    return {
      title: "Quieter than the body",
      detail: "This stretch sits down. Songwriting takeaway: space before a lift. Engineering takeaway: do not squash the quiet so the lift has nowhere to go.",
    };
  }
  if (nowWidth > meanWidth + 0.04) {
    return {
      title: "Sides open here",
      detail: `Width is ${Math.round(nowWidth * 100)}% side vs ${Math.round(meanWidth * 100)}% on the whole mix. Typical place: chorus doubles, hats, verb. Check that the vocal still reads in the mid.`,
    };
  }
  if (nowWidth + 0.04 < meanWidth) {
    return {
      title: "More centered than the rest",
      detail: "The image pulls in. Useful on a verse or a breakdown so the next lift has somewhere to go.",
    };
  }
  if (nowPhase < 0.3) {
    return {
      title: "Speakers disagree right now",
      detail: "Phase is weak at the playhead. Fold to mono: if the hook dips, the sides are carrying too much of this moment.",
    };
  }
  return {
    title: "This moment matches the whole mix",
    detail: "Width and level sit near the average. That is often the body of the song — the thing a listener would hum.",
  };
}
