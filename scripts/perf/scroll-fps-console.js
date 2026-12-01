// Đo độ mượt khi cuộn (FPS, p95 thời gian khung, khung rớt, long animation frame).
// Cách dùng: mở trang cần đo (vd. /spending/analytics/overview), mở Console (Cmd+Option+J),
// dán toàn bộ file này vào và Enter. Script tự cuộn 2 lượt (bật / tắt kính mờ ở .tb-right),
// mỗi lượt ~4 giây, rồi in bảng so sánh. Dùng cho việc đo cuộn ở đợt 15h (trackScrollActivity).

(async () => {
  const loaf = [];
  let po;
  try {
    po = new PerformanceObserver((l) => l.getEntries().forEach((e) => loaf.push({
      ms: Math.round(e.duration),
      script: (e.scripts || []).map((s) => `${s.sourceFunctionName || s.invoker}@${(s.sourceURL || '').split('/').pop()}:${Math.round(s.duration)}ms`).join(' | ') || '(không phải JS — vẽ/tính style)',
    })));
    po.observe({ type: 'long-animation-frame' });
  } catch { /* trình duyệt cũ */ }

  const run = async (label) => {
    scrollTo(0, 0);
    await new Promise((r) => setTimeout(r, 400));
    const max = document.documentElement.scrollHeight - innerHeight;
    const gaps = [];
    let last = performance.now();
    let y = 0;
    let dir = 1;
    const end = last + 4000;
    await new Promise((res) => {
      const f = (t) => {
        gaps.push(t - last);
        last = t;
        y += dir * 18;
        if (y > max || y < 0) dir *= -1;
        scrollTo(0, y);
        t < end ? requestAnimationFrame(f) : res();
      };
      requestAnimationFrame(f);
    });
    gaps.shift();
    gaps.sort((a, b) => a - b);
    const med = gaps[gaps.length >> 1];
    return {
      lượt: label,
      fps: Math.round(1000 / (gaps.reduce((a, b) => a + b, 0) / gaps.length)),
      'tần số màn (Hz)': Math.round(1000 / med),
      'p95 (ms)': gaps[Math.floor(gaps.length * 0.95)].toFixed(1),
      'max (ms)': gaps[gaps.length - 1].toFixed(1),
      'frame rớt': gaps.filter((g) => g > med * 1.5).length,
    };
  };

  const pill = document.querySelector('.tb-right');
  const a = await run('Có kính mờ');
  const loafA = loaf.length;
  if (pill) pill.style.backdropFilter = pill.style.webkitBackdropFilter = 'none';
  const b = await run('Tắt kính mờ');
  if (pill) pill.style.backdropFilter = pill.style.webkitBackdropFilter = '';
  po?.disconnect();
  scrollTo(0, 0);

  console.table([a, b]);
  console.log('Môi trường:', JSON.stringify({
    viewport: `${innerWidth}x${innerHeight}`,
    dpr: devicePixelRatio,
    cao_trang: document.documentElement.scrollHeight,
    so_node: document.querySelectorAll('*').length,
    canvas: document.querySelectorAll('canvas').length,
    frame_dai_luot1: loafA,
    frame_dai_luot2: loaf.length - loafA,
  }));
  if (loaf.length) console.table(loaf.sort((x, y) => y.ms - x.ms).slice(0, 10));
})();
