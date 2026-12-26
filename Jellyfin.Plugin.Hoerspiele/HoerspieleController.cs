using System.ComponentModel.DataAnnotations;
using Jellyfin.Database.Implementations.Entities;
using MediaBrowser.Controller.Library;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace Jellyfin.Plugin.Hoerspiele;

/// <summary>Was die Oberfläche anzeigen soll: Schalter des Admins und eigene Wahl.</summary>
public sealed record ClientSettings(UserSettings Allowed, UserSettings Own);

/// <summary>Stelle zum Weiterhören.</summary>
public sealed record ResumePoint(Guid Album, string Name, string Series, Guid Track, int Index, int Count, long Ticks, double Percent, bool IsNext, long Rewind);

/// <summary>Stelle, an der der Einschlaf-Timer angehalten hat.</summary>
public sealed record SleepReport(Guid Track, long Ticks);

/// <summary>Eine Folge mit ihren Stücken.</summary>
public sealed record EpisodeInfo(bool IsEpisode, Guid Album, IReadOnlyList<Guid> Tracks, ResumePoint? Resume, Guid? Next);

/// <summary>Schnittstelle für die Ergänzungen in der Oberfläche.</summary>
[ApiController]
[Authorize]
[Route("Hoerspiele")]
public class HoerspieleController : ControllerBase
{
    private readonly EpisodeIndex _index;
    private readonly StateStore _store;
    private readonly ContinuePlaylist _playlist;
    private readonly ILibraryManager _library;
    private readonly IUserManager _users;

    public HoerspieleController(EpisodeIndex index, StateStore store, ContinuePlaylist playlist, ILibraryManager library, IUserManager users)
    {
        _index = index;
        _store = store;
        _playlist = playlist;
        _library = library;
        _users = users;
    }

    [HttpGet("hoerspiele.js")]
    [AllowAnonymous]
    public ActionResult GetScript()
    {
        Response.Headers.CacheControl = "no-cache";
        return File(typeof(HoerspieleController).Assembly.GetManifestResourceStream("hoerspiele.js")!, "text/javascript; charset=utf-8");
    }

    [HttpGet("Einstellungen")]
    public ActionResult<ClientSettings> GetSettings() => CurrentUser() is { } user ? Settings(user) : Forbid();

    [HttpPost("Einstellungen")]
    public ActionResult<ClientSettings> SetSettings([FromBody, Required] UserSettings settings)
    {
        if (CurrentUser() is not { } user)
        {
            return Forbid();
        }

        var old = _store.Get(user.Id).Settings;
        _store.Update(user.Id, s => s with { Settings = settings.Checked() });
        if (old.ContinuePlaylist != settings.ContinuePlaylist || old.NextEpisode != settings.NextEpisode)
        {
            _playlist.Schedule(user.Id);
        }

        return Settings(user);
    }

    [HttpGet("Weiter")]
    public ActionResult<IReadOnlyList<ResumePoint>> GetStarted()
    {
        if (CurrentUser() is not { } user)
        {
            return Forbid();
        }

        return Plugin.Options.Resume && _store.Get(user.Id).Settings.Resume
            ? _store.Get(user.Id).Started.Select(p => Point(p, user)).OfType<ResumePoint>().Take(16).ToList()
            : new List<ResumePoint>();
    }

    /// <summary>Entfernt eine Folge aus "Weiterhören".</summary>
    [HttpDelete("Weiter/{albumId}")]
    public ActionResult Forget([FromRoute, Required] Guid albumId)
    {
        if (CurrentUser() is not { } user)
        {
            return Forbid();
        }

        _store.Update(user.Id, s => s with { Positions = [.. s.Positions.Where(p => p.Album != albumId)] });
        _playlist.Schedule(user.Id);
        return NoContent();
    }

    /// <summary>Meldet, dass der Einschlaf-Timer angehalten hat.</summary>
    [HttpPost("Schlaf")]
    public ActionResult Slept([FromBody, Required] SleepReport report)
    {
        if (CurrentUser() is not { } user)
        {
            return Forbid();
        }

        var o = Plugin.Options;
        var own = _store.Get(user.Id).Settings;
        if (o.Resume && o.SleepTimer && o.RewindAfterSleep && own.RewindAfterSleep
            && _index.AlbumOf(_library.GetItemById(report.Track)) is { } album && album.IsVisible(user))
        {
            var tracks = EpisodeIndex.Tracks(album).Select(t => (t.Id, t.RunTimeTicks ?? 0)).ToList();
            _store.Update(user.Id, s => Listening.Sleep(s, album.Id, tracks, report.Track, report.Ticks, own.RewindMinutes * TimeSpan.TicksPerMinute, DateTime.UtcNow));
            _playlist.Schedule(user.Id);
        }

        return NoContent();
    }

    [HttpGet("Folge/{itemId}")]
    public ActionResult<EpisodeInfo> GetEpisode([FromRoute, Required] Guid itemId)
    {
        if (CurrentUser() is not { } user)
        {
            return Forbid();
        }

        if (_index.AlbumOf(_library.GetItemById(itemId)) is not { } album || !album.IsVisible(user))
        {
            return new EpisodeInfo(false, Guid.Empty, [], null, null);
        }

        var state = _store.Get(user.Id);
        var position = Plugin.Options.Resume && state.Settings.Resume ? state.Started.FirstOrDefault(p => p.Album == album.Id && !p.IsNext) : null;
        var next = _index.Next(album.Id) is { } n && _index.Album(n.Id) is { } following && following.IsVisible(user) ? n.Id : (Guid?)null;
        return new EpisodeInfo(true, album.Id, [.. EpisodeIndex.Tracks(album).Select(t => t.Id)], position is null ? null : Point(position, user), next);
    }

    private static ClientSettings Allow(UserSettings own)
    {
        var o = Plugin.Options;
        return new ClientSettings(
            new UserSettings
            {
                Resume = o.Resume,
                NextEpisode = o.NextEpisode,
                SkipButtons = o.SkipButtons,
                SleepTimer = o.SleepTimer,
                Speed = o.Speed,
                ContinuePlaylist = o.ContinuePlaylist && o.Resume,
                RewindAfterPause = o.RewindAfterPause,
                RewindAfterSleep = o.RewindAfterSleep && o.SleepTimer,
                FadeOut = o.FadeOut && o.SleepTimer,
                ExtendButton = o.ExtendButton && o.SleepTimer,
                AutoSleep = o.AutoSleep && o.SleepTimer
            },
            own);
    }

    private ClientSettings Settings(User user) => Allow(_store.Get(user.Id).Settings);

    private ResumePoint? Point(Position p, User user)
    {
        if (_index.Album(p.Album) is not { } album || !album.IsVisible(user) || _index.Find(p.Album) is not { } episode)
        {
            return null;
        }

        var tracks = EpisodeIndex.Tracks(album);
        var index = tracks.ToList().FindIndex(t => t.Id == p.Track);
        if (index < 0)
        {
            return null;
        }

        var all = tracks.Sum(t => t.RunTimeTicks ?? 0);
        var heard = tracks.Take(index).Sum(t => t.RunTimeTicks ?? 0) + p.Ticks;
        var state = _store.Get(user.Id);
        var rewind = Plugin.Options.RewindAfterPause && state.Settings.RewindAfterPause && !p.IsNext && state.Slept?.Album != p.Album
            ? Listening.AfterPause(DateTime.UtcNow - p.Updated)
            : 0;
        return new ResumePoint(album.Id, album.Name ?? string.Empty, episode.Series, p.Track, index, tracks.Count, p.Ticks, all > 0 ? Math.Round(100d * heard / all, 1) : 0, p.IsNext, rewind);
    }

    private User? CurrentUser()
        => Guid.TryParse(User.FindFirst("Jellyfin-UserId")?.Value, out var id) && id != Guid.Empty ? _users.GetUserById(id) : null;
}
