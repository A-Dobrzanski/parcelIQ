export type Point = [lng: number, lat: number];

const EARTH_METERS = 6371008.8;
const radians = (degrees: number) => (degrees * Math.PI) / 180;

// Great-circle distance (haversine) along the path, in feet.
export function pathFeet(points: Point[]) {
  let meters = 0;
  for (let i = 1; i < points.length; i++) {
    const [lng1, lat1] = points[i - 1]!;
    const [lng2, lat2] = points[i]!;
    const a = Math.sin(radians(lat2 - lat1) / 2) ** 2
      + Math.cos(radians(lat1)) * Math.cos(radians(lat2)) * Math.sin(radians(lng2 - lng1) / 2) ** 2;
    meters += 2 * EARTH_METERS * Math.asin(Math.sqrt(a));
  }
  return meters / 0.3048;
}

export function formatDistance(feet: number) {
  if (feet < 1000) return `${Math.round(feet)} ft`;
  return `${(feet / 5280).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} mi`;
}
