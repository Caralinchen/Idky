using System.Text.RegularExpressions;
using MediaBrowser.Model.Plugins;

namespace Jellyfin.Plugin.Hoerspiele.Configuration;

/// <summary>Die Schalter des Plugins. Jede Funktion lässt sich einzeln abschalten.</summary>
public class PluginConfiguration : BasePluginConfiguration
{
    /// <summary>Gets or sets die Namen der Hörspiel-Bibliotheken. Leer heißt: am Namen erkennen.</summary>
    public string[] Libraries { get; set; } = [];

    public bool Resume { get; set; } = true;

    public bool SortEpisodes { get; set; } = true;

    public bool NextEpisode { get; set; } = true;

    public bool SkipButtons { get; set; } = true;

    public bool SleepTimer { get; set; } = true;

    public bool Speed { get; set; } = true;

    public bool ContinuePlaylist { get; set; } = true;

    public bool RewindAfterSleep { get; set; } = true;

    public bool RewindAfterPause { get; set; } = true;

    public bool FadeOut { get; set; } = true;

    public bool ExtendButton { get; set; } = true;

    public bool AutoSleep { get; set; } = true;

    public bool IsEpisodeLibrary(string? name)
        => name is not null && (Libraries.Length > 0
            ? Libraries.Contains(name, StringComparer.OrdinalIgnoreCase)
            : Regex.IsMatch(name, "h(ö|oe|o\u0308)r(spiel|buch|büch)|audio ?(book|drama)", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant));
}
