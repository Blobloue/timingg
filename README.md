# Timingg

Offline-képes, böngészős koncert-timing és setlist kezelő. Nincs buildlépés vagy külső függőség; statikus GitHub Pages webhelyként fut.

## GitHub Pages

1. Töltsd fel a repository gyökérkönyvtárának fájljait a `main` branchre.
2. A repository **Settings → Pages → Build and deployment** részében válaszd a **Deploy from a branch** lehetőséget, majd a `main` branch `/ (root)` mappáját.
3. Nyisd meg a Pages által megadott HTTPS URL-t. Az első betöltés után a statikus fájlok Service Workerrel offline is elérhetők.

Az alkalmazás időzítője az eszköz aktuális idejéhez viszonyít, a helyi böngészőtárban ment, és a kezdést a megadott IANA időzónában értelmezi (alapértelmezés a készülék időzónája). A blokk határideje a megadott időpontig tartó időt írja felül; határidő nélkül az időtartam érvényesül. Az éjfélen átnyúló határidőt a következő napra számolja.

A bal oldali **Napi naptár / Blokkok** fülekkel válthatsz az órarács és a részletes blokklista között. Az órarácsban a blokk húzásával áthelyezheted, a felső és alsó szélét húzva pedig módosíthatod a kezdését és az időtartamát; a rövid blokkok kompakt sorban is mutatják a kezdést és a végét. A lista kezdés-, vég- és időtartammezői egymással szinkronban vannak. A köztes szabad idő megmarad, ha a következő blokk külön kezdési időt kap. Nagy képernyőn az alkalmazás görgetés nélkül tölti ki a nézetet; a naptár és a hosszú blokklista saját belső görgetősávot használ. Kisebb képernyőn az aktuális jegyzet az óra alatt jelenik meg; ha éppen nincs aktív blokk, az utolsó lefutott blokk jegyzete marad elérhető. Telefonon a panelek egymás alá rendeződnek.

## Szöveges formátum

```text
Nap: Nyári fesztivál — szombat
Dátum: 2026-06-20
Kezdés: 18:00
Időzóna: Europe/Budapest
Piros jelzés: 5 perc

Blokk neve | Kezdés | Vége | Jegyzet
Kapunyitás | 17:30 | 18:00 | Kapunyitás előkészítése
Első produkció | 18:00 | 18:45 | Gitár a bal oldalon
```

Időtartományos sorok akkor is importálhatók, ha az időket elválasztó gondolatjel körül vannak szóközök, és a blokk neve kettőspont után áll, például `14:00 – 15:00: Bazski`. A sor végén lévő zárójeles megjegyzés a blokk jegyzetébe kerül. Továbbra is használható az exportált `Blokk neve | Kezdés | Vége | Jegyzet` forma, valamint az egyszerűbb `10:10-12:05 Zenekar beállás` és `18:30 - Első zenekar (45 min)` sor is. A kezdés, vég és időtartam egymással szinkronban van; ha két blokk között szünet van, azt az időpontok közötti résként kezeli, éjfél után pedig a következő napra folytatja.

Az import nem hagy ki csendben egy fel nem ismert sort, és nem talál ki végidőt a hiányzó utolsó blokkhoz: sorszámmal jelzi a problémát, és az importot megszakítja, hogy ne készüljön hibás timing.

A megosztási link a teljes timingot a `#timing=` URL-fragmentumban viszi át, így a statikus oldal címén túl nincs szükség szerverre. A link birtokosa hozzáfér a belefoglalt timinghoz; ne tegyél bele bizalmas jegyzetet.

A fájlok módosítása önmagában nem tölti fel őket GitHubra: a frissítéseket commitolni és pusholni kell. Az első feltöltés után a GitHub Pages automatikusan publikálja a kiválasztott branch változásait.
