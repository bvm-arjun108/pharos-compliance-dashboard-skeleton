import { DatePipe, DecimalPipe } from '@angular/common';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, ParamMap, Router } from '@angular/router';
import { EMPTY, Observable, Subject, catchError, switchMap, tap } from 'rxjs';

type BatchStatus = 'ALL' | 'SUCCESSFUL' | 'ATTENTION';
type BatchIssueType =
  | 'ALL'
  | 'ACTIVITY_MISSING'
  | 'MISSING_ATTEMPTS'
  | 'TRANSFORMATION'
  | 'DUPLICATE_TRANSFORMATION'
  | 'EXCLUSION'
  | 'SIMULATED'
  | 'SOFT_DEDUP';
type BatchMetricFocus = 'DEFAULT' | 'REPORTED' | 'EXCLUDED';
type TransactionMetric =
  | 'ALL'
  | 'SELECTED'
  | 'ATTEMPTS_FOUND'
  | 'MISSING'
  | 'ACTIVITY_MISSING'
  | 'EXPECTED_ELIGIBLE'
  | 'ACTUAL_ELIGIBLE'
  | 'TRANSFORMED'
  | 'FAILED'
  | 'EXPECTED_REPORTABLE'
  | 'ACTUAL_REPORTABLE'
  | 'EXCLUDED'
  | 'SIMULATED'
  | 'ALREADY_REPORTED'
  | 'SOFT_DEDUP'
  | 'FILTERED'
  | 'SKIPPED'
  | 'FILTRATION_VARIANCE'
  | 'RECONCILIATION_VARIANCE'
  | 'TRANSFORMER_OUTPUT';

interface CountryOption {
  code: string;
  name: string;
}

interface BatchFilterOptionsResponse {
  countries: CountryOption[];
}

interface BatchExplorerSummary {
  allBatches: number;
  successfulBatches: number;
  attentionBatches: number;
  activityMissingBatches: number;
  missingAttemptBatches: number;
  transformationBatches: number;
  duplicateTransactionBatches: number;
  exclusionBatches: number;
  simulatedTransactionBatches: number;
  softDedupBatches: number;
}

interface BatchQueueItem {
  reportGroupId: number;
  reportGroupName: string | null;
  batchId: string;
  sequenceNumber: number;
  countryCode: string;
  countryName: string;
  reportingPeriodFrom: string | null;
  reportingPeriodTo: string | null;
  startedAt: string | null;
  completedAt: string | null;
  status: Exclude<BatchStatus, 'ALL'>;
  transformationFailures: number;
  reportedTransformationFailures: number;
  transformationFailureMismatch: boolean;
  missingAttempts: number;
  activityMissing: number;
  filtrationErrors: number;
  reconciliationImbalance: number;
  transformerOutput: number;
  excludedTransactions: number;
  duplicateTransactions: number;
  simulatedTransactions: number;
  softDedupTransactions: number;
  totalIssues: number;
}

interface BatchExplorerResponse {
  summary: BatchExplorerSummary;
  batches: BatchQueueItem[];
  matchingBatches: number;
  page: number;
  size: number;
  fromDate: string;
  toDate: string;
  status: BatchStatus;
  issueType: BatchIssueType;
  batchId: string;
  country: string;
  reportGroupId: number | null;
  reportGroupName: string | null;
  metricFocus: BatchMetricFocus;
}

interface BatchDetailsResponse {
  reportGroupId: number;
  reportGroupName: string | null;
  batchId: string;
  sequenceNumber: number;
  countryCode: string;
  countryName: string;
  reportingPeriodFrom: string | null;
  reportingPeriodTo: string | null;
  startedAt: string | null;
  completedAt: string | null;
  durationSeconds: number;
  operationalStatus: string;
  status: Exclude<BatchStatus, 'ALL'>;
  transformationFailures: number;
  reportedTransformationFailures: number;
  transformationFailureMismatch: boolean;
  missingAttempts: number;
  activityMissing: number;
  duplicateTransactions: number;
  filtrationErrors: number;
  reconciliationImbalance: number;
  totalIssues: number;
  selectedTransactions: number;
  transactionAttemptsFound: number;
  expectedReportableTransactions: number;
  actualReportableTransactions: number;
  expectedTransformationAttempts: number;
  actualTransformationAttempts: number;
  transformedActivities: number;
  transformationBalanced: boolean;
  transformerOutput: number;
  finalDownstreamReported: number | null;
  excludedTransactions: number;
  simulatedTransactions: number;
  alreadyReportedTransactions: number;
  softDedupTransactions: number;
  journeyAvailable: boolean;
  ruleHitsAvailable: boolean;
  exclusionsAvailable: boolean;
  // The report_group_config version this batch actually ran under (from its own report_batch_info
  // row) -- null if no report_batch_info row exists for this batch.
  reportSelectionVersionId: number | null;
  transformerVersionId: string | null;
}

interface ReportConfigSummary {
  reportGroupId: number;
  reportGroupName: string | null;
  reportSelectionVersionId: number;
  transformerVersionId: string;
  countryCode: string;
  countryName: string;
  reportType: string | null;
  active: boolean;
  mappingServiceName: string | null;
  modifiedAt: string | null;
}

interface ReportGroupOption {
  reportGroupId: number;
  reportGroupName: string | null;
  countryCode: string;
}

// Only the fields this page reads from GET /v1/report-configs/{reportGroupId}/
// {reportSelectionVersionId}/{transformerVersionId} -- the full response also carries
// processingBehavior/rules/strategies, which this summary panel doesn't show.
interface ReportConfigDetailsResponse {
  identity: { reportGroupId: number; reportGroupName: string | null; countryCode: string; countryName: string; reportType: string | null;
    active: boolean };
  versioning: { reportSelectionVersionId: number; transformerVersionId: string; modifiedAt: string | null };
  mapping: { serviceName: string | null };
}

@Component({
  standalone: true,
  imports: [DatePipe, DecimalPipe, FormsModule],
  templateUrl: './batch-explorer.component.html',
  styleUrl: './batch-explorer.component.css',
  host: { class: 'drilldown-page' }
})
export class BatchExplorerComponent implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);

  readonly filterOptions = signal<BatchFilterOptionsResponse>({ countries: [] });
  readonly reportGroupOptions = signal<ReportGroupOption[]>([]);
  readonly response = signal<BatchExplorerResponse | null>(null);
  readonly selectedBatch = signal<BatchQueueItem | null>(null);
  readonly selectedDetails = signal<BatchDetailsResponse | null>(null);
  readonly queueLoading = signal(false);
  readonly detailLoading = signal(false);
  readonly queueError = signal<string | null>(null);
  readonly detailError = signal<string | null>(null);
  readonly reportConfigSummary = signal<ReportConfigSummary | null>(null);
  readonly reportConfigLoading = signal(false);

  readonly fromDate = signal('');
  readonly toDate = signal('');
  readonly batchId = signal('');
  readonly country = signal('ALL');
  readonly status = signal<BatchStatus>('ALL');
  readonly issueType = signal<BatchIssueType>('ALL');
  readonly reportGroupId = signal<number | null>(null);
  readonly metricFocus = signal<BatchMetricFocus>('DEFAULT');
  readonly deepLinkSequenceNumber = signal<number | null>(null);
  readonly page = signal(0);
  readonly size = signal(50);

  /** Batch selections to load details for; {@code null} cancels without starting a new load. */
  private readonly detailRequests = new Subject<BatchQueueItem | null>();

  ngOnInit(): void {
    this.loadFilterOptions();

    // switchMap unsubscribes the previous in-flight request whenever a new one starts, so a slow
    // earlier response can never reach these handlers and overwrite a newer one.
    this.detailRequests
      .pipe(
        switchMap(batch => (batch ? this.fetchBatchDetails(batch) : EMPTY)),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe();
    this.route.queryParamMap
      .pipe(
        tap(params => {
          this.readRouteState(params);
          this.beginQueueLoad();
        }),
        switchMap(() => this.fetchQueue()),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe();
  }

  setBatchId(event: Event): void {
    this.batchId.set((event.target as HTMLInputElement).value);
  }

  /** Report groups belonging to the selected country -- every report group belongs to exactly
   *  one country, so this is a genuine many-to-one narrowing (a country can have several report
   *  groups). Unfiltered when country is 'ALL'. */
  readonly filteredReportGroupOptions = computed(() => {
    const country = this.country();
    return country === 'ALL'
      ? this.reportGroupOptions()
      : this.reportGroupOptions().filter(option => option.countryCode === country);
  });

  setCountryValue(country: string): void {
    this.country.set(country);
    // A report group belongs to exactly one country -- if the newly selected country no longer
    // matches the currently selected report group, that report group is about to disappear from
    // filteredReportGroupOptions above. Clearing it here keeps the two fields from ever
    // contradicting each other (previously: France + US SUBJECTIVE could be selected at once).
    const selectedReportGroupId = this.reportGroupId();
    if (selectedReportGroupId !== null && country !== 'ALL') {
      const stillValid = this.reportGroupOptions().some(
        option => option.reportGroupId === selectedReportGroupId && option.countryCode === country
      );
      if (!stillValid) {
        this.reportGroupId.set(null);
      }
    }
  }

  setReportGroupValue(value: number | null): void {
    this.reportGroupId.set(value);
    // The reverse direction: a report group pins down its country unambiguously, so selecting one
    // syncs the country field to match rather than truncating the country dropdown to a single
    // option -- the user can still freely browse other countries afterward (which re-filters the
    // report group list above, including clearing this selection if it's no longer valid there).
    if (value !== null) {
      const selected = this.reportGroupOptions().find(option => option.reportGroupId === value);
      if (selected) {
        this.country.set(selected.countryCode);
      }
    }
  }

  applyFilters(event: SubmitEvent): void {
    event.preventDefault();
    this.updateRoute({
      batchId: this.batchId().trim() || null,
      country: this.country(),
      reportGroupId: this.reportGroupId(),
      issueType: this.issueType(),
      metricFocus: this.metricFocus(),
      page: 0
    });
  }

  clearFilters(): void {
    this.updateRoute({ batchId: null, country: 'ALL', reportGroupId: null, page: 0 });
  }

  clearDrilldown(): void {
    this.updateRoute({
      reportGroupId: null,
      status: 'ALL',
      issueType: 'ALL',
      metricFocus: 'DEFAULT',
      page: 0
    });
  }

  selectStatus(status: BatchStatus): void {
    this.updateRoute({ status, issueType: 'ALL', metricFocus: 'DEFAULT', page: 0 });
  }

  selectAttentionReason(issueType: 'ALL' | 'ACTIVITY_MISSING' | 'MISSING_ATTEMPTS' | 'TRANSFORMATION'): void {
    this.updateRoute({ status: 'ATTENTION', issueType, metricFocus: 'DEFAULT', page: 0 });
  }

  showAttentionReasons(): boolean {
    return (
      this.status() === 'ATTENTION' ||
      this.issueType() === 'ACTIVITY_MISSING' ||
      this.issueType() === 'MISSING_ATTEMPTS' ||
      this.issueType() === 'TRANSFORMATION'
    );
  }

  selectNoAttentionSignal(issueType: 'ALL' | 'DUPLICATE_TRANSFORMATION' | 'EXCLUSION' | 'SIMULATED' | 'SOFT_DEDUP'): void {
    this.updateRoute({ status: 'SUCCESSFUL', issueType, metricFocus: 'DEFAULT', page: 0 });
  }

  showNoAttentionSignals(): boolean {
    return (
      this.status() === 'SUCCESSFUL' ||
      this.issueType() === 'DUPLICATE_TRANSFORMATION' ||
      this.issueType() === 'EXCLUSION' ||
      this.issueType() === 'SIMULATED' ||
      this.issueType() === 'SOFT_DEDUP'
    );
  }

  selectBatch(batch: BatchQueueItem): void {
    if (this.batchKey(this.selectedBatch()) === this.batchKey(batch)) {
      return;
    }
    this.selectedBatch.set(batch);
    this.loadBatchDetails(batch);
  }

  goToDashboard(): void {
    void this.router.navigate(['/batches'], {
      queryParams: {
        fromDate: this.fromDate(),
        toDate: this.toDate(),
        batchId: this.batchId().trim() || null,
        country: this.country()
      }
    });
  }

  openReportConfig(reportGroupId: number): void {
    void this.router.navigate(['/report-config'], {
      queryParams: { reportGroupId }
    });
  }

  openTransactionReport(metric: TransactionMetric): void {
    const batch = this.selectedBatch();
    if (!batch) {
      return;
    }
    // batchId + reportGroupId + sequenceNumber alone pin down the exact batch (see BATCH mode in
    // TransactionReportComponent.readRouteState), and `metric` alone picks the evidence bucket --
    // this page's own status()/issueType()/metricFocus() signals are BATCH-level investigation-
    // queue filters (e.g. status is 'ALL' | 'SUCCESSFUL' | 'ATTENTION'), an entirely different
    // domain from the transaction-level TransactionStatus the destination page's status filter
    // expects. They used to be forwarded here anyway: issueType/metricFocus are never read on
    // arrival (dead params), and status was silently parsed back to 'ALL' on arrival regardless of
    // which batch-queue tab was active when the metric was clicked.
    void this.router.navigate(['/transactions'], {
      queryParams: {
        reportGroupId: batch.reportGroupId,
        batchId: batch.batchId,
        sequenceNumber: batch.sequenceNumber,
        metric,
        fromDate: this.fromDate(),
        toDate: this.toDate(),
        country: this.country()
      }
    });
  }

  explorerTitle(): string {
    if (this.metricFocus() === 'REPORTED') {
      return 'Highest Transformer Output Batches';
    }
    if (this.metricFocus() === 'EXCLUDED') {
      return 'Highest Excluded Transactions Batches';
    }
    if (this.issueType() !== 'ALL') {
      return `${this.issueLabel(this.issueType())} Batches`;
    }
    if (this.status() === 'SUCCESSFUL') {
      return 'Batches Not Needing Attention';
    }
    if (this.status() === 'ATTENTION') {
      return 'Batches Needing Attention';
    }
    return 'Batch Explorer';
  }

  reportGroupContextName(): string | null {
    const reportGroupId = this.reportGroupId();
    if (reportGroupId === null) {
      return null;
    }
    return this.response()?.reportGroupName ?? `Report Group ${reportGroupId}`;
  }

  drilldownFocusLabel(): string {
    if (this.metricFocus() === 'REPORTED') {
      return 'Batches with transformer output, highest volume first';
    }
    if (this.metricFocus() === 'EXCLUDED') {
      return 'Batches with excluded transactions, highest volume first';
    }
    if (this.issueType() !== 'ALL') {
      return `${this.issueLabel(this.issueType())} evidence`;
    }
    if (this.status() === 'SUCCESSFUL') {
      return 'Batches not needing attention';
    }
    if (this.status() === 'ATTENTION') {
      return 'Batches needing attention';
    }
    return 'All batches';
  }

  issueLabel(issueType: BatchIssueType): string {
    switch (issueType) {
      case 'ACTIVITY_MISSING':
        return 'Activity Missing';
      case 'MISSING_ATTEMPTS':
        return 'Missing Attempt';
      case 'TRANSFORMATION':
        return 'Transformation Skipped';
      case 'DUPLICATE_TRANSFORMATION':
        return 'Duplicate Transactions';
      case 'EXCLUSION':
        return 'Exclusion Reason';
      case 'SIMULATED':
        return 'SML / Simulated';
      case 'SOFT_DEDUP':
        return 'Soft Dedup Dropped';
      default:
        return 'All';
    }
  }

  countryContext(): string {
    if (this.country() === 'ALL') {
      return 'All countries';
    }
    return (
      this.filterOptions().countries.find(option => option.code === this.country())?.name ??
      this.country()
    );
  }

  reportPeriodLabel(details: BatchDetailsResponse): string {
    const from = this.dateOnly(details.reportingPeriodFrom);
    const to = this.dateOnly(details.reportingPeriodTo);
    if (!from && !to) {
      return 'Reporting period unavailable';
    }
    return from === to || !to ? `Report period ${from}` : `Report period ${from} – ${to}`;
  }

  formatDuration(seconds: number): string {
    const minutes = Math.floor(seconds / 60);
    const remainingSeconds = seconds % 60;
    return `${minutes}m ${String(remainingSeconds).padStart(2, '0')}s`;
  }

  barShare(numerator: number, denominator: number): number {
    return denominator <= 0 ? 0 : Math.min(100, (numerator / denominator) * 100);
  }

  barRemainder(denominator: number, ...parts: number[]): number {
    return Math.max(0, denominator - parts.reduce((sum, part) => sum + part, 0));
  }

  /** Total selected transactions that didn't carry through cleanly — the sum of every Data
   *  Selection reason (missing attempt, activity missing, excluded, simulated, already reported,
   *  soft-dedup). */
  filteredTransactions(details: BatchDetailsResponse): number {
    return (
      details.missingAttempts +
      details.activityMissing +
      details.excludedTransactions +
      details.simulatedTransactions +
      details.alreadyReportedTransactions +
      details.softDedupTransactions
    );
  }

  /** The three ways a selected transaction never reaches a reportable outcome outside of exclusion
   *  -- no matching attempt ever arrived, the expected activity data was never found, or an attempt
   *  arrived but its transformation failed. Replaced the old "Reconciliation imbalance" card
   *  (expected vs. actual eligible), which in production is balanced almost every time and so
   *  rarely showed anything actionable; these counts are the actual failure modes that put a batch
   *  in "needs attention." */
  skippedTotal(details: BatchDetailsResponse): number {
    return details.missingAttempts + details.activityMissing + details.transformationFailures;
  }

  batchKey(batch: BatchQueueItem | null): string {
    return batch
      ? `${batch.reportGroupId}:${batch.batchId}:${batch.sequenceNumber}`
      : '';
  }

  private loadFilterOptions(): void {
    this.http.get<BatchFilterOptionsResponse>('/v1/batches/filter-options').subscribe({
      next: options => this.filterOptions.set(options),
      error: () => this.filterOptions.set({ countries: [] })
    });
    this.http.get<ReportGroupOption[]>('/v1/report-configs/report-groups').subscribe({
      next: options => this.reportGroupOptions.set(options),
      error: () => this.reportGroupOptions.set([])
    });
  }

  /** Clears everything tied to the previous queue and cancels its in-flight details/report-config
   *  load. Their loading flags are reset here because a cancelled request never clears them. */
  private beginQueueLoad(): void {
    this.detailRequests.next(null);
    this.queueLoading.set(true);
    this.queueError.set(null);
    this.selectedBatch.set(null);
    this.selectedDetails.set(null);
    this.reportConfigSummary.set(null);
    this.detailLoading.set(false);
    this.reportConfigLoading.set(false);
  }

  private fetchQueue(): Observable<BatchExplorerResponse> {
    let params = new HttpParams()
      .set('fromDate', this.fromDate())
      .set('toDate', this.toDate())
      .set('status', this.status())
      .set('issueType', this.issueType())
      .set('batchId', this.batchId().trim())
      .set('country', this.country())
      .set('metricFocus', this.metricFocus())
      .set('page', this.page())
      .set('size', this.size());
    if (this.reportGroupId() !== null) {
      params = params.set('reportGroupId', this.reportGroupId()!);
    }

    return this.http.get<BatchExplorerResponse>('/v1/batches', { params }).pipe(
      tap(response => {
        this.response.set(response);
        this.queueLoading.set(false);
        const requestedKey =
          this.reportGroupId() !== null &&
          this.batchId().trim() &&
          this.deepLinkSequenceNumber() !== null
            ? `${this.reportGroupId()}:${this.batchId().trim()}:${this.deepLinkSequenceNumber()}`
            : null;
        const matchedBatch = requestedKey
          ? (response.batches.find(batch => this.batchKey(batch) === requestedKey) ?? null)
          : null;
        const targetBatch = matchedBatch ?? response.batches[0] ?? null;
        this.selectedBatch.set(targetBatch);
        if (targetBatch) {
          this.loadBatchDetails(targetBatch);
        }
      }),
      catchError(() => {
        this.response.set(null);
        this.queueLoading.set(false);
        this.queueError.set('The batch work queue could not be loaded.');
        return EMPTY;
      })
    );
  }

  private loadBatchDetails(batch: BatchQueueItem): void {
    this.detailLoading.set(true);
    this.detailError.set(null);
    this.selectedDetails.set(null);
    this.reportConfigSummary.set(null);
    this.reportConfigLoading.set(false);
    this.detailRequests.next(batch);
  }

  private fetchBatchDetails(batch: BatchQueueItem): Observable<unknown> {
    const batchId = encodeURIComponent(batch.batchId);
    const url = `/v1/batches/${batch.reportGroupId}/${batchId}/${batch.sequenceNumber}`;
    return this.http.get<BatchDetailsResponse>(url).pipe(
      tap(details => {
        this.selectedDetails.set(details);
        this.detailLoading.set(false);
      }),
      // Uses this batch's own report_group_config version (from its report_batch_info row),
      // not whatever the report group's current/latest version happens to be -- a config
      // change since this batch ran would otherwise show the wrong report type, mapping
      // service, or active status for what actually processed it.
      switchMap(details =>
        this.fetchReportConfigSummary(batch.reportGroupId, details.reportSelectionVersionId, details.transformerVersionId)
      ),
      catchError(() => {
        this.detailLoading.set(false);
        this.detailError.set('The selected batch preview could not be loaded.');
        return EMPTY;
      })
    );
  }

  private fetchReportConfigSummary(
    reportGroupId: number,
    reportSelectionVersionId: number | null,
    transformerVersionId: string | null
  ): Observable<unknown> {
    if (reportSelectionVersionId === null || transformerVersionId === null) {
      // No report_batch_info row for this batch -- there's no version to look up, so fall
      // straight to the "no record found" empty state rather than guessing.
      this.reportConfigSummary.set(null);
      return EMPTY;
    }
    this.reportConfigLoading.set(true);
    this.reportConfigSummary.set(null);
    const path = `/v1/report-configs/${reportGroupId}/${reportSelectionVersionId}/${encodeURIComponent(transformerVersionId)}`;
    return this.http.get<ReportConfigDetailsResponse>(path).pipe(
      tap(response => {
        this.reportConfigSummary.set({
          reportGroupId: response.identity.reportGroupId,
          reportGroupName: response.identity.reportGroupName,
          reportSelectionVersionId: response.versioning.reportSelectionVersionId,
          transformerVersionId: response.versioning.transformerVersionId,
          countryCode: response.identity.countryCode,
          countryName: response.identity.countryName,
          reportType: response.identity.reportType,
          active: response.identity.active,
          mappingServiceName: response.mapping.serviceName,
          modifiedAt: response.versioning.modifiedAt
        });
        this.reportConfigLoading.set(false);
      }),
      catchError(() => {
        this.reportConfigLoading.set(false);
        this.reportConfigSummary.set(null);
        return EMPTY;
      })
    );
  }

  private readRouteState(params: ParamMap): void {
    const defaults = this.defaultPeriod();
    this.fromDate.set(params.get('fromDate') ?? defaults.fromDate);
    this.toDate.set(params.get('toDate') ?? defaults.toDate);
    this.batchId.set(params.get('batchId') ?? '');
    this.country.set(params.get('country') ?? 'ALL');
    this.status.set(this.parseStatus(params.get('status')));
    this.issueType.set(this.parseIssueType(params.get('issueType')));
    this.reportGroupId.set(this.parseReportGroupId(params.get('reportGroupId')));
    this.metricFocus.set(this.parseMetricFocus(params.get('metricFocus')));
    this.page.set(Math.max(0, Number(params.get('page') ?? 0) || 0));
    this.deepLinkSequenceNumber.set(this.parseReportGroupId(params.get('sequenceNumber')));
  }

  private updateRoute(queryParams: Record<string, string | number | null>): void {
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams,
      queryParamsHandling: 'merge'
    });
  }

  private parseStatus(value: string | null): BatchStatus {
    return value === 'SUCCESSFUL' || value === 'ATTENTION' ? value : 'ALL';
  }

  private parseIssueType(value: string | null): BatchIssueType {
    return value === 'ACTIVITY_MISSING' ||
      value === 'MISSING_ATTEMPTS' ||
      value === 'TRANSFORMATION' ||
      value === 'DUPLICATE_TRANSFORMATION' ||
      value === 'EXCLUSION' ||
      value === 'SIMULATED' ||
      value === 'SOFT_DEDUP'
      ? value
      : 'ALL';
  }

  private parseReportGroupId(value: string | null): number | null {
    if (value === null || value.trim() === '') {
      return null;
    }
    const reportGroupId = Number(value);
    return Number.isInteger(reportGroupId) && reportGroupId > 0 ? reportGroupId : null;
  }

  private parseMetricFocus(value: string | null): BatchMetricFocus {
    return value === 'REPORTED' || value === 'EXCLUDED' ? value : 'DEFAULT';
  }

  private defaultPeriod(): { fromDate: string; toDate: string } {
    const toDate = new Date();
    const fromDate = new Date(toDate);
    fromDate.setDate(fromDate.getDate() - 6);
    return { fromDate: this.toLocalDate(fromDate), toDate: this.toLocalDate(toDate) };
  }

  private toLocalDate(date: Date): string {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }

  private dateOnly(value: string | null): string {
    return value?.slice(0, 10) ?? '';
  }
}
