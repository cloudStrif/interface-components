import { Component, OnInit, ChangeDetectionStrategy, signal, computed, ElementRef, viewChild, HostListener } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { CdkDragEnd, DragDropModule } from '@angular/cdk/drag-drop';
import { IRModelJSON, IREntity } from '../../models/ir-model';
import { MOCK_IR_MODEL_JSON } from '../../mock-data/mock-ir-model.data';

export type SchemaViewMode = 'diagram' | 'table' | 'enums';
export interface EntityPosition { x: number; y: number; }
export interface RelationshipWire {
  id: string; sourceEntity: string; sourceColumn: string; targetEntity: string; targetColumn: string;
  label: string; path: string; startX: number; startY: number; endX: number; endY: number; midX: number; midY: number;
}

const DOMAIN_LABELS: Record<string, string> = {
  PBS: 'Structure & PBS', MTA: 'Maintenance & Tâches', FMECA: 'Fiabilité & FMECA',
  LORA: 'LORA Analyse', SUPPORT: 'Outillages & GSE', CONSUMABLE: 'Consommables & Rechanges',
  ATA: 'Systèmes ATA', OPS: 'Opérations & Profils', ORG: 'Organisations & Contrats'
};

const DOMAIN_RULES: [string, string[]][] = [
  ['PBS', ['pbs', 'hardware', 'breakdown', 'structural', 'physical', 'zone']],
  ['MTA', ['task', 'maint', 'interval']],
  ['FMECA', ['fmeca', 'failure', 'hazard']],
  ['LORA', ['lora', 'repair', 'economic']],
  ['SUPPORT', ['support', 'tool', 'bench']],
  ['CONSUMABLE', ['consumable', 'hazardous', 'spares']],
  ['ATA', ['system', 'avionics', 'engine', 'fuel']],
  ['ORG', ['org', 'contract', 'warranty']]
];

const SQL_BADGES: [string[], string][] = [
  [['UUID', 'ID'], 'bg-purple-50 text-purple-700 border-purple-200'],
  [['INT', 'NUMERIC', 'DECIMAL', 'DOUBLE'], 'bg-emerald-50 text-emerald-700 border-emerald-200'],
  [['CHAR', 'TEXT'], 'bg-blue-50 text-blue-700 border-blue-200'],
  [['TIME', 'DATE'], 'bg-amber-50 text-amber-700 border-amber-200'],
  [['BOOL'], 'bg-rose-50 text-rose-700 border-rose-200']
];

const WIRE_STYLES = {
  hovered: { stroke: '#4338ca', width: '2.2', marker: 'url(#m-hov)' },
  outgoing: { stroke: '#4f46e5', width: '1.8', marker: 'url(#m-out)' },
  incoming: { stroke: '#059669', width: '1.8', marker: 'url(#m-in)' },
  inactive: { stroke: '#94a3b8', width: '1.2', marker: 'url(#m-def)' }
};

@Component({
  selector: 'app-schema-viewer',
  standalone: true,
  imports: [CommonModule, FormsModule, DragDropModule],
  templateUrl: './schema-viewer.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class SchemaViewerComponent implements OnInit {
  public readonly modelData = signal<IRModelJSON>(MOCK_IR_MODEL_JSON);
  public readonly activeViewMode = signal<SchemaViewMode>('diagram');
  public readonly selectedEntity = signal<IREntity | null>(null);
  public readonly hoveredEntity = signal<string | null>(null);
  public readonly hoveredWire = signal<RelationshipWire | null>(null);
  public readonly focusMode = signal(true);
  public readonly inspectorTab = signal<'columns' | 'relations'>('columns');
  public readonly inspectorColumnSearch = signal('');
  public readonly searchQuery = signal('');
  public readonly selectedDomain = signal('ALL');
  public readonly zoomLevel = signal(1);
  public readonly entityPositions = signal<Record<string, EntityPosition>>({});
  public readonly canvasRef = viewChild<ElementRef<HTMLDivElement>>('canvasContainer');

  public readonly enumsCount = computed(() => Object.keys(this.modelData().enums || {}).length);
  public readonly viewTabs = computed<{ id: SchemaViewMode; label: string }[]>(() => [
    { id: 'diagram', label: 'Diagramme' },
    { id: 'table', label: 'Tableau' },
    { id: 'enums', label: `Enums (${this.enumsCount()})` }
  ]);

  public readonly availableDomains = computed(() => {
    const entities = Object.values(this.modelData().entities || {});
    const counts: Record<string, number> = {};
    entities.forEach(e => { const d = this.getEntityDomain(e); counts[d] = (counts[d] || 0) + 1; });
    return [
      { id: 'ALL', label: 'Toutes les tables', count: entities.length },
      ...Object.entries(counts).map(([id, count]) => ({ id, label: DOMAIN_LABELS[id] || id, count }))
    ];
  });

  public readonly canvasDimensions = computed(() => {
    const pos = Object.values(this.entityPositions());
    if (!pos.length) return { width: 3200, height: 2600 };
    return {
      width: Math.max(3000, Math.max(...pos.map(p => p.x)) + 500),
      height: Math.max(2200, Math.max(...pos.map(p => p.y)) + 650)
    };
  });

  public readonly filteredEntities = computed(() => {
    let list = Object.values(this.modelData().entities || {});
    const domain = this.selectedDomain();
    if (domain !== 'ALL') list = list.filter(e => this.getEntityDomain(e) === domain);
    const q = this.searchQuery().trim().toLowerCase();
    if (!q) return list;
    return list.filter(e =>
      e.name.toLowerCase().includes(q) || (e.tableName || '').toLowerCase().includes(q) ||
      e.columns?.some(c => c.name.toLowerCase().includes(q) || c.columnName.toLowerCase().includes(q) || c.sqlType.toLowerCase().includes(q))
    );
  });

  public readonly filteredEnums = computed(() => {
    const list = Object.values(this.modelData().enums || {});
    const q = this.searchQuery().trim().toLowerCase();
    return q ? list.filter(en => en.name.toLowerCase().includes(q) || (en.tableName || '').toLowerCase().includes(q) || en.values.some(v => v.toLowerCase().includes(q))) : list;
  });

  public readonly relationshipWires = computed<RelationshipWire[]>(() => {
    const wires: RelationshipWire[] = [];
    for (const [name, entity] of Object.entries(this.modelData().entities || {})) {
      const sPos = this.getPos(name);
      if (!sPos) continue;
      const sH = this.cardHeight(entity);
      entity.columns.forEach((col, idx) => {
        if (!col.isForeignKey || !col.referencesEntity) return;
        const target = this.resolveEntity(col.referencesEntity);
        const tPos = target ? this.getPos(target.name) : null;
        if (!target || !tPos) return;
        wires.push({
          id: `${entity.name}_${col.columnName}_to_${target.name}`,
          sourceEntity: entity.name, sourceColumn: col.columnName, targetEntity: target.name, targetColumn: 'id',
          label: `${col.columnName} ➔ ${target.name}`,
          ...this.computeAnchors(sPos, sH, tPos, this.cardHeight(target), idx)
        });
      });
    }
    return wires;
  });

  public readonly visibleWires = computed(() => {
    const all = this.relationshipWires();
    if (!this.focusMode()) return all;
    const active = this.hoveredEntity() || this.selectedEntity()?.name;
    return active ? all.filter(w => w.sourceEntity === active || w.targetEntity === active) : all.slice(0, 35);
  });

  public readonly selectedEntityRelations = computed(() => {
    const sel = this.selectedEntity();
    if (!sel) return null;
    const entities = this.modelData().entities;
    const outgoing = sel.columns.filter(c => c.isForeignKey && c.referencesEntity).map(c => ({
      column: c.columnName, entity: c.referencesEntity!, table: entities[c.referencesEntity!]?.tableName || ''
    }));
    const incoming = Object.values(entities).filter(o => o.name !== sel.name).flatMap(o =>
      o.columns.filter(c => c.isForeignKey && c.referencesEntity === sel.name).map(c => ({ column: c.columnName, entity: o.name, table: o.tableName }))
    );
    return { outgoing, incoming, total: outgoing.length + incoming.length };
  });

  public readonly filteredInspectorColumns = computed(() => {
    const entity = this.selectedEntity();
    if (!entity) return [];
    const q = this.inspectorColumnSearch().trim().toLowerCase();
    return q ? entity.columns.filter(c => c.columnName.toLowerCase().includes(q) || c.name.toLowerCase().includes(q) || c.sqlType.toLowerCase().includes(q) || (c.referencesEntity || '').toLowerCase().includes(q)) : entity.columns;
  });

  ngOnInit(): void {
    this.initializeEntityPositions(Object.keys(this.modelData().entities || {}));
  }

  public initializeEntityPositions(names: string[], cols = 5): void {
    const positions: Record<string, EntityPosition> = {};
    names.forEach((n, i) => { positions[n] = { x: 60 + (i % cols) * 480, y: 60 + Math.floor(i / cols) * 530 }; });
    this.entityPositions.set(positions);
  }

  public clusterConnectedEntities(): void {
    const sel = this.selectedEntity(), rels = this.selectedEntityRelations();
    if (!sel || !rels) return;
    const pos = { ...this.entityPositions() }, cx = 540, cy = 160;
    pos[sel.name] = { x: cx, y: cy };
    [...new Set(rels.outgoing.map(o => o.entity))].forEach((n, i) => { pos[n] = { x: cx + 480, y: cy + i * 500 }; });
    [...new Set(rels.incoming.map(i => i.entity))].forEach((n, i) => { pos[n] = { x: Math.max(40, cx - 480), y: cy + i * 500 }; });
    this.entityPositions.set(pos);
    this.focusAndScrollToEntity(sel.name);
  }

  public getEntityDomain(entity: IREntity): string {
    const m = (entity.documentation || '').match(/domaine\s+([A-Za-z0-9_-]+)/i);
    if (m?.[1]) return m[1].toUpperCase();
    const text = `${entity.name} ${entity.tableName || ''}`.toLowerCase();
    return DOMAIN_RULES.find(([, keys]) => keys.some(k => text.includes(k)))?.[0] || 'OPS';
  }

  public onDomainChange(domainId: string): void {
    this.selectedDomain.set(domainId);
    this.initializeEntityPositions(this.filteredEntities().map(e => e.name), domainId === 'ALL' ? 5 : 3);
  }

  public resolveEntity(ref?: string | null): IREntity | null {
    if (!ref) return null;
    const entities = this.modelData().entities || {};
    if (entities[ref]) return entities[ref];
    const clean = ref.trim().toLowerCase().replace(/^(s3000l:|sbd_|tbl_|rel_)/, '');
    return Object.values(entities).find(e =>
      [e.name, e.tableName].some(v => v && (v.toLowerCase() === ref.trim().toLowerCase() || v.toLowerCase().replace(/^(s3000l:|sbd_|tbl_|rel_)/, '') === clean))
    ) || null;
  }

  private cardHeight(e: IREntity): number {
    return 46 + Math.min(e.columns?.length || 0, 12) * 28 + (e.documentation ? 26 : 0);
  }

  private getPos(name: string): EntityPosition | null {
    const p = this.entityPositions();
    if (p[name]) return p[name];
    const r = this.resolveEntity(name);
    return r ? p[r.name] || null : null;
  }

  private computeAnchors(s: EntityPosition, sH: number, t: EntityPosition, tH: number, colIdx: number) {
    const w = 340;
    const sY = Math.max(s.y + 22, Math.min(s.y + sH - 14, s.y + 46 + Math.min(colIdx, 11) * 28 + 14));
    const tY = Math.max(t.y + 22, Math.min(t.y + tH - 14, t.y + 60));
    let startX = s.x + w, startY = sY, endX = t.x, endY = tY, path = '';

    if (t.x >= s.x + w + 30) {
      const dx = Math.max((endX - startX) * 0.45, 30);
      path = `M ${startX} ${startY} C ${startX + dx} ${startY}, ${endX - dx} ${endY}, ${endX} ${endY}`;
    } else if (t.x + w + 30 <= s.x) {
      startX = s.x; endX = t.x + w;
      const dx = Math.max((startX - endX) * 0.45, 30);
      path = `M ${startX} ${startY} C ${startX - dx} ${startY}, ${endX + dx} ${endY}, ${endX} ${endY}`;
    } else if (t.y >= s.y + sH || t.y + tH <= s.y) {
      startX = s.x + w * 0.5; endX = t.x + w * 0.5;
      const down = t.y >= s.y + sH;
      startY = down ? s.y + sH : s.y; endY = down ? t.y : t.y + tH;
      const dy = Math.max(Math.abs(endY - startY) * 0.45, 30) * (down ? 1 : -1);
      path = `M ${startX} ${startY} C ${startX} ${startY + dy}, ${endX} ${endY - dy}, ${endX} ${endY}`;
    } else {
      const right = t.x >= s.x, offset = right ? 60 : -60;
      startX = right ? s.x + w : s.x; endX = right ? t.x + w : t.x;
      path = `M ${startX} ${startY} C ${startX + offset} ${startY}, ${endX + offset} ${endY}, ${endX} ${endY}`;
    }
    return { startX, startY, endX, endY, path, midX: (startX + endX) / 2, midY: (startY + endY) / 2 };
  }

  public onDragEnded(event: CdkDragEnd, name: string): void {
    const prev = this.entityPositions()[name] || { x: 0, y: 0 };
    this.entityPositions.update(pos => ({
      ...pos,
      [name]: { x: Math.max(20, Math.round(prev.x + event.distance.x)), y: Math.max(20, Math.round(prev.y + event.distance.y)) }
    }));
    event.source.reset();
  }

  public getWireRole(w: RelationshipWire): keyof typeof WIRE_STYLES {
    if (this.hoveredWire()?.id === w.id) return 'hovered';
    const active = this.hoveredEntity() || this.selectedEntity()?.name;
    if (!active) return 'inactive';
    return w.sourceEntity === active ? 'outgoing' : w.targetEntity === active ? 'incoming' : 'inactive';
  }

  public getWireStyle(w: RelationshipWire) { return WIRE_STYLES[this.getWireRole(w)]; }

  public getEntityStatus(name: string): 'selected' | 'target_fk' | 'source_fk' | 'none' {
    const active = this.hoveredEntity() || this.selectedEntity()?.name;
    if (!active) return 'none';
    if (name === active) return 'selected';
    const wires = this.relationshipWires();
    if (wires.some(w => w.sourceEntity === active && w.targetEntity === name)) return 'target_fk';
    return wires.some(w => w.targetEntity === active && w.sourceEntity === name) ? 'source_fk' : 'none';
  }

  public focusAndScrollToEntity(name: string): void {
    const entity = this.modelData().entities[name], pos = this.entityPositions()[name], el = this.canvasRef()?.nativeElement;
    if (entity) this.selectedEntity.set(entity);
    if (pos && el) el.scrollTo({ left: Math.max(0, pos.x * this.zoomLevel() - el.clientWidth / 2 + 170), top: Math.max(0, pos.y * this.zoomLevel() - el.clientHeight / 2 + 220), behavior: 'smooth' });
  }

  @HostListener('document:keydown.escape')
  public onEscapeKey(): void { this.selectedEntity.set(null); this.hoveredWire.set(null); }

  public getSqlBadge(sqlType: string): string {
    const up = (sqlType || '').toUpperCase();
    return SQL_BADGES.find(([keys]) => keys.some(k => up.includes(k)))?.[1] || 'bg-slate-50 text-slate-700 border-slate-200';
  }

  public setZoom(delta?: number): void {
    this.zoomLevel.update(z => delta === undefined ? 1 : Math.min(1.8, Math.max(0.4, +(z + delta).toFixed(2))));
  }
}
