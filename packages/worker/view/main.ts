/**
 * The MCP App view for the `visualize` tool. The host renders it in a
 * sandboxed iframe and sends it the tool result; it draws a Chart.js chart,
 * a Leaflet map on OpenStreetMap tiles, or a table, with the rows under it.
 */

import {
  App,
  applyDocumentTheme,
  applyHostFonts,
  applyHostStyleVariables,
  type McpUiHostContext,
} from '@modelcontextprotocol/ext-apps';
import { Chart, registerables, type ChartDataset } from 'chart.js';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';

import './style.css';
import type { Visualization } from './visualization.ts';

Chart.register(...registerables);

const TABLE_ROWS = 200;

const root = document.getElementById('root')!;
const app = new App({ name: 'anchorage-housing-visualize', version: '1.0.0' });

function applyHostContext(ctx: Partial<McpUiHostContext>): void {
  if (ctx.theme) applyDocumentTheme(ctx.theme);
  if (ctx.styles?.variables) applyHostStyleVariables(ctx.styles.variables);
  if (ctx.styles?.css?.fonts) applyHostFonts(ctx.styles.css.fonts);
}

app.addEventListener('hostcontextchanged', applyHostContext);
app.addEventListener('toolresult', (result) => {
  const data = result.structuredContent as Visualization | undefined;
  if (result.isError || !data) {
    const text = result.content?.find((c) => c.type === 'text');
    showMessage(text && 'text' in text ? text.text : 'The query failed.');
    return;
  }
  render(data);
});

await app.connect();
const initial = app.getHostContext();
if (initial) applyHostContext(initial);

function showMessage(text: string): void {
  root.replaceChildren(el('p', { className: 'status' }, text));
}

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Partial<HTMLElementTagNameMap[K]> = {},
  ...children: (Node | string)[]
): HTMLElementTagNameMap[K] {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

/** DuckDB returns BIGINT and DECIMAL as strings; charts need numbers. */
function num(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function cssVar(name: string, fallback: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;
}

const PALETTE = ['#2a78d6', '#e0742c', '#2e9d6a', '#c43c8a', '#7a5bd6', '#b59a1d', '#3aa5b8', '#8a8a8a'];

function render(data: Visualization): void {
  const children: Node[] = [el('h1', {}, data.title)];
  const { chart } = data;

  if (chart.type === 'map') children.push(mapView(data));
  else if (chart.type !== 'table') children.push(chartView(data));

  const table = tableView(data);
  if (chart.type === 'table') {
    children.push(table);
  } else {
    children.push(el('details', {}, el('summary', {}, `Data (${data.rows.length} rows)`), table));
  }

  const notes = [`${data.rows.length.toLocaleString()} rows`];
  if (data.truncated) notes.push('more rows were dropped; aggregate in SQL to see everything');
  children.push(el('p', { className: 'note' }, notes.join(' · ')));
  children.push(el('details', { className: 'sql' }, el('summary', {}, 'SQL'), el('pre', {}, data.sql)));

  root.replaceChildren(...children);
  if (chart.type === 'map') drawMap(data);
}

function chartView(data: Visualization): HTMLElement {
  const { chart, rows } = data;
  const canvas = el('canvas');
  const wrapper = el('div', { className: 'chart' }, canvas);
  const x = chart.x ?? data.columns[0]?.name ?? '';
  const ys = chart.y?.length ? chart.y : data.columns.slice(1).map((c) => c.name);

  let datasets: ChartDataset<'bar' | 'line' | 'scatter', (number | null | { x: number | null; y: number | null })[]>[];
  let labels: string[] | undefined;

  if (chart.type === 'scatter') {
    const groups = groupBy(rows, chart.series);
    datasets = [...groups].flatMap(([group, groupRows], gi) =>
      ys.map((y, yi) => ({
        label: chart.series ? `${group}` : y,
        data: groupRows.map((r) => ({ x: num(r[x]), y: num(r[y]) })),
        backgroundColor: PALETTE[(gi + yi) % PALETTE.length],
      })),
    );
  } else {
    labels = [...new Set(rows.map((r) => String(r[x])))];
    const groups = groupBy(rows, chart.series);
    datasets = [...groups].flatMap(([group, groupRows], gi) =>
      ys.map((y, yi) => {
        const byX = new Map(groupRows.map((r) => [String(r[x]), num(r[y])]));
        const color = PALETTE[(gi + yi) % PALETTE.length];
        return {
          label: chart.series ? (ys.length > 1 ? `${group} ${y}` : `${group}`) : y,
          data: labels!.map((l) => byX.get(l) ?? null),
          backgroundColor: color,
          borderColor: color,
          spanGaps: true,
          pointRadius: labels!.length > 60 ? 0 : 2,
        };
      }),
    );
  }

  const text = cssVar('--color-text-secondary', '#666');
  const grid = cssVar('--color-border-secondary', 'rgba(128,128,128,0.2)');
  queueMicrotask(() => {
    new Chart(canvas, {
      type: chart.type as 'bar' | 'line' | 'scatter',
      data: { labels, datasets: datasets as ChartDataset<'bar'>[] },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: false,
        plugins: { legend: { display: datasets.length > 1, labels: { color: text } } },
        scales: {
          x: { title: { display: true, text: x, color: text }, ticks: { color: text }, grid: { color: grid } },
          y: {
            title: { display: ys.length === 1, text: ys[0], color: text },
            ticks: { color: text },
            grid: { color: grid },
          },
        },
      },
    });
  });
  return wrapper;
}

function groupBy(rows: Record<string, unknown>[], column: string | undefined): Map<string, Record<string, unknown>[]> {
  const groups = new Map<string, Record<string, unknown>[]>();
  for (const row of rows) {
    const key = column ? String(row[column]) : '';
    const list = groups.get(key);
    if (list) list.push(row);
    else groups.set(key, [row]);
  }
  return groups;
}

function mapView(_data: Visualization): HTMLElement {
  return el('div', { className: 'map', id: 'map' });
}

function drawMap(data: Visualization): void {
  const { chart } = data;
  const lat = chart.lat ?? 'location_lat';
  const lng = chart.lng ?? 'location_lng';
  const map = L.map('map', { preferCanvas: true });
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
  }).addTo(map);

  const color = cssVar('--color-text-info', '#2a78d6');
  const points: L.LatLngTuple[] = [];
  for (const row of data.rows) {
    const la = num(row[lat]);
    const ln = num(row[lng]);
    if (la === null || ln === null) continue;
    points.push([la, ln]);
    const marker = L.circleMarker([la, ln], { radius: 4, color, weight: 1, fillOpacity: 0.6 }).addTo(map);
    marker.bindPopup(popup(row, chart.label));
  }
  // Anchorage when there is nothing to fit.
  if (points.length) map.fitBounds(points, { padding: [16, 16], maxZoom: 15 });
  else map.setView([61.2, -149.85], 10);
}

function popup(row: Record<string, unknown>, label: string | undefined): HTMLElement {
  if (label) return el('div', {}, String(row[label] ?? ''));
  const dl = el('dl');
  for (const [k, v] of Object.entries(row).slice(0, 8)) dl.append(el('dt', {}, k), el('dd', {}, String(v ?? '')));
  return dl;
}

function tableView(data: Visualization): HTMLElement {
  const head = el('tr', {}, ...data.columns.map((c) => el('th', {}, c.name)));
  const body = data.rows.slice(0, TABLE_ROWS).map((row) =>
    el(
      'tr',
      {},
      ...data.columns.map((c) => {
        const v = row[c.name];
        const text = v === null || v === undefined ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v);
        return el('td', { className: num(v) !== null ? 'n' : '' }, text);
      }),
    ),
  );
  const table = el('table', {}, el('thead', {}, head), el('tbody', {}, ...body));
  const wrapper = el('div', { className: 'table' }, table);
  if (data.rows.length > TABLE_ROWS) {
    wrapper.append(el('p', { className: 'note' }, `First ${TABLE_ROWS} of ${data.rows.length} rows`));
  }
  return wrapper;
}
