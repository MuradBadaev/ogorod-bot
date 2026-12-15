const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Store, getRemaining } = require('../src/store');
const { OgorodBotHandler } = require('../src/botLogic');

function makeTempStore() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ogorod-bot-test-'));
  const filePath = path.join(dir, 'store.json');
  const store = new Store(filePath);
  const fixedNow = new Date(2026, 11, 15, 10, 0, 0);
  store.resetDemo(fixedNow);
  return { store, dir, fixedNow };
}

function makeMockApi() {
  const sent = [];
  const edited = [];
  const docs = [];
  const callbacks = [];
  return {
    sent,
    edited,
    docs,
    callbacks,
    async sendMessage(chatId, text, extra = {}) {
      sent.push({ chatId, text, extra });
      return { message_id: sent.length };
    },
    async editMessageText(chatId, messageId, text, extra = {}) {
      edited.push({ chatId, messageId, text, extra });
      return { message_id: messageId };
    },
    async answerCallbackQuery(id, text = '') {
      callbacks.push({ id, text });
    },
    async sendDocument(chatId, filename, buffer, caption = '') {
      docs.push({ chatId, filename, content: buffer.toString('utf8'), caption });
    },
  };
}

test('Демо-данные загружаются с 10 поставщиками Дербента и разными суммами', () => {
  const { store, dir, fixedNow } = makeTempStore();
  try {
    assert.equal(store.state.debts.length, 10);
    const amounts = new Set(store.state.debts.map((d) => d.totalAmount));
    assert.equal(amounts.size, 10, 'У всех 10 поставщиков должны быть разные суммы');

    const summary = store.getSummary(fixedNow);
    assert.equal(summary.overdueCount, 2);
    assert.equal(summary.todayCount, 4);
    assert.equal(summary.dueNowCount, 6);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('План по кассе: разделяет наличку, переводы и равномерно переносит остаток', () => {
  const { store, dir, fixedNow } = makeTempStore();
  try {
    // Просроченные и сегодня наличкой:
    // ДагДанон 18 450, Мясохаус 14 300 (итого 32 750), Баракат 22 700, ТЕФИ 16 400
    // Переводом сегодня: ДТК 15 800, Восход 19 150
    const plan = store.planCashPayments(40000, fixedNow);

    assert.equal(plan.payCashFull.length, 2);
    assert.equal(plan.payCashFull[0].debt.supplierName, 'ТК «ДагДанон»');
    assert.equal(plan.payCashFull[1].debt.supplierName, '«Мясохаус» (Дербент)');

    // Остаток 40 000 - 32 750 = 7 250 -> предлагается частичная оплата Баракату
    assert.ok(plan.payCashPartial);
    assert.equal(plan.payCashPartial.debt.supplierName, '«Баракат» (Дербент)');
    assert.equal(plan.payCashPartial.payNow, 7250);
    assert.equal(plan.cashLeft, 0);

    // Переводы отдельно
    assert.equal(plan.transferCandidates.length, 2);

    // Оставшийся наличный (ТЕФИ) идёт в перенос
    assert.equal(plan.reschedulePlan.length, 1);
    assert.equal(plan.reschedulePlan[0].debt.supplierName, '«ТЕФИ» (Дербент)');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Полная и частичная оплата корректно обновляют остаток и историю', () => {
  const { store, dir, fixedNow } = makeTempStore();
  try {
    const res1 = store.recordPayment({ debtId: 1, amount: 8450, method: 'cash', baseDate: fixedNow });
    assert.equal(res1.remaining, 10000);
    assert.equal(store.state.payments[0].amount, 8450);

    const res2 = store.recordPayment({ debtId: 1, amount: 10000, method: 'cash', baseDate: fixedNow });
    assert.equal(res2.remaining, 0);
    assert.equal(getRemaining(store.getDebtById(1)), 0);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Сценарии бота: /start, план по кассе, приход, экспорт Excel, сброс демо', async () => {
  const { store, dir, fixedNow } = makeTempStore();
  const api = makeMockApi();
  const handler = new OgorodBotHandler(store, api, () => fixedNow);
  const chatId = 12345;

  try {
    await handler.handleUpdate({ message: { chat: { id: chatId }, text: '/start' } });
    assert.ok(api.sent.at(-1).text.includes('Супермаркет «Огород»'));

    // План по кассе через быструю кнопку 40000
    await handler.handleUpdate({
      callback_query: {
        id: 'cb1',
        data: 'cash_quick:40000',
        message: { chat: { id: chatId }, message_id: 1 },
      },
    });
    assert.ok(api.sent.at(-1).text.includes('ТК «ДагДанон»'));
    assert.ok(api.sent.at(-1).text.includes('Можно закрыть переводом'));

    // Применить перенос
    await handler.handleUpdate({
      callback_query: {
        id: 'cb2',
        data: 'apply_resched_plan',
        message: { chat: { id: chatId }, message_id: 2 },
      },
    });
    assert.ok(api.sent.at(-1).text.includes('Переносы применены'));

    // Добавление нового прихода с фото накладной
    await handler.handleUpdate({ message: { chat: { id: chatId }, text: '➕ Записать приход' } });
    await handler.handleUpdate({ message: { chat: { id: chatId }, text: 'ИП Хлеб Дербент' } });
    await handler.handleUpdate({ message: { chat: { id: chatId }, text: '6800' } });
    await handler.handleUpdate({
      callback_query: {
        id: 'cb3',
        data: 'add_due:0',
        message: { chat: { id: chatId }, message_id: 3 },
      },
    });
    await handler.handleUpdate({
      callback_query: {
        id: 'cb4',
        data: 'add_opt:urgent:0',
        message: { chat: { id: chatId }, message_id: 3 },
      },
    });
    await handler.handleUpdate({
      message: { chat: { id: chatId }, photo: [{ file_id: 'photo_123' }] },
    });
    assert.ok(api.sent.at(-1).text.includes('ИП Хлеб Дербент'));
    assert.ok(api.sent.at(-1).text.includes('Фото накладной сохранено'));

    // Выгрузка в Excel
    await handler.handleUpdate({ message: { chat: { id: chatId }, text: '📊 Выгрузить в Excel' } });
    assert.equal(api.docs.length, 1);
    assert.ok(api.docs[0].filename.endsWith('.csv'));
    assert.ok(api.docs[0].content.startsWith('\uFEFF'));
    assert.ok(api.docs[0].content.includes('ИП Хлеб Дербент'));

    // Сброс демо
    await handler.handleUpdate({ message: { chat: { id: chatId }, text: '🔄 Сбросить демо' } });
    assert.equal(store.state.debts.length, 10);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
