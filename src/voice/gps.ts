/**
 * Foreground dual-anchor GPS snapshots (MASTER_PLAN flaw #1/#4).
 * Deliberately NO background geofencing — the snapshot is taken synchronously at
 * PTT press. Indoor lock timeout falls back to the last known position.
 */

import * as Location from 'expo-location';
import type { GeoPoint } from '../engine/geofenceVerifier';

const LOCK_TIMEOUT_MS = 4000;

export async function captureGpsSnapshot(): Promise<{ point: GeoPoint | null; denied: boolean }> {
  try {
    const { status } = await Location.requestForegroundPermissionsAsync();
    if (status !== 'granted') return { point: null, denied: true };

    const withTimeout = new Promise<Location.LocationObject | null>((resolve) => {
      Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced })
        .then(resolve)
        .catch(() => resolve(null));
      setTimeout(() => resolve(null), LOCK_TIMEOUT_MS);
    });
    const fresh = await withTimeout;
    if (fresh) return { point: { lat: fresh.coords.latitude, lon: fresh.coords.longitude }, denied: false };

    const last = await Location.getLastKnownPositionAsync().catch(() => null);
    if (last) return { point: { lat: last.coords.latitude, lon: last.coords.longitude }, denied: false };
    return { point: null, denied: false };
  } catch {
    return { point: null, denied: false };
  }
}
