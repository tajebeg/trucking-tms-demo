// Small dependency-free SVG charts with hover tooltips. Colors come from CSS variables
// (--chart-1 … --chart-5) so they follow light and dark mode.
import { esc, fmt } from './ui.js';

const PAD = { t: 14, r: 12, b: 28, l: 52 };
function niceMax(v) { if (v <= 0) return 1; const p = 10 ** Math.floor(Math.log10(v)); const n = v / p; return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * p; }
function frame(el, height) {
  const w = Math.max(280, el.clientWidth || 600);
  el.classList.add('chart');
  el.style.height = `${height}px`;
  return { w, h: height };
}
function tooltip(el) {
  let tip = el.querySelector('.chart-tip');
  if (!tip) { tip = document.createElement('div'); tip.className = 'chart-tip'; el.appendChild(tip); }
  return {
    show(x, y, htmlText) { tip.innerHTML = htmlText; tip.style.opacity = '1'; const tw = tip.offsetWidth; tip.style.left = `${Math.min(Math.max(4, x - tw / 2), el.clientWidth - tw - 4)}px`; tip.style.top = `${Math.max(0, y - tip.offsetHeight - 10)}px`; },
    hide() { tip.style.opacity = '0'; },
  };
}
function legend(series) {
  return `<div class="chart-legend">${series.map((s, i) => `<span><i style="background:var(--chart-${(s.color ?? i) + 1})"></i>${esc(s.name)}</span>`).join('')}</div>`;
}

/** bars(el, { labels, series: [{ name, values, color }], height, format, stacked }) */
export function bars(el, { labels, series, height = 240, format = fmt.moneyShort, stacked = false, tipFormat = fmt.money }) {
  const { w, h } = frame(el, height);
  const iw = w - PAD.l - PAD.r; const ih = h - PAD.t - PAD.b;
  const totals = labels.map((_, i) => (stacked ? series.reduce((s, x) => s + x.values[i], 0) : Math.max(...series.map((x) => x.values[i]))));
  const max = niceMax(Math.max(...totals, 0));
  const band = iw / labels.length; const gap = Math.min(18, band * 0.28);
  const bw = stacked ? band - gap : (band - gap) / series.length;
  let svg = `<svg viewBox="0 0 ${w} ${h}" width="100%" height="${h}" role="img" aria-label="${esc(series.map((s) => s.name).join(', '))} chart">`;
  for (let g = 0; g <= 4; g++) {
    const y = PAD.t + ih - (ih * g) / 4;
    svg += `<line class="grid" x1="${PAD.l}" x2="${w - PAD.r}" y1="${y}" y2="${y}"/><text class="axis" x="${PAD.l - 8}" y="${y + 4}" text-anchor="end">${esc(format((max * g) / 4))}</text>`;
  }
  const every = Math.ceil(labels.length / Math.floor(iw / 46));
  labels.forEach((lab, i) => {
    const x0 = PAD.l + i * band + gap / 2;
    let acc = 0;
    series.forEach((s, k) => {
      const v = s.values[i]; const bh = (v / max) * ih;
      const x = stacked ? x0 : x0 + k * bw; const y = PAD.t + ih - bh - (stacked ? (acc / max) * ih : 0);
      svg += `<rect class="bar" x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${Math.max(1, bw - (stacked ? 0 : 2)).toFixed(1)}" height="${Math.max(0, bh).toFixed(1)}" rx="3" fill="var(--chart-${(s.color ?? k) + 1})" data-i="${i}"/>`;
      acc += v;
    });
    if (i % every === 0) svg += `<text class="axis" x="${(x0 + (band - gap) / 2).toFixed(1)}" y="${h - 8}" text-anchor="middle">${esc(lab)}</text>`;
    svg += `<rect class="hit" x="${PAD.l + i * band}" y="${PAD.t}" width="${band}" height="${ih}" data-i="${i}" fill="transparent"/>`;
  });
  svg += '</svg>';
  el.innerHTML = svg + (series.length > 1 ? legend(series) : '');
  const tip = tooltip(el);
  el.querySelectorAll('.hit').forEach((r) => {
    const i = Number(r.dataset.i);
    const show = () => { el.querySelectorAll('.bar').forEach((b) => b.classList.toggle('dim', Number(b.dataset.i) !== i)); const rect = r.getBoundingClientRect(); const box = el.getBoundingClientRect(); tip.show(rect.left - box.left + rect.width / 2, rect.top - box.top + 20, `<strong>${esc(labels[i])}</strong>${series.map((s, k) => `<div><i style="background:var(--chart-${(s.color ?? k) + 1})"></i>${esc(s.name)}: <b>${esc(tipFormat(s.values[i]))}</b></div>`).join('')}`); };
    r.addEventListener('mouseenter', show); r.addEventListener('click', show);
  });
  el.querySelector('svg').addEventListener('mouseleave', () => { tip.hide(); el.querySelectorAll('.bar').forEach((b) => b.classList.remove('dim')); });
}

/** line(el, { labels, series: [{ name, values, color, area }], height, format }) */
export function line(el, { labels, series, height = 240, format = fmt.moneyShort, tipFormat = fmt.money }) {
  const { w, h } = frame(el, height);
  const iw = w - PAD.l - PAD.r; const ih = h - PAD.t - PAD.b;
  const all = series.flatMap((s) => s.values);
  const max = niceMax(Math.max(...all, 0)); const min = Math.min(0, ...all);
  const X = (i) => PAD.l + (labels.length === 1 ? iw / 2 : (i * iw) / (labels.length - 1));
  const Y = (v) => PAD.t + ih - ((v - min) / (max - min)) * ih;
  let svg = `<svg viewBox="0 0 ${w} ${h}" width="100%" height="${h}" role="img" aria-label="${esc(series.map((s) => s.name).join(', '))} trend">`;
  for (let g = 0; g <= 4; g++) { const v = min + ((max - min) * g) / 4; svg += `<line class="grid" x1="${PAD.l}" x2="${w - PAD.r}" y1="${Y(v)}" y2="${Y(v)}"/><text class="axis" x="${PAD.l - 8}" y="${Y(v) + 4}" text-anchor="end">${esc(format(v))}</text>`; }
  const every = Math.ceil(labels.length / Math.floor(iw / 52));
  labels.forEach((lab, i) => { if (i % every === 0) svg += `<text class="axis" x="${X(i)}" y="${h - 8}" text-anchor="middle">${esc(lab)}</text>`; });
  series.forEach((s, k) => {
    const c = `var(--chart-${(s.color ?? k) + 1})`;
    const pts = s.values.map((v, i) => `${X(i).toFixed(1)},${Y(v).toFixed(1)}`);
    if (s.area) svg += `<path d="M${X(0)},${Y(min)} L${pts.join(' L')} L${X(s.values.length - 1)},${Y(min)} Z" fill="${c}" opacity=".12"/>`;
    svg += `<polyline points="${pts.join(' ')}" fill="none" stroke="${c}" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round" ${s.dashed ? 'stroke-dasharray="5 4"' : ''}/>`;
  });
  svg += `<line class="cursor" x1="0" x2="0" y1="${PAD.t}" y2="${PAD.t + ih}" opacity="0"/>`;
  series.forEach((s, k) => { svg += `<circle class="pt" data-k="${k}" r="4" cx="-10" cy="-10" fill="var(--surface)" stroke="var(--chart-${(s.color ?? k) + 1})" stroke-width="2"/>`; });
  svg += `<rect class="hitarea" x="${PAD.l}" y="${PAD.t}" width="${iw}" height="${ih}" fill="transparent"/></svg>`;
  el.innerHTML = svg + (series.length > 1 ? legend(series) : '');
  const tip = tooltip(el); const svgEl = el.querySelector('svg'); const cursor = el.querySelector('.cursor');
  const move = (clientX) => {
    const box = svgEl.getBoundingClientRect(); const scale = w / box.width;
    const x = (clientX - box.left) * scale;
    const i = Math.max(0, Math.min(labels.length - 1, Math.round(((x - PAD.l) / iw) * (labels.length - 1))));
    cursor.setAttribute('x1', X(i)); cursor.setAttribute('x2', X(i)); cursor.setAttribute('opacity', '1');
    el.querySelectorAll('.pt').forEach((p) => { const s = series[p.dataset.k]; p.setAttribute('cx', X(i)); p.setAttribute('cy', Y(s.values[i])); });
    tip.show(X(i) / scale, Y(Math.max(...series.map((s) => s.values[i]))) / scale, `<strong>${esc(labels[i])}</strong>${series.map((s, k) => `<div><i style="background:var(--chart-${(s.color ?? k) + 1})"></i>${esc(s.name)}: <b>${esc(tipFormat(s.values[i]))}</b></div>`).join('')}`);
  };
  const hit = el.querySelector('.hitarea');
  hit.addEventListener('mousemove', (e) => move(e.clientX));
  hit.addEventListener('touchstart', (e) => move(e.touches[0].clientX), { passive: true });
  hit.addEventListener('mouseleave', () => { tip.hide(); cursor.setAttribute('opacity', '0'); el.querySelectorAll('.pt').forEach((p) => p.setAttribute('cx', -10)); });
}

/** donut(el, { items: [{ label, value, color }], height, center, format }) */
export function donut(el, { items, height = 200, center = '', centerSub = '', format = fmt.money }) {
  const total = items.reduce((s, x) => s + x.value, 0) || 1;
  const size = height; const r = size / 2 - 10; const cx = size / 2; const cy = size / 2; const sw = 22;
  let a0 = -Math.PI / 2;
  let arcs = '';
  items.forEach((it, i) => {
    const frac = it.value / total; if (frac <= 0) return;
    const a1 = a0 + frac * Math.PI * 2 - (frac < 1 ? 0.012 : 0);
    const large = a1 - a0 > Math.PI ? 1 : 0;
    const p = (a) => `${(cx + r * Math.cos(a)).toFixed(2)},${(cy + r * Math.sin(a)).toFixed(2)}`;
    arcs += frac >= 0.999 ? `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="var(--chart-${(it.color ?? i) + 1})" stroke-width="${sw}" data-i="${i}" class="arc"/>`
      : `<path d="M${p(a0)} A${r},${r} 0 ${large} 1 ${p(a1)}" fill="none" stroke="var(--chart-${(it.color ?? i) + 1})" stroke-width="${sw}" data-i="${i}" class="arc"/>`;
    a0 += frac * Math.PI * 2;
  });
  el.classList.add('chart', 'donut-wrap');
  el.innerHTML = `<div class="donut" style="width:${size}px;height:${size}px"><svg viewBox="0 0 ${size} ${size}" width="${size}" height="${size}" role="img" aria-label="Breakdown">${arcs}</svg><div class="donut-center"><strong>${esc(center)}</strong><span>${esc(centerSub)}</span></div></div>
    <ul class="donut-legend">${items.map((it, i) => `<li data-i="${i}"><i style="background:var(--chart-${(it.color ?? i) + 1})"></i><span>${esc(it.label)}</span><b>${esc(format(it.value))}</b><em>${((it.value / total) * 100).toFixed(0)}%</em></li>`).join('')}</ul>`;
  const hl = (i) => { el.querySelectorAll('.arc').forEach((a) => a.classList.toggle('dim', i != null && Number(a.dataset.i) !== i)); el.querySelectorAll('.donut-legend li').forEach((l) => l.classList.toggle('dim', i != null && Number(l.dataset.i) !== i)); };
  el.querySelectorAll('.arc, .donut-legend li').forEach((n) => { n.addEventListener('mouseenter', () => hl(Number(n.dataset.i))); n.addEventListener('mouseleave', () => hl(null)); });
}

/** Tiny inline trend line for KPI cards; returns SVG markup. */
export function sparkline(values, color = 1, w = 96, h = 28) {
  if (!values.length) return '';
  const max = Math.max(...values, 1); const min = Math.min(...values, 0);
  const pts = values.map((v, i) => `${((i * w) / Math.max(1, values.length - 1)).toFixed(1)},${(h - 2 - ((v - min) / (max - min || 1)) * (h - 4)).toFixed(1)}`).join(' ');
  return `<svg class="spark" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" aria-hidden="true"><polyline points="${pts}" fill="none" stroke="var(--chart-${color})" stroke-width="1.8" stroke-linejoin="round"/></svg>`;
}
