import { downsample } from './downsample.js';

const pts = (n: number) =>
  Array.from({ length: n }, (_, i) => ({ at: new Date(i * 1000), value: i }));

describe('downsample', () => {
  it('returns the input when it fits', () => {
    expect(downsample(pts(5), 10)).toEqual(pts(5));
    expect(downsample(pts(10), 10)).toEqual(pts(10));
  });

  it('returns an empty array for no points', () => {
    expect(downsample([], 10)).toEqual([]);
  });

  it('caps the length and keeps first and last points in order', () => {
    const out = downsample(pts(1000), 50);
    expect(out).toHaveLength(50);
    expect(out[0]).toEqual(pts(1)[0]);
    expect(out[49].value).toBe(999);
    for (let i = 1; i < out.length; i++) {
      expect(out[i].value).toBeGreaterThan(out[i - 1].value);
    }
  });

  it('handles max of 1 and 2', () => {
    expect(downsample(pts(100), 1)).toHaveLength(1);
    const two = downsample(pts(100), 2);
    expect(two.map((p) => p.value)).toEqual([0, 99]);
  });
});
