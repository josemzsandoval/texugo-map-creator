import type { Feature, Geometry } from 'geojson';

import type { VectorFormat } from './formats';

/** Something only the user can tell: which columns hold the position, or which layer to add. */
export type Question = { kind: 'columns'; columns: string[] } | { kind: 'layer'; layers: string[] };

export interface Answers {
  lon?: string;
  lat?: string;
  layer?: string;
}

export class QuestionError extends Error {
  constructor(readonly question: Question) {
    super(question.kind);
  }
}

/** What a reader gives; `finish` (index.ts) checks and tidies the features. */
export interface Parsed {
  format: VectorFormat;
  features: Feature<Geometry | null>[];
  /** The layer read, when the file has several. */
  layer?: string;
  /** On an older datum whose shift is not known: some 100 m off. */
  approximate?: boolean;
}
