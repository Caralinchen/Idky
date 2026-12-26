using Jellyfin.Data.Enums;
using MediaBrowser.Controller.Entities;
using MediaBrowser.Controller.Entities.Audio;
using MediaBrowser.Controller.Library;

namespace Jellyfin.Plugin.Hoerspiele;

/// <summary>Kennt alle Folgen der Hörspiel-Bibliotheken in der richtigen Reihenfolge.</summary>
public sealed class EpisodeIndex
{
    private readonly ILibraryManager _library;
    private readonly Lock _lock = new();
    private Snapshot? _snapshot;

    public EpisodeIndex(ILibraryManager library) => _library = library;

    private sealed record Snapshot(IReadOnlyList<Episode> Episodes, Dictionary<Guid, int> Places, HashSet<string> Artists);

    public IReadOnlyList<Episode> Episodes => Current().Episodes;

    public void Invalidate()
    {
        lock (_lock)
        {
            _snapshot = null;
        }
    }

    public Episode? Find(Guid albumId) => Current() is var s && s.Places.TryGetValue(albumId, out var place) ? s.Episodes[place] : null;

    /// <summary>Die nächste Folge derselben Reihe. Nach Sonderfolgen geht es nicht von selbst weiter.</summary>
    public Episode? Next(Guid albumId)
    {
        var s = Current();
        return s.Places.TryGetValue(albumId, out var place) && s.Episodes[place].Number is not null && place + 1 < s.Episodes.Count && s.Episodes[place + 1].Section == s.Episodes[place].Section
            ? s.Episodes[place + 1]
            : null;
    }

    public bool IsEpisodeArtist(string name) => Current().Artists.Contains(name);

    /// <summary>Die Folge zu einem Stück oder zur Folge selbst.</summary>
    public MusicAlbum? AlbumOf(BaseItem? item)
    {
        var album = item as MusicAlbum ?? (item as Audio)?.FindParent<MusicAlbum>();
        return album is not null && Find(album.Id) is not null ? album : null;
    }

    public MusicAlbum? Album(Guid id) => AlbumOf(_library.GetItemById(id));

    public static IReadOnlyList<Audio> Tracks(MusicAlbum album)
        => [.. album.GetRecursiveChildren(i => i is Audio).Cast<Audio>()
            .OrderBy(t => t.ParentIndexNumber ?? 0).ThenBy(t => t.IndexNumber ?? int.MaxValue).ThenBy(t => t.Path, StringComparer.OrdinalIgnoreCase)];

    private Snapshot Current()
    {
        lock (_lock)
        {
            return _snapshot ??= Build();
        }
    }

    private Snapshot Build()
    {
        var roots = _library.GetVirtualFolders()
            .Where(f => Plugin.Options.IsEpisodeLibrary(f.Name))
            .SelectMany(f => f.Locations)
            .Select(l => l.TrimEnd('/', '\\')).ToList();
        if (roots.Count == 0)
        {
            return new Snapshot([], [], []);
        }

        var albums = _library.GetItemList(new InternalItemsQuery { IncludeItemTypes = [BaseItemKind.MusicAlbum], Recursive = true }).OfType<MusicAlbum>();
        var found = new List<(string Root, EpisodeFolder Folder)>();
        var artists = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        foreach (var album in albums)
        {
            var root = roots.FirstOrDefault(r => album.Path is { } path && path.Length > r.Length + 1 && path.StartsWith(r, StringComparison.Ordinal) && path[r.Length] is '/' or '\\');
            if (root is null)
            {
                continue;
            }

            found.Add((root, new EpisodeFolder(album.Id, album.Path[(root.Length + 1)..], album.Name ?? string.Empty)));
            artists.UnionWith(album.AlbumArtists ?? []);
        }

        var episodes = found.GroupBy(f => f.Root).SelectMany(g => EpisodeName.Order(g.Select(f => f.Folder))).ToList();
        return new Snapshot(episodes, episodes.Select((e, i) => (e.Id, i)).ToDictionary(x => x.Id, x => x.i), artists);
    }
}
