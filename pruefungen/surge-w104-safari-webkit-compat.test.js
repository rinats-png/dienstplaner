import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const lesen = (pfad) => readFileSync(new URL(`../${pfad}`, import.meta.url), "utf8");

describe("SURGE-W104: iOS/iPadOS/Safari WebKit-Kompatibilität (W60)", () => {
  it("tablet-monatsplan.css deaktiviert Touch-Callout und User-Select auf .tmp-dienst", () => {
    const css = lesen("src/tablet/tablet-monatsplan.css");
    const block = css.match(/\.tmp-dienst\s*\{[\s\S]*?\}/);
    expect(block, ".tmp-dienst Regel muss vorhanden sein").toBeTruthy();
    expect(block[0]).toContain("-webkit-touch-callout: none;");
    expect(block[0]).toContain("-webkit-user-select: none;");
    expect(block[0]).toContain("user-select: none;");
  });

  it("ziehen.jsx setzt WebkitUserSelect: 'none' neben userSelect: 'none'", () => {
    const jsx = lesen("src/ui/ziehen.jsx");
    expect(jsx).toContain('WebkitUserSelect: "none", userSelect: "none"');
  });

  it("einladungen.jsx setzt WebkitUserSelect: 'all' neben jedem userSelect: 'all'", () => {
    const jsx = lesen("src/ansichten/einladungen.jsx");
    const alle = jsx.match(/userSelect:\s*"all"/g) || [];
    const mitPrefix = jsx.match(/WebkitUserSelect:\s*"all",\s*userSelect:\s*"all"/g) || [];
    expect(alle.length).toBeGreaterThanOrEqual(4);
    expect(mitPrefix.length).toBe(alle.length);
  });

  it("schrift.css bietet format('woff2') als Fallback neben format('woff2-variations') für Instrument Sans", () => {
    const css = lesen("src/schrift.css");
    const latin = css.match(/src:\s*url\("\.\/schrift\/instrument-sans-latin-wght-normal\.woff2"\)[^;]+;/);
    const latinExt = css.match(/src:\s*url\("\.\/schrift\/instrument-sans-latin-ext-wght-normal\.woff2"\)[^;]+;/);
    expect(latin).toBeTruthy();
    expect(latin[0]).toContain('format("woff2-variations")');
    expect(latin[0]).toContain('format("woff2")');
    expect(latinExt).toBeTruthy();
    expect(latinExt[0]).toContain('format("woff2-variations")');
    expect(latinExt[0]).toContain('format("woff2")');
  });

  it("arbeitsflaechen.css prüft -webkit-backdrop-filter im @supports-not-Rückfall", () => {
    const css = lesen("src/crystal15/arbeitsflaechen.css");
    expect(css).toContain("@supports not ((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px)))");
    expect(css).not.toContain("@supports not (backdrop-filter: blur(1px))");
  });

  it("tablet-module-betreiber.css prüft -webkit-backdrop-filter im @supports-not-Rückfall", () => {
    const css = lesen("src/tablet/tablet-module-betreiber.css");
    expect(css).toContain("@supports not ((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px)))");
    expect(css).not.toContain("@supports not (backdrop-filter: blur(1px))");
  });
});
