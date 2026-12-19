import { GroupEyeUtil } from './GroupEyeUtil';

describe('GroupEyeUtil', () => {

    const ALL = ['250', '500', '850'];

    it('hides all members, then shows those again that were shown before', () => {
        expect(GroupEyeUtil.toToggled('a', ALL, ['500', '850'], ['250'])).toEqual([]);
        expect(GroupEyeUtil.toToggled('a', ALL, [], ['250'])).toEqual(['500', '850']);
        // each group for itself
        expect(GroupEyeUtil.toToggled('b', ALL, [], ['250'])).toEqual(['250']);
    });

    it('shows the default where nothing was shown before or it is gone, all members where there is no default', () => {
        expect(GroupEyeUtil.toToggled('c', ALL, [], ['250'])).toEqual(['250']);
        expect(GroupEyeUtil.toToggled('c', ALL, [], [])).toEqual(ALL);
        GroupEyeUtil.toToggled('c', ['x'], ['x'], []);
        expect(GroupEyeUtil.toToggled('c', ALL, [], ['500'])).toEqual(['500']);
    });

});
