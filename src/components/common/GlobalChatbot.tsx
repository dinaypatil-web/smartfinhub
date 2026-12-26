import { useState, useEffect, useRef } from 'react';
import { useLocation } from 'react-router-dom';
import { useHybridAuth } from '@/contexts/HybridAuthContext';
import { useToast } from '@/hooks/use-toast';
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription, SheetTrigger } from '@/components/ui/sheet';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Badge } from '@/components/ui/badge';
import { 
  Bot, Sparkles, Mic, MicOff, Send, X, Calendar, Loader2, Trash2, Volume2, Check
} from 'lucide-react';
import { transactionApi, accountApi, categoryApi, budgetApi, emiApi, interestRateApi, userCustomBankLinksApi } from '@/db/api';
import { 
  parseSmartChatbotCommand, 
  type SmartChatbotResult, 
  recordLearnedTransaction, 
  generateMissingFieldOptions, 
  type MissingOptionsConfig 
} from '@/services/aiService';
import { calculateMonthlyEMI, calculateFirstEMIDueDate } from '@/utils/emiCalculations';
import { getIncomeCategoryName } from '@/constants/incomeCategories';
import { cache } from '@/utils/cache';
import type { Account, ExpenseCategory } from '@/types/types';

interface ChatMessage {
  id: string;
  role: 'user' | 'model';
  content: string;
  isInteractive?: boolean;
}

interface DraftTransaction {
  transaction_type: 'income' | 'expense' | 'withdrawal' | 'transfer' | 'loan_payment' | 'credit_card_repayment' | 'interest_charge' | null;
  amount: number | null;
  from_account_id: string | null;
  to_account_id: string | null;
  category: string | null;
  income_category: 'salaries' | 'allowances' | 'family_income' | 'others' | null;
  description: string | null;
  transaction_date: string | null;
  is_emi: boolean | null;
  emi_months: number | null;
  bank_charges: number | null;
}

interface DraftAccount {
  account_type: 'cash' | 'bank' | 'credit_card' | 'pay_later' | 'loan' | null;
  creditor_type?: 'secured' | 'unsecured' | null;
  collateral_details?: string | null;
  account_name: string | null;
  balance: number | null;
  currency: string | null;
  country: string | null;
  institution_name: string | null;
  last_4_digits: string | null;
  credit_limit: number | null;
  loan_principal: number | null;
  loan_tenure_months: number | null;
  current_interest_rate: number | null;
  loan_start_date: string | null;
  due_date: number | null;
  statement_day: number | null;
  due_day: number | null;
  web_url: string | null;
  ios_app_url: string | null;
  android_app_url: string | null;
  institution_logo: string | null;
}

interface DraftBudget {
  month: number | null;
  year: number | null;
  budgeted_income: number | null;
  budgeted_expenses: number | null;
  category_budgets: Record<string, number> | null;
}

interface DraftEMI {
  principal: number | null;
  annual_rate: number | null;
  tenure_months: number | null;
}

// Inline helper for bank logos if needed
const getBankLogo = (bankName: string) => {
  const normalized = bankName.toLowerCase();
  if (normalized.includes('hdfc')) return 'https://logo.clearbit.com/hdfcbank.com';
  if (normalized.includes('icici')) return 'https://logo.clearbit.com/icicibank.com';
  if (normalized.includes('sbi') || normalized.includes('state bank')) return 'https://logo.clearbit.com/sbi.co.in';
  if (normalized.includes('chase')) return 'https://logo.clearbit.com/chase.com';
  if (normalized.includes('citi')) return 'https://logo.clearbit.com/citibank.com';
  if (normalized.includes('axis')) return 'https://logo.clearbit.com/axisbank.com';
  return '';
};

export default function GlobalChatbot() {
  const { user, profile } = useHybridAuth();
  const { toast } = useToast();
  const location = useLocation();
  const [open, setOpen] = useState(false);

  // Lists from DB
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [categories, setCategories] = useState<ExpenseCategory[]>([]);
  const [transactions, setTransactions] = useState<any[]>([]);

  // UI & Chat states
  const [currentIntent, setCurrentIntent] = useState<'transaction' | 'account' | 'budget' | 'financial_inquiry' | 'emi_calculator' | 'financial_analysis' | 'general_help'>('general_help');
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([
    {
      id: 'welcome',
      role: 'model',
      content: "Hello! I am your Smart AI Assistant. Ask me to record a transaction, manage an account, analyze budgets, or answer financial queries! E.g. \"Spent 500 on lunch using my cash pocket\"."
    }
  ]);

  const [inputValue, setInputValue] = useState('');
  const [isListening, setIsListening] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [streamingText, setStreamingText] = useState('');

  // Autocomplete suggestions
  const [suggestions, setSuggestions] = useState<{ text: string; type: 'reason' | 'account' }[]>([]);

  // Speech Recognition states
  const [recognitionSupported, setRecognitionSupported] = useState(false);
  const recognitionRef = useRef<any>(null);
  const chatEndRef = useRef<HTMLDivElement>(null);

  // Active drafts
  const [batchDrafts, setBatchDrafts] = useState<DraftTransaction[]>([]);
  const [draft, setDraft] = useState<DraftTransaction>({
    transaction_type: null,
    amount: null,
    from_account_id: null,
    to_account_id: null,
    category: null,
    income_category: null,
    description: null,
    transaction_date: null,
    is_emi: null,
    emi_months: null,
    bank_charges: null
  });

  const [draftAccount, setDraftAccount] = useState<DraftAccount>({
    account_type: null,
    account_name: null,
    balance: null,
    currency: 'INR',
    country: 'IN',
    institution_name: null,
    last_4_digits: null,
    credit_limit: null,
    loan_principal: null,
    loan_tenure_months: null,
    current_interest_rate: null,
    loan_start_date: null,
    due_date: null,
    statement_day: null,
    due_day: null,
    web_url: null,
    ios_app_url: null,
    android_app_url: null,
    institution_logo: null
  });

  const [draftBudget, setDraftBudget] = useState<DraftBudget>({
    month: null,
    year: null,
    budgeted_income: null,
    budgeted_expenses: null,
    category_budgets: null
  });

  const [missingFields, setMissingFields] = useState<string[]>([]);
  const [currentMissingOptions, setCurrentMissingOptions] = useState<MissingOptionsConfig | null>(null);

  // Exclude rendering on auth pages
  const isAuthPage = ['/login', '/register', '/reset-password', '/auth/callback', '/confirm-email'].includes(location.pathname);

  useEffect(() => {
    if (user?.id && open) {
      loadData();
    }
  }, [user?.id, open]);

  // Load accounts/transactions/categories context
  const loadData = async () => {
    if (!user) return;
    try {
      const [fetchedAccounts, fetchedCategories, fetchedTransactions] = await Promise.all([
        accountApi.getAccounts(user.id),
        categoryApi.getCategories(user.id),
        transactionApi.getTransactions(user.id)
      ]);
      setAccounts(fetchedAccounts);
      setCategories(fetchedCategories);
      setTransactions(fetchedTransactions);
    } catch (e) {
      console.error('Failed to load DB context for GlobalChatbot:', e);
    }
  };

  // Autocomplete Suggestions Effect
  useEffect(() => {
    if (!inputValue) {
      setSuggestions([]);
      return;
    }

    // 1. Check if user wrote "from" followed by partial account name
    const fromMatch = inputValue.match(/(?:^|\s)from\s+([a-zA-Z0-9\s]*)$/i);
    if (fromMatch) {
      const partial = fromMatch[1].toLowerCase();
      const accountSuggestions = accounts
        .filter(acc => acc.account_name.toLowerCase().includes(partial))
        .map(acc => ({ text: acc.account_name, type: 'account' as const }));
      setSuggestions(accountSuggestions);
      return;
    }

    // 2. Check if user wrote "for" or "on"
    const forMatch = inputValue.match(/(?:^|\s)(for|on)\s+([a-zA-Z0-9\s]*)$/i);
    if (forMatch) {
      const partial = forMatch[2].toLowerCase();
      const expenseTx = transactions.filter(t => t.transaction_type === 'expense');
      
      const frequencies: Record<string, number> = {};
      expenseTx.forEach(t => {
        const desc = t.description || t.category;
        if (desc) {
          frequencies[desc] = (frequencies[desc] || 0) + 1;
        }
      });

      const sortedDescriptions = Object.keys(frequencies)
        .sort((a, b) => frequencies[b] - frequencies[a]);

      let filtered = sortedDescriptions.filter(desc => 
        desc.toLowerCase().includes(partial)
      );

      // Fallback/enrich with categories
      if (filtered.length < 5) {
        categories.forEach(cat => {
          const name = cat.name;
          if (name && !filtered.includes(name) && name.toLowerCase().includes(partial)) {
            filtered.push(name);
          }
        });
      }

      const reasonSuggestions = filtered.slice(0, 6).map(desc => ({
        text: desc,
        type: 'reason' as const
      }));
      setSuggestions(reasonSuggestions);
      return;
    }

    setSuggestions([]);
  }, [inputValue, accounts, transactions, categories]);

  const handleSelectSuggestion = (suggestionText: string, type: 'reason' | 'account') => {
    if (type === 'reason') {
      const regex = /(.*?\b(for|on)\s+)(.*)$/i;
      const match = inputValue.match(regex);
      if (match) {
        setInputValue(match[1] + suggestionText + " ");
      } else {
        setInputValue(inputValue + " " + suggestionText + " ");
      }
    } else if (type === 'account') {
      const regex = /(.*?\bfrom\s+)(.*)$/i;
      const match = inputValue.match(regex);
      if (match) {
        setInputValue(match[1] + suggestionText + " ");
      } else {
        setInputValue(inputValue + " " + suggestionText + " ");
      }
    }
  };

  // Scroll to bottom
  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [chatMessages, streamingText, open]);

  // Speech Recognition Setup
  useEffect(() => {
    const SpeechRecognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (SpeechRecognition) {
      setRecognitionSupported(true);
      const rec = new SpeechRecognition();
      rec.continuous = false;
      rec.interimResults = false;
      rec.lang = 'en-IN';
      
      rec.onstart = () => {
        setIsListening(true);
      };
      rec.onerror = (event: any) => {
        console.error('Speech recognition error:', event.error);
        setIsListening(false);
        toast({
          title: 'Speech Recognition Error',
          description: `Failed to capture voice command: ${event.error}`,
          variant: 'destructive'
        });
      };
      rec.onend = () => {
        setIsListening(false);
      };
      rec.onresult = (event: any) => {
        const transcript = event.results[0][0].transcript;
        setInputValue(transcript);
        handleSendCommand(transcript);
      };
      recognitionRef.current = rec;
    }
  }, [accounts, categories]);

  const toggleListening = () => {
    if (!recognitionRef.current) return;
    if (isListening) {
      recognitionRef.current.stop();
    } else {
      setInputValue('');
      recognitionRef.current.start();
    }
  };

  // Validate missing fields helper
  const validateCurrentDraft = (intent: string, activeDraft: any): string[] => {
    const missing: string[] = [];
    if (intent === 'transaction') {
      const d = activeDraft as DraftTransaction;
      if (!d.transaction_type) missing.push('transaction_type');
      if (!d.amount || isNaN(Number(d.amount)) || Number(d.amount) <= 0) missing.push('amount');
      if (!d.description) missing.push('description');
      
      const type = d.transaction_type;
      if (type === 'expense') {
        if (!d.from_account_id) missing.push('from_account_id');
        if (!d.category) missing.push('category');
      } else if (type === 'income') {
        if (!d.to_account_id) missing.push('to_account_id');
        if (!d.income_category) missing.push('income_category');
      } else if (['transfer', 'withdrawal', 'loan_payment', 'credit_card_repayment'].includes(type || '')) {
        if (!d.from_account_id) missing.push('from_account_id');
        if (!d.to_account_id) missing.push('to_account_id');
      } else if (type === 'interest_charge') {
        if (!d.to_account_id) missing.push('to_account_id');
      }
    } else if (intent === 'account') {
      const d = activeDraft as DraftAccount;
      if (!d.account_type) missing.push('account_type');
      if (!d.account_name) missing.push('account_name');
      
      if (d.account_type === 'bank') {
        if (!d.institution_name) missing.push('institution_name');
      } else if (d.account_type === 'credit_card') {
        if (!d.institution_name) missing.push('institution_name');
        if (!d.credit_limit) missing.push('credit_limit');
        if (!d.statement_day) missing.push('statement_day');
        if (!d.due_day) missing.push('due_day');
      } else if (d.account_type === 'loan') {
        if (!d.institution_name) missing.push('institution_name');
        if (!d.loan_principal) missing.push('loan_principal');
        if (!d.loan_tenure_months) missing.push('loan_tenure_months');
        if (!d.current_interest_rate) missing.push('current_interest_rate');
        if (!d.loan_start_date) missing.push('loan_start_date');
        if (!d.due_date) missing.push('due_date');
      }
    } else if (intent === 'budget') {
      const d = activeDraft as DraftBudget;
      if (!d.month) missing.push('month');
      if (!d.year) missing.push('year');
      if (!d.budgeted_expenses && !d.category_budgets) {
        missing.push('budget_limit');
      }
    } else if (intent === 'emi_calculator') {
      const d = activeDraft as DraftEMI;
      if (!d.principal) missing.push('principal');
      if (!d.annual_rate) missing.push('annual_rate');
      if (!d.tenure_months) missing.push('tenure_months');
    }
    return missing;
  };

  // Command parser interaction
  const handleSendCommand = async (commandToSend?: string) => {
    const commandText = commandToSend || inputValue;
    if (!commandText.trim() || !user) return;

    setInputValue('');
    const userMsgId = Math.random().toString();
    setChatMessages(prev => [...prev, { id: userMsgId, role: 'user', content: commandText }]);
    setIsLoading(true);
    setStreamingText('');

    try {
      const today = new Date().toISOString().slice(0, 10);
      const chatHistory = chatMessages.slice(-6).map(m => ({ role: m.role, content: m.content }));
      let gatheredText = '';

      await parseSmartChatbotCommand(
        {
          command: commandText,
          accounts,
          categories,
          transactions,
          chatHistory,
          currentDate: today
        },
        (chunk) => {
          gatheredText += chunk;
          setStreamingText(gatheredText);
        },
        async (parsedResult: SmartChatbotResult) => {
          setIsLoading(false);
          setStreamingText('');
          
          let friendlyQuestion = parsedResult.clarificationQuestion;
          const botMsgId = Math.random().toString();
          setCurrentIntent(parsedResult.intent);
          
          const ext = parsedResult.extractedInfo;
          
          if (parsedResult.intent === 'transaction') {
            if (parsedResult.batchTransactions && parsedResult.batchTransactions.length > 0) {
              const defaultBankAcc = accounts.find(a => a.account_type === 'bank') || accounts.find(a => a.account_type === 'cash') || accounts[0];
              const defaultBankAccId = defaultBankAcc ? defaultBankAcc.id : null;
              const defaultCashAcc = accounts.find(a => a.account_type === 'cash') || accounts.find(a => a.account_type === 'bank') || accounts[0];
              const defaultCashAccId = defaultCashAcc ? defaultCashAcc.id : null;
              const defaultIncomeAcc = accounts.find(a => a.account_type === 'bank') || accounts[0];
              const defaultIncomeAccId = defaultIncomeAcc ? defaultIncomeAcc.id : null;
              const defaultExpenseCategory = categories[0]?.name || 'Others';

              const stagedBatch: DraftTransaction[] = parsedResult.batchTransactions
                .filter(item => ['income', 'expense', 'withdrawal', 'transfer'].includes(item.transaction_type))
                .map(item => {
                  const type = item.transaction_type as 'income' | 'expense' | 'withdrawal' | 'transfer';
                  const isIncome = type === 'income';
                  const isExpense = type === 'expense';
                  const isWithdrawal = type === 'withdrawal';
                  const isTransfer = type === 'transfer';

                  // Resolve from_account_id
                  let fromId: string | null = null;
                  if (!isIncome) {
                    const rawFrom = item.from_account_id || item.account_name;
                    if (rawFrom && accounts.some(a => a.id === rawFrom)) {
                      fromId = rawFrom;
                    } else if (rawFrom) {
                      const searchStr = rawFrom.toLowerCase();
                      const matched = accounts.find(a =>
                        a.account_name.toLowerCase().includes(searchStr) ||
                        searchStr.includes(a.account_name.toLowerCase())
                      );
                      if (matched) fromId = matched.id;
                    }
                    if (!fromId) fromId = defaultBankAccId;
                  }

                  // Resolve to_account_id
                  let toId: string | null = null;
                  if (!isExpense) {
                    const rawTo = item.to_account_id || (isIncome ? item.account_name : null);
                    if (rawTo && accounts.some(a => a.id === rawTo)) {
                      toId = rawTo;
                    } else if (rawTo) {
                      const searchStr = rawTo.toLowerCase();
                      const matched = accounts.find(a =>
                        a.account_name.toLowerCase().includes(searchStr) ||
                        searchStr.includes(a.account_name.toLowerCase())
                      );
                      if (matched) toId = matched.id;
                    }
                    if (!toId) toId = isWithdrawal ? defaultCashAccId : defaultIncomeAccId;
                  }

                  let finalCategory = isExpense ? item.category?.trim() : null;
                  if (isExpense && finalCategory) {
                    const matchedCat = categories.find(c =>
                      c.name.toLowerCase() === finalCategory!.toLowerCase() ||
                      c.name.toLowerCase().includes(finalCategory!.toLowerCase()) ||
                      finalCategory!.toLowerCase().includes(c.name.toLowerCase())
                    );
                    finalCategory = matchedCat ? matchedCat.name : finalCategory;
                  } else if (isExpense && !finalCategory) {
                    finalCategory = defaultExpenseCategory;
                  } else if (!isExpense) {
                    finalCategory = null;
                  }

                  const finalIncomeCategory = isIncome ? ((item.income_category as any) || 'others') : null;

                  return {
                    transaction_type: type,
                    amount: item.amount > 0 ? item.amount : null,
                    from_account_id: isIncome ? null : fromId,
                    to_account_id: isExpense ? null : toId,
                    category: isExpense ? (finalCategory || 'Others') : null,
                    income_category: isIncome ? (finalIncomeCategory || 'others') : null,
                    description: item.description?.trim() || (
                      isWithdrawal ? 'Cash Withdrawal' :
                      isTransfer ? 'Account Transfer' :
                      isIncome ? getIncomeCategoryName(finalIncomeCategory || 'others') :
                      (finalCategory || 'Expense')
                    ),
                    transaction_date: item.transaction_date || today,
                    is_emi: false,
                    emi_months: null,
                    bank_charges: null,
                  };
                });

              setBatchDrafts(stagedBatch);
              setDraft({
                transaction_type: null,
                amount: null,
                from_account_id: null,
                to_account_id: null,
                category: null,
                income_category: null,
                description: null,
                transaction_date: null,
                is_emi: null,
                emi_months: null,
                bank_charges: null
              });
              setMissingFields([]);
              setCurrentMissingOptions(null);

              setChatMessages(prev => [...prev, {
                id: botMsgId,
                role: 'model',
                content: friendlyQuestion,
                isInteractive: stagedBatch.length > 0
              }]);
            } else {
              setBatchDrafts([]);
              const updatedDraft: DraftTransaction = {
                transaction_type: ext.transaction_type || draft.transaction_type,
                amount: ext.amount || draft.amount,
                from_account_id: ext.from_account_id || draft.from_account_id,
                to_account_id: ext.to_account_id || draft.to_account_id,
                category: (ext.transaction_type === 'income' || ext.transaction_type === 'withdrawal' || ext.transaction_type === 'transfer')
                  ? null
                  : (ext.category || draft.category || categories[0]?.name || 'Others'),
                income_category: ext.income_category || draft.income_category,
                description: ext.description || draft.description,
                transaction_date: ext.transaction_date || draft.transaction_date || today,
                is_emi: ext.is_emi !== undefined && ext.is_emi !== null ? ext.is_emi : draft.is_emi,
                emi_months: ext.emi_months || draft.emi_months,
                bank_charges: ext.bank_charges !== undefined && ext.bank_charges !== null ? ext.bank_charges : draft.bank_charges,
              };
              
              const clientMissing = validateCurrentDraft('transaction', updatedDraft);
              setDraft(updatedDraft);
              setMissingFields(clientMissing);

              if (parsedResult.missingOptions) {
                setCurrentMissingOptions(parsedResult.missingOptions);
              } else if (clientMissing.length > 0) {
                const generated = generateMissingFieldOptions(clientMissing[0], updatedDraft, accounts, categories);
                setCurrentMissingOptions(generated);
              } else {
                setCurrentMissingOptions(null);
              }
              
              setChatMessages(prev => [...prev, {
                id: botMsgId,
                role: 'model',
                content: friendlyQuestion,
                isInteractive: clientMissing.length === 0
              }]);
            }
          } else if (parsedResult.intent === 'account') {
            setCurrentMissingOptions(null);
            const updatedAccount: DraftAccount = {
              account_type: ext.account_type || draftAccount.account_type,
              creditor_type: ext.creditor_type || draftAccount.creditor_type || null,
              collateral_details: ext.collateral_details || draftAccount.collateral_details || null,
              account_name: ext.account_name || draftAccount.account_name,
              balance: ext.balance !== undefined && ext.balance !== null ? ext.balance : draftAccount.balance,
              currency: ext.currency || draftAccount.currency || 'INR',
              country: ext.country || draftAccount.country,
              institution_name: ext.institution_name || draftAccount.institution_name,
              last_4_digits: ext.last_4_digits || draftAccount.last_4_digits,
              credit_limit: ext.credit_limit || draftAccount.credit_limit,
              loan_principal: ext.loan_principal || draftAccount.loan_principal,
              loan_tenure_months: ext.loan_tenure_months || draftAccount.loan_tenure_months,
              current_interest_rate: ext.current_interest_rate !== undefined && ext.current_interest_rate !== null ? ext.current_interest_rate : draftAccount.current_interest_rate,
              loan_start_date: ext.loan_start_date || draftAccount.loan_start_date,
              due_date: ext.due_date !== undefined && ext.due_date !== null ? ext.due_date : draftAccount.due_date,
              statement_day: ext.statement_day !== undefined && ext.statement_day !== null ? ext.statement_day : draftAccount.statement_day,
              due_day: ext.due_day !== undefined && ext.due_day !== null ? ext.due_day : draftAccount.due_day,
              web_url: ext.web_url || draftAccount.web_url,
              ios_app_url: ext.ios_app_url || draftAccount.ios_app_url,
              android_app_url: ext.android_app_url || draftAccount.android_app_url,
              institution_logo: ext.institution_logo || draftAccount.institution_logo,
            };
            
            const clientMissing = validateCurrentDraft('account', updatedAccount);
            setDraftAccount(updatedAccount);
            setMissingFields(clientMissing);
            
            setChatMessages(prev => [...prev, {
              id: botMsgId,
              role: 'model',
              content: friendlyQuestion,
              isInteractive: clientMissing.length === 0
            }]);
          } else if (parsedResult.intent === 'budget') {
            const updatedBudget: DraftBudget = {
              month: ext.month || draftBudget.month || (new Date().getMonth() + 1),
              year: ext.year || draftBudget.year || new Date().getFullYear(),
              budgeted_income: ext.budgeted_income || draftBudget.budgeted_income,
              budgeted_expenses: ext.budgeted_expenses || draftBudget.budgeted_expenses,
              category_budgets: ext.category_budgets || draftBudget.category_budgets,
            };
            
            const clientMissing = validateCurrentDraft('budget', updatedBudget);
            setDraftBudget(updatedBudget);
            setMissingFields(clientMissing);
            
            setChatMessages(prev => [...prev, {
              id: botMsgId,
              role: 'model',
              content: friendlyQuestion,
              isInteractive: clientMissing.length === 0
            }]);
          } else {
            // General support / financial inquiry
            setChatMessages(prev => [...prev, {
              id: botMsgId,
              role: 'model',
              content: friendlyQuestion
            }]);
          }
        },
        (error) => {
          setIsLoading(false);
          setStreamingText('');
          toast({
            title: 'Parsing Error',
            description: error,
            variant: 'destructive'
          });
        }
      );
    } catch (e) {
      setIsLoading(false);
      console.error(e);
    }
  };

  // Reset Drafts
  const handleResetDraft = () => {
    const confirmMessageIndex = chatMessages.findIndex(m => m.isInteractive);
    if (confirmMessageIndex !== -1) {
      const updatedMessages = [...chatMessages];
      updatedMessages[confirmMessageIndex] = {
        ...updatedMessages[confirmMessageIndex],
        isInteractive: false
      };
      setChatMessages(updatedMessages);
    }
    
    setDraft({
      transaction_type: null,
      amount: null,
      from_account_id: null,
      to_account_id: null,
      category: null,
      income_category: null,
      description: null,
      transaction_date: null,
      is_emi: null,
      emi_months: null,
      bank_charges: null
    });
    setBatchDrafts([]);
    
    setDraftAccount({
      account_type: null,
      account_name: null,
      balance: null,
      currency: 'INR',
      country: 'IN',
      institution_name: null,
      last_4_digits: null,
      credit_limit: null,
      loan_principal: null,
      loan_tenure_months: null,
      current_interest_rate: null,
      loan_start_date: null,
      due_date: null,
      statement_day: null,
      due_day: null,
      web_url: null,
      ios_app_url: null,
      android_app_url: null,
      institution_logo: null
    });

    setDraftBudget({
      month: null,
      year: null,
      budgeted_income: null,
      budgeted_expenses: null,
      category_budgets: null
    });
    
    setMissingFields([]);
    setCurrentMissingOptions(null);
    
    toast({
      title: 'Draft discarded',
      description: `The draft has been cleared.`
    });
  };

  const handleSelectMissingOption = (field: string, value: any, label: string) => {
    if (currentIntent === 'transaction') {
      const updatedDraft: DraftTransaction = {
        ...draft,
        [field]: value,
      };
      if (field === 'transaction_type') {
        if (value === 'expense') {
          updatedDraft.to_account_id = null;
          updatedDraft.income_category = null;
        } else if (value === 'income') {
          updatedDraft.from_account_id = null;
          updatedDraft.category = null;
        } else if (['transfer', 'withdrawal', 'loan_payment', 'credit_card_repayment'].includes(value)) {
          updatedDraft.category = null;
          updatedDraft.income_category = null;
        }
      }
      if (field === 'category' && updatedDraft.transaction_type === 'expense') {
        updatedDraft.income_category = null;
      }

      recordLearnedTransaction({
        transaction_type: updatedDraft.transaction_type,
        amount: updatedDraft.amount,
        from_account_id: updatedDraft.from_account_id,
        to_account_id: updatedDraft.to_account_id,
        category: updatedDraft.category,
        description: updatedDraft.description,
        transaction_date: updatedDraft.transaction_date,
      });

      const clientMissing = validateCurrentDraft('transaction', updatedDraft);
      setDraft(updatedDraft);
      setMissingFields(clientMissing);

      if (clientMissing.length === 0) {
        setCurrentMissingOptions(null);
        setChatMessages(prev => [
          ...prev,
          {
            id: Math.random().toString(),
            role: 'model',
            content: `Great! I've set the ${field.replace('_id', '').replace('_', ' ')} to "${label}". All details are complete! Would you like to confirm and save this transaction?`,
            isInteractive: true,
          }
        ]);
      } else {
        const nextOpts = generateMissingFieldOptions(clientMissing[0], updatedDraft, accounts, categories);
        setCurrentMissingOptions(nextOpts);
        setChatMessages(prev => [
          ...prev,
          {
            id: Math.random().toString(),
            role: 'model',
            content: `Updated ${field.replace('_id', '').replace('_', ' ')} to "${label}". Please select or provide the ${clientMissing[0].replace('_id', '').replace('_', ' ')}:`,
            isInteractive: false,
          }
        ]);
      }
    }
  };

  // Save Transaction
  const handleSaveTransaction = async () => {
    if (!user || validateCurrentDraft('transaction', draft).length > 0) return;
    
    // Hide interactive controls
    const updatedMessages = chatMessages.map(m => m.isInteractive ? { ...m, isInteractive: false } : m);
    setChatMessages(updatedMessages);
    setIsLoading(true);
    
    try {
      const transactionPayload = {
        user_id: user.id,
        transaction_type: draft.transaction_type!,
        from_account_id: draft.from_account_id,
        to_account_id: draft.to_account_id,
        amount: Number(draft.amount),
        currency: 'INR',
        category: draft.category,
        income_category: draft.income_category,
        description: draft.description || draft.category || getIncomeCategoryName(draft.income_category || 'others'),
        transaction_date: draft.transaction_date || new Date().toISOString().slice(0, 10)
      };

      recordLearnedTransaction({
        transaction_type: transactionPayload.transaction_type,
        amount: transactionPayload.amount,
        from_account_id: transactionPayload.from_account_id,
        to_account_id: transactionPayload.to_account_id,
        category: transactionPayload.category,
        description: transactionPayload.description,
        transaction_date: transactionPayload.transaction_date,
      });
      
      const newTx = await transactionApi.createTransaction(transactionPayload);

      if (draft.is_emi && draft.emi_months && draft.from_account_id) {
        const purchaseAmount = Number(draft.amount);
        const bankCharges = Number(draft.bank_charges || 0);
        const emiMonths = Number(draft.emi_months);
        const monthlyEMI = calculateMonthlyEMI(purchaseAmount, bankCharges, emiMonths);
        const totalAmount = purchaseAmount + bankCharges;

        const account = accounts.find(a => a.id === draft.from_account_id);
        const statementDay = account ? account.statement_day : null;

        const emiData = {
          user_id: user.id,
          account_id: draft.from_account_id,
          transaction_id: newTx.id,
          purchase_amount: purchaseAmount,
          bank_charges: bankCharges,
          total_amount: totalAmount,
          emi_months: emiMonths,
          monthly_emi: monthlyEMI,
          remaining_installments: emiMonths,
          start_date: transactionPayload.transaction_date,
          next_due_date: calculateFirstEMIDueDate(transactionPayload.transaction_date, statementDay),
          description: transactionPayload.description || `EMI for ${draft.category || 'purchase'}`,
          status: 'active' as const,
        };

        await emiApi.createEMI(emiData);
      }

      await loadData();
      setIsLoading(false);

      // Fetch post-transaction balances for all associated accounts
      let balanceInfo = '';
      const associatedIds = [draft.from_account_id, draft.to_account_id].filter(Boolean) as string[];
      if (associatedIds.length > 0) {
        try {
          const updatedAccs = await Promise.all(
            associatedIds.map(async id => {
              try {
                return await accountApi.getAccountById(id);
              } catch {
                return null;
              }
            })
          );
          const validAccs = updatedAccs.filter(Boolean) as Account[];
          if (validAccs.length > 0) {
            balanceInfo = '\n💳 ' + validAccs.map(acc => {
              const role = acc.id === draft.from_account_id ? 'Debited' : 'Credited';
              return `${acc.account_name} (${role}): Balance after posting: ₹${Number(acc.balance).toLocaleString('en-IN', { minimumFractionDigits: 2 })}`;
            }).join(' | ');
          }
        } catch (err) {
          console.error('Failed to fetch updated account balances:', err);
        }
      }

      toast({
        title: 'Transaction Saved Successfully!',
        description: `Transaction 1 of 1 posted successfully. Recorded ${draft.transaction_type} of ₹${draft.amount}.${balanceInfo ? ` ${balanceInfo.replace('\n', '')}` : ''}`,
      });

      setChatMessages(prev => [...prev, {
        id: Math.random().toString(),
        role: 'model',
        content: `🎉 Transaction 1 of 1 posted successfully!\n• Type: ${draft.transaction_type?.toUpperCase()} | Amount: ₹${Number(draft.amount).toLocaleString('en-IN')} | Description: "${transactionPayload.description}"${balanceInfo}\n\nWhat else can I help you with?`
      }]);

      if (batchDrafts.length > 1) {
        const remaining = batchDrafts.slice(1);
        setBatchDrafts(remaining);
        setDraft(remaining[0]);
        toast({
          title: 'Transaction Saved!',
          description: `Loaded transaction 1 of ${remaining.length} remaining in batch for review.`,
        });
      } else {
        setBatchDrafts([]);
        setDraft({
          transaction_type: null,
          amount: null,
          from_account_id: null,
          to_account_id: null,
          category: null,
          income_category: null,
          description: null,
          transaction_date: null,
          is_emi: null,
          emi_months: null,
          bank_charges: null
        });
        setMissingFields([]);
      }
    } catch (e) {
      setIsLoading(false);
      toast({
        title: 'Failed to Save Transaction',
        description: e instanceof Error ? e.message : 'Database error',
        variant: 'destructive'
      });
    }
  };

  // Save Batch Transactions sequentially
  const handleSaveBatchTransactions = async () => {
    if (!user || batchDrafts.length === 0) return;

    // Validate batch items: types and required accounts & categories
    for (let i = 0; i < batchDrafts.length; i++) {
      const item = batchDrafts[i];
      if (!item.amount || item.amount <= 0) {
        toast({
          title: `Validation Error in #${i + 1}`,
          description: `Transaction #${i + 1} has an invalid or missing amount.`,
          variant: 'destructive'
        });
        return;
      }
      if (item.transaction_type === 'income') {
        if (!item.to_account_id) {
          toast({
            title: `Account missing in #${i + 1}`,
            description: `Please select an account for transaction #${i + 1}.`,
            variant: 'destructive'
          });
          return;
        }
        if (!item.income_category) {
          toast({
            title: `Category missing in #${i + 1}`,
            description: `Income category cannot remain blank for transaction #${i + 1}.`,
            variant: 'destructive'
          });
          return;
        }
      } else if (item.transaction_type === 'expense') {
        if (!item.from_account_id) {
          toast({
            title: `Account missing in #${i + 1}`,
            description: `Please select an account for transaction #${i + 1}.`,
            variant: 'destructive'
          });
          return;
        }
        if (!item.category?.trim()) {
          toast({
            title: `Category missing in #${i + 1}`,
            description: `Expense category cannot remain blank for transaction #${i + 1}.`,
            variant: 'destructive'
          });
          return;
        }
      } else if (item.transaction_type === 'withdrawal' || item.transaction_type === 'transfer') {
        if (!item.from_account_id || !item.to_account_id) {
          toast({
            title: `Account missing in #${i + 1}`,
            description: `Transaction #${i + 1} (${item.transaction_type}) requires both source and destination accounts.`,
            variant: 'destructive'
          });
          return;
        }
      } else {
        toast({
          title: `Batch Error in #${i + 1}`,
          description: `Unsupported transaction type '${item.transaction_type}' in batch.`,
          variant: 'destructive'
        });
        return;
      }
    }

    const updatedMessages = chatMessages.map(m => m.isInteractive ? { ...m, isInteractive: false } : m);
    setChatMessages(updatedMessages);
    setIsLoading(true);

    const total = batchDrafts.length;
    const progressReports: string[] = [];

    try {
      for (let idx = 0; idx < total; idx++) {
        const item = batchDrafts[idx];
        const isIncome = item.transaction_type === 'income';
        const isExpense = item.transaction_type === 'expense';
        const isWth = item.transaction_type === 'withdrawal';
        const isTrf = item.transaction_type === 'transfer';

        const payload = {
          user_id: user.id,
          transaction_type: item.transaction_type!,
          from_account_id: isIncome ? null : item.from_account_id,
          to_account_id: isExpense ? null : item.to_account_id,
          amount: Number(item.amount),
          currency: 'INR',
          category: isExpense ? (item.category || 'Others') : null,
          income_category: isIncome ? (item.income_category || 'others') : null,
          description: item.description?.trim() || (
            isWth ? 'Cash Withdrawal' :
            isTrf ? 'Account Transfer' :
            isIncome ? getIncomeCategoryName(item.income_category || 'others') :
            (item.category || 'Expense')
          ),
          transaction_date: item.transaction_date || new Date().toISOString().slice(0, 10),
        };

        recordLearnedTransaction({
          transaction_type: payload.transaction_type,
          amount: payload.amount,
          from_account_id: payload.from_account_id,
          to_account_id: payload.to_account_id,
          category: payload.category,
          description: payload.description,
          transaction_date: payload.transaction_date,
        });

        await transactionApi.createTransaction(payload);

        // Fetch updated account balances after posting
        let postBalanceText = '';
        const itemAccIds = [item.from_account_id, item.to_account_id].filter(Boolean) as string[];
        if (itemAccIds.length > 0) {
          try {
            const updatedAccs = await Promise.all(
              itemAccIds.map(async id => {
                try {
                  return await accountApi.getAccountById(id);
                } catch {
                  return null;
                }
              })
            );
            const validAccs = updatedAccs.filter(Boolean) as Account[];
            if (validAccs.length > 0) {
              postBalanceText = '\n💳 ' + validAccs.map(acc => {
                const role = acc.id === item.from_account_id ? 'Debited' : 'Credited';
                return `${acc.account_name} (${role}): Balance after posting: ₹${Number(acc.balance).toLocaleString('en-IN', { minimumFractionDigits: 2 })}`;
              }).join(' | ');
            }
          } catch (err) {
            console.error('Failed to fetch updated account balances:', err);
          }
        }

        const report = `✅ Transaction ${idx + 1} of ${total} posted successfully!\n• Type: ${payload.transaction_type.toUpperCase()} | Amount: ₹${payload.amount.toLocaleString('en-IN')} | Description: "${payload.description}"${postBalanceText}`;
        progressReports.push(report);
      }

      await loadData();
      cache.clearPattern('dashboard-');
      setIsLoading(false);

      toast({
        title: 'Batch Posting Completed!',
        description: `Successfully posted ${total} of ${total} transactions.`,
      });

      const fullSummary = `🎉 **Batch Posting Complete!**\n\nAll ${total} transactions have been successfully posted:\n\n` + progressReports.join('\n\n---\n\n');

      setChatMessages(prev => [
        ...prev,
        {
          id: Math.random().toString(),
          role: 'model',
          content: fullSummary
        }
      ]);

      setBatchDrafts([]);
      setMissingFields([]);
    } catch (e) {
      setIsLoading(false);
      console.error(e);
      toast({
        title: 'Batch Posting Error',
        description: e instanceof Error ? e.message : 'Database error while saving batch',
        variant: 'destructive'
      });
    }
  };

  // Save Account
  const handleSaveAccount = async () => {
    if (!user || validateCurrentDraft('account', draftAccount).length > 0) return;
    
    const updatedMessages = chatMessages.map(m => m.isInteractive ? { ...m, isInteractive: false } : m);
    setChatMessages(updatedMessages);
    setIsLoading(true);
    
    try {
      const accountPayload = {
        user_id: user.id,
        account_name: draftAccount.account_name!,
        account_type: draftAccount.account_type!,
        balance: Number(draftAccount.balance || 0),
        currency: draftAccount.currency || 'INR',
        country: draftAccount.country || 'IN',
        institution_name: draftAccount.account_type === 'cash' ? 'Cash' : (draftAccount.institution_name || draftAccount.account_name!),
        institution_logo: draftAccount.account_type === 'cash' ? null : (draftAccount.institution_logo || getBankLogo(draftAccount.institution_name || draftAccount.account_name!)),
        last_4_digits: draftAccount.last_4_digits || null,
        credit_limit: draftAccount.credit_limit || null,
        loan_principal: draftAccount.loan_principal || null,
        loan_tenure_months: draftAccount.loan_tenure_months || null,
        loan_start_date: draftAccount.account_type === 'loan' ? draftAccount.loan_start_date : null,
        current_interest_rate: draftAccount.current_interest_rate || null,
        due_date:
          draftAccount.account_type === 'loan' || draftAccount.account_type === 'pay_later'
            ? (draftAccount.due_date ? Number(draftAccount.due_date) : null)
            : null,
        creditor_type:
          draftAccount.account_type === 'pay_later' || draftAccount.account_type === 'loan'
            ? (draftAccount.creditor_type || 'unsecured')
            : null,
        collateral_details:
          (draftAccount.account_type === 'pay_later' || draftAccount.account_type === 'loan') &&
          draftAccount.creditor_type === 'secured'
            ? (draftAccount.collateral_details || null)
            : null,
        statement_day: draftAccount.account_type === 'credit_card' ? (draftAccount.statement_day ? Number(draftAccount.statement_day) : null) : null,
        due_day: draftAccount.account_type === 'credit_card' ? (draftAccount.due_day ? Number(draftAccount.due_day) : null) : null
      };
      
      const newAccount = await accountApi.createAccount(accountPayload as any);
      
      if (draftAccount.account_type === 'loan' && draftAccount.current_interest_rate && draftAccount.loan_start_date) {
        await interestRateApi.addInterestRate({
          account_id: newAccount.id,
          interest_rate: Number(draftAccount.current_interest_rate),
          effective_date: draftAccount.loan_start_date,
        });
      }

      const hasCustomLinks = !!(draftAccount.web_url || draftAccount.ios_app_url || draftAccount.android_app_url);
      if (draftAccount.account_type !== 'cash' && hasCustomLinks && newAccount) {
        await userCustomBankLinksApi.createCustomBankLink({
          user_id: user.id,
          account_id: newAccount.id,
          bank_name: draftAccount.institution_name || draftAccount.account_name!,
          web_url: draftAccount.web_url || null,
          ios_app_url: draftAccount.ios_app_url || null,
          android_app_url: draftAccount.android_app_url || null,
          notes: 'Created via AI Chatbot'
        });
      }
      
      await loadData();
      setIsLoading(false);
      toast({
        title: 'Account Created Successfully!',
        description: `Created account "${draftAccount.account_name}".`,
      });
      
      setChatMessages(prev => [...prev, {
        id: Math.random().toString(),
        role: 'model',
        content: `🎉 Account created! Added "${draftAccount.account_name}" (${draftAccount.account_type}) with a starting balance of ₹${Number(draftAccount.balance || 0).toLocaleString('en-IN')}. What's next?`
      }]);
      
      setDraftAccount({
        account_type: null,
        account_name: null,
        balance: null,
        currency: 'INR',
        country: 'IN',
        institution_name: null,
        last_4_digits: null,
        credit_limit: null,
        loan_principal: null,
        loan_tenure_months: null,
        current_interest_rate: null,
        loan_start_date: null,
        due_date: null,
        statement_day: null,
        due_day: null,
        web_url: null,
        ios_app_url: null,
        android_app_url: null,
        institution_logo: null
      });
      setMissingFields([]);
    } catch (e) {
      setIsLoading(false);
      toast({
        title: 'Failed to Create Account',
        description: e instanceof Error ? e.message : 'Database error',
        variant: 'destructive'
      });
    }
  };

  // Save Budget
  const handleSaveBudget = async () => {
    if (!user || validateCurrentDraft('budget', draftBudget).length > 0) return;
    
    const updatedMessages = chatMessages.map(m => m.isInteractive ? { ...m, isInteractive: false } : m);
    setChatMessages(updatedMessages);
    setIsLoading(true);
    
    try {
      const budgetPayload = {
        user_id: user.id,
        month: Number(draftBudget.month!),
        year: Number(draftBudget.year!),
        budgeted_income: Number(draftBudget.budgeted_income || 0),
        budgeted_expenses: Number(draftBudget.budgeted_expenses || 0),
        category_budgets: draftBudget.category_budgets || {},
        income_category_budgets: { salaries: 0, allowances: 0, family_income: 0, others: 0 },
        currency: profile?.default_currency || 'INR'
      };
      
      await budgetApi.createOrUpdateBudget(budgetPayload);
      await loadData();
      setIsLoading(false);
      
      const monthNames = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
      const monthName = monthNames[draftBudget.month! - 1];
      
      toast({
        title: 'Budget Saved Successfully!',
        description: `Configured budget limits for ${monthName} ${draftBudget.year}.`,
      });

      setChatMessages(prev => [...prev, {
        id: Math.random().toString(),
        role: 'model',
        content: `🎉 Budget limits set! Configured overall budget limit of ₹${Number(draftBudget.budgeted_expenses || 0).toLocaleString('en-IN')} for ${monthName} ${draftBudget.year}. What next?`
      }]);

      setDraftBudget({
        month: null,
        year: null,
        budgeted_income: null,
        budgeted_expenses: null,
        category_budgets: null
      });
      setMissingFields([]);
    } catch (e) {
      setIsLoading(false);
      toast({
        title: 'Failed to Save Budget',
        description: e instanceof Error ? e.message : 'Database error',
        variant: 'destructive'
      });
    }
  };

  const getAccountName = (accountId: string | null) => {
    if (!accountId) return '';
    const acc = accounts.find(a => a.id === accountId);
    return acc ? acc.account_name : '';
  };

  // If user is not logged in or it is an auth page, don't show the chatbot launcher
  if (!user || isAuthPage) return null;

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      {/* Floating launcher trigger */}
      <SheetTrigger asChild>
        <Button
          size="lg"
          className="fixed bottom-6 right-6 z-50 h-14 w-14 rounded-full bg-gradient-to-tr from-teal-400 via-primary to-indigo-600 hover:from-teal-500 hover:to-indigo-750 text-white shadow-[0_4px_20px_rgba(20,184,166,0.3)] hover:shadow-[0_8px_30px_rgba(20,184,166,0.5)] flex items-center justify-center border-none p-0 group relative overflow-hidden transition-all duration-300 hover:scale-110 active:scale-95"
          title="Smart AI Assistant"
        >
          {/* Subtle spinning outer aura */}
          <span className="absolute inset-0 bg-gradient-to-tr from-transparent via-white/10 to-transparent rotate-0 group-hover:rotate-180 transition-transform duration-1000"></span>
          <span className="absolute inset-0 bg-white/10 opacity-0 group-hover:opacity-100 transition-opacity duration-300 rounded-full animate-ping pointer-events-none"></span>
          <div className="relative z-10 flex items-center justify-center">
            <Bot className="h-6 w-6 text-white drop-shadow-[0_2px_5px_rgba(0,0,0,0.2)]" />
            <Sparkles className="h-3.5 w-3.5 absolute -top-1.5 -right-1.5 text-yellow-300 animate-pulse" />
          </div>
        </Button>
      </SheetTrigger>

      <SheetContent 
        side="right" 
        className="sm:max-w-[460px] w-full p-0 flex flex-col h-full bg-slate-900/90 dark:bg-slate-950/90 backdrop-blur-xl border-l border-white/10 shadow-[0_0_50px_rgba(0,0,0,0.6)] text-slate-100 animate-in slide-in-from-right duration-300"
      >
        {/* Sleek Gradient Header */}
        <SheetHeader className="p-5 border-b border-white/10 bg-gradient-to-r from-teal-950/40 via-slate-900/30 to-indigo-950/40 shrink-0 relative overflow-hidden">
          {/* Background glowing orb */}
          <div className="absolute -left-16 -top-16 w-36 h-36 bg-teal-500/10 rounded-full blur-3xl pointer-events-none"></div>
          <div className="absolute -right-16 -bottom-16 w-36 h-36 bg-indigo-500/10 rounded-full blur-3xl pointer-events-none"></div>
          
          <div className="flex items-center gap-3 relative z-10">
            <div className="bg-gradient-to-tr from-teal-400 to-indigo-500 p-2 rounded-xl text-white shadow-lg shadow-teal-500/10 border border-white/10">
              <Bot className="h-5 w-5 text-white" />
            </div>
            <div>
              <SheetTitle className="text-base font-black tracking-tight bg-gradient-to-r from-teal-400 via-emerald-300 to-indigo-400 bg-clip-text text-transparent">
                Smart AI Chatbot
              </SheetTitle>
              <SheetDescription className="text-[11px] text-slate-400 mt-0.5">
                Financial assistant • Operates on voice or text
              </SheetDescription>
            </div>
          </div>
        </SheetHeader>

        {/* 1. DIGITAL INVOICE RECEIPT PREVIEW (BATCH OR SINGLE) */}
        {currentIntent === 'transaction' && batchDrafts.length > 0 ? (
          <div className="mx-5 mt-4 p-4 bg-slate-950/80 border border-teal-500/30 rounded-2xl text-[11px] space-y-3 shrink-0 animate-in slide-in-from-top-3 duration-300 shadow-xl relative overflow-hidden">
            <div className="absolute top-0 inset-x-0 h-1 bg-gradient-to-r from-teal-400 via-emerald-400 to-indigo-500"></div>
            
            <div className="flex justify-between items-center">
              <span className="font-bold text-slate-300 uppercase tracking-widest text-[9px] flex items-center gap-1.5 font-mono">
                <Calendar className="h-3.5 w-3.5 text-teal-400" /> BATCH TRANSACTION DRAFT
              </span>
              <Badge className="bg-teal-500/20 text-teal-300 border border-teal-500/30 text-[9px] font-bold px-2 py-0.5 rounded-full">
                {batchDrafts.length} Transactions
              </Badge>
            </div>

            <div className="border-t border-dashed border-slate-800 my-2"></div>

            <div className="grid grid-cols-2 gap-2">
              <div className="p-2 rounded-xl bg-red-950/20 border border-red-500/20 text-center">
                <span className="text-[9px] text-red-400 font-semibold uppercase">Total Expenses</span>
                <div className="text-sm font-black font-mono text-red-400 mt-0.5">
                  ₹{batchDrafts.filter(b => b.transaction_type === 'expense').reduce((sum, b) => sum + Number(b.amount || 0), 0).toLocaleString('en-IN')}
                </div>
              </div>
              <div className="p-2 rounded-xl bg-emerald-950/20 border border-emerald-500/20 text-center">
                <span className="text-[9px] text-emerald-400 font-semibold uppercase">Total Income</span>
                <div className="text-sm font-black font-mono text-emerald-400 mt-0.5">
                  ₹{batchDrafts.filter(b => b.transaction_type === 'income').reduce((sum, b) => sum + Number(b.amount || 0), 0).toLocaleString('en-IN')}
                </div>
              </div>
            </div>

            <p className="text-slate-400 text-[10px] text-center pt-1 font-medium">
              Only income/expenses allowed. Click <strong>Submit & Post All</strong> in the chat to save.
            </p>
          </div>
        ) : currentIntent === 'transaction' && draft.transaction_type ? (
          <div className="mx-5 mt-4 p-4 bg-slate-950/60 border border-white/5 rounded-2xl text-[11px] space-y-3 shrink-0 animate-in slide-in-from-top-3 duration-300 shadow-xl relative overflow-hidden">
            {/* Top color tag */}
            <div className="absolute top-0 inset-x-0 h-1 bg-gradient-to-r from-teal-500 via-primary to-indigo-500 opacity-80"></div>
            
            <div className="flex justify-between items-center">
              <span className="font-bold text-slate-400 uppercase tracking-widest text-[9px] flex items-center gap-1.5 font-mono">
                <Calendar className="h-3.5 w-3.5 text-teal-400" /> DIGITAL RECEIPT
              </span>
              <Badge className="bg-teal-500/10 text-teal-300 border border-teal-500/20 text-[9px] capitalize font-bold px-2 py-0.5 rounded-full">
                {draft.transaction_type.replace('_', ' ')}
              </Badge>
            </div>
            
            <div className="border-t border-dashed border-slate-800 my-2"></div>
            
            <div className="flex flex-col items-center justify-center py-2.5 bg-slate-900/60 rounded-xl border border-white/5">
              <span className="text-[9px] text-slate-400 font-semibold uppercase tracking-wider">Amount Due / Recorded</span>
              <div className="text-2xl font-black font-mono text-teal-400 tracking-tight mt-0.5">
                ₹{draft.amount ? Number(draft.amount).toLocaleString('en-IN', { minimumFractionDigits: 2 }) : '0.00'}
              </div>
            </div>
            
            <div className="space-y-1.5 pt-1 text-slate-300">
              <div className="flex justify-between">
                <span className="text-slate-450">Category:</span>
                <strong className="text-white font-semibold">
                  📁 {draft.category || (draft.income_category ? getIncomeCategoryName(draft.income_category) : null) || 'Unspecified'}
                </strong>
              </div>
              {draft.from_account_id && (
                <div className="flex justify-between">
                  <span className="text-slate-450">Paid From:</span>
                  <strong className="text-white font-semibold truncate max-w-[190px]">
                    💳 {getAccountName(draft.from_account_id)}
                  </strong>
                </div>
              )}
              {draft.to_account_id && (
                <div className="flex justify-between">
                  <span className="text-slate-450">Received In:</span>
                  <strong className="text-white font-semibold truncate max-w-[190px]">
                    🏦 {getAccountName(draft.to_account_id)}
                  </strong>
                </div>
              )}
              <div className="flex justify-between">
                <span className="text-slate-450">Description:</span>
                <strong className="text-white font-semibold truncate max-w-[190px] italic">
                  "{draft.description || 'N/A'}"
                </strong>
              </div>
            </div>
          </div>
        ) : null}

        {/* 2. VIRTUAL BANK PASSBOOK CARD PREVIEW */}
        {currentIntent === 'account' && draftAccount.account_type && (
          <div className="mx-5 mt-4 p-4.5 bg-gradient-to-br from-slate-900 via-indigo-950 to-slate-900 border border-white/10 rounded-2xl text-[11px] space-y-4 shrink-0 animate-in slide-in-from-top-3 duration-300 shadow-2xl relative overflow-hidden aspect-[1.7/1] flex flex-col justify-between">
            {/* Glowing orb in the card background */}
            <div className="absolute -right-8 -top-8 w-24 h-24 bg-primary/20 rounded-full blur-2xl pointer-events-none"></div>
            
            <div className="flex justify-between items-start">
              <div>
                <span className="text-[8px] uppercase tracking-widest text-indigo-300 font-bold">VIRTUAL CARD PASSBOOK</span>
                <h3 className="text-sm font-black text-white mt-0.5 tracking-wide truncate max-w-[200px]">
                  {draftAccount.account_name || 'New Account'}
                </h3>
                <p className="text-[9px] text-indigo-200/70">{draftAccount.institution_name || 'SmartFinHub Bank'}</p>
              </div>
              <div className="bg-white/10 border border-white/10 px-2 py-1 rounded-xl text-base shadow-inner">
                {draftAccount.account_type === 'credit_card' ? '💳' : draftAccount.account_type === 'loan' ? '📈' : draftAccount.account_type === 'cash' ? '💵' : '🏦'}
              </div>
            </div>

            {/* Simulating card microchip */}
            <div className="h-5 w-7 rounded bg-gradient-to-br from-amber-400 to-yellow-600 opacity-90 shadow-md relative overflow-hidden border border-amber-300/20">
              <div className="absolute inset-y-0 left-1/3 w-px bg-amber-950/20"></div>
              <div className="absolute inset-y-0 left-2/3 w-px bg-amber-950/20"></div>
              <div className="absolute inset-x-0 top-1/2 h-px bg-amber-950/20"></div>
            </div>

            <div className="flex justify-between items-end">
              <div>
                <span className="text-[8px] text-indigo-300 block uppercase font-bold tracking-wider">
                  {draftAccount.account_type === 'credit_card' ? 'Credit Limit' : draftAccount.account_type === 'loan' ? 'Principal Amount' : 'Initial Balance'}
                </span>
                <span className="text-lg font-mono font-extrabold text-white tracking-tight">
                  ₹{draftAccount.account_type === 'credit_card' 
                    ? (draftAccount.credit_limit || 0).toLocaleString('en-IN') 
                    : draftAccount.account_type === 'loan'
                      ? (draftAccount.loan_principal || 0).toLocaleString('en-IN') 
                      : (draftAccount.balance || 0).toLocaleString('en-IN')}
                </span>
              </div>
              <div className="text-right font-mono text-xs tracking-widest text-white/90 font-semibold">
                {draftAccount.last_4_digits ? `•••• ${draftAccount.last_4_digits}` : '•••• 8888'}
              </div>
            </div>
          </div>
        )}

        {/* Main Conversation Log */}
        <ScrollArea className="flex-grow px-5 py-4 h-[calc(100vh-250px)] overflow-y-auto">
          <div className="space-y-4 pb-4">
            {chatMessages.map(msg => (
              <div
                key={msg.id}
                className={`flex gap-3 max-w-[88%] ${msg.role === 'user' ? 'ml-auto flex-row-reverse' : 'mr-auto'} animate-in fade-in slide-in-from-bottom-1 duration-200`}
              >
                {/* Avatar with Glow Ring */}
                <div
                  className={`h-7 w-7 rounded-lg flex items-center justify-center text-[10px] font-bold shrink-0 shadow-md ${
                    msg.role === 'user' 
                      ? 'bg-primary text-primary-foreground border border-white/10' 
                      : 'bg-gradient-to-tr from-teal-400 to-indigo-600 text-white border border-white/10'
                  }`}
                >
                  {msg.role === 'user' ? 'U' : <Sparkles className="h-3.5 w-3.5 text-white" />}
                </div>

                <div className="space-y-2 flex-grow">
                  {/* Chat bubble content */}
                  <div
                    className={`px-3.5 py-2.5 rounded-2xl text-[11px] leading-relaxed shadow-md whitespace-pre-wrap transition-all duration-200 ${
                      msg.role === 'user'
                        ? 'bg-gradient-to-tr from-teal-400 via-primary to-indigo-600 text-white rounded-tr-none font-semibold shadow-primary/10'
                        : 'bg-slate-800/80 border border-slate-700/50 text-slate-100 rounded-tl-none backdrop-blur-sm'
                    }`}
                  >
                    {msg.content}
                  </div>

                  {msg.isInteractive && (
                    <div className="bg-slate-950/80 border border-teal-500/20 rounded-xl p-3 flex flex-col gap-2.5 animate-in slide-in-from-bottom-2 duration-300 shadow-lg">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <span className="h-2 w-2 rounded-full bg-teal-400 animate-pulse"></span>
                          <span className="text-[10px] text-slate-300 font-semibold tracking-wide">
                            {batchDrafts.length > 0 ? `BATCH POSTING REVIEW (${batchDrafts.length} TRANSACTIONS)` : 'CONFIRM DRAFT INFORMATION'}
                          </span>
                        </div>
                        {batchDrafts.length > 0 && (
                          <Badge variant="outline" className="text-[9px] border-teal-500/30 text-teal-300">
                            Income / Expenses Only
                          </Badge>
                        )}
                      </div>

                      {missingFields.length > 0 && (
                        <div className="text-[10px] text-amber-400 bg-amber-500/10 px-2.5 py-1.5 rounded-lg border border-amber-500/20">
                          Missing required details: {missingFields.map(f => f.replace(/_/g, ' ')).join(', ')}
                        </div>
                      )}

                      {batchDrafts.length > 0 && (
                        <div className="max-h-48 overflow-y-auto space-y-1.5 my-1 pr-1">
                          {batchDrafts.map((item, idx) => {
                            const isExpense = item.transaction_type === 'expense';
                            const isIncome = item.transaction_type === 'income';
                            const isWithdrawal = item.transaction_type === 'withdrawal';
                            const isTransfer = item.transaction_type === 'transfer';

                            return (
                              <div key={idx} className="bg-slate-900/80 border border-white/5 rounded-lg p-2 text-[10px] space-y-1">
                                <div className="flex justify-between items-center font-bold">
                                  <span className="text-teal-400">#{idx + 1} of {batchDrafts.length}</span>
                                  <Badge className={
                                    isExpense ? 'bg-red-500/20 text-red-300 text-[9px] py-0 px-1.5' :
                                    isIncome ? 'bg-emerald-500/20 text-emerald-300 text-[9px] py-0 px-1.5' :
                                    isWithdrawal ? 'bg-amber-500/20 text-amber-300 text-[9px] py-0 px-1.5' :
                                    'bg-sky-500/20 text-sky-300 text-[9px] py-0 px-1.5'
                                  }>
                                    {item.transaction_type?.toUpperCase()} • ₹{Number(item.amount || 0).toLocaleString('en-IN')}
                                  </Badge>
                                </div>
                                <div className="flex justify-between text-slate-300">
                                  {isWithdrawal ? (
                                    <>
                                      <span>From: <strong className="text-white">{getAccountName(item.from_account_id) || 'Bank'}</strong></span>
                                      <span>To Cash: <strong className="text-white">{getAccountName(item.to_account_id) || 'Cash Wallet'}</strong></span>
                                    </>
                                  ) : isTransfer ? (
                                    <>
                                      <span>From: <strong className="text-white">{getAccountName(item.from_account_id) || 'Account'}</strong></span>
                                      <span>To: <strong className="text-white">{getAccountName(item.to_account_id) || 'Account'}</strong></span>
                                    </>
                                  ) : isIncome ? (
                                    <>
                                      <span>Category: <strong className="text-white">{getIncomeCategoryName(item.income_category || 'others')}</strong></span>
                                      <span>Account: <strong className="text-white">{getAccountName(item.to_account_id) || 'Default'}</strong></span>
                                    </>
                                  ) : (
                                    <>
                                      <span>Category: <strong className="text-white">{item.category || 'Others'}</strong></span>
                                      <span>Account: <strong className="text-white">{getAccountName(item.from_account_id) || 'Default'}</strong></span>
                                    </>
                                  )}
                                </div>
                                {item.description && (
                                  <p className="text-slate-400 italic truncate">"{item.description}"</p>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}

                      <div className="flex gap-2 w-full">
                        <Button
                          variant="ghost"
                          size="sm"
                          className="text-[10px] h-7 flex-1 rounded-lg border border-red-500/20 hover:bg-red-500/10 hover:text-red-400 text-red-300 bg-red-950/20"
                          onClick={handleResetDraft}
                          disabled={isLoading}
                        >
                          <Trash2 className="h-3 w-3 mr-1" /> Discard
                        </Button>
                        <Button
                          variant="default"
                          size="sm"
                          className="bg-teal-500 hover:bg-teal-600 text-slate-950 text-[10px] h-7 flex-1 rounded-lg font-bold shadow-md shadow-teal-500/10 transition-all hover:scale-[1.02]"
                          disabled={isLoading}
                          onClick={
                            currentIntent === 'transaction' 
                              ? (batchDrafts.length > 0 ? handleSaveBatchTransactions : handleSaveTransaction) 
                              : currentIntent === 'account' 
                                ? handleSaveAccount 
                                : handleSaveBudget
                          }
                        >
                          {isLoading ? (
                            <span className="flex items-center gap-1">
                              <Loader2 className="h-3 w-3 animate-spin text-slate-950" />
                              Posting...
                            </span>
                          ) : (
                            <span className="flex items-center gap-1">
                              <Check className="h-3 w-3 mr-1" />
                              {batchDrafts.length > 0 ? `Submit & Post All (${batchDrafts.length})` : 'Confirm & Save'}
                            </span>
                          )}
                        </Button>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            ))}

            {streamingText && (
              <div className="flex gap-3 max-w-[88%] mr-auto animate-pulse">
                <div className="h-7 w-7 rounded-lg bg-gradient-to-tr from-teal-400 to-indigo-600 text-white flex items-center justify-center text-xs font-bold shrink-0 border border-white/10">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                </div>
                <div className="px-3.5 py-2.5 rounded-2xl text-[11px] leading-relaxed bg-slate-800/80 border border-slate-700/50 text-slate-100 rounded-tl-none">
                  {streamingText}
                </div>
              </div>
            )}

            {isLoading && !streamingText && (
              <div className="flex gap-3 max-w-[88%] mr-auto">
                <div className="h-7 w-7 rounded-lg bg-gradient-to-tr from-teal-400 to-indigo-600 text-white flex items-center justify-center text-xs font-bold shrink-0 border border-white/10">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                </div>
                <div className="px-3.5 py-2.5 rounded-2xl text-[11px] leading-relaxed bg-slate-800/40 text-slate-400 rounded-tl-none flex items-center gap-1.5 border border-slate-800/50">
                  <Loader2 className="h-3 w-3 animate-spin text-teal-400" />
                  AI is preparing response...
                </div>
              </div>
            )}

            <div ref={chatEndRef} />
          </div>
        </ScrollArea>

        {/* Input container at the bottom */}
        <div className="p-4 border-t border-white/10 bg-slate-900/90 dark:bg-slate-950/95 backdrop-blur-md shrink-0 space-y-3">
          
          {/* Missing Information Selection Options */}
          {currentMissingOptions && (
            <div className="space-y-2 p-3 rounded-xl bg-slate-950/90 border border-teal-500/30 animate-in fade-in-50 duration-300 shadow-lg">
              <div className="flex items-center justify-between">
                <p className="text-[10px] text-teal-300 font-bold uppercase tracking-wider flex items-center gap-1.5">
                  <Sparkles className="h-3 w-3 text-teal-400 animate-pulse" />
                  Select {currentMissingOptions.fieldLabel || currentMissingOptions.field.replace('_id', '').replace('_', ' ')}:
                </p>
                <Badge variant="outline" className="text-[9px] border-amber-500/40 text-amber-300 bg-amber-500/10">
                  Select Option
                </Badge>
              </div>
              <div className="flex flex-wrap gap-1.5 max-h-36 overflow-y-auto pr-1">
                {currentMissingOptions.options.map((opt, idx) => (
                  <Button
                    key={idx}
                    type="button"
                    variant="outline"
                    size="sm"
                    className="text-[11px] h-8 px-3 rounded-full bg-slate-900 text-slate-100 hover:bg-teal-500 hover:text-slate-950 border border-teal-500/30 hover:border-teal-500 transition-all duration-200 shadow-sm font-medium hover:-translate-y-0.5 active:scale-95 flex items-center gap-1.5"
                    onClick={() => handleSelectMissingOption(currentMissingOptions.field, opt.value, opt.label)}
                  >
                    {opt.icon && <span>{opt.icon}</span>}
                    <span>{opt.label}</span>
                    {opt.sublabel && <span className="text-[9px] opacity-70">({opt.sublabel})</span>}
                  </Button>
                ))}
                {currentMissingOptions.allowCustomInput && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="text-[11px] h-8 px-3 rounded-full bg-slate-900 text-amber-300 hover:bg-amber-500 hover:text-slate-950 border border-dashed border-amber-500/40 hover:border-amber-500 transition-all duration-200 shadow-sm font-medium"
                    onClick={() => {
                      const customVal = prompt(`Enter custom ${currentMissingOptions.fieldLabel || currentMissingOptions.field}:`);
                      if (customVal && customVal.trim()) {
                        const val = currentMissingOptions.field === 'amount' ? parseFloat(customVal.trim()) : customVal.trim();
                        if (currentMissingOptions.field === 'amount' && (isNaN(val as number) || (val as number) <= 0)) {
                          alert('Please enter a valid positive amount.');
                          return;
                        }
                        handleSelectMissingOption(
                          currentMissingOptions.field,
                          val,
                          currentMissingOptions.field === 'amount' ? `₹${Number(val).toLocaleString('en-IN')}` : String(val)
                        );
                      }
                    }}
                  >
                    ➕ Custom {currentMissingOptions.fieldLabel || 'Value'}
                  </Button>
                )}
              </div>
            </div>
          )}

          {/* Autocomplete Suggestion Chips */}
          {suggestions.length > 0 && (
            <div className="space-y-1.5 animate-in fade-in-50 duration-300">
              <p className="text-[9px] text-slate-400 font-bold uppercase tracking-wider flex items-center gap-1 px-1">
                <Sparkles className="h-3 w-3 text-teal-400 animate-pulse" />
                {suggestions[0].type === 'account' ? 'Select Account:' : 'Most Used Reasons:'}
              </p>
              <div className="flex flex-wrap gap-1 max-h-24 overflow-y-auto pr-1">
                {suggestions.map((s, idx) => (
                  <Button
                    key={idx}
                    type="button"
                    variant="outline"
                    size="sm"
                    className="text-[10px] h-7 px-3 rounded-full bg-slate-950 text-slate-200 hover:bg-teal-500 hover:text-slate-950 border border-white/5 hover:border-teal-500 transition-all duration-200 shadow-sm font-semibold hover:-translate-y-0.5 active:scale-95"
                    onClick={() => handleSelectSuggestion(s.text, s.type)}
                  >
                    {s.type === 'account' ? '💳 ' : '🏷️ '}
                    {s.text}
                  </Button>
                ))}
              </div>
            </div>
          )}

          {/* Typing / Mic input row */}
          <div className="flex items-center gap-2">
            {recognitionSupported ? (
              <Button
                type="button"
                variant={isListening ? 'destructive' : 'outline'}
                size="icon"
                className={`h-10 w-10 rounded-full shrink-0 relative transition-all duration-300 shadow-md ${
                  isListening 
                    ? 'animate-pulse ring-4 ring-destructive/40 bg-red-600 border-none' 
                    : 'bg-slate-950 border-white/5 hover:border-teal-400 hover:text-teal-400 hover:bg-teal-500/5'
                }`}
                onClick={toggleListening}
                title={isListening ? 'Stop listening' : 'Start speaking'}
              >
                {isListening ? (
                  <div className="flex items-center justify-center">
                    <MicOff className="h-4.5 w-4.5 text-white" />
                    <span className="absolute inline-flex h-full w-full rounded-full bg-red-500/20 animate-ping duration-1000"></span>
                  </div>
                ) : (
                  <Mic className="h-4.5 w-4.5 text-slate-300" />
                )}
              </Button>
            ) : (
              <Button
                type="button"
                variant="outline"
                size="icon"
                className="h-10 w-10 rounded-full shrink-0 opacity-40 cursor-not-allowed bg-slate-950 border-white/5"
                disabled
              >
                <MicOff className="h-4.5 w-4.5 text-slate-400" />
              </Button>
            )}

            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleSendCommand();
              }}
              className="flex-grow flex items-center gap-2"
            >
              <div className="relative flex-grow">
                <Input
                  placeholder={isListening ? "Listening... speak clearly" : "Type command... e.g. \"Spent 100 for...\""}
                  value={inputValue}
                  onChange={(e) => setInputValue(e.target.value)}
                  disabled={isListening || isLoading}
                  className="pr-9 h-10 bg-slate-950 border-white/5 focus-visible:ring-1 focus-visible:ring-teal-400 focus-visible:border-teal-400 text-xs rounded-full text-white placeholder-slate-500"
                />
                {inputValue && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="absolute right-1 top-1/2 -translate-y-1/2 h-7 w-7 rounded-full text-slate-400 hover:text-white"
                    onClick={() => setInputValue('')}
                  >
                    <X className="h-3.5 w-3.5" />
                  </Button>
                )}
              </div>
              <Button
                type="submit"
                size="icon"
                className="h-10 w-10 rounded-full shadow-lg bg-gradient-to-tr from-teal-400 to-indigo-500 hover:from-teal-500 hover:to-indigo-600 text-slate-950 shrink-0 border-none transition-all duration-300 hover:scale-105 active:scale-95"
                disabled={!inputValue.trim() || isLoading || isListening}
              >
                <Send className="h-3.5 w-3.5 text-slate-950 font-bold" />
              </Button>
            </form>
          </div>

          <p className="text-[9px] text-slate-500 text-center flex items-center justify-center gap-1 font-medium">
            <Volume2 className="h-2.5 w-2.5 text-slate-500" />
            Try typing: "Spent 100 for [reason] from [account]" to trigger suggestions.
          </p>
        </div>
      </SheetContent>
    </Sheet>
  );
}
