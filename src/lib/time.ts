/** Parse a k6 duration string such as "1m30s" or "250ms" into milliseconds. */
export function durationMs(duration: string): number {
  const re = /(\d+(?:\.\d+)?)(h|m|s|ms)/g;
  let total = 0;
  let matched = false;
  for (const m of duration.matchAll(re)) {
    matched = true;
    const value = Number(m[1]);
    switch (m[2]) {
      case "h":
        total += value * 3_600_000;
        break;
      case "m":
        total += value * 60_000;
        break;
      case "s":
        total += value * 1000;
        break;
      default:
        total += value;
    }
  }
  if (!matched) throw new Error(`Not a duration: "${duration}"`);
  return total;
}

/** Total milliseconds of a list of stages, optionally only the first `count`. */
export function stagesMs(stages: { duration: string }[], count = stages.length): number {
  return stages.slice(0, count).reduce((sum, stage) => sum + durationMs(stage.duration), 0);
}
