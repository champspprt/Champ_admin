// Half-widths of the visible 48px four-point overlay at successive distances
// from its centre. Fractional coverage feathers only boundary pixels.
const widths = [24, 22.5, 19.2, 16.5, 15.2, 13.5, 11.9, 10.9, 9.5]
const mask = new Float32Array(52 * 52)
for (let y = 0; y < 52; y++) {
  for (let x = 0; x < 52; x++) {
    const dx = Math.floor(Math.abs(x - 25.5))
    const dy = Math.floor(Math.abs(y - 25.5))
    const width = widths[Math.min(dx, dy)] ?? 0
    mask[y * 52 + x] = Math.min(1, Math.max(0, width - Math.max(dx, dy)))
  }
}

// Match the observed catalog PNG layout only. No search across the garment.
export function restoreSparkle(data: Buffer, width: number, height: number, channels: number) {
  if (width < 512 || height < 512 || (channels !== 3 && channels !== 4) ||
      data.length !== width * height * channels) return false
  const start = ((height - 146) * width + width - 146) * channels
  // Fit a white overlay independently in each quadrant. Reject weak contrast,
  // inconsistent opacity, transparent pixels and unrelated bright objects.
  let total = 0
  for (let q = 0; q < 4; q++) {
    let sum = 0, squares = 0, weight = 0, weight2 = 0, weighted = 0
    const top = (q >> 1) * 26
    const left = (q & 1) * 26
    for (let y = top; y < top + 26; y++) {
      for (let x = left; x < left + 26; x++) {
        const i = start + (y * width + x) * channels
        if (channels === 4 && data[i + 3] !== 255) return false
        const value = (data[i] + data[i + 1] + data[i + 2]) / 3
        const w = mask[y * 52 + x]
        sum += value
        squares += value * value
        weight += w
        weight2 += w * w
        weighted += w * value
      }
    }
    const count = 26 * 26
    const variance = weight2 - weight * weight / count
    const cov = weighted - sum * weight / count
    const gain = cov / variance
    const background = (sum - gain * weight) / count
    const opacity = gain / (255 - background)
    if (gain < 18 || opacity < 0.27 || opacity > 0.44 ||
        cov < 0.72 * Math.sqrt(variance * (squares - sum * sum / count))) return false
    total += opacity
  }
  // Blend the fitted opacity with the observed 35% prior to reduce edge noise.
  const alpha = 0.35 * 0.75 + (total / 4) * 0.25
  for (let y = 0; y < 52; y++) {
    for (let x = 0; x < 52; x++) {
      const a = alpha * mask[y * 52 + x]
      if (!a) continue
      const offset = start + (y * width + x) * channels
      for (let c = offset; c < offset + 3; c++)
        data[c] = Math.max(0, Math.round((data[c] - 255 * a) / (1 - a)))
    }
  }
  return true
}
