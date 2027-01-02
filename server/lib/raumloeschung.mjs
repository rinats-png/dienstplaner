/* ==========================================================================
   RAUMLÖSCHUNG — „gelöscht" heißt gelöscht

   Ein Datenraum ist mehr als sein Bestand: Monatsscherben, Standvermerke,
   Sicherungen, Zugangscodes, persönliche Mitgliedschaften, Einladungen, Push-Anmeldungen,
   offene Sitzungen, Sicherungsschlüssel, Kalender-Feeds und der Vermerk in
   der Nachfassliste. Diese Funktion räumt alles davon ab — für die
   Betreiberkonsole (/api/raum-loeschen) und für den automatischen Löschlauf
   abgelaufener Testbetriebe (aufraeumen.mjs) gleichermaßen.

   Was ausdrücklich NICHT mitgeht: der Account eines Menschen. Er ist globale
   Identität und gehört keinem Betrieb; wer hier arbeitete, kann woanders
   weiterarbeiten. Gelöscht wird seine Berechtigung in diesem Raum, nicht er.
   Die Namensräume account: und kontoId: werden deshalb nicht angefasst —
   auch nicht gelesen.

   Und der Namensraum der alten Zugangscodes heißt konto: mit Doppelpunkt.
   Ohne ihn träfe die Suche auch kontoId: und der Löschlauf nähme die
   Kennungszeiger persönlicher Accounts mit.

   Zwei Regeln, die vorher fehlten:

   Der Kern geht zuletzt. Er ist der Marker, an dem ein Raum erkannt wird.
   Scheitert vorher etwas, bleibt er stehen, und der nächste Lauf findet den
   Raum erneut — statt Scherben und Konten als Waisen zurückzulassen, die
   niemand mehr zuordnen kann.

   Fehler werden gezählt, nicht verschluckt. Was sich nicht löschen ließ,
   steht mit Schlüssel und Grund im Ergebnis; `vollstaendig` ist erst wahr,
   wenn wirklich nichts mehr da ist. Ein zweiter Aufruf auf einen bereits
   gelöschten Raum ist folgenlos.
   ========================================================================== */

import { createHash } from "node:crypto";
import { unterRaumsperre, KONTEN_SPERRE, SELBSTSTARTS_SPERRE } from "./raumsperre.mjs";
import { journalSchluessel } from "./bestand.mjs";
import { fehlerBereinigen } from "./fehlertext.mjs";
import { raeumeMitMandant, istEinzelRaum, eintragPasstZuRaum } from "./qa-raum.mjs";

export { KONTEN_SPERRE };

/**
 * @typedef {{ raum: string, geloescht: number, vollstaendig: boolean,
 *   fehler: Array<{ schluessel: string, grund: string }> }} Loeschergebnis
 */

const grundVon = (e) => fehlerBereinigen(String((e && e.message) || e || "unbekannt").slice(0, 160));   // I13: ohne Inhaltsausschnitt

/**
 * Löscht einen Datenraum vollständig.
 * @param {object} store      der Store „centric"
 * @param {object} sitzungen  der Store „centric-sitzungen"
 * @param {string} raum
 * @returns {Promise<Loeschergebnis>}
 */
export async function raumLoeschen(store, sitzungen, raum, opt = undefined) {
  if (typeof raum !== "string" || !raum || /[:/\\\s]/.test(raum) || /^\.+$/.test(raum)) {
    return {
      raum: typeof raum === "string" ? raum : "",
      geloescht: 0,
      vollstaendig: false,
      fehler: [{ schluessel: "raum", grund: "Ungültige Raumkennung" }],
    };
  }
  const fehler = [];
  let geloescht = 0;

  /* Ein Schlüssel weg — oder ein Eintrag in der Fehlerliste. */
  const weg = async (key, ablage = store) => {
    try { await ablage.delete(key); geloescht++; }
    catch (e) { fehler.push({ schluessel: key, grund: grundVon(e) }); }
  };
  /* Alle Schlüssel mit Präfix weg. Ein Fehler beim Auflisten zählt als
     Fehler des Präfixes — sonst gälte ein unlesbares Verzeichnis als leer. */
  const praefixWeg = async (praefix, ablage = store) => {
    let blobs;
    try { ({ blobs } = await ablage.list({ prefix: praefix })); }
    catch (e) { fehler.push({ schluessel: praefix + "*", grund: grundVon(e) }); return []; }
    for (const b of blobs) await weg(b.key, ablage);
    return blobs;
  };

  /* 0. Die Marke der begonnenen Löschung (loeschung:<raum>) — vor allem anderen, für jeden Aufrufer (Betreiberkonsole,
        Löschlauf, Rückbau der Provisionierung). Der Löschlauf (aufraeumen.mjs) setzt sie schon selbst; dann bleibt
        seine stehen. Sie geht erst ganz am Ende, wenn nichts liegen blieb. Solange sie steht, ist der Raum für den
        Kundenraumschutz (kundenraumschutz.mjs) kein „neuer“ Raum: Ein Teilabbruch nimmt Konten, Mitgliedschaften und
        Vermerk womöglich schon mit, Kern und Personal bleiben — der Betreiber dürfte sonst für die verbliebenen
        Kundendaten neue Leitungscodes erzeugen (Review SI-P6, Befund 1). Lässt sie sich nicht setzen, wird nichts
        gelöscht: lieber gar nicht als halb und unmarkiert. */
  const marke = `loeschung:${raum}`;
  try {
    const inhalt = { begonnen: new Date().toISOString(), durch: "raumloeschung" };
    if (typeof store.setJSONWennNeu === "function") await store.setJSONWennNeu(marke, inhalt);
    else if ((await store.get(marke, { type: "json" })) == null) await store.setJSON(marke, inhalt);
  } catch (e) {
    return { raum, geloescht: 0, vollstaendig: false, fehler: [{ schluessel: marke, grund: grundVon(e) }] };
  }

  /* 1. Ein liegengebliebenes Schreibjournal zuerst (bestand.mjs). Bliebe es
        stehen, legte jeder Leser es über das, was noch da ist — und der
        Kern des gelöschten Raums erschiene wieder. Dann Scherben, Stände,
        Sicherungen. */
  try { await store.delete(journalSchluessel(raum)); }                // fehlt es, ist nichts zu tun
  catch (e) { fehler.push({ schluessel: journalSchluessel(raum), grund: grundVon(e) }); }
  for (const praefix of [`scherbe:${raum}:`, `stand:${raum}:`, `sicherung:${raum}:`,
    `journal-beiseite:${raum}:`,           // beiseitegelegte Journale (werkzeug/journal-pruefen.mjs)
    `beiseite:${raum}:`])                  // beiseitegelegte Dateien (werkzeug/ablage-pruefen.mjs)
    await praefixWeg(praefix);

  /* 2. Zugangscodes des Raums — erst der Sammelblob, dann die einzeln
        abgelegten.

        Der Sammelblob „konten" gehört allen Räumen zugleich. Lesen, Ändern
        und Zurückschreiben unter einer festen, raumübergreifenden Sperre
        (KONTEN_SPERRE): Zwei gleichzeitige Löschungen lasen sonst beide den
        alten Blob, und der zweite schrieb die Codes des ersten Raums wieder
        hinein. Reihenfolge stets Raum, dann „@konten" — nie umgekehrt,
        damit sich zwei Löschungen nicht gegenseitig festhalten.

        Erst der Sammelblob, weil die Anmeldung aus ihm Einzelkonten macht
        (kontoVereinzeln, konten.mjs — ebenfalls unter „@konten"). In der
        umgekehrten Reihenfolge konnte eine Anmeldung zwischen den beiden
        Schritten konto:X aus dem noch vollen Sammelblob neu anlegen, und der
        Code zeigte danach auf einen gelöschten Raum. So entsteht ein
        Einzelkonto nur noch vor der Bereinigung des Sammelblobs — und wird
        dann im nächsten Schritt mit gelöscht.

        Die Einzelkonten gezielt über das Präfix, nicht über alleKonten():
        Ein unlesbares Konto darf den Lauf nicht beenden, es landet als
        Fehler. */
  /* 2a. E-M6: Die Codes des Raums ERST ins Widerrufbuch (außerhalb der gesicherten Ablage), dann löschen. Sonst lebten
        sie nach dem Zurückspielen einer älteren Sicherung mit dem Raum wieder auf. Hier steht das Buch VORN, weil die
        Ablage die Codes danach nicht mehr kennt (nichts bliebe einzusammeln).
        Lässt sich das Buch nicht lesen oder schreiben, werden die Codes TROTZDEM gelöscht — eine Löschung hinterlässt
        keine Codes (loeschsperre.test.js, Fälle 9 und WP-45/2) —, vorher aber in der Ablage gesperrt (scheitert das
        Löschen danach, bleibt kein gültiger Code) und danach als NACHTRAG festgehalten (widerrufbuch.mjs,
        nachtragAufnehmen: in der Ablage und im Speicher). Der nächste Widerruf, der Serverstart und das
        Wiederherstellungswerkzeug (vor dem Tausch) tragen ihn ins Buch; bis dahin gilt ohnehin kein Code (Buch nicht
        prüfbar → Anmeldung 503), /gesund meldet „Nachtrag offen“. Fehler, `vollstaendig` falsch.
        Ein Schlüssel, den das Buch nicht eintragen kann (unbekannte Gestalt — kein Code führt zu ihm), wird nur gelöscht. */
  const W = await import("./widerrufbuch.mjs");
  const { alleKontenStreng, kontoSchreiben } = await import("./konten.mjs");
  /** @type {Set<string>} */ const imBuch = new Set();
  let buchFehler = false;
  /** @type {Array<[string, any]>} */ let eigeneKonten = [];
  try {
    eigeneKonten = Object.entries(await alleKontenStreng(store)).filter(([, k]) => k && k.bestand === raum);
    const eintragbare = eigeneKonten.map(([s]) => s).filter(W.eintragbar);
    if (eintragbare.length) for (const s of await W.widerrufen(store, eintragbare, "raum-geloescht")) imBuch.add(s);
  } catch (e) {
    buchFehler = true;
    fehler.push({ schluessel: "widerrufbuch", grund: grundVon(e) });
    try {
      for (const [s, k] of eigeneKonten) if (!k.gesperrt) await kontoSchreiben(store, s, W.gesperrtesKonto(k, "raumloeschung"));
    } catch (e2) { fehler.push({ schluessel: "konto:*", grund: grundVon(e2) }); }
  }
  /* V21/N2 (RG): Der zweite Faktor eines Code-Zugangs des Raums (zweifaktor:<Prüfsumme aus dem Code>, kein Raumbezug im
     Schlüssel) gehört zum Raum und blieb bisher liegen. Die Codes sind jetzt im Widerrufbuch; der Faktor geht über
     zweifaktorAbschalten (Nachweise mit, Ablösung ins Buch, damit eine ältere Sicherung ihn nicht zurückbringt). Je Code
     beide Arten (Betreiber- und Rollenzugang). Scheitert es, bleiben die Code-Einträge stehen: Nur über sie findet ein
     erneuter Lauf den Faktor wieder (sein Schlüssel verrät den Raum nicht). */
  /** @type {Set<string>} */ const faktorErledigt = new Set();
  let faktorFehler = false;
  const faktorenEntfernen = async (/** @type {Iterable<string>} */ codes) => {
    let ids;
    try {
      const { betreiberZweifaktorId, rollenZweifaktorId } = await import("./betreiber-zweifaktor.mjs");
      ids = (/** @type {string} */ s) => [betreiberZweifaktorId(s), rollenZweifaktorId(s)];
    } catch (e) { faktorFehler = true; fehler.push({ schluessel: "zweifaktor:*", grund: grundVon(e) }); return; }
    /* Je Code für sich: Ein Lesefehler an einem Faktor hält die übrigen nicht auf; der Fehler wird gemeldet (Review rg A2). */
    for (const s of codes) {
      if (faktorErledigt.has(s)) continue;
      try {
        const { zweifaktorAbschalten } = await import("./zweifaktor.mjs");
        for (const id of ids(s))
          if (await store.get(`zweifaktor:${id}`, { type: "json" })) { await zweifaktorAbschalten(store, id); geloescht++; }
        faktorErledigt.add(s);
      } catch (e) { faktorFehler = true; fehler.push({ schluessel: "zweifaktor:*", grund: grundVon(e) }); }
    }
  };
  await faktorenEntfernen(eigeneKonten.map(([s]) => s));
  /** @type {Set<string>} */ const codesDesRaums = new Set(eigeneKonten.map(([s]) => s));
  if (!faktorFehler) try {
    await unterRaumsperre(KONTEN_SPERRE, async () => {
      const sammel = await store.get("konten", { type: "json" });
      if (sammel && typeof sammel === "object") {
        const eigene = Object.entries(sammel).filter(([, k]) => k && k.bestand === raum).map(([s]) => s);
        if (eigene.length) {
          for (const s of eigene) { delete sammel[s]; codesDesRaums.add(s); }
          await store.setJSON("konten", sammel);
          geloescht += eigene.length;
        }
      }
    });
  } catch (e) { fehler.push({ schluessel: "konten", grund: grundVon(e) }); }
  const zuLoeschen = [];
  try {
    const { blobs } = await store.list({ prefix: "konto:" });
    for (const b of blobs) {
      let k = null;
      try { k = await store.get(b.key, { type: "json" }); }
      catch (e) { fehler.push({ schluessel: b.key, grund: grundVon(e) }); continue; }
      if (k && k.bestand === raum) zuLoeschen.push(b.key.slice("konto:".length));
    }
  } catch (e) { fehler.push({ schluessel: "konto:*", grund: grundVon(e) }); }
  if (!faktorFehler) await faktorenEntfernen([...codesDesRaums, ...zuLoeschen]);
  if (!faktorFehler) for (const schl of zuLoeschen) await weg(`konto:${schl}`);
  /* 2a'. Was nicht im Buch steht (Buch scheiterte, oder ein Code kam nach dem Lesen hinzu): jetzt eintragen, sonst als
         Nachtrag festhalten. Erst NACH dem Löschen — die Ablage ist dann schon sicher. */
  for (const s of zuLoeschen) codesDesRaums.add(s);
  const offen = [...codesDesRaums].filter((s) => W.eintragbar(s) && !imBuch.has(s));
  if (offen.length) {
    let eingetragen = false;
    if (!buchFehler) {
      try { await W.widerrufen(store, offen, "raum-geloescht"); eingetragen = true; }
      catch (e) { fehler.push({ schluessel: "widerrufbuch", grund: grundVon(e) }); }
    }
    if (!eingetragen) {
      try { await W.nachtragAufnehmen(store, offen, "raum-geloescht"); }
      catch (e) { fehler.push({ schluessel: W.NACHTRAG_SCHLUESSEL, grund: grundVon(e) }); }
    }
  }

  /* V21/N2 (RG): eine offene Datenrettungsfreigabe (datenrettung:<raum>, höchstens eine Stunde gültig) gehört zum Raum. */
  try { await store.delete(`datenrettung:${raum}`); }                // fehlt sie, ist nichts zu tun
  catch (e) { fehler.push({ schluessel: `datenrettung:${raum}`, grund: grundVon(e) }); }

  /* 2c. E-M6/PR #281: Die Marken „Erstanmeldung festgelegt“ dieses Raums (erstleitung-marke:<raum>:<mandantId>) sind
         Daten des Raums und gehen mit. Nur exakt dieser Raum (Zerlegung, nicht bloß das Präfix — „r“ trifft nie „r-x“).
         Der Abschluss im Widerrufbuch BLEIBT (das Buch wird nur fortgeschrieben, nie gekürzt): Spielt jemand eine
         ältere Sicherung mit diesem Raum zurück, zieht das Werkzeug bzw. der Serverstart die Marke aus dem Buch nach,
         und die Ersteinrichtung öffnet sich nicht wieder (em6-rollback-codes.test.js, Raumlöschung und Rücksprung). */
  try {
    const { blobs } = await store.list({ prefix: `${W.MARKE_PRAEFIX}${raum}:` });
    for (const b of blobs) {
      const z = W.markeZerlegen(b.key);
      if (z && z.raum === raum) await weg(b.key);
    }
  } catch (e) { fehler.push({ schluessel: `${W.MARKE_PRAEFIX}*`, grund: grundVon(e) }); }

  /* 2b. Persönliche Mitgliedschaften dieses Raums — und der Raumindex dazu.

        Der Account selbst bleibt stehen. Er ist globale Identität und kann in
        anderen Betrieben weiterarbeiten; account: und kontoId: werden hier
        nicht einmal aufgelistet. Was zum Raum gehört, ist die Berechtigung in
        ihm, nicht der Mensch.

        Auch eine entzogene Mitgliedschaft geht mit. Der Grabstein belegt, wer
        wann Zugang zu diesem Raum hatte — wenn der Raum rechtmäßig vollständig
        verschwindet, verschwindet auch dieser Beleg.

        Erst die Wahrheit, dann der Index: Bleibt nach mitglied: etwas liegen,
        ist die Berechtigung weg und nur ein Wegweiser zu viel da — und ein
        Wegweiser allein erzeugt keine Mitgliedschaft (accounts.mjs).
        Umgekehrt bestünde die Berechtigung weiter.

        Gesucht wird über beide Seiten, weil sie auseinanderlaufen können: Der
        Raumindex ist der schnelle Weg, aber eine verwaiste Mitgliedschaft ohne
        Index würde er nicht finden. Die Ablage kennt nur Präfixsuche, und der
        Raum steht im Mitgliedschaftsschlüssel hinten — also einmal über alle
        Mitgliedschaften und exakt auf diesen Raum filtern. Exakt heißt Zeichen
        für Zeichen: „t-Kunde" ist nicht „t-kunde", und kein anderer Raum darf
        durch eine lockere Suche mitgehen. */
  /* Vor dem Löschen ins Konto-Widerrufbuch (kontowiderrufbuch.mjs): Die Konten bestehen weiter, und eine ältere Sicherung brächte
     Raum und Mitgliedschaften sonst wirksam zurück. Ohne Vermerk wird nichts davon gelöscht — der Kern bleibt, der
     nächste Lauf holt beides nach. */
  try {
    const { blobs } = await store.list({ prefix: "mitglied:" });
    const eigene = blobs.map((b) => b.key.split(":")).filter((t) => t.length === 3 && t[2] === raum);
    if (eigene.length) {
      const { raumMitgliedschaftenVermerken } = await import("./kontowiderrufbuch.mjs");
      const vermerk = await raumMitgliedschaftenVermerken(store, raum, eigene.map((t) => t[1]));
      if (!vermerk.geschrieben) throw new Error("Konto-Widerrufbuch nicht beschrieben — Mitgliedschaften nicht gelöscht");
      for (const t of eigene) await weg(t.join(":"));
    }
    await praefixWeg(`raummitglied:${raum}:`);
  } catch (e) { fehler.push({ schluessel: `mitglied:*:${raum}`, grund: grundVon(e) }); }

  /* 2c. Die Push-Anmeldungen des Raums. Sie hängen heute an Raum und Person
        (push:<raum>:<personId>, zustellung.mjs) und blieben bisher liegen: Ein
        gelöschter Raum hinterließ Endgeräte-Schlüssel, die niemand mehr
        zuordnen konnte. Das Präfix endet auf einem Doppelpunkt, damit ein Raum
        „t-ab" nicht die Anmeldungen von „t-a" mitnimmt. */
  await praefixWeg(`push:${raum}:`);
  /* Seit Commit 4 auch push:<raum>:<mandantId>:<personId> (dasselbe Präfix)
     und der Zustellstatus samt Versand-Claims je Mitteilung (versand.mjs). */
  await praefixWeg(`zustellung:${raum}:`);
  await praefixWeg(`zustellclaim:${raum}:`);
  /* WP-30: Warteschlange, Adresssperren und Tageskontingente je Raum. */
  await praefixWeg(`zustellwarte:${raum}:`);
  await praefixWeg(`unzustellbar:${raum}:`);
  await praefixWeg(`zustellquote:${raum}:`);
  await praefixWeg(`mailbest:${raum}:`);         // E-9: Bestätigungen der Personenadressen (lib/mailbestaetigung.mjs)
  await praefixWeg(`mailbestcode:${raum}:`);     // E-9: offene Bestätigungscodes (nur Hash)
  await praefixWeg(`importerledigt:${raum}:`);   // IMP-3: Wiederholschutz-Vermerke des Imports (lib/import/uebernahme.mjs)
  await praefixWeg(`planhistorie:${raum}:`);    // 1B: historische Dienstpläne (lib/planhistorie.mjs)
  await praefixWeg(`rueckmeldung:${raum}:`);    // Pilot-Rückmeldungen und Supportanfragen (lib/rueckmeldung.mjs)
  await praefixWeg(`einsatznachweis:${raum}:`); // N08C: Nachweise verlängerter Einsätze (lib/einsatz-nachweis.mjs)
  await praefixWeg(`mitbestimmung:${raum}:`);   // PB-29: Vorgänge des Mitbestimmungs-Workflows (lib/mitbestimmung-weg.mjs)
  await praefixWeg(`teilanfrage:${raum}:`);      // WP-48.3: Wiederholschutz der Teilspeicherung (lib/teilweg.mjs)
  await praefixWeg(`veroeffentlicht:${raum}:`);  // P18-4: Abbilder veröffentlichter Planversionen (lib/plan-veroeffentlichen.mjs)
  await praefixWeg(`branchenregelwerke:${raum}:`); // PB-35: Branchenregelwerke je Betrieb (lib/branchenregelwerke.mjs)

  /* 3. Sitzungen des Raums — die gewöhnlichen (t:) und die
        Sicherungsschlüssel (sk:). Letztere fehlten bisher: Ein
        Sicherungsschlüssel eines gelöschten Raums las danach ins Leere,
        aber er existierte noch. Ebenso die Widerrufsvermerke (skw:, SI-P1): Sie tragen Raum und Namen des Erstellers. */
  for (const praefix of ["t:", "sk:", "skw:", "skraum:"]) {
    let blobs;
    try { ({ blobs } = await sitzungen.list({ prefix: praefix })); }
    catch (e) { fehler.push({ schluessel: `sitzungen ${praefix}*`, grund: grundVon(e) }); continue; }
    for (const b of blobs) {
      let sx = null;
      try { sx = await sitzungen.get(b.key, { type: "json" }); }
      catch (e) { fehler.push({ schluessel: b.key, grund: grundVon(e) }); continue; }
      if (sx && sx.bestand === raum) {
        await weg(b.key, sitzungen);
        /* Zu einer Sitzung aus einem Zugangscode gehört ihre Aktivität (ta:).
           Sie erlaubt nichts und bleibt als Waise harmlos; hier wird sie
           mitgenommen, ohne die Löschung davon abhängig zu machen. */
        if (praefix === "t:") await sitzungen.delete(`ta:${b.key.slice(2)}`).catch(() => {});
      }
    }
  }

  /* 4. Kalender-Feeds und ihre Daten */
  try {
    const { blobs } = await store.list({ prefix: "feed:" });
    for (const b of blobs) {
      let f = null;
      try { f = await store.get(b.key, { type: "json" }); }
      catch (e) { fehler.push({ schluessel: b.key, grund: grundVon(e) }); continue; }
      if (f && f.bestand === raum) {
        await weg(b.key);
        await weg(`feeddaten:${b.key.slice("feed:".length)}`);
      }
    }
  } catch (e) { fehler.push({ schluessel: "feed:*", grund: grundVon(e) }); }
  /* WP-24: Die Indizes feedperson:<raum>:<mandantId>:<personId> (je Person der Hash ihres aktiven Feeds)
     gehören zum Raum und blieben bisher liegen — auch wenn der Feed selbst schon weg war. */
  await praefixWeg(`feedperson:${raum}:`);

  /* WP-27: Das eingefrorene Ist der Betriebsrat-Auswertung (brist:<raum>:…) und die erweiterten Aggregate (bragg:<raum>:…) gehören zum Raum. */
  await praefixWeg(`brist:${encodeURIComponent(raum)}:`);
  await praefixWeg(`bragg:${encodeURIComponent(raum)}:`);

  /* WP-I24: Der „Seit-letztem-Besuch“-Stand der Änderungsübersicht (aenderungsstand:<raum>:<person>, server/lib/aenderungsstand.mjs)
     gehört zum Raum. */
  await praefixWeg(`aenderungsstand:${encodeURIComponent(raum)}:`);

  /* S1 (fruehere-kennungen.mjs): früher vergebene Personenkennungen gehören zum Raum. */
  await praefixWeg(`fruehere-kennungen:${encodeURIComponent(raum)}:`);

  /* Stapeleinladung (einladung-stapel.mjs): Zustand der Warteschlange der Leitung gehört zum Raum. */
  await praefixWeg(`einladungsstapel:${encodeURIComponent(raum)}:`);

  /* W20 (Art. 17): Ausfallkette, Warteschlange, Claims und Rotations-Metadaten des Raums. */
  await praefixWeg(`ausfallkette:${raum}:`);
  await praefixWeg(`ausfallwarte:${raum}:`);
  await praefixWeg(`ausfallclaim:${raum}:`);
  await praefixWeg(`ausfallmeta:${raum}:`);

  /* W20 (Art. 17): Einrichtungsvorgänge samt Audit und Indexeintrag des Raums. */
  try {
    const ezIndexKey = "einrichtungszugriff:index";
    const ezAuditPraefix = "einrichtungszugriff:audit:";
    const ezIds = new Set();
    const { blobs } = await store.list({ prefix: "einrichtungszugriff:" });
    for (const b of blobs) {
      if (b.key === ezIndexKey || b.key.startsWith(ezAuditPraefix)) continue;
      let v = null;
      try { v = await store.get(b.key, { type: "json" }); }
      catch (e) { fehler.push({ schluessel: b.key, grund: grundVon(e) }); continue; }
      if (v && v.raum === raum) {
        const keyId = b.key.slice("einrichtungszugriff:".length);
        if (v.id === keyId) ezIds.add(keyId);
        else fehler.push({ schluessel: b.key, grund: "Vorgangskennung weicht vom Schlüssel ab" });
      }
    }
    if (ezIds.size) {
      for (const id of ezIds) {
        await weg(`${ezAuditPraefix}${id}`);
        await weg(`einrichtungszugriff:${id}`);
      }
      await unterRaumsperre(ezIndexKey, async () => {
        const idx = await store.get(ezIndexKey, { type: "json" });
        if (Array.isArray(idx) && idx.some((id) => ezIds.has(id))) {
          await store.setJSON(ezIndexKey, idx.filter((id) => !ezIds.has(id)));
          geloescht++;
        }
      });
    }
  } catch (e) { fehler.push({ schluessel: "einrichtungszugriff:*", grund: grundVon(e) }); }

  /* § 19: Zeitbegrenzte Support-Lesezugriffe des gelöschten Raums entziehen und entfernen. */
  try {
    const { supportGrantsRaumEntziehen } = await import("./supportzugriff.mjs");
    const erg = await supportGrantsRaumEntziehen(store, raum);
    geloescht += erg.entfernt;
  } catch (e) { fehler.push({ schluessel: "supportzugriff:*", grund: grundVon(e) }); }

  /* 4b. V21: Einladungen des Raums. Ein offenes Token ist ein Zugang in Wartestellung: Blieb es liegen, ließ es sich nach
     einer Neuanlage unter demselben Namen (gleiche Betriebs- und Personenkennung, Frist sieben Tage) noch einlösen.
     Zuerst die Token (am Inhalt erkannt, auch ohne Listeneintrag), dann je Eintrag Vermerke und Laufnummer, der Eintrag
     zuletzt — er ist der Wegweiser für einen zweiten Versuch. Schlüsselform wie in einladungen.mjs. Ein dauerhaft
     unlesbarer Eintrag (womöglich eines fremden Raums, ohnehin nicht einlösbar) hält die Löschung nicht auf. */
  const vorEinladungen = fehler.length;
  const { dauerhaftUnlesbar } = await import("./konten.mjs");
  try {
    const { blobs } = await store.list({ prefix: "token:" });
    for (const b of blobs) {
      let t = null;
      try { t = await store.get(b.key, { type: "json" }); }
      catch (e) { if (!dauerhaftUnlesbar(e)) fehler.push({ schluessel: b.key, grund: grundVon(e) }); continue; }
      if (t && t.zweck === "einladung" && t.bestand === raum) await weg(b.key);
    }
  } catch (e) { fehler.push({ schluessel: "token:*", grund: grundVon(e) }); }
  /* Blieb womöglich ein Token liegen, bleiben Vermerke und Laufnummer: Sie halten ältere Einladungen gesperrt. */
  if (fehler.length === vorEinladungen) try {
    const { einladungsSchluessel } = await import("./einladungen.mjs");
    const { blobs } = await store.list({ prefix: "einladung:" });
    for (const b of blobs) {
      let v = null;
      try { v = await store.get(b.key, { type: "json" }); }
      catch (e) { if (!dauerhaftUnlesbar(e)) fehler.push({ schluessel: b.key, grund: grundVon(e) }); continue; }
      if (!v || v.raum !== raum) continue;
      for (const k of einladungsSchluessel(v)) if (await store.get(k, { type: "json" })) await weg(k);
      await weg(b.key);
    }
  } catch (e) { fehler.push({ schluessel: "einladung:*", grund: grundVon(e) }); }

  /* Variante A (Entscheidung 12.12.2026 19:00 Nr. 6): Identitätsklärungen, festgehaltene Personenverknüpfungen und Trennungen
     gehören zum Raum. Ihr Schlüssel ist ein Hash (Raum nicht im Präfix) — daher je Eintrag am Feld `raum` erkannt.
     V21: ebenso Rückrufwege und Vertretungsbenennungen (kontowiederherstellung-vertretung.mjs). */
  for (const praefix of ["identitaetsklaerung:", "personenverknuepfung:", "personentrennung:", "rueckrufweg:", "vertretung:"]) {
    try {
      const { blobs } = await store.list({ prefix: praefix });
      for (const b of blobs) {
        let v = null;
        try { v = await store.get(b.key, { type: "json" }); }
        catch (e) { fehler.push({ schluessel: b.key, grund: grundVon(e) }); continue; }
        if (v && v.raum === raum) await weg(b.key);
      }
    } catch (e) { fehler.push({ schluessel: praefix + "*", grund: grundVon(e) }); }
  }

  /* W20 (Art. 17): Kontowiederherstellungs-Verlustfälle und Träger-Verweise des Raums.
     Zuerst die Verweise löschen, solange die Verlustfälle den Raumbezug noch tragen (sicher bei Wiederholung). */
  try {
    const fallKeys = [];
    const fallIds = new Set();
    const traegerIds = new Set();
    const { blobs } = await store.list({ prefix: "verlustfall:" });
    for (const b of blobs) {
      let f = null;
      try { f = await store.get(b.key, { type: "json" }); }
      catch (e) { fehler.push({ schluessel: b.key, grund: grundVon(e) }); continue; }
      if (f && f.traeger && f.traeger.raum === raum) {
        fallKeys.push(b.key);
        if (typeof f.fall === "string" && f.fall) fallIds.add(f.fall);
        if (typeof f.traeger.id === "string" && f.traeger.id) traegerIds.add(f.traeger.id);
      }
    }
    for (const tid of traegerIds) {
      const tk = `verlustfall-traeger:${tid}`;
      let z = null;
      try { z = await store.get(tk, { type: "json" }); }
      catch (e) { fehler.push({ schluessel: tk, grund: grundVon(e) }); continue; }
      if (z && typeof z.fall === "string" && fallIds.has(z.fall)) await weg(tk);
    }
    for (const fk of fallKeys) await weg(fk);
  } catch (e) { fehler.push({ schluessel: "verlustfall:*", grund: grundVon(e) }); }

  /* 5. Der Vermerk in der Nachfassliste */
  try {
    await unterRaumsperre(SELBSTSTARTS_SPERRE, async () => {
      const liste = await store.get("selbststarts", { type: "json" });
      if (Array.isArray(liste) && liste.some((x) => x && x.raum === raum)) {
        await store.setJSON("selbststarts", liste.filter((x) => !x || x.raum !== raum));
        geloescht++;
      }
    });
  } catch (e) { fehler.push({ schluessel: "selbststarts", grund: grundVon(e) }); }

  /* 5b. WP-I14: Ergebnisse und Decision Contexts der Intelligence (ki:erg:/ki:ktx: im Store centric-ki-lauf). Der Kern
        importiert nie aus dem Intelligence-Baum (Architekturtest): der Aufrufer übergibt einen Haken `kiBereinigen(raum)`
        (`kiRaumBereinigen` aus gateway/loeschlauf.mjs). Fehler machen die Löschung unvollständig (Kern bleibt als Marker). */
  if (opt && typeof opt.kiBereinigen === "function") {
    try {
      const k = await opt.kiBereinigen(raum);
      geloescht += Number(k && k.geloescht) || 0;
      for (const f of (k && k.fehler) || []) fehler.push(f);
      if (!k || k.vollstaendig !== true) { if (!((k && k.fehler) || []).length) fehler.push({ schluessel: "ki:*", grund: "unvollständig" }); }
    } catch (e) { fehler.push({ schluessel: "ki:*", grund: grundVon(e) }); }
  }

  /* 5c. DSGVO Art. 17: Vor dem Löschen von bestand:<raum> und kern:<raum> alle mandant.id sammeln und die
         mandantengebundenen operativen Schlüssel (Quarantäne, Altplan-Zuordnungen, Preisverträge, Wachstumsschutz)
         bereinigen. GoBD-Rechnungen in abrechnung:buchhaltung:zustand und globale preisverwaltung:*-Schlüssel bleiben
         ausdrücklich unangetastet. */
  const mandantIds = new Set();
  for (const quellKey of [`bestand:${raum}`, `kern:${raum}`]) {
    let dok = null;
    try { dok = await store.get(quellKey, { type: "json" }); }
    catch (e) {
      const msg = e && typeof e.message === "string" ? e.message : "";
      if (e instanceof SyntaxError || /^Ablage: .*(?:kein gültiger Umschlag|unbekannte Fassung)/.test(msg)) continue;
      fehler.push({ schluessel: quellKey, grund: grundVon(e) });
      continue;
    }
    for (const m of (dok && Array.isArray(dok.mandanten) ? dok.mandanten : [])) {
      if (!m || typeof m !== "object") continue;
      const mid = typeof m.id === "string" ? m.id : (typeof m.id === "number" && Number.isFinite(m.id) ? String(m.id) : "");
      if (mid) mandantIds.add(mid);
    }
  }
  if (mandantIds.size) {
    const einzelSchluesselWeg = async (key) => {
      let blobs;
      try { ({ blobs } = await store.list({ prefix: key })); }
      catch (e) { fehler.push({ schluessel: key, grund: grundVon(e) }); return; }
      for (const b of blobs) if (b && b.key === key) await weg(key);
    };
    const gueltig64 = (v) => /^[A-Za-z0-9._-]{1,64}$/.test(v) && !v.includes("..");
    const gueltig120 = (v) => /^[A-Za-z0-9_.-]{1,120}$/.test(v) && !v.includes("..");
    try {
      const { f7bQuarantaenePraefix, altplanMappingsSchluesselRein } = await import("./mandant-schluessel.mjs");
      const { preisverwaltungVertragKey } = await import("./preisverwaltung.mjs");
      const { wachstumsschutzSchluessel } = await import("./wachstumsschutz.mjs");
      for (const mandantId of mandantIds) {
        const mandantHash = createHash("sha256")
          .update(JSON.stringify([raum, mandantId]))
          .digest("hex")
          .slice(0, 24);
        await praefixWeg(f7bQuarantaenePraefix(mandantHash));
        if (gueltig64(raum) && gueltig64(mandantId) && raum.length + mandantId.length + 18 <= 160) {
          await einzelSchluesselWeg(altplanMappingsSchluesselRein(raum, mandantId));
        }
        if (gueltig120(raum) && raum !== "." && gueltig120(mandantId)) {
          if (mandantId !== ".") await einzelSchluesselWeg(preisverwaltungVertragKey(raum, mandantId));
          await einzelSchluesselWeg(wachstumsschutzSchluessel(raum, mandantId));
        }
      }
    } catch (e) { fehler.push({ schluessel: "mandant-operativ:*", grund: grundVon(e) }); }
  }

  /* 5d. DSGVO Art. 17 (S2-24): Raum-/Mandanteneinträge aus den 4 nicht GoBD-aufbewahrungspflichtigen
         operativen Depots fail-closed bereinigen (`tarifwechsel:zustand`, `rabatte:zustand`, `grosskunden:angebote`,
         `grosskunden:wiedervorlagen`). Fehlendes Raumfeld löscht nur bei eindeutiger Einzelraum-Zuordnung
         (`raeumeMitMandant` + `istEinzelRaum` + `eintragPasstZuRaum`); explizite fremde oder mehrdeutige Einträge
         sind auch vor Kaskadenlöschung geschützt. GoBD-Rechnungen in `abrechnung:buchhaltung:zustand` bleiben unberührt. */
  {
    const einzelRaumCache = new Map();
    const istEindeutigerRaum = async (mid) => {
      if (!einzelRaumCache.has(mid)) {
        const raeume = await raeumeMitMandant(store, mid);
        einzelRaumCache.set(mid, istEinzelRaum(store, raeume, raum));
      }
      return einzelRaumCache.get(mid) === true;
    };
    const trifftDepot = async (e, raumFeld) => {
      if (!e || typeof e !== "object") return false;
      const rWert = typeof e[raumFeld] === "string" && e[raumFeld].trim() ? e[raumFeld].trim() : null;
      if (rWert) return rWert === raum;
      if (e.mandantId === null || e.mandantId === undefined) return false;
      const mid = String(e.mandantId);
      if (!mid || !mandantIds.has(mid)) return false;
      const norm = raumFeld === "raum" ? e : { ...e, raum: null };
      return eintragPasstZuRaum(norm, raum, mid, await istEindeutigerRaum(mid));
    };
    const trifftKaskade = async (e, raumFeld, idFeld, entfernteIds) => {
      if (!e || typeof e !== "object") return false;
      const rWert = typeof e[raumFeld] === "string" && e[raumFeld].trim() ? e[raumFeld].trim() : null;
      if (rWert) return rWert === raum;
      if (e.mandantId !== null && e.mandantId !== undefined && String(e.mandantId) !== "") {
        const mid = String(e.mandantId);
        if (!mandantIds.has(mid)) return false;
        const norm = raumFeld === "raum" ? e : { ...e, raum: null };
        return eintragPasstZuRaum(norm, raum, mid, await istEindeutigerRaum(mid));
      }
      return Boolean(e[idFeld] && entfernteIds.has(e[idFeld]));
    };
    const entfernteAngebote = new Set();
    try {
      const tw = await store.get("tarifwechsel:zustand", { type: "json" });
      if (tw && typeof tw === "object" && !Array.isArray(tw)) {
        let entf = 0;
        const neuMandanten = {};
        if (tw.mandanten && typeof tw.mandanten === "object" && !Array.isArray(tw.mandanten)) {
          for (const [k, v] of Object.entries(tw.mandanten)) {
            const trifft = k.startsWith(`${raum}::`) || (v && typeof v === "object" && v.bestand === raum);
            if (trifft) entf++;
            else neuMandanten[k] = v;
          }
        }
        const altAudit = Array.isArray(tw.audit) ? tw.audit : [];
        const neuAudit = altAudit.filter((e) => {
          const trifft = e && typeof e === "object" && e.bestand === raum;
          if (trifft) entf++;
          return !trifft;
        });
        if (entf > 0) {
          await store.setJSON("tarifwechsel:zustand", { ...tw, mandanten: neuMandanten, audit: neuAudit });
          geloescht += entf;
        }
      }
    } catch (e) { fehler.push({ schluessel: "tarifwechsel:zustand", grund: grundVon(e) }); }
    try {
      const rab = await store.get("rabatte:zustand", { type: "json" });
      if (rab && typeof rab === "object" && !Array.isArray(rab)) {
        let entf = 0;
        const entfernteKonditionen = new Set();
        const neuKonditionen = [];
        for (const k of (Array.isArray(rab.konditionen) ? rab.konditionen : [])) {
          if (await trifftDepot(k, "raum")) {
            if (k && typeof k.id === "string" && k.id) entfernteKonditionen.add(k.id);
            entf++;
          } else {
            neuKonditionen.push(k);
          }
        }
        const neuBenachr = [];
        for (const b of (Array.isArray(rab.benachrichtigungen) ? rab.benachrichtigungen : [])) {
          if (await trifftKaskade(b, "raum", "konditionId", entfernteKonditionen)) entf++;
          else neuBenachr.push(b);
        }
        const neuAudit = [];
        for (const a of (Array.isArray(rab.audit) ? rab.audit : [])) {
          if (await trifftKaskade(a, "raum", "konditionId", entfernteKonditionen)) entf++;
          else neuAudit.push(a);
        }
        if (entf > 0) {
          await store.setJSON("rabatte:zustand", {
            ...rab,
            konditionen: neuKonditionen,
            benachrichtigungen: neuBenachr,
            audit: neuAudit,
          });
          geloescht += entf;
        }
      }
    } catch (e) { fehler.push({ schluessel: "rabatte:zustand", grund: grundVon(e) }); }
    try {
      const ang = await store.get("grosskunden:angebote", { type: "json" });
      if (ang && typeof ang === "object" && !Array.isArray(ang) && Array.isArray(ang.items)) {
        let entf = 0;
        const neuItems = [];
        for (const a of ang.items) {
          if (await trifftDepot(a, "mandantRaum")) {
            if (a && typeof a.id === "string" && a.id) entfernteAngebote.add(a.id);
            entf++;
          } else {
            neuItems.push(a);
          }
        }
        if (entf > 0) {
          await store.setJSON("grosskunden:angebote", { ...ang, items: neuItems });
          geloescht += entf;
        }
      }
    } catch (e) { fehler.push({ schluessel: "grosskunden:angebote", grund: grundVon(e) }); }
    try {
      const wv = await store.get("grosskunden:wiedervorlagen", { type: "json" });
      if (wv && typeof wv === "object" && !Array.isArray(wv) && Array.isArray(wv.items)) {
        let entf = 0;
        const neuItems = [];
        for (const w of wv.items) {
          if (await trifftKaskade(w, "raum", "angebotId", entfernteAngebote)) entf++;
          else neuItems.push(w);
        }
        if (entf > 0) {
          await store.setJSON("grosskunden:wiedervorlagen", { ...wv, items: neuItems });
          geloescht += entf;
        }
      }
    } catch (e) { fehler.push({ schluessel: "grosskunden:wiedervorlagen", grund: grundVon(e) }); }
  }

  /* 5e. BE-24 (BUG-11): Pilotbudget-Datensätze des gelöschten Raums anonymisieren und schließen,
         wobei verbrauchtMikroEuro/reserviertMikroEuro und Abrechnungszähler für die 400-€-Gesamtgrenze
         erhalten bleiben (keine Import-Kopplung an den Intelligence-Baum). */
  {
    const geloeschtAm = new Date().toISOString();
    try {
      const pilotListe = await store.list({ prefix: `ki:pilot:betrieb:${raum}:` });
      for (const b of (pilotListe && Array.isArray(pilotListe.blobs) ? pilotListe.blobs : [])) {
        if (!b || typeof b.key !== "string" || !b.key.startsWith(`ki:pilot:betrieb:${raum}:`)) continue;
        const rest = b.key.slice(`ki:pilot:betrieb:${raum}:`.length);
        if (!rest || rest.includes(":")) continue;
        await unterRaumsperre(`@ki-pilot-budget:${raum}:${rest}`, async () => {
          const rec = await store.get(b.key, { type: "json" });
          if (!rec || typeof rec !== "object" || Array.isArray(rec)) return;
          if (rec.anonymisiert === true && rec.pausiert === true && rec.sperrgrund === "raum_geloescht") return;
          const hist = Array.isArray(rec.aenderungsHistorie)
            ? rec.aenderungsHistorie.map((h) => (h && typeof h === "object" && !Array.isArray(h)
              ? { ...h, von: "geloescht", begruendung: "[gelöscht]" }
              : h))
            : [];
          const nachb = Array.isArray(rec.nachbewilligungen)
            ? rec.nachbewilligungen.map((a) => (a && typeof a === "object" && !Array.isArray(a)
              ? {
                ...a,
                von: "geloescht",
                begruendung: "[gelöscht]",
                entschiedenVon: a.entschiedenVon ? "geloescht" : null,
                kommentarKunde: null,
                internVermerk: null,
              }
              : a))
            : [];
          await store.setJSON(b.key, {
            ...rec,
            unternehmensName: "[gelöscht]",
            pausiert: true,
            sperrgrund: "raum_geloescht",
            anonymisiert: true,
            geloeschtAm,
            aenderungsHistorie: hist,
            nachbewilligungen: nachb,
          });
          geloescht++;
        });
      }
    } catch (e) { fehler.push({ schluessel: `ki:pilot:betrieb:${raum}:*`, grund: grundVon(e) }); }
    try {
      await unterRaumsperre("@ki-pilot-budget:anfragen", async () => {
        const anfragen = await store.get("ki:pilot:anfragen", { type: "json" });
        if (!Array.isArray(anfragen)) return;
        let geaendert = false;
        const neu = anfragen.map((a) => {
          if (!a || typeof a !== "object" || Array.isArray(a) || a.raum !== raum) return a;
          if (a.anonymisiert === true) return a;
          geaendert = true;
          return {
            ...a,
            von: "geloescht",
            begruendung: "[gelöscht]",
            entschiedenVon: a.entschiedenVon ? "geloescht" : null,
            kommentarKunde: null,
            internVermerk: null,
            anonymisiert: true,
            geloeschtAm,
          };
        });
        if (geaendert) {
          await store.setJSON("ki:pilot:anfragen", neu);
          geloescht++;
        }
      });
    } catch (e) { fehler.push({ schluessel: "ki:pilot:anfragen", grund: grundVon(e) }); }
  }

  /* 6. Zuletzt der alte Ganzbestand, dann der Kern — jeder Schritt nur,
        wenn bis dahin nichts liegen geblieben ist. Der Kern ist der Marker:
        Solange er steht, findet der nächste Lauf den Raum und räumt nach. */
  if (fehler.length === 0) await weg(`bestand:${raum}`);
  /* SI-P6: Der Vermerk der Ersteinrichtung (kundenraumschutz.mjs) gehört zum Raum. Bliebe er liegen, wäre ein später
     unter demselben Namen neu angelegter Betrieb dauerhaft als „Fenster abgelaufen“ gesperrt. Er geht erst, wenn alles
     andere weg ist, aber VOR dem Kern: Scheitert er, steht der Kern noch, und der nächste Lauf (Löschlauf über kern:t-*,
     Konsole) findet den Raum wieder. Gesperrt bleibt der Raum bis dahin ohnehin durch die Marke (Schritt 0). Nach dem
     Kern bleibt nur noch die Marke — scheitert allein sie, räumt ein erneuter Aufruf (Konsole, /api/raum-loeschen,
     auch ohne Kern) sie ab. */
  /* E-D2 (lib/erstleitung.mjs): die Marken der Erstanmeldung gehören zum Raum — wie der Vermerk oben. Ein später
     unter demselben Namen neu angelegter Betrieb ist ein neuer Betrieb. */
  if (fehler.length === 0) await praefixWeg(`erstleitung-marke:${raum}:`);
  if (fehler.length === 0) await weg(`ersteinrichtung:${raum}`);
  if (fehler.length === 0) await weg(`kern:${raum}`);
  /* Regime-Marken (lib/erstleitung.mjs, Delta-Review e8b9b93d): erst nach dem Kern — bis dahin bleibt ein nur halb
     gelöschter Raum streng. Ein später unter demselben Namen angelegter Betrieb bekommt beim Anlegen eine neue. */
  if (fehler.length === 0) await praefixWeg(`erstleitung-regime:${raum}:`);
  /* 7. Die Marke der begonnenen Löschung (Schritt 0, aufraeumen.mjs) — erst, wenn der Kern weg ist; bis dahin sagt
        sie dem nächsten Lauf, dass hier eine begonnene Löschung zu Ende zu bringen ist, und dem Kundenraumschutz,
        dass der Raum nicht neu ist. */
  if (fehler.length === 0) await weg(marke);

  /* W203 (A-8, Art. 17): die vollständige Löschung ins Löschbuch (nur HMAC-Kennung des Raums, außerhalb der Ablage) —
     sonst brächte ein zurückgespieltes Bild den Raum zurück. Ein Fehler beim Vermerken hält loeschungenVermerken selbst
     als Nachtrag fest (Lage „nachtrag“); die Löschung bleibt gültig. */
  if (fehler.length === 0) {
    try {
      const { erfassungAn, loeschungenVermerken } = await import("./loeschbuch.mjs");
      if (erfassungAn()) await loeschungenVermerken(store, [{ art: "raum", raum }]);
    } catch { /* loeschungenVermerken wirft nicht; Import-Fehler: Lage bleibt sichtbar über /gesund */ }
  }

  return { raum, geloescht, vollstaendig: fehler.length === 0, fehler };
}
