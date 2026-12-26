using MediaBrowser.Controller.Library;
using MediaBrowser.Controller.Session;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;

namespace Jellyfin.Plugin.Hoerspiele;

/// <summary>Hört mit, was die Abspieler an den Server melden. Das klappt mit jeder Jellyfin-App.</summary>
public sealed class ListeningService : IHostedService
{
    private readonly ISessionManager _sessions;
    private readonly EpisodeIndex _index;
    private readonly StateStore _store;
    private readonly ContinuePlaylist _playlist;
    private readonly ILogger<ListeningService> _logger;

    public ListeningService(ISessionManager sessions, EpisodeIndex index, StateStore store, ContinuePlaylist playlist, ILogger<ListeningService> logger)
    {
        _sessions = sessions;
        _index = index;
        _store = store;
        _playlist = playlist;
        _logger = logger;
    }

    public Task StartAsync(CancellationToken cancellationToken)
    {
        _sessions.PlaybackStart += OnProgress;
        _sessions.PlaybackProgress += OnProgress;
        _sessions.PlaybackStopped += OnStopped;
        return Task.CompletedTask;
    }

    public Task StopAsync(CancellationToken cancellationToken)
    {
        _sessions.PlaybackStart -= OnProgress;
        _sessions.PlaybackProgress -= OnProgress;
        _sessions.PlaybackStopped -= OnStopped;
        return Task.CompletedTask;
    }

    private void OnProgress(object? sender, PlaybackProgressEventArgs e)
    {
        if (!e.IsAutomated)
        {
            Report(e, false);
        }
    }

    private void OnStopped(object? sender, PlaybackStopEventArgs e) => Report(e, true);

    private void Report(PlaybackProgressEventArgs e, bool stopped)
    {
        if (!Plugin.Options.Resume || e.Item is not MediaBrowser.Controller.Entities.Audio.Audio track || e.Users is not { Count: > 0 })
        {
            return;
        }

        try
        {
            if (_index.AlbumOf(track) is not { } album)
            {
                return;
            }

            var tracks = EpisodeIndex.Tracks(album).Select(t => (t.Id, t.RunTimeTicks ?? 0)).ToList();
            foreach (var user in e.Users)
            {
                (Guid, Guid)? next = null;
                if (stopped && Plugin.Options.NextEpisode && _store.Get(user.Id).Settings.NextEpisode && _index.Next(album.Id) is { } following
                    && _index.Album(following.Id) is { } nextAlbum && nextAlbum.IsVisible(user) && EpisodeIndex.Tracks(nextAlbum) is [var first, ..])
                {
                    next = (following.Id, first.Id);
                }

                _store.Update(user.Id, s => Listening.Report(s, album.Id, tracks, track.Id, e.PlaybackPositionTicks, stopped, next, DateTime.UtcNow));
                if (stopped)
                {
                    _playlist.Schedule(user.Id);
                }
            }
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Hörspiele: Hörstand nicht gespeichert");
        }
    }
}
