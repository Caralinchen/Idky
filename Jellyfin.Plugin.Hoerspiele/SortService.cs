using MediaBrowser.Controller.Entities.Audio;
using MediaBrowser.Controller.Library;
using MediaBrowser.Model.Plugins;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;

namespace Jellyfin.Plugin.Hoerspiele;

/// <summary>
/// Hinterlegt bei jeder Folge einen Sortiernamen. Dateien und angezeigte Namen bleiben unverändert.
/// Selbst eingetragene Sortiernamen bleiben stehen, beim Abschalten verschwinden nur die eigenen.
/// </summary>
public sealed class SortService : IHostedService, IDisposable
{
    private const string FileName = "sortierung";

    private readonly ILibraryManager _library;
    private readonly EpisodeIndex _index;
    private readonly StateStore _store;
    private readonly ILogger<SortService> _logger;
    private readonly Timer _timer;
    private readonly SemaphoreSlim _one = new(1, 1);

    public SortService(ILibraryManager library, EpisodeIndex index, StateStore store, ILogger<SortService> logger)
    {
        _library = library;
        _index = index;
        _store = store;
        _logger = logger;
        _timer = new Timer(_ => _ = ApplyAsync());
    }

    public Task StartAsync(CancellationToken cancellationToken)
    {
        _library.ItemAdded += OnItem;
        _library.ItemUpdated += OnItem;
        _library.ItemRemoved += OnItem;
        if (Plugin.Instance is { } plugin)
        {
            plugin.ConfigurationChanged += OnConfiguration;
        }

        Wait(20);
        return Task.CompletedTask;
    }

    public Task StopAsync(CancellationToken cancellationToken)
    {
        _library.ItemAdded -= OnItem;
        _library.ItemUpdated -= OnItem;
        _library.ItemRemoved -= OnItem;
        if (Plugin.Instance is { } plugin)
        {
            plugin.ConfigurationChanged -= OnConfiguration;
        }

        _timer.Change(Timeout.Infinite, Timeout.Infinite);
        return Task.CompletedTask;
    }

    public void Dispose()
    {
        _timer.Dispose();
        _one.Dispose();
    }

    private void Wait(int seconds) => _timer.Change(TimeSpan.FromSeconds(seconds), Timeout.InfiniteTimeSpan);

    private void OnConfiguration(object? sender, BasePluginConfiguration e)
    {
        _index.Invalidate();
        Wait(1);
    }

    private void OnItem(object? sender, ItemChangeEventArgs e)
    {
        if (e.Item is MusicAlbum)
        {
            _index.Invalidate();
            Wait(10);
        }
    }

    private async Task ApplyAsync()
    {
        if (_library.IsScanRunning)
        {
            Wait(20);
            return;
        }

        await _one.WaitAsync().ConfigureAwait(false);
        try
        {
            var mine = _store.Read<Dictionary<Guid, string>>(FileName) ?? [];
            var wanted = Plugin.Options.SortEpisodes ? _index.Episodes.ToDictionary(e => e.Id, e => e.SortName) : [];
            var changes = new List<(MusicAlbum Album, string? Name)>();
            foreach (var id in wanted.Keys.Union(mine.Keys).ToList())
            {
                if (_library.GetItemById(id) is not MusicAlbum album)
                {
                    mine.Remove(id);
                    continue;
                }

                var now = album.ForcedSortName;
                var name = wanted.GetValueOrDefault(id);
                var own = mine.GetValueOrDefault(id);
                if (album.IsLocked || (!string.IsNullOrEmpty(now) && now != own))
                {
                    // Gesperrt oder selbst eingetragen.
                    mine.Remove(id);
                }
                else if (string.IsNullOrEmpty(name))
                {
                    mine.Remove(id);
                    if (!string.IsNullOrEmpty(now))
                    {
                        changes.Add((album, null));
                    }
                }
                else
                {
                    mine[id] = name;
                    if (now != name)
                    {
                        changes.Add((album, name));
                    }
                }
            }

            _store.Write(FileName, mine);
            foreach (var (album, name) in changes)
            {
                album.ForcedSortName = name;

                // "None" schreibt nur in Jellyfins Datenbank und legt keine NFO-Dateien neben die Hörspiele.
                await _library.UpdateItemAsync(album, album.GetParent(), ItemUpdateType.None, CancellationToken.None).ConfigureAwait(false);
            }

            if (changes.Count > 0)
            {
                _logger.LogInformation("Hörspiele: Reihenfolge bei {Count} Folgen angepasst", changes.Count);
            }
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Hörspiele: Reihenfolge nicht angepasst");
        }
        finally
        {
            _one.Release();
        }
    }
}
