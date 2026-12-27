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
    more: ['Noch 15 Minuten', '15 more minutes'], auto: ['Einschlaf-Timer gestartet', 'Sleep timer started'], from: ['Von', 'From'], to: ['Bis', 'To'], length: ['Dauer', 'Duration'], amount: ['Wie weit', 'How far'],
    minute: ['Minute', 'minute'], earlier: ['Zurück', 'Previous'], later: ['Weiter', 'Next'],
    sBackSleep: ['Nach dem Einschlaf-Timer ein Stück zurückspulen', 'Rewind after the sleep timer'], sBackPause: ['Nach langen Pausen 10 bis 30 Sekunden zurückspulen', 'Rewind 10 to 30 seconds after long pauses'],
    sFade: ['In der letzten Minute des Timers leiser werden', 'Fade out during the last minute of the timer'], sMore: ['Knopf „Noch 15 Minuten“', 'Button “15 more minutes”'],
    sAuto: ['Einschlaf-Timer abends von selbst starten', 'Start the sleep timer automatically at night'],
    asleep: ['Einschlaf-Timer: Wiedergabe angehalten', 'Sleep timer: playback paused'], failed: ['Das hat nicht geklappt. Bitte noch einmal versuchen.', 'That did not work. Please try again.'],
    sResume: ['„Weiterhören“ auf der Startseite und bei jeder Folge', 'Show “Continue listening” on the home page and on episodes'],
    sNext: ['Nach dem Ende die nächste Folge abspielen', 'Play the next episode automatically'], sSkip: ['Knöpfe für 30 Sekunden vor und zurück', 'Buttons to skip 30 seconds'],
    sSleep: ['Einschlaf-Timer im Player', 'Sleep timer in the player'], sSpeed: ['Tempo im Player', 'Speed control in the player'],
    sList: ['Playlist „Weiterhören“ pflegen, zum Beispiel für den Fire TV', 'Maintain a “Weiterhören” playlist, for example for Fire TV']
};
const t = key => words[key][de() ? 0 : 1];

const api = () => window.ApiClient;
const ready = () => !!api()?.getCurrentUserId?.();
const call = (type, path, body) => api().ajax({ type, url: api().getUrl('Hoerspiele/' + path), dataType: type === 'DELETE' || path === 'Schlaf' ? undefined : 'json', ...(body ? { data: JSON.stringify(body), contentType: 'application/json' } : {}) });
const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
const plain = id => String(id || '').replace(/-/g, '').toLowerCase();

let manager, toast, settings = null, settingsUser = null;
const features = { Resume: 0, NextEpisode: 0, SkipButtons: 0, SleepTimer: 0, Speed: 0, RewindAfterSleep: 0, FadeOut: 0, ExtendButton: 0, AutoSleep: 0, RewindAfterPause: 0, ContinuePlaylist: 0 };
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
// Der Reihe nach, sonst überschreibt eine schnelle zweite Änderung die erste.
let saving = Promise.resolve();
function saveSettings(change) {
    const mine = saving.then(async () => {
        settings = await call('POST', 'Einstellungen', { ...settings.Own, ...change });
        paint();
    });
    saving = mine.catch(() => {});
    return mine;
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
.hsNoch{display:none!important}
body.hsLaeuft.hsSchlaf.hsMehr .hsNoch{display:inline-flex!important;margin:0}
.hsLeiste{flex-wrap:wrap;align-items:center}
.hsWerte{display:flex;flex-wrap:wrap;gap:.6em 1em;padding:0 1.2rem .4em 3.4rem;margin-top:-.4em}
.hsWerte.hsAus{display:none}
.hsWerte label{display:flex;flex-direction:column;font-size:.85em}
.hsWerte select,.hsWerte input{font-size:1.1em;padding:.4em;margin-top:.2em;color:inherit;background:rgba(128,128,128,.2);border:1px solid rgba(128,128,128,.4);border-radius:.2em;color-scheme:dark light}
.hsWerte option{color:#000;background:#fff}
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
let playing = null, sleep = null;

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

async function playEpisode({ Album: albumId, Track: trackId, Ticks: ticks, Rewind: rewind }) {
    try {
        const info = await call('GET', 'Folge/' + albumId), items = await tracksOf(info.Tracks);
        const start = walk(items, Math.max(0, items.findIndex(i => plain(i.Id) === plain(trackId))), (ticks || 0) - (rewind || 0));
        await manager.play({ items, startIndex: start.index, startPositionTicks: start.ticks, serverId: api().serverId() });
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
    paused = null;
    if (sleep?.album && sleep.album !== playing?.album) setSleep(null);
    if (!playing && sleep) setSleep(null);
    paint();
    // Falls die nächste Folge trotz "Ende der Folge" anläuft, hält sie hier an.
    if (slipped) {
        manager.pause(p);
        toast?.(t('asleep'));
    } else if (playing) {
        autoSleep();
        await stopAtEnd(p);
        await followUp(p);
    }
}

function finish() {
    playing = paused = slept = null;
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
    if (value) slept = null;
    fade();
    paint();
}

const inWindow = () => {
    const now = new Date(Date.now()), time = String(now.getHours()).padStart(2, '0') + ':' + String(now.getMinutes()).padStart(2, '0'), { AutoFrom: from, AutoTo: to } = settings.Own;
    return from <= to ? time >= from && time < to : time >= from || time < to;
};
// Startet den Timer abends von selbst. Wer ihn ausschaltet, hat bis zum nächsten Abend Ruhe.
let declined = false;
function autoSleep() {
    if (!on('SleepTimer') || !on('AutoSleep')) return;
    if (!inWindow()) { declined = false; return; }
    const p = player();
    if (declined || sleep || !playing || !p?.isLocalPlayer || manager.paused(p)) return;
    const minutes = settings.Own.AutoMinutes;
    setSleep({ until: Date.now() + minutes * 60000, minutes });
    toast?.(`${t('auto')}: ${minutes} ${t('minutes')}`);
}

// Leiser werden in der letzten Minute. Jellyfin würde jede Änderung als Lautstärke des Benutzers speichern,
// deshalb kommt sie währenddessen nicht bei Jellyfin an.
let faded = null;
document.addEventListener('volumechange', e => { if (faded && e.target === faded.audio) e.stopImmediatePropagation(); }, true);
function fade() {
    const audio = document.querySelector('.mediaPlayerAudio'), left = sleep?.until ? sleep.until - Date.now() : Infinity;
    if (audio && left < 60000 && !sleep.loud && on('FadeOut') && isLocal(player())) {
        faded ??= { audio, base: audio.volume, last: audio.volume };
        clearTimeout(faded.done);
        faded.done = null;
        if (Math.abs(audio.volume - faded.last) > .02) {
            // Von Hand lauter oder leiser gestellt: Das gilt, und dieser Timer blendet nicht mehr aus.
            sleep.loud = true;
            faded = null;
            audio.dispatchEvent(new Event('volumechange'));
            return;
        }
        audio.volume = Math.max(0, faded.base * Math.max(.03, left / 60000));
        faded.last = audio.volume;
    } else if (faded && !faded.done) {
        faded.audio.volume = faded.last = faded.base;
        const old = faded;
        old.done = setTimeout(() => { if (faded === old) faded = null; }, 400);
    }
}

let paused = null, slept = null;
const EXTRA = 15, AFTER = 10 * 60000;
function fallAsleep(p) {
    const ticks = manager.getCurrentTicks(p), track = playing.id;
    manager.pause(p);
    setSleep(null);
    slept = { at: Date.now() };
    paused = { at: Date.now(), ticks };
    toast?.(t('asleep'));
    paint();
    if (on('RewindAfterSleep')) call('POST', 'Schlaf', { Track: track, Ticks: Math.round(ticks) }).catch(error => console.warn('Hörspiele: Stelle nicht zurückgesetzt', error));
}
let minute = 0;
setInterval(() => {
    if (sleep?.until) {
        const p = player();
        if (Date.now() < sleep.until) { fade(); paint(); } else if (p && playing && !manager.paused(p)) fallAsleep(p); else setSleep(null);
    } else if (playing && ++minute % 20 === 0) {
        autoSleep();
        if (slept) paint();
    }
}, 1000);

// Verlängert den laufenden Timer oder spielt nach seinem Ablauf ohne Zurückspulen weiter.
function extend() {
    const p = player();
    if (sleep?.until) return setSleep({ until: sleep.until + EXTRA * 60000, minutes: 0 });
    if (!p || !playing) return;
    paused = slept = null;
    setSleep({ until: Date.now() + EXTRA * 60000, minutes: EXTRA });
    manager.unpause(p);
}

const pauseBack = ms => ms < 5 * 60000 ? 0 : ms < 30 * 60000 ? 10 : ms < 180 * 60000 ? 20 : 30;
function onPause(p) {
    if (playing && !paused) paused = { at: Date.now(), ticks: manager.getCurrentTicks(p) };
}
function onUnpause(p) {
    const from = paused, asleep = slept;
    paused = slept = null;
    if (!playing) return;
    // Wer in der Pause selbst gesprungen ist, bleibt dort.
    if (from && Math.abs(manager.getCurrentTicks(p) - from.ticks) < 3e7) {
        const back = asleep ? (on('RewindAfterSleep') ? settings.Own.RewindMinutes * 60 : 0) : on('RewindAfterPause') ? pauseBack(Date.now() - from.at) : 0;
        if (back) skip(-back);
    }
    autoSleep();
    paint();
}

// Geht von einer Stelle aus vor oder zurück, auch über mehrere Stücke derselben Folge.
function walk(list, index, ticks) {
    const same = other => other && plain(other.AlbumId) === plain(list[index].AlbumId), length = () => list[index].RunTimeTicks || 0;
    while (ticks < 0 && same(list[index - 1]) && list[index - 1].RunTimeTicks) ticks += list[--index].RunTimeTicks;
    while (length() && ticks >= length() && list[index + 1]) {
        ticks = same(list[index + 1]) ? ticks - length() : 0;
        index++;
    }
    return { index, ticks: Math.round(Math.min(Math.max(0, ticks), length() ? Math.max(0, length() - 1e7) : Infinity)) };
}

let jump = null;
async function skip(seconds) {
    const p = player();
    if (!p || !manager.currentItem(p)) return;
    const now = manager.getCurrentTicks(p), list = await manager.getPlaylist(p), here = manager.getCurrentPlaylistIndex(p), goal = walk(list, here, now + seconds * 1e7);
    if (goal.index === here) return manager.seek(goal.ticks, p);
    jump = list[goal.index];
    jump.playOptions = { ...jump.playOptions, startPositionTicks: goal.ticks };
    manager.setCurrentPlaylistItem(jump.PlaylistItemId, p);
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

function makeMore() {
    const holder = el('div');
    holder.innerHTML = '<button is="emby-button" type="button" class="hsNoch raised emby-button"><span></span></button>';
    holder.querySelector('span').textContent = t('more');
    holder.firstChild.addEventListener('click', extend);
    return holder.firstChild;
}

function addButtons() {
    for (const page of document.querySelectorAll('#nowPlayingPage')) {
        if (page.querySelector('.hsKnopf')) continue;
        const box = page.querySelector('.nowPlayingInfoButtons');
        if (!box) continue;
        box.querySelector('.btnPreviousTrack')?.before(makeBack());
        box.querySelector('.btnNextTrack')?.after(makeForward());
        const row = el('div', 'hsLeiste');
        row.append(makeSpeed(), makeSleep(), makeMore());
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
    body.toggle('hsMehr', on('ExtendButton') && !!(sleep?.until || slept && Date.now() - slept.at < AFTER));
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
            const all = [...box.querySelectorAll('button,input,select')], first = all[0], last = all.at(-1);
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
        { name: t('off'), selected: !sleep, action: () => { declined = on('AutoSleep') && inWindow(); setSleep(null); changed(); } },
        ...[5, 10, 15, 30, 45, 60, 90].map(m => ({ name: m + ' ' + t('minutes'), selected: sleep?.minutes === m, action: until(m) })),
        { name: t('end'), selected: !!sleep?.album, action: () => { if (playing) { setSleep({ album: playing.album }); changed(); } } }
    ]);
}

// Werte unter einem Schalter: Auswahl oder Uhrzeit.
function valuesFor(key) {
    const minutes = list => list.map(m => [m, `${m} ${t(m === 1 ? 'minute' : 'minutes')}`]);
    const fields = { RewindAfterSleep: [['RewindMinutes', 'amount', minutes([1, 3, 5, 10])]], AutoSleep: [['AutoFrom', 'from'], ['AutoTo', 'to'], ['AutoMinutes', 'length', minutes([15, 20, 30, 45, 60, 90])]] }[key];
    if (!fields) return null;
    const row = el('div', 'hsWerte');
    for (const [name, label, choices] of fields) {
        const holder = el('label', '', t(label)), field = el(choices ? 'select' : 'input');
        if (choices) for (const [value, text] of choices) field.append(new Option(text, value)); else field.type = 'time';
        field.value = settings.Own[name];
        field.dataset.wert = name;
        field.addEventListener('change', async () => {
            if (!field.value) { field.value = settings.Own[name]; return; }
            try { await saveSettings({ [name]: choices ? Number(field.value) : field.value }); autoSleep(); } catch { field.value = settings.Own[name]; toast?.(t('failed')); }
        });
        holder.append(field);
        row.append(holder);
    }
    return row;
}

async function settingsDialog() {
    try { await loadSettings(true); } catch { return toast?.(t('failed')); }
    const labels = { Resume: 'sResume', NextEpisode: 'sNext', SkipButtons: 'sSkip', SleepTimer: 'sSleep', Speed: 'sSpeed', ContinuePlaylist: 'sList', RewindAfterSleep: 'sBackSleep', RewindAfterPause: 'sBackPause', FadeOut: 'sFade', ExtendButton: 'sMore', AutoSleep: 'sAuto' };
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
                try { await saveSettings({ [key]: input.checked }); applySpeed(player()); values?.classList.toggle('hsAus', !input.checked); if (key === 'AutoSleep') { declined = false; autoSleep(); } } catch { input.checked = !input.checked; toast?.(t('failed')); }
            });
            box.append(row);
            const values = valuesFor(key);
            if (values) { values.classList.toggle('hsAus', !input.checked); box.append(values); }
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
        row.firstChild.addEventListener('click', () => playEpisode(r));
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
    play.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); playEpisode(r); });
    return c;
}
// Eigene Blätter-Pfeile im Aussehen von Jellyfin. Dessen Pfeile melden Fehler, wenn eine Zeile schnell neu gezeichnet wird.
function arrows(section) {
    if (!document.documentElement.classList.contains('layout-desktop')) return;
    const scroller = section.querySelector('.emby-scroller'), slider = section.querySelector('.hsKarten'), bar = el('div', 'emby-scrollbuttons padded-right');
    section.classList.add('emby-scroller-container');
    for (const [icon, name, way] of [['chevron_left', 'earlier', -1], ['chevron_right', 'later', 1]]) {
        const holder = el('div');
        holder.innerHTML = `<button is="paper-icon-button-light" type="button" class="emby-scrollbuttons-button paper-icon-button-light"><span class="material-icons ${icon}" aria-hidden="true"></span></button>`;
        holder.firstChild.title = t(name);
        holder.firstChild.addEventListener('click', () => {
            const first = [...slider.children], left = scroller.getBoundingClientRect().left, width = scroller.clientWidth;
            const goal = way > 0 ? first.find(c => c.getBoundingClientRect().right > left + width + 5) : first.find(c => c.getBoundingClientRect().left >= left - width);
            // Jellyfin merkt sich die Breite der Zeile, deshalb erst neu messen lassen.
            scroller.scroller?.reload?.();
            if (goal === first[0]) scroller.scrollToPosition(0); else if (goal) scroller.toStart(goal);
        });
        bar.append(holder.firstChild);
    }
    section.hsPfeile = () => bar.classList.toggle('hide', slider.scrollWidth <= scroller.clientWidth + 20);
    section.addEventListener('mouseenter', section.hsPfeile);
    scroller.before(bar);
}
function placeHome(home, section) {
    const all = [...home.children].filter(x => x !== section && x.querySelector('.sectionTitle')), title = x => x.querySelector('.sectionTitle').textContent;
    // Direkt unter "Weiterschauen", sonst unter "Meine Medien". Das Plugin "Home Screen Sections" nennt die Zeile anders
    // und ordnet alle Zeilen über CSS, dort erkennt man sie an der Klasse.
    const at = all.find(x => x.classList.contains('ContinueWatching')) || all.find(x => /weiter ?(schauen|ansehen|sehen)|continue watching/i.test(title(x)))
        || all.find(x => x.classList.contains('MyMedia')) || all.find(x => !x.classList.contains('hide'));
    const order = at ? getComputedStyle(at).order : '0';
    if (section.style.order !== order) section.style.order = order;
    if (at ? at.nextElementSibling === section : section.parentNode === home) return;
    at ? at.after(section) : home.append(section);
    requestAnimationFrame(() => section.hsPfeile?.());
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
            section.innerHTML = '<h2 class="sectionTitle sectionTitle-cards padded-left"></h2><div is="emby-scroller" class="padded-top-focusscale padded-bottom-focusscale emby-scroller" data-centerfocus="true" data-scrollbuttons="false"><div class="hsKarten scrollSlider focuscontainer-x"></div></div>';
            section.querySelector('h2').textContent = t('resume');
            section.querySelector('.hsKarten').append(...list.map(card));
            section.hsLeer = !list.length;
            arrows(section);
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
            parts.events.on(p, 'pause', () => onPause(p));
            parts.events.on(p, 'unpause', () => onUnpause(p));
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
