// YouTube. The official embedded player is an <iframe>, and a page cannot draw an
// iframe inside a VR scene. So in VR the player fills this tab and the tab is
// captured (with the user's permission) and shown on the big screen. On the
// desktop the player is simply a window in the corner of the page.
import * as THREE from 'three';
import { T } from '../ui.js';
import { listView } from './common.js';

const HISTORY_MAX = 12;

function parseStart(val) {
  if (!val) return 0;
  if (/^\d+s?$/i.test(val)) return parseInt(val, 10) || 0;
  const m = val.match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s?)?$/i);
  if (!m) return 0;
  return (parseInt(m[1], 10) || 0) * 3600 + (parseInt(m[2], 10) || 0) * 60 + (parseInt(m[3], 10) || 0);
}

/** Accepts watch / youtu.be / shorts / live / embed links, playlists and bare video ids. */
export function parseYouTube(text) {
  text = String(text || '').trim();
  if (/^[\w-]{11}$/.test(text)) return { id: text, list: null, start: 0 };
  let u;
  try {
    u = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`);
  } catch {
    return null;
  }
  const host = u.hostname.replace(/^(www|m|music)\./, '');
  let id = null;
  if (host === 'youtu.be') {
    id = u.pathname.split('/')[1] || null;
  } else if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    if (u.pathname === '/watch') id = u.searchParams.get('v');
    else id = u.pathname.match(/^\/(?:embed|shorts|live|v)\/([\w-]{11})/)?.[1] ?? null;
  } else {
    return null;
  }
  if (id && !/^[\w-]{11}$/.test(id)) return null;
  const list = u.searchParams.get('list');
  if (!id && !list) return null;
  const start = parseStart(u.searchParams.get('t') || u.searchParams.get('start'));
  return { id, list, start };
}

export class YouTubeApp {
  id = 'youtube';
  title = 'YouTube';
  icon = 'tube';
  media = false;

  constructor(room) {
    this.room = room;
    this.stage = document.getElementById('yt-stage');
    this.player = null;
    this.ready = false;
    this.state = -1;
    this.current = null; // { id, list, start }
    this.title = 'YouTube';
    this.nowTitle = '';
    this.minimized = false;
    this.list = { page: 0 };
    this.history = room.settings.ytHistory ?? [];

    // tab capture → texture
    this.stream = null;
    this._connecting = false;
    this.capVideo = document.createElement('video');
    this.capVideo.muted = true;
    this.capVideo.playsInline = true;
    this.capTexture = new THREE.VideoTexture(this.capVideo);
    this.capTexture.colorSpace = THREE.SRGBColorSpace;
    this.capVideo.addEventListener('resize', () => this._present());

    document.getElementById('yt-close').addEventListener('click', () => {
      this.minimized = true;
      this.player?.pauseVideo?.();
      this._layout();
      room.refresh();
    });

    const self = this;
    this.transport = {
      get ready() {
        return self.ready && !!self.current;
      },
      get playing() {
        return self.state === 1 || self.state === 3;
      },
      get time() {
        return self.ready ? self.player.getCurrentTime() : 0;
      },
      get duration() {
        return self.ready ? self.player.getDuration() : NaN;
      },
      toggle() {
        if (!self.ready) return;
        if (this.playing) self.player.pauseVideo();
        else {
          self.minimized = false;
          self._layout();
          self.player.playVideo();
        }
      },
      seek(t) {
        if (self.ready) self.player.seekTo(Math.max(0, t), true);
      },
      setVolume(x) {
        if (self.ready) {
          self.player.unMute();
          self.player.setVolume(Math.round(x * 100));
        }
      },
      prev: () => this.current?.list && this.player?.previousVideo?.(),
      next: () => this.current?.list && this.player?.nextVideo?.(),
    };
  }

  _loadApi() {
    if (window.YT?.Player) return Promise.resolve();
    this._api ??= new Promise((resolve, reject) => {
      window.onYouTubeIframeAPIReady = resolve;
      const s = document.createElement('script');
      s.src = 'https://www.youtube.com/iframe_api';
      s.onerror = () => {
        this._api = null;
        reject(new Error('iframe_api'));
      };
      document.head.append(s);
    });
    return this._api;
  }

  async open(target) {
    this.current = target;
    this.minimized = false;
    this.nowTitle = '';
    this.room.showApp(this.id);
    this._layout();
    this.room.refresh();
    try {
      await this._loadApi();
    } catch {
      this.room.notify('Не удалось загрузить плеер YouTube — проверьте соединение', 'warn');
      return;
    }
    if (target !== this.current || this.room.active !== this) return;
    // The IFrame API has no load call accepting both a video ID and a playlist ID.
    // Use the embed parameters for that combination, including on subsequent opens.
    if (this.player && (!this.ready || (target.id && target.list))) {
      this.player.destroy();
      this.player = null;
      this.ready = false;
      this.state = -1;
      const mount = document.createElement('div');
      mount.id = 'yt-player';
      document.getElementById('yt-frame').replaceChildren(mount);
    }
    if (!this.player) {
      const vars = { autoplay: 1, playsinline: 1, rel: 0, fs: 0, start: target.start || 0 };
      if (target.list) Object.assign(vars, { listType: 'playlist', list: target.list });
      this.player = new YT.Player('yt-player', {
        width: '100%',
        height: '100%',
        videoId: target.id || undefined,
        playerVars: vars,
        events: {
          onReady: (e) => {
            if (e.target !== this.player) return;
            this.ready = true;
            this.player.setVolume(Math.round(this.room.settings.volume * 100));
            if (this.room.active !== this || this.minimized) this.player.pauseVideo();
            this.room.refresh();
          },
          onStateChange: (e) => e.target === this.player && this._onState(e.data),
          onError: (e) => e.target === this.player && this._onError(e.data),
        },
      });
    } else if (this.ready) {
      this._load(target);
    }
  }

  _load(t) {
    if (t.id) this.player.loadVideoById({ videoId: t.id, startSeconds: t.start || 0 });
    else this.player.loadPlaylist({ listType: 'playlist', list: t.list });
  }

  _onState(state) {
    this.state = state;
    if (state === 1) {
      const data = this.player.getVideoData?.() ?? {};
      if (data.title) this.nowTitle = data.title;
      const id = data.video_id || this.current?.id;
      if (id) this._remember(id, data.title || id);
    }
    this.room.refresh();
  }

  _onError(code) {
    const msg =
      code === 101 || code === 150
        ? 'Автор запретил показ этого видео на других сайтах. Откройте его на youtube.com и смотрите через «Экран».'
        : code === 100
          ? 'Видео не найдено или закрыто'
          : code === 2
            ? 'Неверная ссылка на видео'
            : `YouTube не смог воспроизвести видео (ошибка ${code})`;
    this.room.notify(msg, 'warn');
  }

  _remember(id, title) {
    this.history = [{ id, title }, ...this.history.filter((h) => h.id !== id)].slice(0, HISTORY_MAX);
    this.room.settings.ytHistory = this.history;
    this.room.saveSettings();
  }

  // ---------- tab capture (VR) ----------

  get canCapture() {
    return !!navigator.mediaDevices?.getDisplayMedia;
  }

  async connect() {
    if (this.stream) return true;
    if (this._connecting) return false;
    if (!this.canCapture) {
      this.room.notify('Этот браузер не умеет захватывать вкладку — нужен Chrome или Edge на компьютере', 'warn');
      return false;
    }
    this._connecting = true;
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: { frameRate: { ideal: 60 } },
        audio: false, // sound keeps playing from the tab itself
        preferCurrentTab: true,
        selfBrowserSurface: 'include',
        surfaceSwitching: 'exclude',
        monitorTypeSurfaces: 'exclude',
      });
      const track = stream.getVideoTracks()[0];
      // Limit the picture to the player. Only works when this very tab was picked.
      if (window.CropTarget && track.cropTo) {
        const wasHidden = this.stage.hidden;
        this.stage.hidden = false;
        try {
          await track.cropTo(await CropTarget.fromElement(this.stage));
        } catch {
          track.stop();
          this.stage.hidden = wasHidden;
          this.room.notify('Нужно выбрать именно эту вкладку («Эта вкладка»). Попробуйте ещё раз.', 'warn');
          return false;
        }
        this.stage.hidden = wasHidden;
      }
      track.addEventListener('ended', () => {
        if (this.stream === stream) this.disconnect();
      });
      this.stream = stream;
      this.capVideo.srcObject = stream;
      await this.capVideo.play().catch(() => {});
      this._layout();
      this.room.notify('Вкладка подключена — в шлеме YouTube будет на большом экране');
      return true;
    } catch (e) {
      this.room.notify(
        e.name === 'NotAllowedError'
          ? 'Захват не разрешён. Диалог Chrome появляется на мониторе — подтвердите его там.'
          : 'Не удалось начать захват вкладки',
        'warn',
      );
      return false;
    } finally {
      this._connecting = false;
      this.room.refresh();
    }
  }

  disconnect() {
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    this.capVideo.srcObject = null;
    this._layout();
    this.room.refresh();
  }

  /** Where the player lives right now: hidden, a desktop window, or the whole tab (VR capture). */
  _layout() {
    const active = this.room.active === this;
    const show = active && !!this.current && !this.minimized;
    const capture = show && this.room.presenting;
    this.stage.hidden = !show;
    document.body.classList.toggle('yt-capture', capture);
    this._present();
  }

  _present() {
    if (this.room.active !== this) return;
    const v = this.capVideo;
    if (this.stream && this.room.presenting && this.current && !this.minimized && v.videoWidth) {
      this.room.screen.setMedia(this.capTexture, v.videoWidth, v.videoHeight);
      this.room.setFormat({ projection: 'flat', stereo: 'mono' });
    } else {
      this.room.screen.clear();
    }
  }

  onXR() {
    this._layout();
  }

  activate() {
    this._layout();
    if (this.current && !this.player && !this.minimized) this.open(this.current);
  }

  deactivate() {
    this.player?.pauseVideo?.();
    this.stage.hidden = true;
    document.body.classList.remove('yt-capture');
  }

  build(p, r) {
    const room = this.room;
    p.button('y:paste', r.x, r.y, 420, 76, { label: 'Ссылка из буфера', icon: 'paste', primary: true, onClick: () => room.pasteLink() });

    const capLabel = this.stream ? 'Вкладка подключена' : 'Подключить вкладку';
    p.button('y:cap', r.x + 436, r.y, 420, 76, {
      label: capLabel,
      icon: 'monitor',
      on: !!this.stream,
      disabled: !this.canCapture,
      onClick: () => (this.stream ? this.disconnect() : this.connect()),
    });

    if (this.minimized && this.current) {
      p.button('y:show', r.x + r.w - 300, r.y, 300, 76, {
        label: 'Показать плеер',
        onClick: () => {
          this.minimized = false;
          this._layout();
          p.invalidate();
        },
      });
    }

    let y = r.y + 100;
    if (this.current) {
      p.box(r.x, y, r.w, 84, { fill: 'rgba(110,168,255,0.10)', stroke: 'rgba(110,168,255,0.35)' });
      p.icon('tube', r.x + 24, y + 22, 40, T.accent);
      p.text(this.nowTitle || 'Загружаю видео…', r.x + 84, y + 42, { size: 30, weight: 550, maxW: r.w - 110 });
      y += 100;
    }

    let hint;
    if (room.presenting && !this.stream) {
      hint = 'Чтобы видеть YouTube в шлеме, нажмите «Подключить вкладку» и подтвердите диалог Chrome на мониторе (выберите «Эта вкладка»).';
    } else if (!room.presenting && this.current) {
      hint = 'Плеер открыт в окне на странице. В шлеме он появится на большом экране — для этого подключите вкладку (лучше заранее, до входа в VR).';
    } else if (!this.current) {
      hint = 'Скопируйте ссылку на ролик или плейлист и нажмите «Ссылка из буфера». На компьютере можно вставить её в строку вверху страницы.';
    }
    if (hint) y = p.paragraph(hint, r.x + 4, y, r.w - 8, { size: 27 }) + 14;

    const rest = r.y + r.h - y;
    if (this.history.length && rest >= 70) {
      const rows = this.history.map((h) => ({ title: h.title, icon: 'tube' }));
      listView(p, 'y:hist', { x: r.x, y, w: r.w, h: rest }, rows, this.list, {
        active: this.history.findIndex((h) => h.id === this.current?.id),
        onPick: (i) => this.open({ id: this.history[i].id, list: null, start: 0 }),
      });
    }
  }
}
