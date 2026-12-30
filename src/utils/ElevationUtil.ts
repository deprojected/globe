import { AssetUtil } from "./AssetUtil";
import { GeoUtil } from "./GeoUtil";
import { LoadProgressUtil } from "./LoadProgressUtil";
import { IGrayImage, PngUtil } from "./PngUtil";

/**
 * the 16 bit elevation image as downloaded (for the globe's displacement texture, which the browser decodes to 8 bit) and with its full samples
 */
export interface IElevationSource {
    blob: Blob;
    image: IGrayImage;
}

/**
 * the 16 bit sample (0..65535) of sea level and the samples per meter, one linear scale above and below sea level
 * fitted on 21 broad, flat places of known elevation, the median of 5 x 5 pixels (7 x 7 at sea) at each:
 * 11 lakes (Titicaca 3812 m, Nam Co, Qinghai, Victoria, Tana, Issyk-Kul, Great Salt Lake, Baikal, Superior, Tanganyika, Malawi),
 * 5 ice plateaus (Dome A 4093 m, Vostok, Dome C, the South Pole, Summit in Greenland) and 5 abyssal plains (the Black Sea's, Sigsbee, Canada Basin, Hatteras, Nares -5800 m)
 * the places are off by 30 m (rms), 101 m at most (the Canada Basin); the image runs from about -7990 m (0, deeper trenches are cut off) to +6420 m (65535)
 * peaks can not calibrate it: a pixel is about 7.4 km wide and averages a summit with its slopes, the highest sample (65117, by Mount Everest) is about 6330 m
 */
const SEA_LEVEL_SAMPLE = 36340.2;
const SAMPLES_PER_METER = 4.5493;
/**
 * mean radius of the earth, 1 in the units of the globe
 */
const EARTH_RADIUS_M = 6371000;

/**
 * the shared download and decoding of the 16 bit elevation image (public/images/elev_merge.png)
 * the globe builds its displacement and relief from it, the readout takes elevations in meters from it
 * the 8 bit jpeg of the same data (GroundLabelUtil.ELEVATION_PATH) stays for what is placed on the displaced mesh, which the browser draws from 8 bit values
 *
 * @author deprojected
 * @since 23.12.2026
 */
export class ElevationUtil {

    static readonly PATH = 'images/elev_merge.png';

    /**
     * meters per unit of an elevation value 0..1 (as the globe's displacement takes it, see GeoUtil.toTerrainHeight): about 14405 m, so the drawn terrain tops out about 6400 m above sea level
     */
    static readonly METERS_PER_VALUE = 65535 / SAMPLES_PER_METER;

    /**
     * how many times higher than in nature the terrain is drawn at full relief (reliefHeight 1), about 15.5: heights against the radius of the globe
     * on flatter caps too, they keep the area of the globe (see GeoUtil.toSphereCapGeo)
     */
    static readonly EXAGGERATION_FULL = GeoUtil.TERRAIN_DISPLACEMENT_SCALE / (ElevationUtil.METERS_PER_VALUE / EARTH_RADIUS_M);

    /**
     * the exaggeration of a relief (reliefHeight, 0..1), to a tenth, as the relief slider shows it
     */
    static toExaggeration(reliefHeight: number): number {
        return Math.round(reliefHeight * ElevationUtil.EXAGGERATION_FULL * 10) / 10;
    }

    /**
     * the relief (0..1) of an exaggeration, the highest one shown is full relief exactly
     */
    static toReliefHeight(exaggeration: number): number {
        return exaggeration >= ElevationUtil.toExaggeration(1) ? 1 : Math.max(0, exaggeration / ElevationUtil.EXAGGERATION_FULL);
    }

    /**
     * meters per step of toHighest, 255 steps reach above the highest sample
     */
    static readonly HIGHEST_STEP_M = 26;

    /**
     * the highest ground in each cell of a coarse grid, in steps of HIGHEST_STEP_M rounded up, 0 at and below sea level
     * rows from the south, as the texture coordinates of a data texture run
     */
    static toHighest(image: IGrayImage, width: number, height: number): Uint8Array<ArrayBuffer> {
        const samples = new Uint16Array(width * height);
        for (let y = 0; y < image.height; y++) {
            const row = (height - 1 - Math.floor(y * height / image.height)) * width;
            for (let x = 0; x < image.width; x++) {
                const cell = row + Math.floor(x * width / image.width);
                samples[cell] = Math.max(samples[cell], image.data[y * image.width + x]);
            }
        }
        return Uint8Array.from(samples, sample => Math.min(255, Math.max(0, Math.ceil(ElevationUtil.toMeters(sample) / ElevationUtil.HIGHEST_STEP_M))));
    }

    /**
     * downloaded and decoded once, whoever asks while it loads shares that load (decoding takes a while)
     */
    private static source?: Promise<IElevationSource>;

    static loadSource(): Promise<IElevationSource> {
        if (!ElevationUtil.source) {
            const url = AssetUtil.url(ElevationUtil.PATH);
            ElevationUtil.source = LoadProgressUtil.fetchBlob(url).then(async blob => ({ blob, image: await PngUtil.decodeGray(await blob.arrayBuffer()) }));
            // a failed load is tried again by the next one asking
            ElevationUtil.source.catch(() => ElevationUtil.source = undefined);
        }
        return ElevationUtil.source;
    }

    /**
     * meters above sea level of a 16 bit sample (0..65535), negative below it (the seafloor, land below sea level)
     */
    static toMeters(sample: number): number {
        return (sample - SEA_LEVEL_SAMPLE) / SAMPLES_PER_METER;
    }

    /**
     * the sample at a place, interpolated between the pixels' centers (the image runs lon -180..180 from the left, lat 90..-90 from the top), the edges held
     */
    static toSample(image: IGrayImage, lon: number, lat: number): number {
        const x = Math.min(Math.max((lon + 180) / 360 * image.width - 0.5, 0), image.width - 1);
        const y = Math.min(Math.max((90 - lat) / 180 * image.height - 0.5, 0), image.height - 1);
        const x0 = Math.floor(x);
        const y0 = Math.floor(y);
        const x1 = Math.min(x0 + 1, image.width - 1);
        const y1 = Math.min(y0 + 1, image.height - 1);
        const fx = x - x0;
        const fy = y - y0;
        const at = (col: number, row: number) => image.data[row * image.width + col];
        const top = at(x0, y0) + (at(x1, y0) - at(x0, y0)) * fx;
        const bottom = at(x0, y1) + (at(x1, y1) - at(x0, y1)) * fx;
        return top + (bottom - top) * fy;
    }

    /**
     * meters above sea level at a place
     */
    static toElevation(image: IGrayImage, lon: number, lat: number): number {
        return ElevationUtil.toMeters(ElevationUtil.toSample(image, lon, lat));
    }

}
