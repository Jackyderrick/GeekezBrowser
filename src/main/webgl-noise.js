function applyStableWebglReadPixelsNoise(pixels, width, height, noiseSeed) {
    const isByteView = pixels instanceof Uint8Array || pixels instanceof Uint8ClampedArray;
    if (!isByteView || pixels.length < 4) return pixels;

    const sampleWidth = Math.trunc(Number(width) || 0);
    const sampleHeight = Math.trunc(Number(height) || 0);
    if (sampleWidth <= 0 || sampleHeight <= 0) return pixels;

    const seedValue = Number(noiseSeed);
    if (!Number.isFinite(seedValue)) return pixels;

    const normalizedSeed = (Math.abs(Math.trunc(seedValue)) >>> 0) || 1;
    const pixelCount = Math.min(pixels.length >>> 2, sampleWidth * sampleHeight);
    if (pixelCount <= 0) return pixels;

    const sampleCount = Math.min(4, pixelCount);
    for (let sampleIndex = 0; sampleIndex < sampleCount; sampleIndex += 1) {
        let hash = (normalizedSeed ^ Math.imul(sampleIndex + 1, 0x45d9f3b)) >>> 0;
        hash ^= hash >>> 16;
        hash = Math.imul(hash, 0x7feb352d);
        hash ^= hash >>> 15;
        hash = Math.imul(hash, 0x846ca68b);
        hash ^= hash >>> 16;
        const startPixel = (hash >>> 0) % pixelCount;

        let targetPixel = -1;
        for (let offset = 0; offset < pixelCount; offset += 1) {
            const candidatePixel = (startPixel + offset) % pixelCount;
            const candidateIndex = candidatePixel * 4;
            const hasVisibleChannel = pixels[candidateIndex] ||
                pixels[candidateIndex + 1] ||
                pixels[candidateIndex + 2] ||
                pixels[candidateIndex + 3];
            if (hasVisibleChannel) {
                targetPixel = candidatePixel;
                break;
            }
        }
        if (targetPixel < 0) continue;

        const targetIndex = targetPixel * 4;
        const channelIndex = targetIndex + ((hash >>> 3) % 3);
        const direction = ((hash >>> 5) & 1) === 0 ? 1 : -1;
        const shiftedValue = pixels[channelIndex] + direction;
        pixels[channelIndex] = shiftedValue < 0 ? 0 : (shiftedValue > 255 ? 255 : shiftedValue);
    }

    return pixels;
}

module.exports = { applyStableWebglReadPixelsNoise };
