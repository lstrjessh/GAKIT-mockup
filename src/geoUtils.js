const EARTH_RADIUS_M = 6371000;

const toRad = (deg) => (deg * Math.PI) / 180;

/** Haversine distance in meters between two lat/lng points. */
export function distanceMeters(aLat, aLng, bLat, bLng) {
  const dLat = toRad(bLat - aLat);
  const dLng = toRad(bLng - aLng);
  const lat1 = toRad(aLat);
  const lat2 = toRad(bLat);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.sqrt(h));
}

/** Shortest distance from a point to a road polyline (meters). */
export function distanceToRoad(lat, lng, road) {
  let min = Infinity;
  for (let i = 0; i < road.coords.length - 1; i += 1) {
    const [aLat, aLng] = road.coords[i];
    const [bLat, bLng] = road.coords[i + 1];
    const d = pointToSegmentDistanceMeters(lat, lng, aLat, aLng, bLat, bLng);
    if (d < min) min = d;
  }
  return min;
}

/** Nearest road to a GPS point. */
export function findNearestRoad(lat, lng, roads) {
  let nearest = null;
  let minDistance = Infinity;

  roads.forEach((road) => {
    const d = distanceToRoad(lat, lng, road);
    if (d < minDistance) {
      minDistance = d;
      nearest = road;
    }
  });

  return nearest ? { road: nearest, distanceMeters: minDistance } : null;
}

/** Snap a point to the closest location on a road centerline. */
export function snapToRoad(lat, lng, road) {
  let best = { lat, lng, distanceMeters: Infinity };

  for (let i = 0; i < road.coords.length - 1; i += 1) {
    const [aLat, aLng] = road.coords[i];
    const [bLat, bLng] = road.coords[i + 1];
    const snapped = nearestPointOnSegment(lat, lng, aLat, aLng, bLat, bLng);
    if (snapped.distanceMeters < best.distanceMeters) {
      best = snapped;
    }
  }

  return best;
}

function nearestPointOnSegment(pLat, pLng, aLat, aLng, bLat, bLng) {
  const ax = toRad(aLng);
  const ay = toRad(aLat);
  const bx = toRad(bLng);
  const by = toRad(bLat);
  const px = toRad(pLng);
  const py = toRad(pLat);

  const abx = bx - ax;
  const aby = by - ay;
  const apx = px - ax;
  const apy = py - ay;
  const abLenSq = abx * abx + aby * aby;
  const t = abLenSq === 0 ? 0 : Math.max(0, Math.min(1, (apx * abx + apy * aby) / abLenSq));

  const projLng = ax + t * abx;
  const projLat = ay + t * aby;

  const lat = (projLat * 180) / Math.PI;
  const lng = (projLng * 180) / Math.PI;

  return { lat, lng, distanceMeters: distanceMeters(pLat, pLng, lat, lng) };
}

function pointToSegmentDistanceMeters(pLat, pLng, aLat, aLng, bLat, bLng) {
  return nearestPointOnSegment(pLat, pLng, aLat, aLng, bLat, bLng).distanceMeters;
}
