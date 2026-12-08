import { describe, expect, it } from 'vitest'
import { milesBetween } from '../src/lib/distance'

const whitstable = { lat: 51.3607, lng: 1.0256 }

describe('milesBetween', () => {
  it('is zero for the same place', () => {
    expect(milesBetween(whitstable, whitstable)).toBe(0)
  })
  it('matches a known distance (Whitstable to Portland, Oregon, about 4,950 miles)', () => {
    expect(milesBetween(whitstable, { lat: 45.5152, lng: -122.6784 })).toBeGreaterThan(4900)
    expect(milesBetween(whitstable, { lat: 45.5152, lng: -122.6784 })).toBeLessThan(5000)
  })
  it('is symmetric', () => {
    const york = { lat: 53.959, lng: -1.0815 }
    expect(milesBetween(whitstable, york)).toBeCloseTo(milesBetween(york, whitstable), 9)
  })
})
