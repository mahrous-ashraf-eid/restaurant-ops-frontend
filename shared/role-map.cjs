'use strict';
/* v3.52 — خريطة أدوار واحدة: دور الهب → دور التطبيق.
   قبل كده كل تطبيق كان فيه جدول صغير خاص بيه، و«admin» في الهب كان بيبقى owner في الكاشير وtop في الحسابات
   وowner في المخزن وgeneral_manager في التكاليف. دلوقتي الجدول ده هو المصدر الوحيد، والقاعدة:
   admin مايقدرش يبقى owner/top/general_manager في أي تطبيق، وأي دور مش مذكور = أقل صلاحية في التطبيق ده. */
const MAPS = {
  cashier: {
    owner: 'owner', engineer: 'owner', admin: 'admin', hall_manager: 'manager', finance: 'manager',
    cost_control: 'manager', hr: 'manager', chef: 'kitchen', cashier: 'cashier', backup: 'cashier',
  },
  warehouse: {
    owner: 'owner', engineer: 'owner', admin: 'storekeeper', hall_manager: 'storekeeper',
    finance: 'viewer', cost_control: 'viewer', hr: 'viewer', chef: 'viewer', cashier: 'worker', backup: 'viewer',
  },
  accounts: {
    owner: 'top', engineer: 'top', admin: 'financial_manager', finance: 'financial_manager',
    cost_control: 'accountant', hall_manager: 'accountant', backup: 'accountant',
  },
  cost: {
    owner: 'general_manager', engineer: 'general_manager', admin: 'accountant', finance: 'accountant',
    cost_control: 'accountant', hall_manager: 'staff', chef: 'kitchen', cashier: 'staff', backup: 'staff',
  },
  taqum: {
    owner: 'owner', engineer: 'owner', admin: 'admin', hr: 'hr_manager', hall_manager: 'branch_manager',
    finance: 'employee', cost_control: 'employee', chef: 'employee', cashier: 'employee', backup: 'employee',
  },
  owner: {
    owner: 'general_manager', engineer: 'general_manager', admin: 'admin', hall_manager: 'branch_manager',
    hr: 'hr_manager', finance: 'viewer', cost_control: 'viewer', chef: 'viewer', cashier: 'viewer', backup: 'viewer',
  },
};

// أقل صلاحية في كل تطبيق — دي اللي بتاخدها أي هوية دورها مش في الجدول
const FALLBACK = { cashier: 'cashier', warehouse: 'viewer', accounts: 'accountant', cost: 'staff', taqum: 'employee', owner: 'viewer' };

function appRole(appKey, hubRole) {
  const map = MAPS[appKey] || {};
  const r = String(hubRole || '').toLowerCase();
  if (Object.prototype.hasOwnProperty.call(map, r)) return map[r];
  return FALLBACK[appKey] || 'viewer';
}

// التصدير نفسه دالة، ومعاها الجداول — عشان الاستخدام يبقى appRole('cashier', 'admin') في كل التطبيقات
appRole.MAPS = MAPS;
appRole.FALLBACK = FALLBACK;
module.exports = appRole;
