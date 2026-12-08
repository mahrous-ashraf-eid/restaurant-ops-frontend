'use strict';
/* Arabic / English switch. Arabic stays the default. The choice is saved in this browser (fh_lang).
   English mode translates the text the page shows using the table below; numbers, dates and money formats are untouched. */
(function () {
  let lang = 'ar';
  try { lang = localStorage.getItem('fh_lang') === 'en' ? 'en' : 'ar'; } catch (e) {}
  window.FH_LANG = lang;
  const root = document.documentElement;
  root.lang = lang; root.dir = lang === 'en' ? 'ltr' : 'rtl';
  window.FH_LOCALE = lang === 'en' ? 'en-GB' : 'ar-EG';

  const EN = {
    'دفتر نور البحر — الحسابات': 'Nour El Bahr Ledger - Accounts', 'تخطَّ إلى المحتوى': 'Skip to content',
    'دفتر الحسابات': 'Accounts ledger', 'البيانات مالية. اترك اسم المستخدم فاضي لو انت الإدارة العليا (المالك).': 'This data is financial. Leave the username empty if you are top management (the owner).',
    'اسم المستخدم (اختياري)': 'Username (optional)', 'كلمة المرور': 'Password', 'ادخل على الدفتر': 'Open the ledger',
    'دفتر نور البحر': 'Nour El Bahr Ledger', 'الحسابات': 'Accounts', 'اليوم': 'Today', 'القيود': 'Journal', 'مصروف': 'Expense',
    'التقارير': 'Reports', 'الموظفين': 'Staff', 'المستخدمين': 'Users', 'الإعدادات': 'Settings', 'خروج': 'Logout', 'أقسام الدفتر': 'Ledger sections',
    'دفتر نور البحر · نسخة': 'Nour El Bahr Ledger · version', 'الأرقام من قيود الدفتر. الإقرارات الرسمية يراجعها محاسبك.': 'Numbers come from the ledger entries. Your accountant reviews official filings.',
    'التكلفة الأولية': 'Prime cost', 'إيجار': 'Rent', 'كهرباء ومياه وغاز': 'Electricity, water and gas', 'صيانة وإصلاحات': 'Maintenance and repairs',
    'نظافة ومكافحة': 'Cleaning and pest control', 'تغليف ومستهلكات': 'Packaging and supplies', 'تسويق وإعلان': 'Marketing and ads',
    'نقل وانتقالات': 'Transport', 'عمولات منصات': 'Platform commissions', 'برامج واشتراكات': 'Software and subscriptions',
    'أتعاب مهنية': 'Professional fees', 'اتصالات وإنترنت': 'Phone and internet', 'مصروفات بنكية': 'Bank charges',
    'وجبات العاملين': 'Staff meals', 'هالك': 'Waste', 'تكلفة مبيعات': 'Cost of sales', 'مصروفات أخرى': 'Other expenses',
    'الكاشير': 'Cashier', 'المخزن': 'Warehouse', 'طاقم': 'Taqum HR', 'الأوردرات': 'Orders', 'يدوي': 'Manual', 'النظام': 'System',
    'حصل خطأ': 'Something went wrong', 'دفتر اليوم': 'Today\'s ledger',
    'كل رقم هنا مقيد في دفتر اليومية. اضغط على القيود لو عايز تشوف الحركة سطر بسطر.': 'Every number here is recorded in the journal. Tap Journal to see the movement line by line.',
    'مبيعات النهارده': 'Sales today', 'حركة الخزنة': 'Cash movement', 'ضريبة مستحقة (الشهر)': 'Tax due (month)',
    'صافي بعد خصم ضريبة المشتريات': 'Net after purchase tax', 'صافي ربح الشهر': 'Net profit (month)', 'تكلفة الشهر': 'Cost (month)',
    'إيراد صافي': 'Net revenue', 'تكلفة الأغذية': 'Food cost', 'عمالة': 'Labour', 'مصروفات تشغيل وإدارية': 'Operating and admin expenses', 'صافي الربح': 'Net profit',
    '= تكلفة الأغذية + الهالك + العمالة.': '= food cost + waste + labour.', 'آخر القيود': 'Latest entries',
    'اتجاه الإيراد (آخر 30 يوم)': 'Revenue trend (last 30 days)', 'مفيش إيراد مسجل في آخر 30 يوم': 'No revenue recorded in the last 30 days',
    'الخط هيظهر أول ما يتسجل إيراد.': 'The line appears as soon as revenue is recorded.', 'أعلى يوم:': 'Best day:', 'متوسط اليوم:': 'Daily average:', 'الإجمالي:': 'Total:',
    'الرسوم البيانية': 'Charts', 'مفيش إيراد مسجل الشهر ده لسه': 'No revenue recorded this month yet', 'الرسوم هتظهر أول ما يتسجل إيراد.': 'Charts appear as soon as revenue is recorded.',
    'الإيراد': 'Revenue', 'تكلفة الأغذية والعمالة (prime)': 'Food and labour cost (prime)', 'أين راحت فلوس الإيراد (الشهر)': 'Where the revenue went (month)',
    'الإيراد مقابل التكلفة والربح': 'Revenue vs cost and profit', 'ربح': 'Profit',
    'دفتر اليومية': 'Journal', 'كل قيد بسطرين على الأقل، والمدين يساوي الدائن بالقرش.': 'Every entry has at least two lines, and debit equals credit to the piastre.',
    'من': 'From', 'إلى': 'To', 'اعرض الفترة': 'Show period', 'قيد يدوي': 'Manual entry',
    'للتسويات والحاجات اللي مش جاية من تطبيق تاني. لازم المدين يساوي الدائن.': 'For adjustments and items that do not come from another app. Debit must equal credit.',
    'التاريخ': 'Date', 'البيان': 'Description', 'أضف سطر': 'Add line', 'سجّل القيد': 'Post entry', 'الحساب': 'Account', 'مدين': 'Debit', 'دائن': 'Credit',
    'اتقيد': 'Entry posted', 'الإجمالي': 'Total', 'تسجيل مصروف': 'Record an expense',
    'المصروف بيتقيد على بند من بنود التشغيل، وبيتخصم من الخزنة أو البنك أو المورد.': 'The expense is booked to an operating item and paid from cash, bank or a supplier.',
    'البند': 'Item', 'المبلغ (ج.م)': 'Amount (EGP)', 'مدفوع من': 'Paid from', 'خزنة الفرع — نقدية': 'Branch cash drawer', 'البنك': 'Bank',
    'محفظة إلكترونية': 'E-wallet', 'على حساب المورد (دائن)': 'On supplier account (credit)', 'المستفيد': 'Payee', 'رقم المستند': 'Document number',
    'المبلغ شامل ضريبة القيمة المضافة': 'Amount includes VAT', 'سجّل المصروف': 'Record expense',
    'مفيش مصروفات مسجلة الشهر ده': 'No expenses recorded this month', 'أول مصروف تسجله هيظهر هنا فورًا.': 'The first expense you record shows here right away.',
    'مصروفات الشهر': 'Expenses (month)', 'رقم': 'No.', 'المبلغ': 'Amount', 'اكتب المبلغ': 'Enter the amount', 'اتسجل المصروف': 'Expense recorded',
    'قائمة الدخل': 'Income statement', 'ميزان المراجعة': 'Trial balance', 'الميزانية العمومية': 'Balance sheet', 'التدفق النقدي': 'Cash flow',
    'ضريبة القيمة المضافة': 'VAT', 'أعمار الموردين': 'Supplier ageing', 'طباعة': 'Print', 'التقرير': 'Report', 'اعرض': 'Show',
    'إيراد المبيعات': 'Sales revenue', 'خصومات': 'Discounts', 'مرتجعات': 'Returns', 'ربح إجمالي': 'Gross profit', 'مصروفات تشغيل': 'Operating expenses',
    'مصروفات إدارية': 'Admin expenses', 'إهلاك': 'Depreciation', 'فروق خزنة': 'Cash differences', 'متوازن': 'Balanced', 'مش متوازن': 'Not balanced',
    'الاسم': 'Name', 'في': 'In', 'الأصول': 'Assets', 'نقدية وخزائن': 'Cash and drawers', 'بنك': 'Bank', 'محافظ': 'Wallets', 'مخزون': 'Inventory',
    'أرصدة مدينة': 'Receivables', 'أصول ثابتة': 'Fixed assets', 'الالتزامات وحقوق الملكية': 'Liabilities and equity', 'موردون': 'Suppliers',
    'ضريبة قيمة مضافة': 'VAT payable', 'تأمينات': 'Social insurance', 'ضريبة كسب العمل': 'Payroll tax', 'مرتبات مستحقة': 'Salaries payable',
    'رأس المال': 'Capital', 'أرباح محتجزة': 'Retained earnings', 'أرباح الفترة (غير مقفلة)': 'Profit for the period (not closed)', 'الصافي': 'Net',
    'مفيش حركة نقدية في الفترة': 'No cash movement in the period', 'ضريبة المخرجات (مبيعات)': 'Output tax (sales)',
    'ضريبة المدخلات (مشتريات ومصروفات)': 'Input tax (purchases and expenses)', 'الصافي المستحق': 'Net due', 'النسبة المطبقة': 'Rate applied',
    'الأسعار شاملة الضريبة؟': 'Prices include tax?', 'مفيش أرصدة موردين': 'No supplier balances', 'أي مشتريات على الحساب هتظهر هنا.': 'Any purchases on account show here.',
    'المورد': 'Supplier', 'الرصيد': 'Balance', 'أيام': 'days', 'الفئة': 'Bucket', 'التقرير مش راضي يظهر': 'The report would not load', 'حاول تاني': 'Try again',
    'الإعدادات بتأثر على كل القيود الجديدة. تغيير نسبة الضريبة مش بيرجع يصحح قيود قديمة.': 'Settings affect all new entries. Changing the tax rate does not fix old entries.',
    'البيانات الضريبية': 'Tax details', 'اسم الشركة': 'Company name', 'نسبة ضريبة القيمة المضافة ٪': 'VAT rate %', 'أسعار المنيو شاملة الضريبة': 'Menu prices include tax',
    'حفظ': 'Save', 'تقفيل الشهور': 'Month closing', 'الشهر المقفول بيرفض أي قيد جديد. التقفيل بيتأكد إن ميزان المراجعة متوازن الأول.': 'A closed month rejects any new entry. Closing first checks that the trial balance is balanced.',
    'الشهر': 'Month', 'الحالة': 'Status', 'اقفل الشهر ده': 'Close this month', 'اتحفظت الإعدادات': 'Settings saved', 'اتقفل الشهر': 'Month closed',
    'انت الإدارة العليا وتقدر تعمل كل حاجة. هنا تضيف محاسب أو مدير مالي وتحدد هو يقدر يعمل إيه.': 'You are top management and can do everything. Here you add an accountant or finance manager and set what they can do.',
    'اسم المستخدم': 'Username', 'الدور': 'Role', 'كلمة مرور جديدة': 'New password', 'لسه مفيش مستخدمين': 'No users yet', 'إضافة مستخدم': 'Add user',
    'كلمة المرور (10 حروف على الأقل)': 'Password (at least 10 characters)', 'إضافة': 'Add', 'صلاحيات كل دور': 'Permissions for each role',
    'علّم اللي الدور يقدر يعمله، واضغط حفظ. التغيير بيسري فورًا.': 'Tick what the role can do, then press Save. The change applies at once.',
    'حفظ صلاحيات': 'Save permissions', 'اتضاف المستخدم': 'User added', 'اتغير الدور': 'Role changed', 'تم': 'Done',
    'كلمة المرور الجديدة (10 حروف على الأقل)': 'New password (at least 10 characters)', 'اتغيرت كلمة المرور': 'Password changed', 'اتحفظت الصلاحيات': 'Permissions saved',
    'نسخة احتياطية': 'Backup', 'نزّل نسخة من كل الحسابات، أو ارجع لنسخة قديمة. الاسترجاع بياخد نسخة أمان من الحالي الأول، وبيتطبق لما تقفل البرنامج وتفتحه تاني.': 'Download a copy of all the accounts, or go back to an older copy. Restore first takes a safety copy of the current data and applies when you close and reopen the program.',
    'تنزيل نسخة احتياطية': 'Download backup', 'ملف نسخة للاسترجاع': 'Backup file to restore', 'اكتب RESTORE للتأكيد': 'Type RESTORE to confirm', 'استرجاع النسخة': 'Restore backup',
    'اختار ملف النسخة الأول': 'Choose the backup file first', 'النسخة جاهزة، أعد تشغيل البرنامج': 'Backup is ready, restart the program',
    'المرتبات والسلف والقروض لكل موظف. بيانات الخصم والسلف جاية من برنامج طاقم تلقائيًا، وصرف المرتب بيتسجل من هنا.': 'Salaries, advances and loans for each employee. Deductions and advances come from Taqum HR automatically, and salary payments are recorded here.',
    'الفرع': 'Branch', 'كل الفروع': 'All branches', 'اكتب جزء من الاسم أو الكود': 'Type part of the name or code', 'اتصرف': 'Paid', 'لسه مستحق': 'Still due',
    'أرصدة السلف عند الموظفين': 'Advance balances with employees', 'الموظف': 'Employee', 'رصيد السلف': 'Advance balance', 'مرتب الشهر': 'Month salary', 'المتبقي': 'Remaining',
    'صرف المرتب': 'Pay salary', 'لسه مفيش بيانات موظفين. هتظهر أول ما طاقم يبعت مرتبات أو سلف.': 'No employee data yet. It appears once Taqum HR sends payroll or advances.',
    'السابق': 'Previous', 'التالي': 'Next', 'صرف مرتب': 'Pay salary', 'مرتب': 'Salary', '· المتبقي': '· remaining', 'يتصرف من': 'Paid from', 'خزنة الفرع (نقدي)': 'Branch drawer (cash)',
    'تأكيد الصرف': 'Confirm payment', 'إلغاء': 'Cancel', 'المبلغ لازم يكون أكبر من صفر ومايزيدش عن': 'The amount must be above zero and not more than', 'تم تسجيل صرف المرتب': 'Salary payment recorded',
    'الوضع الفاتح': 'Light mode', 'الوضع المتوسط': 'Medium mode', 'الوضع الداكن': 'Dark mode',
    'المساعد': 'Assistant', '✦ المساعد': '✦ Assistant', 'بيرد من بيانات التطبيق · بمطابقة كلمات': 'Answers from app data · keyword match', 'إرسال': 'Send',
    'بيجاوب من بيانات التطبيق بمطابقة كلمات. مش بيغيّر حاجة.': 'Answers from app data by keyword match. Changes nothing.', 'الجلسة انتهت. سجّل دخول تاني.': 'Session ended. Sign in again.',
    'مفيش عندك صلاحية للمساعد.': 'You do not have access to the assistant.', 'حصل خطأ، جرّب تاني.': 'Something went wrong, try again.', 'مفيش اتصال بالسيرفر. جرّب تاني.': 'No connection to the server. Try again.',
    'حسابات نور البحر: المبيعات والمصروفات والخزنة': 'Nour El Bahr accounts: sales, expenses and cash', 'مبيعات النهارده؟': 'Sales today?', 'مصروفات الشهر': 'Expenses (month)',
    'ربح الشهر': 'Profit (month)', 'رصيد الخزنة': 'Cash balance', 'إزاي أسجل مصروف؟': 'How do I record an expense?',
    'أهلاً! اسألني عن': 'Hi! Ask me about', 'التطبيق': 'the app', '. اختار سؤال من تحت أو اكتب سؤالك.': '. Pick a question below or type your own.',
    'بيرد من بيانات فرعك ·': 'Answers from your branch data ·', 'حسب صلاحية دورك': 'by your role permissions',
    'اسم المستخدم أو كلمة المرور غلط': 'Wrong username or password', 'محاولات كتير. استنى شوية.': 'Too many attempts. Wait a little.', 'محاولات كتير، استنى شوية': 'Too many attempts, wait a little',
    'محاولات كتير. استنى 10 دقايق.': 'Too many attempts. Wait 10 minutes.', 'لازم تسجل دخول': 'You must sign in', 'مفيش صلاحية للعملية دي': 'No permission for this action',
    'القيد مش موجود': 'Entry not found', 'القيد ده اتعكس قبل كده': 'This entry was already reversed', 'ده قيد عكس، مينفعش يتعكس تاني': 'This is a reversal entry, it cannot be reversed again',
    'اكتب سبب العكس': 'Write the reason for the reversal', 'ميزان المراجعة مش متوازن، مينفعش تقفل الشهر': 'The trial balance is not balanced, the month cannot be closed',
    'كلمة المرور 10 حروف على الأقل': 'Password must be at least 10 characters', 'اسم المستخدم موجود، اختار غيره': 'Username already exists, choose another',
    'اسم المستخدم 3 إلى 30 حرف إنجليزي أو رقم': 'Username: 3 to 30 English letters or digits', 'لازم تأكيد الاسترجاع': 'Restore needs confirmation', 'مبلغ كبير جدًا': 'Amount is too large',
    'تاريخ القيد خارج المسموح (أقصى رجوع 400 يوم، وأقصى تقديم 31 يوم)': 'Entry date is outside the allowed range (up to 400 days back and 31 days ahead)',
    'دور غير صالح': 'Invalid role', 'دور أو صلاحيات غير صالحة': 'Invalid role or permissions', 'اسم المورد مطلوب': 'Supplier name is required', 'مش موجود': 'Not found',
    'حصل خطأ في السيرفر': 'Server error', 'تعذر عمل نسخة أمان، الاسترجاع اتلغى': 'Could not make a safety copy, restore cancelled', 'قيمة غير مقبولة في: ': 'Value not accepted in: ',
    'month لازم يكون YYYY-MM': 'month must be YYYY-MM', 'ym لازم يكون YYYY-MM': 'ym must be YYYY-MM',
    'فرع ١': 'Branch 1', 'فرع ٢': 'Branch 2', 'فرع ٤': 'Branch 4', 'فرع ٣': 'Branch 3', 'الإدارة العليا': 'Top management', 'نور البحر': 'Nour El Bahr',
    'ج.م': 'EGP', 'هامش': 'Margin', 'داخل أكتر من خارج': 'More cash in than out', 'خارج أكتر من داخل': 'More cash out than in',
    'مفيش ضريبة مقيدة النهارده': 'No tax recorded today', 'الحالة: مقفول': 'Closed', 'مقفول': 'Closed', 'مفتوح': 'Open', 'مسؤول': 'Admin', 'محاسب': 'Accountant', 'مدير مالي': 'Finance manager',
    'عكس': 'Reverse', 'عكس القيد': 'Reverse entry', 'قيد عكسي': 'Reversal entry', 'مبيعات': 'Sales', 'مشتريات': 'Purchases', 'رواتب': 'Payroll', 'خزنة': 'Cash',
    'مفيش قيود في الفترة دي': 'No entries in this period', 'الفترة': 'Period', 'أخرى': 'Other'
  };
  Object.assign(EN, {
    "منها ضريبة": "of which tax",
    "مفيش إيراد مسجل بعد": "No revenue recorded yet",
    "نسبته": "which is",
    "٪ من الإيراد.": "% of revenue.",
    "٪ من الإيراد": "% of revenue",
    "مفيش قيود لسه": "No entries yet",
    "أول ما الكاشير يقفل وردية أو تسجل مصروف، القيد هيظهر هنا.": "As soon as a cashier closes a shift or you record an expense, the entry shows here.",
    "خط الإيراد اليومي لآخر 30 يوم": "Daily revenue line for the last 30 days",
    "توزيع الإيراد": "Revenue breakdown",
    "مقارنة الإيراد والتكلفة والربح": "Comparison of revenue, cost and profit",
    "مفيش قيود في الفترة دي": "No entries in this period",
    "جرّب توسّع الفترة، أو سجل مصروف من تاب «مصروف».": "Try a wider period, or record an expense from the Expense tab.",
    "مثال: تسوية رصيد البنك": "Example: bank balance adjustment",
    "اسم المورد أو الجهة": "Supplier or party name",
    "فاتورة / إيصال": "Invoice / receipt",
    "هامش الربح": "Profit margin",
    "أيوه": "Yes", "الموردين": "Suppliers",
    "مفيش شهور مقفولة": "No closed months",
    "افتح": "Open",
    "شغال": "Active",
    "موقوف": "Disabled",
    "إيقاف": "Disable",
    "بحث بالاسم أو الكود": "Search by name or code",
    "اكتب جزء من الاسم أو الكود": "Type part of the name or code",
    "شرائح ضريبة كسب العمل 2026 — يراجعها محاسبك سنويًا": "2026 payroll tax brackets - your accountant reviews them yearly",
    "مقفول. افتحه قبل أي قيد جديد.": "Closed. Open it before any new entry.",
    "حساب غير معروف:": "Unknown account:",
    "حساب تجميعي، مينفعش يتقيد عليه": "Group account, entries cannot be posted to it",
    "القيد لازم يكون سطرين على الأقل": "An entry needs at least two lines",
    "القيد مش متوازن: مدين": "Entry not balanced: debit",
    "ودائن": "and credit",
    "بيانات ناقصة": "Missing data",
    "هالك من الكاشير": "Waste from cashier",
    "تحصيل": "Collection",
    "فرق تحصيل": "Collection difference",
    "فاتورة": "Invoice",
    "شراء": "Purchase",
    "ضريبة مدخلات": "Input tax",
    "مشتريات —": "Purchases -",
    "استرداد سلف": "Advance repayment",
    "تأمينات — حصة العامل": "Social insurance - employee share",
    "تأمينات — حصة صاحب العمل": "Social insurance - employer share",
    "حصة العامل": "employee share",
    "حصة صاحب العمل": "employer share",
    "سلفة": "Advance",
    "صرف سلفة": "Advance issued",
    "سداد سلفة": "Advance repayment",
    "سلفة موظف —": "Employee advance -",
    "سداد سلفة —": "Advance repayment -",
    "مرتبات": "Salaries",
    "مصروف —": "Expense -",
    "تسوية": "Settlement",
    "منصة توصيل": "Delivery platform",
    "منصة": "Platform",
    "عمولة المنصة": "Platform commission",
    "تحويل بنكي من المنصة": "Bank transfer from platform",
    "ضريبة على العمولة": "Tax on commission",
    "تكلفة وصفات الأصناف المباعة": "Recipe cost of items sold",
    "تكلفة أغذية مستهلكة": "Food cost consumed",
    "عجز جرد": "Stock count shortage",
    "زيادة جرد": "Stock count surplus",
    "تحويل مخزون": "Stock transfer",
    "خسارة تحويل": "Transfer loss",
    "عجز خزنة": "Cash shortage",
    "زيادة خزنة": "Cash surplus",
    "عجز": "Shortage",
    "زيادة": "Surplus",
    "— تقفيل يوم": "- day close",
    "تقفيل يوم": "day close",
    "مستند": "Doc",
    "خصم": "Discount",
    "صيانة طابعة": "Printer repair",
    "كهرباء": "Electricity",
    "المصدر": "Source",
    "صافي المستحق": "Net due",
    "ضريبة مخرجات": "Output tax",
    "داخل": "In",
    "خارج": "Out",
    "اليومي": "daily",
    "حساب تقديري من القيود. الإقرار الرسمي والفواتير الإلكترونية على منظومة مصلحة الضرائب، ويراجعه محاسبك.": "An estimate from the entries. The official return and e-invoices are on the Tax Authority system and your accountant reviews it.",
    "غير محدد": "Not set",
    "عرض الدفتر والحسابات": "View ledger and accounts",
    "التقارير المالية": "Financial reports",
    "سجل المراجعة": "Audit log",
    "تسجيل قيود ومصروفات": "Record entries and expenses",
    "عكس قيد": "Reverse entry",
    "إقفال الفترات": "Close periods",
    "إعدادات الدفتر": "Ledger settings",
    "إضافة وإقفال الفروع": "Add and close branches",
    "قسم الموظفين (مرتبات وسلف)": "Staff section (salaries and advances)",
    "إقفالات اليوم": "Daily closings",
    "عرض الإعدادات": "View settings",
    "عرض الموردين": "View suppliers",
    "الطلب أكبر من المسموح": "Request is larger than allowed",
    "JSON غير صالح": "Invalid JSON",
    "مبيعات النهارده:": "Sales today:",
    ". صافي إيراد الشهر لحد دلوقتي:": ". Net revenue this month so far:",
    "مصروفات النهارده:": "Expenses today:",
    ". مصروفات التشغيل والإدارة للشهر:": ". Operating and admin expenses this month:",
    ". للتسجيل: تبويب \"مصروف\".": ". To record: the \"Expense\" tab.",
    "مجمل ربح الشهر:": "Gross profit this month:",
    "، وصافي الربح:": ", and net profit:",
    "النقدية (الخزنة + البنك):": "Cash (drawer + bank):",
    ". إجمالي الأصول:": ". Total assets:",
    "تقرير الضريبة للشهر موجود في التقارير. الصافي المستحق:": "The tax report for the month is in Reports. Net due:",
    "أرصدة الموردين وأعمارها في التقارير تحت \"أعمار الموردين\".": "Supplier balances and ageing are in Reports under \"Supplier ageing\".",
    "القيود بتتسجل تلقائي من الكاشير والمشتريات والمرتبات. القيد اليدوي من تبويب \"القيود\". كل قيد لازم المدين يساوي الدائن بالقرش.": "Entries are posted automatically from the cashier, purchases and payroll. Manual entries are in the \"Journal\" tab. Debit must equal credit to the piastre.",
    "سجّل مصروف من تبويب \"مصروف\". اعرض القيود من \"القيود\". الميزانية وقائمة الدخل من \"التقارير\". اقفل الشهر من \"الإعدادات\".": "Record an expense from the \"Expense\" tab. View entries in \"Journal\". The balance sheet and income statement are in \"Reports\". Close the month in \"Settings\".",
    "أقدر أجاوب عن: مبيعات النهارده، المصروفات، الربح، الخزنة والنقدية، الضريبة، وإزاي تسجّل مصروف أو قيد. جرّب واحد من الأسئلة اللي تحت.": "I can answer about: sales today, expenses, profit, drawer and cash, tax, and how to record an expense or entry. Try one of the questions below.",
    "النسخة جاهزة. اقفل البرنامج (شباك التشغيل) وافتحه تاني بـ start.bat وهتتطبق، ونسخة أمان من القديمة اتحفظت.": "The backup is ready. Close the program (the run window) and open it again with start.bat to apply it. A safety copy of the old data was saved.",
    "). العملية بتتسجل في سجل المراجعة باسمك. تكمّل؟": "). The action is recorded in the audit log under your name. Continue?",
    "CONFIRM: انت بتدّي الدور صلاحية حساسة (": "CONFIRM: you are giving the role a sensitive permission (",
    "· تاريخ القيد": "· entry date",
    "· إجمالي": "· total",
    "· اتسجل": "· recorded",
    "، ما اتغيرش حاجة": ", nothing changed",
    "الكود: حروف إنجليزية صغيرة وأرقام وشرطة، يبدأ بحرف": "Code: lowercase English letters, digits and dashes, starting with a letter",
    "الفرع موجود بالفعل": "Branch already exists",
    "اكتب اسم الفرع": "Enter the branch name",
    "فرع غير موجود": "Branch not found",
    "لقفل الفرع اكتب كود الفرع للتأكيد": "To close the branch, type the branch code to confirm",
    "الملف أكبر من المسموح": "File is larger than allowed",
    "الملف مش نسخة احتياطية صالحة": "The file is not a valid backup",
    "النسخة تالفة (فشل فحص السلامة)": "The backup is damaged (integrity check failed)",
    "النسخة دي مش بتاعة دفتر الحسابات": "This backup is not from the accounts ledger",
    "الملف مش قاعدة بيانات صالحة": "The file is not a valid database",
    "التاريخ لازم يكون YYYY-MM-DD": "Date must be YYYY-MM-DD",
    "أهلاً! (": "Hi! (",
    "✦ مساعد": "✦ Assistant",
    "إغلاق": "Close",
    "اسأل بالعربي أو English": "Ask in Arabic or English",
    "عربي": "عربي",
    "صافي": "Net",
    "ضريبة": "Tax",
    "توزيع": "Breakdown",
    "مقارنة": "Comparison",
    "والتكلفة": "and cost",
    "والربح": "and profit",
    "الدفتر": "Ledger",
    "تسجيل": "Record",
    "مسجل": "Recorded"
  });
  const ACCT = {"الأصول": "Assets", "النقدية وما يعادلها": "Cash and equivalents", "خزنة الفرع — نقدية": "Branch cash box", "خزنة الكاشير — وردية": "Cashier shift drawer", "البنك — الحساب الجاري": "Bank current account", "المحافظ الإلكترونية": "E-wallets", "المخزون": "Inventory", "مخزون الأسماك والمأكولات البحرية": "Seafood inventory", "مخزون الأغذية الجافة": "Dry goods inventory", "مخزون التغليف والمستهلكات": "Packaging inventory", "هامش تحويلات داخلية غير محقق (إلغاء في الإجمالي)": "Unrealized inter-branch margin (elimination)", "الأرصدة المدينة": "Receivables", "عملاء التوصيل والمنصات": "Delivery platforms receivable", "سلف وعُهد الموظفين": "Employee advances", "ضريبة قيمة مضافة — مدخلات": "Input VAT", "مستحق من الفروع (تحويلات مخزون)": "Due from branches", "الأصول الثابتة": "Fixed assets", "معدات المطبخ": "Kitchen equipment", "أثاث وديكور": "Furniture and fit-out", "أجهزة الكاشير والطابعات": "POS hardware", "الالتزامات": "Liabilities", "الموردون": "Vendors", "الموردون — حسابات دائنة": "Vendors payable", "الضرائب": "Taxes", "ضريبة قيمة مضافة — مستحقة": "VAT payable", "ضريبة الخصم والإضافة": "Withholding tax", "التأمينات الاجتماعية": "Social insurance", "تأمينات مستحقة": "Social insurance payable", "أرصدة بين الفروع": "Inter-branch balances", "مستحق للفروع (تحويلات مخزون)": "Due to branches", "ضريبة كسب العمل": "Payroll tax", "ضريبة كسب العمل مستحقة": "Payroll tax payable", "المرتبات": "Payroll", "مرتبات مستحقة الدفع": "Salaries payable", "حقوق الملكية": "Equity", "رأس المال": "Capital", "الأرباح المحتجزة": "Retained earnings", "مسحوبات المالك": "Owner drawings", "الإيرادات": "Revenue", "مبيعات الصالة": "Dine-in sales", "مبيعات التوصيل": "Delivery sales", "مبيعات التيك أواي": "Takeaway sales", "مبيعات أخرى": "Other sales", "هامش تحويلات بين الفروع": "Inter-branch transfer margin", "خصومات على المبيعات": "Sales discounts", "مرتجعات المبيعات": "Sales returns", "التكاليف والمصروفات": "Costs and expenses", "تكلفة المبيعات": "Cost of sales", "تكلفة الأغذية والمشروبات": "Food and beverage cost", "الهالك والفاقد": "Waste and loss", "هالك مخزون": "Inventory waste", "العمالة": "Labour", "مرتبات وأجور": "Salaries and wages", "تأمينات — حصة صاحب العمل": "Employer social insurance", "وجبات وبدلات العاملين": "Staff meals and allowances", "مصروفات تشغيل": "Operating expenses", "إيجار": "Rent", "كهرباء ومياه وغاز": "Utilities", "صيانة وإصلاحات": "Repairs and maintenance", "نظافة ومكافحة حشرات": "Cleaning and pest control", "تغليف ومواد استهلاكية": "Packaging and consumables", "تسويق وإعلان": "Marketing", "نقل وانتقالات": "Transport", "عمولات منصات التوصيل": "Delivery platform commissions", "مصروفات إدارية وعمومية": "General and administrative", "برامج واشتراكات": "Software and subscriptions", "أتعاب مهنية": "Professional fees", "اتصالات وإنترنت": "Telecom and internet", "مصروفات بنكية": "Bank charges", "الإهلاك": "Depreciation", "إهلاك الأصول الثابتة": "Depreciation expense", "فروق وعجز الخزنة": "Cash differences", "عجز/زيادة الخزنة": "Cash over and short"};
  for (const k in ACCT) if (EN[k] === undefined) EN[k] = ACCT[k];
  const KEYS = Object.keys(EN).sort((a, b) => b.length - a.length);
  const AR = /[\u0600-\u06FF]/;
  const RX = {};
  for (const k of KEYS) RX[k] = new RegExp('(?<![\\u0621-\\u064A])' + k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?![\\u0621-\\u064A])', 'g');
  const digits = (s) => s.replace(/\u066A/g, '%').replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x660));
  function tr(s) {
    if (!s || !AR.test(s)) return s;
    const t = s.trim();
    if (EN[t] !== undefined) return s.replace(t, EN[t]);
    let out = digits(s);
    for (const k of KEYS) {
      if (!out.includes(k)) continue;
      const n2 = out.replace(RX[k], EN[k]);
      out = n2;
      if (!AR.test(out)) break;
    }
    return out;
  }
  function node(n) {
    if (n.nodeType === 3) { const v = n.nodeValue; if (AR.test(v)) { const r = tr(v); if (r !== v) n.nodeValue = r; } return; }
    if (n.nodeType !== 1 || /^(SCRIPT|STYLE)$/.test(n.tagName)) return;
    for (const a of ['title', 'placeholder', 'aria-label', 'alt', 'value']) {
      if (a === 'value' && !(n.tagName === 'INPUT' && /^(button|submit)$/.test(n.type))) continue;
      const v = n.getAttribute && n.getAttribute(a);
      if (v && AR.test(v)) { const r = tr(v); if (r !== v) n.setAttribute(a, r); }
    }
    for (let c = n.firstChild; c; c = c.nextSibling) node(c);
  }
  window.FH_TR = tr;
  window.FH_I18N = (s) => (lang === 'en' ? tr(s) : s);
  if (lang === 'en') {
    let busy = false;
    const mo = new MutationObserver((muts) => {
      if (busy) return; busy = true;
      try { for (const m of muts) { if (m.type === 'characterData') node(m.target); else m.addedNodes.forEach(node); if (m.type === 'attributes') node(m.target); } } finally { busy = false; }
      mo.takeRecords();
    });
    document.addEventListener('DOMContentLoaded', () => {
      node(document.body); document.title = tr(document.title);
      mo.observe(document.body, { childList: true, subtree: true, characterData: true });
    });
  }
  document.addEventListener('DOMContentLoaded', () => {
    ['.login-card'].forEach((sel) => { // الشريط العلوي بقى فيه دايرة اللغة المشتركة، فمفيش زرار تاني جنبها
      const host = document.querySelector(sel); if (!host) return;
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'theme-btn lang-btn';
      b.textContent = lang === 'en' ? 'ع' : 'EN';
      b.setAttribute('aria-label', lang === 'en' ? 'عربي' : 'English'); b.title = lang === 'en' ? 'عربي' : 'English';
      b.onclick = () => { try { localStorage.setItem('fh_lang', lang === 'en' ? 'ar' : 'en'); } catch (e) {} location.reload(); };
      host.appendChild(b);
    });
  });
})();
