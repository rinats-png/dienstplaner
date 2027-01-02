/* ==========================================================================
   MODUL BEREICHSPLAN — Bereichs- und Wachabteilungsplanung (WP-19, Strang B)

   Nach der Entscheidungsmatrix (Empfehlungen, vorläufig bis zur
   Nutzerentscheidung):
     B1 b  Bereiche sind eine freie Liste je Einheit
           (`einheiten[].bereiche`: Kennung, Name, Soll je Dienstart) — ein
           Wohnbereich, eine Gruppe, ein Rettungsmittel.
     B2 b  Die Zuordnung (Betriebsfeld `bereichsPlan`, Schlüssel
           „personId|Tag" → Bereich) legen Planung und Leitung fest, die
           Schichtverantwortung für ihren eigenen Bereich am Tag
           (einheitZusammen in rechte.mjs).
     B3 a  Dasselbe Modul trägt die Wachabteilung im Rettungsdienst
           (Bereich = Rettungsmittel oder Wache); die Begriffe der Branche
           stehen in der Oberfläche (BEGRIFFE).

   Unterbesetzung eines Bereichs ist ein Hinweis (vorläufige Regel
   BEREICH-BESETZUNG-01), nie eine Sperre; nur bei aktivem Modul.
   Rein: keine Ablage, keine Uhr.
   ========================================================================== */
import { modulAktiv, BRANCHENMODULE, BEREICH_PROTOKOLL_ART, BEREICH_ARCHIV_ART, BEREICH_LUECKE_ART, AKTENZEICHEN_MUSTER, ARCHIV_ENTFERNEN_FREIGEGEBEN,
  ARCHIV_ANTRAG_FELD }
  from "./branchenmodule.mjs";
import { REGELN_BRANCHEN, alsEinteilungsBefund } from "./branchenkatalog.mjs";

export const BEREICH_GRENZEN = Object.freeze({ bereicheJeEinheit: 50, planEintraege: 200_000, aenderungenSchicht: 500, tageSpanne: 731,
  sollMax: 99, textMax: 120, idMax: 60,
  funktionenJeBereich: 10, qualisJeFunktion: 20 });

const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const liste = (w) => (Array.isArray(w) ? w.filter((x) => x && typeof x === "object") : []);
const werte = (w) => (Array.isArray(w) ? w : []);
const hat = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const TAG = /^\d{4}-\d{2}-\d{2}$/;
const ECHTER_TAG_CACHE = new Map();
const echterTag = (s) => {
  if (typeof s !== "string") return false;
  const hit = ECHTER_TAG_CACHE.get(s);
  if (hit !== undefined) return hit;
  let ok = false;
  if (TAG.test(s)) {
    const t = new Date(`${s}T12:00:00Z`);
    ok = !Number.isNaN(t.getTime()) && t.toISOString().slice(0, 10) === s;
  }
  if (ECHTER_TAG_CACHE.size > 4096) ECHTER_TAG_CACHE.clear();
  ECHTER_TAG_CACHE.set(s, ok);
  return ok;
};
let BEREICH_BASIS_REGEL = null;
const bereichBasisRegel = () => {
  if (!BEREICH_BASIS_REGEL) {
    BEREICH_BASIS_REGEL = REGELN_BRANCHEN.find((r) => r.id === "BEREICH-BESETZUNG-01") || null;
    if (!BEREICH_BASIS_REGEL) throw new Error("BEREICH-BESETZUNG-01 fehlt im Branchenkatalog.");
  }
  return BEREICH_BASIS_REGEL;
};
/** Liegt der Tag im plausiblen Bereich (zwei Jahre vor und nach heute)? */
const imFenster = (s, jetzt = Date.now()) => Math.abs(new Date(`${s}T12:00:00Z`).getTime() - jetzt) <= BEREICH_GRENZEN.tageSpanne * 86400000 + 43200000;
const idOk = (s) => typeof s === "string" && s.length >= 1 && s.length <= BEREICH_GRENZEN.idMax;

/**
 * Prüft die Bereiche aller Einheiten. Fehlende Bereiche sind in Ordnung.
 * @param {any} einheiten
 * @returns {string | null}
 */
export function pruefeBereiche(einheiten) {
  if (einheiten === undefined || einheiten === null) return null;
  if (!Array.isArray(einheiten)) return null;                       // die Form der Einheiten prüft ein anderer Weg
  const ids = new Set();
  for (const e of einheiten) {
    if (!istObjekt(e) || e.bereiche === undefined || e.bereiche === null) continue;
    const wo = `Bereiche der Einheit ${String(e.name || e.id || "").slice(0, 40)}`.trim();
    if (!Array.isArray(e.bereiche)) return `${wo}: erwartet wird eine Liste.`;
    if (e.bereiche.length > BEREICH_GRENZEN.bereicheJeEinheit) return `${wo}: höchstens ${BEREICH_GRENZEN.bereicheJeEinheit}.`;
    for (const b of e.bereiche) {
      if (!istObjekt(b)) return `${wo}: ein Bereich erwartet einen Datensatz.`;
      const bw = `${wo}, Bereich ${String(b.name || b.id || "").slice(0, 40)}`;
      if (Object.keys(b).some((k) => !["id", "name", "soll", "funktionen"].includes(k))) return `${bw}: unbekannte Felder.`;
      if (!idOk(b.id)) return `${bw}: Kennung fehlt oder ist zu lang.`;
      if (typeof b.name !== "string" || !b.name.trim() || b.name.length > BEREICH_GRENZEN.textMax) return `${bw}: Name fehlt oder ist zu lang.`;
      if (ids.has(b.id)) return `${bw}: Kennung kommt doppelt vor.`;
      ids.add(b.id);
      if (b.soll !== undefined && b.soll !== null) {
        if (!istObjekt(b.soll)) return `${bw}: Sollbesetzung je Dienstart erwartet.`;
        for (const [k, n] of Object.entries(b.soll))
          if (k.length > 12 || !Number.isInteger(n) || n < 0 || n > BEREICH_GRENZEN.sollMax)
            return `${bw}: Sollbesetzung ist eine ganze Zahl von 0 bis ${BEREICH_GRENZEN.sollMax}.`;
      }
      const f = pruefeFunktionen(b.funktionen, bw);
      if (f) return f;
    }
  }
  return null;
}

/* WP-19.R: Mindestfunktionen je Rettungsmittel (bereich.funktionen), ganz vom Betrieb festgelegt — Bezeichnung frei, dazu die
   Qualifikationen des Betriebs, von denen eine genügt (leer: jede Person). Keine vorgegebene Funktion oder Qualifikation im Code.
   Kennungen gelöschter Qualifikationen bleiben zulässig (sonst sperrte das Löschen jedes Speichern); sie erfüllt niemand. */
function pruefeFunktionen(funktionen, wo) {
  if (funktionen === undefined || funktionen === null) return null;
  if (!Array.isArray(funktionen) || funktionen.length > BEREICH_GRENZEN.funktionenJeBereich)
    return `${wo}: höchstens ${BEREICH_GRENZEN.funktionenJeBereich} Funktionen.`;
  const ids = new Set();
  for (const f of funktionen) {
    if (!istObjekt(f) || Object.keys(f).some((k) => !["id", "name", "qualifikationen"].includes(k))) return `${wo}: Funktion mit unbekannter Form.`;
    if (!idOk(f.id) || ids.has(f.id)) return `${wo}: Kennung einer Funktion fehlt oder kommt doppelt vor.`;
    ids.add(f.id);
    if (typeof f.name !== "string" || !f.name.trim() || f.name.length > BEREICH_GRENZEN.textMax) return `${wo}: Name einer Funktion fehlt oder ist zu lang.`;
    if (!Array.isArray(f.qualifikationen) || f.qualifikationen.length > BEREICH_GRENZEN.qualisJeFunktion || f.qualifikationen.some((q) => !idOk(q)))
      return `${wo}, Funktion ${f.name.slice(0, 40)}: Qualifikationen erwartet (höchstens ${BEREICH_GRENZEN.qualisJeFunktion}).`;
  }
  return null;
}

/**
 * Wer besetzt welche Funktion? Jede Person höchstens eine; es werden so viele Funktionen wie möglich besetzt (Zuordnung mit
 * Umbesetzen, damit die vielseitig Qualifizierte nicht die Stelle blockiert, die nur sie füllen kann). Reine Rechnung, nichts wird gespeichert.
 * @param {any[]} funktionen
 * @param {any[]} personen die dem Rettungsmittel zugeordneten
 * @param {(person: any, qualId: string) => boolean} hatQual
 * @returns {{ id: string, name: string, person: any }[]} je Funktion die Person oder null
 */
export function funktionsBesetzung(funktionen, personen, hatQual) {
  const fs = liste(funktionen), ps = liste(personen);
  const kann = fs.map((f) => ps.map((p) => !werte(f.qualifikationen).length || werte(f.qualifikationen).some((q) => hatQual(p, q))));
  const belegt = ps.map(() => -1);
  const setze = (i, besucht) => ps.some((_, j) => {
    if (!kann[i][j] || besucht.has(j)) return false;
    besucht.add(j);
    if (belegt[j] !== -1 && !setze(belegt[j], besucht)) return false;
    belegt[j] = i;
    return true;
  });
  fs.forEach((_, i) => setze(i, new Set()));
  return fs.map((f, i) => ({ id: f.id, name: f.name, person: ps[belegt.indexOf(i)] || null }));
}

/**
 * Prüft die Zuordnung ({ "personId|Tag": bereichId }). Mit `alt` werden nur
 * neue oder geänderte Einträge streng geprüft.
 * @param {any} plan
 * @param {any} [alt]
 * @returns {string | null}
 */
export function pruefeBereichsPlan(plan, alt) {
  if (plan === undefined || plan === null) return null;
  if (!istObjekt(plan)) return "Bereichsplan: erwartet wird { \"Person|Tag\": Bereich }.";
  const schluessel = Object.keys(plan);
  if (schluessel.length > BEREICH_GRENZEN.planEintraege) return `Bereichsplan: höchstens ${BEREICH_GRENZEN.planEintraege} Einträge.`;
  const vorher = istObjekt(alt) ? alt : {};
  for (const k of schluessel) {
    if (hat(vorher, k) && vorher[k] === plan[k]) continue;
    const i = k.lastIndexOf("|");
    if (i < 1 || i > BEREICH_GRENZEN.idMax || !echterTag(k.slice(i + 1))) return "Bereichsplan: Schlüssel haben die Form „Person|JJJJ-MM-TT“.";
    if (!imFenster(k.slice(i + 1))) return "Bereichsplan: der Tag liegt mehr als zwei Jahre von heute entfernt.";
    if (!idOk(plan[k])) return "Bereichsplan: der Bereich ist eine Kennung.";
  }
  return null;
}

/** Alle Bereiche eines Betriebs nach Kennung. @param {any} m @returns {Map<string, { einheitId: any, bereich: any }>} */
export function bereichsIndex(m) {
  const ix = new Map();
  const einheiten = Array.isArray(m && m.einheiten) ? m.einheiten : [];
  for (let i = 0; i < einheiten.length; i += 1) {
    const e = einheiten[i];
    if (!e || typeof e !== "object" || !Array.isArray(e.bereiche)) continue;
    const bs = e.bereiche;
    for (let j = 0; j < bs.length; j += 1) {
      const b = bs[j];
      if (b && typeof b === "object") ix.set(b.id, { einheitId: e.id, bereich: b });
    }
  }
  return ix;
}

/** Sucht genau einen Bereich ohne vollständige Map-Allokation (Frühausstieg). */
function findeBereich(m, bid) {
  const einheiten = Array.isArray(m && m.einheiten) ? m.einheiten : [];
  for (let i = 0; i < einheiten.length; i += 1) {
    const e = einheiten[i];
    if (!e || typeof e !== "object" || !Array.isArray(e.bereiche)) continue;
    const bs = e.bereiche;
    for (let j = 0; j < bs.length; j += 1) {
      const b = bs[j];
      if (b && typeof b === "object" && b.id === bid) return { einheitId: e.id, bereich: b };
    }
  }
  return null;
}

/**
 * Einmaliger Index für Bereichsplan-Prüfungen (wie bereitschaftIndex in W67).
 * Nur für unveränderte Bestands-Schnappschüsse verwenden.
 * @param {any} m
 */
export function bereichsplanIndex(m) {
  return {
    bereiche: bereichsIndex(m),
    plan: istObjekt(m && m.bereichsPlan) ? m.bereichsPlan : null,
    schichtCache: new WeakMap(),
  };
}

const bereichDerPerson = (m, pid, d) => (istObjekt(m && m.bereichsPlan) ? m.bereichsPlan[`${pid}|${d}`] : undefined);

/**
 * Soll und Ist der Bereiche einer Einheit für einen Dienst an einem Tag,
 * dazu wer im Dienst ist und keinem Bereich zugeordnet wurde.
 * @param {any} m
 * @param {any} einheitId
 * @param {string} datum
 * @param {string} dienstId
 * @param {any[]} personenImDienst
 * @returns {{ bereiche: { bereich: string, name: string, soll: number, ist: any[], fehlt: number }[], nichtZugeordnet: any[] }}
 */
export function bereichsLage(m, einheitId, datum, dienstId, personenImDienst) {
  const imDienst = liste(personenImDienst);
  const einheit = liste(m && m.einheiten).find((e) => String(e.id) === String(einheitId));
  const plan = istObjekt(m && m.bereichsPlan) ? m.bereichsPlan : null;
  /** @type {Map<any, any[]>} */
  const jeBereich = new Map();
  const nichtZugeordnet = [];
  for (let i = 0; i < imDienst.length; i += 1) {
    const pid = imDienst[i].id;
    const bid = plan ? plan[`${pid}|${datum}`] : undefined;
    if (!bid) {
      nichtZugeordnet.push(pid);
    } else {
      let arr = jeBereich.get(bid);
      if (!arr) { arr = []; jeBereich.set(bid, arr); }
      arr.push(pid);
    }
  }
  const bereiche = [];
  for (const b of liste(einheit && einheit.bereiche)) {
    const soll = b.soll && Number.isInteger(b.soll[dienstId]) ? b.soll[dienstId] : 0;
    if (soll <= 0) continue;
    const ist = jeBereich.get(b.id) || [];
    bereiche.push({ bereich: b.id, name: b.name, soll, ist, fehlt: Math.max(0, soll - ist.length) });
  }
  return { bereiche, nichtZugeordnet };
}

/**
 * Befunde zur Zuordnung einer Person auf einen Bereich. Inaktives Modul → keine.
 * @param {any} m
 * @param {{ id: any }} da
 * @param {string} d
 * @param {any} person
 * @param {any[]} personen alle im Dienst (mit der geprüften)
 * @param {{ auswerten: (r: any, k: any) => any, einheitAm: (p: any, d: string) => any, module?: readonly any[], index?: ReturnType<typeof bereichsplanIndex> | null }} o
 */
export function bereichsplanBefunde(m, da, d, person, personen, { auswerten, einheitAm, module = BRANCHENMODULE, index = null }) {
  if (!person || !da || !modulAktiv(m, "bereichsplan", module)) return [];
  const plan = index ? index.plan : (istObjekt(m && m.bereichsPlan) ? m.bereichsPlan : null);
  const bid = plan ? plan[`${person.id}|${d}`] : undefined;
  const eintrag = bid ? (index ? index.bereiche.get(bid) : findeBereich(m, bid)) : null;
  if (!eintrag) return [];
  const basis = bereichBasisRegel();
  const wo = `Bereich ${eintrag.bereich.name}`;
  if (typeof einheitAm === "function" && String(einheitAm(person, d)) !== String(eintrag.einheitId)) {
    const b = alsEinteilungsBefund(basis, { zustand: "offen", text: `${wo} gehört nicht zur Einheit der Person an diesem Tag — nicht bewertbar` });
    return b ? [b] : [];
  }
  const soll = eintrag.bereich.soll && Number.isInteger(eintrag.bereich.soll[da.id]) ? eintrag.bereich.soll[da.id] : 0;
  if (soll <= 0) return [];
  if (typeof auswerten !== "function") throw new Error("bereichsplanBefunde: Auswertung (Regelbaukasten) fehlt.");
  let istIds;
  let hatPerson;
  if (index && Array.isArray(personen)) {
    let tagMap = index.schichtCache.get(personen);
    if (!tagMap) {
      tagMap = new Map();
      index.schichtCache.set(personen, tagMap);
    }
    let gruppen = tagMap.get(d);
    if (!gruppen) {
      gruppen = new Map();
      const rawP = personen;
      for (let i = 0; i < rawP.length; i += 1) {
        const x = rawP[i];
        if (!x || typeof x !== "object") continue;
        const xb = plan ? plan[`${x.id}|${d}`] : undefined;
        if (!xb) continue;
        let g = gruppen.get(xb);
        if (!g) {
          g = { ids: [], set: new Set() };
          gruppen.set(xb, g);
        }
        g.ids.push({ id: x.id });
        g.set.add(x.id);
      }
      tagMap.set(d, gruppen);
    }
    const g = gruppen.get(bid);
    if (g) {
      hatPerson = g.set.has(person.id);
      istIds = hatPerson ? g.ids : [...g.ids, { id: person.id }];
    } else {
      istIds = [{ id: person.id }];
    }
  } else {
    istIds = [];
    hatPerson = false;
    const rawP = Array.isArray(personen) ? personen : [];
    for (let i = 0; i < rawP.length; i += 1) {
      const x = rawP[i];
      if (!x || typeof x !== "object") continue;
      if ((plan ? plan[`${x.id}|${d}`] : undefined) === bid) {
        istIds.push({ id: x.id });
        if (x.id === person.id) hatPerson = true;
      }
    }
    if (!hatPerson) istIds.push({ id: person.id });
  }
  const r = { ...basis, bezeichnung: `Sollbesetzung ${wo}`, parameter: { anforderungen: [{ art: "anzahl", min: soll }] } };
  const erg = auswerten(r, { personen: istIds, datum: d });
  const b = erg.status === "verletzt" ? alsEinteilungsBefund(r, { ...erg, text: `${wo}: ${istIds.length} von ${soll} besetzt` }) : null;
  return b ? [b] : [];
}

/**
 * Schreibweg (Planung, Leitung): prüft Bereiche und Zuordnung, mit `altM`
 * nur Neues oder Geändertes streng. Neue oder geänderte Zuordnungen müssen auf
 * einen Bereich des Betriebs zeigen, und ein Bereich, der verschwindet, darf
 * keine Zuordnung zurücklassen (WP-19.4, wie beim Postenplan).
 * @param {any} neuM
 * @param {any} [altM]
 * @param {{ bekannt?: boolean }} [o] bekannt: false auf dem Ausnahmeweg Art. 16/17 (dort prüft das Wertschema der Berichtigung)
 * @returns {{ grund?: string }}
 */
export function bereichsplanZusammen(neuM, altM, { bekannt = true } = {}) {
  if (!neuM || typeof neuM !== "object") return {};
  const bereiche = (m) => liste(m && m.einheiten).map((e) => JSON.stringify([e.id, e.bereiche]));
  const gleichB = altM && JSON.stringify(bereiche(neuM)) === JSON.stringify(bereiche(altM));
  if (!gleichB) {
    const f = pruefeBereiche(neuM.einheiten);
    if (f) return { grund: f };
  }
  const f2 = pruefeBereichsPlan(neuM.bereichsPlan, altM && altM.bereichsPlan);
  if (f2) return { grund: f2 };
  if (bekannt && istObjekt(neuM.bereichsPlan)) {
    const ix = bereichsIndex(neuM);
    const vorher = istObjekt(altM && altM.bereichsPlan) ? altM.bereichsPlan : {};
    for (const [k, v] of Object.entries(neuM.bereichsPlan))
      if (!(hat(vorher, k) && vorher[k] === v) && !ix.has(v)) return { grund: `Bereichsplan: den Bereich „${String(v).slice(0, 30)}“ gibt es im Betrieb nicht.` };
    if (altM) {
      /* Nur Bereiche, deren Einheit weiter besteht: Eine Einheit zu löschen ist ein Kernweg und bleibt erlaubt (modul-altwege.mjs);
         Zuordnungen auf Bereiche gelöschter Einheiten sind Altbestand und blockieren nicht. */
      const bleibend = new Set(liste(neuM.einheiten).map((e) => String(e.id)));
      const w = new Set([...bereichsIndex(altM)].filter(([id, e]) => !ix.has(id) && bleibend.has(String(e.einheitId))).map(([id]) => id));
      if (w.size && Object.values(neuM.bereichsPlan).some((v) => w.has(v)))
        return { grund: "Bereichsplan: ein entfernter Bereich hat noch Zuordnungen — erst die Zuordnungen lösen." };
      /* B-2: Eine unveränderte Altzuordnung darf nicht auf einen Bereich zeigen, der es im alten Stand nicht gab oder dort zu einer
         anderen Einheit gehörte (neu vergeben, auch im selben Schreiben wie das Löschen der Einheit, oder verschoben): sonst lebt der
         Plan eines gelöschten Bereichs im neuen Bereich still wieder auf. Neue Zuordnungen auf den Bereich im selben Schreiben bleiben erlaubt. */
      const altIx = bereichsIndex(altM);
      for (const [k, v] of Object.entries(neuM.bereichsPlan)) {
        if (!(hat(vorher, k) && vorher[k] === v) || !ix.has(v)) continue;
        const frueher = altIx.get(v);
        if (!frueher) return { grund: `Bereichsplan: die Kennung „${String(v).slice(0, 30)}“ gehört noch zu Zuordnungen eines gelöschten Bereichs — erst die Zuordnungen lösen.` };
        if (String(frueher.einheitId) !== String(ix.get(v).einheitId))
          return { grund: `Bereichsplan: der Bereich „${String(v).slice(0, 30)}“ wechselt die Einheit oder wird neu vergeben, die Zuordnungen darauf gelten noch dem alten — erst die Zuordnungen lösen.` };
      }
    }
  }
  return {};
}

/* ---- Pflege: reine Funktionen für die Oberfläche (nichts wird verändert, der Server prüft das Ergebnis noch einmal) ---- */

const freieId = (belegt, praefix) => { let n = belegt.size + 1; while (belegt.has(`${praefix}${n}`)) n += 1; return `${praefix}${n}`; };
const zuordnungenAuf = (m, ids) => (istObjekt(m && m.bereichsPlan) ? Object.values(m.bereichsPlan).filter((v) => ids.has(v)).length : 0);
const AENDERBAR = Object.freeze(["name", "soll", "funktionen"]);
const mitBereichen = (einheiten, einheitId, f) => liste(einheiten).map((e) => (String(e.id) === String(einheitId) ? { ...e, bereiche: f(liste(e.bereiche)) } : e));

/** Neuer Bereich in einer Einheit (Name leer: „Neuer Bereich“); Einheit unbekannt oder voll: unverändert. @param {any[]} einheiten @param {any} einheitId @param {string} name @param {any} [bereichsPlan] */
export function bereichHinzufuegen(einheiten, einheitId, name, bereichsPlan) {
  const e = liste(einheiten).find((x) => String(x.id) === String(einheitId));
  if (!e || liste(e.bereiche).length >= BEREICH_GRENZEN.bereicheJeEinheit) return einheiten;
  const belegt = new Set(liste(einheiten).flatMap((x) => liste(x.bereiche).map((b) => b.id)));
  /* B-2: auch Kennungen, auf die der Bereichsplan noch zeigt (Bereiche gelöschter Einheiten), sind belegt. */
  if (istObjekt(bereichsPlan)) for (const v of Object.values(bereichsPlan)) belegt.add(v);
  return mitBereichen(einheiten, einheitId, (bs) => [...bs, { id: freieId(belegt, "b"), name: String(name || "").trim() || "Neuer Bereich", soll: {} }]);
}
/** Name, Soll oder Funktionen ändern (ohne Funktionen entfällt das Feld); die Kennung nie. @param {any[]} einheiten @param {any} einheitId @param {string} bereichId @param {Record<string, any>} patch */
export function bereichAendern(einheiten, einheitId, bereichId, patch) {
  const nimm = Object.fromEntries(AENDERBAR.filter((k) => istObjekt(patch) && hat(patch, k)).map((k) => [k, patch[k]]));
  const ohneLeere = ({ funktionen, ...b }) => (werte(funktionen).length ? { ...b, funktionen } : b);
  return mitBereichen(einheiten, einheitId, (bs) => bs.map((b) => (b.id === bereichId ? ohneLeere({ ...b, ...nimm }) : b)));
}
/** Sollbesetzung eines Dienstes setzen; ohne Zahl entfällt der Eintrag. Ungültiges bleibt stehen (pruefeBereiche meldet es). */
export function bereichSollSetzen(soll, dienstId, n) {
  const neu = { ...(istObjekt(soll) ? soll : {}) };
  if (n === undefined || n === null || (typeof n === "number" && Number.isNaN(n))) delete neu[dienstId];
  else neu[dienstId] = n;
  return neu;
}
/**
 * Entfernt einen Bereich — nur ohne Zuordnung im Bereichsplan (sonst bliebe der Plan ohne Bereich).
 * @param {any} m @param {string} bereichId
 * @returns {{ einheiten: any[] } | { grund: string }}
 */
export function bereichEntfernen(m, bereichId) {
  if (!bereichsIndex(m).get(bereichId)) return { grund: "Bereich unbekannt." };
  const n = zuordnungenAuf(m, new Set([bereichId]));
  if (n > 0) return { grund: `Dem Bereich sind noch ${n} Zuordnung${n === 1 ? "" : "en"} im Bereichsplan zugeordnet — erst dort lösen.` };
  return { einheiten: liste(m.einheiten).map((e) => (e.bereiche === undefined ? e : { ...e, bereiche: liste(e.bereiche).filter((b) => b.id !== bereichId) })) };
}
/**
 * Zuordnung einer Person an einem Tag zu einem Bereich setzen (leer: lösen). Mit `einheitId` muss der Bereich zu dieser
 * Einheit gehören. Der Server prüft dasselbe noch einmal.
 * @param {any} m @param {string} personId @param {string} tag @param {string | null} bereichId @param {any} [einheitId]
 * @returns {{ plan: Record<string, string> } | { grund: string }}
 */
export function zuordnungSetzen(m, personId, tag, bereichId, einheitId) {
  if (typeof personId !== "string" || !personId || personId.includes("|") || personId.length > BEREICH_GRENZEN.idMax) return { grund: "Person ungültig." };
  if (typeof tag !== "string" || !echterTag(tag)) return { grund: "Tag ungültig (JJJJ-MM-TT)." };
  const alt = istObjekt(m && m.bereichsPlan) ? m.bereichsPlan : {};
  const plan = { ...alt };
  const k = `${personId}|${tag}`;
  if (bereichId === null || bereichId === undefined || bereichId === "") delete plan[k];
  else {
    const eintrag = bereichsIndex(m).get(bereichId);
    if (!eintrag) return { grund: "Bereich unbekannt." };
    if (einheitId !== undefined && String(eintrag.einheitId) !== String(einheitId)) return { grund: "Der Bereich gehört nicht zu dieser Einheit." };
    plan[k] = bereichId;
  }
  const fehler = pruefeBereichsPlan(plan, alt);
  return fehler ? { grund: fehler } : { plan };
}

/**
 * Schreibweg der Schichtverantwortung: nur Zuordnungen für Personen des
 * eigenen Bereichs am Tag, nur auf Bereiche der eigenen Einheit. Löschen
 * (Eintrag fehlt) geht im selben Rahmen. Unsichtbare Einträge fremder
 * Bereiche bleiben, wie sie sind (die Rückfüllung vor dieser Prüfung).
 * @param {any} altO gespeichert
 * @param {any} neuO übermittelt
 * @param {{ imBereich: (pid: string, tag: string) => boolean, eigeneBereiche: Set<string> }} k
 * @returns {{ ok: true, plan: Record<string, string> } | { ok: false, grund: string }}
 */
export function bereichsPlanSchicht(altO, neuO, { imBereich, eigeneBereiche }) {
  const alt = istObjekt(altO) ? altO : {};
  if (!istObjekt(neuO)) return { ok: false, grund: "Bereichsplan: ungültige Form." };
  if (Object.keys(neuO).length > BEREICH_GRENZEN.planEintraege) return { ok: false, grund: `Bereichsplan: höchstens ${BEREICH_GRENZEN.planEintraege} Einträge.` };
  let geaendert = 0;
  for (const k of new Set([...Object.keys(alt), ...Object.keys(neuO)])) {
    if (alt[k] === neuO[k]) continue;
    if (++geaendert > BEREICH_GRENZEN.aenderungenSchicht)
      return { ok: false, grund: `Bereichsplan: höchstens ${BEREICH_GRENZEN.aenderungenSchicht} Änderungen je Speichern.` };
    const i = k.lastIndexOf("|");
    const pid = k.slice(0, i), tag = k.slice(i + 1);
    if (i < 1 || !echterTag(tag)) return { ok: false, grund: "Bereichsplan: ungültiger Schlüssel." };
    if (hat(neuO, k) && !imFenster(tag)) return { ok: false, grund: "Bereichsplan: der Tag liegt mehr als zwei Jahre von heute entfernt." };
    if (!imBereich(pid, tag)) return { ok: false, grund: "Die Person gehört an diesem Tag nicht zu deinem Bereich." };
    if (hat(neuO, k) && (typeof neuO[k] !== "string" || !eigeneBereiche.has(neuO[k])))
      return { ok: false, grund: "Dieser Bereich gehört nicht zu deiner Einheit." };
  }
  return { ok: true, plan: neuO };
}

/* ---- Änderungsprotokoll im Schreibweg der Schichtverantwortung (WP-19.4, Matrix B2 b; Invarianten WP19-MODULPLAN.md §17) ----
   Im bestehenden Modulprotokoll des Betriebs (einstellungen.modulprotokoll: nur der Server schreibt, Aufbewahrung und Löschweg wie
   dort; eigene Grenzen statt der gemeinsamen, BEREICH_PROTOKOLL_GRENZEN). Je angenommenem Speichern mit Änderung genau ein Eintrag: wer (Kennung), wann (Serverzeit), eigene Einheit,
   Anzahl und je Änderung Person (Kennung), Tag, Bereich vorher und nachher (Kennung oder null) — keine Namen, nichts weiter. */
export { BEREICH_PROTOKOLL_ART };

/**
 * Der Protokolleintrag zu einer angenommenen Änderung des Bereichsplans; ohne Änderung null.
 * @param {any} altO gespeicherter Bereichsplan
 * @param {any} neuO angenommener Bereichsplan
 * @param {{ am: string, von: any, einheit: any }} k
 * @returns {null | { art: string, modul: string, am: string, von: any, einheit: any, anzahl: number,
 *   zuordnungen: { person: string, tag: string, vorher: (string | null), nachher: (string | null) }[] }}
 */
export function bereichsprotokollEintrag(altO, neuO, { am, von, einheit }) {
  const alt = istObjekt(altO) ? altO : {}, neu = istObjekt(neuO) ? neuO : {};
  const wert = (o, k) => (hat(o, k) && typeof o[k] === "string" ? o[k] : null);
  const zuordnungen = [];
  for (const k of [...new Set([...Object.keys(alt), ...Object.keys(neu)])].sort()) {
    const vorher = wert(alt, k), nachher = wert(neu, k);
    if (vorher === nachher) continue;
    const i = k.lastIndexOf("|");
    zuordnungen.push({ person: k.slice(0, i), tag: k.slice(i + 1), vorher, nachher });
  }
  if (!zuordnungen.length) return null;
  return { art: BEREICH_PROTOKOLL_ART, modul: "bereichsplan", am, von: von === undefined ? null : von,
    einheit: einheit === undefined ? null : einheit, anzahl: zuordnungen.length, zuordnungen };
}

/**
 * Eigene Grenzen dieser Art (Review #578 B-1/B-2): Sie zählen NICHT zur gemeinsamen Grenze des Modulprotokolls
 * (modulprotokollBelegt) und sperren nur das Zuordnen durch die Schichtverantwortung — nie Leitung, Planung oder andere Einträge.
 * E1: dieselben Werte gelten getrennt für die Einträge der Schichtverantwortung (ohne `rolle`) und die von Leitung/Planung (mit
 * `rolle`, bereichsprotokollVoll) — Worst Case der Art also 2 × 1 MiB ≤ 1/3 von RUMPF_MAX.
 * Worst Case Bytes: alle Einträge dieser Art zusammen höchstens `gesamtBytes` (1 MiB, UTF-8 der JSON-Form), also ≤ 1/6 von
 * RUMPF_MAX (6 MiB, server/funktionen/daten.mjs) — unabhängig von der Zahl der Einheiten, weil die Grenze je Betrieb gilt.
 * Ein Eintrag: höchstens `jeSpeichern` Zuordnungen und `eintragBytes`; je Zuordnung höchstens ≈ 240 Byte (Kennungen ≤ 60 Zeichen).
 */
export const BEREICH_PROTOKOLL_GRENZEN = Object.freeze({ jeSpeichern: 100, eintragBytes: 32 * 1024, eintraege: 2000, gesamtBytes: 1024 * 1024 });

/** Bytes der JSON-Form (UTF-8) — im Browser und auf dem Server gleich. @param {any} x */
export const protokollBytes = (x) => new TextEncoder().encode(JSON.stringify(x)).length;

/**
 * Hängt den Eintrag an das gespeicherte Modulprotokoll an (nie an das übermittelte). Nur anhängen: nichts wird hier entfernt oder
 * verdrängt (Platz schafft nur die Archivierung der Leitung, bereichsprotokollArchivieren, WP19-MODULPLAN.md 17.1 A1–A12). Über einer eigenen Grenze wird das Speichern der
 * Schichtverantwortung abgewiesen — keine Zuordnung ohne Protokoll (fail-closed).
 * @param {any} einstellungen gespeicherte Einstellungen des Betriebs
 * @param {any} eintrag
 * @param {{ grenzen?: typeof BEREICH_PROTOKOLL_GRENZEN }} [o]
 * @returns {{ einstellungen: any } | { grund: string }}
 */
export function bereichsprotokollAnhaengen(einstellungen, eintrag, { grenzen = BEREICH_PROTOKOLL_GRENZEN } = {}) {
  const e = istObjekt(einstellungen) ? einstellungen : {};
  const bisher = Array.isArray(e.modulprotokoll) ? e.modulprotokoll : [];
  const n = Array.isArray(eintrag && eintrag.zuordnungen) ? eintrag.zuordnungen.length : 0;
  if (n > grenzen.jeSpeichern)
    return { grund: `Bereichsplan: höchstens ${grenzen.jeSpeichern} Änderungen je Speichern (Änderungsprotokoll) — bitte in kleineren Schritten speichern.` };
  const b = protokollBytes(eintrag);
  if (b > grenzen.eintragBytes) return { grund: "Bereichsplan: Die Änderung ist für das Änderungsprotokoll zu groß — bitte in kleineren Schritten speichern." };
  /* E1: Gezählt werden nur Einträge der Schichtverantwortung (ohne `rolle`) — Einträge von Leitung und Planung sperren die SV nie. */
  const eigene = bisher.filter((x) => istObjekt(x) && x.art === BEREICH_PROTOKOLL_ART && !hat(x, "rolle"));
  if (eigene.length + 1 > grenzen.eintraege || protokollBytes(eigene) + b > grenzen.gesamtBytes)
    return { grund: "Bereichsplan: Das Änderungsprotokoll der Zuordnungen ist voll. Zuordnen durch die Schichtverantwortung geht erst wieder, "
      + "wenn die Leitung das Änderungsprotokoll archiviert hat (Export und Vermerk); Leitung und Planung ordnen weiter zu." };
  return { einstellungen: { ...e, modulprotokoll: [...bisher, eintrag] } };
}

/* ---- E1 (Betreiberentscheidung 2026-11-26): Änderungsprotokoll auch für Leitung und Planung (voller Schreibweg) ----
   Gleiche Art und gleicher Inhalt wie bei der Schichtverantwortung (nur Kennungen, vorher → nachher), dazu `rolle`; Einträge ohne
   `rolle` stammen von der Schichtverantwortung. Risikogerecht und fail-open (WP19-MODULPLAN.md 17.1, L1–L10): Das Protokoll hindert
   Leitung und Planung NIE am Speichern. Mehr als `jeSpeichern` Zuordnungen oder mehr als `eintragBytes` in einem Speichern →
   ein verdichteter Eintrag (Anzahl, Prüfsumme der Einzelliste, keine Einzelwerte). Eigenes Kontingent (`eintraege`/`gesamtBytes`
   zählen nur Einträge mit `rolle`); ist es erschöpft, entsteht kein Einzeleintrag, das Speichern geht durch; dauerhaft bleibt ein
   Lückenvermerk je Erschöpfungsperiode (Review #590 B-2), dazu bestmöglich die Zeile im Betriebsprotokoll des Servers (30 Tage,
   modulProtokollZeilen: „ohne Eintrag im Änderungsprotokoll“). Platz schafft die Archivierung. */
/** Rolle des vollen Schreibwegs → Angabe im Eintrag. */
export const BEREICH_PROTOKOLL_ROLLEN = Object.freeze({ leitung: "leitung", planer: "planung", kunde: "kunde" });
/** Eintrag aus dem vollen Schreibweg (Leitung, Planung, Kundenrolle)? @param {any} x */
export const bereichsprotokollVonVoll = (x) => istObjekt(x) && x.art === BEREICH_PROTOKOLL_ART && hat(x, "rolle");

/** Die Einheit, zu der alle berührten Bereiche gehören (alter oder neuer Stand), sonst null. */
function einheitDerAenderung(altM, neuM, zuordnungen) {
  const ixN = bereichsIndex(neuM), ixA = bereichsIndex(altM);
  const ids = new Set();
  for (const z of zuordnungen) for (const b of [z.vorher, z.nachher]) {
    if (b === null) continue;
    const t = ixN.get(b) || ixA.get(b);
    ids.add(t ? String(t.einheitId) : "\u0000");
  }
  return ids.size === 1 && !ids.has("\u0000") ? [...ids][0] : null;
}

/**
 * Hängt zu einer Änderung des Bereichsplans im vollen Schreibweg (Leitung, Planung) genau einen Eintrag an — oder, bei
 * erschöpftem Kontingent, keinen (`voll: true`). Weist nie ab. Ohne Änderung: `eintrag: null`, `mandant` unverändert (dasselbe Objekt).
 * @param {any} altM gespeicherter Betrieb
 * @param {any} neuM zu speichernder Betrieb (nach allen Schreibwegen; sein Modulprotokoll ist das vom Server gesetzte)
 * @param {{ am: string, von: any, rolle: string, pruefsumme?: (text: string) => string, grenzen?: typeof BEREICH_PROTOKOLL_GRENZEN }} k
 * @returns {{ mandant: any, eintrag: any, voll?: boolean, luecke?: any }}
 */
export function bereichsprotokollVoll(altM, neuM, { am, von, rolle, pruefsumme, grenzen = BEREICH_PROTOKOLL_GRENZEN }) {
  if (!istObjekt(neuM)) return { mandant: neuM, eintrag: null };
  const roh = bereichsprotokollEintrag(altM && altM.bereichsPlan, neuM.bereichsPlan, { am, von, einheit: null });
  if (!roh) return { mandant: neuM, eintrag: null };
  const kopf = { art: roh.art, modul: roh.modul, am: roh.am, von: roh.von,
    rolle: hat(BEREICH_PROTOKOLL_ROLLEN, rolle) ? BEREICH_PROTOKOLL_ROLLEN[rolle] : String(rolle).slice(0, 20),
    einheit: einheitDerAenderung(altM, neuM, roh.zuordnungen), anzahl: roh.anzahl };
  /** @type {Record<string, any>} */
  let eintrag = { ...kopf, zuordnungen: roh.zuordnungen };
  if (roh.anzahl > grenzen.jeSpeichern || protokollBytes(eintrag) > grenzen.eintragBytes)
    eintrag = { ...kopf, verdichtet: true, ...(typeof pruefsumme === "function" ? { pruefsumme: pruefsumme(JSON.stringify(roh.zuordnungen)) } : {}) };
  const e = istObjekt(neuM.einstellungen) ? neuM.einstellungen : {};
  const bisher = Array.isArray(e.modulprotokoll) ? e.modulprotokoll : [];
  const eigene = bisher.filter(bereichsprotokollVonVoll);
  if (eigene.length + 1 > grenzen.eintraege || protokollBytes(eigene) + protokollBytes(eintrag) > grenzen.gesamtBytes) {
    /* Review #590 B-2/B-3: Beim ersten Überlauf einer Erschöpfungsperiode ein dauerhafter Lückenvermerk im SELBEN Schreiben (nicht über das
       kurzlebige Betriebsprotokoll); weitere Änderungen derselben Periode ohne weiteren Vermerk (die Periode endet nur mit einer Archivierung).
       Höchstens BEREICH_LUECKE_GRENZE insgesamt; der letzte trägt `hoechstzahl: true` — danach bleibt der Zustand über
       bereichsprotokollLueckeHoechstzahl sichtbar, auch ohne weiteren Vermerk. */
    const zahl = bisher.filter((x) => istObjekt(x) && x.art === BEREICH_LUECKE_ART).length;
    if (bereichsprotokollLueckeOffen(bisher) || zahl >= BEREICH_LUECKE_GRENZE)
      return { mandant: neuM, eintrag: null, voll: true };
    const luecke = { art: BEREICH_LUECKE_ART, modul: "bereichsplan", am: kopf.am, von: kopf.von, rolle: kopf.rolle,
      ...(zahl + 1 === BEREICH_LUECKE_GRENZE ? { hoechstzahl: true } : {}) };
    return { mandant: { ...neuM, einstellungen: { ...e, modulprotokoll: [...bisher, luecke] } }, eintrag: null, voll: true, luecke };
  }
  return { mandant: { ...neuM, einstellungen: { ...e, modulprotokoll: [...bisher, eintrag] } }, eintrag };
}

/* ---- Lückenvermerk (E1, Review #590 B-2) ----
   Eine Erschöpfungsperiode beginnt mit dem Lückenvermerk und endet NUR mit dem nächsten Archivierungsvermerk (Review #590 B-3: endete sie
   auch mit einem Einzeleintrag, erzeugte ein Wechsel kleiner und großer Änderungen bei fast vollem Kontingent je Wechsel einen neuen Vermerk).
   Kleine Änderungen, die in der Periode noch passen, bekommen weiter ihren Einzeleintrag; die Periode bleibt offen. Der Vermerk selbst ist nicht archivierbar (bereichsprotokollExport nimmt nur die
   Art bereich-zuordnung) und wird über den vollen Weg nicht geändert (das Modulprotokoll kommt aus dem gespeicherten Stand). */
export { BEREICH_LUECKE_ART };
/** Höchstzahl der Lückenvermerke je Betrieb (Größenrechnung WP19-MODULPLAN.md 17.1 L6); jede neue Periode setzt eine Archivierung voraus. */
export const BEREICH_LUECKE_GRENZE = 500;
/**
 * Der Lückenvermerk der laufenden Erschöpfungsperiode oder null.
 * @param {any} liste Modulprotokoll
 */
export function bereichsprotokollLueckeOffen(liste) {
  const l = Array.isArray(liste) ? liste : [];
  for (let i = l.length - 1; i >= 0; i--) {
    const x = l[i];
    if (!istObjekt(x)) continue;
    if (x.art === BEREICH_LUECKE_ART) return x;
    if (x.art === BEREICH_ARCHIV_ART) return null;
  }
  return null;
}

/**
 * Höchstzahl der Lückenvermerke erreicht? Dann entsteht bei erschöpftem Kontingent kein weiterer Vermerk — die Oberfläche zeigt das
 * dauerhaft an (aus dem Zustand abgeleitet, ohne weiteren Eintrag). @param {any} liste Modulprotokoll
 */
export const bereichsprotokollLueckeHoechstzahl = (liste) =>
  (Array.isArray(liste) ? liste : []).filter((x) => istObjekt(x) && x.art === BEREICH_LUECKE_ART).length >= BEREICH_LUECKE_GRENZE;

/* ---- Archivierung durch die Leitung (E7 b, Betreiberentscheidung 2026-11-26; Invarianten A1–A12, WP19-MODULPLAN.md 17.1) ----
   Kein stilles Löschen und keine höheren Grenzen: Die Leitung zieht aus ihrer Sicht einen Export der ältesten Einträge dieser Art
   (kanonisch JSON, Bytes, SHA-256) und bestätigt ihn mit Anzahl, Bytes und Prüfsumme. Nur wenn das zum gespeicherten Stand passt,
   entfernt der Server genau diese Einträge und hängt im SELBEN Schreiben einen Vermerk an (ohne Namen, ohne Freitext). Browser und
   Server rechnen dasselbe (WebCrypto). Das Archiv ist das Exportpaket der Leitung; eine Serverablage gibt es nicht (E8). */
export { BEREICH_ARCHIV_ART };
/** Höchstzahl der Archivvermerke (eigene Grenze wie BEREICH_LUECKE_GRENZE, Review W10 L-6): Vermerke sind dauerhaft (A4) und zählen
    nicht zur gemeinsamen Grenze; ist die Zahl erreicht, weist die Archivierung ab (409 ARCHIV_VERMERKE_HOECHSTZAHL), nichts entfernt. */
export const BEREICH_ARCHIV_GRENZE = 500;
export const ARCHIV_VERMERKE_HOECHSTZAHL = "archiv-vermerke-hoechstzahl";

/** Das ENTFERNEN aus dem Live-Protokoll ist nicht freigegeben — die Konstante steht in branchenmodule.mjs (eine Quelle der Wahrheit,
 *  auch für die Fälligkeit nach der Aufbewahrungsfrist); hier weitergereicht für Route und Oberfläche. */
export { ARCHIV_ENTFERNEN_FREIGEGEBEN };
/** Absagecode, solange das Entfernen nicht freigegeben ist. */
export const ARCHIV_ENTFERNEN_GESPERRT = "archiv-entfernen-nicht-freigegeben";

/** Archivieren nur bei wirkendem Modul (A8; die Abfrage bleibt im Modul, G10). @param {any} m @param {readonly any[]} [module] */
export const bereichsprotokollArchivierbar = (m, module = BRANCHENMODULE) => modulAktiv(m, "bereichsplan", module);
const PRUEFSUMME = /^[0-9a-f]{64}$/;

/**
 * Die ältesten `anzahl` Einträge dieser Art (ohne Angabe: alle) in gespeicherter Reihenfolge — dieselben Objekte, nicht kopiert —
 * mit der kanonischen Form `text` (JSON), über die `bytes` (UTF-8) und die Prüfsumme laufen.
 * @param {any} einstellungen
 * @param {{ anzahl?: number }} [o]
 * @returns {{ eintraege: any[], anzahl: number, vorhanden: number, bytes: number, text: string }}
 */
export function bereichsprotokollExport(einstellungen, { anzahl } = {}) {
  const liste = istObjekt(einstellungen) && Array.isArray(einstellungen.modulprotokoll) ? einstellungen.modulprotokoll : [];
  const alle = liste.filter((x) => istObjekt(x) && x.art === BEREICH_PROTOKOLL_ART);
  const eintraege = anzahl === undefined ? alle : alle.slice(0, Math.max(0, anzahl));
  const text = JSON.stringify(eintraege);
  return { eintraege, anzahl: eintraege.length, vorhanden: alle.length, bytes: new TextEncoder().encode(text).length, text };
}

/** SHA-256 (hex) der UTF-8-Form — im Browser und auf dem Server gleich. @param {string} text @returns {Promise<string>} */
export async function bereichsprotokollPruefsumme(text) {
  const d = await globalThis.crypto.subtle.digest("SHA-256", new TextEncoder().encode(String(text)));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * Archiviert nach bestätigtem Export: entfernt die ältesten `anzahl` Einträge dieser Art und hängt den Vermerk an — beides im
 * Ergebnis, sonst nichts (fail-closed; die Eingabe bleibt unverändert). 400: Form; 409: Export passt nicht zum gespeicherten Stand.
 * Grenzen bleiben, wie sie sind (A10); der Vermerk wird auch an der gemeinsamen Grenze geschrieben (wie Ausschalten, Art. 16/17).
 * @param {any} einstellungen gespeicherte Einstellungen des Betriebs (frisch gelesen)
 * @param {any} angabe { anzahl, bytes, pruefsumme, exportGespeichert: true, aktenzeichen? } (E9: optional, nur AKTENZEICHEN_MUSTER, kein Freitext)
 * @param {{ am: string, von: any, freigegeben?: unknown }} k `freigegeben` (Standard ARCHIV_ENTFERNEN_FREIGEGEBEN): nur bei genau `true`
 *   wird entfernt; sonst 423 `archiv-entfernen-nicht-freigegeben`, die Eingabe bleibt unverändert.
 *   Höchstzahl der Archivvermerke erreicht (BEREICH_ARCHIV_GRENZE) → 409 `archiv-vermerke-hoechstzahl`, nichts entfernt.
 * @returns {Promise<{ einstellungen: any, vermerk: any } | { status: 400 | 409 | 423, grund: string, code?: string }>}
 */
export async function bereichsprotokollArchivieren(einstellungen, angabe, { am, von, freigegeben = ARCHIV_ENTFERNEN_FREIGEGEBEN }) {
  if (freigegeben !== true)
    return { status: 423, code: ARCHIV_ENTFERNEN_GESPERRT, grund: "Das Entfernen aus dem Änderungsprotokoll ist noch nicht freigegeben. Es wurde nichts entfernt." };
  const a = istObjekt(angabe) ? angabe : {};
  if (a.exportGespeichert !== true)
    return { status: 400, grund: "Archivieren: Erst den Export herunterladen und bestätigen, dass er gespeichert ist." };
  if (!Number.isInteger(a.anzahl) || a.anzahl < 1 || !Number.isInteger(a.bytes) || a.bytes < 2 || typeof a.pruefsumme !== "string" || !PRUEFSUMME.test(a.pruefsumme))
    return { status: 400, grund: "Archivieren: Anzahl, Bytes und Prüfsumme des Exports fehlen oder sind ungültig." };
  /* E9: nur ein Aktenzeichen nach dem vorhandenen Muster, nie Freitext; ein ungültiges wird nicht still verworfen. */
  if (a.aktenzeichen !== undefined && a.aktenzeichen !== null && (typeof a.aktenzeichen !== "string" || !AKTENZEICHEN_MUSTER.test(a.aktenzeichen)))
    return { status: 400, grund: "Archivieren: Das Aktenzeichen hat nicht die vorgesehene Form (Buchstabenkürzel und Ziffern, höchstens 20 Zeichen)." };
  const e = istObjekt(einstellungen) ? einstellungen : {};
  if ((Array.isArray(e.modulprotokoll) ? e.modulprotokoll : []).filter((x) => istObjekt(x) && x.art === BEREICH_ARCHIV_ART).length >= BEREICH_ARCHIV_GRENZE)
    return { status: 409, code: ARCHIV_VERMERKE_HOECHSTZAHL, grund: `Archivieren: Die Höchstzahl von ${BEREICH_ARCHIV_GRENZE} Archivvermerken ist erreicht. `
      + "Nichts entfernt — bitte den Betreiber ansprechen." };
  const ex = bereichsprotokollExport(e, { anzahl: a.anzahl });
  if (ex.anzahl !== a.anzahl || ex.bytes !== a.bytes || (await bereichsprotokollPruefsumme(ex.text)) !== a.pruefsumme)
    return { status: 409, grund: "Archivieren: Der Export passt nicht zum gespeicherten Änderungsprotokoll (inzwischen archiviert, unvollständig oder nach einer Löschung bzw. Anonymisierung pseudonymisiert). "
      + "Nichts entfernt — bitte neu exportieren." };
  const zeit = (x) => (typeof x.am === "string" ? x.am.slice(0, 40) : null);
  const vermerk = { art: BEREICH_ARCHIV_ART, modul: "bereichsplan", am, von: von === undefined ? null : von, anzahl: ex.anzahl, bytes: ex.bytes,
    pruefsumme: a.pruefsumme, erster: zeit(ex.eintraege[0]), letzter: zeit(ex.eintraege[ex.eintraege.length - 1]),
    ...(typeof a.aktenzeichen === "string" ? { aktenzeichen: a.aktenzeichen } : {}) };
  const weg = new Set(ex.eintraege);
  return { einstellungen: { ...e, modulprotokoll: [...e.modulprotokoll.filter((x) => !weg.has(x)), vermerk] }, vermerk };
}

/* ---- Endgültige Entfernung mit Vier-Augen-Bestätigung (E-2, Betreiberentscheidung 2026-12-03: vorbereiten, gesperrt lassen) ----
   Ausgeliefert DUNKEL: Jeder Schritt antwortet ohne Freigabe (ARCHIV_ENTFERNEN_FREIGEGEBEN) mit 423; die Route prüft die Sperre zuerst.
   Ablauf nach einer Freigabe:
     1. Antrag (Leitung): Export bestätigt und passend (Anzahl, Bytes, Prüfsumme gegen den gespeicherten Stand), Begründung aus einer
        festen Liste (kein Freitext, E9), optional Aktenzeichen. Gespeichert wird nur der Antrag (Serverfeld, ohne Inhalt).
     2. Bestätigung durch eine ZWEITE Person mit demselben Recht (Leitung, nicht die antragstellende): erneut gegen den Stand geprüft,
        dann Entfernen und Nachweisvermerk im selben Schreiben (bereichsprotokollArchivieren), Antrag weg.
     Zurückziehen: nur der Antrag fällt weg. Ein Antrag gilt ARCHIV_ANTRAG_GUELTIG_STUNDEN.
   Der Nachweisvermerk trägt keinen Inhalt: Zahlen, Prüfsumme, Zeitraum, beide Personen, Zeiten, Begründungsart, Aktenzeichen. */
export { ARCHIV_ANTRAG_FELD };
/** Nach einer Freigabe gilt der einstufige Weg ohne `schritt` nicht mehr: Vier Augen sind Pflicht (Route). */
export const ARCHIV_VIER_AUGEN_PFLICHT = true;
/** Wie lange ein Antrag bestätigt werden kann. */
export const ARCHIV_ANTRAG_GUELTIG_STUNDEN = 72;
/** Begründungen der endgültigen Entfernung (feste Liste, kein Freitext). */
export const ARCHIV_ENTFERNEN_GRUENDE = Object.freeze({
  "frist-abgelaufen": "Aufbewahrungsfrist abgelaufen",
  "extern-abgelegt": "Export im DMS bzw. an einem geeigneten Ort des Betriebs abgelegt",
  "loeschverlangen": "Löschverlangen nach Art. 17 DSGVO",
});
const ANTRAG_ID = /^aa-[A-Za-z0-9_-]{4,40}$/;
const GESPERRT = { status: /** @type {423} */ (423), code: ARCHIV_ENTFERNEN_GESPERRT,
  grund: "Das Entfernen aus dem Änderungsprotokoll ist noch nicht freigegeben. Es wurde nichts entfernt." };
const ohneAntrag = (e) => { const rest = { ...e }; delete rest[ARCHIV_ANTRAG_FELD]; return rest; };

/**
 * Schritt 1: Antrag auf endgültige Entfernung (Leitung). Entfernt nichts.
 * @param {any} einstellungen gespeicherte Einstellungen (frisch gelesen)
 * @param {any} angabe { anzahl, bytes, pruefsumme, exportGespeichert: true, grund, aktenzeichen? }
 * @param {{ am: string, von: any, id: string, freigegeben?: unknown }} k
 * @returns {Promise<{ einstellungen: any, antrag: any } | { status: number, grund: string, code?: string }>}
 */
export async function bereichsArchivBeantragen(einstellungen, angabe, { am, von, id, freigegeben = ARCHIV_ENTFERNEN_FREIGEGEBEN }) {
  if (freigegeben !== true) return { ...GESPERRT };
  const a = istObjekt(angabe) ? angabe : {};
  if (typeof a.grund !== "string" || !Object.prototype.hasOwnProperty.call(ARCHIV_ENTFERNEN_GRUENDE, a.grund))
    return { status: 400, grund: "Antrag: Bitte eine Begründung aus der Liste wählen." };
  if (typeof id !== "string" || !ANTRAG_ID.test(id)) return { status: 400, grund: "Antrag: Kennung ungültig." };
  const e = istObjekt(einstellungen) ? einstellungen : {};
  const offen = e[ARCHIV_ANTRAG_FELD];
  if (istObjekt(offen) && !antragAbgelaufen(offen, am))
    return { status: 409, code: "archiv-antrag-offen", grund: "Es gibt schon einen offenen Antrag. Erst bestätigen lassen oder zurückziehen." };
  /* Dieselbe Prüfung wie beim Entfernen (Form, Aktenzeichen, Höchstzahl, Export passt) — nur geprüft, nichts übernommen. */
  const probe = await bereichsprotokollArchivieren(ohneAntrag(e), a, { am, von, freigegeben: true });
  if ("status" in probe) return probe;
  const antrag = { id, am, von: von === undefined ? null : von, anzahl: a.anzahl, bytes: a.bytes, pruefsumme: a.pruefsumme, grund: a.grund,
    ...(typeof a.aktenzeichen === "string" ? { aktenzeichen: a.aktenzeichen } : {}) };
  return { einstellungen: { ...e, [ARCHIV_ANTRAG_FELD]: antrag }, antrag };
}

/** @param {any} antrag @param {string} am */
function antragAbgelaufen(antrag, am) {
  const t0 = Date.parse(antrag.am), t1 = Date.parse(am);
  return !Number.isFinite(t0) || !Number.isFinite(t1) || t1 - t0 > ARCHIV_ANTRAG_GUELTIG_STUNDEN * 3600000;
}

/**
 * Schritt 2: Bestätigung durch eine zweite Person (Leitung, nicht die antragstellende). Entfernt und vermerkt im selben Ergebnis.
 * @param {any} einstellungen gespeicherte Einstellungen (frisch gelesen)
 * @param {any} angabe { antragId }
 * @param {{ am: string, von: any, freigegeben?: unknown }} k
 * @returns {Promise<{ einstellungen: any, vermerk: any } | { status: number, grund: string, code?: string }>}
 */
export async function bereichsArchivBestaetigen(einstellungen, angabe, { am, von, freigegeben = ARCHIV_ENTFERNEN_FREIGEGEBEN }) {
  if (freigegeben !== true) return { ...GESPERRT };
  const e = istObjekt(einstellungen) ? einstellungen : {};
  const antrag = e[ARCHIV_ANTRAG_FELD];
  const id = istObjekt(angabe) ? angabe.antragId : undefined;
  if (!istObjekt(antrag) || typeof id !== "string" || antrag.id !== id)
    return { status: 409, code: "archiv-antrag-fehlt", grund: "Diesen Antrag gibt es nicht (mehr). Nichts entfernt." };
  if (antragAbgelaufen(antrag, am))
    return { status: 409, code: "archiv-antrag-abgelaufen", grund: `Der Antrag ist älter als ${ARCHIV_ANTRAG_GUELTIG_STUNDEN} Stunden. Bitte neu exportieren und neu beantragen. Nichts entfernt.` };
  if (von === undefined || von === null || String(von) === String(antrag.von))
    return { status: 403, code: "archiv-vier-augen", grund: "Bestätigen muss eine zweite Person (Vier-Augen-Prinzip), nicht wer den Antrag gestellt hat. Nichts entfernt." };
  const r = await bereichsprotokollArchivieren(ohneAntrag(e), { anzahl: antrag.anzahl, bytes: antrag.bytes, pruefsumme: antrag.pruefsumme,
    exportGespeichert: true, ...(typeof antrag.aktenzeichen === "string" ? { aktenzeichen: antrag.aktenzeichen } : {}) },
  { am, von: antrag.von, freigegeben: true });
  if ("status" in r) return r;
  const vermerk = { ...r.vermerk, bestaetigtVon: von, beantragtAm: antrag.am, grund: antrag.grund, vierAugen: true };
  const liste = r.einstellungen.modulprotokoll;
  return { einstellungen: { ...r.einstellungen, modulprotokoll: [...liste.slice(0, -1), vermerk] }, vermerk };
}

/**
 * Antrag zurückziehen (Leitung). Entfernt nichts aus dem Protokoll.
 * @param {any} einstellungen @param {any} angabe { antragId }
 * @returns {{ einstellungen: any } | { status: number, grund: string, code?: string }}
 */
export function bereichsArchivZurueckziehen(einstellungen, angabe) {
  const e = istObjekt(einstellungen) ? einstellungen : {};
  const antrag = e[ARCHIV_ANTRAG_FELD];
  if (!istObjekt(antrag) || !istObjekt(angabe) || antrag.id !== angabe.antragId)
    return { status: 409, code: "archiv-antrag-fehlt", grund: "Diesen Antrag gibt es nicht (mehr)." };
  return { einstellungen: ohneAntrag(e) };
}
