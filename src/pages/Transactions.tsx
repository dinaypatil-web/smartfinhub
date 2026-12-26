import { useEffect, useState, useMemo } from 'react';
import { useHybridAuth as useAuth } from '@/contexts/HybridAuthContext';
import { transactionApi, accountApi, categoryApi } from '@/db/api';
import type { Transaction, Account, ExpenseCategory } from '@/types/types';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { formatCurrency, formatDate } from '@/utils/format';
import {
  Plus,
  Edit,
  Trash2,
  ArrowUpRight,
  ArrowDownRight,
  ArrowLeftRight,
  Search,
  SlidersHorizontal,
  X,
  Sparkles,
  CheckCircle2,
  CreditCard,
} from 'lucide-react';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import { useToast } from '@/hooks/use-toast';
import { cache } from '@/utils/cache';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';

export default function Transactions() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const { toast } = useToast();
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [categories, setCategories] = useState<ExpenseCategory[]>([]);
  const [loading, setLoading] = useState(true);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [transactionToDelete, setTransactionToDelete] = useState<Transaction | null>(null);

  // Post-Posting Balances Banner State
  const [postPostingBanner, setPostPostingBanner] = useState<any>(location.state?.postPostingSummary || null);

  useEffect(() => {
    if (location.state?.postPostingSummary) {
      setPostPostingBanner(location.state.postPostingSummary);
      window.history.replaceState({}, document.title);
    }
  }, [location.state]);

  // Filter States
  const [searchQuery, setSearchQuery] = useState('');
  const [filterType, setFilterType] = useState<string>('all');
  const [filterMode, setFilterMode] = useState<string>('all');
  const [filterAccount, setFilterAccount] = useState<string>('all');
  const [filterCategory, setFilterCategory] = useState<string>('all');
  const [datePreset, setDatePreset] = useState<string>('all');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [minAmount, setMinAmount] = useState('');
  const [maxAmount, setMaxAmount] = useState('');
  const [sortBy, setSortBy] = useState<string>('date-desc');
  const [isFiltersExpanded, setIsFiltersExpanded] = useState(false);


  useEffect(() => {
    if (user?.id) {
      loadData();
    }
  }, [user?.id]);

  const loadData = async () => {
    if (!user) return;
    
    if (transactions.length === 0 && accounts.length === 0) {
      setLoading(true);
    }
    try {
      const [transactionsData, accountsData, categoriesData] = await Promise.all([
        transactionApi.getTransactions(user.id),
        accountApi.getAccounts(user.id),
        categoryApi.getCategories(user.id),
      ]);
      setTransactions(transactionsData);
      setAccounts(accountsData);
      setCategories(categoriesData);
    } catch (error) {
      console.error('Error loading transaction data:', error);
      toast({
        title: 'Error',
        description: 'Failed to load transaction data',
        variant: 'destructive',
      });
    } finally {
      setLoading(false);
    }
  };

  const handleDelete = async () => {
    if (!transactionToDelete) return;

    try {
      await transactionApi.deleteTransaction(transactionToDelete.id);
      
      // Clear dashboard cache to reflect deleted transaction
      cache.clearPattern('dashboard-');
      
      toast({
        title: 'Success',
        description: 'Transaction deleted successfully',
      });
      loadData();
    } catch (error) {
      console.error('Error deleting transaction:', error);
      toast({
        title: 'Error',
        description: 'Failed to delete transaction',
        variant: 'destructive',
      });
    } finally {
      setDeleteDialogOpen(false);
      setTransactionToDelete(null);
    }
  };

  const accountMap = useMemo(() => new Map(accounts.map((a) => [a.id, a])), [accounts]);

  const getTransactionMode = (tx: Transaction): 'credit' | 'bank' | 'cash' | 'other' => {
    const fromAcc = tx.from_account_id ? accountMap.get(tx.from_account_id) : undefined;
    const toAcc = tx.to_account_id ? accountMap.get(tx.to_account_id) : undefined;
    if (
      fromAcc?.account_type === 'credit_card' ||
      toAcc?.account_type === 'credit_card' ||
      fromAcc?.account_type === 'pay_later' ||
      toAcc?.account_type === 'pay_later' ||
      fromAcc?.account_type === 'loan' ||
      toAcc?.account_type === 'loan' ||
      tx.transaction_type === 'credit_card_repayment' ||
      tx.transaction_type === 'loan_payment' ||
      tx.transaction_type === 'interest_charge'
    ) {
      return 'credit';
    }
    if (fromAcc?.account_type === 'bank' || toAcc?.account_type === 'bank') {
      return 'bank';
    }
    if (fromAcc?.account_type === 'cash' || toAcc?.account_type === 'cash') {
      return 'cash';
    }
    return 'other';
  };

  const filteredAndSortedTransactions = useMemo(() => {
    return transactions
      .filter((transaction) => {
        // 1. Search Query (Matches description or category or type or splits)
        if (searchQuery.trim()) {
          const query = searchQuery.toLowerCase();
          const desc = (transaction.description || '').toLowerCase();
          const cat = (transaction.category || '').toLowerCase();
          const incCat = (transaction.income_category || '').toLowerCase();
          const type = (transaction.transaction_type || '').toLowerCase();
          const inSplits = transaction.transaction_splits && transaction.transaction_splits.some(
            s => s.category.toLowerCase().includes(query) || (s.description || '').toLowerCase().includes(query)
          );
          if (
            !desc.includes(query) &&
            !cat.includes(query) &&
            !incCat.includes(query) &&
            !type.includes(query) &&
            !inSplits
          ) {
            return false;
          }
        }

        // 2. Transaction Type
        if (filterType !== 'all') {
          if (transaction.transaction_type !== filterType) {
            return false;
          }
        }

        // 2b. Payment Mode (Cash / Bank / Credit)
        if (filterMode !== 'all') {
          if (getTransactionMode(transaction) !== filterMode) {
            return false;
          }
        }

        // 3. Account (from_account_id or to_account_id matches)
        if (filterAccount !== 'all') {
          if (
            transaction.from_account_id !== filterAccount &&
            transaction.to_account_id !== filterAccount
          ) {
            return false;
          }
        }

        // 4. Category (matches category or income_category or splits)
        if (filterCategory !== 'all') {
          const hasSplitMatch = transaction.transaction_splits && transaction.transaction_splits.some(
            s => s.category.toLowerCase() === filterCategory.toLowerCase()
          );
          const transactionCat = transaction.category || transaction.income_category;
          
          if (!hasSplitMatch && (!transactionCat || transactionCat.toLowerCase() !== filterCategory.toLowerCase())) {
            return false;
          }
        }

        // 5. Date Range
        if (datePreset !== 'all') {
          const txDate = new Date(transaction.transaction_date);
          const today = new Date();
          today.setHours(0, 0, 0, 0);

          if (datePreset === 'today') {
            const txDay = new Date(txDate);
            txDay.setHours(0, 0, 0, 0);
            if (txDay.getTime() !== today.getTime()) return false;
          } else if (datePreset === 'yesterday') {
            const yesterday = new Date(today);
            yesterday.setDate(yesterday.getDate() - 1);
            const txDay = new Date(txDate);
            txDay.setHours(0, 0, 0, 0);
            if (txDay.getTime() !== yesterday.getTime()) return false;
          } else if (datePreset === 'last-7-days') {
            const sevenDaysAgo = new Date(today);
            sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7);
            if (txDate < sevenDaysAgo) return false;
          } else if (datePreset === 'last-30-days') {
            const thirtyDaysAgo = new Date(today);
            thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);
            if (txDate < thirtyDaysAgo) return false;
          } else if (datePreset === 'this-month') {
            const startOfMonth = new Date(today.getFullYear(), today.getMonth(), 1);
            if (txDate < startOfMonth) return false;
          } else if (datePreset === 'last-month') {
            const startOfLastMonth = new Date(today.getFullYear(), today.getMonth() - 1, 1);
            const endOfLastMonth = new Date(today.getFullYear(), today.getMonth(), 0);
            if (txDate < startOfLastMonth || txDate > endOfLastMonth) return false;
          } else if (datePreset === 'custom') {
            if (startDate) {
              const start = new Date(startDate);
              start.setHours(0, 0, 0, 0);
              if (txDate < start) return false;
            }
            if (endDate) {
              const end = new Date(endDate);
              end.setHours(23, 59, 59, 999);
              if (txDate > end) return false;
            }
          }
        }

        // 6. Amount Range
        const amt = Number(transaction.amount);
        if (minAmount !== '') {
          const min = parseFloat(minAmount);
          if (!isNaN(min) && amt < min) return false;
        }
        if (maxAmount !== '') {
          const max = parseFloat(maxAmount);
          if (!isNaN(max) && amt > max) return false;
        }

        return true;
      })
      .sort((a, b) => {
        // 7. Sort By
        if (sortBy === 'date-desc') {
          const dateA = new Date(a.transaction_date).getTime();
          const dateB = new Date(b.transaction_date).getTime();
          if (dateB !== dateA) return dateB - dateA;
          return new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime();
        } else if (sortBy === 'date-asc') {
          const dateA = new Date(a.transaction_date).getTime();
          const dateB = new Date(b.transaction_date).getTime();
          if (dateA !== dateB) return dateA - dateB;
          return new Date(a.created_at || 0).getTime() - new Date(b.created_at || 0).getTime();
        } else if (sortBy === 'amount-desc') {
          return Number(b.amount) - Number(a.amount);
        } else if (sortBy === 'amount-asc') {
          return Number(a.amount) - Number(b.amount);
        }
        return 0;
      });
  }, [
    transactions,
    accountMap,
    searchQuery,
    filterType,
    filterMode,
    filterAccount,
    filterCategory,
    datePreset,
    startDate,
    endDate,
    minAmount,
    maxAmount,
    sortBy,
  ]);

  const activeFiltersCount = useMemo(() => {
    let count = 0;
    if (searchQuery.trim()) count++;
    if (filterType !== 'all') count++;
    if (filterMode !== 'all') count++;
    if (filterAccount !== 'all') count++;
    if (filterCategory !== 'all') count++;
    if (datePreset !== 'all') count++;
    if (minAmount !== '') count++;
    if (maxAmount !== '') count++;
    return count;
  }, [
    searchQuery,
    filterType,
    filterMode,
    filterAccount,
    filterCategory,
    datePreset,
    minAmount,
    maxAmount,
  ]);

  const ledgerSummary = useMemo(() => {
    let cashBankExpenses = 0;
    let creditPurchases = 0;
    let creditSettlements = 0;

    for (const tx of filteredAndSortedTransactions) {
      const amt = Number(tx.amount || 0);
      const fromAcc = tx.from_account_id ? accountMap.get(tx.from_account_id) : undefined;
      if (tx.transaction_type === 'expense') {
        if (fromAcc?.account_type === 'credit_card' || fromAcc?.account_type === 'pay_later') {
          creditPurchases += amt;
        } else {
          cashBankExpenses += amt;
        }
      } else if (
        tx.transaction_type === 'credit_card_repayment' ||
        tx.transaction_type === 'loan_payment'
      ) {
        creditSettlements += amt;
      }
    }

    const totalCreditLiability = accounts
      .filter((a) => a.account_type === 'credit_card' || a.account_type === 'pay_later' || a.account_type === 'loan')
      .reduce((s, a) => s + Math.max(0, Number(a.balance || 0)), 0);

    return {
      cashBankExpenses,
      creditPurchases,
      creditSettlements,
      totalCreditLiability,
    };
  }, [filteredAndSortedTransactions, accounts, accountMap]);

  const handleResetFilters = () => {
    setSearchQuery('');
    setFilterType('all');
    setFilterMode('all');
    setFilterAccount('all');
    setFilterCategory('all');
    setDatePreset('all');
    setStartDate('');
    setEndDate('');
    setMinAmount('');
    setMaxAmount('');
    setSortBy('date-desc');
  };

  const getTransactionIcon = (type: string) => {
    switch (type) {
      case 'income':
        return <ArrowDownRight className="h-4 w-4 text-success" />;
      case 'expense':
        return <ArrowUpRight className="h-4 w-4 text-danger" />;
      case 'transfer':
        return <ArrowLeftRight className="h-4 w-4 text-primary" />;
      default:
        return <ArrowLeftRight className="h-4 w-4" />;
    }
  };

  const getTransactionBadgeVariant = (type: string) => {
    switch (type) {
      case 'income':
        return 'default';
      case 'expense':
        return 'destructive';
      default:
        return 'secondary';
    }
  };

  if (loading) {
    return (
      <div className="container mx-auto p-6 space-y-6">
        <Skeleton className="h-12 w-64 bg-muted" />
        <Skeleton className="h-96 bg-muted" />
      </div>
    );
  }

  return (
    <div className="container mx-auto p-4 sm:p-6 space-y-6 max-w-full overflow-x-hidden">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">Transactions</h1>
          <p className="text-sm text-muted-foreground">View and manage your transactions</p>
        </div>
        <div className="flex flex-wrap items-center gap-2 sm:gap-3 w-full sm:w-auto">
          <Link to="/voice-transact?intent=transaction" className="flex-1 sm:flex-none">
            <Button className="w-full text-xs sm:text-sm">
              <Sparkles className="mr-2 h-4 w-4 text-primary" />
              Ask AI Assistant
            </Button>
          </Link>
          <Link to="/transactions/new" className="flex-1 sm:flex-none">
            <Button className="w-full text-xs sm:text-sm">
              <Plus className="mr-2 h-4 w-4" />
              Add Transaction
            </Button>
          </Link>
        </div>
      </div>

      {/* Post-Posting Account Balances Success Banner */}
      {postPostingBanner && postPostingBanner.accounts && postPostingBanner.accounts.length > 0 && (
        <Card className="border-emerald-500/40 bg-emerald-50/60 dark:bg-emerald-950/20 shadow-sm animate-in fade-in slide-in-from-top-2 duration-300">
          <CardContent className="p-4 sm:p-5">
            <div className="flex items-start justify-between gap-4">
              <div className="flex items-start gap-3">
                <div className="h-9 w-9 rounded-full bg-emerald-500/10 dark:bg-emerald-500/20 flex items-center justify-center shrink-0 text-emerald-600 dark:text-emerald-400 mt-0.5">
                  <CheckCircle2 className="h-5 w-5" />
                </div>
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="font-semibold text-emerald-950 dark:text-emerald-200">
                      {postPostingBanner.isEdit ? 'Transaction Updated Successfully!' : 'Transaction Posted Successfully!'}
                    </h3>
                    <Badge variant="outline" className="bg-emerald-100/60 dark:bg-emerald-900/40 text-emerald-700 dark:text-emerald-300 border-emerald-300 text-xs capitalize">
                      {postPostingBanner.transaction_type?.replace('_', ' ')}: {formatCurrency(postPostingBanner.amount, postPostingBanner.currency)}
                    </Badge>
                  </div>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    Updated Balances of associated accounts post-posting:
                  </p>
                  <div className="flex flex-wrap gap-2.5 mt-3">
                    {postPostingBanner.accounts.map((acc: any) => (
                      <div
                        key={acc.id}
                        className="px-3 py-1.5 rounded-lg bg-background border border-emerald-200/80 dark:border-emerald-800/50 shadow-xs flex items-center gap-2"
                      >
                        <span className="text-xs font-semibold text-foreground">{acc.name}</span>
                        <span className="text-[10px] text-muted-foreground px-1.5 py-0.5 rounded bg-muted font-medium">{acc.roleLabel}</span>
                        <span className="text-xs font-bold text-emerald-600 dark:text-emerald-400">
                          {formatCurrency(acc.postBalance, acc.currency)}
                        </span>
                      </div>
                    ))}
                  </div>

                  {postPostingBanner.categoryBudgets && postPostingBanner.categoryBudgets.length > 0 && (
                    <div className="mt-3 pt-3 border-t border-emerald-200/80 dark:border-emerald-800/50 space-y-2">
                      <span className="text-[11px] font-semibold text-emerald-950 dark:text-emerald-200 block">
                        Category Budget Status (Post-Posting):
                      </span>
                      <div className="flex flex-wrap gap-2.5">
                        {postPostingBanner.categoryBudgets.map((cat: any, idx: number) => {
                          const isOver = cat.hasBudget && cat.remaining < 0;
                          return (
                            <div
                              key={idx}
                              className="px-3 py-1.5 rounded-lg bg-background border border-emerald-200/80 dark:border-emerald-800/50 shadow-xs flex items-center gap-2 text-xs flex-wrap"
                            >
                              <span className="font-semibold text-foreground">{cat.category}:</span>
                              <span className="text-muted-foreground">
                                Spent Now{' '}
                                <strong className="text-purple-600 dark:text-purple-400 font-bold">
                                  {formatCurrency(cat.spent, postPostingBanner.currency)}
                                </strong>
                              </span>
                              <span className="text-muted-foreground">•</span>
                              <span className="text-muted-foreground">
                                Balance Budget{' '}
                                <strong
                                  className={
                                    !cat.hasBudget
                                      ? 'text-muted-foreground'
                                      : isOver
                                      ? 'text-rose-600 dark:text-rose-400 font-bold'
                                      : 'text-emerald-600 dark:text-emerald-400 font-bold'
                                  }
                                >
                                  {cat.hasBudget ? formatCurrency(cat.remaining, postPostingBanner.currency) : 'No limit'}
                                </strong>
                              </span>
                              {cat.hasBudget && (
                                <Badge
                                  variant="outline"
                                  className={`text-[10px] px-1.5 py-0 h-4 font-semibold ${
                                    isOver
                                      ? 'border-rose-300 text-rose-700 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/40'
                                      : 'border-emerald-300 text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/40'
                                  }`}
                                >
                                  {isOver ? 'Exceeded' : `${cat.percentageUsed.toFixed(0)}% Used`}
                                </Badge>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {postPostingBanner.aiInsight && (
                    <div className="mt-3 pt-3 border-t border-emerald-200/80 dark:border-emerald-800/50 space-y-2">
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <div className="flex items-center gap-1.5">
                          <Sparkles className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
                          <span className="text-[11px] font-bold text-indigo-950 dark:text-indigo-200 uppercase tracking-wider">
                            AI Transaction Insight:
                          </span>
                        </div>
                        <Badge
                          variant="outline"
                          className={`text-[10px] px-1.5 py-0 h-4 font-semibold ${
                            postPostingBanner.aiInsight.status === 'positive'
                              ? 'border-emerald-300 text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40'
                              : postPostingBanner.aiInsight.status === 'warning'
                              ? 'border-rose-300 text-rose-700 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/40'
                              : postPostingBanner.aiInsight.status === 'caution'
                              ? 'border-amber-300 text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40'
                              : 'border-blue-300 text-blue-700 dark:text-blue-300 bg-blue-50 dark:bg-blue-950/40'
                          }`}
                        >
                          {postPostingBanner.aiInsight.statusBadge}
                        </Badge>
                      </div>
                      <p className="text-xs font-semibold text-foreground/90 leading-snug">
                        {postPostingBanner.aiInsight.headline}
                      </p>
                      {postPostingBanner.aiInsight.smartTip && (
                        <div className="p-2 rounded-lg bg-background/80 dark:bg-background/50 border border-emerald-200/80 dark:border-emerald-800/50 text-[11px] text-muted-foreground flex items-start gap-1.5">
                          <span className="font-semibold text-foreground shrink-0">Tip:</span>
                          <span>{postPostingBanner.aiInsight.smartTip}</span>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
              <Button
                variant="ghost"
                size="icon"
                className="h-8 w-8 text-muted-foreground hover:text-foreground shrink-0"
                onClick={() => setPostPostingBanner(null)}
                title="Dismiss"
              >
                <X className="h-4 w-4" />
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {transactions.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-16">
            <ArrowLeftRight className="h-16 w-16 text-muted-foreground mb-4" />
            <h3 className="text-xl font-semibold mb-2">No transactions yet</h3>
            <p className="text-muted-foreground mb-4">Add your first transaction to get started</p>
            <Link to="/transactions/new">
              <Button>
                <Plus className="mr-2 h-4 w-4" />
                Add Transaction
              </Button>
            </Link>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-6">
          {/* Quick filter badges row */}
          <div className="flex items-center gap-2 overflow-x-auto pb-1 -mx-2 px-2 scrollbar-none">
            <Badge
              variant={filterType === 'all' ? 'default' : 'outline'}
              className="cursor-pointer px-3 py-1.5 text-xs font-medium transition-all"
              onClick={() => setFilterType('all')}
            >
              All Transactions
            </Badge>
            <Badge
              variant={filterType === 'income' ? 'default' : 'outline'}
              className="cursor-pointer px-3 py-1.5 text-xs font-medium hover:bg-muted transition-all"
              onClick={() => setFilterType('income')}
            >
              Income
            </Badge>
            <Badge
              variant={filterType === 'expense' ? 'default' : 'outline'}
              className="cursor-pointer px-3 py-1.5 text-xs font-medium hover:bg-muted transition-all"
              onClick={() => setFilterType('expense')}
            >
              Expense
            </Badge>
            <Badge
              variant={filterType === 'transfer' ? 'default' : 'outline'}
              className="cursor-pointer px-3 py-1.5 text-xs font-medium hover:bg-muted transition-all"
              onClick={() => setFilterType('transfer')}
            >
              Transfer
            </Badge>
            <Badge
              variant={filterType === 'loan_payment' ? 'default' : 'outline'}
              className="cursor-pointer px-3 py-1.5 text-xs font-medium hover:bg-muted transition-all"
              onClick={() => setFilterType('loan_payment')}
            >
              Loan Payments
            </Badge>
            <Badge
              variant={filterType === 'credit_card_repayment' ? 'default' : 'outline'}
              className="cursor-pointer px-3 py-1.5 text-xs font-medium hover:bg-muted transition-all"
              onClick={() => setFilterType('credit_card_repayment')}
            >
              Card / Creditor Repayments
            </Badge>
            <Badge
              variant={filterMode === 'credit' ? 'default' : 'outline'}
              className={`cursor-pointer px-3 py-1.5 text-xs font-medium transition-all flex items-center gap-1 ${
                filterMode === 'credit' ? '' : 'border-purple-300 text-purple-700 dark:text-purple-300 hover:bg-purple-500/10'
              }`}
              onClick={() => setFilterMode(filterMode === 'credit' ? 'all' : 'credit')}
            >
              <CreditCard className="h-3 w-3" />
              Credit Transactions
            </Badge>
          </div>

          {/* Accounting Ledger Strip: Cash/Bank vs Credit vs Liabilities */}
          <div className="grid gap-3 grid-cols-2 lg:grid-cols-4">
            <Card className="p-3.5">
              <div className="text-[11px] font-medium text-muted-foreground uppercase">Cash & Bank Expenses</div>
              <div className="text-lg font-bold mt-1 tabular-nums">
                {formatCurrency(ledgerSummary.cashBankExpenses, accounts[0]?.currency || 'INR')}
              </div>
            </Card>
            <Card className="p-3.5 border-purple-500/20 bg-purple-500/5">
              <div className="text-[11px] font-medium text-purple-700 dark:text-purple-300 uppercase">Credit Card Purchases</div>
              <div className="text-lg font-bold mt-1 text-purple-700 dark:text-purple-300 tabular-nums">
                {formatCurrency(ledgerSummary.creditPurchases, accounts[0]?.currency || 'INR')}
              </div>
            </Card>
            <Card className="p-3.5">
              <div className="text-[11px] font-medium text-muted-foreground uppercase">Credit & Loan Settlements</div>
              <div className="text-lg font-bold mt-1 text-blue-600 dark:text-blue-400 tabular-nums">
                {formatCurrency(ledgerSummary.creditSettlements, accounts[0]?.currency || 'INR')}
              </div>
            </Card>
            <Card className="p-3.5 border-rose-500/20 bg-rose-500/5">
              <div className="text-[11px] font-medium text-rose-700 dark:text-rose-300 uppercase">Active Liabilities (CC + Loan)</div>
              <div className="text-lg font-bold mt-1 text-rose-600 dark:text-rose-400 tabular-nums">
                {formatCurrency(ledgerSummary.totalCreditLiability, accounts[0]?.currency || 'INR')}
              </div>
            </Card>
          </div>

          {/* Search & Sliders Filter Controls Bar */}
          <div className="flex flex-col md:flex-row gap-4 items-stretch md:items-center justify-between">
            {/* Search Input */}
            <div className="relative flex-1">
              <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input
                placeholder="Search by description or category..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="pl-10 pr-10"
              />
              {searchQuery && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-1 top-1/2 transform -translate-y-1/2 h-8 w-8 p-0 hover:bg-transparent"
                >
                  <X className="h-4 w-4" />
                </Button>
              )}
            </div>

            {/* Quick buttons */}
            <div className="flex items-center gap-2 flex-wrap justify-end">
              <Button
                variant={isFiltersExpanded ? 'secondary' : 'outline'}
                onClick={() => setIsFiltersExpanded(!isFiltersExpanded)}
                className="flex items-center gap-2"
              >
                <SlidersHorizontal className="h-4 w-4" />
                <span>Advanced Filters</span>
                {activeFiltersCount > 0 && (
                  <Badge
                    variant="default"
                    className="ml-1 px-1.5 py-0.5 text-xs bg-primary text-primary-foreground font-semibold"
                  >
                    {activeFiltersCount}
                  </Badge>
                )}
              </Button>

              {activeFiltersCount > 0 && (
                <Button
                  variant="ghost"
                  onClick={handleResetFilters}
                  className="text-muted-foreground text-sm hover:text-foreground"
                >
                  Reset
                </Button>
              )}
            </div>
          </div>

          {/* Advanced Collapsible Filter Panel */}
          {isFiltersExpanded && (
            <Card className="bg-card/50 backdrop-blur-sm border-dashed">
              <CardContent className="pt-6 grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
                {/* Type Selector */}
                <div className="space-y-2">
                  <Label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    Type
                  </Label>
                  <Select value={filterType} onValueChange={setFilterType}>
                    <SelectTrigger>
                      <SelectValue placeholder="All Types" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">All Types</SelectItem>
                      <SelectItem value="income">Income</SelectItem>
                      <SelectItem value="expense">Expense</SelectItem>
                      <SelectItem value="transfer">Transfer</SelectItem>
                      <SelectItem value="withdrawal">Withdrawal</SelectItem>
                      <SelectItem value="loan_payment">Loan Payment</SelectItem>
                      <SelectItem value="credit_card_repayment">Card / Creditor Repayment</SelectItem>
                      <SelectItem value="interest_charge">Interest / Finance Charge</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                {/* Account Selector */}
                <div className="space-y-2">
                  <Label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    Account
                  </Label>
                  <Select value={filterAccount} onValueChange={setFilterAccount}>
                    <SelectTrigger>
                      <SelectValue placeholder="All Accounts" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">All Accounts</SelectItem>
                      {accounts.map((acc) => (
                        <SelectItem key={acc.id} value={acc.id}>
                          {acc.account_name} ({acc.institution_name})
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                {/* Payment Mode Selector */}
                <div className="space-y-2">
                  <Label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    Payment Mode
                  </Label>
                  <Select value={filterMode} onValueChange={setFilterMode}>
                    <SelectTrigger>
                      <SelectValue placeholder="All Modes" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">All Modes</SelectItem>
                      <SelectItem value="cash">Cash</SelectItem>
                      <SelectItem value="bank">Bank</SelectItem>
                      <SelectItem value="credit">Credit (Card & Loan)</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                {/* Category Selector */}
                <div className="space-y-2">
                  <Label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    Category
                  </Label>
                  <Select value={filterCategory} onValueChange={setFilterCategory}>
                    <SelectTrigger>
                      <SelectValue placeholder="All Categories" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">All Categories</SelectItem>
                      {categories.map((cat) => (
                        <SelectItem key={cat.id} value={cat.name}>
                          {cat.icon} {cat.name}
                        </SelectItem>
                      ))}
                      {Array.from(
                        new Set(
                          transactions
                            .map((tx) => tx.category || tx.income_category)
                            .filter((c): c is string => !!c)
                        )
                      )
                        .filter(
                          (c) =>
                            !categories.some(
                              (cat) => cat.name.toLowerCase() === c.toLowerCase()
                            )
                        )
                        .map((c) => (
                          <SelectItem key={c} value={c}>
                            📁 {c}
                          </SelectItem>
                        ))}
                    </SelectContent>
                  </Select>
                </div>

                {/* Date Range Preset Selector */}
                <div className="space-y-2">
                  <Label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    Date Period
                  </Label>
                  <Select value={datePreset} onValueChange={setDatePreset}>
                    <SelectTrigger>
                      <SelectValue placeholder="All Time" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">All Time</SelectItem>
                      <SelectItem value="today">Today</SelectItem>
                      <SelectItem value="yesterday">Yesterday</SelectItem>
                      <SelectItem value="last-7-days">Last 7 Days</SelectItem>
                      <SelectItem value="last-30-days">Last 30 Days</SelectItem>
                      <SelectItem value="this-month">This Month</SelectItem>
                      <SelectItem value="last-month">Last Month</SelectItem>
                      <SelectItem value="custom">Custom Range</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                {/* Custom Date Pickers (Conditional) */}
                {datePreset === 'custom' && (
                  <div className="space-y-2 sm:col-span-2 grid grid-cols-2 gap-2">
                    <div>
                      <Label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                        From Date
                      </Label>
                      <Input
                        type="date"
                        value={startDate}
                        onChange={(e) => setStartDate(e.target.value)}
                      />
                    </div>
                    <div>
                      <Label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                        To Date
                      </Label>
                      <Input
                        type="date"
                        value={endDate}
                        onChange={(e) => setEndDate(e.target.value)}
                      />
                    </div>
                  </div>
                )}

                {/* Amount Min Input */}
                <div className="space-y-2">
                  <Label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    Min Amount
                  </Label>
                  <Input
                    type="number"
                    placeholder="Min"
                    value={minAmount}
                    onChange={(e) => setMinAmount(e.target.value)}
                  />
                </div>

                {/* Amount Max Input */}
                <div className="space-y-2">
                  <Label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    Max Amount
                  </Label>
                  <Input
                    type="number"
                    placeholder="Max"
                    value={maxAmount}
                    onChange={(e) => setMaxAmount(e.target.value)}
                  />
                </div>

                {/* Sort Selector */}
                <div className="space-y-2">
                  <Label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    Sort By
                  </Label>
                  <Select value={sortBy} onValueChange={setSortBy}>
                    <SelectTrigger>
                      <SelectValue placeholder="Newest First" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="date-desc">Newest First</SelectItem>
                      <SelectItem value="date-asc">Oldest First</SelectItem>
                      <SelectItem value="amount-desc">Amount: High to Low</SelectItem>
                      <SelectItem value="amount-asc">Amount: Low to High</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </CardContent>
            </Card>
          )}

          {/* Active Filter Badges */}
          {activeFiltersCount > 0 && (
            <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
              <span className="font-semibold text-xs uppercase tracking-wider mr-1">
                Active filters:
              </span>
              {searchQuery.trim() && (
                <Badge variant="secondary" className="flex items-center gap-1">
                  Search: {searchQuery}
                  <X className="h-3 w-3 cursor-pointer" onClick={() => setSearchQuery('')} />
                </Badge>
              )}
              {filterType !== 'all' && (
                <Badge variant="secondary" className="flex items-center gap-1 capitalize">
                  Type: {filterType}
                  <X className="h-3 w-3 cursor-pointer" onClick={() => setFilterType('all')} />
                </Badge>
              )}
              {filterMode !== 'all' && (
                <Badge variant="secondary" className="flex items-center gap-1 capitalize">
                  Mode: {filterMode}
                  <X className="h-3 w-3 cursor-pointer" onClick={() => setFilterMode('all')} />
                </Badge>
              )}
              {filterAccount !== 'all' && (
                <Badge variant="secondary" className="flex items-center gap-1">
                  Account: {accounts.find((a) => a.id === filterAccount)?.account_name || 'Selected'}
                  <X className="h-3 w-3 cursor-pointer" onClick={() => setFilterAccount('all')} />
                </Badge>
              )}
              {filterCategory !== 'all' && (
                <Badge variant="secondary" className="flex items-center gap-1">
                  Category: {filterCategory}
                  <X className="h-3 w-3 cursor-pointer" onClick={() => setFilterCategory('all')} />
                </Badge>
              )}
              {datePreset !== 'all' && (
                <Badge variant="secondary" className="flex items-center gap-1">
                  Date:{' '}
                  {datePreset === 'custom'
                    ? `${startDate || 'Start'} to ${endDate || 'End'}`
                    : datePreset.replace('-', ' ')}
                  <X className="h-3 w-3 cursor-pointer" onClick={() => setDatePreset('all')} />
                </Badge>
              )}
              {minAmount !== '' && (
                <Badge variant="secondary" className="flex items-center gap-1">
                  Min: {minAmount}
                  <X className="h-3 w-3 cursor-pointer" onClick={() => setMinAmount('')} />
                </Badge>
              )}
              {maxAmount !== '' && (
                <Badge variant="secondary" className="flex items-center gap-1">
                  Max: {maxAmount}
                  <X className="h-3 w-3 cursor-pointer" onClick={() => setMaxAmount('')} />
                </Badge>
              )}
              <Button
                variant="link"
                size="sm"
                onClick={handleResetFilters}
                className="h-auto p-0 text-xs font-semibold text-danger hover:no-underline"
              >
                Clear all
              </Button>
            </div>
          )}

          {filteredAndSortedTransactions.length === 0 ? (
            <Card className="border-dashed py-12">
              <CardContent className="flex flex-col items-center justify-center text-center space-y-4">
                <div className="p-3 bg-muted rounded-full text-muted-foreground">
                  <Search className="h-8 w-8" />
                </div>
                <div className="space-y-2">
                  <h3 className="text-xl font-semibold">No matching transactions</h3>
                  <p className="text-muted-foreground max-w-sm">
                    We couldn't find any transactions matching your current filters. Try resetting them.
                  </p>
                </div>
                <Button onClick={handleResetFilters} variant="secondary">
                  Reset Filters
                </Button>
              </CardContent>
            </Card>
          ) : (
            <Card className="overflow-hidden">
              <CardHeader className="flex flex-col sm:flex-row items-start sm:items-center justify-between space-y-2 sm:space-y-0 pb-4">
                <CardTitle>All Transactions</CardTitle>
                <div className="text-sm text-muted-foreground font-medium">
                  Showing {filteredAndSortedTransactions.length} of {transactions.length} transactions
                </div>
              </CardHeader>
              <CardContent className="p-0 sm:p-6">
                <div className="w-full overflow-x-auto touch-pan-x scrollbar-thin">
                  <Table className="min-w-[650px] sm:min-w-[750px] w-full">
                    <TableHeader>
                      <TableRow>
                        <TableHead className="whitespace-nowrap">Date</TableHead>
                        <TableHead className="whitespace-nowrap">Type</TableHead>
                        <TableHead className="whitespace-nowrap">Account / Mode</TableHead>
                        <TableHead className="whitespace-nowrap">Description</TableHead>
                        <TableHead className="whitespace-nowrap">Category</TableHead>
                        <TableHead className="text-right whitespace-nowrap">Amount</TableHead>
                        <TableHead className="text-right whitespace-nowrap">Actions</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {filteredAndSortedTransactions.map((transaction) => {
                        const mode = getTransactionMode(transaction);
                        const fromAcc = transaction.from_account_id ? accountMap.get(transaction.from_account_id) : undefined;
                        const toAcc = transaction.to_account_id ? accountMap.get(transaction.to_account_id) : undefined;
                        const accFlow =
                          fromAcc && toAcc
                            ? `${fromAcc.account_name} → ${toAcc.account_name}`
                            : fromAcc?.account_name || toAcc?.account_name || '-';

                        return (
                        <TableRow key={transaction.id}>
                          <TableCell className="whitespace-nowrap">{formatDate(transaction.transaction_date)}</TableCell>
                          <TableCell className="whitespace-nowrap">
                            <div className="flex items-center gap-2">
                              {getTransactionIcon(transaction.transaction_type)}
                              <Badge variant={getTransactionBadgeVariant(transaction.transaction_type)}>
                                {transaction.transaction_type}
                              </Badge>
                            </div>
                          </TableCell>
                          <TableCell className="max-w-[200px]">
                            <div className="flex flex-col gap-0.5">
                              <Badge
                                variant="outline"
                                className={`w-fit text-[10px] py-0 px-1.5 ${
                                  mode === 'credit'
                                    ? 'border-purple-400/50 bg-purple-500/10 text-purple-700 dark:text-purple-300'
                                    : mode === 'bank'
                                      ? 'border-blue-400/50 bg-blue-500/10 text-blue-700 dark:text-blue-300'
                                      : 'border-emerald-400/50 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                                }`}
                              >
                                {mode === 'credit' ? 'Credit' : mode === 'bank' ? 'Bank' : mode === 'cash' ? 'Cash' : 'Ledger'}
                              </Badge>
                              <span className="text-xs text-muted-foreground truncate" title={accFlow}>
                                {accFlow}
                              </span>
                            </div>
                          </TableCell>
                          <TableCell className="max-w-xs">
                            <div className="break-words line-clamp-2">
                              {transaction.description || '-'}
                            </div>
                          </TableCell>
                          <TableCell className="max-w-xs">
                            <div className="break-words">
                              {transaction.transaction_splits && transaction.transaction_splits.length > 0 ? (
                                <div className="flex flex-col gap-1">
                                  <span className="text-[10px] font-bold text-purple-700 dark:text-purple-400">
                                    Split ({transaction.transaction_splits.length}):
                                  </span>
                                  <div className="flex flex-wrap gap-1">
                                    {transaction.transaction_splits.map((s, idx) => (
                                      <Badge key={s.id || idx} variant="outline" className="text-[9px] py-0 px-1.5 border-purple-200 bg-purple-50/30 text-slate-700 dark:text-slate-300 dark:border-purple-900/50">
                                        {s.category}: {formatCurrency(s.amount, transaction.currency)}
                                      </Badge>
                                    ))}
                                  </div>
                                </div>
                              ) : (
                                transaction.category || '-'
                              )}
                            </div>
                          </TableCell>
                          <TableCell
                            className={`text-right font-semibold whitespace-nowrap ${
                              transaction.transaction_type === 'income' ? 'text-success' : 'text-danger'
                            }`}
                          >
                            {transaction.transaction_type === 'income' ? '+' : '-'}
                            {formatCurrency(Number(transaction.amount), transaction.currency)}
                          </TableCell>
                          <TableCell className="text-right whitespace-nowrap">
                            <div className="flex justify-end gap-1 sm:gap-2">
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => navigate(`/transactions/edit/${transaction.id}`)}
                              >
                                <Edit className="h-4 w-4" />
                              </Button>
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => {
                                  setTransactionToDelete(transaction);
                                  setDeleteDialogOpen(true);
                                }}
                              >
                                <Trash2 className="h-4 w-4 text-danger" />
                              </Button>
                            </div>
                          </TableCell>
                        </TableRow>
                      );
                      })}
                    </TableBody>
                  </Table>
                </div>
              </CardContent>
            </Card>
          )}
        </div>
      )}

      <AlertDialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Transaction</AlertDialogTitle>
            <AlertDialogDescription>
              Are you sure you want to delete this transaction? This action cannot be undone and will affect account balances.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={handleDelete} className="bg-danger text-danger-foreground hover:bg-danger/90">
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
