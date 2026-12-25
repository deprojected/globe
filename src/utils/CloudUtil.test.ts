import { CloudUtil } from './CloudUtil';

describe('CloudUtil', () => {

    it('shows all layers at 20 % by default', () => {
        CloudUtil.LAYERS.forEach(({ key }) => expect(CloudUtil.defaults()[key]).toEqual({ shown: true, opacity: 0.2, color: 0xffffff }));
        expect(CloudUtil.sanitize(undefined)).toEqual(CloudUtil.defaults());
    });

    it('takes stored defaults of earlier versions as not set, and keeps any other opacity', () => {
        expect(CloudUtil.sanitize({ low: { opacity: 0.8 }, middle: { opacity: 0.7 }, high: { opacity: 0.5 } })).toEqual(CloudUtil.defaults());
        expect(CloudUtil.sanitize({ low: { opacity: 0.12 }, middle: { opacity: 0.12 }, high: { opacity: 0.12 } })).toEqual(CloudUtil.defaults());
        const own = CloudUtil.sanitize({ low: { shown: false, opacity: 0.08, color: 0 }, middle: { opacity: 0.5 }, high: { opacity: 3 } });
        expect(own.low).toEqual({ shown: false, opacity: 0.08, color: 0 });
        expect([own.middle.opacity, own.high.opacity]).toEqual([0.5, 1]);
    });

});
