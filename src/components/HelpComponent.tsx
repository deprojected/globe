import { ReactNode, useState } from "react";
import { StorageUtil } from "../utils/StorageUtil";
import { Button } from "@mui/material";
import { ACCENT, WARNING_COLOR } from "./panelStyles";

export interface IHelpProps {
    /**
     * true while the help tab is shown, the question of the reset is withdrawn when it is left
     */
    active: boolean;
}


const bodyStyle: React.CSSProperties = {
    fontSize: '12px',
    lineHeight: '18px',
};
const keyStyle: React.CSSProperties = {
    display: 'inline-block',
    minWidth: '14px',
    padding: '0 4px',
    border: '1px solid rgba(255, 255, 255, 0.3)',
    borderRadius: '2px',
    textAlign: 'center',
    color: ACCENT,
};
const tableStyle: React.CSSProperties = {
    borderCollapse: 'collapse',
};
const termCellStyle: React.CSSProperties = {
    padding: '2px 12px 2px 0',
    verticalAlign: 'top',
    whiteSpace: 'nowrap',
};

const Key = (props: { children: ReactNode }) => <span style={keyStyle}>{props.children}</span>;

const Section = (props: { title: string, children: ReactNode }) => (
    <section>
        <h3 style={{ margin: '14px 0 4px 0', fontSize: '12px', color: ACCENT, fontWeight: 'normal' }}>{props.title}</h3>
        {props.children}
    </section>
);

/**
 * term / description rows
 */
const Terms = (props: { rows: [ReactNode, ReactNode][] }) => (
    <table style={tableStyle}>
        <tbody>
            {props.rows.map(([term, description], index) => (
                <tr key={index}>
                    <td style={termCellStyle}>{term}</td>
                    <td style={{ padding: '2px 0', opacity: 0.85 }}>{description}</td>
                </tr>
            ))}
        </tbody>
    </table>
);

const P = (props: { children: ReactNode }) => <p style={{ margin: '4px 0', opacity: 0.85 }}>{props.children}</p>;

/**
 * the help tab of the panel: navigation, shortcuts and what the tabs do
 * opened with its icon or "h", and on the first visit
 * rendered as dom (outside the webgl canvas), so it does not appear in captured frames
 *
 * @author deprojected
 * @since 05.12.2026
 */
function HelpComponent(props: IHelpProps) {

    const { active } = props;

    /**
     * the reset asks for confirmation inline, the question is withdrawn whenever the help is left
     */
    const [resetConfirm, setResetConfirm] = useState<boolean>(false);
    // during render rather than in an effect, as for the curvature of the view tab
    const [prevActive, setPrevActive] = useState<boolean>(active);
    if (active !== prevActive) {
        setPrevActive(active);
        if (!active) {
            setResetConfirm(false);
        }
    }
    const reset = () => {
        StorageUtil.clearAll();
        window.location.reload();
    };

    return (
        <div style={bodyStyle}>

            <Section title="about">
                <P>
                    A 3D globe showing the earth at any moment in time, with daylight, night lights and the day / night terminator.
                    Flight routes can be added from KML files and turned into camera animations, which are exported as numbered PNG frames.
                    Everything runs in the browser, files are never uploaded to a server.
                </P>
            </Section>

            <Section title="navigation">
                <Terms rows={[
                    ['left drag', 'rotate around the globe'],
                    ['right drag', 'move the view'],
                    ['mouse wheel', 'zoom in and out, down to about 3 km over the ground (over the terrain at its relief); the closer to the ground, the smaller the steps of the wheel and of dragging'],
                ]} />
                <P>
                    On a phone the panel is a sheet at the bottom with its tabs below it: folded it shows the time with an hour back and on, a tab opens it halfway, a tap on its handle makes it larger or smaller again, a tap on the shown tab folds it.
                    While a label, great circle, triangle, buffer or sun path is placed the sheet folds so the globe is free to tap, a banner at the top cancels; while a line or polygon is drawn it has the buttons to undo and finish, while places are moved one that ends it.
                </P>
            </Section>

            <Section title="keyboard">
                <Terms rows={[
                    [<Key>h</Key>, 'show / hide this help'],
                    [<Key>esc</Key>, 'fold the panel while this help is shown, stop placing a label, great circle, triangle, buffer or sun path, or drawing, or moving the places of a drawn element, or picking a polygon for a tool, a place being dragged goes back first'],
                    [<><Key>enter</Key> <Key>backspace</Key></>, 'while a line or polygon is drawn: finish it / take its last place back'],
                    [<Key>shift</Key>, 'held while placing a label, great circle, triangle, the scale bar, the key of the tints, the compass rose, a ship or a creature, drawing or moving places: they do not snap'],
                    [<><Key>a</Key> <Key>d</Key></>, 'rotate a small step left / right'],
                    [<Key>p</Key>, 'save the current view as a single PNG (camera button in the header of the panel)'],
                ]} />
                <P>Shortcuts are ignored while typing into a field and while a sequence is rendering.</P>
                <P>A number typed into a field applies on <Key>enter</Key> or when leaving the field, kept within its range and rounded to its step; a slider next to it applies while it is dragged.</P>
            </Section>

            <Section title="view and style">
                <Terms rows={[
                    ['instant', 'the moment shown, in UTC ("now" sets the current time, the buttons below it move it by a day or an hour)'],
                    ['curvature', '0° shows a flat map, 180° the full globe; the surface stays at its place on screen when it changes (the camera is moved along, except where it is zoomed in so far that a part of the surface is behind it)'],
                    ['field of view', 'the camera\'s vertical field of view, 10° to 120° (40° at first): the globe keeps its size on screen, the camera moves back for a narrow view and closer for a wide one, so only the perspective changes: narrow like a long lens, from afar, the globe looks flatter and its far side larger, wide like a short lens, from close by, the near side bulges and the edges stretch; zoomed in close the ground in the middle keeps its size instead, and the camera never passes it; remembered in this browser, not part of a style; each key stores it, a key sets it as it was when the key was made (with the camera where it was), between keys it widens and narrows evenly, keys made before it was part of them have 40°'],
                    ['presets', '"globe" sets the curvature to 180°, "flat" to 0°, "above" the elevation to 90°, "40°" the field of view back to 40°'],
                    ['azimuth, elevation', 'camera angles around the globe: the azimuth around the vertical, the elevation is the camera\'s height above the scene\'s horizontal plane: 90° looking straight down, 0° level, -90° looking straight up; on the globe the horizontal plane is the ecliptic (the earth\'s axis leans by about 23.4°), on the flat disc it is the equator; neither is a geographic coordinate, the earth turns under the camera'],
                    ['center', 'crosshair button in the header of the panel: center the globe in the view, after moving it with right drag; a tilted flat disk is shifted until its outline is in the middle (its near half looks larger than its far half, so its center point then sits a little above the middle)'],
                    ['zoom full', 'button with the four corners, next to center: shows the whole globe or flat map again, centered and as large as fits into the frame of captures, seen from the same direction with the same field of view'],
                    ['motion', 'the switch: the earth turns under a resting sun, so on the globe its tilted axis only moves with the seasons; off: the globe rests with its axis tilted to the right, the sun and the terminator move around it, on the flat disc the shadow turns under the sun; like the display settings not stored in keys'],
                    ['readout', 'the switch "values under the pointer" (off at first, not on phones): next to the pointer over the globe its coordinates, the elevation (negative over the sea, where it is the depth of the seafloor): first "≈", rounded to 10 m, from the app\'s elevation image, whose pixels are about 7 km wide (high in valleys next to hills, low on peaks: Mount Everest about 6300 m); once the pointer rests on a place, to the meter from the terrain tiles on AWS Open Data (about 25 to 40 m per pixel on land; the depth of the sea from ETOPO1, about 1.8 km; from SRTM, GMTED, ETOPO1 and national models, made by Mapzen): the tile under the pointer is fetched from Amazon S3, which tells it which area is looked at; beyond 85° and offline the "≈" value stays, the local solar time (12:00 when the sun crosses the meridian there, not the time zone) and the sun\'s altitude with the phase of the day (day, civil, nautical or astronomical twilight, night); hidden while the view is dragged, while a place is picked and during a render, never in captured frames'],
                    ['title, subtitle', 'the title in the top left corner of screenshots and videos (or in the cartouche, see frame info) and the small line below it, empty shows none; "add keys" under "follow" in capture sets them to the path\'s name and "follow"'],
                    ['style', 'the row pinned below the style tab: the dropdown applies a style: the display settings (not the motion of the view tab), the look of the geodata (colors, opacities, widths, bands, dashes, names and their label field) and of the content (flights, labels, great circles, triangles, buffers, sun paths, eclipses, the levels of the wind and the layers of the clouds), and what is shown (the storms too, a style saved before they were part of it leaves them as they are): which layers, flights, labels, great circles, triangles, buffers and sun paths, and which eclipses; flights are matched by their file name, labels, great circles, triangles, buffers and sun paths are those placed in this browser; elements the style does not know (loaded or placed after it was saved) are shown, eclipses only where the style lists them; "satellite", "atlas", "physical" (colored by elevation, with its key), "vintage" (an old map in brown ink on parchment, with drawn mountains) and "slate" (reduced: plain land on dark water, the terrain to scale, no names, no weather) come with the app; "changed from" below once the globe no longer looks as the style says, ↻ applies it again; "save" updates the chosen saved style, for a built-in style it asks for a name; ⋯ saves under a new name (a saved style of that name is replaced), exports the current look as a file, imports a file (saved as a style and applied; a style file can also be dropped anywhere on the window) and deletes the chosen saved style; uploaded layers are matched by their file name, a style\'s look for a file that is not loaded is ignored; saved styles are remembered in this browser'],
                    ['day / night', 'display: the sun lights the day side, twilight darkens the ground towards the night side, where the city lights show, a solar eclipse darkens the ground under the moon\'s shadow; off: daylight everywhere, the globe lit evenly from the viewer\'s side like a globe on a desk, with a lamp above to the left, and glossy, reflecting a studio around it (the terminator and the atmosphere have their own switches)'],
                    ['terminator', 'display: the line between day and night, and fainter lines where civil, nautical and astronomical twilight end (the sun 6°, 12° and 18° below the horizon)'],
                    ['atmosphere', 'display: the glow of the air, a blue rim on the day side, a faint line at night; with a strong relief it reaches higher, so flights and the wind stay inside it'],
                    ['gloss', 'display: the varnish of a globe on a desk, with the reflections of lamps, only while day / night is off; off for a dull surface like paper, as in the style "vintage"'],
                    ['relief', 'display: how many times higher than in nature the terrain is drawn, from 0 (a smooth sphere at sea level) over 1 (to scale, hardly visible) to 15.5; coasts stay in place, layers, labels, great circles, triangles and eclipse paths on the ground follow it'],
                    ['shading', 'display: light and shadow on the slopes of the terrain, from 0 % (none) to 100 %, independent of the relief\'s height'],
                    ['wash', 'display: the color image washed out, less saturated and mixed towards the wash color (the swatch before the slider, white by default), from 0 % (as it is) to 100 % (faint), for a calmer base under the geodata: white gives a bright base, i.e. parchment an old atlas, a dark slate a dark one; polygon fills keep their colors; the atmosphere takes on the wash color as far as the wash goes, at its usual brightness'],
                    ['grain', 'display: the ground uneven like old paper, with blotches and a fine grain, from 0 % (even) to 100 % (rough); 20 % in the style "vintage", none at first in the others; it lies over the fills and the waterlines, not over the names and drawings, and stays as fine on screen from afar as close by'],
                    ['frame info', 'display: what is written over the scene and into screenshots and videos: "instruments" (title, time, the view\'s angles, curvature, field of view and the moon, see capture below) or "cartouche", the framed title of an old map: a plate in the lower left corner with the title, up to four lines, the subtitle, the date of a followed path, a line filling with ink as the video goes on, and the time, the moon in its phase on top, always as seen from the north, without the instruments; the cartouche in the style "vintage", the instruments at first in the others'],
                    ['tints', 'cartography: the ground colored by its elevation in steps, as in a physical atlas, on in the style "physical", off at first in the others; its strength goes up to 100 % (the colors alone): green lowlands, over yellow and brown to white above 5000 m, the sea in blues, darker the deeper; inland waters are blue, land below sea level has the color of the lowest land; from the app\'s elevation image (pixels of about 7 km, so peaks come out lower than they are); the ice of Antarctica and Greenland is white at any height, found in the satellite image, with the ice shelves on the sea; not affected by the wash, polygon fills lie over it, light, shading and night change the colors on the globe; the key of the tints lies on the globe and shows which color stands for which elevation'],
                    ['waterlines', 'cartography: fine lines along the coasts as on engraved maps, one after the other out to sea, 25, 60, 105, 160, 225 and 300 km from the coast, farther apart and fainter the farther out; on in the styles "atlas" and "vintage", off at first in the others; their page sets their opacity and their color, and whether they are drawn as lines or as hatching, as in "vintage" and on maps of the 16th and 17th century: short strokes along the parallels, from the coast out to sea, fewer and longer ones from afar, with a thin line along the coast itself, not along borders; seen from afar the lines closest to the coast are left out where they would run together; islands smaller than 400 km² and lakes smaller than 2000 km² have none'],
                    ['mountains', 'cartography: small drawn peaks and hills, as on old maps, where the ground rises by 450 m or more within about 45 km, so along the rims of high plateaus rather than on them, none on Antarctica; found in the app\'s elevation image; volcanoes stand among them, on Antarctica too, as single cones with a crater, smoking if they erupted since 1900 (the smoke moves in videos and while previewing keys, each at its own pace, by the time of the video; "motion" sets how fast, 0 % for still smoke), low and wide if they are shield volcanoes, only the higher and the more recently active ones where there is no room for all; the higher the larger, all upright towards the north; on in the style "vintage", off at first in the others; their size sets how many there is room for: at a smaller one more of them'],
                    ['ships and creatures', 'cartography: 3 ships and 13 sea creatures out of prints of the 16th century, with waves around them, which move in videos and while previewing keys ("motion" sets how fast, 0 % for still ones); on in the style "vintage", off at first in the others; hidden where the scale bar, the key of the tints or the compass rose lies on them, the rhumb lines pass behind them; 800 to 1500 km in size, all together, each one is moved, resized, given more or fewer waves or hidden in the content tab; from the Carta Marina of Olaus Magnus, Sebastian Münster and Abraham Ortelius, scans on Wikimedia Commons'],
                    ['axis', "display: on the globe the earth's axis (solid, blue-white, N and S at its ends, with the ecliptic ring, and dashed lines towards the sun, yellow, and the moon, grey), fading out towards the flat map, which shows the sun's daily path instead (dashed, yellow, with an arrow in the direction the sun moves) and the moon's track over a lunar day (dashed, grey, the past half day behind the moon and the next half day ahead, ending in an arrow opposite the moon)"],
                    ['the list', 'what is shown on the globe and how it looks, in four sections that fold: content (what is added in the content tab, all elements of a kind alike), cartography (scale bar, tints, waterlines, mountains, ships and creatures, compass rose, hour dial), weather and geodata; the eye of a row shows or hides it (for flights, labels, great circles, triangles, buffers, sun paths and eclipses all of them, for eclipses those shown once; greyed out while there are none), the arrow opens its page, ‹ goes back to the list; within the weather the arrow of wind and clouds unfolds their levels, each with its own eye and page; the eyes of weather, geodata, wind and clouds hide all that is in them, then show again what was shown before; flights: the line of route and marker, and their labels (shown, the length of the leader lines in pixels of the exported frame, the swatches of the text and the leader line, which takes the line\'s color by default), and each flight with its eye; labels: the length of the leader lines, the swatches, each label; great circles like flights; triangles like flights ("full great circles" also draws the great circles their sides lie on all around, as thin lines, "angles" shows or hides the angles and the excess and sets the size of their text, "fill" sets its opacity, 0 % for none, and its color, that of the sides until set, ↻ goes back to it; it looks the same by day and by night); buffers: the line of the rings, "the feature itself" with its line (a point is a dot six times as wide), "radii on the rings" with their text (the size is the largest, small rings get smaller letters), the label with the name like for flights, the "fill" as for triangles, the innermost step has its opacity and each further one outwards is fainter, an area the buffer was made from is a step too while "the feature itself" is on, unless "fainter from ring to ring" is off, and each buffer with its eye; sun paths: the line of the arc, of rise and set and towards the sun, "size" the distance of the arc from the place (500 to 3000 km), "angles shown" and "times shown" with the size of their text, the "fill" between rise and set as for triangles, the label with the name, and each sun path with its eye; eclipses like flights (also where the label attaches, in percent of the center line; which eclipses are shown is set in the content tab); under "wind" each level (its eye, "opacity" of the particles and their trails, "color" (the level\'s default until set, ↻ goes back to it), "count" the number of particles, "advance" how far they move per step, more gives longer trails and faster motion in videos; by default the main level is shown, white at 75 %, further levels not, grey at 25 % and fewer, so the jets stay in front); "storms" has an eye only; under "clouds" each layer (its eye, opacity, color by day); under "geodata" each layer (its eye, then its look, see geodata below)'],
                    ['wind', 'shown wherever wind was fetched for the instant, all fetched time ranges (NOAA GFS; the live version has the last 14 days and the hours ahead, fetched 4 times a day, the newest steps forecasts until their run is published; locally "npm run fetch:weather -- <from> <to>" fetches the wind of every level, the storms and the clouds at once, "npm run fetch:wind -- <from> <to>" the wind alone, from 2021 on), part of a style: particles moving with the wind at 250 hPa (about 10.5 km, where airliners cruise), at that height on the scale of the relief, so above the mountains (never below the flight routes), between the 3 hourly steps around the instant, faster ones brighter; the eye of "wind" under weather hides or shows it, unfolded the eye of each level, its look set there too; a still for each instant (the same each time), moving from frame to frame when rendering or previewing keys, the slower the less time passes per frame (faster than the real wind, slower than in a still, the trails as long)'],
                    ['clouds', 'shown wherever clouds were fetched for the instant (NOAA GFS, with the wind: the last 14 days on the live version, locally "npm run fetch:clouds -- <from> <to>"), a proof of concept: the cloud cover GFS gives in three layers, low (at about 1.5 km), middle (4.5 km) and high (9.5 km), the low clouds as four layers from 1 to 2.5 km and the middle ones as three from 4 to 5.2 km, the denser the cover the higher they reach, darker at their foot (derived from the cover, the model does not give the thickness; single layers on phones and tablets), in the style\'s color by day (by default the low ones white and the most opaque, the higher the fainter and the bluer) and a faint dark grey by night (lit everywhere without day and night), between the 3 hourly steps each layer moves with its level of the wind where it was fetched (low with 850 hPa, middle with 500 hPa, high with 250 hPa), so clouds drift rather than fade (clouds forming or dissolving still fade), else they only blend; in the style\'s weather "clouds" shows or hides each layer, sets its opacity where the sky is fully covered and its color by day'],
                    ['storms', 'shown or hidden by their eye under weather, between wind and clouds, part of a style, only where the wind was fetched with the reflectivity (fetched again by "npm run fetch:wind" where it is missing): storms as on a radar map, from the composite reflectivity GFS simulates (a model, not observed radar), fading in from 25 dBZ to fully shown at 35 dBZ (moderate to heavy rain, showers and thunderstorms, not the light rain and snow of fronts), green up to 40 dBZ, yellow, orange and red above, magenta for the strongest cells; the stronger the higher they reach, from about 2 km up to 9 km (lifted over high ground), as twelve layers (three on phones and tablets), best seen from the side with a high relief; the heights are derived from the strength, the model gives one value for the whole column; below the wind at 250 hPa and the flight routes, between the 3 hourly steps the cells move with the wind at 500 hPa (the level thunderstorms move with; with the 250 hPa wind where 500 hPa was not fetched) and blend, cells forming or dying still fade'],
                ]} />
                <P>The moon's phase is always shown on the right border of the captured area (on top of the cartouche where that is chosen as the frame info), also in screenshots and rendered frames; on the border it follows the polar angle of the view: at the top as seen from the north (waxing lit on the right) when looking down, turning on the way to the bottom, where it is seen from the south (lit on the left), on the cartouche it stays as seen from the north; in a lunar eclipse the earth's shadow moves across it, the half shadow faint, the full shadow dark.</P>
                <P>Keys store the instant, curvature, camera and field of view. Display settings are not part of keys, they apply to every rendered frame and are remembered in this browser.</P>
            </Section>

            <Section title="content">
                <P>
                    The content tab loads flights and geodata, places labels, great circles, triangles, buffers and sun paths, draws points, lines and polygons, shows eclipses, and removes them; how it looks, and which flights, labels, great circles, triangles, buffers, sun paths and layers are shown, is part of the style (the list of the style tab): all flights look the same, as do all labels, great circles, triangles, buffers, sun paths and eclipses.
                    Flights, great circles, triangles, buffers and sun paths are listed with a chevron that unfolds their details; one just dropped or placed unfolds at once. "follow in capture ›" (on flights, great circles and eclipses) opens the capture tab with that path chosen to follow.
                    Clicking an element on the globe shows it in the content tab (the pointer turns into a hand over it): a flight's marker or label, a label, the lines or labels of a great circle or triangle, the outline or label of a buffer, a solar eclipse's label.
                </P>
                <P>
                    Files are dropped anywhere on the window (a card in the middle tells what goes where while they are dragged over it), or chosen by "browse" in the content tab: flights and geodata go to the content tab, keyframes to the capture tab and a style to the style row; a .json is told apart by what it holds. Files are read in the browser, nothing is sent anywhere.
                    Flights: drop a KML flight track (.kml, or zipped as .kmz).
                    KML track logs as downloaded from FlightAware are supported.
                    Each flight is shown with its departure and arrival time.
                    The route follows the altitude in the track, on the scale of the terrain as the relief grows (like the wind and the clouds), so a flight at cruising altitude stays above the mountains; with little relief its climb and descent are exaggerated a little, so the route stays clear of the flat ground.
                    Flights are remembered in this browser, ✕ (unfolded) removes a flight and its keyframes. "go" sets the instant to the takeoff of the flight.
                </P>
                <Terms rows={[
                    ['label', 'the flight number and, smaller, its ground speed in knots (estimated from the track over 4 minutes, while airborne), connected to the marker by a leader line, so it moves along the route with the marker'],
                    ['px', 'length of the leader lines (in the style tab), in pixels of the exported frame; the lines point away from the surface, so they are shorter when seen from above'],
                ]} />
                <P>
                    Geodata: the countries, the oceans, the cities, the rivers, the contours and depth lines, the date line, the tropics and polar circles, the graticule and the mgrs grid come with the app; the oceans, seas, gulfs and the large lakes start without fill and outline, there for their names. These are in Latin in the style "vintage", as on old maps (Mare Germanicum is the North Sea, Pontus Euxinus the Black Sea); seas, bays and lakes that were named later have newly formed names. The tropics, the polar circles and the date line are in Latin there too. Every style can have them: "field" under names, "latin" or "name". Layers are listed by their kind of geometry, points first, then lines, then polygons; a layer higher in the list is drawn over those below it.
                    The countries are outlines at first (their fill starts at 0 %). Their field "mapcolor" (1 to 6) never has the same value in two neighbouring countries: color by it with a categorical scheme (i.e. pastel), with a fill and a band, for a political map.
                    The contours (200, 500, 1000, 2000, 3000 and 5000 m) and the depth lines (200, 2000, 4000 and 6000 m) run where the tints change their color, with their meters on the lines where there is room; they are shown in the style "physical" and off in the others at first. They are traced from the app's elevation image, whose pixels are about 7 km wide, and softened a little; loops shorter than 300 km are left out. Color them by their field "elevation" to tell the levels apart.
                    The graticule's lines have a "type", 15° or 5°, and are colored by it, so each type can get its own color; it stays at sea level, over the clouds. Its lines are named by their latitude or longitude (30°N, 45°E, the Equator, 0° for the prime meridian); with names turned on, the meridians are named on the equator and the parallels every 90° from the prime meridian, so a column of them is in every view; the 15° lines are named first, the 5° lines where there is room.
                    The mgrs grid (military grid reference system, off at first) is made for the view: as it moves, the grid is rebuilt for what is on screen, at the finest level whose cells are large enough to see (at least 40 px) and not too many: the grid zones (6° by 8°, i.e. 33U, the polar caps as A, B, Y and Z), the 100 km squares (i.e. XP) or the 10 km squares (i.e. 47, the digits of the easting and northing); beyond 84°N and 80°S the squares are those of the polar stereographic grid (UPS), a square grid around each pole, west of 0° / 180° in Y (north) and A (south), east of it in Z and B, i.e. ZAH at the north pole; the names of the few squares right at a pole are left out, they would wrap around it; every cell is named, the letters scaled to its level (the size is that of the grid zones' names); the field "mgrs" holds a cell's full reference (i.e. 33UXP47). The squares are clipped to their grid zone, with the exceptions around Norway and Svalbard. White lines hardly show on the ice of Antarctica in daylight: give the layer a darker outline there.
                    The tropics lie at the tilt of the earth's axis (about 23.44°, taken for the day the app is opened), the polar circles at 90° less that; the sun stands overhead at noon somewhere between the tropics only, and within the polar circles there is at least one day a year when it does not set, and one when it does not rise. They are dashed, colored by their "type", tropic or polar circle, and can be named by a label (+ in labels).
                    The date line is where the date changes, west of it it is a day later than east of it. It follows the 180° meridian but for its zigzags: around the east of Siberia, the Aleutians, Kiribati, Samoa and Tonga; no treaty fixes it, it follows from the time each country keeps. It is shown in the styles "atlas" and "physical" and off in the others at first.
                    Further layers: drop a GeoJSON file (.geojson or .json, up to 2 MB, longitude / latitude in WGS84).
                    Points, lines and polygons are drawn on the terrain, polygons outlined in a lighter shade of their color; in the sea they lie on the seafloor and are dimmed by the depth of the water. Polygon fills are painted onto the ground itself, so they are lit, shaded and shadowed like it and fade into the night with it.
                    Layers are remembered in this browser; dropped layers are listed under "geodata files" in the content tab, "style ›" opens their look in the style tab, ✕ removes one. Whether a layer is shown and how it looks is set in the style tab, under geodata, where ↻ sets a built-in layer back to its default look:
                </P>
                <Terms rows={[
                    ['symbol', '"by": a single symbol, or a field: every distinct value of the field gets a color from the scheme; the swatch after it opens the base symbol, each value\'s swatch its own symbol (a value can set any property, highlighted, ↻ takes it from the base symbol again)'],
                    ['scheme', 'categorical schemes give distinct colors in turn; continuous ramps (viridis, magma, ...) run from the lowest to the highest value, numbers by their value, text in order; "reverse" runs a ramp the other way'],
                    ['cyclic', 'ramps that end in the color they start with (hue-wheel, dusk), for values that wrap around like time zones or directions; with a numeric field, "period" sets the values one turn covers (24 for time zones in hours), so UTC-12 and UTC+12 get the same color at the date line'],
                    ['names', '"field": the field a new label (+ in labels) takes the name of a feature from, "none" leaves the layer out; "on the ground" shows these names on the ground, like printed on a globe, and the swatch sets their font (a serif like on a printed globe, the old typeface IM Fell English, from types of the 17th century, the one of the style "vintage", or B612 Mono, the font of the frame info; bold letters of the old typeface are only thickened), style (plain, italic, bold or bold italic; lines start in italics, points and polygons plain), color, opacity and size (the height of the letters in km): points are named beside the point, on the first free side of it; lines above the line (the swatch\'s offset, in letter heights, moves them: 0 on the line, negative below it; the graticule\'s are on their lines; a line leaves a gap under a name on it, as do the outlines of polygons under their names), along a smoothed stretch of it that bends little, over the sea where it can, by the elevation of the terrain (i.e. the circles of latitude), names longer than the line are left out; polygons in capitals along the parallel through a point deep inside the largest polygon, larger polygons get larger letters (the size is that of the largest), names may reach into the water beside their polygon (up to the next coast, at most as far as the polygon is wide), over land a name is no wider than its polygon, it gets smaller to fit, names that would get too small are left out, where a name placed before is in the way the name moves to another place well inside its polygon, or gets smaller; the names of all layers are placed together, the names of large areas (250 000 km² and more, about the size of Germany or Japan) first, then a layer higher in the list first, within a layer by the rank, else points in their order and longer lines first, larger polygons first, names that would overlap one placed before are left out, unless the few names of points and lines in the way can move to other places of theirs (the names of areas stay where they are)'],
                    ['rank', 'for points and lines, the numeric field that decides which names go first where they would overlap, ↓ the highest values first (i.e. the population of cities), ↑ the lowest first (i.e. the scale rank of rivers); none: points in their order, the longer lines first'],
                    ['marker', 'opacity of points in %, their diameter in pixels'],
                    ['line', 'opacity of lines and polygon outlines in %, their width in pixels; "dashed" draws them in dashes of about 55 km with gaps of about 35 km on the ground'],
                    ['fill', 'opacity of polygon fills in %'],
                    ['band', 'a band along the inside of polygon borders, as on a political globe: its opacity at the border in %, fading into the fill over its width in km (0 km for none); near the poles it is stretched east to west so it keeps its width on the ground'],
                    ['opacity', 'of the whole layer, over the opacities of its symbols'],
                ]} />
                <P>
                    Snapping: while labels, great circles, triangles, sun paths, drawings, the scale bar, the key of the tints, the compass rose, ships and creatures are placed, the places snap to what is shown close to the pointer, of the layers, great circles, triangles and buffers: to "points", "vertices" of lines and outlines, and "crossings" of two lines, i.e. on the graticule, whichever is closest, else to the closest place along one of the "lines"; the chips under "snap to" switch each on or off for all of them. With a mouse a mark shows what a click would take: a circle for a point, a square for a vertex, a cross for a crossing, a triangle for a line. Hold shift to place freely. The feature and the radii of a buffer do not snap.
                </P>
                <P>
                    Labels: "+ place a label", then click on the globe to place a label there (dragging still turns the view, esc or the button again cancels). The layers are searched from the top of the list down, among those with a label field: the first point or line within 6 pixels of the click, or polygon containing it, names the label, and hovering shows that name first. The label goes onto a named point or line also with snapping switched off, unless shift is held.
                    Without a name the text starts as the coordinates; type into its field in the list to replace it.
                    ✕ removes it.
                    Whether labels are shown, the length of the leader lines and the text of the labels are set in the style tab: the font (B612 Mono, the font of the frame info, by default, or one of the two serifs of the names on the ground), style (plain, italic, bold or bold italic), color, opacity, size and halo.
                    Labels are remembered in this browser.
                </P>
                <P>
                    Great circles: "+ place a great circle", then click its start and its end on the globe, both found like labels (esc or the button again cancels); with a mouse a dashed line runs from the start to the pointer. The short way between them is drawn like a flight route, the rest of the circle as a thin line in the same color, both on the ground, and each end gets a label.
                    "from" and "to" (unfolded) change the texts of the labels, ✕ removes it and its keyframes.
                    Great circles are remembered in this browser.
                </P>
                <P>
                    Triangles: "+ place a triangle", then click its three corners on the globe, found like labels (esc or the button again cancels); with a mouse dashed lines show the sides to the pointer, also for the next corners of a strip. Its sides are the short ways along the great circles through the corners, so it is a spherical triangle: its angles add up to more than 180°, and what they have more is the spherical excess.
                    The excess is proportional to the area (about 1.41° per million km²): it is 90° for an eighth of the earth, with three right angles, and only seconds of arc for a triangle of a few hundred km². Each corner is marked with an arc and its angle, the middle with the excess, they fade out where there is no room for them on screen (zoomed far out); a corner shared by triangles gets its label once; unfolded in the content tab are the angles, the lengths of the sides, the sum of the angles, the excess and the area, all on a sphere of 6371 km.
                    The numbers are those on the globe whatever the curvature shown: on the flat map the sides bend and the drawn angles no longer match them.
                    The three corners must not lie on one great circle. The fields next to A, B and C change the texts of the labels, ✕ removes the triangle.
                    "+ add a corner" (unfolded) grows it into a strip: every further click adds a corner (D, E ...) and a triangle, joined to the side that gives the best angles without overlapping the strip (the cursor tells which), until esc or the button stops it; the ✕ at the last corner takes it back.
                    A strip shows how surveyors found the size of the earth: one length is measured, the baseline AB (drawn wider), all others follow from the angles, as each triangle shares a side with another one. "radius by excess" is the square root of the area divided by the excess, "radius by arc" (from two triangles on) the length of the arc from the middle of the first to the middle of the last triangle divided by the angle the verticals turn by between its ends, which is measured by the stars (along a meridian it is the difference of the latitudes).
                    "arc through the strip" draws this arc, with both ways to the radius written as formulas on top of the vertical at its end (the angles count in radians there, 1° is π / 180), "verticals to the center" the verticals at its ends, through the earth to its center with the angle between them, best seen from the side; these fade out towards the flat map, where the numbers no longer match the surface shown. No radius goes into either, but as the angles are exact ones of a sphere of 6371 km, both find it again, from one triangle as well as from many. Triangles are remembered in this browser.
                </P>
                <P>
                    Buffers: "+ place a buffer", then click a feature on the globe, found like for a label among the visible layers with a label field (hovering shows its name), then a place at the distance the buffer reaches to, for a country or another area also inside of it, for a ring at this distance from its border with a negative radius; with a mouse a dashed outline shows the buffer through the pointer and its radius, rounded (esc or the button again cancels). The outline is everywhere at this distance from the feature, measured on the ground, on a sphere of 6371 km: around a city it is a circle, around a country or a river it follows its shape, also over the poles and the date line.
                    A country is taken with all of its islands, a river with all pieces of its name that join end to end. The buffer keeps the shape of its feature, also when the layer is removed or hidden. The name (unfolded) can be changed, ✕ in its row removes the buffer; it is shown in a label on the feature, which is drawn too: a dot for a point, a line, the outline of a country.
                    A buffer can have several rings, one inside of the other: "+ add a radius" (unfolded), then every click on the globe adds a ring at its distance, until esc or the button stops it; or type a radius in km into the empty field, a negative one for a ring inside of an area. The other fields change the radius of a ring, their ✕ removes it, one always stays. Each ring has its radius written along its line, next to where the first one was clicked, or where there is room for it. Buffers are remembered in this browser.
                </P>
                <P>
                    Sun paths: "+ place a sun path", then click a place on the globe, found and snapped to like a label (esc or the button again cancels). An arc shows the course of the sun over the place, from sunrise over its highest place to sunset, as if it moved on a dome around the place. Straight lines along the horizon of the place, which leaves the ground as the earth curves away below it, lead to where it rises and sets, tinted between them (over mountains, and on the flat map, they stay on the ground), and while the sun is up a straight line points to where it is seen, a dot on the arc. With the time the dot moves along the arc; while the sun is down the whole sun path is fainter, fading through civil twilight.
                    "az" is the azimuth, the direction from north, clockwise (90° is east), "alt" the altitude above the horizon, times are in UTC. Near one of the other places the numbers of the sun take the place of its numbers. The directions are true at the place at any curvature, on the flat map too, measured against the meridian there.
                    The day is the one at the place, from midnight to midnight by the sun, so a sunset follows its sunrise wherever the place is; its parts may lie on two dates in UTC. Within the polar circles the arc can be a full circle ("sun does not set") or missing ("sun does not rise").
                    Sunrise and sunset are when the upper edge of the sun is on the horizon, as it is seen through the air, its center 0.83° below it (0.57° by the bending of the light in the air, 0.27° half the width of the sun), so "alt", which is that of the center without the air, is −0.8° then, seen from sea level without mountains. The terminator is where the center is on the horizon, so the sun rises some minutes before the terminator passes and sets some minutes after, more of them near the poles.
                    Unfolded, each has its name, the times and angles, "go" sets the instant to one of them. Sun paths are remembered in this browser.
                </P>
                <P>
                    Scale bar: it lies on the ground, like printed on a globe, at first in the south pacific, and turns and bends with it. It is shown in the styles atlas, physical and vintage, in the others once switched on. "move the scale bar", then click on the globe where its middle goes.
                    It runs along the parallel through its middle, like the lines of the graticule, and its length is measured along it, so it is true at any latitude (a long one stays some way off the poles, where the parallels get too short for it), on the flat map too, where it is stretched as the ground around it: compare it with what is close to it, towards the edge of the globe everything looks shorter.
                    Whether it is shown, its length (1000 to 3000 km), its color, its opacity and the font of its numbers are set in the style tab, under cartography; its place is remembered in this browser.
                </P>
                <P>
                    Key of the tints: while the ground is colored by its elevation ("tints" in the style tab), a column of boxes on the ground shows the colors, the deepest sea at its foot, with the elevation in meters where two of them meet. It lies on the globe like the scale bar, at first next to it in the south pacific: "move the key of the tints", then click where the top right corner of its topmost box goes. Whether it is shown, its length from its foot to its top (1500 to 2500 km), its opacity and the color and font of its numbers are set on the page of the tints; hiding the tints hides it too; its boxes have the colors by day, without the light and the shading of the ground.
                </P>
                <P>
                    Hour dial: a ring of 24 hours around the north pole, as on old globes. Its 12, with a small sun, always points to where the sun is highest, while the earth turns below it: follow the meridian of a place to the ring and read the solar time there, the one the readout shows, not that of the time zone. It has a tick every 10 minutes. It is shown in the styles atlas and vintage, in the others once switched on; its diameter (1000 to 2000 km), color, opacity and font are set in the style tab, under cartography.
                </P>
                <P>
                    Compass rose: printed on the ground as on old charts, shown in the styles atlas and vintage, in the others once switched on, at first in the Pacific on the equator. "move the compass rose", then click where its middle goes. Its ring has a tick every 5°. The lily points north.
                    The lines from its points are rhumb lines: whoever sails along one keeps the same course by the compass (true north, not magnetic). To the east and west they follow the parallel, to the north and south the meridian, all others wind towards a pole; they are straight on a Mercator map, but longer than the great circle between two places. They are drawn over the sea only and end shortly before the poles; "lines go" in the style tab sets how far: "to the next land" ends each one in the water, shortly before the first land it meets, with a distance from the middle of the rose they go on behind the land.
                    Whether it is shown, the diameter of its ring, its color, its font, its opacity and that of the lines (0 % for none) are set there too; its place is remembered in this browser.
                </P>
                <P>
                    Ships and creatures: while they are shown (style tab, under cartography, on in vintage), a click on one on the globe opens it in the content tab, "go to" in the list turns the globe to it (zoomed in close, it steps back until all of it is in the view); the scale bar, the key of the tints and the compass rose have this button too. "move it", then click where its middle goes; with a mouse a dashed line runs from where it is to the pointer, as for the other three; "size" makes it smaller or larger than the others (50 to 200 % of the size it has at first), the eye hides it, "reset" puts it back to its first place, size and waves, "reset all", once more than one was changed, all of them.
                    The waves are drawn anew for each place: they follow the parallels, end at the coasts and go all around a drawing close to a pole. They are of the same size by a small and a large one. How many there are is set for each drawing by "waves", below its size: 0 % for none, 50 % at first, with more the gaps between them fill and they reach further out, but close to a pole only the gaps fill, so the hour dial stays readable. In rendered videos, and while the preview slider of the capture tab is moved, the crests run along and the strokes go up and down a little; otherwise they stand still. How fast is set by "motion" on the page "ships and creatures" of the style tab, it goes by the time of the video, not by the time shown.
                    A drawing can be put on land or on another one; where the scale bar, the key of the tints or the compass rose lies on it, it is hidden. The places, sizes and waves are remembered in this browser, they are not part of a style.
                </P>
                <P>
                    Drawings: "+ point", "+ line" or "+ polygon", then click the places on the globe. Points are placed one after the other until esc. A line or polygon is finished with enter, "finish" or a click on its last place, a polygon also with a click on its first one; backspace or "undo" takes the last place back, esc cancels. A drag still turns the globe.
                    "edges" sets how the sides run, for new elements and (unfolded) for each one: "shortest path" along great circles, "along the grid" straight in longitude and latitude, i.e. along a parallel between two places on it.
                </P>
                <P>
                    A click on a drawn point, line or outline on the globe opens it in this list, the inside of a polygon does not count. "move places" (unfolded) puts a dot on each of its places: drag one to another place, it snaps like while drawing; a drag elsewhere still turns the globe. Esc while dragging takes the place back, else it ends the moving, as does the button. Places that lie on each other, i.e. the ends of a closed line, move together.
                </P>
                <P>
                    Every element is in a group, "points", "lines" or "polygons" at first. "draw into" names the group new elements go to, the field "group" (unfolded) moves an element to another one: its list has the groups of the same kind, a new name makes a new group, with the look of the group the element comes from, a group without elements is gone. Points, lines and polygons are in groups of their own, also under the same name.
                    Each group is a layer under geodata in the style tab ("style ›"), with its own colors, names on the ground and eye. "rename" gives the whole group another name; the name of another group joins the two, with the look of that one. A saved style knows a group by its name. The arrow next to "rename" downloads the group as a GeoJSON file for other programs, with the great circles in short steps and cut at the antimeridian; here it can be added again as a file, not as drawn elements. Labels and buffers can be placed on drawn elements like on those of other layers. Drawings are remembered in this browser.
                </P>
                <P>
                    Tools: the tools tab makes a new polygon of two others. Pick polygon A, then B: click the button, then the polygon on the globe, a country or another polygon of a visible layer, a buffer (everything within its radius), a triangle or a drawing; the pointer shows its name and how many more lie there, and the field next to A or B changes to one of these. A dashed line shows what is picked. "intersect" makes what both have in common, i.e. the part of a buffer inside of a country, "union" both together, "difference" A without B ("swap" for the other way around).
                    A and B are empty again after that, they stay if there is no result, i.e. where the two have nothing in common. The result goes to the drawings, into the group under "result into", and is styled, renamed, downloaded and removed there, or used in the tools again. It is a copy: it stays as it is when A or B is changed or removed, and its places can not be moved. Hidden polygons can not be picked.
                </P>
                <P>
                    Eclipses: the list under "eclipses" (it unfolds) holds the total and annular solar eclipses and the lunar eclipses from 3 years ago to 7 years ahead, and any shown before; the eye shows one (its path is built then), "go" sets the instant to its greatest eclipse, "follow ›" shows it and chooses it to follow in capture, ✕ forgets it and removes its keyframes. How they look is set in the style tab.
                    A solar eclipse shows its path: the center line, the thinner limits of totality or annularity, and, while it is under way, the outline of the moon's full shadow on the ground and, fainter, of its half shadow, inside which the eclipse is seen partial, with lines where the moon covers 0.2, 0.4, 0.6 and 0.8 of the sun's diameter (the eclipse's magnitude, as on NASA's maps), fainter towards the outer edge. The ground darkens where the moon covers the sun, at any instant, also for eclipses not shown: slightly in a partial eclipse, fading in towards the path, about as dark as late dusk under the full shadow, where the night lights come up; the glow of the air above it dims alike.
                    A lunar eclipse shows the track of the place where the moon stands overhead from its start to its end; the eclipse is seen around it, on the night side. The earth's shadow on the moon shows in the moon graphic.
                    Eclipses are drawn in orange by default. Eclipses shown once are remembered in this browser.
                    Wind: only where wind was fetched (the last 14 days on the live version, see "wind" under view and style), each level shown by its eye under weather › wind; its time ranges are those of all levels together (further levels: {'"npm run fetch:wind -- <from> <to> --level 850"'}, about 1.5 km, the winds below the jets: trade winds, monsoons, the spirals of lows). The particles of a level are fully opaque at its strong winds, 50 m/s at 250 hPa, 17 m/s at 850 hPa. Which levels are shown is remembered in this browser, and is part of a style.
                </P>
            </Section>

            <Section title="capture">
                <Terms rows={[
                    ['camera', 'save the current view as a single PNG [p], in the header of the panel'],
                    ['from the view', 'store the instant, curvature and camera of the view tab as a key, 60 frames to the next one'],
                    ['follow a path', 'add keys that follow a flight, a great circle or an eclipse, 30 frames between them'],
                    ['↓ frames', 'number of frames from a key to the next one, with its seconds and the simulated minutes per frame'],
                    ['total', 'frames of the whole animation, changing it scales all the frames between keys proportionally'],
                    ['smooth / stop', 'pass through a key, or slow down and stop at it'],
                    ['go', 'jump to a key (its time and azimuth are shown on it)'],
                    ['⋯', 'export or import the keys as a JSON file (a keyframes file can also be dropped anywhere on the window, its keys replace the current ones), or remove all of them'],
                ]} />
                <P>
                    With a flight or a great circle loaded or placed, or an eclipse shown once, choose it under "follow a path" (or use "follow in capture" on it in the content tab), set the number of keys, then "add keys" appends keys spread evenly along it.
                    The camera can follow from behind, follow it with north up, or keep the current view; when following, "distance" sets its distance, "tilt" its angle from straight down and "side" moves the view's center that many degrees away from what is followed, at right angles to its direction (positive to the right).
                    A great circle has no times of its own: its keys stay at the current instant and only the camera moves along it.
                    A lunar eclipse has nothing on the ground to follow: its keys keep the current view and only move the time from the start to the end of the eclipse.
                </P>
                <P>
                    The preview slider below the tab steps through the animation (◂ ▸ by one frame).
                    "render" creates the animation, the output is chosen next to the render button:
                </P>
                <Terms rows={[
                    ['mp4 video', 'encoded in the browser, downloads as one file (globe_<date-time>.mp4) once complete, no other software needed; by the browser\'s software encoder where it has one ("software" in the progress), hardware encoders made damaged blocks now and then'],
                    ['png frames', 'every frame downloads as its own image (globe_<date-time>_0000.png, ...), for the highest quality or further editing; the browser may ask once whether to allow multiple downloads'],
                ]} />
                <P>
                    Exported images and videos show the entered title and subtitle, if any (while a key follows a path, i.e. a flight, the title with its date of departure), the time, a progress bar under the title (how far the current frame, or else the current time, is through its keys),
                    and instruments for the view: the elevation on a scale along the moon's track (90 looking straight down, 0 level, -90 looking straight up), below it the azimuth on a dial (an arc from 0° at the top to the current value), the curvature as a profile of the surface (a straight line when flat, a circle as a globe), its value above it and FLAT or GLOBE inside the circle, and right of it the field of view as the globe from the side with the camera next to it: the wider the view, the closer the camera and the less of the globe it sees (the solid part), drawn for a globe that fills the view, its value above it.
                    With the cartouche as the frame info (style tab, display) title, time, progress and moon are in the cartouche and there are no instruments.
                    The dashed capture frame marks the area that ends up in exported images and videos, in the size chosen at the top of the capture tab: 16:10 (1280 × 800), 16:9 (1920 × 1080), 1:1 (1080 × 1080) or 9:16 upright (1080 × 1920). The overlay inside it previews them: the full height of a wide screen, cropped at the sides, a band across the full width of a narrow one (a phone held upright), cropped above and below; the field of view applies to the frame's shorter side, so the globe is whole in an upright frame too and keys show the same in the frame on any screen.
                </P>
                <P>PNG frames can be joined into a video with ffmpeg. After a render, the capture tab shows the command for its files with a copy button, for example:</P>
                <pre style={{ margin: '4px 0', padding: '6px 8px', backgroundColor: 'rgba(255, 255, 255, 0.06)', borderRadius: '2px', whiteSpace: 'pre-wrap', wordBreak: 'break-all' }}>
                    ffmpeg -framerate 30 -i globe_20261205-153000_%04d.png -c:v libx264 -pix_fmt yuv420p globe_20261205-153000.mp4
                </pre>
            </Section>

            <Section title="more">
                <P>
                    Source code and data sources:{' '}
                    <a href="https://github.com/deprojected/globe" target="_blank" rel="noreferrer" style={{ color: ACCENT }}>github.com/deprojected/globe</a>
                </P>
            </Section>

            <Section title="reset">
                <P>
                    Layers, display settings, keyframes and flights are kept in this browser only.
                    A reset removes all of them and starts over like a first visit.
                </P>
                {resetConfirm ? (
                    <div style={{ margin: '8px 0', padding: '8px 12px 12px 12px', border: '1px solid rgba(230, 116, 74, 0.6)', borderRadius: '10px' }}>
                        <P>Remove all flights, keyframes and settings? Export the keyframes first to keep them. This can not be undone.</P>
                        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '8px' }}>
                            <Button onClick={() => setResetConfirm(false)}>cancel</Button>
                            <Button sx={{ borderColor: WARNING_COLOR, color: WARNING_COLOR }} onClick={reset}>reset and reload</Button>
                        </div>
                    </div>
                ) : (
                    <Button sx={{ mt: 1 }} onClick={() => setResetConfirm(true)}>reset app …</Button>
                )}
            </Section>

        </div>
    );

}

export default HelpComponent;
