import { Component, OnInit, inject, signal, computed } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule, ReactiveFormsModule, FormGroup, FormControl, Validators } from '@angular/forms';
import { RouterModule } from '@angular/router';
import {
  MaintenanceTaskService,
  DynamicRecord,
  ReferencedEntityOption,
  ChildEntityRelation
} from '../../services/maintenance-task.service';
import { IRColumn, IREntity, IRModelJSON } from '../../models/ir-model';

export type CrudTab = 'general' | 'relations' | 'children' | 'numbers' | 'dates' | 'docs' | 'all';
export type ViewDisplayMode = 'table' | 'cards';

@Component({
  selector: 'app-maintenance-task-crud',
  standalone: true,
  imports: [CommonModule, FormsModule, ReactiveFormsModule, RouterModule],
  templateUrl: './maintenance-task-crud.component.html'
})
export class MaintenanceTaskCrudComponent implements OnInit {
  public readonly taskService = inject(MaintenanceTaskService);

  public readonly searchQuery = signal<string>('');
  public readonly selectedStatusFilter = signal<string>('ALL');
  public readonly selectedCriticalityFilter = signal<string>('ALL');
  public readonly displayMode = signal<ViewDisplayMode>('table');

  public readonly showFormModal = signal<boolean>(false);
  public readonly isEditMode = signal<boolean>(false);
  public readonly activeFormTab = signal<CrudTab>('general');
  public readonly currentEditingTaskId = signal<string | null>(null);

  public readonly showDeleteModal = signal<boolean>(false);
  public readonly taskToDelete = signal<DynamicRecord | null>(null);

  public readonly inspectedTask = signal<DynamicRecord | null>(null);
  public readonly activeInspectorTab = signal<'details' | 'relations' | 'children' | 'json'>('details');

  public readonly showImportModal = signal<boolean>(false);
  public customJsonInput = '';
  public importError = signal<string | null>(null);

  public taskForm!: FormGroup;
  public formChildItems = signal<DynamicRecord[]>([]);

  public readonly newChildName = signal<string>('');
  public readonly newChildIdentifier = signal<string>('');
  public readonly newChildDuration = signal<number>(30);
  public readonly newChildRequiresTool = signal<boolean>(false);

  public readonly taskDef = computed<IREntity | null>(() => this.taskService.taskEntityDef());

  public readonly childDef = computed<IREntity | null>(() => this.taskService.primaryChildEntityDef());

  public readonly childRelations = computed<ChildEntityRelation[]>(() => this.taskService.detectedChildRelations());

  public readonly allColumns = computed<IRColumn[]>(() => this.taskDef()?.columns || []);

  public readonly fkColumns = computed<IRColumn[]>(() => {
    return this.allColumns().filter(c => c.isForeignKey && !!c.referencesEntity);
  });

  public readonly filteredTasks = computed<DynamicRecord[]>(() => {
    const query = this.searchQuery().trim().toLowerCase();
    const status = this.selectedStatusFilter();
    const crit = this.selectedCriticalityFilter();

    return this.taskService.tasks().filter(t => {
      const idMatch = (t['identifier'] || '').toString().toLowerCase();
      const nameMatch = (t['name'] || '').toString().toLowerCase();
      const descMatch = (t['description'] || '').toString().toLowerCase();

      const matchQuery = !query || idMatch.includes(query) || nameMatch.includes(query) || descMatch.includes(query);
      const matchStatus = status === 'ALL' || t['status'] === status;
      const matchCrit = crit === 'ALL' || t['safetyCriticality'] === crit;

      return matchQuery && matchStatus && matchCrit;
    });
  });

  public readonly statusOptions = computed<string[]>(() => {
    const statusCol = this.allColumns().find(c => c.name.toLowerCase() === 'status');
    if (statusCol && statusCol.isEnum && statusCol.enumRef) {
      return this.taskService.getEnumValues(statusCol.enumRef);
    }
    return ['Active', 'Planned', 'UnderReview', 'Draft', 'Deprecated'];
  });

  public readonly criticalityOptions = computed<string[]>(() => {
    const critCol = this.allColumns().find(c => c.name.toLowerCase().includes('critical') || c.name.toLowerCase().includes('severity'));
    if (critCol && critCol.isEnum && critCol.enumRef) {
      return this.taskService.getEnumValues(critCol.enumRef);
    }
    return ['Minor', 'Major', 'Critical', 'Catastrophic'];
  });

  ngOnInit(): void {
    this.initForm();
  }

  public onEntityChange(entityName: string): void {
    this.taskService.selectedEntityName.set(entityName);
    this.initForm();
  }

  public initForm(task?: DynamicRecord): void {
    const group: Record<string, FormControl> = {};
    const columns = this.allColumns();

    columns.forEach(col => {
      let initialValue = '';
      if (task && task[col.name] !== undefined) {
        initialValue = task[col.name];
      } else if (col.defaultValue !== null) {
        initialValue = col.defaultValue as any;
      } else {
        initialValue = this.getDefaultValueForColumn(col);
      }

      const validators = [];
      if (!col.nullable && !col.isPrimaryKey) {
        validators.push(Validators.required);
      }
      if (col.constraints?.minLength) {
        validators.push(Validators.minLength(Number(col.constraints.minLength)));
      }
      if (col.constraints?.maxLength) {
        validators.push(Validators.maxLength(Number(col.constraints.maxLength)));
      }
      if (col.constraints?.pattern) {
        try {
          validators.push(Validators.pattern(new RegExp(col.constraints.pattern)));
        } catch {}
      }
      if (col.constraints?.minInclusive !== undefined) {
        validators.push(Validators.min(Number(col.constraints.minInclusive)));
      }
      if (col.constraints?.maxInclusive !== undefined) {
        validators.push(Validators.max(Number(col.constraints.maxInclusive)));
      }

      group[col.name] = new FormControl(initialValue, validators);
    });

    this.taskForm = new FormGroup(group);

    if (task) {
      this.formChildItems.set([...this.taskService.getChildItemsForTask(task.id)]);
    } else {
      this.formChildItems.set([
        {
          id: `step-init-1`,
          parentId: '',
          identifier: 'STP-001',
          name: 'Préparation et vérification de sécurité',
          stepNumber: 1,
          description: 'Isoler les alimentations et poser les balisages de sécurité',
          durationMinutes: 15,
          requiresSpecialTool: false
        }
      ]);
    }
  }

  private getDefaultValueForColumn(col: IRColumn): any {
    if (col.sqlType.includes('BOOLEAN')) return true;
    if (col.sqlType.includes('NUMERIC') || col.sqlType.includes('INT')) return null;
    if (col.isEnum && col.enumRef) {
      const vals = this.taskService.getEnumValues(col.enumRef);
      return vals.length > 0 ? vals[0] : '';
    }
    return '';
  }

  public openCreateModal(): void {
    this.isEditMode.set(false);
    this.currentEditingTaskId.set(null);
    this.activeFormTab.set('general');
    this.initForm();
    this.showFormModal.set(true);
  }

  public openEditModal(task: DynamicRecord): void {
    this.isEditMode.set(true);
    this.currentEditingTaskId.set(task.id);
    this.activeFormTab.set('general');
    this.initForm(task);
    this.showFormModal.set(true);
  }

  public closeFormModal(): void {
    this.showFormModal.set(false);
    this.currentEditingTaskId.set(null);
  }

  public saveTask(): void {
    if (this.taskForm.invalid) {
      this.taskForm.markAllAsTouched();
      return;
    }

    const formValues = this.taskForm.value;

    if (this.isEditMode() && this.currentEditingTaskId()) {
      this.taskService.updateTask(this.currentEditingTaskId()!, formValues, this.formChildItems());
    } else {
      this.taskService.createTask(formValues, this.formChildItems());
    }

    this.closeFormModal();
  }

  public confirmDelete(task: DynamicRecord): void {
    this.taskToDelete.set(task);
    this.showDeleteModal.set(true);
  }

  public executeDelete(): void {
    const task = this.taskToDelete();
    if (task) {
      this.taskService.deleteTask(task.id);
      if (this.inspectedTask()?.id === task.id) {
        this.inspectedTask.set(null);
      }
    }
    this.showDeleteModal.set(false);
    this.taskToDelete.set(null);
  }

  public cancelDelete(): void {
    this.showDeleteModal.set(false);
    this.taskToDelete.set(null);
  }

  public duplicateTask(task: DynamicRecord): void {
    const dup = this.taskService.duplicateTask(task.id);
    if (dup) {
      this.inspectTask(dup);
    }
  }

  public inspectTask(task: DynamicRecord): void {
    this.inspectedTask.set(task);
  }

  public closeInspector(): void {
    this.inspectedTask.set(null);
  }

  public addChildItem(): void {
    const name = this.newChildName().trim();
    if (!name) return;

    const items = this.formChildItems();
    const nextNumber = items.length + 1;
    const identifier = this.newChildIdentifier().trim() || `ITM-${String(nextNumber).padStart(3, '0')}`;

    const newItem: DynamicRecord = {
      id: `child-${Date.now()}`,
      parentId: this.currentEditingTaskId() || '',
      identifier,
      name,
      stepNumber: nextNumber,
      description: '',
      durationMinutes: this.newChildDuration() || 30,
      requiresSpecialTool: this.newChildRequiresTool()
    };

    this.formChildItems.set([...items, newItem]);
    this.newChildName.set('');
    this.newChildIdentifier.set('');
    this.newChildRequiresTool.set(false);
  }

  public removeFormChildItem(index: number): void {
    const updated = this.formChildItems().filter((_, i) => i !== index);
    const renumbered = updated.map((item, idx) => ({ ...item, stepNumber: idx + 1 }));
    this.formChildItems.set(renumbered);
  }

  public moveChildUp(index: number): void {
    if (index <= 0) return;
    const list = [...this.formChildItems()];
    const temp = list[index];
    list[index] = list[index - 1];
    list[index - 1] = temp;
    this.formChildItems.set(list.map((item, idx) => ({ ...item, stepNumber: idx + 1 })));
  }

  public moveChildDown(index: number): void {
    const list = [...this.formChildItems()];
    if (index >= list.length - 1) return;
    const temp = list[index];
    list[index] = list[index + 1];
    list[index + 1] = temp;
    this.formChildItems.set(list.map((item, idx) => ({ ...item, stepNumber: idx + 1 })));
  }

  public getReferencedOption(entityName: string | null, id: string | null): ReferencedEntityOption | null {
    return this.taskService.getReferencedOption(entityName, id);
  }

  public getFkOptions(referencesEntity: string | null): ReferencedEntityOption[] {
    if (!referencesEntity) return [];
    return this.taskService.dynamicFkOptions()[referencesEntity] || [];
  }

  public getGeneralColumns(): IRColumn[] {
    return this.allColumns().filter(c =>
      !c.isForeignKey &&
      !c.sqlType.includes('TEXT') &&
      !c.sqlType.includes('DATE') &&
      !c.sqlType.includes('NUMERIC') &&
      !c.sqlType.includes('INT')
    );
  }

  public getNumberColumns(): IRColumn[] {
    return this.allColumns().filter(c =>
      !c.isForeignKey &&
      (c.sqlType.includes('INT') || c.sqlType.includes('NUMERIC') || c.sqlType.includes('DECIMAL') || c.sqlType.includes('FLOAT'))
    );
  }

  public getDateColumns(): IRColumn[] {
    return this.allColumns().filter(c =>
      !c.isForeignKey &&
      (c.sqlType.includes('DATE') || c.sqlType.includes('TIME'))
    );
  }

  public getTextColumns(): IRColumn[] {
    return this.allColumns().filter(c =>
      !c.isForeignKey &&
      c.sqlType.includes('TEXT')
    );
  }

  public openImportModal(): void {
    this.customJsonInput = '';
    this.importError.set(null);
    this.showImportModal.set(true);
  }

  public closeImportModal(): void {
    this.showImportModal.set(false);
  }

  public applyCustomJson(): void {
    this.importError.set(null);
    try {
      const parsed = JSON.parse(this.customJsonInput);
      if (!parsed || !parsed.entities) {
        throw new Error("L'objet JSON doit contenir un dictionnaire 'entities'.");
      }
      const ok = this.taskService.loadCustomModel(parsed);
      if (ok) {
        this.initForm();
        this.closeImportModal();
      } else {
        this.importError.set("Impossible de charger l'objet IRModelJSON.");
      }
    } catch (e: any) {
      this.importError.set(`JSON Invalide : ${e.message}`);
    }
  }

  public getStatusBadge(status: string | undefined): string {
    switch (status) {
      case 'Active':
        return 'bg-emerald-50 text-emerald-700 border-emerald-200';
      case 'Planned':
        return 'bg-blue-50 text-blue-700 border-blue-200';
      case 'UnderReview':
        return 'bg-amber-50 text-amber-700 border-amber-200';
      case 'Draft':
        return 'bg-slate-100 text-slate-700 border-slate-200';
      default:
        return 'bg-slate-100 text-slate-600 border-slate-200';
    }
  }

  public getCriticalityBadge(crit: string | undefined): string {
    switch (crit) {
      case 'Critical':
      case 'Catastrophic':
        return 'bg-rose-50 text-rose-700 border-rose-200';
      case 'Major':
        return 'bg-amber-50 text-amber-700 border-amber-200';
      case 'Minor':
        return 'bg-slate-100 text-slate-700 border-slate-200';
      default:
        return 'bg-slate-50 text-slate-500 border-slate-200';
    }
  }

  public getTaskJson(task: DynamicRecord): string {
    const children = this.taskService.getChildItemsForTask(task.id);
    return JSON.stringify({ ...task, relatedChildItems: children }, null, 2);
  }
}
