import { IGroundPlace } from "../components/types/IGroundPrint";
import { IGroundPrintLook } from "../components/types/ISymbology";
import { CompassRoseUtil } from "./CompassRoseUtil";
import { GreatCircleUtil } from "./GreatCircleUtil";
import { GroundPrintUtil, TGroundPrintDrawing } from "./GroundPrintUtil";
import { GroundSignUtil, IGroundSignMesh } from "./GroundSignUtil";

/**
 * a ship or a creature and where it is
 */
export interface ICreature extends IGroundPlace {
    name: string;
    /** its size as a multiple of the size set, 1 if not given */
    scale?: number;
}

/**
 * a print that is shown, with its size
 */
export interface IShownPrint {
    kind: TGroundPrintDrawing;
    place: IGroundPlace;
    km: number;
}

/**
 * the cells of the image, as in scripts/cut-creatures.mjs, their size as a multiple of the side of a square with the area of a drawing: around it are its waves
 */
const COLUMNS = 4;
const ROWS = 4;
const CELL_WIDTH = 800 / 430;
const CELL_HEIGHT = 620 / 430;

/**
 * a print closer to the middle of a drawing than this share of its size hides it
 */
const FREE_SHARE = 0.6;

/**
 * the ships are narrow and full of detail, so they are a bit larger than the creatures
 */
const SHIP_SCALE = 1.2;

/**
 * beyond this latitude the waves are drawn as circles, elsewhere their rows follow the parallels
 */
const POLAR_LAT = 80;

/**
 * ships and sea creatures as on old maps, cut out of prints of the 16th century, with waves around them (see scripts/cut-creatures.mjs), each once and at a fixed place in the open sea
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

    static readonly DEFAULT_LOOK: IGroundPrintLook = { shown: false, color: 0xffffff, opacity: 0.6, km: 1000 };

    /**
     * in the order of the image: where there is room up to the largest size, off the coasts, the names of the oceans and the places the prints have at first
     */
    static readonly CREATURES: ICreature[] = [
        { name: 'ship of danzig', lon: -36, lat: 17, scale: SHIP_SCALE },
        { name: 'ship of hamburg', lon: -112, lat: -10, scale: SHIP_SCALE },
        { name: 'ship of luebeck', lon: 158, lat: 17, scale: SHIP_SCALE },
        { name: 'sea serpent around a ship', lon: -138, lat: 18 },
        { name: 'sea horse', lon: -167, lat: 0 },
        { name: 'spouting whale', lon: -162, lat: -55 },
        { name: 'horned ray', lon: -157, lat: -29 },
        { name: 'horned scaly fish', lon: 42, lat: -47 },
        { name: 'tusked beast', lon: 168, lat: 38 },
        { name: 'lobster', lon: 0, lat: 89.9, scale: 0.55 },
        { name: 'horned fish', lon: -152, lat: 48 },
        { name: 'sea cow', lon: -5, lat: -5 },
        { name: 'clawed seal', lon: 122, lat: -52 },
        { name: 'beaked whale', lon: -40, lat: 38, scale: 0.75 },
        { name: 'long-snouted whale', lon: 73, lat: -14 },
        { name: 'whale with claws', lon: -21, lat: -51 },
    ];

    /**
     * the drawings no print lies on: the prints can be placed anywhere
     */
    static toFree(km: number, prints: IShownPrint[]): ICreature[] {
        const covered = prints.flatMap(({ kind, place, km }) => {
            const { places } = GroundPrintUtil.toGrid(kind, { ...place, km });
            // the rose is round, what is outside of its ring is almost empty
            const reach = kind === CompassRoseUtil ? km / 2 : Infinity;
            return places.filter(([lon, lat]) => GreatCircleUtil.toDistanceKm(place, { lon, lat }) <= reach);
        });
        return CreatureUtil.CREATURES.filter(creature => !covered.some(([lon, lat]) => GreatCircleUtil.toDistanceKm(creature, { lon, lat }) < km * (creature.scale ?? 1) * FREE_SHARE));
    }

    static toMesh(creatures: ICreature[], km: number): IGroundSignMesh {
        return GroundSignUtil.toMesh(creatures.map(creature => {
            const index = CreatureUtil.CREATURES.indexOf(creature);
            const size = km * (creature.scale ?? 1);
            const column = index % COLUMNS;
            const row = Math.floor(index / COLUMNS);
            return { lon: creature.lon, lat: creature.lat, width: size * CELL_WIDTH, height: size * CELL_HEIGHT, uv: [column / COLUMNS, 1 - (row + 1) / ROWS, (column + 1) / COLUMNS, 1 - row / ROWS] };
        }), (sign, x, y) => (Math.abs(sign.lat) > POLAR_LAT ? GroundSignUtil.toTruePlace : GroundSignUtil.toParallelPlace)(sign, x, y));
    }

}
