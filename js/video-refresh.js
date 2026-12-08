// Match the headset refresh to the film when the runtime offers a choice.
// A 23.976 fps frame lasts almost exactly five refreshes at 120 Hz.
export function matchVideoRefresh(session, video) {
  const baseRate = session.frameRate;
  const rates = Array.from(session.supportedFrameRates ?? []).sort((a, b) => a - b);
  if (!baseRate || !rates.includes(baseRate) || rates.length < 2 ||
      !session.updateTargetFrameRate || !video.requestVideoFrameCallback) return;

  const events = new AbortController();
  let frameId = 0;
  let target = baseRate;
  let requested = baseRate;
  let switching = false;

  async function setRate(rate) {
    target = rate;
    if (switching) return;
    switching = true;
    while (!events.signal.aborted && requested !== target) {
      requested = target;
      try {
        if (session.frameRate !== requested) await session.updateTargetFrameRate(requested);
      } catch {
        // Some runtimes advertise rates they cannot switch to during a session.
      }
    }
    switching = false;
  }

  function cancelMeasurement() {
    if (frameId) video.cancelVideoFrameCallback(frameId);
    frameId = 0;
  }

  function measure() {
    cancelMeasurement();
    if (video.paused || video.ended || video.seeking) return;
    let previous;
    let attempts = 0;
    const intervals = [];
    function frame(_, current) {
      frameId = 0;
      if (previous) {
        const count = current.presentedFrames - previous.presentedFrames;
        const interval = (current.mediaTime - previous.mediaTime) / count;
        if (count > 0 && count <= 4 && interval >= 1 / 240 && interval <= 1 / 10) intervals.push(interval);
      }
      previous = current;
      if (intervals.length < 24 && ++attempts < 72) {
        frameId = video.requestVideoFrameCallback(frame);
        return;
      }
      if (intervals.length < 24) return setRate(baseRate);
      // Millisecond timestamps alternate between 41 and 42 ms for a 23.976 fps film.
      // Keep both when averaging and discard only isolated timing outliers.
      intervals.sort((a, b) => a - b);
      const median = intervals[Math.floor(intervals.length / 2)];
      const consistent = intervals.filter((d) => Math.abs(d - median) <= 0.0011 + median * 0.01);
      if (consistent.length < intervals.length - 2) return setRate(baseRate);
      const mean = consistent.reduce((a, b) => a + b, 0) / consistent.length;
      const fps = video.playbackRate / mean;
      const matches = rates.filter((hz) => Math.abs(hz - Math.round(hz / fps) * fps) <= hz * 0.003);
      setRate(matches.find((hz) => hz >= baseRate) ?? matches.at(-1) ?? baseRate);
    }
    frameId = video.requestVideoFrameCallback(frame);
  }

  function reset() {
    cancelMeasurement();
    setRate(baseRate);
  }
  for (const name of ['playing', 'seeked', 'ratechange']) video.addEventListener(name, measure, { signal: events.signal });
  for (const name of ['pause', 'emptied', 'ended']) video.addEventListener(name, reset, { signal: events.signal });
  video.addEventListener('seeking', cancelMeasurement, { signal: events.signal });
  session.addEventListener('end', () => {
    events.abort();
    cancelMeasurement();
  }, { once: true });
  measure();
}
