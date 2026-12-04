/**
 * zod schemas for Texugo Map Creator's part of the document (`metadata.texugo_map_creator`).
 * Kept in step with public/schemas/texugo-map-creator-v1.schema.json; the MapLibre part is
 * checked by the style spec's own validator (src/document/validate.ts).
 */
import { z } from 'zod';

import { DECK_LAYER_TYPES } from '@/deck/types';

import { SOURCE_KINDS } from './meta';

const extent = z.tuple([z.number(), z.number(), z.number(), z.number()]);

export const sourceInfoSchema = z
  .object({
    kind: z.enum(SOURCE_KINDS as unknown as [string, ...string[]]),
    title: z.string(),
    url: z.string().optional(),
    params: z.record(z.union([z.string(), z.number(), z.boolean()])).optional(),
    extent: extent.optional(),
    inner_layers: z
      .array(z.object({ id: z.string(), fields: z.record(z.string()).optional() }).passthrough())
      .optional(),
    legends: z
      .array(z.object({ layer: z.string(), title: z.string(), url: z.string() }).passthrough())
      .optional(),
    feature_count: z.number().int().nonnegative().optional(),
    overview: z
      .object({ minzoom: z.number().min(0).max(24) })
      .passthrough()
      .optional(),
  })
  .passthrough();

const deckCategorizedSchema = z
  .object({
    type: z.literal('categorized'),
    field: z.string(),
    ramp: z.string(),
    categories: z.array(
      z
        .object({
          value: z.union([z.string(), z.number(), z.boolean()]),
          color: z.string(),
          label: z.string().optional(),
          visible: z.boolean().optional(),
        })
        .passthrough(),
    ),
    other: z.object({ color: z.string(), visible: z.boolean() }).passthrough(),
  })
  .passthrough();

export const deckLayerSchema = z
  .object({
    id: z.string().min(1),
    type: z.enum(DECK_LAYER_TYPES),
    title: z.string().optional(),
    source: z.string().optional(),
    data: z.string().optional(),
    beforeId: z.string().optional(),
    visible: z.boolean().optional(),
    opacity: z.number().min(0).max(1).optional(),
    minzoom: z.number().min(0).max(24).optional(),
    maxzoom: z.number().min(0).max(24).optional(),
    filter: z.unknown().optional(),
    props: z.record(z.unknown()),
    style: deckCategorizedSchema.optional(),
  })
  .passthrough()
  .refine((d) => !!d.source || !!d.data, { message: 'needs a "source" or a "data" URL' });

export const mapMetaSchema = z
  .object({
    schema_version: z.literal(1),
    title: z.string().optional(),
    description: z.string().optional(),
    sources: z.record(sourceInfoSchema).optional(),
    deck: z.array(deckLayerSchema).optional(),
  })
  .passthrough();

const labelSchema = z
  .object({ field: z.string(), size: z.number(), color: z.string(), halo: z.string() })
  .passthrough();
const markerSchema = z.object({ url: z.string(), size: z.number() }).passthrough();

export const layerMetaSchema = z
  .object({
    layer_id: z.string(),
    renderer: z.object({ type: z.string() }).passthrough().nullable().optional(),
    filter: z.object({}).passthrough().nullable().optional(),
    label: labelSchema.nullable().optional(),
    stroke: z
      .object({ opacity: z.number(), width: z.number() })
      .passthrough()
      .nullable()
      .optional(),
    opacity: z.number().min(0).max(1).optional(),
    marker: markerSchema.nullable().optional(),
    source_layer: z.string().optional(),
    geometry: z.enum(['point', 'line', 'polygon']).optional(),
  })
  .passthrough();

/** "deck.2.props: Required" style messages. */
export function zodMessages(prefix: string, e: z.ZodError): string[] {
  return e.issues.map((i) => {
    const path = [prefix, ...i.path].filter((p) => p !== '').join('.');
    return `${path}: ${i.message}`;
  });
}
