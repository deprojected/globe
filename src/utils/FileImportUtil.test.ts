import { FileImportUtil } from './FileImportUtil';
import { buildZip } from './ZipTestUtil';

const KEYFRAME = { id: 'k1', instant: 1766400000000, degS: 180, position: [0, 0, 3], target: [0, 0, 0], framesToNext: 60, mode: 'smooth' };

describe('FileImportUtil.classify', () => {

    it('takes kml and kmz as flights, geojson as geodata, by the extension in any case', () => {
        expect(FileImportUtil.classify('DAL40.kml', '')).toBe('flight');
        expect(FileImportUtil.classify('DAL40.KMZ', '')).toBe('flight');
        expect(FileImportUtil.classify('lakes.GeoJSON', '')).toBe('geojson');
    });

    it('tells a json apart by its content', () => {
        expect(FileImportUtil.classify('globe-style-atlas.json', JSON.stringify({ type: 'globe-style', version: 1, name: 'atlas' }))).toBe('style');
        expect(FileImportUtil.classify('keyframes.json', JSON.stringify([KEYFRAME]))).toBe('keyframes');
        expect(FileImportUtil.classify('lakes.json', JSON.stringify({ type: 'FeatureCollection', features: [] }))).toBe('geojson');
        expect(FileImportUtil.classify('point.json', JSON.stringify({ type: 'Point', coordinates: [16.4, 48.2] }))).toBe('geojson');
    });

    it('takes no json it does not know, nor an array without usable keyframes', () => {
        expect(FileImportUtil.classify('package.json', JSON.stringify({ name: 'r3f' }))).toBeUndefined();
        expect(FileImportUtil.classify('list.json', JSON.stringify([1, 2, 3]))).toBeUndefined();
        expect(FileImportUtil.classify('empty.json', 'null')).toBeUndefined();
    });

    it('takes no other extension', () => {
        expect(FileImportUtil.classify('photo.png', '')).toBeUndefined();
        expect(FileImportUtil.classify('README', '')).toBeUndefined();
    });

    it('throws for a json that does not parse', () => {
        expect(() => FileImportUtil.classify('broken.json', '{ "type": ')).toThrow('not a valid JSON file');
    });

});

describe('FileImportUtil.readText', () => {

    it('reads a plain file as it is', async () => {
        expect(await FileImportUtil.readText(new File(['<kml/>'], 'a.kml'))).toBe('<kml/>');
    });

    it('reads doc.kml out of a kmz, before any other kml in it', async () => {
        const zip = await buildZip([{ name: 'other.kml', text: 'other' }, { name: 'doc.kml', text: 'the track', deflate: true }]);
        expect(await FileImportUtil.readText(new File([zip as BlobPart], 'DAL40.kmz'))).toBe('the track');
    });

    it('reads the first kml of a kmz without doc.kml', async () => {
        const zip = await buildZip([{ name: 'images/icon.png', text: 'png' }, { name: 'track.KML', text: 'the track' }]);
        expect(await FileImportUtil.readText(new File([zip as BlobPart], 'DAL40.kmz'))).toBe('the track');
    });

    it('throws for a kmz without kml', async () => {
        const zip = await buildZip([{ name: 'images/icon.png', text: 'png' }]);
        await expect(FileImportUtil.readText(new File([zip as BlobPart], 'DAL40.kmz'))).rejects.toThrow('no .kml inside the .kmz');
    });

});

describe('FileImportUtil.importAll', () => {

    it('sorts files by where they go, the tab of the first taken opens', async () => {
        const geojson = JSON.stringify({ type: 'FeatureCollection', features: [{ type: 'Feature', properties: { name: 'a' }, geometry: { type: 'Point', coordinates: [16.4, 48.2] } }] });
        const result = await FileImportUtil.importAll([
            new File([JSON.stringify([KEYFRAME])], 'keys.json'),
            new File([geojson], 'places.geojson'),
            new File(['x'], 'notes.txt'),
            new File(['{'], 'broken.json'),
        ], []);
        expect(result.openTab).toBe('capture');
        expect(result.keyframes.map(k => k.fileName)).toEqual(['keys.json']);
        expect(result.geoJsonLayers.length).toBe(1);
        expect(result.flights).toEqual([]);
        expect(result.styles).toEqual([]);
        expect(result.failed.length).toBe(2);
        expect(result.failed[0]).toMatch(/^notes\.txt: not a flight/);
        expect(result.failed[1]).toMatch(/^broken\.json: /);
    });

});
