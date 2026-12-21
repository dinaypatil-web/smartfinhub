import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useHybridAuth as useAuth } from '@/contexts/HybridAuthContext';
import { accountApi, categoryApi, loanEMIPaymentApi, transactionApi } from '@/db/api';
import type { Account, ExpenseCategory, LoanEMIPayment, Transaction } from '@/types/types';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Badge } from '@/components/ui/badge';
import { Switch } from '@/components/ui/switch';
import { Skeleton } from '@/components/ui/skeleton';
import BankLogo from '@/components/BankLogo';
import { formatCurrency } from '@/utils/format';
import {
  exportAccountStatementCSV,
  exportConsolidatedStatementsCSV,
  generateAccountStatement,
  generateConsolidatedStatements,
  generatePrintableStatementHTML,
  getPresetDateRange,
  type LedgerConvention,
  type PeriodPreset,
} from '@/utils/accountingStatements';
import { useToast } from '@/hooks/use-toast';
import {
  BookOpen,
  CheckCircle2,
  FileCode2,
  FileSpreadsheet,
  FileText,
  Landmark,
  Printer,
  Scale,
  ShieldCheck,
  TrendingUp,
  AlertTriangle,
} from 'lucide-react';

export default function Statements() {
  const { user, profile } = useAuth();
  const { toast } = useToast();
  const [searchParams, setSearchParams] = useSearchParams();

  const [loading, setLoading] = useState(true);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [loanEMIPayments, setLoanEMIPayments] = useState<LoanEMIPayment[]>([]);
  const [categories, setCategories] = useState<ExpenseCategory[]>([]);

  const initialMode = searchParams.get('mode') === 'consolidated' ? 'consolidated' : 'single';
  const [statementMode, setStatementMode] = useState<'single' | 'consolidated'>(initialMode);
  const [selectedAccountId, setSelectedAccountId] = useState<string>(
    searchParams.get('accountId') || ''
  );

  const [preset, setPreset] = useState<PeriodPreset>('this_month');
  const defaultRange = useMemo(() => getPresetDateRange('this_month'), []);
  const [startDate, setStartDate] = useState<string>(defaultRange.startDate);
  const [endDate, setEndDate] = useState<string>(defaultRange.endDate);
  const [convention, setConvention] = useState<LedgerConvention>('accounting');
  const [includeDisclosures, setIncludeDisclosures] = useState<boolean>(true);
  const [holderName, setHolderName] = useState<string>('');

  const currency = profile?.default_currency || 'INR';
  const effectiveHolderName =
    holderName.trim() || profile?.email || profile?.phone || 'SmartFinHub Account Holder';

  useEffect(() => {
    if (user?.id) {
      loadStatementData();
    }
  }, [user?.id]);

  useEffect(() => {
    const paramAccountId = searchParams.get('accountId');
    const paramMode = searchParams.get('mode');
    if (paramMode === 'consolidated' || paramMode === 'single') {
      setStatementMode(paramMode);
    }
    if (paramAccountId && accounts.some((a) => a.id === paramAccountId)) {
      setSelectedAccountId(paramAccountId);
    } else if (!selectedAccountId && accounts.length > 0) {
      setSelectedAccountId(accounts[0].id);
    }
  }, [accounts, searchParams]);

  const loadStatementData = async () => {
    if (!user) return;
    if (accounts.length === 0) {
      setLoading(true);
    }
    try {
      const [accData, txData, loanPayData, catData] = await Promise.all([
        accountApi.getAccounts(user.id),
        transactionApi.getTransactions(user.id),
        loanEMIPaymentApi.getLoanEMIPayments(user.id),
        categoryApi.getCategories(user.id),
      ]);
      setAccounts(accData);
      setTransactions(txData);
      setLoanEMIPayments(loanPayData);
      setCategories(catData);
      if (!selectedAccountId && accData.length > 0) {
        setSelectedAccountId(accData[0].id);
      }
    } catch (error: any) {
      console.error('Error loading accounting data:', error);
      toast({
        title: 'Error loading statements',
        description: error?.message || 'Failed to fetch account and ledger data.',
        variant: 'destructive',
      });
    } finally {
      setLoading(false);
    }
  };

  const handlePresetChange = (value: PeriodPreset) => {
    setPreset(value);
    if (value !== 'custom') {
      const range = getPresetDateRange(value);
      setStartDate(range.startDate);
      setEndDate(range.endDate);
    }
  };

  const selectedAccount = useMemo(
    () => accounts.find((a) => a.id === selectedAccountId) || accounts[0] || null,
    [accounts, selectedAccountId]
  );

  const singleStatement = useMemo(() => {
    if (!selectedAccount || !startDate || !endDate) return null;
    return generateAccountStatement({
      account: selectedAccount,
      allAccounts: accounts,
      transactions,
      loanEMIPayments,
      startDate,
      endDate,
      convention,
    });
  }, [selectedAccount, accounts, transactions, loanEMIPayments, startDate, endDate, convention]);

  const consolidatedStatements = useMemo(() => {
    if (accounts.length === 0 || !startDate || !endDate) return null;
    return generateConsolidatedStatements({
      accounts,
      transactions,
      loanEMIPayments,
      categories,
      startDate,
      endDate,
      currency,
      convention,
    });
  }, [accounts, transactions, loanEMIPayments, categories, startDate, endDate, currency, convention]);

  const handlePrintPDF = () => {
    if (statementMode === 'single' && !singleStatement) return;
    if (statementMode === 'consolidated' && !consolidatedStatements) return;

    const html = generatePrintableStatementHTML({
      mode: statementMode,
      accountHolder: effectiveHolderName,
      statement: singleStatement || undefined,
      consolidated: consolidatedStatements || undefined,
      includeDisclosures,
    });

    // Print via hidden iframe so popup blockers never interfere
    const iframe = document.createElement('iframe');
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    document.body.appendChild(iframe);

    const doc = iframe.contentWindow?.document;
    if (!doc) {
      document.body.removeChild(iframe);
      toast({
        title: 'Print Unavailable',
        description: 'Could not initialize print view in this browser.',
        variant: 'destructive',
      });
      return;
    }

    doc.open();
    doc.write(html);
    doc.close();

    setTimeout(() => {
      try {
        iframe.contentWindow?.focus();
        iframe.contentWindow?.print();
      } finally {
        setTimeout(() => {
          if (iframe.parentNode) {
            document.body.removeChild(iframe);
          }
        }, 1500);
      }
    }, 250);
  };

  const handleDownloadHTML = () => {
    if (statementMode === 'single' && !singleStatement) return;
    if (statementMode === 'consolidated' && !consolidatedStatements) return;

    const html = generatePrintableStatementHTML({
      mode: statementMode,
      accountHolder: effectiveHolderName,
      statement: singleStatement || undefined,
      consolidated: consolidatedStatements || undefined,
      includeDisclosures,
    });

    const blob = new Blob([html], { type: 'text/html;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download =
      statementMode === 'single' && singleStatement
        ? `Statement_${singleStatement.account.account_name.replace(/[^a-zA-Z0-9_-]/g, '_')}_${startDate}_to_${endDate}.html`
        : `Consolidated_Financial_Statements_${startDate}_to_${endDate}.html`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);

    toast({
      title: 'Statement Downloaded',
      description: 'Formatted HTML Statement saved for archival or offline printing.',
    });
  };

  const handleExportCSV = () => {
    if (statementMode === 'single' && singleStatement) {
      exportAccountStatementCSV(singleStatement);
      toast({
        title: 'CSV Exported',
        description: `Account ledger for ${singleStatement.account.account_name} exported.`,
      });
    } else if (statementMode === 'consolidated' && consolidatedStatements) {
      exportConsolidatedStatementsCSV(consolidatedStatements);
      toast({
        title: 'CSV Exported',
        description: 'Consolidated Balance Sheet, P&L, and Trial Balance exported.',
      });
    }
  };

  if (loading) {
    return (
      <div className="container mx-auto p-6 max-w-7xl space-y-6">
        <Skeleton className="h-12 w-72 bg-muted" />
        <Skeleton className="h-36 w-full bg-muted" />
        <Skeleton className="h-96 w-full bg-muted" />
      </div>
    );
  }

  return (
    <div className="container mx-auto p-4 sm:p-6 max-w-7xl space-y-6 animate-fade-in">
      {/* Page Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">Statement of Accounts</h1>
            <Badge variant="outline" className="border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 gap-1">
              <ShieldCheck className="h-3.5 w-3.5" />
              Ind AS / IFRS / GAAP
            </Badge>
          </div>
          <p className="text-sm text-muted-foreground mt-1">
            Generate double-entry account ledgers, Balance Sheet, Income & Expenditure, Trial Balance, and IAS 7 Cash Flows
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" onClick={handleExportCSV} disabled={accounts.length === 0}>
            <FileSpreadsheet className="h-4 w-4 mr-2" />
            Export CSV
          </Button>
          <Button variant="outline" size="sm" onClick={handleDownloadHTML} disabled={accounts.length === 0}>
            <FileCode2 className="h-4 w-4 mr-2" />
            Download HTML
          </Button>
          <Button size="sm" onClick={handlePrintPDF} disabled={accounts.length === 0}>
            <Printer className="h-4 w-4 mr-2" />
            Print / Save as PDF
          </Button>
        </div>
      </div>

      {/* Controls Card */}
      <Card>
        <CardHeader className="pb-4">
          <CardTitle className="text-base flex items-center gap-2">
            <BookOpen className="h-4 w-4 text-primary" />
            Statement Parameters & Accounting Standards Configuration
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
            <div className="space-y-1.5">
              <Label>Statement Type</Label>
              <Select
                value={statementMode}
                onValueChange={(val: 'single' | 'consolidated') => {
                  setStatementMode(val);
                  const next = new URLSearchParams(searchParams);
                  next.set('mode', val);
                  setSearchParams(next, { replace: true });
                }}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="single">Individual Account Ledger (SOA)</SelectItem>
                  <SelectItem value="consolidated">Consolidated Financial Statements</SelectItem>
                </SelectContent>
              </Select>
            </div>

            {statementMode === 'single' && (
              <div className="space-y-1.5">
                <Label>Account</Label>
                <Select
                  value={selectedAccount?.id || ''}
                  onValueChange={(val) => {
                    setSelectedAccountId(val);
                    const next = new URLSearchParams(searchParams);
                    next.set('accountId', val);
                    setSearchParams(next, { replace: true });
                  }}
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Select account" />
                  </SelectTrigger>
                  <SelectContent>
                    {accounts.map((acc) => (
                      <SelectItem key={acc.id} value={acc.id}>
                        {acc.account_name} ({acc.account_type.replace('_', ' ')})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}

            <div className="space-y-1.5">
              <Label>Period Preset</Label>
              <Select value={preset} onValueChange={(val: PeriodPreset) => handlePresetChange(val)}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="this_month">Current Month (MTD)</SelectItem>
                  <SelectItem value="last_month">Last Month</SelectItem>
                  <SelectItem value="current_quarter">Current Quarter</SelectItem>
                  <SelectItem value="last_quarter">Last Quarter</SelectItem>
                  <SelectItem value="fy_current">Current Financial Year (Apr–Mar)</SelectItem>
                  <SelectItem value="fy_previous">Previous Financial Year</SelectItem>
                  <SelectItem value="calendar_year">Calendar Year (Jan–Dec)</SelectItem>
                  <SelectItem value="last_90_days">Last 90 Days</SelectItem>
                  <SelectItem value="all_time">All Time</SelectItem>
                  <SelectItem value="custom">Custom Range</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="stmtStartDate">From Date</Label>
              <Input
                id="stmtStartDate"
                type="date"
                value={startDate}
                onChange={(e) => {
                  setPreset('custom');
                  setStartDate(e.target.value);
                }}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="stmtEndDate">To Date</Label>
              <Input
                id="stmtEndDate"
                type="date"
                value={endDate}
                onChange={(e) => {
                  setPreset('custom');
                  setEndDate(e.target.value);
                }}
              />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 pt-2 border-t border-border/60 items-end">
            <div className="space-y-1.5">
              <Label>Ledger Presentation Convention</Label>
              <Select value={convention} onValueChange={(v: LedgerConvention) => setConvention(v)}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="accounting">Double-Entry Ledger (Ind AS / IFRS / GAAP)</SelectItem>
                  <SelectItem value="passbook">Bank / Card Passbook View (Withdrawal=Dr, Deposit=Cr)</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="holderName">Account Holder / Entity Name (Optional)</Label>
              <Input
                id="holderName"
                placeholder={profile?.email || 'Your full name or entity name'}
                value={holderName}
                onChange={(e) => setHolderName(e.target.value)}
              />
            </div>

            <div className="flex items-center justify-between sm:justify-start gap-3 pb-2">
              <Switch
                id="includeDisclosures"
                checked={includeDisclosures}
                onCheckedChange={setIncludeDisclosures}
              />
              <Label htmlFor="includeDisclosures" className="cursor-pointer text-xs sm:text-sm">
                Include Accounting Policy Disclosures
              </Label>
            </div>
          </div>
        </CardContent>
      </Card>

      {accounts.length === 0 ? (
        <Card>
          <CardContent className="py-16 text-center text-muted-foreground">
            <Landmark className="h-12 w-12 mx-auto mb-3 opacity-50" />
            <p className="font-medium text-foreground">No accounts found</p>
            <p className="text-sm mt-1">Create an account first to generate compliant financial statements.</p>
          </CardContent>
        </Card>
      ) : statementMode === 'single' && singleStatement ? (
        <div className="space-y-6">
          {/* Statement Metadata Masthead */}
          <Card className="border-primary/20">
            <CardContent className="pt-6 space-y-5">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-4 border-b">
                <div className="flex items-center gap-3.5">
                  <BankLogo
                    src={singleStatement.account.institution_logo}
                    alt={singleStatement.account.institution_name || singleStatement.account.account_name}
                    bankName={singleStatement.account.institution_name || undefined}
                    className="h-12 w-12"
                  />
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <h2 className="text-xl font-bold">{singleStatement.account.account_name}</h2>
                      <Badge variant="secondary" className="capitalize">
                        {singleStatement.classification.category} • {singleStatement.classification.subCategory}
                      </Badge>
                    </div>
                    <p className="text-xs sm:text-sm text-muted-foreground mt-0.5">
                      {singleStatement.account.institution_name || 'Self-Custody'}
                      {singleStatement.account.last_4_digits && ` • A/C ••••${singleStatement.account.last_4_digits}`}
                      {' • '}
                      {singleStatement.classification.standardLabel}
                    </p>
                  </div>
                </div>

                <div className="flex flex-col md:items-end gap-1">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-mono text-muted-foreground">{singleStatement.statementRef}</span>
                    {singleStatement.isReconciled ? (
                      <Badge className="bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-500/30 gap-1">
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Reconciled
                      </Badge>
                    ) : (
                      <Badge variant="destructive" className="gap-1">
                        <AlertTriangle className="h-3.5 w-3.5" />
                        Variance: {singleStatement.reconciliationDiff}
                      </Badge>
                    )}
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Period: <strong className="text-foreground">{singleStatement.startDate}</strong> to{' '}
                    <strong className="text-foreground">{singleStatement.endDate}</strong>
                  </p>
                </div>
              </div>

              {/* Accounting Convention Info */}
              <div className="text-xs bg-muted/50 border border-border/60 rounded-lg px-3.5 py-2.5 text-muted-foreground">
                {singleStatement.convention === 'accounting' ? (
                  <span>
                    <strong>Double-Entry Accounting Basis:</strong> For{' '}
                    <strong className="text-foreground">{singleStatement.classification.category}</strong> accounts (normal balance{' '}
                    <strong className="text-foreground">{singleStatement.classification.normalBalance}</strong>),{' '}
                    {singleStatement.classification.category === 'Asset'
                      ? 'inflows/deposits are recorded as Debit (Dr) and outflows/payments as Credit (Cr).'
                      : 'repayments/reductions in debt are recorded as Debit (Dr) and charges/borrowings/interest as Credit (Cr).'}
                  </span>
                ) : (
                  <span>
                    <strong>Bank / Card Passbook Basis:</strong> Outflows and charges appear under{' '}
                    <strong className="text-foreground">Debit (Dr)</strong>; inflows, deposits, and repayments appear under{' '}
                    <strong className="text-foreground">Credit (Cr)</strong>.
                  </span>
                )}
              </div>

              {/* 4-Box Summary Strip */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="p-4 rounded-xl bg-muted/40 border border-border/60">
                  <p className="text-xs text-muted-foreground uppercase tracking-wider font-medium">
                    Opening Balance (b/f)
                  </p>
                  <p className="text-xl font-bold mt-1 tabular-nums">
                    {formatCurrency(singleStatement.openingBalanceDisplay, singleStatement.account.currency)}{' '}
                    <span className="text-xs font-semibold text-muted-foreground">{singleStatement.openingSide}</span>
                  </p>
                </div>

                <div className="p-4 rounded-xl bg-muted/40 border border-border/60">
                  <p className="text-xs text-muted-foreground uppercase tracking-wider font-medium">Total Debits (Dr)</p>
                  <p className="text-xl font-bold mt-1 tabular-nums">
                    {formatCurrency(singleStatement.totalDebits, singleStatement.account.currency)}
                  </p>
                </div>

                <div className="p-4 rounded-xl bg-muted/40 border border-border/60">
                  <p className="text-xs text-muted-foreground uppercase tracking-wider font-medium">Total Credits (Cr)</p>
                  <p className="text-xl font-bold mt-1 tabular-nums">
                    {formatCurrency(singleStatement.totalCredits, singleStatement.account.currency)}
                  </p>
                </div>

                <div className="p-4 rounded-xl bg-primary/5 border border-primary/20">
                  <p className="text-xs text-muted-foreground uppercase tracking-wider font-medium">
                    Closing Balance (c/f)
                  </p>
                  <p className="text-xl font-bold mt-1 text-primary tabular-nums">
                    {formatCurrency(singleStatement.closingBalanceDisplay, singleStatement.account.currency)}{' '}
                    <span className="text-xs font-semibold">{singleStatement.closingSide}</span>
                  </p>
                </div>
              </div>

              {/* Ledger Table */}
              <div className="border rounded-xl overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow className="bg-muted/60">
                      <TableHead className="w-[105px]">Date</TableHead>
                      <TableHead className="w-[115px]">Voucher Ref</TableHead>
                      <TableHead>Particulars & Counterparty</TableHead>
                      <TableHead>Category / Head</TableHead>
                      <TableHead className="text-right">Debit (Dr)</TableHead>
                      <TableHead className="text-right">Credit (Cr)</TableHead>
                      <TableHead className="text-right">Running Balance</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody className="tabular-nums">
                    {/* Opening Balance b/f */}
                    <TableRow className="bg-muted/30 italic">
                      <TableCell className="whitespace-nowrap">{singleStatement.startDate}</TableCell>
                      <TableCell className="font-mono text-xs">OPEN-BF</TableCell>
                      <TableCell className="font-medium">Balance Brought Forward (b/f)</TableCell>
                      <TableCell>Opening Balance</TableCell>
                      <TableCell className="text-right">-</TableCell>
                      <TableCell className="text-right">-</TableCell>
                      <TableCell className="text-right font-semibold whitespace-nowrap">
                        {formatCurrency(singleStatement.openingBalanceDisplay, singleStatement.account.currency)}{' '}
                        <Badge variant="outline" className="ml-1 text-[10px]">
                          {singleStatement.openingSide}
                        </Badge>
                      </TableCell>
                    </TableRow>

                    {singleStatement.entries.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={7} className="text-center py-8 text-muted-foreground">
                          No transactions recorded for this account between {singleStatement.startDate} and{' '}
                          {singleStatement.endDate}.
                        </TableCell>
                      </TableRow>
                    ) : (
                      singleStatement.entries.map((entry) => (
                        <TableRow key={entry.id}>
                          <TableCell className="whitespace-nowrap text-xs sm:text-sm">{entry.date}</TableCell>
                          <TableCell className="font-mono text-xs text-muted-foreground">{entry.voucherRef}</TableCell>
                          <TableCell>
                            <div className="font-medium text-xs sm:text-sm">{entry.particulars}</div>
                            <div className="text-[11px] text-muted-foreground">
                              Counterparty: {entry.counterparty}
                            </div>
                            {entry.splitDetails.length > 0 && (
                              <div className="flex flex-wrap gap-1 mt-1">
                                {entry.splitDetails.map((s, idx) => (
                                  <Badge key={idx} variant="outline" className="text-[10px] py-0 px-1.5">
                                    {s.category}: {formatCurrency(s.amount, entry.currency)}
                                  </Badge>
                                ))}
                              </div>
                            )}
                          </TableCell>
                          <TableCell>
                            <Badge variant="secondary" className="text-xs font-normal">
                              {entry.category}
                            </Badge>
                          </TableCell>
                          <TableCell className="text-right font-medium whitespace-nowrap">
                            {entry.debit > 0 ? formatCurrency(entry.debit, entry.currency) : '-'}
                          </TableCell>
                          <TableCell className="text-right font-medium whitespace-nowrap">
                            {entry.credit > 0 ? formatCurrency(entry.credit, entry.currency) : '-'}
                          </TableCell>
                          <TableCell className="text-right font-semibold whitespace-nowrap">
                            {formatCurrency(entry.runningBalanceDisplay, entry.currency)}{' '}
                            <Badge variant="outline" className="ml-1 text-[10px]">
                              {entry.balanceSide}
                            </Badge>
                          </TableCell>
                        </TableRow>
                      ))
                    )}

                    {/* Closing Balance c/f */}
                    <TableRow className="bg-muted/60 font-bold border-t-2">
                      <TableCell className="whitespace-nowrap">{singleStatement.endDate}</TableCell>
                      <TableCell className="font-mono text-xs">CLOSE-CF</TableCell>
                      <TableCell colSpan={2}>Period Totals & Balance Carried Forward (c/f)</TableCell>
                      <TableCell className="text-right whitespace-nowrap">
                        {formatCurrency(singleStatement.totalDebits, singleStatement.account.currency)}
                      </TableCell>
                      <TableCell className="text-right whitespace-nowrap">
                        {formatCurrency(singleStatement.totalCredits, singleStatement.account.currency)}
                      </TableCell>
                      <TableCell className="text-right whitespace-nowrap text-primary">
                        {formatCurrency(singleStatement.closingBalanceDisplay, singleStatement.account.currency)}{' '}
                        <Badge variant="default" className="ml-1 text-[10px]">
                          {singleStatement.closingSide}
                        </Badge>
                      </TableCell>
                    </TableRow>
                  </TableBody>
                </Table>
              </div>
            </CardContent>
          </Card>
        </div>
      ) : consolidatedStatements ? (
        <Tabs defaultValue="balance-sheet" className="space-y-6">
          <div className="overflow-x-auto">
            <TabsList className="inline-flex w-full min-w-max lg:grid lg:grid-cols-4">
              <TabsTrigger value="balance-sheet">Balance Sheet (Ind AS 1)</TabsTrigger>
              <TabsTrigger value="income-expenditure">Income & Expenditure (P&L)</TabsTrigger>
              <TabsTrigger value="trial-balance">Trial Balance (Dr = Cr)</TabsTrigger>
              <TabsTrigger value="cash-flow">Cash Flow (IAS 7)</TabsTrigger>
            </TabsList>
          </div>

          {/* 1. Balance Sheet */}
          <TabsContent value="balance-sheet" className="space-y-4">
            <Card>
              <CardHeader className="flex flex-row items-center justify-between flex-wrap gap-2">
                <div>
                  <CardTitle className="flex items-center gap-2">
                    <Scale className="h-5 w-5 text-primary" />
                    Statement of Financial Position (Balance Sheet)
                  </CardTitle>
                  <CardDescription>
                    As of {consolidatedStatements.balanceSheet.asOfDate} • Currency: {currency}
                  </CardDescription>
                </div>
                <Badge className="bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-500/30">
                  Accounting Equation Balanced ✓
                </Badge>
              </CardHeader>
              <CardContent className="space-y-6">
                <div className="grid gap-4 md:grid-cols-3">
                  <div className="p-4 rounded-xl bg-emerald-500/5 border border-emerald-500/20">
                    <p className="text-xs text-muted-foreground uppercase">Total Assets</p>
                    <p className="text-2xl font-bold text-emerald-600 dark:text-emerald-400 mt-1 tabular-nums">
                      {formatCurrency(consolidatedStatements.balanceSheet.totalAssets, currency)}
                    </p>
                  </div>
                  <div className="p-4 rounded-xl bg-rose-500/5 border border-rose-500/20">
                    <p className="text-xs text-muted-foreground uppercase">Total Liabilities</p>
                    <p className="text-2xl font-bold text-rose-600 dark:text-rose-400 mt-1 tabular-nums">
                      {formatCurrency(consolidatedStatements.balanceSheet.totalLiabilities, currency)}
                    </p>
                  </div>
                  <div className="p-4 rounded-xl bg-primary/5 border border-primary/20">
                    <p className="text-xs text-muted-foreground uppercase">Net Worth (Owner's Equity)</p>
                    <p className="text-2xl font-bold text-primary mt-1 tabular-nums">
                      {consolidatedStatements.balanceSheet.netWorth < 0 ? '-' : ''}
                      {formatCurrency(Math.abs(consolidatedStatements.balanceSheet.netWorth), currency)}
                    </p>
                  </div>
                </div>

                <div className="border rounded-xl overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow className="bg-muted/60">
                        <TableHead>Classification</TableHead>
                        <TableHead>Account Name</TableHead>
                        <TableHead>Institution</TableHead>
                        <TableHead>Account No.</TableHead>
                        <TableHead className="text-right">Balance as of {consolidatedStatements.balanceSheet.asOfDate}</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody className="tabular-nums">
                      {consolidatedStatements.balanceSheet.currentAssets.map((a) => (
                        <TableRow key={a.accountId}>
                          <TableCell><Badge variant="outline">Current Asset</Badge></TableCell>
                          <TableCell className="font-medium">{a.accountName}</TableCell>
                          <TableCell>{a.institutionName}</TableCell>
                          <TableCell className="font-mono text-xs">{a.maskedNumber}</TableCell>
                          <TableCell className="text-right font-semibold text-emerald-600 dark:text-emerald-400">
                            {formatCurrency(a.amount, a.currency)}
                          </TableCell>
                        </TableRow>
                      ))}
                      <TableRow className="bg-muted/40 font-bold">
                        <TableCell colSpan={4}>TOTAL ASSETS</TableCell>
                        <TableCell className="text-right">
                          {formatCurrency(consolidatedStatements.balanceSheet.totalAssets, currency)}
                        </TableCell>
                      </TableRow>

                      {consolidatedStatements.balanceSheet.currentLiabilities.map((l) => (
                        <TableRow key={l.accountId}>
                          <TableCell><Badge variant="secondary">Current Liability</Badge></TableCell>
                          <TableCell className="font-medium">{l.accountName}</TableCell>
                          <TableCell>{l.institutionName}</TableCell>
                          <TableCell className="font-mono text-xs">{l.maskedNumber}</TableCell>
                          <TableCell className="text-right font-semibold text-rose-600 dark:text-rose-400">
                            {formatCurrency(l.amount, l.currency)}
                          </TableCell>
                        </TableRow>
                      ))}
                      {consolidatedStatements.balanceSheet.nonCurrentLiabilities.map((l) => (
                        <TableRow key={l.accountId}>
                          <TableCell><Badge variant="secondary">Non-Current Liability</Badge></TableCell>
                          <TableCell className="font-medium">{l.accountName}</TableCell>
                          <TableCell>{l.institutionName}</TableCell>
                          <TableCell className="font-mono text-xs">{l.maskedNumber}</TableCell>
                          <TableCell className="text-right font-semibold text-rose-600 dark:text-rose-400">
                            {formatCurrency(l.amount, l.currency)}
                          </TableCell>
                        </TableRow>
                      ))}
                      <TableRow className="bg-muted/40 font-bold">
                        <TableCell colSpan={4}>TOTAL LIABILITIES</TableCell>
                        <TableCell className="text-right">
                          {formatCurrency(consolidatedStatements.balanceSheet.totalLiabilities, currency)}
                        </TableCell>
                      </TableRow>
                      <TableRow className="bg-primary/5 font-bold border-t-2">
                        <TableCell colSpan={4}>NET WORTH / OWNER'S EQUITY (Assets − Liabilities)</TableCell>
                        <TableCell className="text-right text-primary">
                          {consolidatedStatements.balanceSheet.netWorth < 0 ? '-' : ''}
                          {formatCurrency(Math.abs(consolidatedStatements.balanceSheet.netWorth), currency)}
                        </TableCell>
                      </TableRow>
                    </TableBody>
                  </Table>
                </div>
              </CardContent>
            </Card>
          </TabsContent>

          {/* 2. Income & Expenditure */}
          <TabsContent value="income-expenditure" className="space-y-4">
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <TrendingUp className="h-5 w-5 text-primary" />
                  Income & Expenditure Statement (Statement of Profit & Loss)
                </CardTitle>
                <CardDescription>
                  For the period {consolidatedStatements.startDate} to {consolidatedStatements.endDate}
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-6">
                <div className="grid gap-4 md:grid-cols-4">
                  <div className="p-4 rounded-xl bg-emerald-500/5 border border-emerald-500/20">
                    <p className="text-xs text-muted-foreground uppercase">Total Income</p>
                    <p className="text-xl font-bold text-emerald-600 dark:text-emerald-400 mt-1 tabular-nums">
                      {formatCurrency(consolidatedStatements.incomeExpenditure.totalIncome, currency)}
                    </p>
                  </div>
                  <div className="p-4 rounded-xl bg-rose-500/5 border border-rose-500/20">
                    <p className="text-xs text-muted-foreground uppercase">Total Expenses (incl. Interest)</p>
                    <p className="text-xl font-bold text-rose-600 dark:text-rose-400 mt-1 tabular-nums">
                      {formatCurrency(consolidatedStatements.incomeExpenditure.totalExpenses, currency)}
                    </p>
                  </div>
                  <div className="p-4 rounded-xl bg-primary/5 border border-primary/20">
                    <p className="text-xs text-muted-foreground uppercase">Net Surplus / (Deficit)</p>
                    <p className="text-xl font-bold text-primary mt-1 tabular-nums">
                      {consolidatedStatements.incomeExpenditure.netSurplusOrDeficit < 0 ? '-' : ''}
                      {formatCurrency(Math.abs(consolidatedStatements.incomeExpenditure.netSurplusOrDeficit), currency)}
                    </p>
                  </div>
                  <div className="p-4 rounded-xl bg-muted/50 border border-border/60">
                    <p className="text-xs text-muted-foreground uppercase">Savings Rate</p>
                    <p className="text-xl font-bold mt-1 tabular-nums">
                      {consolidatedStatements.incomeExpenditure.savingsRate}%
                    </p>
                  </div>
                </div>

                <div className="border rounded-xl overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow className="bg-muted/60">
                        <TableHead>Section</TableHead>
                        <TableHead>Category / Head</TableHead>
                        <TableHead className="text-right">Entries</TableHead>
                        <TableHead className="text-right">% Share</TableHead>
                        <TableHead className="text-right">Amount</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody className="tabular-nums">
                      {consolidatedStatements.incomeExpenditure.incomeLines.map((line) => (
                        <TableRow key={`inc-${line.head}`}>
                          <TableCell><Badge variant="outline" className="text-emerald-600 border-emerald-500/30">Income</Badge></TableCell>
                          <TableCell className="font-medium">{line.head}</TableCell>
                          <TableCell className="text-right">{line.transactionCount}</TableCell>
                          <TableCell className="text-right">{line.percentage}%</TableCell>
                          <TableCell className="text-right font-semibold text-emerald-600 dark:text-emerald-400">
                            {formatCurrency(line.amount, currency)}
                          </TableCell>
                        </TableRow>
                      ))}
                      <TableRow className="bg-muted/40 font-bold">
                        <TableCell colSpan={4}>TOTAL INCOME (A)</TableCell>
                        <TableCell className="text-right">
                          {formatCurrency(consolidatedStatements.incomeExpenditure.totalIncome, currency)}
                        </TableCell>
                      </TableRow>

                      {consolidatedStatements.incomeExpenditure.operatingExpenseLines.map((line) => (
                        <TableRow key={`exp-${line.head}`}>
                          <TableCell><Badge variant="outline" className="text-rose-600 border-rose-500/30">Operating Expense</Badge></TableCell>
                          <TableCell className="font-medium">{line.head}</TableCell>
                          <TableCell className="text-right">{line.transactionCount}</TableCell>
                          <TableCell className="text-right">{line.percentage}%</TableCell>
                          <TableCell className="text-right font-semibold text-rose-600 dark:text-rose-400">
                            {formatCurrency(line.amount, currency)}
                          </TableCell>
                        </TableRow>
                      ))}

                      {consolidatedStatements.incomeExpenditure.financeCostInterest > 0 && (
                        <TableRow>
                          <TableCell><Badge variant="outline" className="text-amber-600 border-amber-500/30">Finance Cost</Badge></TableCell>
                          <TableCell className="font-medium">Loan Interest Expense (EMI Bifurcation)</TableCell>
                          <TableCell className="text-right">-</TableCell>
                          <TableCell className="text-right">-</TableCell>
                          <TableCell className="text-right font-semibold text-amber-600 dark:text-amber-400">
                            {formatCurrency(consolidatedStatements.incomeExpenditure.financeCostInterest, currency)}
                          </TableCell>
                        </TableRow>
                      )}

                      <TableRow className="bg-muted/40 font-bold">
                        <TableCell colSpan={4}>TOTAL EXPENDITURE (B)</TableCell>
                        <TableCell className="text-right">
                          {formatCurrency(consolidatedStatements.incomeExpenditure.totalExpenses, currency)}
                        </TableCell>
                      </TableRow>

                      <TableRow className="bg-primary/5 font-bold border-t-2">
                        <TableCell colSpan={4}>NET SURPLUS / (DEFICIT) (A − B)</TableCell>
                        <TableCell className="text-right text-primary">
                          {consolidatedStatements.incomeExpenditure.netSurplusOrDeficit < 0 ? '-' : ''}
                          {formatCurrency(Math.abs(consolidatedStatements.incomeExpenditure.netSurplusOrDeficit), currency)}
                        </TableCell>
                      </TableRow>
                    </TableBody>
                  </Table>
                </div>
              </CardContent>
            </Card>
          </TabsContent>

          {/* 3. Trial Balance */}
          <TabsContent value="trial-balance" className="space-y-4">
            <Card>
              <CardHeader className="flex flex-row items-center justify-between flex-wrap gap-2">
                <div>
                  <CardTitle className="flex items-center gap-2">
                    <FileText className="h-5 w-5 text-primary" />
                    General Ledger Trial Balance
                  </CardTitle>
                  <CardDescription>
                    Double-Entry Verification for {consolidatedStatements.startDate} to {consolidatedStatements.endDate}
                  </CardDescription>
                </div>
                {consolidatedStatements.trialBalance.isClosingBalanced ? (
                  <Badge className="bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-500/30 gap-1">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    Balanced (Total Dr = Total Cr)
                  </Badge>
                ) : (
                  <Badge variant="destructive">Unbalanced — Check Orphan Entries</Badge>
                )}
              </CardHeader>
              <CardContent>
                <div className="border rounded-xl overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow className="bg-muted/60">
                        <TableHead>Code</TableHead>
                        <TableHead>Account Head</TableHead>
                        <TableHead>Class</TableHead>
                        <TableHead className="text-right">Opening Dr</TableHead>
                        <TableHead className="text-right">Opening Cr</TableHead>
                        <TableHead className="text-right">Period Dr</TableHead>
                        <TableHead className="text-right">Period Cr</TableHead>
                        <TableHead className="text-right">Closing Dr</TableHead>
                        <TableHead className="text-right">Closing Cr</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody className="tabular-nums text-xs sm:text-sm">
                      {consolidatedStatements.trialBalance.rows.map((row) => (
                        <TableRow key={`${row.accountCode}-${row.accountHead}`}>
                          <TableCell className="font-mono text-xs">{row.accountCode}</TableCell>
                          <TableCell className="font-medium">{row.accountHead}</TableCell>
                          <TableCell><Badge variant="outline" className="text-[10px]">{row.classification}</Badge></TableCell>
                          <TableCell className="text-right">{row.openingDr > 0 ? formatCurrency(row.openingDr, currency) : '-'}</TableCell>
                          <TableCell className="text-right">{row.openingCr > 0 ? formatCurrency(row.openingCr, currency) : '-'}</TableCell>
                          <TableCell className="text-right">{row.periodDr > 0 ? formatCurrency(row.periodDr, currency) : '-'}</TableCell>
                          <TableCell className="text-right">{row.periodCr > 0 ? formatCurrency(row.periodCr, currency) : '-'}</TableCell>
                          <TableCell className="text-right font-semibold">{row.closingDr > 0 ? formatCurrency(row.closingDr, currency) : '-'}</TableCell>
                          <TableCell className="text-right font-semibold">{row.closingCr > 0 ? formatCurrency(row.closingCr, currency) : '-'}</TableCell>
                        </TableRow>
                      ))}
                      <TableRow className="bg-muted/60 font-bold border-t-2">
                        <TableCell colSpan={3}>TOTALS (DOUBLE-ENTRY PROOF)</TableCell>
                        <TableCell className="text-right">{formatCurrency(consolidatedStatements.trialBalance.totals.openingDr, currency)}</TableCell>
                        <TableCell className="text-right">{formatCurrency(consolidatedStatements.trialBalance.totals.openingCr, currency)}</TableCell>
                        <TableCell className="text-right">{formatCurrency(consolidatedStatements.trialBalance.totals.periodDr, currency)}</TableCell>
                        <TableCell className="text-right">{formatCurrency(consolidatedStatements.trialBalance.totals.periodCr, currency)}</TableCell>
                        <TableCell className="text-right text-primary">{formatCurrency(consolidatedStatements.trialBalance.totals.closingDr, currency)}</TableCell>
                        <TableCell className="text-right text-primary">{formatCurrency(consolidatedStatements.trialBalance.totals.closingCr, currency)}</TableCell>
                      </TableRow>
                    </TableBody>
                  </Table>
                </div>
              </CardContent>
            </Card>
          </TabsContent>

          {/* 4. Cash Flow (IAS 7) */}
          <TabsContent value="cash-flow" className="space-y-4">
            <Card>
              <CardHeader className="flex flex-row items-center justify-between flex-wrap gap-2">
                <div>
                  <CardTitle>Statement of Cash Flows (IAS 7 / Ind AS 7 Direct Method)</CardTitle>
                  <CardDescription>
                    Cash & Bank Equivalents Reconciliation: {consolidatedStatements.startDate} to {consolidatedStatements.endDate}
                  </CardDescription>
                </div>
                {consolidatedStatements.cashFlow.isReconciled ? (
                  <Badge className="bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-500/30 gap-1">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    Cash Reconciled
                  </Badge>
                ) : (
                  <Badge variant="destructive">Cash Reconciliation Variance</Badge>
                )}
              </CardHeader>
              <CardContent>
                <div className="border rounded-xl overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow className="bg-muted/60">
                        <TableHead>Cash Flow Line Item</TableHead>
                        <TableHead className="text-right">Amount ({currency})</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody className="tabular-nums">
                      <TableRow className="bg-muted/30 font-medium">
                        <TableCell>Opening Cash & Bank Equivalents ({consolidatedStatements.cashFlow.startDate})</TableCell>
                        <TableCell className="text-right">{formatCurrency(consolidatedStatements.cashFlow.openingCashAndBank, currency)}</TableCell>
                      </TableRow>
                      <TableRow>
                        <TableCell className="pl-6">Cash Receipts from Income</TableCell>
                        <TableCell className="text-right text-emerald-600 dark:text-emerald-400">
                          +{formatCurrency(consolidatedStatements.cashFlow.operatingActivities.cashReceiptsFromIncome, currency)}
                        </TableCell>
                      </TableRow>
                      <TableRow>
                        <TableCell className="pl-6">Less: Cash Paid for Operating Expenses</TableCell>
                        <TableCell className="text-right text-rose-600 dark:text-rose-400">
                          -{formatCurrency(consolidatedStatements.cashFlow.operatingActivities.cashPaidForExpenses, currency)}
                        </TableCell>
                      </TableRow>
                      <TableRow>
                        <TableCell className="pl-6">Less: Cash Paid for Loan Interest (Finance Cost)</TableCell>
                        <TableCell className="text-right text-rose-600 dark:text-rose-400">
                          -{formatCurrency(consolidatedStatements.cashFlow.operatingActivities.cashPaidForLoanInterest, currency)}
                        </TableCell>
                      </TableRow>
                      <TableRow className="bg-muted/40 font-semibold">
                        <TableCell>Net Cash Flow from Operating Activities (A)</TableCell>
                        <TableCell className="text-right">
                          {consolidatedStatements.cashFlow.operatingActivities.netOperatingCashFlow < 0 ? '-' : ''}
                          {formatCurrency(Math.abs(consolidatedStatements.cashFlow.operatingActivities.netOperatingCashFlow), currency)}
                        </TableCell>
                      </TableRow>

                      <TableRow>
                        <TableCell className="pl-6">Loan Principal Repayments</TableCell>
                        <TableCell className="text-right text-rose-600 dark:text-rose-400">
                          -{formatCurrency(consolidatedStatements.cashFlow.financingActivities.loanPrincipalRepaid, currency)}
                        </TableCell>
                      </TableRow>
                      <TableRow>
                        <TableCell className="pl-6">Credit Card Bill Settlements</TableCell>
                        <TableCell className="text-right text-rose-600 dark:text-rose-400">
                          -{formatCurrency(consolidatedStatements.cashFlow.financingActivities.creditCardRepayments, currency)}
                        </TableCell>
                      </TableRow>
                      <TableRow>
                        <TableCell className="pl-6">Credit Card Cash Advances Received</TableCell>
                        <TableCell className="text-right text-emerald-600 dark:text-emerald-400">
                          +{formatCurrency(consolidatedStatements.cashFlow.financingActivities.creditCardCashAdvances, currency)}
                        </TableCell>
                      </TableRow>
                      <TableRow className="bg-muted/40 font-semibold">
                        <TableCell>Net Cash Flow from Financing Activities (B)</TableCell>
                        <TableCell className="text-right">
                          {consolidatedStatements.cashFlow.financingActivities.netFinancingCashFlow < 0 ? '-' : ''}
                          {formatCurrency(Math.abs(consolidatedStatements.cashFlow.financingActivities.netFinancingCashFlow), currency)}
                        </TableCell>
                      </TableRow>

                      <TableRow className="text-muted-foreground">
                        <TableCell>Internal Contra Transfers Between Own Bank/Cash Accounts (Memo — Net Zero)</TableCell>
                        <TableCell className="text-right">
                          {formatCurrency(consolidatedStatements.cashFlow.internalContraTransfers, currency)}
                        </TableCell>
                      </TableRow>

                      <TableRow className="bg-primary/5 font-bold border-t-2">
                        <TableCell>Closing Cash & Bank Equivalents ({consolidatedStatements.cashFlow.endDate})</TableCell>
                        <TableCell className="text-right text-primary">
                          {formatCurrency(consolidatedStatements.cashFlow.closingCashAndBank, currency)}
                        </TableCell>
                      </TableRow>
                    </TableBody>
                  </Table>
                </div>
              </CardContent>
            </Card>
          </TabsContent>
        </Tabs>
      ) : null}

      {includeDisclosures && accounts.length > 0 && (
        <Card className="bg-muted/30">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-semibold">Accounting Standards & Compliance Notes</CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground space-y-1.5">
            <p>
              <strong>1. Basis of Presentation:</strong> Prepared in conformity with Double-Entry Accounting principles aligned with Ind AS 1 / IAS 1 (Balance Sheet & Income/Expenditure) and Ind AS 7 / IAS 7 (Direct Cash Flow Statement).
            </p>
            <p>
              <strong>2. Historical Rollback & Running Balance Proof:</strong> Historical opening and closing balances are computed deterministically by reversing post-period movements from verified database balances and stepping forward chronologically.
            </p>
            <p>
              <strong>3. Loan Bifurcation & Contra Transfers:</strong> Loan EMI payments are bifurcated into Principal Liability reduction and Finance Cost (Interest Expense). Internal bank-to-bank or bank-to-cash transfers are treated as Contra Entries so consolidated cash flows and income/expenses are never double-counted.
            </p>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
