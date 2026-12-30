import { describe, expect, it } from "vitest";
import { basename, clampNumber, engineWarning, extOf, formatBytes, formatDuration, kindLabel, mbToBytes, mixedTargetNotice, statusLabel, supportsTarget, targetOptions } from "./utils";

describe("formatBytes", () => {
  it("formats sizes", () => {
    expect(formatBytes(0)).toBe("0 B");
    expect(formatBytes(1023)).toBe("1023 B");
    expect(formatBytes(1024)).toBe("1.00 KB");
    expect(formatBytes(10 * 1024 * 1024)).toBe("10.0 MB");
    expect(formatBytes(250 * 1024 * 1024)).toBe("250 MB");
    expect(formatBytes(-5)).toBe("—");
    expect(formatBytes(Number.NaN)).toBe("—");
  });
});

describe("path helpers", () => {
  it("reads base names and extensions on Windows and POSIX paths", () => {
    expect(basename("C:\\Users\\PC\\photo.JPG")).toBe("photo.JPG");
    expect(basename("/home/me/notes.tar.gz")).toBe("notes.tar.gz");
    expect(extOf("C:\\Users\\PC\\photo.JPG")).toBe("jpg");
    expect(extOf("noext")).toBe("");
    expect(extOf(".hidden")).toBe("");
  });

  it("formats durations", () => {
    expect(formatDuration(10, 25)).toBe("15s");
    expect(formatDuration(0, 100)).toBe("1m 40s");
    expect(formatDuration(0, 125)).toBe("2m 5s");
    expect(formatDuration(null, 125)).toBe("—");
    expect(formatDuration(50, 10)).toBe("—");
  });
});

describe("conversion target options", () => {
  it("collects the union of real targets", () => {
    const conversions: Record<string, string[]> = { png: ["jpg", "bmp"], jpg: ["png", "bmp"], txt: ["pdf"] };
    expect(targetOptions([{ ext: "png", kind: "image" }, { ext: "txt", kind: "document" }], conversions)).toEqual(["bmp", "jpg", "pdf"]);
    expect(targetOptions([{ ext: "zip", kind: "archive" }], conversions)).toEqual([]);
  });
});

describe("mixed list target check", () => {
  const conversions: Record<string, string[]> = { wav: ["mp3", "flac"], mp4: ["mkv", "mp4", "webm"], docx: [] };
  it("finds files that cannot use the chosen target", () => {
    const files = [
      { name: "tone.wav", ext: "wav", kind: "audio" as const, is_dir: false },
      { name: "clip.mp4", ext: "mp4", kind: "video" as const, is_dir: false },
    ];
    expect(supportsTarget(files[1], "mkv", conversions)).toBe(true);
    expect(supportsTarget(files[0], "mkv", conversions)).toBe(false);
    const skipped = files.filter((f) => !supportsTarget(f, "mkv", conversions));
    expect(skipped.map((f) => f.name)).toEqual(["tone.wav"]);
    const note = mixedTargetNotice(skipped, "mkv");
    expect(note).toBe('"tone.wav" (audio) cannot be converted to .MKV. Choose another target or remove those files from the list.');
    expect(mixedTargetNotice(files, "")).toBeNull();
  });
  it("explains folders and long mixed lists", () => {
    expect(mixedTargetNotice([{ name: "in", kind: "other", is_dir: true }], "mp3")).toBe(
      '"in" (folder) cannot be converted to .MP3. Choose another target or remove those files from the list.',
    );
    const many = [1, 2, 3, 4].map((n) => ({ name: `a${n}.wav`, kind: "audio" as const, is_dir: false }));
    const note = mixedTargetNotice(many, "mkv");
    expect(note).toContain('4 files ("a1.wav" (audio), "a2.wav" (audio), "a3.wav" (audio), ...) cannot be converted to .MKV');
    expect(mixedTargetNotice([], "mkv")).toBeNull();
  });
});

describe("engine warning", () => {
  it("names bundled FFmpeg and LibreOffice separately", () => {
    expect(engineWarning(true, true)).toBeNull();
    const lo = engineWarning(true, false);
    expect(lo).toContain("LibreOffice (not installed");
    expect(lo).not.toContain("FFmpeg");
    const both = engineWarning(false, false);
    expect(both).toContain("FFmpeg (bundled with FilePool");
    expect(both).toContain("LibreOffice (not installed");
  });
});

describe("labels and numbers", () => {
  it("maps kinds and statuses", () => {
    expect(kindLabel("image")).toBe("Image");
    expect(kindLabel("archive")).toBe("Archive");
    expect(statusLabel("running")).toBe("Running");
    expect(statusLabel("weird")).toBe("weird");
  });
  it("clamps and converts numbers", () => {
    expect(clampNumber(500, 1, 100, 50)).toBe(100);
    expect(clampNumber(Number.NaN, 1, 100, 50)).toBe(50);
    expect(mbToBytes(1.5)).toBe(1572864);
    expect(mbToBytes(-1)).toBe(0);
  });
});
