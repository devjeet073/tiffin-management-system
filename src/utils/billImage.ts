import { getT, mealLabel, unitLabel } from '../i18n/translations';
import type { Receipt } from '../repositories/billReceipt';
import type { LanguageCode } from '../types/domain';
import { formatCurrency, formatDisplayDate } from './dateUtils';

const WIDTH = 540;
/** Sharp on a phone, and still small to send */
const SCALE = 2;
const FONT = '"Noto Sans Gujarati Variable", "Noto Sans Gujarati", system-ui, sans-serif';
const LEFT = 56;
const RIGHT = WIDTH - 56;

const INK = '#3a2116';
const SOFT = '#755b4c';
const TERRACOTTA = '#a8431f';
const TURMERIC = '#fdebcb';
const LINE = '#e3cbab';
const LEAF = '#2f6b3a';

const ICONS = { breakfast: '☕', lunch: '🍛', dinner: '🍲' };

export interface BillImageInput {
  receipt: Receipt;
  customer: string;
  businessName: string;
  upiId: string;
  lang: LanguageCode;
}

/** Draws the bill as a picture to send. Everything happens on this phone. */
export async function drawBill(input: BillImageInput): Promise<Blob> {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('This browser cannot draw pictures.');
  // A canvas does not wait for fonts by itself
  const letters = `બિલ₹ ${input.customer} ${input.businessName}`;
  await Promise.all([400, 600, 700].map((w) => document.fonts.load(`${w} 20px ${FONT}`, letters)));

  // Drawn once to learn the height, then again at that size
  canvas.width = WIDTH * SCALE;
  const height = paint(ctx, input, 0);
  canvas.height = height * SCALE;
  ctx.scale(SCALE, SCALE);
  paint(ctx, input, height);
  // JPEG like a camera photo, which every app that takes pictures accepts
  return new Promise((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('No picture'))), 'image/jpeg', 0.92)
  );
}

function paint(ctx: CanvasRenderingContext2D, input: BillImageInput, height: number): number {
  const { receipt: r, lang } = input;
  const t = getT(lang).simple;
  const en = getT('en').simple;
  type Key = keyof typeof t;
  const both = (key: Key) => (lang === 'gu' ? `${t[key]} · ${en[key]}` : t[key]);

  const text = (
    value: string,
    x: number,
    y: number,
    style: { size: number; weight?: number; color?: string; right?: boolean; max?: number }
  ) => {
    const { size, weight = 400, color = INK, right = false, max = RIGHT - LEFT } = style;
    ctx.textAlign = right ? 'right' : 'left';
    ctx.fillStyle = color;
    let shown = value;
    let fit = size;
    const setFont = () => (ctx.font = `${weight} ${fit}px ${FONT}`);
    setFont();
    while (ctx.measureText(shown).width > max && fit > size * 0.7) {
      fit -= 1;
      setFont();
    }
    while (ctx.measureText(shown).width > max && shown.length > 2) shown = `${shown.slice(0, -2)}…`;
    ctx.fillText(shown, x, y);
  };
  const box = (
    x: number, y: number, w: number, h: number, radius: number,
    look: { fill?: string; stroke?: string; dashed?: boolean }
  ) => {
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, radius);
    if (look.fill) {
      ctx.fillStyle = look.fill;
      ctx.fill();
    }
    if (look.stroke) {
      ctx.setLineDash(look.dashed ? [6, 5] : []);
      ctx.strokeStyle = look.stroke;
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.setLineDash([]);
    }
  };

  ctx.textBaseline = 'alphabetic';
  if (height > 0) {
    ctx.fillStyle = '#fff8ee';
    ctx.fillRect(0, 0, WIDTH, height);
    box(20, 20, WIDTH - 40, height - 40, 32, { fill: '#ffffff', stroke: '#f0dfc8' });
  }

  let y = 74;
  text(both('yourBill'), LEFT, y, { size: 15, weight: 600, color: SOFT, max: 230 });
  text(both('billFrom'), RIGHT, y, { size: 15, weight: 600, color: SOFT, right: true, max: 180 });
  y += 32;
  text(`#${r.billNumber}`, LEFT, y, { size: 26, weight: 700, max: 240 });
  text(input.businessName, RIGHT, y, {
    size: 19, weight: 600, color: TERRACOTTA, right: true, max: 180,
  });
  y += 38;
  text(input.customer, LEFT, y, { size: 21, weight: 700 });
  y += 22;

  for (const line of r.lines) {
    box(LEFT, y, 60, 60, 16, { fill: TURMERIC });
    ctx.font = `30px ${FONT}`;
    ctx.fillStyle = INK;
    ctx.textAlign = 'center';
    ctx.fillText(line.mealType ? ICONS[line.mealType] : '🧾', LEFT + 30, y + 41);
    const count = [
      line.mealType && lang === 'gu' && mealLabel(line.mealType, 'en'),
      `${line.quantity}${line.unit ? ` ${unitLabel(line.unit, lang)}` : ''}${
        line.price === undefined ? '' : ` × ${formatCurrency(line.price)}`
      }`,
    ];
    text(line.mealType ? mealLabel(line.mealType, lang) : (line.description ?? ''), LEFT + 76, y + 26, {
      size: 19, weight: 600, max: 240,
    });
    text(count.filter(Boolean).join(' · '), LEFT + 76, y + 50, { size: 16, color: SOFT, max: 240 });
    text(formatCurrency(line.amount), RIGHT, y + 37, { size: 20, weight: 700, right: true, max: 105 });
    y += 76;
  }

  y += 4;
  const isPaid = r.left === 0;
  box(LEFT, y, RIGHT - LEFT, 56, 16, { stroke: LINE, dashed: true });
  text(
    `${formatDisplayDate(r.periodStart, lang)} – ${formatDisplayDate(r.periodEnd, lang)}`,
    LEFT + 18, y + 35, { size: 17, weight: 600, max: 265 }
  );
  text(isPaid ? t.paidUp : t.leftToPay, RIGHT - 18, y + 35, {
    size: 17, weight: 700, color: isPaid ? LEAF : TERRACOTTA, right: true, max: 115,
  });
  y += 56;

  if (!isPaid) {
    y += 36;
    text(both('payWith'), LEFT, y, { size: 17, weight: 700 });
    y += 16;
    const ways = [
      ...(input.upiId ? [{ icon: '📱', name: t.upi, detail: input.upiId }] : []),
      { icon: '💵', name: t.cash, detail: '' },
    ];
    const gap = 14;
    const width = (RIGHT - LEFT - gap * (ways.length - 1)) / ways.length;
    ways.forEach((way, i) => {
      const x = LEFT + i * (width + gap);
      box(x, y, width, 86, 16, i === 0 ? { fill: '#fdf1e7', stroke: TERRACOTTA } : { stroke: LINE });
      ctx.font = `24px ${FONT}`;
      ctx.fillStyle = INK;
      ctx.textAlign = 'left';
      ctx.fillText(way.icon, x + 16, y + 38);
      text(way.name, x + 54, y + 36, { size: 17, weight: 600, max: width - 70 });
      text(way.detail, x + 16, y + 68, { size: 16, weight: 600, color: TERRACOTTA, max: width - 32 });
    });
    y += 86;
  }

  y += 38;
  const row = (label: string, amount: number, color = INK) => {
    text(label, LEFT, y, { size: 17, color: SOFT, max: 290 });
    const shown = `${amount < 0 ? '−' : ''}${formatCurrency(Math.abs(amount))}`;
    text(shown, RIGHT, y, { size: 18, weight: 700, color, right: true, max: 125 });
    y += 33;
  };
  const signed = (label: string, amount: number) => {
    if (amount !== 0) row(label, amount, amount < 0 ? LEAF : INK);
  };
  row(both('mealsWord'), r.charges);
  signed(both(r.previous < 0 ? 'inAdvance' : 'oldBalance'), r.previous);
  signed(both('discountOrExtra'), r.discountOrExtra);
  y += 6;
  text(both('total'), LEFT, y, { size: 22, weight: 700, max: 260 });
  text(formatCurrency(r.total), RIGHT, y, { size: 29, weight: 700, right: true, max: 155 });
  y += 38;
  signed(both('paid'), -r.paid);
  signed(both('masiTookOff'), -r.takenOff);
  if (r.left > 0 && r.left !== r.total) row(both('leftToPay'), r.left, TERRACOTTA);
  if (r.stillInAdvance > 0) row(both('stillInAdvanceShort'), r.stillInAdvance, LEAF);
  y += 4;
  text(both('thanks'), LEFT, y, { size: 16, weight: 600, color: TERRACOTTA });
  return y + 52;
}
