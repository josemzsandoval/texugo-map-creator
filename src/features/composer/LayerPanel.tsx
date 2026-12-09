import {
  CaretDown,
  CaretRight,
  DotsSixVertical,
  Eye,
  EyeSlash,
  TextT,
  Warning,
  X,
} from '@phosphor-icons/react';
import {
  closestCenter,
  DndContext,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import {
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { cn } from '@/components/ui/cn';
import { focusRing, iconButton } from '@/components/ui/focus';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '@/components/ui/DropdownMenu';
import { deckLegend } from '@/deck/legend';
import { LAYER_TYPES } from '@/deck/layerTypes';
import type { DeckLayerSpec } from '@/deck/types';
import { OpenTableButton } from '@/features/attribute-table/OpenTableButton';
import { AddDeckDialog } from '@/features/deck-editor/AddDeckDialog';
import { addTextLayerFrom, canLabel } from '@/features/deck-editor/textLayer';
import { dataLayers, isDataLayer, swatchColor } from '@/map/styleDoc';
import type { DataStyleLayer, VectorStyleLayer } from '@/map/types';
import { mapMetaOf, type SourceInfo } from '@/document/meta';
import { layerExtent } from '@/map/extent';
import { ZoomToLayerButton } from '@/map/ZoomToLayerButton';
import { LegendPreview, TintedIcon } from '@/symbology/LegendPreview';
import { isTinted, markerOf, markerSrc } from '@/symbology/markers';
import { SourceKindBadge } from './SourceKindBadge';
import { DeckLegendBody, RowLegend } from './RowLegend';
import { RasterLegend } from './RasterLegend';
import { rasterLegendSource } from '@/symbology/rasterLegend';
import { inZoomRange, zoomRangeOf, zoomRangeText } from '@/map/zoomRange';

import { useComposer } from './composerSlice';
import { removeWithUndo } from './removeWithUndo';
import { defaultColor } from './palette';
import { getOpacity, isVisible } from './styleModel';
import {
  DECK_PREFIX,
  entryId,
  GROUP_PREFIX,
  kindLabel,
  reorderedStack,
  stackEntries,
} from './tilesetGroups';

/**
 * The second line of a row lines up with its title: after the drag handle and the eye
 * button, which are 44 px touch targets on phones and compact from `md` up.
 */
const ROW_INDENT = 'pl-[6.25rem] md:pl-[3.25rem]';

function Swatch({ sl }: { sl: DataStyleLayer }) {
  if (sl.type === 'raster') {
    return (
      <span
        aria-hidden="true"
        className="inline-block h-3 w-3 shrink-0 rounded-sm bg-gradient-to-br from-sky-300 to-green-500 ring-1 ring-black/10"
      />
    );
  }
  const marker = markerOf(sl as VectorStyleLayer);
  if (marker && isTinted(marker)) {
    return (
      <TintedIcon
        src={markerSrc(marker.url)}
        color={swatchColor(sl) ?? '#475569'}
        size={16}
        testId="layer-swatch-icon"
      />
    );
  }
  if (marker) {
    return (
      <img
        src={markerSrc(marker.url)}
        alt=""
        aria-hidden="true"
        className="h-4 w-4 shrink-0 object-contain"
      />
    );
  }
  const shape =
    sl.type === 'circle' ? 'rounded-full' : sl.type === 'line' ? 'h-1 rounded-sm' : 'rounded-sm';
  return (
    <span
      aria-hidden="true"
      className={cn('inline-block h-3 w-3 shrink-0 ring-1 ring-black/10', shape)}
      style={{ background: swatchColor(sl) ?? '#94a3b8' }}
    />
  );
}

function EyeIcon({ open }: { open: boolean }) {
  return open ? (
    <Eye aria-hidden className="h-4 w-4" />
  ) : (
    <EyeSlash aria-hidden className="h-4 w-4" />
  );
}

interface RowProps {
  sl: DataStyleLayer;
  position: number;
  title: string;
  info: SourceInfo | undefined;
  selected: boolean;
  /** An inner layer of a PMTiles group: smaller row, no badges or opacity. */
  member?: boolean;
  /** "Zoom to layer" (not on inner layers: the group heading has it). */
  onZoomTo?: (layerId: string) => void;
}

function LayerRow({ sl, position, title, info, selected, member = false, onZoomTo }: RowProps) {
  const { t } = useTranslation();
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: sl.id,
  });
  const setVisible = useComposer((s) => s.setLayerVisible);
  const setOpacity = useComposer((s) => s.setLayerOpacity);
  const remove = useComposer((s) => s.removeLayer);
  const select = useComposer((s) => s.select);
  const visible = isVisible(sl);
  const opacity = Math.round(getOpacity(sl) * 100);
  const zoom = useComposer((s) => s.view.zoom);
  const range = zoomRangeOf(sl);
  const rangeText = zoomRangeText(range);
  const outOfRange = !inZoomRange(range, zoom);
  const sourceSpec = useComposer((s) => s.style.sources[sl.source]);
  const serviceLegend = useMemo(
    () => (sl.type === 'raster' ? rasterLegendSource(info, sourceSpec) : null),
    [sl.type, info, sourceSpec],
  );

  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={cn(
        'rounded-md border bg-surface text-sm',
        member ? 'p-1' : 'p-2',
        selected ? 'border-brand-500 ring-1 ring-brand-500' : 'border-slate-200',
        isDragging && 'relative z-10 shadow-md',
      )}
      data-style-layer={sl.id}
      data-member={member || undefined}
    >
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          className={cn(
            iconButton,
            focusRing,
            'cursor-grab touch-none text-slate-500 hover:text-slate-700',
          )}
          aria-label={t('Reorder {{name}} (position {{position}})', { name: title, position })}
          {...attributes}
          {...listeners}
        >
          <DotsSixVertical aria-hidden className="h-4 w-4" weight="bold" />
        </button>
        <button
          type="button"
          className={cn(
            iconButton,
            focusRing,
            'hover:bg-slate-100',
            visible ? 'text-slate-700' : 'text-slate-500',
          )}
          aria-pressed={visible}
          aria-label={visible ? t('Hide {{title}}', { title }) : t('Show {{title}}', { title })}
          onClick={() => setVisible(sl.id, !visible)}
        >
          <EyeIcon open={visible} />
        </button>
        <Swatch sl={sl} />
        <button
          type="button"
          className="min-w-0 flex-1 truncate text-left font-medium text-slate-900 hover:underline"
          onClick={() => select(sl.id)}
          title={title}
          data-testid="layer-title"
        >
          {title}
        </button>
        {!member && sl.type !== 'raster' && sourceSpec?.type === 'geojson' && (
          <OpenTableButton target={{ kind: 'layer', id: sl.id }} title={title} />
        )}
        {!member && onZoomTo && layerExtent(info?.extent ?? null) && (
          <ZoomToLayerButton
            title={title}
            onClick={() => onZoomTo(sl.metadata.texugo_map_creator.layer_id)}
          />
        )}
        <button
          type="button"
          className={cn(
            iconButton,
            'text-slate-500 hover:bg-red-50 hover:text-red-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500',
          )}
          aria-label={t('Remove {{title}}', { title })}
          onClick={() => removeWithUndo(title, () => remove(sl.id))}
        >
          <X aria-hidden className="h-4 w-4" />
        </button>
      </div>
      <div className={`mt-1 flex flex-wrap items-center gap-1.5 ${ROW_INDENT}`}>
        {info && !member && <SourceKindBadge kind={info.kind} />}
        {rangeText && (
          <span
            className={cn('text-xs', outOfRange ? 'text-amber-700' : 'text-slate-500')}
            data-testid="layer-zoom-range"
            title={t("Visible range (set in the layer's Style tab)")}
          >
            {outOfRange
              ? t('Hidden at this zoom · shown {{range}}', { range: rangeText })
              : t('Shown {{range}}', { range: rangeText })}
          </span>
        )}
      </div>
      {!member && (
        <label className={`mt-1.5 flex items-center gap-2 ${ROW_INDENT} text-xs text-slate-600`}>
          <span className="w-12 shrink-0">{t('Opacity')}</span>
          <input
            type="range"
            min={0}
            max={100}
            step={5}
            value={opacity}
            onChange={(e) => setOpacity(sl.id, Number(e.target.value) / 100)}
            className="h-1 min-w-0 flex-1 accent-brand-600"
            aria-label={t('Opacity of {{title}}', { title })}
          />
          <span className="w-9 text-right tabular-nums">{opacity}%</span>
        </label>
      )}
      {sl.type !== 'raster' && (
        <div className={`mt-1 flex flex-wrap ${ROW_INDENT}`}>
          <RowLegend title={title}>
            <LegendPreview styleLayer={sl as VectorStyleLayer} />
          </RowLegend>
        </div>
      )}
      {serviceLegend && (
        <div className={`mt-1 flex flex-wrap ${ROW_INDENT}`}>
          <RowLegend title={title}>
            <RasterLegend legend={serviceLegend} />
          </RowLegend>
        </div>
      )}
    </li>
  );
}

interface GroupProps {
  layerId: string;
  members: DataStyleLayer[];
  title: string;
  info: SourceInfo | undefined;
  selectedId: string | null;
  position: number;
  onZoomTo?: (layerId: string) => void;
}

const KIND_TYPE = { point: 'circle', line: 'line', polygon: 'fill' } as const;

/** A vector PMTiles layer: header (eye, opacity, add inner layer, remove) + inner layer rows. */
function TilesetGroup({
  layerId,
  members,
  title,
  info,
  selectedId,
  position,
  onZoomTo,
}: GroupProps) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(true);
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: GROUP_PREFIX + layerId,
  });
  const setVisible = useComposer((s) => s.setGroupVisible);
  const setOpacity = useComposer((s) => s.setGroupOpacity);
  const removeGroup = useComposer((s) => s.removeGroup);
  const addInner = useComposer((s) => s.addInnerLayer);
  const anyVisible = members.some((m) => isVisible(m));
  const opacity = Math.round(getOpacity(members[0] as DataStyleLayer) * 100);
  const inner = info?.inner_layers ?? [];

  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={cn(
        'rounded-md border border-slate-200 bg-surface p-2 text-sm',
        members.some((m) => m.id === selectedId) && 'border-brand-300',
        isDragging && 'relative z-10 shadow-md',
      )}
      data-tileset-group={layerId}
    >
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          className={cn(
            iconButton,
            focusRing,
            'cursor-grab touch-none text-slate-500 hover:text-slate-700',
          )}
          aria-label={t('Reorder {{name}} (position {{position}})', { name: title, position })}
          {...attributes}
          {...listeners}
        >
          <DotsSixVertical aria-hidden className="h-4 w-4" weight="bold" />
        </button>
        <button
          type="button"
          className={cn(
            iconButton,
            focusRing,
            'hover:bg-slate-100',
            anyVisible ? 'text-slate-700' : 'text-slate-500',
          )}
          aria-pressed={anyVisible}
          aria-label={anyVisible ? t('Hide {{title}}', { title }) : t('Show {{title}}', { title })}
          onClick={() => setVisible(layerId, !anyVisible)}
        >
          <EyeIcon open={anyVisible} />
        </button>
        <button
          type="button"
          className={cn(iconButton, focusRing, 'text-slate-500 hover:bg-slate-100')}
          aria-expanded={open}
          aria-label={open ? t('Collapse {{title}}', { title }) : t('Expand {{title}}', { title })}
          onClick={() => setOpen(!open)}
        >
          {open ? (
            <CaretDown aria-hidden className="h-4 w-4" />
          ) : (
            <CaretRight aria-hidden className="h-4 w-4" />
          )}
        </button>
        <span
          className="min-w-0 flex-1 truncate font-medium text-slate-900"
          title={title}
          data-testid="layer-title"
        >
          {title}
        </span>
        {inner.length > 0 && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                className={cn(
                  focusRing,
                  'min-h-11 rounded px-1.5 py-0.5 text-xs text-brand-700 hover:bg-brand-50 md:min-h-0',
                )}
                aria-label={t('Add an inner layer of {{title}}', { title })}
                data-testid="add-inner-layer"
              >
                {t('+ Inner layer')}
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent className="max-h-80 overflow-y-auto">
              <DropdownMenuLabel>{t('Draw another inner layer')}</DropdownMenuLabel>
              {inner.flatMap((l) =>
                (['polygon', 'line', 'point'] as const).map((g) => (
                  <DropdownMenuItem
                    key={`${l.id}-${g}`}
                    onSelect={() =>
                      addInner(layerId, {
                        source_layer: l.id,
                        type: KIND_TYPE[g],
                        color: defaultColor(`${layerId}-${l.id}-${g}`),
                      })
                    }
                  >
                    <span className="font-mono text-xs">{l.id}</span>
                    <span className="text-xs text-slate-500">{kindLabel(KIND_TYPE[g])}</span>
                  </DropdownMenuItem>
                )),
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
        {onZoomTo && layerExtent(info?.extent ?? null) && (
          <ZoomToLayerButton title={title} onClick={() => onZoomTo(layerId)} />
        )}
        <button
          type="button"
          className={cn(
            iconButton,
            'text-slate-500 hover:bg-red-50 hover:text-red-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500',
          )}
          aria-label={t('Remove {{title}}', { title })}
          onClick={() => removeWithUndo(title, () => removeGroup(layerId))}
        >
          <X aria-hidden className="h-4 w-4" />
        </button>
      </div>
      <div className={`mt-1 flex flex-wrap items-center gap-1.5 ${ROW_INDENT}`}>
        {info && <SourceKindBadge kind={info.kind} />}
        <span className="text-xs text-slate-500">
          {t('{{n}} inner layers drawn', { count: members.length, n: members.length })}
        </span>
      </div>
      <label className={`mt-1.5 flex items-center gap-2 ${ROW_INDENT} text-xs text-slate-600`}>
        <span className="w-12 shrink-0">{t('Opacity')}</span>
        <input
          type="range"
          min={0}
          max={100}
          step={5}
          value={opacity}
          onChange={(e) => setOpacity(layerId, Number(e.target.value) / 100)}
          className="h-1 min-w-0 flex-1 accent-brand-600"
          aria-label={t('Opacity of {{title}}', { title })}
        />
        <span className="w-9 text-right tabular-nums">{opacity}%</span>
      </label>
      {open && (
        <SortableContext items={members.map((m) => m.id)} strategy={verticalListSortingStrategy}>
          <ul
            className="mt-2 space-y-1 pl-4"
            aria-label={t('Inner layers of {{title}}, top first', { title })}
          >
            {members.map((m, i) => (
              <LayerRow
                key={m.id}
                sl={m}
                position={i + 1}
                title={`${m.metadata.texugo_map_creator.source_layer ?? ''} · ${kindLabel(m.type)}`}
                info={info}
                selected={selectedId === m.id}
                member
              />
            ))}
          </ul>
        </SortableContext>
      )}
    </li>
  );
}

/** A deck.gl layer in the stack: drag, eye, select, remove. */
function DeckRow({
  spec,
  position,
  selected,
  error,
}: {
  spec: DeckLayerSpec;
  position: number;
  selected: boolean;
  error: string | undefined;
}) {
  const { t } = useTranslation();
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: DECK_PREFIX + spec.id,
  });
  const select = useComposer((s) => s.selectDeck);
  const update = useComposer((s) => s.updateDeckLayer);
  const remove = useComposer((s) => s.removeDeckLayer);
  const deckSourceType = useComposer((s) =>
    spec.source ? s.style.sources[spec.source]?.type : null,
  );
  const visible = spec.visible !== false;
  const typeLabel = LAYER_TYPES[spec.type]?.label ?? spec.type;
  const title = spec.title || typeLabel;
  const legend = deckLegend(spec, {
    other: t('All other values'),
    empty: t('(empty)'),
    from: t('From'),
    to: t('To'),
  });

  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={cn(
        'rounded-md border bg-surface p-2 text-sm',
        selected ? 'border-brand-500 ring-1 ring-brand-500' : 'border-slate-200',
        isDragging && 'relative z-10 shadow-md',
      )}
      data-deck-layer={spec.id}
    >
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          className={cn(
            iconButton,
            focusRing,
            'cursor-grab touch-none text-slate-500 hover:text-slate-700',
          )}
          aria-label={t('Reorder {{name}} (position {{position}})', { name: title, position })}
          {...attributes}
          {...listeners}
        >
          <DotsSixVertical aria-hidden className="h-4 w-4" weight="bold" />
        </button>
        <button
          type="button"
          className={cn(
            iconButton,
            focusRing,
            'hover:bg-slate-100',
            visible ? 'text-slate-700' : 'text-slate-500',
          )}
          aria-pressed={visible}
          aria-label={visible ? t('Hide {{title}}', { title }) : t('Show {{title}}', { title })}
          onClick={() => update(spec.id, (x) => ({ ...x, visible: !visible }))}
        >
          <EyeIcon open={visible} />
        </button>
        <button
          type="button"
          className="min-w-0 flex-1 truncate text-left font-medium text-slate-900 hover:underline"
          onClick={() => select(spec.id)}
          title={title}
          data-testid="layer-title"
        >
          {title}
        </button>
        {error && (
          <Warning aria-label={error} className="h-4 w-4 shrink-0 text-red-600">
            <title>{error}</title>
          </Warning>
        )}
        {(spec.data || deckSourceType === 'geojson') && (
          <OpenTableButton target={{ kind: 'deck', id: spec.id }} title={title} />
        )}
        {canLabel(spec) && (
          <button
            type="button"
            className={cn(
              iconButton,
              focusRing,
              'text-slate-500 hover:bg-slate-100 hover:text-slate-700',
            )}
            aria-label={t('Add a text layer from {{title}}', { title })}
            title={t('Add a text layer from {{title}}', { title })}
            onClick={() => void addTextLayerFrom(spec)}
          >
            <TextT aria-hidden className="h-4 w-4" />
          </button>
        )}
        <button
          type="button"
          className={cn(
            iconButton,
            'text-slate-500 hover:bg-red-50 hover:text-red-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500',
          )}
          aria-label={t('Remove {{title}}', { title })}
          onClick={() => removeWithUndo(title, () => remove(spec.id))}
        >
          <X aria-hidden className="h-4 w-4" />
        </button>
      </div>
      <div className={`mt-1 flex flex-wrap items-center gap-1.5 ${ROW_INDENT}`}>
        <Badge tone="blue">deck.gl</Badge>
        <span className="text-xs text-slate-500">{typeLabel}</span>
      </div>
      {legend && (
        <div className={`mt-1 flex flex-wrap ${ROW_INDENT}`}>
          <RowLegend title={title}>
            <DeckLegendBody view={legend} />
          </RowLegend>
        </div>
      )}
    </li>
  );
}

/**
 * The whole layer stack, top first: MapLibre layers, PMTiles groups and deck.gl
 * layers. Drag any of them to restack the map; eye, opacity, remove.
 */
export function LayerPanel({
  onAdd,
  onZoomTo,
  deckErrors = {},
}: {
  onAdd: () => void;
  /** Fit the map to a source's extent. */
  onZoomTo?: (sourceId: string) => void;
  /** deck.gl build errors by deck layer id. */
  deckErrors?: Record<string, string>;
}) {
  const { t } = useTranslation();
  const style = useComposer((s) => s.style);
  const selection = useComposer((s) => s.selection);
  const selectedId = selection?.kind === 'layer' ? selection.id : null;
  const selectedDeck = selection?.kind === 'deck' ? selection.id : null;
  const sources = useMemo(() => mapMetaOf(style).sources ?? {}, [style]);
  const reorder = useComposer((s) => s.reorderStack);
  const [addingDeck, setAddingDeck] = useState(false);
  const entries = useMemo(() => {
    const topFirst = [...dataLayers(style)].reverse();
    const others = new Set(style.layers.filter((l) => !isDataLayer(l)).map((l) => l.id));
    return stackEntries(topFirst, mapMetaOf(style).deck ?? [], others);
  }, [style]);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const onDragEnd = (e: DragEndEvent) => {
    if (!e.over || e.active.id === e.over.id) return;
    const next = reorderedStack(entries, String(e.active.id), String(e.over.id));
    if (next) reorder([...next.dataIds].reverse(), next.deck);
  };

  return (
    <section className="flex min-h-0 flex-col gap-3" aria-label={t('Map layers')}>
      <div className="flex items-center justify-between">
        <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
          {t('Layers')}
        </h2>
        <div className="flex gap-1.5">
          <Button size="sm" variant="secondary" onClick={() => setAddingDeck(true)}>
            {t('Add deck.gl')}
          </Button>
          <Button size="sm" onClick={onAdd}>
            {t('Add layer')}
          </Button>
        </div>
      </div>
      {entries.length === 0 ? (
        <p className="rounded-md border border-dashed border-slate-300 p-4 text-center text-sm text-slate-500">
          {t("No layers yet. Use 'Add layer' to put data on the map.")}
        </p>
      ) : (
        <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
          <SortableContext items={entries.map(entryId)} strategy={verticalListSortingStrategy}>
            <ul className="space-y-2" aria-label={t('Layers, top first')}>
              {entries.map((entry, i) => {
                if (entry.kind === 'deck') {
                  return (
                    <DeckRow
                      key={entryId(entry)}
                      spec={entry.spec}
                      position={i + 1}
                      selected={selectedDeck === entry.spec.id}
                      error={deckErrors[entry.spec.id]}
                    />
                  );
                }
                if (entry.kind === 'group') {
                  const gid = entry.layerId;
                  return (
                    <TilesetGroup
                      key={entryId(entry)}
                      layerId={gid}
                      members={entry.members}
                      title={sources[gid]?.title ?? gid}
                      info={sources[gid]}
                      selectedId={selectedId}
                      position={i + 1}
                      onZoomTo={onZoomTo}
                    />
                  );
                }
                const sl = entry.sl;
                const lid = sl.metadata.texugo_map_creator.layer_id;
                return (
                  <LayerRow
                    key={sl.id}
                    sl={sl}
                    position={i + 1}
                    title={
                      (sources[lid]?.title ?? lid) +
                      (sl.metadata.texugo_map_creator.geometry ? ` · ${kindLabel(sl.type)}` : '')
                    }
                    info={sources[lid]}
                    selected={selectedId === sl.id}
                    onZoomTo={onZoomTo}
                  />
                );
              })}
            </ul>
          </SortableContext>
        </DndContext>
      )}
      <AddDeckDialog open={addingDeck} onOpenChange={setAddingDeck} />
    </section>
  );
}
