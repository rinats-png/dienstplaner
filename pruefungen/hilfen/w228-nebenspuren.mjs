/* W228 (N-14): Nebenspuren eines Schreibwegs für das Orakel aus W218 (docs/acc45/N14-ORAKEL.md, Abschnitt 6).
   Aufgenommen wird vor und nach der gemessenen Anfrage: Protokoll, Standvermerke und Stand-Zeiger, Metadaten,
   Importvorgang, Löschbuch und jeder weitere Eintrag der Ablage ausser Kern und Scherben (die misst W218).
   Nicht gelesen: `centric-takt` (Zähler der Ratenbremsen). Klartext statt Hash, damit eine Abweichung lesbar ist. */
const ABLAGEN = ["centric", "centric-spur", "centric-sitzungen", "centric-accountsitzungen"];
const gleich = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/**
 * @param {{ getStore: any, S: any, L: any, V: any, schutz: any, zustand: string, norm: (x: any) => string }} w
 */
export function nebenspuren({ getStore, S, L, V, schutz, zustand, norm }) {
  const speicher = (name) => getStore(name === "centric" || name === "centric-takt" ? { name, consistency: "strong" } : { name });

  async function aufnahme(raum, vorgang) {
    const ablagen = {};
    for (const name of ABLAGEN) {
      const s = speicher(name), alle = new Map();
      const { blobs } = await s.list();
      for (const { key } of blobs) {
        alle.set(key, { wert: await s.get(key, { type: "json" }), meta: (await s.getMetadata(key))?.metadata ?? {} });
      }
      ablagen[name] = alle;
    }
    const buch = await L.loeschbuchLesen(zustand);                        // prüft Kette und Siegel, wirft bei Befund
    const v = vorgang ? V._roh(vorgang) : null;
    const importvorgang = v ? { zustand: v.zustand, laeuft: v.laeuft, ergebnis: v.ergebnis ?? null,
      inhalt: Object.keys(v).filter((k) => ["zeilen", "blaetter", "analyse", "plan", "zuordnungZeilen", "pruefung"].includes(k) && v[k] != null).sort() } : null;
    return { raum, ablagen, buch, importvorgang, offeneVorgaenge: V._anzahl() };
  }

  /** Was die Anfrage zwischen den beiden Aufnahmen hinterlassen hat. */
  function vergleich(vor, nach) {
    const raum = nach.raum;
    const kurz = schutz.kennung(null, { bestand: raum });
    const stabil = (x) => JSON.parse(norm(x).split(raum).join("RAUM").split(kurz).join("s:RAUM"));
    /* Sortierung ohne die zufälligen Kennungen, sonst hinge die Reihenfolge am Zufall. */
    const sortiert = (liste) => liste.map((x) => [JSON.stringify(x).replace(/[0-9a-f]{8,}/g, "*"), x])
      .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)).map(([, x]) => x);
    const aenderungen = (name) => {
      const a = vor.ablagen[name], b = nach.ablagen[name];
      return [...new Set([...a.keys(), ...b.keys()])].filter((k) => !gleich(a.get(k), b.get(k))).sort()
        .map((k) => ({ k, art: !a.has(k) ? "neu" : !b.has(k) ? "entfernt" : "geaendert", ...(b.get(k) || {}) }));
    };

    /* Protokoll (Prüfspur): jede Zeile im Wortlaut; die Marke im Schlüssel ist Zufall. */
    const protokoll = sortiert(aenderungen("centric-spur").map((x) => ({ wo: x.k.split("/").slice(0, 2).join("/"), art: x.art,
      ...(x.wert !== undefined ? { zeile: x.wert } : {}) })));

    /* Standvermerke und Stand-Zeiger. Die Abdrücke werden gegen die Platte geprüft: Sie hängen an zufälligen Kennungen,
       müssen aber genau zu Kern und Scherben passen. */
    const c = nach.ablagen.centric, praefix = `stand:${raum}:`;
    const kern = c.get(S.kernSchluessel(raum));
    const zeiger = c.get(`${praefix}aktuell`)?.wert;
    const vermerk = zeiger ? c.get(`${praefix}${zeiger.nr}`)?.wert : null;
    const epocheVor = vor.ablagen.centric.get(S.kernSchluessel(raum))?.meta.epoche;
    const epoche = (e) => (e === undefined ? null : e === epocheVor ? "unveraendert" : "gewechselt");
    let abdruecke = null;
    if (vermerk) {
      const scherbenPraefix = `scherbe:${raum}:`;
      const platte = new Map([["kern", S.kernAbdruck(kern.wert)]]);
      for (const [k, e] of c) if (k.startsWith(scherbenPraefix)) platte.set(`${e.wert.mandantId}::${e.wert.monat}`, S.abdruck(e.wert));
      abdruecke = Object.fromEntries([...new Set([...Object.keys(vermerk.abdruecke), ...platte.keys()])].sort().map((id) => [id,
        !platte.has(id) ? "ohne Datei" : !(id in vermerk.abdruecke) ? "fehlt im Vermerk" : platte.get(id) === vermerk.abdruecke[id] ? "passt" : "weicht ab"]));
    }
    const alle = aenderungen("centric");
    const stand = {
      geaendert: alle.filter((x) => x.k.startsWith(praefix)).map((x) => `${x.art} ${x.k.slice(praefix.length)}`),
      vorhanden: [...c.keys()].filter((k) => k.startsWith(praefix)).map((k) => k.slice(praefix.length)).sort(),
      zeiger: zeiger ? { ...zeiger, epoche: zeiger.epoche === kern.meta.epoche ? "wie Kern" : "anders als Kern" } : null,
      vermerk: vermerk ? { zeit: vermerk.zeit, durch: vermerk.durch, abdruecke } : null,
    };

    /* Metadaten von Kern (Standnummer, Zeit, Urheber, Epoche) und Scherben. */
    const metadaten = {
      kern: kern ? { ...kern.meta, ...("epoche" in kern.meta ? { epoche: epoche(kern.meta.epoche) } : {}) } : null,
      scherben: Object.fromEntries([...c].filter(([k, e]) => k.startsWith(`scherbe:${raum}:`) && Object.keys(e.meta).length)
        .map(([k, e]) => [k.slice(`scherbe:${raum}:`.length), e.meta])),
    };

    /* Die Kennung des Löschbuchs ist je Lauf neu. */
    const ohneBuchkennung = (w) => (w && typeof w === "object" && w.id === nach.buch.id ? { ...w, id: "Buch" } : w);

    /* Alles Übrige: Löschbuch-Einträge der Ablage, Wiederholschutz des Imports, Sicherungen, liegengebliebenes Journal … */
    const gemessen = (k) => k.startsWith(praefix) || k === S.kernSchluessel(raum) || k.startsWith(`scherbe:${raum}:`);
    const uebrige = ABLAGEN.filter((n) => n !== "centric-spur").flatMap((n) => aenderungen(n)
      .filter((x) => !(n === "centric" && gemessen(x.k)))
      .map((x) => ({ ablage: n, k: x.k, art: x.art, ...(x.wert !== undefined ? { wert: ohneBuchkennung(x.wert), meta: x.meta } : {}) })));

    /* Löschbuch (Datei unter CENTRIC_ZUSTAND): neue Einträge; die HMAC-Kennungen hängen an einer zufälligen Epoche und
       werden gegen die erwarteten Ziele geprüft. */
    const neue = nach.buch.eintraege.slice(vor.buch.eintraege.length);
    const loeschbuch = {
      vorherUnveraendert: gleich(vor.buch.eintraege, nach.buch.eintraege.slice(0, vor.buch.eintraege.length)),
      neu: neue.map((e) => {
        const soll = L.kennungen(nach.buch, { art: e.art, raum, mandantId: "m1", tag: e.tag, ohne: e.ohne });
        return { art: e.art, am: e.am, tag: e.tag ?? null, ohne: e.ohne ?? null,
          raum: e.raum === soll.raum, betrieb: e.mandant === soll.mandant, ziel: e.ziel === soll.ziel };
      }),
    };

    const importvorgang = nach.importvorgang || vor.importvorgang
      ? { vorher: vor.importvorgang, nachher: nach.importvorgang } : null;

    return stabil({ protokoll, stand, metadaten, uebrige: sortiert(uebrige), loeschbuch, importvorgang,
      offeneVorgaenge: nach.offeneVorgaenge - vor.offeneVorgaenge });
  }

  return { aufnahme, vergleich };
}
