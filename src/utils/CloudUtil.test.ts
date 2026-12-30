import { CloudUtil } from './CloudUtil';

describe('CloudUtil', () => {

    it('shows all layers by default, the higher the fainter', () => {
        const { low, middle, high } = CloudUtil.defaults();
        expect([low.shown, middle.shown, high.shown]).toEqual([true, true, true]);
        expect(low.opacity).toBeGreaterThan(middle.opacity);
        expect(middle.opacity).toBeGreaterThan(high.opacity);
        // a default taken for one of an earlier version would never be kept
        expect(CloudUtil.sanitize(CloudUtil.defaults())).toEqual(CloudUtil.defaults());
    });

    it('keeps a stored look, that of the default before too', () => {
        const before = { shown: true, opacity: 0.2, color: 0xffffff };
        expect(CloudUtil.sanitize({ low: before, middle: before, high: before })).toEqual({ low: before, middle: before, high: before });
        expect(CloudUtil.sanitize(undefined)).toEqual(CloudUtil.defaults());
    });

    it('takes stored defaults of earlier versions as not set, and keeps any other opacity', () => {
        expect(CloudUtil.sanitize({ low: { opacity: 0.8 }, middle: { opacity: 0.7 }, high: { opacity: 0.5 } })).toEqual(CloudUtil.defaults());
        expect(CloudUtil.sanitize({ low: { opacity: 0.12 }, middle: { opacity: 0.12 }, high: { opacity: 0.12 } })).toEqual(CloudUtil.defaults());
        const own = CloudUtil.sanitize({ low: { shown: false, opacity: 0.08, color: 0 }, middle: { opacity: 0.5 }, high: { opacity: 3 } });
        expect(own.low).toEqual({ shown: false, opacity: 0.08, color: 0 });
        expect([own.middle.opacity, own.high.opacity]).toEqual([0.5, 1]);
    });

    it('stacks the layers from evenly spaced shells in order, single ones on touch devices', () => {
        expect(CloudUtil.LAYERS.map(layer => CloudUtil.toSublayers(layer, false).length)).toEqual([4, 3, 1]);
        CloudUtil.LAYERS.forEach(layer => {
            const altitudes = CloudUtil.toSublayers(layer, false);
            altitudes.slice(1).forEach((altitude, i) => expect(altitude - altitudes[i]).toBe(altitudes[1] - altitudes[0]));
            expect(CloudUtil.toSublayers(layer, true)).toEqual([layer.altitude]);
        });
        // each layer is drawn completely before the next one, the low and the middle one before the wind below the storms (5.3)
        const tops = CloudUtil.LAYERS.map(layer => layer.renderOrder + (layer.sublayers.length - 1) * CloudUtil.SUBLAYER_ORDER_STEP);
        expect(tops[0]).toBeLessThan(CloudUtil.LAYERS[1].renderOrder);
        expect(tops[1]).toBeLessThan(5.3);
    });

});
