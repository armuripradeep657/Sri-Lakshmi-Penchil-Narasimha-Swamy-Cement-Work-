import React, { useState } from 'react';
import {
  AtSign,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Edit3,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  Mail,
  Pencil,
  Phone,
  Shield,
  Trash2,
  UserCheck,
  UserPlus,
  UserX,
  XCircle,
} from 'lucide-react';
import { useBillingData } from '../context/BillingDataContext';
import { useAuth } from '../context/AuthContext';
import { formatTimestamp } from '../lib/firebase';
import { maskEmail, maskPhone } from '../lib/e2eCrypto';
import { normalizeUsername } from '../lib/mpinCrypto';
import { formatCurrency } from '../lib/upiAndExport';
import { ApprovalRequest, UserRole } from '../types/billing';
import { formatAppDate, tr, translatePersonName, translateStatus } from '../lib/i18n';

export const UserManagementPage: React.FC = () => {
  const {
    users,
    invites,
    approvalRequests,
    inviteStaffMember,
    createStaffAccountWithPassword,
    adminUpdateUserCredentials,
    updateUserAccess,
    revokeInvite,
    reviewApprovalRequest,
  } = useBillingData();
  const { isAdmin, activeUid, language, privacyMode } = useAuth();
  const [reviewBusyId, setReviewBusyId] = useState<string | null>(null);

  const [createMode, setCreateMode] = useState<'password' | 'google'>('password');

  // Direct Username + Password state
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [phoneNumber, setPhoneNumber] = useState('');
  const [optionalEmail, setOptionalEmail] = useState('');
  const [createdCredentials, setCreatedCredentials] = useState<{
    displayName: string;
    username: string;
    password: string;
  } | null>(null);
  const [copiedCreds, setCopiedCreds] = useState(false);

  // Shared & Google invite state
  const [email, setEmail] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [role, setRole] = useState<UserRole>('cashier');
  const [canEditBills, setCanEditBills] = useState(false);
  const [canCancelBills, setCanCancelBills] = useState(false);
  const [canViewReports, setCanViewReports] = useState(true);
  const [canManageProducts, setCanManageProducts] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Inline username assignment for existing users
  const [editingUid, setEditingUid] = useState<string | null>(null);
  const [editingUsername, setEditingUsername] = useState('');
  const [savingEditUid, setSavingEditUid] = useState(false);

  if (!isAdmin) {
    return (
      <div className="rounded-xl bg-white dark:bg-slate-900 border border-[#E5DDD3] dark:border-slate-800 p-8 text-center text-xs text-[#6D665E]">
        {tr(
          language,
          'Administrator privileges are required to manage staff roles and permissions.',
          'సిబ్బంది పాత్రలు మరియు అనుమతులను నిర్వహించడానికి అడ్మిన్ హక్కులు అవసరం.'
        )}
      </div>
    );
  }

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    setFeedback(null);
    setCreatedCredentials(null);

    try {
      if (createMode === 'password') {
        const res = await createStaffAccountWithPassword({
          username,
          password,
          displayName,
          phoneNumber,
          email: optionalEmail,
          role,
          canEditBills,
          canCancelBills,
          canViewReports,
          canManageProducts,
        });
        setCreatedCredentials({
          displayName: displayName.trim(),
          username: res.username,
          password,
        });
        setFeedback(
          tr(
            language,
            `Staff login "@${res.username}" is active immediately! They can sign in from any device right now.`,
            `సిబ్బంది లాగిన్ "@${res.username}" వెంటనే యాక్టివేట్ అయింది! వారు ఇప్పుడు ఏ పరికరం నుండైనా లాగిన్ కావచ్చు.`
          )
        );
        setUsername('');
        setPassword('');
        setPhoneNumber('');
        setOptionalEmail('');
        setDisplayName('');
      } else {
        if (!email.trim() || !displayName.trim()) return;
        await inviteStaffMember({
          email,
          displayName,
          role,
          canEditBills,
          canCancelBills,
          canViewReports,
          canManageProducts,
        });
        setFeedback(
          tr(
            language,
            `Invited ${email.trim().toLowerCase()} as ${role}. They can now sign in with their Google account to claim access.`,
            `${email.trim().toLowerCase()} ను ${translateStatus(role, 'te')} గా ఆహ్వానించాము. వారు గూగుల్ ఖాతాతో లాగిన్ కావచ్చు.`
          )
        );
        setEmail('');
        setDisplayName('');
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : tr(language, 'Failed to create staff access.', 'సిబ్బంది ఖాతా సృష్టించడం విఫలమైంది.')
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleCopyCreatedCredentials = async () => {
    if (!createdCredentials || !navigator.clipboard) return;
    const text =
      language === 'te'
        ? `ఎస్‌ఎల్‌పి బిల్లింగ్ సిబ్బంది లాగిన్\nపేరు: ${createdCredentials.displayName}\nయూజర్ పేరు: ${createdCredentials.username}\nపాస్‌వర్డ్: ${createdCredentials.password}`
        : `SLP Billing Staff Login\nName: ${createdCredentials.displayName}\nUsername: ${createdCredentials.username}\nPassword: ${createdCredentials.password}`;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedCreds(true);
      setTimeout(() => setCopiedCreds(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleSaveRowUsername = async (uid: string) => {
    if (!editingUsername.trim()) return;
    setSavingEditUid(true);
    setError(null);
    try {
      await adminUpdateUserCredentials(uid, { username: editingUsername });
      setEditingUid(null);
      setEditingUsername('');
      setFeedback(tr(language, 'Updated staff username successfully.', 'సిబ్బంది యూజర్ పేరు నవీకరించబడింది.'));
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : tr(language, 'Failed to update username.', 'యూజర్ పేరు నవీకరించడం విఫలమైంది.')
      );
    } finally {
      setSavingEditUid(false);
    }
  };

  const showEmailPwdProviderHint =
    error && (error.includes('Email/Password') || error.includes('operation-not-allowed'));

  const pendingApprovals = approvalRequests.filter((r) => r.status === 'pending');

  const handleReviewApproval = async (req: ApprovalRequest, decision: 'approved' | 'rejected') => {
    setReviewBusyId(req.id);
    setError(null);
    setFeedback(null);
    try {
      await reviewApprovalRequest({ requestId: req.id, decision });
      setFeedback(
        decision === 'approved'
          ? req.requestType === 'bill_delete'
            ? tr(
                language,
                `Approved & directly deleted ${req.billNumber || 'bill'} from ${req.requesterName}.`,
                `${req.requesterName} అభ్యర్థించిన ${req.billNumber || 'బిల్'} ఆమోదించబడి నేరుగా తొలగించబడింది.`
              )
            : tr(language, `Approved request from ${req.requesterName}.`, `${req.requesterName} అభ్యర్థన ఆమోదించబడింది.`)
          : tr(language, `Declined request from ${req.requesterName}.`, `${req.requesterName} అభ్యర్థన తిరస్కరించబడింది.`)
      );
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : tr(language, 'Failed to review request.', 'అభ్యర్థనను సమీక్షించడం విఫలమైంది.')
      );
    } finally {
      setReviewBusyId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Pending Staff Approval Requests */}
      {pendingApprovals.length > 0 && (
        <div className="rounded-xl bg-white dark:bg-slate-900 border border-[#F0D9B5] dark:border-amber-900/60 overflow-hidden shadow-sm">
          <div className="px-5 py-3.5 bg-[#FDF3DF] dark:bg-amber-950/40 border-b border-[#F0D9B5] dark:border-amber-900/60 text-xs font-bold text-[#9A4307] dark:text-amber-300 flex items-center gap-2">
            <Clock className="w-4 h-4" />
            {tr(language, 'Pending Staff Approval Requests', 'పెండింగ్‌లో ఉన్న సిబ్బంది ఆమోద అభ్యర్థనలు')} ({pendingApprovals.length})
          </div>
          <div className="divide-y divide-[#EFEAE2] dark:divide-slate-800">
            {pendingApprovals.map((req) => {
              const isBusy = reviewBusyId === req.id;
              const isDeleteReq = req.requestType === 'bill_delete';
              return (
                <div key={req.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-start gap-3 min-w-0">
                    <div
                      className={`p-2 rounded-xl border shrink-0 ${
                        isDeleteReq
                          ? 'bg-[#FCE8E6] dark:bg-rose-950/50 border-[#F5C6C0] dark:border-rose-900/60'
                          : 'bg-[#FAF8F5] dark:bg-slate-800 border-[#E5DDD3] dark:border-slate-700'
                      }`}
                    >
                      {req.requestType === 'profile_update' ? (
                        <UserCheck className="w-4 h-4 text-[#0A2240] dark:text-sky-300" />
                      ) : isDeleteReq ? (
                        <Trash2 className="w-4 h-4 text-[#C23B2B] dark:text-rose-300" />
                      ) : (
                        <Pencil className="w-4 h-4 text-[#9A4307]" />
                      )}
                    </div>
                    <div className="min-w-0 space-y-1 text-xs">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-bold text-[#0A2240] dark:text-white">{req.requesterName}</span>
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                            isDeleteReq
                              ? 'bg-[#FCE8E6] dark:bg-rose-950/60 text-[#C23B2B] dark:text-rose-300'
                              : 'bg-[#F3EDE5] dark:bg-slate-800 text-[#9A4307]'
                          }`}
                        >
                          {req.requestType === 'profile_update'
                            ? tr(language, 'Profile Update', 'ప్రొఫైల్ మార్పు')
                            : isDeleteReq
                            ? tr(language, 'Bill Delete', 'బిల్ తొలగింపు')
                            : tr(language, 'Bill Edit', 'బిల్ సవరణ')}
                        </span>
                        <span className="text-[11px] text-[#8A8279]">
                          {formatAppDate(formatTimestamp(req.createdAt), language, true)}
                        </span>
                      </div>
                      {req.requestType === 'profile_update' ? (
                        <div className="flex items-start gap-2.5 text-[#2D3138] dark:text-slate-300">
                          {req.proposedPhotoDataUrl && (
                            <img
                              src={req.proposedPhotoDataUrl}
                              alt={req.requesterName}
                              className="w-10 h-10 rounded-lg object-cover border border-[#E5DDD3] shrink-0"
                              loading="lazy"
                              decoding="async"
                            />
                          )}
                          <ul className="space-y-0.5">
                            {req.proposedDisplayName !== undefined && (
                              <li>{tr(language, 'Name', 'పేరు')}: {req.currentDisplayName || '—'} → {req.proposedDisplayName}</li>
                            )}
                            {req.proposedPhoneNumber !== undefined && (
                              <li>{tr(language, 'Phone', 'ఫోన్')}: {req.currentPhoneNumber || '—'} → {req.proposedPhoneNumber || '—'}</li>
                            )}
                            {req.proposedUsername !== undefined && (
                              <li>{tr(language, 'Username', 'యూజర్ పేరు')}: {req.currentUsername ? '@' + req.currentUsername : '—'} → @{req.proposedUsername}</li>
                            )}
                            {req.proposedEmail !== undefined && (
                              <li>{tr(language, 'Email', 'ఇమెయిల్')}: {req.currentEmail || '—'} → {req.proposedEmail}</li>
                            )}
                            {req.proposedPhotoDataUrl !== undefined && (
                              <li>{tr(language, 'Updated Profile Photo', 'కొత్త ప్రొఫైల్ ఫోటో')}</li>
                            )}
                          </ul>
                        </div>
                      ) : (
                        <div className="text-[#2D3138] dark:text-slate-300">
                          <strong>{req.billNumber}</strong> · {req.customerName} ·{' '}
                          <span className="font-mono font-bold text-[#0A2240] dark:text-white">
                            {formatCurrency(req.grandTotal || 0)}
                          </span>
                          {req.reason ? ` · ${req.reason}` : ''}
                        </div>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleReviewApproval(req, 'approved')}
                      className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-white text-xs font-bold disabled:opacity-50 ${
                        isDeleteReq
                          ? 'bg-[#C23B2B] hover:bg-[#A32E20]'
                          : 'bg-[#15803D] hover:bg-[#166534]'
                      }`}
                    >
                      {isDeleteReq ? <Trash2 className="w-3.5 h-3.5" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
                      {isBusy
                        ? '...'
                        : isDeleteReq
                        ? tr(language, 'Approve & Delete', 'ఆమోదించి తొలగించు')
                        : tr(language, 'Approve', 'ఆమోదించు')}
                    </button>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleReviewApproval(req, 'rejected')}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#6D665E] hover:bg-[#4A4640] text-white text-xs font-bold disabled:opacity-50"
                    >
                      <XCircle className="w-3.5 h-3.5" />
                      {tr(language, 'Reject', 'తిరస్కరించు')}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Create Staff Form */}
      <form
        onSubmit={handleCreateSubmit}
        className="rounded-xl bg-white dark:bg-slate-900 border border-[#E5DDD3] dark:border-slate-800 p-5 sm:p-6 space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-[#0A2240] dark:text-white flex items-center gap-2">
              <UserPlus className="w-4 h-4 text-[#9A4307]" />{' '}
              {tr(language, 'Create Staff / Co-Admin Login', 'సిబ్బంది / సహ-అడ్మిన్ లాగిన్ సృష్టించండి')}
            </h2>
            <p className="text-xs text-[#6D665E] mt-0.5">
              {tr(
                language,
                'Create a ready-to-use Username & Password for any device, or send a Google email invite.',
                'ఏ పరికరంలోనైనా ఉపయోగించడానికి యూజర్ పేరు & పాస్‌వర్డ్ సృష్టించండి లేదా గూగుల్ ఇమెయిల్ ఆహ్వానం పంపండి.'
              )}
            </p>
          </div>
          <Shield className="w-5 h-5 text-[#9A4307]" />
        </div>

        {/* Mode Tabs */}
        <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-[#F6F1EA] dark:bg-slate-950 border border-[#E5DDD3] dark:border-slate-800 max-w-md">
          <button
            type="button"
            onClick={() => {
              setCreateMode('password');
              setError(null);
              setFeedback(null);
            }}
            className={`py-2 px-3 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition ${
              createMode === 'password'
                ? 'bg-[#0A2240] text-white shadow-sm'
                : 'text-[#0A2240] dark:text-slate-300 hover:bg-white'
            }`}
          >
            <AtSign className="w-3.5 h-3.5" /> {tr(language, 'Username & Password', 'యూజర్ పేరు & పాస్‌వర్డ్')}
          </button>
          <button
            type="button"
            onClick={() => {
              setCreateMode('google');
              setError(null);
              setFeedback(null);
            }}
            className={`py-2 px-3 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition ${
              createMode === 'google'
                ? 'bg-[#0A2240] text-white shadow-sm'
                : 'text-[#0A2240] dark:text-slate-300 hover:bg-white'
            }`}
          >
            <Mail className="w-3.5 h-3.5" /> {tr(language, 'Google Email Invite', 'గూగుల్ ఇమెయిల్ ఆహ్వానం')}
          </button>
        </div>

        {feedback && (
          <div className="rounded-lg bg-[#E7F6EC] dark:bg-emerald-950/30 border border-[#C5E8D1] dark:border-emerald-900/50 px-3 py-2.5 text-xs text-[#15803D] dark:text-emerald-300 space-y-2">
            <div>{feedback}</div>
            {createdCredentials && (
              <div className="rounded-lg bg-white dark:bg-slate-900 border border-[#C5E8D1] p-3 flex flex-wrap items-center justify-between gap-3 text-[#2D3138] dark:text-slate-200">
                <div className="font-mono text-[11px] space-y-0.5">
                  <div>
                    <span className="text-[#6D665E]">{tr(language, 'Name:', 'పేరు:')}</span>{' '}
                    <strong>{createdCredentials.displayName}</strong>
                  </div>
                  <div>
                    <span className="text-[#6D665E]">{tr(language, 'Username:', 'యూజర్ పేరు:')}</span>{' '}
                    <strong className="text-[#9A4307]">{createdCredentials.username}</strong>
                  </div>
                  <div>
                    <span className="text-[#6D665E]">{tr(language, 'Password:', 'పాస్‌వర్డ్:')}</span>{' '}
                    <strong>{createdCredentials.password}</strong>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleCopyCreatedCredentials}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0A2240] text-white text-[11px] font-semibold hover:bg-[#0A2240]"
                >
                  {copiedCreds ? <Check className="w-3.5 h-3.5 text-emerald-300" /> : <Copy className="w-3.5 h-3.5" />}
                  {copiedCreds
                    ? tr(language, 'Copied Login Info', 'లాగిన్ వివరాలు కాపీ అయ్యాయి')
                    : tr(language, 'Copy Login Info', 'లాగిన్ వివరాలు కాపీ చేయి')}
                </button>
              </div>
            )}
          </div>
        )}

        {error && (
          <div className="rounded-lg bg-[#FCE8E6] dark:bg-rose-950/30 border border-[#F5C6C0] dark:border-rose-900/50 px-3 py-2.5 text-xs text-[#C23B2B] dark:text-rose-300 space-y-2">
            <div>{error}</div>
            {showEmailPwdProviderHint && (
              <div className="text-[11px] opacity-90">
                {tr(
                  language,
                  'Password sign-in must be enabled in your authentication settings before creating username/password accounts.',
                  'యూజర్‌నేమ్/పాస్‌వర్డ్ ఖాతాలను సృష్టించే ముందు పాస్‌వర్డ్ లాగిన్ సక్రియం చేయాలి.'
                )}
              </div>
            )}
          </div>
        )}

        {createMode === 'password' ? (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
            <div>
              <label className="block font-medium text-[#6D665E] dark:text-slate-300 mb-1">
                {tr(language, 'Full Name *', 'పూర్తి పేరు *')}
              </label>
              <input
                required
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder={tr(language, 'Counter Staff Name', 'కౌంటర్ సిబ్బంది పేరు')}
                className="w-full px-3 py-2 rounded-lg border border-[#E5DDD3] dark:border-slate-700 bg-[#FAF8F5] dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="block font-medium text-[#6D665E] dark:text-slate-300 mb-1">
                {tr(language, 'Username *', 'యూజర్ పేరు *')}
              </label>
              <input
                required
                value={username}
                onChange={(e) => setUsername(normalizeUsername(e.target.value))}
                placeholder={tr(language, 'e.g. staff.ravi', 'ఉదా. staff.ravi')}
                className="w-full px-3 py-2 font-mono rounded-lg border border-[#E5DDD3] dark:border-slate-700 bg-[#FAF8F5] dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="block font-medium text-[#6D665E] dark:text-slate-300 mb-1">
                {tr(language, 'Password *', 'పాస్‌వర్డ్ *')}
              </label>
              <div className="relative">
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  minLength={4}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={tr(language, 'Min 4 characters', 'కనీసం 4 అక్షరాలు')}
                  className="w-full pl-3 pr-9 py-2 rounded-lg border border-[#E5DDD3] dark:border-slate-700 bg-[#FAF8F5] dark:bg-slate-950"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#8A8279] hover:text-[#2D3138]"
                >
                  {showPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                </button>
              </div>
            </div>
            <div>
              <label className="block font-medium text-[#6D665E] dark:text-slate-300 mb-1">
                {tr(language, 'Phone Number', 'ఫోన్ నంబర్')}
              </label>
              <input
                type="tel"
                value={phoneNumber}
                onChange={(e) => setPhoneNumber(e.target.value)}
                placeholder="9876543210"
                className="w-full px-3 py-2 font-mono rounded-lg border border-[#E5DDD3] dark:border-slate-700 bg-[#FAF8F5] dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="block font-medium text-[#6D665E] dark:text-slate-300 mb-1">
                {tr(language, 'Recovery Email (Optional)', 'రికవరీ ఇమెయిల్ (ఐచ్ఛికం)')}
              </label>
              <input
                type="email"
                value={optionalEmail}
                onChange={(e) => setOptionalEmail(e.target.value)}
                placeholder={tr(language, 'staff@gmail.com (optional)', 'staff@gmail.com (ఐచ్ఛికం)')}
                className="w-full px-3 py-2 font-mono rounded-lg border border-[#E5DDD3] dark:border-slate-700 bg-[#FAF8F5] dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="block font-medium text-[#6D665E] dark:text-slate-300 mb-1">
                {tr(language, 'Role', 'పాత్ర')}
              </label>
              <select
                value={role}
                onChange={(e) => setRole(e.target.value as UserRole)}
                className="w-full px-3 py-2 rounded-lg border border-[#E5DDD3] dark:border-slate-700 bg-[#FAF8F5] dark:bg-slate-950"
              >
                <option value="cashier">
                  {tr(language, 'Staff / Cashier (POS & Billing)', 'సిబ్బంది / క్యాషియర్ (బిల్లింగ్)')}
                </option>
                <option value="admin">
                  {tr(language, 'Co-Admin (Full Access)', 'సహ-అడ్మిన్ (పూర్తి అనుమతి)')}
                </option>
              </select>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
            <div>
              <label className="block font-medium text-[#6D665E] dark:text-slate-300 mb-1">
                {tr(language, 'Google Email *', 'గూగుల్ ఇమెయిల్ *')}
              </label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="cashier@gmail.com"
                className="w-full px-3 py-2 rounded-lg border border-[#E5DDD3] dark:border-slate-700 bg-[#FAF8F5] dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="block font-medium text-[#6D665E] dark:text-slate-300 mb-1">
                {tr(language, 'Full Name *', 'పూర్తి పేరు *')}
              </label>
              <input
                required
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder={tr(language, 'Counter Staff Name', 'కౌంటర్ సిబ్బంది పేరు')}
                className="w-full px-3 py-2 rounded-lg border border-[#E5DDD3] dark:border-slate-700 bg-[#FAF8F5] dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="block font-medium text-[#6D665E] dark:text-slate-300 mb-1">
                {tr(language, 'Role', 'పాత్ర')}
              </label>
              <select
                value={role}
                onChange={(e) => setRole(e.target.value as UserRole)}
                className="w-full px-3 py-2 rounded-lg border border-[#E5DDD3] dark:border-slate-700 bg-[#FAF8F5] dark:bg-slate-950"
              >
                <option value="cashier">
                  {tr(language, 'Staff / Cashier (POS & Billing)', 'సిబ్బంది / క్యాషియర్ (బిల్లింగ్)')}
                </option>
                <option value="admin">
                  {tr(language, 'Co-Admin (Full Access)', 'సహ-అడ్మిన్ (పూర్తి అనుమతి)')}
                </option>
              </select>
            </div>
          </div>
        )}

        <div className="flex flex-wrap gap-4 text-xs pt-1">
          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input type="checkbox" checked={canEditBills} onChange={(e) => setCanEditBills(e.target.checked)} />
            {tr(language, 'Can Edit Bill Notes', 'బిల్ గమనికలు సవరించగలరు')}
          </label>
          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input type="checkbox" checked={canCancelBills} onChange={(e) => setCanCancelBills(e.target.checked)} />
            {tr(language, 'Can Cancel Bills', 'బిల్లులు రద్దు చేయగలరు')}
          </label>
          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input type="checkbox" checked={canViewReports} onChange={(e) => setCanViewReports(e.target.checked)} />
            {tr(language, 'Can View Sales Reports', 'అమ్మకాల నివేదికలు చూడగలరు')}
          </label>
          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={canManageProducts}
              onChange={(e) => setCanManageProducts(e.target.checked)}
            />
            {tr(language, 'Can Manage Products & Stock', 'ఉత్పత్తులు & స్టాక్ నిర్వహించగలరు')}
          </label>
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={submitting}
            className="px-4 py-2 rounded-lg bg-[#0A2240] text-white text-xs font-semibold hover:bg-[#0A2240] disabled:opacity-50"
          >
            {submitting
              ? tr(language, 'Creating Access...', 'ఖాతా సృష్టించబడుతోంది...')
              : createMode === 'password'
              ? tr(language, 'Create Staff Username & Password', 'సిబ్బంది యూజర్ పేరు & పాస్‌వర్డ్ సృష్టించండి')
              : tr(language, 'Create Google Staff Invite', 'గూగుల్ సిబ్బంది ఆహ్వానం పంపండి')}
          </button>
        </div>
      </form>

      {/* Active Users Table */}
      <div className="rounded-xl bg-white dark:bg-slate-900 border border-[#E5DDD3] dark:border-slate-800 overflow-x-auto">
        <div className="px-5 py-3.5 border-b border-[#E5DDD3] dark:border-slate-800 text-xs font-bold text-[#0A2240] dark:text-white flex items-center gap-2">
          <UserCheck className="w-4 h-4 text-[#15803D]" />{' '}
          {tr(language, 'Authorized Accounts', 'అనుమతించబడిన ఖాతాలు')} ({users.length})
        </div>
        <table className="w-full text-xs text-left">
          <thead className="bg-[#FAF8F5] dark:bg-slate-950 text-[#6D665E] border-b border-[#E5DDD3] dark:border-slate-800">
            <tr>
              <th className="py-3 px-4 font-semibold">{tr(language, 'User', 'వినియోగదారు')}</th>
              <th className="py-3 px-4 font-semibold">{tr(language, 'Role', 'పాత్ర')}</th>
              <th className="py-3 px-4 font-semibold">
                {tr(language, 'Login Methods & Permissions', 'లాగిన్ పద్ధతులు & అనుమతులు')}
              </th>
              <th className="py-3 px-4 font-semibold">{tr(language, 'Status', 'స్థితి')}</th>
              <th className="py-3 px-4 font-semibold text-right">{tr(language, 'Controls', 'నియంత్రణలు')}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#EFEAE2] dark:divide-slate-800">
            {users.map((u) => {
              const isSelf = u.uid === activeUid;
              const isEditingThis = editingUid === u.uid;
              return (
                <tr key={u.uid} className="hover:bg-[#FAF8F5] dark:hover:bg-slate-800/40">
                  <td className="py-3 px-4">
                    <div className="flex items-center gap-2.5">
                      {u.photoDataUrl ? (
                        <img
                          src={u.photoDataUrl}
                          alt={translatePersonName(u.displayName, language)}
                          className="w-9 h-9 rounded-full object-cover border border-[#DFD7CC] shrink-0"
                          loading="lazy"
                          decoding="async"
                        />
                      ) : (
                        <div className="w-9 h-9 rounded-full bg-[#0A2240] text-white text-xs font-bold flex items-center justify-center shrink-0">
                          {(translatePersonName(u.displayName, language) || 'U').slice(0, 1).toUpperCase()}
                        </div>
                      )}
                      <div className="min-w-0">
                        <div className="font-semibold text-[#0A2240] dark:text-white truncate">
                          {translatePersonName(u.displayName, language)} {isSelf ? tr(language, '(You)', '(మీరు)') : ''}
                        </div>
                        {u.username && (
                          <div className="font-mono text-[11px] font-bold text-[#9A4307] truncate">
                            @{u.username}
                          </div>
                        )}
                        <div className="font-mono text-[11px] text-[#6D665E] truncate">
                          {privacyMode ? maskEmail(u.email) : u.email}
                        </div>
                        {u.phoneNumber && (
                          <div className="font-mono text-[11px] text-[#9A4307] flex items-center gap-1 mt-0.5">
                            <Phone className="w-3 h-3" /> {privacyMode ? maskPhone(u.phoneNumber) : u.phoneNumber}
                          </div>
                        )}
                      </div>
                    </div>
                  </td>
                  <td className="py-3 px-4 uppercase font-semibold">
                    {language === 'te' ? translateStatus(u.role, 'te') : u.role}
                  </td>
                  <td className="py-3 px-4 text-[11px] text-[#6D665E]">
                    <div className="space-y-1">
                      <div>
                        {[
                          u.canEditBills ? tr(language, 'Edit Bills', 'బిల్ సవరణ') : '',
                          u.canCancelBills ? tr(language, 'Cancel Bills', 'బిల్ రద్దు') : '',
                          u.canViewReports ? tr(language, 'Reports', 'నివేదికలు') : '',
                          u.canManageProducts ? tr(language, 'Inventory', 'ఇన్వెంటరీ') : '',
                        ]
                          .filter(Boolean)
                          .join(' · ') ||
                          tr(language, 'POS, My Bills, Scanner & Profile', 'బిల్లింగ్, నా బిల్లులు, స్కానర్ & ప్రొఫైల్')}
                      </div>
                      <div className="flex flex-wrap items-center gap-1">
                        {u.passwordEnabled && (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#F6F1EA] text-[#9A4307] border border-[#DFD7CC] text-[10px] font-bold">
                            <AtSign className="w-2.5 h-2.5" />{' '}
                            {tr(language, 'Username/Password', 'యూజర్ పేరు/పాస్‌వర్డ్')}
                          </span>
                        )}
                        {u.mpinEnabled && (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#E7F6EC] text-[#15803D] border border-[#C5E8D1] text-[10px] font-bold">
                            <KeyRound className="w-2.5 h-2.5" /> {tr(language, '4-Digit MPIN', '4-అంకెల ఎంపిన్')}
                          </span>
                        )}
                      </div>
                      {isEditingThis ? (
                        <div className="flex items-center gap-1.5 pt-1">
                          <input
                            type="text"
                            value={editingUsername}
                            onChange={(e) => setEditingUsername(normalizeUsername(e.target.value))}
                            placeholder={tr(language, 'username', 'యూజర్ పేరు')}
                            className="px-2 py-1 rounded border border-[#D5CBBE] font-mono text-[11px] w-32 bg-white text-[#0A2240]"
                          />
                          <button
                            type="button"
                            disabled={savingEditUid}
                            onClick={() => handleSaveRowUsername(u.uid)}
                            className="px-2 py-1 rounded bg-[#0A2240] text-white text-[10px] font-semibold"
                          >
                            {savingEditUid ? '...' : tr(language, 'Save', 'సేవ్')}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingUid(null);
                              setEditingUsername('');
                            }}
                            className="px-2 py-1 rounded border border-[#E5DDD3] text-[10px]"
                          >
                            {tr(language, 'Cancel', 'రద్దు')}
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            setEditingUid(u.uid);
                            setEditingUsername(u.username || '');
                          }}
                          className="inline-flex items-center gap-1 text-[10px] font-semibold text-[#9A4307] hover:underline pt-0.5"
                        >
                          <Edit3 className="w-2.5 h-2.5" />
                          {u.username
                            ? tr(language, 'Change Username', 'యూజర్ పేరు మార్చు')
                            : tr(language, 'Assign Username', 'యూజర్ పేరు కేటాయించు')}
                        </button>
                      )}
                    </div>
                  </td>
                  <td className="py-3 px-4">
                    <span
                      className={`font-semibold uppercase text-[11px] ${
                        u.status === 'active' ? 'text-[#15803D]' : 'text-[#C23B2B]'
                      }`}
                    >
                      {translateStatus(u.status, language)}
                    </span>
                  </td>
                  <td className="py-3 px-4 text-right space-x-2">
                    {!isSelf && (
                      <>
                        {u.status === 'active' ? (
                          <button
                            onClick={() => updateUserAccess(u.uid, { status: 'disabled' })}
                            className="px-2.5 py-1 rounded border border-amber-300 text-[#9A4307] text-[11px] font-semibold hover:bg-[#FDF3DF]"
                          >
                            {tr(language, 'Disable', 'నిలిపివేయి')}
                          </button>
                        ) : (
                          <button
                            onClick={() => updateUserAccess(u.uid, { status: 'active' })}
                            className="px-2.5 py-1 rounded bg-emerald-600 text-white text-[11px] font-semibold"
                          >
                            {tr(language, 'Enable', 'ప్రారంభించు')}
                          </button>
                        )}
                        {u.status !== 'revoked' && (
                          <button
                            onClick={() => updateUserAccess(u.uid, { status: 'revoked' })}
                            className="px-2.5 py-1 rounded bg-[#C23B2B] text-white text-[11px] font-semibold"
                          >
                            {tr(language, 'Revoke', 'రద్దు చేయి')}
                          </button>
                        )}
                      </>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Pending / History Invites */}
      {invites.length > 0 && (
        <div className="rounded-xl bg-white dark:bg-slate-900 border border-[#E5DDD3] dark:border-slate-800 overflow-x-auto">
          <div className="px-5 py-3.5 border-b border-[#E5DDD3] dark:border-slate-800 text-xs font-bold text-[#0A2240] dark:text-white flex items-center gap-2">
            <UserX className="w-4 h-4 text-[#6D665E]" />{' '}
            {tr(language, 'Google Staff Invitations', 'గూగుల్ సిబ్బంది ఆహ్వానాలు')} ({invites.length})
          </div>
          <table className="w-full text-xs text-left">
            <thead className="bg-[#FAF8F5] dark:bg-slate-950 text-[#6D665E] border-b border-[#E5DDD3] dark:border-slate-800">
              <tr>
                <th className="py-2.5 px-4 font-semibold">{tr(language, 'Email', 'ఇమెయిల్')}</th>
                <th className="py-2.5 px-4 font-semibold">{tr(language, 'Name', 'పేరు')}</th>
                <th className="py-2.5 px-4 font-semibold">{tr(language, 'Role', 'పాత్ర')}</th>
                <th className="py-2.5 px-4 font-semibold">{tr(language, 'Status', 'స్థితి')}</th>
                <th className="py-2.5 px-4 font-semibold text-right">{tr(language, 'Action', 'చర్య')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EFEAE2] dark:divide-slate-800">
              {invites.map((inv) => (
                <tr key={inv.id}>
                  <td className="py-2.5 px-4 font-mono">{inv.email}</td>
                  <td className="py-2.5 px-4">{inv.displayName}</td>
                  <td className="py-2.5 px-4 uppercase">
                    {language === 'te' ? translateStatus(inv.role, 'te') : inv.role}
                  </td>
                  <td className="py-2.5 px-4 uppercase font-semibold text-[11px]">
                    {translateStatus(inv.status, language)}
                  </td>
                  <td className="py-2.5 px-4 text-right">
                    {inv.status === 'pending' && (
                      <button
                        onClick={() => revokeInvite(inv.id)}
                        className="text-[#C23B2B] hover:underline font-medium"
                      >
                        {tr(language, 'Revoke Invite', 'ఆహ్వానం రద్దు చేయి')}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};
