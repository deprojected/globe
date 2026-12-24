import { Matrix3, Plane, Vector3 } from "three";
import { ISphereCapGeo } from "./ISphereCapGeo";
import { Body, EquatorFromVector, GeoVector, KM_PER_AU, RotateVector, Rotation_EQJ_EQD, SiderealTime } from 'astronomy-engine';
import { ISunVirtualPositions } from "./ISunVirtualPositions";
import { ITerminatorPoints } from "./ITerminatorPoints";

/**
 * position of a sky body (sun, moon) seen by an observer: angles in radians, azimuth from south towards west (the convention of SunCalc, which the app used before)
 */
export type TSkyPosition = (date: Date, lat: number, lng: number) => { altitude: number, azimuth: number };

const RAD = Math.PI / 180;

/**
 * the geometric position of a body seen from the earth's center (no refraction, no parallax), from astronomy-engine
 * right ascension and declination of date, turned into altitude and azimuth for the observer with the greenwich apparent sidereal time
 */
const toSkyPosition = (body: Body): TSkyPosition => (date, lat, lng) => {
    const equator = EquatorFromVector(RotateVector(Rotation_EQJ_EQD(date), GeoVector(body, date, true)));
    // the local hour angle, west of the meridian positive
    const hourAngle = (SiderealTime(date) * 15 + lng - equator.ra * 15) * RAD;
    const phi = lat * RAD;
    const dec = equator.dec * RAD;
    return {
        altitude: Math.asin(Math.sin(phi) * Math.sin(dec) + Math.cos(phi) * Math.cos(dec) * Math.cos(hourAngle)),
        azimuth: Math.atan2(Math.sin(hourAngle), Math.cos(hourAngle) * Math.sin(phi) - Math.tan(dec) * Math.cos(phi)),
    };
};

/**
 * the sun's position, see toSkyPosition
 */
export const SUN_POSITION: TSkyPosition = toSkyPosition(Body.Sun);

/**
 * the moon's position, see toSkyPosition
 */
const MOON_POSITION: TSkyPosition = toSkyPosition(Body.Moon);

/**
 * utility class for geographic functions
 *
 * @author deprojected
 * @since 20.09.2023
 */
export class GeoUtil {

    static readonly GRAD_TO_RAD = Math.PI / 180;
    static readonly RAD_TO_GRAD = 180 / Math.PI;

    /**
     * observer location (north pole) used for sky position calculations (see TSkyPosition)
     */
    public static readonly LATITUDE = 90.00;
    public static readonly LONGITUDE = 0.00;

    /**
     * height added per unit of elevation raster value (0..1)
     * used as displacementScale on the globe and for objects placed on the terrain, so both stay in sync
     */
    static readonly TERRAIN_DISPLACEMENT_SCALE = 0.035;

    /**
     * elevation raster value (0..1) of sea level, lower values are below the water
     */
    static readonly TERRAIN_SEA_LEVEL_VALUE = 142 / 255;

    /**
     * height of the terrain at a raster value, with the relief scaled around sea level by reliefHeight (1 as the raster says, 0 flat at sea level)
     * the globe's displacement (scale and bias, see GlobeComponent) and everything placed on the terrain use this, so they stay in sync
     */
    static toTerrainHeight(value: number, reliefHeight = 1): number {
        return (GeoUtil.TERRAIN_SEA_LEVEL_VALUE + (value - GeoUtil.TERRAIN_SEA_LEVEL_VALUE) * reliefHeight) * GeoUtil.TERRAIN_DISPLACEMENT_SCALE;
    }

    /**
     * segment counts of the displaced land mesh on the globe
     * objects placed on the terrain sample heights on the same grid, so they match the rendered (triangulated) surface
     */
    static readonly TERRAIN_SEGMENTS_LON = 720;
    static readonly TERRAIN_SEGMENTS_LAT = 720;

    /**
     * smallest magnitude of degS used for the sphere cap geometry
     * at degS 0 the cap radius is infinite (flat plane) and the geometry becomes NaN, so the cap is built at this angle instead (visually flat, cap height about 1e-4)
     */
    static readonly DEG_S_GEO_MIN = 0.01;

    /**
     * largest magnitude of degS used for the sun position
     * the sun distance grows like 1 / (180 - degS) and is infinite at 180 (the intersecting planes become parallel)
     * beyond this angle the sun is placed as for this angle, far away (about 1700), where the directional light is used and only its direction matters
     */
    static readonly DEG_S_SUN_MAX = 179.9;

    /**
     * degS clamped to the range where the sphere cap geometry is defined, sign preserved (0 counts as positive)
     */
    /**
     * curvature range in which drawings meant for the globe fade in (and those meant for the flat disc out), there is no physical breakpoint in between
     */
    static readonly GLOBE_FADE_DEG_S_A = 60;
    static readonly GLOBE_FADE_DEG_S_B = 120;

    /**
     * share of a drawing meant for the globe at a curvature, 0 up to GLOBE_FADE_DEG_S_A, 1 from GLOBE_FADE_DEG_S_B, eased at both ends
     */
    static toGlobeShare(degS: number): number {
        const t = Math.min(1, Math.max(0, (Math.abs(degS) - GeoUtil.GLOBE_FADE_DEG_S_A) / (GeoUtil.GLOBE_FADE_DEG_S_B - GeoUtil.GLOBE_FADE_DEG_S_A)));
        return t * t * (3 - 2 * t);
    }

    static toGeoDegS(degS: number): number {
        return Math.abs(degS) < GeoUtil.DEG_S_GEO_MIN ? (degS < 0 ? -1 : 1) * GeoUtil.DEG_S_GEO_MIN : degS;
    }

    /**
     * degS clamped to the range where the sun position is finite, sign preserved
     */
    static toSunDegS(degS: number): number {
        return Math.abs(degS) > GeoUtil.DEG_S_SUN_MAX ? Math.sign(degS) * GeoUtil.DEG_S_SUN_MAX : degS;
    }

    static toDegLatS = (degLat: number, sphereCapGeo: ISphereCapGeo): number => {
        return (degLat - 90) * sphereCapGeo.degS / 180 + 90;
    };

    static toAreaFactor(degS: number): number {

        degS = GeoUtil.toGeoDegS(degS);
        const radS = degS * Math.PI / 180;
        const radius = radS !== 0 ? Math.PI / radS : Number.NaN;
        const height = radS !== 0 ? radius * (1 - Math.cos(radS)) : 0; // the height of the geoemtry, 2 for a full sphere (2 * unit radius), 0 for a flat plane

        // correct measures, so the cap has the same area that the sphere would have
        const areaS = 4 * Math.PI; // radius is 1 for the sphere
        const areaC = Math.PI * height * (4 * radius - height);
        return (areaS / areaC) ** 0.5; //square root

    }

    static toSphereCapGeo(degS: number, offH: number = 0): ISphereCapGeo {

        degS = GeoUtil.toGeoDegS(degS); // also stored in the result, so toDegLatS stays consistent with radius and center
        const radS = degS * Math.PI / 180;
        let radius = radS !== 0 ? Math.PI / radS : Number.NaN;
        let height = radS !== 0 ? radius * (1 - Math.cos(radS)) : 0; // the height of the geoemtry, 2 for a full sphere (2 * unit radius), 0 for a flat plane

        // correct measures, so the cap has the same area that the sphere would have
        // let areaS = 4 * Math.PI; // radius is 1 for the sphere
        // let areaC = Math.PI * height * (4 * radius - height);
        const areaF = this.toAreaFactor(degS); // (areaS / areaC) ** 0.5; //square root

        radius *= areaF;
        height *= areaF;

        const center = height / 2 - radius;

        return {
            degS,
            scale: (radius + offH) / radius,
            radius,
            center,
            areaF
        };

    }

    static vertIntersectPlanes = (p1: Plane, p2: Plane, p3: Plane) => {

        const n1 = p1.normal, n2 = p2.normal, n3 = p3.normal;

        const x1 = p1.coplanarPoint(new Vector3());
        const x2 = p2.coplanarPoint(new Vector3());
        const x3 = p3.coplanarPoint(new Vector3());

        const f1 = new Vector3().crossVectors(n2, n3).multiplyScalar(x1.dot(n1));
        const f2 = new Vector3().crossVectors(n3, n1).multiplyScalar(x2.dot(n2));
        const f3 = new Vector3().crossVectors(n1, n2).multiplyScalar(x3.dot(n3));

        const det = new Matrix3().set(n1.x, n1.y, n1.z, n2.x, n2.y, n2.z, n3.x, n3.y, n3.z).determinant();
        const vectorSum = new Vector3().add(f1).add(f2).add(f3);
        const planeIntersection = new Vector3(vectorSum.x / det, vectorSum.y / det, vectorSum.z / det);

        return planeIntersection;

    }

    static toSunFePosition(instant: number, degS: number): Vector3 {
        return GeoUtil.toSkyFePosition(instant, degS, SUN_POSITION);
    }

    /**
     * the moon on the bent surface, constructed like the sun (see toSkyFePosition), it ends at the same height above the sublunar point as the sun above the subsolar point
     * far away towards degS 180 (like the sun), see toMoonScenePosition for a position that stays in view
     */
    static toMoonFePosition(instant: number, degS: number): Vector3 {
        return GeoUtil.toSkyFePosition(instant, degS, MOON_POSITION);
    }

    /**
     * largest length of the direction lines of the sun and the moon, towards the full globe the constructed positions move out to infinity
     */
    static readonly DIRECTION_LINE_MAX_DISTANCE = 3;

    /**
     * end of the moon's direction line: the constructed position (see toMoonFePosition), pulled in along its direction to at most DIRECTION_LINE_MAX_DISTANCE
     * on the flat disc the limit has no effect, on the globe the line then points in the moon's real direction at a fixed length
     */
    static toMoonScenePosition(instant: number, degS: number): Vector3 {
        return GeoUtil.toDirectionLineEnd(GeoUtil.toMoonFePosition(instant, degS));
    }

    /**
     * end of the sun's direction line, like the moon's (see toMoonScenePosition)
     */
    static toSunScenePosition(instant: number, degS: number): Vector3 {
        return GeoUtil.toDirectionLineEnd(GeoUtil.toSunFePosition(instant, degS));
    }

    private static toDirectionLineEnd(position: Vector3): Vector3 {
        const distance = position.length();
        return distance > GeoUtil.DIRECTION_LINE_MAX_DISTANCE ? position.multiplyScalar(GeoUtil.DIRECTION_LINE_MAX_DISTANCE / distance) : position;
    }

    /**
     * position of a sky body on the bent surface: where the lines of sight of two observers meet,
     * standing 30 degrees of latitude north and south of the point under the body, on its meridian (where the body culminates), with the angles they see on the real earth
     */
    static toSkyFePosition(instant: number, degS: number, skyPosition: TSkyPosition): Vector3 {

        const position = skyPosition(new Date(instant), GeoUtil.LATITUDE, GeoUtil.LONGITUDE);

        const sphereCapGeo = GeoUtil.toSphereCapGeo(GeoUtil.toSunDegS(degS)); // finite position near degS 180

        const sunVirtualPositionP30 = GeoUtil.toSkyVirtualPositions(instant, 30 + position.altitude * GeoUtil.RAD_TO_GRAD, 0, sphereCapGeo, skyPosition);
        const sunVirtualPositionM30 = GeoUtil.toSkyVirtualPositions(instant, -30 + position.altitude * GeoUtil.RAD_TO_GRAD, 0, sphereCapGeo, skyPosition);

        const planeP30 = new Plane().setFromCoplanarPoints(sunVirtualPositionP30.surface, sunVirtualPositionP30.virtual, sunVirtualPositionP30.surface.clone().add(sunVirtualPositionP30.normalLat));
        const planeM30 = new Plane().setFromCoplanarPoints(sunVirtualPositionM30.surface, sunVirtualPositionM30.virtual, sunVirtualPositionM30.surface.clone().add(sunVirtualPositionM30.normalLat));
        const planeN00 = new Plane(sunVirtualPositionP30.normalLat, 0);

        // scene.add(new PlaneHelper(planeP30));
        // scene.add(new PlaneHelper(planeM30));
        // scene.add(new PlaneHelper(planeN00));

        return GeoUtil.vertIntersectPlanes(planeP30, planeM30, planeN00);

    }

    static toSunVirtualPositions(instant: number, latGrad: number, lonGrad: number, sphereCapGeo: ISphereCapGeo): ISunVirtualPositions {
        return GeoUtil.toSkyVirtualPositions(instant, latGrad, lonGrad, sphereCapGeo, SUN_POSITION);
    }

    /**
     * an observer on the bent surface, lonGrad relative to the meridian of the sky body, and the direction they see it in
     */
    static toSkyVirtualPositions(instant: number, latGrad: number, lonGrad: number, sphereCapGeo: ISphereCapGeo, skyPosition: TSkyPosition): ISunVirtualPositions {

        const position00 = skyPosition(new Date(instant), GeoUtil.LATITUDE, GeoUtil.LONGITUDE);
        const radLon00 = position00.azimuth;

        // local azimuth and altitude
        const lonGradOff = lonGrad - radLon00 * GeoUtil.RAD_TO_GRAD;
        let positionLL = skyPosition(new Date(instant), latGrad, lonGradOff);
        if (isNaN(positionLL.altitude)) {
            positionLL = skyPosition(new Date(instant + 1000), latGrad, lonGradOff);
        }
        const radLonLL = positionLL.azimuth;
        const radLatLL = positionLL.altitude;

        const scalar = 1; // positionLL.altitude > 0.01 ? 0.5 : 0;

        const capCenter = new Vector3(0, sphereCapGeo.center, 0);

        // actual point on the bent surface
        const lightPosSurfaceA = GeoUtil.degToSphereCapPos(lonGradOff + 180, latGrad, sphereCapGeo);

        // the normals that will be used as rotation axes
        const normalLon = lightPosSurfaceA.clone().sub(capCenter).normalize();
        const normalLat = new Vector3(Math.sin((lonGradOff + 180) * GeoUtil.GRAD_TO_RAD), 0, Math.cos((lonGradOff + 180) * GeoUtil.GRAD_TO_RAD));

        const lightDirC = normalLon.clone().applyAxisAngle(normalLat, Math.PI / 2).applyAxisAngle(normalLat, -radLatLL).applyAxisAngle(normalLon, - radLonLL);

        const lightPosVirtualA = lightPosSurfaceA.clone().add(lightDirC.multiplyScalar(scalar));

        if (isNaN(radLatLL)) {
            console.log('positionLL', positionLL, 'latGrad', latGrad, 'lonGradOff', lonGradOff);
        }

        // console.log('azimDeg', radLonLL * GeoUtil.RAD_TO_GRAD);

        return {
            surface: lightPosSurfaceA,
            virtual: lightPosVirtualA,
            normalLat,
            normalLon,
            altiDeg: radLatLL * GeoUtil.RAD_TO_GRAD,
            azimDeg: (radLonLL * GeoUtil.RAD_TO_GRAD + 180)
        };

    }

    /**
     * unit vector from the globe center toward the sun, in the geographic frame of getTerminatorPoints and toGeoDirection
     * independent of degS: it describes the real earth, the sphere cap only changes where a geographic position is drawn
     */
    static getSunDirection(instant: number): Vector3 {
        return GeoUtil.getSkyDirection(instant, SUN_POSITION);
    }

    /**
     * unit vector from the globe center toward the moon, in the frame of getSunDirection (geocentric, without parallax)
     */
    static getMoonDirection(instant: number): Vector3 {
        return GeoUtil.getSkyDirection(instant, MOON_POSITION);
    }

    /**
     * the earth's equatorial radius, the unit of getMoonPosition
     */
    static readonly EARTH_RADIUS_KM = 6378.137;
    static readonly MOON_RADIUS_KM = 1737.4;
    static readonly SUN_RADIUS_KM = 695700;

    /**
     * the moon's position from the globe center, in the frame of getSunDirection, in earth radii (about 60 away)
     */
    static getMoonPosition(instant: number): Vector3 {
        const v = GeoVector(Body.Moon, new Date(instant), true);
        return GeoUtil.getMoonDirection(instant).multiplyScalar(Math.hypot(v.x, v.y, v.z) * KM_PER_AU / GeoUtil.EARTH_RADIUS_KM);
    }

    /**
     * the sun's distance from the globe center, in earth radii (about 23500)
     */
    static getSunDistance(instant: number): number {
        const v = GeoVector(Body.Sun, new Date(instant), true);
        return Math.hypot(v.x, v.y, v.z) * KM_PER_AU / GeoUtil.EARTH_RADIUS_KM;
    }

    /**
     * unit vector from the globe center toward a sky body, from its position seen at the north pole (altitude there is the declination)
     */
    static getSkyDirection(instant: number, skyPosition: TSkyPosition): Vector3 {

        const position00 = skyPosition(new Date(instant), GeoUtil.LATITUDE, GeoUtil.LONGITUDE);
        const radLon00 = position00.azimuth;
        const radLat00 = position00.altitude;

        const y = Math.sin(radLat00);
        const z = Math.sin(radLon00) * Math.cos(radLat00);
        const x = Math.cos(radLon00) * Math.cos(radLat00);
        return new Vector3(x, y, z);

    }

    /**
     * length of a sidereal day in milliseconds, as the sidereal time advances (360.9856235 degrees per solar day)
     * after a whole number of sidereal days the earth is turned the same way again, so only the sun's yearly motion is left
     */
    static readonly SIDEREAL_DAY_MS = 86400000 * 360 / 360.9856235;

    /**
     * unit vector toward the north ecliptic pole, in the earth-fixed frame of getSunDirection (+y is the north pole)
     * the earth is fixed in this frame, so the pole circles the north pole at the obliquity (about 23.44 degrees) once per sidereal day
     * derived from two sun directions a whole number of sidereal days apart: both lie on the ecliptic in the same earth orientation
     * 91 sidereal days put them about 90 degrees apart along the ecliptic, which defines the plane far better than a single day
     */
    static getEclipticPole(instant: number): Vector3 {
        const sunDirA = GeoUtil.getSunDirection(instant);
        const sunDirB = GeoUtil.getSunDirection(instant + 91 * GeoUtil.SIDEREAL_DAY_MS);
        return sunDirA.cross(sunDirB).normalize();
    }

    /**
     * unit vector from the globe center toward a geographic position, in the frame of getSunDirection
     * degLon is the mesh longitude (0..360, as in degToSphereCapPos and the globe uvs, u = degLon / 360)
     * the twilight shader (TwilightShaderUtil) evaluates the same formula per pixel, keep both in step
     */
    static toGeoDirection(degLon: number, degLat: number): Vector3 {
        const radLon = degLon * GeoUtil.GRAD_TO_RAD;
        const radLat = degLat * GeoUtil.GRAD_TO_RAD;
        return new Vector3(-Math.cos(radLon) * Math.cos(radLat), Math.sin(radLat), Math.sin(radLon) * Math.cos(radLat));
    }

    /**
     * elevation of the sun above the horizon at a geographic position, in degrees (negative at night)
     * degLon is the mesh longitude, see toGeoDirection
     */
    static getSunElevation(sunDir: Vector3, degLon: number, degLat: number): number {
        const sinElevation = Math.min(1, Math.max(-1, GeoUtil.toGeoDirection(degLon, degLat).dot(sunDir)));
        return Math.asin(sinElevation) * GeoUtil.RAD_TO_GRAD;
    }

    /**
     * the point where the sun is in zenith at the given instant
     * derived in the same frame as getTerminatorPoints, so it matches the terminator shading on the globe
     * @returns [longitude, latitude] in degrees, longitude -180..180 (east positive)
     */
    static getSubsolarPoint(instant: number): [number, number] {
        return GeoUtil.toSubPoint(GeoUtil.getSunDirection(instant));
    }

    /**
     * the point where the moon is in zenith at the given instant, see getSubsolarPoint
     * @returns [longitude, latitude] in degrees, longitude -180..180 (east positive)
     */
    static getSublunarPoint(instant: number): [number, number] {
        return GeoUtil.toSubPoint(GeoUtil.getMoonDirection(instant));
    }

    /**
     * the point under a direction from the globe center
     * @returns [longitude, latitude] in degrees, longitude -180..180 (east positive)
     */
    static toSubPoint(direction: Vector3): [number, number] {

        // longitude in mesh space (see getTerminatorPoints), converted to real longitude
        const degLonM = GeoUtil.toMeshLon(direction);
        const degLon = ((degLonM - 180) % 360 + 540) % 360 - 180;
        const degLat = Math.asin(direction.y) * GeoUtil.RAD_TO_GRAD;

        return [degLon, degLat];

    }

    static getTerminatorPoints(instant: number, degS: number, offT: number, offH: number = 0): ITerminatorPoints {

        const pointsT: Vector3[] = [];

        const sphereCapGeo = GeoUtil.toSphereCapGeo(degS, offH);

        const sunDir = GeoUtil.getSunDirection(instant);

        const sunNrm = new Vector3(sunDir.z, 0, -sunDir.x).normalize();
        const trm000 = sunDir.clone().cross(sunNrm).normalize().applyAxisAngle(sunNrm, offT * GeoUtil.GRAD_TO_RAD); // the original terminator point

        const incr = 0.5;
        for (let i = 0; i < 360; i += incr) {
            const vectorA = trm000.clone().applyAxisAngle(sunDir, i * GeoUtil.GRAD_TO_RAD);
            pointsT.push(GeoUtil.degToSphereCapPos(GeoUtil.toMeshLon(vectorA), Math.asin(vectorA.y) * GeoUtil.RAD_TO_GRAD, sphereCapGeo));
            const vectorB = trm000.clone().applyAxisAngle(sunDir, (i + incr) * GeoUtil.GRAD_TO_RAD);
            pointsT.push(GeoUtil.degToSphereCapPos(GeoUtil.toMeshLon(vectorB), Math.asin(vectorB.y) * GeoUtil.RAD_TO_GRAD, sphereCapGeo));
        }

        return {
            orientation: sunDir.y > 0 ? 'north' : 'south',
            points: pointsT,
        };

    }

    /**
     * mesh longitude (as degToSphereCapPos takes it, 0..360 is -180..180 real longitude) of a direction or of an offset from the cap's axis
     */
    static toMeshLon(v: Vector3): number {
        return Math.atan2(v.x, v.z) * GeoUtil.RAD_TO_GRAD + 90;
    }

    /**
     * geographic position of a point given as offset from the center of the cap's sphere, the inverse of degToSphereCapPos (with degLon = lon - 180)
     * the point does not have to lie on the cap, only its direction from the center counts
     * @returns lon -180..180 (east positive), lat clamped to -90..90, and rawLat unclamped: below -90 the point lies on the part of the sphere beyond the cap, which is not drawn
     */
    static capOffsetToDeg(offset: Vector3, sphereCapGeo: ISphereCapGeo): { lon: number, lat: number, rawLat: number } {
        const degLatS = Math.asin(Math.max(-1, Math.min(1, offset.y / offset.length()))) * GeoUtil.RAD_TO_GRAD;
        const rawLat = (degLatS - 90) * 180 / sphereCapGeo.degS + 90;
        const lon = ((GeoUtil.toMeshLon(offset) + 360) % 360 + 360) % 360 - 180;
        return { lon, lat: Math.min(90, Math.max(-90, rawLat)), rawLat };
    }

    // ---------- conversions of geographic positions, the one place for them (see also toGeoDirection, toMeshLon, capOffsetToDeg) ----------

    /**
     * the position of a place on the sphere cap, from its real longitude (-180..180, east positive) and latitude
     * degToSphereCapPos takes the mesh longitude instead (the real one plus 180), this is the one to use for places
     * @param target optional vector to write into, saves an allocation per call when building large meshes
     */
    static toCapPosition(lon: number, lat: number, sphereCapGeo: ISphereCapGeo, target?: Vector3): Vector3 {
        return GeoUtil.degToSphereCapPos(lon - 180, lat, sphereCapGeo, target);
    }

    /**
     * the normal of the sphere cap at a place, from its real longitude and latitude (see toCapPosition)
     * @param target optional vector to write into
     */
    static toCapNormal(lon: number, lat: number, sphereCapGeo: ISphereCapGeo, target?: Vector3): Vector3 {
        return GeoUtil.degToSphereCapNrm(lon - 180, lat, sphereCapGeo, target);
    }

    /**
     * the unit vector of a place, for angles, great circles and the sun's height over places, not for the scene (see toCapPosition):
     * x towards lon 0 on the equator, y towards lon 90 (east), z towards the north pole, the inverse is toLonLat
     * @param target optional vector to write into
     */
    static toUnitVector(lon: number, lat: number, target: Vector3 = new Vector3()): Vector3 {
        const radLon = lon * GeoUtil.GRAD_TO_RAD;
        const radLat = lat * GeoUtil.GRAD_TO_RAD;
        return target.set(Math.cos(radLat) * Math.cos(radLon), Math.cos(radLat) * Math.sin(radLon), Math.sin(radLat));
    }

    /**
     * the place of a vector in the axes of toUnitVector (it need not be a unit vector), lon -180..180
     */
    static toLonLat(v: Vector3): [number, number] {
        const length = v.length() || 1;
        return [Math.atan2(v.y, v.x) * GeoUtil.RAD_TO_GRAD, Math.asin(Math.max(-1, Math.min(1, v.z / length))) * GeoUtil.RAD_TO_GRAD];
    }

    /**
     * @param target optional vector to write into, saves an allocation per call when building large meshes
     */
    static degToSphereCapPos(degLon: number, degLat: number, sphereCapGeo: ISphereCapGeo, target?: Vector3): Vector3 {
        return GeoUtil.radToSphereCapPos((degLon - 90) * GeoUtil.GRAD_TO_RAD, GeoUtil.toDegLatS(degLat, sphereCapGeo) * GeoUtil.GRAD_TO_RAD, sphereCapGeo, target);
    }

    static radToSphereCapPos(radLon: number, radLat: number, sphereCapGeo: ISphereCapGeo, target: Vector3 = new Vector3()): Vector3 {

        const radiusAtLat = Math.cos(radLat) * sphereCapGeo.radius * sphereCapGeo.scale;

        const xCartesian = Math.sin(radLon) * radiusAtLat;
        const yCartesian = sphereCapGeo.center + Math.sin(radLat) * sphereCapGeo.radius * sphereCapGeo.scale;
        const zCartesian = Math.cos(radLon) * radiusAtLat;

        return target.set(xCartesian, yCartesian, zCartesian);

    }

    /**
     * geographic position where a ray first meets the surface at height offH, undefined if it misses
     * the inverse of degToSphereCapPos with the convention of flights and borders (degLon = lon - 180)
     * the surface is the sphere cap without terrain, so on mountains the result is off by a fraction of a degree at most
     *
     * @returns lon -180..180 (east positive) and lat -90..90 in degrees
     */
    static intersectSphereCap(origin: Vector3, direction: Vector3, degS: number, offH: number = 0): { lon: number, lat: number } | undefined {

        const sphereCapGeo = GeoUtil.toSphereCapGeo(degS, offH);
        const radius = sphereCapGeo.radius * sphereCapGeo.scale;
        const d = direction.clone().normalize();
        const oc = origin.clone().sub(new Vector3(0, sphereCapGeo.center, 0));

        // |oc + t * d| = radius
        const b = oc.dot(d);
        const c = oc.lengthSq() - radius * radius;
        const discriminant = b * b - c;
        if (discriminant < 0) {
            return undefined;
        }
        const root = Math.sqrt(discriminant);

        // the cap is only part of the sphere, the nearer hit may be on the part that is not drawn
        for (const t of [-b - root, -b + root]) {
            if (t <= 0) {
                continue;
            }
            const { lon, lat, rawLat } = GeoUtil.capOffsetToDeg(oc.clone().addScaledVector(d, t), sphereCapGeo);
            if (rawLat < -90 - 1e-6) {
                continue;
            }
            return { lon, lat };
        }
        return undefined;

    }

    /**
     * @param target optional vector to write into, saves an allocation per call when building large meshes
     */
    static degToSphereCapNrm(degLon: number, degLat: number, sphereCapGeo: ISphereCapGeo, target?: Vector3): Vector3 {
        return GeoUtil.radToSphereCapNrm((degLon - 90) * GeoUtil.GRAD_TO_RAD, GeoUtil.toDegLatS(degLat, sphereCapGeo) * GeoUtil.GRAD_TO_RAD, target);
    }

    static radToSphereCapNrm(radLon: number, radLat: number, target: Vector3 = new Vector3()): Vector3 {

        const sinPrj = Math.sin(radLat);
        const cosPrj = Math.cos(radLat);

        const xCartesian = Math.sin(radLon) * cosPrj;
        const yCartesian = sinPrj;
        const zCartesian = Math.cos(radLon) * cosPrj;

        return target.set(xCartesian, yCartesian, zCartesian);

    }

    static degToSphereWallNrm(degLon: number, degLat: number, sphereCapGeo: ISphereCapGeo): Vector3 {
        return GeoUtil.radToSphereWallNrm((degLon - 90) * GeoUtil.GRAD_TO_RAD, GeoUtil.toDegLatS(degLat, sphereCapGeo) * GeoUtil.GRAD_TO_RAD);
    }

    static radToSphereWallNrm(radLon: number, radLat: number): Vector3 {

        const sinPrj = Math.cos(radLat);
        const cosPrj = - Math.sin(radLat);

        const xCartesian = Math.sin(radLon) * cosPrj;
        const yCartesian = sinPrj;
        const zCartesian = Math.cos(radLon) * cosPrj;

        return new Vector3(xCartesian, yCartesian, zCartesian);

    }

}