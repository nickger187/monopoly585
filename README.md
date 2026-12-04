# Stadtbaron 3D – Lüdenscheid-Edition

Ein 3D-Brettspiel über Grundstücke, Häuser und Mieten – mit Straßen aus Lüdenscheid.
Läuft komplett im Browser (Three.js), auch online mit Freunden.

## Spielen

- **An einem Gerät:** 2–6 Spieler, Menschen und/oder Computer, jeder wählt seinen Sitzplatz.
- **Online-Lobby:** „Neue Lobby erstellen“ → Code oder Link an Freunde schicken → Freunde treten bei → Gastgeber startet.
  Der Browser des Gastgebers führt das Spiel, die anderen verbinden sich direkt (WebRTC über PeerJS).
  Der Gastgeber muss das Fenster bis zum Spielende offen lassen.

## Lokal starten

Doppelklick auf `Start.bat` (benötigt [Node.js](https://nodejs.org)), oder:

```
node server.js
```

Dann http://localhost:8080 öffnen.

## Auf GitHub Pages veröffentlichen

1. Auf github.com ein neues **öffentliches** Repository anlegen (z. B. `stadtbaron`).
2. „Add file“ → „Upload files“ → den **Inhalt** dieses Ordners hineinziehen (alle Dateien liegen direkt in einem Ordner, ohne Unterordner) → „Commit changes“.
3. Im Repository: **Settings → Pages → Build and deployment → Source: „Deploy from a branch“**, Branch `main`, Ordner `/ (root)` → Save.
4. Nach 1–2 Minuten ist das Spiel erreichbar unter `https://DEIN-NAME.github.io/stadtbaron/`.
   Beitrittslinks sehen dann so aus: `https://DEIN-NAME.github.io/stadtbaron/?lobby=ABCDE`.

## Hinweise

- Online-Spiele brauchen eine Internetverbindung; die Verbindungsvermittlung läuft über den kostenlosen PeerJS-Server.
  In sehr restriktiven Netzwerken (manche Firmen-/Schul-WLANs) kann die direkte Verbindung scheitern.
- Verliert ein Mitspieler die Verbindung, übernimmt ein Computer seine Figur.
