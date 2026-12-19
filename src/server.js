import dotenv from 'dotenv';
dotenv.config();

import app from './app.js';
import { connectDB } from './config/db.js';

const PORT = process.env.PORT || 5000;

const start = async () => {
  await connectDB();

  const server = app.listen(PORT, () => {
    console.log(`🚀 API running in ${process.env.NODE_ENV || 'development'} mode on http://localhost:${PORT}`);
  });

  // Don't leave the process in a broken state on an unhandled rejection
  process.on('unhandledRejection', (err) => {
    console.error(`❌ Unhandled rejection: ${err.message}`);
    server.close(() => process.exit(1));
  });
};

start();
