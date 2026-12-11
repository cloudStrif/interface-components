import { ChangeDetectionStrategy, Component, computed, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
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

@Component({
  selector: 'app-s3000l-diff-viewer',
  standalone: true,
  imports: [FormsModule, TableModule],
  templateUrl: './s3000l-diff-viewer.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class S3000LDiffViewerComponent {
  readonly actions: DiffAction[] = ['inserted', 'updated', 'deleted'];
  readonly actionBadge: Record<DiffAction, string> = {
    inserted: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    updated: 'bg-amber-50 text-amber-700 border-amber-200',
    deleted: 'bg-rose-50 text-rose-700 border-rose-200'
  };

  readonly diffData = signal<Record<string, DiffSection>>(MOCK_DIFF);
  readonly expandedRows: Record<string, boolean> = {};
  readonly rowAction = signal<Record<string, DiffAction>>({});

  readonly rows = computed(() =>
    Object.entries(this.diffData()).map(([name, section]) => ({
      name,
      counts: section.counts,
      items: section.items,
      total: this.actions.reduce((sum, a) => sum + (section.counts[a] ?? 0), 0)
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

  itemKeys(items: Record<string, unknown>[]): string[] {
    return [...new Set(items.flatMap((it) => Object.keys(it)))];
  }

  formatVal(v: unknown): string {
    return typeof v === 'object' && v !== null ? JSON.stringify(v) : String(v ?? '—');
  }
}
