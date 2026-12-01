/**
 * The map creator: layers (MapLibre and deck.gl) on the left, the map in the middle,
 * the selected layer's settings on the right. New / Open / Export in the top bar.
 */
import {
  ArrowClockwise,
  ArrowCounterClockwise,
  CaretDown,
  DownloadSimple,
  FolderOpen,
  Moon,
  Sun,
} from '@phosphor-icons/react';
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useStore } from 'zustand';

import { Button } from '@/components/ui/Button';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { Dialog, DialogContent } from '@/components/ui/Dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/DropdownMenu';
import { Input } from '@/components/ui/Input';
import { Toaster } from '@/components/ui/Toaster';
import { toast } from '@/components/ui/toastStore';
import { deckLayersOf, mapMetaOf, SCHEMA_URL } from '@/document/meta';
import { AddLayerDialog } from '@/features/add-layer/AddLayerDialog';
import { DeckLayerEditor } from '@/features/deck-editor/DeckLayerEditor';
import { DeckPanel } from '@/features/deck-editor/DeckPanel';
import { ImportDialog } from '@/features/io/ImportDialog';
import { copyStyle, downloadStyle, exportText } from '@/features/io/exportFile';
import { LANGUAGES, currentLanguage, setLanguage } from '@/i18n';
import { layerExtent } from '@/map/extent';
import { dataLayers } from '@/map/styleDoc';
import { useTheme } from '@/theme';

import { BasemapMenu } from './BasemapMenu';
import { exportStyle, isDirty, mapTitle, useComposer } from './composerSlice';
import { LayerPanel } from './LayerPanel';
import { LayerSidePanel } from './LayerSidePanel';
import { MapCanvas } from './MapCanvas';
import { SceneSection } from './SceneSection';

function isTyping(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  return !!el && (el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName));
}

function JsonDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const { t } = useTranslation();
  const style = useComposer((s) => s.style);
  const view = useComposer((s) => s.view);
  const text = useMemo(
    () => (open ? exportText(exportStyle({ style, view })) : ''),
    [open, style, view],
  );
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        title={t('Map JSON')}
        description={t(
          'A MapLibre style (version 8); the map creator settings are in metadata.map_creator.',
        )}
        className="max-w-3xl"
      >
        <pre
          className="max-h-[60vh] overflow-auto rounded-md bg-slate-100 p-3 text-xs text-slate-800"
          data-testid="json-preview"
        >
          {text}
        </pre>
      </DialogContent>
    </Dialog>
  );
}

export function ComposerPage() {
  const { t, i18n } = useTranslation();
  const style = useComposer((s) => s.style);
  const selection = useComposer((s) => s.selection);
  const docVersion = useComposer((s) => s.docVersion);
  const dirty = useComposer(isDirty);
  const canUndo = useStore(useComposer.temporal, (s) => s.pastStates.length > 0);
  const canRedo = useStore(useComposer.temporal, (s) => s.futureStates.length > 0);
  const [theme, setTheme] = useTheme();
  const [addOpen, setAddOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [jsonOpen, setJsonOpen] = useState(false);
  const [confirmNew, setConfirmNew] = useState(false);
  const [deckErrors, setDeckErrors] = useState<Record<string, string>>({});

  const meta = mapMetaOf(style);
  const title = mapTitle(style);
  const selectedLayer =
    selection?.kind === 'layer' ? dataLayers(style).find((l) => l.id === selection.id) : undefined;
  const selectedDeck =
    selection?.kind === 'deck' ? deckLayersOf(style).find((d) => d.id === selection.id) : undefined;

  useEffect(() => {
    document.title = title ? `${title} · Map Creator` : 'Map Creator';
  }, [title]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || isTyping(e.target)) return;
      const k = e.key.toLowerCase();
      if (k === 'z' && !e.shiftKey) {
        e.preventDefault();
        useComposer.temporal.getState().undo();
      } else if ((k === 'z' && e.shiftKey) || k === 'y') {
        e.preventDefault();
        useComposer.temporal.getState().redo();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    if (!dirty) return;
    const onUnload = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', onUnload);
    return () => window.removeEventListener('beforeunload', onUnload);
  }, [dirty]);

  const onZoomTo = (sourceId: string) => {
    const box = layerExtent(meta.sources?.[sourceId]?.extent ?? null);
    if (box) useComposer.getState().fit(box);
  };

  const onDownload = () => {
    const s = useComposer.getState();
    downloadStyle(exportStyle(s), mapTitle(s.style));
    s.markExported();
  };

  const onCopy = async () => {
    try {
      const s = useComposer.getState();
      await copyStyle(exportStyle(s));
      s.markExported();
      toast({ title: t('Map JSON copied'), tone: 'success' });
    } catch {
      toast({ title: t('Could not copy to the clipboard'), tone: 'error' });
    }
  };

  const onNew = () => {
    if (dirty) setConfirmNew(true);
    else useComposer.getState().newMap();
  };

  return (
    <div className="flex h-dvh flex-col bg-sunken text-fg">
      <header className="flex flex-wrap items-center gap-2 border-b border-line bg-admin-nav px-3 py-2 text-admin-nav-fg">
        <div className="flex min-w-0 items-center gap-2">
          <img src="./favicon.png" alt="" aria-hidden className="h-7 w-7 rounded" />
          <span className="hidden font-semibold text-white sm:inline">Map Creator</span>
          <Input
            aria-label={t('Map title')}
            value={title}
            maxLength={200}
            onChange={(e) => useComposer.getState().setTitle(e.target.value)}
            className="h-8 w-40 max-w-full font-medium text-fg sm:w-64"
          />
          {dirty && (
            <span className="hidden text-xs text-admin-nav-muted md:inline" data-testid="dirty">
              {t('Not exported')}
            </span>
          )}
        </div>
        <div className="ml-auto flex flex-wrap items-center justify-end gap-1 sm:gap-2">
          <Button
            size="sm"
            variant="ghost"
            className="text-admin-nav-fg hover:bg-white/10"
            disabled={!canUndo}
            onClick={() => useComposer.temporal.getState().undo()}
            aria-label={t('Undo')}
            title={t('Undo (Ctrl+Z)')}
          >
            <ArrowCounterClockwise aria-hidden className="h-4 w-4" />
          </Button>
          <Button
            size="sm"
            variant="ghost"
            className="text-admin-nav-fg hover:bg-white/10"
            disabled={!canRedo}
            onClick={() => useComposer.temporal.getState().redo()}
            aria-label={t('Redo')}
            title={t('Redo (Ctrl+Shift+Z)')}
          >
            <ArrowClockwise aria-hidden className="h-4 w-4" />
          </Button>
          <BasemapMenu />
          <Button size="sm" variant="secondary" onClick={onNew}>
            {t('New')}
          </Button>
          <Button size="sm" variant="secondary" onClick={() => setImportOpen(true)}>
            <FolderOpen aria-hidden className="h-4 w-4" />
            {t('Open')}
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button size="sm" data-testid="export-menu">
                <DownloadSimple aria-hidden className="h-4 w-4" />
                {t('Export')}
                <CaretDown aria-hidden className="-ml-1 h-3.5 w-3.5" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent>
              <DropdownMenuItem onSelect={onDownload}>{t('Download style JSON')}</DropdownMenuItem>
              <DropdownMenuItem onSelect={() => void onCopy()}>{t('Copy JSON')}</DropdownMenuItem>
              <DropdownMenuItem onSelect={() => setJsonOpen(true)}>
                {t('View JSON')}
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => window.open(SCHEMA_URL, '_blank', 'noopener')}>
                {t('JSON Schema')}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                size="sm"
                variant="ghost"
                className="text-admin-nav-fg hover:bg-white/10"
                aria-label={t('Settings')}
              >
                {theme === 'dark' ? (
                  <Moon aria-hidden className="h-4 w-4" />
                ) : (
                  <Sun aria-hidden className="h-4 w-4" />
                )}
                <span className="uppercase">{currentLanguage()}</span>
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent>
              <DropdownMenuLabel>{t('Theme')}</DropdownMenuLabel>
              <DropdownMenuItem onSelect={() => setTheme('light')}>{t('Light')}</DropdownMenuItem>
              <DropdownMenuItem onSelect={() => setTheme('dark')}>{t('Dark')}</DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuLabel>{t('Language')}</DropdownMenuLabel>
              {LANGUAGES.map((l) => (
                <DropdownMenuItem key={l.value} onSelect={() => setLanguage(l.value)}>
                  {l.label}
                  {i18n.language === l.value ? ' ✓' : ''}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </header>

      {/* Phones: the layer lists above the map; the settings panel covers both. */}
      <div className="relative flex min-h-0 flex-1 flex-col md:flex-row">
        <aside className="flex max-h-[40%] w-full shrink-0 flex-col gap-5 overflow-y-auto border-b border-line bg-sunken p-3 md:max-h-none md:w-80 md:border-b-0 md:border-r">
          <LayerPanel onAdd={() => setAddOpen(true)} onZoomTo={onZoomTo} />
          <DeckPanel errors={deckErrors} />
          <SceneSection />
        </aside>
        <div className="relative min-h-0 min-w-0 flex-1">
          <MapCanvas docVersion={docVersion} onDeckErrors={setDeckErrors} />
        </div>
        {selectedLayer && (
          <LayerSidePanel
            key={selectedLayer.id}
            styleLayer={selectedLayer}
            info={meta.sources?.[selectedLayer.metadata.map_creator.layer_id]}
          />
        )}
        {selectedDeck && (
          <DeckLayerEditor
            key={selectedDeck.id}
            spec={selectedDeck}
            error={deckErrors[selectedDeck.id]}
          />
        )}
      </div>

      <AddLayerDialog open={addOpen} onOpenChange={setAddOpen} />
      <ImportDialog open={importOpen} onOpenChange={setImportOpen} dirty={dirty} />
      <JsonDialog open={jsonOpen} onOpenChange={setJsonOpen} />
      <ConfirmDialog
        open={confirmNew}
        onCancel={() => setConfirmNew(false)}
        title={t('Start a new map?')}
        confirmLabel={t('New map')}
        tone="danger"
        onConfirm={() => {
          setConfirmNew(false);
          useComposer.getState().newMap();
        }}
      >
        {t('The current map has changes that were not exported. They will be lost.')}
      </ConfirmDialog>
      <Toaster />
    </div>
  );
}
