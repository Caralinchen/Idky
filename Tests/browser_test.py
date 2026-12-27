"""Hört in der echten Jellyfin-Oberfläche und prüft alle Ergänzungen, am PC und in Handygröße."""
import json, os, time, urllib.parse, urllib.request
from playwright.sync_api import sync_playwright

URL = "http://localhost:8096"
os.makedirs("dist/bilder", exist_ok=True)

def call(path, body=None, token=None, method=None):
    auth = 'MediaBrowser Client="Test", Device="CI", DeviceId="ci3", Version="1"' + (f', Token="{token}"' if token else "")
    request = urllib.request.Request(f"{URL}/{path}", None if body is None else json.dumps(body).encode(), {"Authorization": auth, "Content-Type": "application/json"}, method=method)
    raw = urllib.request.urlopen(request).read()
    return json.loads(raw) if raw else None

login = call("Users/AuthenticateByName", {"Username": "hoerer", "Pw": "hoerer-nur-ci"})
token, server, me = login["AccessToken"], login["ServerId"], login["User"]["Id"]
assert not login["User"]["Policy"]["IsAdministrator"]
own = call("Hoerspiele/Einstellungen", token=token)["Own"]
call("Hoerspiele/Einstellungen", {**own, "SleepTimer": True, "Rate": 1}, token)
albums = {a["Name"]: a["Id"] for a in call(f"Items?userId={me}&recursive=true&includeItemTypes=MusicAlbum", token=token)["Items"]}
DIEB, BOOT, UHREN = albums["Krimikiste 2: Der leise Dieb"], albums["10/Das alte Boot"], albums["Folge 11: Zwei Uhren"]
started = lambda: call("Hoerspiele/Weiter", token=token)
AUDIO = "document.querySelector('.mediaPlayerAudio')"

def until(what, check, seconds=20):
    end = time.time() + seconds
    while time.time() < end:
        if result := check():
            return result
        page.wait_for_timeout(300)
    page.screenshot(path="dist/bilder/fehler.png")
    print("Konsole:", *log[-25:], sep="\n  ")
    raise SystemExit(f"Zeit abgelaufen: {what}")

def sign_in(page):
    page.goto(f"{URL}/web/")
    page.wait_for_selector("input[type=password]", state="attached", timeout=60000)
    if not page.locator("#txtManualName").is_visible():
        page.locator(".btnManual").click()
    page.fill("#txtManualName", "hoerer")
    page.fill("#txtManualPassword", "hoerer-nur-ci")
    page.keyboard.press("Enter")
    page.wait_for_function("location.hash.includes('home')", timeout=60000)
    page.wait_for_timeout(3000)

def go(hash):
    page.evaluate("h => { location.hash = h; }", hash)
    page.wait_for_timeout(1500)
    if page.locator("text=is not a function").count() or [x for x in log if "PAGEERROR" in x]:
        page.screenshot(path="dist/bilder/fehler.png")
        raise SystemExit(f"Jellyfin zeigt einen Fehler bei {hash}: {log[-10:]}")

details = lambda id: f"#/details?id={id}&serverId={server}"
song = lambda: page.evaluate(f"{AUDIO}?.src || ''")
clock = lambda: page.evaluate(f"{AUDIO}?.currentTime ?? -1")
tracks = lambda id: call(f"Hoerspiele/Folge/{id}", token=token)["Tracks"]
plays = lambda id: id.replace("-", "") in song().replace("-", "")
shot = lambda name: page.screenshot(path=f"dist/bilder/{name}.png")

with sync_playwright() as p:
    browser = p.chromium.launch(args=["--autoplay-policy=no-user-gesture-required"])
    for size, mobile in (("pc", False), ("handy", True)):
        for entry in started():
            call(f"Hoerspiele/Weiter/{entry['Album']}", token=token, method="DELETE")
        call("Hoerspiele/Einstellungen", {**call("Hoerspiele/Einstellungen", token=token)["Own"], "Rate": 1, "RewindMinutes": 1, "AutoSleep": False}, token)
        context = browser.new_context(**(p.devices["Pixel 7"] if mobile else {"viewport": {"width": 1280, "height": 800}}), locale="de-DE")
        page = context.new_page()
        log = []
        page.on("console", lambda m: log.append(m.text[:250]) if m.type in ("error", "warning") else None)
        # "reading 'Type'" ist ein Fehler von Jellyfin 12.4 selbst (remotecontrol.js, Ende der Wiedergabe am Handy).
        page.on("pageerror", lambda e: log.append(("JELLYFIN " if mobile and "reading 'Type'" in str(e) else "PAGEERROR ") + str(e)[:300]))
        # Wie ein Browser, der noch die alte config.json gespeichert hat.
        sign_in(page)
        dieb, boot, uhren = tracks(DIEB), tracks(BOOT), tracks(UHREN)

        go(details(DIEB))
        page.locator("#itemDetailPage:not(.hide) .mainDetailButtons .btnPlay:visible").first.click()
        until("Wiedergabe", lambda: plays(dieb[0]) and clock() > 1)
        go("#/queue")
        skip = page.locator("#nowPlayingPage .hsSprungKnopf:visible")
        until("Knöpfe", lambda: skip.count() == 2)
        shot(size + "-player")
        # Vor über das Stückende hinaus und wieder zurück.
        skip.nth(1).click()
        until("30 vor", lambda: plays(dieb[0]) and clock() >= 30)
        skip.nth(1).click()
        until("ins nächste Stück", lambda: plays(dieb[1]) and clock() > 5)
        skip.nth(0).click()
        until("ins vorige Stück", lambda: plays(dieb[0]) and clock() > 15)
        # Tempo bleibt auch im nächsten Stück.
        page.locator("#nowPlayingPage .hsTempoKnopf:visible").click()
        shot(size + "-tempo")
        page.locator(".hsDialog .hsWahl", has_text="1,5×").click()
        until("Tempo", lambda: page.evaluate(f"{AUDIO}.playbackRate") == 1.5)
        page.locator("#nowPlayingPage .btnNextTrack").click()
        until("Tempo im nächsten Stück", lambda: plays(dieb[1]) and clock() > 1 and page.evaluate(f"{AUDIO}.playbackRate") == 1.5)
        # Einschlaf-Timer mit vorgestellter Uhr.
        page.locator("#nowPlayingPage .hsSchlafKnopf:visible").click()
        shot(size + "-timer")
        page.locator(".hsDialog .hsWahl", has_text="15 Minuten").click()
        until("Timer läuft", lambda: "15" in page.locator("#nowPlayingPage .hsSchlafKnopf").inner_text())
        page.evaluate("() => { const real = Date.now; Date.now = () => real() + 16 * 60000; }")
        until("Timer hält an", lambda: page.evaluate(f"{AUDIO}.paused"))
        page.evaluate("() => { const fake = Date.now; Date.now = () => fake() - 16 * 60000; }")
        assert not page.locator("#nowPlayingPage .hsSchlafKnopf.hsAn").count()
        # Der Server merkt sich eine Minute früher, und auch hier geht es dort weiter.
        until("Server zurückgespult", lambda: next((s for s in started() if s["Album"] == DIEB and s["Index"] == 0), None))
        page.wait_for_timeout(1500)
        page.locator("#nowPlayingPage .btnPlayPause").click()
        until("eine Minute zurück", lambda: plays(dieb[0]) and 0 < clock() < 12)

        # Leiser werden, verlängern und nach Ablauf ohne Zurückspulen weiterhören.
        more, volume = page.locator("#nowPlayingPage .hsNoch"), lambda: page.evaluate(f"{AUDIO}.volume")
        loud, saved = volume(), page.evaluate("localStorage.getItem('volume')")
        assert not more.is_visible()
        page.locator("#nowPlayingPage .hsSchlafKnopf:visible").click()
        page.locator(".hsDialog .hsWahl", has_text="5 Minuten").first.click()
        until("Knopf Noch 15 Minuten", more.is_visible)
        shift = lambda s: page.evaluate("s => { const old = Date.now; Date.now = () => old() + s * 1000; }", s)
        shift(275)
        until("leiser", lambda: 0 < volume() < loud * .6)
        shot(size + "-noch")
        more.click()
        until("wieder laut", lambda: volume() == loud)
        assert "1" in page.locator("#nowPlayingPage .hsSchlafKnopf").inner_text()
        assert not page.evaluate(f"{AUDIO}.paused")
        shift(16 * 60)
        until("Timer hält wieder an", lambda: page.evaluate(f"{AUDIO}.paused") and volume() == loud)
        assert page.evaluate("localStorage.getItem('volume')") == saved
        here = song(), clock()
        until("Knopf nach Ablauf", more.is_visible)
        more.click()
        until("weiter ohne Zurückspulen", lambda: song() == here[0] and clock() > here[1] + .5 and "15" in page.locator("#nowPlayingPage .hsSchlafKnopf").inner_text())
        page.locator("#nowPlayingPage .hsSchlafKnopf:visible").click()
        page.locator(".hsDialog .hsWahl", has_text="Aus").click()

        # Lange Pause: 10 Sekunden zurück.
        page.evaluate(f"{AUDIO}.currentTime = 25")
        page.wait_for_timeout(1000)
        page.locator("#nowPlayingPage .btnPlayPause").click()
        until("Pause", lambda: page.evaluate(f"{AUDIO}.paused"))
        page.wait_for_timeout(500)
        shift(10 * 60)
        page.locator("#nowPlayingPage .btnPlayPause").click()
        until("nach langer Pause zurück", lambda: 14 < clock() < 22 and not page.evaluate(f"{AUDIO}.paused"))
        while not plays(dieb[1]):
            page.locator("#nowPlayingPage .btnNextTrack").click()
            page.wait_for_timeout(2000)
        page.evaluate(f"{AUDIO}.currentTime = 20")
        page.wait_for_timeout(1500)
        page.locator("#nowPlayingPage .btnStop").evaluate("x => x.click()")
        point = until("Hörstand", lambda: next((s for s in started() if s["Album"] == DIEB and s["Index"] == 1 and s["Ticks"] > 19e7), None))

        # Weiterhören auf der Startseite und auf der Folgenseite.
        go("#/home")
        card = page.locator("#indexPage:not(.hide) .hsStart .card")
        until("Startseite", lambda: card.count() == 1 and card.first.is_visible())
        page.wait_for_timeout(1500)
        page.locator(".hsStart").scroll_into_view_if_needed()
        shot(size + "-start")
        # Andere Plugins setzen später noch Zeilen ein. Unsere rückt nach, ohne Fehler zu melden.
        page.evaluate("""() => { const s = document.querySelector('.hsStart'), n = document.createElement('div'); n.className = 'verticalSection'; n.innerHTML = '<p>x</p>'; s.before(n); }""")
        page.wait_for_timeout(1500)
        # So baut das Plugin "Home Screen Sections" die Startseite: andere Namen, Reihenfolge über CSS, Ladeanzeige vorn.
        page.evaluate("""() => {
            const home = document.querySelector('.hsStart').parentNode, own = [...home.children].filter(x => !x.classList.contains('hsStart'));
            home.style.cssText = 'display:flex;flex-direction:column';
            own.forEach(x => { x.style.order = 5; });
            const add = (cls, name, order) => { const n = document.createElement('div'); n.className = 'verticalSection hssTest ' + cls; n.style.order = order; n.innerHTML = name ? `<h2 class="sectionTitle">${name}</h2><p>x</p>` : '<p></p>'; home.prepend(n); };
            add('NextUp', 'Als Nächstes', 2); add('ContinueWatching', 'Weiter ansehen', 1); add('MyMedia', 'Meine Medien', 0); add('', '', 2147000000);
        }""")
        page.wait_for_timeout(1200)
        shot(size + "-reihenfolge")
        tops = page.evaluate("['.MyMedia', '.ContinueWatching', '.hsStart', '.NextUp'].map(x => document.querySelector('.sections ' + x).getBoundingClientRect().top)")
        assert tops == sorted(tops) and len(set(tops)) == 4, tops
        page.evaluate("document.querySelector('.sections').style.cssText = ''; document.querySelectorAll('.hssTest').forEach(x => x.remove())")
        page.wait_for_timeout(1200)
        # Schnell hintereinander neu zeichnen: Jellyfins eigene Pfeile meldeten hier Fehler.
        for _ in range(6):
            page.evaluate("document.querySelector('#indexPage').dispatchEvent(new CustomEvent('viewshow', { bubbles: true, detail: {} }))")
            page.wait_for_timeout(40)
        page.wait_for_timeout(2500)
        assert page.locator(".hsStart").count() == 1 and page.locator(".hsStart .emby-scrollbuttons").count() == (0 if mobile else 1)
        if not mobile:
            # Mit vielen Karten blättern die Pfeile vor und zurück.
            page.evaluate("() => { const k = document.querySelector('.hsStart .hsKarten'); for (let i = 0; i < 15; i++) k.append(k.firstElementChild.cloneNode(true)); }")
            page.locator(".hsStart .cardBox").first.hover()
            arrow, place = page.locator(".hsStart .emby-scrollbuttons-button"), lambda: page.evaluate("document.querySelector('.hsStart .emby-scroller').getScrollPosition()")
            arrow.nth(1).click()
            until("Pfeil vor", lambda: place() > 200)
            page.wait_for_timeout(700)
            shot("pc-pfeile")
            arrow.nth(0).click()
            until("Pfeil zurück", lambda: place() < 5)
        assert "Stück 2 von 3" in card.first.inner_text(), card.first.inner_text()
        go(details(DIEB))
        resume = page.locator("#itemDetailPage:not(.hide) .hsWeiter button")
        resume.wait_for(timeout=10000)
        shot(size + "-folge")
        resume.click()
        until("weiter an der Stelle", lambda: plays(dieb[1]) and point["Ticks"] / 1e7 - 1 <= clock() <= point["Ticks"] / 1e7 + 8)

        # Am Ende geht es mit der nächsten Folge weiter.
        go("#/queue")
        page.locator("#nowPlayingPage .btnNextTrack").click()
        until("letztes Stück", lambda: plays(dieb[2]) and clock() > 0)
        page.wait_for_timeout(2500)
        page.evaluate(f"{AUDIO}.currentTime = 38")
        until("nächste Folge", lambda: plays(boot[0]) and clock() > 0)
        # "Ende der Folge": danach ist Schluss.
        page.locator("#nowPlayingPage .hsSchlafKnopf:visible").click()
        page.locator(".hsDialog .hsWahl", has_text="Ende der Folge").click()
        for i in (1, 2):
            page.locator("#nowPlayingPage .btnNextTrack").click()
            until(f"Stück {i + 1}", lambda: plays(boot[i]) and clock() > 0)
        page.wait_for_timeout(2500)
        page.evaluate(f"{AUDIO}.currentTime = 38")
        until("Ende gemeldet", lambda: next((s for s in started() if s["Album"] == UHREN and s["IsNext"]), None))
        page.wait_for_timeout(3000)
        assert not page.evaluate("document.body.classList.contains('hsLaeuft')"), ("läuft trotz Timer weiter", song(), [(x, plays(x)) for x in uhren], log[-5:])
        assert not any(plays(t) for t in uhren)

        # Musik bleibt, wie sie ist.
        go(details(albums["Lieder"]))
        assert not page.locator("#itemDetailPage:not(.hide) .hsWeiter").count()
        page.locator("#itemDetailPage:not(.hide) .mainDetailButtons .btnPlay:visible").first.click()
        until("Musik", lambda: clock() > 1)
        assert page.evaluate(f"{AUDIO}.playbackRate") == 1
        go("#/queue")
        assert not page.locator(".hsKnopf:visible").count()
        page.locator("#nowPlayingPage .btnStop").evaluate("x => x.click()")

        # Eigene Einstellungen ohne Adminrechte.
        go("#/mypreferencesmenu")
        entry = page.locator("#myPreferencesMenuPage .hsEinstellungen")
        entry.wait_for(timeout=10000)
        shot(size + "-menue")
        entry.click()
        until("Einstellungen", lambda: page.locator(".hsDialog input").count() >= 11)
        page.wait_for_timeout(500)
        shot(size + "-einstellungen")
        page.locator(".hsDialog input[data-schalter=Speed]").evaluate("x => x.click()")
        until("Schalter gespeichert", lambda: not call("Hoerspiele/Einstellungen", token=token)["Own"]["Speed"])
        page.locator(".hsDialog input[data-schalter=Speed]").evaluate("x => x.click()")
        until("Schalter zurück", lambda: call("Hoerspiele/Einstellungen", token=token)["Own"]["Speed"])
        # Abends von selbst: Das Zeitfenster liegt um die jetzige Uhrzeit.
        near = lambda h: page.evaluate("h => new Date(Date.now() + h * 36e5).toTimeString().slice(0, 5)", h)
        early, late = near(-1), near(1)
        page.locator(".hsDialog input[data-schalter=AutoSleep]").evaluate("x => x.click()")
        page.locator(".hsDialog [data-wert=AutoFrom]").wait_for()
        page.locator(".hsDialog [data-wert=AutoFrom]").fill(early)
        page.locator(".hsDialog [data-wert=AutoTo]").fill(late)
        page.locator(".hsDialog [data-wert=AutoMinutes]").select_option("20")
        until("Zeitfenster gespeichert", lambda: (lambda o: o["AutoSleep"] and o["AutoFrom"] == early and o["AutoTo"] == late and o["AutoMinutes"] == 20)(call("Hoerspiele/Einstellungen", token=token)["Own"]))
        page.locator(".hsDialog [data-wert=AutoMinutes]").scroll_into_view_if_needed()
        shot(size + "-abends")
        page.keyboard.press("Escape")
        until("Dialog zu", lambda: not page.locator(".hsDialog").count())
        go(details(DIEB))
        page.locator("#itemDetailPage:not(.hide) .mainDetailButtons .btnPlay:visible").first.click()
        until("Wiedergabe am Abend", lambda: clock() > 1)
        go("#/queue")
        until("Timer startet von selbst", lambda: page.evaluate("[...document.querySelectorAll('.hsSchlafKnopf')].some(x => /20|19/.test(x.innerText || x.textContent))"))
        page.locator("#nowPlayingPage .hsSchlafKnopf:visible").click()
        page.locator(".hsDialog .hsWahl", has_text="Aus").click()
        page.locator("#nowPlayingPage .btnNextTrack").click()
        until("nächstes Stück", lambda: plays(dieb[1]) and clock() > 1)
        assert not page.locator("#nowPlayingPage .hsSchlafKnopf.hsAn").count(), "Timer startet trotz Aus wieder"
        page.locator("#nowPlayingPage .btnStop").evaluate("x => x.click()")
        if os.environ.get("BUECHERREGAL"):
            assert page.evaluate("typeof window.buecherregalPlayer") != "undefined"
        bad = [x for x in log if "Hörspiele" in x or "PAGEERROR" in x]
        print(size, "bestanden", bad)
        assert not bad, bad
        context.close()
    browser.close()
print("Browsertest bestanden")
