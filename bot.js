const fs = require('node:fs');
const path = require('node:path');
const { Store } = require('./src/store');
const { TelegramApi } = require('./src/telegramApi');
const { OgorodBotHandler } = require('./src/botLogic');

function loadEnv() {
  const envPath = path.join(__dirname, '.env');
  if (!fs.existsSync(envPath)) return;
  const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
  for (const raw of lines) {
    const line = raw.trim().replace(/^\uFEFF/, '');
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq === -1) {
      if (/^\d+:[A-Za-z0-9_-]{20,}$/.test(line) && !process.env.BOT_TOKEN) {
        process.env.BOT_TOKEN = line;
      }
      continue;
    }
    const key = line.slice(0, eq).trim();
    const val = line.slice(eq + 1).trim().replace(/^["']|["']$/g, '');
    if (key && !process.env[key]) {
      process.env[key] = val;
    }
  }
}

loadEnv();

const token = process.env.BOT_TOKEN;
if (!token || token.includes('вставь_сюда')) {
  console.log('======================================================');
  console.log('Не найден токен бота (BOT_TOKEN).');
  console.log('1. Открой в Telegram @BotFather и создай бота (/newbot).');
  console.log('2. Скопируй файл .env.example в .env');
  console.log('3. Вставь полученный токен в строку BOT_TOKEN=...');
  console.log('4. Запусти бота снова (start.bat или node bot.js).');
  console.log('======================================================');
  process.exit(1);
}

const store = new Store();
const api = new TelegramApi(token);
const handler = new OgorodBotHandler(store, api);

let lastMorningDate = '';

function startMorningScheduler() {
  setInterval(async () => {
    const now = new Date();
    const todayKey = `${now.getFullYear()}-${now.getMonth() + 1}-${now.getDate()}`;
    if (now.getHours() === 9 && now.getMinutes() === 0 && lastMorningDate !== todayKey) {
      lastMorningDate = todayKey;
      for (const chatId of store.state.subscribers) {
        try {
          await handler.sendMorningReport(chatId);
        } catch (err) {
          console.error('Ошибка утренней рассылки:', err.message);
        }
      }
    }
  }, 30000);
}

async function main() {
  try {
    await api.setMyCommands([
      { command: 'start', description: 'Главное меню и сводка' },
      { command: 'today', description: 'Долги на сегодня и просрочки' },
      { command: 'cash', description: 'План оплат по остатку в кассе' },
      { command: 'add', description: 'Записать новый приход' },
      { command: 'all', description: 'Все торговые' },
      { command: 'history', description: 'История выплат' },
      { command: 'morning', description: 'Показать утренний отчёт' },
      { command: 'export', description: 'Выгрузить таблицу в Excel' },
      { command: 'reset', description: 'Сбросить демо-данные' },
    ]);
  } catch (err) {
    console.error('Не удалось обновить список команд:', err.message);
  }

  startMorningScheduler();
  console.log('Бот «Огород» (Дербент) запущен! Напиши ему /start в Telegram.');

  let offset = 0;
  while (true) {
    try {
      const updates = await api.getUpdates(offset, 25);
      for (const upd of updates) {
        offset = upd.update_id + 1;
        try {
          await handler.handleUpdate(upd);
        } catch (err) {
          console.error('Ошибка обработки сообщения:', err.message);
        }
      }
    } catch (err) {
      console.error('Ошибка связи с Telegram:', err.message);
      await new Promise((r) => setTimeout(r, 3000));
    }
  }
}

main();
