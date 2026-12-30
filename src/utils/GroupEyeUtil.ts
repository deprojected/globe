/**
 * helper type with static methods for the eye of a group of items (the weather, in it the levels of the wind and the layers of the clouds, the geodata), see StyleItemsComponent
 * a group has no switch of its own: its eye hides all of its members, and shows those again that were shown before
 *
 * @author deprojected
 * @since 19.12.2026
 */
export class GroupEyeUtil {

    /**
     * the members shown when a group was hidden last, by group, until the page is loaded again
     */
    private static readonly SHOWN_BEFORE = new Map<string, string[]>();

    /**
     * the members to show after a click on the eye of a group: none if any is shown, else those shown before, or the fallback where none of them is known (any more)
     * @param fallback what the group shows by default, all members where that is none of them
     */
    static toToggled(group: string, all: string[], shown: string[], fallback: string[]): string[] {
        if (shown.length > 0) {
            GroupEyeUtil.SHOWN_BEFORE.set(group, shown);
            return [];
        }
        const known = (members: string[]) => all.filter(member => members.includes(member));
        return [known(GroupEyeUtil.SHOWN_BEFORE.get(group) ?? []), known(fallback)].find(members => members.length > 0) ?? all;
    }

}
