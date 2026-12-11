import { ChangeDetectionStrategy, Component, computed, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { SelectModule } from '@openng/optimus-ui/select';
import { TableModule } from '@openng/optimus-ui/table';

export type DiffAction = 'inserted' | 'updated' | 'deleted';

export interface DiffSection {
  counts: Record<DiffAction, number>;
  items: Record<DiffAction, Record<string, unknown>[]>;
}

const MOCK_DIFF: Record<string, DiffSection> = {
  PartAsDesigned: {
    counts: { inserted: 2, updated: 1, deleted: 0 },
    items: {
      inserted: [
        { id: 'PART-001', name: 'Rotor Blade', cageCode: 'SB501' },
        { id: 'PART-002', name: 'Main Shaft', cageCode: 'SB501' }
      ],
      updated: [{ id: 'PART-099', name: 'Gearbox Housing', cageCode: 'ASD/AIA' }],
      deleted: []
    }
  },
  BreakdownElement: {
    counts: { inserted: 2, updated: 1, deleted: 1 },
    items: {
      inserted: [
        { id: 'BE-101', lcn: 'A10.01', title: 'Main Rotor Assembly' },
        { id: 'BE-102', lcn: 'A10.02', title: 'Tail Rotor Drive' }
      ],
      updated: [{ id: 'BE-045', lcn: 'B20.04', title: 'Hydraulic Manifold' }],
      deleted: [{ id: 'BE-012', lcn: 'C05.01', title: 'Legacy Sensor Mount' }]
    }
  },
  MaintenanceTask: {
    counts: { inserted: 1, updated: 1, deleted: 1 },
    items: {
      inserted: [{ id: 'TASK-310', code: 'M-001', interval: '500 FH', skill: 'MECH' }],
      updated: [{ id: 'TASK-204', code: 'M-014', interval: '250 FH', skill: 'AVIO' }],
      deleted: [{ id: 'TASK-089', code: 'M-099', interval: '100 FH', skill: 'MECH' }]
    }
  }
};

const SELECT_PT = {
  root: { class: 'inline-flex items-center justify-between gap-2 px-2.5 py-1 rounded-md border border-slate-200 bg-white text-xs text-slate-700 hover:border-slate-300 cursor-pointer select-none' },
  label: { class: 'text-xs font-medium capitalize text-slate-700' },
  dropdown: { class: 'w-3.5 h-3.5 inline-flex items-center justify-center text-slate-400 [&_svg]:w-3 [&_svg]:h-3' },
  overlay: { class: 'bg-white border border-slate-200 rounded-lg shadow-md py-1 mt-1 z-50 min-w-[8rem]' },
  list: { class: 'py-0.5 text-xs' },
  option: { class: 'px-3 py-1.5 text-xs text-slate-700 hover:bg-slate-100 cursor-pointer capitalize [&.p-select-option-selected]:bg-slate-900 [&.p-select-option-selected]:text-white' }
};

const TABLE_PT = {
  root: { class: 'bg-white rounded-xl border border-slate-200 overflow-hidden' },
  header: { class: 'px-4 py-3 border-b border-slate-200 bg-white' },
  tableContainer: { class: 'overflow-x-auto' },
  table: { class: 'w-full border-collapse text-left text-xs' },
  thead: { class: 'bg-slate-50 border-b border-slate-200' },
  tbody: { class: 'divide-y divide-slate-100 bg-white' },
  pcPaginator: {
    root: { class: 'flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 border-t border-slate-200 bg-slate-50/50 text-xs text-slate-600' },
    content: { class: 'flex flex-wrap items-center gap-1 w-full justify-end' },
    current: { class: 'mr-auto text-slate-500 tabular-nums' },
    pages: { class: 'inline-flex items-center gap-1 mx-1' },
    first: { class: 'w-7 h-7 inline-flex items-center justify-center rounded-md border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 disabled:opacity-35 disabled:pointer-events-none cursor-pointer [&_svg]:w-3 [&_svg]:h-3' },
    prev: { class: 'w-7 h-7 inline-flex items-center justify-center rounded-md border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 disabled:opacity-35 disabled:pointer-events-none cursor-pointer [&_svg]:w-3 [&_svg]:h-3' },
    next: { class: 'w-7 h-7 inline-flex items-center justify-center rounded-md border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 disabled:opacity-35 disabled:pointer-events-none cursor-pointer [&_svg]:w-3 [&_svg]:h-3' },
    last: { class: 'w-7 h-7 inline-flex items-center justify-center rounded-md border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 disabled:opacity-35 disabled:pointer-events-none cursor-pointer [&_svg]:w-3 [&_svg]:h-3' },
    page: { class: 'w-7 h-7 inline-flex items-center justify-center rounded-md text-xs font-medium cursor-pointer text-slate-600 hover:bg-slate-100 [&.p-paginator-page-selected]:bg-slate-900 [&.p-paginator-page-selected]:text-white' },
    pcRowPerPageDropdown: SELECT_PT
  }
};

@Component({
  selector: 'app-s3000l-diff-viewer',
  standalone: true,
  imports: [FormsModule, TableModule, SelectModule],
  templateUrl: './s3000l-diff-viewer.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class S3000LDiffViewerComponent {
  readonly actions: DiffAction[] = ['inserted', 'updated', 'deleted'];
  readonly dotColors: Record<DiffAction, string> = {
    inserted: 'bg-emerald-500',
    updated: 'bg-amber-500',
    deleted: 'bg-rose-500'
  };
  readonly selectPt = SELECT_PT;
  readonly tablePt = TABLE_PT;
  readonly subTablePt = { ...TABLE_PT, root: { class: 'bg-white rounded-lg border border-slate-200 overflow-hidden' } };

  readonly diffData = signal<Record<string, DiffSection>>(MOCK_DIFF);
  readonly expandedRows: Record<string, boolean> = {};
  readonly rowAction = signal<Record<string, DiffAction>>({});

  readonly rows = computed(() =>
    Object.entries(this.diffData()).map(([name, { counts, items }]) => ({
      name,
      counts,
      items,
      total: this.actions.reduce((sum, a) => sum + (counts[a] ?? 0), 0),
      options: this.actions.map((a) => ({ label: `${a} (${counts[a] ?? 0})`, value: a })),
      cols: Object.fromEntries(
        this.actions.map((a) => [a, [...new Set((items[a] ?? []).flatMap((it) => Object.keys(it)))]])
      ) as Record<DiffAction, string[]>
    }))
  );

  getAction(name: string): DiffAction {
    return this.rowAction()[name] ?? 'inserted';
  }

  setAction(name: string, action: DiffAction): void {
    this.rowAction.update((cur) => ({ ...cur, [name]: action }));
  }

  openAction(name: string, action: DiffAction): void {
    this.setAction(name, action);
    this.expandedRows[name] = true;
  }

  formatVal(v: unknown): string {
    return typeof v === 'object' && v !== null ? JSON.stringify(v) : String(v ?? '—');
  }
}
