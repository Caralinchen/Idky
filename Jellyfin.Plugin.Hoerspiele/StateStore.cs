using System.Collections.Concurrent;
using System.Globalization;
using System.Text.Json;
using MediaBrowser.Common.Configuration;
using Microsoft.Extensions.Logging;

namespace Jellyfin.Plugin.Hoerspiele;

/// <summary>Wo eine Folge zuletzt gehört wurde. IsNext heißt: noch nicht begonnen, aber als Nächstes dran.</summary>
public sealed record Position(Guid Album, Guid Track, int Index, long Ticks, DateTime Updated, bool IsNext);

/// <summary>Wo der Einschlaf-Timer angehalten hat. Meldet ein Abspieler danach noch diese Stelle, bleibt der zurückgespulte Stand.</summary>
public sealed record SleepMark(Guid Album, Guid Track, long Ticks);

/// <summary>Was ein Benutzer für sich selbst eingestellt hat.</summary>
public sealed record UserSettings
{
    public bool Resume { get; init; } = true;

    public bool NextEpisode { get; init; } = true;

    public bool SkipButtons { get; init; } = true;

    public bool SleepTimer { get; init; } = true;

    public bool Speed { get; init; } = true;

    public bool ContinuePlaylist { get; init; } = true;

    public double Rate { get; init; } = 1;

    public bool RewindAfterSleep { get; init; } = true;

    public int RewindMinutes { get; init; } = 3;

    public bool RewindAfterPause { get; init; } = true;

    public bool FadeOut { get; init; } = true;

    public bool ExtendButton { get; init; } = true;

    /// <summary>Gets a value indicating whether der Timer abends von selbst startet. Das muss jeder selbst einschalten.</summary>
    public bool AutoSleep { get; init; }

    public string AutoFrom { get; init; } = "21:00";

    public string AutoTo { get; init; } = "06:00";

    public int AutoMinutes { get; init; } = 30;

    public UserSettings Checked() => this with
    {
        Rate = double.IsFinite(Rate) ? Math.Clamp(Math.Round(Rate, 2), 0.5, 3) : 1,
        RewindMinutes = Math.Clamp(RewindMinutes, 1, 15),
        AutoMinutes = Math.Clamp(AutoMinutes, 5, 180),
        AutoFrom = Time(AutoFrom, "21:00"),
        AutoTo = Time(AutoTo, "06:00")
    };

    private static string Time(string? value, string otherwise)
        => TimeOnly.TryParseExact(value, "HH:mm", CultureInfo.InvariantCulture, DateTimeStyles.None, out _) ? value! : otherwise;
}

/// <summary>Alles, was das Plugin zu einem Benutzer speichert.</summary>
public sealed record UserState
{
    public IReadOnlyList<Position> Positions { get; init; } = [];

    public UserSettings Settings { get; init; } = new();

    public Guid? Playlist { get; init; }

    public SleepMark? Slept { get; init; }

    /// <summary>Gets die begonnenen Folgen, die zuletzt gehörte zuerst. Kurz Angetipptes zählt nicht.</summary>
    [System.Text.Json.Serialization.JsonIgnore]
    public IReadOnlyList<Position> Started => [.. Positions.Where(p => p.IsNext || p.Index > 0 || p.Ticks >= Listening.MinimumTicks).OrderByDescending(p => p.Updated)];
}

/// <summary>Speichert den Stand je Benutzer auf dem Server, damit er auf allen Geräten gilt.</summary>
public sealed class StateStore
{
    private readonly string _folder;
    private readonly ILogger<StateStore> _logger;
    private readonly Lock _lock = new();
    private readonly ConcurrentDictionary<Guid, UserState> _cache = new();

    public StateStore(IApplicationPaths paths, ILogger<StateStore> logger)
    {
        _folder = Path.Combine(paths.PluginConfigurationsPath, "Hoerspiele");
        _logger = logger;
    }

    public UserState Get(Guid userId) => _cache.GetOrAdd(userId, id => Read<UserState>(id.ToString("N")) ?? new UserState());

    public UserState Update(Guid userId, Func<UserState, UserState> change)
    {
        lock (_lock)
        {
            var old = Get(userId);
            var changed = change(old);
            if (!ReferenceEquals(old, changed))
            {
                Write(userId.ToString("N"), changed);
                _cache[userId] = changed;
            }

            return changed;
        }
    }

    public T? Read<T>(string name)
        where T : class
    {
        var file = Path.Combine(_folder, name + ".json");
        try
        {
            return File.Exists(file) ? JsonSerializer.Deserialize<T>(File.ReadAllText(file)) : null;
        }
        catch (Exception ex) when (ex is JsonException or IOException)
        {
            _logger.LogWarning(ex, "Hörspiele: {File} ist nicht lesbar", file);
            return null;
        }
    }

    public void Write<T>(string name, T value)
    {
        Directory.CreateDirectory(_folder);
        var file = Path.Combine(_folder, name + ".json");
        File.WriteAllText(file + ".neu", JsonSerializer.Serialize(value));
        File.Move(file + ".neu", file, true);
    }
}
