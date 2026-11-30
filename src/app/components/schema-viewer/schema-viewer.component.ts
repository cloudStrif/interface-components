import {
  Component,
  OnInit,
  ChangeDetectionStrategy,
  Signal,
  WritableSignal,
  signal,
  computed,
  ElementRef,
  viewChild,
  HostListener,
  effect
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterModule } from '@angular/router';
import { CdkDragEnd, DragDropModule } from '@angular/cdk/drag-drop';
import {
  IRModelJSON,
  IREntity,
  IRColumn,
  IRJoinTable,
  IREnum,
  IRSimpleType,
  IRValueType
} from '../../models/ir-model';
import { MOCK_IR_MODEL_JSON } from '../../mock-data/mock-ir-model.data';

export type SchemaViewMode = 'graph' | 'dictionary' | 'types' | 'ddl' | 'json';

export interface EntityPosition {
  x: number;
  y: number;
}

export interface RelationshipWire {
  id: string;
  sourceEntity: string;
  sourceColumn: string;
  targetEntity: string;
  targetColumn: string;
  kind: 'fk' | 'join';
  label: string;
  path: string;
  startX: number;
  startY: number;
  endX: number;
  endY: number;
  midX: number;
  midY: number;
  direction: 'left-to-right' | 'right-to-left';
}

@Component({
  selector: 'app-schema-viewer',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterModule, DragDropModule],
  templateUrl: './schema-viewer.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class SchemaViewerComponent implements OnInit {
  /** Modèle IR principal chargé */
  public readonly modelData: WritableSignal<IRModelJSON> = signal(MOCK_IR_MODEL_JSON);

  /** Mode d'affichage actif */
  public readonly activeViewMode: WritableSignal<SchemaViewMode> = signal('graph');

  /** Entité actuellement sélectionnée pour inspection */
  public readonly selectedEntity: WritableSignal<IREntity | null> = signal(null);

  /** Entité survolée */
  public readonly hoveredEntity: WritableSignal<string | null> = signal(null);

  /** Câble actuellement survolé */
  public readonly hoveredWire: WritableSignal<RelationshipWire | null> = signal(null);

  /** Mode focus : n'affiche que les relations de la table active pour éliminer le bruit visuel */
  public readonly focusMode: WritableSignal<boolean> = signal(true);

  /** Onglet actif dans le volet d'inspection flottant */
  public readonly inspectorTab: WritableSignal<'columns' | 'relations' | 'ddl'> = signal('columns');

  /** Recherche textuelle dans les colonnes de l'inspecteur */
  public readonly inspectorColumnSearch: WritableSignal<string> = signal('');

  /** Terme de recherche global */
  public readonly searchQuery: WritableSignal<string> = signal('');

  /** Domaine métier sélectionné pour filtrer et aérer le schéma (PBS, MTA, FMECA...) */
  public readonly selectedDomain: WritableSignal<string> = signal('ALL');

  /** Niveau de zoom du canvas ERD */
  public readonly zoomLevel: WritableSignal<number> = signal(1);

  /** Largeur standard d'une carte d'entité en pixels */
  public readonly cardWidth = 330;

  /** Coordonnées (x, y) de chaque table sur le canvas */
  public readonly entityPositions: WritableSignal<Record<string, EntityPosition>> = signal({});

  /** Référence du conteneur canvas */
  public readonly canvasRef = viewChild<ElementRef<HTMLDivElement>>('canvasContainer');

  /** État de copie du code SQL ou JSON */
  public readonly isCopied: WritableSignal<boolean> = signal(false);

  /** Modal d'import de JSON personnalisé */
  public readonly showImportModal: WritableSignal<boolean> = signal(false);
  public customJsonInput = '';
  public importError: WritableSignal<string | null> = signal(null);

  constructor() {
    // Recalculer les positions si le modèle change
    effect(() => {
      const model = this.modelData();
      if (model?.entities) {
        this.initializeEntityPositions(Object.keys(model.entities));
      }
    });
  }

  ngOnInit(): void {
    const entityNames = Object.keys(this.modelData().entities);
    this.initializeEntityPositions(entityNames);
    // On ne sélectionne pas d'entité d'office afin de préserver l'espace du canvas dégagé
    this.selectedEntity.set(null);
  }

  /**
   * Positionne les tables sur une grille élégante multi-colonnes
   */
  public initializeEntityPositions(entityNames: string[], cols = 5): void {
    const positions: Record<string, EntityPosition> = {};
    const cardWidth = 340;
    const cardHeight = 440;
    const gapX = 140;
    const gapY = 90;
    const startX = 60;
    const startY = 60;

    entityNames.forEach((name, idx) => {
      const col = idx % cols;
      const row = Math.floor(idx / cols);
      positions[name] = {
        x: startX + col * (cardWidth + gapX),
        y: startY + row * (cardHeight + gapY)
      };
    });

    this.entityPositions.set(positions);
  }

  /**
   * Rapproche instantanément la table sélectionnée et toutes ses tables liées (Mode Voisinage)
   * Permet d'avoir une vue cristalline de toutes les relations directes à 100% de zoom sans dézoomer !
   */
  public clusterConnectedEntities(): void {
    const selected = this.selectedEntity();
    if (!selected) return;

    const rels = this.selectedEntityRelations();
    if (!rels) return;

    const currentPositions = { ...this.entityPositions() };
    const cardWidth = 340;
    const cardHeight = 440;
    const gapX = 140;
    const gapY = 60;

    // Table active au centre
    const centerX = 540;
    const centerY = 160;
    currentPositions[selected.name] = { x: centerX, y: centerY };

    // Relations sortantes (tables cibles) positionnées immédiatement à droite
    const uniqueOutgoing = Array.from(new Set(rels.outgoing.map(o => o.targetEntity)));
    uniqueOutgoing.forEach((targetName, idx) => {
      currentPositions[targetName] = {
        x: centerX + cardWidth + gapX,
        y: centerY + idx * (cardHeight + gapY)
      };
    });

    // Relations entrantes (tables sources) positionnées immédiatement à gauche
    const uniqueIncoming = Array.from(new Set(rels.incoming.map(i => i.sourceEntity)));
    uniqueIncoming.forEach((sourceName, idx) => {
      currentPositions[sourceName] = {
        x: Math.max(40, centerX - cardWidth - gapX),
        y: centerY + idx * (cardHeight + gapY)
      };
    });

    this.entityPositions.set(currentPositions);
    this.focusAndScrollToEntity(selected.name);
  }

  /**
   * Domaines métier disponibles calculés dynamiquement
   */
  public readonly availableDomains = computed(() => {
    const entities = Object.values(this.modelData().entities || {});
    const domainCounts: Record<string, number> = {};

    entities.forEach(e => {
      const d = this.getEntityDomain(e);
      domainCounts[d] = (domainCounts[d] || 0) + 1;
    });

    const list = [
      { id: 'ALL', label: 'Toutes les tables', count: entities.length }
    ];

    for (const [d, count] of Object.entries(domainCounts)) {
      list.push({ id: d, label: this.getDomainLabel(d), count });
    }

    return list;
  });

  /**
   * Détecte le domaine métier d'une entité
   */
  public getEntityDomain(entity: IREntity): string {
    const doc = entity.documentation || '';
    const match = doc.match(/domaine\s+([A-Za-z0-9_-]+)/i);
    if (match && match[1]) return match[1].toUpperCase();

    const name = entity.name.toLowerCase();
    const tbl = (entity.tableName || '').toLowerCase();
    if (name.includes('pbs') || tbl.includes('pbs') || name.includes('hardware') || name.includes('breakdown') || name.includes('structural') || name.includes('physical') || name.includes('zone')) return 'PBS';
    if (name.includes('task') || tbl.includes('task') || name.includes('maint') || name.includes('interval')) return 'MTA';
    if (name.includes('fmeca') || tbl.includes('fmeca') || name.includes('failure') || name.includes('hazard')) return 'FMECA';
    if (name.includes('lora') || tbl.includes('lora') || name.includes('repair') || name.includes('economic')) return 'LORA';
    if (name.includes('support') || tbl.includes('support') || name.includes('tool') || name.includes('bench')) return 'SUPPORT';
    if (name.includes('consumable') || tbl.includes('consumable') || name.includes('hazardous') || name.includes('spares')) return 'CONSUMABLE';
    if (name.includes('system') || tbl.includes('system') || name.includes('avionics') || name.includes('engine') || name.includes('fuel')) return 'ATA';
    if (name.includes('org') || tbl.includes('org') || name.includes('contract') || name.includes('warranty')) return 'ORG';
    return 'OPS';
  }

  /**
   * Libellé en clair d'un domaine métier
   */
  public getDomainLabel(domainId: string): string {
    switch (domainId) {
      case 'PBS': return 'Structure & PBS';
      case 'MTA': return 'Maintenance & Tâches';
      case 'FMECA': return 'Fiabilité & FMECA';
      case 'LORA': return 'LORA Analyse';
      case 'SUPPORT': return 'Outillages & GSE';
      case 'CONSUMABLE': return 'Consommables & Rechanges';
      case 'ATA': return 'Systèmes ATA';
      case 'OPS': return 'Opérations & Profils';
      case 'ORG': return 'Organisations & Contrats';
      default: return domainId;
    }
  }

  /**
   * Change le filtre de domaine et réorganise la vue de façon compacte
   */
  public onDomainChange(domainId: string): void {
    this.selectedDomain.set(domainId);
    const visible = this.filteredEntities();
    const cols = domainId === 'ALL' ? 5 : 3;
    this.initializeEntityPositions(visible.map(e => e.name), cols);
  }

  /**
   * Dimensions dynamiques du canvas calculées pour englober toutes les tables
   */
  public readonly canvasDimensions: Signal<{ width: number; height: number }> = computed(() => {
    const positions = Object.values(this.entityPositions());
    if (positions.length === 0) return { width: 3200, height: 2600 };
    let maxX = 0;
    let maxY = 0;
    for (const p of positions) {
      if (p.x > maxX) maxX = p.x;
      if (p.y > maxY) maxY = p.y;
    }
    return {
      width: Math.max(3000, maxX + 500),
      height: Math.max(2200, maxY + 650)
    };
  });

  /**
   * Liste des entités filtrées par le domaine et la recherche
   */
  public readonly filteredEntities: Signal<IREntity[]> = computed(() => {
    let entities = Object.values(this.modelData().entities || {});
    const domain = this.selectedDomain();
    if (domain !== 'ALL') {
      entities = entities.filter(e => this.getEntityDomain(e) === domain);
    }
    const query = this.searchQuery().trim().toLowerCase();
    if (!query) return entities;

    return entities.filter(e => {
      const matchName = e.name.toLowerCase().includes(query);
      const matchTable = (e.tableName || '').toLowerCase().includes(query);
      const matchCol = e.columns?.some(c =>
        c.name.toLowerCase().includes(query) ||
        c.columnName.toLowerCase().includes(query) ||
        c.sqlType.toLowerCase().includes(query)
      );
      return matchName || matchTable || matchCol;
    });
  });

  /**
   * Statistiques globales du modèle
   */
  public readonly modelStats = computed(() => {
    const model = this.modelData();
    const entities = Object.values(model.entities);
    const totalColumns = entities.reduce((sum, e) => sum + e.columns.length, 0);
    const totalPks = entities.reduce((sum, e) => sum + e.columns.filter(c => c.isPrimaryKey).length, 0);
    const totalFks = entities.reduce((sum, e) => sum + e.columns.filter(c => c.isForeignKey).length, 0);
    const joinTablesCount = Object.keys(model.joinTables || {}).length;
    const enumsCount = Object.keys(model.enums || {}).length;
    const simpleTypesCount = Object.keys(model.simpleTypes || {}).length;

    return {
      entitiesCount: entities.length,
      totalColumns,
      totalPks,
      totalFks,
      joinTablesCount,
      enumsCount,
      simpleTypesCount
    };
  });

  /**
   * Résout une entité de façon robuste quel que soit le format de référence (nom, nom de table, casse, préfixe)
   */
  public resolveEntity(ref: string | null | undefined): IREntity | null {
    if (!ref) return null;
    const entities = this.modelData().entities || {};
    // 1. Clé exacte dans le dictionnaire
    if (entities[ref]) return entities[ref];

    const clean = ref.trim().toLowerCase();
    // 2. Correspondance insensible à la casse sur name
    for (const e of Object.values(entities)) {
      if (e.name && e.name.toLowerCase() === clean) return e;
    }
    // 3. Correspondance insensible à la casse sur tableName
    for (const e of Object.values(entities)) {
      if (e.tableName && e.tableName.toLowerCase() === clean) return e;
    }
    // 4. Correspondance sans préfixe technique usuel (s3000l:, sbd_, tbl_, rel_)
    const stripped = clean.replace(/^(s3000l:|sbd_|tbl_|rel_)/, '');
    for (const e of Object.values(entities)) {
      const eNameClean = (e.name || '').toLowerCase().replace(/^(s3000l:|sbd_|tbl_|rel_)/, '');
      const eTableClean = (e.tableName || '').toLowerCase().replace(/^(s3000l:|sbd_|tbl_|rel_)/, '');
      if (eNameClean === stripped || eTableClean === stripped) return e;
    }
    return null;
  }

  /**
   * Calcule la hauteur réelle d'une carte d'entité sur le canvas (en px)
   */
  public computeCardHeight(entity: IREntity): number {
    const headerHeight = 46;
    const footerHeight = entity.documentation ? 26 : 0;
    const colsCount = entity.columns ? entity.columns.length : 0;
    // Les colonnes défilent au-delà de 12 colonnes (max-h-[340px])
    const visibleCols = Math.min(colsCount, 12);
    const colsHeight = visibleCols * 28;
    return headerHeight + colsHeight + footerHeight;
  }

  /**
   * Récupère la position d'une entité en garantissant la résolution
   */
  public getEntityPos(entityName: string): EntityPosition | null {
    const positions = this.entityPositions();
    if (positions[entityName]) return positions[entityName];
    const resolved = this.resolveEntity(entityName);
    if (resolved && positions[resolved.name]) return positions[resolved.name];
    return null;
  }

  /**
   * Calcule avec exactitude géométrique les points d'ancrage sur le périmètre des cartes
   * Garantit que la ligne touche TOUJOURS la bordure de chaque carte sans flotter dans le vide
   */
  public computeAnchors(
    sourcePos: EntityPosition,
    sourceHeight: number,
    targetPos: EntityPosition,
    targetHeight: number,
    sourceColIdx: number
  ): {
    startX: number;
    startY: number;
    endX: number;
    endY: number;
    path: string;
    midX: number;
    midY: number;
    direction: 'left-to-right' | 'right-to-left';
  } {
    const cardWidth = 340;
    const headerHeight = 46;
    const colHeight = 28;

    // Y spécifique de la colonne source
    const rawColY = sourcePos.y + headerHeight + Math.min(sourceColIdx, 11) * colHeight + colHeight / 2;
    // Clamping strict à l'intérieur de la hauteur de la carte source
    const clampedColY = Math.max(sourcePos.y + 22, Math.min(sourcePos.y + sourceHeight - 14, rawColY));

    // Y cible (niveau de la clé primaire id)
    const targetPkY = Math.max(targetPos.y + 22, Math.min(targetPos.y + targetHeight - 14, targetPos.y + headerHeight + 14));

    let startX: number;
    let startY: number;
    let endX: number;
    let endY: number;
    let direction: 'left-to-right' | 'right-to-left';
    let path: string;

    // 1. Cible à droite (espace horizontal suffisant)
    if (targetPos.x >= sourcePos.x + cardWidth + 30) {
      direction = 'left-to-right';
      startX = sourcePos.x + cardWidth; // Bord droit strict de la table source
      startY = clampedColY;
      endX = targetPos.x;               // Bord gauche strict de la table cible
      endY = targetPkY;

      const dx = Math.max((endX - startX) * 0.45, 30);
      path = `M ${startX} ${startY} C ${startX + dx} ${startY}, ${endX - dx} ${endY}, ${endX} ${endY}`;
    }
    // 2. Cible à gauche (espace horizontal suffisant)
    else if (targetPos.x + cardWidth + 30 <= sourcePos.x) {
      direction = 'right-to-left';
      startX = sourcePos.x;             // Bord gauche strict de la table source
      startY = clampedColY;
      endX = targetPos.x + cardWidth;   // Bord droit strict de la table cible
      endY = targetPkY;

      const dx = Math.max((startX - endX) * 0.45, 30);
      path = `M ${startX} ${startY} C ${startX - dx} ${startY}, ${endX + dx} ${endY}, ${endX} ${endY}`;
    }
    // 3. Superposition horizontale : cartes l'une au-dessus de l'autre
    else {
      // Cible en-dessous
      if (targetPos.y >= sourcePos.y + sourceHeight) {
        direction = 'left-to-right';
        startX = sourcePos.x + cardWidth * 0.5;
        startY = sourcePos.y + sourceHeight; // Bord inférieur strict de la source
        endX = targetPos.x + cardWidth * 0.5;
        endY = targetPos.y;                  // Bord supérieur strict de la cible

        const dy = Math.max((endY - startY) * 0.45, 30);
        path = `M ${startX} ${startY} C ${startX} ${startY + dy}, ${endX} ${endY - dy}, ${endX} ${endY}`;
      }
      // Cible au-dessus
      else if (targetPos.y + targetHeight <= sourcePos.y) {
        direction = 'right-to-left';
        startX = sourcePos.x + cardWidth * 0.5;
        startY = sourcePos.y;                // Bord supérieur strict de la source
        endX = targetPos.x + cardWidth * 0.5;
        endY = targetPos.y + targetHeight;   // Bord inférieur strict de la cible

        const dy = Math.max((startY - endY) * 0.45, 30);
        path = `M ${startX} ${startY} C ${startX} ${startY - dy}, ${endX} ${endY + dy}, ${endX} ${endY}`;
      }
      // Cartes proches ou en diagonale serrée
      else {
        if (targetPos.x >= sourcePos.x) {
          direction = 'left-to-right';
          startX = sourcePos.x + cardWidth;
          startY = clampedColY;
          endX = targetPos.x + cardWidth;
          endY = targetPkY;
          const offset = 60;
          path = `M ${startX} ${startY} C ${startX + offset} ${startY}, ${endX + offset} ${endY}, ${endX} ${endY}`;
        } else {
          direction = 'right-to-left';
          startX = sourcePos.x;
          startY = clampedColY;
          endX = targetPos.x;
          endY = targetPkY;
          const offset = 60;
          path = `M ${startX} ${startY} C ${startX - offset} ${startY}, ${endX - offset} ${endY}, ${endX} ${endY}`;
        }
      }
    }

    const midX = (startX + endX) / 2;
    const midY = (startY + endY) / 2;

    return { startX, startY, endX, endY, path, midX, midY, direction };
  }

  /**
   * Câbles de relations SVG calculés dynamiquement entre les tables
   */
  public readonly relationshipWires: Signal<RelationshipWire[]> = computed(() => {
    const model = this.modelData();
    const wires: RelationshipWire[] = [];

    // 1. Clés étrangères directes (1:N ou 1:1)
    for (const [entityName, entity] of Object.entries(model.entities || {})) {
      const sourcePos = this.getEntityPos(entityName);
      if (!sourcePos) continue;
      const sourceHeight = this.computeCardHeight(entity);

      entity.columns.forEach((col, colIdx) => {
        if (col.isForeignKey && col.referencesEntity) {
          const targetEntity = this.resolveEntity(col.referencesEntity);
          if (!targetEntity) return;

          const targetPos = this.getEntityPos(targetEntity.name);
          if (!targetPos) return;

          const targetHeight = this.computeCardHeight(targetEntity);
          const anchors = this.computeAnchors(sourcePos, sourceHeight, targetPos, targetHeight, colIdx);

          wires.push({
            id: `${entity.name}_${col.columnName}_to_${targetEntity.name}`,
            sourceEntity: entity.name,
            sourceColumn: col.columnName,
            targetEntity: targetEntity.name,
            targetColumn: 'id',
            kind: 'fk',
            label: `${col.columnName} ➔ ${targetEntity.name}`,
            ...anchors
          });
        }
      });
    }

    // 2. Tables de jonction N:M
    for (const [joinName, join] of Object.entries(model.joinTables || {})) {
      const leftEntity = this.resolveEntity(join.leftEntity);
      const rightEntity = this.resolveEntity(join.rightEntity);
      if (!leftEntity || !rightEntity) continue;

      const leftPos = this.getEntityPos(leftEntity.name);
      const rightPos = this.getEntityPos(rightEntity.name);
      if (!leftPos || !rightPos) continue;

      const leftHeight = this.computeCardHeight(leftEntity);
      const rightHeight = this.computeCardHeight(rightEntity);
      const anchors = this.computeAnchors(leftPos, leftHeight, rightPos, rightHeight, 0);

      wires.push({
        id: `join_${joinName}`,
        sourceEntity: leftEntity.name,
        sourceColumn: join.leftColumn,
        targetEntity: rightEntity.name,
        targetColumn: join.rightColumn,
        kind: 'join',
        label: `N:M via ${join.tableName}`,
        ...anchors
      });
    }

    return wires;
  });

  /**
   * Câbles visibles sur le canvas (filtrés par le mode focus pour une clarté absolue)
   */
  public readonly visibleWires: Signal<RelationshipWire[]> = computed(() => {
    const all = this.relationshipWires();
    const active = this.hoveredEntity() || this.selectedEntity()?.name;
    const isFocus = this.focusMode();

    if (!isFocus) {
      return all;
    }

    // En mode focus, si une table est active, on n'affiche que ses relations directes
    if (active) {
      return all.filter(w => w.sourceEntity === active || w.targetEntity === active);
    }

    // Si aucune table n'est sélectionnée en mode focus, on affiche un sous-ensemble léger
    return all.slice(0, 35);
  });

  /**
   * Relations détaillées de l'entité sélectionnée pour l'inspecteur
   */
  public readonly selectedEntityRelations = computed(() => {
    const selected = this.selectedEntity();
    if (!selected) return null;
    const model = this.modelData();
    const entityName = selected.name;

    // 1. Relations sortantes (tables pointées par cette entité via FK)
    const outgoing: { column: string; targetEntity: string; targetTable?: string; doc?: string | null }[] = [];
    selected.columns.forEach(col => {
      if (col.isForeignKey && col.referencesEntity) {
        outgoing.push({
          column: col.columnName,
          targetEntity: col.referencesEntity,
          targetTable: model.entities[col.referencesEntity]?.tableName,
          doc: col.documentation
        });
      }
    });

    // 2. Relations entrantes (tables qui pointent vers cette entité)
    const incoming: { sourceEntity: string; sourceTable: string; column: string; doc?: string | null }[] = [];
    Object.values(model.entities).forEach(other => {
      if (other.name === entityName) return;
      other.columns.forEach(col => {
        if (col.isForeignKey && col.referencesEntity === entityName) {
          incoming.push({
            sourceEntity: other.name,
            sourceTable: other.tableName,
            column: col.columnName,
            doc: col.documentation
          });
        }
      });
    });

    // 3. Tables de jonction N:M
    const joins: IRJoinTable[] = [];
    Object.values(model.joinTables || {}).forEach(j => {
      if (j.leftEntity === entityName || j.rightEntity === entityName) {
        joins.push(j);
      }
    });

    return {
      outgoing,
      incoming,
      joins,
      total: outgoing.length + incoming.length + joins.length
    };
  });

  /**
   * Colonnes filtrées dans le panneau d'inspection
   */
  public readonly filteredInspectorColumns: Signal<IRColumn[]> = computed(() => {
    const entity = this.selectedEntity();
    if (!entity) return [];
    const q = this.inspectorColumnSearch().trim().toLowerCase();
    if (!q) return entity.columns;
    return entity.columns.filter(c =>
      c.columnName.toLowerCase().includes(q) ||
      c.name.toLowerCase().includes(q) ||
      c.sqlType.toLowerCase().includes(q) ||
      (c.referencesEntity && c.referencesEntity.toLowerCase().includes(q))
    );
  });

  /**
   * Met à jour la position d'une table lors d'un déplacement à la souris
   */
  public onDragEnded(event: CdkDragEnd, entityName: string): void {
    const current = this.entityPositions();
    const prevPos = current[entityName] || { x: 0, y: 0 };
    const distance = event.distance;

    const newPositions = {
      ...current,
      [entityName]: {
        x: Math.max(20, Math.round(prevPos.x + distance.x)),
        y: Math.max(20, Math.round(prevPos.y + distance.y))
      }
    };

    this.entityPositions.set(newPositions);
    event.source.reset();
  }

  /**
   * Vérifie si un câble est connecté à l'entité active
   */
  public isWireHighlighted(wire: RelationshipWire): boolean {
    const selected = this.selectedEntity()?.name;
    const hovered = this.hoveredEntity();
    const active = hovered || selected;
    if (!active) return false;
    return wire.sourceEntity === active || wire.targetEntity === active;
  }

  /**
   * Détermine le statut visuel d'une relation (sortante, entrante, survolée)
   */
  public getWireRole(wire: RelationshipWire): 'outgoing' | 'incoming' | 'hovered' | 'inactive' {
    if (this.hoveredWire()?.id === wire.id) return 'hovered';
    const active = this.hoveredEntity() || this.selectedEntity()?.name;
    if (!active) return 'inactive';
    if (wire.sourceEntity === active) return 'outgoing';
    if (wire.targetEntity === active) return 'incoming';
    return 'inactive';
  }

  /**
   * Détermine la relation d'une table vis-à-vis de la table active
   */
  public getEntityRelationshipStatus(entityName: string): 'selected' | 'target_fk' | 'source_fk' | 'none' {
    const active = this.hoveredEntity() || this.selectedEntity()?.name;
    if (!active) return 'none';
    if (entityName === active) return 'selected';

    const wires = this.relationshipWires();
    const isTarget = wires.some(w => w.sourceEntity === active && w.targetEntity === entityName);
    if (isTarget) return 'target_fk';

    const isSource = wires.some(w => w.targetEntity === active && w.sourceEntity === entityName);
    if (isSource) return 'source_fk';

    return 'none';
  }

  /**
   * Centre et fait défiler la vue vers une entité cible
   */
  public focusAndScrollToEntity(entityName: string): void {
    const pos = this.entityPositions()[entityName];
    const entity = this.modelData().entities[entityName];
    if (entity) {
      this.selectedEntity.set(entity);
    }
    const container = this.canvasRef()?.nativeElement;
    if (pos && container) {
      const zoom = this.zoomLevel();
      const targetLeft = Math.max(0, pos.x * zoom - container.clientWidth / 2 + 170);
      const targetTop = Math.max(0, pos.y * zoom - container.clientHeight / 2 + 220);
      container.scrollTo({
        left: targetLeft,
        top: targetTop,
        behavior: 'smooth'
      });
    }
  }

  /**
   * Bascule le mode Focus des relations
   */
  public toggleFocusMode(): void {
    this.focusMode.update(v => !v);
  }

  /**
   * Touche Échap pour désélectionner
   */
  @HostListener('document:keydown.escape')
  public onEscapeKey(): void {
    this.selectedEntity.set(null);
    this.hoveredWire.set(null);
  }

  /**
   * Sélectionne une entité
   */
  public selectEntity(entity: IREntity): void {
    this.selectedEntity.set(entity);
  }

  /**
   * Génère le code SQL DDL complet pour toutes les entités
   */
  public readonly generatedFullSqlDdl: Signal<string> = computed(() => {
    const model = this.modelData();
    const lines: string[] = [];

    lines.push(`-- ==========================================================`);
    lines.push(`-- SCHÉMA DE BASE DE DONNÉES S3000L ISSUE ${model.s3000lDialect || '2.0'}`);
    lines.push(`-- Généré automatiquement depuis IRModelJSON`);
    lines.push(`-- ==========================================================\n`);

    // 1. Énumérations
    lines.push(`-- 1. ÉNUMÉRATIONS POSTGRESQL / SQL`);
    for (const [enumName, enumDef] of Object.entries(model.enums || {})) {
      const vals = enumDef.values.map(v => `'${v}'`).join(', ');
      lines.push(`CREATE TYPE ${enumDef.tableName}_type AS ENUM (${vals});`);
    }
    lines.push('');

    // 2. Tables d'entités
    lines.push(`-- 2. TABLES DES ENTITÉS`);
    for (const entity of Object.values(model.entities)) {
      lines.push(`CREATE TABLE ${entity.tableName} (`);
      const colDefs: string[] = [];

      for (const col of entity.columns) {
        let def = `  ${col.columnName} ${col.sqlType}`;
        if (col.isPrimaryKey) {
          def += ' PRIMARY KEY';
        } else if (!col.nullable) {
          def += ' NOT NULL';
        }
        if (col.defaultValue) {
          def += ` DEFAULT ${col.defaultValue}`;
        }
        colDefs.push(def);
      }

      // Clés étrangères
      for (const col of entity.columns) {
        if (col.isForeignKey && col.referencesEntity && model.entities[col.referencesEntity]) {
          const targetTable = model.entities[col.referencesEntity].tableName;
          colDefs.push(`  CONSTRAINT fk_${entity.tableName}_${col.columnName} FOREIGN KEY (${col.columnName}) REFERENCES ${targetTable}(id) ON DELETE CASCADE`);
        }
      }

      lines.push(colDefs.join(',\n'));
      lines.push(`);\n`);
    }

    // 3. Tables de jonction N:M
    lines.push(`-- 3. TABLES DE JONCTION N:M`);
    for (const join of Object.values(model.joinTables || {})) {
      const leftTable = model.entities[join.leftEntity]?.tableName || join.leftEntity;
      const rightTable = model.entities[join.rightEntity]?.tableName || join.rightEntity;

      lines.push(`CREATE TABLE ${join.tableName} (`);
      lines.push(`  ${join.leftColumn} UUID NOT NULL REFERENCES ${leftTable}(id) ON DELETE CASCADE,`);
      lines.push(`  ${join.rightColumn} UUID NOT NULL REFERENCES ${rightTable}(id) ON DELETE CASCADE,`);
      lines.push(`  created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,`);
      lines.push(`  PRIMARY KEY (${join.leftColumn}, ${join.rightColumn})`);
      lines.push(`);\n`);
    }

    return lines.join('\n');
  });

  /**
   * Génère le DDL SQL pour l'entité sélectionnée
   */
  public getEntitySqlDdl(entity: IREntity): string {
    const lines: string[] = [];
    lines.push(`CREATE TABLE ${entity.tableName} (`);
    const colDefs: string[] = [];

    for (const col of entity.columns) {
      let def = `  ${col.columnName} ${col.sqlType}`;
      if (col.isPrimaryKey) {
        def += ' PRIMARY KEY';
      } else if (!col.nullable) {
        def += ' NOT NULL';
      }
      if (col.defaultValue) {
        def += ` DEFAULT ${col.defaultValue}`;
      }
      colDefs.push(def);
    }

    lines.push(colDefs.join(',\n'));
    lines.push(`);`);
    return lines.join('\n');
  }

  /**
   * Retourne la couleur Tailwind du type SQL
   */
  public getSqlTypeBadgeClasses(sqlType: string): string {
    const upper = (sqlType || '').toUpperCase();
    if (upper.includes('UUID') || upper.includes('ID')) {
      return 'bg-purple-50 text-purple-700 border-purple-200';
    }
    if (upper.includes('INT') || upper.includes('NUMERIC') || upper.includes('DECIMAL') || upper.includes('DOUBLE')) {
      return 'bg-emerald-50 text-emerald-700 border-emerald-200';
    }
    if (upper.includes('CHAR') || upper.includes('TEXT')) {
      return 'bg-blue-50 text-blue-700 border-blue-200';
    }
    if (upper.includes('TIME') || upper.includes('DATE')) {
      return 'bg-amber-50 text-amber-700 border-amber-200';
    }
    if (upper.includes('BOOL')) {
      return 'bg-rose-50 text-rose-700 border-rose-200';
    }
    return 'bg-slate-50 text-slate-700 border-slate-200';
  }

  /**
   * Zoom avant
   */
  public zoomIn(): void {
    this.zoomLevel.update(z => Math.min(1.8, +(z + 0.15).toFixed(2)));
  }

  /**
   * Zoom arrière
   */
  public zoomOut(): void {
    this.zoomLevel.update(z => Math.max(0.4, +(z - 0.15).toFixed(2)));
  }

  /**
   * Réinitialise le zoom
   */
  public resetZoom(): void {
    this.zoomLevel.set(1);
  }

  /**
   * Réorganise automatiquement la disposition des tables
   */
  public autoLayout(): void {
    this.initializeEntityPositions(Object.keys(this.modelData().entities));
  }

  /**
   * Aperçu optimisé du JSON pour éviter de figer le DOM sur 98 000 lignes
   */
  public readonly jsonPreviewData = computed(() => {
    const full = JSON.stringify(this.modelData(), null, 2);
    const lines = full.split('\n');
    const totalLines = lines.length;
    const preview = lines.length > 500
      ? lines.slice(0, 500).join('\n') + `\n\n// ... [+ ${totalLines - 500} lignes supplémentaires non affichées pour préserver la réactivité du navigateur]`
      : full;
    return { preview, totalLines };
  });

  /**
   * Copier le JSON complet dans le presse-papier
   */
  public copyJsonToClipboard(): void {
    this.copyToClipboard(JSON.stringify(this.modelData(), null, 2));
  }

  /**
   * Copier le texte dans le presse-papier
   */
  public copyToClipboard(text: string): void {
    navigator.clipboard?.writeText(text);
    this.isCopied.set(true);
    setTimeout(() => this.isCopied.set(false), 2000);
  }

  /**
   * Télécharger le schéma SQL sous forme de fichier .sql
   */
  public downloadSqlFile(): void {
    const ddl = this.generatedFullSqlDdl();
    const blob = new Blob([ddl], { type: 'text/sql;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `schema-s3000l-${new Date().toISOString().slice(0, 10)}.sql`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  }

  /**
   * Télécharger le modèle JSON
   */
  public downloadJsonModel(): void {
    const jsonStr = JSON.stringify(this.modelData(), null, 2);
    const blob = new Blob([jsonStr], { type: 'application/json;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `ir-model-schema.json`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  }

  /**
   * Ouvre la modale d'importation JSON
   */
  public openImportModal(): void {
    this.customJsonInput = JSON.stringify(this.modelData(), null, 2);
    this.importError.set(null);
    this.showImportModal.set(true);
  }

  /**
   * Charge un JSON utilisateur
   */
  public applyCustomJson(): void {
    try {
      const parsed = JSON.parse(this.customJsonInput);
      if (!parsed.entities || typeof parsed.entities !== 'object') {
        throw new Error("Le format JSON doit contenir la clé 'entities' sous forme d'objet.");
      }
      this.modelData.set(parsed as IRModelJSON);
      this.initializeEntityPositions(Object.keys(parsed.entities));
      this.selectedEntity.set(null);
      this.hoveredWire.set(null);
      this.showImportModal.set(false);
      this.importError.set(null);
    } catch (err: any) {
      this.importError.set(err.message || 'JSON invalide');
    }
  }

  /**
   * Réinitialise les données vers le mock complet
   */
  public resetToMock(): void {
    this.modelData.set(MOCK_IR_MODEL_JSON);
    const names = Object.keys(MOCK_IR_MODEL_JSON.entities);
    this.initializeEntityPositions(names);
    this.selectedEntity.set(null);
    this.hoveredWire.set(null);
  }
}
