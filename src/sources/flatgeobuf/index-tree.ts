/**
 * The spatial index of a FlatGeobuf file: a packed Hilbert R-tree, whose nodes hold a box
 * and, in the leaves, where the feature is. Each level is read at once, so a search takes
 * as many round trips as the tree has levels.
 */
import { generateLevelBounds } from 'flatgeobuf/lib/mjs/packedrtree.js';

import type { Extent } from '../raster/crs';
import type { Pages } from './pages';

const NODE_BYTES = 40;

export interface Hit {
  /** The feature's position in the file, from 0. */
  index: number;
  /** Bytes from the first feature. */
  offset: number;
  /** With its size prefix; null for the last feature, which has no next one to measure by. */
  length: number | null;
}

export interface Node {
  box: Extent;
  offset: number;
}

export class IndexTree {
  /** First and last (exclusive) node of each level; leaves first. */
  private readonly levels: [number, number][];

  constructor(
    private readonly pages: Pages,
    private readonly start: number,
    readonly count: number,
    private readonly nodeSize: number,
  ) {
    this.levels = generateLevelBounds(count, nodeSize) as [number, number][];
  }

  /** Nodes `[from, to)` of each range. */
  private async nodes(ranges: [number, number][]): Promise<Node[][]> {
    const bytes = await this.pages.read(
      ranges.map(([from, to]) => ({
        offset: this.start + from * NODE_BYTES,
        length: (to - from) * NODE_BYTES,
      })),
    );
    return bytes.map((b) => {
      const view = new DataView(b.buffer, b.byteOffset, b.byteLength);
      return Array.from({ length: Math.floor(b.length / NODE_BYTES) }, (_, i) => {
        const at = (k: number) => view.getFloat64(i * NODE_BYTES + k * 8, true);
        return {
          box: [at(0), at(1), at(2), at(3)],
          offset: Number(view.getBigUint64(i * NODE_BYTES + 32, true)),
        };
      });
    });
  }

  /** The box of the whole file. */
  async extent(): Promise<Extent> {
    const [[root] = []] = await this.nodes([[0, 1]]);
    return (root as Node).box;
  }

  /** Where the last feature starts: about the size of all of them. */
  async lastOffset(): Promise<number> {
    const [, end] = this.levels[0] as [number, number];
    const [[last] = []] = await this.nodes([[end - 1, end]]);
    return (last as Node).offset;
  }

  /** The most detailed level with up to `max` nodes, and how many features each holds. */
  async summary(max: number): Promise<{ nodes: Node[]; features: number }> {
    const i = this.levels.findIndex(([from, to]) => to - from <= max);
    const [nodes = []] = await this.nodes([this.levels[i] as [number, number]]);
    return { nodes, features: this.nodeSize ** i };
  }

  /** Up to `n` features, spread evenly over the file. */
  async leaves(n: number): Promise<Hit[]> {
    const [first] = this.levels[0] as [number, number];
    const step = Math.max(1, this.count / n);
    const picked = Array.from({ length: Math.min(n, this.count) }, (_, i) => Math.floor(i * step));
    const nodes = await this.nodes(picked.map((i) => [first + i, first + i + 1]));
    return picked.map((index, i) => ({
      index,
      offset: (nodes[i]?.[0] as Node).offset,
      length: null,
    }));
  }

  /** The features whose box meets `box`. `check` sees them all before they are read; it may throw. */
  async search(box: Extent, check: (hits: Hit[]) => void): Promise<Hit[]> {
    const [w, s, e, n] = box;
    let ranges: [number, number][] = [[0, 1]];
    for (let level = this.levels.length - 1; ; level--) {
      const [, end] = this.levels[level] as [number, number];
      const leaves = level === 0;
      const [firstLeaf] = this.levels[0] as [number, number];
      // One leaf more tells where the last feature of a group ends.
      const groups = await this.nodes(
        ranges.map(([from, to]) => [from, leaves ? Math.min(to + 1, end) : to]),
      );
      const children: [number, number][] = [];
      const hits: Hit[] = [];
      groups.forEach((group, g) => {
        const [from, to] = ranges[g] as [number, number];
        for (let i = 0; i < to - from; i++) {
          const node = group[i];
          if (!node) break;
          const [x0, y0, x1, y1] = node.box;
          if (e < x0 || n < y0 || w > x1 || s > y1) continue;
          if (leaves) {
            const next = group[i + 1];
            const length = next ? next.offset - node.offset : 0;
            hits.push({
              index: from + i - firstLeaf,
              offset: node.offset,
              length: length > 4 ? length : null,
            });
          } else {
            const [, childEnd] = this.levels[level - 1] as [number, number];
            const childTo = Math.min(node.offset + this.nodeSize, childEnd);
            const last = children[children.length - 1];
            if (last && last[1] === node.offset) last[1] = childTo;
            else children.push([node.offset, childTo]);
          }
        }
      });
      if (leaves) {
        check(hits);
        return hits;
      }
      if (!children.length) return [];
      ranges = children;
    }
  }
}
