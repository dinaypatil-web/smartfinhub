import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { accountApi, transactionApi, emiApi, loanEMIPaymentApi } from '@/db/api';
import type { Transaction, Account, EMITransaction, LoanEMIPayment } from '@/types/types';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { formatCurrency, formatDate } from '@/utils/format';
import {
  exportAccountStatementCSV,
  generateAccountStatement,
  getPresetDateRange,
  type PeriodPreset,
} from '@/utils/accountingStatements';
import { CheckCircle2, Download, ExternalLink } from 'lucide-react';
import BankLogo from './BankLogo';

interface AccountStatementDialogProps {
  account: Account | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  currency: string;
}

export default function AccountStatementDialog({
  account,
  open,
  onOpenChange,
  currency,
}: AccountStatementDialogProps) {
  const navigate = useNavigate();
  const [allAccounts, setAllAccounts] = useState<Account[]>([]);
  const [allTransactions, setAllTransactions] = useState<Transaction[]>([]);
  const [emiTransactions, setEmiTransactions] = useState<EMITransaction[]>([]);
  const [loanEMIPayments, setLoanEMIPayments] = useState<LoanEMIPayment[]>([]);
  const [preset, setPreset] = useState<PeriodPreset>('last_90_days');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (account && open) {
      loadStatement();
    }
  }, [account, open]);

  const loadStatement = async () => {
    if (!account) return;

    setLoading(true);
    try {
      const [accountsData, transactionsData, loanPaymentsData] = await Promise.all([
        accountApi.getAccounts(account.user_id),
        transactionApi.getTransactions(account.user_id),
        account.account_type === 'loan'
          ? loanEMIPaymentApi.getPaymentsByAccount(account.id)
          : Promise.resolve([]),
      ]);

      setAllAccounts(accountsData);
      setAllTransactions(transactionsData);
      setLoanEMIPayments(loanPaymentsData);

      if (account.account_type === 'credit_card') {
        const emis = await emiApi.getEMIsByAccount(account.id);
        setEmiTransactions(emis);
      } else {
        setEmiTransactions([]);
      }
    } catch (error) {
      console.error('Error loading statement:', error);
    } finally {
      setLoading(false);
    }
  };

  const statement = useMemo(() => {
    if (!account) return null;
    const { startDate, endDate } = getPresetDateRange(preset);
    return generateAccountStatement({
      account,
      allAccounts: allAccounts.length > 0 ? allAccounts : [account],
      transactions: allTransactions,
      loanEMIPayments,
      startDate,
      endDate,
      convention: 'accounting',
    });
  }, [account, allAccounts, allTransactions, loanEMIPayments, preset]);

  if (!account) return null;

  const accountCurr = account.currency || currency;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-5xl max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pr-6">
            <DialogTitle className="flex items-center gap-3">
              <BankLogo
                src={account.institution_logo}
                alt={account.institution_name || 'Bank'}
                bankName={account.institution_name || undefined}
                className="h-9 w-9"
              />
              <div>
                <div className="text-lg font-semibold flex items-center gap-2">
                  <span>{account.account_name}</span>
                  {statement?.isReconciled && (
                    <Badge className="bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-500/30 text-[10px] gap-1">
                      <CheckCircle2 className="h-3 w-3" />
                      Reconciled
                    </Badge>
                  )}
                </div>
                <div className="text-xs sm:text-sm text-muted-foreground font-normal">
                  {account.last_4_digits && `••••${account.last_4_digits} • `}
                  {statement ? `${statement.classification.category} (${statement.classification.subCategory}) • ` : ''}
                  {statement ? `${statement.startDate} to ${statement.endDate}` : 'Statement of Account'}
                </div>
              </div>
            </DialogTitle>

            <div className="flex flex-wrap items-center gap-2">
              <Select value={preset} onValueChange={(v: PeriodPreset) => setPreset(v)}>
                <SelectTrigger className="h-8 w-[165px] text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="this_month">Current Month</SelectItem>
                  <SelectItem value="last_month">Last Month</SelectItem>
                  <SelectItem value="last_90_days">Last 90 Days</SelectItem>
                  <SelectItem value="fy_current">Current FY (Apr–Mar)</SelectItem>
                  <SelectItem value="all_time">All Time</SelectItem>
                </SelectContent>
              </Select>
              {statement && (
                <Button
                  variant="outline"
                  size="sm"
                  className="h-8 text-xs"
                  onClick={() => exportAccountStatementCSV(statement)}
                >
                  <Download className="h-3.5 w-3.5 mr-1.5" />
                  CSV
                </Button>
              )}
              <Button
                size="sm"
                className="h-8 text-xs"
                onClick={() => {
                  onOpenChange(false);
                  navigate(`/statements?mode=single&accountId=${account.id}`);
                }}
              >
                <ExternalLink className="h-3.5 w-3.5 mr-1.5" />
                Full Statement & PDF
              </Button>
            </div>
          </div>
        </DialogHeader>

        <div className="space-y-4">
          {/* Standard Accounting Balance Summary */}
          {statement && (
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              <div className="p-3 bg-muted rounded-lg">
                <div className="text-xs text-muted-foreground">Opening Balance (b/f)</div>
                <div className="text-base sm:text-lg font-bold tabular-nums mt-0.5">
                  {formatCurrency(statement.openingBalanceDisplay, accountCurr)}{' '}
                  <span className="text-xs font-medium text-muted-foreground">{statement.openingSide}</span>
                </div>
              </div>
              <div className="p-3 bg-muted rounded-lg">
                <div className="text-xs text-muted-foreground">Total Debits (Dr)</div>
                <div className="text-base sm:text-lg font-bold tabular-nums mt-0.5">
                  {formatCurrency(statement.totalDebits, accountCurr)}
                </div>
              </div>
              <div className="p-3 bg-muted rounded-lg">
                <div className="text-xs text-muted-foreground">Total Credits (Cr)</div>
                <div className="text-base sm:text-lg font-bold tabular-nums mt-0.5">
                  {formatCurrency(statement.totalCredits, accountCurr)}
                </div>
              </div>
              <div className="p-3 bg-primary/5 border border-primary/20 rounded-lg">
                <div className="text-xs text-muted-foreground">Closing Balance (c/f)</div>
                <div className="text-base sm:text-lg font-bold text-primary tabular-nums mt-0.5">
                  {formatCurrency(statement.closingBalanceDisplay, accountCurr)}{' '}
                  <span className="text-xs font-medium">{statement.closingSide}</span>
                </div>
              </div>
            </div>
          )}

          {/* Content - Tabs for Loan Accounts */}
          {account.account_type === 'loan' ? (
            <Tabs defaultValue="ledger" className="w-full">
              <TabsList className="grid w-full grid-cols-2">
                <TabsTrigger value="ledger">Double-Entry Ledger</TabsTrigger>
                <TabsTrigger value="emi-payments">EMI Principal & Interest Split</TabsTrigger>
              </TabsList>

              <TabsContent value="ledger" className="mt-4">
                {renderLedgerTable()}
              </TabsContent>

              <TabsContent value="emi-payments" className="mt-4">
                <div>
                  <h3 className="text-base font-semibold mb-3">EMI Payment Bifurcation Schedule</h3>
                  {loading ? (
                    <div className="space-y-2">
                      {[1, 2, 3].map((i) => (
                        <Skeleton key={i} className="h-12 w-full bg-muted" />
                      ))}
                    </div>
                  ) : loanEMIPayments.length === 0 ? (
                    <div className="text-center py-8 text-muted-foreground">
                      No EMI payments recorded yet
                    </div>
                  ) : (
                    <div className="border rounded-lg overflow-hidden">
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead>#</TableHead>
                            <TableHead>Payment Date</TableHead>
                            <TableHead className="text-right">EMI Amount</TableHead>
                            <TableHead className="text-right">Principal</TableHead>
                            <TableHead className="text-right">Interest</TableHead>
                            <TableHead className="text-right">Outstanding</TableHead>
                            <TableHead>Notes</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody className="tabular-nums">
                          {loanEMIPayments.map((payment) => (
                            <TableRow key={payment.id}>
                              <TableCell className="font-medium">{payment.payment_number}</TableCell>
                              <TableCell className="whitespace-nowrap">
                                {formatDate(payment.payment_date)}
                              </TableCell>
                              <TableCell className="text-right font-medium">
                                {formatCurrency(payment.emi_amount, accountCurr)}
                              </TableCell>
                              <TableCell className="text-right text-success font-medium">
                                {formatCurrency(payment.principal_component, accountCurr)}
                              </TableCell>
                              <TableCell className="text-right text-warning font-medium">
                                {formatCurrency(payment.interest_component, accountCurr)}
                              </TableCell>
                              <TableCell className="text-right font-medium">
                                {formatCurrency(payment.outstanding_principal, accountCurr)}
                              </TableCell>
                              <TableCell>
                                <div className="max-w-xs truncate text-sm text-muted-foreground">
                                  {payment.notes || '-'}
                                </div>
                              </TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </div>
                  )}
                </div>
              </TabsContent>
            </Tabs>
          ) : (
            renderLedgerTable()
          )}
        </div>
      </DialogContent>
    </Dialog>
  );

  function renderLedgerTable() {
    if (loading) {
      return (
        <div className="space-y-2">
          {[1, 2, 3, 4].map((i) => (
            <Skeleton key={i} className="h-12 w-full bg-muted" />
          ))}
        </div>
      );
    }

    if (!statement) return null;

    return (
      <div className="border rounded-lg overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow className="bg-muted/60">
              <TableHead>Date</TableHead>
              <TableHead>Voucher</TableHead>
              <TableHead>Particulars & Counterparty</TableHead>
              <TableHead className="text-right">Debit (Dr)</TableHead>
              <TableHead className="text-right">Credit (Cr)</TableHead>
              <TableHead className="text-right">Balance</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody className="tabular-nums">
            <TableRow className="bg-muted/30 italic text-xs sm:text-sm">
              <TableCell className="whitespace-nowrap">{statement.startDate}</TableCell>
              <TableCell className="font-mono text-xs">OPEN-BF</TableCell>
              <TableCell>Balance Brought Forward (b/f)</TableCell>
              <TableCell className="text-right">-</TableCell>
              <TableCell className="text-right">-</TableCell>
              <TableCell className="text-right font-semibold whitespace-nowrap">
                {formatCurrency(statement.openingBalanceDisplay, accountCurr)} {statement.openingSide}
              </TableCell>
            </TableRow>

            {statement.entries.length === 0 ? (
              <TableRow>
                <TableCell colSpan={6} className="text-center py-8 text-muted-foreground">
                  No transactions in this period
                </TableCell>
              </TableRow>
            ) : (
              statement.entries.map((entry) => {
                const isEMI = emiTransactions.some((emi) => emi.transaction_id === entry.id);
                return (
                  <TableRow key={entry.id}>
                    <TableCell className="whitespace-nowrap text-xs sm:text-sm">{entry.date}</TableCell>
                    <TableCell className="font-mono text-xs text-muted-foreground">
                      {entry.voucherRef}
                    </TableCell>
                    <TableCell>
                      <div className="text-xs sm:text-sm font-medium flex items-center gap-1.5">
                        <span>{entry.particulars}</span>
                        {isEMI && (
                          <Badge variant="outline" className="text-[10px]">
                            EMI
                          </Badge>
                        )}
                      </div>
                      <div className="text-[11px] text-muted-foreground">
                        {entry.counterparty} • {entry.category}
                      </div>
                    </TableCell>
                    <TableCell className="text-right font-medium whitespace-nowrap text-xs sm:text-sm">
                      {entry.debit > 0 ? formatCurrency(entry.debit, entry.currency) : '-'}
                    </TableCell>
                    <TableCell className="text-right font-medium whitespace-nowrap text-xs sm:text-sm">
                      {entry.credit > 0 ? formatCurrency(entry.credit, entry.currency) : '-'}
                    </TableCell>
                    <TableCell className="text-right font-semibold whitespace-nowrap text-xs sm:text-sm">
                      {formatCurrency(entry.runningBalanceDisplay, entry.currency)} {entry.balanceSide}
                    </TableCell>
                  </TableRow>
                );
              })
            )}

            <TableRow className="bg-muted/60 font-bold border-t-2 text-xs sm:text-sm">
              <TableCell className="whitespace-nowrap">{statement.endDate}</TableCell>
              <TableCell className="font-mono text-xs">CLOSE-CF</TableCell>
              <TableCell>Totals & Balance Carried Forward (c/f)</TableCell>
              <TableCell className="text-right whitespace-nowrap">
                {formatCurrency(statement.totalDebits, accountCurr)}
              </TableCell>
              <TableCell className="text-right whitespace-nowrap">
                {formatCurrency(statement.totalCredits, accountCurr)}
              </TableCell>
              <TableCell className="text-right whitespace-nowrap text-primary">
                {formatCurrency(statement.closingBalanceDisplay, accountCurr)} {statement.closingSide}
              </TableCell>
            </TableRow>
          </TableBody>
        </Table>
      </div>
    );
  }
}
