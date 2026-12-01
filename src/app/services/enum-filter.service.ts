import { Injectable, computed, effect, signal } from '@angular/core';
import { IREnum, IRModelJSON } from '../models/ir-model';
import { MOCK_IR_MODEL_JSON } from '../mock-data/mock-ir-model.data';

export interface EnumFilterConfig {
  hiddenEnums: string[];
  allowedValues: Record<string, string[]>;
  entityOverrides: Record<string, Record<string, string[]>>;
}

export interface EnumUsage {
  entityName: string;
  columnName: string;
  columnLabel: string;
}

export interface EnumDescriptor {
  name: string;
  tableName: string;
  values: string[];
  docs: string | null;
  usages: EnumUsage[];
  isInline: boolean;
}

const STORAGE_KEY = 'ir_enum_filter_config_v1';

const EMPTY_CONFIG: EnumFilterConfig = {
  hiddenEnums: [],
  allowedValues: {},
  entityOverrides: {}
};

@Injectable({
  providedIn: 'root'
})
export class EnumFilterService {
  public readonly irModel = signal<IRModelJSON>(MOCK_IR_MODEL_JSON);
  public readonly config = signal<EnumFilterConfig>(this.loadStoredConfig());

  constructor() {
    effect(() => {
      const cfg = this.config();
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(cfg));
      } catch {}
    });
  }

  public readonly availableEntityNames = computed<string[]>(() => {
    return Object.keys(this.irModel()?.entities || {}).sort((a, b) => a.localeCompare(b));
  });

  public readonly enumUsages = computed<Record<string, EnumUsage[]>>(() => {
    const usages: Record<string, EnumUsage[]> = {};
    const entities = Object.values(this.irModel()?.entities || {});

    for (const entity of entities) {
      for (const col of entity.columns || []) {
        const enumKey = col.enumRef || (col.constraints?.enum?.length ? `${entity.name}.${col.name}` : null);
        if (!enumKey) continue;

        if (!usages[enumKey]) {
          usages[enumKey] = [];
        }
        usages[enumKey].push({
          entityName: entity.name,
          columnName: col.name,
          columnLabel: col.columnName || col.name
        });
      }
    }

    return usages;
  });

  public readonly enumDescriptors = computed<EnumDescriptor[]>(() => {
    const model = this.irModel();
    const usages = this.enumUsages();
    const result = new Map<string, EnumDescriptor>();

    for (const en of Object.values(model?.enums || {}) as IREnum[]) {
      result.set(en.name, {
        name: en.name,
        tableName: en.tableName || '',
        values: en.values || [],
        docs: en.docs || null,
        usages: usages[en.name] || [],
        isInline: false
      });
    }

    for (const entity of Object.values(model?.entities || {})) {
      for (const col of entity.columns || []) {
        if (!col.enumRef && col.constraints?.enum && col.constraints.enum.length > 0) {
          const inlineKey = `${entity.name}.${col.name}`;
          result.set(inlineKey, {
            name: inlineKey,
            tableName: entity.tableName || entity.name,
            values: col.constraints.enum,
            docs: col.documentation || null,
            usages: usages[inlineKey] || [],
            isInline: true
          });
        }
      }
    }

    return Array.from(result.values());
  });

  public readonly descriptorMap = computed<Record<string, EnumDescriptor>>(() => {
    const map: Record<string, EnumDescriptor> = {};
    for (const desc of this.enumDescriptors()) {
      map[desc.name] = desc;
    }
    return map;
  });

  public readonly activeFiltersCount = computed<number>(() => {
    const cfg = this.config();
    const globalKeys = Object.keys(cfg.allowedValues).length;
    const entityKeys = Object.values(cfg.entityOverrides).reduce((acc, map) => acc + Object.keys(map).length, 0);
    return cfg.hiddenEnums.length + globalKeys + entityKeys;
  });

  public setModel(model: IRModelJSON): void {
    if (model && model.entities) {
      this.irModel.set(model);
    }
  }

  public getFilteredValues(
    enumRef: string | null | undefined,
    options?: {
      entityName?: string | null;
      inlineValues?: string[];
      currentValue?: string | null;
    }
  ): string[] {
    const key = enumRef || '';
    const baseValues = key ? this.descriptorMap()[key]?.values : options?.inlineValues;
    if (!baseValues || baseValues.length === 0) return [];

    const cfg = this.config();
    if (key && cfg.hiddenEnums.includes(key)) {
      return options?.currentValue ? [options.currentValue] : [];
    }

    const entityName = options?.entityName || '';
    const entityWhitelist = entityName && key ? cfg.entityOverrides[entityName]?.[key] : undefined;
    const globalWhitelist = key ? cfg.allowedValues[key] : undefined;
    const whitelist = entityWhitelist ?? globalWhitelist;

    const filtered = whitelist ? baseValues.filter(v => whitelist.includes(v)) : [...baseValues];

    if (options?.currentValue && !filtered.includes(options.currentValue)) {
      return [options.currentValue, ...filtered];
    }

    return filtered;
  }

  public isEnumHidden(enumName: string): boolean {
    return this.config().hiddenEnums.includes(enumName);
  }

  public hasEntityOverride(enumName: string, entityName: string | null): boolean {
    if (!entityName || entityName === 'GLOBAL') return false;
    return this.config().entityOverrides[entityName]?.[enumName] !== undefined;
  }

  public getEffectiveAllowedValues(enumName: string, entityName: string | null): string[] {
    const allValues = this.descriptorMap()[enumName]?.values || [];
    const cfg = this.config();
    if (entityName && entityName !== 'GLOBAL' && cfg.entityOverrides[entityName]?.[enumName] !== undefined) {
      return cfg.entityOverrides[entityName][enumName];
    }
    if (cfg.allowedValues[enumName] !== undefined) {
      return cfg.allowedValues[enumName];
    }
    return allValues;
  }

  public isValueAllowed(enumName: string, value: string, entityName: string | null = 'GLOBAL'): boolean {
    return this.getEffectiveAllowedValues(enumName, entityName).includes(value);
  }

  public toggleEnumVisibility(enumName: string): void {
    this.config.update(cfg => {
      const hidden = cfg.hiddenEnums.includes(enumName)
        ? cfg.hiddenEnums.filter(n => n !== enumName)
        : [...cfg.hiddenEnums, enumName];
      return { ...cfg, hiddenEnums: hidden };
    });
  }

  public toggleValue(enumName: string, value: string, entityName: string | null = 'GLOBAL'): void {
    const allValues = this.descriptorMap()[enumName]?.values || [];
    const current = this.getEffectiveAllowedValues(enumName, entityName);
    const nextSet = new Set(current);

    if (nextSet.has(value)) {
      nextSet.delete(value);
    } else {
      nextSet.add(value);
    }

    const orderedNext = allValues.filter(v => nextSet.has(v));
    this.saveWhitelist(enumName, orderedNext, allValues, entityName);
  }

  public setAllValues(enumName: string, enabled: boolean, entityName: string | null = 'GLOBAL'): void {
    const allValues = this.descriptorMap()[enumName]?.values || [];
    const next = enabled ? [...allValues] : [];
    this.saveWhitelist(enumName, next, allValues, entityName);
  }

  public clearEnumFilter(enumName: string, entityName: string | null = 'GLOBAL'): void {
    this.config.update(cfg => {
      if (entityName && entityName !== 'GLOBAL') {
        const entityMap = { ...(cfg.entityOverrides[entityName] || {}) };
        delete entityMap[enumName];
        const nextOverrides = { ...cfg.entityOverrides };
        if (Object.keys(entityMap).length === 0) {
          delete nextOverrides[entityName];
        } else {
          nextOverrides[entityName] = entityMap;
        }
        return { ...cfg, entityOverrides: nextOverrides };
      }

      const nextAllowed = { ...cfg.allowedValues };
      delete nextAllowed[enumName];
      return {
        ...cfg,
        hiddenEnums: cfg.hiddenEnums.filter(n => n !== enumName),
        allowedValues: nextAllowed
      };
    });
  }

  public resetConfig(): void {
    this.config.set({ hiddenEnums: [], allowedValues: {}, entityOverrides: {} });
  }

  public exportConfigJson(): string {
    return JSON.stringify(this.config(), null, 2);
  }

  public importConfigJson(rawJson: string): boolean {
    try {
      const parsed = JSON.parse(rawJson);
      if (!parsed || typeof parsed !== 'object') return false;
      this.config.set({
        hiddenEnums: Array.isArray(parsed.hiddenEnums) ? parsed.hiddenEnums : [],
        allowedValues: parsed.allowedValues && typeof parsed.allowedValues === 'object' ? parsed.allowedValues : {},
        entityOverrides: parsed.entityOverrides && typeof parsed.entityOverrides === 'object' ? parsed.entityOverrides : {}
      });
      return true;
    } catch {
      return false;
    }
  }

  private saveWhitelist(
    enumName: string,
    orderedNext: string[],
    allValues: string[],
    entityName: string | null
  ): void {
    const isAllSelected = orderedNext.length === allValues.length;

    this.config.update(cfg => {
      if (entityName && entityName !== 'GLOBAL') {
        const entityMap = { ...(cfg.entityOverrides[entityName] || {}) };
        entityMap[enumName] = orderedNext;
        return {
          ...cfg,
          entityOverrides: { ...cfg.entityOverrides, [entityName]: entityMap }
        };
      }

      const nextAllowed = { ...cfg.allowedValues };
      if (isAllSelected) {
        delete nextAllowed[enumName];
      } else {
        nextAllowed[enumName] = orderedNext;
      }

      return { ...cfg, allowedValues: nextAllowed };
    });
  }

  private loadStoredConfig(): EnumFilterConfig {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return EMPTY_CONFIG;
      const parsed = JSON.parse(raw);
      return {
        hiddenEnums: Array.isArray(parsed.hiddenEnums) ? parsed.hiddenEnums : [],
        allowedValues: parsed.allowedValues && typeof parsed.allowedValues === 'object' ? parsed.allowedValues : {},
        entityOverrides: parsed.entityOverrides && typeof parsed.entityOverrides === 'object' ? parsed.entityOverrides : {}
      };
    } catch {
      return EMPTY_CONFIG;
    }
  }
}
