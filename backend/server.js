require('dotenv').config();
const app = require('./app');
const { connectDB, supportsTransactions } = require('./config/db');

const PORT = Number(process.env.PORT) || 5000;

async function startServer() {
  try {
    await connectDB(process.env.MONGODB_URI);
    const txSupported = await supportsTransactions();
    console.log(
      `Connected to MongoDB (${txSupported ? 'replica set transactions enabled' : 'standalone mode: atomic updates'})`
    );

    app.listen(PORT, () => {
      console.log(`Smart Library Management System running on http://localhost:${PORT}`);
    });
  } catch (err) {
    console.error('Failed to start server:', err.message);
    process.exit(1);
  }
}

startServer();
