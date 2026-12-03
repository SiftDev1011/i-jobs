'use client';

import { useEffect, useRef } from 'react';
import {
  BarController, BarElement, CategoryScale, Chart, type ChartConfiguration, Filler, LinearScale, LineController, LineElement,
  type Plugin, PointElement, Tooltip,
} from 'chart.js';
import m from '../../master.module.css';
import { fmt, type Format, longDate, SERIES, type Series, shortDate } from './fmt';

const INK = '#16161D';
const INK_2 = '#45444F';
const MUTE = '#6E6D78';
const GRID = '#E9E9F1';
const AXIS = '#C9C8D6';
const SURFACE = '#FFFFFF';
const FONT = '"Inter Variable", Inter, system-ui, sans-serif';

Chart.register(LineController, LineElement, PointElement, BarController, BarElement, CategoryScale, LinearScale, Tooltip, Filler);

/** Names the lines at their right end, so identity never rests on colour alone. */
const endLabels: Plugin<'line'> = {
  id: 'endLabels',
  afterDatasetsDraw(chart) {
    if (chart.data.datasets.length < 2) return;
    const { ctx } = chart;
    ctx.save();
    ctx.font = `500 12px ${FONT}`;
    ctx.fillStyle = INK_2;
    ctx.textBaseline = 'middle';
    const placed: number[] = [];
    chart.data.datasets.forEach((ds, i) => {
      const meta = chart.getDatasetMeta(i);
      const last = meta.data[meta.data.length - 1];
      if (!last || meta.hidden) return;
      let y = last.y;
      for (const p of placed) if (Math.abs(p - y) < 14) y = p + (y >= p ? 14 : -14);
      placed.push(y);
      ctx.fillText(String(ds.label ?? ''), last.x + 8, y);
    });
    ctx.restore();
  },
};

function base(format: Format, unit: 'day' | 'week', labels: string[], stacked = false): ChartConfiguration['options'] {
  return {
    responsive: true,
    maintainAspectRatio: false,
    animation: { duration: 450 },
    interaction: { mode: 'index', intersect: false },
    layout: { padding: { top: 6 } },
    plugins: {
      legend: { display: false },
      tooltip: {
        backgroundColor: INK,
        titleColor: '#fff',
        bodyColor: '#E4E4EC',
        titleFont: { family: FONT, size: 12.5, weight: 600 },
        bodyFont: { family: FONT, size: 12.5 },
        padding: 10,
        cornerRadius: 8,
        boxPadding: 4,
        usePointStyle: true,
        callbacks: {
          title: (items) => longDate(labels[items[0].dataIndex], unit),
          label: (item) => ` ${item.dataset.label}: ${fmt(Number(item.raw), format)}`,
          ...(stacked ? { footer: (items) => `Total: ${fmt(items.reduce((s, i) => s + Number(i.raw), 0), format)}` } : {}),
        },
        footerFont: { family: FONT, size: 12.5, weight: 600 },
      },
    },
    scales: {
      x: {
        stacked,
        grid: { display: false },
        border: { color: AXIS },
        ticks: { color: MUTE, font: { family: FONT, size: 11.5 }, maxRotation: 0, autoSkip: true, autoSkipPadding: 14, callback: (_, i) => shortDate(labels[i]) },
      },
      y: {
        stacked,
        beginAtZero: true,
        grace: '8%',
        grid: { color: GRID, drawTicks: false },
        border: { display: false },
        ticks: { color: MUTE, font: { family: FONT, size: 11.5 }, padding: 8, maxTicksLimit: 5, precision: 0, callback: (v) => fmt(Number(v), format, true) },
      },
    },
  };
}

function useChart(make: () => ChartConfiguration, deps: unknown[]) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (!ref.current) return;
    const chart = new Chart(ref.current, make());
    return () => chart.destroy();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return ref;
}

/** Lines over time. One series fills softly underneath; several are named at their ends. */
export function LineChart({ labels, series, format = 'count', unit = 'day', label, height }: { labels: string[]; series: Series[]; format?: Format; unit?: 'day' | 'week'; label: string; height?: 'tall' | 'short' }) {
  const ref = useChart(() => {
    const one = series.length === 1;
    const options = base(format, unit, labels);
    if (!one) options!.layout = { padding: { top: 6, right: 96 } };
    return {
      type: 'line',
      data: {
        labels,
        datasets: series.map((s, i) => {
          const color = s.color ?? SERIES[i];
          return {
            label: s.name, data: s.data, borderColor: color, backgroundColor: one ? `${color}1A` : color, fill: one ? 'origin' : false,
            borderWidth: 2, cubicInterpolationMode: 'monotone', pointRadius: labels.length <= 14 ? 3 : 0, pointBackgroundColor: color, pointBorderColor: SURFACE, pointBorderWidth: 2,
            pointHoverRadius: 5, pointHoverBorderWidth: 2, pointHoverBorderColor: SURFACE, pointHitRadius: 12,
          };
        }),
      },
      options,
      plugins: one ? [] : [endLabels as Plugin],
    } as ChartConfiguration;
  }, [labels.join(), JSON.stringify(series), format]);
  return <div className={`${m.chartBox} ${height === 'tall' ? m.chartTall : height === 'short' ? m.chartShort : ''}`}><canvas ref={ref} role="img" aria-label={label} /></div>;
}

/** Bars over time; several series stack, with a thin gap between segments. */
export function BarChart({ labels, series, format = 'count', unit = 'day', label, height }: { labels: string[]; series: Series[]; format?: Format; unit?: 'day' | 'week'; label: string; height?: 'tall' | 'short' }) {
  const ref = useChart(() => {
    const stacked = series.length > 1;
    return {
      type: 'bar',
      data: {
        labels,
        datasets: series.map((s, i) => ({
          label: s.name, data: s.data, backgroundColor: s.color ?? SERIES[i], hoverBackgroundColor: s.color ?? SERIES[i],
          borderRadius: i === series.length - 1 ? { topLeft: 4, topRight: 4 } : 0, borderSkipped: 'start',
          borderColor: SURFACE, borderWidth: stacked && i > 0 ? { top: 0, bottom: 2, left: 0, right: 0 } : 0,
          maxBarThickness: 22, categoryPercentage: 0.78, barPercentage: 0.9,
        })),
      },
      options: base(format, unit, labels, stacked),
    } as ChartConfiguration;
  }, [labels.join(), JSON.stringify(series), format]);
  return <div className={`${m.chartBox} ${height === 'tall' ? m.chartTall : height === 'short' ? m.chartShort : ''}`}><canvas ref={ref} role="img" aria-label={label} /></div>;
}
