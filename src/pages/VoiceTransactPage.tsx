import { useState, useEffect, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useHybridAuth } from '@/contexts/HybridAuthContext';
import { transactionApi, accountApi, categoryApi, budgetApi, interestRateApi, emiApi, userCustomBankLinksApi } from '@/db/api';
import { parseSmartChatbotCommand, type SmartChatbotResult, recordLearnedTransaction } from '@/services/aiService';
import { INCOME_CATEGORIES, getIncomeCategoryName } from '@/constants/incomeCategories';
import { countries } from '@/utils/countries';
import { getBanksByCountry, getBankLogo } from '@/utils/banks';
import { cache } from '@/utils/cache';
import type { Account, ExpenseCategory } from '@/types/types';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ScrollArea } from '@/components/ui/scroll-area';
import { useToast } from '@/hooks/use-toast';
import { Badge } from '@/components/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { calculateMonthlyEMI, calculateFirstEMIDueDate } from '@/utils/emiCalculations';
import { 
  Sparkles, 
  Mic, 
  MicOff, 
  Send, 
  Check, 
  X, 
  AlertCircle, 
  Calendar, 
  Loader2,
  Trash2,
  Volume2,
  Bot
} from 'lucide-react';

interface ChatMessage {
  id: string;
  role: 'user' | 'model';
  content: string;
  isInteractive?: boolean;
  interactiveType?: 'confirm_save' | 'select_account' | 'select_category';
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
  monthly_emi?: number | null;
  total_interest?: number | null;
  total_payable?: number | null;
}

export default function VoiceTransactPage() {
  const { user, profile } = useHybridAuth();
  const { toast } = useToast();
  const [searchParams] = useSearchParams();
  
  // Dynamic lists
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [categories, setCategories] = useState<ExpenseCategory[]>([]);
  const [transactions, setTransactions] = useState<any[]>([]);
  
  // UI & Chat states
  const [currentIntent, setCurrentIntent] = useState<'transaction' | 'account' | 'budget' | 'financial_inquiry' | 'emi_calculator' | 'financial_analysis' | 'general_help'>('general_help');
  const [batchDrafts, setBatchDrafts] = useState<DraftTransaction[]>([]);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([
    {
      id: 'welcome',
      role: 'model',
      content: "Hello! I am your Smart AI Chatbot—the central operational hub of SmartFinHub. I can help you record Transactions, add/manage Accounts, configure Budgets, simulate Loan EMIs, and answer any financial audits or spending inquiries! E.g. \"Create a new cash account named Cash Pocket with balance 500\" or \"How much did I spend on Food & Dining this month?\""
    }
  ]);
  const [inputValue, setInputValue] = useState('');
  const [isListening, setIsListening] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  
  // Streaming text placeholder
  const [streamingText, setStreamingText] = useState('');
  
  // Autocomplete Suggestions logic
  const [suggestions, setSuggestions] = useState<{ text: string; type: 'reason' | 'account' }[]>([]);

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
      // Find most used reasons (descriptions/categories) from expense transactions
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
  
  // Voice Recognition states
  const [recognitionSupported, setRecognitionSupported] = useState(false);
  const recognitionRef = useRef<any>(null);
  
  // Active drafts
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
    currency: profile?.default_currency || 'INR',
    country: profile?.default_country || null,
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

  // Automatically sync profile country/currency when loaded
  useEffect(() => {
    if (profile) {
      setDraftAccount(prev => ({
        ...prev,
        country: prev.country || profile.default_country || 'IN',
        currency: prev.currency === 'INR' && profile.default_currency ? profile.default_currency : prev.currency
      }));
    }
  }, [profile?.id, profile?.default_country, profile?.default_currency]);

  const [draftBudget, setDraftBudget] = useState<DraftBudget>({
    month: null,
    year: null,
    budgeted_income: null,
    budgeted_expenses: null,
    category_budgets: null
  });

  const [draftEMI, setDraftEMI] = useState<DraftEMI>({
    principal: null,
    annual_rate: null,
    tenure_months: null,
    monthly_emi: null,
    total_interest: null,
    total_payable: null
  });
  
  const [missingFields, setMissingFields] = useState<string[]>([]);
  
  // For scrolling chat window
  const chatEndRef = useRef<HTMLDivElement>(null);

  // Load lists on mount
  useEffect(() => {
    if (user?.id) {
      loadData();
    }
  }, [user?.id]);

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
      console.error('Failed to load data for AI Voice Transact:', e);
    }
  };

  // Scroll to bottom when messages change
  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [chatMessages, streamingText]);

  // Setup Web Speech API SpeechRecognition
  useEffect(() => {
    const SpeechRecognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (SpeechRecognition) {
      setRecognitionSupported(true);
      const rec = new SpeechRecognition();
      rec.continuous = false;
      rec.interimResults = false;
      rec.lang = 'en-IN'; // Default to Indian English, very flexible
      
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
        // Automatically send the command upon spoken entry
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

  // Helper: validate missing fields on the client side
  const validateCurrentDraft = (intent: string, activeDraft: any): string[] => {
    const missing: string[] = [];
    if (intent === 'transaction') {
      const d = activeDraft as DraftTransaction;
      if (!d.transaction_type) {
        missing.push('transaction_type');
        return missing; // Rest of validation depends on type
      }
      
      if (!d.amount || d.amount <= 0) {
        missing.push('amount');
      }
      
      if (!d.description || !d.description.trim()) {
        missing.push('description');
      }
      
      const type = d.transaction_type;
      
      if (type === 'expense') {
        if (!d.from_account_id) missing.push('from_account_id');
        if (!d.category) missing.push('category');
        if (d.is_emi) {
          if (!d.emi_months || d.emi_months <= 0) missing.push('emi_months');
          if (d.bank_charges === null || d.bank_charges === undefined || d.bank_charges < 0) missing.push('bank_charges');
        }
      } else if (type === 'income') {
        if (!d.to_account_id) missing.push('to_account_id');
        if (!d.income_category) missing.push('income_category');
      } else if (type === 'interest_charge') {
        if (!d.to_account_id) missing.push('to_account_id');
      } else if (['transfer', 'withdrawal', 'loan_payment', 'credit_card_repayment'].includes(type)) {
        if (!d.from_account_id) missing.push('from_account_id');
        if (!d.to_account_id) missing.push('to_account_id');
      }
    } else if (intent === 'account') {
      const d = activeDraft as DraftAccount;
      if (!d.account_type) {
        missing.push('account_type');
        return missing;
      }
      if (!d.account_name || !d.account_name.trim()) {
        missing.push('account_name');
      }
      if (d.account_type !== 'cash') {
        if (!d.country) {
          missing.push('country');
        }
        if (!d.institution_name || !d.institution_name.trim()) {
          missing.push('institution_name');
        }
      }
      if (d.account_type === 'credit_card') {
        if (d.credit_limit === null || d.credit_limit === undefined || d.credit_limit <= 0) {
          missing.push('credit_limit');
        }
        if (d.statement_day === null || d.statement_day === undefined || d.statement_day < 1 || d.statement_day > 31) {
          missing.push('statement_day');
        }
        if (d.due_day === null || d.due_day === undefined || d.due_day < 1 || d.due_day > 31) {
          missing.push('due_day');
        }
      } else if (d.account_type === 'loan') {
        if (!d.loan_principal || d.loan_principal <= 0) missing.push('loan_principal');
        if (!d.loan_tenure_months || d.loan_tenure_months <= 0) missing.push('loan_tenure_months');
        if (d.current_interest_rate === null || d.current_interest_rate === undefined) missing.push('current_interest_rate');
        if (!d.loan_start_date) missing.push('loan_start_date');
        if (d.due_date === null || d.due_date === undefined || d.due_date < 1 || d.due_date > 31) missing.push('due_date');
      }
    } else if (intent === 'budget') {
      const d = activeDraft as DraftBudget;
      if (!d.month) missing.push('month');
      if (!d.year) missing.push('year');
      if (!d.budgeted_expenses && (!d.category_budgets || Object.keys(d.category_budgets).length === 0)) {
        missing.push('budget_limit');
      }
    } else if (intent === 'emi_calculator') {
      const d = activeDraft as DraftEMI;
      if (!d.principal || d.principal <= 0) missing.push('principal');
      if (!d.annual_rate || d.annual_rate <= 0) missing.push('annual_rate');
      if (!d.tenure_months || d.tenure_months <= 0) missing.push('tenure_months');
    }
    
    return missing;
  };

  // Helper: Generates a premium details card of background system functions, APIs, and logics
  const generateFunctionsAndLogicsDetails = (intent: string, field?: string) => {
    let functions = '';
    let apis = '';
    let logics = '';

    if (intent === 'transaction') {
      functions = '`validateCurrentDraft("transaction", draft)` to assess state completeness.';
      apis = '`transactionApi.createTransaction()` when transaction is completed and saved.';
      
      if (field) {
        const friendlyField = field.replace('_id', '').replace('_', ' ');
        if (field === 'transaction_type') {
          logics = `Checks if transaction is 'expense', 'income', etc. Standardizes state logic: if 'expense', clears receipt destination; if 'income', clears payment sources.`;
        } else if (field === 'amount') {
          logics = `Normalizes decimal values. If credit card EMI is checked, pre-triggers calculation functions.`;
          functions += '\n- `@/utils/emiCalculations:calculateMonthlyEMI()` for live installment estimates.';
        } else if (['from_account_id', 'to_account_id'].includes(field)) {
          logics = `Checks transaction consistency. Verifies balance records in local state array \`accounts\`. Transfer sequences verify source and destination accounts.`;
        } else if (field === 'category') {
          logics = `Maps standard expense keys (e.g. food, rent) to target budget envelopes in \`category_budgets\`.`;
        } else if (field === 'income_category') {
          logics = `Maps income entries into specific channels (salaries, allowances, others) to calculate automated income totals.`;
        } else if (field === 'emi_months' || field === 'bank_charges') {
          logics = `Triggers credit card EMI calculations. Compiles amortization schedules based on bank charges fee vectors.`;
          apis += '\n- `emiApi.createEMI()` when transaction is saved.';
        } else {
          logics = `Standardizes text details or date values.`;
        }
        return `\n\n> ⚙️ **System Logics & Functions (Input: ${friendlyField}):**\n> - **Business Logics**: ${logics}\n> - **Math & Helpers**: ${functions}\n> - **APIs & DB Ops**: ${apis}`;
      } else {
        logics = `Standard transaction ledger state. Supports dynamic switching between incomes, expenses, transfers, withdrawals, interest charges, and debt repayments. Handles liquid constraints and EMI amortization vectors.`;
        functions += '\n- `@/utils/emiCalculations:calculateMonthlyEMI()` to compute installment splittings.';
        apis += '\n- `emiApi.createEMI()` to save credit card split records.';
        return `\n\n> ⚙️ **Module Logics & Functions (Transaction):**\n> - **Business Logics**: ${logics}\n> - **Math & Helpers**: ${functions}\n> - **APIs & DB Ops**: ${apis}`;
      }
    } 
    else if (intent === 'account') {
      functions = '`validateCurrentDraft("account", draftAccount)` to check missing properties.';
      apis = '`accountApi.createAccount()` upon user confirmation.';

      if (field) {
        const friendlyField = field.replace('_id', '').replace('_', ' ');
        if (field === 'account_type') {
          logics = `Initializes custom fields depending on type: Credit Cards check credit limit, Loans check interest and principal, Cash ignores country/institution names.`;
        } else if (field === 'account_name' || field === 'balance') {
          logics = `Configures ledger balance entries. Sets default currencies and states.`;
        } else if (field === 'institution_name') {
          logics = `Retrieves standard institution visual tokens.`;
          functions += '\n- `getBankLogo()` to fetch public bank logo links.';
          apis += '\n- `userCustomBankLinksApi.createCustomBankLink()` to store external app & web links.';
        } else if (['web_url', 'ios_app_url', 'android_app_url'].includes(field)) {
          logics = `Links quick navigation assets with the bank profile.`;
          apis += '\n- `userCustomBankLinksApi.createCustomBankLink()` to register custom portal URLs.';
        } else if (field === 'current_interest_rate' || field === 'loan_start_date') {
          logics = `Defines initial APR rates and interest calculation start points.`;
          apis += '\n- `interestRateApi.addInterestRate()` to record rate history.';
        } else if (field === 'credit_limit') {
          logics = `Applies card limits. Activates real-time utilization triggers (warnings at >80% and blocks at >100%).`;
          functions += '\n- `calculateCreditUtilization()` & `getCreditLimitWarningLevel()` to calculate limits and flags.';
        } else if (field === 'statement_day') {
          logics = `Configures statement generation day (1-31). Determines the start and end boundaries of monthly credit card billing cycles.`;
        } else if (field === 'due_day') {
          logics = `Configures monthly repayment deadline day (1-31). Computes grace period from statement date to enforce payment timelines.`;
        } else if (field === 'loan_principal' || field === 'loan_tenure_months' || field === 'due_date') {
          logics = `Establishes principal assets and monthly installment triggers for loan schedules.`;
        } else {
          logics = `Updates bank metadata (country, currency, last 4 digits).`;
        }
        return `\n\n> ⚙️ **System Logics & Functions (Input: ${friendlyField}):**\n> - **Business Logics**: ${logics}\n> - **Math & Helpers**: ${functions}\n> - **APIs & DB Ops**: ${apis}`;
      } else {
        logics = `Maintains individual sub-ledgers. Differentiates processing states for asset pools (Cash/Banks) and liability classes (Loans/Credit Cards). Overrides institution logos dynamically.`;
        functions += '\n- `getBankLogo()` to resolve logo brand files.\n- `calculateCreditUtilization()` to trace limit flags.';
        apis += '\n- `interestRateApi.addInterestRate()` to seed APR metrics.\n- `userCustomBankLinksApi.createCustomBankLink()` to link quick portal assets.';
        return `\n\n> ⚙️ **Module Logics & Functions (Account):**\n> - **Business Logics**: ${logics}\n> - **Math & Helpers**: ${functions}\n> - **APIs & DB Ops**: ${apis}`;
      }
    } 
    else if (intent === 'budget') {
      functions = '`validateCurrentDraft("budget", draftBudget)` to verify envelopes.';
      apis = '`budgetApi.createOrUpdateBudget()` to save monthly caps.';
      logics = `Sets overall expense envelopes and links custom categories to prevent overspending alerts. Category values map to standard budget ledger records.`;
      if (field) {
        const friendlyField = field.replace('_id', '').replace('_', ' ');
        return `\n\n> ⚙️ **System Logics & Functions (Input: ${friendlyField}):**\n> - **Business Logics**: ${logics}\n> - **Math & Helpers**: ${functions}\n> - **APIs & DB Ops**: ${apis}`;
      } else {
        return `\n\n> ⚙️ **Module Logics & Functions (Budget):**\n> - **Business Logics**: ${logics}\n> - **Math & Helpers**: ${functions}\n> - **APIs & DB Ops**: ${apis}`;
      }
    } 
    else if (intent === 'emi_calculator') {
      functions = '`calculateEMIDetails()` (imported from `@/utils/emiCalculations`) to run dynamic projections.';
      logics = `Uses compound interest loan formulas: Monthly EMI = [P * r * (1+r)^n] / [(1+r)^n - 1]. Computes total cumulative interest and final payable amounts dynamically.`;
      if (field) {
        const friendlyField = field.replace('_id', '').replace('_', ' ');
        return `\n\n> ⚙️ **System Logics & Functions (Input: ${friendlyField}):**\n> - **Business Logics**: ${logics}\n> - **Math & Helpers**: ${functions}\n> - **APIs & DB Ops**: None (pure simulator logic)`;
      } else {
        return `\n\n> ⚙️ **Module Logics & Functions (EMI Calculator):**\n> - **Business Logics**: ${logics}\n> - **Math & Helpers**: ${functions}\n> - **APIs & DB Ops**: None (pure simulator logic)`;
      }
    }

    return '';
  };

  // Handle URL deep linking for intents
  useEffect(() => {
    const intentParam = searchParams.get('intent');
    if (!intentParam) return;
    
    const validIntents = ['transaction', 'account', 'budget', 'emi_calculator'];
    if (validIntents.includes(intentParam)) {
      const intent = intentParam as 'transaction' | 'account' | 'budget' | 'emi_calculator';
      setCurrentIntent(intent);
      
      let welcomeMsg = '';
      let initialMissing: string[] = [];
      const botMsgId = 'deep-link-' + Math.random().toString();
      const today = new Date().toISOString().split('T')[0];
      
      if (intent === 'transaction') {
        const initialDraft: DraftTransaction = {
          transaction_type: null,
          amount: null,
          from_account_id: null,
          to_account_id: null,
          category: null,
          income_category: null,
          description: null,
          transaction_date: today,
          is_emi: null,
          emi_months: null,
          bank_charges: null
        };
        setDraft(initialDraft);
        initialMissing = validateCurrentDraft('transaction', initialDraft);
        welcomeMsg = "Welcome to the AI Transaction Assistant! Let's record a transaction. Please tell me what type of transaction you want to make (income or expense) and we'll go from there, or specify details like: \"Spent 500 on Food using my bank account\"";
      } else if (intent === 'account') {
        const initialAccount: DraftAccount = {
          account_type: null,
          account_name: null,
          balance: 0,
          currency: profile?.default_currency || 'INR',
          country: profile?.default_country || 'IN',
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
        };
        setDraftAccount(initialAccount);
        initialMissing = validateCurrentDraft('account', initialAccount);
        welcomeMsg = "Welcome to the AI Account Assistant! Let's create a new account. Please specify the account type (cash, bank, credit card, or loan) and its name, or describe it in plain text, e.g.: \"Create a new cash account named Pocket Cash with starting balance 200\"";
      } else if (intent === 'budget') {
        const initialBudget: DraftBudget = {
          month: new Date().getMonth() + 1,
          year: new Date().getFullYear(),
          budgeted_income: null,
          budgeted_expenses: null,
          category_budgets: null
        };
        setDraftBudget(initialBudget);
        initialMissing = validateCurrentDraft('budget', initialBudget);
        welcomeMsg = "Welcome to the AI Budget Assistant! Let's configure a monthly budget limit. Please specify the target month/year and limits, e.g.: \"Set a monthly budget of 50000 for May 2026\"";
      } else if (intent === 'emi_calculator') {
        const initialEMI: DraftEMI = {
          principal: null,
          annual_rate: null,
          tenure_months: null,
          monthly_emi: null,
          total_interest: null,
          total_payable: null
        };
        setDraftEMI(initialEMI);
        initialMissing = validateCurrentDraft('emi_calculator', initialEMI);
        welcomeMsg = "Welcome to the AI Loan EMI Simulator! Please specify: the loan principal, annual interest rate, and tenure in months to compute your payments, e.g.: \"Calculate EMI for a loan of 500000 at 8.5% interest rate for 60 months\"";
      }
      
      setMissingFields(initialMissing);
      setChatMessages([
        {
          id: 'welcome',
          role: 'model',
          content: "Hello! I am your Smart AI Chatbot—the central operational hub of SmartFinHub."
        },
        {
          id: botMsgId,
          role: 'model',
          content: welcomeMsg + generateFunctionsAndLogicsDetails(intent),
          isInteractive: initialMissing.length === 0 && intent !== 'emi_calculator'
        }
      ]);
    }
  }, [searchParams, profile]);

  const handleSendCommand = async (commandToSend?: string) => {
    const commandText = commandToSend || inputValue;
    if (!commandText.trim() || !user) return;
    
    setInputValue('');
    
    // Add user message
    const userMsgId = Math.random().toString();
    const newUserMsg: ChatMessage = {
      id: userMsgId,
      role: 'user',
      content: commandText
    };
    
    setChatMessages(prev => [...prev, newUserMsg]);
    setIsLoading(true);
    setStreamingText('');
    
    try {
      const today = new Date().toISOString().slice(0, 10);
      
      const chatHistory = chatMessages.slice(-6).map(m => ({
        role: m.role,
        content: m.content
      }));
      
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
        (parsedResult: SmartChatbotResult) => {
          setIsLoading(false);
          setStreamingText('');
          
          let friendlyQuestion = parsedResult.clarificationQuestion;
          const botMsgId = Math.random().toString();
          
          // Switch current intent
          setCurrentIntent(parsedResult.intent);
          
          // Apply extracted info to state
          const ext = parsedResult.extractedInfo;
          
          if (parsedResult.intent === 'transaction') {
            if (parsedResult.batchTransactions && parsedResult.batchTransactions.length > 1) {
              const defaultBankAcc = accounts.find(a => a.account_type === 'bank')?.id || accounts.find(a => a.account_type === 'cash')?.id || accounts[0]?.id || null;
              const defaultCashAcc = accounts.find(a => a.account_type === 'cash')?.id || accounts.find(a => a.account_type === 'bank')?.id || accounts[0]?.id || null;
              const defaultToAcc = accounts.find(a => a.account_type === 'bank')?.id || accounts[0]?.id || null;

              const sanitizedBatch: DraftTransaction[] = parsedResult.batchTransactions
                .filter(bt => ['income', 'expense', 'withdrawal', 'transfer'].includes(bt.transaction_type))
                .map(bt => {
                  const type = bt.transaction_type as 'income' | 'expense' | 'withdrawal' | 'transfer';
                  const isInc = type === 'income';
                  const isExp = type === 'expense';
                  const isWth = type === 'withdrawal';
                  const isTrf = type === 'transfer';

                  // Resolve from_account_id
                  let fromId: string | null = null;
                  if (!isInc) {
                    const rawFrom = bt.from_account_id || bt.account_name;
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
                    if (!fromId) fromId = defaultBankAcc;
                  }

                  // Resolve to_account_id
                  let toId: string | null = null;
                  if (!isExp) {
                    const rawTo = bt.to_account_id || (isInc ? bt.account_name : null);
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
                    if (!toId) toId = isWth ? defaultCashAcc : defaultToAcc;
                  }

                  // Resolve category
                  let finalCat: string | null = bt.category || null;
                  if (isExp && finalCat) {
                    const targetCat = finalCat;
                    const matchedCat = categories.find(c =>
                      c.name.toLowerCase() === targetCat.toLowerCase() ||
                      c.name.toLowerCase().includes(targetCat.toLowerCase()) ||
                      targetCat.toLowerCase().includes(c.name.toLowerCase())
                    );
                    finalCat = matchedCat ? matchedCat.name : targetCat;
                  } else if (isExp && !finalCat) {
                    finalCat = categories[0]?.name || 'Others';
                  } else if (!isExp) {
                    finalCat = null;
                  }

                  // Resolve Income Category
                  let finalIncCat = bt.income_category;
                  if (isInc && finalIncCat) {
                    const targetInc = finalIncCat;
                    const matchedInc = INCOME_CATEGORIES.find(ic =>
                      ic.key.toLowerCase() === targetInc.toLowerCase() ||
                      ic.name.toLowerCase() === targetInc.toLowerCase()
                    );
                    finalIncCat = matchedInc ? (matchedInc.key as any) : targetInc;
                  } else if (isInc && !finalIncCat) {
                    finalIncCat = 'others';
                  } else if (!isInc) {
                    finalIncCat = null;
                  }

                  return {
                    transaction_type: type,
                    amount: Number(bt.amount) || 0,
                    from_account_id: isInc ? null : fromId,
                    to_account_id: isExp ? null : toId,
                    category: isExp ? (finalCat || 'Others') : null,
                    income_category: isInc ? (finalIncCat || 'others') : null,
                    description: bt.description || (
                      isWth ? 'Cash Withdrawal' :
                      isTrf ? 'Account Transfer' :
                      isInc ? getIncomeCategoryName((finalIncCat || 'others') as any) :
                      (finalCat || 'Expense')
                    ),
                    transaction_date: bt.transaction_date || today,
                    is_emi: false,
                    emi_months: null,
                    bank_charges: null
                  };
                });

              setBatchDrafts(sanitizedBatch);
              setDraft(sanitizedBatch[0]);
              setMissingFields([]);

              const botMessage: ChatMessage = {
                id: botMsgId,
                role: 'model',
                isInteractive: true,
                content: `📋 I have prepared a batch of **${sanitizedBatch.length} transactions** (${sanitizedBatch.filter(b => b.transaction_type === 'expense').length} expenses, ${sanitizedBatch.filter(b => b.transaction_type === 'income').length} income).\n\n` +
                  `Categories and accounts are assigned. Please review them below or in the review card on the right.\n\n` +
                  `Click **Submit & Post All (${sanitizedBatch.length}) Transactions** when you are ready to post them!`
              };
              setChatMessages(prev => [...prev, botMessage]);
            } else {
              setBatchDrafts([]);
              const updatedDraft: DraftTransaction = {
                transaction_type: ext.transaction_type || draft.transaction_type,
                amount: ext.amount || draft.amount,
                from_account_id: ext.from_account_id || draft.from_account_id,
                to_account_id: ext.to_account_id || draft.to_account_id,
                // Ensure category is NEVER blank for expense, and null for income/withdrawal/transfer
                category: (ext.transaction_type === 'income' || ext.transaction_type === 'withdrawal' || ext.transaction_type === 'transfer')
                  ? null
                  : (ext.category || draft.category || categories[0]?.name || 'Others'),
                income_category: ext.transaction_type === 'income' ? (ext.income_category || draft.income_category || 'others') : null,
                description: ext.description || draft.description,
                transaction_date: ext.transaction_date || draft.transaction_date || today,
                is_emi: ext.is_emi !== undefined && ext.is_emi !== null ? ext.is_emi : draft.is_emi,
                emi_months: ext.emi_months || draft.emi_months,
                bank_charges: ext.bank_charges !== undefined && ext.bank_charges !== null ? ext.bank_charges : draft.bank_charges,
              };
              
              const clientMissing = validateCurrentDraft('transaction', updatedDraft);
              setDraft(updatedDraft);
              setMissingFields(clientMissing);
              
              const botMessage: ChatMessage = {
                id: botMsgId,
                role: 'model',
                content: friendlyQuestion + generateFunctionsAndLogicsDetails('transaction'),
                isInteractive: clientMissing.length === 0
              };
              setChatMessages(prev => [...prev, botMessage]);
            }
          }
          else if (parsedResult.intent === 'account') {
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
            
            const botMessage: ChatMessage = {
              id: botMsgId,
              role: 'model',
              content: friendlyQuestion + generateFunctionsAndLogicsDetails('account'),
              isInteractive: clientMissing.length === 0
            };
            setChatMessages(prev => [...prev, botMessage]);
          }
          else if (parsedResult.intent === 'budget') {
            const updatedBudget: DraftBudget = {
              month: ext.month || draftBudget.month || new Date().getMonth() + 1,
              year: ext.year || draftBudget.year || new Date().getFullYear(),
              budgeted_income: ext.budgeted_income || draftBudget.budgeted_income,
              budgeted_expenses: ext.budgeted_expenses || draftBudget.budgeted_expenses,
              category_budgets: ext.category_budgets || draftBudget.category_budgets
            };
            
            const clientMissing = validateCurrentDraft('budget', updatedBudget);
            setDraftBudget(updatedBudget);
            setMissingFields(clientMissing);
            
            const botMessage: ChatMessage = {
              id: botMsgId,
              role: 'model',
              content: friendlyQuestion + generateFunctionsAndLogicsDetails('budget'),
              isInteractive: clientMissing.length === 0
            };
            setChatMessages(prev => [...prev, botMessage]);
          }
          else if (parsedResult.intent === 'emi_calculator') {
            const updatedEMI: DraftEMI = {
              principal: ext.principal || draftEMI.principal,
              annual_rate: ext.annual_rate || draftEMI.annual_rate,
              tenure_months: ext.tenure_months || draftEMI.tenure_months,
              monthly_emi: parsedResult.extraContext?.monthly_emi || null,
              total_interest: parsedResult.extraContext?.total_interest || null,
              total_payable: parsedResult.extraContext?.total_payable || null
            };
            
            const clientMissing = validateCurrentDraft('emi_calculator', updatedEMI);
            setDraftEMI(updatedEMI);
            setMissingFields(clientMissing);
            
            const botMessage: ChatMessage = {
              id: botMsgId,
              role: 'model',
              content: friendlyQuestion + generateFunctionsAndLogicsDetails('emi_calculator'),
              isInteractive: false
            };
            setChatMessages(prev => [...prev, botMessage]);
          }
          else {
            setMissingFields([]);
            setChatMessages(prev => [
              ...prev,
              {
                id: botMsgId,
                role: 'model',
                content: friendlyQuestion
              }
            ]);
          }
        },
        (error) => {
          setIsLoading(false);
          setStreamingText('');
          toast({
            title: 'AI Parsing Failed',
            description: error,
            variant: 'destructive'
          });
        }
      );
    } catch (e) {
      setIsLoading(false);
      setStreamingText('');
      console.error(e);
    }
  };

  // Handle manual selection from Chips (interactive quick-replies)
  const handleSelectField = (
    field: string, 
    value: any, 
    displayLabel: string
  ) => {
    let friendlyQuestion = '';
    let isComplete = false;
    let fieldName = field.replace('_id', '').replace('_', ' ');

    if (currentIntent === 'transaction') {
      const updatedDraft = {
        ...draft,
        [field]: value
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
      
      if (field === 'category' && draft.transaction_type === 'expense') {
        updatedDraft.income_category = null;
      }
      if (field === 'income_category' && draft.transaction_type === 'income') {
        updatedDraft.category = null;
      }
      
      const clientMissing = validateCurrentDraft('transaction', updatedDraft);
      isComplete = clientMissing.length === 0;
      
      setDraft(updatedDraft);
      setMissingFields(clientMissing);

      recordLearnedTransaction({
        transaction_type: updatedDraft.transaction_type,
        amount: updatedDraft.amount,
        from_account_id: updatedDraft.from_account_id,
        to_account_id: updatedDraft.to_account_id,
        category: updatedDraft.category,
        description: updatedDraft.description,
        transaction_date: updatedDraft.transaction_date,
      });
      
      friendlyQuestion = isComplete 
        ? "Awesome! Everything is ready now. Would you like to confirm and save this transaction?"
        : `I've updated the ${fieldName} to ${displayLabel}. Could you please select or provide the ${clientMissing[0].replace('_id', '').replace('_', ' ')}?`;
    }
    else if (currentIntent === 'account') {
      const updatedAccount = {
        ...draftAccount,
        [field]: value
      };
      
      const clientMissing = validateCurrentDraft('account', updatedAccount);
      isComplete = clientMissing.length === 0;
      
      setDraftAccount(updatedAccount);
      setMissingFields(clientMissing);
      
      friendlyQuestion = isComplete 
        ? "Great! The account is ready to be created. Would you like to confirm and save it now?"
        : `I've updated the ${fieldName} to ${displayLabel}. Could you please specify or select the ${clientMissing[0].replace('_id', '').replace('_', ' ')}?`;
    }
    else if (currentIntent === 'budget') {
      const updatedBudget = {
        ...draftBudget,
        [field]: value
      };
      if (field === 'budget_limit') {
        updatedBudget.budgeted_expenses = value;
      }
      
      const clientMissing = validateCurrentDraft('budget', updatedBudget);
      isComplete = clientMissing.length === 0;
      
      setDraftBudget(updatedBudget);
      setMissingFields(clientMissing);
      
      friendlyQuestion = isComplete 
        ? "Awesome! The budget is ready. Confirm to set it now?"
        : `I've updated the ${fieldName} to ${displayLabel}. Could you please specify or select the ${clientMissing[0].replace('_id', '').replace('_', ' ')}?`;
    }
    else if (currentIntent === 'emi_calculator') {
      const updatedEMI = {
        ...draftEMI,
        [field]: value
      };
      
      // If all three fields are present, calculate loan EMI dynamically
      if (updatedEMI.principal && updatedEMI.annual_rate && updatedEMI.tenure_months) {
        const P = Number(updatedEMI.principal);
        const R = Number(updatedEMI.annual_rate) / 12 / 100; // monthly rate
        const N = Number(updatedEMI.tenure_months);
        
        let monthlyEMI = 0;
        if (R === 0) {
          monthlyEMI = P / N;
        } else {
          monthlyEMI = (P * R * Math.pow(1 + R, N)) / (Math.pow(1 + R, N) - 1);
        }
        
        const totalPayable = monthlyEMI * N;
        const totalInterest = totalPayable - P;
        
        updatedEMI.monthly_emi = monthlyEMI;
        updatedEMI.total_interest = totalInterest;
        updatedEMI.total_payable = totalPayable;
      }
      
      const clientMissing = validateCurrentDraft('emi_calculator', updatedEMI);
      isComplete = clientMissing.length === 0;
      
      setDraftEMI(updatedEMI);
      setMissingFields(clientMissing);
      
      friendlyQuestion = isComplete 
        ? "Perfect! The EMI Simulation is ready. View the details on the panel!"
        : `I've updated the ${fieldName} to ${displayLabel}. Could you please specify the ${clientMissing[0].replace('_id', '').replace('_', ' ')}?`;
    }
    
    // Add conversational messages
    const userMsgId = Math.random().toString();
    const newUserMsg: ChatMessage = {
      id: userMsgId,
      role: 'user',
      content: `Selected ${displayLabel}`
    };
    
    const logicsSummary = generateFunctionsAndLogicsDetails(currentIntent, field);
    
    const botMsgId = Math.random().toString();
    const botMessage: ChatMessage = {
      id: botMsgId,
      role: 'model',
      content: friendlyQuestion + logicsSummary,
      isInteractive: isComplete
    };
    
    setChatMessages(prev => [...prev, newUserMsg, botMessage]);
  };

  // Cancel current draft
  const handleResetDraft = () => {
    if (currentIntent === 'transaction') {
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
    } else if (currentIntent === 'account') {
      setDraftAccount({
        account_type: null,
        account_name: null,
        balance: null,
        currency: profile?.default_currency || 'INR',
        country: profile?.default_country || 'IN',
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
    } else if (currentIntent === 'budget') {
      setDraftBudget({
        month: null,
        year: null,
        budgeted_income: null,
        budgeted_expenses: null,
        category_budgets: null
      });
    }
    
    setMissingFields([]);
    
    const botMsgId = Math.random().toString();
    setChatMessages(prev => [
      ...prev,
      {
        id: botMsgId,
        role: 'model',
        content: `Draft for ${currentIntent} discarded. What would you like to operate next?`
      }
    ]);
    
    toast({
      title: 'Draft discarded',
      description: `The ${currentIntent} draft has been cleared.`
    });
  };

  const handleUpdateBatchDraftItem = (index: number, updates: Partial<DraftTransaction>) => {
    setBatchDrafts(prev => {
      const next = [...prev];
      next[index] = { ...next[index], ...updates };
      return next;
    });
  };

  const handleRemoveBatchDraftItem = (index: number) => {
    setBatchDrafts(prev => prev.filter((_, i) => i !== index));
    toast({
      title: 'Item Removed',
      description: `Removed transaction #${index + 1} from batch.`
    });
  };

  // Save batch transactions to database sequentially
  const handleSaveBatchTransactions = async () => {
    if (!user || batchDrafts.length === 0) return;
    
    // Validate each item: supported types, accounts required, category required (must not be blank!)
    for (let i = 0; i < batchDrafts.length; i++) {
      const item = batchDrafts[i];
      if (!item.amount || item.amount <= 0) {
        toast({
          title: 'Validation Error',
          description: `Transaction #${i + 1} has an invalid amount.`,
          variant: 'destructive'
        });
        return;
      }
      if (item.transaction_type === 'expense') {
        if (!item.from_account_id) {
          toast({
            title: 'Missing Account',
            description: `Transaction #${i + 1} is missing a source account (Paid From).`,
            variant: 'destructive'
          });
          return;
        }
        if (!item.category || !item.category.trim()) {
          toast({
            title: 'Missing Category',
            description: `Transaction #${i + 1}: Expense category cannot remain blank.`,
            variant: 'destructive'
          });
          return;
        }
      } else if (item.transaction_type === 'income') {
        if (!item.to_account_id) {
          toast({
            title: 'Missing Account',
            description: `Transaction #${i + 1} is missing a destination account (Received In).`,
            variant: 'destructive'
          });
          return;
        }
        if (!item.income_category || !item.income_category.trim()) {
          toast({
            title: 'Missing Income Category',
            description: `Transaction #${i + 1}: Income category cannot remain blank.`,
            variant: 'destructive'
          });
          return;
        }
      } else if (item.transaction_type === 'withdrawal') {
        if (!item.from_account_id || !item.to_account_id) {
          toast({
            title: 'Missing Account',
            description: `Transaction #${i + 1} (Withdrawal) requires both source (Bank) and destination (Cash) accounts.`,
            variant: 'destructive'
          });
          return;
        }
      } else if (item.transaction_type === 'transfer') {
        if (!item.from_account_id || !item.to_account_id) {
          toast({
            title: 'Missing Account',
            description: `Transaction #${i + 1} (Transfer) requires both source and destination accounts.`,
            variant: 'destructive'
          });
          return;
        }
      } else {
        toast({
          title: 'Invalid Transaction Type',
          description: `Transaction #${i + 1} has unsupported type '${item.transaction_type}'.`,
          variant: 'destructive'
        });
        return;
      }
    }

    setIsLoading(true);
    const total = batchDrafts.length;
    const today = new Date().toISOString().slice(0, 10);

    try {
      for (let i = 0; i < total; i++) {
        const item = batchDrafts[i];
        const isExp = item.transaction_type === 'expense';
        const isInc = item.transaction_type === 'income';
        const isWth = item.transaction_type === 'withdrawal';
        const isTrf = item.transaction_type === 'transfer';

        const transactionPayload = {
          user_id: user.id,
          transaction_type: item.transaction_type!,
          from_account_id: isInc ? null : item.from_account_id,
          to_account_id: isExp ? null : item.to_account_id,
          amount: Number(item.amount),
          currency: 'INR',
          category: isExp ? (item.category || 'Others') : null,
          income_category: isInc ? (item.income_category || 'others') : null,
          description: item.description?.trim() || (
            isWth ? 'Cash Withdrawal' :
            isTrf ? 'Account Transfer' :
            isInc ? getIncomeCategoryName((item.income_category || 'others') as any) :
            (item.category || 'Expense')
          ),
          transaction_date: item.transaction_date || today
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

        await transactionApi.createTransaction(transactionPayload);

        // Fetch updated account balance for all associated accounts
        const associatedIds = [item.from_account_id, item.to_account_id].filter(Boolean) as string[];
        const updatedAccounts = await Promise.all(
          associatedIds.map(async (accId) => {
            try {
              return await accountApi.getAccountById(accId);
            } catch {
              return null;
            }
          })
        );
        const validAccs = updatedAccounts.filter(Boolean) as Account[];
        const balanceReportLines = validAccs.map(acc => {
          const isFrom = acc.id === item.from_account_id;
          const role = isFrom ? 'Debited' : 'Credited';
          return `  • **${acc.account_name}** (${role}): **₹${Number(acc.balance).toLocaleString('en-IN', { minimumFractionDigits: 2 })}**`;
        }).join('\n');

        const catDisplay = item.transaction_type === 'expense'
          ? (item.category || 'Expense')
          : (item.income_category ? getIncomeCategoryName(item.income_category) : 'Income');

        const successMsg = `✅ **Transaction ${i + 1} of ${total} posted successfully!**\n- Amount: ₹${Number(item.amount).toLocaleString('en-IN', { minimumFractionDigits: 2 })} (${item.transaction_type === 'income' ? 'Income' : 'Expense'} - ${catDisplay})\n- **Post-Posting Account Balances:**\n${balanceReportLines || '  • N/A'}`;

        setChatMessages(prev => [
          ...prev,
          {
            id: Math.random().toString(),
            role: 'model',
            content: successMsg
          }
        ]);
      }

      await loadData();
      cache.clearPattern('dashboard-');
      setBatchDrafts([]);
      setIsLoading(false);

      toast({
        title: 'Batch Posting Completed! 🎉',
        description: `Successfully posted ${total} of ${total} transactions.`,
        variant: 'default'
      });

      setChatMessages(prev => [
        ...prev,
        {
          id: Math.random().toString(),
          role: 'model',
          content: `🎉 **All ${total} of ${total} transactions have been accepted and posted.** All account balances have been updated!`
        }
      ]);
    } catch (err: any) {
      console.error('Batch posting error:', err);
      setIsLoading(false);
      toast({
        title: 'Batch Posting Failed',
        description: err.message || 'Error occurred while saving batch transactions',
        variant: 'destructive'
      });
    }
  };

  // Save single draft to database
  const handleSaveTransaction = async () => {
    if (!user || validateCurrentDraft('transaction', draft).length > 0) return;
    
    const confirmMessageIndex = chatMessages.findIndex(m => m.isInteractive);
    if (confirmMessageIndex !== -1) {
      const updatedMessages = [...chatMessages];
      updatedMessages[confirmMessageIndex] = {
        ...updatedMessages[confirmMessageIndex],
        isInteractive: false
      };
      setChatMessages(updatedMessages);
    }
    
    setIsLoading(true);
    
    try {
      const transactionPayload = {
        user_id: user.id,
        transaction_type: draft.transaction_type!,
        from_account_id: draft.from_account_id,
        to_account_id: draft.to_account_id,
        amount: Number(draft.amount),
        currency: 'INR',
        category: draft.category || 'Others',
        income_category: draft.income_category || 'others',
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

      // Save Credit Card EMI if is_emi is true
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

      // Fetch updated account balance for all associated accounts
      const associatedAccountIds = [draft.from_account_id, draft.to_account_id].filter(Boolean) as string[];
      const updatedAccs = await Promise.all(
        associatedAccountIds.map(async (accId) => {
          try {
            return await accountApi.getAccountById(accId);
          } catch {
            return null;
          }
        })
      );
      const validAccounts = updatedAccs.filter(Boolean) as Account[];

      const balanceReportLines = validAccounts.map(acc => {
        const isFrom = acc.id === draft.from_account_id;
        const role = isFrom ? 'Debited' : 'Credited';
        return `  • **${acc.account_name}** (${role}): **₹${Number(acc.balance).toLocaleString('en-IN', { minimumFractionDigits: 2 })}**`;
      }).join('\n');

      const toastBalances = validAccounts.map(a => `${a.account_name}: ₹${Number(a.balance).toLocaleString('en-IN', { minimumFractionDigits: 2 })}`).join(' • ');

      const catDisplay = draft.transaction_type === 'expense'
        ? (draft.category || 'Expense')
        : (draft.income_category ? getIncomeCategoryName(draft.income_category) : 'Income');
      
      setIsLoading(false);
      toast({
        title: 'Transaction Saved Successfully!',
        description: toastBalances ? `Balances after posting: ${toastBalances}` : `Saved ₹${Number(draft.amount).toFixed(2)} as ${draft.transaction_type}.`,
        variant: 'default'
      });
      
      const successBotMsgId = Math.random().toString();
      setChatMessages(prev => [
        ...prev,
        {
          id: successBotMsgId,
          role: 'model',
          content: `✅ **Transaction 1 of 1 posted successfully!**\n- Amount: ₹${Number(draft.amount).toFixed(2)} (${draft.transaction_type} - ${catDisplay})\n- **Post-Posting Account Balances:**\n${balanceReportLines || '  • N/A'}`
        }
      ]);
      
      if (batchDrafts.length > 1) {
        const remaining = batchDrafts.slice(1);
        setBatchDrafts(remaining);
        setDraft(remaining[0]);
        toast({
          title: 'Transaction Saved!',
          description: `Loaded transaction 1 of ${remaining.length} remaining in batch for review.`,
          variant: 'default'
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
      console.error(e);
      toast({
        title: 'Failed to Save Transaction',
        description: e instanceof Error ? e.message : 'Unknown database error',
        variant: 'destructive'
      });
    }
  };

  const handleSaveAccount = async () => {
    if (!user || validateCurrentDraft('account', draftAccount).length > 0) return;
    
    const confirmMessageIndex = chatMessages.findIndex(m => m.isInteractive);
    if (confirmMessageIndex !== -1) {
      const updatedMessages = [...chatMessages];
      updatedMessages[confirmMessageIndex] = {
        ...updatedMessages[confirmMessageIndex],
        isInteractive: false
      };
      setChatMessages(updatedMessages);
    }
    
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
        credit_limit: (draftAccount as any).account_limit || draftAccount.credit_limit || null,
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

      // Save/create custom bank links if specified in the draft
      const hasCustomLinks = !!(draftAccount.web_url || draftAccount.ios_app_url || draftAccount.android_app_url);
      if (draftAccount.account_type !== 'cash' && hasCustomLinks && newAccount) {
        const linkPayload = {
          user_id: user.id,
          account_id: newAccount.id,
          bank_name: draftAccount.institution_name || draftAccount.account_name!,
          web_url: draftAccount.web_url || null,
          ios_app_url: draftAccount.ios_app_url || null,
          android_app_url: draftAccount.android_app_url || null,
          notes: 'Created via AI Chatbot'
        };
        await userCustomBankLinksApi.createCustomBankLink(linkPayload);
      }
      
      await loadData();
      
      setIsLoading(false);
      toast({
        title: 'Account Created Successfully!',
        description: `Created account "${draftAccount.account_name}" of type ${draftAccount.account_type}.`,
        variant: 'default'
      });
      
      const successBotMsgId = Math.random().toString();
      setChatMessages(prev => [
        ...prev,
        {
          id: successBotMsgId,
          role: 'model',
          content: `🎉 Success! I have successfully created your new ${draftAccount.account_type} account "${draftAccount.account_name}" with a balance of ₹${Number(draftAccount.balance || 0).toLocaleString('en-IN')}. Your database is updated! What else can I do for you?`
        }
      ]);
      
      setDraftAccount({
        account_type: null,
        account_name: null,
        balance: null,
        currency: profile?.default_currency || 'INR',
        country: profile?.default_country || 'IN',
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
      console.error(e);
      toast({
        title: 'Failed to Create Account',
        description: e instanceof Error ? e.message : 'Unknown database error',
        variant: 'destructive'
      });
    }
  };

  const handleSaveBudget = async () => {
    if (!user || validateCurrentDraft('budget', draftBudget).length > 0) return;
    
    const confirmMessageIndex = chatMessages.findIndex(m => m.isInteractive);
    if (confirmMessageIndex !== -1) {
      const updatedMessages = [...chatMessages];
      updatedMessages[confirmMessageIndex] = {
        ...updatedMessages[confirmMessageIndex],
        isInteractive: false
      };
      setChatMessages(updatedMessages);
    }
    
    setIsLoading(true);
    
    try {
      const budgetPayload = {
        user_id: user.id,
        month: Number(draftBudget.month!),
        year: Number(draftBudget.year!),
        budgeted_income: Number(draftBudget.budgeted_income || 0),
        budgeted_expenses: Number(draftBudget.budgeted_expenses || 0),
        category_budgets: draftBudget.category_budgets || {},
        income_category_budgets: {
          salaries: 0,
          allowances: 0,
          family_income: 0,
          others: 0
        },
        currency: profile?.default_currency || 'INR'
      };
      
      await budgetApi.createOrUpdateBudget(budgetPayload);
      await loadData();
      
      setIsLoading(false);
      const monthNames = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
      const monthName = monthNames[draftBudget.month! - 1];
      
      toast({
        title: 'Budget Saved Successfully!',
        description: `Set budget for ${monthName} ${draftBudget.year}.`,
        variant: 'default'
      });
      
      const successBotMsgId = Math.random().toString();
      setChatMessages(prev => [
        ...prev,
        {
          id: successBotMsgId,
          role: 'model',
          content: `🎉 Success! I have successfully set your budget for ${monthName} ${draftBudget.year} with overall expenses limit of ₹${Number(draftBudget.budgeted_expenses || 0).toLocaleString('en-IN')}. Your budgets are synchronized! What next?`
        }
      ]);
      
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
      console.error(e);
      toast({
        title: 'Failed to Save Budget',
        description: e instanceof Error ? e.message : 'Unknown database error',
        variant: 'destructive'
      });
    }
  };

  const handleConfirmSaveDraft = async () => {
    if (currentIntent === 'transaction') {
      if (batchDrafts.length > 0) {
        await handleSaveBatchTransactions();
      } else {
        await handleSaveTransaction();
      }
    } else if (currentIntent === 'account') {
      await handleSaveAccount();
    } else if (currentIntent === 'budget') {
      await handleSaveBudget();
    }
  };

  // Determine what type of quick reply chips to show
  const renderQuickReplyChips = () => {
    if (isLoading || missingFields.length === 0) return null;
    
    const nextMissing = missingFields[0]; // Address first missing field
    
    if (currentIntent === 'transaction') {
      if (nextMissing === 'transaction_type') {
        return (
          <div className="space-y-2 mt-2 animate-in fade-in-50 duration-300">
            <p className="text-xs text-muted-foreground font-semibold">Select transaction type:</p>
            <div className="flex flex-wrap gap-2">
              {[
                { type: 'expense', label: '📤 Expense', colorClass: 'hover:bg-red-500/10 hover:text-red-400 hover:border-red-500/30' },
                { type: 'income', label: '📥 Income', colorClass: 'hover:bg-emerald-500/10 hover:text-emerald-400 hover:border-emerald-500/30' },
                { type: 'transfer', label: '🔄 Transfer', colorClass: 'hover:bg-blue-500/10 hover:text-blue-400 hover:border-blue-500/30' },
                { type: 'withdrawal', label: '🪙 Withdrawal', colorClass: 'hover:bg-orange-500/10 hover:text-orange-400 hover:border-orange-500/30' },
                { type: 'loan_payment', label: '📈 Loan Payment', colorClass: 'hover:bg-teal-500/10 hover:text-teal-400 hover:border-teal-500/30' },
                { type: 'credit_card_repayment', label: '💳 CC Repayment', colorClass: 'hover:bg-purple-500/10 hover:text-purple-400 hover:border-purple-500/30' },
                { type: 'interest_charge', label: '📊 Interest Charge', colorClass: 'hover:bg-indigo-500/10 hover:text-indigo-400 hover:border-indigo-500/30' }
              ].map(item => (
                <Button
                  key={item.type}
                  variant="outline"
                  size="sm"
                  className={`bg-card text-foreground transition-all border border-muted text-xs rounded-full shadow-sm ${item.colorClass}`}
                  onClick={() => handleSelectField('transaction_type', item.type, item.label)}
                >
                  {item.label}
                </Button>
              ))}
            </div>
          </div>
        );
      }

      if (nextMissing === 'amount') {
        const amountOptions = [
          { val: 100, label: '₹100' },
          { val: 500, label: '₹500' },
          { val: 1000, label: '₹1,000' },
          { val: 2000, label: '₹2,000' },
          { val: 5000, label: '₹5,000' }
        ];
        return (
          <div className="space-y-2 mt-2 animate-in fade-in-50 duration-300">
            <p className="text-xs text-muted-foreground font-semibold">Select or enter amount:</p>
            <div className="flex flex-wrap gap-2">
              {amountOptions.map(opt => (
                <Button
                  key={opt.val}
                  variant="outline"
                  size="sm"
                  className="bg-card text-foreground hover:bg-primary/10 hover:text-primary transition-all border border-muted hover:border-primary/50 text-xs rounded-full shadow-sm font-medium"
                  onClick={() => handleSelectField('amount', opt.val, opt.label)}
                >
                  💵 {opt.label}
                </Button>
              ))}
              <Button
                variant="outline"
                size="sm"
                className="bg-card text-foreground hover:bg-primary/10 hover:text-primary transition-all border border-dashed hover:border-primary/50 text-xs rounded-full shadow-sm font-medium"
                onClick={() => {
                  const customAmt = prompt("Enter amount (₹):");
                  if (customAmt !== null) {
                    const parsed = parseFloat(customAmt);
                    if (!isNaN(parsed) && parsed > 0) {
                      handleSelectField('amount', parsed, `₹${parsed.toLocaleString('en-IN')}`);
                    } else {
                      alert("Please enter a valid positive number.");
                    }
                  }
                }}
              >
                ➕ Custom Amount
              </Button>
            </div>
          </div>
        );
      }

      if (nextMissing === 'description') {
        const descOptions = draft.transaction_type === 'income'
          ? ['Salary Payment', 'Freelance Project', 'Dividend Payout', 'Investment Returns', 'Gift / Allowance']
          : ['Groceries', 'Dining Out & Food', 'Rent Payment', 'Internet / Utility Bill', 'Fuel / Transport', 'Shopping / Clothes'];
        return (
          <div className="space-y-2 mt-2 animate-in fade-in-50 duration-300">
            <p className="text-xs text-muted-foreground font-semibold">Select or enter transaction description:</p>
            <div className="flex flex-wrap gap-2 max-h-48 overflow-y-auto p-1 bg-muted/30 rounded-lg">
              {descOptions.map(desc => (
                <Button
                  key={desc}
                  variant="outline"
                  size="sm"
                  className="bg-card text-foreground hover:bg-primary/10 hover:text-primary transition-all border border-muted hover:border-primary/50 text-xs rounded-full shadow-sm font-medium"
                  onClick={() => handleSelectField('description', desc, desc)}
                >
                  📝 {desc}
                </Button>
              ))}
              <Button
                variant="outline"
                size="sm"
                className="bg-card text-foreground hover:bg-primary/10 hover:text-primary transition-all border border-dashed hover:border-primary/50 text-xs rounded-full shadow-sm font-medium"
                onClick={() => {
                  const customDesc = prompt("Enter custom description:");
                  if (customDesc && customDesc.trim()) {
                    handleSelectField('description', customDesc.trim(), customDesc.trim());
                  }
                }}
              >
                ➕ Custom Description
              </Button>
            </div>
          </div>
        );
      }
      
      if (nextMissing === 'from_account_id') {
        const filteredAccounts = accounts.filter(a => {
          if (draft.transaction_type === 'expense') {
            return ['cash', 'bank', 'credit_card'].includes(a.account_type);
          }
          if (draft.transaction_type === 'credit_card_repayment') {
            return ['bank', 'cash'].includes(a.account_type);
          }
          return a.account_type !== 'loan';
        });
        
        return (
          <div className="space-y-2 mt-2 animate-in fade-in-50 duration-300">
            <p className="text-xs text-muted-foreground font-semibold">Select paying account:</p>
            <div className="flex flex-wrap gap-2">
              {filteredAccounts.map(acc => (
                <Button
                  key={acc.id}
                  variant="outline"
                  size="sm"
                  className="bg-card text-foreground hover:bg-primary/10 hover:text-primary transition-all border border-muted hover:border-primary/50 text-xs rounded-full shadow-sm font-medium"
                  onClick={() => handleSelectField('from_account_id', acc.id, acc.account_name)}
                >
                  {acc.account_type === 'credit_card' ? '💳' : acc.account_type === 'cash' ? '💵' : '🏦'} {acc.account_name} (₹{acc.balance.toLocaleString('en-IN')})
                </Button>
              ))}
            </div>
          </div>
        );
      }
      
      if (nextMissing === 'to_account_id') {
        const filteredAccounts = accounts.filter(a => {
          if (draft.transaction_type === 'income') {
            return ['bank', 'cash'].includes(a.account_type);
          }
          if (draft.transaction_type === 'loan_payment') {
            return a.account_type === 'loan';
          }
          if (draft.transaction_type === 'credit_card_repayment') {
            return a.account_type === 'credit_card';
          }
          return true;
        });
        
        return (
          <div className="space-y-2 mt-2 animate-in fade-in-50 duration-300">
            <p className="text-xs text-muted-foreground font-semibold">Select receiving account:</p>
            <div className="flex flex-wrap gap-2">
              {filteredAccounts.map(acc => (
                <Button
                  key={acc.id}
                  variant="outline"
                  size="sm"
                  className="bg-card text-foreground hover:bg-primary/10 hover:text-primary transition-all border border-muted hover:border-primary/50 text-xs rounded-full shadow-sm font-medium"
                  onClick={() => handleSelectField('to_account_id', acc.id, acc.account_name)}
                >
                  {acc.account_type === 'credit_card' ? '💳' : acc.account_type === 'loan' ? '📈' : acc.account_type === 'cash' ? '💵' : '🏦'} {acc.account_name}
                </Button>
              ))}
            </div>
          </div>
        );
      }
      
      if (nextMissing === 'category') {
        return (
          <div className="space-y-2 mt-2 animate-in fade-in-50 duration-300">
            <p className="text-xs text-muted-foreground font-semibold">Select expense category:</p>
            <div className="flex flex-wrap gap-2 max-h-48 overflow-y-auto p-1 bg-muted/30 rounded-lg">
              {categories.map(cat => (
                <Button
                  key={cat.id}
                  variant="outline"
                  size="sm"
                  className="bg-card text-foreground hover:bg-primary/10 hover:text-primary transition-all border border-muted hover:border-primary/50 text-xs rounded-full shadow-sm font-medium"
                  onClick={() => handleSelectField('category', cat.name, cat.name)}
                >
                  {cat.icon || '📁'} {cat.name}
                </Button>
              ))}
            </div>
          </div>
        );
      }
      
      if (nextMissing === 'income_category') {
        return (
          <div className="space-y-2 mt-2 animate-in fade-in-50 duration-300">
            <p className="text-xs text-muted-foreground font-semibold">Select income category:</p>
            <div className="flex flex-wrap gap-2">
              {INCOME_CATEGORIES.map(cat => (
                <Button
                  key={cat.key}
                  variant="outline"
                  size="sm"
                  className="bg-card text-foreground hover:bg-primary/10 hover:text-primary transition-all border border-muted hover:border-primary/50 text-xs rounded-full shadow-sm font-medium"
                  onClick={() => handleSelectField('income_category', cat.key, cat.name)}
                >
                  {cat.icon} {cat.name}
                </Button>
              ))}
            </div>
          </div>
        );
      }

      if (nextMissing === 'emi_months') {
        const emiOptions = [
          { val: 3, label: '3 Months' },
          { val: 6, label: '6 Months' },
          { val: 9, label: '9 Months' },
          { val: 12, label: '12 Months (1 Year)' },
          { val: 18, label: '18 Months' },
          { val: 24, label: '24 Months (2 Years)' }
        ];
        return (
          <div className="space-y-2 mt-2 animate-in fade-in-50 duration-300">
            <p className="text-xs text-muted-foreground font-semibold">Select EMI Tenure (Months):</p>
            <div className="flex flex-wrap gap-2">
              {emiOptions.map(opt => (
                <Button
                  key={opt.val}
                  variant="outline"
                  size="sm"
                  className="bg-card text-foreground hover:bg-primary/10 hover:text-primary transition-all border border-muted hover:border-primary/50 text-xs rounded-full shadow-sm font-medium"
                  onClick={() => handleSelectField('emi_months', opt.val, opt.label)}
                >
                  📅 {opt.label}
                </Button>
              ))}
            </div>
          </div>
        );
      }

      if (nextMissing === 'bank_charges') {
        const chargeOptions = [
          { val: 0, label: 'No Charges (₹0)' },
          { val: 99, label: '₹99' },
          { val: 199, label: '₹199' },
          { val: 299, label: '₹299' },
          { val: 499, label: '₹499' }
        ];
        return (
          <div className="space-y-2 mt-2 animate-in fade-in-50 duration-300">
            <p className="text-xs text-muted-foreground font-semibold">Select processing / bank charges:</p>
            <div className="flex flex-wrap gap-2">
              {chargeOptions.map(opt => (
                <Button
                  key={opt.val}
                  variant="outline"
                  size="sm"
                  className="bg-card text-foreground hover:bg-primary/10 hover:text-primary transition-all border border-muted hover:border-primary/50 text-xs rounded-full shadow-sm font-medium"
                  onClick={() => handleSelectField('bank_charges', opt.val, opt.label)}
                >
                  💵 {opt.label}
                </Button>
              ))}
              <Button
                variant="outline"
                size="sm"
                className="bg-card text-foreground hover:bg-primary/10 hover:text-primary transition-all border border-dashed hover:border-primary/50 text-xs rounded-full shadow-sm font-medium"
                onClick={() => {
                  const customCharge = prompt("Enter bank charges amount (₹):", "0");
                  if (customCharge !== null) {
                    const parsed = parseFloat(customCharge);
                    if (!isNaN(parsed) && parsed >= 0) {
                      handleSelectField('bank_charges', parsed, `₹${parsed.toFixed(2)}`);
                    } else {
                      alert("Please enter a valid positive number.");
                    }
                  }
                }}
              >
                ➕ Custom Charges
              </Button>
            </div>
          </div>
        );
      }
    }

    if (currentIntent === 'account') {
      if (nextMissing === 'account_type') {
        return (
          <div className="space-y-2 mt-2 animate-in fade-in-50 duration-300">
            <p className="text-xs text-muted-foreground font-semibold">Select account type:</p>
            <div className="flex flex-wrap gap-2">
              {[
                { type: 'cash', label: '💵 Cash Wallet', colorClass: 'hover:bg-amber-500/10 hover:text-amber-400 hover:border-amber-500/30' },
                { type: 'bank', label: '🏦 Bank Account', colorClass: 'hover:bg-blue-500/10 hover:text-blue-400 hover:border-blue-500/30' },
                { type: 'credit_card', label: '💳 Credit Card', colorClass: 'hover:bg-purple-500/10 hover:text-purple-400 hover:border-purple-500/30' },
                { type: 'loan', label: '📈 Loan Account', colorClass: 'hover:bg-red-500/10 hover:text-red-400 hover:border-red-500/30' }
              ].map(item => (
                <Button
                  key={item.type}
                  variant="outline"
                  size="sm"
                  className={`bg-card text-foreground transition-all border border-muted text-xs rounded-full shadow-sm ${item.colorClass}`}
                  onClick={() => handleSelectField('account_type', item.type, item.label)}
                >
                  {item.label}
                </Button>
              ))}
            </div>
          </div>
        );
      }

      if (nextMissing === 'account_name') {
        const nameOptions = draftAccount.account_type === 'credit_card'
          ? ['Premium Signature Credit Card', 'Cashback Rewards Card', 'Travel Miles Card', 'Everyday Platinum Card']
          : draftAccount.account_type === 'loan'
          ? ['Personal Loan Account', 'Home Mortgage Loan', 'Vehicle Car Loan', 'Education Study Loan']
          : draftAccount.account_type === 'cash'
          ? ['My Cash Wallet', 'Home Petty Cash', 'Travel Pocket Cash']
          : ['Primary Savings Account', 'Salary Checking Account', 'High-Yield Savings', 'Business Current Account'];
        return (
          <div className="space-y-2 mt-2 animate-in fade-in-50 duration-300">
            <p className="text-xs text-muted-foreground font-semibold">Select or enter Account Name:</p>
            <div className="flex flex-wrap gap-2 max-h-48 overflow-y-auto p-1 bg-muted/30 rounded-lg">
              {nameOptions.map(name => (
                <Button
                  key={name}
                  variant="outline"
                  size="sm"
                  className="bg-card text-foreground hover:bg-primary/10 hover:text-primary transition-all border border-muted hover:border-primary/50 text-xs rounded-full shadow-sm font-medium"
                  onClick={() => handleSelectField('account_name', name, name)}
                >
                  🏦 {name}
                </Button>
              ))}
              <Button
                variant="outline"
                size="sm"
                className="bg-card text-foreground hover:bg-primary/10 hover:text-primary transition-all border border-dashed hover:border-primary/50 text-xs rounded-full shadow-sm font-medium"
                onClick={() => {
                  const customName = prompt("Enter custom account name:");
                  if (customName && customName.trim()) {
                    handleSelectField('account_name', customName.trim(), customName.trim());
                  }
                }}
              >
                ➕ Custom Name
              </Button>
            </div>
          </div>
        );
      }

      if (nextMissing === 'balance') {
        const balanceOptions = [
          { val: 0, label: '₹0 (Zero Balance)' },
          { val: 5000, label: '₹5,000' },
          { val: 10000, label: '₹10,000' },
          { val: 50000, label: '₹50,000' },
          { val: 100000, label: '₹1,00,000' }
        ];
        return (
          <div className="space-y-2 mt-2 animate-in fade-in-50 duration-300">
            <p className="text-xs text-muted-foreground font-semibold">Select or enter initial balance:</p>
            <div className="flex flex-wrap gap-2">
              {balanceOptions.map(opt => (
                <Button
                  key={opt.val}
                  variant="outline"
                  size="sm"
                  className="bg-card text-foreground hover:bg-primary/10 hover:text-primary transition-all border border-muted hover:border-primary/50 text-xs rounded-full shadow-sm font-medium"
                  onClick={() => handleSelectField('balance', opt.val, opt.label)}
                >
                  💵 {opt.label}
                </Button>
              ))}
              <Button
                variant="outline"
                size="sm"
                className="bg-card text-foreground hover:bg-primary/10 hover:text-primary transition-all border border-dashed hover:border-primary/50 text-xs rounded-full shadow-sm font-medium"
                onClick={() => {
                  const customBal = prompt("Enter initial balance (₹):");
                  if (customBal !== null) {
                    const parsed = parseFloat(customBal);
                    if (!isNaN(parsed) && parsed >= 0) {
                      handleSelectField('balance', parsed, `₹${parsed.toLocaleString('en-IN')}`);
                    } else {
                      alert("Please enter a valid positive number.");
                    }
                  }
                }}
              >
                ➕ Custom Balance
              </Button>
            </div>
          </div>
        );
      }
      
      if (nextMissing === 'country') {
        const countryOptions = [
          { code: 'IN', label: '🇮🇳 India', name: 'India' },
          { code: 'US', label: '🇺🇸 United States', name: 'United States' },
          { code: 'GB', label: '🇬🇧 United Kingdom', name: 'United Kingdom' },
          { code: 'EU', label: '🇪🇺 European Union', name: 'European Union' },
          { code: 'SG', label: '🇸🇬 Singapore', name: 'Singapore' },
          { code: 'CA', label: '🇨🇦 Canada', name: 'Canada' },
          { code: 'AU', label: '🇦🇺 Australia', name: 'Australia' }
        ];
        return (
          <div className="space-y-2 mt-2 animate-in fade-in-50 duration-300">
            <p className="text-xs text-muted-foreground font-semibold">Select Country:</p>
            <div className="flex flex-wrap gap-2">
              {countryOptions.map(c => (
                <Button
                  key={c.code}
                  variant="outline"
                  size="sm"
                  className="bg-card text-foreground hover:bg-primary/10 hover:text-primary transition-all border border-muted hover:border-primary/50 text-xs rounded-full shadow-sm font-medium"
                  onClick={() => {
                    const matchingCountryObj = countries.find(co => co.code === c.code);
                    if (matchingCountryObj) {
                      setDraftAccount(prev => ({
                        ...prev,
                        country: c.code,
                        currency: matchingCountryObj.currency
                      }));
                    }
                    handleSelectField('country', c.code, c.name);
                  }}
                >
                  {c.label}
                </Button>
              ))}
            </div>
          </div>
        );
      }
      
      if (nextMissing === 'institution_name') {
        const countryBanks = getBanksByCountry(draftAccount.country || 'IN').slice(0, 10);
        return (
          <div className="space-y-2 mt-2 animate-in fade-in-50 duration-300">
            <p className="text-xs text-muted-foreground font-semibold">Select Popular Bank:</p>
            <div className="flex flex-wrap gap-2 max-h-48 overflow-y-auto p-1 bg-muted/30 rounded-lg">
              {countryBanks.map(bank => (
                <Button
                  key={bank.name}
                  variant="outline"
                  size="sm"
                  className="bg-card text-foreground hover:bg-primary/10 hover:text-primary transition-all border border-muted hover:border-primary/50 text-xs rounded-full shadow-sm font-medium"
                  onClick={() => handleSelectField('institution_name', bank.name, bank.name)}
                >
                  {bank.name}
                </Button>
              ))}
              <Button
                variant="outline"
                size="sm"
                className="bg-card text-foreground hover:bg-primary/10 hover:text-primary transition-all border border-dashed hover:border-primary/50 text-xs rounded-full shadow-sm font-medium"
                onClick={() => {
                  const customName = prompt("Enter bank/institution name:");
                  if (customName && customName.trim()) {
                    handleSelectField('institution_name', customName.trim(), customName.trim());
                  }
                }}
              >
                ➕ Other / Custom Bank
              </Button>
            </div>
          </div>
        );
      }
      
      if (nextMissing === 'currency') {
        return (
          <div className="space-y-2 mt-2 animate-in fade-in-50 duration-300">
            <p className="text-xs text-muted-foreground font-semibold">Select currency:</p>
            <div className="flex flex-wrap gap-2">
              {[
                { code: 'INR', symbol: '₹ INR (Indian Rupee)' },
                { code: 'USD', symbol: '$ USD (US Dollar)' },
                { code: 'EUR', symbol: '€ EUR (Euro)' }
              ].map(curr => (
                <Button
                  key={curr.code}
                  variant="outline"
                  size="sm"
                  className="bg-card text-foreground hover:bg-primary/10 hover:text-primary transition-all border border-muted hover:border-primary/50 text-xs rounded-full shadow-sm font-medium"
                  onClick={() => handleSelectField('currency', curr.code, curr.code)}
                >
                  {curr.symbol}
                </Button>
              ))}
            </div>
          </div>
        );
      }

      if (nextMissing === 'loan_start_date') {
        const todayStr = new Date().toISOString().slice(0, 10);
        return (
          <div className="space-y-2 mt-2 animate-in fade-in-50 duration-300">
            <p className="text-xs text-muted-foreground font-semibold">Select Loan Start Date:</p>
            <div className="flex flex-wrap gap-2">
              <Button
                variant="outline"
                size="sm"
                className="bg-card text-foreground hover:bg-primary/10 hover:text-primary transition-all border border-muted hover:border-primary/50 text-xs rounded-full shadow-sm font-medium"
                onClick={() => handleSelectField('loan_start_date', todayStr, `Today (${todayStr})`)}
              >
                📅 Today ({todayStr})
              </Button>
              <Button
                variant="outline"
                size="sm"
                className="bg-card text-foreground hover:bg-primary/10 hover:text-primary transition-all border border-dashed hover:border-primary/50 text-xs rounded-full shadow-sm font-medium"
                onClick={() => {
                  const customDate = prompt("Enter Loan Start Date (YYYY-MM-DD):", todayStr);
                  if (customDate && /^\d{4}-\d{2}-\d{2}$/.test(customDate)) {
                    handleSelectField('loan_start_date', customDate, customDate);
                  } else if (customDate) {
                    alert("Invalid date format. Please use YYYY-MM-DD.");
                  }
                }}
              >
                📅 Custom Date
              </Button>
            </div>
          </div>
        );
      }

      if (nextMissing === 'due_date') {
        const dueDays = [
          { val: 1, label: '1st of month' },
          { val: 5, label: '5th of month' },
          { val: 10, label: '10th of month' },
          { val: 15, label: '15th of month' },
          { val: 20, label: '20th of month' },
          { val: 25, label: '25th of month' }
        ];
        return (
          <div className="space-y-2 mt-2 animate-in fade-in-50 duration-300">
            <p className="text-xs text-muted-foreground font-semibold">Select EMI Payment Due Day:</p>
            <div className="flex flex-wrap gap-2">
              {dueDays.map(d => (
                <Button
                  key={d.val}
                  variant="outline"
                  size="sm"
                  className="bg-card text-foreground hover:bg-primary/10 hover:text-primary transition-all border border-muted hover:border-primary/50 text-xs rounded-full shadow-sm font-medium"
                  onClick={() => handleSelectField('due_date', d.val, d.label)}
                >
                  📅 {d.label}
                </Button>
              ))}
            </div>
          </div>
        );
      }

      if (nextMissing === 'credit_limit') {
        const limitOptions = [
          { val: 50000, label: '₹50,000' },
          { val: 100000, label: '₹1,00,000' },
          { val: 200000, label: '₹2,00,000' },
          { val: 300000, label: '₹3,00,000' },
          { val: 500000, label: '₹5,00,000' }
        ];
        return (
          <div className="space-y-2 mt-2 animate-in fade-in-50 duration-300">
            <p className="text-xs text-muted-foreground font-semibold">Select Credit Card Limit:</p>
            <div className="flex flex-wrap gap-2">
              {limitOptions.map(opt => (
                <Button
                  key={opt.val}
                  variant="outline"
                  size="sm"
                  className="bg-card text-foreground hover:bg-primary/10 hover:text-primary transition-all border border-muted hover:border-primary/50 text-xs rounded-full shadow-sm font-medium"
                  onClick={() => handleSelectField('credit_limit', opt.val, opt.label)}
                >
                  💳 {opt.label}
                </Button>
              ))}
              <Button
                variant="outline"
                size="sm"
                className="bg-card text-foreground hover:bg-primary/10 hover:text-primary transition-all border border-dashed hover:border-primary/50 text-xs rounded-full shadow-sm font-medium"
                onClick={() => {
                  const customLimit = prompt("Enter card credit limit (₹):");
                  if (customLimit !== null) {
                    const parsed = parseFloat(customLimit);
                    if (!isNaN(parsed) && parsed > 0) {
                      handleSelectField('credit_limit', parsed, `₹${parsed.toLocaleString('en-IN')}`);
                    } else {
                      alert("Please enter a valid positive number.");
                    }
                  }
                }}
              >
                ➕ Custom Limit
              </Button>
            </div>
          </div>
        );
      }

      if (nextMissing === 'loan_principal') {
        const principalOptions = [
          { val: 100000, label: '₹1,00,000' },
          { val: 300000, label: '₹3,00,000' },
          { val: 500000, label: '₹5,00,000' },
          { val: 1000000, label: '₹10,00,000' },
          { val: 2000000, label: '₹20,00,000' }
        ];
        return (
          <div className="space-y-2 mt-2 animate-in fade-in-50 duration-300">
            <p className="text-xs text-muted-foreground font-semibold">Select Loan Principal Amount:</p>
            <div className="flex flex-wrap gap-2">
              {principalOptions.map(opt => (
                <Button
                  key={opt.val}
                  variant="outline"
                  size="sm"
                  className="bg-card text-foreground hover:bg-primary/10 hover:text-primary transition-all border border-muted hover:border-primary/50 text-xs rounded-full shadow-sm font-medium"
                  onClick={() => handleSelectField('loan_principal', opt.val, opt.label)}
                >
                  💵 {opt.label}
                </Button>
              ))}
              <Button
                variant="outline"
                size="sm"
                className="bg-card text-foreground hover:bg-primary/10 hover:text-primary transition-all border border-dashed hover:border-primary/50 text-xs rounded-full shadow-sm font-medium"
                onClick={() => {
                  const customPrincipal = prompt("Enter loan principal amount (₹):");
                  if (customPrincipal !== null) {
                    const parsed = parseFloat(customPrincipal);
                    if (!isNaN(parsed) && parsed > 0) {
                      handleSelectField('loan_principal', parsed, `₹${parsed.toLocaleString('en-IN')}`);
                    } else {
                      alert("Please enter a valid positive number.");
                    }
                  }
                }}
              >
                ➕ Custom Principal
              </Button>
            </div>
          </div>
        );
      }

      if (nextMissing === 'loan_tenure_months') {
        const tenureOptions = [
          { val: 12, label: '12 Months (1 Year)' },
          { val: 24, label: '24 Months (2 Years)' },
          { val: 36, label: '36 Months (3 Years)' },
          { val: 60, label: '60 Months (5 Years)' },
          { val: 120, label: '120 Months (10 Years)' },
          { val: 240, label: '240 Months (20 Years)' }
        ];
        return (
          <div className="space-y-2 mt-2 animate-in fade-in-50 duration-300">
            <p className="text-xs text-muted-foreground font-semibold">Select Loan Tenure:</p>
            <div className="flex flex-wrap gap-2">
              {tenureOptions.map(opt => (
                <Button
                  key={opt.val}
                  variant="outline"
                  size="sm"
                  className="bg-card text-foreground hover:bg-primary/10 hover:text-primary transition-all border border-muted hover:border-primary/50 text-xs rounded-full shadow-sm font-medium"
                  onClick={() => handleSelectField('loan_tenure_months', opt.val, opt.label)}
                >
                  📅 {opt.label}
                </Button>
              ))}
              <Button
                variant="outline"
                size="sm"
                className="bg-card text-foreground hover:bg-primary/10 hover:text-primary transition-all border border-dashed hover:border-primary/50 text-xs rounded-full shadow-sm font-medium"
                onClick={() => {
                  const customTenure = prompt("Enter loan tenure in months:");
                  if (customTenure !== null) {
                    const parsed = parseInt(customTenure);
                    if (!isNaN(parsed) && parsed > 0) {
                      handleSelectField('loan_tenure_months', parsed, `${parsed} Months`);
                    } else {
                      alert("Please enter a valid positive integer.");
                    }
                  }
                }}
              >
                ➕ Custom Tenure
              </Button>
            </div>
          </div>
        );
      }

      if (nextMissing === 'current_interest_rate') {
        const rateOptions = [
          { val: 7.5, label: '7.5% p.a.' },
          { val: 8.5, label: '8.5% p.a.' },
          { val: 9.0, label: '9.0% p.a.' },
          { val: 9.5, label: '9.5% p.a.' },
          { val: 10.5, label: '10.5% p.a.' },
          { val: 12.0, label: '12.0% p.a.' }
        ];
        return (
          <div className="space-y-2 mt-2 animate-in fade-in-50 duration-300">
            <p className="text-xs text-muted-foreground font-semibold">Select Loan Interest Rate:</p>
            <div className="flex flex-wrap gap-2">
              {rateOptions.map(opt => (
                <Button
                  key={opt.val}
                  variant="outline"
                  size="sm"
                  className="bg-card text-foreground hover:bg-primary/10 hover:text-primary transition-all border border-muted hover:border-primary/50 text-xs rounded-full shadow-sm font-medium"
                  onClick={() => handleSelectField('current_interest_rate', opt.val, opt.label)}
                >
                  📈 {opt.label}
                </Button>
              ))}
              <Button
                variant="outline"
                size="sm"
                className="bg-card text-foreground hover:bg-primary/10 hover:text-primary transition-all border border-dashed hover:border-primary/50 text-xs rounded-full shadow-sm font-medium"
                onClick={() => {
                  const customRate = prompt("Enter annual interest rate (%):");
                  if (customRate !== null) {
                    const parsed = parseFloat(customRate);
                    if (!isNaN(parsed) && parsed >= 0) {
                      handleSelectField('current_interest_rate', parsed, `${parsed}%`);
                    } else {
                      alert("Please enter a valid positive interest rate.");
                    }
                  }
                }}
              >
                ➕ Custom Rate
              </Button>
            </div>
          </div>
        );
      }

      if (nextMissing === 'statement_day') {
        const statementDays = [
          { val: 1, label: '1st of month' },
          { val: 5, label: '5th of month' },
          { val: 10, label: '10th of month' },
          { val: 15, label: '15th of month' },
          { val: 20, label: '20th of month' },
          { val: 25, label: '25th of month' }
        ];
        return (
          <div className="space-y-2 mt-2 animate-in fade-in-50 duration-300">
            <p className="text-xs text-muted-foreground font-semibold">Select Credit Card Statement Generation Day:</p>
            <div className="flex flex-wrap gap-2">
              {statementDays.map(d => (
                <Button
                  key={d.val}
                  variant="outline"
                  size="sm"
                  className="bg-card text-foreground hover:bg-primary/10 hover:text-primary transition-all border border-muted hover:border-primary/50 text-xs rounded-full shadow-sm font-medium"
                  onClick={() => handleSelectField('statement_day', d.val, d.label)}
                >
                  📅 {d.label}
                </Button>
              ))}
              <Button
                variant="outline"
                size="sm"
                className="bg-card text-foreground hover:bg-primary/10 hover:text-primary transition-all border border-dashed hover:border-primary/50 text-xs rounded-full shadow-sm font-medium"
                onClick={() => {
                  const customDay = prompt("Enter statement generation day (1-31):");
                  if (customDay !== null) {
                    const parsed = parseInt(customDay);
                    if (!isNaN(parsed) && parsed >= 1 && parsed <= 31) {
                      handleSelectField('statement_day', parsed, `${parsed}th of month`);
                    } else {
                      alert("Please enter a valid day of the month (1-31).");
                    }
                  }
                }}
              >
                ➕ Custom Day
              </Button>
            </div>
          </div>
        );
      }

      if (nextMissing === 'due_day') {
        const dueDays = [
          { val: 10, label: '10th of month' },
          { val: 15, label: '15th of month' },
          { val: 20, label: '20th of month' },
          { val: 25, label: '25th of month' },
          { val: 28, label: '28th of month' }
        ];
        return (
          <div className="space-y-2 mt-2 animate-in fade-in-50 duration-300">
            <p className="text-xs text-muted-foreground font-semibold">Select Credit Card Payment Due Day:</p>
            <div className="flex flex-wrap gap-2">
              {dueDays.map(d => (
                <Button
                  key={d.val}
                  variant="outline"
                  size="sm"
                  className="bg-card text-foreground hover:bg-primary/10 hover:text-primary transition-all border border-muted hover:border-primary/50 text-xs rounded-full shadow-sm font-medium"
                  onClick={() => handleSelectField('due_day', d.val, d.label)}
                >
                  📅 {d.label}
                </Button>
              ))}
              <Button
                variant="outline"
                size="sm"
                className="bg-card text-foreground hover:bg-primary/10 hover:text-primary transition-all border border-dashed hover:border-primary/50 text-xs rounded-full shadow-sm font-medium"
                onClick={() => {
                  const customDay = prompt("Enter payment due day (1-31):");
                  if (customDay !== null) {
                    const parsed = parseInt(customDay);
                    if (!isNaN(parsed) && parsed >= 1 && parsed <= 31) {
                      handleSelectField('due_day', parsed, `${parsed}th of month`);
                    } else {
                      alert("Please enter a valid day of the month (1-31).");
                    }
                  }
                }}
              >
                ➕ Custom Day
              </Button>
            </div>
          </div>
        );
      }
    }

    if (currentIntent === 'budget') {
      if (nextMissing === 'month') {
        return (
          <div className="space-y-2 mt-2 animate-in fade-in-50 duration-300">
            <p className="text-xs text-muted-foreground font-semibold">Select budget month:</p>
            <div className="flex flex-wrap gap-2 max-h-32 overflow-y-auto p-1 bg-muted/30 rounded-lg">
              {[
                { val: 1, label: 'January' },
                { val: 2, label: 'February' },
                { val: 3, label: 'March' },
                { val: 4, label: 'April' },
                { val: 5, label: 'May' },
                { val: 6, label: 'June' },
                { val: 7, label: 'July' },
                { val: 8, label: 'August' },
                { val: 9, label: 'September' },
                { val: 10, label: 'October' },
                { val: 11, label: 'November' },
                { val: 12, label: 'December' }
              ].map(m => (
                <Button
                  key={m.val}
                  variant="outline"
                  size="sm"
                  className="bg-card text-foreground hover:bg-primary/10 hover:text-primary transition-all border border-muted hover:border-primary/50 text-xs rounded-full shadow-sm font-medium"
                  onClick={() => handleSelectField('month', m.val, m.label)}
                >
                  {m.label}
                </Button>
              ))}
            </div>
          </div>
        );
      }

      if (nextMissing === 'year') {
        const currentYear = new Date().getFullYear();
        const yearOptions = [currentYear, currentYear + 1];
        return (
          <div className="space-y-2 mt-2 animate-in fade-in-50 duration-300">
            <p className="text-xs text-muted-foreground font-semibold">Select budget year:</p>
            <div className="flex flex-wrap gap-2">
              {yearOptions.map(y => (
                <Button
                  key={y}
                  variant="outline"
                  size="sm"
                  className="bg-card text-foreground hover:bg-primary/10 hover:text-primary transition-all border border-muted hover:border-primary/50 text-xs rounded-full shadow-sm font-medium"
                  onClick={() => handleSelectField('year', y, String(y))}
                >
                  📅 {y}
                </Button>
              ))}
              <Button
                variant="outline"
                size="sm"
                className="bg-card text-foreground hover:bg-primary/10 hover:text-primary transition-all border border-dashed hover:border-primary/50 text-xs rounded-full shadow-sm font-medium"
                onClick={() => {
                  const customYear = prompt("Enter budget year:", String(currentYear));
                  if (customYear !== null) {
                    const parsed = parseInt(customYear);
                    if (!isNaN(parsed) && parsed > 2000) {
                      handleSelectField('year', parsed, String(parsed));
                    } else {
                      alert("Please enter a valid year.");
                    }
                  }
                }}
              >
                ➕ Custom Year
              </Button>
            </div>
          </div>
        );
      }

      if (nextMissing === 'budget_limit') {
        const limitOptions = [
          { val: 10000, label: '₹10,000' },
          { val: 25000, label: '₹25,000' },
          { val: 50000, label: '₹50,000' },
          { val: 100000, label: '₹1,00,000' },
          { val: 200000, label: '₹2,00,000' }
        ];
        return (
          <div className="space-y-2 mt-2 animate-in fade-in-50 duration-300">
            <p className="text-xs text-muted-foreground font-semibold">Select monthly expense budget limit:</p>
            <div className="flex flex-wrap gap-2">
              {limitOptions.map(opt => (
                <Button
                  key={opt.val}
                  variant="outline"
                  size="sm"
                  className="bg-card text-foreground hover:bg-primary/10 hover:text-primary transition-all border border-muted hover:border-primary/50 text-xs rounded-full shadow-sm font-medium"
                  onClick={() => handleSelectField('budget_limit', opt.val, opt.label)}
                >
                  📊 {opt.label}
                </Button>
              ))}
              <Button
                variant="outline"
                size="sm"
                className="bg-card text-foreground hover:bg-primary/10 hover:text-primary transition-all border border-dashed hover:border-primary/50 text-xs rounded-full shadow-sm font-medium"
                onClick={() => {
                  const customLimit = prompt("Enter budget expense limit (₹):");
                  if (customLimit !== null) {
                    const parsed = parseFloat(customLimit);
                    if (!isNaN(parsed) && parsed > 0) {
                      handleSelectField('budget_limit', parsed, `₹${parsed.toLocaleString('en-IN')}`);
                    } else {
                      alert("Please enter a valid positive number.");
                    }
                  }
                }}
              >
                ➕ Custom Limit
              </Button>
            </div>
          </div>
        );
      }
    }

    if (currentIntent === 'emi_calculator') {
      if (nextMissing === 'principal') {
        const principalOptions = [
          { val: 100000, label: '₹1,00,000' },
          { val: 500000, label: '₹5,00,000' },
          { val: 1000000, label: '₹10,00,000' },
          { val: 2000000, label: '₹20,00,000' }
        ];
        return (
          <div className="space-y-2 mt-2 animate-in fade-in-50 duration-300">
            <p className="text-xs text-muted-foreground font-semibold">Select Simulated Principal Amount:</p>
            <div className="flex flex-wrap gap-2">
              {principalOptions.map(opt => (
                <Button
                  key={opt.val}
                  variant="outline"
                  size="sm"
                  className="bg-card text-foreground hover:bg-primary/10 hover:text-primary transition-all border border-muted hover:border-primary/50 text-xs rounded-full shadow-sm font-medium"
                  onClick={() => handleSelectField('principal', opt.val, opt.label)}
                >
                  💵 {opt.label}
                </Button>
              ))}
              <Button
                variant="outline"
                size="sm"
                className="bg-card text-foreground hover:bg-primary/10 hover:text-primary transition-all border border-dashed hover:border-primary/50 text-xs rounded-full shadow-sm font-medium"
                onClick={() => {
                  const customPrincipal = prompt("Enter simulated loan principal amount (₹):");
                  if (customPrincipal !== null) {
                    const parsed = parseFloat(customPrincipal);
                    if (!isNaN(parsed) && parsed > 0) {
                      handleSelectField('principal', parsed, `₹${parsed.toLocaleString('en-IN')}`);
                    } else {
                      alert("Please enter a valid positive number.");
                    }
                  }
                }}
              >
                ➕ Custom Principal
              </Button>
            </div>
          </div>
        );
      }

      if (nextMissing === 'annual_rate') {
        const rateOptions = [
          { val: 6.5, label: '6.5% p.a.' },
          { val: 7.5, label: '7.5% p.a.' },
          { val: 8.5, label: '8.5% p.a.' },
          { val: 9.5, label: '9.5% p.a.' },
          { val: 12.0, label: '12.0% p.a.' }
        ];
        return (
          <div className="space-y-2 mt-2 animate-in fade-in-50 duration-300">
            <p className="text-xs text-muted-foreground font-semibold">Select Simulated Annual Interest Rate:</p>
            <div className="flex flex-wrap gap-2">
              {rateOptions.map(opt => (
                <Button
                  key={opt.val}
                  variant="outline"
                  size="sm"
                  className="bg-card text-foreground hover:bg-primary/10 hover:text-primary transition-all border border-muted hover:border-primary/50 text-xs rounded-full shadow-sm font-medium"
                  onClick={() => handleSelectField('annual_rate', opt.val, opt.label)}
                >
                  📈 {opt.label}
                </Button>
              ))}
              <Button
                variant="outline"
                size="sm"
                className="bg-card text-foreground hover:bg-primary/10 hover:text-primary transition-all border border-dashed hover:border-primary/50 text-xs rounded-full shadow-sm font-medium"
                onClick={() => {
                  const customRate = prompt("Enter simulated annual interest rate (%):");
                  if (customRate !== null) {
                    const parsed = parseFloat(customRate);
                    if (!isNaN(parsed) && parsed > 0) {
                      handleSelectField('annual_rate', parsed, `${parsed}%`);
                    } else {
                      alert("Please enter a valid positive rate.");
                    }
                  }
                }}
              >
                ➕ Custom Rate
              </Button>
            </div>
          </div>
        );
      }

      if (nextMissing === 'tenure_months') {
        const tenureOptions = [
          { val: 12, label: '12 Months (1 Year)' },
          { val: 24, label: '24 Months (2 Years)' },
          { val: 36, label: '36 Months (3 Years)' },
          { val: 60, label: '60 Months (5 Years)' },
          { val: 120, label: '120 Months (10 Years)' }
        ];
        return (
          <div className="space-y-2 mt-2 animate-in fade-in-50 duration-300">
            <p className="text-xs text-muted-foreground font-semibold">Select Simulated Loan Tenure:</p>
            <div className="flex flex-wrap gap-2">
              {tenureOptions.map(opt => (
                <Button
                  key={opt.val}
                  variant="outline"
                  size="sm"
                  className="bg-card text-foreground hover:bg-primary/10 hover:text-primary transition-all border border-muted hover:border-primary/50 text-xs rounded-full shadow-sm font-medium"
                  onClick={() => handleSelectField('tenure_months', opt.val, opt.label)}
                >
                  📅 {opt.label}
                </Button>
              ))}
              <Button
                variant="outline"
                size="sm"
                className="bg-card text-foreground hover:bg-primary/10 hover:text-primary transition-all border border-dashed hover:border-primary/50 text-xs rounded-full shadow-sm font-medium"
                onClick={() => {
                  const customTenure = prompt("Enter simulated loan tenure in months:");
                  if (customTenure !== null) {
                    const parsed = parseInt(customTenure);
                    if (!isNaN(parsed) && parsed > 0) {
                      handleSelectField('tenure_months', parsed, `${parsed} Months`);
                    } else {
                      alert("Please enter a valid positive integer.");
                    }
                  }
                }}
              >
                ➕ Custom Tenure
              </Button>
            </div>
          </div>
        );
      }
    }
    
    return null;
  };


  // Lookup account name helper
  const getAccountName = (accountId: string | null) => {
    if (!accountId) return '';
    const acc = accounts.find(a => a.id === accountId);
    return acc ? acc.account_name : '';
  };

  const getPanelHeader = () => {
    switch (currentIntent) {
      case 'transaction':
        return batchDrafts.length > 0
          ? { title: 'Batch Transactions Receipt', subtitle: `${batchDrafts.length} transactions ready for review & submit` }
          : { title: 'Draft Receipt', subtitle: 'Live interactive receipt preview' };
      case 'account':
        return { title: 'Bank Passbook', subtitle: 'New account preview' };
      case 'budget':
        return { title: 'Budget Tracker', subtitle: 'Monthly limit preview' };
      case 'emi_calculator':
        return { title: 'Amortization Simulator', subtitle: 'Loan EMI simulation details' };
      default:
        return { title: 'AI Report Pad', subtitle: 'Insights and help summary' };
    }
  };

  return (
    <div className="container mx-auto p-6 max-w-7xl">
      {/* Title Header */}
      <div className="mb-6">
        <h1 className="text-3xl font-bold bg-gradient-to-r from-teal-400 via-primary to-indigo-500 bg-clip-text text-transparent flex items-center gap-2">
          <Bot className="h-8 w-8 text-primary animate-pulse" />
          Smart AI Chatbot
        </h1>
        <p className="text-muted-foreground mt-1">
          Operate each and every process in SmartFinHub instantly through voice commands or interactive chat.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        
        {/* Left Side: Conversational UI (60% width) */}
        <div className="lg:col-span-7 flex flex-col h-[650px] bg-card/60 backdrop-blur-md border border-muted rounded-2xl shadow-xl overflow-hidden">
          
          {/* Chat Window Container */}
          <ScrollArea className="flex-grow p-4 space-y-4">
            <div className="space-y-4">
              {chatMessages.map(msg => (
                <div
                  key={msg.id}
                  className={`flex gap-3 max-w-[85%] ${
                    msg.role === 'user' ? 'ml-auto flex-row-reverse' : 'mr-auto'
                  }`}
                >
                  {/* Avatar */}
                  <div
                    className={`h-8 w-8 rounded-lg flex items-center justify-center text-xs font-bold shadow-md shrink-0 ${
                      msg.role === 'user'
                        ? 'bg-primary text-primary-foreground border border-white/10'
                        : 'bg-gradient-to-tr from-teal-400 to-indigo-600 text-white border border-white/10'
                    }`}
                  >
                    {msg.role === 'user' ? 'U' : <Sparkles className="h-4 w-4 text-white" />}
                  </div>

                  {/* Bubble Content */}
                  <div className="space-y-2 flex-grow">
                    <div
                      className={`px-4 py-3 rounded-2xl text-sm leading-relaxed shadow-sm whitespace-pre-wrap transition-all duration-200 ${
                        msg.role === 'user'
                          ? 'bg-gradient-to-tr from-teal-500 via-primary to-indigo-600 text-white rounded-tr-none font-semibold shadow-primary/10 border border-white/10'
                          : 'bg-muted/80 dark:bg-slate-800/80 border border-muted dark:border-slate-700/50 text-foreground dark:text-slate-100 rounded-tl-none backdrop-blur-sm shadow-sm'
                      }`}
                    >
                      {msg.content}
                    </div>

                    {/* Render Interactive Confirmation Controls IN the chat block */}
                    {msg.isInteractive && (
                      <div className="bg-slate-950/80 border border-teal-500/20 rounded-xl p-3.5 flex flex-col gap-2.5 animate-in slide-in-from-bottom-2 duration-300 shadow-lg w-full">
                        <div className="flex items-center gap-2">
                          <span className="h-2 w-2 rounded-full bg-teal-400 animate-pulse"></span>
                          <span className="text-[11px] text-slate-300 font-bold uppercase tracking-wider">CONFIRM DRAFT INFORMATION</span>
                        </div>
                        <div className="flex gap-2 w-full">
                          <Button
                            variant="ghost"
                            size="sm"
                            className="text-xs h-8 flex-1 rounded-lg border border-red-500/20 hover:bg-red-500/10 hover:text-red-400 text-red-300 bg-red-950/20"
                            onClick={handleResetDraft}
                          >
                            <Trash2 className="h-3.5 w-3.5 mr-1" /> Discard
                          </Button>
                          <Button
                            variant="default"
                            size="sm"
                            className="bg-teal-500 hover:bg-teal-650 text-slate-950 text-xs h-8 flex-1 rounded-lg font-bold shadow-md shadow-teal-500/10 transition-all hover:scale-[1.02]"
                            onClick={
                              currentIntent === 'transaction' 
                                ? (batchDrafts.length > 0 ? handleSaveBatchTransactions : handleSaveTransaction) 
                                : currentIntent === 'account' 
                                  ? handleSaveAccount 
                                  : handleSaveBudget
                            }
                          >
                            <Check className="h-3.5 w-3.5 mr-1 text-slate-950 font-bold" /> {currentIntent === 'transaction' && batchDrafts.length > 0 ? `Submit & Post All (${batchDrafts.length})` : 'Confirm & Save'}
                          </Button>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              ))}

              {/* Streaming Content Overlay */}
              {streamingText && (
                <div className="flex gap-3 max-w-[85%] mr-auto animate-pulse">
                  <div className="h-8 w-8 rounded-lg bg-gradient-to-tr from-teal-400 to-indigo-600 text-white flex items-center justify-center text-xs font-bold shrink-0 border border-white/10">
                    <Loader2 className="h-4 w-4 animate-spin text-white" />
                  </div>
                  <div className="px-4 py-3 rounded-2xl text-sm leading-relaxed bg-muted/80 dark:bg-slate-800/80 border border-muted dark:border-slate-700/50 text-foreground dark:text-slate-100 rounded-tl-none">
                    {streamingText}
                  </div>
                </div>
              )}

              {/* Loader */}
              {isLoading && !streamingText && (
                <div className="flex gap-3 max-w-[85%] mr-auto">
                  <div className="h-8 w-8 rounded-lg bg-gradient-to-tr from-teal-400 to-indigo-600 text-white flex items-center justify-center text-xs font-bold shrink-0 border border-white/10">
                    <Loader2 className="h-4 w-4 animate-spin text-white" />
                  </div>
                  <div className="px-4 py-3 rounded-2xl text-sm leading-relaxed bg-muted/40 dark:bg-slate-800/40 text-muted-foreground rounded-tl-none flex items-center gap-2 border border-muted/20 dark:border-slate-800/50">
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-teal-400" />
                    AI is preparing response...
                  </div>
                </div>
              )}
              
              <div ref={chatEndRef} />
            </div>
          </ScrollArea>

          {/* Quick replies & Inputs container */}
          <div className="p-4 border-t border-muted bg-card space-y-4">
            
            {/* Quick reply chips */}
            {renderQuickReplyChips()}

            {/* Dynamic Autocomplete Suggestions */}
            {suggestions.length > 0 && (
              <div className="space-y-1.5 animate-in fade-in-50 duration-300">
                <p className="text-[11px] text-teal-400 font-bold uppercase tracking-wider flex items-center gap-1.5 px-1">
                  <Sparkles className="h-3.5 w-3.5 text-teal-400 animate-pulse" />
                  {suggestions[0].type === 'account' ? 'Select Account:' : 'Most Used Reasons:'}
                </p>
                <div className="flex flex-wrap gap-2 max-h-24 overflow-y-auto py-1">
                  {suggestions.map((s, idx) => (
                    <Button
                      key={idx}
                      type="button"
                      variant="outline"
                      size="sm"
                      className="text-xs rounded-full bg-slate-950 text-slate-200 hover:bg-teal-500 hover:text-slate-950 border border-white/10 hover:border-teal-500 transition-all duration-200 shadow-sm font-semibold hover:-translate-y-0.5 active:scale-95"
                      onClick={() => handleSelectSuggestion(s.text, s.type)}
                    >
                      {s.type === 'account' ? '💳 ' : '🏷️ '}
                      {s.text}
                    </Button>
                  ))}
                </div>
              </div>
            )}

            {/* Bottom input row */}
            <div className="flex items-center gap-2">
              {/* Mic trigger button */}
              {recognitionSupported ? (
                <Button
                  type="button"
                  variant={isListening ? 'destructive' : 'outline'}
                  size="icon"
                  className={`h-11 w-11 rounded-full shrink-0 relative transition-all duration-300 shadow-md ${
                    isListening 
                      ? 'animate-pulse ring-4 ring-destructive/40' 
                      : 'hover:border-primary hover:text-primary hover:bg-primary/5'
                  }`}
                  onClick={toggleListening}
                  title={isListening ? 'Stop listening' : 'Start speaking'}
                >
                  {isListening ? (
                    <div className="flex items-center justify-center">
                      <MicOff className="h-5 w-5" />
                      {/* Interactive soundwave ripples */}
                      <span className="absolute inline-flex h-full w-full rounded-full bg-destructive/30 animate-ping duration-1000"></span>
                    </div>
                  ) : (
                    <Mic className="h-5 w-5" />
                  )}
                </Button>
              ) : (
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  className="h-11 w-11 rounded-full shrink-0 opacity-50 cursor-not-allowed"
                  disabled
                  title="Speech recognition not supported in this browser"
                >
                  <MicOff className="h-5 w-5" />
                </Button>
              )}

              {/* Chat Input Text Box */}
              <form 
                onSubmit={(e) => {
                  e.preventDefault();
                  handleSendCommand();
                }}
                className="flex-grow flex items-center gap-2"
              >
                <div className="relative flex-grow">
                  <Input
                    placeholder={
                      isListening 
                        ? "Listening... Speak now..." 
                        : "Type command... e.g. \"spent 500 on dinner\""
                    }
                    value={inputValue}
                    onChange={(e) => setInputValue(e.target.value)}
                    disabled={isListening || isLoading}
                    className="pr-12 h-11 bg-muted/40 border-muted focus-visible:ring-primary focus-visible:border-primary/80 transition-all rounded-full"
                  />
                  {inputValue && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="absolute right-2 top-1/2 -translate-y-1/2 h-8 w-8 rounded-full"
                      onClick={() => setInputValue('')}
                    >
                      <X className="h-4 w-4 text-muted-foreground" />
                    </Button>
                  )}
                </div>
                <Button
                  type="submit"
                  size="icon"
                  className="h-11 w-11 rounded-full shadow-lg bg-primary hover:bg-primary/95 text-primary-foreground shrink-0"
                  disabled={!inputValue.trim() || isLoading || isListening}
                >
                  <Send className="h-4 w-4" />
                </Button>
              </form>
            </div>
            
            <p className="text-[10px] text-muted-foreground text-center flex items-center justify-center gap-1">
              <Volume2 className="h-3 w-3" />
              Tip: Mixed language commands are supported! Say "HDFC card se groceries pe 400 kharch kiye."
            </p>
          </div>
        </div>

        {/* Right Side: Morphing Draft & Report Panel (40% width) */}
        <div className="lg:col-span-5 flex flex-col justify-start">
          
          <Card className="border border-muted bg-card/40 backdrop-blur-lg shadow-xl overflow-hidden flex flex-col h-full rounded-2xl">
            <CardHeader className="pb-3 border-b bg-muted/20">
              <div className="flex justify-between items-center">
                <div>
                  <CardTitle className="text-lg font-bold flex items-center gap-1.5 text-foreground">
                    {getPanelHeader().title}
                  </CardTitle>
                  <CardDescription className="text-xs">{getPanelHeader().subtitle}</CardDescription>
                </div>
                <div>
                  {currentIntent === 'transaction' && (
                    draft.transaction_type ? (
                      missingFields.length === 0 ? (
                        <Badge className="bg-emerald-500/20 text-emerald-400 hover:bg-emerald-500/30 font-semibold text-xs border border-emerald-500/30 flex items-center gap-1">
                          <Check className="h-3 w-3" />
                          READY TO SAVE
                        </Badge>
                      ) : (
                        <Badge className="bg-amber-500/20 text-amber-400 hover:bg-amber-500/30 font-semibold text-xs border border-amber-500/30 flex items-center gap-1 animate-pulse">
                          <AlertCircle className="h-3 w-3" />
                          DRAFTING ({missingFields.length} missing)
                        </Badge>
                      )
                    ) : (
                      <Badge variant="outline" className="text-muted-foreground border-muted text-xs">
                        WAITING INPUT
                      </Badge>
                    )
                  )}
                  {currentIntent === 'account' && (
                    draftAccount.account_type ? (
                      missingFields.length === 0 ? (
                        <Badge className="bg-emerald-500/20 text-emerald-400 hover:bg-emerald-500/30 font-semibold text-xs border border-emerald-500/30 flex items-center gap-1">
                          <Check className="h-3 w-3" />
                          READY TO SAVE
                        </Badge>
                      ) : (
                        <Badge className="bg-amber-500/20 text-amber-400 hover:bg-amber-500/30 font-semibold text-xs border border-amber-500/30 flex items-center gap-1 animate-pulse">
                          <AlertCircle className="h-3 w-3" />
                          DRAFTING ({missingFields.length} missing)
                        </Badge>
                      )
                    ) : (
                      <Badge variant="outline" className="text-muted-foreground border-muted text-xs">
                        WAITING INPUT
                      </Badge>
                    )
                  )}
                  {currentIntent === 'budget' && (
                    draftBudget.month ? (
                      missingFields.length === 0 ? (
                        <Badge className="bg-emerald-500/20 text-emerald-400 hover:bg-emerald-500/30 font-semibold text-xs border border-emerald-500/30 flex items-center gap-1">
                          <Check className="h-3 w-3" />
                          READY TO SAVE
                        </Badge>
                      ) : (
                        <Badge className="bg-amber-500/20 text-amber-400 hover:bg-amber-500/30 font-semibold text-xs border border-amber-500/30 flex items-center gap-1 animate-pulse">
                          <AlertCircle className="h-3 w-3" />
                          DRAFTING ({missingFields.length} missing)
                        </Badge>
                      )
                    ) : (
                      <Badge variant="outline" className="text-muted-foreground border-muted text-xs">
                        WAITING INPUT
                      </Badge>
                    )
                  )}
                  {currentIntent === 'emi_calculator' && (
                    <Badge className="bg-blue-500/20 text-blue-400 border border-blue-500/30 font-semibold text-xs">
                      EMI SIMULATED
                    </Badge>
                  )}
                  {!['transaction', 'account', 'budget', 'emi_calculator'].includes(currentIntent) && (
                    <Badge className="bg-indigo-500/20 text-indigo-400 border border-indigo-500/30 font-semibold text-xs">
                      AI REPORT
                    </Badge>
                  )}
                </div>
              </div>
            </CardHeader>

            <CardContent className="p-6 flex-grow flex flex-col justify-between space-y-6">
              
              {/* Intent-based Morphing Details Area */}
              <div className="space-y-6 flex-grow">
                
                {/* 1. TRANSACTION PREVIEW (BATCH MODE) */}
                {currentIntent === 'transaction' && batchDrafts.length > 0 && (
                  <div className="space-y-4 animate-in slide-in-from-top-3 duration-300">
                    <div className="p-4 bg-slate-950/80 border border-teal-500/30 rounded-2xl text-xs space-y-3 shadow-2xl relative overflow-hidden">
                      <div className="absolute top-0 inset-x-0 h-1 bg-gradient-to-r from-teal-500 via-primary to-indigo-500"></div>
                      
                      <div className="flex justify-between items-center">
                        <span className="font-bold text-teal-400 uppercase tracking-widest text-[11px] flex items-center gap-1.5 font-mono">
                          <Calendar className="h-4 w-4 text-teal-400" /> BATCH TRANSACTION REVIEW
                        </span>
                        <Badge className="bg-teal-500/20 text-teal-300 border border-teal-500/30 text-[10px] font-bold px-2 py-0.5">
                          {batchDrafts.length} Transactions
                        </Badge>
                      </div>

                      <div className="bg-slate-900/80 rounded-xl p-3 border border-white/5 flex justify-around text-center">
                        <div>
                          <div className="text-[10px] text-slate-400 font-semibold uppercase">Total Expenses</div>
                          <div className="text-sm font-bold font-mono text-rose-400">
                            ₹{batchDrafts.filter(t => t.transaction_type === 'expense').reduce((sum, t) => sum + (Number(t.amount) || 0), 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                          </div>
                        </div>
                        <div className="w-px bg-slate-800"></div>
                        <div>
                          <div className="text-[10px] text-slate-400 font-semibold uppercase">Total Income</div>
                          <div className="text-sm font-bold font-mono text-emerald-400">
                            ₹{batchDrafts.filter(t => t.transaction_type === 'income').reduce((sum, t) => sum + (Number(t.amount) || 0), 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                          </div>
                        </div>
                      </div>

                      <p className="text-[10px] text-slate-400 italic">
                        Verify categories and accounts below. Transactions are accepted only after clicking <strong>Submit</strong>.
                      </p>

                      {/* Scrollable list of items */}
                      <ScrollArea className="max-h-[300px] pr-2">
                        <div className="space-y-3">
                          {batchDrafts.map((item, idx) => {
                            const isExpense = item.transaction_type === 'expense';
                            const isIncome = item.transaction_type === 'income';
                            const isWithdrawal = item.transaction_type === 'withdrawal';
                            const isTransfer = item.transaction_type === 'transfer';

                            return (
                              <div
                                key={idx}
                                className="p-3 bg-slate-900/90 border border-slate-800 hover:border-slate-700 rounded-xl space-y-2 text-xs relative group"
                              >
                                <div className="flex justify-between items-center">
                                  <div className="flex items-center gap-2">
                                    <span className="font-bold text-slate-300 font-mono text-[11px]">
                                      #{idx + 1} of {batchDrafts.length}
                                    </span>
                                    <Badge className={
                                      isExpense ? "bg-rose-500/20 text-rose-300 border border-rose-500/30 text-[10px]" :
                                      isIncome ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 text-[10px]" :
                                      isWithdrawal ? "bg-amber-500/20 text-amber-300 border border-amber-500/30 text-[10px]" :
                                      "bg-sky-500/20 text-sky-300 border border-sky-500/30 text-[10px]"
                                    }>
                                      {isExpense ? 'Expense' : isIncome ? 'Income' : isWithdrawal ? 'Withdrawal' : 'Transfer'}
                                    </Badge>
                                  </div>
                                  <div className="flex items-center gap-2">
                                    <span className="font-bold font-mono text-teal-300 text-sm">
                                      ₹{Number(item.amount).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                                    </span>
                                    <Button
                                      variant="ghost"
                                      size="icon"
                                      className="h-6 w-6 text-slate-400 hover:text-rose-400"
                                      onClick={() => handleRemoveBatchDraftItem(idx)}
                                      title="Remove transaction"
                                    >
                                      <Trash2 className="h-3.5 w-3.5" />
                                    </Button>
                                  </div>
                                </div>

                                <div className="grid grid-cols-2 gap-2 pt-1">
                                  {isWithdrawal ? (
                                    <>
                                      <div>
                                        <label className="text-[10px] text-slate-400 block mb-0.5 font-medium">
                                          Withdrawn From (Bank) *
                                        </label>
                                        <Select
                                          value={item.from_account_id || ''}
                                          onValueChange={(val) => handleUpdateBatchDraftItem(idx, { from_account_id: val })}
                                        >
                                          <SelectTrigger className="h-7 text-[11px] bg-slate-950/60 border-slate-700">
                                            <SelectValue placeholder="Select Bank" />
                                          </SelectTrigger>
                                          <SelectContent>
                                            {accounts.filter(a => a.account_type === 'bank' || a.account_type === 'credit_card').map(acc => (
                                              <SelectItem key={acc.id} value={acc.id} className="text-xs">
                                                {acc.account_name} ({acc.account_type})
                                              </SelectItem>
                                            ))}
                                          </SelectContent>
                                        </Select>
                                      </div>
                                      <div>
                                        <label className="text-[10px] text-slate-400 block mb-0.5 font-medium">
                                          Deposited In (Cash Wallet) *
                                        </label>
                                        <Select
                                          value={item.to_account_id || ''}
                                          onValueChange={(val) => handleUpdateBatchDraftItem(idx, { to_account_id: val })}
                                        >
                                          <SelectTrigger className="h-7 text-[11px] bg-slate-950/60 border-slate-700">
                                            <SelectValue placeholder="Select Cash Account" />
                                          </SelectTrigger>
                                          <SelectContent>
                                            {accounts.filter(a => a.account_type === 'cash' || a.account_type === 'bank').map(acc => (
                                              <SelectItem key={acc.id} value={acc.id} className="text-xs">
                                                {acc.account_name} ({acc.account_type})
                                              </SelectItem>
                                            ))}
                                          </SelectContent>
                                        </Select>
                                      </div>
                                    </>
                                  ) : isTransfer ? (
                                    <>
                                      <div>
                                        <label className="text-[10px] text-slate-400 block mb-0.5 font-medium">
                                          Transfer From *
                                        </label>
                                        <Select
                                          value={item.from_account_id || ''}
                                          onValueChange={(val) => handleUpdateBatchDraftItem(idx, { from_account_id: val })}
                                        >
                                          <SelectTrigger className="h-7 text-[11px] bg-slate-950/60 border-slate-700">
                                            <SelectValue placeholder="Select Source Account" />
                                          </SelectTrigger>
                                          <SelectContent>
                                            {accounts.map(acc => (
                                              <SelectItem key={acc.id} value={acc.id} className="text-xs">
                                                {acc.account_name} ({acc.account_type})
                                              </SelectItem>
                                            ))}
                                          </SelectContent>
                                        </Select>
                                      </div>
                                      <div>
                                        <label className="text-[10px] text-slate-400 block mb-0.5 font-medium">
                                          Transfer To *
                                        </label>
                                        <Select
                                          value={item.to_account_id || ''}
                                          onValueChange={(val) => handleUpdateBatchDraftItem(idx, { to_account_id: val })}
                                        >
                                          <SelectTrigger className="h-7 text-[11px] bg-slate-950/60 border-slate-700">
                                            <SelectValue placeholder="Select Dest Account" />
                                          </SelectTrigger>
                                          <SelectContent>
                                            {accounts.map(acc => (
                                              <SelectItem key={acc.id} value={acc.id} className="text-xs">
                                                {acc.account_name} ({acc.account_type})
                                              </SelectItem>
                                            ))}
                                          </SelectContent>
                                        </Select>
                                      </div>
                                    </>
                                  ) : (
                                    <>
                                      <div>
                                        <label className="text-[10px] text-slate-400 block mb-0.5 font-medium">
                                          Category (Required) *
                                        </label>
                                        {isExpense ? (
                                          <Select
                                            value={item.category || ''}
                                            onValueChange={(val) => handleUpdateBatchDraftItem(idx, { category: val })}
                                          >
                                            <SelectTrigger className="h-7 text-[11px] bg-slate-950/60 border-slate-700">
                                              <SelectValue placeholder="Select Category" />
                                            </SelectTrigger>
                                            <SelectContent>
                                              {categories.map(c => (
                                                <SelectItem key={c.id || c.name} value={c.name} className="text-xs">
                                                  {c.name}
                                                </SelectItem>
                                              ))}
                                              <SelectItem value="Others" className="text-xs">Others</SelectItem>
                                            </SelectContent>
                                          </Select>
                                        ) : (
                                          <Select
                                            value={item.income_category || 'others'}
                                            onValueChange={(val: any) => handleUpdateBatchDraftItem(idx, { income_category: val })}
                                          >
                                            <SelectTrigger className="h-7 text-[11px] bg-slate-950/60 border-slate-700">
                                              <SelectValue placeholder="Select Income Category" />
                                            </SelectTrigger>
                                            <SelectContent>
                                              {INCOME_CATEGORIES.map(c => (
                                                <SelectItem key={c.key} value={c.key} className="text-xs">
                                                  {c.icon} {c.name}
                                                </SelectItem>
                                              ))}
                                            </SelectContent>
                                          </Select>
                                        )}
                                      </div>

                                      <div>
                                        <label className="text-[10px] text-slate-400 block mb-0.5 font-medium">
                                          {isExpense ? 'Paid From Account *' : 'Received In Account *'}
                                        </label>
                                        <Select
                                          value={isExpense ? (item.from_account_id || '') : (item.to_account_id || '')}
                                          onValueChange={(val) => handleUpdateBatchDraftItem(idx, isExpense ? { from_account_id: val } : { to_account_id: val })}
                                        >
                                          <SelectTrigger className="h-7 text-[11px] bg-slate-950/60 border-slate-700">
                                            <SelectValue placeholder="Select Account" />
                                          </SelectTrigger>
                                          <SelectContent>
                                            {accounts.map(acc => (
                                              <SelectItem key={acc.id} value={acc.id} className="text-xs">
                                                {acc.account_name} ({acc.account_type})
                                              </SelectItem>
                                            ))}
                                          </SelectContent>
                                        </Select>
                                      </div>
                                    </>
                                  )}
                                </div>

                                <div className="text-[11px] text-slate-400 truncate pt-0.5">
                                  <strong>Desc:</strong> {item.description || 'N/A'} • <strong>Date:</strong> {item.transaction_date || 'Today'}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </ScrollArea>
                    </div>
                  </div>
                )}

                {/* 1. TRANSACTION PREVIEW (SINGLE MODE) */}
                {currentIntent === 'transaction' && batchDrafts.length === 0 && (
                  <div className="space-y-4 animate-in slide-in-from-top-3 duration-300">
                    <div className="p-5 bg-slate-950/70 dark:bg-slate-950/70 border border-white/5 rounded-2xl text-xs space-y-4 shadow-2xl relative overflow-hidden">
                      {/* Top color tag */}
                      <div className="absolute top-0 inset-x-0 h-1 bg-gradient-to-r from-teal-500 via-primary to-indigo-500 opacity-80"></div>
                      
                      <div className="flex justify-between items-center">
                        <span className="font-bold text-slate-400 uppercase tracking-widest text-[10px] flex items-center gap-1.5 font-mono">
                          <Calendar className="h-4 w-4 text-teal-400" /> DIGITAL RECEIPT
                        </span>
                        {draft.transaction_type && (
                          <Badge className="bg-teal-500/10 text-teal-300 border border-teal-500/20 text-[10px] capitalize font-bold px-2.5 py-0.5 rounded-full">
                            {draft.transaction_type.replace('_', ' ')}
                          </Badge>
                        )}
                      </div>
                      
                      <div className="border-t border-dashed border-slate-800 my-2"></div>
                      
                      <div className="flex flex-col items-center justify-center py-4 bg-slate-900/60 rounded-xl border border-white/5">
                        <span className="text-[10px] text-slate-400 font-semibold uppercase tracking-wider">Amount Due / Recorded</span>
                        <div className="text-3xl font-black font-mono text-teal-400 tracking-tight mt-1">
                          ₹{draft.amount ? Number(draft.amount).toLocaleString('en-IN', { minimumFractionDigits: 2 }) : '0.00'}
                        </div>
                      </div>
                      
                      <div className="space-y-2.5 pt-1 text-slate-350">
                        <div className="flex justify-between border-b border-white/5 pb-2">
                          <span className="text-slate-400 font-medium">Category:</span>
                          <strong className="text-white font-semibold">
                            📁 {draft.category || (draft.income_category ? getIncomeCategoryName(draft.income_category) : null) || 'Unspecified'}
                          </strong>
                        </div>
                        {(!draft.transaction_type || draft.transaction_type !== 'income') && (
                          <div className="flex justify-between border-b border-white/5 pb-2">
                            <span className="text-slate-400 font-medium">Paid From:</span>
                            {draft.from_account_id ? (
                              <strong className="text-white font-semibold truncate max-w-[210px]">
                                💳 {getAccountName(draft.from_account_id)}
                              </strong>
                            ) : (
                              <span className="text-[10px] px-2 py-0.5 rounded border border-dashed border-amber-500/50 text-amber-500 bg-amber-500/5 font-semibold animate-pulse">
                                Needs Account Selection
                              </span>
                            )}
                          </div>
                        )}
                        {draft.transaction_type && draft.transaction_type !== 'expense' && (
                          <div className="flex justify-between border-b border-white/5 pb-2">
                            <span className="text-slate-400 font-medium">Received In / Destination:</span>
                            {draft.to_account_id ? (
                              <strong className="text-white font-semibold truncate max-w-[210px]">
                                🏦 {getAccountName(draft.to_account_id)}
                              </strong>
                            ) : (
                              <span className="text-[10px] px-2 py-0.5 rounded border border-dashed border-amber-500/50 text-amber-500 bg-amber-500/5 font-semibold animate-pulse">
                                Needs Account Selection
                              </span>
                            )}
                          </div>
                        )}
                        <div className="flex justify-between border-b border-white/5 pb-2">
                          <span className="text-slate-400 font-medium">Description:</span>
                          <strong className="text-white font-semibold truncate max-w-[210px] italic">
                            "{draft.description || 'N/A'}"
                          </strong>
                        </div>
                        <div className="flex justify-between pb-1">
                          <span className="text-slate-400 font-medium">Date:</span>
                          <strong className="text-white font-semibold flex items-center gap-1">
                            <Calendar className="h-3.5 w-3.5 text-teal-400" /> {draft.transaction_date || 'Today'}
                          </strong>
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {/* 2. ACCOUNT PASSBOOK PREVIEW */}
                {currentIntent === 'account' && (
                  <div className="space-y-6 animate-in fade-in-50 duration-300">
                    <div className="relative h-48 w-full bg-gradient-to-br from-slate-900 via-indigo-950 to-slate-900 border border-white/10 rounded-2xl p-5 text-white flex flex-col justify-between shadow-2xl overflow-hidden aspect-[1.7/1]">
                      {/* Glowing orb in the card background */}
                      <div className="absolute -right-10 -top-10 w-32 h-32 bg-primary/20 rounded-full blur-2xl pointer-events-none"></div>
                      
                      <div className="flex justify-between items-start relative z-10">
                        <div>
                          <span className="text-[9px] uppercase tracking-widest text-indigo-300 font-bold">VIRTUAL CARD PASSBOOK</span>
                          <h3 className="text-base font-black text-white mt-1 tracking-wide truncate max-w-[230px]">
                            {draftAccount.account_name || 'New Account'}
                          </h3>
                          <p className="text-[10px] text-indigo-200/70 mt-0.5">{draftAccount.institution_name || 'SmartFinHub Bank'}</p>
                        </div>
                        <div className="bg-white/10 border border-white/10 px-2.5 py-1.5 rounded-xl text-lg shadow-inner">
                          {draftAccount.account_type === 'credit_card' ? '💳' : draftAccount.account_type === 'loan' ? '📈' : draftAccount.account_type === 'cash' ? '💵' : '🏦'}
                        </div>
                      </div>

                      {/* Simulating card microchip */}
                      <div className="h-5.5 w-8 rounded bg-gradient-to-br from-amber-400 to-yellow-600 opacity-90 shadow-md relative overflow-hidden border border-amber-300/20 z-10">
                        <div className="absolute inset-y-0 left-1/3 w-px bg-amber-950/20"></div>
                        <div className="absolute inset-y-0 left-2/3 w-px bg-amber-950/20"></div>
                        <div className="absolute inset-x-0 top-1/2 h-px bg-amber-950/20"></div>
                      </div>

                      <div className="flex justify-between items-end relative z-10">
                        <div>
                          <span className="text-[9px] text-indigo-300 block uppercase font-bold tracking-wider">
                            {draftAccount.account_type === 'credit_card' ? 'Credit Limit' : draftAccount.account_type === 'loan' ? 'Principal Amount' : 'Initial Balance'}
                          </span>
                          <span className="text-xl font-mono font-extrabold text-white tracking-tight">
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

                    <div className="space-y-4 text-sm mt-4">
                      <div className="flex justify-between items-center py-2 border-b border-muted/50">
                        <span className="text-muted-foreground font-medium">Account Type</span>
                        <span className="font-semibold capitalize text-primary">
                          {draftAccount.account_type || 'Unspecified'}
                        </span>
                      </div>
                      
                      {draftAccount.account_type !== 'cash' && (
                        <>
                          <div className="flex justify-between items-center py-2 border-b border-muted/50">
                            <span className="text-muted-foreground font-medium">Country</span>
                            <span className="font-semibold text-foreground">
                              {draftAccount.country ? (
                                draftAccount.country === 'IN' ? '🇮🇳 India' :
                                draftAccount.country === 'US' ? '🇺🇸 United States' :
                                draftAccount.country === 'GB' ? '🇬🇧 United Kingdom' :
                                draftAccount.country === 'EU' ? '🇪🇺 European Union' :
                                draftAccount.country
                              ) : (
                                <span className="text-xs text-amber-500 font-medium animate-pulse">Needs Country</span>
                              )}
                            </span>
                          </div>
                          
                          <div className="flex justify-between items-center py-2 border-b border-muted/50">
                            <span className="text-muted-foreground font-medium">Bank Name</span>
                            <span className="font-semibold text-foreground">
                              {draftAccount.institution_name || (
                                <span className="text-xs text-amber-500 font-medium animate-pulse">Needs Bank Name</span>
                              )}
                            </span>
                          </div>
                        </>
                      )}

                      <div className="flex justify-between items-center py-2 border-b border-muted/50">
                        <span className="text-muted-foreground font-medium">Currency</span>
                        <span className="font-semibold text-foreground font-mono">
                          {draftAccount.currency || 'INR'}
                        </span>
                      </div>

                      {draftAccount.account_type === 'credit_card' && (
                        <div className="flex justify-between items-center py-2 border-b border-muted/50">
                          <span className="text-muted-foreground font-medium">Credit Limit</span>
                          <span className="font-semibold text-foreground font-mono">
                            {draftAccount.credit_limit ? `₹${Number(draftAccount.credit_limit).toLocaleString('en-IN')}` : '₹0.00'}
                          </span>
                        </div>
                      )}

                      {draftAccount.account_type === 'loan' && (
                        <>
                          <div className="flex justify-between items-center py-2 border-b border-muted/50">
                            <span className="text-muted-foreground font-medium">Principal Amount</span>
                            <span className="font-semibold text-foreground font-mono">
                              {draftAccount.loan_principal ? `₹${Number(draftAccount.loan_principal).toLocaleString('en-IN')}` : '₹0.00'}
                            </span>
                          </div>
                          <div className="flex justify-between items-center py-2 border-b border-muted/50">
                            <span className="text-muted-foreground font-medium">Interest Rate</span>
                            <span className="font-semibold text-foreground">
                              {draftAccount.current_interest_rate !== null ? `${draftAccount.current_interest_rate}% p.a.` : 'N/A'}
                            </span>
                          </div>
                          <div className="flex justify-between items-center py-2 border-b border-muted/50">
                            <span className="text-muted-foreground font-medium">Tenure Months</span>
                            <span className="font-semibold text-foreground">
                              {draftAccount.loan_tenure_months ? `${draftAccount.loan_tenure_months} Months (${(draftAccount.loan_tenure_months / 12).toFixed(1)} yrs)` : 'N/A'}
                            </span>
                          </div>
                          <div className="flex justify-between items-center py-2 border-b border-muted/50">
                            <span className="text-muted-foreground font-medium">Loan Start Date</span>
                            <span className="font-semibold text-foreground">
                              {draftAccount.loan_start_date ? (
                                <span className="flex items-center gap-1"><Calendar className="h-4 w-4 text-muted-foreground" /> {draftAccount.loan_start_date}</span>
                              ) : (
                                <span className="text-xs text-amber-500 font-medium animate-pulse">Needs Start Date</span>
                              )}
                            </span>
                          </div>
                          <div className="flex justify-between items-center py-2 border-b border-muted/50">
                            <span className="text-muted-foreground font-medium">Payment Due Day</span>
                            <span className="font-semibold text-foreground">
                              {draftAccount.due_date ? (
                                `Day ${draftAccount.due_date} of month`
                              ) : (
                                <span className="text-xs text-amber-500 font-medium animate-pulse">Needs Due Day</span>
                              )}
                            </span>
                          </div>
                        </>
                      )}
                    </div>
                  </div>
                )}

                {/* 3. BUDGET PLANNER PREVIEW */}
                {currentIntent === 'budget' && (
                  <div className="space-y-6 animate-in fade-in-50 duration-300">
                    <div className="bg-gradient-to-br from-teal-950/40 via-muted/40 to-card border border-muted/80 rounded-xl p-5 flex flex-col space-y-4 relative overflow-hidden group shadow-inner">
                      <div className="flex justify-between items-center">
                        <div>
                          <span className="text-xs text-muted-foreground uppercase font-semibold tracking-wider">Overall Budget Limit</span>
                          <div className="flex items-baseline text-foreground font-bold mt-1">
                            <span className="text-xl mr-1 text-muted-foreground font-mono">₹</span>
                            <span className="text-3xl tracking-tight text-white font-mono">
                              {(draftBudget.budgeted_expenses || 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                            </span>
                          </div>
                        </div>
                        <div className="bg-teal-500/10 text-teal-400 p-2.5 rounded-xl border border-teal-500/20 text-2xl">
                          📅
                        </div>
                      </div>
                      
                      <div className="border-t border-muted/50 pt-3 text-xs flex justify-between text-muted-foreground font-semibold">
                        <span>Budget Month</span>
                        <span className="text-foreground">
                          {draftBudget.month ? new Date(2000, draftBudget.month - 1).toLocaleString('default', { month: 'long' }) : 'N/A'} {draftBudget.year || 'N/A'}
                        </span>
                      </div>
                    </div>

                    {draftBudget.category_budgets && Object.keys(draftBudget.category_budgets).length > 0 && (
                      <div className="space-y-3">
                        <h4 className="text-xs text-muted-foreground uppercase font-bold tracking-wider">Category Limits</h4>
                        <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
                          {Object.entries(draftBudget.category_budgets).map(([cat, amt]) => (
                            <div key={cat} className="bg-muted/40 border border-muted/50 rounded-lg p-2.5 flex justify-between items-center text-xs">
                              <span className="font-semibold text-foreground">{cat}</span>
                              <span className="font-mono text-foreground font-bold">₹{amt.toLocaleString('en-IN')}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* 4. EMI CALCULATOR SIMULATOR PREVIEW */}
                {currentIntent === 'emi_calculator' && (
                  <div className="space-y-6 animate-in fade-in-50 duration-300">
                    <div className="bg-gradient-to-br from-indigo-950/40 via-muted/40 to-card border border-muted/80 rounded-xl p-5 flex flex-col space-y-4 relative overflow-hidden group shadow-inner">
                      <div className="text-center">
                        <span className="text-xs text-indigo-300 uppercase font-semibold tracking-wider">Monthly Loan EMI</span>
                        <div className="flex items-baseline justify-center text-foreground font-bold mt-1">
                          <span className="text-xl mr-1 text-indigo-400 font-mono">₹</span>
                          <span className="text-3xl tracking-tight text-white font-mono">
                            {draftEMI.monthly_emi ? draftEMI.monthly_emi.toLocaleString('en-IN', { minimumFractionDigits: 2 }) : '0.00'}
                          </span>
                        </div>
                      </div>
                      
                      <div className="grid grid-cols-2 gap-4 text-xs pt-3 border-t border-muted/50">
                        <div className="text-center bg-muted/30 p-2 rounded-lg border border-muted/50">
                          <span className="text-muted-foreground block mb-0.5">Total Interest</span>
                          <span className="font-bold text-foreground font-mono">
                            {draftEMI.total_interest ? `₹${draftEMI.total_interest.toLocaleString('en-IN')}` : '₹0.00'}
                          </span>
                        </div>
                        <div className="text-center bg-muted/30 p-2 rounded-lg border border-muted/50">
                          <span className="text-muted-foreground block mb-0.5">Total Payable</span>
                          <span className="font-bold text-white font-mono">
                            {draftEMI.total_payable ? `₹${draftEMI.total_payable.toLocaleString('en-IN')}` : '₹0.00'}
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="space-y-4 text-sm mt-4">
                      <div className="flex justify-between items-center py-2 border-b border-muted/50">
                        <span className="text-muted-foreground font-medium">Loan Principal</span>
                        <span className="font-semibold text-foreground font-mono">
                          {draftEMI.principal ? `₹${draftEMI.principal.toLocaleString('en-IN')}` : '₹0.00'}
                        </span>
                      </div>
                      <div className="flex justify-between items-center py-2 border-b border-muted/50">
                        <span className="text-muted-foreground font-medium">Annual Interest Rate</span>
                        <span className="font-semibold text-foreground">
                          {draftEMI.annual_rate ? `${draftEMI.annual_rate}% p.a.` : '0.0%'}
                        </span>
                      </div>
                      <div className="flex justify-between items-center py-2 border-b border-muted/50">
                        <span className="text-muted-foreground font-medium">Tenure (Months)</span>
                        <span className="font-semibold text-foreground">
                          {draftEMI.tenure_months ? `${draftEMI.tenure_months} Months (${(draftEMI.tenure_months / 12).toFixed(1)} yrs)` : '0 Months'}
                        </span>
                      </div>
                    </div>
                  </div>
                )}

                {/* 5. AI REPORT PAD / AUDIT INSIGHTS */}
                {!['transaction', 'account', 'budget', 'emi_calculator'].includes(currentIntent) && (
                  <div className="space-y-4 animate-in fade-in-50 duration-300 flex flex-col h-full">
                    <div className="bg-gradient-to-br from-indigo-950/30 via-muted/20 to-card border border-muted/60 rounded-xl p-5 flex flex-col h-full min-h-[300px] shadow-inner">
                      <div className="flex items-center gap-2 border-b border-muted/40 pb-3 mb-3">
                        <Sparkles className="h-5 w-5 text-indigo-400" />
                        <span className="text-xs font-bold text-foreground uppercase tracking-wide">AI Financial Report Pad</span>
                      </div>
                      
                      <div className="flex-grow overflow-y-auto max-h-[320px] pr-2 text-xs leading-relaxed text-foreground select-text whitespace-pre-wrap font-medium">
                        {chatMessages.filter(m => m.role === 'model').slice(-1)[0]?.content || "No report generated yet. Type an inquiry or ask for an audit to see detailed analysis reports here!"}
                      </div>
                    </div>
                  </div>
                )}

              </div>

              {/* Card Save / Reset Buttons for Interactive Intents */}
              {['transaction', 'account', 'budget'].includes(currentIntent) && (
                <div className="space-y-3 pt-6 border-t border-muted/40">
                  
                  {missingFields.length > 0 && batchDrafts.length === 0 && (
                    <div className="text-xs text-amber-400 bg-amber-950/20 border border-amber-500/20 rounded-lg p-3 flex gap-2">
                      <AlertCircle className="h-4 w-4 shrink-0 text-amber-500 mt-0.5" />
                      <span>
                        Draft cannot be saved yet. Please specify the missing details: <strong>{missingFields.map(f => f.replace('_id', '').replace('_', ' ')).join(', ')}</strong>.
                      </span>
                    </div>
                  )}

                  <div className="flex gap-2">
                    <Button
                      variant="outline"
                      className="border-muted hover:bg-destructive/10 hover:text-destructive shrink-0 w-12 h-12 rounded-xl text-foreground"
                      onClick={handleResetDraft}
                      title={batchDrafts.length > 0 ? "Discard all batch drafts" : "Discard current draft"}
                    >
                      <Trash2 className="h-5 w-5 animate-none text-foreground" />
                    </Button>
                    
                    <Button
                      className={`flex-grow h-12 text-sm font-semibold rounded-xl shadow-lg transition-all duration-300 ${
                        (currentIntent === 'transaction' && batchDrafts.length > 0) || missingFields.length === 0
                          ? 'bg-emerald-600 hover:bg-emerald-700 text-white shadow-emerald-950/30'
                          : 'bg-muted text-muted-foreground cursor-not-allowed border'
                      }`}
                      disabled={currentIntent === 'transaction' && batchDrafts.length > 0 ? isLoading : (missingFields.length > 0 || isLoading)}
                      onClick={handleConfirmSaveDraft}
                    >
                      {isLoading ? (
                        <span className="flex items-center gap-2">
                          <Loader2 className="h-4 w-4 animate-spin text-white" />
                          Posting Transactions...
                        </span>
                      ) : (
                        <span className="flex items-center justify-center gap-1.5 text-white">
                          <Check className="h-5 w-5 text-white" />
                          {currentIntent === 'transaction' && batchDrafts.length > 0
                            ? `Submit & Post All (${batchDrafts.length}) Transactions`
                            : 'Confirm & Save Draft'}
                        </span>
                      )}
                    </Button>
                  </div>
                </div>
              )}

            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
