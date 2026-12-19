/* ==========================================================================
   Bestände lesbar zählen — im Probe-Container (docker exec), gegen die
   wiederhergestellte Ablage unter CENTRIC_DATEN (/data).

   Nutzt dieselbe Leseschicht wie der Server (server/lib/bestand.mjs im
   Bild): Ein Bestand gilt als lesbar, wenn Kern und Scherben sich wieder
   zusammensetzen lassen. Zählt außerdem Mandanten, Konten und Zugänge:

     konten    E-Mail-Konten `account:*` (server/lib/accounts.mjs), jeder
               Datensatz gelesen
     zugaenge  Zugänge über Zugangscode `konto:*` und der alte Sammelblob
               `konten` (server/lib/konten.mjs, alleKontenStreng — das
               Präfix kommt aus dem Server-Code)

   Bis W40 zählte die Hilfe nur `account:*`: Eine Ablage nur mit
   Codezugängen ergab immer „Konten: 0“.

   Ausgabe: letzte Zeile ist JSON. Exit 0 nur ohne Lesefehler.
   ========================================================================== */
const { getStore } = await import("/app/server/lib/ablage.mjs");
const { bestandLesen } = await import("/app/server/lib/bestand.mjs");
const { alleKontenStreng } = await import("/app/server/lib/konten.mjs");

const store = getStore({ name: "centric", consistency: "strong" });
const raeume = new Set();
for (const p of ["kern:", "bestand:"]) {
  const { blobs } = await store.list({ prefix: p });
  for (const b of blobs) raeume.add(b.key.slice(p.length));
}

let lesbar = 0, fehler = 0, mandanten = 0;
for (const r of raeume) {
  try {
    const b = await bestandLesen(store, r);
    if (b && b.bestand && Array.isArray(b.bestand.mandanten)) {
      lesbar++;
      mandanten += b.bestand.mandanten.length;
    } else fehler++;
  } catch { fehler++; }
}

let konten = 0;
for (const b of (await store.list({ prefix: "account:" })).blobs) {
  try {
    if (await store.get(b.key, { type: "json" })) konten++;
    else fehler++;
  } catch { fehler++; }
}

let zugaenge = 0;
try { zugaenge = Object.keys(await alleKontenStreng(store)).length; }
catch { fehler++; }

console.log(JSON.stringify({ bestaende: raeume.size, lesbar, fehler, mandanten, konten, zugaenge }));
process.exit(fehler ? 1 : 0);
