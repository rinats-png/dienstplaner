# Kontingentprüfung · technische Grenzen

Das Modul `werkzeug/kontingent/api-wechsel.mjs` wertet lokale Messwerte aus. Die Standardprüfung führt keinen Wechsel durch. Ohne ausdrücklich angegebenen Adapter startet das Werkzeug weder eine externe Abfrage noch einen Wechsel. Es gibt keine automatische Beauftragung oder Kostenfreigabe.

Eine einzelne Auslastungsmessung belegt keine Erschöpfung zusätzlicher Kontingente. Fehlende, mehrdeutige oder veraltete Signale reichen nicht zur Freigabe. Bei fehlerhaften Buchdaten, offenen Sperren oder einem fehlgeschlagenen Wechsel gelten die Abbruchbedingungen des Moduls.

Signaldateien, Zustandsdateien und Messwerte unter derselben Benutzerkennung bilden keine eigenständige Vertrauensgrenze. Ein Prozess mit denselben Rechten kann sie verändern. Eine bestandene Prüfung mit Attrappen belegt nur das Verhalten der Auswertung und der Sperren.
