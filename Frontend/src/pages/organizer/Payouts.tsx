import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Wallet, Clock, CheckCircle2, Percent, ChevronRight,
  Building2, AlertCircle, RefreshCw, Info, ArrowRight, X, Pencil,
} from 'lucide-react';
import { OrganizerLayout } from '@/components/OrganizerLayout';
import { Surface } from '@/components/Surface';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { payoutsService, type ManualPayoutInput } from '@/services/payouts.service';
import { formatAmount } from '@/lib/currency';

const STATUS_META: Record<string, { label: string; color: string; description: string }> = {
  created:   { label: 'Pending KYC',  color: 'text-amber-600',   description: 'Razorpay is reviewing your details. This takes 2–5 business days.' },
  activated: { label: 'Active',       color: 'text-emerald-600', description: 'Your account is verified. Payments are automatically split.' },
  suspended: { label: 'Suspended',    color: 'text-red-600',     description: 'Your account has been suspended. Contact Razorpay support.' },
};

const TRANSFER_STATUS: Record<string, { label: string; color: string }> = {
  processed: { label: 'Transferred', color: 'text-emerald-600' },
  pending:   { label: 'Pending',     color: 'text-amber-600' },
  failed:    { label: 'Failed',      color: 'text-red-500' },
};

const emptyForm: ManualPayoutInput = {
  payoutAccountName: '',
  payoutBankName: '',
  payoutAccountNumber: '',
  payoutIfsc: '',
  payoutUpiId: '',
};

const maskAccountNumber = (num: string): string => {
  const clean = num.trim();
  if (clean.length <= 4) return clean;
  return `${'•'.repeat(Math.max(4, clean.length - 4))}${clean.slice(-4)}`;
};

const Payouts = () => {
  const qc = useQueryClient();

  const { data, isLoading, isError } = useQuery({
    queryKey: ['organizer', 'payouts', 'account'],
    queryFn: () => payoutsService.getRouteAccount(),
    select: (r) => r.data,
  });

  const [showForm, setShowForm]     = useState(false);
  const [form, setForm]             = useState<ManualPayoutInput>(emptyForm);
  const [formErrors, setFormErrors] = useState<Partial<Record<keyof ManualPayoutInput, string>>>({});

  const saveAccount = useMutation({
    mutationFn: () =>
      payoutsService.saveManualAccount({
        payoutAccountName: form.payoutAccountName?.trim() || '',
        payoutBankName: form.payoutBankName?.trim() || '',
        payoutAccountNumber: form.payoutAccountNumber?.trim() || '',
        payoutIfsc: form.payoutIfsc?.trim().toUpperCase() || '',
        payoutUpiId: form.payoutUpiId?.trim() || '',
      }),
    onSuccess: () => {
      toast.success('Payout account details saved');
      setShowForm(false);
      qc.invalidateQueries({ queryKey: ['organizer', 'payouts', 'account'] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const refresh = useMutation({
    mutationFn: () => payoutsService.refreshStatus(),
    onSuccess: (r) => {
      toast.success(`Status: ${r.data.status}`);
      qc.invalidateQueries({ queryKey: ['organizer', 'payouts', 'account'] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const set = (field: keyof ManualPayoutInput, value: string) => {
    setForm((f) => ({ ...f, [field]: value }));
    if (formErrors[field]) setFormErrors((e) => { const n = { ...e }; delete n[field]; return n; });
  };

  const openForm = () => {
    const acc = data?.account;
    setForm({
      payoutAccountName: acc?.payoutAccountName ?? '',
      payoutBankName: acc?.payoutBankName ?? '',
      payoutAccountNumber: acc?.payoutAccountNumber ?? '',
      payoutIfsc: acc?.payoutIfsc ?? '',
      payoutUpiId: acc?.payoutUpiId ?? '',
    });
    setFormErrors({});
    setShowForm(true);
  };

  const validate = (): boolean => {
    const e: Partial<Record<keyof ManualPayoutInput, string>> = {};
    const upi = (form.payoutUpiId ?? '').trim();
    const accName = (form.payoutAccountName ?? '').trim();
    const accNum = (form.payoutAccountNumber ?? '').trim();
    const ifsc = (form.payoutIfsc ?? '').trim().toUpperCase();

    const hasAnyBankField = Boolean(accName || accNum || ifsc || (form.payoutBankName ?? '').trim());
    if (!upi && !hasAnyBankField) {
      e.payoutAccountNumber = 'Enter your bank account details or a UPI ID';
    }

    if (hasAnyBankField) {
      if (!accName) e.payoutAccountName = 'Required';
      if (!accNum) e.payoutAccountNumber = 'Required';
      if (!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(ifsc)) e.payoutIfsc = 'Enter a valid IFSC code';
    }

    if (upi && !/^[\w.-]+@[\w.-]+$/.test(upi)) {
      e.payoutUpiId = 'Enter a valid UPI ID (e.g. name@okaxis)';
    }

    setFormErrors(e);
    return Object.keys(e).length === 0;
  };

  const account  = data?.account;
  const summary  = data?.summary;
  const transfers = data?.recentTransfers ?? [];
  const hasSavedPayout = Boolean(
    account?.payoutUpiId || (account?.payoutAccountNumber && account?.payoutIfsc)
  );
  const statusMeta = account?.razorpayAccountStatus
    ? STATUS_META[account.razorpayAccountStatus] ?? STATUS_META.created
    : null;

  return (
    <OrganizerLayout>
      <div className="space-y-6 pb-8">
        <div>
          <h1 className="text-3xl font-semibold text-foreground">Payouts</h1>
          <p className="text-sm text-muted-foreground mt-0.5">
            Save your bank account or UPI ID to receive ticket payouts (95% of every ticket sale).
          </p>
        </div>

        {isError && (
          <div className="flex items-center gap-2.5 rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
            <AlertCircle className="w-4 h-4 flex-shrink-0" /> Failed to load payout data.
          </div>
        )}

        {/* Earnings summary */}
        {!isLoading && summary && (
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            {[
              { label: 'Total earned',   value: formatAmount(summary.totalEarnings), icon: Wallet,        accent: '' },
              { label: 'Transferred',    value: formatAmount(summary.transferred),   icon: CheckCircle2,  accent: 'text-emerald-600' },
              { label: 'Pending',        value: formatAmount(summary.pending),       icon: Clock,         accent: 'text-amber-600' },
              { label: 'Platform fee',   value: formatAmount(summary.platformFee),   icon: Percent,       accent: 'text-muted-foreground' },
            ].map(({ label, value, icon: Icon, accent }, i) => (
              <motion.div key={i} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.07 }}>
                <Surface className="text-center py-5">
                  <Icon className="w-5 h-5 mx-auto mb-2 text-muted-foreground" />
                  <p className={`text-2xl font-bold ${accent || 'text-foreground'}`}>{value}</p>
                  <p className="text-xs text-muted-foreground mt-1">{label}</p>
                </Surface>
              </motion.div>
            ))}
          </div>
        )}
        {isLoading && (
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            {[...Array(4)].map((_, i) => <div key={i} className="h-28 bg-muted/50 rounded-2xl animate-pulse" />)}
          </div>
        )}

        {/* Payout Account (Bank / UPI) */}
        <Surface>
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2">
              <Building2 className="w-4 h-4 text-muted-foreground" />
              <h2 className="text-base font-semibold text-foreground">Payout Account</h2>
            </div>
            <div className="flex items-center gap-2">
              {account?.razorpayAccountId && (
                <Button size="sm" variant="ghost" onClick={() => refresh.mutate()} disabled={refresh.isPending}>
                  <RefreshCw className={`w-3.5 h-3.5 mr-1 ${refresh.isPending ? 'animate-spin' : ''}`} />
                  Refresh status
                </Button>
              )}
              {hasSavedPayout && (
                <Button size="sm" variant="outline" onClick={openForm}>
                  <Pencil className="w-3.5 h-3.5 mr-1.5" /> Edit details
                </Button>
              )}
            </div>
          </div>

          {!hasSavedPayout && !account?.razorpayAccountId ? (
            <div className="space-y-4">
              <div className="flex items-start gap-3 rounded-xl bg-primary/5 border border-primary/20 px-4 py-3">
                <Info className="w-4 h-4 text-primary flex-shrink-0 mt-0.5" />
                <div className="text-sm text-foreground">
                  <p className="font-medium">Add your bank account or UPI ID</p>
                  <p className="text-muted-foreground text-xs mt-0.5">
                    Save your bank or UPI details so we can settle <strong>95% of every ticket sale</strong> to your account (5% platform fee).
                  </p>
                </div>
              </div>
              <Button onClick={openForm} className="w-full sm:w-auto">
                <ArrowRight className="w-4 h-4 mr-2" /> Connect bank account
              </Button>
            </div>
          ) : (
            <div className="space-y-3">
              {hasSavedPayout && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
                  {account?.payoutAccountNumber && (
                    <div className="rounded-lg border border-border/60 bg-muted/30 px-3.5 py-2.5">
                      <p className="text-[11px] uppercase tracking-wide text-muted-foreground">Bank Account</p>
                      <p className="font-medium text-foreground mt-0.5">
                        {account.payoutAccountName || '—'}
                      </p>
                      <p className="text-xs font-mono text-muted-foreground mt-0.5">
                        {maskAccountNumber(account.payoutAccountNumber)}
                        {account.payoutIfsc ? ` · ${account.payoutIfsc}` : ''}
                      </p>
                      {account.payoutBankName && (
                        <p className="text-xs text-muted-foreground">{account.payoutBankName}</p>
                      )}
                    </div>
                  )}
                  {account?.payoutUpiId && (
                    <div className="rounded-lg border border-border/60 bg-muted/30 px-3.5 py-2.5">
                      <p className="text-[11px] uppercase tracking-wide text-muted-foreground">UPI ID</p>
                      <p className="font-mono font-medium text-foreground mt-0.5">{account.payoutUpiId}</p>
                    </div>
                  )}
                </div>
              )}

              <div className="flex items-center gap-2 rounded-lg bg-emerald-500/5 border border-emerald-500/20 px-3 py-2 text-xs text-emerald-700 dark:text-emerald-400">
                <CheckCircle2 className="w-3.5 h-3.5 flex-shrink-0" />
                Payout details saved. Ticket earnings (95% share) are settled directly to this account.
              </div>

              {account?.razorpayAccountId && statusMeta && (
                <div className="flex items-center gap-2 pt-1 text-xs text-muted-foreground">
                  <span className={`w-2 h-2 rounded-full ${account.razorpayAccountStatus === 'activated' ? 'bg-emerald-500' : account.razorpayAccountStatus === 'suspended' ? 'bg-red-500' : 'bg-amber-400'}`} />
                  <span className={`font-medium ${statusMeta.color}`}>Route: {statusMeta.label}</span>
                  <span className="font-mono bg-muted px-1.5 py-0.5 rounded">{account.razorpayAccountId}</span>
                </div>
              )}
            </div>
          )}
        </Surface>

        {/* Earnings by event */}
        {summary && summary.events.length > 0 && (
          <Surface>
            <h2 className="text-base font-semibold text-foreground mb-3">Earnings by event</h2>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-muted-foreground border-b border-border text-xs">
                    <th className="py-2 pr-4">Event</th>
                    <th className="py-2 text-right">Sales</th>
                    <th className="py-2 text-right">Gross</th>
                    <th className="py-2 text-right">Fee (5%)</th>
                    <th className="py-2 text-right">Your share</th>
                  </tr>
                </thead>
                <tbody>
                  {summary.events.map((e) => (
                    <tr key={e.eventId} className="border-b border-border/50">
                      <td className="py-2.5 pr-4 text-foreground font-medium">{e.title}</td>
                      <td className="py-2.5 text-right text-muted-foreground">{e.sales}</td>
                      <td className="py-2.5 text-right text-muted-foreground">{formatAmount(e.gross)}</td>
                      <td className="py-2.5 text-right text-muted-foreground">−{formatAmount(e.fee)}</td>
                      <td className="py-2.5 text-right font-semibold text-foreground">{formatAmount(e.earning)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Surface>
        )}

        {/* Recent transfers */}
        {transfers.length > 0 && (
          <Surface>
            <h2 className="text-base font-semibold text-foreground mb-3">Recent transfers</h2>
            <div className="space-y-2">
              {transfers.map((t) => {
                const ts = TRANSFER_STATUS[t.transferStatus ?? 'pending'] ?? TRANSFER_STATUS.pending;
                return (
                  <div key={t.id} className="flex items-center justify-between py-2 border-b border-border/50 last:border-0">
                    <div>
                      <p className="text-sm text-foreground font-medium">{t.event.title}</p>
                      <p className="text-xs text-muted-foreground">
                        {new Date(t.createdAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="text-sm font-semibold text-foreground">{formatAmount(Number(t.organizerEarning ?? 0))}</p>
                      <p className={`text-xs font-medium ${ts.color}`}>{ts.label}</p>
                    </div>
                  </div>
                );
              })}
            </div>
          </Surface>
        )}
      </div>

      {/* Bank / UPI modal */}
      <AnimatePresence>
        {showForm && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 flex items-start justify-center p-4 overflow-y-auto"
            onClick={(e) => e.target === e.currentTarget && setShowForm(false)}
          >
            <motion.div
              initial={{ scale: 0.95, y: 20 }}
              animate={{ scale: 1, y: 0 }}
              exit={{ scale: 0.95, y: 20 }}
              className="w-full max-w-lg my-8"
            >
              <Surface className="space-y-5">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="font-semibold text-foreground">Payout Bank &amp; UPI Details</p>
                    <p className="text-xs text-muted-foreground mt-0.5">Provide your bank account, UPI ID, or both</p>
                  </div>
                  <button onClick={() => setShowForm(false)} className="text-muted-foreground hover:text-foreground">
                    <X className="w-4 h-4" />
                  </button>
                </div>

                {/* Bank account */}
                <div>
                  <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-3">Bank Account</p>
                  <div className="grid grid-cols-1 gap-3">
                    <Field label="Account holder name" error={formErrors.payoutAccountName}>
                      <Input
                        value={form.payoutAccountName ?? ''}
                        onChange={(e) => set('payoutAccountName', e.target.value)}
                        placeholder="As per bank records"
                      />
                    </Field>
                    <Field label="Bank name (optional)" error={formErrors.payoutBankName}>
                      <Input
                        value={form.payoutBankName ?? ''}
                        onChange={(e) => set('payoutBankName', e.target.value)}
                        placeholder="e.g. HDFC Bank"
                      />
                    </Field>
                    <Field label="Account number" error={formErrors.payoutAccountNumber}>
                      <Input
                        value={form.payoutAccountNumber ?? ''}
                        onChange={(e) => set('payoutAccountNumber', e.target.value)}
                        className="font-mono"
                        placeholder="Enter account number"
                      />
                    </Field>
                    <Field label="IFSC code" error={formErrors.payoutIfsc}>
                      <Input
                        value={form.payoutIfsc ?? ''}
                        onChange={(e) => set('payoutIfsc', e.target.value.toUpperCase())}
                        maxLength={11}
                        className="font-mono uppercase"
                        placeholder="HDFC0001234"
                      />
                    </Field>
                  </div>
                </div>

                {/* UPI */}
                <div>
                  <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-3">UPI (Optional / Alternative)</p>
                  <Field label="UPI ID" error={formErrors.payoutUpiId}>
                    <Input
                      value={form.payoutUpiId ?? ''}
                      onChange={(e) => set('payoutUpiId', e.target.value)}
                      className="font-mono"
                      placeholder="yourname@okaxis"
                    />
                  </Field>
                </div>

                <div className="flex items-start gap-2 rounded-lg bg-primary/5 border border-primary/20 px-3 py-2.5 text-xs text-muted-foreground">
                  <Info className="w-3.5 h-3.5 flex-shrink-0 mt-0.5 text-primary" />
                  Your 95% share from paid ticket sales will be transferred to this account. You can update these details anytime.
                </div>

                <div className="flex gap-2 pt-1">
                  <Button variant="outline" className="flex-1" onClick={() => setShowForm(false)} disabled={saveAccount.isPending}>
                    Cancel
                  </Button>
                  <Button className="flex-1" onClick={() => validate() && saveAccount.mutate()} disabled={saveAccount.isPending}>
                    <ChevronRight className="w-4 h-4 mr-1" />
                    {saveAccount.isPending ? 'Saving…' : 'Save payout details'}
                  </Button>
                </div>
              </Surface>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </OrganizerLayout>
  );
};

const Field = ({
  label, error, children, className = '',
}: {
  label: string; error?: string; children: React.ReactNode; className?: string;
}) => (
  <div className={`space-y-1 ${className}`}>
    <Label className="text-xs">{label}</Label>
    {children}
    {error && <p className="text-xs text-destructive">{error}</p>}
  </div>
);

export default Payouts;
