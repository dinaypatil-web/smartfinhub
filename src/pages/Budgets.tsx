import { useEffect, useMemo, useState } from 'react';
import { useHybridAuth as useAuth } from '@/contexts/HybridAuthContext';
import {
  accountApi,
  budgetApi,
  categoryApi,
  creditCardStatementApi,
  emiApi,
  loanEMIPaymentApi,
  recurringBillApi,
  transactionApi,
} from '@/db/api';
import type {
  Account,
  BudgetAnalysis,
  EMITransaction,
  ExpenseCategory,
  IncomeCategoryKey,
  LoanEMIPayment,
  RecurringBill,
  RecurringFrequency,
  Transaction,
} from '@/types/types';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Checkbox } from '@/components/ui/checkbox';
import { Badge } from '@/components/ui/badge';
import { useToast } from '@/hooks/use-toast';
import {
  Loader2,
  TrendingUp,
  TrendingDown,
  Plus,
  Trash2,
  Sparkles,
  Receipt,
  CreditCard,
  Building2,
  CheckCircle2,
  AlertCircle,
  AlertTriangle,
  CalendarClock,
  Pencil,
  ShieldCheck,
  Wallet,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { formatCurrency, getMonthName, getCurrentMonthYear } from '@/utils/format';
import { Progress } from '@/components/ui/progress';
import { INCOME_CATEGORIES } from '@/constants/incomeCategories';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  computeMonthlyOutstandingBills,
  computeLiquidityShortfallWarning,
  type OutstandingBillItem,
} from '@/utils/budgetBills';

export default function Budgets() {
  const { user, profile } = useAuth();
  const { toast } = useToast();
  const [loading, setLoading] = useState(false);
  const [analysis, setAnalysis] = useState<BudgetAnalysis | null>(null);
  const [categories, setCategories] = useState<ExpenseCategory[]>([]);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [allTransactions, setAllTransactions] = useState<Transaction[]>([]);
  const [statementLines, setStatementLines] = useState<any[]>([]);
  const [emis, setEmis] = useState<EMITransaction[]>([]);
  const [loanEMIPayments, setLoanEMIPayments] = useState<LoanEMIPayment[]>([]);
  const [advanceBalances, setAdvanceBalances] = useState<Record<string, number>>({});
  const [recurringBills, setRecurringBills] = useState<RecurringBill[]>([]);

  const [selectedMonth, setSelectedMonth] = useState(getCurrentMonthYear().month);
  const [selectedYear, setSelectedYear] = useState(getCurrentMonthYear().year);
  const [activeBudgetTab, setActiveBudgetTab] = useState<'income' | 'expenses' | 'bills'>('expenses');

  const [budgetForm, setBudgetForm] = useState({
    budgeted_income: '',
    budgeted_expenses: '',
  });
  const [categoryBudgets, setCategoryBudgets] = useState<Record<string, string>>({});
  const [billProvisions, setBillProvisions] = useState<Record<string, string>>({});
  const [incomeCategoryBudgets, setIncomeCategoryBudgets] = useState<Record<IncomeCategoryKey, string>>({
    salaries: '',
    allowances: '',
    family_income: '',
    others: '',
  });

  // Outstanding bills selection & category mapping state
  const [selectedBillIds, setSelectedBillIds] = useState<Record<string, boolean>>({});
  const [billCategoryMap, setBillCategoryMap] = useState<Record<string, string>>({});
  const [provisionedBillIds, setProvisionedBillIds] = useState<Record<string, number>>({});

  // Recurring Bills dialog state
  const [showRecurringDialog, setShowRecurringDialog] = useState(false);
  const [editingRecurringId, setEditingRecurringId] = useState<string | null>(null);
  const [savingRecurring, setSavingRecurring] = useState(false);
  const [recurringForm, setRecurringForm] = useState<{
    title: string;
    amount: string;
    due_day: string;
    frequency: RecurringFrequency;
    category_id: string;
    account_id: string;
    notes: string;
    is_active: boolean;
  }>({
    title: '',
    amount: '',
    due_day: '5',
    frequency: 'monthly',
    category_id: '',
    account_id: '',
    notes: '',
    is_active: true,
  });

  // Custom category management state
  const [showCategoryDialog, setShowCategoryDialog] = useState(false);
  const [newCategory, setNewCategory] = useState({
    name: '',
    icon: '📁',
    color: '#6B7280',
  });
  const [deletingCategory, setDeletingCategory] = useState<string | null>(null);

  const currency = profile?.default_currency || 'INR';

  useEffect(() => {
    if (user?.id) {
      loadCategories();
      loadLiabilityContext();
      loadBudgetAnalysis();
    }
  }, [user?.id, selectedMonth, selectedYear]);

  const loadCategories = async () => {
    if (!user) return;
    try {
      const data = await categoryApi.getCategories(user.id);
      setCategories(data);
    } catch (error) {
      console.error('Error loading categories:', error);
    }
  };

  const loadLiabilityContext = async () => {
    if (!user) return;
    try {
      const [accData, txData, stmtData, emiData, loanPayData, recBills] = await Promise.all([
        accountApi.getAccounts(user.id),
        transactionApi.getTransactions(user.id),
        creditCardStatementApi.getAllStatementLines(user.id),
        emiApi.getEMIsByUser(user.id),
        loanEMIPaymentApi.getLoanEMIPayments(user.id),
        recurringBillApi.getRecurringBills(user.id),
      ]);

      setAccounts(accData);
      setAllTransactions(txData);
      setStatementLines(stmtData);
      setEmis(emiData);
      setLoanEMIPayments(loanPayData);
      setRecurringBills(recBills);

      const ccAccounts = accData.filter((a) => a.account_type === 'credit_card');
      const advEntries = await Promise.all(
        ccAccounts.map(async (cc) => {
          try {
            const bal = await creditCardStatementApi.getAdvanceBalance(cc.id);
            return [cc.id, bal] as const;
          } catch {
            return [cc.id, 0] as const;
          }
        })
      );
      setAdvanceBalances(Object.fromEntries(advEntries));
    } catch (error) {
      console.error('Error loading liability context:', error);
    }
  };

  const loadBudgetAnalysis = async () => {
    if (!user) return;

    if (!analysis) {
      setLoading(true);
    }
    try {
      const data = await budgetApi.getBudgetAnalysis(user.id, selectedMonth, selectedYear);
      setAnalysis(data);
      setProvisionedBillIds({});
      setSelectedBillIds({});

      if (data?.budget) {
        setBudgetForm({
          budgeted_income: data.budget.budgeted_income.toString(),
          budgeted_expenses: data.budget.budgeted_expenses.toString(),
        });

        const categoryBudgetsStr: Record<string, string> = {};
        Object.entries(data.budget.category_budgets || {}).forEach(([key, value]) => {
          categoryBudgetsStr[key] = value.toString();
        });
        setCategoryBudgets(categoryBudgetsStr);

        const billProvStr: Record<string, string> = {};
        Object.entries(data.budget.bill_provisions || {}).forEach(([key, value]) => {
          billProvStr[key] = value.toString();
        });
        setBillProvisions(billProvStr);

        const incomeCategoryBudgetsStr: Record<IncomeCategoryKey, string> = {
          salaries: '',
          allowances: '',
          family_income: '',
          others: '',
        };
        Object.entries(data.budget.income_category_budgets || {}).forEach(([key, value]) => {
          if (key in incomeCategoryBudgetsStr) {
            incomeCategoryBudgetsStr[key as IncomeCategoryKey] = value.toString();
          }
        });
        setIncomeCategoryBudgets(incomeCategoryBudgetsStr);
      } else {
        setBudgetForm({ budgeted_income: '', budgeted_expenses: '' });
        setCategoryBudgets({});
        setBillProvisions({});
        setIncomeCategoryBudgets({
          salaries: '',
          allowances: '',
          family_income: '',
          others: '',
        });
      }
    } catch (error) {
      console.error('Error loading budget analysis:', error);
    } finally {
      setLoading(false);
    }
  };

  const { bills: outstandingBills, summary: liabilitySummary } = useMemo(
    () =>
      computeMonthlyOutstandingBills({
        month: selectedMonth,
        year: selectedYear,
        accounts,
        transactions: allTransactions,
        statementLines,
        emis,
        loanEMIPayments,
        advanceBalances,
        recurringBills,
        categories,
      }),
    [
      selectedMonth,
      selectedYear,
      accounts,
      allTransactions,
      statementLines,
      emis,
      loanEMIPayments,
      advanceBalances,
      recurringBills,
      categories,
    ]
  );

  const liquidityWarning = useMemo(() => {
    const now = new Date();
    const refDate =
      now.getFullYear() === selectedYear && now.getMonth() + 1 === selectedMonth
        ? now
        : new Date(selectedYear, selectedMonth - 1, 1);
    return computeLiquidityShortfallWarning(accounts, outstandingBills, refDate);
  }, [accounts, outstandingBills, selectedMonth, selectedYear]);

  // Ensure default category mappings exist for newly computed bills
  useEffect(() => {
    if (outstandingBills.length === 0) return;
    setBillCategoryMap((prev) => {
      const next = { ...prev };
      let changed = false;
      for (const bill of outstandingBills) {
        if (!next[bill.id] && bill.suggestedCategoryId) {
          next[bill.id] = bill.suggestedCategoryId;
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [outstandingBills]);

  const hasCreditCardBillCategory = useMemo(
    () =>
      categories.some((c) => {
        const n = c.name.toLowerCase();
        return n.includes('credit card') || n.includes('card bill');
      }),
    [categories]
  );

  const handleCreateCreditCardBillsCategory = async () => {
    if (!user) return;
    try {
      const created = await categoryApi.createCategory({
        user_id: user.id,
        name: 'Credit Card Bills',
        icon: '💳',
        color: '#8B5CF6',
        is_system: false,
      });
      toast({
        title: 'Category Created',
        description: 'Created "Credit Card Bills" category and mapped your card bills to it.',
      });
      await loadCategories();
      // Remap credit card bills to this new category
      setBillCategoryMap((prev) => {
        const next = { ...prev };
        for (const bill of outstandingBills) {
          if (bill.kind === 'cc_statement' || bill.kind === 'cc_emi' || bill.kind === 'cc_unbilled') {
            next[bill.id] = created.id;
          }
        }
        return next;
      });
    } catch (error: any) {
      toast({
        title: 'Error',
        description: error?.message || 'Failed to create Credit Card Bills category',
        variant: 'destructive',
      });
    }
  };

  const addBillsToBudget = (billsToAdd: OutstandingBillItem[]) => {
    if (billsToAdd.length === 0) return;

    const validBills = billsToAdd.filter((b) => b.remainingAmount > 0);
    if (validBills.length === 0) {
      toast({
        title: 'Nothing Left to Provision',
        description: 'Selected bills have 0 remaining due.',
      });
      return;
    }

    const updatedCategoryBudgets = { ...categoryBudgets };
    const updatedBillProvisions = { ...billProvisions };
    const newlyProvisioned = { ...provisionedBillIds };
    let addedOperatingTotal = 0;
    let addedDebtTotal = 0;
    let operatingCount = 0;
    let debtCount = 0;

    for (const bill of validBills) {
      if (bill.isOperatingBill) {
        const targetCatId = billCategoryMap[bill.id] || bill.suggestedCategoryId || categories[0]?.id;
        if (!targetCatId) continue;

        const currentVal = parseFloat(updatedCategoryBudgets[targetCatId] || '0') || 0;
        const nextVal = Math.round((currentVal + bill.remainingAmount) * 100) / 100;
        updatedCategoryBudgets[targetCatId] = nextVal.toFixed(2);
        addedOperatingTotal += bill.remainingAmount;
        operatingCount += 1;
      } else {
        const currentVal = parseFloat(updatedBillProvisions[bill.id] || '0') || 0;
        const nextVal = Math.round((currentVal + bill.remainingAmount) * 100) / 100;
        updatedBillProvisions[bill.id] = nextVal.toFixed(2);
        addedDebtTotal += bill.remainingAmount;
        debtCount += 1;
      }
      newlyProvisioned[bill.id] = (newlyProvisioned[bill.id] || 0) + bill.remainingAmount;
    }

    setCategoryBudgets(updatedCategoryBudgets);
    setBillProvisions(updatedBillProvisions);
    setProvisionedBillIds(newlyProvisioned);
    setActiveBudgetTab(debtCount > 0 && operatingCount === 0 ? 'bills' : 'expenses');

    const summaryParts: string[] = [];
    if (operatingCount > 0) {
      summaryParts.push(`${formatCurrency(addedOperatingTotal, currency)} to Operating Expenses (${operatingCount})`);
    }
    if (debtCount > 0) {
      summaryParts.push(`${formatCurrency(addedDebtTotal, currency)} to Debt/Bill Provisions (${debtCount})`);
    }

    toast({
      title: 'Outstanding Bills Staged',
      description: `${summaryParts.join(' and ')}. Click "Save Budget" to persist changes.`,
    });
  };

  const handleAddSelectedBills = () => {
    const selected = outstandingBills.filter((b) => selectedBillIds[b.id] && b.remainingAmount > 0);
    if (selected.length === 0) {
      toast({
        title: 'No Bills Selected',
        description: 'Select one or more outstanding bills with remaining dues.',
        variant: 'destructive',
      });
      return;
    }
    addBillsToBudget(selected);
    setSelectedBillIds({});
  };

  const handleProvisionAllDueBills = () => {
    const unprovisionedDue = outstandingBills.filter(
      (b) => b.isStatementDueThisMonth && b.remainingAmount > 0 && !provisionedBillIds[b.id]
    );
    if (unprovisionedDue.length === 0) {
      toast({
        title: 'All Due Bills Provisioned',
        description: 'Every due bill for this month has already been added.',
      });
      return;
    }
    addBillsToBudget(unprovisionedDue);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;

    setLoading(true);

    try {
      const categoryBudgetsNum: Record<string, number> = {};
      Object.entries(categoryBudgets).forEach(([key, value]) => {
        const numValue = parseFloat(value);
        if (!isNaN(numValue) && numValue > 0) {
          categoryBudgetsNum[key] = numValue;
        }
      });

      const incomeCategoryBudgetsNum: Record<IncomeCategoryKey, number> = {} as Record<IncomeCategoryKey, number>;
      Object.entries(incomeCategoryBudgets).forEach(([key, value]) => {
        const numValue = parseFloat(value);
        if (!isNaN(numValue) && numValue > 0) {
          incomeCategoryBudgetsNum[key as IncomeCategoryKey] = numValue;
        }
      });

      const totalCategoryBudgets = Object.values(categoryBudgetsNum).reduce((sum, val) => sum + val, 0);
      const totalIncomeCategoryBudgets = Object.values(incomeCategoryBudgetsNum).reduce((sum, val) => sum + val, 0);

      const billProvisionsNum: Record<string, number> = {};
      Object.entries(billProvisions).forEach(([key, value]) => {
        const numValue = parseFloat(value);
        if (!isNaN(numValue) && numValue > 0) {
          billProvisionsNum[key] = numValue;
        }
      });

      await budgetApi.createOrUpdateBudget({
        user_id: user.id,
        month: selectedMonth,
        year: selectedYear,
        budgeted_income: totalIncomeCategoryBudgets || parseFloat(budgetForm.budgeted_income) || 0,
        budgeted_expenses: totalCategoryBudgets || parseFloat(budgetForm.budgeted_expenses) || 0,
        category_budgets: categoryBudgetsNum,
        bill_provisions: billProvisionsNum,
        income_category_budgets: incomeCategoryBudgetsNum,
        currency,
      });

      toast({
        title: 'Success',
        description: 'Budget saved successfully',
      });

      loadBudgetAnalysis();
    } catch (error: any) {
      console.error('Error saving budget:', error);
      toast({
        title: 'Error',
        description: error.message || 'Failed to save budget',
        variant: 'destructive',
      });
    } finally {
      setLoading(false);
    }
  };

  const handleCategoryBudgetChange = (categoryId: string, value: string) => {
    setCategoryBudgets((prev) => ({
      ...prev,
      [categoryId]: value,
    }));
  };

  const handleIncomeCategoryBudgetChange = (categoryKey: IncomeCategoryKey, value: string) => {
    setIncomeCategoryBudgets((prev) => ({
      ...prev,
      [categoryKey]: value,
    }));
  };

  const getTotalCategoryBudgets = () => {
    return Object.values(categoryBudgets).reduce((sum, val) => {
      const num = parseFloat(val);
      return sum + (isNaN(num) ? 0 : num);
    }, 0);
  };

  const getTotalIncomeCategoryBudgets = () => {
    return Object.values(incomeCategoryBudgets).reduce((sum, val) => {
      const num = parseFloat(val);
      return sum + (isNaN(num) ? 0 : num);
    }, 0);
  };

  const getTotalBillProvisions = () => {
    return Object.values(billProvisions).reduce((sum, val) => {
      const num = parseFloat(val);
      return sum + (isNaN(num) ? 0 : num);
    }, 0);
  };

  const handleBillProvisionChange = (billKey: string, value: string) => {
    setBillProvisions((prev) => ({
      ...prev,
      [billKey]: value,
    }));
  };

  const handleRemoveBillProvision = (billKey: string) => {
    setBillProvisions((prev) => {
      const next = { ...prev };
      delete next[billKey];
      return next;
    });
  };

  const resetRecurringForm = () => {
    setEditingRecurringId(null);
    setRecurringForm({
      title: '',
      amount: '',
      due_day: '5',
      frequency: 'monthly',
      category_id: categories[0]?.id || '',
      account_id: '',
      notes: '',
      is_active: true,
    });
  };

  const handleOpenRecurringDialog = (billToEdit?: RecurringBill) => {
    if (billToEdit) {
      setEditingRecurringId(billToEdit.id);
      setRecurringForm({
        title: billToEdit.title,
        amount: billToEdit.amount.toString(),
        due_day: billToEdit.due_day.toString(),
        frequency: billToEdit.frequency,
        category_id: billToEdit.category_id || '',
        account_id: billToEdit.account_id || '',
        notes: billToEdit.notes || '',
        is_active: billToEdit.is_active,
      });
    } else {
      resetRecurringForm();
    }
    setShowRecurringDialog(true);
  };

  const handleSaveRecurringBill = async () => {
    if (!user || !recurringForm.title.trim()) {
      toast({
        title: 'Title Required',
        description: 'Enter a name such as Rent, Electricity, Internet, or SIP.',
        variant: 'destructive',
      });
      return;
    }

    const amountNum = parseFloat(recurringForm.amount);
    if (isNaN(amountNum) || amountNum <= 0) {
      toast({
        title: 'Invalid Amount',
        description: 'Enter a positive bill amount.',
        variant: 'destructive',
      });
      return;
    }

    const dueDayNum = Math.min(Math.max(parseInt(recurringForm.due_day, 10) || 1, 1), 31);

    try {
      setSavingRecurring(true);
      const selectedCat = categories.find((c) => c.id === recurringForm.category_id);
      const payload = {
        user_id: user.id,
        title: recurringForm.title.trim(),
        amount: amountNum,
        due_day: dueDayNum,
        frequency: recurringForm.frequency,
        category_id: recurringForm.category_id || null,
        category_name: selectedCat?.name || null,
        account_id: recurringForm.account_id || null,
        start_month: `${selectedYear}-${String(selectedMonth).padStart(2, '0')}`,
        notes: recurringForm.notes.trim() || null,
        is_active: recurringForm.is_active,
        auto_remind: true,
        currency,
      };

      if (editingRecurringId) {
        await recurringBillApi.updateRecurringBill(editingRecurringId, user.id, payload);
        toast({ title: 'Updated', description: `Updated recurring bill "${payload.title}".` });
      } else {
        await recurringBillApi.createRecurringBill(payload);
        toast({ title: 'Added', description: `Added "${payload.title}" to recurring bills.` });
      }

      const updated = await recurringBillApi.getRecurringBills(user.id);
      setRecurringBills(updated);
      resetRecurringForm();
    } catch (error: any) {
      toast({
        title: 'Error',
        description: error?.message || 'Failed to save recurring bill',
        variant: 'destructive',
      });
    } finally {
      setSavingRecurring(false);
    }
  };

  const handleToggleRecurringBill = async (bill: RecurringBill) => {
    if (!user) return;
    try {
      await recurringBillApi.updateRecurringBill(bill.id, user.id, {
        is_active: !bill.is_active,
      });
      setRecurringBills((prev) =>
        prev.map((item) => (item.id === bill.id ? { ...item, is_active: !item.is_active } : item))
      );
    } catch (error: any) {
      toast({
        title: 'Error',
        description: error?.message || 'Failed to toggle recurring bill',
        variant: 'destructive',
      });
    }
  };

  const handleDeleteRecurringBill = async (id: string) => {
    if (!user) return;
    try {
      await recurringBillApi.deleteRecurringBill(id, user.id);
      setRecurringBills((prev) => prev.filter((item) => item.id !== id));
      if (editingRecurringId === id) {
        resetRecurringForm();
      }
      toast({ title: 'Deleted', description: 'Recurring bill removed.' });
    } catch (error: any) {
      toast({
        title: 'Error',
        description: error?.message || 'Failed to delete recurring bill',
        variant: 'destructive',
      });
    }
  };

  const handleCreateCategory = async () => {
    if (!user || !newCategory.name.trim()) {
      toast({
        title: 'Error',
        description: 'Please enter a category name',
        variant: 'destructive',
      });
      return;
    }

    try {
      await categoryApi.createCategory({
        user_id: user.id,
        name: newCategory.name.trim(),
        icon: newCategory.icon,
        color: newCategory.color,
        is_system: false,
      });

      toast({
        title: 'Success',
        description: 'Category created successfully',
      });

      setShowCategoryDialog(false);
      setNewCategory({ name: '', icon: '📁', color: '#6B7280' });
      loadCategories();
    } catch (error: any) {
      console.error('Error creating category:', error);
      toast({
        title: 'Error',
        description: error.message || 'Failed to create category',
        variant: 'destructive',
      });
    }
  };

  const handleDeleteCategory = async (categoryId: string) => {
    if (!user) return;

    try {
      setDeletingCategory(categoryId);
      await categoryApi.deleteCategory(categoryId);

      toast({
        title: 'Success',
        description: 'Category deleted successfully',
      });

      setCategoryBudgets((prev) => {
        const newBudgets = { ...prev };
        delete newBudgets[categoryId];
        return newBudgets;
      });

      loadCategories();
    } catch (error: any) {
      console.error('Error deleting category:', error);
      toast({
        title: 'Error',
        description: error.message || 'Failed to delete category',
        variant: 'destructive',
      });
    } finally {
      setDeletingCategory(null);
    }
  };

  const commonEmojis = ['📁', '💰', '🏠', '🚗', '🍔', '🎬', '🏥', '💡', '📚', '✈️', '🛍️', '📱', '⚡', '🎯', '💳', '🎁'];
  const years = Array.from({ length: 5 }, (_, i) => new Date().getFullYear() - 2 + i);
  const months = Array.from({ length: 12 }, (_, i) => i + 1);

  const selectedBillsCount = outstandingBills.filter((b) => selectedBillIds[b.id] && b.remainingAmount > 0).length;

  return (
    <div className="container mx-auto p-6 space-y-6">
      <div className="flex justify-between items-center flex-wrap gap-4">
        <div>
          <h1 className="text-3xl font-bold">Budget Management</h1>
          <p className="text-muted-foreground">
            Plan monthly budgets, track Cash vs Credit expenses, and provision outstanding bills
          </p>
        </div>
        <Link to="/voice-transact?intent=budget">
          <Button>
            <Sparkles className="mr-2 h-4 w-4 text-primary" />
            Ask AI Budget Assistant
          </Button>
        </Link>
      </div>

      <div className="flex gap-4 flex-wrap items-center">
        <Select
          value={selectedMonth.toString()}
          onValueChange={(value) => setSelectedMonth(parseInt(value))}
        >
          <SelectTrigger className="w-[180px]">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {months.map((month) => (
              <SelectItem key={month} value={month.toString()}>
                {getMonthName(month)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <Select
          value={selectedYear.toString()}
          onValueChange={(value) => setSelectedYear(parseInt(value))}
        >
          <SelectTrigger className="w-[180px]">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {years.map((year) => (
              <SelectItem key={year} value={year.toString()}>
                {year}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {/* Pre-Due Liquidity & Cash-Flow Warning */}
      {(liquidityWarning.totalRemainingBillsDue > 0 || liquidityWarning.overdueCount > 0) && (
        <Card
          className={
            liquidityWarning.severity === 'shortfall'
              ? 'border-destructive/50 bg-destructive/5'
              : liquidityWarning.severity === 'tight'
              ? 'border-amber-500/50 bg-amber-50/50 dark:bg-amber-950/20'
              : 'border-emerald-500/30 bg-emerald-50/40 dark:bg-emerald-950/15'
          }
        >
          <CardContent className="p-4 flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              {liquidityWarning.severity === 'shortfall' ? (
                <AlertTriangle className="h-5 w-5 text-destructive shrink-0 mt-0.5" />
              ) : liquidityWarning.severity === 'tight' ? (
                <CalendarClock className="h-5 w-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
              ) : (
                <ShieldCheck className="h-5 w-5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
              )}
              <div className="space-y-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-semibold text-sm">
                    {liquidityWarning.severity === 'shortfall'
                      ? `Cash-Flow Shortfall Alert: Short by ${formatCurrency(liquidityWarning.shortfallAmount, currency)}`
                      : liquidityWarning.severity === 'tight'
                      ? 'Upcoming Bill Cash-Flow Caution'
                      : `Liquidity Ready: ${formatCurrency(liquidityWarning.surplusAfterBills, currency)} Buffer After Bills`}
                  </span>
                  {liquidityWarning.overdueCount > 0 && (
                    <Badge variant="destructive" className="text-[10px]">
                      {liquidityWarning.overdueCount} Overdue ({formatCurrency(liquidityWarning.overdueAmount, currency)})
                    </Badge>
                  )}
                  {liquidityWarning.upcomingWithin7DaysCount > 0 && (
                    <Badge variant="secondary" className="text-[10px]">
                      {liquidityWarning.upcomingWithin7DaysCount} Due in 7 Days ({formatCurrency(liquidityWarning.dueWithinNext7DaysAmount, currency)})
                    </Badge>
                  )}
                </div>
                <p className="text-xs text-muted-foreground">
                  Liquid Cash & Bank Balance:{' '}
                  <strong className="text-foreground">
                    {formatCurrency(liquidityWarning.liquidCashAndBank, currency)}
                  </strong>{' '}
                  vs. Remaining Bills Due:{' '}
                  <strong className="text-foreground">
                    {formatCurrency(liquidityWarning.totalRemainingBillsDue, currency)}
                  </strong>{' '}
                  ({liquidityWarning.dueBillsCount} bill(s) unpaid)
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <Button type="button" size="sm" variant="outline" onClick={() => handleOpenRecurringDialog()}>
                <CalendarClock className="h-3.5 w-3.5 mr-1.5" />
                Recurring Bills ({recurringBills.filter((b) => b.is_active).length})
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Liability & Credit Expense Accounting Overview */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardHeader className="pb-2 flex flex-row items-center justify-between space-y-0">
            <CardTitle className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Cards & Pay-Later Liability
            </CardTitle>
            <CreditCard className="h-4 w-4 text-purple-500" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-purple-600 dark:text-purple-400 tabular-nums">
              {formatCurrency(
                liabilitySummary.totalCreditCardLiability + liabilitySummary.totalPayLaterLiability,
                currency
              )}
            </div>
            <p className="text-xs text-muted-foreground mt-1">
              {liabilitySummary.totalPayLaterLiability > 0
                ? `Cards: ${formatCurrency(liabilitySummary.totalCreditCardLiability, currency)} • Pay Later: ${formatCurrency(liabilitySummary.totalPayLaterLiability, currency)}`
                : 'Total unpaid credit card balance'}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2 flex flex-row items-center justify-between space-y-0">
            <CardTitle className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Loan Liability
            </CardTitle>
            <Building2 className="h-4 w-4 text-rose-500" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-rose-600 dark:text-rose-400 tabular-nums">
              {formatCurrency(liabilitySummary.totalLoanLiability, currency)}
            </div>
            <p className="text-xs text-muted-foreground mt-1">
              Outstanding loan principal
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2 flex flex-row items-center justify-between space-y-0">
            <CardTitle className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              {getMonthName(selectedMonth)} Spend Mix
            </CardTitle>
            <Wallet className="h-4 w-4 text-primary" />
          </CardHeader>
          <CardContent>
            <div className="text-sm font-semibold tabular-nums space-y-0.5">
              <div className="flex justify-between">
                <span className="text-muted-foreground font-normal">Cash / Bank:</span>
                <span>{formatCurrency(liabilitySummary.cashBankExpensesInMonth, currency)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground font-normal">Credit / Pay Later:</span>
                <span className="text-purple-600 dark:text-purple-400">
                  {formatCurrency(liabilitySummary.creditExpensesInMonth, currency)}
                </span>
              </div>
            </div>
          </CardContent>
        </Card>

        <Card className="border-amber-500/30 bg-amber-50/40 dark:bg-amber-950/10">
          <CardHeader className="pb-2 flex flex-row items-center justify-between space-y-0">
            <CardTitle className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Outstanding Bills Due
            </CardTitle>
            <Receipt className="h-4 w-4 text-amber-600 dark:text-amber-400" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-amber-600 dark:text-amber-400 tabular-nums">
              {formatCurrency(liabilitySummary.totalRemainingBillsToProvision, currency)}
            </div>
            <p className="text-xs text-muted-foreground mt-1">
              Paid: {formatCurrency(liabilitySummary.totalBillsPaid, currency)} of{' '}
              {formatCurrency(liabilitySummary.totalBillsDue, currency)}
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Outstanding Bills to Add in Budget */}
      <Card className="border-primary/20">
        <CardHeader className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div>
            <CardTitle className="flex items-center gap-2 text-lg">
              <Receipt className="h-5 w-5 text-primary" />
              Outstanding Bills & Liabilities for {getMonthName(selectedMonth)} {selectedYear}
            </CardTitle>
            <CardDescription>
              Provision Credit Card/Loan/Pay-Later bills separately in Bill Provisions (preventing double-counting), and map fixed recurring bills to Operating Expenses
            </CardDescription>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => handleOpenRecurringDialog()}
            >
              <CalendarClock className="h-3.5 w-3.5 mr-1.5" />
              Manage Recurring Bills ({recurringBills.filter((b) => b.is_active).length})
            </Button>
            {!hasCreditCardBillCategory && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleCreateCreditCardBillsCategory}
              >
                <Plus className="h-3.5 w-3.5 mr-1.5" />
                Create "Credit Card Bills" Category
              </Button>
            )}
            {selectedBillsCount > 0 && (
              <Button type="button" size="sm" variant="secondary" onClick={handleAddSelectedBills}>
                Add Selected ({selectedBillsCount}) to Budget
              </Button>
            )}
            {liabilitySummary.totalRemainingBillsToProvision > 0 && (
              <Button type="button" size="sm" onClick={handleProvisionAllDueBills}>
                Provision All Due Bills
              </Button>
            )}
          </div>
        </CardHeader>
        <CardContent>
          {outstandingBills.length === 0 ? (
            <div className="text-center py-6 text-sm text-muted-foreground flex flex-col items-center gap-1.5">
              <CheckCircle2 className="h-8 w-8 text-emerald-500/70" />
              <p className="font-medium text-foreground">No outstanding credit bills or EMIs pending</p>
              <p className="text-xs">All credit card statements and loan obligations are settled.</p>
            </div>
          ) : (
            <div className="space-y-2.5">
              {outstandingBills.map((bill) => {
                const isAdded = !!provisionedBillIds[bill.id];
                const isDisabled = bill.remainingAmount <= 0;
                const statusBadge =
                  bill.status === 'paid' ? (
                    <Badge className="bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-500/30 text-[10px]">
                      Paid ✓
                    </Badge>
                  ) : bill.status === 'overdue' ? (
                    <Badge variant="destructive" className="text-[10px]">
                      Overdue
                    </Badge>
                  ) : bill.status === 'partial' ? (
                    <Badge className="bg-amber-500/15 text-amber-700 dark:text-amber-400 border-amber-500/30 text-[10px]">
                      Partial
                    </Badge>
                  ) : bill.status === 'unbilled' ? (
                    <Badge variant="outline" className="text-[10px]">
                      Unbilled
                    </Badge>
                  ) : (
                    <Badge variant="secondary" className="text-[10px]">
                      Due
                    </Badge>
                  );

                return (
                  <div
                    key={bill.id}
                    className={`flex flex-col lg:flex-row lg:items-center justify-between gap-3 p-3.5 rounded-xl border transition-colors ${
                      isAdded
                        ? 'bg-emerald-50/40 dark:bg-emerald-950/15 border-emerald-500/30'
                        : 'bg-muted/30 border-border/70'
                    }`}
                  >
                    <div className="flex items-start gap-3 flex-1 min-w-0">
                      <Checkbox
                        checked={!!selectedBillIds[bill.id]}
                        disabled={isDisabled}
                        onCheckedChange={(checked) =>
                          setSelectedBillIds((prev) => ({
                            ...prev,
                            [bill.id]: Boolean(checked),
                          }))
                        }
                        className="mt-1"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-semibold text-sm">{bill.title}</span>
                          {statusBadge}
                          {bill.maskedDigits && (
                            <span className="text-[11px] font-mono text-muted-foreground">
                              ••••{bill.maskedDigits}
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-muted-foreground mt-0.5">{bill.subtitle}</p>
                        {bill.paidAmount > 0 && (
                          <p className="text-[11px] text-emerald-600 dark:text-emerald-400 mt-0.5">
                            Already paid: {formatCurrency(bill.paidAmount, bill.currency)} of{' '}
                            {formatCurrency(bill.originalAmount, bill.currency)}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2.5 lg:justify-end">
                      <div className="text-right mr-1">
                        <div className="text-xs text-muted-foreground">Remaining Due</div>
                        <div className="text-sm font-bold tabular-nums">
                          {formatCurrency(bill.remainingAmount, bill.currency)}
                        </div>
                      </div>

                      <Select
                        value={billCategoryMap[bill.id] || bill.suggestedCategoryId}
                        onValueChange={(catId) =>
                          setBillCategoryMap((prev) => ({ ...prev, [bill.id]: catId }))
                        }
                        disabled={isDisabled || !bill.isOperatingBill}
                      >
                        <SelectTrigger className="w-[185px] h-8 text-xs">
                          <SelectValue placeholder={bill.isOperatingBill ? 'Target Category' : 'Debt/Bill Provision'} />
                        </SelectTrigger>
                        <SelectContent>
                          {bill.isOperatingBill ? (
                            categories.map((cat) => (
                              <SelectItem key={cat.id} value={cat.id}>
                                {cat.icon} {cat.name}
                              </SelectItem>
                            ))
                          ) : (
                            <SelectItem value={billCategoryMap[bill.id] || bill.suggestedCategoryId || 'bill_provision'}>
                              Bill & Debt Provision (No Double Count)
                            </SelectItem>
                          )}
                        </SelectContent>
                      </Select>

                      <Button
                        type="button"
                        size="sm"
                        variant={isAdded ? 'outline' : 'default'}
                        disabled={isDisabled}
                        onClick={() => addBillsToBudget([bill])}
                        className="h-8 text-xs min-w-[115px]"
                      >
                        {isAdded ? (
                          <>
                            <CheckCircle2 className="h-3.5 w-3.5 mr-1 text-emerald-600" />
                            Added (+Again)
                          </>
                        ) : (
                          <>
                            <Plus className="h-3.5 w-3.5 mr-1" />
                            Add to Budget
                          </>
                        )}
                      </Button>
                    </div>
                  </div>
                );
              })}

              {Object.keys(provisionedBillIds).length > 0 && (
                <div className="flex items-center gap-2 p-2.5 rounded-lg bg-amber-50 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-900/50 text-xs text-amber-800 dark:text-amber-200">
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  <span>
                    Pending bills have been staged into your Expense Budget below. Remember to click <strong>Save Budget</strong> to commit your updated monthly budget.
                  </span>
                </div>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Set Budget</CardTitle>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSubmit} className="space-y-6">
              <Tabs
                value={activeBudgetTab}
                onValueChange={(v) => setActiveBudgetTab(v as 'income' | 'expenses' | 'bills')}
                className="w-full"
              >
                <TabsList className="grid w-full grid-cols-3">
                  <TabsTrigger value="income">Income Budget</TabsTrigger>
                  <TabsTrigger value="expenses">Operating Expenses</TabsTrigger>
                  <TabsTrigger value="bills">Bill & Debt Provisions</TabsTrigger>
                </TabsList>

                <TabsContent value="income" className="space-y-4 mt-4">
                  <div className="flex justify-between items-center">
                    <Label>Income Categories</Label>
                    <span className="text-sm text-muted-foreground">
                      Total: {formatCurrency(getTotalIncomeCategoryBudgets(), currency)}
                    </span>
                  </div>

                  <div className="space-y-3 max-h-[400px] overflow-y-auto pr-2">
                    {INCOME_CATEGORIES.map((category) => (
                      <div key={category.key} className="flex items-center gap-2">
                        <span className="text-2xl">{category.icon}</span>
                        <div className="flex-1">
                          <Label htmlFor={`income-${category.key}`} className="text-sm">
                            {category.name}
                          </Label>
                        </div>
                        <Input
                          id={`income-${category.key}`}
                          type="number"
                          step="0.01"
                          min="0"
                          value={incomeCategoryBudgets[category.key] || ''}
                          onChange={(e) => handleIncomeCategoryBudgetChange(category.key, e.target.value)}
                          placeholder="0.00"
                          className="w-32"
                        />
                      </div>
                    ))}
                  </div>
                </TabsContent>

                <TabsContent value="expenses" className="space-y-4 mt-4">
                  <div className="flex justify-between items-center">
                    <Label>Expense Categories</Label>
                    <div className="flex items-center gap-2">
                      <span className="text-sm text-muted-foreground">
                        Total: {formatCurrency(getTotalCategoryBudgets(), currency)}
                      </span>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => setShowCategoryDialog(true)}
                      >
                        <Plus className="h-4 w-4 mr-1" />
                        Add Category
                      </Button>
                    </div>
                  </div>

                  <div className="space-y-3 max-h-[400px] overflow-y-auto pr-2">
                    {categories.map((category) => (
                      <div key={category.id} className="flex items-center gap-2">
                        <span className="text-2xl">{category.icon}</span>
                        <div className="flex-1">
                          <Label htmlFor={`category-${category.id}`} className="text-sm">
                            {category.name}
                            {!category.is_system && (
                              <span className="ml-2 text-xs text-muted-foreground">(Custom)</span>
                            )}
                          </Label>
                        </div>
                        <Input
                          id={`category-${category.id}`}
                          type="number"
                          step="0.01"
                          min="0"
                          value={categoryBudgets[category.id] || ''}
                          onChange={(e) => handleCategoryBudgetChange(category.id, e.target.value)}
                          placeholder="0.00"
                          className="w-32"
                        />
                        {!category.is_system && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            onClick={() => handleDeleteCategory(category.id)}
                            disabled={deletingCategory === category.id}
                          >
                            {deletingCategory === category.id ? (
                              <Loader2 className="h-4 w-4 animate-spin" />
                            ) : (
                              <Trash2 className="h-4 w-4 text-destructive" />
                            )}
                          </Button>
                        )}
                      </div>
                    ))}
                  </div>
                </TabsContent>
                <TabsContent value="bills" className="space-y-4 mt-4">
                  <div className="flex justify-between items-center gap-2">
                    <div>
                      <Label>Debt & Bill Settlement Provisions</Label>
                      <p className="text-xs text-muted-foreground">
                        Cash provisioned to settle Credit Cards, Pay Later & Loan EMIs without double-counting accrual expenses.
                      </p>
                    </div>
                    <span className="text-sm font-medium text-muted-foreground shrink-0">
                      Total: {formatCurrency(getTotalBillProvisions(), currency)}
                    </span>
                  </div>

                  <div className="space-y-3 max-h-[400px] overflow-y-auto pr-2">
                    {outstandingBills
                      .filter((b) => !b.isOperatingBill)
                      .map((bill) => (
                        <div key={bill.id} className="flex items-center gap-2">
                          <div className="flex-1 min-w-0">
                            <Label htmlFor={`provision-${bill.id}`} className="text-sm block truncate">
                              {bill.title}
                            </Label>
                            <span className="text-[11px] text-muted-foreground">
                              Due: {formatCurrency(bill.remainingAmount, bill.currency)}
                            </span>
                          </div>
                          <Input
                            id={`provision-${bill.id}`}
                            type="number"
                            step="0.01"
                            min="0"
                            value={billProvisions[bill.id] || ''}
                            onChange={(e) => handleBillProvisionChange(bill.id, e.target.value)}
                            placeholder="0.00"
                            className="w-32"
                          />
                          {billProvisions[bill.id] && (
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              onClick={() => handleRemoveBillProvision(bill.id)}
                              title="Clear provision"
                            >
                              <Trash2 className="h-4 w-4 text-destructive" />
                            </Button>
                          )}
                        </div>
                      ))}

                    {Object.keys(billProvisions)
                      .filter((key) => !outstandingBills.some((b) => !b.isOperatingBill && b.id === key))
                      .map((customKey) => (
                        <div key={customKey} className="flex items-center gap-2">
                          <div className="flex-1 min-w-0">
                            <Label htmlFor={`provision-${customKey}`} className="text-sm block truncate">
                              {customKey}
                            </Label>
                            <span className="text-[11px] text-muted-foreground">Saved provision</span>
                          </div>
                          <Input
                            id={`provision-${customKey}`}
                            type="number"
                            step="0.01"
                            min="0"
                            value={billProvisions[customKey] || ''}
                            onChange={(e) => handleBillProvisionChange(customKey, e.target.value)}
                            placeholder="0.00"
                            className="w-32"
                          />
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            onClick={() => handleRemoveBillProvision(customKey)}
                          >
                            <Trash2 className="h-4 w-4 text-destructive" />
                          </Button>
                        </div>
                      ))}

                    {outstandingBills.filter((b) => !b.isOperatingBill).length === 0 &&
                      Object.keys(billProvisions).length === 0 && (
                        <p className="text-xs text-muted-foreground py-6 text-center">
                          No credit card bills, pay-later payables, or loan EMIs found for this period.
                        </p>
                      )}
                  </div>
                </TabsContent>
              </Tabs>

              <Button type="submit" disabled={loading} className="w-full">
                {loading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                Save Budget
              </Button>
            </form>
          </CardContent>
        </Card>

        {analysis && (
          <Card>
            <CardHeader>
              <CardTitle>Budget vs Actual</CardTitle>
            </CardHeader>
            <CardContent className="space-y-6">
              <div className="space-y-2">
                <div className="flex justify-between items-center">
                  <span className="text-sm font-medium">Income</span>
                  <span className={`text-sm font-semibold ${analysis.income_variance >= 0 ? 'text-success' : 'text-danger'}`}>
                    {analysis.income_variance >= 0 ? <TrendingUp className="inline h-4 w-4" /> : <TrendingDown className="inline h-4 w-4" />}
                    {formatCurrency(Math.abs(analysis.income_variance), currency)}
                  </span>
                </div>
                <div className="flex justify-between text-sm text-muted-foreground">
                  <span>Budgeted: {formatCurrency(analysis.budget.budgeted_income, currency)}</span>
                  <span>Actual: {formatCurrency(analysis.actual_income, currency)}</span>
                </div>
                <Progress
                  value={analysis.budget.budgeted_income > 0 ? (analysis.actual_income / analysis.budget.budgeted_income) * 100 : 0}
                  className="h-2"
                />
              </div>

              <div className="space-y-2">
                <div className="flex justify-between items-center">
                  <span className="text-sm font-medium">Total Expenses (Cash + Bank + Credit)</span>
                  <span className={`text-sm font-semibold ${analysis.expense_variance >= 0 ? 'text-success' : 'text-danger'}`}>
                    {analysis.expense_variance >= 0 ? <TrendingUp className="inline h-4 w-4" /> : <TrendingDown className="inline h-4 w-4" />}
                    {formatCurrency(Math.abs(analysis.expense_variance), currency)}
                  </span>
                </div>
                <div className="flex justify-between text-sm text-muted-foreground">
                  <span>Budgeted: {formatCurrency(analysis.budget.budgeted_expenses, currency)}</span>
                  <span>Actual: {formatCurrency(analysis.actual_expenses, currency)}</span>
                </div>
                <Progress
                  value={analysis.budget.budgeted_expenses > 0 ? (analysis.actual_expenses / analysis.budget.budgeted_expenses) * 100 : 0}
                  className="h-2"
                />
                <div className="grid grid-cols-3 gap-2 pt-2 text-xs">
                  <div className="p-2 rounded bg-muted/50">
                    <div className="text-muted-foreground">Cash & Bank</div>
                    <div className="font-semibold tabular-nums">
                      {formatCurrency(analysis.cash_bank_expenses ?? 0, currency)}
                    </div>
                  </div>
                  <div className="p-2 rounded bg-purple-500/10">
                    <div className="text-purple-700 dark:text-purple-300">On Credit Card</div>
                    <div className="font-semibold text-purple-700 dark:text-purple-300 tabular-nums">
                      {formatCurrency(analysis.credit_expenses ?? 0, currency)}
                    </div>
                  </div>
                  <div className="p-2 rounded bg-blue-500/10">
                    <div className="text-blue-700 dark:text-blue-300">Card & Pay-Later Repayments</div>
                    <div className="font-semibold text-blue-700 dark:text-blue-300 tabular-nums">
                      {formatCurrency(analysis.credit_card_repayments ?? 0, currency)}
                    </div>
                  </div>
                </div>
              </div>

              {(analysis.total_bill_provisions ?? 0) > 0 && (
                <div className="space-y-2 pt-3 border-t">
                  <div className="flex justify-between items-center">
                    <span className="text-sm font-medium">Debt & Bill Settlement Provisions</span>
                    <span className="text-xs text-muted-foreground">Separate from Operating Budget</span>
                  </div>
                  <div className="flex justify-between text-sm text-muted-foreground">
                    <span>Provisioned: {formatCurrency(analysis.total_bill_provisions ?? 0, currency)}</span>
                    <span>Settled: {formatCurrency(analysis.total_bill_settled ?? 0, currency)}</span>
                  </div>
                  <Progress
                    value={
                      (analysis.total_bill_provisions ?? 0) > 0
                        ? Math.min(((analysis.total_bill_settled ?? 0) / (analysis.total_bill_provisions ?? 1)) * 100, 100)
                        : 0
                    }
                    className="h-2"
                  />
                </div>
              )}

              <div className="pt-4 border-t">
                <div className="flex justify-between items-center">
                  <span className="font-medium">Net Position</span>
                  <span className={`font-bold ${(analysis.actual_income - analysis.actual_expenses) >= 0 ? 'text-success' : 'text-danger'}`}>
                    {formatCurrency(analysis.actual_income - analysis.actual_expenses, currency)}
                  </span>
                </div>
              </div>
            </CardContent>
          </Card>
        )}
      </div>

      {analysis && analysis.income_category_analysis && Object.keys(analysis.income_category_analysis).filter((key) => analysis.income_category_analysis[key as keyof typeof analysis.income_category_analysis].budgeted > 0).length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>Income Category Analysis</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-4">
              {Object.entries(analysis.income_category_analysis).map(([categoryKey, data]) => {
                const category = INCOME_CATEGORIES.find((c) => c.key === categoryKey);
                if (!category || data.budgeted === 0) return null;

                const percentAchieved = data.budgeted > 0 ? (data.actual / data.budgeted) * 100 : 0;
                const isUnderBudget = data.variance < 0;

                return (
                  <div key={categoryKey} className="space-y-2">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <span className="text-xl">{category.icon}</span>
                        <span className="font-medium">{category.name}</span>
                      </div>
                      <div className="text-right">
                        <div className={`text-sm font-semibold ${isUnderBudget ? 'text-danger' : 'text-success'}`}>
                          {isUnderBudget ? <TrendingDown className="inline h-3 w-3" /> : <TrendingUp className="inline h-3 w-3" />}
                          {formatCurrency(Math.abs(data.variance), currency)}
                        </div>
                        <div className="text-xs text-muted-foreground">
                          {percentAchieved.toFixed(0)}% achieved
                        </div>
                      </div>
                    </div>
                    <div className="flex justify-between text-sm text-muted-foreground">
                      <span>Budgeted: {formatCurrency(data.budgeted, currency)}</span>
                      <span>Actual: {formatCurrency(data.actual, currency)}</span>
                    </div>
                    <Progress
                      value={Math.min(percentAchieved, 100)}
                      className={`h-2 ${isUnderBudget ? '[&>div]:bg-danger' : ''}`}
                    />
                  </div>
                );
              })}
            </div>
          </CardContent>
        </Card>
      )}

      {analysis && Object.keys(analysis.category_analysis).length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>Expense Category Analysis</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-4">
              {Object.entries(analysis.category_analysis).map(([categoryId, data]) => {
                const category = categories.find((c) => c.id === categoryId);
                if (!category) return null;

                const percentUsed = data.budgeted > 0 ? (data.actual / data.budgeted) * 100 : 0;
                const isOverBudget = data.variance < 0;

                return (
                  <div key={categoryId} className="space-y-2">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <span className="text-xl">{category.icon}</span>
                        <span className="font-medium">{category.name}</span>
                      </div>
                      <div className="text-right">
                        <div className={`text-sm font-semibold ${isOverBudget ? 'text-danger' : 'text-success'}`}>
                          {isOverBudget ? <TrendingDown className="inline h-3 w-3" /> : <TrendingUp className="inline h-3 w-3" />}
                          {formatCurrency(Math.abs(data.variance), currency)}
                        </div>
                        <div className="text-xs text-muted-foreground">
                          {percentUsed.toFixed(0)}% used
                        </div>
                      </div>
                    </div>
                    <div className="flex justify-between text-sm text-muted-foreground">
                      <span>Budgeted: {formatCurrency(data.budgeted, currency)}</span>
                      <span>Actual: {formatCurrency(data.actual, currency)}</span>
                    </div>
                    <Progress
                      value={Math.min(percentUsed, 100)}
                      className={`h-2 ${isOverBudget ? '[&>div]:bg-danger' : ''}`}
                    />
                  </div>
                );
              })}
            </div>
          </CardContent>
        </Card>
      )}

      {/* Add Custom Category Dialog */}
      <Dialog open={showCategoryDialog} onOpenChange={setShowCategoryDialog}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add Custom Category</DialogTitle>
            <DialogDescription>
              Create a new expense category for your budget tracking
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-4">
            <div className="space-y-2">
              <Label htmlFor="category-name">Category Name *</Label>
              <Input
                id="category-name"
                value={newCategory.name}
                onChange={(e) => setNewCategory((prev) => ({ ...prev, name: e.target.value }))}
                placeholder="e.g., Gym Membership"
              />
            </div>

            <div className="space-y-2">
              <Label>Icon</Label>
              <div className="grid grid-cols-8 gap-2">
                {commonEmojis.map((emoji) => (
                  <button
                    key={emoji}
                    type="button"
                    onClick={() => setNewCategory((prev) => ({ ...prev, icon: emoji }))}
                    className={`text-2xl p-2 rounded hover:bg-muted transition-colors ${
                      newCategory.icon === emoji ? 'bg-primary/10 ring-2 ring-primary' : ''
                    }`}
                  >
                    {emoji}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="category-color">Color</Label>
              <div className="flex gap-2">
                <Input
                  id="category-color"
                  type="color"
                  value={newCategory.color}
                  onChange={(e) => setNewCategory((prev) => ({ ...prev, color: e.target.value }))}
                  className="w-20 h-10"
                />
                <Input
                  type="text"
                  value={newCategory.color}
                  onChange={(e) => setNewCategory((prev) => ({ ...prev, color: e.target.value }))}
                  placeholder="#6B7280"
                  className="flex-1"
                />
              </div>
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setShowCategoryDialog(false)}>
              Cancel
            </Button>
            <Button onClick={handleCreateCategory} disabled={!newCategory.name.trim()}>
              Create Category
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Recurring Fixed Bills & Subscriptions Dialog */}
      <Dialog
        open={showRecurringDialog}
        onOpenChange={(open) => {
          setShowRecurringDialog(open);
          if (!open) resetRecurringForm();
        }}
      >
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <CalendarClock className="h-5 w-5 text-primary" />
              Recurring Fixed Bills & Subscriptions
            </DialogTitle>
            <DialogDescription>
              Register Rent, Electricity, Internet, Insurance, or SIPs so they automatically appear in your monthly Outstanding Bills checklist.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-5 py-2">
            {/* Add / Edit Recurring Bill Form */}
            <div className="p-4 rounded-lg border bg-muted/20 space-y-3">
              <div className="flex items-center justify-between">
                <h4 className="text-sm font-semibold">
                  {editingRecurringId ? 'Edit Recurring Bill' : 'Add New Recurring Bill'}
                </h4>
                {editingRecurringId && (
                  <Button type="button" size="sm" variant="ghost" onClick={resetRecurringForm}>
                    Cancel Edit
                  </Button>
                )}
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="rec-title" className="text-xs">Bill Title *</Label>
                  <Input
                    id="rec-title"
                    value={recurringForm.title}
                    onChange={(e) => setRecurringForm((prev) => ({ ...prev, title: e.target.value }))}
                    placeholder="e.g., House Rent, Fiber Internet, Term Insurance"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="rec-amount" className="text-xs">Amount ({currency}) *</Label>
                  <Input
                    id="rec-amount"
                    type="number"
                    step="0.01"
                    min="0"
                    value={recurringForm.amount}
                    onChange={(e) => setRecurringForm((prev) => ({ ...prev, amount: e.target.value }))}
                    placeholder="0.00"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="rec-due-day" className="text-xs">Due Day of Month (1-31)</Label>
                  <Input
                    id="rec-due-day"
                    type="number"
                    min="1"
                    max="31"
                    value={recurringForm.due_day}
                    onChange={(e) => setRecurringForm((prev) => ({ ...prev, due_day: e.target.value }))}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs">Frequency</Label>
                  <Select
                    value={recurringForm.frequency}
                    onValueChange={(val) =>
                      setRecurringForm((prev) => ({ ...prev, frequency: val as RecurringFrequency }))
                    }
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="monthly">Monthly</SelectItem>
                      <SelectItem value="quarterly">Quarterly (Every 3 Months)</SelectItem>
                      <SelectItem value="yearly">Yearly</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs">Operating Budget Category</Label>
                  <Select
                    value={recurringForm.category_id || '__none__'}
                    onValueChange={(val) =>
                      setRecurringForm((prev) => ({
                        ...prev,
                        category_id: val === '__none__' ? '' : val,
                      }))
                    }
                  >
                    <SelectTrigger>
                      <SelectValue placeholder="Auto-suggest category" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__none__">Auto-suggest category</SelectItem>
                      {categories.map((cat) => (
                        <SelectItem key={cat.id} value={cat.id}>
                          {cat.icon} {cat.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs">Default Payment Account (Optional)</Label>
                  <Select
                    value={recurringForm.account_id || '__none__'}
                    onValueChange={(val) =>
                      setRecurringForm((prev) => ({
                        ...prev,
                        account_id: val === '__none__' ? '' : val,
                      }))
                    }
                  >
                    <SelectTrigger>
                      <SelectValue placeholder="Any bank/cash account" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__none__">Any bank/cash account</SelectItem>
                      {accounts.map((acc) => (
                        <SelectItem key={acc.id} value={acc.id}>
                          {acc.account_name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <div className="flex items-center justify-between pt-1">
                <label className="flex items-center gap-2 text-xs cursor-pointer">
                  <Checkbox
                    checked={recurringForm.is_active}
                    onCheckedChange={(checked) =>
                      setRecurringForm((prev) => ({ ...prev, is_active: Boolean(checked) }))
                    }
                  />
                  <span>Active in monthly bills checklist</span>
                </label>

                <Button type="button" size="sm" onClick={handleSaveRecurringBill} disabled={savingRecurring}>
                  {savingRecurring && <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />}
                  {editingRecurringId ? 'Update Bill' : 'Add Recurring Bill'}
                </Button>
              </div>
            </div>

            {/* Existing Recurring Bills List */}
            <div className="space-y-2">
              <h4 className="text-sm font-semibold">Saved Recurring Bills ({recurringBills.length})</h4>
              {recurringBills.length === 0 ? (
                <p className="text-xs text-muted-foreground py-4 text-center border rounded-lg">
                  No recurring fixed bills added yet. Add Rent, Electricity, Internet, Insurance, or SIPs above.
                </p>
              ) : (
                <div className="space-y-2 max-h-[260px] overflow-y-auto pr-1">
                  {recurringBills.map((bill) => {
                    const cat = categories.find((c) => c.id === bill.category_id);
                    return (
                      <div
                        key={bill.id}
                        className={`flex items-center justify-between gap-3 p-3 rounded-lg border ${
                          bill.is_active ? 'bg-background' : 'bg-muted/40 opacity-70'
                        }`}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-medium text-sm">{bill.title}</span>
                            <Badge variant="outline" className="text-[10px] capitalize">
                              {bill.frequency}
                            </Badge>
                            {!bill.is_active && (
                              <Badge variant="secondary" className="text-[10px]">
                                Paused
                              </Badge>
                            )}
                          </div>
                          <p className="text-xs text-muted-foreground mt-0.5">
                            Due Day {bill.due_day} • {cat ? `${cat.icon} ${cat.name}` : 'Auto Category'}
                          </p>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <span className="font-semibold text-sm tabular-nums mr-2">
                            {formatCurrency(bill.amount, bill.currency)}
                          </span>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="h-7 px-2 text-xs"
                            onClick={() => handleToggleRecurringBill(bill)}
                          >
                            {bill.is_active ? 'Pause' : 'Resume'}
                          </Button>
                          <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            className="h-7 w-7"
                            onClick={() => handleOpenRecurringDialog(bill)}
                            title="Edit"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </Button>
                          <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            className="h-7 w-7 text-destructive"
                            onClick={() => handleDeleteRecurringBill(bill.id)}
                            title="Delete"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setShowRecurringDialog(false)}>
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
