/* ==========================================================================
   Prüfhilfe (keine Prüfung): bestätigt vor einer Einladung die Identität ALLER aktiven Leitungspersonen mit Zugang
   eines Raums, wie es der Betreiber über POST /api/identitaetsklaerung täte (identitaetsklaerung.mjs).

   Für die älteren Prüfungen der zweiten Leitungsfreigabe (zugang-zweite-leitung*.test.js, zugangsliste.test.js): Sie
   prüfen Pflicht, Zustimmungswege und Umgehungen und setzen voraus, dass die Identitäten geklärt sind (Variante A,
   Entscheidung 12.12.2026 19:00 Nr. 6). Die Klärung selbst prüft pruefungen/identitaetsklaerung.test.js.
   ========================================================================== */
export async function alleKlaeren(raum) {
  const { getStore } = await import("../server/lib/ablage.mjs");
  const { bestandLesenStreng } = await import("../server/lib/bestand.mjs");
  const K = await import("../server/lib/identitaetsklaerung.mjs");
  const store = getStore({ name: "centric", consistency: "strong" });
  const mit = await bestandLesenStreng(store, raum, { merken: false });
  if (!mit || !mit.bestand || !Array.isArray(mit.bestand.mandanten)) return;
  for (const m of mit.bestand.mandanten) {
    for (const p of Array.isArray(m.personen) ? m.personen : []) {
      if (!p || p.rolle !== "leitung") continue;
      await K.klaerungBestaetigen(store, { raum, bestand: mit.bestand, m, person: String(p.id), art: "persoenlich-bekannt",
        von: "pruefung" });
    }
  }
}
