interface DatasetRecord {
  id: string;
  title: string;
  source: string;
  attribution: string;
  extent: string;
  license: string;
  restrictions: string;
  record_count: number | null;
  fetched_at: string | null;
  verified_at: string | null;
  status: string;
  access: string;
}

interface Registry {
  updated_at?: string | null;
  datasets?: DatasetRecord[];
}

export async function mountSources(root: HTMLElement, status: { grid: boolean; boundaries: boolean }): Promise<void> {
  const response = await fetch('/api/data/registry');
  const registry = await response.json() as Registry;
  root.replaceChildren();
  root.append(row('Coordinate grids', status.grid ? 'Local' : 'Not generated', 'Generated in this repository. Not a downloaded directory.'));
  root.append(row('Census boundaries', status.boundaries ? 'Local' : 'Not generated', 'US Census Bureau cartographic boundaries. Public domain.'));
  for (const dataset of registry.datasets || []) {
    const count = dataset.record_count == null ? 'Live' : `${dataset.record_count} records`;
    const when = dataset.fetched_at ? `Fetched ${dataset.fetched_at.slice(0, 10)}.` : 'Not fetched.';
    const verified = dataset.verified_at ? ` Verified ${dataset.verified_at.slice(0, 10)}.` : '';
    root.append(row(
      dataset.title,
      `${label(dataset.status)} · ${count}`,
      `${dataset.source}. ${dataset.extent}. ${dataset.license}. ${when}${verified} ${dataset.restrictions}`,
    ));
  }
  if (registry.updated_at) {
    const updated = document.createElement('p');
    updated.className = 'editor-note';
    updated.textContent = `Registry updated ${registry.updated_at.slice(0, 16).replace('T', ' ')}.`;
    root.append(updated);
  }
}

function row(title: string, state: string, detail: string): HTMLElement {
  const details = document.createElement('details');
  const summary = document.createElement('summary');
  summary.textContent = `${title} — ${state}`;
  const body = document.createElement('p');
  body.className = 'editor-note';
  body.textContent = detail;
  details.append(summary, body);
  return details;
}

function label(status: string): string {
  if (status === 'imported') return 'Imported';
  if (status === 'permission_required') return 'Permission required';
  if (status === 'user') return 'Your records';
  if (status === 'live') return 'Live';
  if (status === 'unavailable') return 'Unavailable';
  return status;
}
