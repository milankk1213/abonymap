# Abony Street Explorer

## Fájlok
- build_data.py – OSM letöltés (Overpass), data/network.json készítése
- solver.py – útvonal-optimalizáló (Python + NetworkX; a böngészőben Pyodide futtatja)
- worker.js, index.html, app.js – térképes felület, GPS, mentés
- test_solver.py – az optimalizáló tesztje

## Telepítés és indítás (Python 3.9+)
    pip install networkx
    python build_data.py          # kötelező; földutakkal együtt: --tracks
    python test_solver.py
    python -m http.server 8000    # majd: http://localhost:8000

## Telefonon
A GPS csak HTTPS-en működik. Töltsd fel a teljes mappát (a data/ mappával együtt) GitHub Pages-re
(repo → Settings → Pages → Deploy from branch), és nyisd meg a kapott címet.

## Használat
1. Kezdőpont → koppints a térképre. 2. Várd meg a tervet (vastag kék: a következő szakaszok).
3. START, majd STOP / FOLYTATÁS. Letérés esetén magától újratervez.
A Körút jelölő kikapcsolásával a végpont tetszőleges; utána nyomd meg a Tervezés gombot.
Tartsd előtérben az alkalmazást. Vezetés közben utas kezelje, és a KRESZ-táblák az elsők.

## Korlátok
- Egyirányú utcák mellett a feladat NP-nehéz: a megoldás heurisztika, a program ezt kiírja.
- A kanyarodási tilalmakat, időszakos korlátozásokat nem veszi figyelembe.
- A jelölés a szakasz kb. 85%-ának bejárásakor történik; ritka GPS-jelnél kimaradhat.
- Internet kell a csempékhez és a könyvtárakhoz (nincs offline mód).
- A határon átnyúló útrészek a határon belüli utolsó OSM-pontnál érnek véget.

## Licencek
Adat: © OpenStreetMap közreműködők, ODbL. Leaflet: BSD-2. NetworkX: BSD-3. Pyodide: MPL-2.0.
A nyilvános OSM csempeszerver csak mérsékelt használatra való.
