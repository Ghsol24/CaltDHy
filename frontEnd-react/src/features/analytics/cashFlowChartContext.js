import { drawJerryOutline } from '../../components/ui/jerry/jerryArt.js';

// Chart.js can draw while a responsive canvas is detached or its scales are
// being rebuilt. Decorations must wait for a complete, measurable chart.
function drawableChart(chart) {
  const area = chart?.chartArea;
  return chart?.ctx && chart?.canvas && typeof chart.scales?.x?.getPixelForValue === 'function'
    && area && [area.left, area.right, area.top, area.bottom, area.width, area.height].every(Number.isFinite)
    && area.width > 0 && area.height > 0;
}

// Amount above each bar, on every bar or on none: a week where only some amounts fit would
// read as if the others were zero.
function drawBarLabels(chart, barLabel, colors) {
  const { ctx, scales: { x } } = chart;
  const values = chart.data.datasets[0]?.data || [];
  const bars = chart.getDatasetMeta(0)?.data || [];
  const labels = values.map((value) => (value > 0 ? barLabel(value) : ''));
  const spacing = Math.abs(x.getPixelForValue(1) - x.getPixelForValue(0));
  ctx.save();
  ctx.font = '600 12px Inter, sans-serif';
  ctx.fillStyle = colors.text;
  // A rim in the card colour keeps grid lines from striking through the amount.
  ctx.strokeStyle = colors.tooltipBg;
  ctx.lineWidth = 4;
  ctx.lineJoin = 'round';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'bottom';
  if (labels.every((label) => ctx.measureText(label).width <= spacing)) {
    labels.forEach((label, index) => {
      const bar = bars[index]?.getProps(['x', 'y']);
      if (!label || !bar) return;
      ctx.strokeText(label, bar.x, bar.y - 4);
      ctx.fillText(label, bar.x, bar.y - 4);
    });
  }
  ctx.restore();
}

// Context belongs to the rendered chart so it follows resizing and theme changes.
export function cashFlowChartContext(readContext) {
  let shownRows = null;
  return {
    id: 'cashFlowContext',
    // After a touch leaves the plot area Chart.js keeps the tooltip open but forgets the
    // pointer, so new rows (another week, month, range or series) would keep the old date
    // and amount. Close it whenever the rows on show change.
    beforeUpdate(chart) {
      const rowsKey = readContext()?.rowsKey;
      if (!rowsKey || rowsKey === shownRows) return;
      shownRows = rowsKey;
      chart.setActiveElements([]);
      chart.tooltip?.setActiveElements([], { x: 0, y: 0 });
    },
    afterUpdate(chart) {
      if (!chart?.canvas?.dataset || !chart.scales?.y) return;
      // Report the actual rendered scale for regression checks and inspection.
      chart.canvas.dataset.scaleMin = String(chart.scales.y.min);
      chart.canvas.dataset.scaleMax = String(chart.scales.y.max);
      chart.canvas.dataset.visibleLabels = JSON.stringify(chart.data.labels);
      chart.canvas.dataset.pointPositions = JSON.stringify(chart.data.datasets.flatMap((_, datasetIndex) =>
        chart.getDatasetMeta(datasetIndex).data.map((element, index) => {
          const { x, y, base } = element.getProps(['x', 'y', 'base'], true);
          return { index, datasetIndex, x, y: (y + base) / 2 };
        })));
    },
    beforeDatasetsDraw(chart) {
      const context = readContext();
      if (!context || !drawableChart(chart)) return;
      const { mode, days, today, colors, futureLabel } = context;
      if (mode !== 'daily' || !days?.length) return;
      const firstFuture = days.findIndex((day) => day.date > today);
      if (firstFuture < 0) return;
      const { ctx, chartArea: area, scales: { x } } = chart;
      const categoryWidth = days.length > 1
        ? Math.abs(x.getPixelForValue(1) - x.getPixelForValue(0)) : area.width;
      const left = Math.max(area.left, x.getPixelForValue(firstFuture) - categoryWidth / 2);
      const width = area.right - left;
      if (!Number.isFinite(left) || !Number.isFinite(width) || width <= 0) return;
      ctx.save();
      ctx.beginPath();
      ctx.rect(left, area.top, width, area.height);
      ctx.clip();
      ctx.globalAlpha = 0.7;
      ctx.fillStyle = colors.future;
      ctx.fillRect(left, area.top, width, area.height);
      ctx.globalAlpha = 1;
      ctx.fillStyle = colors.tick;
      ctx.font = '12px Inter, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      if (width > ctx.measureText(futureLabel).width + 16) {
        const labelY = area.top + area.height / 2;
        ctx.fillText(futureLabel, left + width / 2, labelY);
        // Jerry nét chìm phía trên chữ, chỉ khi chữ có chỗ và trên chữ còn đủ cao cho đầu.
        if (labelY - area.top > 52) {
          drawJerryOutline(ctx, { centerX: left + width / 2, baseY: labelY - 14, width: 38, color: colors.tick });
        }
      }
      ctx.restore();
    },
    afterDatasetsDraw(chart) {
      const context = readContext();
      if (!context || !drawableChart(chart)) return;
      const { mode, months, today, colors, ongoingLabel, barLabel } = context;
      if (mode === 'daily' && barLabel) drawBarLabels(chart, barLabel, colors);
      if (mode === 'daily' || !months?.length) return;
      const index = months.findIndex((month) => month.prefix === today.slice(0, 7));
      if (index < 0) return;
      const { ctx, chartArea: area, scales: { x } } = chart;
      const position = x.getPixelForValue(index);
      if (!Number.isFinite(position)) return;
      ctx.save();
      ctx.font = '12px Inter, sans-serif';
      ctx.fillStyle = colors.tick;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      const halfWidth = ctx.measureText(ongoingLabel).width / 2;
      const center = Math.max(area.left + halfWidth,
        Math.min(area.right - halfWidth, position));
      ctx.fillText(ongoingLabel, center, area.top - 6);
      ctx.restore();
    },
  };
}
