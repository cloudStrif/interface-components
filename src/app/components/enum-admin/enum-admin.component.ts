import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { EnumDescriptor, EnumFilterService } from '../../services/enum-filter.service';
import { IRModelJSON } from '../../models/ir-model';

export type EnumListMode = 'used' | 'all' | 'filtered';

@Component({
  selector: 'app-enum-admin',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './enum-admin.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class EnumAdminComponent {
  public readonly filterService = inject(EnumFilterService);

  public readonly selectedScope = signal<string>('GLOBAL');
  public readonly listMode = signal<EnumListMode>('used');
  public readonly enumSearch = signal<string>('');
  public readonly valueSearch = signal<string>('');
  public readonly selectedEnumName = signal<string | null>(null);
  public readonly previewSelectedValue = signal<string>('');
  public readonly isCopied = signal<boolean>(false);

  public readonly showIrModal = signal<boolean>(false);
  public readonly showConfigModal = signal<boolean>(false);
  public irJsonInput = '';
  public configJsonInput = '';
  public modalError = signal<string | null>(null);

  public readonly entitiesWithEnums = computed<string[]>(() => {
    const names = new Set<string>();
    for (const desc of this.filterService.enumDescriptors()) {
      for (const u of desc.usages) {
        names.add(u.entityName);
      }
    }
    return Array.from(names).sort((a, b) => a.localeCompare(b));
  });

  public readonly visibleEnumsList = computed<EnumDescriptor[]>(() => {
    const scope = this.selectedScope();
    const mode = this.listMode();
    const q = this.enumSearch().trim().toLowerCase();

    return this.filterService.enumDescriptors().filter(desc => {
      if (scope !== 'GLOBAL' && !desc.usages.some(u => u.entityName === scope)) {
        return false;
      }
      if (mode === 'used' && desc.usages.length === 0) {
        return false;
      }
      if (mode === 'filtered' && !this.isEnumModified(desc)) {
        return false;
      }
      if (!q) return true;

      return (
        desc.name.toLowerCase().includes(q) ||
        desc.tableName.toLowerCase().includes(q) ||
        desc.values.some(v => v.toLowerCase().includes(q)) ||
        desc.usages.some(u => `${u.entityName}.${u.columnName}`.toLowerCase().includes(q))
      );
    });
  });

  public readonly selectedEnum = computed<EnumDescriptor | null>(() => {
    const name = this.selectedEnumName();
    if (name && this.filterService.descriptorMap()[name]) {
      return this.filterService.descriptorMap()[name];
    }
    const list = this.visibleEnumsList();
    return list.length > 0 ? list[0] : null;
  });

  public readonly filteredSelectedValues = computed<string[]>(() => {
    const en = this.selectedEnum();
    if (!en) return [];
    const q = this.valueSearch().trim().toLowerCase();
    return q ? en.values.filter(v => v.toLowerCase().includes(q)) : en.values;
  });

  public readonly previewOptions = computed<string[]>(() => {
    const en = this.selectedEnum();
    if (!en) return [];
    const scope = this.selectedScope();
    return this.filterService.getFilteredValues(en.name, {
      entityName: scope === 'GLOBAL' ? null : scope
    });
  });

  public selectEnum(name: string): void {
    this.selectedEnumName.set(name);
    this.valueSearch.set('');
    this.previewSelectedValue.set('');
  }

  public onScopeChange(scope: string): void {
    this.selectedScope.set(scope);
    const current = this.selectedEnumName();
    const visible = this.visibleEnumsList();
    if (!current || !visible.some(v => v.name === current)) {
      this.selectedEnumName.set(visible[0]?.name || null);
    }
  }

  public isEnumModified(desc: EnumDescriptor): boolean {
    if (this.filterService.isEnumHidden(desc.name)) return true;
    const scope = this.selectedScope();
    if (scope !== 'GLOBAL' && this.filterService.hasEntityOverride(desc.name, scope)) return true;
    return this.filterService.config().allowedValues[desc.name] !== undefined;
  }

  public getActiveValuesCount(desc: EnumDescriptor): number {
    if (this.filterService.isEnumHidden(desc.name)) return 0;
    return this.filterService.getEffectiveAllowedValues(desc.name, this.selectedScope()).length;
  }

  public openIrModal(): void {
    this.irJsonInput = '';
    this.modalError.set(null);
    this.showIrModal.set(true);
  }

  public applyCustomIr(): void {
    this.modalError.set(null);
    try {
      const parsed = JSON.parse(this.irJsonInput) as IRModelJSON;
      if (!parsed || typeof parsed !== 'object' || !parsed.entities) {
        throw new Error("L'objet IR doit contenir au minimum la propriété 'entities'.");
      }
      this.filterService.setModel(parsed);
      this.selectedScope.set('GLOBAL');
      this.selectedEnumName.set(null);
      this.showIrModal.set(false);
    } catch (err: any) {
      this.modalError.set(err.message || 'JSON invalide');
    }
  }

  public openConfigModal(): void {
    this.configJsonInput = this.filterService.exportConfigJson();
    this.modalError.set(null);
    this.showConfigModal.set(true);
  }

  public applyImportedConfig(): void {
    this.modalError.set(null);
    const ok = this.filterService.importConfigJson(this.configJsonInput);
    if (!ok) {
      this.modalError.set('Format JSON de configuration invalide.');
      return;
    }
    this.showConfigModal.set(false);
  }

  public copyConfig(): void {
    navigator.clipboard?.writeText(this.filterService.exportConfigJson());
    this.isCopied.set(true);
    setTimeout(() => this.isCopied.set(false), 1800);
  }
}
