namespace Jellyfin.Plugin.Hoerspiele;

/// <summary>Rechnet aus Meldungen der Abspieler den neuen Hörstand aus.</summary>
public static class Listening
{
    public const long MinimumTicks = 10 * TimeSpan.TicksPerSecond;
    private const long RestartTicks = 30 * TimeSpan.TicksPerSecond;
    private const long TrackEndTicks = 2 * TimeSpan.TicksPerSecond;
    private const long EpisodeEndTicks = 15 * TimeSpan.TicksPerSecond;
    private const int Limit = 50;

    /// <param name="tracks">Kennung und Länge aller Stücke der Folge.</param>
    /// <param name="next">Nächste Folge und ihr erstes Stück, falls es damit weitergehen soll.</param>
    public static UserState Report(UserState state, Guid album, IReadOnlyList<(Guid Id, long Length)> tracks, Guid track, long? ticks, bool stopped, (Guid Album, Guid Track)? next, DateTime now)
    {
        var index = -1;
        for (var i = 0; i < tracks.Count && index < 0; i++)
        {
            index = tracks[i].Id == track ? i : -1;
        }

        if (index < 0)
        {
            return state;
        }

        if (state.Slept is { } slept && slept.Album == album)
        {
            if (slept.Track == track && (Math.Abs((ticks ?? 0) - slept.Ticks) < 5 * TimeSpan.TicksPerSecond || (stopped && (ticks ?? 0) == 0)))
            {
                return state;
            }

            state = state with { Slept = null };
        }

        var old = state.Positions.FirstOrDefault(p => p.Album == album);
        if (stopped && old is not null && old.Track != track && now - old.Updated < TimeSpan.FromSeconds(15))
        {
            // Das Ende des vorigen Stücks kommt manchmal erst nach dem Anfang des nächsten an.
            return state;
        }

        var position = Math.Max(0, ticks ?? 0);
        var length = tracks[index].Length;
        if (stopped && position == 0 && old is { } before && before.Track == track)
        {
            // Manche Apps melden am Ende keine Stelle. Dann gilt die letzte bekannte.
            position = length > 0 && before.Ticks >= length - (20 * TimeSpan.TicksPerSecond) ? length : before.Ticks;
        }

        var last = index == tracks.Count - 1;
        var rest = length > 0 ? length - position : long.MaxValue;
        if (stopped && last && rest <= Math.Min(EpisodeEndTicks, length / 2))
        {
            var others = state.Positions.Where(p => p.Album != album).ToList();
            if (next is { } n)
            {
                var known = others.FirstOrDefault(p => p.Album == n.Album && (p.Index > 0 || p.Ticks >= MinimumTicks));
                others.RemoveAll(p => p.Album == n.Album);
                others.Insert(0, known is null ? new Position(n.Album, n.Track, 0, 0, now, true) : known with { Updated = now });
            }

            return state with { Positions = Trim(others) };
        }

        if (stopped && !last && rest <= TrackEndTicks)
        {
            index++;
            track = tracks[index].Id;
            position = 0;
        }

        if (index == 0 && old is not null)
        {
            if (old.IsNext && position < MinimumTicks)
            {
                return state;
            }

            if ((old.Index > 0 || old.Ticks > RestartTicks) && position < RestartTicks)
            {
                // Aus Versehen von vorn gestartet: Die alte Stelle bleibt, bis wirklich wieder gehört wird.
                return state;
            }
        }

        return state with { Positions = Trim([new Position(album, track, index, position, now, false), .. state.Positions.Where(p => p.Album != album)]) };
    }

    /// <summary>Geht von einer Stelle aus zurück, auch in frühere Stücke der Folge.</summary>
    public static (int Index, long Ticks) Back(IReadOnlyList<(Guid Id, long Length)> tracks, int index, long ticks, long amount)
    {
        ticks -= amount;
        while (ticks < 0 && index > 0)
        {
            index--;
            ticks += tracks[index].Length;
        }

        return (index, Math.Max(0, ticks));
    }

    /// <summary>Der Einschlaf-Timer hat angehalten: Der gespeicherte Stand geht zurück, damit man die Stelle wiederfindet.</summary>
    public static UserState Sleep(UserState state, Guid album, IReadOnlyList<(Guid Id, long Length)> tracks, Guid track, long ticks, long amount, DateTime now)
    {
        var index = tracks.Select(t => t.Id).ToList().IndexOf(track);
        if (index < 0)
        {
            return state;
        }

        var (back, position) = Back(tracks, index, Math.Max(0, ticks), amount);
        if (back == 0)
        {
            // Sonst gälte die Folge als nicht begonnen und verschwände aus "Weiterhören".
            position = Math.Max(position, MinimumTicks);
        }

        return state with
        {
            Slept = new SleepMark(album, track, Math.Max(0, ticks)),
            Positions = Trim([new Position(album, tracks[back].Id, back, position, now, false), .. state.Positions.Where(p => p.Album != album)])
        };
    }

    /// <summary>Wie weit es nach einer Pause zurückgeht. Muss zu "pauseBack" in hoerspiele.js passen.</summary>
    public static long AfterPause(TimeSpan pause)
        => TimeSpan.TicksPerSecond * (pause.TotalMinutes < 5 ? 0 : pause.TotalMinutes < 30 ? 10 : pause.TotalMinutes < 180 ? 20 : 30);

    private static List<Position> Trim(IEnumerable<Position> positions) => [.. positions.OrderByDescending(p => p.Updated).Take(Limit)];
}
