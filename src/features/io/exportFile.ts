/** Download / copy the exported map document. */
import type { StyleSpecification } from 'maplibre-gl';

import { slugify } from '@/features/composer/styleModel';

export function exportText(style: StyleSpecification): string {
  return JSON.stringify(style, null, 2) + '\n';
}

export function exportFileName(title: string): string {
  return `${slugify(title) || 'map'}.style.json`;
}

export function downloadStyle(style: StyleSpecification, title: string): void {
  const blob = new Blob([exportText(style)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = exportFileName(title);
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function copyStyle(style: StyleSpecification): Promise<void> {
  await navigator.clipboard.writeText(exportText(style));
}
