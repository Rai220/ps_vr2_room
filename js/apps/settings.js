// Room settings: screen size and position, surroundings.
import { T } from '../ui.js';
import { ENVIRONMENTS } from '../env.js';

export const LIMITS = {
  width: [1.5, 9],
  distance: [1.5, 8],
};

const toUnit = (v, [a, b]) => (v - a) / (b - a);
const fromUnit = (t, [a, b]) => a + t * (b - a);

export class SettingsApp {
  id = 'settings';
  title = 'Комната';
  icon = 'sliders';
  media = false;

  constructor(room) {
    this.room = room;
  }

  activate() {}
  deactivate() {}

  build(p, r) {
    const room = this.room;
    const s = room.settings;
    const labelW = 250;
    const valueW = 130;
    const sx = r.x + labelW;
    const sw = r.w - labelW - valueW - 20;
    let y = r.y;

    const row = (id, label, unit, value, text, onChange) => {
      p.text(label, r.x + 4, y + 35, { size: 30 });
      p.slider(id, sx, y, sw, 70, unit, (t) => {
        onChange(t);
        room.applyLayout();
        room.saveSettings();
      });
      p.text(text, r.x + r.w - 4, y + 35, { size: 30, color: T.muted, align: 'right' });
      y += 78;
    };

    row('s:w', 'Размер экрана', toUnit(s.width, LIMITS.width), s.width, `${s.width.toFixed(1)} м`, (t) => {
      s.width = fromUnit(t, LIMITS.width);
    });
    row('s:d', 'Расстояние', toUnit(s.distance, LIMITS.distance), s.distance, `${s.distance.toFixed(1)} м`, (t) => {
      s.distance = fromUnit(t, LIMITS.distance);
    });
    row('s:c', 'Изгиб', s.curve, s.curve, s.curve < 0.03 ? 'плоский' : `${Math.round(s.curve * 100)}%`, (t) => {
      s.curve = t;
    });

    y += 6;
    p.text('Окружение', r.x + 4, y + 36, { size: 30 });
    p.segmented('s:env', sx, y, r.x + r.w - sx, 72, ENVIRONMENTS, s.env, (v) => {
      s.env = v;
      room.env.set(v);
      room.applyLayout();
      room.saveSettings();
      p.invalidate();
    });
    y += 92;

    const inRoom = s.env === 'room';
    p.button('s:center', r.x, y, 330, 76, { label: inRoom ? 'На диван' : 'По центру', icon: 'target', onClick: () => room.recenter() });
    p.button('s:glow', r.x + 346, y, 250, 76, {
      label: 'Подсветка',
      on: s.glow,
      size: 28,
      onClick: () => {
        s.glow = !s.glow;
        room.applyLayout();
        room.saveSettings();
        p.invalidate();
      },
    });
    p.button('s:props', r.x + 612, y, 400, 76, { label: 'Вернуть предметы', disabled: !inRoom, size: 28, onClick: () => room.resetProps() });
    if (room.presenting) {
      p.button('s:exit', r.x + r.w - 300, y, 300, 76, { label: 'Выйти из VR', icon: 'exit', onClick: () => room.exitVR() });
    }
    y += 96;

    p.box(r.x, y, r.w, r.y + r.h - y, { fill: 'rgba(255,255,255,0.03)', stroke: T.line });
    p.text('Управление', r.x + 28, y + 40, { size: 26, color: T.accent, weight: 600 });
    p.paragraph(
      'Курок — нажать кнопку  ·  Grip — взять предмет, пульт или экран; отпустить — бросить\n' +
        'Левый стик — ходить  ·  правый: влево / вправо — поворот, вверх / вниз — громкость\n' +
        'Нижняя кнопка — пауза  ·  верхняя — убрать пульт или позвать его к себе',
      r.x + 28,
      y + 66,
      r.w - 56,
      { size: 26, lineH: 1.55 },
    );
  }
}
