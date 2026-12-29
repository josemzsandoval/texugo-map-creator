import { validateStyleMin } from '@maplibre/maplibre-gl-style-spec';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { compileStyle } from '@/document/compile';
import { validateDocument } from '@/document/validate';
import { useComposer } from '@/features/composer/composerSlice';
import type { GeoCollection } from '@/map/types';
import { makeDbf, makeShp, zip } from '@/test/shapefile';

import { positionColumns } from './csv';
import { encodingOf, readDbf } from './dbf';
import { formatOfUrl } from './formats';
import { vectorFromFile, vectorFromUrl, type VectorResult } from './index';
import { QuestionError, type Answers } from './model';
import { columnReader } from './text';

const file = (data: string | Uint8Array, name: string) => new File([data as BlobPart], name);
const dataOf = (r: VectorResult) => (r.added.source as unknown as { data: GeoCollection }).data;
const add = async (data: string | Uint8Array, name: string, answers?: Answers) => {
  const r = await vectorFromFile(file(data, name), answers);
  const { features } = dataOf(r);
  return { ...r, features, properties: features.map((f) => f.properties) };
};
const latin1 = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0));

const UTM29 =
  'PROJCS["ETRS_1989_UTM_Zone_29N",GEOGCS["GCS_ETRS_1989",DATUM["D_ETRS_1989",SPHEROID["GRS_1980",6378137.0,298.257222101]],PRIMEM["Greenwich",0.0],UNIT["Degree",0.0174532925199433]],PROJECTION["Transverse_Mercator"],PARAMETER["False_Easting",500000.0],PARAMETER["False_Northing",0.0],PARAMETER["Central_Meridian",-9.0],PARAMETER["Scale_Factor",0.9996],PARAMETER["Latitude_Of_Origin",0.0],UNIT["Meter",1.0]]';
const OLD = UTM29.replace('D_ETRS_1989', 'D_Hungarian_1972').replace(
  '"GRS_1980",6378137.0,298.257222101',
  '"International_1924",6378388.0,297.0',
);

describe('formats', () => {
  it.each([
    ['https://a.test/x.CSV', 'csv'],
    ['https://a.test/x.zip?token=1', 'shapefile'],
    ['https://a.test/x.kmz', 'kml'],
    ['https://a.test/x.geojson', 'geojson'],
    ['https://a.test/pub?output=csv', 'csv'],
    ['https://a.test/wfs?outputFormat=SHAPE-ZIP', 'shapefile'],
    ['https://a.test/q?f=geojson', 'geojson'],
    ['https://a.test/wfs?outputFormat=application/json', 'geojson'],
    ['https://a.test/data', null],
    ['https://a.test/x.constructor', null],
  ])('%s is %s', (url, format) => expect(formatOfUrl(url)).toBe(format));
});

describe('columns', () => {
  it('reads numbers only when the whole column is numbers', () => {
    expect(columnReader(['1', '', '-2.5', '3e2'])('-2.5')).toBe(-2.5);
    expect(columnReader(['1', 'n/a'])('1')).toBe('1');
  });
  it('keeps codes as text', () => {
    expect(columnReader(['08001', '28001'])('28001')).toBe('28001');
    expect(columnReader(['12345678901234567'])('12345678901234567')).toBe('12345678901234567');
    expect(columnReader(['0', '0.5'])('0.5')).toBe(0.5);
  });
  it('reads decimal commas only where they can be', () => {
    expect(columnReader(['1.234,5', '7'], true)('1.234,5')).toBe(1234.5);
    expect(columnReader(['1,234'])('1,234')).toBe('1,234');
  });
  it('finds the position by name, in several languages', () => {
    expect(positionColumns(['id', 'Longitud', 'Latitud'])).toEqual({
      lon: 'Longitud',
      lat: 'Latitud',
    });
    expect(positionColumns(['x', 'y', 'lon', 'lat'])).toEqual({ lon: 'lon', lat: 'lat' });
    expect(positionColumns(['lon', 'y'])).toBeNull();
  });
});

describe('CSV', () => {
  it('makes points with typed attributes', async () => {
    const r = await add(
      'name,cp,pop,lat,lon\n"Lisboa, PT",01000,545000,38.7223,-9.1393\nPorto,04000,,41.15,-8.61\n',
      'cities.csv',
    );
    expect(r.features[0]).toEqual({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [-9.1393, 38.7223] },
      properties: { name: 'Lisboa, PT', cp: '01000', pop: 545000 },
    });
    expect(r.properties[1]).toEqual({ name: 'Porto', cp: '04000', pop: null });
    expect(r.added.info).toMatchObject({
      kind: 'geojson-file',
      title: 'cities',
      params: { format: 'csv' },
      feature_count: 2,
    });
    expect(r.added.layers).toEqual([{ type: 'circle' }]);
  });

  it('reads what Excel writes in Spanish and Portuguese', async () => {
    const r = await add(
      latin1('sep=;\r\nMunicípio;Área;Latitude;Longitude\r\nÉvora;1.307,08;38,57;-7,91\r\n'),
      'a.csv',
    );
    expect(r.features[0]?.geometry).toEqual({ type: 'Point', coordinates: [-7.91, 38.57] });
    expect(r.properties[0]).toEqual({ Município: 'Évora', Área: 1307.08 });
  });

  it('reads a byte-order mark, tabs and UTF-16', async () => {
    expect((await add('\ufefflat\tlon\tn\n1\t2\t3\n', 'a.tsv')).properties[0]).toEqual({ n: 3 });
    const text = 'lat\tlon\tn\n1\t2\té\n';
    const utf16 = new Uint8Array(2 + text.length * 2);
    utf16.set([0xff, 0xfe]);
    [...text].forEach((c, i) => (utf16[2 + i * 2] = c.charCodeAt(0)));
    expect((await add(utf16, 'a.txt')).properties[0]).toEqual({ n: 'é' });
  });

  it('asks for the columns when their names do not tell', async () => {
    const text = 'a,b,c\n-9,38,1\n';
    const e = await add(text, 'a.csv').catch((x: unknown) => x);
    expect(e).toBeInstanceOf(QuestionError);
    expect((e as QuestionError).question).toEqual({ kind: 'columns', columns: ['a', 'b', 'c'] });
    const r = await add(text, 'a.csv', { lon: 'a', lat: 'b' });
    expect(r.features[0]?.geometry).toMatchObject({ coordinates: [-9, 38] });
  });

  it('counts the rows left out', async () => {
    const r = await add('lat,lon\n1,2\n,\nx,3\n95,3\n0,0\n', 'a.csv');
    expect(r.features).toHaveLength(2);
    expect(r.skipped).toBe(2); // the blank row is not a record
  });

  it('says why a table can not be drawn', async () => {
    await expect(add('x,y\n487000,4287000\n', 'a.csv')).rejects.toThrow(/EPSG:4326/);
    await expect(add('lat,lon\nx,y\n', 'a.csv')).rejects.toThrow('No record has a valid position');
    await expect(add('hello', 'a.csv')).rejects.toThrow('not a table');
    await expect(add('<!doctype html><p>', 'a.csv')).rejects.toThrow('web page');
    await expect(add(new Uint8Array([1, 0, 2, 0, 9, 9]), 'a.csv')).rejects.toThrow('not supported');
  });
});

describe('shapefile', () => {
  const columns = [
    { name: 'NOME', type: 'C', length: 12 },
    { name: 'AREA', type: 'N', length: 8 },
    { name: 'DATA', type: 'D', length: 8 },
  ];
  const dbf = makeDbf(columns, [
    ['Évora', '12.5', '20261228'],
    ['', '********', ''],
  ]);

  it('projects it, and reads its attributes', async () => {
    const r = await add(
      zip({
        'a/c.shp': makeShp([[500000, 0], null]),
        'a/c.DBF': dbf,
        'a/c.prj': UTM29,
        '__MACOSX/a/._c.shp': 'x',
      }),
      'municipios.zip',
    );
    expect(r.features).toHaveLength(1);
    expect(r.features[0]?.geometry).toEqual({ type: 'Point', coordinates: [-9, 0] });
    expect(r.properties[0]).toEqual({ NOME: 'Évora', AREA: 12.5, DATA: '2026-12-28' });
    expect(r).toMatchObject({ skipped: 1, approximate: false });
    expect(r.added.info.title).toBe('municipios');
  });

  // The projected coordinates come from GDAL.
  it.each<[string, number, number, number, number, number, string]>([
    [
      'Belgium',
      148799.17,
      171100.155,
      4.3517,
      50.8503,
      1,
      'PROJCS["Belge_Lambert_1972",GEOGCS["GCS_Belge_1972",DATUM["D_Belge_1972",SPHEROID["International_1924",6378388.0,297.0]],PRIMEM["Greenwich",0.0],UNIT["Degree",0.0174532925199433]],PROJECTION["Lambert_Conformal_Conic"],PARAMETER["False_Easting",150000.013],PARAMETER["False_Northing",5400088.438],PARAMETER["Central_Meridian",4.36748666666667],PARAMETER["Standard_Parallel_1",51.1666672333333],PARAMETER["Standard_Parallel_2",49.8333339],PARAMETER["Latitude_Of_Origin",90.0],UNIT["Meter",1.0]]',
    ],
    [
      'Greece',
      475920.265,
      4203764.699,
      23.7275,
      37.9838,
      1,
      'PROJCS["Greek_Grid",GEOGCS["GCS_GGRS_1987",DATUM["D_GGRS_1987",SPHEROID["GRS_1980",6378137.0,298.257222101]],PRIMEM["Greenwich",0.0],UNIT["Degree",0.0174532925199433]],PROJECTION["Transverse_Mercator"],PARAMETER["False_Easting",500000.0],PARAMETER["False_Northing",0.0],PARAMETER["Central_Meridian",24.0],PARAMETER["Scale_Factor",0.9996],PARAMETER["Latitude_Of_Origin",0.0],UNIT["Meter",1.0]]',
    ],
    [
      'Spain, ED50',
      440399.866,
      4474464.853,
      -3.7038,
      40.4168,
      16,
      'PROJCS["ED_1950_UTM_Zone_30N",GEOGCS["GCS_European_1950",DATUM["D_European_1950",SPHEROID["International_1924",6378388.0,297.0]],PRIMEM["Greenwich",0.0],UNIT["Degree",0.0174532925199433]],PROJECTION["Transverse_Mercator"],PARAMETER["False_Easting",500000.0],PARAMETER["False_Northing",0.0],PARAMETER["Central_Meridian",-3.0],PARAMETER["Scale_Factor",0.9996],PARAMETER["Latitude_Of_Origin",0.0],UNIT["Meter",1.0]]',
    ],
    [
      'Portugal, Datum 73',
      -87505.787,
      -104537.771,
      -9.1393,
      38.7223,
      16,
      'PROJCS["Datum_73_Modified_Portuguese_Grid",GEOGCS["GCS_Datum_73",DATUM["D_Datum_73",SPHEROID["International_1924",6378388.0,297.0]],PRIMEM["Greenwich",0.0],UNIT["Degree",0.0174532925199433]],PROJECTION["Transverse_Mercator"],PARAMETER["False_Easting",180.598],PARAMETER["False_Northing",-86.99],PARAMETER["Central_Meridian",-8.13190611111111],PARAMETER["Scale_Factor",1.0],PARAMETER["Latitude_Of_Origin",39.6666666666667],UNIT["Meter",1.0]]',
    ],
    [
      'Portugal, Lisbon',
      112494.348,
      195460.312,
      -9.1393,
      38.7223,
      16,
      'PROJCS["Portuguese_National_Grid",GEOGCS["GCS_Lisbon_Lisbon",DATUM["Lisbon_1937_(Lisbon)",SPHEROID["International_1924",6378388.0,297.0]],PRIMEM["Lisbon",-9.13190611111111],UNIT["Degree",0.0174532925199433]],PROJECTION["Transverse_Mercator"],PARAMETER["False_Easting",200000.0],PARAMETER["False_Northing",300000.0],PARAMETER["Central_Meridian",1.0],PARAMETER["Scale_Factor",1.0],PARAMETER["Latitude_Of_Origin",39.6666666666667],UNIT["Meter",1.0]]',
    ],
  ])('shifts older datums: %s', async (_, x, y, lon, lat, metres, prj) => {
    const r = await add(zip({ 'c.shp': makeShp([[x, y]]), 'c.prj': prj }), 'c.zip');
    const [a, b] = (r.features[0]?.geometry as unknown as { coordinates: [number, number] })
      .coordinates;
    const off = Math.hypot(
      (a - lon) * 111320 * Math.cos((lat * Math.PI) / 180),
      (b - lat) * 111000,
    );
    expect(off).toBeLessThan(metres);
    expect(r.approximate).toBe(false);
  });

  it('warns about an older datum', async () => {
    const r = await add(zip({ 'c.shp': makeShp([[500000, 0]]), 'c.prj': OLD }), 'c.zip');
    expect(r.approximate).toBe(true);
  });

  it('takes longitude and latitude without a .prj, and nothing else', async () => {
    const r = await add(zip({ 'c.shp': makeShp([[-9, 38]]) }), 'c.zip');
    expect(r.features[0]?.geometry).toMatchObject({ coordinates: [-9, 38] });
    await expect(add(zip({ 'c.shp': makeShp([[500000, 1]]) }), 'c.zip')).rejects.toThrow(/WGS 84/);
    await expect(
      add(zip({ 'c.shp': makeShp([[1, 1]]), 'c.prj': 'nonsense' }), 'c.zip'),
    ).rejects.toThrow('.prj');
  });

  it('asks which layer to add', async () => {
    const data = zip({ 'x/a.shp': makeShp([[1, 1]]), 'x/b.shp': makeShp([[2, 2]]) });
    const e = await add(data, 'c.zip').catch((x: unknown) => x);
    expect((e as QuestionError).question).toEqual({ kind: 'layer', layers: ['x/a', 'x/b'] });
    const r = await add(data, 'c.zip', { layer: 'x/b' });
    expect(r.features[0]?.geometry).toMatchObject({ coordinates: [2, 2] });
    expect(r.added.info.title).toBe('b');
  });

  it('says why a file can not be read', async () => {
    await expect(add(zip({ 'a.txt': 'x' }), 'c.zip')).rejects.toThrow('no shapefile');
    await expect(add(makeShp([[1, 1]]), 'c.shp')).rejects.toThrow('set of files');
    await expect(add(latin1('PK\x03\x04broken'), 'c.zip')).rejects.toThrow('zip file');
    await expect(add(zip({ 'c.shp': 'short' }), 'c.zip')).rejects.toThrow('damaged');
  });

  it('reads the encodings that attribute tables use', () => {
    expect(encodingOf('UTF-8')).toBe('utf-8');
    expect(encodingOf('ANSI 1252')).toBe('windows-1252');
    expect(encodingOf('ISO 88591')).toBe('iso-8859-1');
    expect(encodingOf('')).toBeNull();
    const name = [{ name: 'N', type: 'C', length: 6 }];
    const old = makeDbf(name, [['Évora']], 0, latin1);
    expect(readDbf(old, null)).toEqual([{ N: 'Évora' }]);
    expect(readDbf(old, '1252')).toEqual([{ N: 'Évora' }]);
    expect(readDbf(makeDbf(name, [['Évora']]), 'UTF-8')).toEqual([{ N: 'Évora' }]);
  });

  it('keeps long identifiers whole, and copes with a longer header', () => {
    const t = makeDbf([{ name: 'ID', type: 'N', length: 18 }], [['123456789012345678']], 263);
    expect(readDbf(t, null)).toEqual([{ ID: '123456789012345678' }]);
  });
});

const KML = `<?xml version="1.0" encoding="ISO-8859-1"?>
<kml xmlns="http://www.opengis.net/kml/2.2"><Document><Style id="s"/><Folder>
<Placemark><name>Évora</name><styleUrl>#s</styleUrl><description><![CDATA[<b>x</b>]]></description>
<gx:balloonVisibility>1</gx:balloonVisibility>
<ExtendedData><Data name="pop"><value>53000</value></Data></ExtendedData>
<Point><coordinates>-7.91,38.57,0</coordinates></Point></Placemark>
<Placemark><name>2</name><MultiGeometry>
<Polygon><outerBoundaryIs><LinearRing><coordinates>0,0 1,0 1,1 0,0</coordinates></LinearRing></outerBoundaryIs></Polygon>
<Polygon><outerBoundaryIs><LinearRing><coordinates>2,2 3,2 3,3 2,2</coordinates></LinearRing></outerBoundaryIs></Polygon>
</MultiGeometry></Placemark>
<GroundOverlay><Icon><href>a.png</href></Icon><LatLonBox><north>1</north><south>0</south><east>1</east><west>0</west></LatLonBox></GroundOverlay>
</Folder></Document></kml>`;

describe('KML and GPX', () => {
  it('reads places, their data and its encoding', async () => {
    const r = await add(latin1(KML), 'a.kml');
    expect(r.features.map((f) => f.geometry?.type)).toEqual(['Point', 'MultiPolygon']);
    expect(r.features[0]?.geometry).toEqual({ type: 'Point', coordinates: [-7.91, 38.57] });
    expect(r.properties[0]).toMatchObject({ name: 'Évora', pop: 53000, description: '<b>x</b>' });
    expect(r.properties[0]).not.toHaveProperty('styleUrl');
    expect(r.properties[1]?.name).toBe('2');
    expect(r.added.layers.map((l) => l.type)).toEqual(['fill', 'circle']);
  });

  it('reads a KMZ', async () => {
    const r = await add(zip({ 'files/x.kml': '<kml/>', 'doc.kml': latin1(KML) }), 'a.kmz');
    expect(r.features).toHaveLength(2);
    expect(r.added.info).toMatchObject({ title: 'a', params: { format: 'kml' } });
    const links = '<kml><NetworkLink><Link><href>x.kml</href></Link></NetworkLink></kml>';
    const linked = await add(zip({ 'doc.kml': links, 'layers/x.kml': latin1(KML) }), 'a.kmz');
    expect(linked.features).toHaveLength(2);
  });

  it('reads waypoints and tracks, without the time of every point', async () => {
    const r = await add(
      `<gpx version="1.1" xmlns="http://www.topografix.com/GPX/1/1">
<wpt lat="38.7" lon="-9.1"><ele>12.345</ele><name>A</name></wpt>
<trk><name>T</name><trkseg><trkpt lat="38" lon="-9"><time>2026-12-28T10:00:00Z</time></trkpt>
<trkpt lat="39" lon="-8"><time>2026-12-28T11:00:00Z</time></trkpt></trkseg></trk></gpx>`,
      'a.gpx',
    );
    expect(r.features.find((f) => f.geometry?.type === 'Point')?.geometry).toMatchObject({
      coordinates: [-9.1, 38.7, 12.35],
    });
    expect(r.added.layers.map((l) => l.type)).toEqual(['line', 'circle']);
    expect(JSON.stringify(r.features)).not.toContain('11:00');
  });

  it('says why a file can not be read', async () => {
    await expect(add('<kml><a></kml>', 'a.kml')).rejects.toThrow('not valid XML');
    await expect(add('<kml/>', 'a.kml')).rejects.toThrow('no features');
    await expect(
      add('<kml><NetworkLink><Link><href>x</href></Link></NetworkLink></kml>', 'a.kml'),
    ).rejects.toThrow('NetworkLink');
  });
});

describe('adding to the map', () => {
  beforeEach(() => useComposer.getState().newMap());
  afterEach(() => vi.unstubAllGlobals());

  it('still adds GeoJSON files', async () => {
    const text = '{"type":"Point","coordinates":[1,2]}';
    const f = file(text, 'p.geojson');
    Object.defineProperty(f, 'text', { value: async () => text }); // jsdom lacks it
    const { added } = await vectorFromFile(f);
    expect(added.info).toMatchObject({ kind: 'geojson-file', title: 'p' });
    expect(added.info.params).toBeUndefined();
  });

  it('limits the size of the converted data', async () => {
    const row = `1,2,${'x'.repeat(1000)}\n`;
    await expect(add(`lat,lon,t\n${row.repeat(5200)}`, 'a.csv')).rejects.toThrow('up to 5 MB');
  });

  it('copies data from an address, and the map stays valid', async () => {
    vi.stubGlobal('fetch', async () => new Response('lat,lon,n\n1,2,3\n'));
    const { added } = await vectorFromUrl('https://a.test/my%20points.csv');
    expect(added.info).toMatchObject({
      title: 'my points',
      url: 'https://a.test/my%20points.csv',
      params: { format: 'csv' },
    });
    useComposer.getState().addSource(added);
    const style = useComposer.getState().style;
    expect(validateStyleMin(compileStyle(style))).toEqual([]);
    expect(validateDocument(JSON.parse(JSON.stringify(style)))).toMatchObject({ errors: [] });
  });

  it('explains an address that can not be used', async () => {
    vi.stubGlobal('fetch', async () => new Response('{}'));
    await expect(vectorFromUrl('https://a.test/x')).rejects.toThrow('choose GeoJSON');
    vi.stubGlobal('fetch', async () => new Response('', { status: 404 }));
    await expect(vectorFromUrl('https://a.test/x.csv')).rejects.toThrow('404');
    vi.stubGlobal('fetch', async () => Promise.reject(new TypeError('x')));
    await expect(vectorFromUrl('https://a.test/x.csv')).rejects.toThrow('cross-origin');
  });
});
