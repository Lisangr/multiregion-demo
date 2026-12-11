const express = require('express');
const mysql = require('mysql2/promise');

const app = express();
app.use(express.json());

const REGION = process.env.REGION_NAME || 'UNKNOWN';
const PORT = process.env.PORT || 3000;

// Подключение к СВОЕЙ изолированной базе данных региона
const dbConfig = {
  host: process.env.DB_HOST,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,
  allowPublicKeyRetrieval: true,
};

async function initDb() {
  try {
    const connection = await mysql.createConnection(dbConfig);
    await connection.execute(`
      CREATE TABLE IF NOT EXISTS orders (
        id INT AUTO_INCREMENT PRIMARY KEY,
        event_id VARCHAR(255) UNIQUE,
        status VARCHAR(50),
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )
    `);
    console.log(`[${REGION}] Database connected and table checked.`);
    await connection.end();
  } catch (err) {
    console.error(`[${REGION}] DB connection error:`, err.message);
  }
}

async function initDbWithRetry() {
  while (true) {
    try {
      const connection = await mysql.createConnection(dbConfig);
      await connection.execute(`
        CREATE TABLE IF NOT EXISTS orders (
          id INT AUTO_INCREMENT PRIMARY KEY,
          event_id VARCHAR(255) UNIQUE,
          status VARCHAR(50),
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
      `);
      console.log(`[${REGION}] Database connected and table checked.`);
      await connection.end();
      break;
    } catch (err) {
      console.log(`[${REGION}] Waiting for MySQL... (${err.message})`);
      await new Promise(res => setTimeout(res, 3000));
    }
  }
}

initDbWithRetry();

// Главная страница региона
app.get('/', (req, res) => {
  res.json({
    region: REGION,
    message: `Welcome to region ${REGION} shop`,
    s3_bucket: process.env.S3_BUCKET_NAME
  });
});

// Эндпоинт имитации платежного вебхука (с проверкой идемпотентности по event_id)
app.post('/wc-api/webhook', async (req, res) => {
  const { event_id, status } = req.body;
  
  try {
    const connection = await mysql.createConnection(dbConfig);
    
    // Проверяем, обрабатывали ли этот платежный евент ранее (идемпотентность)
    const [rows] = await connection.execute('SELECT * FROM orders WHERE event_id = ?', [event_id]);
    
    if (rows.length > 0) {
      await connection.end();
      return res.status(200).json({ 
        region: REGION, 
        result: 'duplicate_ignored', 
        message: `Event ${event_id} already processed in ${REGION}` 
      });
    }

    // Сохраняем заказ в региональную базу
    await connection.execute('INSERT INTO orders (event_id, status) VALUES (?, ?)', [event_id, status]);
    await connection.end();

    console.log(`[${REGION}] Webhook processed successfully for event: ${event_id}`);
    res.status(200).json({ region: REGION, result: 'paid', event_id });

  } catch (err) {
    console.error(`[${REGION}] Webhook error:`, err.message);
    res.status(500).json({ error: err.message });
  }
});

app.listen(PORT, () => {
  console.log(`[${REGION}] Service running on port ${PORT}`);
});