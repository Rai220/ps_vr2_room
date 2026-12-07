// Helpers shared by the apps.
import { T } from '../ui.js';

/** Guess projection and 3D layout from a file name or URL ("clip_180_sbs.mp4"). */
export function guessFormat(name) {
  const n = String(name).toLowerCase();
  let projection = 'flat';
  let stereo = 'mono';
  if (/(^|[^a-z0-9])360(?![0-9p])|equirect/.test(n)) projection = '360';
  if (/(^|[^a-z0-9])(vr)?180(?![0-9p])/.test(n)) projection = '180';
  if (/(^|[^a-z0-9])(sbs|hsbs|fsbs|lr|3dh)([^a-z0-9]|$)/.test(n)) stereo = 'sbs';
  if (/(^|[^a-z0-9])(tb|ou|htab|3dv)([^a-z0-9]|$)/.test(n)) stereo = 'tb';
  let packing = 'auto';
  // "hou" and "fou" are also plain words (Hou Yi, Pierrot le Fou): as over-under
  // labels they count only with a separator (H-OU) or in a name that says 3D.
  const says3d = /(^|[^a-z0-9])3d([^a-z0-9]|$)/.test(n);
  const explicit =
    n.match(/(?:^|[^a-z0-9])(half|full|h|f)[ ._-]?(sbs|tb|tab)(?=$|[^a-z0-9])/) ||
    n.match(/(?:^|[^a-z0-9])(half|full)[ ._-]?(ou)(?=$|[^a-z0-9])/) ||
    n.match(/(?:^|[^a-z0-9])(h|f)[._-](ou)(?=$|[^a-z0-9])/) ||
    (says3d && n.match(/(?:^|[^a-z0-9])(h|f)(ou)(?=$|[^a-z0-9])/));
  if (explicit) {
    stereo = explicit[2] === 'sbs' ? 'sbs' : 'tb';
    packing = explicit[1].startsWith('h') ? 'half' : 'full';
  }
  return { projection, stereo, packing };
}

const PROJECTION_NAMES = { flat: 'экран', 180: '180°', 360: '360°' };
const STEREO_NAMES = { mono: '', sbs: '3D SBS', tb: '3D TB' };

export function formatLabel(item) {
  return [PROJECTION_NAMES[item.projection ?? 'flat'], STEREO_NAMES[item.stereo ?? 'mono']].filter(Boolean).join(' · ');
}

export function titleFromUrl(url) {
  try {
    const u = new URL(url);
    const last = decodeURIComponent(u.pathname.split('/').filter(Boolean).pop() || '');
    return last || u.hostname;
  } catch {
    return url;
  }
}

/**
 * Paged list of rows. `state.page` is kept between redraws; set `state.reveal`
 * to an index to jump to the page that contains it.
 * opts: active (index), onPick(index), empty (text when there are no items)
 */
export function listView(p, id, r, items, state, { active = -1, onPick, empty = '' } = {}) {
  const rowH = 70;
  const gap = 8;
  if (!items.length) {
    p.box(r.x, r.y, r.w, r.h, { fill: 'rgba(255,255,255,0.03)', stroke: T.line });
    p.paragraph(empty, r.x + 32, r.y + 24, r.w - 64, { size: 28 });
    return;
  }
  const per = Math.max(1, Math.floor((r.h + gap) / (rowH + gap)));
  const pages = Math.ceil(items.length / per);
  if (state.reveal != null) {
    state.page = Math.floor(state.reveal / per);
    state.reveal = null;
  }
  state.page = Math.min(Math.max(state.page || 0, 0), pages - 1);
  const rowW = pages > 1 ? r.w - 96 : r.w;
  const from = state.page * per;
  items.slice(from, from + per).forEach((item, k) => {
    const i = from + k;
    p.button(`${id}:${i}`, r.x, r.y + k * (rowH + gap), rowW, rowH, {
      label: item.title,
      sub: item.sub,
      icon: item.icon,
      align: 'left',
      size: 28,
      iconSize: 34,
      on: i === active,
      onClick: () => onPick?.(i),
    });
  });
  if (pages > 1) {
    const bx = r.x + r.w - 84;
    const bh = per * (rowH + gap) - gap;
    const half = (bh - 60) / 2;
    p.button(`${id}:up`, bx, r.y, 84, half, {
      icon: 'up',
      disabled: state.page === 0,
      onClick: () => {
        state.page--;
        p.invalidate();
      },
    });
    p.text(`${state.page + 1}/${pages}`, bx + 42, r.y + bh / 2, { size: 24, color: T.muted, align: 'center' });
    p.button(`${id}:down`, bx, r.y + bh - half, 84, half, {
      icon: 'down',
      disabled: state.page >= pages - 1,
      onClick: () => {
        state.page++;
        p.invalidate();
      },
    });
  }
}
