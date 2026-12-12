# Timingg

Offline-képes, böngészős koncert-timing és setlist kezelő. Nincs buildlépés vagy külső függőség; statikus GitHub Pages webhelyként fut.

## GitHub Pages

1. Töltsd fel a repository gyökérkönyvtárának fájljait a `main` branchre.
2. A repository **Settings → Pages → Build and deployment** részében válaszd a **Deploy from a branch** lehetőséget, majd a `main` branch `/ (root)` mappáját.
3. Nyisd meg a Pages által megadott HTTPS URL-t. Az első betöltés után a statikus fájlok Service Workerrel offline is elérhetők.

Az alkalmazás időzítője az eszköz aktuális idejéhez viszonyít, a helyi böngészőtárban ment, és a kezdést a megadott IANA időzónában értelmezi (alapértelmezés a készülék időzónája). A blokk határideje a megadott időpontig tartó időt írja felül; határidő nélkül az időtartam érvényesül. Az éjfélen átnyúló határidőt a következő napra számolja.

Az óra **Eltelt** és **Összidő** mezője az aktuális blokkra, várakozáskor pedig az adott szünetre vonatkozik. Az első blokk előtti szünet a napi kezdési időponttól számít; a további szünetek az előző blokk végétől. A várakozási progress sáv szürke, amíg a szünet kétharmada el nem telik, majd figyelmeztető színre vált. A timing végén a lezárt állapot és az „A timing véget ért” felirat látható marad.

A bal oldali **Beállítások** sor összecsukható, így több hely marad a **Lista** és a **Naptár** nézetnek. A fülekkel válthatsz a napi órarács és a setlist között. Az órarácsban a blokk húzásával áthelyezheted, a felső és alsó szélét húzva pedig módosíthatod a kezdését és az időtartamát; dupla kattintással a blokk időmezőire ugorhatsz. A zárolás feloldásakor a Lista szerkeszthető blokkmezőkre vált, a sorok húzásával pedig átrendezheted a műsort. Zárolt állapotban a naptárblokkok méretező fogantyúi is eltűnnek. A naptárban a blokk magassága a tényleges időtartamot követi, rövid blokkoknál a cím a blokk alá is kilóghat. A Lista sorai kiemelik a kezdést és a végét; az aktuális blokk keretet kap, a már lefutottak szürkévé válnak. A nem egymásra illeszkedő blokkok közötti szünetet automatikusan vékony, szürke elválasztó jelöli, külön blokk vagy kategória nélkül. A kezdő- vagy végidő módosításakor a másik időpont változatlan marad, az időtartam pedig automatikusan a különbséghez igazodik. A jegyzetikon zöld körvonala jelzi, ha már van jegyzet; a jobb oldali aktuális és következő jegyzetkártya dupla kattintással szerkeszthető. Szünetben az utolsó lefutott blokk jegyzete marad aktuálisként elérhető. Kisebb képernyőn az aktuális jegyzet az óra alatt jelenik meg, rövid, görgetés nélküli előnézetként. Az időpontoknál a négy számjegyet egyben beírhatod (például `1430` → `14:30`), a dátumnál pedig nyolc számjeggyel írhatod felül a dátumot (`20261211` → `2026-12-11`). A számmezőkben a kurzor pozíciójától felülírhatod a meglévő számjegyeket; a mező végére kattintva a kurzor az elejére ugrik. A beállított piros jelzés idején a visszaszámláló a következő blokk kezdése előtt is pirosra vált. A középső óra felső sorában az eseménynév a dátum mellett jelenik meg. A középső panel nagyítása csak az órát teszi teljes képernyőssé, jegyzetek nélkül; ilyenkor az aktuális blokk előrehaladását szélesebb, vastagabb sáv jelzi. A képernyő ébren tartása és a rezgés kapcsolója csak támogatott böngészőben használható. Nagy képernyőn az alkalmazás görgetés nélkül tölti ki a nézetet; a naptár és a hosszú lista saját belső görgetősávot használ. Telefonon a panelek egymás alá rendeződnek.

A jegyzetmezők gépelés közben automatikusan magasodnak; a hosszú jegyzetek a saját kártyájukon belül görgethetők. Kis nézetben szünet alatt az óra alatti kártya a következő blokkot mutatja. Ha a böngésző nem támogat egy kapcsolót vagy megtagadja a funkciót, az alkalmazás rövid értesítést jelenít meg.

A naptárban az egyes blokkok kezdése és vége független a többi blokktól, ezért egy blokk áthelyezése nem tolja el a többieket. Üres területen húzva több blokk is kijelölhető, majd együtt mozgatható.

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

Időtartományos sorok akkor is importálhatók, ha az időket elválasztó gondolatjel körül vannak szóközök, és a blokk neve kettőspont után áll, például `14:00 – 15:00: Bazski`. A sor végi zárójeles megjegyzés szóközzel vagy anélkül is a blokk jegyzetébe kerül, például `13:30 érkezés(áram, pult, dj dobogó)`. Továbbra is használható az exportált `Blokk neve | Kezdés | Vége | Jegyzet` forma, valamint az egyszerűbb `10:10-12:05 Zenekar beállás` és `18:30 - Első zenekar (45 min)` sor is. A kezdés, vég és időtartam egymással szinkronban van; ha két blokk között szünet van, azt az időpontok közötti résként kezeli, éjfél után pedig a következő napra folytatja.

Az import nem hagy ki csendben egy fel nem ismert sort, és nem talál ki végidőt a hiányzó utolsó blokkhoz: sorszámmal jelzi a problémát, és az importot megszakítja, hogy ne készüljön hibás timing.

A megosztási link a teljes timingot a `#timing=` URL-fragmentumban viszi át, így a statikus oldal címén túl nincs szükség szerverre. A link birtokosa hozzáfér a belefoglalt timinghoz; ne tegyél bele bizalmas jegyzetet.

A timing helyben automatikusan mentődik ebben a böngészőben. Az **Új timing** gomb megerősítést kér, mielőtt lecseréli az aktuális timingot; ha meg akarod tartani, előtte exportáld szövegként vagy készíts megosztási linket.

A fájlok módosítása önmagában nem tölti fel őket GitHubra: a frissítéseket commitolni és pusholni kell. Az első feltöltés után a GitHub Pages automatikusan publikálja a kiválasztott branch változásait.
