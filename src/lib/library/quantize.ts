/** Quantizes a normalized embedding to signed bytes; cosine scores divide back by 127. */
export function quantizeEmbedding(values: readonly number[]): Int8Array {
  const quantized = new Int8Array(values.length);

  for (const [index, value] of values.entries()) {
    quantized[index] = Math.max(-127, Math.min(127, Math.round(value * 127)));
  }

  return quantized;
}
