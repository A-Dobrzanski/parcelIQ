/**
 * Seeded random numbers that come out the same in every browser and in Node.
 * Only integer operations, division by powers of two and Math.sqrt are used:
 * Math.log, Math.cos and ** may differ between engines in the last digit.
 */
export class RandomStream {
  private a: number;
  private b: number;
  private c: number;
  private d: number;

  /**
   * Each stream has its own label, such as "seed/trial/property". Trial 7 is
   * therefore the same whether 10 or 10,000 trials run, and a property keeps
   * its luck when others are added.
   */
  constructor(label: string) {
    let h = 0x811c9dc5;
    for (let i = 0; i < label.length; i++) h = Math.imul(h ^ label.charCodeAt(i), 0x01000193);
    const word = () => {
      h = (h + 0x9e3779b9) | 0;
      let t = Math.imul(h ^ (h >>> 16), 0x21f0aaad);
      t = Math.imul(t ^ (t >>> 15), 0x735a2d97);
      return t ^ (t >>> 15);
    };
    this.a = word();
    this.b = word();
    this.c = word();
    this.d = word();
    for (let i = 0; i < 12; i++) this.uint32();
  }

  /** sfc32 */
  uint32(): number {
    const t = (((this.a + this.b) | 0) + this.d) | 0;
    this.d = (this.d + 1) | 0;
    this.a = this.b ^ (this.b >>> 9);
    this.b = (this.c + (this.c << 3)) | 0;
    this.c = (((this.c << 21) | (this.c >>> 11)) + t) | 0;
    return t >>> 0;
  }

  /** From 0 up to, not including, 1. */
  unit(): number {
    return this.uint32() / 2 ** 32;
  }

  /** Whole number from low to high, both included. */
  integer(low: number, high: number): number {
    return low + Math.floor(this.unit() * (high - low + 1));
  }

  /** Whole number from a triangular distribution. */
  triangular(low: number, mode: number, high: number): number {
    const u = this.unit();
    if (high === low) return low;
    const left = (mode - low) / (high - low);
    return Math.round(u < left
      ? low + Math.sqrt(u * (high - low) * (mode - low))
      : high - Math.sqrt((1 - u) * (high - low) * (high - mode)));
  }

  /** Index picked in proportion to whole-number weights. */
  weighted(weights: readonly number[]): number {
    let left = this.integer(1, weights.reduce((sum, w) => sum + w, 0));
    for (let i = 0; i < weights.length; i++) {
      left -= weights[i]!;
      if (left <= 0) return i;
    }
    return weights.length - 1;
  }
}
