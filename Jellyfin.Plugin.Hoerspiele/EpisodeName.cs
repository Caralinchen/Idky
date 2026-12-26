using System.Globalization;
using System.Text.RegularExpressions;

namespace Jellyfin.Plugin.Hoerspiele;

/// <summary>Ein Folgenordner: Kennung, Pfad unterhalb der Bibliothek und Name aus den Tags.</summary>
public sealed record EpisodeFolder(Guid Id, string RelativePath, string Name);

/// <summary>Eine eingeordnete Folge. Section ist die Gruppe, in der es mit der nächsten Folge weitergeht.</summary>
public sealed record Episode(Guid Id, string Name, string Series, string Section, int? Number, string SortName);

/// <summary>Liest Folgennummern aus Ordnernamen und bringt die Folgen in Reihenfolge.</summary>
public static partial class EpisodeName
{
    private static readonly char[] _trim = [' ', '_', '-', ':', '.'];

    /// <summary>Findet die Nummer und den Text davor. Nummer 0 steht bei Sonderfolgen und gilt als keine.</summary>
    public static (int? Number, string Prefix) Parse(string folder)
    {
        var match = Leading().Match(folder);
        if (!match.Success)
        {
            match = Middle().Match(folder);
        }

        if (!match.Success)
        {
            match = Word().Match(folder);
        }

        if (!match.Success)
        {
            return (null, string.Empty);
        }

        var number = int.Parse(match.Groups["n"].Value, CultureInfo.InvariantCulture);
        var prefix = TrailingWord().Replace(folder[..match.Groups["n"].Index].TrimEnd('0').Trim(_trim), string.Empty).Trim(_trim);
        return (number == 0 ? null : number, prefix);
    }

    /// <summary>Ordnet alle Folgen einer Bibliothek: nach Serie, dann Nummer, dann eigene Reihen, dann Sonderfolgen.</summary>
    public static IReadOnlyList<Episode> Order(IEnumerable<EpisodeFolder> folders)
    {
        var parsed = folders.Select(f =>
        {
            var parts = f.RelativePath.Split(['/', '\\'], StringSplitOptions.RemoveEmptyEntries);
            var own = parts.Length > 0 ? parts[^1] : f.Name;
            var (number, prefix) = Parse(own);
            var top = parts.Length > 1 ? parts[0] : prefix.Length > 0 ? prefix : own;
            var group = string.Empty;
            var title = own;
            if (parts.Length > 2)
            {
                var between = string.Join(' ', parts[1..^1]);
                var outer = Parse(parts[^2]);
                if (outer.Number is not null)
                {
                    // Eine Folge in mehreren Unterordnern, etwa "150 - Geisterbucht/Teil A".
                    (number, prefix) = outer;
                    title = between + " " + own;
                }
                else
                {
                    group = between;
                }
            }

            return (Folder: f, Top: top, Number: number, Prefix: prefix, Group: group, Title: title);
        }).ToList();

        var result = new List<Episode>();
        foreach (var series in parsed.GroupBy(p => p.Top, StringComparer.OrdinalIgnoreCase))
        {
            var usual = series.Where(p => p.Number is not null && p.Group.Length == 0)
                .GroupBy(p => p.Prefix, StringComparer.OrdinalIgnoreCase)
                .OrderByDescending(g => g.Count()).FirstOrDefault()?.Key ?? string.Empty;
            var label = usual.Length == 0 || series.Key.StartsWith(usual, StringComparison.OrdinalIgnoreCase) ? series.Key : usual + " " + series.Key;
            foreach (var p in series)
            {
                // Ein anderer Text vor der Nummer ist eine eigene Reihe, etwa die Hörspiele zum Kinofilm.
                var group = p.Group.Length > 0 ? p.Group
                    : p.Number is not null && p.Prefix.Length > 0 && !p.Prefix.Equals(usual, StringComparison.OrdinalIgnoreCase) ? p.Prefix : string.Empty;
                var block = p.Number is null ? 3 : group.Length > 0 ? 2 : 1;
                var number = p.Number?.ToString("D4", CultureInfo.InvariantCulture) ?? string.Empty;
                var sort = string.Join(' ', new[] { label, block.ToString(CultureInfo.InvariantCulture), group, number, p.Title }.Where(s => s.Length > 0));
                result.Add(new Episode(p.Folder.Id, p.Folder.Name, usual.Length > 0 ? usual : series.Key, $"{series.Key}\n{block}\n{group}", p.Number, sort));
            }
        }

        return [.. result.OrderBy(e => e.SortName, StringComparer.OrdinalIgnoreCase)];
    }

    [GeneratedRegex(@"^\s*(?<n>\d{1,3})(?!\d)(?=[\s_.:\-]|$)")]
    private static partial Regex Leading();

    [GeneratedRegex(@"^[^\d]{1,60}?[\s_\-]+(?<n>\d{1,3})(?!\d)(?=\s*[_:]|\s+-|\s*$)")]
    private static partial Regex Middle();

    [GeneratedRegex(@"(?:^|[^\p{L}])(?:folge|episode|fall|band|teil|nr)[\s_.]*(?<n>\d{1,3})(?!\d)", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant)]
    private static partial Regex Word();

    [GeneratedRegex(@"(?:^|[\s_\-]+)(?:folge|episode|fall|band|teil|nr)$", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant)]
    private static partial Regex TrailingWord();
}
