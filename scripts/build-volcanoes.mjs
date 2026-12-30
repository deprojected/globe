/**
 * makes the places of the volcanoes drawn among the mountain signs (see MountainUtil) from the volcano locations of noaa ncei (doi:10.7289/V5JW8BSH, compiled from the global volcanism program of the smithsonian), downloaded by the script
 * only what stands there as a single mountain: no submarine ones, no fields, maars and fissures, none whose nature is not known
 * writes public/images/volcanoes.json: [lon, lat, meters above the sea, 1 if it erupted since 1900, 1 if it is a shield], those to be drawn first at the front: the high ones and those that erupted lately
 *
 * usage: node scripts/build-volcanoes.mjs
 *
 * @author deprojected
 * @since 30.12.2026
 */
import { writeFileSync } from 'node:fs';

const URL_VOLCANOES = 'https://www.ngdc.noaa.gov/hazel/hazard-service/api/v1/volcanolocs';
const TARGET = new URL('../public/images/volcanoes.json', import.meta.url);

const MOUNTAINS = /strato|shield|cone|caldera|complex|compound|somma|dome|subglacial/i;
const NO_MOUNTAINS = /submarine|field/i;
/**
 * an eruption in this period counts like so many meters more, so vesuvius and krakatau come before higher ones hardly anybody knows
 * D1 since 1964, D2 since 1900, D3 19th, D4 18th, D5 16th and 17th century, D6 since the year 1, D7 before
 */
const BONUS_M = { D1: 2000, D2: 2000, D3: 1500, D4: 1500, D5: 1000, D6: 500 };

/**
 * where the periods are out of date or wrong, by the last eruption the global volcanism program lists: erupted since 1900, and not
 */
const ERUPTED = ['Huila', 'Misti', 'Puyehue', 'Turrialba', 'Sinabung', 'Nabro', 'Kambalny', 'Krasheninnikov', 'Changbaishan', 'Fourpeaked', 'Anatahan', 'Hierro', 'Reykjanes', 'Zavodovski', 'Saunders', 'Hayli Gubbi', 'Dabbahu', 'Alu-Dalafilla', 'Tair', 'Zubair', 'Ambang', 'Hakoneyama', 'Nikko-Shiranesan', 'Reclus', 'Kadovar', 'Batu Tara', 'Tara, Batu'];
const NOT_ERUPTED = ['Coropuna', 'Pular', 'Putana', 'Tutupaca', 'Dhamar', 'Karpinsky', 'Kronotsky', 'Kupreanof', 'Mageik', 'Iliamna', 'Pinta', 'Esjufjoll', 'Mayotte', 'Tafahi', 'Bakening'];

const items = [];
for (let page = 1, pages = 1; page <= pages; page++) {
    const response = await fetch(`${URL_VOLCANOES}?itemsPerPage=200&page=${page}`);
    if (!response.ok) {
        throw new Error(`the volcanoes could not be downloaded: ${response.status}`);
    }
    const body = await response.json();
    pages = body.totalPages;
    items.push(...body.items);
}

const isIn = (names, { name }) => names.some(start => name.startsWith(start));
items.forEach(item => {
    if (isIn(ERUPTED, item)) {
        item.timeErupt = 'D1';
    } else if (isIn(NOT_ERUPTED, item)) {
        item.timeErupt = 'U';
    }
});

const toScore = ({ elevation, timeErupt }) => elevation + (BONUS_M[timeErupt] ?? 0);
const round = deg => Math.round(deg * 100) / 100;

// some are listed twice, under an old and a new number
const places = new Set();
const volcanoes = items
    .filter(({ morphology = '', elevation, longitude, latitude }) => MOUNTAINS.test(morphology) && !NO_MOUNTAINS.test(morphology) && elevation > 0 && Number.isFinite(longitude) && Number.isFinite(latitude))
    .sort((a, b) => toScore(b) - toScore(a))
    .map(({ longitude, latitude, elevation, morphology, timeErupt }) => [round(longitude), round(latitude), Math.round(elevation), ['D1', 'D2'].includes(timeErupt) ? 1 : 0, /shield/i.test(morphology) ? 1 : 0])
    .filter(([lon, lat]) => !places.has(`${lon} ${lat}`) && places.add(`${lon} ${lat}`));

const text = JSON.stringify(volcanoes);
writeFileSync(TARGET, text);
console.log(`${volcanoes.length} volcanoes of ${items.length}, ${volcanoes.filter(v => v[3]).length} active, ${volcanoes.filter(v => v[4]).length} shields, ${Math.round(text.length / 1024)} KB`);
