using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using MediaBrowser.Controller.Entities.Audio;
using MediaBrowser.Controller.Library;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.Logging;

namespace Jellyfin.Plugin.Hoerspiele;

/// <summary>
/// Ergänzt die Jellyfin-Oberfläche beim Ausliefern, die Dateien auf der Platte bleiben unverändert.
/// Auf den Seiten der Hörspielserien ersetzt er außerdem die Sortierung nach Jahr durch die nach Folge.
/// </summary>
public sealed class WebFilter : IStartupFilter
{
    public const string PlayerName = "hoerspielePlugin";

    private readonly EpisodeIndex _index;
    private readonly ILibraryManager _library;
    private readonly ILogger<WebFilter> _logger;

    public WebFilter(EpisodeIndex index, ILibraryManager library, ILogger<WebFilter> logger)
    {
        _index = index;
        _library = library;
        _logger = logger;
    }

    public Action<IApplicationBuilder> Configure(Action<IApplicationBuilder> next)
        => app =>
        {
            app.Use(HandleAsync);
            next(app);
        };

    public static string AddScript(string html)
    {
        var tag = $"<script src=\"../Hoerspiele/hoerspiele.js?v={typeof(WebFilter).Assembly.GetName().Version}\"></script>";
        var head = html.IndexOf("<head>", StringComparison.OrdinalIgnoreCase);
        return head < 0 || html.Contains(tag, StringComparison.Ordinal) ? html : html.Insert(head + 6, tag);
    }

    public static string AddPlugin(string json)
    {
        var root = JsonNode.Parse(json, documentOptions: new JsonDocumentOptions { AllowTrailingCommas = true, CommentHandling = JsonCommentHandling.Skip });
        if (root?["plugins"] is JsonArray plugins && !plugins.Any(p => p?.GetValueKind() == JsonValueKind.String && p.GetValue<string>() == PlayerName))
        {
            plugins.Add((JsonNode)PlayerName);
            return root.ToJsonString();
        }

        return json;
    }

    private void OrderEpisodes(HttpRequest request)
    {
        if (!Plugin.Options.SortEpisodes || !request.Path.Value!.EndsWith("/Items", StringComparison.OrdinalIgnoreCase))
        {
            return;
        }

        var query = request.Query;
        var artist = new[] { "AlbumArtistIds", "ArtistIds", "ContributingArtistIds" }.Select(k => query[k].ToString()).FirstOrDefault(v => v.Length > 0);
        if (artist is null || !string.Equals(query["IncludeItemTypes"], "MusicAlbum", StringComparison.OrdinalIgnoreCase)
            || !query["SortBy"].ToString().StartsWith("PremiereDate", StringComparison.OrdinalIgnoreCase)
            || !Guid.TryParse(artist, out var id) || _library.GetItemById(id) is not MusicArtist { Name: { } name } || !_index.IsEpisodeArtist(name))
        {
            return;
        }

        request.QueryString = QueryString.Create(query
            .Where(p => !p.Key.Equals("SortBy", StringComparison.OrdinalIgnoreCase) && !p.Key.Equals("SortOrder", StringComparison.OrdinalIgnoreCase))
            .Append(new("SortBy", "SortName")).Append(new("SortOrder", "Ascending")));
    }

    private async Task HandleAsync(HttpContext context, RequestDelegate next)
    {
        var path = context.Request.Path.Value ?? string.Empty;
        Func<string, string>? change = path.EndsWith("/web/", StringComparison.OrdinalIgnoreCase) || path.EndsWith("/web/index.html", StringComparison.OrdinalIgnoreCase)
            ? AddScript
            : path.EndsWith("/web/config.json", StringComparison.OrdinalIgnoreCase) ? AddPlugin : null;

        if (change is null || !HttpMethods.IsGet(context.Request.Method))
        {
            if (HttpMethods.IsGet(context.Request.Method) && path.Length > 0)
            {
                try
                {
                    OrderEpisodes(context.Request);
                }
                catch (Exception ex)
                {
                    _logger.LogWarning(ex, "Hörspiele: Reihenfolge der Folgen nicht geändert");
                }
            }

            await next(context).ConfigureAwait(false);
            return;
        }

        // Unverpackt und vollständig anfordern, sonst ließe sich der Inhalt nicht ergänzen.
        foreach (var header in new[] { "Accept-Encoding", "If-None-Match", "If-Modified-Since", "Range" })
        {
            context.Request.Headers.Remove(header);
        }

        var original = context.Response.Body;
        using var buffer = new MemoryStream();
        context.Response.Body = buffer;
        try
        {
            await next(context).ConfigureAwait(false);
        }
        finally
        {
            context.Response.Body = original;
        }

        var data = buffer.ToArray();
        if (context.Response.StatusCode == StatusCodes.Status200OK && !context.Response.Headers.ContainsKey("Content-Encoding"))
        {
            try
            {
                var text = Encoding.UTF8.GetString(data);
                var changed = change(text);
                if (!ReferenceEquals(changed, text))
                {
                    data = Encoding.UTF8.GetBytes(changed);
                    context.Response.Headers.Remove("ETag");
                    context.Response.Headers.Remove("Last-Modified");
                    context.Response.Headers.CacheControl = "no-cache";
                    context.Response.ContentLength = data.Length;
                }
            }
            catch (JsonException ex)
            {
                _logger.LogWarning(ex, "Hörspiele: config.json der Weboberfläche ist nicht lesbar");
            }
        }

        if (data.Length > 0)
        {
            await original.WriteAsync(data, context.RequestAborted).ConfigureAwait(false);
        }
    }
}
