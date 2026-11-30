import { Injectable, computed, signal } from '@angular/core';
import { MOCK_IR_MODEL_JSON } from '../mock-data/mock-ir-model.data';
import { IRColumn, IREntity, IRModelJSON } from '../models/ir-model';

export interface DynamicRecord {
  id: string;
  [key: string]: any;
}

export interface ReferencedEntityOption {
  id: string;
  code: string;
  label: string;
  type: string;
  description?: string;
}

export interface ChildEntityRelation {
  entityName: string;
  tableName: string;
  foreignKeyColumn: string;
  documentation?: string | null;
}

@Injectable({
  providedIn: 'root'
})
export class MaintenanceTaskService {
  public readonly activeModel = signal<IRModelJSON>(MOCK_IR_MODEL_JSON);

  public readonly availableEntities = computed<string[]>(() => {
    return Object.keys(this.activeModel()?.entities || {});
  });

  public readonly selectedEntityName = signal<string>('MaintenanceTask');

  public readonly taskEntityDef = computed<IREntity | null>(() => {
    const model = this.activeModel();
    if (!model?.entities) return null;

    const chosen = this.selectedEntityName();
    if (model.entities[chosen]) {
      return model.entities[chosen];
    }

    const keys = Object.keys(model.entities);
    const candidate = keys.find(k => {
      const lower = k.toLowerCase();
      const tbl = (model.entities[k]?.tableName || '').toLowerCase();
      return (
        lower === 'maintenancetask' ||
        lower.includes('maintenancetask') ||
        tbl.includes('maint_task') ||
        lower.includes('task') ||
        lower.includes('maint')
      );
    });

    if (candidate && model.entities[candidate]) {
      return model.entities[candidate];
    }

    return keys.length > 0 ? model.entities[keys[0]] : null;
  });

  public readonly detectedChildRelations = computed<ChildEntityRelation[]>(() => {
    const parent = this.taskEntityDef();
    const model = this.activeModel();
    if (!parent || !model?.entities) return [];

    const list: ChildEntityRelation[] = [];
    const parentName = parent.name;
    const parentTable = parent.tableName;

    for (const [entityName, entity] of Object.entries(model.entities)) {
      if (entityName === parentName) continue;
      const fkCols = (entity.columns || []).filter(c =>
        c.referencesEntity === parentName ||
        c.referencesEntity === parentTable ||
        (c.columnName && (c.columnName === `${parentTable}_id` || c.columnName === `${parentName.toLowerCase()}_id`))
      );

      fkCols.forEach(col => {
        list.push({
          entityName,
          tableName: entity.tableName,
          foreignKeyColumn: col.name,
          documentation: entity.documentation
        });
      });
    }

    return list;
  });

  public readonly primaryChildEntityDef = computed<IREntity | null>(() => {
    const rels = this.detectedChildRelations();
    const model = this.activeModel();
    if (!model?.entities || rels.length === 0) return null;

    const stepRel = rels.find(r => r.entityName.toLowerCase().includes('step') || r.tableName.toLowerCase().includes('step'));
    const targetName = stepRel ? stepRel.entityName : rels[0].entityName;
    return model.entities[targetName] || null;
  });

  public readonly dynamicFkOptions = computed<Record<string, ReferencedEntityOption[]>>(() => {
    const taskDef = this.taskEntityDef();
    const model = this.activeModel();
    if (!taskDef || !model?.entities) return {};

    const result: Record<string, ReferencedEntityOption[]> = {};
    const fkCols = (taskDef.columns || []).filter(c => c.isForeignKey && c.referencesEntity);

    fkCols.forEach(col => {
      const refName = col.referencesEntity!;
      result[refName] = this.generateEntityOptionsFor(refName);
    });

    return result;
  });

  public readonly tasks = signal<DynamicRecord[]>([
    {
      id: '1a2b3c4d-5e6f-4a7b-8c9d-000000000001',
      wireharnessId: '9f8e7d6c-5b4a-4c3b-8a19-012345678901',
      identifier: 'MT-737-HYD-001',
      name: 'Remplacement du filtre haute pression circuit hydraulique A',
      description: 'Dépose de la cartouche filtrante, contrôle des particules magnétiques et purge du circuit',
      status: 'Active',
      version: '1.2',
      changeDate: '2026-03-15',
      remarks: 'Contrôle particulaire obligatoire selon SB-737-29-04',
      activeFlag: true,
      cageCode: 'F0024',
      lcn: '29-10-00-01',
      alcn: '01',
      lcnType: 'P',
      uom: 'EA',
      quantity: 1,
      meanTimeToRepair: 1.5,
      meanTimeBetweenFailures: 1200,
      operatingCost: 350.00,
      procurementLeadTime: 7,
      shelfLifeMonths: 48,
      safetyCriticality: 'Critical',
      environmentalImpact: 'Faible - Récupération fluide Skydrol',
      securityLevel: 'Standard',
      complianceStandard: 'FAR 25.1309 / CS-25',
      approvalAuthority: 'DGAC / FAA',
      validFrom: '2025-01-01',
      validUntil: '2030-12-31',
      contractReference: 'CTR-AF-2024-MTA',
      drawingNumber: 'DWG-HYD-737-29001',
      weightKg: 2.450,
      volumeM3: 0.0080,
      temperatureMinC: -40.0,
      temperatureMaxC: 85.0,
      relativeHumidityMax: 95.0,
      vibrationTolerance: 'MIL-STD-810G Cat 4',
      checksum: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'
    },
    {
      id: '2b3c4d5e-6f7a-4b8c-9d0e-000000000002',
      wireharnessId: '8a7b6c5d-4e3f-4a2b-9c08-123456789012',
      identifier: 'MT-737-AVN-014',
      name: 'Test de continuité et isolement du bus avionique ARINC 429',
      description: 'Contrôle réflectométrique des câbles de liaison entre centrales inertielles et calculateurs FMC',
      status: 'Planned',
      version: '2.0',
      changeDate: '2026-04-10',
      remarks: 'Nécessite la valise de test TDR Fluke OptiFiber',
      activeFlag: true,
      cageCode: 'F0024',
      lcn: '34-10-00-02',
      alcn: '02',
      lcnType: 'P',
      uom: 'EA',
      quantity: 1,
      meanTimeToRepair: 3.0,
      meanTimeBetweenFailures: 3000,
      operatingCost: 620.00,
      procurementLeadTime: 14,
      shelfLifeMonths: 120,
      safetyCriticality: 'Critical',
      environmentalImpact: 'Nul',
      securityLevel: 'Confidentiel Industrie',
      complianceStandard: 'DO-178C / DO-254',
      approvalAuthority: 'EASA',
      validFrom: '2025-06-01',
      validUntil: '2032-12-31',
      contractReference: 'CTR-AF-2025-AVN',
      drawingNumber: 'DWG-AVN-429-002',
      weightKg: 0.850,
      volumeM3: 0.0020,
      temperatureMinC: -55.0,
      temperatureMaxC: 70.0,
      relativeHumidityMax: 90.0,
      vibrationTolerance: 'DO-160G Section 8',
      checksum: 'ca978112ca1bbdcafac231b39a23dc4da786eff8147c4e72b9807785afee48bb'
    },
    {
      id: '3c4d5e6f-7a8b-4c9d-0e1f-000000000003',
      wireharnessId: '7b6c5d4e-3f2a-4b1c-8d97-234567890123',
      identifier: 'MT-737-ENG-030',
      name: 'Inspection boroscopique des injecteurs de carburant moteur gauche',
      description: 'Inspection visuelle interne avec sonde vidéo boroscopique 4mm de la chambre de combustion et des buses',
      status: 'Active',
      version: '1.0',
      changeDate: '2026-02-20',
      remarks: 'Refroidissement moteur obligatoire (température EGT < 50°C avant intervention)',
      activeFlag: true,
      cageCode: 'F0024',
      lcn: '73-20-00-01',
      alcn: '01',
      lcnType: 'P',
      uom: 'EA',
      quantity: 1,
      meanTimeToRepair: 4.5,
      meanTimeBetweenFailures: 2500,
      operatingCost: 1150.00,
      procurementLeadTime: 21,
      shelfLifeMonths: 60,
      safetyCriticality: 'Major',
      environmentalImpact: 'Moyen - Risque émanation hydrocarbures',
      securityLevel: 'Standard',
      complianceStandard: 'ICAO Annex 6 / Part M',
      approvalAuthority: 'FAA / EASA',
      validFrom: '2024-01-01',
      validUntil: '2029-12-31',
      contractReference: 'CTR-AF-2024-PROP',
      drawingNumber: 'DWG-CFM-737-7301',
      weightKg: 5.100,
      volumeM3: 0.0150,
      temperatureMinC: -20.0,
      temperatureMaxC: 150.0,
      relativeHumidityMax: 80.0,
      vibrationTolerance: 'ISO 10816-4',
      checksum: '4e07408562bedb8b60ce05c1decfe3ad16b72230967de01f640b7e4729b49fce'
    }
  ]);

  public readonly childItems = signal<DynamicRecord[]>([
    {
      id: 'step-01',
      parentId: '1a2b3c4d-5e6f-4a7b-8c9d-000000000001',
      identifier: 'STP-001',
      name: 'Consignation & dépressurisation du réservoir hydraulique',
      stepNumber: 1,
      description: 'Ouvrir les disjoncteurs CB-HYD-01 et actionner la vanne de décharge jusqu à pression 0 PSI',
      durationMinutes: 20,
      requiresSpecialTool: false
    },
    {
      id: 'step-02',
      parentId: '1a2b3c4d-5e6f-4a7b-8c9d-000000000001',
      identifier: 'STP-002',
      name: 'Dévissage du bol de filtre et inspection magnétique',
      stepNumber: 2,
      description: 'Dévisser le bol au couple 45 Nm, extraire le filtre usagé et inspecter le témoin d colmatage',
      durationMinutes: 40,
      requiresSpecialTool: true,
      toolReference: 'TL-HYD-CLP-45',
      skillLevel: 'Mécano B1.1'
    },
    {
      id: 'step-03',
      parentId: '1a2b3c4d-5e6f-4a7b-8c9d-000000000001',
      identifier: 'STP-003',
      name: 'Pose cartouche neuve et test d étanchéité en pression',
      stepNumber: 3,
      description: 'Lubrifier le joint torique neuf au Skydrol LD4, remonter à 50 Nm et pressuriser à 3000 PSI',
      durationMinutes: 30,
      requiresSpecialTool: true,
      toolReference: 'BANC-HYD-3000P',
      skillLevel: 'Mécano B1.1'
    },
    {
      id: 'step-04',
      parentId: '2b3c4d5e-6f7a-4b8c-9d0e-000000000002',
      identifier: 'STP-010',
      name: 'Déconnexion baïonnette connecteur J12 rack avionique',
      stepNumber: 1,
      description: 'Débrancher avec précaution les connecteurs d acquisition arrière sans forcer sur les broches',
      durationMinutes: 30,
      requiresSpecialTool: false,
      skillLevel: 'Avionicien B2'
    },
    {
      id: 'step-05',
      parentId: '2b3c4d5e-6f7a-4b8c-9d0e-000000000002',
      identifier: 'STP-011',
      name: 'Mesure de résistance de boucle et d isolement blindage',
      stepNumber: 2,
      description: 'Injecter signal test et vérifier impédance caractéristique 78 Ohms ± 2%',
      durationMinutes: 150,
      requiresSpecialTool: true,
      toolReference: 'FLUKE-TDR-429',
      skillLevel: 'Avionicien B2'
    },
    {
      id: 'step-06',
      parentId: '3c4d5e6f-7a8b-4c9d-0e1f-000000000003',
      identifier: 'STP-020',
      name: 'Ouverture des capots de nacelle et ventilation',
      stepNumber: 1,
      description: 'Déverrouiller les 4 loquets quart de tour et installer les béquilles de sécurité',
      durationMinutes: 30,
      requiresSpecialTool: false
    },
    {
      id: 'step-07',
      parentId: '3c4d5e6f-7a8b-4c9d-0e1f-000000000003',
      identifier: 'STP-021',
      name: 'Insertion du vidéo-endoscope dans les 8 orifices d injection',
      stepNumber: 2,
      description: 'Enregistrer photos haute définition de chaque buse et vérifier absence de calamine ou fêlures',
      durationMinutes: 240,
      requiresSpecialTool: true,
      toolReference: 'OLYMPUS-IPLEX-NX',
      skillLevel: 'Spécialiste CND / B1'
    }
  ]);

  public loadCustomModel(newModel: IRModelJSON): boolean {
    if (!newModel || !newModel.entities) return false;
    this.activeModel.set(newModel);

    const keys = Object.keys(newModel.entities);
    const candidate = keys.find(k => {
      const lower = k.toLowerCase();
      const tbl = (newModel.entities[k]?.tableName || '').toLowerCase();
      return (
        lower === 'maintenancetask' ||
        lower.includes('maintenancetask') ||
        tbl.includes('maint_task') ||
        lower.includes('task') ||
        lower.includes('maint')
      );
    });

    if (candidate) {
      this.selectedEntityName.set(candidate);
    } else if (keys.length > 0) {
      this.selectedEntityName.set(keys[0]);
    }

    return true;
  }

  public getEnumValues(enumRef: string | null): string[] {
    if (!enumRef) return [];
    const enums = this.activeModel().enums;
    if (enums && enums[enumRef] && enums[enumRef].values) {
      return enums[enumRef].values;
    }
    return ['Option 1', 'Option 2', 'Option 3'];
  }

  public getReferencedOption(entityName: string | null, id: string | null): ReferencedEntityOption | null {
    if (!id || !entityName) return null;
    const options = this.dynamicFkOptions()[entityName] || [];
    return options.find(o => o.id === id) || {
      id,
      code: id.substring(0, 8),
      label: `${entityName} #${id.substring(0, 8)}`,
      type: entityName
    };
  }

  public getChildItemsForTask(taskId: string): DynamicRecord[] {
    return this.childItems()
      .filter(item => item['parentId'] === taskId || item['maintenancetaskId'] === taskId || item['maint_task_id'] === taskId)
      .sort((a, b) => (Number(a['stepNumber'] || a['sequence'] || 0)) - (Number(b['stepNumber'] || b['sequence'] || 0)));
  }

  public createTask(taskData: Partial<DynamicRecord>, initialChildren: Partial<DynamicRecord>[] = []): DynamicRecord {
    const id = taskData.id || this.generateUuid();
    const newTask: DynamicRecord = {
      ...taskData,
      id,
      changeDate: new Date().toISOString().split('T')[0]
    };

    this.tasks.update(list => [newTask, ...list]);

    if (initialChildren && initialChildren.length > 0) {
      const newItems: DynamicRecord[] = initialChildren.map((child, idx) => ({
        ...child,
        id: child.id || `child-${Date.now()}-${idx}`,
        parentId: id,
        maintenancetaskId: id,
        stepNumber: child['stepNumber'] || idx + 1
      }));
      this.childItems.update(current => [...current, ...newItems]);
    }

    return newTask;
  }

  public updateTask(taskId: string, updatedFields: Partial<DynamicRecord>, updatedChildren?: DynamicRecord[]): void {
    this.tasks.update(list =>
      list.map(t => {
        if (t.id === taskId) {
          return {
            ...t,
            ...updatedFields,
            changeDate: new Date().toISOString().split('T')[0]
          };
        }
        return t;
      })
    );

    if (updatedChildren) {
      this.childItems.update(list => {
        const withoutCurrent = list.filter(item =>
          item['parentId'] !== taskId && item['maintenancetaskId'] !== taskId && item['maint_task_id'] !== taskId
        );
        const refreshed = updatedChildren.map((child, idx) => ({
          ...child,
          id: child.id || `child-${Date.now()}-${idx}`,
          parentId: taskId,
          maintenancetaskId: taskId,
          stepNumber: idx + 1
        }));
        return [...withoutCurrent, ...refreshed];
      });
    }
  }

  public deleteTask(taskId: string): void {
    this.tasks.update(list => list.filter(t => t.id !== taskId));
    this.childItems.update(list => list.filter(item =>
      item['parentId'] !== taskId && item['maintenancetaskId'] !== taskId && item['maint_task_id'] !== taskId
    ));
  }

  public duplicateTask(taskId: string): DynamicRecord | null {
    const existing = this.tasks().find(t => t.id === taskId);
    if (!existing) return null;

    const existingChildren = this.getChildItemsForTask(taskId);
    const newId = this.generateUuid();
    const duplicatedTask: DynamicRecord = {
      ...existing,
      id: newId,
      identifier: `${existing['identifier'] || 'TASK'}-COPY`,
      name: `${existing['name'] || 'Tâche'} (Copie)`,
      changeDate: new Date().toISOString().split('T')[0]
    };

    const duplicatedChildren = existingChildren.map((c, idx) => ({
      ...c,
      id: `child-${Date.now()}-${idx}`,
      parentId: newId,
      maintenancetaskId: newId
    }));

    return this.createTask(duplicatedTask, duplicatedChildren);
  }

  private generateEntityOptionsFor(entityName: string): ReferencedEntityOption[] {
    const model = this.activeModel();
    const entity = model?.entities ? model.entities[entityName] : null;
    const prefix = entity ? (entity.tableName || entityName).toUpperCase().slice(0, 4) : 'REF';

    if (entityName === 'WireHarness') {
      return [
        {
          id: '9f8e7d6c-5b4a-4c3b-8a19-012345678901',
          code: 'WH-737-HYD-01',
          label: 'Faisceau Servocommande Hydraulique',
          type: 'WireHarness',
          description: 'Liaison électrique pour pompe haute pression & vannes de décharge'
        },
        {
          id: '8a7b6c5d-4e3f-4a2b-9c08-123456789012',
          code: 'WH-737-AVN-04',
          label: 'Faisceau Principal Avionique & Bus CAN',
          type: 'WireHarness',
          description: 'Câblage blindé pour ordinateurs de vol FCC et capteurs inertiels'
        },
        {
          id: '7b6c5d4e-3f2a-4b1c-8d97-234567890123',
          code: 'WH-737-ENG-02',
          label: 'Faisceau Capteurs Moteur & Température EGT',
          type: 'WireHarness',
          description: 'Câblage résistant aux hautes températures zone nacelle droite'
        },
        {
          id: '6c5d4e3f-2a1b-4c0d-7e86-345678901234',
          code: 'WH-737-PWR-03',
          label: 'Faisceau Alimentation Génératrice AC 115V',
          type: 'WireHarness',
          description: 'Ligne de puissance alternateur 90kVA vers tableau de distribution'
        }
      ];
    }

    return [
      {
        id: '11111111-2222-4333-8444-555555555501',
        code: `${prefix}-001`,
        label: `${entityName} Réf. Alpha`,
        type: entityName,
        description: `Enregistrement lié issu de l'entité IR ${entityName}`
      },
      {
        id: '11111111-2222-4333-8444-555555555502',
        code: `${prefix}-002`,
        label: `${entityName} Réf. Bravo`,
        type: entityName,
        description: `Enregistrement lié secondaire pour tests relationnels`
      },
      {
        id: '11111111-2222-4333-8444-555555555503',
        code: `${prefix}-003`,
        label: `${entityName} Réf. Charlie`,
        type: entityName,
        description: `Composant certifié conforme S3000L`
      }
    ];
  }

  public generateUuid(): string {
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
      const r = (Math.random() * 16) | 0;
      const v = c === 'x' ? r : (r & 0x3) | 0x8;
      return v.toString(16);
    });
  }
}
