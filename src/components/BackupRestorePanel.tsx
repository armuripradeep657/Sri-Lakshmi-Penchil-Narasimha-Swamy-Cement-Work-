import React, { useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Calendar,
  CheckCircle2,
  Database,
  Download,
  FileJson,
  HardDriveDownload,
  Loader2,
  RotateCcw,
  ShieldCheck,
  Upload,
  X,
} from 'lucide-react';
import { useBillingData } from '../context/BillingDataContext';
import { useAuth } from '../context/AuthContext';
import {
  buildBackupArchive,
  exportBackupAsJson,
  exportBackupAsSqlite,
  getArchiveCounts,
  getTodayLocalYmd,
  parseBackupFile,
  sumArchiveCounts,
  type BackupScope,
  type ParsedBackupResult,
  type RestoreBackupSummary,
} from '../lib/backupRestore';
import { tr } from '../lib/i18n';

const LAST_BACKUP_STORAGE_KEY = 'slp_last_backup_meta_v1';

interface LastBackupMeta {
  atIso: string;
  format: 'sqlite' | 'json';
  scope: BackupScope;
  dateYmd: string;
  fileName: string;
  totalRecords: number;
}

function readLastBackupMeta(): LastBackupMeta | null {
  try {
    const raw = localStorage.getItem(LAST_BACKUP_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<LastBackupMeta>;
    if (!parsed.atIso || !parsed.format || !parsed.scope) return null;
    return parsed as LastBackupMeta;
  } catch {
    return null;
  }
}

function saveLastBackupMeta(meta: LastBackupMeta) {
  try {
    localStorage.setItem(LAST_BACKUP_STORAGE_KEY, JSON.stringify(meta));
  } catch {
    // ignore storage quota errors
  }
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

interface BackupRestorePanelProps {
  compact?: boolean;
}

export const BackupRestorePanel: React.FC<BackupRestorePanelProps> = ({ compact = false }) => {
  const {
    business,
    businessSettings,
    categories,
    products,
    customers,
    bills,
    billItems,
    payments,
    labourWorks,
    shopEntries,
    restoreCloudBackupArchive,
  } = useBillingData();
  const { isAdmin, language } = useAuth();

  const [scope, setScope] = useState<BackupScope>('daily');
  const [selectedDate, setSelectedDate] = useState<string>(() => getTodayLocalYmd());
  const [exportingFormat, setExportingFormat] = useState<'sqlite' | 'json' | null>(null);
  const [parsingFile, setParsingFile] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [parsedBackup, setParsedBackup] = useState<ParsedBackupResult | null>(null);
  const [restoreResult, setRestoreResult] = useState<RestoreBackupSummary | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [lastBackup, setLastBackup] = useState<LastBackupMeta | null>(() => readLastBackupMeta());
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const previewArchive = useMemo(
    () =>
      buildBackupArchive({
        scope,
        dateYmd: selectedDate,
        business,
        businessSettings,
        categories,
        products,
        customers,
        bills,
        billItems,
        payments,
        labourWorks,
        shopEntries,
      }),
    [
      scope,
      selectedDate,
      business,
      businessSettings,
      categories,
      products,
      customers,
      bills,
      billItems,
      payments,
      labourWorks,
      shopEntries,
    ]
  );

  const liveCounts = useMemo(() => getArchiveCounts(previewArchive), [previewArchive]);
  const liveTotalRecords = useMemo(() => sumArchiveCounts(liveCounts), [liveCounts]);

  const handleOneClickExport = async (format: 'sqlite' | 'json') => {
    setErrorMessage(null);
    setStatusMessage(null);
    setExportingFormat(format);
    try {
      const archive = buildBackupArchive({
        scope,
        dateYmd: selectedDate,
        business,
        businessSettings,
        categories,
        products,
        customers,
        bills,
        billItems,
        payments,
        labourWorks,
        shopEntries,
      });
      const counts = getArchiveCounts(archive);
      const total = sumArchiveCounts(counts);

      const fileName =
        format === 'sqlite' ? await exportBackupAsSqlite(archive) : exportBackupAsJson(archive);

      const meta: LastBackupMeta = {
        atIso: new Date().toISOString(),
        format,
        scope,
        dateYmd: selectedDate,
        fileName,
        totalRecords: total,
      };
      saveLastBackupMeta(meta);
      setLastBackup(meta);

      setStatusMessage(
        format === 'sqlite'
          ? tr(
              language,
              `SQLite database downloaded (${fileName}) with ${total} records.`,
              `SQLite డేటాబేస్ డౌన్‌లోడ్ అయింది (${fileName}) — ${total} రికార్డులు.`
            )
          : tr(
              language,
              `JSON cloud backup downloaded (${fileName}) with ${total} records.`,
              `JSON క్లౌడ్ బ్యాకప్ డౌన్‌లోడ్ అయింది (${fileName}) — ${total} రికార్డులు.`
            )
      );
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : tr(
              language,
              'Failed to generate backup file. Please try again.',
              'బ్యాకప్ ఫైల్ తయారు చేయడం విఫలమైంది. మళ్ళీ ప్రయత్నించండి.'
            )
      );
    } finally {
      setExportingFormat(null);
    }
  };

  const handleFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setErrorMessage(null);
    setStatusMessage(null);
    setRestoreResult(null);
    setParsedBackup(null);
    setParsingFile(true);

    try {
      const parsed = await parseBackupFile(file);
      setParsedBackup(parsed);
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : tr(
              language,
              'Could not read the selected backup file.',
              'ఎంచుకున్న బ్యాకప్ ఫైల్ చదవడం సాధ్యం కాలేదు.'
            )
      );
    } finally {
      setParsingFile(false);
    }
  };

  const handleConfirmRestore = async () => {
    if (!parsedBackup || !isAdmin) return;
    setErrorMessage(null);
    setStatusMessage(null);
    setRestoring(true);

    try {
      const summary = await restoreCloudBackupArchive(parsedBackup.archive);
      setRestoreResult(summary);
      setParsedBackup(null);
      setStatusMessage(
        tr(
          language,
          `Restore complete: ${summary.totalRestored} records restored to cloud (${summary.totalSkipped} already existed and were safely kept).`,
          `పునరుద్ధరణ పూర్తయింది: ${summary.totalRestored} రికార్డులు క్లౌడ్‌లో పునరుద్ధరించబడ్డాయి (${summary.totalSkipped} ఇప్పటికే ఉన్నందున సురక్షితంగా ఉంచబడ్డాయి).`
        )
      );
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : tr(
              language,
              'Cloud restore failed. Please check your internet connection and permissions.',
              'క్లౌడ్ పునరుద్ధరణ విఫలమైంది. దయచేసి ఇంటర్నెట్ మరియు అనుమతులను తనిఖీ చేయండి.'
            )
      );
    } finally {
      setRestoring(false);
    }
  };

  const todayYmd = getTodayLocalYmd();

  return (
    <div className="rounded-xl bg-white dark:bg-slate-900 border border-[#E5DDD3] dark:border-slate-800 p-5 sm:p-6 space-y-4">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#EFEAE2] dark:border-slate-800 pb-3.5">
        <div className="space-y-1">
          <h3 className="text-sm font-bold text-[#0A2240] dark:text-white flex items-center gap-2">
            <HardDriveDownload className="w-4 h-4 text-[#B76B1E]" />
            {tr(
              language,
              'One-Click Local SQLite & JSON Cloud Backup / Restore',
              'ఒకే క్లిక్ SQLite & JSON క్లౌడ్ బ్యాకప్ / పునరుద్ధరణ'
            )}
          </h3>
          <p className="text-xs text-[#6D665E] dark:text-slate-400">
            {tr(
              language,
              'Export daily transactions or the entire cloud ledger as a standard SQLite (.sqlite) database or JSON (.json) file, and restore missing records anytime.',
              'రోజువారీ లావాదేవీలు లేదా మొత్తం క్లౌడ్ డేటాను SQLite (.sqlite) లేదా JSON (.json) ఫైల్‌గా డౌన్‌లోడ్ చేసి, ఎప్పుడైనా పునరుద్ధరించండి.'
            )}
          </p>
        </div>

        {lastBackup && (
          <div className="text-[11px] font-medium px-2.5 py-1.5 rounded-lg bg-[#FAF6F0] dark:bg-slate-800 border border-[#E5DDD3] dark:border-slate-700 text-[#5C5349] dark:text-slate-300">
            <span className="font-bold text-[#0A2240] dark:text-white">
              {tr(language, 'Last backup:', 'చివరి బ్యాకప్:')}
            </span>{' '}
            {new Date(lastBackup.atIso).toLocaleString([], {
              dateStyle: 'medium',
              timeStyle: 'short',
            })}{' '}
            ({lastBackup.format.toUpperCase()} · {lastBackup.totalRecords})
          </div>
        )}
      </div>

      {/* Scope & Date Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-grid grid-cols-2 gap-1 p-1 rounded-lg bg-[#F6F1EA] dark:bg-slate-950 border border-[#E5DDD3] dark:border-slate-800">
          <button
            type="button"
            onClick={() => setScope('daily')}
            className={`px-3 py-1.5 rounded-md text-xs font-bold transition ${
              scope === 'daily'
                ? 'bg-[#0A2240] text-white shadow-sm'
                : 'text-[#0A2240] dark:text-slate-300 hover:bg-white/70 dark:hover:bg-slate-800'
            }`}
          >
            {tr(language, 'Daily Transactions', 'రోజువారీ లావాదేవీలు')}
          </button>
          <button
            type="button"
            onClick={() => setScope('full')}
            className={`px-3 py-1.5 rounded-md text-xs font-bold transition ${
              scope === 'full'
                ? 'bg-[#0A2240] text-white shadow-sm'
                : 'text-[#0A2240] dark:text-slate-300 hover:bg-white/70 dark:hover:bg-slate-800'
            }`}
          >
            {tr(language, 'Full Cloud Archive', 'పూర్తి క్లౌడ్ బ్యాకప్')}
          </button>
        </div>

        {scope === 'daily' && (
          <div className="flex items-center gap-2">
            <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#5C5349] dark:text-slate-300">
              <Calendar className="w-3.5 h-3.5 text-[#B76B1E]" />
              <span>{tr(language, 'Date:', 'తేదీ:')}</span>
            </label>
            <input
              type="date"
              value={selectedDate}
              max={todayYmd}
              onChange={(e) => setSelectedDate(e.target.value || todayYmd)}
              className="px-2.5 py-1.5 rounded-lg border border-[#E5DDD3] dark:border-slate-700 bg-[#FAF8F5] dark:bg-slate-950 text-xs font-semibold text-[#0A2240] dark:text-white"
            />
            {selectedDate !== todayYmd && (
              <button
                type="button"
                onClick={() => setSelectedDate(todayYmd)}
                className="px-2.5 py-1.5 rounded-lg border border-[#E5DDD3] dark:border-slate-700 text-[11px] font-bold text-[#0A2240] dark:text-slate-200 hover:bg-[#FAF8F5] dark:hover:bg-slate-800"
              >
                {tr(language, 'Today', 'ఈరోజు')}
              </button>
            )}
          </div>
        )}
      </div>

      {/* Live Transaction Counts Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
        <div className="rounded-lg border border-[#EFEAE2] dark:border-slate-800 bg-[#FAF8F5] dark:bg-slate-950/70 px-3 py-2.5">
          <div className="text-[11px] font-semibold text-[#6D665E] dark:text-slate-400">
            {tr(language, 'Bills & Items', 'బిల్లులు & ఐటమ్స్')}
          </div>
          <div className="text-base font-extrabold text-[#0A2240] dark:text-white mt-0.5 tabular-nums">
            {liveCounts.bills}{' '}
            <span className="text-[11px] font-semibold text-[#7A7168]">
              ({liveCounts.billItems} {tr(language, 'items', 'ఐటమ్స్')})
            </span>
          </div>
        </div>
        <div className="rounded-lg border border-[#EFEAE2] dark:border-slate-800 bg-[#FAF8F5] dark:bg-slate-950/70 px-3 py-2.5">
          <div className="text-[11px] font-semibold text-[#6D665E] dark:text-slate-400">
            {tr(language, 'Payments', 'చెల్లింపులు')}
          </div>
          <div className="text-base font-extrabold text-[#0F7B4D] dark:text-emerald-400 mt-0.5 tabular-nums">
            {liveCounts.payments}
          </div>
        </div>
        <div className="rounded-lg border border-[#EFEAE2] dark:border-slate-800 bg-[#FAF8F5] dark:bg-slate-950/70 px-3 py-2.5">
          <div className="text-[11px] font-semibold text-[#6D665E] dark:text-slate-400">
            {tr(language, 'Labour Entries', 'కూలీ నమోదులు')}
          </div>
          <div className="text-base font-extrabold text-[#9A4307] dark:text-amber-400 mt-0.5 tabular-nums">
            {liveCounts.labourWorks}
          </div>
        </div>
        <div className="rounded-lg border border-[#EFEAE2] dark:border-slate-800 bg-[#FAF8F5] dark:bg-slate-950/70 px-3 py-2.5">
          <div className="text-[11px] font-semibold text-[#6D665E] dark:text-slate-400">
            {tr(language, 'Shop Cashbook', 'షాప్ ఖాతా')}
          </div>
          <div className="text-base font-extrabold text-[#0A2240] dark:text-white mt-0.5 tabular-nums">
            {liveCounts.shopEntries}
          </div>
        </div>
      </div>

      {scope === 'full' && !compact && (
        <p className="text-[11px] text-[#6D665E] dark:text-slate-400">
          {tr(
            language,
            `Also includes ${liveCounts.categories} categories, ${liveCounts.products} products, and ${liveCounts.customers} customers (${liveTotalRecords} total cloud records).`,
            `దీనిలో ${liveCounts.categories} కేటగిరీలు, ${liveCounts.products} ఉత్పత్తులు మరియు ${liveCounts.customers} కస్టమర్లు కూడా ఉంటాయి (మొత్తం ${liveTotalRecords} రికార్డులు).`
          )}
        </p>
      )}

      {/* One-Click Action Buttons */}
      <div className="flex flex-wrap items-center gap-2.5 pt-1">
        <button
          type="button"
          disabled={exportingFormat !== null || restoring}
          onClick={() => handleOneClickExport('sqlite')}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#0A2240] hover:bg-[#13325B] text-white text-xs font-bold shadow-sm transition disabled:opacity-50"
        >
          {exportingFormat === 'sqlite' ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <Database className="w-3.5 h-3.5 text-[#F6C453]" />
          )}
          <span>
            {scope === 'daily'
              ? tr(language, 'One-Click SQLite (.sqlite)', 'SQLite బ్యాకప్ (.sqlite)')
              : tr(language, 'Full SQLite Backup (.sqlite)', 'పూర్తి SQLite బ్యాకప్ (.sqlite)')}
          </span>
        </button>

        <button
          type="button"
          disabled={exportingFormat !== null || restoring}
          onClick={() => handleOneClickExport('json')}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg border border-[#D8CFC3] dark:border-slate-700 bg-[#FAF8F5] dark:bg-slate-800 hover:bg-[#F2EBE1] dark:hover:bg-slate-700 text-[#0A2240] dark:text-white text-xs font-bold transition disabled:opacity-50"
        >
          {exportingFormat === 'json' ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <FileJson className="w-3.5 h-3.5 text-[#0F7B4D]" />
          )}
          <span>
            {scope === 'daily'
              ? tr(language, 'One-Click JSON (.json)', 'JSON బ్యాకప్ (.json)')
              : tr(language, 'Full JSON Backup (.json)', 'పూర్తి JSON బ్యాకప్ (.json)')}
          </span>
        </button>

        <button
          type="button"
          disabled={parsingFile || restoring || exportingFormat !== null}
          onClick={() => fileInputRef.current?.click()}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg border border-[#B76B1E]/40 bg-[#FDF7EC] dark:bg-amber-950/30 hover:bg-[#FAEDD6] dark:hover:bg-amber-950/50 text-[#8A4608] dark:text-amber-300 text-xs font-bold transition disabled:opacity-50"
        >
          {parsingFile ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <Upload className="w-3.5 h-3.5" />
          )}
          <span>
            {tr(language, 'Restore SQLite / JSON File', 'SQLite / JSON ఫైల్ పునరుద్ధరించు')}
          </span>
        </button>
        <input
          ref={fileInputRef}
          type="file"
          accept=".sqlite,.db,.sqlite3,.json,application/json,application/x-sqlite3,application/octet-stream"
          onChange={handleFileSelected}
          className="hidden"
        />
      </div>

      {/* Parsed Backup File Preview + Confirm Restore Box */}
      {parsedBackup && (
        <div className="rounded-xl border-2 border-[#B76B1E]/40 bg-[#FFFBF4] dark:bg-slate-950 p-4 space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div className="space-y-0.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#0A2240] text-white text-[10px] font-bold uppercase tracking-wide">
                  {parsedBackup.format === 'sqlite' ? (
                    <>
                      <Database className="w-3 h-3 text-[#F6C453]" /> SQLite 3
                    </>
                  ) : (
                    <>
                      <FileJson className="w-3 h-3 text-emerald-300" /> JSON
                    </>
                  )}
                </span>
                <span className="text-xs font-bold text-[#0A2240] dark:text-white break-all">
                  {parsedBackup.fileName}
                </span>
                <span className="text-[11px] text-[#6D665E]">
                  ({formatBytes(parsedBackup.fileSizeBytes)})
                </span>
              </div>
              <p className="text-[11px] text-[#6D665E] dark:text-slate-400">
                {tr(language, 'Scope:', 'పరిధి:')}{' '}
                <strong className="text-[#0A2240] dark:text-slate-200">
                  {parsedBackup.archive.scope === 'daily'
                    ? `${tr(language, 'Daily Transactions', 'రోజువారీ లావాదేవీలు')} (${parsedBackup.archive.backupDate})`
                    : tr(language, 'Full Cloud Archive', 'పూర్తి క్లౌడ్ బ్యాకప్')}
                </strong>{' '}
                · {tr(language, 'Exported:', 'ఎగుమతి:')}{' '}
                {new Date(parsedBackup.archive.exportedAt).toLocaleString()}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setParsedBackup(null)}
              className="p-1 rounded-md text-[#6D665E] hover:bg-[#EFEAE2] dark:hover:bg-slate-800"
              aria-label="Dismiss backup preview"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]">
            <div className="rounded-md bg-white dark:bg-slate-900 border border-[#E5DDD3] dark:border-slate-800 px-2.5 py-1.5">
              <span className="text-[#6D665E]">{tr(language, 'Bills:', 'బిల్లులు:')}</span>{' '}
              <strong className="text-[#0A2240] dark:text-white">{parsedBackup.counts.bills}</strong>
            </div>
            <div className="rounded-md bg-white dark:bg-slate-900 border border-[#E5DDD3] dark:border-slate-800 px-2.5 py-1.5">
              <span className="text-[#6D665E]">{tr(language, 'Bill Items:', 'ఐటమ్స్:')}</span>{' '}
              <strong className="text-[#0A2240] dark:text-white">{parsedBackup.counts.billItems}</strong>
            </div>
            <div className="rounded-md bg-white dark:bg-slate-900 border border-[#E5DDD3] dark:border-slate-800 px-2.5 py-1.5">
              <span className="text-[#6D665E]">{tr(language, 'Payments:', 'చెల్లింపులు:')}</span>{' '}
              <strong className="text-[#0F7B4D]">{parsedBackup.counts.payments}</strong>
            </div>
            <div className="rounded-md bg-white dark:bg-slate-900 border border-[#E5DDD3] dark:border-slate-800 px-2.5 py-1.5">
              <span className="text-[#6D665E]">{tr(language, 'Labour / Cash:', 'కూలీ / ఖాతా:')}</span>{' '}
              <strong className="text-[#9A4307]">
                {parsedBackup.counts.labourWorks} / {parsedBackup.counts.shopEntries}
              </strong>
            </div>
            {(parsedBackup.counts.products > 0 ||
              parsedBackup.counts.customers > 0 ||
              parsedBackup.counts.categories > 0) && (
              <div className="col-span-2 sm:col-span-4 rounded-md bg-white dark:bg-slate-900 border border-[#E5DDD3] dark:border-slate-800 px-2.5 py-1.5 text-[#5C5349] dark:text-slate-300">
                {tr(language, 'Catalog & Customers:', 'ఉత్పత్తులు & కస్టమర్లు:')}{' '}
                <strong>{parsedBackup.counts.categories}</strong> {tr(language, 'categories', 'కేటగిరీలు')},{' '}
                <strong>{parsedBackup.counts.products}</strong> {tr(language, 'products', 'ఉత్పత్తులు')},{' '}
                <strong>{parsedBackup.counts.customers}</strong> {tr(language, 'customers', 'కస్టమర్లు')}
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <div className="flex items-center gap-1.5 text-[11px] text-[#5C5349] dark:text-slate-400">
              <ShieldCheck className="w-3.5 h-3.5 text-[#0F7B4D] shrink-0" />
              <span>
                {tr(
                  language,
                  'Safe merge: only missing records are restored; existing cloud transactions are never overwritten.',
                  'సురక్షిత పునరుద్ధరణ: లేని రికార్డులు మాత్రమే జోడించబడతాయి; ఉన్న డేటా తొలగించబడదు.'
                )}
              </span>
            </div>

            {isAdmin ? (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={restoring}
                  onClick={() => setParsedBackup(null)}
                  className="px-3 py-2 rounded-lg border border-[#E5DDD3] dark:border-slate-700 text-xs font-semibold text-[#5C5349] dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800"
                >
                  {tr(language, 'Cancel', 'రద్దు చేయి')}
                </button>
                <button
                  type="button"
                  disabled={restoring || parsedBackup.totalRecords === 0}
                  onClick={handleConfirmRestore}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#0F7B4D] hover:bg-[#0B633D] text-white text-xs font-bold shadow-sm transition disabled:opacity-50"
                >
                  {restoring ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <RotateCcw className="w-3.5 h-3.5" />
                  )}
                  <span>
                    {restoring
                      ? tr(language, 'Restoring to Cloud...', 'క్లౌడ్‌లో పునరుద్ధరిస్తోంది...')
                      : tr(
                          language,
                          `Restore ${parsedBackup.totalRecords} Records Now`,
                          `${parsedBackup.totalRecords} రికార్డులను ఇప్పుడే పునరుద్ధరించు`
                        )}
                  </span>
                </button>
              </div>
            ) : (
              <span className="text-[11px] font-semibold text-[#9A4307]">
                {tr(
                  language,
                  'Owner / Admin access is required to restore files into the cloud.',
                  'క్లౌడ్‌లో పునరుద్ధరించడానికి యజమాని / అడ్మిన్ అనుమతి అవసరం.'
                )}
              </span>
            )}
          </div>
        </div>
      )}

      {/* Restore Detailed Summary Banner */}
      {restoreResult && (
        <div className="rounded-lg border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/80 dark:bg-emerald-950/30 p-3 space-y-1.5 text-xs">
          <div className="flex items-center gap-2 font-bold text-[#0F7B4D] dark:text-emerald-300">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>
              {tr(
                language,
                `Cloud Restore Finished · ${restoreResult.totalRestored} Added · ${restoreResult.totalSkipped} Already Present`,
                `క్లౌడ్ పునరుద్ధరణ పూర్తయింది · ${restoreResult.totalRestored} జోడించబడ్డాయి · ${restoreResult.totalSkipped} ఇప్పటికే ఉన్నాయి`
              )}
            </span>
          </div>
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-emerald-900/80 dark:text-emerald-200/80">
            <span>
              {tr(language, 'Bills:', 'బిల్లులు:')} +{restoreResult.restored.bills}
            </span>
            <span>
              {tr(language, 'Items:', 'ఐటమ్స్:')} +{restoreResult.restored.billItems}
            </span>
            <span>
              {tr(language, 'Payments:', 'చెల్లింపులు:')} +{restoreResult.restored.payments}
            </span>
            <span>
              {tr(language, 'Labour:', 'కూలీ:')} +{restoreResult.restored.labourWorks}
            </span>
            <span>
              {tr(language, 'Cashbook:', 'ఖాతా:')} +{restoreResult.restored.shopEntries}
            </span>
            <span>
              {tr(language, 'Customers:', 'కస్టమర్లు:')} +{restoreResult.restored.customers}
            </span>
            <span>
              {tr(language, 'Products:', 'ఉత్పత్తులు:')} +{restoreResult.restored.products}
            </span>
          </div>
        </div>
      )}

      {/* Status & Error Alerts */}
      {statusMessage && !restoreResult && (
        <div className="flex items-center gap-2 rounded-lg border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/70 dark:bg-emerald-950/30 px-3 py-2 text-xs font-medium text-[#0F7B4D] dark:text-emerald-300">
          <Download className="w-3.5 h-3.5 shrink-0" />
          <span>{statusMessage}</span>
        </div>
      )}

      {errorMessage && (
        <div className="flex items-center gap-2 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50/80 dark:bg-red-950/30 px-3 py-2 text-xs font-medium text-[#B91C1C] dark:text-red-300">
          <AlertCircle className="w-3.5 h-3.5 shrink-0" />
          <span>{errorMessage}</span>
        </div>
      )}
    </div>
  );
};
