// Тестовые данные для демонстрации бота магазину «Огород» (Дербент)
// Даты всегда считаются относительно сегодняшнего дня, чтобы демо выглядело живым в любой день.

function formatDateOffset(offsetDays, baseDate = new Date()) {
  const d = new Date(baseDate.getFullYear(), baseDate.getMonth(), baseDate.getDate() + offsetDays);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function buildDemoState(baseDate = new Date()) {
  const debts = [
    {
      id: 1,
      supplierName: 'ТК «ДагДанон»',
      category: 'Молочка',
      repName: 'Руслан',
      phone: '+7 928 000-01-01',
      totalAmount: 18450,
      paidAmount: 0,
      dueDate: formatDateOffset(-2, baseDate), // просрочено на 2 дня
      priority: 'urgent', // срочный (ежедневный товар)
      canTransfer: false, // только наличка
      invoicePhotoId: null,
      note: 'Накладная №412 (демо)',
      createdAt: formatDateOffset(-5, baseDate),
    },
    {
      id: 2,
      supplierName: '«Мясохаус» (Дербент)',
      category: 'Колбасы и мясо',
      repName: 'Заур',
      phone: '+7 928 000-02-02',
      totalAmount: 24300,
      paidAmount: 10000, // уже отдана часть — остаток 14 300
      dueDate: formatDateOffset(-1, baseDate), // просрочено на 1 день
      priority: 'urgent',
      canTransfer: false,
      invoicePhotoId: null,
      note: 'Частично оплачено 10 000 ₽ (демо)',
      createdAt: formatDateOffset(-4, baseDate),
    },
    {
      id: 3,
      supplierName: 'ТК «ДТК»',
      category: 'Сыры и бакалея',
      repName: 'Камиль',
      phone: '+7 928 000-03-03',
      totalAmount: 15800,
      paidAmount: 0,
      dueDate: formatDateOffset(0, baseDate), // сегодня
      priority: 'urgent',
      canTransfer: true, // готов принять переводом
      invoicePhotoId: null,
      note: 'Сыры Пятигорск/Ичалки (демо)',
      createdAt: formatDateOffset(-3, baseDate),
    },
    {
      id: 4,
      supplierName: '«Баракат» (Дербент)',
      category: 'Мука, крупы, сахар',
      repName: 'Магомед',
      phone: '+7 928 000-04-04',
      totalAmount: 22700,
      paidAmount: 0,
      dueDate: formatDateOffset(0, baseDate), // сегодня
      priority: 'normal',
      canTransfer: false,
      invoicePhotoId: null,
      note: 'Бакалея опт (демо)',
      createdAt: formatDateOffset(-6, baseDate),
    },
    {
      id: 5,
      supplierName: 'ТД «Восход»',
      category: 'Чай, кофе, сладости',
      repName: 'Тимур',
      phone: '+7 928 000-05-05',
      totalAmount: 19150,
      paidAmount: 0,
      dueDate: formatDateOffset(0, baseDate), // сегодня
      priority: 'normal',
      canTransfer: true,
      invoicePhotoId: null,
      note: 'Снеки и чай (демо)',
      createdAt: formatDateOffset(-5, baseDate),
    },
    {
      id: 6,
      supplierName: '«ТЕФИ» (Дербент)',
      category: 'Вода, соки, напитки',
      repName: 'Арсен',
      phone: '+7 928 000-06-06',
      totalAmount: 16400,
      paidAmount: 0,
      dueDate: formatDateOffset(0, baseDate), // сегодня
      priority: 'normal',
      canTransfer: false,
      invoicePhotoId: null,
      note: 'Напитки и вода (демо)',
      createdAt: formatDateOffset(-4, baseDate),
    },
    {
      id: 7,
      supplierName: '«Фаршер» (Дербент)',
      category: 'Мясо и полуфабрикаты',
      repName: 'Рамиз',
      phone: '+7 928 000-07-07',
      totalAmount: 14850,
      paidAmount: 0,
      dueDate: formatDateOffset(1, baseDate), // завтра
      priority: 'urgent',
      canTransfer: false,
      invoicePhotoId: null,
      note: 'Полуфабрикаты (демо)',
      createdAt: formatDateOffset(-2, baseDate),
    },
    {
      id: 8,
      supplierName: '«РайФрут» (Дербент)',
      category: 'Фрукты и сухофрукты',
      repName: 'Эльдар',
      phone: '+7 928 000-08-08',
      totalAmount: 11900,
      paidAmount: 0,
      dueDate: formatDateOffset(1, baseDate), // завтра
      priority: 'normal',
      canTransfer: true,
      invoicePhotoId: null,
      note: 'Сухофрукты и фрукты (демо)',
      createdAt: formatDateOffset(-2, baseDate),
    },
    {
      id: 9,
      supplierName: 'ТД «Майдан»',
      category: 'Сахар и бакалея',
      repName: 'Ислам',
      phone: '+7 928 000-09-09',
      totalAmount: 26400,
      paidAmount: 0,
      dueDate: formatDateOffset(2, baseDate), // послезавтра
      priority: 'normal',
      canTransfer: false,
      invoicePhotoId: null,
      note: 'Сахар мешками (демо)',
      createdAt: formatDateOffset(-1, baseDate),
    },
    {
      id: 10,
      supplierName: 'ТК «Реал» (Дербент)',
      category: 'Кондитерка и упаковка',
      repName: 'Нариман',
      phone: '+7 928 000-10-10',
      totalAmount: 9650,
      paidAmount: 0,
      dueDate: formatDateOffset(3, baseDate), // через 3 дня
      priority: 'normal',
      canTransfer: true,
      invoicePhotoId: null,
      note: 'Пакеты и кондитерка (демо)',
      createdAt: formatDateOffset(-1, baseDate),
    },
  ];

  const payments = [
    {
      id: 1,
      debtId: 2,
      supplierName: '«Мясохаус» (Дербент)',
      repName: 'Заур',
      amount: 10000,
      method: 'cash',
      date: formatDateOffset(-1, baseDate),
      note: 'Частичная оплата из кассы',
    },
    {
      id: 2,
      debtId: null,
      supplierName: 'ТК «ДагДанон»',
      repName: 'Руслан',
      amount: 16200,
      method: 'cash',
      date: formatDateOffset(-3, baseDate),
      note: 'Прошлая накладная закрыта полностью',
    },
    {
      id: 3,
      debtId: null,
      supplierName: 'ТД «Восход»',
      repName: 'Тимур',
      amount: 14000,
      method: 'transfer',
      date: formatDateOffset(-2, baseDate),
      note: 'Оплачено переводом на карту',
    },
  ];

  return {
    storeName: 'Супермаркет «Огород» (Дербент)',
    nextDebtId: 11,
    nextPaymentId: 4,
    subscribers: [],
    debts,
    payments,
  };
}

module.exports = {
  formatDateOffset,
  buildDemoState,
};
