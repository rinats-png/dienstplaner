/* ==========================================================================
   PLANER — DETERMINISTISCHE EINHEITEN-/ABTEILUNGSWEISE TEILPLANUNG (P0-A)

   Löst das feste 1M-Aufwandsbudget (PLANER_GRENZE.aufwand) bei großen
   Mehr-Einheiten-Betrieben (ab 120 MA, insbesondere 200–5.000 MA) durch
   personendisjunkte Zerlegung nach Einheiten (bereichsEinheiten).

   Verbindliche Invarianten (fail-closed, rein, deterministisch):
   - Jede Person erscheint in HÖCHSTENS einer Teilplanung → 0 Doppelbelegungen
     über Einheiten hinweg (mathematisch garantiert).
   - Alle Prüfungen des Kerns (ArbZG, Ruhezeit § 5, Ersatzruhe § 11,
     Nachtfolge, Sonntagsfrei, Qualifikationen, Fachkraftquote, Anheftungen,
     Abwesenheiten, Vorgaben, Vorwärts- & Nachprüfung) laufen in JEDER
     Teilplanung vollständig und ungeschwächt.
   - Kein Verlust von Bestandsdaten: Personen ohne Schichtdienst und sämtliche
     unberührten Abweichungen bleiben im Gesamtergebnis unverändert erhalten.
   - Rückfall auf den monolithischen Lauf (null), sobald eine Kopplung über
     Einheiten hinweg möglich ist:
       • Postendienst (`dienstart.posten`)
       • explizite Tageszuordnungen (`einsatzbereiche`) im Planungsmonat
       • aktives Branchenmodul Rotation mit Einträgen
       • aktive einheitenübergreifende Vorgaben (Verteilung, Paar, Besetzung,
         Grenze, Wunsch oder Mehr-Personen-Regel)
       • Monatswechsel der Zugehörigkeit (`zugehoerigkeit[].ab` im Monat)
       • Schichtdienst-Personal im Springerpool / ohne gültige Einheit
   - Bedarfsaufteilung:
       • Trägt jede aktive Einheit eigenen Bedarf (`einheiten[].bedarf`), gilt
         exakt dieser Bedarf.
       • Andernfalls wird der betriebsweite Bedarf (`dienstart.mindest` und
         ggf. `mindestQual`) deterministisch nach dem größten-Rest-Verfahren
         (Hamilton) proportional zur aktiven Schichtdienst-Kopfzahl bzw.
         Qualifikationsträgerzahl aufgeteilt — Summe exakt gleich dem
         Gesamtbedarf.
   - Rein: keine node:-Importe, keine Uhr, kein Zufall, Eingaben unverändert.
   ========================================================================== */
import { rotationHatAktiveZuordnung } from "../branchenbefunde.mjs";
import { bereichsEinheiten, einheitHatBedarf } from "./bereich.mjs";
import { einheitAm, landFuerEinheit } from "../fachpruefung.mjs";
import { aktiveVorgaben } from "../vorgaben.mjs";
import { qualGueltig } from "./plan.mjs";

/** Ab dieser Betriebsgröße zerlegt der Planer automatisch nach Einheiten (sofern entkoppelt). */
export const PLANER_PARTITION_SCHWELLE = 120;

const FELDER = Object.freeze(["mo_do", "fr", "sa", "so"]);
const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const hat = Object.prototype.hasOwnProperty;

/** Extrahiert die Personenkennung aus einem Schlüssel „personId|JJJJ-MM-TT“. */
function personAusSchluessel(k) {
  if (typeof k !== "string") return null;
  if (k.length > 11 && k.charCodeAt(k.length - 11) === 124) return k.slice(0, -11);
  const i = k.lastIndexOf("|");
  return i > 0 ? k.slice(0, i) : null;
}

/** Größter-Rest-Verfahren (Hamilton): verteilt `gesamt` ganzzahlig exakt nach `gewichte` (Gleichstand: Listenreihenfolge). */
export function verteileGanzzahlig(gesamt, gewichte) {
  const n = gewichte.length;
  const aus = new Array(n).fill(0);
  if (!n || !(typeof gesamt === "number") || !Number.isFinite(gesamt) || gesamt <= 0) return aus;
  const summe = gewichte.reduce((a, b) => a + (typeof b === "number" && Number.isFinite(b) && b > 0 ? b : 0), 0);
  if (summe <= 0) return aus;
  const ziel = Math.floor(gesamt);
  const reste = [];
  let vergeben = 0;
  for (let i = 0; i < n; i++) {
    const g = typeof gewichte[i] === "number" && Number.isFinite(gewichte[i]) && gewichte[i] > 0 ? gewichte[i] : 0;
    const exakt = (ziel * g) / summe;
    const basis = Math.floor(exakt);
    aus[i] = basis;
    vergeben += basis;
    reste.push({ i, rest: exakt - basis });
  }
  const offen = ziel - vergeben;
  if (offen > 0) {
    reste.sort((a, b) => (b.rest !== a.rest ? b.rest - a.rest : a.i - b.i));
    for (let k = 0; k < offen && k < n; k++) aus[reste[k].i]++;
  }
  return aus;
}

/** Größter-Rest-Verfahren mit harten Obergrenzen je Teil (summenerhaltend, deterministisch). Gibt null zurück, falls Summe(caps) < gesamt. */
export function verteileMitObergrenze(gesamt, gewichte, caps) {
  const n = gewichte.length;
  const aus = new Array(n).fill(0);
  const ziel = Math.floor(gesamt);
  if (!n || !(typeof gesamt === "number") || !Number.isFinite(gesamt) || ziel <= 0) return aus;
  const capSum = caps.reduce((a, b) => a + (b > 0 ? b : 0), 0);
  if (capSum < ziel) return null;
  const aktiv = new Array(n).fill(true);
  let rest = ziel;
  for (let runde = 0; runde < n && rest > 0; runde++) {
    const idx = [];
    const gw = [];
    for (let i = 0; i < n; i++) {
      if (aktiv[i] && caps[i] > 0) { idx.push(i); gw.push(gewichte[i] > 0 ? gewichte[i] : 0); }
    }
    if (!idx.length) return null;
    const gwSum = gw.reduce((a, b) => a + b, 0);
    const teil = verteileGanzzahlig(rest, gwSum > 0 ? gw : gw.map(() => 1));
    let gekappt = false;
    for (let j = 0; j < idx.length; j++) {
      const i = idx[j];
      if (teil[j] > caps[i]) {
        aus[i] = caps[i];
        rest -= caps[i];
        aktiv[i] = false;
        gekappt = true;
      }
    }
    if (!gekappt) {
      for (let j = 0; j < idx.length; j++) aus[idx[j]] = teil[j];
      rest = 0;
      break;
    }
  }
  return rest === 0 ? aus : null;
}

/** Indexiert ein Array nach `personId` (O(N) statt O(K·N)). */
function indexiereListeNachPerson(liste, feld = "personId") {
  const map = new Map();
  if (!Array.isArray(liste)) return map;
  for (const item of liste) {
    if (!item || typeof item !== "object" || item[feld] === undefined || item[feld] === null) continue;
    const pid = String(item[feld]);
    let arr = map.get(pid);
    if (!arr) { arr = []; map.set(pid, arr); }
    arr.push(item);
  }
  return map;
}

/** Indexiert ein Objekt mit „personId|datum“-Schlüsseln nach `personId` (O(N) statt O(K·N)). */
function indexiereTabelleNachPerson(obj) {
  const map = new Map();
  if (!istObjekt(obj)) return map;
  for (const k of Object.keys(obj)) {
    const pid = personAusSchluessel(k);
    if (pid === null) continue;
    let arr = map.get(pid);
    if (!arr) { arr = []; map.set(pid, arr); }
    arr.push([k, obj[k]]);
  }
  return map;
}

/** Bestimmt die einzelne betroffene Personenkennung einer aktiven Vorgabe, oder null (wenn sie mehrere Personen / Einheiten betrifft). */
function vorgabeEinzelPerson(v) {
  if (!istObjekt(v)) return null;
  if (v.regelart === "verteilungsregel" || v.regelart === "wunschregel" || v.regelart === "paarregel" || v.regelart === "besetzungsregel" || v.regelart === "grenzregel") {
    return null;
  }
  if (v.personId !== undefined && v.personId !== null && v.personId !== "") return String(v.personId);
  const g = v.giltFuer;
  if (istObjekt(g)) {
    if (g.art === "person" && g.id !== undefined && g.id !== null && g.id !== "") return String(g.id);
    if (Array.isArray(g.personIds) && g.personIds.length === 1 && g.personIds[0] !== undefined && g.personIds[0] !== null) return String(g.personIds[0]);
  }
  if (Array.isArray(v.personIds) && v.personIds.length === 1 && v.personIds[0] !== undefined && v.personIds[0] !== null) return String(v.personIds[0]);
  return null;
}

/** Prüft, ob das Rotationsmodul aktive Zuordnungen/Züge trägt (echtes `m.rotationen` + Alt-Fixtures). */
function rotationAktiv(m, startTag, endTag) {
  if (m && m.einstellungen && istObjekt(m.einstellungen.module) && m.einstellungen.module.rotation === true) return true;
  if (m && istObjekt(m.rotation)) {
    if (Array.isArray(m.rotation.einsaetze) && m.rotation.einsaetze.length > 0) return true;
    if (Array.isArray(m.rotation.zuege) && m.rotation.zuege.length > 0) return true;
  }
  if (rotationHatAktiveZuordnung(m, startTag, endTag)) return true;
  return false;
}

/** Prüft, ob `einsatzbereiche` Einträge im Fenster `[von, bis]` enthält, und sammelt sie. Null bei ungültiger Struktur. */
function tageszuordnungenImFenster(m, von, bis) {
  if (!m || m.einsatzbereiche === undefined || m.einsatzbereiche === null) return [];
  if (!istObjekt(m.einsatzbereiche)) return null;
  const treffer = [];
  const keys = Object.keys(m.einsatzbereiche);
  for (let i = 0; i < keys.length; i++) {
    const k = keys[i];
    if (k.length > 11 && k.charCodeAt(k.length - 11) === 124) {
      const d = k.slice(-10);
      if (d >= von && d <= bis) treffer.push([k, m.einsatzbereiche[k]]);
    }
  }
  return treffer;
}

/**
 * Prüft fail-closed, ob `m` deterministisch und entkoppelt nach Einheiten
 * zerlegt werden darf. Gibt `null` zurück, wenn der monolithische Lauf genutzt
 * werden muss.
 * @param {any} m
 * @param {string} ym
 * @param {string[]} tage
 * @param {any} opt
 * @param {any[]} angeboten
 * @param {number} standardGrenze
 */
export function einheitenPartitionPruefen(m, ym, tage, opt, angeboten, standardGrenze) {
  if (!opt || opt._ohnePartition === true || opt.einheitenPartition === false) return null;
  const erzwungen = opt.einheitenPartition === true;
  if (!erzwungen) {
    if (m.personen.length < PLANER_PARTITION_SCHWELLE) return null;
    if (opt.aufwand !== undefined && opt.aufwand < standardGrenze) return null;
  }
  if (!Array.isArray(angeboten) || !angeboten.length) return null;
  if (!m || !istObjekt(m.einstellungen)) return null; // fail-closed: fehlende/ungültige Einstellungen → monolithisch
  if (angeboten.some((da) => da && da.posten)) return null;
  if (rotationAktiv(m, tage[0], tage[tage.length - 1])) return null;
  const startTag = tage[0];
  const endTag = tage[tage.length - 1];
  const ebVon = opt.einsatzFenster && typeof opt.einsatzFenster.von === "string" && opt.einsatzFenster.von < startTag ? opt.einsatzFenster.von : startTag;
  const ebBis = opt.einsatzFenster && typeof opt.einsatzFenster.bis === "string" && opt.einsatzFenster.bis > endTag ? opt.einsatzFenster.bis : endTag;
  const ebEintraege = tageszuordnungenImFenster(m, ebVon, ebBis);
  if (ebEintraege === null) return null; // unlesbare einsatzbereiche → monolithisch (fail-closed)
  const ebAktiv = ebEintraege.length > 0;

  /* Aktive Vorgaben: nur eindeutig personenbezogene Regeln bleiben sauber innerhalb einer Einheit. */
  const vorgabenAktiv = aktiveVorgaben(m.vorgaben);
  const vorgabenNachPerson = new Map();
  for (const v of vorgabenAktiv) {
    const pid = vorgabeEinzelPerson(v);
    if (pid === null) return null;
    let arr = vorgabenNachPerson.get(pid);
    if (!arr) { arr = []; vorgabenNachPerson.set(pid, arr); }
    arr.push(v);
  }

  const einheiten = bereichsEinheiten(m);
  if (einheiten.length < 2) return null;
  const eMap = new Map();
  einheiten.forEach((e, idx) => {
    eMap.set(String(e.id), { einheit: e, einheiten: [e], idx, personen: [], aktiv: 0, quals: new Map() });
  });

  const personHomeEid = new Map();
  for (const p of m.personen) {
    if (!p || typeof p !== "object") continue;
    let eid = null;
    if (Array.isArray(p.zugehoerigkeit) && p.zugehoerigkeit.length > 0) {
      for (const z of p.zugehoerigkeit) {
        if (!istObjekt(z)) return null; // fehlerhafte Zugehörigkeit → monolithisch (fail-closed)
        if (typeof z.ab === "string" && z.ab > startTag && z.ab <= endTag) {
          return null; // Einheitenwechsel mitten im Planungsmonat → monolithisch
        }
      }
      eid = einheitAm(p, startTag);
    } else if (p.bereich !== undefined && p.bereich !== null && p.bereich !== "") {
      eid = String(p.bereich);
    }
    const key = eid === null || eid === undefined ? null : String(eid);
    const bucket = key !== null ? eMap.get(key) : undefined;
    if (!bucket) {
      if (p.imSchichtdienst !== false) return null; // Springerpool / ohne Einheit → monolithisch (nie still weglassen)
      continue;
    }
    if (ebAktiv && p.springer === true && p.imSchichtdienst !== false) return null;
    personHomeEid.set(String(p.id), key);
    bucket.personen.push(p);
    if (p.imSchichtdienst !== false) {
      bucket.aktiv++;
      if (Array.isArray(p.qualifikationen)) {
        for (const q of p.qualifikationen) {
          const qid = typeof q === "string" ? q : (q && q.id !== undefined ? String(q.id) : null);
          if (qid) bucket.quals.set(qid, (bucket.quals.get(qid) || 0) + 1);
        }
      }
    }
  }

  let teile = [...eMap.values()].filter((t) => t.personen.length > 0 && t.aktiv > 0);
  if (teile.length < 2) return null;

  const einigeEinheitenBedarf = teile.some((t) => einheitHatBedarf(m, t.einheit.id));
  const alleEinheitenBedarf = teile.every((t) => einheitHatBedarf(m, t.einheit.id));
  if (einigeEinheitenBedarf && !alleEinheitenBedarf) return null; // Teilweiser Einheitenbedarf → monolithisch

  /* Bei Tageszuordnungen (`einsatzbereiche`) im Fenster: statt Totalrückfall auf monolithisch
     entkoppelte Zusammenhangskomponenten (Union-Find) bilden — fail-closed, nur bei vollständigem
     Einheitenbedarf und ohne unbekannte Personen-/Einheitenverweise. */
  if (ebAktiv) {
    if (!alleEinheitenBedarf) return null;
    const teileByEid = new Map(teile.map((t, i) => [String(t.einheit.id), i]));
    const parent = teile.map((_, i) => i);
    const find = (i) => {
      let r = i;
      while (parent[r] !== r) r = parent[r];
      let c = i;
      while (parent[c] !== r) { const nx = parent[c]; parent[c] = r; c = nx; }
      return r;
    };
    const unite = (a, b) => {
      const ra = find(a), rb = find(b);
      if (ra !== rb) { if (ra < rb) parent[rb] = ra; else parent[ra] = rb; }
    };
    for (let i = 0; i < ebEintraege.length; i++) {
      const [k, ziel] = ebEintraege[i];
      const pid = personAusSchluessel(k);
      if (pid === null || typeof ziel !== "string" || !ziel) return null;
      const homeEid = personHomeEid.get(pid);
      if (homeEid === undefined) return null;
      const ia = teileByEid.get(homeEid);
      const ib = teileByEid.get(ziel);
      if (ia === undefined || ib === undefined) return null;
      unite(ia, ib);
    }
    const kompMap = new Map();
    for (let i = 0; i < teile.length; i++) {
      const r = find(i);
      let komp = kompMap.get(r);
      if (!komp) { komp = []; kompMap.set(r, komp); }
      komp.push(teile[i]);
    }
    if (kompMap.size < 2) return null; // eine einzige Komponente → monolithisch (fail-closed)
    teile = [...kompMap.values()].map((gruppe) => {
      gruppe.sort((a, b) => a.idx - b.idx);
      const personen = [];
      const einheitenKomp = [];
      const quals = new Map();
      let aktiv = 0;
      for (const g of gruppe) {
        einheitenKomp.push(g.einheit);
        for (const p of g.personen) personen.push(p);
        aktiv += g.aktiv;
        for (const [qid, cnt] of g.quals) quals.set(qid, (quals.get(qid) || 0) + cnt);
      }
      return { einheit: einheitenKomp[0], einheiten: einheitenKomp, idx: gruppe[0].idx, personen, aktiv, quals };
    });
    teile.sort((a, b) => a.idx - b.idx);
  }
  const aktivGewichte = teile.map((t) => t.aktiv);

  /* Bedarfsanteil je Teilplanung und Dienstart vorberechnen. */
  const dienstartenJeTeil = teile.map(() => new Map());
  for (const da of angeboten) {
    const mitEigenemBedarf = alleEinheitenBedarf && teile.every((t) => (t.einheiten || [t.einheit]).every((e) => istObjekt(e.bedarf && e.bedarf[da.id])));
    /** @type {any[]} */
    const mindestJeTeil = teile.map((t) => {
      if (!mitEigenemBedarf) return {};
      const es = t.einheiten || [t.einheit];
      if (es.length === 1) return { ...es[0].bedarf[da.id] };
      const sum = { mo_do: 0, fr: 0, sa: 0, so: 0 };
      for (const e of es) {
        for (const f of FELDER) {
          const w = e.bedarf[da.id][f];
          sum[f] += typeof w === "number" && Number.isInteger(w) && w > 0 ? w : 0;
        }
      }
      return sum;
    });
    if (!mitEigenemBedarf) {
      if (ebAktiv) return null; // Multi-Einheiten-Komponente braucht vollständigen eigenen Bedarf (fail-closed)
      if (!istObjekt(da.mindest)) return null; // fehlender/ungültiger Bedarf → monolithisch (fail-closed)
      for (const f of FELDER) {
        const w = da.mindest[f];
        if (typeof w !== "number" || !Number.isInteger(w) || w < 0) return null; // ungültiger Bedarf → monolithisch (fail-closed)
        const anteile = verteileGanzzahlig(w, aktivGewichte);
        for (let i = 0; i < teile.length; i++) mindestJeTeil[i][f] = anteile[i];
      }
    }
    /** @type {any[]} */
    const qualJeTeil = teile.map(() => null);
    if (da.mindestQual !== undefined && da.mindestQual !== null && !istObjekt(da.mindestQual)) return null;
    if (istObjekt(da.mindestQual)) {
      const maxMindestJeTeil = teile.map((_, i) => {
        let mMin = Infinity;
        for (const f of FELDER) {
          const w = mindestJeTeil[i][f];
          if (typeof w === "number" && Number.isInteger(w) && w >= 0) mMin = Math.min(mMin, w);
        }
        return Number.isFinite(mMin) ? mMin : Infinity;
      });
      const gesMaxMindest = maxMindestJeTeil.reduce((a, b) => a + b, 0);
      for (let i = 0; i < teile.length; i++) qualJeTeil[i] = {};
      for (const qid of Object.keys(da.mindestQual)) {
        const rawNeed = da.mindestQual[qid];
        if (rawNeed === undefined || rawNeed === null || rawNeed === 0) continue;
        if (typeof rawNeed !== "number" || !Number.isInteger(rawNeed) || rawNeed < 0) return null; // fail-closed: ungültige Qualifikationsvorgabe → monolithisch
        const need = rawNeed;
        const qGewichte = teile.map((t) => {
          let c = 0;
          for (const p of t.personen) if (p.imSchichtdienst !== false && qualGueltig(m, p, qid)) c++;
          return c;
        });
        const qSum = qGewichte.reduce((a, b) => a + b, 0);
        const basisGew = qSum > 0 ? qGewichte : aktivGewichte;
        let anteile = verteileGanzzahlig(need, basisGew);
        const ueberKopf = anteile.some((a, i) => a > maxMindestJeTeil[i]);
        if (ueberKopf && gesMaxMindest >= need) {
          const caps = teile.map((_, i) => Math.min(qSum > 0 ? qGewichte[i] : maxMindestJeTeil[i], maxMindestJeTeil[i]));
          const neu = verteileMitObergrenze(need, basisGew, caps);
          if (!neu) return null; // Entkoppelte Aufteilung ohne Überbesetzung unmöglich → monolithisch
          anteile = neu;
        }
        /* Falls eine Teilplanung ohne Ablösung auf 100 % ihrer Qualifikationsträger angewiesen wäre,
           obwohl betriebsweit Reserve existiert, fail-closed monolithisch planen. */
        if (qSum > need && anteile.some((a, i) => a > 0 && a >= qGewichte[i])) return null;
        for (let i = 0; i < teile.length; i++) if (anteile[i] > 0) qualJeTeil[i][qid] = anteile[i];
      }
    }
    for (let i = 0; i < teile.length; i++) {
      dienstartenJeTeil[i].set(da.id, {
        ...da,
        mindest: mindestJeTeil[i],
        ...(qualJeTeil[i] ? { mindestQual: qualJeTeil[i] } : {}),
      });
    }
  }

  return {
    teile,
    alleEinheitenBedarf,
    ebAktiv,
    dienstartenJeTeil,
    abwNachPerson: indexiereListeNachPerson(m.abwesenheiten, "personId"),
    abwTabNachPerson: indexiereTabelleNachPerson(m.abweichungen),
    anhNachPerson: indexiereTabelleNachPerson(m.angeheftet),
    ebTabNachPerson: ebAktiv ? indexiereTabelleNachPerson(m.einsatzbereiche) : null,
    wunschNachPerson: indexiereListeNachPerson(m.wuensche, "personId"),
    einspNachPerson: indexiereListeNachPerson(m.einspruenge, "personId"),
    vorgabenNachPerson,
  };
}

/** Baut den isolierten Teil-Betrieb für Einheit bzw. Zusammenhangskomponente `idx`. */
export function teilBetriebBauen(m, part, idx) {
  const t = part.teile[idx];
  const pIds = new Set(t.personen.map((p) => String(p.id)));
  const daMap = part.dienstartenJeTeil[idx];
  const aus = (indexMap) => {
    const res = [];
    for (const pid of pIds) {
      const arr = indexMap.get(pid);
      if (arr) for (const x of arr) res.push(x);
    }
    return res;
  };
  const ausTabelle = (indexMap, erlaubtWerte = null) => {
    const obj = {};
    for (const pid of pIds) {
      const arr = indexMap.get(pid);
      if (arr) for (const [k, v] of arr) {
        if (!erlaubtWerte || erlaubtWerte.has(String(v))) obj[k] = v;
      }
    }
    return obj;
  };
  const vorgabenTeil = Array.isArray(m.vorgaben) ? aus(part.vorgabenNachPerson) : undefined;
  const einheitenKomp = t.einheiten || [t.einheit];
  if (part.ebAktiv) {
    const cUnitIds = new Set(einheitenKomp.map((e) => String(e.id)));
    return {
      ...m,
      bundesland: einheitenKomp.length === 1 ? landFuerEinheit(m, einheitenKomp[0].id) : m.bundesland,
      personen: t.personen,
      einheiten: einheitenKomp.map((e) => ({ ...e })),
      dienstarten: m.dienstarten.map((da) => (da && daMap.has(da.id) ? daMap.get(da.id) : da)),
      abwesenheiten: aus(part.abwNachPerson),
      abweichungen: ausTabelle(part.abwTabNachPerson),
      einsatzbereiche: part.ebTabNachPerson ? ausTabelle(part.ebTabNachPerson, cUnitIds) : {},
      ...(m.angeheftet ? { angeheftet: ausTabelle(part.anhNachPerson) } : {}),
      ...(Array.isArray(m.wuensche) ? { wuensche: aus(part.wunschNachPerson) } : {}),
      ...(Array.isArray(m.einspruenge) ? { einspruenge: aus(part.einspNachPerson) } : {}),
      ...(vorgabenTeil ? { vorgaben: vorgabenTeil } : {}),
    };
  }
  const einheitKopie = { ...t.einheit };
  delete einheitKopie.bedarf;
  return {
    ...m,
    bundesland: landFuerEinheit(m, t.einheit.id),
    personen: t.personen,
    einheiten: [einheitKopie],
    dienstarten: m.dienstarten.map((da) => (da && daMap.has(da.id) ? daMap.get(da.id) : da)),
    abwesenheiten: aus(part.abwNachPerson),
    abweichungen: ausTabelle(part.abwTabNachPerson),
    ...(m.angeheftet ? { angeheftet: ausTabelle(part.anhNachPerson) } : {}),
    ...(Array.isArray(m.wuensche) ? { wuensche: aus(part.wunschNachPerson) } : {}),
    ...(Array.isArray(m.einspruenge) ? { einspruenge: aus(part.einspNachPerson) } : {}),
    ...(vorgabenTeil ? { vorgaben: vorgabenTeil } : {}),
  };
}

/**
 * Führt die deterministische einheitenweise Teilplanung über `runTeil` aus und
 * vereint alle Teilergebnisse fail-closed zu einem vollständigen Planergebnis.
 * @param {any} m
 * @param {string} ym
 * @param {any} opt
 * @param {any} part
 * @param {any[]} angeboten
 * @param {number} startwert
 * @param {number} grenze
 * @param {((s: { phase: string, erledigt: number, gesamt: number }) => void) | null} melder
 * @param {(mTeil: any, optTeil: any) => any} runTeil
 * @param {number | null} [maxEinteilungen] optionale globale Obergrenze eigener Einteilungen über alle Partitionen
 *
 * Abschnittsweise Planung (PR #809, verlustfrei): Mit aktiver Obergrenze wird nie mitten in einer Einheit abgeschnitten, solange die
 * Einheit allein hineinpasst. Würde Einheit `i` die Obergrenze überschreiten und ist schon etwas gesetzt, endet der Abschnitt VOR
 * Einheit `i` (ihr Ergebnis wird verworfen, nichts davon zählt) — der nächste Vorschlag auf dem übernommenen Stand plant sie ganz.
 * Nur wenn eine Einheit allein mehr als die Obergrenze bräuchte, wird sie im Kern bei der Obergrenze geschnitten. Beides kennzeichnet
 * das Ergebnis ausdrücklich (`teilvorschlag`, `fortsetzungMoeglich`, `abschnitt`), nie still.
 */
export function planeVorschlagPartitioniert(m, ym, opt, part, angeboten, startwert, grenze, melder, runTeil, maxEinteilungen = null) {
  const n = part.teile.length;
  const gesamtGrenze = n * grenze;
  const daIndex = new Map(m.dienstarten.map((da, idx) => [da.id, idx]));
  const capAktiv = typeof maxEinteilungen === "number" && Number.isInteger(maxEinteilungen) && maxEinteilungen >= 0;
  let teileAusgefuehrt = 0;
  let gekapptGlobal = false;
  /* Abschnitt: vollständig aufgenommene Einheiten, ob eine Einheit im Kern geschnitten wurde, Einheit vor der der Abschnitt endet. */
  let einheitenGeplant = 0;
  let zerschnitten = false;
  let endeVor = null;

  /* W18B-B3: Teilergebnisse sofort streamend aggregieren, damit keine n großen r-Objekte (inkl. r.abweichungen) im Heap verbleiben. */
  const gesetzt = [];
  const abweichungen = { ...(m.abweichungen || {}) };
  const offenMap = new Map();
  const nb = new Set();
  const nipMap = new Map();
  const nachherEinheiten = part.alleEinheitenBedarf ? [] : null;
  let eiFehlt = 0, eiQuote = 0, eiNetto = 0;

  let verbrauchtGes = 0;
  let ausgeschoepftIrg = false;
  let pbGrenzeGes = 0;
  let pbVerbrauchtGes = 0;
  let pbAusgeschoepftIrg = false;
  let verbessertGes = 0;
  let getauschtGes = 0;
  let tauschAbbruch = false;
  let angeheftetGes = 0;
  let ursachenUnvollstGes = 0;

  let ungueltigRang = false;
  let gesetzSum = 0, mussSum = 0, sollSum = 0, sollNull = false;
  let quoteSum = 0, quoteVorhanden = false;
  let wunschSum = 0, wunschAlle = true, wunschVorhanden = false;
  let vertAlle = true, vertVorhanden = false, vertSum = 0;

  let kapAlle = true, kapFehltVorher = 0, kapBisSoll = 0, kapHoechstens = 0;
  let mehrAlle = true, mehrErste = null, mehrKontoGekuerzt = 0, mehrKontoUeberWarnung = 0;
  let gewichte = undefined;
  let twVorhanden = false, twBewertet = true, twVollstaendig = true, twSumme = 0;
  const twGesamt = { erfuellt: 0, nichtErfuellt: 0, nichtBewertbar: 0 };

  for (let i = 0; i < n; i++) {
    const mTeil = teilBetriebBauen(m, part, i);
    const basisErledigt = i * grenze;
    const teilMelder = melder
      ? (s) => {
          try { melder({ phase: s.phase, erledigt: basisErledigt + Math.min(grenze, Number(s.erledigt) || 0), gesamt: gesamtGrenze }); } catch { /* nur Anzeige */ }
        }
      : undefined;
    /* Jede Einheit rechnet mit der vollen Obergrenze (nie mit einem Rest): so steht fest, ob sie ganz in diesen Abschnitt passt. */
    const optTeil = { ...opt, _ohnePartition: true, einheitenPartition: false, aufwand: grenze, ...(capAktiv ? { _maxEinteilungen: maxEinteilungen } : {}), ...(teilMelder ? { fortschritt: teilMelder } : {}) };
    delete optTeil.maxEinteilungen;
    const r = runTeil(mTeil, optTeil);
    if (!r || r.status !== "ok") {
      const basisErgebnis = r && typeof r === "object"
        ? r
        : { status: "ungueltig", grund: "Teilplanung ohne Ergebnis", ym, startwert, gesetzt: [], offen: [], abweichungen: m.abweichungen || {}, rang: null, nichtBewertet: ["verteilung", "wunsch"], verteilung: null, aufwand: null, verbessert: 0 };
      return {
        ...basisErgebnis,
        aufwand: r && r.aufwand
          ? {
              grenze: gesamtGrenze,
              jeEinheit: grenze,
              verbraucht: verbrauchtGes + (Number(r.aufwand.verbraucht) || 0),
              ausgeschoepft: ausgeschoepftIrg || !!r.aufwand.ausgeschoepft,
              planbefund: {
                grenze: pbGrenzeGes + (Number(r.aufwand.planbefund?.grenze) || 0),
                verbraucht: pbVerbrauchtGes + (Number(r.aufwand.planbefund?.verbraucht) || 0),
                ausgeschoepft: pbAusgeschoepftIrg || !!r.aufwand.planbefund?.ausgeschoepft,
              },
            }
          : null,
        partition: { art: "einheiten", teile: n, personen: m.personen.length, abgebrochenBei: i },
      };
    }
    const anzahlTeil = Array.isArray(r.gesetzt) ? r.gesetzt.length : 0;
    /* Abschnittsgrenze VOR Einheit i: sie passt nicht mehr ganz hinein — ihr Ergebnis zählt nirgends (weder Einteilungen noch Rang,
       Aufwand, offene Stellen), der nächste Vorschlag plant sie ganz. */
    if (capAktiv && gesetzt.length > 0 && gesetzt.length + anzahlTeil > maxEinteilungen) {
      endeVor = i;
      gekapptGlobal = true;
      ausgeschoepftIrg = true;
      break;
    }
    teileAusgefuehrt++;
    /* Einheit allein über der Obergrenze: im Kern (oder beim Übernehmen) bei der Obergrenze geschnitten (Teilvorschlag der Einheit). */
    const ueberKappe = capAktiv && gesetzt.length + anzahlTeil > maxEinteilungen;
    const teilGeschnitten = r.teilvorschlag === true || ueberKappe;
    if (teilGeschnitten) { zerschnitten = true; gekapptGlobal = true; } else einheitenGeplant++;
    if (r.aufwand) {
      verbrauchtGes += Number(r.aufwand.verbraucht) || 0;
      if (r.aufwand.ausgeschoepft) ausgeschoepftIrg = true;
      if (r.aufwand.planbefund) {
        pbGrenzeGes += Number(r.aufwand.planbefund.grenze) || 0;
        pbVerbrauchtGes += Number(r.aufwand.planbefund.verbraucht) || 0;
        if (r.aufwand.planbefund.ausgeschoepft) pbAusgeschoepftIrg = true;
      }
    }
    verbessertGes += Number(r.verbessert) || 0;
    getauschtGes += Number(r.getauscht) || 0;
    if (r.tauschAbbruch) tauschAbbruch = true;
    angeheftetGes += Number(r.angeheftet) || 0;
    ursachenUnvollstGes += Number(r.ursachenUnvollstaendig) || 0;

    for (const g of r.gesetzt || []) {
      /* Fail-closed: mehr als die Obergrenze nimmt keine Übernahme an (der Kern hält sie bereits ein). */
      if (capAktiv && gesetzt.length >= maxEinteilungen) {
        gekapptGlobal = true;
        zerschnitten = true;
        ausgeschoepftIrg = true;
        break;
      }
      gesetzt.push(g);
      abweichungen[`${g.personId}|${g.datum}`] = g.dienstId;
    }

    let eFehlt = 0, eQuote = 0;
    for (const o of r.offen || []) {
      const k = `${o.datum}|${o.dienstId}`;
      let e = offenMap.get(k);
      if (!e) {
        e = {
          datum: o.datum,
          dienstId: o.dienstId,
          fehlt: 0,
          qualFehlt: false,
          quoteFehlt: false,
          grund: undefined,
          ursache: undefined,
          regeln: new Set(),
          vorgabenUnvollstaendig: false,
        };
        offenMap.set(k, e);
      }
      const oFehlt = Number(o.fehlt) || 0;
      e.fehlt += oFehlt;
      if (o.qualFehlt) e.qualFehlt = true;
      if (o.quoteFehlt) e.quoteFehlt = true;
      if (o.grund && (!e.grund || o.grund === "aufwand")) e.grund = o.grund;
      if (o.ursache && !e.ursache) e.ursache = o.ursache;
      if (Array.isArray(o.regeln)) for (const rg of o.regeln) e.regeln.add(rg);
      if (o.vorgabenUnvollstaendig) e.vorgabenUnvollstaendig = true;
      if (nachherEinheiten) {
        eFehlt += oFehlt;
        if (o.quoteFehlt) eQuote++;
      }
    }
    if (nachherEinheiten) {
      if (r.einheiten && r.einheiten.nachher && Array.isArray(r.einheiten.nachher.einheiten) && part.teile[i].einheiten && part.teile[i].einheiten.length > 1) {
        for (const eu of r.einheiten.nachher.einheiten) nachherEinheiten.push(eu);
        eiFehlt += Number(r.einheiten.nachher.fehlt) || 0;
        eiQuote += Number(r.einheiten.nachher.quoteFehlt) || 0;
        eiNetto += Number(r.einheiten.nachher.netto) || 0;
      } else {
        nachherEinheiten.push({ einheitId: part.teile[i].einheit.id, fehlt: eFehlt, ueber: 0, quoteFehlt: eQuote });
        eiFehlt += eFehlt;
        eiQuote += eQuote;
        eiNetto += eFehlt;
      }
    }

    const rg = r.rang;
    if (!istObjekt(rg) || typeof rg.gesetz !== "number" || !Number.isFinite(rg.gesetz) || typeof rg.muss !== "number" || !Number.isFinite(rg.muss)) {
      ungueltigRang = true;
    } else if (!ungueltigRang) {
      gesetzSum += rg.gesetz;
      mussSum += rg.muss;
      if (rg.soll === null || rg.soll === undefined || typeof rg.soll !== "number" || !Number.isFinite(rg.soll)) sollNull = true; else sollSum += rg.soll;
      if (typeof rg.quote === "number" && Number.isFinite(rg.quote)) { quoteVorhanden = true; quoteSum += rg.quote; }
      if (typeof rg.wunsch === "number" && Number.isFinite(rg.wunsch)) { wunschVorhanden = true; wunschSum += rg.wunsch; } else wunschAlle = false;
      if (typeof rg.verteilung === "number" && Number.isFinite(rg.verteilung)) { vertVorhanden = true; vertSum += rg.verteilung; } else vertAlle = false;
    }

    for (const x of r.nichtBewertet || []) nb.add(x);

    if (r.kapazitaet) {
      kapFehltVorher += Number(r.kapazitaet.fehltVorher) || 0;
      kapBisSoll += Number(r.kapazitaet.bisSoll) || 0;
      kapHoechstens += Number(r.kapazitaet.hoechstens) || 0;
    } else kapAlle = false;

    if (r.mehrarbeit) {
      if (i === 0) mehrErste = r.mehrarbeit;
      mehrKontoGekuerzt += Number(r.mehrarbeit.kontoGekuerzt) || 0;
      if (mehrErste && mehrErste.kontoArt) mehrKontoUeberWarnung += Number(r.mehrarbeit.kontoUeberWarnung) || 0;
    } else mehrAlle = false;

    if (i === 0) gewichte = r.gewichte;

    if (r.tageswunsch) {
      twVorhanden = true;
      const tw = r.tageswunsch;
      if (!tw.bewertet) twBewertet = false;
      if (!tw.vollstaendig) twVollstaendig = false;
      twSumme += Number(tw.summe) || 0;
      if (tw.gesamt) {
        twGesamt.erfuellt += Number(tw.gesamt.erfuellt) || 0;
        twGesamt.nichtErfuellt += Number(tw.gesamt.nichtErfuellt) || 0;
        twGesamt.nichtBewertbar += Number(tw.gesamt.nichtBewertbar) || 0;
      }
    }

    for (const x of r.vorgabenNichtImPlan || []) if (!nipMap.has(x.vorgabeId)) nipMap.set(x.vorgabeId, x);
    /* Eine geschnittene Einheit beendet den Abschnitt (der Rest der Einheit folgt im nächsten Vorschlag). Bei genau erreichter
       Obergrenze laufen weitere Einheiten weiter: ohne eigene Einteilung (schon vollständig) zählen sie als geplant, die erste mit
       Einteilungen beendet den Abschnitt oben vor sich. */
    if (zerschnitten) {
      ausgeschoepftIrg = true;
      break;
    }
  }
  const teilvorschlag = zerschnitten || endeVor !== null;
  const abschnitt = { einheitenGeplant, einheitenGesamt: n, einheitenOffen: n - einheitenGeplant, einteilungen: gesetzt.length };

  /* Rangvektor-Fail-Closed erst nach dem vollständigen Lauf, damit spätere status !== "ok"-Abbrüche Vorrang behalten. */
  if (ungueltigRang) {
    return {
      status: "ungueltig",
      grund: "Rangvektor einer Teilplanung ungültig",
      ym,
      startwert,
      gesetzt: [],
      offen: [],
      abweichungen: m.abweichungen || {},
      rang: null,
      nichtBewertet: ["verteilung", "wunsch"],
      verteilung: null,
      partition: { art: "einheiten", teile: n, personen: m.personen.length, ...(gekapptGlobal ? { gekappt: true } : {}) },
      aufwand: {
        grenze: gesamtGrenze,
        jeEinheit: grenze,
        verbraucht: verbrauchtGes,
        ausgeschoepft: ausgeschoepftIrg || pbAusgeschoepftIrg,
        planbefund: { grenze: pbGrenzeGes, verbraucht: pbVerbrauchtGes, ausgeschoepft: pbAusgeschoepftIrg },
      },
      verbessert: 0,
      ...(capAktiv ? { teilvorschlag: false, fortsetzungMoeglich: false, abschnitt: { ...abschnitt, einteilungen: 0 } } : {}),
    };
  }

  /* Einteilungen deterministisch sortieren. */
  gesetzt.sort((a, b) => (a.datum < b.datum ? -1 : a.datum > b.datum ? 1 : 0)
    || ((daIndex.get(a.dienstId) ?? 0) - (daIndex.get(b.dienstId) ?? 0))
    || (String(a.personId) < String(b.personId) ? -1 : String(a.personId) > String(b.personId) ? 1 : 0));

  /* Offene Stellen deterministisch sortieren. */
  const offen = [...offenMap.values()]
    .sort((a, b) => (a.datum < b.datum ? -1 : a.datum > b.datum ? 1 : 0)
      || ((daIndex.get(a.dienstId) ?? 0) - (daIndex.get(b.dienstId) ?? 0)))
    .map((e) => ({
      datum: e.datum,
      dienstId: e.dienstId,
      fehlt: e.fehlt,
      qualFehlt: e.qualFehlt,
      ...(e.quoteFehlt ? { quoteFehlt: true } : {}),
      ...(e.grund ? { grund: e.grund } : {}),
      ...(!e.grund && e.ursache ? { ursache: e.ursache, regeln: [...e.regeln].sort() } : {}),
      ...(e.vorgabenUnvollstaendig ? { vorgabenUnvollstaendig: true } : {}),
    }));

  const besetzungLuecke = offen.reduce((s, o) => s + o.fehlt + (o.qualFehlt ? 1 : 0), 0);
  const rang = {
    gesetz: gesetzSum,
    besetzung: besetzungLuecke,
    ...(quoteVorhanden ? { quote: quoteSum } : {}),
    muss: mussSum,
    soll: sollNull ? null : sollSum,
    verteilung: vertVorhanden && vertAlle ? vertSum : null,
    wunsch: wunschVorhanden && wunschAlle ? wunschSum : null,
    stabilitaet: gesetzt.length,
  };

  /* nichtBewertet: Stufe gilt nur dann als bewertet, wenn sie in jeder Teilplanung bewertet war. */
  if (rang.verteilung === null) nb.add("verteilung");
  if (rang.wunsch === null) nb.add("wunsch");

  /* Kapazität aggregieren (nur wenn in jeder ausgeführten Teilplanung berechnet). */
  const kapazitaet = kapAlle && teileAusgefuehrt > 0
    ? { fehltVorher: kapFehltVorher, bisSoll: kapBisSoll, hoechstens: kapHoechstens }
    : (n === 0 ? { fehltVorher: 0, bisSoll: 0, hoechstens: 0 } : null);

  /* Mehrarbeit aggregieren (Summen, ohne Personenbezug). */
  const mehrarbeit = mehrAlle && mehrErste
    ? {
        dienste: mehrErste.dienste,
        quelle: mehrErste.quelle,
        kontoGrenze: mehrErste.kontoGrenze,
        kontoGekuerzt: mehrKontoGekuerzt,
        ...(mehrErste.kontoArt ? {
          kontoArt: mehrErste.kontoArt,
          kontoWarnschwelle: mehrErste.kontoWarnschwelle,
          kontoUeberWarnung: mehrKontoUeberWarnung,
        } : {}),
      }
    : null;

  /* Einheitenkonto (falls die Elternplanung mit Einheitenbedarf lief). */
  const einheiten = nachherEinheiten
    ? { nachher: { fehlt: eiFehlt, ueber: 0, quoteFehlt: eiQuote, springerOhneZuordnung: 0, netto: eiNetto, einheiten: nachherEinheiten } }
    : null;

  /* Tageswünsche aggregieren, falls in mindestens einer Teilplanung vorhanden. */
  const tageswunsch = twVorhanden
    ? { bewertet: twBewertet, vollstaendig: twVollstaendig, summe: twSumme, gesamt: twGesamt }
    : null;

  /* `vorgabenNichtImPlan` (eindeutig nach vorgabeId). */
  const vorgabenNichtImPlan = [...nipMap.values()].sort((a, b) => (a.vorgabeId < b.vorgabeId ? -1 : a.vorgabeId > b.vorgabeId ? 1 : 0));

  /* Suppress unused lint for `angeboten` / `hat` if needed cleanly. */
  void angeboten; void hat;

  return {
    status: "ok",
    grund: null,
    ym,
    startwert,
    gesetzt,
    offen,
    ursachenUnvollstaendig: ursachenUnvollstGes,
    angeheftet: angeheftetGes,
    abweichungen,
    rang,
    nichtBewertet: [...nb],
    verteilung: null,
    ...(tageswunsch ? { tageswunsch } : {}),
    ...(getauschtGes ? { getauscht: getauschtGes } : {}),
    ...(tauschAbbruch ? { tauschAbbruch: "rechenaufwand" } : {}),
    ...(vorgabenNichtImPlan.length ? { vorgabenNichtImPlan } : {}),
    ...(kapazitaet ? { kapazitaet } : {}),
    ...(mehrarbeit ? { mehrarbeit } : {}),
    ...(einheiten ? { einheiten } : {}),
    ...(gewichte ? { gewichte } : {}),
    partition: { art: "einheiten", teile: n, personen: m.personen.length, ...(gekapptGlobal ? { gekappt: true } : {}), ...(endeVor !== null ? { abschnittEndeVor: endeVor } : {}) },
    aufwand: {
      grenze: gesamtGrenze,
      jeEinheit: grenze,
      verbraucht: verbrauchtGes,
      ausgeschoepft: ausgeschoepftIrg || pbAusgeschoepftIrg,
      planbefund: { grenze: pbGrenzeGes, verbraucht: pbVerbrauchtGes, ausgeschoepft: pbAusgeschoepftIrg },
    },
    verbessert: verbessertGes,
    /* Abschnittsweise Planung: ausdrücklich, nie still. `fortsetzungMoeglich`: nach der Übernahme plant der nächste Vorschlag den Rest. */
    /* Ohne Obergrenze (direkter Aufruf) fehlen die Felder: das Ergebnis bleibt byteweise wie bisher (goldene Prüfsummen). */
    ...(capAktiv || teilvorschlag ? { teilvorschlag, fortsetzungMoeglich: teilvorschlag, abschnitt } : {}),
  };
}
