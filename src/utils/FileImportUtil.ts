import { IFlightTrack } from "../components/types/IFlightTrack";
import { IGeoJsonLayer } from "../components/types/IGeoJsonLayer";
import { GeoJsonLayerUtil } from "./GeoJsonLayerUtil";
import { KeyframeStorageUtil } from "./KeyframeStorageUtil";
import { KmlUtil } from "./KmlUtil";
import { NotificationUtil } from "./NotificationUtil";
import { StyleUtil } from "./StyleUtil";
import { ZipUtil } from "./ZipUtil";

/**
 * what a file dropped or browsed holds, and so where it goes:
 * a flight (.kml, .kmz) and geodata (.geojson) to the content tab, keyframes to the capture tab, a style to the style row
 */
export type TImportKind = 'flight' | 'geojson' | 'keyframes' | 'style';

/**
 * the files the file pickers offer
 */
/**
 * a file taken as it was read, for the panel that imports it (keyframes or a style)
 */
export interface IImportText {
    text: string;
    fileName: string;
}

/**
 * what a set of files holds, sorted by where it goes
 */
export interface IImportResult {
    flights: IFlightTrack[];
    geoJsonLayers: IGeoJsonLayer[];
    keyframes: IImportText[];
    styles: IImportText[];
    /**
     * why a file, or part of one, was not taken
     */
    failed: string[];
    /**
     * the tab where the first file taken goes
     */
    openTab?: 'content' | 'capture' | 'style';
}

export const IMPORT_ACCEPT = '.kml,.kmz,.geojson,.json';

/**
 * the type of a geojson object at its top: a collection, a feature or a bare geometry
 */
const GEOJSON_TYPES = new Set(['FeatureCollection', 'Feature', 'Point', 'MultiPoint', 'LineString', 'MultiLineString', 'Polygon', 'MultiPolygon', 'GeometryCollection']);

const extensionOf = (fileName: string): string => {
    const dot = fileName.lastIndexOf('.');
    return dot >= 0 ? fileName.substring(dot + 1).toLowerCase() : '';
};

/**
 * the files the app takes, by their name and, for .json, by their content: one place that decides, for drops anywhere on the window and for "browse"
 *
 * @author deprojected
 * @since 23.12.2026
 */
export class FileImportUtil {

    /**
     * the text of a file, for a .kmz the kml inside it (doc.kml, or else the first .kml)
     * @throws if a .kmz holds no kml
     */
    static async readText(file: File): Promise<string> {
        if (extensionOf(file.name) !== 'kmz') {
            return file.text();
        }
        const entries = await ZipUtil.entries(new Uint8Array(await file.arrayBuffer()));
        const kmls = entries.filter(entry => extensionOf(entry.name) === 'kml');
        const kml = kmls.find(entry => entry.name.toLowerCase() === 'doc.kml') ?? kmls[0];
        if (!kml) {
            throw new Error('no .kml inside the .kmz');
        }
        return new TextDecoder().decode(kml.bytes);
    }

    /**
     * what a file holds: .kml and .kmz are flights, .geojson is geodata, a .json is a style (its "type"), keyframes (an array of them) or geodata (a geojson type)
     * @returns undefined for a file the app does not take
     * @throws if a .json is no valid json
     */
    static classify(fileName: string, text: string): TImportKind | undefined {
        const extension = extensionOf(fileName);
        if (extension === 'kml' || extension === 'kmz') {
            return 'flight';
        }
        if (extension === 'geojson') {
            return 'geojson';
        }
        if (extension !== 'json') {
            return undefined;
        }
        let value: unknown;
        try {
            value = JSON.parse(text);
        } catch {
            throw new Error('not a valid JSON file');
        }
        if (Array.isArray(value)) {
            return KeyframeStorageUtil.sanitize(value).length > 0 ? 'keyframes' : undefined;
        }
        const type = (value as { type?: unknown } | null)?.type;
        if (type === StyleUtil.FILE_TYPE) {
            return 'style';
        }
        return typeof type === 'string' && GEOJSON_TYPES.has(type) ? 'geojson' : undefined;
    }

    /**
     * read and sort files: flights and geodata are parsed, keyframes and styles are passed on as text, what can not be read is told in the failures
     * @param geoJsonLayers the layers there are, the new layers are named apart from them
     */
    static async importAll(files: File[], geoJsonLayers: IGeoJsonLayer[]): Promise<IImportResult> {
        const result: IImportResult = { flights: [], geoJsonLayers: [], keyframes: [], styles: [], failed: [] };
        for (const file of files) {
            try {
                const text = await FileImportUtil.readText(file);
                const kind = FileImportUtil.classify(file.name, text);
                if (kind === 'flight') {
                    const flight = KmlUtil.parseFlight(text, file.name);
                    result.flights.push(flight);
                    console.log(`✈ loaded ${file.name} (${flight.name}, ${flight.coordinates.length} points)`);
                    result.openTab ??= 'content';
                } else if (kind === 'geojson') {
                    if (file.size > GeoJsonLayerUtil.MAX_FILE_BYTES) {
                        result.failed.push(`${file.name}: ${GeoJsonLayerUtil.formatBytes(file.size)}, geojson files can be ${GeoJsonLayerUtil.formatBytes(GeoJsonLayerUtil.MAX_FILE_BYTES)} at most`);
                        continue;
                    }
                    // one layer per kind of geometry in the file, named apart from the layers there are
                    const { layers, skipped } = GeoJsonLayerUtil.parse(text, file.name, [...geoJsonLayers, ...result.geoJsonLayers]);
                    result.geoJsonLayers.push(...layers);
                    if (skipped > 0) {
                        result.failed.push(`${file.name}: ${skipped} features with invalid geometry skipped`);
                    }
                    console.log(`🗺 loaded ${file.name} (${layers.map(l => `${l.features.length} ${GeoJsonLayerUtil.kindOf(l)}s`).join(', ')})`);
                    result.openTab ??= 'content';
                } else if (kind === 'keyframes') {
                    result.keyframes.push({ text, fileName: file.name });
                    result.openTab ??= 'capture';
                } else if (kind === 'style') {
                    result.styles.push({ text, fileName: file.name });
                    result.openTab ??= 'style';
                } else {
                    result.failed.push(`${file.name}: not a flight (.kml, .kmz), geodata (.geojson), keyframes or style file`);
                }
            } catch (error) {
                result.failed.push(`${file.name}: ${NotificationUtil.toMessage(error)}`);
            }
        }
        return result;
    }

}
