using Jellyfin.Plugin.Hoerspiele.Configuration;
using MediaBrowser.Common.Configuration;
using MediaBrowser.Common.Plugins;
using MediaBrowser.Controller;
using MediaBrowser.Controller.Plugins;
using MediaBrowser.Model.Plugins;
using MediaBrowser.Model.Serialization;
using Microsoft.AspNetCore.Hosting;
using Microsoft.Extensions.DependencyInjection;

namespace Jellyfin.Plugin.Hoerspiele;

/// <summary>Einstiegspunkt des Plugins.</summary>
public class Plugin : BasePlugin<PluginConfiguration>, IHasWebPages
{
    public Plugin(IApplicationPaths applicationPaths, IXmlSerializer xmlSerializer)
        : base(applicationPaths, xmlSerializer)
    {
        Instance = this;
    }

    public static Plugin? Instance { get; private set; }

    public static PluginConfiguration Options => Instance?.Configuration ?? new PluginConfiguration();

    public override string Name => "Hörspiele";

    public override string Description => "Hörspiele weiterhören, richtig sortieren und bequemer abspielen.";

    public override Guid Id => Guid.Parse("b7a4f0de-2c51-4d0e-8f3a-6e19c5d27b48");

    public IEnumerable<PluginPageInfo> GetPages() =>
    [
        new PluginPageInfo
        {
            Name = "Hoerspiele",
            EmbeddedResourcePath = "Jellyfin.Plugin.Hoerspiele.Configuration.configPage.html"
        }
    ];
}

/// <summary>Meldet die Dienste des Plugins beim Server an.</summary>
public class PluginServiceRegistrator : IPluginServiceRegistrator
{
    public void RegisterServices(IServiceCollection serviceCollection, IServerApplicationHost applicationHost)
    {
        serviceCollection.AddSingleton<EpisodeIndex>();
        serviceCollection.AddSingleton<StateStore>();
        serviceCollection.AddSingleton<ContinuePlaylist>();
        serviceCollection.AddHostedService<ListeningService>();
        serviceCollection.AddHostedService<SortService>();
        serviceCollection.AddSingleton<IStartupFilter, WebFilter>();
    }
}
