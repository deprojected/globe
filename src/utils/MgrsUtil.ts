import { Position } from "geojson";
import { IGeoJsonLayerFeature } from "../components/types/IGeoJsonLayer";
import { IAreaCandidateOptions } from "./GroundNameUtil";

/**
 * a position on the ellipsoid in a utm zone, meters, the northing with the false northing of the southern hemisphere where south
 */
export interface IUtm {
    zone: number;
    south: boolean;
    easting: number;
    northing: number;
}

/**
 * a position in the polar stereographic projection of a pole (ups), meters, the pole at 2000 km east and north
 */
export interface IUps {
    north: boolean;
    easting: number;
    northing: number;
}

/**
 * the levels of the grid: the grid zones (6° by 8°, i.e. 33U), the 100 km squares (i.e. 33UXP) and the 10 km squares (i.e. 33UXP47)
 */
export type TMgrsLevel = 'zone' | '100km' | '10km';

/**
 * a range of longitudes and latitudes in degrees, west may be larger than east where the range crosses the antimeridian
 */
export interface IMgrsExtent {
    west: number;
    east: number;
    south: number;
    north: number;
}

// wgs84
const A_AXIS = 6378137;
const FLATTENING = 1 / 298.257223563;
const K0 = 0.9996;
const FALSE_EASTING = 500000;
const FALSE_NORTHING_SOUTH = 10000000;

const N = FLATTENING / (2 - FLATTENING);
const E = Math.sqrt(FLATTENING * (2 - FLATTENING));
const RECTIFYING_RADIUS = A_AXIS / (1 + N) * (1 + N * N / 4 + N ** 4 / 64);
// krüger series to the fourth order, well below a millimeter within a zone
const ALPHA = [
    N / 2 - 2 * N * N / 3 + 5 * N ** 3 / 16 + 41 * N ** 4 / 180,
    13 * N * N / 48 - 3 * N ** 3 / 5 + 557 * N ** 4 / 1440,
    61 * N ** 3 / 240 - 103 * N ** 4 / 140,
    49561 * N ** 4 / 161280,
];
const BETA = [
    N / 2 - 2 * N * N / 3 + 37 * N ** 3 / 96 - N ** 4 / 360,
    N * N / 48 + N ** 3 / 15 - 437 * N ** 4 / 1440,
    17 * N ** 3 / 480 - 37 * N ** 4 / 840,
    4397 * N ** 4 / 161280,
];

const DEG = Math.PI / 180;

/**
 * the latitude bands from 80°S, 8° each, X 12° (72°N to 84°N)
 */
const BANDS = 'CDEFGHJKLMNPQRSTUVWX';
/**
 * the column letters of the 100 km squares, by the zone (in sets of three), the row letters, 20 repeating every 2000 km
 */
const COLUMN_SETS = ['ABCDEFGH', 'JKLMNPQR', 'STUVWXYZ'];
const ROWS = 'ABCDEFGHJKLMNPQRSTUV';

// ups: the scale at the pole, the pole's easting and northing
const UPS_K0 = 0.994;
const UPS_FALSE = 2000000;
const UPS_C = Math.sqrt((1 + E) ** (1 + E) * (1 - E) ** (1 - E));
/**
 * the 100 km squares of the polar regions: the columns west and east of the pole, the rows, and the range of their indices (easting and northing / 100 km)
 */
const UPS_GRID: Record<'A' | 'B' | 'Y' | 'Z', { north: boolean, east: boolean, columns: string, rows: string, minE: number, maxE: number, minN: number, maxN: number }> = {
    A: { north: false, east: false, columns: 'JKLPQRSTUXYZ', rows: 'ABCDEFGHJKLMNPQRSTUVWXYZ', minE: 8, maxE: 20, minN: 8, maxN: 32 },
    B: { north: false, east: true, columns: 'ABCFGHJKLPQR', rows: 'ABCDEFGHJKLMNPQRSTUVWXYZ', minE: 20, maxE: 32, minN: 8, maxN: 32 },
    Y: { north: true, east: false, columns: 'RSTUXYZ', rows: 'ABCDEFGHJKLMNP', minE: 13, maxE: 20, minN: 13, maxN: 27 },
    Z: { north: true, east: true, columns: 'ABCFGHJ', rows: 'ABCDEFGHJKLMNP', minE: 20, maxE: 27, minN: 13, maxN: 27 },
};

/**
 * the size of the cells of a level in meters (the grid zones about at mid latitudes)
 */
const CELL_SIZES: Record<TMgrsLevel, number> = { 'zone': 600000, '100km': 100000, '10km': 10000 };

/**
 * a polygon clipped to a range of longitudes and latitudes (sutherland-hodgman, the range is convex in longitude and latitude)
 */
const clipToBox = (ring: Position[], west: number, east: number, south: number, north: number): Position[] => {
    const edges: { inside: (p: Position) => boolean, cut: (a: Position, b: Position) => Position }[] = [
        { inside: p => p[0] >= west, cut: (a, b) => [west, a[1] + (b[1] - a[1]) * (west - a[0]) / (b[0] - a[0])] },
        { inside: p => p[0] <= east, cut: (a, b) => [east, a[1] + (b[1] - a[1]) * (east - a[0]) / (b[0] - a[0])] },
        { inside: p => p[1] >= south, cut: (a, b) => [a[0] + (b[0] - a[0]) * (south - a[1]) / (b[1] - a[1]), south] },
        { inside: p => p[1] <= north, cut: (a, b) => [a[0] + (b[0] - a[0]) * (north - a[1]) / (b[1] - a[1]), north] },
    ];
    let output = ring;
    for (const { inside, cut } of edges) {
        const input = output;
        output = [];
        for (let i = 0; i < input.length; i++) {
            const current = input[i];
            const previous = input[(i + input.length - 1) % input.length];
            if (inside(current)) {
                if (!inside(previous)) {
                    output.push(cut(previous, current));
                }
                output.push(current);
            } else if (inside(previous)) {
                output.push(cut(previous, current));
            }
        }
        if (output.length === 0) {
            break;
        }
    }
    return output;
};

/**
 * a ring closed (the first position repeated at the end), as geojson wants it
 */
const close = (ring: Position[]): Position[] => [...ring, ring[0]];

/**
 * whether two ranges of longitude overlap, either may cross the antimeridian (west > east)
 */
const overlapsLon = (west: number, east: number, extent: IMgrsExtent): boolean => {
    if (extent.east - extent.west >= 360) {
        return true;
    }
    const spans = (w: number, e: number): [number, number][] => w <= e ? [[w, e]] : [[w, 180], [-180, e]];
    return spans(west, east).some(([a, b]) => spans(extent.west, extent.east).some(([c, d]) => a <= d && c <= b));
};

/**
 * a position on the antimeridian moved a tenth of a meter towards its side: outlines along ±180 are taken for where a dataset cut a polygon and left out (see GeoJsonLayerGeometryUtil),
 * in the grid the antimeridian is a real boundary (zones 60 and 1, the polar zones)
 */
const insideAntimeridian = ([lon, lat]: Position): Position => Math.abs(lon) >= 180 - 1e-9 ? [Math.sign(lon) * (180 - 1e-6), lat] : [lon, lat];

const overlapsLat = (south: number, north: number, extent: IMgrsExtent): boolean => south <= extent.north && extent.south <= north;

/**
 * the military grid reference system (mgrs) on the wgs84 ellipsoid: utm zones and latitude bands, the 100 km squares and finer
 * the polar regions beyond 84°N and 80°S in the universal polar stereographic projection (ups): the grid zones A and B (south), Y and Z (north), west and east of the prime meridian, with their own 100 km squares
 *
 * @author deprojected
 * @since 16.12.2026
 */
export class MgrsUtil {

    /**
     * the short name of a cell (i.e. "33U", "XP", "47"), the full reference (i.e. "33UXP47") and the level
     */
    static readonly ID_FIELD = 'id';
    static readonly MGRS_FIELD = 'mgrs';
    static readonly LEVEL_FIELD = 'level';

    /**
     * a cell of a level drawn smaller than this on screen (pixels) is too small, the next coarser level is shown
     */
    static readonly MIN_CELL_PX = 40;
    /**
     * the most cells generated for a view, the next coarser level is shown where there would be more
     */
    static readonly MAX_CELLS = 1500;
    /**
     * the most of its parallel the name of a cell may sweep (radians, about 20°), the names of the squares right at the poles are left out where they would bend into wedges
     */
    static readonly MAX_NAME_SWEEP = 0.35;

    /**
     * the central meridian of a utm zone in degrees
     */
    static toCentralMeridian(zone: number): number {
        return -183 + zone * 6;
    }

    /**
     * the utm zone of a position, with the exceptions of southwest norway and svalbard
     */
    static toZone(lon: number, lat: number): number {
        const normalized = ((lon + 180) % 360 + 360) % 360 - 180;
        let zone = Math.min(60, Math.floor((normalized + 180) / 6) + 1);
        if (lat >= 56 && lat < 64 && normalized >= 3 && normalized < 12) {
            zone = 32;
        }
        if (lat >= 72 && lat < 84 && normalized >= 0 && normalized < 42) {
            zone = normalized < 9 ? 31 : normalized < 21 ? 33 : normalized < 33 ? 35 : 37;
        }
        return zone;
    }

    /**
     * the latitude band letter, undefined beyond 84°N and 80°S (the polar regions)
     */
    static toBand(lat: number): string | undefined {
        if (lat < -80 || lat >= 84) {
            return undefined;
        }
        return BANDS[Math.min(BANDS.length - 1, Math.floor((lat + 80) / 8))];
    }

    /**
     * a position in a utm zone (its own by default), the longitude may lie outside the zone (the projection holds a few degrees beyond)
     */
    static toUtm(lon: number, lat: number, zone = MgrsUtil.toZone(lon, lat), south = lat < 0): IUtm {
        const phi = lat * DEG;
        const lambda = (lon - MgrsUtil.toCentralMeridian(zone)) * DEG;
        const t = Math.sinh(Math.atanh(Math.sin(phi)) - E * Math.atanh(E * Math.sin(phi)));
        const xiP = Math.atan2(t, Math.cos(lambda));
        const etaP = Math.atanh(Math.sin(lambda) / Math.sqrt(1 + t * t));
        let xi = xiP;
        let eta = etaP;
        ALPHA.forEach((alpha, j) => {
            const k = 2 * (j + 1);
            xi += alpha * Math.sin(k * xiP) * Math.cosh(k * etaP);
            eta += alpha * Math.cos(k * xiP) * Math.sinh(k * etaP);
        });
        return {
            zone,
            south,
            easting: FALSE_EASTING + K0 * RECTIFYING_RADIUS * eta,
            northing: (south ? FALSE_NORTHING_SOUTH : 0) + K0 * RECTIFYING_RADIUS * xi,
        };
    }

    /**
     * the longitude and latitude of a utm position, the longitude not wrapped (it may lie beyond ±180 next to the antimeridian)
     */
    static fromUtm(utm: IUtm): Position {
        const xi = (utm.northing - (utm.south ? FALSE_NORTHING_SOUTH : 0)) / (K0 * RECTIFYING_RADIUS);
        const eta = (utm.easting - FALSE_EASTING) / (K0 * RECTIFYING_RADIUS);
        let xiP = xi;
        let etaP = eta;
        BETA.forEach((beta, j) => {
            const k = 2 * (j + 1);
            xiP -= beta * Math.sin(k * xi) * Math.cosh(k * eta);
            etaP -= beta * Math.cos(k * xi) * Math.sinh(k * eta);
        });
        const tauP = Math.sin(xiP) / Math.sqrt(Math.sinh(etaP) ** 2 + Math.cos(xiP) ** 2);
        // the latitude from its conformal latitude (karney, a few newton steps)
        let tau = tauP;
        for (let i = 0; i < 5; i++) {
            const sigma = Math.sinh(E * Math.atanh(E * tau / Math.sqrt(1 + tau * tau)));
            const tauI = tau * Math.sqrt(1 + sigma * sigma) - sigma * Math.sqrt(1 + tau * tau);
            const delta = (tauP - tauI) / Math.sqrt(1 + tauI * tauI) * (1 + (1 - E * E) * tau * tau) / ((1 - E * E) * Math.sqrt(1 + tau * tau));
            tau += delta;
            if (Math.abs(delta) < 1e-12) {
                break;
            }
        }
        const lat = Math.atan(tau) / DEG;
        const lon = MgrsUtil.toCentralMeridian(utm.zone) + Math.atan2(Math.sinh(etaP), Math.cos(xiP)) / DEG;
        return [lon, lat];
    }

    /**
     * the two letters of the 100 km square of a utm position (column by the easting, row by the northing, the rows of even zones shifted by five)
     */
    static toSquareId(utm: IUtm): string {
        const column = COLUMN_SETS[(utm.zone - 1) % 3][Math.floor(utm.easting / 100000) - 1] ?? '?';
        const row = ROWS[((Math.floor(utm.northing / 100000) + (utm.zone % 2 === 0 ? 5 : 0)) % 20 + 20) % 20];
        return column + row;
    }

    /**
     * the mgrs reference of a position to the given meters (1 to 100000), i.e. "31UDQ4825111932" to 1 m, "31UDQ41" to 10 km
     * in the polar regions the ups reference, i.e. "ZGG" plus the digits
     */
    static toReference(lon: number, lat: number, precision = 1): string {
        const band = MgrsUtil.toBand(lat);
        const digits = Math.round(Math.log10(100000 / precision));
        const toDigits = (meters: number) => digits > 0 ? String(Math.floor((meters % 100000) / precision)).padStart(digits, '0') : '';
        if (!band) {
            // to the millimeter, so the poles themselves fall on their grid lines
            const raw = MgrsUtil.toUps(lon, lat);
            const ups = { ...raw, easting: Math.round(raw.easting * 1000) / 1000, northing: Math.round(raw.northing * 1000) / 1000 };
            const id = MgrsUtil.toUpsZone(ups);
            return `${id}${MgrsUtil.toUpsSquareId(ups)}${toDigits(ups.easting)}${toDigits(ups.northing)}`;
        }
        const utm = MgrsUtil.toUtm(lon, lat);
        return `${utm.zone}${band}${MgrsUtil.toSquareId(utm)}${toDigits(utm.easting)}${toDigits(utm.northing)}`;
    }

    /**
     * a position in the polar stereographic projection of its pole (north where lat >= 0 by default)
     */
    static toUps(lon: number, lat: number, north = lat >= 0): IUps {
        const phi = (north ? lat : -lat) * DEG;
        const lambda = lon * DEG;
        const sinPhi = Math.sin(phi);
        const t = Math.tan(Math.PI / 4 - phi / 2) / ((1 - E * sinPhi) / (1 + E * sinPhi)) ** (E / 2);
        const rho = 2 * A_AXIS * UPS_K0 * t / UPS_C;
        return {
            north,
            easting: UPS_FALSE + rho * Math.sin(lambda),
            northing: UPS_FALSE + (north ? -1 : 1) * rho * Math.cos(lambda),
        };
    }

    /**
     * the longitude and latitude of a ups position, the longitude in -180..180 (0 at the pole itself)
     */
    static fromUps(ups: IUps): Position {
        const x = ups.easting - UPS_FALSE;
        const y = ups.northing - UPS_FALSE;
        const rho = Math.hypot(x, y);
        const t = rho * UPS_C / (2 * A_AXIS * UPS_K0);
        let phi = Math.PI / 2 - 2 * Math.atan(t);
        for (let i = 0; i < 10; i++) {
            const sinPhi = Math.sin(phi);
            const next = Math.PI / 2 - 2 * Math.atan(t * ((1 - E * sinPhi) / (1 + E * sinPhi)) ** (E / 2));
            const delta = next - phi;
            phi = next;
            if (Math.abs(delta) < 1e-14) {
                break;
            }
        }
        const lon = rho === 0 ? 0 : Math.atan2(x, ups.north ? -y : y) / DEG;
        const lat = phi / DEG;
        return [lon, ups.north ? lat : -lat];
    }

    /**
     * the polar grid zone of a ups position: A or B in the south, Y or Z in the north, west or east of the pole
     */
    static toUpsZone(ups: IUps): 'A' | 'B' | 'Y' | 'Z' {
        const east = ups.easting >= UPS_FALSE;
        return ups.north ? (east ? 'Z' : 'Y') : (east ? 'B' : 'A');
    }

    /**
     * the two letters of the 100 km square of a ups position
     */
    static toUpsSquareId(ups: IUps): string {
        const grid = UPS_GRID[MgrsUtil.toUpsZone(ups)];
        const column = grid.columns[Math.floor(ups.easting / 100000) - (grid.east ? 20 : grid.minE)] ?? '?';
        const row = grid.rows[Math.floor(ups.northing / 100000) - grid.minN] ?? '?';
        return column + row;
    }

    /**
     * how the names of mgrs cells are placed: each cell named (square letters repeat), finer levels with letters scaled by their cell size, so they fill a cell as the grid zone names do
     * undefined for features not of the mgrs grid
     */
    static toAreaCandidateOptions(features: IGeoJsonLayerFeature[]): IAreaCandidateOptions | undefined {
        const level = features[0]?.properties?.[MgrsUtil.LEVEL_FIELD];
        if (level !== 'zone' && level !== '100km' && level !== '10km') {
            return undefined;
        }
        return { scale: CELL_SIZES[level] / CELL_SIZES['zone'], everyFeature: true, maxSweep: MgrsUtil.MAX_NAME_SWEEP };
    }

    /**
     * the grid zones as ranges of longitude and latitude, with the exceptions of norway and svalbard, and the four polar zones
     */
    static toGridZones(): { id: string, zone: number, west: number, east: number, south: number, north: number }[] {
        const zones: { id: string, zone: number, west: number, east: number, south: number, north: number }[] = [];
        for (let b = 0; b < BANDS.length; b++) {
            const band = BANDS[b];
            const south = -80 + b * 8;
            const north = band === 'X' ? 84 : south + 8;
            for (let zone = 1; zone <= 60; zone++) {
                let west = MgrsUtil.toCentralMeridian(zone) - 3;
                let east = west + 6;
                if (band === 'V' && zone === 31) {
                    east = 3;
                } else if (band === 'V' && zone === 32) {
                    west = 3;
                } else if (band === 'X' && (zone === 32 || zone === 34 || zone === 36)) {
                    continue;
                } else if (band === 'X' && zone >= 31 && zone <= 37) {
                    [west, east] = { 31: [0, 9], 33: [9, 21], 35: [21, 33], 37: [33, 42] }[zone as 31 | 33 | 35 | 37];
                }
                zones.push({ id: `${zone}${band}`, zone, west, east, south, north });
            }
        }
        zones.push({ id: 'A', zone: 0, west: -180, east: 0, south: -90, north: -80 });
        zones.push({ id: 'B', zone: 0, west: 0, east: 180, south: -90, north: -80 });
        zones.push({ id: 'Y', zone: 0, west: -180, east: 0, south: 84, north: 90 });
        zones.push({ id: 'Z', zone: 0, west: 0, east: 180, south: 84, north: 90 });
        return zones;
    }

    /**
     * the finest level whose cells are at least MIN_CELL_PX on screen and of which at most MAX_CELLS cover the extent
     * @param kmPerPx the size of a pixel on the ground in the middle of the view
     */
    static toLevel(kmPerPx: number, extent: IMgrsExtent): TMgrsLevel {
        const lonSpan = extent.east >= extent.west ? extent.east - extent.west : extent.east + 360 - extent.west;
        // the area between the parallels on a sphere, also right near the poles
        const areaKm2 = 6371.0 ** 2 * Math.min(360, lonSpan) * DEG * (Math.sin(extent.north * DEG) - Math.sin(extent.south * DEG));
        for (const level of ['10km', '100km'] as const) {
            const cellKm = CELL_SIZES[level] / 1000;
            if (cellKm / kmPerPx >= MgrsUtil.MIN_CELL_PX && areaKm2 / (cellKm * cellKm) <= MgrsUtil.MAX_CELLS) {
                return level;
            }
        }
        return 'zone';
    }

    /**
     * the cells of a level within the extent, as polygons with the short and the full reference and the level
     * the edges follow the grid lines on the ground, every DENSIFY degrees or meters, so they lie on the surface rather than cut through it
     */
    static toFeatures(level: TMgrsLevel, extent: IMgrsExtent): IGeoJsonLayerFeature[] {
        const zones = MgrsUtil.toGridZones().filter(z => overlapsLon(z.west, z.east, extent) && overlapsLat(z.south, z.north, extent));
        const features: IGeoJsonLayerFeature[] = [];
        const toFeature = (ring: Position[], id: string, mgrs: string): IGeoJsonLayerFeature => ({
            geometry: { type: 'Polygon', coordinates: [close(ring.map(insideAntimeridian))] },
            properties: { [MgrsUtil.ID_FIELD]: id, [MgrsUtil.MGRS_FIELD]: mgrs, [MgrsUtil.LEVEL_FIELD]: level },
        });
        for (const gz of zones) {
            if (level === 'zone') {
                features.push(toFeature(MgrsUtil.toBoxRing(gz.west, gz.east, gz.south, gz.north), gz.id, gz.id));
                continue;
            }
            if (gz.zone === 0) {
                features.push(...MgrsUtil.toUpsFeatures(gz.id as 'A' | 'B' | 'Y' | 'Z', level, extent, toFeature));
                continue;
            }
            const size = CELL_SIZES[level];
            const south = gz.south < 0;
            // the utm range of the grid zone: its corners and where it crosses the central meridian
            const corners = [[gz.west, gz.south], [gz.east, gz.south], [gz.west, gz.north], [gz.east, gz.north], [MgrsUtil.toCentralMeridian(gz.zone), gz.south], [MgrsUtil.toCentralMeridian(gz.zone), gz.north]]
                .map(([lon, lat]) => MgrsUtil.toUtm(lon, lat, gz.zone, south));
            const e0 = Math.floor(Math.min(...corners.map(c => c.easting)) / size) * size;
            const e1 = Math.ceil(Math.max(...corners.map(c => c.easting)) / size) * size;
            const n0 = Math.floor(Math.min(...corners.map(c => c.northing)) / size) * size;
            const n1 = Math.ceil(Math.max(...corners.map(c => c.northing)) / size) * size;
            // the part of the grid zone in the extent, so only the cells there are made
            // an extent across the antimeridian is clipped on the side of it the grid zone is on
            const allLons = extent.east - extent.west >= 360;
            const wraps = extent.west > extent.east;
            const clipWest = allLons || (wraps && gz.east <= extent.west) ? gz.west : Math.max(gz.west, extent.west);
            const clipEast = allLons || (wraps && gz.east > extent.west) ? gz.east : Math.min(gz.east, extent.east);
            const clipSouth = Math.max(gz.south, extent.south);
            const clipNorth = Math.min(gz.north, extent.north);
            for (let e = e0; e < e1; e += size) {
                for (let n = n0; n < n1; n += size) {
                    const ring = clipToBox(MgrsUtil.toSquareRing(gz.zone, south, e, n, size), gz.west, gz.east, gz.south, gz.north);
                    if (ring.length < 3) {
                        continue;
                    }
                    const lons = ring.map(p => p[0]);
                    const lats = ring.map(p => p[1]);
                    if (Math.max(...lons) < clipWest || Math.min(...lons) > clipEast || Math.max(...lats) < clipSouth || Math.min(...lats) > clipNorth) {
                        continue;
                    }
                    const utm = { zone: gz.zone, south, easting: e + size / 2, northing: n + size / 2 };
                    const square = MgrsUtil.toSquareId(utm);
                    const digits = level === '10km' ? `${Math.floor((e % 100000) / 10000)}${Math.floor((n % 100000) / 10000)}` : '';
                    features.push(toFeature(ring, level === '10km' ? digits : square, `${gz.id}${square}${digits}`));
                }
            }
        }
        return features;
    }

    /**
     * the squares of a polar grid zone within the extent, clipped to the zone (beyond 84°N or 80°S)
     */
    private static toUpsFeatures(id: 'A' | 'B' | 'Y' | 'Z', level: '100km' | '10km', extent: IMgrsExtent, toFeature: (ring: Position[], id: string, mgrs: string) => IGeoJsonLayerFeature): IGeoJsonLayerFeature[] {
        const grid = UPS_GRID[id];
        const size = CELL_SIZES[level];
        const capLat = grid.north ? 84 : -80;
        // the zone's range, the extent's part of it
        const zoneWest = grid.east ? 0 : -180;
        const zoneEast = grid.east ? 180 : 0;
        const allLons = extent.east - extent.west >= 360 || extent.west > extent.east;
        const clipWest = allLons ? zoneWest : Math.max(zoneWest, extent.west);
        const clipEast = allLons ? zoneEast : Math.min(zoneEast, extent.east);
        const clipSouth = Math.max(grid.north ? 84 : -90, extent.south);
        const clipNorth = Math.min(grid.north ? 90 : -80, extent.north);
        if (clipWest > clipEast || clipSouth > clipNorth) {
            return [];
        }
        // the distances from the pole the extent's latitudes lie between, squares wholly nearer or farther are left out before they are made
        const rhoOf = (lat: number) => Math.hypot(MgrsUtil.toUps(0, lat, grid.north).easting - UPS_FALSE, MgrsUtil.toUps(0, lat, grid.north).northing - UPS_FALSE);
        const rhoMin = rhoOf(grid.north ? clipNorth : clipSouth);
        const rhoMax = rhoOf(grid.north ? clipSouth : clipNorth);
        const features: IGeoJsonLayerFeature[] = [];
        const e0 = (grid.east ? 20 : grid.minE) * 100000;
        const e1 = (grid.east ? grid.maxE : 20) * 100000;
        for (let e = e0; e < e1; e += size) {
            for (let n = grid.minN * 100000; n < grid.maxN * 100000; n += size) {
                const dx = [e - UPS_FALSE, e + size - UPS_FALSE];
                const dy = [n - UPS_FALSE, n + size - UPS_FALSE];
                const nearX = dx[0] <= 0 && dx[1] >= 0 ? 0 : Math.min(Math.abs(dx[0]), Math.abs(dx[1]));
                const nearY = dy[0] <= 0 && dy[1] >= 0 ? 0 : Math.min(Math.abs(dy[0]), Math.abs(dy[1]));
                const farX = Math.max(Math.abs(dx[0]), Math.abs(dx[1]));
                const farY = Math.max(Math.abs(dy[0]), Math.abs(dy[1]));
                if (Math.hypot(nearX, nearY) > rhoMax || Math.hypot(farX, farY) < rhoMin) {
                    continue;
                }
                const ring = clipToBox(MgrsUtil.toUpsSquareRing(grid.north, grid.east, e, n, size), zoneWest, zoneEast, grid.north ? capLat : -90, grid.north ? 90 : capLat);
                if (ring.length < 3) {
                    continue;
                }
                const lons = ring.map(p => p[0]);
                const lats = ring.map(p => p[1]);
                if (Math.max(...lons) < clipWest || Math.min(...lons) > clipEast || Math.max(...lats) < clipSouth || Math.min(...lats) > clipNorth) {
                    continue;
                }
                const square = MgrsUtil.toUpsSquareId({ north: grid.north, easting: e + size / 2, northing: n + size / 2 });
                const digits = level === '10km' ? `${Math.floor((e % 100000) / 10000)}${Math.floor((n % 100000) / 10000)}` : '';
                features.push(toFeature(ring, level === '10km' ? digits : square, `${id}${square}${digits}`));
            }
        }
        return features;
    }

    /**
     * a ups square as a ring in longitude and latitude, within the longitudes of its side of the pole (west -180..0, east 0..180)
     * its edges every 10 km, more often near the pole, where the edges sweep through many degrees of longitude; the pole, where a square touches it, as two positions (one per edge)
     */
    static toUpsSquareRing(north: boolean, east: boolean, easting: number, northing: number, size: number): Position[] {
        const corners = [[easting, northing], [easting + size, northing], [easting + size, northing + size], [easting, northing + size]];
        const pole = north ? 90 : -90;
        const toLon = (lon: number) => east ? (lon < 0 ? lon + 360 : lon) : (lon > 0 ? lon - 360 : lon);
        const points: { lon: number, lat: number, atPole: boolean }[] = [];
        for (let c = 0; c < 4; c++) {
            const [ea, na] = corners[c];
            const [eb, nb] = corners[(c + 1) % 4];
            // the edge's distance from the pole at its middle, the sweep it makes there
            const mid = Math.hypot((ea + eb) / 2 - UPS_FALSE, (na + nb) / 2 - UPS_FALSE);
            const steps = Math.max(1, Math.round(size / 10000), Math.min(36, Math.ceil(size / Math.max(mid, 1) / (5 * DEG))));
            for (let i = 0; i < steps; i++) {
                const e = ea + (eb - ea) * i / steps;
                const n = na + (nb - na) * i / steps;
                const atPole = Math.abs(e - UPS_FALSE) < 1e-6 && Math.abs(n - UPS_FALSE) < 1e-6;
                const [lon, lat] = MgrsUtil.fromUps({ north, easting: e, northing: n });
                points.push({ lon: toLon(lon), lat: atPole ? pole : lat, atPole });
            }
        }
        // the edges along the meridians at the pole's easting have the longitude of their side (-180 or 180 opposite the prime meridian, 0 along it)
        const ring: Position[] = [];
        points.forEach((p, i) => {
            if (!p.atPole) {
                ring.push([p.lon, p.lat]);
                return;
            }
            const previous = points[(i + points.length - 1) % points.length];
            const next = points[(i + 1) % points.length];
            ring.push([previous.lon, pole], [next.lon, pole]);
        });
        return ring;
    }

    /**
     * a range of longitude and latitude as a ring, its edges every degree
     */
    static toBoxRing(west: number, east: number, south: number, north: number): Position[] {
        const ring: Position[] = [];
        const lonSteps = Math.max(1, Math.ceil(east - west));
        const latSteps = Math.max(1, Math.ceil(north - south));
        for (let i = 0; i < lonSteps; i++) ring.push([west + (east - west) * i / lonSteps, south]);
        for (let i = 0; i < latSteps; i++) ring.push([east, south + (north - south) * i / latSteps]);
        for (let i = 0; i < lonSteps; i++) ring.push([east - (east - west) * i / lonSteps, north]);
        for (let i = 0; i < latSteps; i++) ring.push([west, north - (north - south) * i / latSteps]);
        return ring;
    }

    /**
     * a utm square as a ring in longitude and latitude (counterclockwise), its edges every 10 km
     */
    static toSquareRing(zone: number, south: boolean, easting: number, northing: number, size: number): Position[] {
        const steps = Math.max(1, Math.round(size / 10000));
        const ring: Position[] = [];
        const at = (e: number, n: number) => ring.push(MgrsUtil.fromUtm({ zone, south, easting: e, northing: n }));
        for (let i = 0; i < steps; i++) at(easting + size * i / steps, northing);
        for (let i = 0; i < steps; i++) at(easting + size, northing + size * i / steps);
        for (let i = 0; i < steps; i++) at(easting + size - size * i / steps, northing + size);
        for (let i = 0; i < steps; i++) at(easting, northing + size - size * i / steps);
        return ring;
    }

    /**
     * the extent of positions seen on the globe, widened by a margin (a share of its size), all longitudes where a pole is near or the positions go around
     * longitudes are taken the short way: the largest gap between them is left out
     */
    static toExtent(positions: { lon: number, lat: number }[], margin = 0.15): IMgrsExtent | undefined {
        if (positions.length === 0) {
            return undefined;
        }
        const lats = positions.map(p => p.lat);
        let south = Math.min(...lats);
        let north = Math.max(...lats);
        const latMargin = Math.max(0.5, (north - south) * margin);
        south = Math.max(-90, south - latMargin);
        north = Math.min(90, north + latMargin);
        const lons = positions.map(p => p.lon).sort((a, b) => a - b);
        let gap = lons[0] + 360 - lons[lons.length - 1];
        let west = lons[0];
        let east = lons[lons.length - 1];
        for (let i = 1; i < lons.length; i++) {
            if (lons[i] - lons[i - 1] > gap) {
                gap = lons[i] - lons[i - 1];
                west = lons[i];
                east = lons[i - 1];
            }
        }
        const span = east >= west ? east - west : east + 360 - west;
        if (north >= 89 || south <= -89 || span > 270) {
            return { west: -180, east: 180, south, north };
        }
        const lonMargin = Math.max(0.5, span * margin);
        const wrap = (lon: number) => ((lon + 180) % 360 + 360) % 360 - 180;
        return span + 2 * lonMargin >= 360 ? { west: -180, east: 180, south, north } : { west: wrap(west - lonMargin), east: wrap(east + lonMargin), south, north };
    }

}
