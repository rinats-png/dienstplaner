/* ==========================================================================
   Ruhezeit beim geteilten Dienst: reine WARNUNG nach dem Einteilen (12.12.2026, § 5 Abs. 1 ArbZG).

   Seit der Betreiberentscheidung 12.12.2026 (Abschnitt 3) rechnet auch die Einteilungsprüfung (server/lib/fachpruefung.mjs
   einteilungsBefunde) ab dem letzten Abschnitt und meldet die Unterschreitung im Warndialog (ruhezeitGeteilt, ohne Sperre).
   Diese Liste bleibt die Anzeige NACH der Aktion — für Wege ohne Warndialog (Mehrfachplanung, Tausch, Löschen); was der
   Dialog schon gemeldet hat, wiederholt sie nicht. Gerechnet wird mit derselben Funktion (ruhezeitStunden); nichts wird
   gesperrt, abgelehnt oder gefiltert.
   ========================================================================== */
import { addDays, arbeitsEnde, fenster, ruhezeitStunden, ruhezeitAusgenommen } from "../regelwerk.js";
import { ruhezeitStufe } from "../warnstufen.js";
import { planDienst } from "../../server/lib/fachpruefung.mjs";
import { personTag, abwesenheitAm } from "./fachlogik.js";
import { fKurz } from "./datum.js";
import { n1 } from "./format.js";

const zelle = (pid, d) => `${pid}|${d}`;
const zweiter = (d, da) => arbeitsEnde(d, da) !== fenster(d, da)[1];

/**
 * Warnungen zu den gerade eingeteilten Zellen.
 * @param {any} m Betrieb VOR der Aktion @param {{pid: string, d: string, wert: string}[]} zellen
 * @param {any} [best] was Warndialog bzw. mitWarnung mitgeben: dort schon gemeldete Ruhezeiten werden nicht wiederholt
 * @returns {{ schluessel: string, zellen: string[], text: string }[]}
 */
export function ruheWarnungen(m, zellen, best) {
  /* Ohne Dienstart mit zweitem Abschnitt kann keine Warnung entstehen (arbeitsEnde ist dann das Fensterende). */
  if (!m || !zellen.length || !(m.dienstarten || []).some((da) => da.zweiterAbschnitt)) return [];
  const aufheben = !!(best && best.abwesenheitAufheben);
  const neu = { ...m, abweichungen: { ...(m.abweichungen || {}), ...Object.fromEntries(zellen.map((z) => [zelle(z.pid, z.d), z.wert])) },
    abwesenheiten: (m.abwesenheiten || []).filter((a) => !(aufheben && zellen.some((z) => a.personId === z.pid && a.von <= z.d && a.bis >= z.d))) };
  const schonGemeldet = (pid, d, stufe) => ((best && best.eintraege) || []).some((e) => e && e.personId === pid && e.datum === d
    && (e.befunde || []).some((b) => b.art === "ruhezeit" && b.stufe === stufe));
  /* Je Person und Tag einmal: „Mehrfach ändern“ fragt dieselben Nachbartage für jede Zelle erneut. */
  const gemerkt = new Map();
  const dienst = (p, d) => {
    const k = zelle(p.id, d);
    if (!gemerkt.has(k)) gemerkt.set(k, dienstRechnen(p, d));
    return gemerkt.get(k);
  };
  const dienstRechnen = (p, d) => {
    if (abwesenheitAm(neu, p.id, d)) return null;
    const id = personTag(neu, p, d).dienstId;
    const da = id && neu.dienstarten.find((x) => x.id === id);
    return da && da.start && da.ende && !ruhezeitAusgenommen(da) ? da : null;
  };
  const aus = new Map();
  for (const z of zellen) {
    const p = neu.personen.find((x) => x.id === z.pid);
    const da = p && z.wert !== "-" ? dienst(p, z.d) : null;
    if (!da || da.id !== z.wert) continue;
    for (const off of [-2, -1, 1, 2]) {
      const dd = addDays(z.d, off);
      const other = dienst(p, dd);
      if (!other) continue;
      const [d1, a, d2, b] = off > 0 ? [z.d, da, dd, other] : [dd, other, z.d, da];
      if (!zweiter(d1, a)) continue;                       // ohne zweiten Abschnitt meldet die Einteilungsprüfung dasselbe
      const ruhe = ruhezeitStunden(d1, a, b, Math.abs(off));
      const stufe = ruhezeitStufe(ruhe, (neu.einstellungen || {}).ruhezeit, p, d1);
      if (!stufe || schonGemeldet(z.pid, z.d, stufe)) continue;
      const schluessel = `${z.pid}|${d1}|${d2}`;
      aus.set(schluessel, { schluessel, zellen: [zelle(z.pid, d1), zelle(z.pid, d2)],
        text: `${p.vorname} ${p.nachname}: nur ${n1(Math.max(0, ruhe))} h Ruhezeit zwischen dem geteilten Dienst am ${fKurz(d1)} `
          + `(Ende des zweiten Abschnitts) und dem Dienst am ${fKurz(d2)}.` });
    }
  }
  return [...aus.values()];
}

/* Je Einteilungsaktion: welche Zellen sie setzt (Betrieb vor der Aktion, Argumente der Aktion) und was schon gezeigt ist. */
const tausch = (m, a, partner) => {
  const von = m.personen.find((x) => x.id === a.personId), mit = m.personen.find((x) => x.id === partner);
  return von && mit ? [{ pid: von.id, d: a.von, wert: personTag(m, mit, a.von).dienstId || "-" },
    { pid: mit.id, d: a.von, wert: personTag(m, von, a.von).dienstId || "-" }] : [];
};
const anfrage = (m, id) => (m.anfragen || []).find((x) => x.id === id);
const AKTIONEN = {
  setzeAbweichung: (m, [pid, d, wert, best]) => ({ zellen: [{ pid, d, wert }], best }),
  loescheAbweichung: (m, [pid, d]) => {
    const p = m.personen.find((x) => x.id === pid);
    return { zellen: p ? [{ pid, d, wert: planDienst(m, p, d) || "-" }] : [] };
  },
  /* 5. Angabe: Die Schnellbesetzung hat die Folgen samt Ruhezeit eben gezeigt (planhilfen folgenPruefen). */
  setzeEinsprung: (m, [pid, d, wert, best, gezeigt]) => ({ zellen: [{ pid, d, wert }], best, gezeigt }),
  vergibSchicht: (m, [asId, pid, best]) => {
    const a = (m.ausschreibungen || []).find((x) => x.id === asId);
    return { zellen: a ? [{ pid, d: a.datum, wert: a.dienstId }] : [], best };
  },
  mehrfachDienst: (m, [ids, von, bis, wert]) => ({ zellen: ids.flatMap((pid) => {
    const z = [];
    for (let d = von; d <= bis; d = addDays(d, 1)) z.push({ pid, d, wert });
    return z;
  }) }),
  tauschZuteilen: (m, [id, partner, best]) => {
    const a = anfrage(m, id);
    return { zellen: a ? tausch(m, a, partner) : [], best };
  },
  entscheideAntrag: (m, [id, ja]) => {
    const a = anfrage(m, id);
    return { zellen: ja && a && a.status === "offen" && a.typ === "tausch" && a.partnerId ? tausch(m, a, a.partnerId) : [] };
  },
  rundeUebernehmen: (m, [id, best]) => {
    const r = (m.selbstplanung || []).find((x) => x.id === id);
    const wahl = best && Array.isArray(best.indizes) ? new Set(best.indizes) : null;
    return { zellen: ((r && r.eintraege) || []).filter((e, i) => !wahl || wahl.has(i))
      .map((e) => ({ pid: e.personId, d: e.datum, wert: e.dienstId })), best };
  },
};

/**
 * Hängt die Warnung an die Einteilungsaktionen. Die Aktion läuft unverändert (gleiche Angaben, gleiche Antwort); die
 * Warnung ist nur Anzeige und darf die Aktion nie verhindern.
 * @param {any} akt @param {() => any} stand Betrieb vor der Aktion
 * @param {(f: (alt: any[]) => any[]) => void} setze Zustand der angezeigten Warnungen
 */
export function mitRuheWarnung(akt, stand, setze) {
  for (const [name, fuer] of Object.entries(AKTIONEN)) {
    const aktion = akt[name];
    if (typeof aktion !== "function") continue;
    akt[name] = (...args) => {
      try {
        const m = stand();
        const { zellen, best, gezeigt } = fuer(m, args);
        const neu = gezeigt ? [] : ruheWarnungen(m, zellen, best);
        const geaendert = new Set(zellen.map((z) => zelle(z.pid, z.d)));
        if (geaendert.size) setze((alt) => [...alt.filter((w) => !w.zellen.some((c) => geaendert.has(c))), ...neu]);
      } catch (e) { console.error("Ruhezeit-Warnung nicht berechnet", e); }
      return aktion(...args);
    };
  }
  /* „Rückgängig“ stellt einen früheren Stand her; die Warnungen gehören zum verworfenen. */
  const zurueck = akt.zurueck;
  if (typeof zurueck === "function") akt.zurueck = (...args) => { setze(() => []); return zurueck(...args); };
  return akt;
}
