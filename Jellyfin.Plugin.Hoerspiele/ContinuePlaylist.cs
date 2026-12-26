using System.Collections.Concurrent;
using Jellyfin.Data.Enums;
using MediaBrowser.Controller.Entities;
using MediaBrowser.Controller.Library;
using MediaBrowser.Controller.Playlists;
using MediaBrowser.Model.Playlists;
using Microsoft.Extensions.Logging;

namespace Jellyfin.Plugin.Hoerspiele;

/// <summary>Pflegt je Benutzer die Playlist "Weiterhören" für Apps mit eigener Oberfläche, etwa auf dem Fire TV.</summary>
public sealed class ContinuePlaylist
{
    public const string PlaylistName = "Weiterhören";

    private readonly ILibraryManager _library;
    private readonly IUserManager _users;
    private readonly IPlaylistManager _playlists;
    private readonly EpisodeIndex _index;
    private readonly StateStore _store;
    private readonly ILogger<ContinuePlaylist> _logger;
    private readonly ConcurrentDictionary<Guid, int> _waiting = new();
    private readonly SemaphoreSlim _one = new(1, 1);

    public ContinuePlaylist(ILibraryManager library, IUserManager users, IPlaylistManager playlists, EpisodeIndex index, StateStore store, ILogger<ContinuePlaylist> logger)
    {
        _library = library;
        _users = users;
        _playlists = playlists;
        _index = index;
        _store = store;
        _logger = logger;
    }

    /// <summary>Aktualisiert die Playlist kurz nach der letzten Änderung.</summary>
    public void Schedule(Guid userId)
    {
        var turn = _waiting.AddOrUpdate(userId, 1, (_, n) => n + 1);
        _ = Task.Run(async () =>
        {
            await Task.Delay(TimeSpan.FromSeconds(4)).ConfigureAwait(false);
            if (_waiting.TryGetValue(userId, out var now) && now == turn)
            {
                await UpdateAsync(userId).ConfigureAwait(false);
            }
        });
    }

    private async Task UpdateAsync(Guid userId)
    {
        await _one.WaitAsync().ConfigureAwait(false);
        try
        {
            if (_users.GetUserById(userId) is not { } user)
            {
                return;
            }

            var state = _store.Get(userId);
            var playlist = state.Playlist is { } id ? _library.GetItemById(id) as Playlist : null;
            if (playlist is not null && playlist.OwnerUserId != userId)
            {
                playlist = null;
            }

            if (!Plugin.Options.Resume || !Plugin.Options.ContinuePlaylist || !state.Settings.ContinuePlaylist)
            {
                if (playlist is not null)
                {
                    // Nur die selbst angelegte Playlist, keine Mediendateien.
                    _library.DeleteItem(playlist, new DeleteOptions { DeleteFileLocation = true });
                    _store.Update(userId, s => s with { Playlist = null });
                }

                return;
            }

            var tracks = new List<BaseItem>();
            foreach (var position in state.Started)
            {
                if (_index.Album(position.Album) is not { } album || !album.IsVisible(user))
                {
                    continue;
                }

                tracks.AddRange(EpisodeIndex.Tracks(album).SkipWhile(t => t.Id != position.Track));
                if (tracks.Count == 0)
                {
                    continue;
                }

                if (Plugin.Options.NextEpisode && state.Settings.NextEpisode && _index.Next(position.Album) is { } next && _index.Album(next.Id) is { } following && following.IsVisible(user))
                {
                    tracks.AddRange(EpisodeIndex.Tracks(following));
                }

                break;
            }

            if (playlist is null)
            {
                if (tracks.Count == 0)
                {
                    return;
                }

                var created = await _playlists.CreatePlaylist(new PlaylistCreationRequest
                {
                    Name = PlaylistName,
                    ItemIdList = [.. tracks.Select(t => t.Id)],
                    MediaType = MediaType.Audio,
                    UserId = userId,
                    Public = false
                }).ConfigureAwait(false);
                _store.Update(userId, s => s with { Playlist = Guid.Parse(created.Id) });
                return;
            }

            if (playlist.LinkedChildren.Select(c => c.ItemId).SequenceEqual(tracks.Select(t => (Guid?)t.Id)))
            {
                return;
            }

            playlist.LinkedChildren = [.. tracks.Select(LinkedChild.Create)];
            await playlist.UpdateToRepositoryAsync(ItemUpdateType.MetadataEdit, CancellationToken.None).ConfigureAwait(false);
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Hörspiele: Playlist nicht aktualisiert");
        }
        finally
        {
            _one.Release();
        }
    }
}
