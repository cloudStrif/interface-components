import { ChangeDetectionStrategy, Component, computed, inject, input, linkedSignal, output, signal } from '@angular/core';
import { JsonPipe, NgClass } from '@angular/common';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormBuilder, FormControl, FormGroup, FormsModule, ReactiveFormsModule, Validators } from '@angular/forms';
import { map } from 'rxjs';

export type ExchangeDirection = 'export' | 'import';
export type MetadataSourceMode = 'xml' | 'custom';

export interface S3000LReportMetadata {
  direction: ExchangeDirection;
  sourceMode: MetadataSourceMode;
  msgId: string;
  msgDate: string;
  msgType: string;
  msgStatus: string;
  msgLang: string;
  secClass: string;
  projId: string;
  ctrId: string;
  sender: string;
  receiver: string;
  rmks: string;
}

type FieldKey = keyof Omit<S3000LReportMetadata, 'direction' | 'sourceMode'>;

export interface ReportFieldConfig {
  key: FieldKey;
  label?: string;
  type?: 'text' | 'datetime-local' | 'select' | 'textarea';
  options?: string[];
  required?: boolean;
  default?: string;
  placeholder?: string;
}

const DEFAULT_XML = `<?xml version="1.0" encoding="UTF-8"?>
<s3000l:msgData xmlns:s3000l="http://www.s3000l.org/s3000l">
  <msgHeader>
    <msgId>MSG-S3000L-2026-001</msgId>
    <msgDate>2026-12-09T10:30</msgDate>
    <msgType>Baseline</msgType>
    <msgStatus>formal</msgStatus>
    <msgLang>fr-FR</msgLang>
    <secClass>RESTRICTED</secClass>
    <projId>PRJ-M88</projId>
    <ctrId>CTR-DGA-2026</ctrId>
    <sender>F0221</sender>
    <receiver>FA440</receiver>
    <rmks>Rapport S3000L Issue 2.0</rmks>
  </msgHeader>
</s3000l:msgData>`;

@Component({
  selector: 'app-s3000l-report-form',
  standalone: true,
  imports: [JsonPipe, NgClass, FormsModule, ReactiveFormsModule],
  templateUrl: './s3000l-report-form.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class S3000LReportFormComponent {
  private readonly fb = inject(FormBuilder);

  readonly initialDirection = input<ExchangeDirection>('export');
  readonly importedXmlContent = input<string | null>(null);
  readonly metadataApplied = output<S3000LReportMetadata>();
  readonly modeChanged = output<MetadataSourceMode>();

  readonly directions: ExchangeDirection[] = ['export', 'import'];
  readonly sourceModes: { id: MetadataSourceMode; title: string; desc: string }[] = [
    { id: 'xml', title: 'Utiliser le XML importé', desc: 'Le formulaire est ignoré pour le rapport.' },
    { id: 'custom', title: 'Saisir via le formulaire', desc: 'Surcharge les attributs S3000L du rapport.' }
  ];
  readonly inputClass =
    'w-full px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:bg-white';

  readonly fields: ReportFieldConfig[] = [
    { key: 'msgId', required: true, default: 'MSG-S3000L-2026-001' },
    { key: 'msgDate', type: 'datetime-local', required: true, default: new Date().toISOString().slice(0, 16) },
    { key: 'msgType', type: 'select', default: 'Baseline', options: ['Baseline', 'Net change', 'Initial Delivery'] },
    { key: 'msgStatus', type: 'select', default: 'draft', options: ['draft', 'formal', 'master'] },
    { key: 'msgLang', type: 'select', default: 'fr-FR', options: ['fr-FR', 'en-US', 'en-GB', 'de-DE'] },
    { key: 'secClass', type: 'select', default: 'RESTRICTED', options: ['UNCLASSIFIED', 'RESTRICTED', 'CONFIDENTIAL', 'SECRET'] },
    { key: 'projId', placeholder: 'PRJ-M88' },
    { key: 'ctrId', placeholder: 'CTR-2026' },
    { key: 'sender', label: 'sender (msgParty)', placeholder: 'F0221' },
    { key: 'receiver', label: 'receiver (msgParty)', placeholder: 'FA440' },
    { key: 'rmks', type: 'textarea', placeholder: 'Remarques...' }
  ];

  readonly reportForm = new FormGroup(
    this.fields.reduce(
      (acc, f) => ({
        ...acc,
        [f.key]: this.fb.nonNullable.control(f.default ?? '', f.required ? Validators.required : [])
      }),
      {} as Record<FieldKey, FormControl<string>>
    )
  );

  readonly direction = linkedSignal(() => this.initialDirection());
  readonly sourceMode = signal<MetadataSourceMode>('custom');
  readonly rawXmlInput = linkedSignal(() => this.importedXmlContent() || DEFAULT_XML);
  readonly savedPayload = signal<S3000LReportMetadata | null>(null);
  readonly showJson = signal(false);

  private readonly formValue = toSignal(
    this.reportForm.valueChanges.pipe(map(() => this.reportForm.getRawValue())),
    { initialValue: this.reportForm.getRawValue() }
  );

  readonly parsedXml = computed<{ values: Partial<S3000LReportMetadata>; error: string | null }>(() => {
    const text = this.rawXmlInput().trim();
    if (!text) return { values: {}, error: null };

    const doc = new DOMParser().parseFromString(text, 'application/xml');
    if (doc.querySelector('parsererror')) return { values: {}, error: 'XML invalide' };

    const values: Partial<S3000LReportMetadata> = {};
    for (const { key } of this.fields) {
      const val = doc.getElementsByTagName(key)[0]?.textContent?.trim();
      if (val) values[key] = val;
    }
    return { values, error: null };
  });

  readonly effectiveMetadata = computed<S3000LReportMetadata>(() => {
    const base = this.sourceMode() === 'xml' ? { ...this.formValue(), ...this.parsedXml().values } : this.formValue();
    return { ...base, direction: this.direction(), sourceMode: this.sourceMode() };
  });

  setSourceMode(mode: MetadataSourceMode): void {
    this.sourceMode.set(mode);
    this.modeChanged.emit(mode);
  }

  onXmlFile(event: Event): void {
    const file = (event.target as HTMLInputElement).files?.[0];
    if (file) void file.text().then((content) => this.rawXmlInput.set(content));
  }

  fillFromXml(): void {
    this.reportForm.patchValue(this.parsedXml().values);
    this.setSourceMode('custom');
  }

  submit(): void {
    if (this.sourceMode() === 'custom' && this.reportForm.invalid) {
      this.reportForm.markAllAsTouched();
      return;
    }
    const payload = this.effectiveMetadata();
    this.savedPayload.set(payload);
    this.metadataApplied.emit(payload);
  }
}
