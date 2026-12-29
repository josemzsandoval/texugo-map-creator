import { X } from '@phosphor-icons/react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { Alert } from '@/components/ui/Alert';
import { Input } from '@/components/ui/Input';
import { ResizablePanel } from '@/components/ui/ResizablePanel';
import { Spinner } from '@/components/ui/Spinner';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/Tabs';
import { useLayerFields } from '@/data/fields';
import { newDeckLayer } from '@/deck/defaults';
import { isGeoJsonKind, isVectorTileKind, type SourceInfo } from '@/document/meta';
import type { DataStyleLayer, VectorStyleLayer } from '@/map/types';
import { isRasterFormat } from '@/sources/raster/formats';

import { useComposer } from './composerSlice';
import { FilterPanel } from './FilterPanel';
import { LabelsSection } from './LabelsSection';
import { RasterDataSection } from './RasterDataSection';
import { RasterStyleSection } from './RasterStyleSection';
import { SourceKindBadge } from './SourceKindBadge';
import { getOpacity, isVisible, newStyleLayer, withOpacity, withVisibility } from './styleModel';
import { kindLabel } from './tilesetGroups';
import { SymbologyEditor } from './SymbologyEditor';
import { SymbologyFileActions } from './SymbologyFileActions';
import { ZoomRangeSection } from './ZoomRangeSection';

function TitleField({ sourceId, title }: { sourceId: string; title: string }) {
  const { t } = useTranslation();
  const rename = useComposer((s) => s.setSourceTitle);
  const [draft, setDraft] = useState(title);
  const commit = () => {
    const v = draft.trim();
    if (v && v !== title) rename(sourceId, v);
    else setDraft(title);
  };
  return (
    <Input
      aria-label={t('Layer title')}
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
        if (e.key === 'Escape') setDraft(title);
      }}
      className="h-8 font-medium"
    />
  );
}

/** Right panel for the selected layer: Style and Filter tabs (raster: image settings). */
export function LayerSidePanel({
  styleLayer,
  info,
}: {
  styleLayer: DataStyleLayer;
  info: SourceInfo | undefined;
}) {
  const { t } = useTranslation();
  const select = useComposer((s) => s.select);
  const update = useComposer((s) => s.updateLayer);
  const addDeck = useComposer((s) => s.addDeckLayer);
  const meta = styleLayer.metadata.texugo_map_creator;
  const sourceId = meta.layer_id;
  const title = info?.title ?? sourceId;
  const raster = styleLayer.type === 'raster';
  const tiles = isVectorTileKind(info?.kind);
  const innerLayer = tiles ? (meta.source_layer ?? null) : null;
  const fields = useLayerFields(raster ? null : sourceId, innerLayer);
  const [tab, setTab] = useState('style');

  /** Draw a vector tile inner layer as points, lines or polygons (keeps visibility and opacity). */
  const drawAs = (type: 'circle' | 'line' | 'fill') =>
    update<DataStyleLayer>(styleLayer.id, (l) => {
      if (l.type === type) return l;
      const color = (l.paint as Record<string, unknown> | undefined)?.[`${l.type}-color`];
      const next = newStyleLayer(sourceId, l.id, {
        type,
        ...(innerLayer ? { source_layer: innerLayer } : {}),
        color: typeof color === 'string' ? color : '#289edb',
      });
      return withOpacity(withVisibility(next, isVisible(l)), getOpacity(l));
    });

  const addDeckText = () => {
    const field = fields.data?.find((f) => f.type === 'string')?.name ?? fields.data?.[0]?.name;
    const spec = newDeckLayer('TextLayer', {
      source: sourceId,
      title: `${title} · ${t('labels')}`,
    });
    if (field) spec.props.getText = ['to-string', ['coalesce', ['get', field], '']];
    addDeck(spec);
  };

  return (
    <ResizablePanel
      data-slot="symbology"
      aria-label={t('Style of {{title}}', { title })}
      className="border-l border-slate-200 bg-surface"
    >
      <div className="flex items-start gap-2 border-b border-slate-100 px-4 py-3">
        <div className="min-w-0 flex-1 space-y-1">
          <TitleField key={title} sourceId={sourceId} title={title} />
          <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
            {info && <SourceKindBadge kind={info.kind} />}
            {innerLayer && <span>{t('Inner layer {{inner}}', { inner: innerLayer })}</span>}
            <span className="font-mono">{styleLayer.id}</span>
          </div>
        </div>
        <button
          type="button"
          className="-mr-2 -mt-1 flex h-11 w-11 shrink-0 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus md:h-8 md:w-8"
          aria-label={t('Close the style panel')}
          onClick={() => select(null)}
        >
          <X aria-hidden className="h-4 w-4" />
        </button>
      </div>

      {raster ? (
        <div className="space-y-4 px-4 pb-6 pt-4" data-testid="raster-style">
          {info?.kind === 'wms' && (
            <Alert tone="info" title={t('Styled on the server')}>
              {t('The WMS draws this image with its own style; you can adjust how it is shown.')}
            </Alert>
          )}
          {isRasterFormat(info?.kind) && <RasterDataSection key={sourceId} sourceId={sourceId} />}
          <RasterStyleSection styleLayer={styleLayer} />
          <ZoomRangeSection styleLayer={styleLayer} />
        </div>
      ) : (
        <>
          <div className="border-b border-slate-100 px-4 py-3">
            <SymbologyFileActions
              key={styleLayer.id}
              styleLayer={styleLayer as VectorStyleLayer}
              title={title}
              fields={fields.data}
            />
          </div>
          {tiles && (
            <div
              className="space-y-2 border-b border-slate-100 px-4 py-3"
              data-testid="inner-layer"
            >
              <div className="flex items-center gap-2 text-sm">
                <span className="w-24 shrink-0 text-slate-600">{t('Draw as')}</span>
                <div className="flex gap-1" role="group" aria-label={t('Draw as')}>
                  {(['fill', 'line', 'circle'] as const).map((type) => (
                    <button
                      key={type}
                      type="button"
                      aria-pressed={styleLayer.type === type}
                      onClick={() => drawAs(type)}
                      className={
                        styleLayer.type === type
                          ? 'rounded bg-accent px-2 py-0.5 text-xs text-accent-fg'
                          : 'rounded px-2 py-0.5 text-xs text-slate-600 ring-1 ring-inset ring-slate-300 hover:bg-slate-50'
                      }
                    >
                      {kindLabel(type)}
                    </button>
                  ))}
                </div>
              </div>
              <p className="text-xs text-slate-500" data-testid="sampled-note">
                {t(
                  "Fields, categories and class breaks come from the tiles loaded on the map; zoom to the data first. Values that weren't loaded use the 'Other' colour.",
                )}
              </p>
            </div>
          )}
          <Tabs value={tab} onValueChange={setTab} className="flex-1 px-4 pb-6 pt-2">
            <TabsList className="mb-4">
              <TabsTrigger value="style">{t('Style')}</TabsTrigger>
              <TabsTrigger value="filter">{t('Filter')}</TabsTrigger>
            </TabsList>
            {fields.isPending ? (
              <div className="flex justify-center p-6 text-slate-500">
                <Spinner />
              </div>
            ) : fields.isError ? (
              <Alert tone="error">
                {t("Could not load this layer's fields.")}{' '}
                {fields.error instanceof Error ? fields.error.message : ''}
              </Alert>
            ) : (
              <>
                <TabsContent value="style">
                  <SymbologyEditor
                    styleLayer={styleLayer as VectorStyleLayer}
                    fields={fields.data}
                    canClassify
                    extra={
                      <>
                        <ZoomRangeSection styleLayer={styleLayer} />
                        <LabelsSection
                          styleLayer={styleLayer as VectorStyleLayer}
                          fields={fields.data}
                          onAddDeckText={isGeoJsonKind(info?.kind) ? addDeckText : undefined}
                        />
                      </>
                    }
                  />
                </TabsContent>
                <TabsContent value="filter">
                  {/* Re-seed the builder when the saved filter changes (apply, undo, import). */}
                  <FilterPanel
                    key={JSON.stringify(meta.filter ?? null)}
                    styleLayer={styleLayer as VectorStyleLayer}
                    fields={fields.data}
                  />
                </TabsContent>
              </>
            )}
          </Tabs>
        </>
      )}
    </ResizablePanel>
  );
}
