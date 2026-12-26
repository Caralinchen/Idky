"""Prüft das Plugin in einem frisch gestarteten Jellyfin (http://localhost:8096, Dateien unter /medien)."""
import json, sys, time, urllib.error, urllib.parse, urllib.request

URL, token = "http://localhost:8096/", None

def call(path, method="GET", body=None, device="ci"):
    auth = f'MediaBrowser Client="Test", Device="CI", DeviceId="{device}", Version="1"' + (f', Token="{token}"' if token else "")
    request = urllib.request.Request(URL + path, None if body is None else json.dumps(body).encode(), {"Authorization": auth, "Content-Type": "application/json"}, method=method)
    with urllib.request.urlopen(request, timeout=30) as r:
        raw = r.read()
        return json.loads(raw) if raw and "json" in r.headers.get("Content-Type", "") else raw

def wait(what, check, seconds=120):
    end, last = time.time() + seconds, None
    while time.time() < end:
        try:
            if result := check():
                return result
        except (urllib.error.URLError, ConnectionError, TimeoutError) as e:
            last = e
        time.sleep(1)
    sys.exit(f"Zeit abgelaufen: {what} {last or ''}")

wait("Serverstart", lambda: call("Startup/Configuration"))
call("Startup/Configuration", "POST", {"UICulture": "de", "MetadataCountryCode": "DE", "PreferredMetadataLanguage": "de"})
call("Startup/User")
call("Startup/User", "POST", {"Name": "test", "Password": "test-nur-ci"})
call("Startup/Complete", "POST")
login = call("Users/AuthenticateByName", "POST", {"Username": "test", "Pw": "test-nur-ci"})
token, me = login["AccessToken"], login["User"]["Id"]

plugin = next(p for p in call("Plugins") if p["Name"] == "Hörspiele")
print("Plugin:", plugin["Version"], plugin["Status"])
assert plugin["Status"] == "Active"
for name, path in (("Hörspiele", "/medien/hoerspiele"), ("Musik", "/medien/musik")):
    call(f"Library/VirtualFolders?name={urllib.parse.quote(name)}&collectionType=music&refreshLibrary=false", "POST", {"LibraryOptions": {"PathInfos": [{"Path": path}], "TypeOptions": [{"Type": t, "MetadataFetchers": [], "ImageFetchers": []} for t in ("MusicAlbum", "MusicArtist", "Audio")]}})
call("Library/Refresh", "POST")
again = [time.time()]
def albums():
    found = call(f"Items?userId={me}&recursive=true&includeItemTypes=MusicAlbum&sortBy=SortName&fields=SortName")["Items"]
    songs = call(f"Items?userId={me}&recursive=true&includeItemTypes=Audio")["TotalRecordCount"]
    if songs < 17 and time.time() - again[0] > 25:
        call("Library/Refresh", "POST"); again[0] = time.time()
    return found if len(found) == 7 and songs == 17 and all(a.get("AlbumArtist") for a in found) else None
try:
    wait("Scan", albums, 200)
finally:
    print("Bibliotheken:", [(f["Name"], f["Locations"]) for f in call("Library/VirtualFolders")], "Stücke:", call(f"Items?userId={me}&recursive=true&includeItemTypes=Audio")["TotalRecordCount"])
    print("Alben:", sorted((a.get("AlbumArtist") or "", a["Name"], a.get("SortName")) for a in call(f"Items?userId={me}&recursive=true&includeItemTypes=MusicAlbum&fields=SortName")["Items"]))
want = ["Krimikiste 1: Die rote Lampe", "Krimikiste 2: Der leise Dieb", "10/Das alte Boot", "Folge 11: Zwei Uhren", "Adventskalender"]
crimes = lambda: [a["Name"] for a in albums() or [] if a.get("AlbumArtist") == "Krimikiste"]
wait("Reihenfolge nach Name", lambda: crimes() == want, 90)
print("Reihenfolge stimmt")
ids = {a["Name"]: a["Id"] for a in albums()}
artist = lambda name: call(f"Artists/{urllib.parse.quote(name)}?userId={me}")["Id"]
page = lambda name: [a["Name"] for a in call(f"Users/{me}/Items?AlbumArtistIds={artist(name)}&IncludeItemTypes=MusicAlbum&Recursive=true&SortBy=PremiereDate,ProductionYear,SortName&SortOrder=Descending,Descending,Ascending")["Items"]]
assert page("Krimikiste") == want, page("Krimikiste")
assert page("Testband") == ["Lieder", "Alte Lieder"], page("Testband")
print("Künstlerseiten stimmen, Musik bleibt unverändert")

# Eigener Sortiername bleibt, Abschalten räumt auf.
config = f"Plugins/{plugin['Id']}/Configuration"
full = lambda id: call(f"Users/{me}/Items/{id}")
mine = full(ids["Adventskalender"]); mine["ForcedSortName"] = "AAA eigener"
call(f"Items/{mine['Id']}", "POST", mine)
call(config, "POST", {**call(config), "SortEpisodes": False})
wait("Abschalten", lambda: not full(ids["10/Das alte Boot"]).get("ForcedSortName"), 30)
assert full(mine["Id"])["ForcedSortName"] == "AAA eigener"
call(config, "POST", {**call(config), "SortEpisodes": True})
wait("Einschalten", lambda: full(ids["10/Das alte Boot"]).get("ForcedSortName"), 30)
assert full(mine["Id"])["ForcedSortName"] == "AAA eigener"
mine["ForcedSortName"] = ""
call(f"Items/{mine['Id']}", "POST", mine)
wait("Sortiername wieder ergänzt", lambda: crimes() == want, 60)
print("Eigene Sortiernamen bleiben, Abschalten räumt auf")

# Eine App wie auf dem Fire TV meldet nur, was sie spielt.
info = lambda name: call("Hoerspiele/Folge/" + ids[name])
assert not info("Lieder")["IsEpisode"]
boat, dieb, uhren = info("10/Das alte Boot"), info("Krimikiste 2: Der leise Dieb"), info("Folge 11: Zwei Uhren")
assert len(boat["Tracks"]) == 3 and boat["Next"] == ids["Folge 11: Zwei Uhren"] and dieb["Next"] == ids["10/Das alte Boot"] and uhren.get("Next") is None and len(uhren["Tracks"]) == 2
def report(kind, track, seconds):
    call("Sessions/Playing" + kind, "POST", {"ItemId": track, "PositionTicks": int(seconds * 1e7), "CanSeek": True, "PlayMethod": "DirectPlay"}, "firetv")
def heard():
    return [(p["Album"], p["Index"], p["Ticks"] // 10**7, p["IsNext"]) for p in call("Hoerspiele/Weiter")]
playlist = lambda: next((p["Id"] for p in call(f"Items?userId={me}&recursive=true&includeItemTypes=Playlist")["Items"] if p["Name"] == "Weiterhören"), None)
content = lambda: [i["Id"] for i in call(f"Playlists/{playlist()}/Items?userId={me}")["Items"]] if playlist() else None
report("", boat["Tracks"][1], 0); report("/Progress", boat["Tracks"][1], 20); report("/Stopped", boat["Tracks"][1], 22)
wait("Hörstand", lambda: heard() == [(ids["10/Das alte Boot"], 1, 22, False)], 15)
wait("Playlist", lambda: content() == boat["Tracks"][1:] + uhren["Tracks"], 40)
report("", boat["Tracks"][2], 0); report("/Progress", boat["Tracks"][2], 30); report("/Stopped", boat["Tracks"][2], 40)
wait("nächste Folge", lambda: heard() == [(ids["Folge 11: Zwei Uhren"], 0, 0, True)], 15)
wait("Playlist mit nächster Folge", lambda: content() == uhren["Tracks"], 40)
print("Hörstand und Playlist stimmen")
songs = call(f"Items?userId={me}&parentId={ids['Lieder']}")["Items"]
report("", songs[0]["Id"], 0); report("/Stopped", songs[0]["Id"], 20)
time.sleep(2)
assert len(heard()) == 1

# Ein Benutzer ohne Adminrechte stellt für sich selbst um. Die Playlist des anderen sieht er nicht.
call("Users/New", "POST", {"Name": "hoerer", "Password": "hoerer-nur-ci"})
admin = token
token = None
other = call("Users/AuthenticateByName", "POST", {"Username": "hoerer", "Pw": "hoerer-nur-ci"}, "hoerer")
token = other["AccessToken"]
assert heard() == []
assert not call(f"Items?userId={other['User']['Id']}&recursive=true&includeItemTypes=Playlist")["Items"]
own = call("Hoerspiele/Einstellungen")["Own"]
assert call("Hoerspiele/Einstellungen", "POST", {**own, "SleepTimer": False, "Rate": 99})["Own"]["Rate"] == 3
token = admin
assert call("Hoerspiele/Einstellungen")["Own"]["SleepTimer"] is True
# Playlist abschalten entfernt sie wieder.
call("Hoerspiele/Einstellungen", "POST", {**call("Hoerspiele/Einstellungen")["Own"], "ContinuePlaylist": False})
wait("Playlist entfernt", lambda: playlist() is None, 30)
call("Hoerspiele/Einstellungen", "POST", {**call("Hoerspiele/Einstellungen")["Own"], "ContinuePlaylist": True})
wait("Playlist wieder da", playlist, 30)
assert len(call(f"Items?userId={me}&recursive=true&includeItemTypes=Audio")["Items"]) == 17
try:
    token = None; call("Hoerspiele/Weiter"); sys.exit("Ohne Anmeldung lesbar")
except urllib.error.HTTPError as e:
    assert e.code == 401
print("Servertest bestanden")
