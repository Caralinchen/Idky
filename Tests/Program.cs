using Jellyfin.Plugin.Hoerspiele;

var failed = 0;
void Equal<T>(T wanted, T got, string what)
{
    if (!EqualityComparer<T>.Default.Equals(wanted, got))
    {
        failed++;
        Console.WriteLine($"FEHLER {what}: erwartet {wanted}, bekommen {got}");
    }
}

// Ordnernamen, wie sie wirklich vorkommen.
foreach (var (folder, number, prefix) in new (string, int?, string)[]
{
    ("TKKG 72_ Taschengeld für ein Gespenst", 72, "TKKG"),
    ("TKKG 100_ Fieser Trick mit Folge 3", 100, "TKKG"),
    ("TKKG X01_ Die Schatzinsel mit den 7 Rätseln", null, ""),
    ("086 - Nacht in Angst", 86, ""),
    ("100 A - Das Rätsel der Sphinx", 100, ""),
    ("201 - Höhenangst [320] (2019)", 201, ""),
    ("126_und die gefährlichen Wurzeln", 126, ""),
    ("Hanni und Nanni - Folge 074 - Hanni und Nanni spielen falsch", 74, "Hanni und Nanni"),
    ("Hanni und Nanni - Folge 07 Lou legt los (Neue Abenteuer)", 7, "Hanni und Nanni"),
    ("Hanni Und Nanni - Folge 000 - Adventskalender", null, "Hanni Und Nanni"),
    ("Die drei Ausrufezeichen - Folge 018_VIP-Alarm", 18, "Die drei Ausrufezeichen"),
    ("Was ist Was - Band 02 - Das Wetter", 2, "Was ist Was"),
    ("Was ist Was - Fußball - 1, 2, 3, ... Tor!", null, ""),
    ("Wendy - Das Original-Hörspiel zum Kinofilm 01", 1, "Wendy - Das Original-Hörspiel zum Kinofilm"),
    ("Teil 2", 2, ""),
    ("MP3", null, ""),
    ("Adventskalender 2013", null, "")
})
{
    var got = EpisodeName.Parse(folder);
    Equal(number, got.Number, folder);
    Equal(prefix, got.Prefix, folder + " (Text davor)");
}

var folders = new[]
{
    "Wendy/Wendy - 12_ Coltano", "Wendy/Wendy - 02_ Wendy muss gewinnen", "Wendy/Wendy - Das Original-Hörspiel zum Kinofilm 01", "Wendy/Wendy - 01_ Angst",
    "Wendy/Wendy - Das Original-Hörspiel zur TV-Serie 1 bis 12/Wendy - Folge 2_ B", "Wendy/Wendy - Das Original-Hörspiel zur TV-Serie 1 bis 12/Wendy - Folge 1_ A",
    "Wendy/Wendy - Folge 000 - Adventskalender",
    "Die drei Fragezeichen/150 - Geisterbucht/DDF - 150B - Zwei", "Die drei Fragezeichen/150 - Geisterbucht/DDF - 150A - Eins", "Die drei Fragezeichen/151 - Schwarze Madonna", "Die drei Fragezeichen/149 - Der namenlose Gegner",
    "Fünf Freunde/153 - und der weiße Hai/MP3", "Fünf Freunde/152 - x"
};
var order = EpisodeName.Order(folders.Select(f => new EpisodeFolder(Guid.NewGuid(), f, f)));
Equal(string.Join("|", folders[9 + 1], folders[8], folders[7], folders[9], folders[12], folders[11], folders[3], folders[1], folders[0], folders[2], folders[5], folders[4], folders[6]),
    string.Join("|", order.Select(e => e.Name)), "Reihenfolge");
Equal(true, order.First(e => e.Name == folders[0]).Section != order.First(e => e.Name == folders[2]).Section, "Kinofilm ist eine eigene Reihe");

// Hörstand
const long second = TimeSpan.TicksPerSecond;
var album = Guid.NewGuid();
var nextAlbum = Guid.NewGuid();
var nextTrack = Guid.NewGuid();
var tracks = Enumerable.Range(0, 3).Select(_ => (Id: Guid.NewGuid(), Length: 90 * second)).ToList();
var now = new DateTime(2026, 1, 1, 0, 0, 0, DateTimeKind.Utc);
var state = new UserState();
UserState Say(int track, long? seconds, bool stopped = false)
{
    now = now.AddSeconds(20);
    return state = Listening.Report(state, album, tracks, tracks[track].Id, seconds * second, stopped, (nextAlbum, nextTrack), now);
}

Say(0, 0);
Equal(0, state.Started.Count, "nur angetippt");
Say(1, 40);
Equal((1, 40 * second), (state.Started[0].Index, state.Started[0].Ticks), "Stelle");
Say(0, 0);
Say(0, 5, true);
Equal(1, state.Started[0].Index, "aus Versehen von vorn");
Say(0, 35);
Equal(0, state.Started[0].Index, "wirklich von vorn");
Say(1, 90, true);
Equal((2, 0L), (state.Started[0].Index, state.Started[0].Ticks), "Stück zu Ende");
Say(2, 85);
Say(2, 0, true);
Equal((nextAlbum, true, 1), (state.Started[0].Album, state.Started[0].IsNext, state.Started.Count), "Folge zu Ende, App meldet 0");
now = now.AddSeconds(1);
state = Listening.Report(state, nextAlbum, [(nextTrack, 90 * second)], nextTrack, 0, false, null, now);
Equal(true, state.Started[0].IsNext, "nächste Folge bleibt vorgemerkt");
Say(1, 20);
now = now.AddSeconds(-19);
Say(0, 90, true);
Equal(1, state.Started[0].Index, "verspätetes Ende des vorigen Stücks");

// Einschlaf-Timer
state = Listening.Report(new UserState(), album, tracks, tracks[2].Id, 20 * second, false, null, now);
state = Listening.Sleep(state, album, tracks, tracks[2].Id, 20 * second, 120 * second, now);
Equal((0, 80 * second), (state.Started[0].Index, state.Started[0].Ticks), "zwei Minuten zurück über Stücke hinweg");
state = Listening.Report(state, album, tracks, tracks[2].Id, 21 * second, true, null, now);
Equal(0, state.Started[0].Index, "Stopp nach dem Timer ändert nichts");
state = Listening.Report(state, album, tracks, tracks[0].Id, 82 * second, false, null, now);
Equal((82 * second, true), (state.Started[0].Ticks, state.Slept is null), "danach zählt wieder alles");
state = Listening.Sleep(state, album, tracks, tracks[0].Id, 40 * second, 600 * second, now);
Equal(Listening.MinimumTicks, state.Started[0].Ticks, "nicht vor den Anfang");
Equal(0L, Listening.AfterPause(TimeSpan.FromMinutes(4)), "kurze Pause");
Equal(30 * second, Listening.AfterPause(TimeSpan.FromHours(9)), "lange Pause");
var odd = new UserSettings { AutoFrom = "99:99", AutoTo = null!, RewindMinutes = 500 }.Checked();
Equal(("21:00", "06:00", 15), (odd.AutoFrom, odd.AutoTo, odd.RewindMinutes), "unsinnige Werte");

Equal(true, WebFilter.AddScript("<html><head></head>").Contains("hoerspiele.js?v=1."), "Skript eingebaut");
Equal(true, WebFilter.AddPlugin("{\"plugins\":[\"a\"]}").Contains(WebFilter.PlayerName), "Plugin angemeldet");
Console.WriteLine(failed == 0 ? "Alle Tests bestanden" : $"{failed} Fehler");
return failed == 0 ? 0 : 1;
