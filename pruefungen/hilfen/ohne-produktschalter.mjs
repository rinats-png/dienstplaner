/* Hilfe für Prüfungen, die den Zustand „Schalter AUS“ (die Vorgabe) festhalten: Beim Einbinden entfernt sie die Produktschalter
   der Lohnvorbereitung, des Tarifwechsels und des personengebundenen Selbststarts aus der Umgebung des Prozesses.

   Warum: Die Schalter werden bei jeder Anfrage aus der Umgebung gelesen. Setzt der Betrieb sie (oder ein Lauf gegen
   „Schalter an“), dürfen Prüfungen des ausgeschalteten Zustands nicht davon abhängen, was die Umgebung gerade enthält.
   Die Prüfungen des eingeschalteten Zustands setzen ihren Schalter selbst (lohnvorbereitung-http-w9, w85, w89, b3-3 …).
   Nichts wird abgeschwächt: Die Erwartungen der einbindenden Dateien bleiben unverändert. */
for (const k of [
  "CENTRIC_LOHNARTEN_EDITOR", "CENTRIC_LOHN_MEHRARBEIT_WAHL", "CENTRIC_LOHN_ZUSCHLAGSBASIS", "CENTRIC_LOHN_KLAERUNG",
  "CENTRIC_TARIFWECHSEL_ZUSTIMMUNG", "CENTRIC_SELBSTSTART_PERSONENGEBUNDEN",
]) delete process.env[k];
