/*
  „Abmelden" beendet Arbeitssitzung UND Kontositzung; das stille Sitzungsende rührt das Konto nicht an.
*/
import { describe, it, expect, vi, afterEach } from "vitest";

afterEach(() => { vi.unstubAllGlobals(); vi.resetModules(); });

async function aufrufe(still) {
  const gesendet = [];
  vi.stubGlobal("fetch", vi.fn(async (url, o) => { gesendet.push({ url, o }); return { ok: true, status: 200, json: async () => ({ ok: true }) }; }));
  const SP = await import("../src/speicher.js");
  SP.abmelden(still);
  return gesendet;
}

describe("Abmelden", () => {
  it("meldet auch vom Konto ab: POST mit Cookie, ohne Warten, übersteht das Neuladen", async () => {
    const k = (await aufrufe(false)).find((x) => x.url === "/api/account/abmelden");
    expect(k.o).toMatchObject({ method: "POST", credentials: "same-origin", keepalive: true, headers: { "content-type": "application/json" } });
  });
  it("beim stillen Sitzungsende bleibt das Konto unberührt", async () => {
    expect((await aufrufe(true)).filter((x) => x.url === "/api/account/abmelden")).toEqual([]);
  });
});
