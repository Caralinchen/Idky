(() => {
// Ergänzt Jellyfins eigene Oberfläche für Hörspiele. Jellyfin lädt die Klasse unten als Plugin
// und übergibt ihr den Player (playbackManager).
{
    // Browser halten oft eine alte config.json fest, in der dieses Plugin noch fehlt.
    const open = XMLHttpRequest.prototype.open;
    XMLHttpRequest.prototype.open = function (method, url, ...rest) {
        if (/(^|\/)config\.json$/.test(String(url))) url = url + '?hoerspiele=' + Date.now();
        return open.call(this, method, url, ...rest);
    };
}

const de = () => (document.documentElement.lang || navigator.language || '').toLowerCase().startsWith('de');
const words = {
    resume: ['Weiterhören', 'Continue listening'], next: ['Nächste Folge', 'Next episode'], track: ['Stück', 'Track'], of: ['von', 'of'],
    back: ['30 Sekunden zurück', 'Back 30 seconds'], forward: ['30 Sekunden vor', 'Forward 30 seconds'], sleep: ['Einschlaf-Timer', 'Sleep timer'], speed: ['Tempo', 'Speed'],
    off: ['Aus', 'Off'], minutes: ['Minuten', 'minutes'], end: ['Ende der Folge', 'End of episode'], left: ['noch', 'left:'], min: ['Min.', 'min'], normal: ['Normal', 'Normal'],
    settings: ['Hörspiele', 'Audio dramas'], close: ['Schließen', 'Close'], play: ['Abspielen', 'Play'], remove: ['Aus der Liste entfernen', 'Remove from list'],
    asleep: ['Einschlaf-Timer: Wiedergabe angehalten', 'Sleep timer: playback paused'], failed: ['Das hat nicht geklappt. Bitte noch einmal versuchen.', 'That did not work. Please try again.'],
    sResume: ['„Weiterhören“ auf der Startseite und bei jeder Folge', 'Show “Continue listening” on the home page and on episodes'],
    sNext: ['Nach dem Ende die nächste Folge abspielen', 'Play the next episode automatically'], sSkip: ['Knöpfe für 30 Sekunden vor und zurück', 'Buttons to skip 30 seconds'],
    sSleep: ['Einschlaf-Timer im Player', 'Sleep timer in the player'], sSpeed: ['Tempo im Player', 'Speed control in the player'],
    sList: ['Playlist „Weiterhören“ pflegen, zum Beispiel für den Fire TV', 'Maintain a “Weiterhören” playlist, for example for Fire TV']
};
const t = key => words[key][de() ? 0 : 1];

const api = () => window.ApiClient;
const ready = () => !!api()?.getCurrentUserId?.();
const call = (type, path, body) => api().ajax({ type, url: api().getUrl('Hoerspiele/' + path), dataType: type === 'DELETE' ? undefined : 'json', ...(body ? { data: JSON.stringify(body), contentType: 'application/json' } : {}) });
const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
const plain = id => String(id || '').replace(/-/g, '').toLowerCase();

let manager, toast, settings = null, settingsUser = null;
const features = { Resume: 0, NextEpisode: 0, SkipButtons: 0, SleepTimer: 0, Speed: 0, ContinuePlaylist: 0 };
const on = key => !!settings && settings.Allowed[key] && settings.Own[key];
async function loadSettings(force) {
    if (!ready()) return null;
    const user = api().getCurrentUserId();
    if (force || !settings || settingsUser !== user) {
        settings = await call('GET', 'Einstellungen');
        settingsUser = user;
    }
    return settings;
}
async function saveSettings(change) {
    settings = await call('POST', 'Einstellungen', { ...settings.Own, ...change });
    paint();
}

const style = el('style');
style.textContent = `
.hsKnopf{display:none!important}
body.hsLaeuft.hsSprung .hsSprungKnopf,body.hsLaeuft.hsSchlaf .hsSchlafKnopf,body.hsLaeuft.hsTempo .hsTempoKnopf{display:inline-flex!important;align-items:center;justify-content:center}
body.hsLaeuft.hsSprung #nowPlayingPage .btnRewind,body.hsLaeuft.hsSprung #nowPlayingPage .btnFastForward{display:none!important}
.layout-mobile body.hsLaeuft #nowPlayingPage .nowPlayingInfoButtons .btnRepeat,.layout-mobile body.hsLaeuft #nowPlayingPage .nowPlayingInfoButtons .btnShuffleQueue{display:none!important}
.hsLeiste{display:none;justify-content:center;gap:.5em;width:100%;margin-top:.3em}
body.hsLaeuft .hsLeiste{display:flex}
.layout-desktop .hsLeiste{justify-content:flex-start}
.hsKarten{display:flex}
.hsWert{font-size:.85rem;margin:0 .3em;font-weight:500;white-space:nowrap}
.hsKnopf.hsAn{color:#00a4dc}
.hsHuelle{position:fixed;inset:0;z-index:1000;display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,.6)}
.hsDialog{max-width:min(92vw,30em);max-height:84vh;overflow:auto;border-radius:.2em;padding:.4em 0;box-sizing:border-box}
.hsDialog h1{margin:.6em 0 .5em;padding:0 1rem;font-size:1.3em}
.hsDialog .hsWahl{display:flex;align-items:center;width:100%;min-height:3em;padding:.4em 1.2em .4em .6em;margin:0;border:0;background:none;color:inherit;font:inherit;text-align:left;cursor:pointer}
.hsDialog .hsWahl:hover,.hsDialog .hsWahl:focus-visible{background:rgba(128,128,128,.25)}
.hsDialog .hsWahl .material-icons{margin:0 .7em 0 .4em;font-size:1.4em}
.hsDialog .checkboxContainer{padding:0 1.2rem;margin:.9em 0}
.hsDialog .hsZu{margin:.6em 1.2rem .8em}
.hsWeiter{margin:.6em 0}
.hsWeiter button{margin:0}
.hsStart .hsSpiel{position:absolute;right:.3em;bottom:.5em;background:rgba(0,0,0,.65);color:#fff;border-radius:50%}
.hsStart .cardImageContainer{background-size:cover;background-position:center}
`;
document.head.append(style);

// ---------- Player ----------
const player = () => manager?.getCurrentPlayer?.();
const isLocal = p => !!p && p.isLocalPlayer && p.id === 'htmlaudioplayer';
let playing = null, sleep = null, tick = null;

const episodes = new Map();
async function episodeOf(item) {
    const key = plain(item?.AlbumId || item?.Id);
    if (!key || item.Type !== 'Audio') return null;
    if (!episodes.has(key)) {
        if (episodes.size > 200) episodes.clear();
        const request = call('GET', 'Folge/' + item.Id);
        episodes.set(key, request);
        request.catch(() => episodes.delete(key));
    }
    const info = await episodes.get(key);
    return info.IsEpisode ? info : null;
}

async function tracksOf(ids) {
    const found = new Map();
    for (let i = 0; i < ids.length; i += 80) {
        const page = await api().getItems(api().getCurrentUserId(), { Ids: ids.slice(i, i + 80).join(','), Fields: 'Chapters', EnableTotalRecordCount: false });
        for (const item of page.Items) found.set(plain(item.Id), item);
    }
    return ids.map(id => found.get(plain(id))).filter(Boolean);
}

async function playEpisode(albumId, trackId, ticks) {
    try {
        const info = await call('GET', 'Folge/' + albumId), items = await tracksOf(info.Tracks);
        const start = Math.max(0, items.findIndex(i => plain(i.Id) === plain(trackId)));
        await manager.play({ items, startIndex: start, startPositionTicks: ticks || 0, serverId: api().serverId() });
    } catch (error) {
        console.error('Hörspiele: Wiedergabe nicht gestartet', error);
        toast?.(t('failed'));
    }
}

function applySpeed(p) {
    if (!isLocal(p)) return;
    const rate = playing && on('Speed') ? settings.Own.Rate || 1 : 1;
    const audio = document.querySelector('.mediaPlayerAudio');
    // Der Standardwert gilt schon beim Laden des nächsten Stücks. Musik läuft immer normal.
    if (audio) audio.defaultPlaybackRate = rate;
    if (p.getPlaybackRate() !== rate) p.setPlaybackRate(rate);
}

async function onStart(e, p, state) {
    // Ein Sprung ins Nachbarstück gilt nur einmal.
    if (jump) { if (jump.playOptions) jump.playOptions.startPositionTicks = 0; jump = null; }
    const item = state?.NowPlayingItem;
    if (!item || item.MediaType === 'Video') return finish();
    let info = null;
    try {
        await loadSettings();
        info = await episodeOf(item);
    } catch (error) {
        console.warn('Hörspiele: Folge nicht erkannt', error);
    }
    if (plain(manager.currentItem(p)?.Id) !== plain(item.Id)) return;
    const slipped = sleep?.album && info && playing && plain(playing.info.Next) === plain(info.Album);
    playing = info ? { id: item.Id, album: plain(info.Album), info } : null;
    applySpeed(p);
    if (sleep?.album && sleep.album !== playing?.album) setSleep(null);
    if (!playing && sleep) setSleep(null);
    paint();
    // Falls die nächste Folge trotz "Ende der Folge" anläuft, hält sie hier an.
    if (slipped) {
        manager.pause(p);
        toast?.(t('asleep'));
    } else if (playing) {
        await stopAtEnd(p);
        await followUp(p);
    }
}

function finish() {
    playing = null;
    if (sleep) setSleep(null);
    paint();
}

// Hängt die nächste Folge an, sobald das letzte Stück läuft. So geht es auch bei gesperrtem Handy weiter.
let waitingFor = null;
async function followUp(p) {
    if (!playing || sleep?.album || !on('NextEpisode') || !playing.info.Next || !p.isLocalPlayer || manager.getRepeatMode(p) !== 'RepeatNone') return;
    const list = await manager.getPlaylist(p), here = manager.getCurrentPlaylistIndex(p), last = playing.info.Tracks.at(-1);
    if (here !== list.length - 1 || plain(playing.id) !== plain(last) || list.length < 2 && playing.info.Tracks.length > 1) return;
    if (waitingFor === playing.id) return;
    const from = waitingFor = playing.id;
    try {
        const next = await call('GET', 'Folge/' + playing.info.Next), items = await tracksOf(next.Tracks);
        if (items.length && playing?.id === from && !sleep?.album) await manager.queue({ items });
    } finally {
        waitingFor = null;
    }
}

// "Ende der Folge": Jellyfin spielt nach dem letzten Stück nichts mehr ab.
async function stopAtEnd(p) {
    if (!playing || !p?.isLocalPlayer) return;
    const list = await manager.getPlaylist(p), after = list[manager.getCurrentPlaylistIndex(p) + 1];
    const atEnd = !after || plain(after.AlbumId) !== playing.album;
    manager._playNextAfterEnded = !(sleep?.album && atEnd);
}

function setSleep(value) {
    sleep = value;
    clearInterval(tick);
    if (sleep?.until) tick = setInterval(checkSleep, 1000);
    paint();
}
function checkSleep() {
    if (!sleep?.until) return;
    if (Date.now() >= sleep.until) {
        const p = player();
        setSleep(null);
        if (p && !manager.paused(p)) {
            manager.pause(p);
            toast?.(t('asleep'));
        }
    } else paint();
}

let jump = null;
async function skip(seconds) {
    const p = player(), item = manager.currentItem(p);
    if (!p || !item) return;
    const now = manager.getCurrentTicks(p), length = item.RunTimeTicks || 0, target = now + seconds * 1e7;
    const list = await manager.getPlaylist(p), here = manager.getCurrentPlaylistIndex(p);
    const go = (other, ticks) => {
        jump = other;
        other.playOptions = { ...other.playOptions, startPositionTicks: Math.round(Math.max(0, ticks)) };
        manager.setCurrentPlaylistItem(other.PlaylistItemId, p);
    };
    const same = other => other && plain(other.AlbumId) === plain(item.AlbumId);
    if (target < 0 && same(list[here - 1]) && list[here - 1].RunTimeTicks) return go(list[here - 1], list[here - 1].RunTimeTicks + target);
    if (length && target >= length && list[here + 1]) return go(list[here + 1], same(list[here + 1]) ? Math.min(target - length, (list[here + 1].RunTimeTicks || 0) / 2) : 0);
    manager.seek(Math.min(Math.max(0, target), length ? length - 1e7 : target), p);
}

// ---------- Knöpfe ----------
function button(kind, icon, title, action) {
    const holder = el('div');
    holder.innerHTML = `<button is="paper-icon-button-light" type="button" class="hsKnopf ${kind} mediaButton autoSize paper-icon-button-light"><span class="material-icons ${icon}" aria-hidden="true"></span></button>`;
    const b = holder.firstChild;
    b.title = title;
    b.setAttribute('aria-label', title);
    if (kind !== 'hsSprungKnopf') b.append(el('span', 'hsWert'));
    b.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); action(b); });
    return b;
}
const makeBack = () => button('hsSprungKnopf', 'replay_30', t('back'), () => skip(-30));
const makeForward = () => button('hsSprungKnopf', 'forward_30', t('forward'), () => skip(30));
const makeSleep = () => button('hsSchlafKnopf', 'bedtime', t('sleep'), sleepMenu);
const makeSpeed = () => button('hsTempoKnopf', 'speed', t('speed'), speedMenu);

function addButtons() {
    for (const page of document.querySelectorAll('#nowPlayingPage')) {
        if (page.querySelector('.hsKnopf')) continue;
        const box = page.querySelector('.nowPlayingInfoButtons');
        if (!box) continue;
        box.querySelector('.btnPreviousTrack')?.before(makeBack());
        box.querySelector('.btnNextTrack')?.after(makeForward());
        const row = el('div', 'hsLeiste');
        row.append(makeSpeed(), makeSleep());
        box.parentNode.after(row);
    }
    const bar = document.querySelector('.nowPlayingBar');
    if (bar && !bar.querySelector('.hsKnopf') && !document.documentElement.classList.contains('layout-mobile')) {
        bar.querySelector('.previousTrackButton')?.before(makeBack());
        bar.querySelector('.nowPlayingBarCenter .nextTrackButton')?.after(makeForward());
        bar.querySelector('.nowPlayingBarRight')?.prepend(makeSpeed(), makeSleep());
    }
}

function paint() {
    addButtons();
    const body = document.body.classList, local = isLocal(player());
    body.toggle('hsLaeuft', !!playing);
    body.toggle('hsSprung', on('SkipButtons'));
    body.toggle('hsSchlaf', on('SleepTimer') && !!player()?.isLocalPlayer);
    body.toggle('hsTempo', on('Speed') && local);
    const rate = settings?.Own.Rate || 1, minutes = sleep?.until ? Math.max(1, Math.ceil((sleep.until - Date.now()) / 60000)) : 0;
    const put = (node, text) => { if (node && node.textContent !== text) node.textContent = text; };
    for (const b of document.querySelectorAll('.hsTempoKnopf')) {
        put(b.querySelector('.hsWert'), rate === 1 ? '' : rateText(rate));
        b.classList.toggle('hsAn', rate !== 1);
    }
    for (const b of document.querySelectorAll('.hsSchlafKnopf')) {
        put(b.querySelector('.hsWert'), minutes ? minutes + ' ' + t('min') : sleep ? t('end') : '');
        b.classList.toggle('hsAn', !!sleep);
    }
}

// ---------- Menüs im Stil von Jellyfin ----------
function dialog(title, fill) {
    const before = document.activeElement, shell = el('div', 'hsHuelle'), box = el('div', 'dialog hsDialog');
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-modal', 'true');
    box.setAttribute('aria-label', title);
    box.append(el('h1', '', title));
    const close = () => { shell.remove(); document.removeEventListener('keydown', keys, true); removeEventListener('hashchange', close); before?.focus?.(); };
    const keys = e => {
        if (e.key === 'Escape' || e.key === 'Back') { e.preventDefault(); e.stopPropagation(); close(); }
        if (e.key === 'Tab') {
            const all = [...box.querySelectorAll('button,input')], first = all[0], last = all.at(-1);
            if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); } else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
        }
    };
    fill(box, close);
    shell.append(box);
    shell.addEventListener('click', e => { if (e.target === shell) close(); });
    document.addEventListener('keydown', keys, true);
    addEventListener('hashchange', close);
    document.body.append(shell);
    (box.querySelector('[aria-checked=true]') || box.querySelector('button,input'))?.focus();
}
function menu(title, choices) {
    dialog(title, (box, close) => {
        for (const c of choices) {
            const b = el('button', 'hsWahl'), icon = el('span', 'material-icons ' + (c.selected ? 'check' : ''));
            b.type = 'button';
            b.setAttribute('role', 'menuitemradio');
            b.setAttribute('aria-checked', String(!!c.selected));
            icon.style.minWidth = '1em';
            icon.setAttribute('aria-hidden', 'true');
            b.append(icon, el('span', '', c.name));
            b.addEventListener('click', () => { close(); c.action(); });
            box.append(b);
        }
    });
}
const rateText = rate => String(rate).replace('.', de() ? ',' : '.') + '×';
function speedMenu() {
    menu(t('speed'), [0.75, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2].map(rate => ({
        name: rate === 1 ? t('normal') : rateText(rate), selected: rate === (settings.Own.Rate || 1),
        action: async () => {
            try { await saveSettings({ Rate: rate }); applySpeed(player()); } catch { toast?.(t('failed')); }
        }
    })));
}
function sleepMenu() {
    const changed = async () => { const p = player(); await stopAtEnd(p); if (p && !sleep?.album) await followUp(p); };
    const until = minutes => () => { setSleep({ until: Date.now() + minutes * 60000, minutes }); changed(); };
    menu(sleep?.until ? `${t('sleep')} (${t('left')} ${Math.max(1, Math.ceil((sleep.until - Date.now()) / 60000))} ${t('min')})` : t('sleep'), [
        { name: t('off'), selected: !sleep, action: () => { setSleep(null); changed(); } },
        ...[5, 10, 15, 30, 45, 60, 90].map(m => ({ name: m + ' ' + t('minutes'), selected: sleep?.minutes === m, action: until(m) })),
        { name: t('end'), selected: !!sleep?.album, action: () => { if (playing) { setSleep({ album: playing.album }); changed(); } } }
    ]);
}

async function settingsDialog() {
    try { await loadSettings(true); } catch { return toast?.(t('failed')); }
    const labels = { Resume: 'sResume', NextEpisode: 'sNext', SkipButtons: 'sSkip', SleepTimer: 'sSleep', Speed: 'sSpeed', ContinuePlaylist: 'sList' };
    dialog(t('settings'), (box, close) => {
        for (const key of Object.keys(features)) {
            if (!settings.Allowed[key]) continue;
            const row = el('div', 'checkboxContainer');
            row.innerHTML = '<label class="emby-checkbox-label"><input is="emby-checkbox" type="checkbox"><span></span></label>';
            const input = row.querySelector('input');
            row.querySelector('span').textContent = t(labels[key]);
            input.checked = settings.Own[key];
            input.dataset.schalter = key;
            input.addEventListener('change', async () => {
                try { await saveSettings({ [key]: input.checked }); applySpeed(player()); } catch { input.checked = !input.checked; toast?.(t('failed')); }
            });
            box.append(row);
        }
        const done = el('div', 'hsZu');
        done.innerHTML = '<button is="emby-button" type="button" class="raised button-submit block emby-button"><span></span></button>';
        done.querySelector('span').textContent = t('close');
        done.firstChild.addEventListener('click', close);
        box.append(done);
    });
}

// ---------- Folgenseite ----------
async function detailPage(page) {
    const mark = page.hsAnfrage = {};
    page.querySelectorAll('.hsWeiter').forEach(x => x.remove());
    const id = new URLSearchParams(location.hash.split('?')[1]).get('id');
    if (!id || !ready()) return;
    try {
        await loadSettings();
        if (!on('Resume')) return;
        const info = await call('GET', 'Folge/' + id);
        if (page.hsAnfrage !== mark || !info.Resume) return;
        const r = info.Resume, row = el('div', 'hsWeiter');
        row.innerHTML = '<button is="emby-button" type="button" class="raised button-submit emby-button"><span class="material-icons play_arrow" aria-hidden="true"></span><span></span></button>';
        row.querySelector('span:last-child').textContent = `${t('resume')}: ${t('track')} ${r.Index + 1} ${t('of')} ${r.Count}, ${clock(r.Ticks)}`;
        row.firstChild.addEventListener('click', () => playEpisode(r.Album, r.Track, r.Ticks));
        page.querySelector('.mainDetailButtons')?.after(row);
    } catch (error) {
        console.warn('Hörspiele: Hörstand nicht geladen', error);
    }
}
const clock = ticks => { const s = Math.floor(ticks / 1e7), h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, two = n => String(n).padStart(2, '0'); return (h ? h + ':' + two(m) : m) + ':' + two(s % 60); };

// ---------- Startseite ----------
let homeWatch = null, homeBusy = false;
function card(r) {
    const c = el('div', 'card overflowSquareCard card-hoverable');
    c.innerHTML = '<div class="cardBox cardBox-bottompadded"><div class="cardScalable"><div class="cardPadder cardPadder-overflowSquare"></div>'
        + '<a class="cardImageContainer coveredImage cardContent"><div class="innerCardFooter fullInnerCardFooter innerCardFooterClear"><div class="itemProgressBar"><div class="itemProgressBarForeground"></div></div></div></a>'
        + '<button is="paper-icon-button-light" type="button" class="hsSpiel paper-icon-button-light"><span class="material-icons play_arrow" aria-hidden="true"></span></button></div>'
        + '<div class="cardText cardTextCentered cardText-first"><a class="textActionButton"></a></div><div class="cardText cardTextCentered cardText-secondary"></div></div>';
    const href = `#/details?id=${r.Album}&serverId=${api().serverId()}`, image = c.querySelector('.cardImageContainer'), name = c.querySelector('.textActionButton'), play = c.querySelector('.hsSpiel');
    image.href = name.href = href;
    image.setAttribute('aria-label', r.Name);
    image.style.backgroundImage = `url("${api().getUrl(`Items/${r.Album}/Images/Primary`, { fillWidth: 400, fillHeight: 400, quality: 90 })}")`;
    name.textContent = name.title = r.Name;
    c.querySelector('.cardText-secondary').textContent = r.IsNext ? t('next') : `${t('track')} ${r.Index + 1} ${t('of')} ${r.Count}`;
    if (r.IsNext) c.querySelector('.innerCardFooter').remove(); else c.querySelector('.itemProgressBarForeground').style.width = r.Percent + '%';
    play.title = t('play');
    play.setAttribute('aria-label', `${t('resume')}: ${r.Name}`);
    play.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); playEpisode(r.Album, r.Track, r.Ticks); });
    return c;
}
function placeHome(home, section) {
    const all = [...home.children].filter(x => x !== section && !x.classList.contains('hide') && x.childElementCount);
    // Direkt hinter "Weiterschauen", sonst hinter "Meine Medien".
    const at = all.find(x => /weiterschauen|continue watching/i.test(x.querySelector('.sectionTitle')?.textContent || '')) || all[0];
    if (at ? at.nextElementSibling !== section : section.parentNode !== home) at ? at.after(section) : home.append(section);
}
async function homePage(refresh) {
    const home = document.querySelector('#indexPage:not(.hide) #homeTab .sections');
    if (!home || !ready() || homeBusy) return;
    homeBusy = true;
    try {
        await loadSettings();
        let section = home.hsSection;
        if (!section || refresh) {
            const list = on('Resume') ? await call('GET', 'Weiter') : [];
            section?.remove();
            // Ohne die Klasse itemsContainer: Jellyfin ruft dort eigene Funktionen auf, die es hier nicht gibt.
            section = el('div', 'verticalSection hsStart');
            section.innerHTML = '<h2 class="sectionTitle sectionTitle-cards padded-left"></h2><div is="emby-scroller" class="padded-top-focusscale padded-bottom-focusscale emby-scroller" data-centerfocus="true"><div class="hsKarten scrollSlider focuscontainer-x"></div></div>';
            section.querySelector('h2').textContent = t('resume');
            section.querySelector('.hsKarten').append(...list.map(card));
            section.hsLeer = !list.length;
            home.hsSection = section;
        }
        if (!section.hsLeer) placeHome(home, section);
        if (homeWatch?.home !== home) {
            homeWatch?.disconnect();
            let wait;
            homeWatch = new MutationObserver(() => { clearTimeout(wait); wait = setTimeout(() => { if (home.isConnected && home.hsSection && !home.hsSection.hsLeer) placeHome(home, home.hsSection); }, 300); });
            homeWatch.home = home;
            homeWatch.observe(home, { childList: true });
        }
    } catch (error) {
        console.warn('Hörspiele: Startseite nicht ergänzt', error);
    } finally {
        homeBusy = false;
    }
}

// ---------- Eigene Einstellungen im Benutzermenü ----------
async function preferences(tries = 20) {
    const list = document.querySelector('#myPreferencesMenuPage:not(.hide) .verticalSection');
    if (!list) { if (tries && /mypreferencesmenu/i.test(location.hash)) setTimeout(preferences, 250, tries - 1); return; }
    if (list.querySelector('.hsEinstellungen')) return;
    const link = el('a', 'hsEinstellungen listItem-border emby-button');
    link.href = '#';
    link.style.cssText = 'display:block;margin:0;padding:0';
    link.innerHTML = '<div class="listItem"><span class="material-icons listItemIcon listItemIcon-transparent headphones" aria-hidden="true"></span><div class="listItemBody"><div class="listItemBodyText"></div></div></div>';
    link.querySelector('.listItemBodyText').textContent = t('settings');
    link.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); settingsDialog(); });
    list.append(link);
}

function route() {
    if (/mypreferencesmenu/i.test(location.hash)) preferences();
}
document.addEventListener('viewshow', e => {
    const page = e.target;
    if (page?.id === 'itemDetailPage') detailPage(page);
    if (page?.id === 'nowPlayingPage') paint();
    if (page?.id === 'indexPage') { homePage(true); setTimeout(homePage, 1500); }
    route();
}, true);
addEventListener('hashchange', route);

window.hoerspielePlugin = async () => class {
    constructor(parts) {
        this.name = 'Hörspiele';
        this.type = 'hoerspiele';
        this.id = 'hoerspiele';
        manager = parts.playbackManager;
        toast = parts.toast;
        parts.events.on(manager, 'playbackstart', (...args) => onStart(...args).catch(error => console.error('Hörspiele', error)));
        const stopped = next => {
            if (!next) finish();
            // Der Hörstand kommt kurz nach dem Stopp auf dem Server an.
            setTimeout(() => {
                homePage(true);
                const page = document.querySelector('#itemDetailPage:not(.hide)');
                if (page && !next) detailPage(page);
            }, 1200);
        };
        // Am Handy bricht Jellyfin 12.4 auf der Player-Seite am Ende ab, bevor alle Bescheid wissen.
        // Deshalb zusätzlich direkt beim Abspieler anmelden, und zwar vor der Player-Seite.
        const known = new WeakSet();
        const watch = p => {
            if (!p || known.has(p)) return;
            known.add(p);
            parts.events.on(p, 'playbackstop', (e, state) => stopped(state?.NextItem || state?.NextMediaType));
        };
        parts.events.on(manager, 'playbackstop', (e, info) => { if (!known.has(info?.player)) stopped(info?.nextItem); });
        parts.events.on(manager, 'playbackstart', (e, p) => watch(p));
        parts.events.on(manager, 'playerchange', (e, p) => watch(p));
        parts.events.on(manager, 'playerchange', () => paint());
        route();
        if (document.querySelector('#indexPage:not(.hide)')) homePage(true);
    }
};
})();
