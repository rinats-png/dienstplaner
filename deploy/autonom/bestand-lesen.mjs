/* Probe auf Kopien (W226): läuft IM Probecontainer (docker exec -i … node --input-type=module < diese Datei),
   liest jeden Schlüssel über die Leseschicht des Servers. Ausgabe nur Zahlen, keine Schlüssel, keine Inhalte. */
const { getStore } = await import(`${process.cwd()}/server/lib/ablage.mjs`);
const s = getStore({ name: "centric", consistency: "strong" });
const { blobs } = await s.list({});
let ok = 0, fehl = 0;
for (const b of blobs) {
  try { const x = await s.get(b.key, { type: "json" }); if (x === null || x === undefined) fehl++; else ok++; } catch { fehl++; }
}
console.log(`LESBAR ${ok} ${fehl}`);
