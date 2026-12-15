import { describe, expect, it } from "vitest";
import { arpabetToIpa, pronounce } from "./pronounce";

const ipa = (text: string) => pronounce(text).map((w) => w.ipa ?? `?${w.word}`).join(" ");

describe("arpabetToIpa", () => {
  it("converts vowels, consonants and stress", () => {
    expect(arpabetToIpa("G AA1 N AH0")).toBe("ˈɡɑnə");
    expect(arpabetToIpa("AH0 B AW1 T")).toBe("əˈbaʊt");
    expect(arpabetToIpa("W AO1 T ER0")).toBe("ˈwɔtɚ");
  });

  it("puts the stress mark at the start of the stressed syllable", () => {
    // pho-TO-gra-phy: the mark goes before "t", not before the vowel.
    expect(arpabetToIpa("F AH0 T AA1 G R AH0 F IY0")).toBe("fəˈtɑɡrəfi");
    // Secondary stress too: PHO-to-graph.
    expect(arpabetToIpa("F OW1 T AH0 G R AE2 F")).toBe("ˈfoʊtəˌɡræf");
    // Legal two-consonant onset stays together: ex-PRESS → ɪkˈsprɛs keeps "spr".
    expect(arpabetToIpa("IH0 K S P R EH1 S")).toBe("ɪkˈsprɛs");
  });

  it("leaves one-syllable words unmarked unless asked", () => {
    expect(arpabetToIpa("CH IH1 L")).toBe("tʃɪl");
    expect(arpabetToIpa("CH IH1 L", { markSingleSyllable: true })).toBe("ˈtʃɪl");
  });
});

describe("pronounce", () => {
  it("handles casual reduced forms", () => {
    expect(ipa("gonna")).toBe("ˈɡɑnə");
    expect(ipa("wanna")).toBe("ˈwɑnə");
    expect(ipa("y’know")).toBe("jəˈnoʊ");
  });

  it("marks stress on each word of a phrase", () => {
    expect(ipa("hang out")).toBe("ˈhæŋ ˈaʊt");
    expect(ipa("Call it a day!")).toBe("ˈkɔl ˈɪt ə ˈdeɪ");
  });

  it("splits hyphenated words and drops punctuation", () => {
    expect(ipa("binge-watch,")).toBe("ˈbɪndʒ ˈwɑtʃ");
  });

  it("reads dropped-g forms like goin'", () => {
    expect(ipa("goin'")).toBe("ˈɡoʊɪŋ");
  });

  it("marks unknown words instead of guessing", () => {
    const out = pronounce("skrrt");
    expect(out).toEqual([{ word: "skrrt", ipa: null }]);
  });

  it("ignores empty input and long selections", () => {
    expect(pronounce("  ...  ")).toEqual([]);
    expect(pronounce("one two three four five six seven eight nine")).toEqual([]);
  });
});
