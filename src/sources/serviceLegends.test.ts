import { afterEach, describe, expect, it, vi } from 'vitest';

import type { SourceInfo } from '@/document/meta';
import { rasterLegendSource } from '@/symbology/rasterLegend';

import { arcgisLegendUrl, arcgisServiceOf, parseArcgisLegend } from './arcgis';
import { wmsCapabilities, wmsLegendUrl, wmsSource } from './build';

const CAPS = `<?xml version="1.0"?>
<WMS_Capabilities version="1.3.0" xmlns="http://www.opengis.net/wms"
  xmlns:xlink="http://www.w3.org/1999/xlink">
  <Capability>
    <Layer>
      <Title>Root</Title>
      <Style><Name>inherited</Name><Title>Inherited</Title></Style>
      <Layer>
        <Name>roads</Name>
        <Title>Roads</Title>
        <Style>
          <Name>default</Name><Title>Default roads</Title>
          <LegendURL width="20" height="20">
            <Format>image/png</Format>
            <OnlineResource xlink:type="simple" xlink:href="https://maps.example.org/legend/roads.png"/>
          </LegendURL>
        </Style>
        <Style><Name>night</Name><Title>Night</Title></Style>
      </Layer>
      <Layer><Name>rivers</Name><Title>Rivers</Title></Layer>
    </Layer>
  </Capability>
</WMS_Capabilities>`;

const BASE = 'https://maps.example.org/wms?map=demo';

afterEach(() => vi.restoreAllMocks());

describe('WMS legends', () => {
  it('reads the styles and legend URLs of each layer', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(CAPS));
    const caps = await wmsCapabilities(BASE);
    const roads = caps.layers.find((l) => l.name === 'roads');
    expect(roads?.styles).toEqual([
      {
        name: 'default',
        title: 'Default roads',
        legend: 'https://maps.example.org/legend/roads.png',
      },
      { name: 'night', title: 'Night' },
      { name: 'inherited', title: 'Inherited' },
    ]);
    expect(caps.layers.find((l) => l.name === 'rivers')?.styles).toEqual([
      { name: 'inherited', title: 'Inherited' },
    ]);
  });

  it('builds GetLegendGraphic requests', () => {
    const u = new URL(wmsLegendUrl(BASE, '1.3.0', 'roads', 'night'));
    expect(u.searchParams.get('map')).toBe('demo');
    expect(u.searchParams.get('REQUEST')).toBe('GetLegendGraphic');
    expect(u.searchParams.get('LAYER')).toBe('roads');
    expect(u.searchParams.get('STYLE')).toBe('night');
    expect(u.searchParams.get('FORMAT')).toBe('image/png');
  });

  it('stores the chosen styles and a legend per layer', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(CAPS));
    const caps = await wmsCapabilities(BASE);
    const src = wmsSource(BASE, caps.version, caps.layers, { styles: { rivers: 'inherited' } });
    const tile = (src.source as { tiles: string[] }).tiles[0] as string;
    expect(new URL(tile.replace('{bbox-epsg-3857}', '0,0,1,1')).searchParams.get('STYLES')).toBe(
      ',inherited',
    );
    expect(src.info.params?.styles).toBe(',inherited');
    expect(src.info.legends?.map((l) => l.layer)).toEqual(['roads', 'rivers']);
    // roads: default style → its LegendURL; rivers: no LegendURL → GetLegendGraphic.
    expect(src.info.legends?.[0]?.url).toBe('https://maps.example.org/legend/roads.png');
    expect(src.info.legends?.[1]?.url).toContain('REQUEST=GetLegendGraphic');
    expect(src.info.legends?.[1]?.url).toContain('STYLE=inherited');
  });

  it('falls back to GetLegendGraphic for maps saved without legends', () => {
    const info: SourceInfo = {
      kind: 'wms',
      title: 'Old',
      url: BASE,
      params: { layers: 'a,b', version: '1.1.1' },
    };
    const legend = rasterLegendSource(info, { type: 'raster', tiles: ['x'] });
    expect(legend?.kind).toBe('images');
    if (legend?.kind !== 'images') return;
    expect(legend.items.map((i) => new URL(i.url).searchParams.get('LAYER'))).toEqual(['a', 'b']);
    expect(new URL(legend.items[0]?.url as string).searchParams.get('VERSION')).toBe('1.1.1');
  });
});

describe('ArcGIS legends', () => {
  const ROOT = 'https://server.example.org/arcgis/rest/services/Topo/MapServer';

  it('finds the service behind a tile or export URL', () => {
    expect(arcgisServiceOf(`${ROOT}/tile/{z}/{y}/{x}`)).toBe(ROOT);
    expect(arcgisServiceOf(`${ROOT}/export?bbox={bbox-epsg-3857}&f=image&token=abc`)).toBe(
      `${ROOT}?token=abc`,
    );
    expect(arcgisServiceOf('https://tile.example.org/{z}/{x}/{y}.png')).toBeNull();
    expect(arcgisLegendUrl(`${ROOT}?token=abc`)).toBe(`${ROOT}/legend?token=abc&f=json`);
  });

  it('turns the legend JSON into labelled images', () => {
    const layers = parseArcgisLegend(ROOT, {
      layers: [
        {
          layerId: 3,
          layerName: 'Parks',
          legend: [
            { label: 'Park', imageData: 'AAAA', contentType: 'image/png' },
            { label: 'Garden', url: 'abc123' },
          ],
        },
        { layerId: 4, layerName: 'Empty', legend: [] },
      ],
    });
    expect(layers).toEqual([
      {
        id: 3,
        name: 'Parks',
        items: [
          { label: 'Park', src: 'data:image/png;base64,AAAA' },
          { label: 'Garden', src: `${ROOT}/3/images/abc123` },
        ],
      },
    ]);
    expect(() => parseArcgisLegend(ROOT, { error: { message: 'Token required' } })).toThrow(
      'Token required',
    );
  });

  it('is offered for raster layers drawn from an ArcGIS service', () => {
    const info: SourceInfo = { kind: 'raster-xyz', title: 'Topo' };
    expect(
      rasterLegendSource(info, { type: 'raster', tiles: [`${ROOT}/tile/{z}/{y}/{x}`] }),
    ).toEqual({ kind: 'arcgis', root: ROOT });
    expect(
      rasterLegendSource(info, { type: 'raster', tiles: ['https://t.example.org/{z}/{x}/{y}'] }),
    ).toBeNull();
  });
});
