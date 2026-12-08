import { degreesLat, degreesLong, eciToGeodetic, gstime, json2satrec, OMMJsonObject, propagate, SatRec } from 'satellite.js';
import { GeoUtil } from './GeoUtil';

/**
 * mean earth radius in km, the globe in the scene has a radius of 1
 */
export const EARTH_RADIUS_KM = 6371;

/**
 * result of propagating a single satellite
 */
export const SAT_INVALID = -1; // propagation failed (i.e. decayed)
export const SAT_ECLIPSED = 0; // in earth's shadow
export const SAT_LIT = 1; // in sunlight

/**
 * unit vector, inertial frame (ECI)
 */
interface IEciDir {
    x: number;
    y: number;
    z: number;
}

/**
 * utility class for loading orbital elements and propagating satellite positions
 *
 * @author deprojected
 * @since 03.12.2026
 */
export class SatelliteUtil {

    /**
     * load orbital elements (celestrak OMM json, see scripts/fetch-starlink.js) and convert them to satellite records
     * records that can not be initialized (satrec.error !== 0) are skipped
     */
    static async loadSatRecs(url: string): Promise<SatRec[]> {

        const response = await fetch(url);
        if (!response.ok) {
            throw new Error(`failed to load satellite data from ${url} (${response.status}), did you run "npm run fetch:starlink"?`);
        }
        const records: OMMJsonObject[] = await response.json();

        const satRecs: SatRec[] = [];
        records.forEach(record => {
            try {
                const satRec = json2satrec(record);
                if (satRec.error === 0) {
                    satRecs.push(satRec);
                }
            } catch (e) {
                // skip malformed records
            }
        });
        return satRecs;

    }

    /**
     * direction from earth to the sun in the inertial frame (ECI), low precision (~0.01°) solar position
     * https://aa.usno.navy.mil/faq/sun_approx
     */
    static sunDirectionEci(date: Date): IEciDir {

        const n = date.getTime() / 86400000 + 2440587.5 - 2451545.0; // days since J2000
        const meanLon = (280.460 + 0.9856474 * n) * GeoUtil.GRAD_TO_RAD;
        const meanAnomaly = (357.528 + 0.9856003 * n) * GeoUtil.GRAD_TO_RAD;
        const eclipticLon = meanLon + (1.915 * Math.sin(meanAnomaly) + 0.020 * Math.sin(2 * meanAnomaly)) * GeoUtil.GRAD_TO_RAD;
        const obliquity = (23.439 - 0.0000004 * n) * GeoUtil.GRAD_TO_RAD;

        return {
            x: Math.cos(eclipticLon),
            y: Math.cos(obliquity) * Math.sin(eclipticLon),
            z: Math.sin(obliquity) * Math.sin(eclipticLon),
        };

    }

    /**
     * propagate all satellites to the given instant and write scene positions and colors (rgba) to the target arrays
     * satellites that fail to propagate (i.e. decayed) are left out, so the returned count may be smaller than satRecs.length
     *
     * @param satRecs the satellites to propagate
     * @param instant the instant in milliseconds
     * @param degS the opening angle of the sphere cap (see GeoUtil.toSphereCapGeo)
     * @param heightScale factor applied to satellite heights (1 = true scale)
     * @param shadowOpacity alpha of satellites in earth's shadow (1 = no shadow effect)
     * @param positions array receiving positions, must have a length of at least satRecs.length * 3
     * @param colors array receiving colors (rgba), must have a length of at least satRecs.length * 4
     * @returns the number of positions written
     */
    static propagatePositions(satRecs: SatRec[], instant: number, degS: number, heightScale: number, shadowOpacity: number, positions: Float32Array, colors: Float32Array): number {

        const date = new Date(instant);
        const gmst = gstime(date);
        const sunDir = SatelliteUtil.sunDirectionEci(date);

        let count = 0;
        for (let i = 0; i < satRecs.length; i++) {
            const state = SatelliteUtil.toScenePosition(satRecs[i], date, gmst, sunDir, degS, heightScale, positions, count * 3);
            if (state !== SAT_INVALID) {
                colors[count * 4] = 1;
                colors[count * 4 + 1] = 1;
                colors[count * 4 + 2] = 1;
                colors[count * 4 + 3] = state === SAT_LIT ? 1 : shadowOpacity;
                count++;
            }
        }
        return count;

    }

    /**
     * propagate all satellites over the trail period and write line segments (fading from the current position backwards)
     * every satellite occupies trailSteps segments (2 vertices each) at a fixed index, so no compaction is needed
     * segments with a failed propagation at either end are collapsed and fully transparent
     *
     * @param satRecs the satellites to propagate
     * @param instant the current instant in milliseconds (head of the trail)
     * @param degS the opening angle of the sphere cap (see GeoUtil.toSphereCapGeo)
     * @param heightScale factor applied to satellite heights (1 = true scale)
     * @param shadowOpacity alpha factor for trail vertices in earth's shadow (1 = no shadow effect)
     * @param trailMinutes length of the trail in minutes
     * @param trailSteps number of segments per trail
     * @param positions vertex positions, length satRecs.length * trailSteps * 2 * 3
     * @param colors vertex colors (rgba), length satRecs.length * trailSteps * 2 * 4
     */
    static propagateTrails(satRecs: SatRec[], instant: number, degS: number, heightScale: number, shadowOpacity: number, trailMinutes: number, trailSteps: number, positions: Float32Array, colors: Float32Array): void {

        const sampleCount = trailSteps + 1;
        const samples = new Float32Array(satRecs.length * sampleCount * 3);
        const states = new Int8Array(satRecs.length * sampleCount);

        // sample k = 0 is the tail (oldest), sample k = trailSteps is the head (instant)
        for (let k = 0; k < sampleCount; k++) {
            const date = new Date(instant - trailMinutes * 60000 * (trailSteps - k) / trailSteps);
            const gmst = gstime(date);
            const sunDir = SatelliteUtil.sunDirectionEci(date);
            for (let i = 0; i < satRecs.length; i++) {
                const sampleIndex = i * sampleCount + k;
                states[sampleIndex] = SatelliteUtil.toScenePosition(satRecs[i], date, gmst, sunDir, degS, heightScale, samples, sampleIndex * 3);
            }
        }

        for (let i = 0; i < satRecs.length; i++) {
            for (let k = 0; k < trailSteps; k++) {

                const sampleA = i * sampleCount + k;
                const sampleB = sampleA + 1;
                const vertexA = (i * trailSteps + k) * 2;
                const vertexB = vertexA + 1;
                const visible = states[sampleA] !== SAT_INVALID && states[sampleB] !== SAT_INVALID;

                for (let c = 0; c < 3; c++) {
                    positions[vertexA * 3 + c] = visible ? samples[sampleA * 3 + c] : 0;
                    positions[vertexB * 3 + c] = visible ? samples[sampleB * 3 + c] : 0;
                    colors[vertexA * 4 + c] = 1;
                    colors[vertexB * 4 + c] = 1;
                }
                // fade towards the tail, dimmed where the trail passes through earth's shadow
                colors[vertexA * 4 + 3] = visible ? k / trailSteps * (states[sampleA] === SAT_LIT ? 1 : shadowOpacity) : 0;
                colors[vertexB * 4 + 3] = visible ? (k + 1) / trailSteps * (states[sampleB] === SAT_LIT ? 1 : shadowOpacity) : 0;

            }
        }

    }

    /**
     * propagate a single satellite to the given date and write its scene position to target[offset..offset+2]
     * illumination uses a cylindrical shadow model (earth's shadow as a cylinder pointing away from the sun)
     *
     * @returns SAT_INVALID if propagation failed (target is left unchanged), otherwise SAT_LIT or SAT_ECLIPSED
     */
    static toScenePosition(satRec: SatRec, date: Date, gmst: number, sunDir: IEciDir, degS: number, heightScale: number, target: Float32Array, offset: number): number {

        const positionAndVelocity = propagate(satRec, date);
        if (!positionAndVelocity || !positionAndVelocity.position) {
            return SAT_INVALID;
        }
        const position = positionAndVelocity.position;
        if (!Number.isFinite(position.x) || !Number.isFinite(position.y) || !Number.isFinite(position.z)) {
            return SAT_INVALID;
        }

        const geodetic = eciToGeodetic(position, gmst);
        if (geodetic.height < 0) {
            return SAT_INVALID;
        }

        const sphereCapGeo = GeoUtil.toSphereCapGeo(degS, geodetic.height / EARTH_RADIUS_KM * heightScale);
        // same longitude convention as the geographic layers (GeoJsonLayerComponent, KmlComponent): degToSphereCapPos expects lon - 180
        const scenePos = GeoUtil.degToSphereCapPos(degreesLong(geodetic.longitude) - 180, degreesLat(geodetic.latitude), sphereCapGeo);

        target[offset] = scenePos.x;
        target[offset + 1] = scenePos.y;
        target[offset + 2] = scenePos.z;

        // eclipsed when behind the earth (relative to the sun) and within earth's radius of the earth-sun axis
        const alongSun = position.x * sunDir.x + position.y * sunDir.y + position.z * sunDir.z;
        if (alongSun < 0) {
            const perpX = position.x - alongSun * sunDir.x;
            const perpY = position.y - alongSun * sunDir.y;
            const perpZ = position.z - alongSun * sunDir.z;
            if (perpX * perpX + perpY * perpY + perpZ * perpZ < EARTH_RADIUS_KM * EARTH_RADIUS_KM) {
                return SAT_ECLIPSED;
            }
        }
        return SAT_LIT;

    }

}
