import { ICreature } from "../components/types/ICreature";
import { IGroundPlace } from "../components/types/IGroundPrint";
import { ICreatureLook, ISymbology } from "../components/types/ISymbology";
import { CompassRoseUtil } from "./CompassRoseUtil";
import { GreatCircleUtil } from "./GreatCircleUtil";
import { GroundPrintUtil, TGroundPrintDrawing } from "./GroundPrintUtil";
import { GroundSignUtil, IGroundSignMesh, IMovingSignMesh } from "./GroundSignUtil";
import { ILandArea, LandUtil } from "./LandUtil";
import { ScaleBarUtil } from "./ScaleBarUtil";
import { TintKeyUtil } from "./TintKeyUtil";
import { WaveUtil } from "./WaveUtil";

/**
 * a drawing of the image: where it is and its size (as a multiple of the size set) at first, and its measures in units, UNITS are the side of a square with its area (see toBody in scripts/cut-creatures.mjs, which prints them)
 */
export interface ICreatureDrawing extends IGroundPlace {
    id: string;
    name: string;
    scale: number;
    width: number;
    height: number;
    /** from where to where its lower part goes, the one in the water, from the middle */
    west: number;
    east: number;
}

/**
 * a print that is shown, with its size
 */
export interface IShownPrint {
    kind: TGroundPrintDrawing;
    place: IGroundPlace;
    km: number;
}

const STORAGE_KEY = 'globe.creatures.v1';

/**
 * the cells of the image, as in scripts/cut-creatures.mjs, in units
 */
const COLUMNS = 4;
const ROWS = 4;
const CELL_WIDTH = 664;
const CELL_HEIGHT = 564;
const UNITS = 430;

/**
 * a drawing at the pole itself has no north, it stays just off it
 */
const MAX_LAT = 89.9;

/**
 * a place closer than this to the one at first is that one, in degrees
 */
const SAME_DEG = 0.06;

/**
 * degrees of latitude around a drawing its waves may reach to
 */
const WAVES_DEG = 25;

/**
 * a print closer to the middle of a drawing than this share of its size hides it
 */
const FREE_SHARE = 0.6;

/**
 * ships and sea creatures as on old maps, cut out of prints of the 16th century, with waves around them (see scripts/cut-creatures.mjs, WaveUtil), each once, at first at a place in the open sea, from where it can be moved
 *
 * @author deprojected
 * @since 30.12.2026
 */
export class CreatureUtil {

    static readonly PATH = 'images/creatures.webp';

    /**
     * the sizes to choose from: the side of a square with the area of a drawing, so all of them seem alike in size, whatever their shape
     */
    static readonly LENGTHS_KM = [800, 900, 1000, 1100, 1200, 1300, 1400, 1500];

    static readonly DEFAULT_LOOK: ICreatureLook = { shown: false, color: 0xffffff, opacity: 0.6, km: 1000, motion: 0.5 };

    static sanitizeLook(value: any, defaults: ICreatureLook = CreatureUtil.DEFAULT_LOOK): ICreatureLook {
        return {
            ...GroundPrintUtil.sanitizeLook(CreatureUtil, value, defaults),
            motion: Number.isFinite(value?.motion) ? Math.max(0, Math.min(1, value.motion)) : defaults.motion,
        };
    }

    /**
     * the sizes of a single one to choose from, as multiples of the size it has at first
     */
    static readonly MIN_SIZE = 0.5;
    static readonly MAX_SIZE = 2;

    /**
     * in the order of the image, their places and sizes at first, placed by hand: at the default size of all off the coasts and apart from each other
     */
    static readonly DRAWINGS: ICreatureDrawing[] = [
        { id: 'danzig', name: 'ship of Danzig', lon: -39, lat: 18.5, scale: 1.2, width: 403, height: 457, west: -193, east: 119 },
        { id: 'hamburg', name: 'ship of Hamburg', lon: 158.1, lat: 15, scale: 1.38, width: 365, height: 502, west: -183, east: 153 },
        { id: 'luebeck', name: 'ship of Lübeck', lon: 68.4, lat: -5, scale: 1.32, width: 451, height: 408, west: -134, east: 182 },
        { id: 'serpent', name: 'sea serpent around a ship', lon: -166.3, lat: 3.3, scale: 1.2, width: 450, height: 409, west: -199, east: 225 },
        { id: 'seahorse', name: 'sea horse', lon: -130, lat: -55, scale: 1, width: 539, height: 342, west: -270, east: 213 },
        { id: 'spoutingwhale', name: 'spouting whale', lon: -155, lat: -30, scale: 1, width: 639, height: 266, west: -299, east: 221 },
        { id: 'ray', name: 'horned ray', lon: -17.5, lat: -15, scale: 1, width: 522, height: 351, west: -261, east: 261 },
        { id: 'scalyfish', name: 'horned scaly fish', lon: -100, lat: -10, scale: 0.9, width: 597, height: 307, west: -299, east: 265 },
        { id: 'tuskedbeast', name: 'tusked beast', lon: 175, lat: 37.7, scale: 0.8, width: 568, height: 324, west: -284, east: 188 },
        { id: 'lobster', name: 'lobster', lon: 0, lat: 89.9, scale: 0.275, width: 403, height: 457, west: -140, east: 160 },
        { id: 'hornedfish', name: 'horned fish', lon: -151.5, lat: 48.7, scale: 0.85, width: 474, height: 388, west: -232, east: 81 },
        { id: 'seacow', name: 'sea cow', lon: -8, lat: -7.3, scale: 0.85, width: 539, height: 341, west: -270, east: 269 },
        { id: 'seal', name: 'clawed seal', lon: 95, lat: -20, scale: 1, width: 482, height: 380, west: -156, east: 241 },
        { id: 'beakedwhale', name: 'beaked whale', lon: 115, lat: -46.4, scale: 0.825, width: 621, height: 296, west: -311, east: 310 },
        { id: 'snoutedwhale', name: 'long-snouted whale', lon: -50, lat: 38.5, scale: 0.75, width: 639, height: 216, west: -320, east: 319 },
        { id: 'clawedwhale', name: 'whale with claws', lon: 10, lat: -50, scale: 1, width: 639, height: 180, west: -265, east: 319 },
    ];

    static toDrawing({ id }: Pick<ICreature, 'id'>): ICreatureDrawing {
        return CreatureUtil.DRAWINGS.find(drawing => drawing.id === id)!;
    }

    /**
     * where it is at first, in its first size, with the waves it has at first
     */
    static toDefault({ id, lon, lat, scale }: ICreatureDrawing): ICreature {
        return { id, lon, lat, scale, waves: WaveUtil.DEFAULT_AMOUNT, visible: true };
    }

    /**
     * whether it is as it was at first: its place, its size and its waves
     */
    static isInPlace(creature: ICreature): boolean {
        const { lon, lat, scale } = CreatureUtil.toDrawing(creature);
        return Math.abs(creature.lon - lon) < SAME_DEG && Math.abs(creature.lat - lat) < SAME_DEG && Math.abs(creature.scale / scale - 1) < 0.001 && Math.abs(creature.waves - WaveUtil.DEFAULT_AMOUNT) < 0.001;
    }

    /**
     * one of each drawing, those stored as they are stored
     */
    static sanitize(stored: any): ICreature[] {
        return CreatureUtil.DRAWINGS.map(drawing => {
            const start = CreatureUtil.toDefault(drawing);
            const value = Array.isArray(stored) ? stored.find(v => v?.id === drawing.id) : undefined;
            const { scale, waves, visible } = value ?? {};
            return {
                id: drawing.id,
                ...CreatureUtil.toPlace(GroundPrintUtil.sanitize({ DEFAULT: { lon: start.lon, lat: start.lat } }, value)),
                scale: Number.isFinite(scale) ? Math.max(CreatureUtil.MIN_SIZE * start.scale, Math.min(CreatureUtil.MAX_SIZE * start.scale, scale)) : start.scale,
                // none stored: moved before they could be set
                waves: Number.isFinite(waves) ? Math.max(0, Math.min(1, waves)) : start.waves,
                visible: visible !== false,
            };
        });
    }

    /**
     * a place on the globe one can be at
     */
    static toPlace({ lon, lat }: IGroundPlace): IGroundPlace {
        return { lon, lat: Math.max(-MAX_LAT, Math.min(MAX_LAT, lat)) };
    }

    static load(): ICreature[] {
        try {
            return CreatureUtil.sanitize(JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? '[]'));
        } catch {
            return CreatureUtil.sanitize([]);
        }
    }

    /**
     * only those that were changed, the others stay where the app has them
     * @returns false if they could not be stored (i.e. the storage quota is exceeded)
     */
    static save(creatures: ICreature[]): boolean {
        try {
            window.localStorage.setItem(STORAGE_KEY, JSON.stringify(creatures.filter(c => !c.visible || !CreatureUtil.isInPlace(c))));
            return true;
        } catch (error) {
            console.warn('failed to store the ships and creatures', error);
            return false;
        }
    }

    /**
     * the side of a square with its area, in kilometers
     */
    static toKm(creature: ICreature, km: number): number {
        return km * creature.scale;
    }

    /**
     * those shown: without those hidden, and those a print lies on, the prints can be placed anywhere
     */
    static toFree(creatures: ICreature[], km: number, prints: IShownPrint[]): ICreature[] {
        const covered = prints.flatMap(({ kind, place, km }) => {
            const { places } = GroundPrintUtil.toGrid(kind, { ...place, km });
            // the rose is round, what is outside of its ring is almost empty
            const reach = kind === CompassRoseUtil ? km / 2 : Infinity;
            return places.filter(([lon, lat]) => GreatCircleUtil.toDistanceKm(place, { lon, lat }) <= reach);
        });
        return creatures.filter(creature => creature.visible && !covered.some(([lon, lat]) => GreatCircleUtil.toDistanceKm(creature, { lon, lat }) < CreatureUtil.toKm(creature, km) * FREE_SHARE));
    }

    /**
     * the one whose drawing is at a place, the first of the list where two overlap, it is drawn above the other
     */
    static findAt(creatures: ICreature[], km: number, place: IGroundPlace): ICreature | undefined {
        return creatures.find(creature => {
            const { width, height } = CreatureUtil.toDrawing(creature);
            const unitKm = CreatureUtil.toKm(creature, km) / UNITS;
            const [x, y] = GroundSignUtil.toTrueOffset(creature, place);
            return Math.abs(x) < width / 2 * unitKm && Math.abs(y) < height / 2 * unitKm;
        });
    }

    /**
     * the prints shown, the key of the tints is only there with them
     */
    static toPrints({ scaleBar, tintKey, compassRose }: Partial<Record<'scaleBar' | 'tintKey' | 'compassRose', IGroundPlace>>, symbology: Pick<ISymbology, 'scaleBar' | 'tintKey' | 'compassRose'>, tinted: boolean): IShownPrint[] {
        return [
            ...(scaleBar && symbology.scaleBar.shown ? [{ kind: ScaleBarUtil, place: scaleBar, km: symbology.scaleBar.km }] : []),
            ...(tintKey && symbology.tintKey.shown && tinted ? [{ kind: TintKeyUtil, place: tintKey, km: symbology.tintKey.km }] : []),
            ...(compassRose && symbology.compassRose.shown ? [{ kind: CompassRoseUtil, place: compassRose, km: symbology.compassRose.km }] : []),
        ];
    }

    static toMesh(creatures: ICreature[], km: number): IGroundSignMesh {
        return GroundSignUtil.toMesh(creatures.map(creature => {
            const index = CreatureUtil.DRAWINGS.indexOf(CreatureUtil.toDrawing(creature));
            const unitKm = CreatureUtil.toKm(creature, km) / UNITS;
            const column = index % COLUMNS;
            const row = Math.floor(index / COLUMNS);
            return { lon: creature.lon, lat: creature.lat, width: CELL_WIDTH * unitKm, height: CELL_HEIGHT * unitKm, uv: [column / COLUMNS, 1 - (row + 1) / ROWS, (column + 1) / COLUMNS, 1 - row / ROWS] };
        }), GroundSignUtil.toTruePlace);
    }

    /**
     * the waves around them, on the sea only, all of the same size, which goes with the size set for all, as many as set for each
     */
    static toWaves(creatures: ICreature[], km: number, land: ILandArea[]): IMovingSignMesh {
        const unitKm = km / UNITS;
        const meshes = creatures.map(creature => {
            const drawing = CreatureUtil.toDrawing(creature);
            const { scale, waves } = creature;
            const near = LandUtil.toNear(land, creature, WAVES_DEG);
            const source = { lon: creature.lon, lat: creature.lat, seed: CreatureUtil.DRAWINGS.indexOf(drawing) + 1, width: drawing.width * scale, height: drawing.height * scale, west: drawing.west * scale, east: drawing.east * scale };
            return WaveUtil.toMesh([source], unitKm, (lon, lat) => LandUtil.isLand(near, lon, lat), waves);
        });
        let first = 0;
        const indices = meshes.flatMap(({ places, indices }) => {
            const shifted = indices.map(index => index + first);
            first += places.length;
            return shifted;
        });
        return { places: meshes.flatMap(({ places }) => places), indices, phases: meshes.flatMap(({ phases }) => phases), bobDeg: meshes[0]?.bobDeg ?? 0 };
    }

}
