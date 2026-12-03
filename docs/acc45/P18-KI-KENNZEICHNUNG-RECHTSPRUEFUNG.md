# P18 – Kennzeichnung der CENTRIC-Mitwirkung (Vorlage für die Rechtsprüfung)

Stand 2026-12-03. Grundlage: ENTSCHEIDUNG-ABSCHLUSS-2026-12-03 §4 („KI-/Algorithmus-Kennzeichnung nur bei tatsächlicher
Mitwirkung (Form für die Rechtsprüfung vorbereiten)“), P18-SCHNITT MITTEILUNG-E-2 (8a: externe Bestätigung offen),
H-32 (BetrVG, KI-VO, DSFA). Dieses Dokument ist eine Vorlage, keine Rechtsauskunft. Bis zur Freigabe wird kein Hinweis
ausgegeben.

## 1. Was als Mitwirkung gilt

Mitwirkung liegt nur vor, wenn eine veröffentlichte Zelle aus einem Vorschlag von CENTRIC stammt, den ein Mensch
übernommen hat:

| Herkunft der Entwurfszelle (`entwurfAbweichungen[k].herkunft`) | Mitwirkung |
|---|---|
| `mensch` (von Hand gesetzt, auch nach Ansicht eines Vorschlags) | nein |
| `centric-vorschlag` (Planvorschlag übernommen) | ja |
| `centric-verbessern` (Verbessern übernommen) | ja |

Keine Mitwirkung sind:
- die Regelprüfung (Ruhezeit, Höchstarbeitszeit, Qualifikation); sie meldet nur und entscheidet nicht;
- die Besetzungsanzeige und die Lückenanzeige;
- der Sofortweg, die Zusage auf ein Einsatzangebot und die Wiederherstellung;
- die technische Migration.

Gezählt wird nur, was mit der Version tatsächlich wirksam wird: künftige Tage, Zellen des veröffentlichten Monats.
Ein Vorschlag, den die Planung danach von Hand überschreibt, gilt nicht mehr als Mitwirkung, denn die Zelle trägt dann
`mensch`.

## 2. Was technisch festgehalten wird

- Der Verlauf jeder Version `veroeffentlichung` trägt `mitwirkung` mit der Zahl der Zellen mit Mitwirkung (0 bis n).
  Er enthält keine Namen und keine Inhalte. Damit ist später nachweisbar, ob und in welchem Umfang CENTRIC an einer
  Fassung mitgewirkt hat.
- Der Hinweis in der Mitteilung ist vorbereitet. Er geht nur an Personen, die in dieser Version mindestens eine Zelle
  mit Mitwirkung haben. Ein Schalter im Code steht auf AUS (`MITWIRKUNG_HINWEIS_AUSGEBEN = false`) und wird erst nach
  der Freigabe umgestellt.

## 3. Wortlaut zur Prüfung

Variante A (heute im Code, `HINWEIS_MITWIRKUNG`):
> Bei der Erstellung dieses Plans hat CENTRIC unterstützt; verantwortlich für die Veröffentlichung ist die
> veröffentlichende Person.

Variante B (genauer, auf die eigene Zeile bezogen):
> Einzelne Dienste in deinem Plan beruhen auf einem Vorschlag von CENTRIC, den die Planung geprüft und übernommen hat.
> Die Entscheidung trifft die Planung.

Variante C (mit Verweis auf Auskunft):
> Bei einigen deiner Dienste hat die Planung einen Vorschlag von CENTRIC übernommen. Welche das sind, kannst du in deinem
> Dienstplan einsehen oder bei der Planung erfragen.

## 4. Fragen an die Rechtsprüfung

1. Reicht eine Kennzeichnung je Person und Version, oder braucht es eine Kennzeichnung je Zelle in der Planansicht?
2. Ist „CENTRIC“ als Bezeichnung ausreichend, oder muss „automatisierte Planungsunterstützung“ bzw. „KI“ ausdrücklich
   genannt werden (KI-VO, Transparenz; Art. 22 DSGVO ist mangels ausschließlich automatisierter Entscheidung nach
   unserem Verständnis nicht berührt)?
3. Muss der Betriebsrat, Personalrat oder die MAV den Wortlaut mitbestimmen (BetrVG § 87 Abs. 1 Nr. 6)? Gehört der
   Hinweis in die Vereinbarung, die im Mitbestimmungsnachweis (A-4) erfasst wird?
4. Wie lange ist die Zahl `mitwirkung` im Verlauf aufzubewahren? Heute gilt die Frist der Veröffentlichungshistorie.
5. Braucht es zusätzlich einen Hinweis an die veröffentlichende Person vor dem Veröffentlichen? Der Prüfdialog zeigt
   die Zahl heute nicht.

## 5. Offene Punkte

- 8a (externe Bestätigung) bleibt offen; bis dahin gibt es keine Ausgabe.
- Wenn die Prüfung eine Kennzeichnung je Zelle verlangt, gehört die Anzeige in die Planansicht (P18-10b). Das ist eine
  Oberflächenänderung, die W3/W4 betrifft.
